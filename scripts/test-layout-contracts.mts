import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registered = ['layout-contracts', 'layout-bridge', 'dom-painters'];
const args = process.argv.slice(2);
let suites = registered;
if (args[0] === '--suite') {
  const selected = args[1];
  if (!registered.includes(selected)) throw new Error(`Unknown public layout source suite: ${selected}`);
  suites = [selected];
  args.splice(0, 2);
}

const inOrbit = existsSync(path.join(root, '../../scripts/public-layout-contracts.mjs'));
const suiteRoot = inOrbit ? path.resolve(root, '../test-suites') : path.join(root, 'test-suites');
for (const suite of suites) {
  if (!existsSync(path.join(suiteRoot, suite))) {
    throw new Error(`Missing ${inOrbit ? 'canonical' : 'exported'} test-suites/${suite} source suite`);
  }
}

if (inOrbit) {
  for (const suite of suites) {
    const result = spawnSync(process.execPath, [path.join(suiteRoot, 'run.mjs'), suite, ...args], {
      cwd: suiteRoot,
      stdio: 'inherit',
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
} else {
  const result = spawnSync(
    'bun',
    ['test', '--conditions=source', '--isolate', ...suites.map((suite) => `./test-suites/${suite}`), ...args],
    { cwd: root, stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}
