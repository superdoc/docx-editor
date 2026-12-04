#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import type * as TypeScript from 'typescript';

import { classificationRows, readJsonFile, recordField, stringField } from './script-guards.mts';
import { isTypeReference, moduleSymbolOf, typeIdOf } from './typescript-internals.mts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '../..');
const CLASSIFICATION = resolve(HERE, 'snapshots/superdoc-root-classification.json');
const FIXTURE_SUPERDOC = resolve(HERE, 'node_modules', 'superdoc');

if (!existsSync(FIXTURE_SUPERDOC)) {
  console.error('[SD-3212 a1b] superdoc fixture is not installed.');
  console.error('Run `node tests/consumer-typecheck/typecheck-matrix.mts` first (packs and installs).');
  process.exit(1);
}
if (!existsSync(CLASSIFICATION)) {
  console.error('[SD-3212 a1b] Classification file not found:', CLASSIFICATION);
  process.exit(1);
}

const req = createRequire(join(FIXTURE_SUPERDOC, 'package.json'));
function loadTypescript(): typeof TypeScript {
  try {
    return req('typescript');
  } catch {
    return createRequire(join(HERE, 'package.json'))('typescript');
  }
}
const ts = loadTypescript();

const rows = classificationRows(readJsonFile(CLASSIFICATION));
const bucketByName = new Map(rows.map((r) => [r.name, r.bucket]));
const allRootNames = new Set(bucketByName.keys());
const internalCandidates = new Set(rows.filter((r) => r.bucket === 'internal-candidate').map((r) => r.name));

const OVERRIDES = new Map<string, string>([]);

for (const [name, reason] of OVERRIDES) {
  if (typeof reason !== 'string' || reason.trim().length < 20) {
    console.error(`[SD-3212 a1b] OVERRIDES entry '${name}' must include a reason string of >= 20 chars.`);
    process.exit(2);
  }
}

const pkg = readJsonFile(join(FIXTURE_SUPERDOC, 'package.json'));
const rootEntry = recordField(recordField(pkg, 'exports'), '.');
const rootTypes = rootEntry?.types;
const rootDtsRel =
  typeof rootTypes === 'string' ? rootTypes : (stringField(rootTypes, 'import') ?? stringField(rootTypes, 'default'));
if (!rootDtsRel) {
  console.error('[SD-3212 a1b] Could not resolve root types path from installed package.json.');
  process.exit(1);
}
const rootDts = resolve(FIXTURE_SUPERDOC, rootDtsRel);
if (!existsSync(rootDts)) {
  console.error('[SD-3212 a1b] Root .d.ts not found at:', rootDts);
  process.exit(1);
}

const program = ts.createProgram({
  rootNames: [rootDts],
  options: {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ESNext,
    noEmit: true,
    skipLibCheck: true,
    allowJs: false,
    declaration: false,
  },
});
const checker = program.getTypeChecker();
const sf = program.getSourceFile(rootDts);
if (!sf) {
  console.error('[SD-3212 a1b] Could not load root .d.ts as source file');
  process.exit(1);
}
const rootSourceFile: TypeScript.SourceFile = sf;
const rootSymbol = checker.getSymbolAtLocation(sf) ?? moduleSymbolOf(sf);
if (!rootSymbol) {
  console.error('[SD-3212 a1b] Root module has no symbol');
  process.exit(1);
}
const rootExports = checker.getExportsOfModule(rootSymbol);

function collectRootReferences(type: TypeScript.Type | undefined, visited = new Set<number>(), depth = 0): Set<string> {
  const refs = new Set<string>();
  if (!type) return refs;
  if (depth > 6) return refs;
  const typeId = typeIdOf(type) ?? null;
  if (typeId != null) {
    if (visited.has(typeId)) return refs;
    visited.add(typeId);
  }
  const sym = type.aliasSymbol ?? type.symbol;
  if (sym) {
    const symName = sym.getName();
    if (allRootNames.has(symName)) refs.add(symName);
  }
  if (type.isUnionOrIntersection()) {
    for (const sub of type.types) {
      for (const r of collectRootReferences(sub, visited, depth + 1)) refs.add(r);
    }
  }
  const typeArgs = isTypeReference(ts, type) ? checker.getTypeArguments(type) : [];
  for (const arg of typeArgs) {
    for (const r of collectRootReferences(arg, visited, depth + 1)) refs.add(r);
  }
  const props = type.getProperties();
  for (const p of props) {
    const pType = checker.getTypeOfSymbolAtLocation(p, rootSourceFile);
    for (const r of collectRootReferences(pType, visited, depth + 1)) refs.add(r);
  }
  const callSigs = checker.getSignaturesOfType(type, ts.SignatureKind.Call);
  for (const cs of callSigs) {
    for (const param of cs.parameters) {
      const pType = checker.getTypeOfSymbolAtLocation(param, rootSourceFile);
      for (const r of collectRootReferences(pType, visited, depth + 1)) refs.add(r);
    }
    const retType = cs.getReturnType();
    if (retType) for (const r of collectRootReferences(retType, visited, depth + 1)) refs.add(r);
  }
  const ctorSigs = checker.getSignaturesOfType(type, ts.SignatureKind.Construct);
  for (const cs of ctorSigs) {
    for (const param of cs.parameters) {
      const pType = checker.getTypeOfSymbolAtLocation(param, rootSourceFile);
      for (const r of collectRootReferences(pType, visited, depth + 1)) refs.add(r);
    }
    const retType = cs.getReturnType();
    if (retType) for (const r of collectRootReferences(retType, visited, depth + 1)) refs.add(r);
  }
  return refs;
}

const violations: { exporter: string; exporterBucket: string; references: string; referencesBucket: string }[] = [];
let inspected = 0;
let skippedNotInClassification = 0;

for (const exportSym of rootExports) {
  const name = exportSym.getName();
  const bucket = bucketByName.get(name);
  if (!bucket) {
    skippedNotInClassification++;
    continue;
  }
  if (bucket !== 'supported-root' && bucket !== 'legacy-root') continue;
  inspected++;
  const exportType = checker.getTypeOfSymbolAtLocation(exportSym, sf);
  const refs = collectRootReferences(exportType);
  refs.delete(name);
  for (const refName of refs) {
    if (internalCandidates.has(refName) && !OVERRIDES.has(refName)) {
      violations.push({
        exporter: name,
        exporterBucket: bucket,
        references: refName,
        referencesBucket: 'internal-candidate',
      });
    }
    if (internalCandidates.has(refName) && OVERRIDES.has(refName)) {
      console.log(
        `[SD-3212 a1b] override applied: ${name} (${bucket}) references ${refName} (internal-candidate). Reason: ${OVERRIDES.get(refName)}`,
      );
    }
  }
}

console.log('[SD-3212 a1b] Root exports inspected:', inspected);
console.log('[SD-3212 a1b] Skipped (not in classification snapshot):', skippedNotInClassification);
console.log('[SD-3212 a1b] Violations:', violations.length);
if (violations.length) {
  for (const v of violations) {
    console.error(`  - ${v.exporter} (${v.exporterBucket}) references ${v.references} (internal-candidate)`);
  }
  console.error('');
  console.error('Closure-rule fix options:');
  console.error(
    '  1. Promote the referenced type from internal-candidate to legacy-root in superdoc-root-classification.json.',
  );
  console.error('  2. Tighten the exporter to not reference it.');
  console.error(
    '  3. If the reference is unavoidable and the type is genuinely DOM/upstream/utility-shaped, add a documented override in this script.',
  );
  process.exit(1);
}
console.log('[SD-3212 a1b] OK — no closure violations.');
