#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { isPlainObject } from '../src/helpers/object-guards.ts';
import { typeSurface } from './type-surface.config.mts';

const tsconfigPath = path.resolve(import.meta.dirname, '..', 'tsconfig.json');

const tsconfig: unknown = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8'));
const configuredIncludes: unknown[] =
  isPlainObject(tsconfig) && Array.isArray(tsconfig.include) ? tsconfig.include : [];
const tsconfigIncludes = new Set(configuredIncludes.filter((entry) => typeof entry === 'string'));

const relocationIncludes = typeSurface.relocations.flatMap((r) => r.tsconfigIncludes);
const expected = new Set([...typeSurface.baseTsconfigIncludes, ...relocationIncludes]);

const missing = [...expected].filter((entry) => !tsconfigIncludes.has(entry));
const stale = [...tsconfigIncludes].filter((entry) => !expected.has(entry));

let failed = false;

if (missing.length > 0) {
  failed = true;
  console.error(
    '[check-tsconfig-type-surface] tsconfig.json `include` is missing entries required by type-surface.config.mts:',
  );
  for (const entry of missing) {
    const owner = typeSurface.relocations.find((r) => r.tsconfigIncludes.includes(entry));
    const reason = owner ? `required by ${owner.pkg}` : 'foundational base include';
    console.error(`  - ${entry}  (${reason})`);
  }
}

if (stale.length > 0) {
  failed = true;
  console.error(
    '[check-tsconfig-type-surface] tsconfig.json `include` has entries not declared in type-surface.config.mts:',
  );
  for (const entry of stale) {
    console.error(`  - ${entry}  (stale - remove from tsconfig.json or add to baseTsconfigIncludes / a relocation)`);
  }
}

if (failed) {
  console.error(
    'Update packages/superdoc/tsconfig.json or packages/superdoc/scripts/type-surface.config.mts so the two stay in sync.',
  );
  process.exit(1);
}

console.log(
  `[check-tsconfig-type-surface] ✓ tsconfig.json mirrors ${expected.size} type-surface include paths exactly`,
);
