import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative, sep, join } from 'node:path';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

import { consumerEngineTarball, installPackedSuperdocFixture } from './packed-fixture.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const require = createRequire(import.meta.url);

const args = new Set(process.argv.slice(2));
const doPack = args.has('--pack');
const doWrite = args.has('--write');
const doStrict = args.has('--strict');
const doStrictSupportedRoot = args.has('--strict-supported-root');
const reportOnly = args.has('--report-only') || (!doStrict && !doStrictSupportedRoot);

if (doPack) {
  console.log('[audit] Packing superdoc...');
  const internal = process.env.SUPERDOC_EVAL_FAST_BUILD === '1';
  execSync(internal ? 'pnpm run pack:superdoc:internal' : 'pnpm --filter superdoc run pack:es', {
    cwd: internal ? join(repoRoot, '..', '..') : repoRoot,
    stdio: 'inherit',
  });
  console.log('[audit] Installing fixture...');
  installPackedSuperdocFixture({
    fixtureRoot: here,
    superdocTarball: join(repoRoot, 'packages', 'superdoc', internal ? 'superdoc-internal.tgz' : 'superdoc.tgz'),
    engineTarball: consumerEngineTarball(),
  });
}

const tsRequire = createRequire(resolve(here, 'package.json'));
const ts = tsRequire('typescript');

const installedRoot = resolve(here, 'node_modules', 'superdoc');
const installedPkgPath = join(installedRoot, 'package.json');
if (!existsSync(installedPkgPath)) {
  console.error(`[audit] superdoc not installed at ${installedRoot}`);
  console.error(`[audit] Run with --pack, or run typecheck-matrix.mjs first.`);
  process.exit(2);
}
const installedPkg = JSON.parse(readFileSync(installedPkgPath, 'utf8'));

function pickTypesEntry(types) {
  if (typeof types === 'string') return types;
  if (types && typeof types === 'object') {
    return types.import ?? types.default ?? types.require ?? null;
  }
  return null;
}
const roots = [];
for (const [subpath, entry] of Object.entries(installedPkg.exports ?? {})) {
  if (typeof entry !== 'object' || !entry.types) continue;
  const typesPath = pickTypesEntry(entry.types);
  if (!typesPath) continue;
  const abs = resolve(installedRoot, typesPath);
  if (!existsSync(abs)) {
    console.error(`[audit] Missing types entry for ${subpath}: ${abs}`);
    process.exit(3);
  }
  roots.push({ subpath, file: abs });
}

console.log(`[audit] ${roots.length} public entries with types fields:`);
for (const r of roots) console.log(`        ${r.subpath}`);

const compilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  noImplicitAny: true,
  skipLibCheck: false,
  declaration: false,
  noEmit: true,
  allowJs: false,
  esModuleInterop: true,
  resolveJsonModule: true,
  jsx: ts.JsxEmit.Preserve,
};

const host = ts.createCompilerHost(compilerOptions, true);
const program = ts.createProgram({
  rootNames: roots.map((r) => r.file),
  options: compilerOptions,
  host,
});
const checker = program.getTypeChecker();

const diagnostics = [
  ...program.getGlobalDiagnostics(),
  ...program.getOptionsDiagnostics(),
  ...program.getSyntacticDiagnostics(),
  ...program.getSemanticDiagnostics(),
];
if (diagnostics.length > 0) {
  const label = doStrict ? 'FAIL' : 'INFO';
  console.error(`[audit] ${label}: ${diagnostics.length} compiler diagnostic(s) on the public surface:`);
  for (const d of diagnostics.slice(0, 30)) {
    const file = d.file ? relative(repoRoot, d.file.fileName) : '<no-file>';
    const pos = d.file && d.start != null
      ? d.file.getLineAndCharacterOfPosition(d.start)
      : { line: -1, character: -1 };
    const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
    console.error(`  ${file}:${pos.line + 1}  ${msg}`);
  }
  if (doStrict) process.exit(1);
}

