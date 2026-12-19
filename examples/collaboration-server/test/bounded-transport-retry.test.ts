import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { on, once } from 'node:events';
import { readdirSync } from 'node:fs';
import { link, mkdir, mkdtemp, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Hocuspocus } from '@hocuspocus/server';
import { createDecoder, readVarString, readVarUint, readVarUint8Array } from 'lib0/decoding';
import { createEncoder, toUint8Array, writeVarString, writeVarUint, writeVarUint8Array } from 'lib0/encoding';
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs';
import { createHocuspocusBoundedTransport } from '../src/bounded-transport.ts';
import { waitFor } from './helpers.ts';

const ROOM = 'sd2/v2.1/checkpoint-retry';
const GENERATION = 'room-generation';
const UPLOAD = 'a'.repeat(32);
const MESSAGE = 90;
const MB = 1024 * 1024;

function request(type: number, append?: (encoder: ReturnType<typeof createEncoder>) => void) {
  const encoder = createEncoder();
  writeVarString(encoder, ROOM);
  writeVarUint(encoder, type);
  append?.(encoder);
  return toUint8Array(encoder);
}

function uploadOffer(attempt = '', bytes?: Uint8Array) {
  return request(MESSAGE, encoder => {
    writeVarUint(encoder, 1);
    writeVarString(encoder, UPLOAD);
    writeVarUint(encoder, bytes?.byteLength ?? 3 * MB);
    writeVarString(encoder, bytes ? createHash('sha256').update(bytes).digest('hex') : 'b'.repeat(64));
    writeVarString(encoder, attempt);
  });
}

function createTestServer(directory: string, readOnly = false) {
  return new Hocuspocus({
    port: 0,
    address: '127.0.0.1',
    quiet: true,
    stopOnSignals: false,
    async onAuthenticate({ token, connection }) {
      assert.equal(token, 'test-token');
      connection.readOnly = readOnly;
    },
    extensions: [createHocuspocusBoundedTransport({
      directory,
      generation: () => GENERATION,
      async persist() {},
    })],
  });
}

function uploadDirectory(directory: string) {
  const scope = createHash('sha256').update(JSON.stringify([ROOM, GENERATION, ''])).digest('hex');
  return join(directory, scope);
}

const replies = new WeakMap<WebSocket, ReturnType<typeof on>>();

async function nextFrame(socket: WebSocket) {
  let stream = replies.get(socket);
  if (!stream) {
    stream = on(socket, 'message', { close: ['close'], signal: AbortSignal.timeout(10_000) });
    replies.set(socket, stream);
  }
  const reply = await stream.next();
  assert.ok(!reply.done, 'Expected a transfer reply before close');
  const message: unknown = reply.value[0];
  assert.ok(message instanceof MessageEvent && message.data instanceof ArrayBuffer);
  const decoder = createDecoder(new Uint8Array(message.data));
  assert.equal(readVarString(decoder), ROOM);
  return decoder;
}

async function control(socket: WebSocket) {
  const decoder = await nextFrame(socket);
  assert.equal(readVarUint(decoder), MESSAGE);
  return decoder;
}

function requestInitialSync(socket: WebSocket) {
  socket.send(request(0, encoder => {
    writeVarUint(encoder, 0);
    writeVarUint8Array(encoder, Uint8Array.of(0));
  }));
}

async function connectToRoom(
  server: Hocuspocus,
  sockets: WebSocket[],
  join: 'fresh' | 'fresh-after-awareness' | 'probe' | 'probe-after-awareness' = 'fresh',
) {
  const socket = new WebSocket(`ws://127.0.0.1:${server.address.port}?sdBoundedSync=1`);
  sockets.push(socket);
  socket.binaryType = 'arraybuffer';
  await once(socket, 'open', { signal: AbortSignal.timeout(5_000) });
  const authenticated = nextFrame(socket);
  if (join.endsWith('-after-awareness')) socket.send(request(1, encoder => writeVarUint8Array(encoder, Uint8Array.of(0))));
  if (join === 'fresh-after-awareness') requestInitialSync(socket);
  socket.send(request(2, encoder => {
    writeVarUint(encoder, 0);
    writeVarString(encoder, 'test-token');
  }));
  if (join === 'fresh') requestInitialSync(socket);
  else if (join.startsWith('probe')) socket.send(request(3));
  assert.equal(readVarUint(await authenticated), 2);
  const decoder = await control(socket);
  assert.equal(readVarUint(decoder), 0);
  assert.equal(readVarString(decoder), GENERATION);
  if (join.startsWith('fresh')) {
    for (const step of [0, 1]) {
      const sync = await nextFrame(socket);
      assert.deepEqual([readVarUint(sync), readVarUint(sync)], [0, step]);
    }
  }
  return socket;
}

