#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const tsconfigPath = path.resolve(__dirname, '..', 'tsconfig.json');
const typeSurface = require('./type-surface.config.cjs');

const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8'));
const tsconfigIncludes = new Set(tsconfig.include || []);

const relocationIncludes = typeSurface.relocations.flatMap((r) => r.tsconfigIncludes);
const expected = new Set([...typeSurface.baseTsconfigIncludes, ...relocationIncludes]);

const missing = [...expected].filter((entry) => !tsconfigIncludes.has(entry));
const stale = [...tsconfigIncludes].filter((entry) => !expected.has(entry));

let failed = false;

if (missing.length > 0) {
  failed = true;
  console.error('[check-tsconfig-type-surface] tsconfig.json `include` is missing entries required by type-surface.config.cjs:');
  for (const entry of missing) {
    const owner = typeSurface.relocations.find((r) => r.tsconfigIncludes.includes(entry));
    const reason = owner ? `required by ${owner.pkg}` : 'foundational base include';
    console.error(`  - ${entry}  (${reason})`);
  }
}

if (stale.length > 0) {
  failed = true;
  console.error('[check-tsconfig-type-surface] tsconfig.json `include` has entries not declared in type-surface.config.cjs:');
  for (const entry of stale) {
    console.error(`  - ${entry}  (stale - remove from tsconfig.json or add to baseTsconfigIncludes / a relocation)`);
  }
}

if (failed) {
  console.error('Update packages/superdoc/tsconfig.json or packages/superdoc/scripts/type-surface.config.cjs so the two stay in sync.');
  process.exit(1);
}

console.log(`[check-tsconfig-type-surface] ✓ tsconfig.json mirrors ${expected.size} type-surface include paths exactly`);