const privateSpecifiers = [];
for (const sf of program.getSourceFiles()) {
  if (!sf.fileName.startsWith(installedRoot + sep)) continue;
  const text = sf.getFullText();
  for (const match of text.matchAll(/['"](@superdoc\/[^'"]+)['"]/g)) {
    const pos = sf.getLineAndCharacterOfPosition(match.index ?? 0);
    privateSpecifiers.push({
      specifier: match[1],
      file: locFor(sf).file,
      line: pos.line + 1,
    });
  }
}
if (privateSpecifiers.length > 0) {
  const label = doStrict ? 'FAIL' : 'INFO';
  console.error(`[audit] ${label}: ${privateSpecifiers.length} private @superdoc/* specifier(s) in installed declarations:`);
  for (const leak of privateSpecifiers.slice(0, 30)) {
    console.error(`  ${leak.file}:${leak.line}  ${leak.specifier}`);
  }
  if (privateSpecifiers.length > 30) {
    console.error(`  ... and ${privateSpecifiers.length - 30} more`);
  }
  if (doStrict) process.exit(1);
}

const findings = [];
let visited;
let currentSubpath;
const MAX_DEPTH = 16;

function isAnyType(t) {
  if (!t || !(t.flags & ts.TypeFlags.Any)) return false;
  return t.intrinsicName === 'any';
}
function inOwnedDist(decl) {
  if (!decl) return false;
  return decl.getSourceFile().fileName.startsWith(installedRoot + sep);
}
function locFor(decl) {
  if (!decl) return { file: '<unknown>', line: 0 };
  const sf = decl.getSourceFile();
  const lc = sf.getLineAndCharacterOfPosition(decl.getStart());
  const fileName = sf.fileName;
  const rel = fileName.startsWith(here + sep)
    ? relative(here, fileName).split(sep).join('/')
    : fileName;
  return { file: rel, line: lc.line + 1 };
}
function snippetFor(decl) {
  if (!decl) return '';
  return decl.getText().split('\n')[0].slice(0, 200).trim();
}
function record(kind, symbolPath, decl) {
  if (!inOwnedDist(decl)) return;
  if (symbolPath.includes('#private') || symbolPath.endsWith('.#private')) return;
  const { file, line } = locFor(decl);
  const snippet = snippetFor(decl);
  findings.push({
    subpath: currentSubpath,
    symbolPath,
    kind,
    file,
    line,
    snippet,
    owner: 'owned',
  });
}
let depthCapHits = 0;
function walkType(type, symbolPath, depth, originDecl) {
  if (depth > MAX_DEPTH) {
    depthCapHits++;
    return;
  }
  if (!type) return;
  if (isAnyType(type)) {
    record('type', symbolPath, originDecl);
    return;
  }
  if (checker.isArrayType && checker.isArrayType(type)) {
    const args = checker.getTypeArguments(type);
    for (const t of args) {
      if (isAnyType(t)) record('type', symbolPath + '[]', originDecl);
    }
  }
  const preRecordTypeArgs = type.aliasTypeArguments || (type.typeArguments ?? []);
  for (let i = 0; i < preRecordTypeArgs.length; i++) {
    if (isAnyType(preRecordTypeArgs[i])) {
      record('type', symbolPath + `<${i}>`, originDecl);
    }
  }
  const id = type.id;
  if (id != null) {
    if (visited.has(id)) return;
    visited.add(id);
  }
  if (type.flags & ts.TypeFlags.UnionOrIntersection) {
    for (const t of type.types) walkType(t, symbolPath, depth + 1, originDecl);
    return;
  }
  if (checker.isArrayType && checker.isArrayType(type)) {
    const args = checker.getTypeArguments(type);
    for (const t of args) walkType(t, symbolPath + '[]', depth + 1, originDecl);
    return;
  }
  const typeArgs = type.aliasTypeArguments || (type.typeArguments ?? []);
  for (let i = 0; i < typeArgs.length; i++) {
    walkType(typeArgs[i], symbolPath + `<${i}>`, depth + 1, originDecl);
  }
  const sigGroups = [
    { kind: 'call', sigs: type.getCallSignatures ? type.getCallSignatures() : [] },
    { kind: 'construct', sigs: type.getConstructSignatures ? type.getConstructSignatures() : [] },
  ];
  for (const { kind, sigs } of sigGroups) {
    for (const sig of sigs) {
      for (const param of sig.getParameters()) {
        const decl = param.valueDeclaration ?? param.declarations?.[0];
        const pType = decl
          ? checker.getTypeOfSymbolAtLocation(param, decl)
          : checker.getDeclaredTypeOfSymbol(param);
        const sub = kind === 'construct'
          ? `${symbolPath}.new(${param.getName()})`
          : `${symbolPath}(${param.getName()})`;
        if (isAnyType(pType)) record('param', sub, decl ?? originDecl);
        else walkType(pType, sub, depth + 1, decl ?? originDecl);
      }
      const ret = sig.getReturnType();
      const retPath = kind === 'construct'
        ? `${symbolPath}.new=>return`
        : `${symbolPath}=>return`;
      if (isAnyType(ret)) record('return', retPath, sig.getDeclaration?.() ?? originDecl);
      else walkType(ret, retPath, depth + 1, sig.getDeclaration?.() ?? originDecl);
    }
  }
  if (type.getStringIndexType) {
    const sIdx = type.getStringIndexType();
    if (sIdx) {
      const sub = `${symbolPath}[string]`;
      if (isAnyType(sIdx)) record('index', sub, originDecl);
      else walkType(sIdx, sub, depth + 1, originDecl);
    }
  }
  if (type.getNumberIndexType) {
    const nIdx = type.getNumberIndexType();
    if (nIdx) {
      const sub = `${symbolPath}[number]`;
      if (isAnyType(nIdx)) record('index', sub, originDecl);
      else walkType(nIdx, sub, depth + 1, originDecl);
    }
  }
  const props = type.getProperties ? type.getProperties() : [];
  for (const prop of props) {
    const decl = prop.valueDeclaration ?? prop.declarations?.[0];
    if (!decl) continue;
    const mods = ts.getCombinedModifierFlags(decl);
    if (mods & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) continue;
    const pType = checker.getTypeOfSymbolAtLocation(prop, decl);
    const sub = `${symbolPath}.${prop.getName()}`;
    if (isAnyType(pType)) record('property', sub, decl);
    else walkType(pType, sub, depth + 1, decl);
  }
}
function walkExport(symbol, exportName, originDecl) {
  const decl = symbol.valueDeclaration ?? symbol.declarations?.[0] ?? originDecl;
  let declaredType;
  try {
    declaredType = checker.getDeclaredTypeOfSymbol(symbol);
  } catch {
    declaredType = undefined;
  }
  let valueType;
  if (decl) {
    try {
      valueType = checker.getTypeOfSymbolAtLocation(symbol, decl);
    } catch {
      valueType = undefined;
    }
  }
  if (declaredType) {
    if (isAnyType(declaredType)) record('export', exportName, decl);
    else walkType(declaredType, exportName, 0, decl);
  }
  if (valueType && valueType !== declaredType) {
    const savedVisited = visited;
    visited = new Set();
    if (isAnyType(valueType)) record('export', exportName + '.<value>', decl);
    else walkType(valueType, exportName + '.<value>', 0, decl);
    visited = savedVisited;
  }
}

