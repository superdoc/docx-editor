import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { Doc, applyUpdate, encodeSnapshot, encodeStateAsUpdate, encodeStateVector, snapshot } from 'yjs';
import { createFileRoomStore } from '../src/storage/file.ts';
import { createCollaborationServer } from '../src/create-server.ts';
import { freePort, waitFor } from './helpers.ts';

test('the storage commitment waits for the backing write and correlates its acknowledgement', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sd5967-commit-'));
  const file = createFileRoomStore(directory);
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const server = createCollaborationServer({ port: await freePort(), host: '127.0.0.1', authorize: null, docxAutosave: null, debounceMs: 60_000, maxDebounceMs: 60_000,
    roomStore: { load: file.load, delete: file.delete, async store(name, state) { await gate; await file.store(name, state); } },
  });
  await server.listen();
  const document = new Doc();
  const socket = new HocuspocusProviderWebsocket({ url: server.webSocketURL });
  const provider = new HocuspocusProvider({ websocketProvider: socket, name: 'sd2/v2.1/commit', document });
  t.after(async () => { release(); provider.destroy(); socket.destroy(); await server.destroy(); document.destroy(); await rm(directory, { recursive: true, force: true }); });
  await waitFor(() => provider.synced, 'the client to sync');
  document.getText('body').insert(0, 'Committed terms.');
  await waitFor(() => !provider.hasUnsyncedChanges, 'the server to receive the edit');
  const id = randomUUID();
  const replies: unknown[] = [];
  provider.on('stateless', ({ payload }: { payload: string }) => { replies.push(JSON.parse(payload)); });
  provider.sendStateless(JSON.stringify({ protocol: 'superdoc-room-storage-v1', id, action: 'commit' }));
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(replies.length, 0);
  assert.equal(await file.load('sd2/v2.1/commit'), null);
  release();
  await waitFor(() => replies.length > 0, 'the correlated storage acknowledgement');
  assert.equal(replies.length, 1);
  const reply = replies[0];
  assert.ok(reply && typeof reply === 'object' && 'id' in reply && 'stored' in reply);
  assert.equal(reply.id, id);
  assert.equal(reply.stored, true);
  const saved = new Doc();
  const state = await file.load('sd2/v2.1/commit');
  assert.ok(state);
  applyUpdate(saved, state);
  assert.equal(saved.getText('body').toString(), 'Committed terms.');
  saved.destroy();
});

function openRoomClient(url: string, name: string) {
  const document = new Doc();
  const socket = new HocuspocusProviderWebsocket({ url });
  const provider = new HocuspocusProvider({ websocketProvider: socket, name, document });
  let closed = false;
  const replies: { id?: string; stored?: boolean; pending?: boolean; error?: string; generation?: string; protocol?: string; state?: string; bytes: number }[] = [];
  provider.on('stateless', ({ payload }: { payload: string }) => {
    replies.push({ ...JSON.parse(payload), bytes: Buffer.byteLength(payload) });
  });
  return {
    document, provider, replies,
    close() {
      if (closed) return;
      closed = true;
      provider.destroy();
      socket.destroy();
      document.destroy();
    },
    request(action: 'initial' | 'commit', options: { id?: string; generation?: string; required?: Doc } = {}) {
      const id = options.id ?? randomUUID();
      provider.sendStateless(JSON.stringify({
        protocol: 'superdoc-room-storage-v1', action, id, receiptVersion: 2, generation: options.generation,
        ...(options.required && { revision: Buffer.from(encodeSnapshot(snapshot(options.required))).toString('base64') }),
      }));
      return id;
    },
    async reply(id: string) {
      await waitFor(() => replies.some(reply => reply.id === id), 'the storage reply');
      return replies.find(reply => reply.id === id)!;
    },
  };
}

