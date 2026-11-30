#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const stages = [
  {
    name: 'contract-parity',
    cwd: REPO_ROOT,
    cmd: 'pnpm',
    args: ['exec', 'tsx', 'packages/document-api/scripts/check-contract-parity.ts'],
    blurb:
      'Operation IDs, operation/member maps, and runtime API shape must agree. ' +
      'Fast; runs first so contract drift fails before slower stages.',
  },
  {
    name: 'contract-outputs',
    cwd: REPO_ROOT,
    cmd: 'pnpm',
    args: ['exec', 'tsx', 'packages/document-api/scripts/check-contract-outputs.ts'],
    blurb:
      'Schemas and agent artifacts built in memory and compared to the contract; ' +
      'no need to run `pnpm run generate:docapi` first.',
  },
  {
    name: 'documented-operations',
    cwd: REPO_ROOT,
    cmd: 'pnpm',
    args: ['exec', 'tsx', 'packages/document-api/scripts/check-documented-operations.ts'],
    blurb:
      'Every operation the contract defines is rendered by the documentation ' +
      'site, and the site documents nothing the contract omits. Regenerates ' +
      'the reference model, so this is the longest stage.',
  },
];

const HR = '='.repeat(72);
const start = Date.now();

let failed = null;
for (const [i, s] of stages.entries()) {
  console.log('');
  console.log(HR);
  console.log(`[${i + 1}/${stages.length}] ${s.name}`);
  console.log(s.blurb);
  console.log(HR);
  const result = spawnSync(s.cmd, s.args, { cwd: s.cwd, stdio: 'inherit' });
  if (result.status !== 0) {
    failed = { stage: s.name, status: result.status ?? 1 };
    break;
  }
}

const elapsed = ((Date.now() - start) / 1000).toFixed(1);
console.log('');
console.log(HR);
if (failed) {
  console.log(`FAIL: stage "${failed.stage}" exited ${failed.status} (after ${elapsed}s)`);
  console.log('');
  console.log('Re-run the failing stage directly to iterate:');
  const failedStage = stages.find((s) => s.name === failed.stage);
  if (failedStage) {
    console.log(`  cd ${failedStage.cwd}`);
    console.log(`  ${failedStage.cmd} ${failedStage.args.join(' ')}`);
  }
  process.exit(failed.status);
} else {
  console.log(`PASS: ${stages.length} stages, ${elapsed}s`);
}
