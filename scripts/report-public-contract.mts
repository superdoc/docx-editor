#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from './lib/object-guards.mts';

type ContractBucket = 'supported' | 'legacy' | 'legacyRaw' | 'asset' | 'deprecated';

export interface ContractEntry {
  subpath: string;
  tier: unknown;
  note?: unknown;
}

export type PublicContract = Partial<Record<ContractBucket, ContractEntry[]>>;

const BUCKETS: readonly ContractBucket[] = ['supported', 'legacy', 'legacyRaw', 'asset', 'deprecated'];

export const PUBLIC_DIR_PREFIX = './dist/superdoc/src/public/';
export const PUBLIC_LEGACY_PREFIX = './dist/superdoc/src/public/legacy/';

const BUCKET_TO_TIER: Record<ContractBucket, string> = {
  supported: 'supported',
  legacy: 'legacy',
  legacyRaw: 'legacy-raw',
  asset: 'asset',
  deprecated: 'deprecated',
};

export function resolveTypesPaths(entry: unknown): string[] {
  if (typeof entry === 'string') return [entry];
  if (isRecord(entry)) {
    const t = entry.types;
    if (typeof t === 'string') return [t];
    if (isRecord(t)) {
      const out: string[] = [];
      if (typeof t.import === 'string') out.push(t.import);
      if (typeof t.require === 'string' && !out.includes(t.require)) out.push(t.require);
      return out;
    }
  }
  return [];
}

export function validatePublicContract(publicContract: PublicContract, exportsMap: Record<string, unknown>): string[] {
  const failures: string[] = [];
  const fail = (msg: string) => failures.push(msg);

  const tiers: Array<[ContractBucket, ContractEntry[]]> = [
    ['supported', publicContract.supported ?? []],
    ['legacy', publicContract.legacy ?? []],
    ['legacyRaw', publicContract.legacyRaw ?? []],
    ['asset', publicContract.asset ?? []],
    ['deprecated', publicContract.deprecated ?? []],
  ];

  const subpathTier = new Map<string, ContractBucket>();
  for (const [bucket, entries] of tiers) {
    const expectedTierValue = BUCKET_TO_TIER[bucket];
    for (const e of entries) {
      if (subpathTier.has(e.subpath)) {
        fail(`subpath "${e.subpath}" appears in multiple tiers: ${subpathTier.get(e.subpath)} and ${bucket}`);
      } else {
        subpathTier.set(e.subpath, bucket);
      }
      if (e.tier !== expectedTierValue) {
        fail(`entry "${e.subpath}" in publicContract.${bucket} has tier="${e.tier}"; expected "${expectedTierValue}"`);
      }
    }
  }

  const exportSubpaths = new Set(Object.keys(exportsMap));
  const contractSubpaths = new Set(subpathTier.keys());

  for (const s of exportSubpaths) {
    if (!contractSubpaths.has(s)) {
      fail(
        `MISSING contract entry: package.json#exports has "${s}" but it is not in publicContract.* - add to a tier with a routing note.`,
      );
    }
  }

  for (const s of contractSubpaths) {
    if (!exportSubpaths.has(s)) {
      fail(
        `STALE contract entry: publicContract has "${s}" but package.json#exports does not list it - remove from publicContract or restore the export.`,
      );
    }
  }

  for (const e of publicContract.supported ?? []) {
    if (!exportsMap[e.subpath]) continue;
    const paths = resolveTypesPaths(exportsMap[e.subpath]);
    if (paths.length === 0) {
      fail(`supported "${e.subpath}": no types field on the exports entry`);
      continue;
    }
    for (const t of paths) {
      if (!t.startsWith(PUBLIC_DIR_PREFIX)) {
        fail(`supported "${e.subpath}": types resolve to "${t}" - expected to route through ${PUBLIC_DIR_PREFIX}**`);
      } else if (t.startsWith(PUBLIC_LEGACY_PREFIX)) {
        fail(
          `supported "${e.subpath}": types resolve to "${t}" under ${PUBLIC_LEGACY_PREFIX}** - supported entries must not route through the legacy facade`,
        );
      }
    }
  }

  for (const e of publicContract.legacy ?? []) {
    if (!exportsMap[e.subpath]) continue;
    const paths = resolveTypesPaths(exportsMap[e.subpath]);
    if (paths.length === 0) {
      fail(`legacy "${e.subpath}": no types field on the exports entry`);
      continue;
    }
    for (const t of paths) {
      if (!t.startsWith(PUBLIC_LEGACY_PREFIX)) {
        fail(`legacy "${e.subpath}": types resolve to "${t}" - expected to route through ${PUBLIC_LEGACY_PREFIX}**`);
      }
    }
  }

  for (const e of publicContract.legacyRaw ?? []) {
    fail(`legacyRaw "${e.subpath}": raw legacy subpaths are not allowed in superdoc@2`);
    if (!exportsMap[e.subpath]) continue;
    for (const t of resolveTypesPaths(exportsMap[e.subpath])) {
      if (t.startsWith(PUBLIC_DIR_PREFIX)) {
        fail(
          `legacyRaw "${e.subpath}": types resolve to "${t}" under ${PUBLIC_DIR_PREFIX}** - remove the raw legacy entry`,
        );
      }
    }
  }

  return failures;
}

