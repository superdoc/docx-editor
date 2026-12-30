import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { applyUpdate, Doc, Map as YMap, encodeStateAsUpdate } from 'yjs';
import { createCollaborationServer, type CollaborationServer } from '../src/create-server.ts';
import { createFileRoomStore } from '../src/storage/file.ts';
import type { RoomStore } from '../src/storage/types.ts';
import { createSqliteRoomStore } from '../src/storage/sqlite.ts';
import { interruptDirectorySync, waitFor } from './helpers.ts';

function open(server: CollaborationServer, name: string) {
  const document = new Doc();
  const socket = new HocuspocusProviderWebsocket({ url: server.webSocketURL });
  const provider = new HocuspocusProvider({ websocketProvider: socket, name, document });
  const received = new Map<string, { status: string; generation?: string; commitId?: string }>();
  provider.on('stateless', ({ payload }: { payload: string }) => {
    const response = JSON.parse(payload);
    if (response.protocol === 'superdoc-room-create-v1') received.set(response.id, response);
  });
  return {
    provider, document,
    connection: () => server.documents.get(name)!.getConnections().find(c => c.webSocket.readyState === 1)!,
    async request(action: 'query' | 'reserve', attemptId: string, sourceSha256: string, generation?: string) {
      const id = randomUUID();
      provider.sendStateless(JSON.stringify({ protocol: 'superdoc-room-create-v1', action, id, attemptId, sourceSha256, generation }));
      await waitFor(() => received.has(id), `${action} creation reply`);
      return received.get(id)!;
    },
    close() { provider.destroy(); socket.destroy(); document.destroy(); },
  };
}

function prepareRoom(documentId: string, sourceSha256: string, complete: boolean) {
  const doc = new Doc();
  const meta = doc.getMap('meta');
  const shardId = `${documentId}::story::body`;
  for (const [name, value] of [
    ['product', 'superdoc-v2'], ['roomDocumentId', documentId], ['roomSchemaVersion', { major: 2, minor: 0 }],
    ['bootstrapState', 'committed'], ['createdFrom', { kind: 'docx', sha256Zip: sourceSha256 }], ['contentUnitIds', [shardId]],
  ] as const) meta.set(name, value);
  const unit = new YMap();
  const seed = new YMap();
  unit.set('meta', seed);
  doc.getMap('content').set(shardId, unit);
  seed.set('shardId', shardId);
  seed.set('seedComplete', complete);
  doc.getText('body').insert(0, 'Complete room.');
  const state = encodeStateAsUpdate(doc);
  doc.destroy();
  return state;
}

type StoredServer = { server: CollaborationServer; store: RoomStore & { close?(): void } };

async function startStoredServer(directory: string, backend: 'file' | 'sqlite', boundedTransferDirectory?: string): Promise<StoredServer> {
  const store = backend === 'file'
    ? createFileRoomStore(join(directory, 'rooms'))
    : await createSqliteRoomStore(join(directory, 'rooms.sqlite'));
  const server = createCollaborationServer({
    port: 0, host: '127.0.0.1', authorize: null, docxAutosave: null, roomStore: store,
    boundedTransferDirectory, debounceMs: 5, maxDebounceMs: 25,
  });
  await server.listen();
  return { server, store };
}