async function readDownloadOffer(socket: WebSocket, offer: ReturnType<typeof control>) {
  const decoder = await offer;
  assert.equal(readVarUint(decoder), 1);
  const id = readVarString(decoder);
  const bytes = new Uint8Array(readVarUint(decoder));
  const digest = readVarString(decoder);
  let offset = 0;
  function sendOffset(type: number, at: number) {
    socket.send(request(MESSAGE, encoder => {
      writeVarUint(encoder, type);
      writeVarString(encoder, id);
      writeVarUint(encoder, at);
    }));
  }
  return {
    id, length: bytes.byteLength,
    acknowledge(at: number) { sendOffset(3, at); },
    async next() {
      sendOffset(3, offset);
      await this.receive();
    },
    resume(reconnected: WebSocket) {
      socket = reconnected;
      sendOffset(5, offset);
    },
    async receive() {
      const decoder = await control(socket);
      assert.equal(readVarUint(decoder), 2);
      assert.equal(readVarString(decoder), id);
      assert.equal(readVarUint(decoder), offset);
      const data = readVarUint8Array(decoder);
      bytes.set(data, offset);
      offset += data.byteLength;
    },
    async readAll() {
      while (offset < bytes.byteLength) await this.next();
    },
    async finish(doc: Doc, syncType = 2) {
      await this.readAll();
      assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
      const decoder = createDecoder(bytes);
      assert.equal(readVarString(decoder), ROOM);
      assert.equal(readVarUint(decoder), 0);
      assert.equal(readVarUint(decoder), syncType);
      applyUpdate(doc, readVarUint8Array(decoder));
      sendOffset(4, offset);
    },
  };
}

