import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const native = spawnSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['exec', 'vp', 'test', 'run', ...args], {
  cwd: path.join(root, 'packages/layout-engine/layout-bridge'),
  stdio: 'inherit',
});
if (native.error) throw native.error;
if (native.status !== 0) process.exit(native.status ?? 1);

if (args.length === 0) {
  const source = spawnSync(
    process.execPath,
    [path.join(root, 'scripts/test-layout-contracts.mts'), '--suite', 'layout-bridge'],
    {
      cwd: root,
      stdio: 'inherit',
    },
  );
  if (source.error) throw source.error;
  process.exit(source.status ?? 1);
}
