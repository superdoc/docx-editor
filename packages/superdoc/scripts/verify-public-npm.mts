#!/usr/bin/env node

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(script: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(PACKAGE_ROOT, 'scripts', script)], {
      cwd: PACKAGE_ROOT,
      env: process.env,
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0 && signal === null) {
        resolve();
        return;
      }
      reject(new Error(`${script} exited with ${code ?? signal ?? 'unknown'}`));
    });
  });
}

async function settle(scripts: string[]): Promise<void> {
  const results = await Promise.allSettled(scripts.map((script) => run(script)));
  const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason);
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, 'Multiple public npm verification checks failed');
}

await run('check-tsconfig-type-surface.mts');
await run('ensure-types.mts');
await run('link-engine-styles.mts');
await run('verify-public-facade-emit.mts');
await settle([
  'audit-npm-bundle.mts',
  'smoke-npm-whiteboard.mts',
  'audit-collaboration-upgrade-engine.mts',
  'audit-declarations.mts',
  'check-export-coverage.mts',
  'check-private-core.mts',
  'report-declaration-reachability.mts',
  'audit-public-output.mts',
]);