async function verifyPreparedCreation(backend: 'file' | 'sqlite', t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'sd5723-create-'));
  const instances: StoredServer[] = [];
  const clients: ReturnType<typeof open>[] = [];
  const start = async () => {
    const instance = await startStoredServer(directory, backend, join(directory, 'transfers'));
    instances.push(instance);
    return instance;
  };
  t.after(async () => {
    for (const client of clients) client.close();
    for (const { server, store } of instances) { await server.stop(); store.close?.(); }
    await rm(directory, { recursive: true, force: true });
  });
  const a = await start();
  const b = backend === 'file' ? a : await start();
  const documentId = 'atomic-create';
  const name = `sd2/v2.1/${documentId}`;
  const owner = open(a.server, name);
  clients.push(owner);
  await waitFor(() => owner.provider.synced, 'owner to open');
  const creator = owner.connection();
  const lateJoiner = open(b.server, name);
  clients.push(lateJoiner);
  await waitFor(() => owner.provider.synced && lateJoiner.provider.synced, 'both peers to open');
  const attempt = randomUUID();
  const source = 'a'.repeat(64);
  const found = await owner.request('query', attempt, source);
  assert.equal(found.status, 'available');
  assert.ok(found.generation);
  assert.equal((await owner.request('reserve', attempt, source, found.generation)).status, 'staging');
  assert.equal((await lateJoiner.request('reserve', randomUUID(), source, found.generation)).status, 'conflict');
  assert.equal((await lateJoiner.request('reserve', attempt, 'b'.repeat(64), found.generation)).status, 'conflict');
  await assert.rejects(a.server.commitPreparedCreation(creator, attempt, prepareRoom(documentId, source, false)), /missing a seeded/);
  assert.equal(await b.store.load(name), null);
  assert.equal(lateJoiner.document.getText('body').toString(), '');
  const otherStorage = b.store.creation!;
  assert.equal(await otherStorage.admitLegacyWrite(name, found.generation), false);
  const direct = await b.server.openDirectConnection(name);
  await assert.rejects(direct.transact(() => assert.fail('a competing write ran')), /active creation attempt/);
  await direct.disconnect();
  const legacyWriter = open(b.server, name);
  clients.push(legacyWriter);
  await waitFor(() => legacyWriter.provider.synced, 'legacy writer to open');
  let rejected = false;
  legacyWriter.provider.on('close', () => { rejected = true; });
  legacyWriter.document.getText('body').insert(0, 'A competing initial state.');
  await waitFor(() => rejected, 'legacy writer to be rejected');
  legacyWriter.close();
  assert.equal(await b.store.load(name), null);
  assert.equal(lateJoiner.document.getText('body').toString(), '');
  const prepared = prepareRoom(documentId, source, true);
  await a.server.commitPreparedCreation(creator, attempt, prepared);
  await waitFor(() => lateJoiner.document.getText('body').toString() === 'Complete room.', 'the full room to appear on the peer');
  const prior = await lateJoiner.request('query', attempt, source, found.generation);
  assert.equal(prior.status, 'committed');
  assert.ok(prior.commitId);
  lateJoiner.document.getText('body').insert(14, ' Peer edit.');
  await waitFor(() => !lateJoiner.provider.hasUnsyncedChanges, 'the peer edit to reach its server');
  await b.server.stop();
  await a.server.stop();
  const restarted = await start();
  const retry = open(restarted.server, name);
  clients.push(retry);
  await waitFor(() => retry.provider.synced, 'the retry to reopen after restart');
  const recovered = await retry.request('reserve', attempt, source, found.generation);
  assert.equal(recovered.commitId, prior.commitId);
  assert.equal(recovered.status, 'committed');
  assert.equal((await retry.request('reserve', randomUUID(), source, found.generation)).status, 'occupied');
  await restarted.server.commitPreparedCreation(retry.connection(), attempt, prepared);
  assert.equal(retry.document.getText('body').toString(), 'Complete room. Peer edit.');
}

for (const retry of ['query', 'upload'] as const) {
  test(`a file room activates the durable seed before acknowledging its ${retry} retry`, {
    skip: process.platform === 'win32',
  }, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'sd5723-live-create-'));
    const { server, store } = await startStoredServer(directory, 'file', join(directory, 'transfers'));
    const documentId = 'interrupted-creation';
    const name = `sd2/v2.1/${documentId}`;
    const creator = open(server, name);
    const peer = open(server, name);
    let fresh: ReturnType<typeof open> | undefined;
    t.after(async () => {
      creator.close();
      peer.close();
      fresh?.close();
      await server.stop();
      await rm(directory, { recursive: true, force: true });
    });
    await waitFor(() => creator.provider.synced && peer.provider.synced, 'creator and peer to open the empty room');

    const attemptId = randomUUID();
    const sourceSha256 = 'a'.repeat(64);
    const reservation = await creator.request('reserve', attemptId, sourceSha256);
    assert.equal(reservation.status, 'staging');
    assert.ok(reservation.generation);
    const journal = join(directory, 'rooms', (await readdir(join(directory, 'rooms')))[0]!);
    const marker = join(journal, 'creation');
    const fault = await interruptDirectorySync(t, journal, async () =>
      (await readFile(marker, 'utf8')).includes('"commit"'),
    );
    const prepared = prepareRoom(documentId, sourceSha256, true);
    await assert.rejects(
      server.commitPreparedCreation(creator.connection(), attemptId, prepared),
      /directory sync interrupted/,
    );
    assert.equal((await creator.request('query', attemptId, sourceSha256, reservation.generation)).status, 'unknown');
    assert.equal(peer.document.getText('body').toString(), '');
    const originalCommitId = JSON.parse(await readFile(marker, 'utf8')).commit.id;
    assert.equal(typeof originalCommitId, 'string');

    fault.fail = false;
    if (retry === 'query') {
      const recovered = await creator.request('query', attemptId, sourceSha256, reservation.generation);
      assert.equal(recovered.status, 'committed');
      assert.equal(recovered.commitId, originalCommitId);
    } else {
      await server.commitPreparedCreation(creator.connection(), attemptId, prepared);
    }
    assert.equal(server.documents.get(name)?.getText('body').toString(), 'Complete room.');
    await waitFor(
      () => peer.document.getText('body').toString() === 'Complete room.',
      'connected peer to receive the durable seed',
    );
    peer.document.getText('body').insert(14, ' Peer edit.');
    await waitFor(() => !peer.provider.hasUnsyncedChanges, 'peer edit to reach the server');

    fresh = open(server, name);
    const reader = fresh;
    await waitFor(() => reader.provider.synced, 'fresh reader to join the recovered room');
    assert.equal(reader.document.getText('body').toString(), 'Complete room. Peer edit.');
    const receipt = await reader.request('reserve', attemptId, sourceSha256, reservation.generation);
    assert.equal(receipt.status, 'committed');
    assert.equal(receipt.commitId, originalCommitId);
    await server.stop();
    const durable = new Doc();
    t.after(() => durable.destroy());
    const state = await store.load(name);
    assert.ok(state);
    applyUpdate(durable, state);
    assert.equal(durable.getText('body').toString(), 'Complete room. Peer edit.');
  });
}

