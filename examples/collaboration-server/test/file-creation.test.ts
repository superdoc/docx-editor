import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Doc, applyUpdate, encodeStateAsUpdate } from 'yjs';
import { createFileRoomStore } from '../src/storage/file.ts';

const room = 'sd2/v2.1/atomic-file';
const identity = { attemptId: 'attempt', sourceSha256: '1'.repeat(64), principal: 'writer' };

test('file-backed creation follows overridden public storage methods', () => {
  const file = createFileRoomStore(tmpdir());
  assert.ok(file.coordination);
  assert.ok(file.creation);
  const withLoad = Object.assign(Object.create(file) as typeof file, { load: file.load.bind(file) });
  const withStore = Object.assign(Object.create(file) as typeof file, { store: file.store.bind(file) });
  for (const store of [withLoad, withStore, { ...file }]) {
    assert.equal(store.coordination, undefined);
    assert.equal(store.creation, undefined);
  }
  assert.ok(file.coordination);
  assert.ok(file.creation);
});

async function runChild(
  action: 'publish' | 'legacy',
  directory: string,
  attempt: typeof identity & { generation: string },
) {
  const script = fileURLToPath(new URL('./fixtures/file-creation-process.ts', import.meta.url));
  const child = spawn(process.env.SUPERDOC_NODE_EXECUTABLE ?? process.execPath, ['--import', 'tsx', script, action, directory, room, JSON.stringify(attempt)], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (buffer) => {
    err += buffer.toString();
  });
  const [code] = await once(child, 'exit');
  return { code, err };
}

test('a file room survives process death between staging its bytes and publishing its outcome', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'sd5723-file-create-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const first = createFileRoomStore(directory);
  const initial = await first.coordination!.open(room);
  const attempt = { ...identity, generation: initial.generation };
  assert.equal((await first.creation!.reserve(room, attempt)).status, 'staging');
  const crashed = await runChild('publish', directory, attempt);
  assert.equal(crashed.code, 75, crashed.err);
  const file = join(directory, (await readdir(directory))[0]!);
  assert.ok((await readdir(file)).some((name) => name.endsWith('.prepared')));
  const store = createFileRoomStore(directory);
  assert.equal(await store.load(room), null);
  assert.equal((await store.creation!.inspect(room, attempt)).status, 'staging');
  assert.equal((await store.creation!.reserve(room, { ...attempt, attemptId: 'other' })).status, 'conflict');
  assert.equal((await store.creation!.reserve(room, { ...attempt, principal: 'other' })).status, 'conflict');
  assert.equal(await store.creation!.admitLegacyWrite(room, attempt.generation), false);
  const seed = new Doc();
  seed.getText('body').insert(0, 'complete seed');
  const prepared = encodeStateAsUpdate(seed);
  const won = await store.creation!.publish(room, attempt, prepared);
  assert.equal(won.status, 'committed');
  assert.ok(won.published);
  const second = createFileRoomStore(directory);
  const retry = await second.creation!.publish(room, attempt, prepared);
  assert.equal(retry.status, 'committed');
  assert.equal(retry.commitId, won.commitId);
  assert.equal(retry.published, false);
  assert.equal((await second.creation!.inspect(room, { ...attempt, sourceSha256: '2'.repeat(64) })).status, 'occupied');
  const loaded = await second.coordination!.open(room);
  const doc = new Doc();
  applyUpdate(doc, loaded.state!);
  assert.equal(doc.getText('body').toString(), 'complete seed');
  let edit: Uint8Array = new Uint8Array();
  doc.on('update', (value) => {
    edit = value;
  });
  doc.transact(() => {
    doc.getText('body').insert(13, ' and later edit');
    doc.getMap('media').set('image', new Uint8Array(8 * 1024 * 1024));
  });
  await second.coordination!.append!(room, attempt.generation, loaded.revision, edit);
  const restored = createFileRoomStore(directory);
  const late = await restored.creation!.publish(room, attempt, prepared);
  assert.equal(late.status, 'committed');
  assert.equal(late.commitId, won.commitId);
  assert.equal(late.published, false);
  assert.ok(!(await readdir(file)).some((name) => name.endsWith('.prepared')));
  const fresh = new Doc();
  applyUpdate(fresh, (await restored.load(room))!);
  assert.equal(fresh.getText('body').toString(), 'complete seed and later edit');
  await restored.delete(room);
  assert.equal((await restored.creation!.publish(room, attempt, prepared)).status, 'reset');
  assert.deepEqual(await readdir(file), ['generation']);
  assert.equal(await restored.load(room), null);
  seed.destroy();
  doc.destroy();
  fresh.destroy();
});

test('a file store fences delayed legacy writes across a competing reservation and its publication', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'sd5723-file-reserve-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = createFileRoomStore(directory);
  const { generation, revision } = await store.coordination!.open(room);
  const attempt = { ...identity, generation };
  const departed = await runChild('legacy', directory, attempt);
  assert.equal(departed.code, 0, departed.err);
  assert.equal((await store.creation!.reserve(room, attempt)).status, 'staging');
  const doc = new Doc();
  doc.getText('body').insert(0, 'winner');
  const state = encodeStateAsUpdate(doc);
  const legacy = () => store.coordination!.append!(room, generation, revision, state, { firstLegacyWrite: true });
  await assert.rejects(legacy(), /superseded/);
  assert.equal(await store.load(room), null);
  await store.creation!.publish(room, attempt, state);
  await assert.rejects(legacy(), /superseded/);
  assert.equal((await store.creation!.inspect(room, attempt)).status, 'committed');
  doc.destroy();
});

test('an expired file reservation yields to an ordinary first writer', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'sd5723-file-expiry-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = createFileRoomStore(directory);
  const { generation } = await store.coordination!.open(room);
  const attempt = { ...identity, generation };
  const initialTime = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: initialTime });
  assert.equal((await store.creation!.reserve(room, attempt)).status, 'staging');
  t.mock.timers.setTime(initialTime + 24 * 60 * 60 * 1_000 + 1);
  assert.equal((await store.creation!.inspect(room, attempt)).status, 'available');
  assert.equal(await store.creation!.admitLegacyWrite(room, generation), true);
  assert.equal((await store.creation!.inspect(room, attempt)).status, 'conflict');
  assert.equal((await store.creation!.reserve(room, attempt)).status, 'conflict');
  await store.delete(room);
});
