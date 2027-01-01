import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createCollaborationServer } from '../src/create-server.ts';
import type { DocxAutosave } from '../src/docx/autosave.ts';
import { createFileRoomStore } from '../src/storage/file.ts';
import { connect, freePort, waitFor, type TestServer } from './helpers.ts';

const ROOM = 'sd2/v2.1/contract-42';
const requireFromProvider = createRequire(import.meta.resolve('@hocuspocus/provider'));
const NodeWebSocket = requireFromProvider(requireFromProvider.resolve('ws')) as typeof WebSocket;

function connectClient(...args: Parameters<typeof connect>): ReturnType<typeof connect> {
  const previous = globalThis.WebSocket;
  globalThis.WebSocket = NodeWebSocket;
  try {
    return connect(...args);
  } finally {
    globalThis.WebSocket = previous;
  }
}

function recorder() {
  const events = { changed: [] as string[], emptied: [] as string[], deleted: [] as string[] };
  const autosave: DocxAutosave = {
    marker: { name: 'superdocAutosave', value: 'the-marker' },
    roomChanged: (room) => events.changed.push(room),
    roomEmptied: (room) => events.emptied.push(room),
    roomDeleted: (room) => events.deleted.push(room),
    flush: async () => {},
    stop: async () => {},
  };
  return { autosave, events };
}

async function withAutosaveServer(
  verify: (running: TestServer, events: ReturnType<typeof recorder>['events']) => Promise<void>,
) {
  const port = await freePort();
  const storageDirectory = await mkdtemp(path.join(tmpdir(), 'collaboration-server-'));
  const { autosave, events } = recorder();
  const server = createCollaborationServer({
    port,
    host: '127.0.0.1',
    roomStore: createFileRoomStore(storageDirectory),
    authorize: null,
    docxAutosave: autosave,
    debounceMs: 50,
    maxDebounceMs: 200,
  });
  const running: TestServer = { port, server, clients: [] };
  try {
    await server.listen();
    await verify(running, events);
  } finally {
    try {
      for (const client of running.clients) client.leave();
      await server.destroy();
    } finally {
      await rm(storageDirectory, { recursive: true, force: true });
    }
  }
}

async function verifyEditorRoomReports(running: TestServer, events: ReturnType<typeof recorder>['events']) {
  const alice = await connectClient(running, ROOM);
  alice.document.getText('body').insert(0, 'From Alice. ');
  await waitFor(() => events.changed.length > 0, 'the change report');
  const afterAlice = events.changed.length;

  const saver = await connectClient(running, ROOM, { parameters: { superdocAutosave: 'the-marker' } });
  saver.document.getText('body').insert(0, 'From the autosave. ');
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(events.changed.length, afterAlice, 'changes from the autosave connection are ignored');

  const impostor = await connectClient(running, ROOM, { parameters: { superdocAutosave: 'a-guess' } });
  impostor.document.getText('body').insert(0, 'From a guess. ');
  await waitFor(() => events.changed.length > afterAlice, 'a change from a wrong marker to count');

  const room = running.server.documents.get(ROOM);
  assert.ok(room);
  saver.leave();
  impostor.leave();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(room.getConnectionsCount(), 1);
  assert.deepEqual(events.emptied, [], 'the room is not empty while Alice is connected');

  alice.leave();
  await waitFor(() => events.emptied.length === 1, 'the empty-room report');
  assert.equal(room.getConnectionsCount(), 0);
  assert.deepEqual(events.emptied, [ROOM]);
}

async function verifyStoredRoomReport(running: TestServer, events: ReturnType<typeof recorder>['events']) {
  const alice = await connectClient(running, ROOM);
  alice.document.getText('body').insert(0, 'Stored text.');
  await waitFor(() => events.changed.length > 0, 'the change report');
  alice.leave();
  await waitFor(() => running.server.getDocumentsCount() === 0, 'the room to unload');
  const before = events.changed.length;

  const bob = await connectClient(running, ROOM);
  assert.equal(bob.document.getText('body').toString(), 'Stored text.');
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(events.changed.length, before, 'restoring the room from storage is not an edit');
}

const childScenario = '--verify-autosave-room-reports';
const proofReceipt = 'autosave room reports verified';
if (process.argv[2] === childScenario) {
  await withAutosaveServer(verifyEditorRoomReports);
  console.log(proofReceipt);
} else {
  const { default: test } = await import('node:test');
  test('the server reports editor changes and empty rooms, and ignores the autosave connection', async () => {
    const require = createRequire(import.meta.url);
    const { stdout } = await promisify(execFile)(process.env.SUPERDOC_NODE_EXECUTABLE ?? 'node', [
      '--import', require.resolve('tsx'), fileURLToPath(import.meta.url), childScenario,
    ], { timeout: 60_000 });
    assert.ok(stdout.split(/\r?\n/u).includes(proofReceipt), stdout);
  });

  test('loading a stored room is not reported as a change', () => withAutosaveServer(verifyStoredRoomReport));
}
