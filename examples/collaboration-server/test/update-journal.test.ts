import assert from 'node:assert/strict';
import fs, { chmod, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { Doc, Skip, applyUpdate, decodeUpdate, encodeStateAsUpdate } from 'yjs';
import { createFileRoomStore } from '../src/storage/file.ts';
import { appendIntegrated } from '../src/storage/pending-updates.ts';
import { createSqliteRoomStore } from '../src/storage/sqlite.ts';
import { connect, interruptDirectorySync, startServer, waitFor } from './helpers.ts';

test('a bulk journal edit remains one packet across disjoint and overlapping pending changes', () => {
  const author = new Doc();
  const restored = new Doc();
  const paragraphs = author.getMap<string>('paragraphs');
  const edits: Uint8Array[] = [];
  author.on('update', (update: Uint8Array) => edits.push(update));
  for (let index = 0; index < 128; index++) paragraphs.set(String(index), 'Paragraph ' + index);
  const bulk = encodeStateAsUpdate(author);

  const disjoint: Uint8Array[] = [];
  appendIntegrated(bulk, new Map([[restored.clientID, [{ clock: 0, len: 1 }]]]), undefined, disjoint);
  assert.equal(disjoint.length, 1);
  assert.equal(disjoint[0], bulk);

  const covered = [];
  for (let clock = 0; clock < edits.length; clock += 2) {
    applyUpdate(restored, edits[clock]!);
    covered.push({ clock, len: 1 });
  }
  const overlapping: Uint8Array[] = [];
  appendIntegrated(bulk, new Map([[author.clientID, covered]]), undefined, overlapping);
  assert.equal(overlapping.length, 1);
  const savedClocks = decodeUpdate(overlapping[0]!).structs
    .filter((struct) => !(struct instanceof Skip))
    .map((struct) => struct.id.clock);
  assert.deepEqual(savedClocks, covered.map(({ clock }) => clock + 1));
  applyUpdate(restored, overlapping[0]!);
  assert.deepEqual(restored.getMap('paragraphs').toJSON(), paragraphs.toJSON());
  assert.deepEqual(encodeStateAsUpdate(restored), bulk);
  author.destroy();
  restored.destroy();
});

async function sqliteWriteUpperBound(db: DatabaseSync, filename: string) {
  const wal = (await stat(filename + '-wal')).size;
  const frames = Number(db.prepare('PRAGMA wal_checkpoint(FULL)').get()?.checkpointed);
  const pageSize = Number(db.prepare('PRAGMA page_size').get()?.page_size);
  return wal + frames * pageSize;
}

const room = 'sd2/v2.1/journal';
async function directoryFor(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'sd5723-journal-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

for (const kind of ['file', 'sqlite'] as const) {
  test(`${kind} persists thirty spaced edits without rewriting existing media`, async (t) => {
    const directory = await directoryFor(t);
    const filename = join(directory, 'rooms.sqlite');
    const storage = kind === 'file' ? createFileRoomStore(directory) : await createSqliteRoomStore(filename);
    const coordination = storage.coordination!;
    const initial = await coordination.open(room);
    const seed = new Doc();
    const media = new Uint8Array(2 * 1024 * 1024).fill(127);
    seed.getMap('media').set('image', media);
    const saved = await coordination.commit(room, initial.generation, encodeStateAsUpdate(seed));
    const server = await startServer(t, { storageDirectory: directory, roomStore: storage });
    const peer = await connect(server, room);
    assert.deepEqual(peer.document.getMap('media').get('image'), media);
    const db = kind === 'sqlite' ? new DatabaseSync(filename) : undefined;
    db?.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const files = kind === 'file' ? join(directory, (await readdir(directory))[0]!) : undefined;
    const base = files
      ? join(
          files,
          (await readdir(files)).find((entry) => entry.endsWith('.base'))!,
        )
      : undefined;
    const before = base && (await stat(base));
    let revision = saved.revision!;
    for (let index = 0; index < 30; index++) {
      peer.document.getText('body').insert(index, 'x');
      const deadline = Date.now() + 5_000;
      let durable = await coordination.read(room, 'metadata');
      while (durable.revision! <= revision && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        durable = await coordination.read(room, 'metadata');
      }
      assert.ok(durable.revision! > revision, `edit ${index} reached disk before the next edit`);
      revision = durable.revision!;
    }
    let bytes = 0;
    if (files && base && before) {
      const after = await stat(base);
      assert.equal(after.ino, before.ino);
      assert.equal(after.mtimeMs, before.mtimeMs);
      for (const entry of await readdir(files)) {
        if (entry.endsWith('.edit')) bytes += (await stat(join(files, entry))).blocks * 512;
      }
    } else {
      bytes = await sqliteWriteUpperBound(db!, filename);
      assert.equal(db!.prepare('SELECT count(*) AS n FROM room_updates').get()?.n, 30);
    }
    assert.ok(bytes > 0 && bytes / 30 <= 256 * 1024, `durable write cost ${bytes} bytes for 30 edits`);
    t.diagnostic(`${bytes} storage bytes for 30 short edits`);
    const fresh = new Doc();
    applyUpdate(fresh, (await storage.load(room))!);
    assert.equal(fresh.getText('body').toString(), 'x'.repeat(30));
    assert.deepEqual(fresh.getMap('media').get('image'), media);
    peer.leave();
    await server.server.destroy();
    fresh.destroy();
    seed.destroy();
    db?.close();
    if ('close' in storage && typeof storage.close === 'function') storage.close();
  });

  test(`${kind} retains a deletion and a lagging reader across checkpoint, restart and reset`, async (t) => {
    const directory = await directoryFor(t);
    const filename = join(directory, 'rooms.sqlite');
    const reopen = async () => (kind === 'file' ? createFileRoomStore(directory) : createSqliteRoomStore(filename));
    const store = await reopen();
    const coordination = store.coordination!;
    const initial = await coordination.open(room);
    const author = new Doc();
    let update: Uint8Array | undefined;
    author.on('update', (value: Uint8Array) => {
      update = value;
    });
    const body = author.getText('body');
    author.transact(() => {
      author.getMap('media').set('image', new Uint8Array(2 * 1024 * 1024).fill(127));
      body.insert(0, 'DELETE');
    });
    let revision = (await coordination.append!(room, initial.generation, initial.revision, update!)).revision!;
    const files = kind === 'file' ? join(directory, (await readdir(directory))[0]!) : undefined;
    const base = files
      ? join(
          files,
          (await readdir(files)).find((entry) => entry.endsWith('.base'))!,
        )
      : undefined;
    const before = base && (await stat(base));
    const db = kind === 'sqlite' ? new DatabaseSync(filename) : undefined;
    db?.exec(`
      PRAGMA wal_checkpoint(TRUNCATE);
      CREATE TRIGGER base_rewrite_during_short_edits BEFORE UPDATE OF state ON room_snapshots
      BEGIN SELECT RAISE(ABORT, 'a short edit rewrote the media checkpoint'); END;
    `);
    body.delete(0, 6);
    revision = (await coordination.append!(room, initial.generation, revision, update!)).revision!;
    for (let i = 0; i < 257; i++) {
      body.insert(i, 'a');
      revision = (await coordination.append!(room, initial.generation, revision, update!)).revision!;
    }
    if (base && before) {
      const after = await stat(base);
      assert.equal(after.ino, before.ino);
      assert.equal(after.mtimeMs, before.mtimeMs);
      const packedName = (await readdir(files!)).find((name) => name.endsWith('.pack'));
      assert.ok(packedName);
      const packed = await stat(join(files!, packedName));
      assert.ok(packed.size < 32 * 1024);
      t.diagnostic(`sealed 256 edits in ${packed.size} bytes with unchanged ${after.size}-byte media checkpoint`);
    } else {
      db!.exec('DROP TRIGGER base_rewrite_during_short_edits');
      const bytes = await sqliteWriteUpperBound(db!, filename);
      assert.ok(bytes / 258 < 256 * 1024);
      t.diagnostic(`${bytes} WAL and checkpoint bytes (upper bound) over 258 edits including the sealed tail`);
      db!.close();
    }
    if ('close' in store && typeof store.close === 'function') store.close();
    const second = await reopen();
    const reader = new Doc();
    const latest = await second.coordination!.read(room, { generation: initial.generation, revision: 0 });
    applyUpdate(reader, latest.state!);
    assert.equal(reader.getText('body').toString(), 'a'.repeat(257));
    if (kind === 'file') {
      const journal = join(directory, (await readdir(directory))[0]!);
      const live = await readdir(journal);
      assert.equal(live.filter((entry) => entry.endsWith('.base')).length, 1);
      assert.ok(live.filter((entry) => entry.endsWith('.edit')).length < 4);
      const generation = (await readFile(join(journal, 'generation'), 'utf8')).replace('initial:', '');
      const orphan = `${generation}.2.${update!.byteLength}.edit`;
      await writeFile(join(journal, orphan), update!);
      const recovered = await second.coordination!.open(room);
      assert.equal(recovered.revision, latest.revision);
      assert.ok(!(await readdir(journal)).includes(orphan));
    } else {
      const db = new DatabaseSync(filename);
      assert.ok(Number(db.prepare('SELECT count(*) AS n FROM room_updates').get()?.n) < 4);
      db.close();
    }
    author.transact(() => {
      body.delete(1, body.length - 1);
      author.getMap('media').set('replacement', new Uint8Array(8 * 1024 * 1024));
    });
    const full = await second.coordination!.append!(room, initial.generation, revision, update!);
    const late = await second.coordination!.read(room, { generation: initial.generation, revision: revision - 2 });
    assert.equal(late.revision, full.revision);
    applyUpdate(reader, late.state!);
    assert.equal(reader.getText('body').toString(), 'a');
    assert.equal((reader.getMap('media').get('replacement') as Uint8Array).byteLength, 8 * 1024 * 1024);
    await second.delete(room);
    const reset = await second.coordination!.open(room);
    assert.notEqual(reset.generation, initial.generation);
    assert.equal(reset.state, null);
    await assert.rejects(second.coordination!.append!(room, initial.generation, revision, update!), /reset/);
    assert.equal(await second.load(room), null);
    reader.destroy();
    author.destroy();
    if ('close' in second && typeof second.close === 'function') second.close();
  });
}

for (const kind of ['file', 'sqlite'] as const) {
  test(`${kind} journals each blocked change once, including when its dependency finally arrives`, async (t) => {
    const directory = await directoryFor(t);
    const store = kind === 'file' ? createFileRoomStore(directory) : await createSqliteRoomStore(join(directory, 'rooms.sqlite'));
    const written: number[] = [];
    const coordination = store.coordination!;
    const append = coordination.append!;
    coordination.append = async (roomName, generation, revision, update) => {
      if (update) written.push(update.byteLength);
      return append(roomName, generation, revision, update);
    };
    const server = await startServer(t, { storageDirectory: directory, roomStore: store });
    const local = await server.server.openDirectConnection(room);
    const author = new Doc();
    const updates: Uint8Array[] = [];
    author.on('update', (update: Uint8Array) => updates.push(update));
    const media = new Uint8Array(512 * 1024).fill(19);
    const text = author.getText('body');
    text.insert(0, 'prefix');
    author.getMap('media').set('photo', media);
    text.insert(6, ' first');
    text.insert(12, ' second');
    text.delete(1, 2);
    text.delete(2, 1);
    for (const index of [1, 3, 2, 4, 5]) await local.transact((doc) => applyUpdate(doc, updates[index]!));
    const fresh = new Doc();
    applyUpdate(fresh, (await store.load(room))!);
    applyUpdate(fresh, updates[0]!);
    await local.transact((doc) => applyUpdate(doc, updates[0]!));
    assert.ok(written[0]! >= media.byteLength);
    assert.ok(written.length > 1 && written.slice(1).every((bytes) => bytes < 256), JSON.stringify(written));
    assert.deepEqual(fresh.getMap('media').get('photo'), media);
    assert.equal(fresh.getText('body').toString(), text.toString());
    assert.deepEqual(encodeStateAsUpdate(fresh), encodeStateAsUpdate(author));
    await local.disconnect();
    await server.server.destroy();
    fresh.destroy();
    author.destroy();
    if ('close' in store && typeof store.close === 'function') store.close();
  });

  test(`${kind} persists dependency-buffered inserts and deletes before the dependency arrives`, async (t) => {
    const directory = await directoryFor(t);
    const store = kind === 'file' ? createFileRoomStore(directory) : await createSqliteRoomStore(join(directory, 'rooms.sqlite'));
    const server = await startServer(t, { storageDirectory: directory, roomStore: store });
    const local = await server.server.openDirectConnection(room);
    const author = new Doc();
    const changes: Uint8Array[] = [];
    author.on('update', (update: Uint8Array) => changes.push(update));
    const text = author.getText('body');
    text.insert(0, 'first');
    text.insert(5, ' second');
    text.delete(0, 5);
    await local.transact((document) => applyUpdate(document, changes[1]!));
    await local.transact((document) => applyUpdate(document, changes[2]!));
    await local.transact((document) => document.getMap('control').set('independent', true));
    const persisted = await store.load(room);
    assert.ok(persisted);
    const fresh = new Doc();
    applyUpdate(fresh, persisted);
    assert.equal(fresh.getText('body').toString(), '');
    applyUpdate(fresh, changes[0]!);
    assert.equal(fresh.getText('body').toString(), ' second');
    assert.equal(fresh.getMap('control').get('independent'), true);
    await local.disconnect();
    await server.server.destroy();
    author.destroy();
    fresh.destroy();
    if ('close' in store && typeof store.close === 'function') store.close();
  });
}

test('a durable remote dependency also persists the local Yjs update that it unblocks', async (t) => {
  const directory = await directoryFor(t);
  const storage = await createSqliteRoomStore(join(directory, 'rooms.sqlite'));
  const server = await startServer(t, { storageDirectory: directory, roomStore: storage });
  const local = await server.server.openDirectConnection(room);
  const source = new Doc();
  const updates: Uint8Array[] = [];
  source.on('update', (update: Uint8Array) => {
    updates.push(update);
  });
  source.getText('body').insert(0, 'first');
  source.getText('body').insert(5, ' second');
  await local.transact((document) => applyUpdate(document, updates[1]!));
  const generation = (await storage.coordination!.read(room, 'metadata')).generation;
  await storage.coordination!.commit(room, generation, updates[0]!);
  await waitFor(() => local.document?.getText('body').toString() === 'first second', 'the later update to integrate');
  await local.disconnect();
  const durable = new Doc();
  applyUpdate(durable, (await storage.load(room))!);
  assert.equal(durable.getText('body').toString(), 'first second');
  durable.destroy();
  source.destroy();
  await server.server.destroy();
  storage.close();
});

test('a reopened file room confirms its creation record before returning a committed receipt', {
  skip: process.platform === 'win32',
}, async (t) => {
  const directory = await directoryFor(t);
  const store = createFileRoomStore(directory);
  const { generation } = await store.coordination!.open(room);
  const attempt = { generation, attemptId: 'publish', sourceSha256: 'a'.repeat(64), principal: 'writer' };
  assert.equal((await store.creation!.reserve(room, attempt)).status, 'staging');
  const journal = join(directory, (await readdir(directory))[0]!);
  const record = join(journal, 'creation');
  const fault = await interruptDirectorySync(t, journal, async () => (await readFile(record, 'utf8')).includes('"commit"'));
  const document = new Doc();
  t.after(() => document.destroy());
  document.getText('body').insert(0, 'prepared room');
  const seed = encodeStateAsUpdate(document);
  await assert.rejects(store.creation!.publish(room, attempt, seed), /directory sync interrupted/);
  const reopened = createFileRoomStore(directory);
  await assert.rejects(reopened.creation!.inspect(room, attempt), /directory sync interrupted/);
  await assert.rejects(reopened.creation!.publish(room, attempt, seed), /directory sync interrupted/);
  fault.fail = false;
  const receipt = await reopened.creation!.inspect(room, attempt);
  assert.equal(receipt.status, 'committed');
  assert.ok(receipt.commitId);
  assert.deepEqual(await reopened.creation!.publish(room, attempt, seed), receipt);
  assert.deepEqual(await reopened.load(room), seed);
});

test('a reopened room store syncs the journal directory entry after an interrupted creation', {
  skip: process.platform === 'win32',
}, async (t) => {
  const directory = await directoryFor(t);
  const fault = await interruptDirectorySync(t, directory);
  await assert.rejects(createFileRoomStore(directory).coordination!.open(room), /directory sync interrupted/);
  fault.fail = false;
  const store = createFileRoomStore(directory);
  const recovered = await store.coordination!.open(room);
  assert.ok(fault.attempts >= 2);
  const doc = new Doc();
  doc.getText('body').insert(0, 'durable');
  const update = encodeStateAsUpdate(doc);
  await store.coordination!.append!(room, recovered.generation, recovered.revision, update);
  assert.deepEqual(await createFileRoomStore(directory).load(room), update);
  doc.destroy();
});

test('a failed checkpoint sync keeps the previous checkpoint until storage confirms the replacement', {
  skip: process.platform === 'win32',
}, async (t) => {
  const directory = await directoryFor(t);
  const store = createFileRoomStore(directory).coordination!;
  const { generation } = await store.open(room);
  const doc = new Doc();
  doc.getText('body').insert(0, 'keep');
  const initial = await store.append!(room, generation, 0, encodeStateAsUpdate(doc));
  const journal = join(directory, (await readdir(directory))[0]!);
  const oldBase = (await readdir(journal)).find((name) => name.endsWith('.base'))!;
  const fault = await interruptDirectorySync(t, journal);
  doc.getMap('media').set('new', new Uint8Array(8 * 1024 * 1024));
  await assert.rejects(store.append!(room, generation, initial.revision, encodeStateAsUpdate(doc)), /directory sync interrupted/);
  const fresh = createFileRoomStore(directory).coordination!;
  await assert.rejects(fresh.append!(room, generation, initial.revision, null), /directory sync interrupted/);
  await assert.rejects(fresh.read(room), /directory sync interrupted/);
  await assert.rejects(fresh.open(room), /directory sync interrupted/);
  assert.ok((await readdir(journal)).includes(oldBase));
  fault.fail = false;
  const recovered = await fresh.open(room);
  assert.equal(recovered.revision, 2);
  assert.ok(!(await readdir(journal)).includes(oldBase));
  assert.deepEqual(recovered.state, encodeStateAsUpdate(doc));
  doc.destroy();
});

test('the file store resumes a legacy import interrupted before the journal directory was created', async (t) => {
  const directory = await directoryFor(t);
  const storage = createFileRoomStore(directory);
  const seed = new Doc();
  seed.getText('body').insert(0, 'legacy content');
  const original = encodeStateAsUpdate(seed);
  await storage.store(room, original);
  const file = join(directory, (await readdir(directory))[0]!);
  await rename(file, file + '.import');
  const reopened = createFileRoomStore(directory);
  const saved = await reopened.coordination!.open(room);
  assert.equal(saved.initialGeneration, true);
  assert.deepEqual(saved.state, original);
  assert.deepEqual(await readdir(directory), [basename(file)]);
  const second = await createFileRoomStore(directory).coordination!.open(room);
  assert.equal(second.generation, saved.generation);
  assert.deepEqual(second.state, original);
  seed.destroy();
});

test('the file store drops a legacy import recovered after a room reset', async (t) => {
  const directory = await directoryFor(t);
  const storage = createFileRoomStore(directory);
  const seed = new Doc();
  seed.getText('body').insert(0, 'legacy content');
  const original = encodeStateAsUpdate(seed);
  await storage.store(room, original);
  const opened = await storage.coordination!.open(room);
  await storage.delete(room);

  const journal = join(directory, (await readdir(directory))[0]!);
  await writeFile(`${journal}.import`, original);

  const reopened = createFileRoomStore(directory);
  const reset = await reopened.coordination!.read(room);
  assert.equal(reset.state, null);
  assert.equal(await stat(`${journal}.import`).then(() => true, () => false), false);
  assert.notEqual(reset.generation, opened.generation);
  seed.destroy();
});

for (const inherited of [false, true]) {
  test(`file store honors an overridden write method (inherited store: ${inherited})`, async (t) => {
    const directory = await directoryFor(t);
    const builtIn = createFileRoomStore(directory);
    const store: typeof builtIn = inherited ? Object.create(builtIn) : builtIn;
    const save = store.store;
    let count = 0;
    store.store = async (name, state) => {
      count++;
      await save(name, state);
    };
    const server = await startServer(t, { storageDirectory: directory, roomStore: store });
    const local = await server.server.openDirectConnection(room);
    await local.transact((doc) => doc.getText('body').insert(0, 'custom store'));
    assert.ok(count > 0);
    const reopened = new Doc();
    applyUpdate(reopened, (await store.load(room))!);
    assert.equal(reopened.getText('body').toString(), 'custom store');
    await local.disconnect();
    reopened.destroy();
  });
}

test('file journal creation follows the same directory durability rules as atomic writes', {
  skip: process.platform === 'win32',
}, async (t) => {
  const directory = await directoryFor(t);
  const ancestor = join(await realpath(directory), 'ancestor');
  const existing = join(ancestor, 'existing');
  const missing = join(ancestor, 'unprovisioned');
  await mkdir(existing, { recursive: true });
  let restoreAncestor: () => void | Promise<void>;
  if (process.getuid?.() === 0) {
    const openFile = fs.open;
    const openWithUnreadableAncestor = async (...args: Parameters<typeof openFile>) => {
      if (args[0] === ancestor && args[1] === 'r') {
        throw Object.assign(new Error('Cannot open ancestor for reading'), { code: 'EACCES' });
      }
      return openFile(...args);
    };
    if (process.versions.bun) {
      const runtime = 'bun:test';
      const original = { ...await import('node:fs/promises') };
      const { mock }: { mock: { module(id: string, factory: () => typeof original): void } } = await import(runtime);
      mock.module('node:fs/promises', () => ({ ...original, open: openWithUnreadableAncestor }));
      restoreAncestor = () => mock.module('node:fs/promises', () => original);
    } else {
      const unreadableAncestor = t.mock.method(fs, 'open', openWithUnreadableAncestor);
      syncBuiltinESMExports();
      restoreAncestor = () => {
        unreadableAncestor.mock.restore();
        syncBuiltinESMExports();
      };
    }
  } else {
    await chmod(ancestor, 0o300);
    restoreAncestor = () => chmod(ancestor, 0o700);
  }
  try {
    const denied = await startServer(t, { storageDirectory: join(missing, 'store') });
    const attempted = denied.server.openDirectConnection(room);
    await assert.rejects(attempted, { code: 'EACCES' }).finally(async () => {
      const unexpected = await attempted.catch(() => undefined);
      await unexpected?.disconnect();
    });
    await assert.rejects(stat(missing), { code: 'ENOENT' });
    const prepared = await startServer(t, { storageDirectory: existing });
    const local = await prepared.server.openDirectConnection(room);
    try {
      await local.transact((doc) => doc.getText('body').insert(0, 'durable edit'));
    } finally {
      await local.disconnect();
    }
    const fresh = new Doc();
    applyUpdate(fresh, (await createFileRoomStore(existing).load(room))!);
    assert.equal(fresh.getText('body').toString(), 'durable edit');
    fresh.destroy();
  } finally {
    await restoreAncestor();
  }
});
