import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isRecord } from '../lib/object-guards.mts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

async function readRepoFile(relativePath: string): Promise<string> {
  return readFile(path.join(REPO_ROOT, relativePath), 'utf8');
}

test('vue-demi stays out of the published package graph', async () => {
  const lock = await readRepoFile('pnpm-lock.yaml');
  assert.equal(
    lock.includes('vue-demi'),
    false,
    'vue-demi is back in the lockfile: a consumer install will exit 1 on pnpm 11 ' +
      'until the build script is approved. It arrives via Pinia 2, so check the pinia catalog entry.',
  );
});

test('the pinia catalog stays on a major without a vue-demi dependency', async () => {
  const catalog = await readRepoFile('pnpm-workspace.yaml');

  const entry = catalog.match(/^\s*pinia:\s*(\S+)/m);
  assert.ok(entry, 'no pinia catalog entry in pnpm-workspace.yaml');
  const major = Number.parseInt(entry[1].replace(/^\D+/, ''), 10);
  assert.ok(
    major >= 3,
    `pinia is pinned at ${entry[1]}; Pinia 2 depends on vue-demi, whose install script ` +
      'makes a fresh consumer install exit 1 on pnpm 11.',
  );
});

test('the published vue range admits the pinia peer requirement', async () => {
  const manifest: unknown = JSON.parse(await readRepoFile('packages/superdoc/package.json'));
  const vueRange = isRecord(manifest) && isRecord(manifest.dependencies) ? manifest.dependencies.vue : undefined;

  assert.ok(typeof vueRange === 'string', 'superdoc no longer declares a vue dependency');
  const floor = vueRange.replace(/^\D+/, '');
  const [major, minor, patch] = floor.split('.').map((part) => Number.parseInt(part, 10));
  assert.ok(
    major > 3 || (major === 3 && (minor > 5 || (minor === 5 && patch >= 11))),
    `superdoc advertises vue ${vueRange}, below pinia 3's ^3.5.11 peer requirement. ` +
      'Consumers on the excluded versions would install with an unmet-peer warning.',
  );
});
