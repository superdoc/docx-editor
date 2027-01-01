#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { cdnDistRoot } from './build-output-paths.mts';

const packageRoot = path.resolve(import.meta.dirname, '..');
const script = path.resolve(packageRoot, '../../scripts/audit-publish-artifact.mts');
const result = spawnSync(process.execPath, [script, cdnDistRoot, '--label', 'superdoc-cdn'], {
  cwd: packageRoot,
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
