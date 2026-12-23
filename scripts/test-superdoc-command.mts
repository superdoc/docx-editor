import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTestCommand } from './lib/test-command.mts';

const root = fileURLToPath(new URL('../', import.meta.url));
const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error('Expected a SuperDoc test command');
const inOrbit = existsSync(path.resolve(root, '../test-suites/suite-homes.json'));
const adapter = path.resolve(root, '../../scripts/public-editor-test-run.mjs');
const [tool, toolArgs] = resolveTestCommand(command, args);
const packageProjection = process.env.SUPERDOC_LOCAL_TEST_PROJECTION === path.resolve(root, '../..');
const result = inOrbit
  ? spawnSync(process.execPath, [adapter, ...(packageProjection ? ['--editor-only'] : []), tool, ...toolArgs], {
      cwd: root,
      stdio: 'inherit',
    })
  : spawnSync(tool, toolArgs, { cwd: root, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? (result.signal ? 128 + constants.signals[result.signal] : 1);