for (const backend of ['file', 'sqlite'] as const) {
  test(`${backend} publishes a complete room and preserves its original receipt after restart and peer edits`, (t) =>
    verifyPreparedCreation(backend, t),
  );

  test(`${backend} admits legacy writes to rooms with only buffered Yjs updates`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'sd5723-create-pending-'));
    const author = new Doc();
    const instances: StoredServer[] = [];
    const directConnections: Awaited<ReturnType<CollaborationServer['openDirectConnection']>>[] = [];
    let peer: ReturnType<typeof open> | undefined;
    t.after(async () => {
      peer?.close();
      for (const connection of directConnections) await connection.disconnect();
      for (const { server, store } of instances) { await server.stop(); store.close?.(); }
      author.destroy();
      await rm(directory, { recursive: true, force: true });
    });
    const start = async () => {
      const instance = await startStoredServer(directory, backend);
      instances.push(instance);
      return instance;
    };
    const changes: Uint8Array[] = [];
    author.on('update', (update: Uint8Array) => changes.push(update));
    const body = author.getText('body');
    body.insert(0, 'first');
    body.insert(5, ' second');
    body.delete(0, 5);
    const [dependency, insert, deletion] = changes;
    assert.ok(dependency && insert && deletion);

    const { server } = await start();
    const insertRoom = 'sd2/v2.1/create-pending-insert';
    const direct = await server.openDirectConnection(insertRoom);
    directConnections.push(direct);
    await direct.transact((document) => applyUpdate(document, insert));
    assert.equal(direct.document?.store.clients.size, 0);
    assert.ok(direct.document?.store.pendingStructs);
    await direct.transact((document) => applyUpdate(document, dependency));
    assert.equal(direct.document?.getText('body').toString(), 'first second');
    await direct.disconnect();

    const deleteRoom = 'sd2/v2.1/create-pending-delete';
    const deleteConnection = await server.openDirectConnection(deleteRoom);
    directConnections.push(deleteConnection);
    await deleteConnection.transact((document) => applyUpdate(document, deletion));
    await deleteConnection.disconnect();
    await server.stop();

    const { server: restarted, store } = await start();
    const witness = await restarted.openDirectConnection(deleteRoom);
    directConnections.push(witness);
    assert.equal(witness.document?.store.clients.size, 0);
    assert.ok(witness.document?.store.pendingDs);
    assert.equal(witness.document?.store.pendingStructs, null);
    const generation = (await store.coordination!.read(deleteRoom, 'metadata')).generation;
    assert.equal((await store.creation!.reserve(deleteRoom, {
      generation, attemptId: randomUUID(), sourceSha256: 'a'.repeat(64), principal: 'creator',
    })).status, 'occupied');

    const joined = open(restarted, deleteRoom);
    peer = joined;
    await waitFor(() => joined.provider.synced, 'the restarted legacy peer to open');
    applyUpdate(joined.document, dependency);
    await waitFor(() => witness.document?.store.pendingDs === null, 'the dependency to resolve the stored deletion');
    assert.equal(witness.document?.getText('body').toString(), '');
    await witness.disconnect();
    const persisted = await store.load(deleteRoom);
    assert.ok(persisted);
    const stored = new Doc();
    t.after(() => stored.destroy());
    applyUpdate(stored, persisted);
    assert.equal(stored.store.pendingDs, null);
    assert.equal(stored.getText('body').toString(), '');
  });
}

test('an earlier legacy writer owns the room and a reset fences an abandoned creation', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sd5723-create-fence-'));
  const store = await createSqliteRoomStore(join(directory, 'rooms.sqlite'));
  t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
  const storage = store.creation!;
  const room = 'sd2/v2.1/create-fence';
  const initial = await store.coordination!.open(room);
  const attempt = { generation: initial.generation, attemptId: randomUUID(), sourceSha256: 'a'.repeat(64), principal: 'author' };
  assert.equal(await storage.admitLegacyWrite(room, initial.generation), true);
  assert.equal((await storage.reserve(room, attempt)).status, 'conflict');
  await store.delete(room);
  const next = await store.coordination!.open(room);
  const staged = { ...attempt, generation: next.generation };
  assert.equal((await storage.reserve(room, staged)).status, 'staging');
  await store.delete(room);
  const final = await store.coordination!.open(room);
  assert.equal((await storage.publish(room, staged, prepareRoom('create-fence', staged.sourceSha256, true))).status, 'reset');
  assert.equal((await storage.reserve(room, { ...staged, generation: final.generation, attemptId: randomUUID() })).status, 'staging');
  assert.equal(await store.load(room), null);
});
