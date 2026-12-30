import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { createEncoder, toUint8Array, writeVarString, writeVarUint } from 'lib0/encoding';
import { Doc } from 'yjs';
import { startServer, waitFor, type TestServer } from './helpers.ts';

const ROOM = 'sd2/v2.1/generation-room';
const BROADCAST_STATELESS = 6;

async function running(t: TestContext) {
  const storageDirectory = await mkdtemp(path.join(tmpdir(), 'collaboration-server-'));
  t.after(() => rm(storageDirectory, { recursive: true, force: true }));
  return startServer(t, { storageDirectory });
}

async function join(t: TestContext, server: TestServer, parameters: Record<string, string> = {}) {
  const messages: unknown[] = [];
  let closeCode: number | undefined;
  const socket = new HocuspocusProviderWebsocket({ url: `ws://127.0.0.1:${server.port}`, parameters });
  const provider = new HocuspocusProvider({
    websocketProvider: socket,
    name: ROOM,
    document: new Doc(),
    onStateless: ({ payload }) => messages.push(JSON.parse(payload)),
    onClose: ({ event }) => {
      closeCode = event.code;
      provider.disconnect();
    },
  });
  t.after(() => {
    provider.destroy();
    socket.destroy();
  });
  await waitFor(() => provider.synced, 'the client to sync');
  return { socket, messages, closeCode: () => closeCode };
}

function broadcastFrame(payload: unknown) {
  const encoder = createEncoder();
  writeVarString(encoder, ROOM);
  writeVarUint(encoder, BROADCAST_STATELESS);
  writeVarString(encoder, JSON.stringify(payload));
  return toUint8Array(encoder);
}

const generationMessages = (messages: unknown[]) =>
  messages.filter((message) => message !== null && typeof message === 'object' && 'generation' in message);

test('echoes the connection nonce with the room generation and keeps the plain message for clients without one', async (t) => {
  const server = await running(t);
  const addressed = await join(t, server, { sdRoomGenerationNonce: 'connection-nonce' });
  const plain = await join(t, server);
  await waitFor(() => generationMessages(addressed.messages).length > 0 && generationMessages(plain.messages).length > 0, 'the generation messages');
  const [withNonce] = generationMessages(addressed.messages);
  const [withoutNonce] = generationMessages(plain.messages);
  assert.ok(withNonce && typeof withNonce === 'object' && 'generation' in withNonce && typeof withNonce.generation === 'string');
  assert.deepEqual(withNonce, { protocol: 'superdoc-room-storage-v1', generation: withNonce.generation, nonce: 'connection-nonce' });
  assert.deepEqual(withoutNonce, { protocol: 'superdoc-room-storage-v1', generation: withNonce.generation });
});

test('room storage messages reach clients only from the server while other broadcasts still reach peers', async (t) => {
  const server = await running(t);
  const receiver = await join(t, server);
  const sender = await join(t, server);
  await waitFor(() => generationMessages(receiver.messages).length > 0, 'the generation message');
  const custom = { protocol: 'custom-app', value: 1 };
  sender.socket.send(broadcastFrame(custom));
  await waitFor(() => receiver.messages.some((message) => JSON.stringify(message) === JSON.stringify(custom)), 'the custom broadcast');

  const before = receiver.messages.length;
  sender.socket.send(broadcastFrame({ protocol: 'superdoc-room-storage-v1', generation: 'another-generation' }));
  await waitFor(() => sender.closeCode() !== undefined, 'the sender connection to close');
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(receiver.messages.slice(before), []);
  assert.equal(receiver.closeCode(), undefined);
});
