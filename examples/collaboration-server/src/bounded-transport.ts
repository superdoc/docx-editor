import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { link, open, mkdir, readFile, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { IncomingMessage, MessageReceiver, type Connection, type Extension } from '@hocuspocus/server';
import { createDecoder, hasContent, readVarString, readVarUint, readVarUint8Array } from 'lib0/decoding';
import { createEncoder, toUint8Array, writeVarString, writeVarUint, writeVarUint8Array } from 'lib0/encoding';
import { applyUpdate, decodeUpdateV2, snapshot, snapshotContainsUpdate, UpdateDecoderV1 } from 'yjs';
import { handleRoomCreationStateless, type HocuspocusRoomCreation } from './room-creation.ts';

export { createHocuspocusRoomCreation, type HocuspocusRoomCreation, type HocuspocusRoomCreationOptions } from './room-creation.ts';
export { decideCollaborationWriterAccess, type CollaborationWriterAccess, type CollaborationWriterPolicy, type CollaborationWriterRequest } from './writer-compatibility.ts';
export { repairRoom, type RoomRepair, type RoomRepairFinding } from './repair-room.ts';
export type { RoomCreationAttempt, RoomCreationOutcome, RoomCreationStore } from './storage/types.ts';

const BOUNDED_MESSAGE_BYTES = 2 * 1024 * 1024;
const BOUNDED_MESSAGE_TYPE = 90;
const BOUNDED_FEATURE_PREPARED_CREATE = 1;
const BOUNDED_FEATURE_REUSE_PREPARED_UPDATE = 2;
const REUSE_PREPARED_UPDATE = 1;
const CHUNK_BYTES = 1024 * 1024;
const DOWNLOAD_WINDOW_CHUNKS = 2;
const MAX_LOGICAL_BYTES = 2 ** 31 - 1;
const MAX_SNAPSHOT_WRITERS = 2;
const BACKLOG_BYTES = 4 * BOUNDED_MESSAGE_BYTES;
const RETENTION_MS = 24 * 60 * 60 * 1000;
const HEADER = /^([a-f0-9]{32})$/;
const DIGEST = /^[a-f0-9]{64}$/;
const TRANSFER_CHECKPOINT_FILE = /^((?:upload|download)-[a-f0-9]{32})\.(?:data|json|cursor|done)$/;
const CHECKPOINT_TEMP_FILE = /^((?:(?:upload|download)-[a-f0-9]{32}\.(?:data|json|cursor|done)|[a-f0-9]{64}))\.[a-f0-9]{16}\.tmp$/;

class ValidationDecoder extends UpdateDecoderV1 {
  override readBuf(): Uint8Array {
    return readVarUint8Array(this.restDecoder);
  }
}

const TransferMessage = {
  Hello: 0,
  Offer: 1,
  Data: 2,
  Offset: 3,
  Complete: 4,
  Resume: 5,
  Gone: 6,
  Rejected: 7,
} as const;
type TransferMessage = (typeof TransferMessage)[keyof typeof TransferMessage];

export interface HocuspocusBoundedTransportOptions {
  directory: string;
  generation(connection: Connection): string | undefined;
  persist(connection: Connection): Promise<unknown>;
  principal?(connection: Connection): string;
  creation?: HocuspocusRoomCreation;
  admitDefaults?(connection: Connection, frame: Uint8Array): void;
  composeDefaults?(connection: Connection, payload: Uint8Array): Uint8Array | undefined;
}

interface TransferMetadata {
  id: string;
  length: number;
  digest: string;
  createAttemptId?: string;
}

interface Transfer extends TransferMetadata {
  path: string;
  offset: number;
  rejection?: { code: number; reason: string };
}

type UploadTransfer = Transfer & { reusePreparedUpdate: boolean };

interface DownloadCheckpoint {
  length: number;
  digest: string;
  file: string;
  staged: Promise<void>;
  release(): void;
}

type Encoder = ReturnType<typeof createEncoder>;
type Decoder = ReturnType<typeof createDecoder>;

function sha256(bytes: string | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function frame(room: string, kind: TransferMessage, body: (encoder: Encoder) => void): Uint8Array {
  const encoder = createEncoder();
  writeVarString(encoder, room);
  writeVarUint(encoder, BOUNDED_MESSAGE_TYPE);
  writeVarUint(encoder, kind);
  body(encoder);
  const bytes = toUint8Array(encoder);
  if (bytes.byteLength > BOUNDED_MESSAGE_BYTES) throw new Error('Collaboration transfer message exceeded the negotiated budget.');
  return bytes;
}

function writeMetadata(encoder: Encoder, metadata: TransferMetadata): void {
  writeVarString(encoder, metadata.id);
  writeVarUint(encoder, metadata.length);
  writeVarString(encoder, metadata.digest);
}

function readMetadata(id: string, decoder: Decoder): TransferMetadata {
  const length = readVarUint(decoder);
  const digest = readVarString(decoder);
  const createAttemptId = readVarString(decoder) || undefined;
  if (length <= (createAttemptId ? 0 : BOUNDED_MESSAGE_BYTES) || length > MAX_LOGICAL_BYTES ||
      !DIGEST.test(digest) || (createAttemptId && createAttemptId.length > 128)) {
    throw new Error('Invalid collaboration transfer offer.');
  }
  return { id, length, digest, createAttemptId };
}

function syncDirectory(directory: string): void {
  const fd = openSync(directory, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function durableWrite(directory: string, path: string, data: Uint8Array | string): void {
  const temporary = path + '.' + randomBytes(8).toString('hex') + '.tmp';
  const fd = openSync(temporary, 'wx', 0o600);
  try {
    writeFileSync(fd, data);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temporary, path);
  syncDirectory(directory);
}

async function fileSize(file: string): Promise<number | undefined> {
  try {
    return (await stat(file)).size;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
}

function isTerminalUploadClose(code: number): boolean {
  return code === 1009 || code === 4400 || code === 4401 || code === 4403;
}

async function readTransfer(path: string, id: string, direction: 'upload' | 'download'): Promise<Transfer | undefined> {
  const size = await fileSize(path + '.data');
  if (size === undefined || !existsSync(path + '.json')) return;
  const meta: unknown = JSON.parse(await readFile(path + '.json', 'utf8'));
  const attemptId = meta && typeof meta === 'object' && 'createAttemptId' in meta &&
    typeof meta.createAttemptId === 'string' ? meta.createAttemptId : undefined;
  const offset = direction === 'upload' ? Number(await readFile(path + '.cursor', 'utf8')) : size;
  if (typeof meta !== 'object' || meta === null || !('length' in meta) || !('digest' in meta) ||
      typeof meta.length !== 'number' || typeof meta.digest !== 'string' || !DIGEST.test(meta.digest) ||
      !Number.isSafeInteger(meta.length) || meta.length <= (attemptId ? 0 : BOUNDED_MESSAGE_BYTES) || meta.length > MAX_LOGICAL_BYTES ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > meta.length || offset > size) {
    throw new Error('Invalid collaboration transfer checkpoint.');
  }
  const transfer: Transfer = { id, path, offset, length: meta.length, digest: meta.digest, createAttemptId: attemptId };
  if ('rejection' in meta) {
    const rejection = meta.rejection;
    if (direction !== 'upload' || offset !== meta.length || typeof rejection !== 'object' || !rejection ||
        !('code' in rejection) || typeof rejection.code !== 'number' || !isTerminalUploadClose(rejection.code) ||
        !('reason' in rejection) || typeof rejection.reason !== 'string') {
      throw new Error('Invalid collaboration upload rejection.');
    }
    transfer.rejection = { code: rejection.code, reason: rejection.reason };
  }
  return transfer;
}

function acknowledgedUpdate(address: string, bytes: Uint8Array, updateOnly = false): { type: number; payload: Uint8Array } | undefined {
  const decoder = createDecoder(bytes);
  if (readVarString(decoder) !== address) throw new Error('Unexpected room in collaboration transfer.');
  const type = readVarUint(decoder);
  if (type === BOUNDED_MESSAGE_TYPE) throw new Error('Unexpected nested collaboration transfer.');
  if (type !== 0) return;
  const syncType = readVarUint(decoder);
  return syncType === 2 || (!updateOnly && syncType === 1) ? { type: syncType, payload: readVarUint8Array(decoder) } : undefined;
}

function isSyncStepOne(messageType: number, decoder: Decoder): boolean {
  return (messageType === 0 || messageType === 4) && readVarUint(decoder) === 0;
}

function messageReceiver(message: IncomingMessage, connection: Connection): MessageReceiver {
  const hocuspocus2Logger = Reflect.get(connection, 'logger');
  return new MessageReceiver(message, hocuspocus2Logger);
}

export function createHocuspocusBoundedTransport(options: HocuspocusBoundedTransportOptions): Extension {
  const { creation } = options;
  const legacyWriteGuard: Extension = {
    async beforeHandleMessage({ connection, update }) {
      await creation?.beforeHandleMessage(options, connection, update);
    },
  };
  const attached = new WeakMap<Connection, (bytes: Uint8Array) => void>();
  const activePaths = new Map<string, object>();
  const epochs = new Map<string, Promise<void>>();
  const writingSnapshots = new Map<string, Promise<void>>();
  const stagingSnapshots = new Map<string, Promise<void>>();
  const snapshotReferences = new Map<string, number>();
  let cachedSnapshot: string | undefined;
  let snapshotPreparation = Promise.resolve();
  let sweepTimer: ReturnType<typeof setInterval> | undefined;

  function scheduleSnapshot(run: () => Promise<void>): Promise<void> {
    const scheduled = snapshotPreparation.then(async () => {
      while (writingSnapshots.size >= MAX_SNAPSHOT_WRITERS) {
        await Promise.race([...writingSnapshots.values()].map((writing) => writing.catch(() => {})));
      }
      await run();
    });
    snapshotPreparation = scheduled.catch(() => {});
    return scheduled;
  }

  function evictSnapshot(path: string): void {
    if (path === cachedSnapshot || snapshotReferences.has(path) || stagingSnapshots.has(path)) return;
    try { rmSync(path, { force: true }); } catch {}
  }

  async function stageSnapshot(directory: string, path: string, bytes: Uint8Array): Promise<void> {
    const inFlight = stagingSnapshots.get(path);
    if (inFlight) return inFlight;
    if (existsSync(path)) return;
    if (stagingSnapshots.size >= 2 * MAX_SNAPSHOT_WRITERS) throw new Error('Collaboration snapshot writers are occupied.');
    const staging = writeSnapshot(directory, path, bytes);
    stagingSnapshots.set(path, staging);
    try {
      await staging;
    } finally {
      stagingSnapshots.delete(path);
      evictSnapshot(path);
    }
  }

  async function writeSnapshot(directory: string, path: string, bytes: Uint8Array): Promise<void> {
    while (writingSnapshots.size >= MAX_SNAPSHOT_WRITERS) {
      await Promise.race([...writingSnapshots.values()].map(writing => writing.catch(() => {})));
    }
    const temporary = path + '.' + randomBytes(8).toString('hex') + '.tmp';
    const work = (async () => {
      const file = await open(temporary, 'wx', 0o600);
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temporary, path);
      syncDirectory(directory);
    })();
    writingSnapshots.set(path, work);
    try {
      await work;
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    } finally {
      writingSnapshots.delete(path);
    }
  }

  function attach(connection: Connection, generation: string): (bytes: Uint8Array) => void {
    const room = connection.document.name;
    const address = 'messageAddress' in connection && typeof connection.messageAddress === 'string'
      ? connection.messageAddress
      : room;
    const updateOrigin = 'messageAddress' in connection ? { source: 'connection', connection } : connection;
    const directory = join(options.directory, sha256(JSON.stringify([room, generation, options.principal?.(connection) ?? ''])));
    const snapshots = join(options.directory, sha256(JSON.stringify([room, generation])));
    if (mkdirSync(directory, { recursive: true, mode: 0o700 }) !== undefined) syncDirectory(options.directory);
    if (mkdirSync(snapshots, { recursive: true, mode: 0o700 }) !== undefined) syncDirectory(options.directory);
    const nativeSend = connection.send.bind(connection);
    const lifetime = {};
    const queue: (Uint8Array | DownloadCheckpoint)[] = [];
    let queuedBytes = 0;
    let queuedCheckpointBytes = 0;
    let closed = false;
    let incoming = Promise.resolve();
    let incomingBytes = 0;
    let upload: UploadTransfer | undefined;
    let download: Transfer | undefined;
    let checkpointing: Promise<void> | undefined;
    let applyingUpload: Uint8Array | undefined;
    let preparedEcho: { update?: Uint8Array; suppressed: boolean } | undefined;
    let sentThrough = 0;
    let awaitingDownloadIntent = true;

    const usable = () => !closed && connection.webSocket.readyState === 1;
    const current = () => usable() && options.generation(connection) === generation;
    const send = (kind: TransferMessage, body: (encoder: Encoder) => void) => {
      if (usable()) nativeSend(frame(address, kind, body));
    };
    const sendOffset = (kind: TransferMessage, transfer: Transfer, offset = transfer.offset) => send(kind, encoder => {
      writeVarString(encoder, transfer.id);
      writeVarUint(encoder, offset);
    });
    const release = (transfer: Transfer | undefined) => {
      if (transfer && activePaths.get(transfer.path) === lifetime) activePaths.delete(transfer.path);
    };
    const fail = (code: number, reason: string) => {
      if (usable()) connection.close({ code, reason });
    };
    const lock = async (path: string, run: () => Promise<void>) => {
      const previous = epochs.get(path) ?? Promise.resolve();
      const task = previous.catch(() => {}).then(run);
      epochs.set(path, task);
      try { return await task; } finally { if (epochs.get(path) === task) epochs.delete(path); }
    };

    function checkpointDownload(bytes: Uint8Array): DownloadCheckpoint {
      const length = bytes.byteLength;
      const digest = sha256(bytes);
      const file = join(snapshots, digest);
      const previous = cachedSnapshot;
      cachedSnapshot = file;
      if (previous && previous !== file) evictSnapshot(previous);
      snapshotReferences.set(file, (snapshotReferences.get(file) ?? 0) + 1);
      return {
        length, digest, file,
        staged: stageSnapshot(snapshots, file, bytes),
        release() {
          const remaining = (snapshotReferences.get(file) ?? 1) - 1;
          if (remaining > 0) snapshotReferences.set(file, remaining);
          else {
            snapshotReferences.delete(file);
            evictSnapshot(file);
          }
        },
      };
    }

    async function offerDownload(checkpoint: DownloadCheckpoint): Promise<void> {
      const id = randomBytes(16).toString('hex');
      const path = join(directory, 'download-' + id);
      const metadata = { id, length: checkpoint.length, digest: checkpoint.digest };
      const transfer = { ...metadata, path, offset: 0 };
      download = transfer;
      sentThrough = 0;
      activePaths.set(path, lifetime);
      try {
        await checkpoint.staged;
        if (!current() || download !== transfer) return;
        const now = new Date();
        await utimes(checkpoint.file, now, now);
        await link(checkpoint.file, path + '.data');
        if (!current() || download !== transfer) {
          await rm(path + '.data', { force: true });
          return;
        }
        durableWrite(directory, path + '.json', JSON.stringify(metadata));
        send(TransferMessage.Offer, encoder => writeMetadata(encoder, metadata));
      } finally {
        checkpoint.release();
      }
    }

    function startDownload(checkpoint: DownloadCheckpoint): void {
      const pending = offerDownload(checkpoint).catch(() => { fail(1013, 'Unable to checkpoint collaboration download'); });
      checkpointing = pending;
      void pending.then(() => { if (checkpointing === pending) checkpointing = undefined; });
    }

    connection.send = (bytes: Uint8Array) => {
      if (!usable()) return;
      if (bytes.byteLength > MAX_LOGICAL_BYTES) {
        fail(4400, 'Collaboration transfer exceeds runtime capacity');
        return;
      }
      if (preparedEcho?.update && !preparedEcho.suppressed && bytes.byteLength > preparedEcho.update.byteLength &&
          current() && !connection.readOnly) {
        const update = acknowledgedUpdate(address, bytes, true)?.payload;
        if (update && Buffer.compare(preparedEcho.update, update) === 0) {
          preparedEcho.suppressed = true;
          return;
        }
      }
      if (applyingUpload && bytes.byteLength > BOUNDED_MESSAGE_BYTES) {
        const update = acknowledgedUpdate(address, bytes);
        if (update && Buffer.compare(applyingUpload, update.payload) === 0) return;
      }
      if (download || awaitingDownloadIntent) {
        if (bytes.byteLength > BOUNDED_MESSAGE_BYTES) {
          if (queuedCheckpointBytes + bytes.byteLength > MAX_LOGICAL_BYTES) {
            fail(1013, 'Collaboration download backlog');
            return;
          }
          const checkpoint = checkpointDownload(bytes);
          queuedCheckpointBytes += checkpoint.length;
          queue.push(checkpoint);
          void checkpoint.staged.catch(() => { fail(1013, 'Unable to checkpoint collaboration download'); });
          return;
        }
        if (queuedBytes + bytes.byteLength > BACKLOG_BYTES) {
          fail(1013, 'Collaboration download backlog');
          return;
        }
        queuedBytes += bytes.byteLength;
        queue.push(bytes);
      } else if (bytes.byteLength <= BOUNDED_MESSAGE_BYTES) nativeSend(bytes);
      else startDownload(checkpointDownload(bytes));
    };

    function flush(): void {
      while (usable() && !awaitingDownloadIntent && !download && queue.length > 0) {
        const next = queue.shift();
        if (!next) return;
        if (next instanceof Uint8Array) {
          queuedBytes -= next.byteLength;
          nativeSend(next);
        } else {
          queuedCheckpointBytes -= next.length;
          startDownload(next);
        }
      }
    }

    function finishDownloadNegotiation(): void {
      if (!awaitingDownloadIntent) return;
      awaitingDownloadIntent = false;
      flush();
    }

    async function sendDownloadWindow(transfer: Transfer): Promise<void> {
      const limit = Math.min(transfer.length, transfer.offset + DOWNLOAD_WINDOW_CHUNKS * CHUNK_BYTES);
      while (sentThrough < limit && current() && download === transfer) {
        await sendNextDownloadBytes(transfer, sentThrough);
      }
    }

    async function sendNextDownloadBytes(transfer: Transfer, offset: number): Promise<void> {
      const chunk = new Uint8Array(Math.min(CHUNK_BYTES, transfer.length - offset));
      const file = await open(transfer.path + '.data', 'r');
      try {
        let total = 0;
        while (total < chunk.byteLength) {
          const { bytesRead } = await file.read(chunk, total, chunk.byteLength - total, offset + total);
          if (!bytesRead) throw new Error('Missing bytes in collaboration checkpoint.');
          total += bytesRead;
        }
      } finally {
        await file.close();
      }
      if (!current() || download !== transfer) return;
      sentThrough = offset + chunk.byteLength;
      send(TransferMessage.Data, encoder => {
        writeVarString(encoder, transfer.id);
        writeVarUint(encoder, offset);
        writeVarUint8Array(encoder, chunk);
      });
    }

    async function finishUpload(transfer: UploadTransfer): Promise<void> {
      if (!current() || upload !== transfer) return;
      let reusePreparedUpdate = false;
      if (!existsSync(transfer.path + '.done')) {
        const bytes = await readFile(transfer.path + '.data');
        if (!current() || upload !== transfer) return;
        if (bytes.byteLength !== transfer.length || sha256(bytes) !== transfer.digest) {
          throw new Error('Collaboration upload integrity validation failed.');
        }
        const attemptId = transfer.createAttemptId;
        if (attemptId) {
          if (connection.readOnly || !creation) {
            fail(4403, 'Collaboration room does not allow this creation');
            return;
          }
          try {
            await creation.commit(options, connection, attemptId, bytes, transfer.reusePreparedUpdate ? (origin, apply) => {
              const document = connection.document;
              const onUpdate = document.callbacks.onUpdate;
              const echo: NonNullable<typeof preparedEcho> = { suppressed: false };
              preparedEcho = echo;
              // SD-5723: Yjs can normalize the committed seed before broadcasting. Match that actual update.
              document.onUpdate((doc, transactionOrigin, bytes) => {
                onUpdate.call(document.callbacks, doc, transactionOrigin, bytes);
                echo.update = Object.is(transactionOrigin, origin) ? bytes : undefined;
              });
              try {
                apply();
                reusePreparedUpdate = echo.suppressed;
              } finally {
                document.onUpdate(onUpdate);
                preparedEcho = undefined;
              }
            } : undefined);
          } catch {
            send(TransferMessage.Rejected, encoder => writeVarString(encoder, transfer.id));
            release(transfer);
            upload = undefined;
            return;
          }
        } else {
          const sync = acknowledgedUpdate(address, bytes);
          const callbacks = connection.callbacks;
          await callbacks.beforeHandleMessage(connection, bytes);
          if (!current() || upload !== transfer) return;
          let pendingClose: Transfer['rejection'];
          function rejectUpload(code: number, reason: string): void {
            pendingClose = { code, reason };
            if (isTerminalUploadClose(code)) {
              const { id, length, digest } = transfer;
              durableWrite(directory, transfer.path + '.json', JSON.stringify({ id, length, digest, rejection: pendingClose }));
            }
          }
          try {
            if (sync) {
              const update = sync.payload;
              if ('beforeSync' in callbacks && typeof callbacks.beforeSync === 'function') {
                try {
                  await callbacks.beforeSync(connection, sync);
                } catch (error) {
                  // SD-5723: hosts exposing beforeSync default to ResetConnection when a hook omits a close code.
                  const event = error !== null && typeof error === 'object' ? error : {};
                  const code = 'code' in event && typeof event.code === 'number' ? event.code : 4205;
                  const reason = 'reason' in event && typeof event.reason === 'string'
                    ? event.reason : 'Reset Connection';
                  rejectUpload(code, reason);
                  return;
                }
                if (!current() || upload !== transfer) return;
              }
              if (connection.readOnly) {
                if (!snapshotContainsUpdate(snapshot(connection.document), update)) {
                  rejectUpload(4403, 'Collaboration room is read-only');
                  return;
                }
              } else {
                decodeUpdateV2(update, ValidationDecoder);
                applyingUpload = update;
                try {
                  applyUpdate(connection.document, options.composeDefaults?.(connection, update) ?? update, updateOrigin);
                } finally {
                  applyingUpload = undefined;
                }
                try {
                  await options.persist(connection);
                } catch {
                  rejectUpload(1013, 'Collaboration upload is awaiting storage');
                  return;
                }
              }
            } else {
              const message = new IncomingMessage(bytes);
              message.writeVarString(message.readVarString());
              await messageReceiver(message, connection).apply(connection.document, connection);
            }
          } finally {
            if (typeof callbacks.afterHandleMessage === 'function') {
              try {
                await callbacks.afterHandleMessage(connection, bytes);
              } catch (error) {
                console.error('Hocuspocus afterHandleMessage failed for a bounded upload', error);
              }
            }
            if (pendingClose) fail(pendingClose.code, pendingClose.reason);
          }
        }
        if (options.generation(connection) !== generation) {
          fail(4403, 'Collaboration room generation changed');
          return;
        }
        durableWrite(directory, transfer.path + '.done', '');
      }
      if (reusePreparedUpdate) {
        send(TransferMessage.Complete, encoder => {
          writeVarString(encoder, transfer.id);
          writeVarUint(encoder, transfer.length);
          writeVarUint(encoder, REUSE_PREPARED_UPDATE);
        });
      } else if (usable()) sendOffset(TransferMessage.Complete, transfer, transfer.length);
      release(transfer);
      upload = undefined;
    }

    async function receive(kind: number, id: string, decoder: Decoder): Promise<void> {
      if (usable() && options.generation(connection) !== generation) {
        fail(4403, 'Collaboration room generation changed');
        return;
      }
      if (connection.readOnly && (kind === TransferMessage.Offer || kind === TransferMessage.Data)) {
        fail(4403, 'Collaboration room is read-only');
        return;
      }
      if (kind === TransferMessage.Offer) {
        const metadata = readMetadata(id, decoder);
        const flags = hasContent(decoder) ? readVarUint(decoder) : 0;
        if (flags !== 0 && (flags !== REUSE_PREPARED_UPDATE || !metadata.createAttemptId)) {
          throw new Error('Invalid collaboration upload flags.');
        }
        if (metadata.createAttemptId && (connection.readOnly || !creation)) {
          send(TransferMessage.Rejected, encoder => writeVarString(encoder, id));
          return;
        }
        if (upload && upload.id !== id) throw new Error('An upload is already active.');
        const path = join(directory, 'upload-' + id);
        await lock(path, async () => {
          if (!current()) return;
          if (activePaths.has(path) && activePaths.get(path) !== lifetime) {
            fail(1013, 'Collaboration upload is settling on its previous connection');
            return;
          }
          let transfer = await readTransfer(path, id, 'upload');
          if (!current()) return;
          if (!transfer) {
            durableWrite(directory, path + '.data', '');
            durableWrite(directory, path + '.cursor', '0');
            durableWrite(directory, path + '.json', JSON.stringify(metadata));
            transfer = { ...metadata, path, offset: 0 };
          }
          if (metadata.length !== transfer.length || metadata.digest !== transfer.digest || metadata.createAttemptId !== transfer.createAttemptId) {
            throw new Error('Mismatched collaboration upload checkpoint.');
          }
          if (transfer.rejection) {
            fail(transfer.rejection.code, transfer.rejection.reason);
            return;
          }
          upload = { ...transfer, reusePreparedUpdate: flags === REUSE_PREPARED_UPDATE };
          activePaths.set(path, lifetime);
          if (upload.offset === upload.length) await finishUpload(upload);
          else sendOffset(TransferMessage.Offset, transfer);
        });
      } else if (kind === TransferMessage.Data) {
        const transfer = upload;
        const offset = readVarUint(decoder);
        const chunk = readVarUint8Array(decoder);
        if (!transfer || transfer.id !== id || offset !== transfer.offset ||
          chunk.byteLength !== Math.min(CHUNK_BYTES, transfer.length - offset) || chunk.byteLength === 0) {
          throw new Error('Unexpected collaboration upload bytes.');
        }
        await lock(transfer.path, async () => {
          if (!current() || activePaths.get(transfer.path) !== lifetime) return;
          const file = await open(transfer.path + '.data', 'r+');
          try {
            let total = 0;
            while (total < chunk.byteLength) {
              const { bytesWritten } = await file.write(chunk, total, chunk.byteLength - total, offset + total);
              if (!bytesWritten) {
                fail(1013, 'Collaboration checkpoint storage is unavailable');
                return;
              }
              total += bytesWritten;
            }
            await file.sync();
          } finally {
            await file.close();
          }
          transfer.offset += chunk.byteLength;
          durableWrite(directory, transfer.path + '.cursor', String(transfer.offset));
          sendOffset(TransferMessage.Offset, transfer);
          if (transfer.offset === transfer.length) await finishUpload(transfer);
        });
      } else if (kind === TransferMessage.Resume) {
        const offset = readVarUint(decoder);
        if (download) throw new Error('A download is already active.');
        const path = join(directory, 'download-' + id);
        await lock(path, async () => {
          if (!current()) return;
          const transfer = await readTransfer(path, id, 'download');
          if (!current()) return;
          if (!transfer) {
            send(TransferMessage.Gone, encoder => writeVarString(encoder, id));
            finishDownloadNegotiation();
            return;
          }
          if (download || offset > transfer.length || transfer.offset !== transfer.length) throw new Error('Invalid resume offset.');
          download = { ...transfer, offset };
          finishDownloadNegotiation();
          activePaths.set(transfer.path, lifetime);
          sentThrough = offset;
          const now = new Date();
          await utimes(path + '.json', now, now);
          if (offset === transfer.length) sendOffset(TransferMessage.Offset, download);
          else await sendDownloadWindow(download);
        });
      } else if (kind === TransferMessage.Offset) {
        const offset = readVarUint(decoder);
        if (!download || download.id !== id || offset > sentThrough ||
          (offset !== download.offset && offset !== download.offset + CHUNK_BYTES)) {
          throw new Error('Unexpected collaboration download checkpoint.');
        }
        if (offset === download.offset && sentThrough === download.length) {
          // SD-5723: The receiver can confirm socket liveness without advancing the checkpoint.
          if (current()) sendOffset(TransferMessage.Offset, download, sentThrough);
          return;
        }
        if (offset > download.offset && current()) {
          const now = new Date();
          await utimes(download.path + '.json', now, now);
        }
        download.offset = offset;
        await sendDownloadWindow(download);
      } else if (kind === TransferMessage.Complete) {
        const offset = readVarUint(decoder);
        const transfer = download;
        if (!transfer || transfer.id !== id || offset !== transfer.length ||
          offset !== sentThrough || offset - transfer.offset > CHUNK_BYTES) {
          throw new Error('Unexpected collaboration download completion.');
        }
        await lock(transfer.path, async () => {
          if (activePaths.get(transfer.path) !== lifetime) return;
          await Promise.all([rm(transfer.path + '.data', { force: true }), rm(transfer.path + '.json', { force: true })]);
          download = undefined;
          release(transfer);
          flush();
        });
      } else throw new Error('Unknown collaboration transfer message.');
    }

    function enqueueIncoming(bytes: Uint8Array, apply: () => Promise<void>, code: number, reason: string, afterClose = false): void {
      if (incomingBytes + bytes.byteLength > BACKLOG_BYTES) {
        fail(1013, 'Collaboration upload backlog');
        return;
      }
      incomingBytes += bytes.byteLength;
      incoming = incoming
        .then(async () => {
          if (!usable() && !afterClose) return;
          await apply();
        })
        .catch(error => {
          if (code === 4400 && error instanceof Error && 'errno' in error && 'syscall' in error) {
            fail(1013, 'Collaboration checkpoint storage is unavailable');
          } else fail(code, reason);
        })
        .finally(() => { incomingBytes -= bytes.byteLength; });
    }

    connection.handleMessage = (bytes: Uint8Array) => {
      if (!usable()) return;
      try {
        if (bytes.byteLength > BOUNDED_MESSAGE_BYTES) {
          fail(4400, 'Oversized bounded collaboration message');
          return;
        }
        const decoder = createDecoder(bytes);
        if (readVarString(decoder) !== address) return;
        const messageType = readVarUint(decoder);
        if (messageType !== BOUNDED_MESSAGE_TYPE) {
          const requestsSnapshot = isSyncStepOne(messageType, decoder);
          const applyNative = async () => {
            if (!current()) return;
            options.admitDefaults?.(connection, bytes);
            const message = new IncomingMessage(bytes);
            message.writeVarString(message.readVarString());
            await messageReceiver(message, connection).apply(connection.document, connection);
            if (requestsSnapshot) await checkpointing;
          };
          enqueueIncoming(bytes, async () => {
            await connection.callbacks.beforeHandleMessage(connection, bytes);
            if (requestsSnapshot) await scheduleSnapshot(applyNative);
            else await applyNative();
          }, 4403, 'Collaboration room no longer admits this connection');
          return;
        }
        const kind = readVarUint(decoder);
        const id = readVarString(decoder);
        if (!HEADER.test(id)) throw new Error('Invalid collaboration transfer identifier.');
        const afterClose = kind === TransferMessage.Offset || kind === TransferMessage.Complete;
        enqueueIncoming(bytes, () => receive(kind, id, decoder), 4400, 'Unable to complete bounded collaboration transfer', afterClose);
      } catch {
        fail(4400, 'Invalid bounded collaboration transfer');
      }
    };
    connection.onClose((_document, event) => {
      const notifyPeer = usable();
      closed = true;
      if (notifyPeer) {
        // SD-5723: newer hosts omit the close code, and a queued download must never delay its delivery.
        const encoder = createEncoder();
        writeVarString(encoder, address);
        writeVarUint(encoder, 7);
        writeVarString(encoder, `superdoc-close/${event?.code ?? 1000}`);
        nativeSend(toUint8Array(encoder));
      }
      for (const queued of queue) if (!(queued instanceof Uint8Array)) queued.release();
      queue.length = 0;
      release(upload);
      void incoming.finally(() => release(download));
    });
    send(TransferMessage.Hello, encoder => {
      writeVarString(encoder, generation);
      if (creation) writeVarUint(encoder, BOUNDED_FEATURE_PREPARED_CREATE | BOUNDED_FEATURE_REUSE_PREPARED_UPDATE);
    });
    return bytes => {
      if (!awaitingDownloadIntent || !current()) return;
      const decoder = createDecoder(bytes);
      readVarString(decoder);
      if (isSyncStepOne(readVarUint(decoder), decoder)) finishDownloadNegotiation();
    };
  }

  async function sweep(): Promise<void> {
    await mkdir(options.directory, { recursive: true, mode: 0o700 });
    const oldest = Date.now() - RETENTION_MS;
    const dirs = await readdir(options.directory, { withFileTypes: true });
    const retained = (path: string) =>
      activePaths.has(path) || epochs.has(path) || stagingSnapshots.has(path) || snapshotReferences.has(path);
    for (const dir of dirs) {
      if (!dir.isDirectory() || !DIGEST.test(dir.name)) continue;
      const directory = join(options.directory, dir.name);
      const groups = new Map<string, { owner: string; paths: string[] }>();
      for (const file of await readdir(directory, { withFileTypes: true })) {
        if (!file.isFile()) continue;
        if (DIGEST.test(file.name)) {
          const path = join(directory, file.name);
          if (path !== cachedSnapshot) {
            evictSnapshot(path);
            continue;
          }
        }
        const temporaryOwner = CHECKPOINT_TEMP_FILE.exec(file.name)?.[1];
        const name = temporaryOwner ?? file.name;
        const transfer = TRANSFER_CHECKPOINT_FILE.exec(name)?.[1];
        if (!transfer && !DIGEST.test(name)) continue;
        const groupKey = temporaryOwner ? file.name : transfer ?? file.name;
        const entry = groups.get(groupKey) ?? { owner: join(directory, transfer ?? name), paths: [] };
        entry.paths.push(join(directory, file.name));
        groups.set(groupKey, entry);
      }
      for (const [name, { owner, paths }] of groups) {
        if (retained(owner)) continue;
        const activityFiles = name.startsWith('download-') && !name.endsWith('.tmp')
          ? paths.filter(path => path.endsWith('.json'))
          : paths;
        const files = await Promise.all(activityFiles.map(path => stat(path).catch(() => undefined)));
        if (retained(owner) || files.some(file => file && file.mtimeMs >= oldest)) continue;
        for (const path of paths) rmSync(path, { force: true });
      }
    }
  }

  return {
    extensionName: 'SuperDoc bounded transfer',
    priority: 500,
    async onConfigure({ configuration, instance, version }) {
      if (creation && !configuration.extensions.includes(legacyWriteGuard)) configuration.extensions.push(legacyWriteGuard);
      if (!/^[34]\./.test(version)) return;
      const handle = instance.handleConnection.bind(instance);
      instance.handleConnection = (socket, request, ...context) => {
        const connection = handle(socket, request, ...context);
        if (new URL(request.url ?? '/', 'http://localhost').searchParams.get('sdAnonymousGreeting') === '1') {
          // SD-5723: an empty address requests the anonymous token on this single-document socket before native admission.
          socket.send(Uint8Array.of(0, 2, 0));
        }
        return connection;
      };
    },
    async beforeHandleMessage({ connection, requestParameters, update }) {
      if (requestParameters.get('sdBoundedSync') !== '1') return;
      let observeNativeMessage = attached.get(connection);
      if (!observeNativeMessage) {
        const generation = options.generation(connection);
        if (generation === undefined) return;
        observeNativeMessage = attach(connection, generation);
        attached.set(connection, observeNativeMessage);
      }
      observeNativeMessage(update);
    },
    async onStateless({ connection, payload }) {
      await handleRoomCreationStateless(creation, options, connection, payload);
    },
    async onDisconnect({ document }) {
      await creation?.waitForLegacyWrites(document);
    },
    async onListen() {
      await sweep();
      sweepTimer = setInterval(() => { void sweep().catch(() => {}); }, 60 * 60 * 1000);
      sweepTimer.unref();
    },
    async onDestroy() {
      clearInterval(sweepTimer);
    },
  };
}
