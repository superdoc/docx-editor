#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const appDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixturesDirectory = 'public/fixtures';

function changedFixtures(): string[] {
  const porcelain = execFileSync(
    'git',
    ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', fixturesDirectory],
    { cwd: appDirectory, encoding: 'utf8' },
  );
  return porcelain
    .split('\0')
    .filter((entry) => entry.length > 3)
    .map((entry) => entry.slice(3))
    .sort();
}

function main(): number {
  const before = changedFixtures();
  if (before.length > 0) {
    console.error('check:fixtures compares a rebuild with the committed fixtures, but these differ before rebuilding:');
    for (const file of before) console.error(`  ${file}`);
    console.error('\nCommit or discard them, then run the check again.');
    return 1;
  }

  execFileSync('pnpm', ['run', 'generate:fixtures'], { cwd: appDirectory, stdio: ['ignore', 'ignore', 'inherit'] });

  const stale = changedFixtures();
  if (stale.length > 0) {
    console.error('Rebuilding the docs fixtures did not reproduce the committed bytes:');
    for (const file of stale) console.error(`  ${file}`);
    console.error(
      '\nThe rebuilt files are now in the working tree. If the builder change is intended, commit them.' +
        ' If a rebuild with no source change differs, the builder is not deterministic: pin what varies' +
        ' (zip entry dates, generated IDs, timestamps).',
    );
    return 1;
  }

  console.log('check:fixtures: pnpm generate:fixtures reproduces every committed fixture byte for byte.');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
