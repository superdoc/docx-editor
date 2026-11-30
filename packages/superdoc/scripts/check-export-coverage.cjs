#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const packageRoot = path.resolve(__dirname, '..');
const { resolvePackageOutputPath } = require('./build-output-paths.cjs');
const packageJson = require(path.join(packageRoot, 'package.json'));

const RUNTIME_ONLY_ALLOWLIST = {};

const ASSET_EXTENSIONS = new Set(['.css', '.json']);

function entryAllowlistedAsset(value) {
  if (typeof value === 'string') return ASSET_EXTENSIONS.has(path.extname(value));
  return false;
}

function entryHasTypes(value) {
  return collectTypesTargets(value).length > 0;
}

function collectTypesTargets(value) {
  if (typeof value !== 'object' || value === null) return [];
  if (typeof value.types === 'string') return [value.types];
  if (typeof value.types !== 'object' || value.types === null) return [];
  return Object.values(value.types).filter((target) => typeof target === 'string');
}

const violations = [];
for (const [subpath, value] of Object.entries(packageJson.exports || {})) {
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

const totalChecked = Object.keys(packageJson.exports || {}).length;
console.log(`[check-export-coverage] ✓ ${totalChecked} exports entries all carry resolvable types or asset/legacy classification`);
