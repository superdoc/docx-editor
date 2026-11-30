#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { collectPathFilters, matchesSomething } from './lib/workflow-path-filters.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflowDir = path.join(repoRoot, '.github', 'workflows');

function trackedFiles() {
  const out = execFileSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' });
  return out.split('\n').filter(Boolean);
}

function main() {
  const files = trackedFiles();
  const workflows = readdirSync(workflowDir)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort();

  const dead = [];
  const unreadable = [];
  for (const name of workflows) {
    const relative = path.posix.join('.github/workflows', name);
    const source = readFileSync(path.join(workflowDir, name), 'utf8');
    const { entries, unparsed } = collectPathFilters(source);
    for (const { glob, line } of entries) {
      if (!matchesSomething(glob, files)) dead.push({ relative, line, glob });
    }
    for (const { line, text } of unparsed) unreadable.push({ relative, line, text });
  }

  if (unreadable.length > 0) {
    console.error('Unreadable workflow path filters (recognized syntax this guard cannot parse):\n');
    for (const { relative, line, text } of unreadable) {
      console.error(`  ${relative}:${line}  ${text}`);
    }
    console.error(
      '\nTeach scripts/lib/workflow-path-filters.mjs this shape, or rewrite the ' +
        'filter in a form it reads. An unparsed filter cannot be checked.',
    );
    process.exit(1);
  }

  if (dead.length > 0) {
    console.error('Dead workflow path filters (match nothing in the tracked tree):\n');
    for (const { relative, line, glob } of dead) {
      console.error(`  ${relative}:${line}  ${glob}`);
    }
    console.error(
      `\n${dead.length} dead filter${dead.length === 1 ? '' : 's'}. ` +
        'Repoint each at the path that replaced it, or remove it. A filter that ' +
        'matches nothing makes its workflow silently unreachable.',
    );
    process.exit(1);
  }

  console.log(
    `check:workflow-paths — ${workflows.length} workflows, every path filter resolves to tracked files.`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
) {
  main();
}
