#!/usr/bin/env node

import { execFileSync, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const generatedDirectory = 'generated';
const writtenOutsideThisApp = new Set([`${generatedDirectory}/theme-token-index.json`]);

type GeneratedChange = { file: string; deleted: boolean };

function git(appDirectory: string, args: string[]): string {
  return execFileSync('git', args, { cwd: appDirectory, encoding: 'utf8' });
}

function changedGeneratedFiles(appDirectory: string): GeneratedChange[] {
  return git(appDirectory, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', generatedDirectory])
    .split('\0')
    .filter((entry) => entry.length > 3)
    .map((entry) => ({ file: entry.slice(3), deleted: entry.slice(0, 2) === ' D' }))
    .sort((left, right) => left.file.localeCompare(right.file));
}

function filesThisAppGenerates(appDirectory: string): string[] {
  return git(appDirectory, ['ls-files', '-z', '--', generatedDirectory])
    .split('\0')
    .filter((file) => file.length > 0 && !writtenOutsideThisApp.has(file));
}

export function checkGenerated(appDirectory: string): number {
  const before = changedGeneratedFiles(appDirectory);
  if (before.length > 0) {
    console.error(
      'check:generated compares a regeneration with the committed files, but these differ before regenerating:',
    );
    for (const { file } of before) console.error(`  ${file}`);
    console.error('\nCommit or discard them, then run the check again.');
    return 1;
  }

  for (const file of filesThisAppGenerates(appDirectory)) rmSync(join(appDirectory, file));

  const generator = spawnSync('pnpm', ['run', 'generate:reference'], {
    cwd: appDirectory,
    stdio: ['ignore', process.stderr.fd, 'inherit'],
  });
  if (generator.status !== 0) {
    git(appDirectory, ['checkout', 'HEAD', '--', generatedDirectory]);
    console.error(
      generator.error
        ? `check:generated could not run pnpm run generate:reference: ${generator.error.message}`
        : 'check:generated: pnpm run generate:reference failed. Its output is above. The committed generated files are restored.',
    );
    return 1;
  }

  const changes = changedGeneratedFiles(appDirectory);
  if (changes.length === 0) {
    console.log('check:generated: pnpm generate:reference reproduces every committed generated file byte for byte.');
    return 0;
  }

  const stale = changes.filter((change) => !change.deleted);
  const obsolete = changes.filter((change) => change.deleted);
  if (stale.length > 0) {
    console.error('These committed generated files are stale:');
    for (const { file } of stale) console.error(`  ${file}`);
    console.error(
      '\nThe regenerated files are now in the working tree. Commit them with the source change that produced them.' +
        ' If a regeneration with no source change differs, the generator is not deterministic.',
    );
  }
  if (obsolete.length > 0) {
    if (stale.length > 0) console.error('');
    console.error('generate:reference no longer writes these committed generated files:');
    for (const { file } of obsolete) console.error(`  ${file}`);
    console.error(
      '\nThey are now deleted in the working tree. Commit the deletion with the source change that stopped producing them.',
    );
  }
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = checkGenerated(process.cwd());
}