const HR = '='.repeat(72);

function printReport(publicContract: PublicContract, exportsMap: Record<string, unknown>): void {
  const exportSubpaths = new Set(Object.keys(exportsMap));
  const supported = publicContract.supported ?? [];
  const legacy = publicContract.legacy ?? [];
  const legacyRaw = publicContract.legacyRaw ?? [];
  const asset = publicContract.asset ?? [];
  const deprecated = publicContract.deprecated ?? [];
  const contractSubpaths = new Set(
    [...supported, ...legacy, ...legacyRaw, ...asset, ...deprecated].map((e) => e.subpath),
  );

  const printTier = (name: string, entries: readonly ContractEntry[]) => {
    console.log('');
    console.log(`## ${name} (${entries.length})`);
    if (entries.length === 0) {
      console.log('  (none)');
      return;
    }
    for (const e of entries) {
      console.log(`  ${e.subpath.padEnd(28)}  ${e.note || ''}`);
    }
  };

  console.log(HR);
  console.log('SuperDoc public type contract');
  console.log(HR);
  console.log('');
  console.log('Tier definitions live in:');
  console.log('  packages/superdoc/scripts/type-surface.config.cjs (publicContract)');
  console.log('');
  console.log(`Total exports in package.json: ${exportSubpaths.size}`);
  console.log(`Total entries in publicContract: ${contractSubpaths.size}`);

  printTier('Supported', supported);
  printTier('Legacy (curated through src/public/legacy/**)', legacy);
  printTier('Legacy-raw (removed; must stay empty)', legacyRaw);
  printTier('Asset (non-type)', asset);
  printTier('Deprecated', deprecated);

  const failures = validatePublicContract(publicContract, exportsMap);
  console.log('');
  console.log(HR);
  console.log('Validator status (read-only here; run with --check to gate)');
  console.log(HR);
  if (failures.length === 0) {
    console.log('OK: all tier invariants satisfied.');
  } else {
    console.log(`${failures.length} drift item(s) detected:`);
    for (const f of failures) console.log(`  - ${f}`);
    console.log('');
    console.log('Run `node scripts/report-public-contract.mts --check` to fail on these.');
  }
  console.log('');
}

function runCheck(publicContract: PublicContract, exportsMap: Record<string, unknown>): void {
  const failures = validatePublicContract(publicContract, exportsMap);
  if (failures.length === 0) {
    const exportCount = Object.keys(exportsMap).length;
    const contractCount = BUCKETS.reduce((n, k) => n + (publicContract[k]?.length ?? 0), 0);
    console.log(HR);
    console.log('public-contract tier discipline: PASS');
    console.log(HR);
    console.log(`${exportCount} exports / ${contractCount} contract entries.`);
    process.exit(0);
  }

  console.error(HR);
  console.error('public-contract tier discipline: FAIL');
  console.error(HR);
  for (const f of failures) console.error(`  - ${f}`);
  console.error('');
  console.error('Tier definitions: packages/superdoc/scripts/type-surface.config.cjs (publicContract).');
  console.error('Read-only inspection: `pnpm report:public:superdoc` (without --check).');
  process.exit(1);
}

function parseEntries(value: unknown, bucket: ContractBucket): ContractEntry[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new TypeError(`publicContract.${bucket} must be an array.`);
  return value.map((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.subpath !== 'string') {
      throw new TypeError(`publicContract.${bucket} has an entry without a string subpath.`);
    }
    return { subpath: entry.subpath, tier: entry.tier, note: entry.note };
  });
}

function parsePublicContract(value: unknown): PublicContract {
  const contract: PublicContract = {};
  for (const bucket of BUCKETS) {
    const entries = parseEntries(isRecord(value) ? value[bucket] : undefined, bucket);
    if (entries) contract[bucket] = entries;
  }
  return contract;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const require = createRequire(import.meta.url);

  const config: unknown = require(resolve(REPO_ROOT, 'packages/superdoc/scripts/type-surface.config.cjs'));
  const pkg: unknown = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/superdoc/package.json'), 'utf8'));

  const rawContract = isRecord(config) ? config.publicContract : undefined;
  if (!rawContract) {
    console.error('FAIL: publicContract not exported from type-surface.config.cjs');
    process.exit(1);
  }
  const publicContract = parsePublicContract(rawContract);

  const rawExports = isRecord(pkg) ? pkg.exports : undefined;
  const exportsMap = isRecord(rawExports) ? rawExports : {};
  const args = new Set(process.argv.slice(2));

  if (args.has('--check')) {
    runCheck(publicContract, exportsMap);
  } else {
    printReport(publicContract, exportsMap);
  }
}
