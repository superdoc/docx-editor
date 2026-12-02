#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { npmDistRoot } from './build-output-paths.mts';

const packageRoot = path.resolve(import.meta.dirname, '..');
const script = path.resolve(packageRoot, '../../scripts/audit-publish-artifact.mts');
const result = spawnSync(process.execPath, [script, npmDistRoot, '--label', 'superdoc-dist', '--superdoc'], {
  cwd: packageRoot,
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