test('compact receipts wait for deletion coverage and a durable write, and retries keep the edit through restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sd5723-commit-'));
  const file = createFileRoomStore(join(directory, 'new', 'store'));
  const name = 'sd2/v2.1/compact';
  const seed = new Doc();
  const asset = new Uint8Array(8 * 1024 * 1024).fill(42);
  seed.getMap('assets').set('image', asset);
  seed.getText('body').insert(0, 'Keep dropped.');
  await file.store(name, encodeStateAsUpdate(seed));
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  let writes = 0;
  let failWrite = false;
  const server = createCollaborationServer({
    port: await freePort(), host: '127.0.0.1', authorize: null, docxAutosave: null, debounceMs: 60_000, maxDebounceMs: 60_000,
    roomStore: { ...file, async store(name, state) {
      writes++;
      await gate;
      if (failWrite) throw new Error('Backing file unavailable');
      await file.store(name, state);
    } },
  });
  await server.listen();
  const client = openRoomClient(server.webSocketURL, name);
  let restarted: typeof server | undefined;
  let reader: typeof client | undefined;
  t.after(async () => {
    release();
    client.close();
    reader?.close();
    await server.stop();
    await restarted?.stop();
    seed.destroy();
    await rm(directory, { recursive: true, force: true });
  });
  await waitFor(() => client.provider.synced, 'the client to load the existing file');
  const before = encodeStateVector(client.document);
  seed.getText('body').delete(4, 8);
  assert.deepEqual(encodeStateVector(seed), before);
  const pending = await client.reply(client.request('commit', { required: seed }));
  assert.equal(pending.pending, true);
  assert.equal(pending.stored, undefined);
  assert.equal(writes, 0);
  assert.ok(pending.generation);
  client.document.getText('body').delete(4, 8);
  await waitFor(() => !client.provider.hasUnsyncedChanges, 'the server to receive the deletion');

  const connection = server.documents.get(name)!.getConnections()[0]!;
  const sendStateless = connection.sendStateless.bind(connection);
  const lost = randomUUID();
  let dropped = false;
  connection.sendStateless = (payload) => {
    const reply = JSON.parse(payload);
    if (reply.id === lost && reply.stored === true && !dropped) { dropped = true; return; }
    sendStateless(payload);
  };
  const commit = () => client.request('commit', { required: client.document, generation: pending.generation, id: lost });
  commit();
  await waitFor(() => writes === 1, 'the backing write to start');
  assert.equal(client.replies.some(reply => reply.id === lost), false);
  assert.equal(dropped, false);
  release();
  await waitFor(() => dropped, 'the first successful reply to be dropped');
  const receipt = await client.reply(commit());
  assert.equal(receipt.protocol, 'superdoc-room-storage-v2');
  assert.equal(receipt.generation, pending.generation);
  assert.equal(receipt.stored, true);
  assert.equal(receipt.state, undefined);
  assert.ok(receipt.bytes < 256, `${receipt.bytes}-byte storage acknowledgement`);

  failWrite = true;
  const failed = await client.reply(client.request('commit', { generation: receipt.generation, required: client.document }));
  assert.equal(failed.error, 'STORAGE_FAILED');
  assert.equal(failed.stored, undefined);
  failWrite = false;
  client.close();
  await server.stop();
  restarted = createCollaborationServer({
    port: await freePort(), host: '127.0.0.1', authorize: null, docxAutosave: null, roomStore: file,
  });
  await restarted.listen();
  reader = openRoomClient(restarted.webSocketURL, name);
  const fresh = reader;
  await waitFor(() => fresh.provider.synced, 'the fresh peer to read restarted storage');
  const initial = await fresh.reply(fresh.request('initial'));
  assert.equal(initial.stored, false);
  assert.equal(initial.error, undefined);
  assert.ok(initial.bytes < 256);
  assert.equal(fresh.document.getText('body').toString(), 'Keep.');
  const image = fresh.document.getMap('assets').get('image');
  assert.ok(image instanceof Uint8Array && Buffer.from(image).equals(Buffer.from(asset)));
  const stale = await fresh.reply(fresh.request('commit', { generation: pending.generation, required: fresh.document }));
  assert.equal(stale.error, 'STORAGE_FAILED');
  assert.equal(stale.stored, undefined);
});

test('a compact request awaiting storage cannot commit through a room reset', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sd5723-reset-'));
  const file = createFileRoomStore(directory);
  const name = 'sd2/v2.1/reset';
  let writing = () => {};
  const started = new Promise<void>(resolve => { writing = resolve; });
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const server = createCollaborationServer({
    port: await freePort(), host: '127.0.0.1', authorize: null, docxAutosave: null, debounceMs: 60_000, maxDebounceMs: 60_000,
    roomStore: { ...file, async store(name, state) { writing(); await gate; await file.store(name, state); } },
  });
  await server.listen();
  const client = openRoomClient(server.webSocketURL, name);
  let replacement: typeof client | undefined;
  t.after(async () => {
    release();
    client.close();
    replacement?.close();
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  });
  await waitFor(() => client.provider.synced, 'the source generation to load');
  const before = await client.reply(client.request('initial'));
  assert.ok(before.generation);
  client.document.getText('body').insert(0, 'Old content');
  await waitFor(() => !client.provider.hasUnsyncedChanges, 'the old-generation edit to reach the server');
  const late = client.request('commit', { generation: before.generation, required: client.document });
  await started;
  const deleting = server.deleteRoom(name);
  release();
  await deleting;
  assert.equal(client.replies.some(reply => reply.id === late && reply.stored === true), false);
  client.close();
  replacement = openRoomClient(server.webSocketURL, name);
  const fresh = replacement;
  await waitFor(() => fresh.provider.synced, 'the reset generation to load');
  const after = await fresh.reply(fresh.request('initial'));
  assert.notEqual(after.generation, before.generation);
  const stale = await fresh.reply(fresh.request('commit', { generation: before.generation, required: fresh.document }));
  assert.equal(stale.error, 'STORAGE_FAILED');
  assert.equal(await file.load(name), null);
});
