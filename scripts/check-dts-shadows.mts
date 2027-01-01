#!/usr/bin/env node
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const SCAN = 'packages';

const ALLOWLIST_PREFIXES: string[] = [];

function* walk(dir: string): Generator<string> {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (entry.name === 'node_modules') continue;
    if (entry.name === 'dist') continue;
    if (entry.name === 'generated') continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else if (entry.isFile()) yield p;
  }
}

const violations: string[] = [];
for (const file of walk(join(ROOT, SCAN))) {
  if (!file.endsWith('.d.ts')) continue;
  const ts = file.replace(/\.d\.ts$/, '.ts');
  try {
    statSync(ts);
  } catch {
    continue;
  }
  const rel = relative(ROOT, file).split(sep).join('/');
  if (ALLOWLIST_PREFIXES.some((p) => rel.startsWith(p))) continue;
  violations.push(rel);
}

const print = (s: string): boolean => process.stdout.write(`${s}\n`);

if (violations.length === 0) {
  print('check-dts-shadows: OK');
  process.exit(0);
}

print(`check-dts-shadows: ${violations.length} violation(s)`);
print('');
print(`Hand-written .d.ts files next to .ts source override TypeScript's`);
print('source inference and silently drift from the implementation.');
print('');
print('Either delete the .d.ts so TypeScript reads the .ts source directly,');
print('or, if this package intentionally needs source-side declaration');
print('shadows for its declaration build, add the package prefix to');
print('ALLOWLIST_PREFIXES in this script with a reason. See SD-2922.');
print('');
for (const v of violations) print(`  ${v}`);
process.exit(1);
