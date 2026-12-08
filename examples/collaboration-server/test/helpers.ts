import assert from 'node:assert/strict';
import { open as openFile, type FileHandle } from 'node:fs/promises';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { createDecoder, hasContent, readVarString, readVarUint, readVarUint8Array } from 'lib0/decoding';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { Doc } from 'yjs';
import type { Authorize } from '../src/auth/types.ts';
import type { DocxAutosave } from '../src/docx/types.ts';
import { createCollaborationServer, type CollaborationServerOptions } from '../src/create-server.ts';
import { createFileRoomStore } from '../src/storage/file.ts';
import type { RoomStore } from '../src/storage/types.ts';

export function inspectPreparedCreationFrame(room: string, bytes: Uint8Array): 'reuse' | Uint8Array | undefined {
  const decoder = createDecoder(bytes);
  if (readVarString(decoder) !== room) return;
  const type = readVarUint(decoder);
  if (type === 0 && readVarUint(decoder) === 2) return readVarUint8Array(decoder);
  if (type !== 90 || readVarUint(decoder) !== 4) return;
  readVarString(decoder);
  readVarUint(decoder);
  if (hasContent(decoder) && readVarUint(decoder) === 1) return 'reuse';
}

export async function waitFor(condition: () => boolean, what: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export async function interruptDirectorySync(t: TestContext, directory: string, shouldFail = async () => true) {
  const parent = await openFile(directory, 'r');
  const { dev, ino } = await parent.stat();
  const prototype = Reflect.getPrototypeOf(parent);
  const original = parent.sync;
  await parent.close();
  assert.ok(prototype && 'sync' in prototype);
  const fault = { fail: true, attempts: 0 };
  t.mock.method(prototype as Pick<FileHandle, 'sync'>, 'sync', async function (this: FileHandle) {
    const entry = await this.stat();
    if (entry.dev === dev && entry.ino === ino) {
      fault.attempts++;
      if (fault.fail && (await shouldFail())) throw new Error('directory sync interrupted');
    }
    await original.call(this);
  });
  return fault;
}

export async function freePort() {
  const probe = createNetServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

export interface Client {
  document: Doc;
  closeCode(): number | undefined;
  pendingChanges(): number;
  leave(): void;
}

export interface TestServer {
  port: number;
  server: ReturnType<typeof createCollaborationServer>;
  clients: Client[];
}

export async function startServer(
  t: TestContext,
  options: {
    storageDirectory: string;
    roomStore?: RoomStore;
    authorize?: Authorize | null;
    docxAutosave?: DocxAutosave | null;
    writerCompatibility?: CollaborationServerOptions['writerCompatibility'];
  },
): Promise<TestServer> {
  const port = await freePort();
  const server = createCollaborationServer({
    port,
    host: '127.0.0.1',
    roomStore: options.roomStore ?? createFileRoomStore(options.storageDirectory),
    authorize: options.authorize ?? null,
    writerCompatibility: options.writerCompatibility,
    docxAutosave: options.docxAutosave ?? null,
    debounceMs: 50,
    maxDebounceMs: 200,
  });
  await server.listen();
  const started: TestServer = { port, server, clients: [] };
  t.after(async () => {
    for (const client of started.clients) client.leave();
    await server.destroy();
  });
  return started;
}

export interface OpenOptions {
  token?: string | (() => string);
  document?: Doc;
  parameters?: Record<string, string>;
  waitMs?: number;
}

export async function open(server: Pick<TestServer, 'port' | 'clients'>, room: string, { token, parameters, waitMs = 5000, document = new Doc() }: OpenOptions = {}) {
  let outcome: 'synced' | 'denied' | 'pending' | undefined;
  let closeCode: number | undefined;
  let denialReason: string | undefined;
  const socket = new HocuspocusProviderWebsocket({ url: `ws://127.0.0.1:${server.port}`, parameters: parameters ?? {} });
  const provider = new HocuspocusProvider({
    websocketProvider: socket,
    name: room,
    document,
    ...(token === undefined ? {} : { token }),
    onSynced: () => {
      outcome ??= 'synced';
    },
    onAuthenticationFailed: ({ reason }) => {
      denialReason = reason;
      outcome ??= 'denied';
    },
    onClose: ({ event }) => {
      closeCode = event.code;
      if (event.code === 4401 || event.code === 4403) {
        denialReason ??= event.reason;
        outcome ??= 'denied';
        provider.disconnect();
      }
    },
  });
  const client: Client = {
    document,
    closeCode: () => closeCode,
    pendingChanges: () => provider.unsyncedChanges,
    leave() {
      provider.destroy();
      socket.destroy();
    },
  };
  server.clients.push(client);
  const deadline = Date.now() + waitMs;
  while (outcome === undefined && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
  return { ...client, outcome: outcome ?? 'pending', denialReason };
}

export async function connect(server: Pick<TestServer, 'port' | 'clients'>, room: string, options: OpenOptions = {}): Promise<Client> {
  const opened = await open(server, room, options);
  if (opened.outcome !== 'synced') throw new Error(`Expected to sync ${room}, but access was ${opened.outcome}.`);
  return opened;
}
