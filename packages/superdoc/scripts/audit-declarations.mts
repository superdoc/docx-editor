#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { isRelocatedSharedCommonSpecifier, npmDistRoot as distRoot } from './build-output-paths.mts';
import { typeSurface } from './type-surface.config.mts';

const isInformational = process.argv.includes('--informational') || process.env.SUPERDOC_AUDIT_INFORMATIONAL === '1';
const isStrict = !isInformational;

if (!fs.existsSync(distRoot)) {
  console.error(`[audit-declarations] dist/ not found at ${distRoot}; run the build first.`);
  process.exit(1);
}

const RELOCATION_GUARD_PACKAGES = typeSurface.relocationGuardPackages;

const RULE1_ALLOWLIST = typeSurface.rule1Allowlist;

function isRule1Allowed(specifier: string, shimmedSet: Set<string>): boolean {
  if (RULE1_ALLOWLIST[specifier]) return true;
  if (shimmedSet.has(specifier)) return true;
  return false;
}

function collectDtsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectDtsFiles(fullPath));
      continue;
    }
    if (entry.name.endsWith('.d.ts') || entry.name.endsWith('.d.cts')) {
      files.push(fullPath);
    }
  }
  return files;
}

const PRIVATE_SPECIFIER_RE = /['"](@superdoc\/[^'"]+)['"]/g;
const PNPM_PATH_RE = /['"]([^'"]*node_modules\/\.pnpm\/[^'"]+)['"]/g;
const SHIM_DECLARED_MODULE_RE = /declare module ['"]([^'"]+)['"]/g;
const SHARED_COMMON_SPECIFIER_RE = /(?:from\s*|import\(\s*)['"]([^'"]*shared\/common[^'"]*)['"]/g;

const privateSpecifierFindings = new Map<string, Set<string>>();
const pnpmPathFindings = new Map<string, Set<string>>();
const sharedCommonFindings = new Map<string, Set<string>>();
const shimmedModules = new Set<string>();

function addFinding(findings: Map<string, Set<string>>, file: string, value: string): void {
  let values = findings.get(file);
  if (!values) {
    values = new Set();
    findings.set(file, values);
  }
  values.add(value);
}

const internalShimsPath = path.join(distRoot, '_internal-shims.d.ts');
const internalShimsPresent = fs.existsSync(internalShimsPath);
if (internalShimsPresent) {
  const shimContent = fs.readFileSync(internalShimsPath, 'utf8');
  for (const match of shimContent.matchAll(SHIM_DECLARED_MODULE_RE)) {
    shimmedModules.add(match[1]);
  }
}

const dtsFiles = collectDtsFiles(distRoot);

for (const file of dtsFiles) {
  const rel = path.relative(distRoot, file);
  if (rel === '_internal-shims.d.ts') continue;

  const content = fs.readFileSync(file, 'utf8');

  for (const match of content.matchAll(PRIVATE_SPECIFIER_RE)) {
    const specifier = match[1];
    if (isRule1Allowed(specifier, shimmedModules)) continue;
    addFinding(privateSpecifierFindings, rel, specifier);
  }

  for (const match of content.matchAll(SHARED_COMMON_SPECIFIER_RE)) {
    const specifier = match[1];
    if (isRelocatedSharedCommonSpecifier(specifier, file)) continue;
    addFinding(sharedCommonFindings, rel, specifier);
  }

  for (const match of content.matchAll(PNPM_PATH_RE)) {
    const fullPath = match[1];
    addFinding(pnpmPathFindings, rel, fullPath);
  }
}

const totalPrivateFiles = privateSpecifierFindings.size;
const totalPrivateOccurrences = [...privateSpecifierFindings.values()].reduce((sum, set) => sum + set.size, 0);
const totalPnpmFiles = pnpmPathFindings.size;
const totalPnpmOccurrences = [...pnpmPathFindings.values()].reduce((sum, set) => sum + set.size, 0);

const relocatedInShim = RELOCATION_GUARD_PACKAGES.filter((pkg) =>
  [...shimmedModules].some((mod) => mod === pkg || mod.startsWith(pkg + '/')),
);

console.log('[audit-declarations] Declaration surface audit');
console.log('='.repeat(72));
console.log(`Scanned: ${dtsFiles.length} declaration files under ${path.relative(process.cwd(), distRoot)}/`);
console.log();

const violations: string[] = [];

if (totalPrivateFiles > 0) {
  violations.push('private-specifiers');
  console.log(
    `FAIL  Private @superdoc/* specifiers: ${totalPrivateFiles} files / ${totalPrivateOccurrences} occurrences`,
  );
  const distinctSpecifiers = new Set<string>();
  for (const set of privateSpecifierFindings.values()) {
    for (const s of set) distinctSpecifiers.add(s);
  }
  console.log(`      distinct: ${[...distinctSpecifiers].sort().join(', ')}`);
} else {
  console.log('OK    Private @superdoc/* specifiers: none');
}

if (totalPnpmFiles > 0) {
  violations.push('pnpm-paths');
  console.log(`FAIL  Package-manager-internal paths: ${totalPnpmFiles} files / ${totalPnpmOccurrences} occurrences`);
} else {
  console.log('OK    Package-manager-internal paths: none');
}

if (relocatedInShim.length > 0) {
  violations.push('relocated-in-shim');
  console.log(`FAIL  Relocated packages reappeared in _internal-shims.d.ts: ${relocatedInShim.join(', ')}`);
  console.log(
    '      These packages have dedicated relocation rules in ensure-types.mts and must not fall back to ambient any shims.',
  );
} else {
  console.log(`OK    Relocated packages do not appear in shim file (${RELOCATION_GUARD_PACKAGES.length} guarded)`);
}

if (sharedCommonFindings.size > 0) {
  violations.push('unrelocated-shared-common');
  console.log(
    `FAIL  Unrelocated shared/common specifiers (ensure-types must rewrite each to a .js declaration under dist/shared/common/, or packed consumers cannot resolve it): ${sharedCommonFindings.size} files`,
  );
  for (const [file, specifiers] of [...sharedCommonFindings].sort()) {
    console.log(`      ${file}: ${[...specifiers].sort().join(', ')}`);
  }
} else {
  console.log('OK    shared/common specifiers: all resolve to dist/shared/common declarations');
}

if (internalShimsPresent && shimmedModules.size > 0) {
  console.log();
  console.log(
    `INFO  _internal-shims.d.ts declares ${shimmedModules.size} module${shimmedModules.size === 1 ? '' : 's'}:`,
  );
  for (const mod of [...shimmedModules].sort()) {
    console.log(`        ${mod}`);
  }
  console.log(
    '      These types are not on the public surface today. Tightening the surface (relocate, publish, or remove) shrinks this list.',
  );
}

console.log();
console.log('='.repeat(72));

if (violations.length === 0) {
  console.log('No FAIL-level findings. Declaration surface is clean against current rules.');
  process.exit(0);
}

console.log(`FAIL findings: ${violations.join(', ')}`);
console.log();

if (isStrict) {
  console.log('Exiting non-zero (strict mode is the default since SD-2859).');
  console.log('Review the findings above for the violated declaration-surface rules.');
  console.log(
    'Pass --informational (or SUPERDOC_AUDIT_INFORMATIONAL=1) to opt out for local iteration on a known leak.',
  );
  process.exit(1);
}

console.log('Exiting zero (informational mode).');
console.log('Review the findings above for the violated declaration-surface rules.');
process.exit(0);
