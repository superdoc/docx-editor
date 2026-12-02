#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { isObjectRecord, isPlainObject } from '../src/helpers/object-guards.ts';
import { npmDistRoot as distRoot, resolvePackageOutputPath } from './build-output-paths.mts';

const packageRoot = path.resolve(import.meta.dirname, '..');

if (!fs.existsSync(distRoot)) {
  console.error('[report-declaration-reachability] dist/ not found; run the build first.');
  process.exit(1);
}

const packageJsonPath = path.join(packageRoot, 'package.json');
const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

let packageJson: Record<string, unknown>;
try {
  const parsed: unknown = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  packageJson = isPlainObject(parsed) ? parsed : {};
} catch (err) {
  console.error(`[report-declaration-reachability] cannot read package.json: ${errorMessage(err)}`);
  process.exit(1);
}

const packageName = String(packageJson.name);
const exportsMap = isObjectRecord(packageJson.exports) ? packageJson.exports : {};

function collectTypesTargets(value: unknown): string[] {
  if (!isObjectRecord(value)) return [];
  if (typeof value.types === 'string') return [value.types];
  if (!isObjectRecord(value.types)) return [];
  return Object.values(value.types).filter((target) => typeof target === 'string');
}

const selfPackageTypeMap = new Map<string, string>();
for (const [subpath, value] of Object.entries(exportsMap)) {
  const [target] = collectTypesTargets(value);
  if (!target) continue;
  selfPackageTypeMap.set(subpath, resolvePackageOutputPath(target));
}

const typedExports: Array<{ subpath: string; target: string }> = [];
for (const [subpath, value] of Object.entries(exportsMap)) {
  for (const targetPath of collectTypesTargets(value)) {
    const target = resolvePackageOutputPath(targetPath);
    if (!fs.existsSync(target)) {
      console.error(`[report-declaration-reachability] exports['${subpath}'].types target missing: ${targetPath}`);
      process.exit(1);
    }
    typedExports.push({ subpath, target });
  }
}

if (typedExports.length === 0) {
  console.error('[report-declaration-reachability] package.json has no typed exports; nothing to walk.');
  process.exit(1);
}

function findDtsFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) findDtsFiles(full, acc);
    else if (entry.name.endsWith('.d.ts') || entry.name.endsWith('.d.cts')) acc.push(full);
  }
  return acc;
}
const allDtsFiles = findDtsFiles(distRoot);
const allDtsSet = new Set(allDtsFiles);

const SPECIFIER_RE = /(?:from\s+|import\(\s*)['"]([^'"]+)['"]/g;

function resolveRelative(spec: string, fromFile: string): string | null {
  const base = path.resolve(path.dirname(fromFile), spec);
  if ((base.endsWith('.d.ts') || base.endsWith('.d.cts')) && fs.existsSync(base)) return base;
  if (base.endsWith('.js')) {
    for (const ext of ['.d.ts', '.d.cts']) {
      const cand = base.slice(0, -3) + ext;
      if (fs.existsSync(cand)) return cand;
    }
  }
  if (base.endsWith('.ts')) {
    for (const ext of ['.d.ts', '.d.cts']) {
      const cand = base.slice(0, -3) + ext;
      if (fs.existsSync(cand)) return cand;
    }
  }
  const indexCand = path.join(base, 'index.d.ts');
  if (fs.existsSync(indexCand)) return indexCand;
  const dtsCand = `${base}.d.ts`;
  if (fs.existsSync(dtsCand)) return dtsCand;
  return null;
}

function resolveSelfPackage(spec: string): string | null {
  if (!spec.startsWith(packageName)) return null;
  const remainder = spec.slice(packageName.length);
  const subpath = remainder === '' ? '.' : `.${remainder}`;
  return selfPackageTypeMap.get(subpath) || null;
}

function resolveSpecifier(spec: string, fromFile: string): string | null {
  if (spec.startsWith('.')) return resolveRelative(spec, fromFile);
  if (spec.startsWith(packageName)) return resolveSelfPackage(spec);
  return null;
}

const visited = new Set<string>();
const queue = typedExports.map((e) => e.target);
for (const start of queue) visited.add(start);

for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
  let content: string;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (err) {
    console.error(`[report-declaration-reachability] cannot read ${file}: ${errorMessage(err)}`);
    process.exit(1);
  }
  for (const match of content.matchAll(SPECIFIER_RE)) {
    const resolved = resolveSpecifier(match[1], file);
    if (!resolved) continue;
    if (visited.has(resolved)) continue;
    visited.add(resolved);
    queue.push(resolved);
  }
}

const reachableInDist = [...visited].filter((f) => allDtsSet.has(f));

const PRIVATE_DECLARATION_DIRECTORIES = ['superdoc/src/stores/'];
const toDistPath = (file: string): string => path.relative(distRoot, file).split(path.sep).join('/');
const reachablePrivate = reachableInDist
  .map(toDistPath)
  .filter((file) => PRIVATE_DECLARATION_DIRECTORIES.some((directory) => file.startsWith(directory)))
  .sort();
const total = allDtsFiles.length;
const reachable = reachableInDist.length;
const pct = total === 0 ? 0 : ((reachable / total) * 100).toFixed(1);

function bucket(file: string): string {
  const rel = path.relative(distRoot, file).split(path.sep);
  return rel[0] || '<root>';
}
const totalsByBucket = new Map<string, number>();
const reachableByBucket = new Map<string, number>();
for (const f of allDtsFiles) totalsByBucket.set(bucket(f), (totalsByBucket.get(bucket(f)) || 0) + 1);
for (const f of reachableInDist) reachableByBucket.set(bucket(f), (reachableByBucket.get(bucket(f)) || 0) + 1);

console.log('[report-declaration-reachability] SD-2952 step 3: declaration reachability');
console.log('='.repeat(72));
console.log(`Reachable declarations: ${reachable} / ${total} (${pct}%) from ${typedExports.length} typed exports`);
console.log();
console.log('Per top-level dist bucket (reachable / total):');
const buckets = [...new Set([...totalsByBucket.keys(), ...reachableByBucket.keys()])].sort();
for (const b of buckets) {
  const r = reachableByBucket.get(b) || 0;
  const t = totalsByBucket.get(b) || 0;
  const bp = t === 0 ? '0.0' : ((r / t) * 100).toFixed(1);
  console.log(`  ${b.padEnd(20)} ${String(r).padStart(5)} / ${String(t).padStart(5)} (${bp}%)`);
}
console.log();

if (reachablePrivate.length > 0) {
  console.error(
    `[report-declaration-reachability] Private declarations are reachable from the published types (PRIVATE_DECLARATION_DIRECTORIES: ${PRIVATE_DECLARATION_DIRECTORIES.join(', ')}):`,
  );
  for (const file of reachablePrivate) console.error(`  ${file}`);
  process.exit(1);
}
console.log(
  `No declaration under ${PRIVATE_DECLARATION_DIRECTORIES.join(', ')} is reachable from the published types.`,
);