test('a new connection can retry an upload after checkpoint initialization fails', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-retry-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  try {
    await server.listen();
    const offer = uploadOffer();
    const first = await connectToRoom(server, sockets);
    const cursor = join(uploadDirectory(dir), 'upload-' + UPLOAD + '.cursor');
    await mkdir(cursor);
    const firstClosed = once(first, 'close', { signal: AbortSignal.timeout(5_000) });
    first.send(offer);
    const [failure] = await firstClosed as [CloseEvent];
    await rm(cursor, { recursive: true });

    const second = await connectToRoom(server, sockets);
    const resumed = control(second);
    second.send(offer);
    const decoder = await resumed;
    assert.equal(readVarUint(decoder), 3);
    assert.equal(readVarString(decoder), UPLOAD);
    assert.equal(readVarUint(decoder), 0);
    assert.equal(failure.code, 1013);
  } finally {
    for (const socket of sockets) socket.close();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a fresh sync replayed after awareness can download overlapping large edits', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-overlap-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  const doc = new Doc();
  try {
    await server.listen();
    const writer = await server.openDirectConnection(ROOM);
    try {
      const reader = await connectToRoom(server, sockets, 'fresh-after-awareness');
      const first = new Uint8Array(3 * MB + 13).fill(42);
      const second = new Uint8Array(9 * MB + 29).fill(71);
      const firstOffer = readDownloadOffer(reader, control(reader));
      await writer.transact(document => { document.getMap('files').set('first', first); });
      const firstDownload = await firstOffer;
      await firstDownload.next();
      await writer.transact(document => { document.getMap('files').set('second', second); });
      await firstDownload.readAll();
      const checkpoint = join(uploadDirectory(dir), 'download-' + firstDownload.id + '.json');
      const confirmCompleteDownload = async () => {
        firstDownload.acknowledge(3 * MB);
        const reply = await control(reader);
        assert.deepEqual([readVarUint(reply), readVarString(reply), readVarUint(reply)], [3, firstDownload.id, firstDownload.length]);
      };
      await confirmCompleteDownload();
      const distinguishableActivity = new Date(Date.now() - 1000);
      await utimes(checkpoint, distinguishableActivity, distinguishableActivity);
      const lastActivity = (await stat(checkpoint)).mtimeMs;
      await confirmCompleteDownload();
      assert.equal((await stat(checkpoint)).mtimeMs, lastActivity);
      assert.equal(doc.getMap('files').size, 0);
      await firstDownload.finish(doc);
      const secondDownload = await readDownloadOffer(reader, control(reader));
      await secondDownload.finish(doc);
      assert.deepEqual([...doc.getMap('files')], [['first', first], ['second', second]]);
      assert.equal(reader.readyState, WebSocket.OPEN);
    } finally {
      await writer.disconnect();
    }
  } finally {
    doc.destroy();
    for (const socket of sockets) socket.close();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('sends at most two chunks per reader and resumes at the retained offset', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-window-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  const docs = [new Doc(), new Doc()];
  try {
    await server.listen();
    const writer = await server.openDirectConnection(ROOM);
    try {
      const readers = await Promise.all(docs.map(() => connectToRoom(server, sockets)));
      const received = [0, 0];
      for (const [index, reader] of readers.entries()) {
        reader.addEventListener('message', ({ data }) => {
          if (data instanceof ArrayBuffer && data.byteLength > MB) received[index]++;
        });
      }
      const offers = readers.map(reader => readDownloadOffer(reader, control(reader)));
      const bytes = new Uint8Array(5 * MB + 19).fill(84);
      await writer.transact(document => { document.getMap('files').set('large', bytes); });
      const [first, second] = await Promise.all(offers);
      await Promise.all([first.next(), second.next()]);
      await second.receive();
      await writer.transact(document => { document.getText('marker').insert(0, 'concurrent'); });

      await waitFor(() => received[0] >= 2, 'both first-window frames to reach the first socket');
      const closed = once(readers[0], 'close');
      readers[0].close();
      await closed;
      const reconnected = await connectToRoom(server, sockets, 'probe');
      first.resume(reconnected);
      await first.receive();
      await first.finish(docs[0]);
      assert.deepEqual(received, [2, 2]);
      second.acknowledge(MB);
      await second.finish(docs[1]);
      for (const doc of docs) assert.deepEqual(doc.getMap('files').get('large'), bytes);
      const marker = await nextFrame(readers[1]);
      assert.equal(readVarUint(marker), 0);
      assert.equal(readVarUint(marker), 2);
      applyUpdate(docs[1], readVarUint8Array(marker));
      assert.equal(docs[1].getText('marker').toString(), 'concurrent');
    } finally {
      await writer.disconnect();
    }
  } finally {
    for (const socket of sockets) socket.close();
    for (const doc of docs) doc.destroy();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('startup expires only unused spool files and resumes a checkpoint with recent progress', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-sweep-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  try {
    const scope = uploadDirectory(dir);
    await mkdir(scope);
    const active = 'upload-' + UPLOAD;
    const expired = 'upload-' + 'e'.repeat(32);
    const expiredTemporary = expired + '.json.' + 'e'.repeat(16) + '.tmp';
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    const files = [
      [active + '.data', new Uint8Array(MB)],
      [active + '.json', JSON.stringify({ id: UPLOAD, length: 3 * MB, digest: 'b'.repeat(64) })],
      [expired + '.data', 'older transfer'],
      [expired + '.cursor', '0'],
      [expiredTemporary, 'abandoned write'],
      ['application-data.bin', 'unrelated application file'],
    ] satisfies [string, string | Uint8Array][];
    for (const [name, value] of files) {
      const path = join(scope, name);
      await writeFile(path, value);
      await utimes(path, old, old);
    }
    await writeFile(join(scope, active + '.cursor'), String(MB));
    await server.listen();
    assert.deepEqual((await readdir(scope)).sort(), [
      'application-data.bin', active + '.cursor', active + '.data', active + '.json',
    ]);
    const reader = await connectToRoom(server, sockets);
    const resumed = control(reader);
    reader.send(uploadOffer());
    const decoder = await resumed;
    assert.deepEqual([readVarUint(decoder), readVarString(decoder), readVarUint(decoder)], [3, UPLOAD, MB]);
  } finally {
    for (const socket of sockets) socket.close();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('backpressures small messages when the client stalls a large download', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-backpressure-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  try {
    await server.listen();
    const writer = await server.openDirectConnection(ROOM);
    try {
      const stalled = await connectToRoom(server, sockets);
      const firstOffer = readDownloadOffer(stalled, control(stalled));
      await writer.transact(document => {
        document.getMap('files').set('first', new Uint8Array(3 * MB));
      });
      await firstOffer;
      const closed = once(stalled, 'close', { signal: AbortSignal.timeout(5_000) });
      for (let index = 0; index < 6; index += 1) {
        await writer.transact(document => {
          document.getMap('files').set(String(index), new Uint8Array(MB + MB / 2).fill(index + 1));
        });
      }
      const [event] = await closed;
      assert.equal(event.code, 1013);
      assert.equal(event.reason, 'Collaboration download backlog');
    } finally {
      await writer.disconnect();
    }
  } finally {
    for (const socket of sockets) socket.close();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('refuses a prepared upload before spooling on a transfer-only server', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-reserved-offer-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  try {
    await server.listen();
    const socket = await connectToRoom(server, sockets);
    const rejected = control(socket);
    socket.send(uploadOffer('unnegotiated-attempt'));
    const decoder = await rejected;
    assert.deepEqual([readVarUint(decoder), readVarString(decoder)], [7, UPLOAD]);
    assert.deepEqual(await readdir(uploadDirectory(dir)), []);
    assert.equal(socket.readyState, WebSocket.OPEN);
  } finally {
    for (const socket of sockets) socket.close();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('cold joins after small edits retain one cached snapshot and resume interrupted readers after restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-cache-'));
  const cache = join(dir, createHash('sha256').update(JSON.stringify([ROOM, GENERATION])).digest('hex'));
  const files = uploadDirectory(dir);
  const sockets: WebSocket[] = [];
  const readerDoc = new Doc();
  let server = createTestServer(dir);
  async function coldJoin() {
    const socket = await connectToRoom(server, sockets, 'probe');
    requestInitialSync(socket);
    const syncStep = await nextFrame(socket);
    assert.equal(readVarUint(syncStep), 0);
    assert.equal(readVarUint(syncStep), 0);
    return { socket, transfer: await readDownloadOffer(socket, control(socket)) };
  }
  async function disconnect(socket: WebSocket) {
    const closed = once(socket, 'close');
    socket.close();
    await closed;
  }
  try {
    await server.listen();
    const writer = await server.openDirectConnection(ROOM);
    const asset = new Uint8Array(3 * MB).fill(37);
    await writer.transact(document => { document.getMap('files').set('asset', asset); });
    const [interrupted, concurrent] = await Promise.all([coldJoin(), coldJoin()]);
    const originalLinks = (await readdir(files)).filter(name => name.endsWith('.data'));
    assert.equal(originalLinks.length, 2);
    const [first, second] = await Promise.all(originalLinks.map(name => stat(join(files, name))));
    assert.equal(first.ino, second.ino);
    await concurrent.transfer.finish(readerDoc, 1);
    await disconnect(concurrent.socket);
    await interrupted.transfer.next();
    await disconnect(interrupted.socket);
    const cachedBytes: number[] = [];
    const cachedCounts: number[] = [];
    try {
      for (let index = 0; index < 3; index++) {
        await writer.transact(document => { document.getText('edits').insert(index, 'x'); });
        const reader = await coldJoin();
        await reader.transfer.finish(readerDoc, 1);
        await disconnect(reader.socket);
        assert.equal(readerDoc.getText('edits').toString(), 'x'.repeat(index + 1));
        const names = await readdir(cache);
        const stats = await Promise.all(names.map(name => stat(join(cache, name))));
        cachedCounts.push(names.length);
        cachedBytes.push(stats.reduce((total, file) => total + file.size, 0));
      }
    } finally {
      await writer.disconnect();
    }
    t.diagnostic('Cached snapshot bytes after each edit and cold close: ' + cachedBytes.join(', '));
    assert.deepEqual(cachedCounts, [1, 1, 1]);
    await waitFor(() => readdirSync(files).filter(name => name.endsWith('.data')).length === 1,
      'completed transfers to release their links while the interrupted transfer retains its bytes');
    t.diagnostic('Interrupted checkpoint bytes on its separate inode: ' + first.size);
    assert.deepEqual(readerDoc.getMap('files').get('asset'), asset);
    await server.destroy();
    server = createTestServer(dir);
    await server.listen();
    assert.deepEqual(await readdir(cache), []);
    const resumedDoc = new Doc();
    try {
      interrupted.transfer.resume(await connectToRoom(server, sockets, 'probe'));
      await interrupted.transfer.receive();
      await interrupted.transfer.finish(resumedDoc, 1);
      assert.deepEqual(resumedDoc.getMap('files').get('asset'), asset);
      assert.equal(resumedDoc.getText('edits').toString(), '');
    } finally {
      resumedDoc.destroy();
    }
  } finally {
    for (const socket of sockets) socket.close();
    readerDoc.destroy();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a shared payload cannot extend an abandoned reader checkpoint lifetime', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-shared-expiry-'));
  const server = createTestServer(dir);
  try {
    const scope = uploadDirectory(dir);
    await mkdir(scope);
    const abandoned = 'download-' + 'a'.repeat(32);
    const recent = 'download-' + 'b'.repeat(32);
    await writeFile(join(scope, abandoned + '.data'), 'shared bytes');
    await link(join(scope, abandoned + '.data'), join(scope, recent + '.data'));
    await writeFile(join(scope, abandoned + '.json'), '{}');
    await writeFile(join(scope, recent + '.json'), '{}');
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await utimes(join(scope, abandoned + '.json'), old, old);
    await server.listen();
    assert.deepEqual((await readdir(scope)).sort(), [recent + '.data', recent + '.json']);
  } finally {
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('resumes the previous download after pre-auth awareness and a concurrent large edit', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-resume-edit-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  const readerDoc = new Doc();
  try {
    await server.listen();
    const writer = await server.openDirectConnection(ROOM);
    try {
      const socket = await connectToRoom(server, sockets);
      const firstOffer = readDownloadOffer(socket, control(socket));
      const initial = new Uint8Array(3 * MB).fill(42);
      await writer.transact(document => { document.getMap('files').set('initial', initial); });
      const initialDownload = await firstOffer;
      await initialDownload.next();
      const closed = once(socket, 'close');
      socket.close();
      await closed;

      const replacement = await connectToRoom(server, sockets, 'probe-after-awareness');
      const edit = new Uint8Array(3 * MB).fill(71);
      await writer.transact(document => { document.getMap('files').set('edit', edit); });
      initialDownload.resume(replacement);
      await initialDownload.receive();
      await initialDownload.finish(readerDoc);
      assert.deepEqual([...readerDoc.getMap('files')], [['initial', initial]]);
      const later = await readDownloadOffer(replacement, control(replacement));
      await later.readAll();
      const replacementClosed = once(replacement, 'close');
      replacement.close();
      await replacementClosed;

      const final = await connectToRoom(server, sockets, 'probe');
      later.resume(final);
      const attached = await control(final);
      assert.deepEqual([readVarUint(attached), readVarString(attached), readVarUint(attached)], [3, later.id, later.length]);
      await later.finish(readerDoc);
      assert.deepEqual([...readerDoc.getMap('files')], [['initial', initial], ['edit', edit]]);
      await waitFor(() => !readdirSync(uploadDirectory(dir)).some(file => file.endsWith('.data')), 'both completed download links to be released');
    } finally {
      await writer.disconnect();
    }
  } finally {
    for (const socket of sockets) socket.close();
    readerDoc.destroy();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('reports an unavailable checkpoint before offering an edit queued during negotiation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-gone-edit-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  const readerDoc = new Doc();
  try {
    await server.listen();
    const writer = await server.openDirectConnection(ROOM);
    try {
      const reader = await connectToRoom(server, sockets, 'probe-after-awareness');
      const asset = new Uint8Array(3 * MB).fill(41);
      await writer.transact(document => { document.getMap('files').set('asset', asset); });
      const missingId = 'f'.repeat(32);
      reader.send(request(MESSAGE, encoder => {
        writeVarUint(encoder, 5);
        writeVarString(encoder, missingId);
        writeVarUint(encoder, MB);
      }));
      const gone = await control(reader);
      assert.deepEqual([readVarUint(gone), readVarString(gone)], [6, missingId]);
      const download = await readDownloadOffer(reader, control(reader));
      await download.finish(readerDoc);
      assert.deepEqual(readerDoc.getMap('files').get('asset'), asset);
    } finally {
      await writer.disconnect();
    }
  } finally {
    for (const socket of sockets) socket.close();
    readerDoc.destroy();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

function sendChunk(socket: WebSocket, bytes: Uint8Array, at: number) {
  socket.send(request(MESSAGE, encoder => {
    writeVarUint(encoder, 2);
    writeVarString(encoder, UPLOAD);
    writeVarUint(encoder, at);
    writeVarUint8Array(encoder, bytes.subarray(at, at + MB));
  }));
}

async function expectOffset(socket: WebSocket, offset: number, kind = 3) {
  const decoder = await control(socket);
  assert.deepEqual([readVarUint(decoder), readVarString(decoder), readVarUint(decoder)], [kind, UPLOAD, offset]);
}

test('a checkpoint write failure resumes an authorized upload at the last durable byte', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-cursor-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  const source = new Doc();
  const asset = new Uint8Array(3 * MB).fill(83);
  source.getMap('files').set('asset', asset);
  const bytes = request(0, encoder => {
    writeVarUint(encoder, 2);
    writeVarUint8Array(encoder, encodeStateAsUpdate(source));
  });
  try {
    await server.listen();
    const socket = await connectToRoom(server, sockets);
    const offer = uploadOffer('', bytes);
    socket.send(offer);
    await expectOffset(socket, 0);
    sendChunk(socket, bytes, 0);
    await expectOffset(socket, MB);
    const cursor = join(uploadDirectory(dir), 'upload-' + UPLOAD + '.cursor');
    await rename(cursor, cursor + '.saved');
    await mkdir(cursor);
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(5000) });
    sendChunk(socket, bytes, MB);
    const [event] = await closed;
    assert.equal(event.code, 1013);
    await rm(cursor, { recursive: true });
    await rename(cursor + '.saved', cursor);
    const replacement = await connectToRoom(server, sockets, 'probe');
    replacement.send(offer);
    await expectOffset(replacement, MB);
    for (let offset = MB; offset < bytes.length; offset += MB) {
      sendChunk(replacement, bytes, offset);
      await expectOffset(replacement, Math.min(offset + MB, bytes.length));
    }
    await expectOffset(replacement, bytes.length, 4);
    assert.deepEqual(server.documents.get(ROOM)?.getMap('files').get('asset'), asset);
  } finally {
    for (const socket of sockets) socket.close();
    source.destroy();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a temporary sync policy failure leaves the completed upload available for retry', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-policy-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  const source = new Doc();
  const asset = new Uint8Array(3 * MB).fill(19);
  source.getMap('files').set('asset', asset);
  const bytes = request(0, encoder => {
    writeVarUint(encoder, 2);
    writeVarUint8Array(encoder, encodeStateAsUpdate(source));
  });
  try {
    await server.listen();
    const socket = await connectToRoom(server, sockets);
    const room = server.documents.get(ROOM);
    assert.ok(room);
    // SD-5723: the pinned Hocuspocus 2 host needs the beforeSync callback supplied by newer hosts.
    let rejectedMessage: Uint8Array | undefined;
    const callbacks = room.getConnections()[0].callbacks;
    const writersDuringPostHook: number[] = [];
    callbacks.afterHandleMessage = async (_connection: unknown, message: Uint8Array) => {
      writersDuringPostHook.push(room.getConnections().length);
      await new Promise(resolve => setImmediate(resolve));
      writersDuringPostHook.push(room.getConnections().length);
      rejectedMessage = message;
    };
    callbacks.beforeSync = async () => {
      throw { code: 1013, reason: 'Temporarily unavailable' };
    };
    const offer = uploadOffer('', bytes);
    socket.send(offer);
    await expectOffset(socket, 0);
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(5000) });
    for (let offset = 0; offset < bytes.length; offset += MB) {
      sendChunk(socket, bytes, offset);
      await expectOffset(socket, Math.min(offset + MB, bytes.length));
    }
    const [failure] = await closed;
    assert.equal(failure.code, 1013);
    assert.equal(failure.reason, 'Temporarily unavailable');
    assert.deepEqual(writersDuringPostHook, [1, 1]);
    assert.ok(rejectedMessage);
    assert.equal(Buffer.compare(rejectedMessage, bytes), 0);
    assert.equal(room.getMap('files').has('asset'), false);
    assert.ok(!(await readdir(uploadDirectory(dir))).includes('upload-' + UPLOAD + '.done'));

    const resetting = await connectToRoom(server, sockets, 'probe');
    const retryRoom = server.documents.get(ROOM);
    assert.ok(retryRoom);
    retryRoom.getConnections()[0].callbacks.beforeSync = async () => { throw new Error('Host restarting'); };
    const reset = once(resetting, 'close', { signal: AbortSignal.timeout(5000) });
    resetting.send(offer);
    const [resetEvent] = await reset;
    assert.equal(resetEvent.code, 4205);
    assert.equal(resetEvent.reason, 'Reset Connection');
    assert.equal(retryRoom.getMap('files').has('asset'), false);

    const replacement = await connectToRoom(server, sockets, 'probe');
    replacement.send(offer);
    await expectOffset(replacement, bytes.length, 4);
    assert.deepEqual(server.documents.get(ROOM)?.getMap('files').get('asset'), asset);
  } finally {
    for (const socket of sockets) socket.close();
    source.destroy();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a disconnected writer receives its original policy denial when it reoffers the checkpoint', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-denied-'));
  const server = createTestServer(dir);
  const sockets: WebSocket[] = [];
  const source = new Doc();
  source.getMap('files').set('asset', new Uint8Array(3 * MB));
  const bytes = request(0, encoder => {
    writeVarUint(encoder, 2);
    writeVarUint8Array(encoder, encodeStateAsUpdate(source));
  });
  let postStarted = false;
  let finishPost!: () => void;
  const postFinished = new Promise<void>(resolve => { finishPost = resolve; });
  let policyCalls = 0;
  const deny = async () => {
    policyCalls++;
    throw { code: 4403, reason: 'Editing permission revoked' };
  };
  try {
    await server.listen();
    const writer = await connectToRoom(server, sockets);
    const room = server.documents.get(ROOM);
    assert.ok(room);
    const callbacks = room.getConnections()[0].callbacks;
    callbacks.beforeSync = deny;
    callbacks.afterHandleMessage = async () => { postStarted = true; await postFinished; };
    const offer = uploadOffer('', bytes);
    writer.send(offer);
    await expectOffset(writer, 0);
    for (let offset = 0; offset < bytes.length; offset += MB) {
      sendChunk(writer, bytes, offset);
      await expectOffset(writer, Math.min(offset + MB, bytes.length));
    }
    await waitFor(() => postStarted, 'host processing the denied edit');
    const disconnected = once(writer, 'close', { signal: AbortSignal.timeout(5000) });
    writer.close();
    await disconnected;
    const retry = await connectToRoom(server, sockets, 'probe');
    const retryRoom = server.documents.get(ROOM);
    assert.ok(retryRoom);
    retryRoom.getConnections()[0].callbacks.beforeSync = deny;
    const rejected = once(retry, 'close', { signal: AbortSignal.timeout(5000) });
    retry.send(offer);
    finishPost();
    const [event] = await rejected;
    assert.equal(event.code, 4403);
    assert.equal(event.reason, 'Editing permission revoked');
    assert.equal(policyCalls, 1);
    assert.equal(retryRoom.getMap('files').has('asset'), false);
    assert.ok(!(await readdir(uploadDirectory(dir))).includes('upload-' + UPLOAD + '.done'));
  } finally {
    finishPost();
    for (const socket of sockets) socket.close();
    source.destroy();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a viewer receives the whole room and cannot open an upload checkpoint', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'superdoc-bounded-viewer-'));
  const server = createTestServer(dir, true);
  const sockets: WebSocket[] = [];
  const view = new Doc();
  try {
    await server.listen();
    const writer = await server.openDirectConnection(ROOM);
    try {
      const asset = new Uint8Array(3 * MB).fill(57);
      await writer.transact(document => { document.getMap('files').set('asset', asset); });
      const reader = await connectToRoom(server, sockets, 'probe');
      requestInitialSync(reader);
      const sync = await nextFrame(reader);
      assert.deepEqual([readVarUint(sync), readVarUint(sync)], [0, 0]);
      const download = await readDownloadOffer(reader, control(reader));
      await download.finish(view, 1);
      assert.deepEqual(view.getMap('files').get('asset'), asset);
      const closed = once(reader, 'close', { signal: AbortSignal.timeout(3000) });
      reader.send(uploadOffer());
      const [event] = await closed;
      assert.equal(event.code, 4403);
      assert.ok(!(await readdir(uploadDirectory(dir))).some(file => file.startsWith('upload-')));
    } finally {
      await writer.disconnect();
    }
  } finally {
    for (const socket of sockets) socket.close();
    view.destroy();
    await server.destroy();
    await rm(dir, { recursive: true, force: true });
  }
});