for (const root of roots) {
  currentSubpath = root.subpath;
  visited = new Set();
  const sf = program.getSourceFile(root.file);
  if (!sf) {
    console.warn(`[audit] ⚠ Could not load source file: ${root.file}`);
    continue;
  }
  const moduleSymbol = checker.getSymbolAtLocation(sf);
  if (!moduleSymbol) continue;
  const exports = checker.getExportsOfModule(moduleSymbol);
  for (const exp of exports) walkExport(exp, exp.getName(), exp.declarations?.[0]);
}

function keyOf(f) {
  return [f.kind, f.file, f.symbolPath, f.snippet].join('|');
}
const distinctFindings = new Map();
for (const f of findings) {
  const k = keyOf(f);
  if (!distinctFindings.has(k)) {
    distinctFindings.set(k, { ...f, reachedFrom: new Set([f.subpath]) });
  } else {
    distinctFindings.get(k).reachedFrom.add(f.subpath);
  }
}

const classificationPath = resolve(here, 'snapshots', 'superdoc-root-classification.json');
const classification = existsSync(classificationPath)
  ? JSON.parse(readFileSync(classificationPath, 'utf8'))
  : { rows: [] };
const rootBucketByName = new Map(classification.rows.map((r) => [r.name, r.bucket]));

function topLevelSymbolFrom(symbolPath) {
  const m = symbolPath.match(/^([^.([<=]+)/);
  return m ? m[1] : null;
}

for (const f of distinctFindings.values()) {
  const buckets = new Set();
  if (f.reachedFrom.has('.')) {
    const top = topLevelSymbolFrom(f.symbolPath);
    const bucket = top ? rootBucketByName.get(top) : null;
    buckets.add(bucket ?? 'unknown-root-export');
  }
  f.rootBuckets = buckets;
}

const allowlistPath = resolve(here, 'deep-type-audit.allowlist.json');
const allowlist = existsSync(allowlistPath)
  ? JSON.parse(readFileSync(allowlistPath, 'utf8'))
  : { version: 1, generatedAt: null, entries: [] };
const allowlistByKey = new Map(allowlist.entries.map((e) => [e.key, e]));

const newFindings = [];
const remainingAllowlist = new Set(allowlistByKey.keys());
for (const [key, f] of distinctFindings) {
  if (allowlistByKey.has(key)) {
    remainingAllowlist.delete(key);
  } else {
    newFindings.push({ key, ...f });
  }
}
const staleAllowlistKeys = [...remainingAllowlist];

const supportedRootAllowlistPath = resolve(here, 'deep-type-audit.supported-root-allowlist.json');
const supportedRootAllowlist = existsSync(supportedRootAllowlistPath)
  ? JSON.parse(readFileSync(supportedRootAllowlistPath, 'utf8'))
  : { version: 1, generatedAt: null, entries: [] };
const supportedRootAllowlistByKey = new Map(supportedRootAllowlist.entries.map((e) => [e.key, e]));

const supportedRootFindings = new Map();
for (const [key, f] of distinctFindings) {
  if (f.rootBuckets.has('supported-root')) supportedRootFindings.set(key, f);
}
const newSupportedRoot = [];
const remainingSupportedRoot = new Set(supportedRootAllowlistByKey.keys());
for (const [key, f] of supportedRootFindings) {
  if (supportedRootAllowlistByKey.has(key)) {
    remainingSupportedRoot.delete(key);
  } else {
    newSupportedRoot.push({ key, ...f });
  }
}
const staleSupportedRootKeys = [...remainingSupportedRoot];

function classifyOwner(f) {
  if (f.owner === 'upstream') return 'upstream';
  if (f.file.includes('/stores/')) return 'tier-1-pinia';
  if (f.file.includes('super-toolbar')) return 'tier-2-toolbar';
  if (f.file.includes('trackChangesHelpers') || f.file.includes('fieldAnnotationHelpers')) return 'tier-3-helpers';
  if (f.file.endsWith('core/types/index.d.ts')) return 'tier-4-public-contract';
  if (f.file.endsWith('SuperConverter.d.ts') || f.file.endsWith('DocxZipper.d.ts')) return 'tier-4-public-contract';
  return 'tier-5-other';
}

if (doWrite) {
  if (doStrictSupportedRoot) {
    const sorted = [...supportedRootFindings.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const next = {
      version: 1,
      scope: 'supported-root',
      generatedAt: new Date().toISOString(),
      entries: sorted.map(([key, f]) => {
        const existing = supportedRootAllowlistByKey.get(key);
        return {
          key,
          kind: f.kind,
          symbolPath: f.symbolPath,
          file: f.file,
          line: f.line,
          snippet: f.snippet,
          owner: existing?.owner ?? classifyOwner(f),
          rationale: existing?.rationale ?? `auto-seeded from inventory (supported-root scope)`,
        };
      }),
    };
    writeFileSync(supportedRootAllowlistPath, JSON.stringify(next, null, 2) + '\n');
    console.log(`[audit] Wrote supported-root allowlist with ${next.entries.length} entries to ${relative(repoRoot, supportedRootAllowlistPath)}`);
    process.exit(0);
  }
  const sorted = [...distinctFindings.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const next = {
    version: 1,
    generatedAt: new Date().toISOString(),
    entries: sorted.map(([key, f]) => {
      const existing = allowlistByKey.get(key);
      return {
        key,
        kind: f.kind,
        symbolPath: f.symbolPath,
        file: f.file,
        line: f.line,
        snippet: f.snippet,
        owner: existing?.owner ?? classifyOwner(f),
        rationale: existing?.rationale ?? `auto-seeded from inventory`,
      };
    }),
  };
  writeFileSync(allowlistPath, JSON.stringify(next, null, 2) + '\n');
  console.log(`[audit] Wrote allowlist with ${next.entries.length} entries to ${relative(repoRoot, allowlistPath)}`);
  process.exit(0);
}

console.log(``);
console.log(`[audit] Findings: ${distinctFindings.size} distinct (owned, after dedup)`);
if (depthCapHits > 0) {
  console.log(`[audit] WARN: walker hit MAX_DEPTH=${MAX_DEPTH} cap ${depthCapHits} times; deep public types may be partially audited`);
}

const tieredFindings = [...distinctFindings.values()].map((f) => ({
  ...f,
  tier: classifyOwner(f),
}));
const tierCounts = {};
const fileCounts = {};
for (const f of tieredFindings) {
  tierCounts[f.tier] = (tierCounts[f.tier] ?? 0) + 1;
  fileCounts[f.file] = (fileCounts[f.file] ?? 0) + 1;
}
console.log(``);
console.log(`[audit] By tier:`);
for (const [k, v] of Object.entries(tierCounts).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${v.toString().padStart(5)}  ${k}`);
}
console.log(``);
console.log(`[audit] Top files:`);
for (const [k, v] of Object.entries(fileCounts).sort((a, b) => b[1] - a[1]).slice(0, 10)) {
  console.log(`  ${v.toString().padStart(5)}  ${k}`);
}

const entryCounts = {};
const rootBucketCounts = {};
for (const f of tieredFindings) {
  for (const e of f.reachedFrom) entryCounts[e] = (entryCounts[e] ?? 0) + 1;
  for (const b of f.rootBuckets) rootBucketCounts[b] = (rootBucketCounts[b] ?? 0) + 1;
}
console.log(``);
console.log(`[audit] By export entry (reachedFrom; one finding can count under several):`);
for (const [k, v] of Object.entries(entryCounts).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${v.toString().padStart(5)}  ${k}`);
}
console.log(``);
console.log(`[audit] By root bucket (only for findings reached from root '.'):`);
for (const [k, v] of Object.entries(rootBucketCounts).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${v.toString().padStart(5)}  ${k}`);
}

const tmpDir = resolve(repoRoot, 'tmp');
try {
  require('node:fs').mkdirSync(tmpDir, { recursive: true });
  const reportPath = join(tmpDir, 'deep-type-audit-attribution.json');
  const report = {
    generatedAt: new Date().toISOString(),
    totals: {
      distinct: distinctFindings.size,
      byTier: tierCounts,
      byEntry: entryCounts,
      byRootBucket: rootBucketCounts,
    },
    findings: tieredFindings.map((f) => ({
      kind: f.kind,
      file: f.file,
      line: f.line,
      symbolPath: f.symbolPath,
      snippet: f.snippet,
      tier: f.tier,
      reachedFrom: [...f.reachedFrom].sort(),
      rootBuckets: [...f.rootBuckets].sort(),
    })),
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(``);
  console.log(`[audit] Wrote attribution report: ${relative(repoRoot, reportPath)}`);
} catch (err) {
  console.warn(`[audit] WARN: could not write attribution report: ${err.message}`);
}

const haveAllowlist = existsSync(allowlistPath);
if (haveAllowlist) {
  console.log(``);
  console.log(`[audit] Allowlist: ${allowlist.entries.length} entries`);
  console.log(`[audit] New (not in allowlist): ${newFindings.length}`);
  console.log(`[audit] Stale (in allowlist, no longer present): ${staleAllowlistKeys.length}`);
  if (newFindings.length > 0) {
    console.log(``);
    console.log(`[audit] NEW FINDINGS:`);
    for (const f of newFindings.slice(0, 50)) {
      console.log(`  + [${f.owner}] ${f.kind}  ${f.symbolPath}`);
      console.log(`        ${f.file}:${f.line}`);
      console.log(`        ${f.snippet}`);
    }
    if (newFindings.length > 50) console.log(`  ... and ${newFindings.length - 50} more`);
  }
  if (staleAllowlistKeys.length > 0) {
    console.log(``);
    console.log(`[audit] STALE ALLOWLIST ENTRIES (fix landed; remove from allowlist):`);
    for (const k of staleAllowlistKeys.slice(0, 50)) {
      const e = allowlistByKey.get(k);
      console.log(`  - [${e.owner}] ${e.kind}  ${e.symbolPath}  (${e.file}:${e.line})`);
    }
    if (staleAllowlistKeys.length > 50) console.log(`  ... and ${staleAllowlistKeys.length - 50} more`);
  }
} else {
  console.log(``);
  console.log(`[audit] No broad allowlist present (deep-type-audit.allowlist.json).`);
  console.log(`[audit] The supported-root strict gate runs separately (--strict-supported-root); see the [supported-root] section below.`);
}

const haveSupportedRootAllowlist = existsSync(supportedRootAllowlistPath);
if (haveSupportedRootAllowlist) {
  console.log(``);
  console.log(`[audit] [supported-root] Allowlist (current debt): ${supportedRootAllowlist.entries.length} entries`);
  console.log(`[audit] [supported-root] Current findings: ${supportedRootFindings.size}`);
  console.log(`[audit] [supported-root] New (not in allowlist): ${newSupportedRoot.length}`);
  console.log(`[audit] [supported-root] Stale (in allowlist, drained): ${staleSupportedRootKeys.length}`);

  const offenderByFile = {};
  const offenderBySymbol = {};
  for (const f of supportedRootFindings.values()) {
    offenderByFile[f.file] = (offenderByFile[f.file] ?? 0) + 1;
    const top = (f.symbolPath.match(/^([^.([<=]+)/) ?? [])[1] ?? '?';
    offenderBySymbol[top] = (offenderBySymbol[top] ?? 0) + 1;
  }
  console.log(``);
  console.log(`[audit] [supported-root] Top offender files (drain targets):`);
  for (const [k, v] of Object.entries(offenderByFile).sort((a, b) => b[1] - a[1]).slice(0, 5)) {
    console.log(`  ${v.toString().padStart(5)}  ${k}`);
  }
  console.log(``);
  console.log(`[audit] [supported-root] Top offender root symbols:`);
  for (const [k, v] of Object.entries(offenderBySymbol).sort((a, b) => b[1] - a[1]).slice(0, 5)) {
    console.log(`  ${v.toString().padStart(5)}  ${k}`);
  }

  if (newSupportedRoot.length > 0) {
    console.log(``);
    console.log(`[audit] [supported-root] NEW FINDINGS (regression):`);
    for (const f of newSupportedRoot.slice(0, 50)) {
      console.log(`  + ${f.kind}  ${f.symbolPath}`);
      console.log(`        ${f.file}:${f.line}`);
      console.log(`        ${f.snippet}`);
    }
    if (newSupportedRoot.length > 50) console.log(`  ... and ${newSupportedRoot.length - 50} more`);
  }
  if (staleSupportedRootKeys.length > 0) {
    console.log(``);
    console.log(`[audit] [supported-root] STALE (drain landed; allowlist must shrink):`);
    for (const k of staleSupportedRootKeys.slice(0, 50)) {
      const e = supportedRootAllowlistByKey.get(k);
      console.log(`  - ${e.kind}  ${e.symbolPath}  (${e.file}:${e.line})`);
    }
    if (staleSupportedRootKeys.length > 50) console.log(`  ... and ${staleSupportedRootKeys.length - 50} more`);
  }
}

if (!doStrict && !doStrictSupportedRoot) {
  console.log(``);
  console.log(`[audit] PASS (report-only mode; pass --strict or --strict-supported-root to gate CI on findings)`);
  process.exit(0);
}

if (doStrictSupportedRoot) {
  if (!haveSupportedRootAllowlist && supportedRootFindings.size > 0) {
    console.log(``);
    console.log(`[audit] FAIL (--strict-supported-root): no supported-root allowlist exists yet but findings are present.`);
    console.log(`[audit] - To seed the allowlist, run: node deep-type-audit.mjs --pack --write --strict-supported-root`);
    process.exit(1);
  }
  if (haveSupportedRootAllowlist && (newSupportedRoot.length > 0 || staleSupportedRootKeys.length > 0)) {
    console.log(``);
    console.log(`[audit] FAIL (--strict-supported-root)`);
    console.log(`[audit] - The allowlist is current known debt, not accepted API. New entries are regressions.`);
    console.log(`[audit] - Stale entries mean a drain landed; the allowlist must shrink (run --write to regenerate).`);
    console.log(`[audit] - To accept an intentional new finding (rare), run: node deep-type-audit.mjs --pack --write --strict-supported-root`);
    process.exit(1);
  }
  if (!doStrict) {
    console.log(``);
    console.log(`[audit] PASS (--strict-supported-root)`);
    process.exit(0);
  }
}

if (haveAllowlist && (newFindings.length > 0 || staleAllowlistKeys.length > 0)) {
  console.log(``);
  console.log(`[audit] FAIL (--strict)`);
  console.log(`[audit] - To accept new findings (after intentional addition), run: node deep-type-audit.mjs --write`);
  console.log(`[audit] - To remove stale entries (after fix), run: node deep-type-audit.mjs --write`);
  process.exit(1);
}
if (!haveAllowlist && distinctFindings.size > 0) {
  console.log(``);
  console.log(`[audit] FAIL (--strict): no allowlist exists yet but findings are present.`);
  console.log(`[audit] - To seed the allowlist, run: node deep-type-audit.mjs --write`);
  process.exit(1);
}
console.log('[audit] PASS');
