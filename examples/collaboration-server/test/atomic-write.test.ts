import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, open, readFile, rm, stat, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAtomicWriter } from '../src/storage/atomic-write.ts';

test('a reopened writer syncs the existing directory ancestry before it acknowledges the write', {
  skip: process.platform === 'win32',
}, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'sd5723-atomic-write-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const ancestor = await open(directory, 'r');
  const { dev, ino } = await ancestor.stat();
  const originalSync = ancestor.sync;
  const prototype = Reflect.getPrototypeOf(ancestor);
  await ancestor.close();
  assert.ok(prototype && 'sync' in prototype && typeof prototype.sync === 'function');
  let ancestorSyncs = 0;
  t.mock.method(prototype as Pick<FileHandle, 'sync'>, 'sync', async function (this: FileHandle) {
    const stats = await this.stat();
    if (stats.dev === dev && stats.ino === ino && ++ancestorSyncs === 1) {
      throw new Error('ancestor sync interrupted');
    }
    await originalSync.call(this);
  });

  const store = join(directory, 'new', 'store');
  const target = join(store, 'room.yjs');
  const bytes = Buffer.from('test room');
  const write = createAtomicWriter(store);
  await assert.rejects(write(target, bytes), /ancestor sync interrupted/);
  await assert.rejects(readFile(target), { code: 'ENOENT' });
  const reopened = createAtomicWriter(store);
  await reopened(target, bytes);
  assert.equal(ancestorSyncs, 2);
  assert.deepEqual(await readFile(target), bytes);
  await reopened(target, Buffer.from('next revision'));
  assert.equal(ancestorSyncs, 2);
});

test(
  'a provisioned store works through unreadable ancestors while missing paths remain uncreated',
  { skip: process.platform === 'win32' || process.getuid?.() === 0 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'sd5723-traverse-ancestor-'));
    t.after(async () => {
      await chmod(directory, 0o700);
      await rm(directory, { recursive: true, force: true });
    });
    const store = join(directory, 'store');
    await mkdir(store);
    const target = join(store, 'room.yjs');
    const bytes = Buffer.from('test room');
    for (const mode of [0o100, 0o300]) {
      await chmod(directory, mode);
      await createAtomicWriter(store)(target, bytes);
      assert.deepEqual(await readFile(target), bytes);
    }
    const missing = join(directory, 'unprovisioned', 'store');
    await assert.rejects(createAtomicWriter(missing)(join(missing, 'room.yjs'), bytes), { code: 'EACCES' });
    await assert.rejects(stat(join(directory, 'unprovisioned')), { code: 'ENOENT' });
  },
);
