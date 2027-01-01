import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTestCommand } from './lib/test-command.mts';

const args = process.argv.slice(2);
const pnpmCommand = 'pnpm';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliAvailable = existsSync(path.join(repoRoot, 'apps/cli/package.json'));
const sdkAvailable = existsSync(path.join(repoRoot, 'packages/sdk/package.json'));

function run(command: string, commandArgs: string[]): number {
  const [tool, args] = resolveTestCommand(command, commandArgs);
  const result = spawnSync(tool, args, { stdio: 'inherit' });
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

if (args.length === 0) {
  const layoutContractsExitCode = run(pnpmCommand, ['run', 'test:layout-contracts']);
  if (layoutContractsExitCode !== 0) process.exit(layoutContractsExitCode);
}

const vitestExitCode = run(process.execPath, [
  path.join(repoRoot, 'scripts/test-superdoc-command.mts'),
  pnpmCommand,
  'exec',
  'vp',
  'test',
  'run',
  ...args,
]);

const bunTestExitCode = run(pnpmCommand, [
  '-r',
  '--parallel',
  '--filter',
  '@superdoc/document-api',
  '--filter',
  '@superdoc/layout-engine',
  '--filter',
  '@superdoc/common',
  'test',
]);

if (vitestExitCode !== 0) {
  process.exit(vitestExitCode);
}
if (bunTestExitCode !== 0) {
  process.exit(bunTestExitCode);
}

if (args.length === 0 && sdkAvailable) {
  const sdkScriptsExitCode = run(pnpmCommand, ['--prefix', 'packages/sdk', 'run', 'test:scripts']);
  if (sdkScriptsExitCode !== 0) {
    process.exit(sdkScriptsExitCode);
  }
}

if (args.length === 0 && cliAvailable && sdkAvailable) {
  const documentApiSmokeExitCode = run(pnpmCommand, [
    '--silent',
    '--filter',
    '@superdoc-testing/document-api-smoke',
    'test',
  ]);
  if (documentApiSmokeExitCode !== 0) {
    process.exit(documentApiSmokeExitCode);
  }
}
