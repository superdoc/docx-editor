#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { isObjectRecord, isPlainObject } from '../src/helpers/object-guards.ts';
import { resolvePackageOutputPath } from './build-output-paths.mts';

const packageRoot = path.resolve(import.meta.dirname, '..');
const packageJson: unknown = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
const packageExports = isPlainObject(packageJson) && isPlainObject(packageJson.exports) ? packageJson.exports : {};

const RUNTIME_ONLY_ALLOWLIST: Record<string, string> = {};

const ASSET_EXTENSIONS = new Set(['.css', '.json']);

function entryAllowlistedAsset(value: unknown): boolean {
  if (typeof value === 'string') return ASSET_EXTENSIONS.has(path.extname(value));
  return false;
}

function entryHasTypes(value: unknown): boolean {
  return collectTypesTargets(value).length > 0;
}

function collectTypesTargets(value: unknown): string[] {
  if (!isPlainObject(value)) return [];
  if (typeof value.types === 'string') return [value.types];
  if (!isObjectRecord(value.types)) return [];
  return Object.values(value.types).filter((target) => typeof target === 'string');
}

const violations: Array<{ subpath: string; reason: string }> = [];
for (const [subpath, value] of Object.entries(packageExports)) {
  if (subpath === '.') continue;
  if (entryAllowlistedAsset(value)) continue;
  if (RUNTIME_ONLY_ALLOWLIST[subpath]) continue;

  if (!entryHasTypes(value)) {
    violations.push({ subpath, reason: 'missing `types` field in conditional exports' });
    continue;
  }
  for (const target of collectTypesTargets(value)) {
    if (!fs.existsSync(resolvePackageOutputPath(target))) {
      violations.push({ subpath, reason: `\`types\` target does not exist: ${target}` });
    }
  }
}

if (violations.length > 0) {
  console.error('[check-export-coverage] package.json exports without resolvable types:');
  for (const { subpath, reason } of violations) {
    console.error(`  - ${subpath}: ${reason}`);
  }
  console.error('Add a `types` field, classify as an asset, or add to RUNTIME_ONLY_ALLOWLIST with a reason.');
  process.exit(1);
}

const totalChecked = Object.keys(packageExports).length;
console.log(
  `[check-export-coverage] ✓ ${totalChecked} exports entries all carry resolvable types or asset/legacy classification`,
);
