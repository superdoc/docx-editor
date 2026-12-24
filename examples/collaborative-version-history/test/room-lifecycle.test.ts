import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { Doc } from 'yjs';
import { createVersionServer } from '../src/server/create-server.ts';

const ROOM = 'contract-room';
const requireFromProvider = createRequire(import.meta.resolve('@hocuspocus/provider'));
const NodeWebSocket = requireFromProvider(requireFromProvider.resolve('ws')) as typeof WebSocket;

async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (!address || typeof address === 'string') throw new Error('expected a TCP address');
  return address.port;
}

async function until(condition: () => boolean, what: string) {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function connect(url: string) {
  const document = new Doc();
  let synced = false;
  const socket = new HocuspocusProviderWebsocket({ url, WebSocketPolyfill: NodeWebSocket });
  const provider = new HocuspocusProvider({
    websocketProvider: socket,
    name: ROOM,
    document,
    onSynced: () => (synced = true),
  });
  const text = () => document.getText('body').toString();
  const leave = () => {
    provider.destroy();
    socket.destroy();
  };
  return { document, text, leave, synced: () => until(() => synced, 'provider sync') };
}

async function verifyRoomLifecycle() {
  const port = await freePort();
  const dataDirectory = await mkdtemp(path.join(tmpdir(), 'room-lifecycle-'));
  let holdNextWrite = false;
  let writeStarted = false;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const server = createVersionServer({
    port,
    host: '127.0.0.1',
    dataDirectory,
    sourceDocx: path.join(dataDirectory, 'unused.docx'),
    checkpoints: { idleMs: null, maxIntervalMs: null, whenLastEditorLeaves: false },
    debounceMs: 0,
    roomFileSystem: {
      async writeFile(file, bytes) {
        if (holdNextWrite) {
          holdNextWrite = false;
          writeStarted = true;
          await held;
        }
        await writeFile(file, bytes);
      },
    },
  });
  const clients = new Set<ReturnType<typeof connect>>();
  try {
    await server.listen();

    const first = connect(server.url);
    clients.add(first);
    await first.synced();
    first.document.getText('body').insert(0, 'old draft');
    await until(() => server.hocuspocus.documents.get(ROOM)?.getText('body').toString() === 'old draft', 'old draft on server');
    await new Promise((resolve) => setTimeout(resolve, 100));

    holdNextWrite = true;
    first.document.getText('body').insert(0, 'final edit ');
    await until(() => writeStarted, 'the final save to start');
    const oldRoom = server.hocuspocus.documents.get(ROOM);
    assert.ok(oldRoom);
    first.leave();
    clients.delete(first);
    await until(() => !server.hocuspocus.documents.has(ROOM), 'the old room to unload');
    assert.equal(oldRoom.getConnectionsCount(), 0);

    const rejoined = connect(server.url);
    clients.add(rejoined);
    await until(() => server.hocuspocus.documents.has(ROOM), 'the replacement room to register');
    const replacement = server.hocuspocus.documents.get(ROOM);

    release();
    await rejoined.synced();
    await until(() => rejoined.text() === 'final edit old draft', 'the rejoiner to load the final save');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(server.hocuspocus.documents.get(ROOM), replacement);

    const third = connect(server.url);
    clients.add(third);
    await third.synced();
    rejoined.document.getText('body').insert(0, 'second-only ');
    await until(() => third.text() === 'second-only final edit old draft', 'the third peer to receive the rejoiner\'s edit');
  } finally {
    release();
    try {
      for (const client of clients) client.leave();
      await server.stop();
    } finally {
      await rm(dataDirectory, { recursive: true, force: true });
    }
  }
}

const childScenario = '--verify-room-lifecycle';
const proofReceipt = 'room lifecycle verified';
if (process.argv[2] === childScenario) {
  await verifyRoomLifecycle();
  console.log(proofReceipt);
} else {
  const { default: test } = await import('node:test');
  test('a rejoin during an old room\'s pending save keeps one shared room', async () => {
    const require = createRequire(import.meta.url);
    const { stdout } = await promisify(execFile)(process.env.SUPERDOC_NODE_EXECUTABLE ?? 'node', [
      '--import', require.resolve('tsx'), fileURLToPath(import.meta.url), childScenario,
    ], { timeout: 60_000 });
    assert.ok(stdout.split(/\r?\n/u).includes(proofReceipt), stdout);
  });
}
