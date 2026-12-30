import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTestCommand } from './lib/test-command.mts';

const publicRoot = fileURLToPath(new URL('../', import.meta.url));
const orbitRoot = path.resolve(publicRoot, '../..');
const adapter = path.join(orbitRoot, 'scripts/public-editor-test-run.mjs');
const invocation = process.argv.slice(2);
const workspace = invocation[0] === '--workspace';
const explicitScope = invocation[0] === '--scope' ? invocation[1] : undefined;
if (workspace) invocation.shift();
if (explicitScope) invocation.splice(0, 2);
const [command, ...args] = invocation;
if (!command) throw new Error('Expected a SuperDoc package test command');
let [tool, toolArgs] = resolveTestCommand(command, args);
if (command === '--shell') {
  const [script, ...inputs] = args;
  if (!script) throw new Error('Expected a SuperDoc package shell command');
  if (process.platform === 'win32') {
    tool = process.env.ComSpec ?? 'cmd.exe';
    toolArgs = [
      '/d',
      '/s',
      '/c',
      [script, ...inputs.map((input) => '"' + input.replaceAll('"', '""') + '"')].join(' '),
    ];
  } else {
    tool = '/bin/sh';
    toolArgs = ['-c', script + ' "$@"', 'superdoc-package-test', ...inputs];
  }
}
const relative = path.relative(publicRoot, process.cwd());
if (relative.startsWith('..') || path.isAbsolute(relative))
  throw new Error('Package test must run in the public workspace');
const scope = explicitScope ?? (relative && !workspace ? relative.split(path.sep).join('/') + '/' : '');
const inOrbit = existsSync(path.join(publicRoot, '../test-suites/suite-homes.json'));
const nested = process.env.SUPERDOC_LOCAL_TEST_PROJECTION === orbitRoot;
const result =
  inOrbit && !nested
    ? spawnSync(process.execPath, [adapter, '--package-scope', scope, tool, ...toolArgs], { stdio: 'inherit' })
    : spawnSync(tool, toolArgs, { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? (result.signal ? 128 + constants.signals[result.signal] : 1);
