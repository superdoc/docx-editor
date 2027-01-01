import { setImmediate as nextTurn } from 'node:timers/promises';
import { type Connection, type Document, IncomingMessage, MessageType } from '@hocuspocus/server';
import { applyUpdate, Doc, Map as YMap } from 'yjs';
import { documentIdFromRoomName } from './room-name.ts';
import type { RoomCreationAttempt, RoomCreationOutcome, RoomCreationStore } from './storage/types.ts';

const PROTOCOL = 'superdoc-room-create-v1';
const ATTEMPT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const SHA256 = /^[a-f0-9]{64}$/;

type ObservePreparedActivation = (origin: symbol, apply: () => void) => void;

export interface HocuspocusRoomCreationOptions {
  store: RoomCreationStore;
  refresh(document: Document): Promise<void>;
  // SD-5723: Observe the direct durable apply only when activation does not transform or extend the seed.
  activate(document: Document, generation: string, update: Uint8Array, revision?: number,
    observe?: ObservePreparedActivation): void;
}

interface ConnectionIdentity {
  generation(connection: Connection): string | undefined;
  principal?(connection: Connection): string;
}

function hasRoomState(document: Document): boolean {
  const { clients, pendingStructs, pendingDs } = document.store;
  return clients.size > 0 || pendingStructs !== null || pendingDs !== null;
}

function startsLegacyRoom(message: Uint8Array): boolean {
  const incoming = new IncomingMessage(message);
  incoming.readVarString();
  const type = incoming.readVarUint();
  if (type !== MessageType.Sync && type !== MessageType.SyncReply) return false;
  const syncType = incoming.readVarUint();
  return (syncType === 1 || syncType === 2) && incoming.readVarUint8Array().byteLength > 2;
}

function attemptFor(identity: ConnectionIdentity, connection: Connection, attemptId: string, sourceSha256: string): RoomCreationAttempt {
  const generation = identity.generation(connection);
  if (!generation || !ATTEMPT_ID.test(attemptId) || !SHA256.test(sourceSha256)) {
    throw new Error('Invalid room creation attempt.');
  }
  return { generation, attemptId, sourceSha256, principal: identity.principal?.(connection) ?? '' };
}

export type HocuspocusRoomCreation = ReturnType<typeof createHocuspocusRoomCreation>;

export function createHocuspocusRoomCreation({ store, refresh, activate }: HocuspocusRoomCreationOptions) {
  const firstLegacyWrites = new WeakSet<Document>();
  const firstWriteAdmissions = new WeakMap<Document, Set<Promise<void>>>();

  async function recoverPublishedRoom(
    identity: ConnectionIdentity,
    connection: Connection,
    generation: string,
  ): Promise<boolean> {
    if (identity.generation(connection) !== generation) return false;
    // SD-5723: Publication can reach storage before a failed fsync interrupts live activation.
    try {
      await refresh(connection.document);
    } catch (error) {
      if (identity.generation(connection) === generation) throw error;
      return false;
    }
    return identity.generation(connection) === generation;
  }

  async function admitLegacyWrite(document: Document, currentGeneration: () => string | undefined): Promise<void> {
    if (hasRoomState(document)) return;
    const generation = currentGeneration();
    if (!generation) throw new Error('Room was reset.');
    await refresh(document);
    if (currentGeneration() !== generation) throw new Error('Room was reset.');
    if (hasRoomState(document)) return;
    if (!await store.admitLegacyWrite(document.name, generation)) {
      throw new Error('Room has an active creation attempt. Join it once creation commits.');
    }
    if (currentGeneration() !== generation) throw new Error('Room was reset.');
    firstLegacyWrites.add(document);
  }

  return {
    admitLegacyWrite,
    hasFirstLegacyWrite(document: Document): boolean {
      return firstLegacyWrites.has(document);
    },
    persistedLegacyWrite(document: Document): void {
      firstLegacyWrites.delete(document);
    },
    async waitForLegacyWrites(document: Document): Promise<void> {
      await Promise.all(firstWriteAdmissions.get(document) ?? []);
    },
    async beforeHandleMessage(identity: ConnectionIdentity, connection: Connection, update: Uint8Array): Promise<void> {
      const document = connection.document;
      if (connection.readOnly || hasRoomState(document) || !startsLegacyRoom(update)) return;
      const admission = admitLegacyWrite(document, () => identity.generation(connection));
      const pending = firstWriteAdmissions.get(document) ?? new Set<Promise<void>>();
      firstWriteAdmissions.set(document, pending);
      const appliedByHocuspocus = admission.then(() => nextTurn(), () => nextTurn());
      pending.add(appliedByHocuspocus);
      void appliedByHocuspocus.then(() => pending.delete(appliedByHocuspocus));
      await admission;
    },

    async resolveAttempt(identity: ConnectionIdentity, connection: Connection, action: 'query' | 'reserve',
      attemptId: string, sourceSha256: string, generation: unknown): Promise<RoomCreationOutcome & { generation?: string }> {
      const attempt = attemptFor(identity, connection, attemptId, sourceSha256);
      if (generation !== undefined && generation !== attempt.generation) return { status: 'reset' };
      const room = connection.document.name;
      const outcome = action === 'reserve' ? await store.reserve(room, attempt) : await store.inspect(room, attempt);
      const current = outcome.status === 'committed'
        ? await recoverPublishedRoom(identity, connection, attempt.generation)
        : identity.generation(connection) === attempt.generation;
      if (!current) return { status: 'reset' };
      return { generation: attempt.generation, ...outcome };
    },

    async commit(identity: ConnectionIdentity, connection: Connection, attemptId: string, update: Uint8Array,
      observe?: ObservePreparedActivation): Promise<void> {
      if (connection.readOnly) throw new Error('Room creation is unavailable on this connection.');
      const room = connection.document;
      const sourceSha256 = validatePreparedRoom(room.name, update);
      const attempt = attemptFor(identity, connection, attemptId, sourceSha256);
      const existing = await store.inspect(room.name, attempt);
      if (existing.status !== 'committed' && (existing.status !== 'staging' || hasRoomState(room))) {
        throw new Error('Room creation lost its reservation.');
      }
      const outcome = existing.status === 'committed' ? existing : await store.publish(room.name, attempt, update);
      if (outcome.status !== 'committed') throw new Error('Room creation could not be committed.');
      if (outcome.published) {
        if (identity.generation(connection) !== attempt.generation) throw new Error('Room was reset.');
        activate(room, attempt.generation, update, outcome.revision, hasRoomState(room) ? undefined : observe);
      } else if (!await recoverPublishedRoom(identity, connection, attempt.generation)) {
        throw new Error('Room was reset.');
      }
    },
  };
}

export async function handleRoomCreationStateless(creation: HocuspocusRoomCreation | undefined, identity: ConnectionIdentity,
  connection: Connection, payload: string): Promise<void> {
  let message: unknown;
  try { message = JSON.parse(payload); } catch { return; }
  if (!message || typeof message !== 'object' || !('protocol' in message) || message.protocol !== PROTOCOL ||
      !('id' in message) || typeof message.id !== 'string' || message.id.length > 100 ||
      !('action' in message) || (message.action !== 'query' && message.action !== 'reserve') ||
      !('attemptId' in message) || typeof message.attemptId !== 'string' ||
      !('sourceSha256' in message) || typeof message.sourceSha256 !== 'string') return;
  const { id, action, attemptId, sourceSha256 } = message;
  const generation = 'generation' in message ? message.generation : undefined;
  const reply = (result: { status: string }) => connection.sendStateless(JSON.stringify({ protocol: PROTOCOL, id, action, ...result }));
  if (!creation) { reply({ status: 'unsupported' }); return; }
  if (connection.readOnly) { reply({ status: 'readonly' }); return; }
  try {
    reply(await creation.resolveAttempt(identity, connection, action, attemptId, sourceSha256, generation));
  } catch {
    reply({ status: 'unknown' });
  }
}

function validatePreparedRoom(roomName: string, update: Uint8Array): string {
  const staged = new Doc();
  try {
    applyUpdate(staged, update);
    const meta = staged.getMap('meta');
    const version: unknown = meta.get('roomSchemaVersion');
    const source: unknown = meta.get('createdFrom');
    const ids = meta.get('contentUnitIds');
    const units = staged.getMap('content');
    if (
      staged.store.pendingStructs || staged.store.pendingDs ||
      meta.get('product') !== 'superdoc-v2' ||
      meta.get('roomDocumentId') !== documentIdFromRoomName(roomName) ||
      meta.get('bootstrapState') !== 'committed' ||
      !version || typeof version !== 'object' || !('major' in version) || version.major !== 2 ||
      !source || typeof source !== 'object' || !('kind' in source) || source.kind !== 'docx' ||
      !('sha256Zip' in source) || typeof source.sha256Zip !== 'string' || !SHA256.test(source.sha256Zip) ||
      !Array.isArray(ids) || ids.length === 0
    ) throw new Error('The staged update is not a complete SuperDoc room.');
    for (const id of ids) {
      const unit = typeof id === 'string' ? units.get(id) : undefined;
      const seed = unit instanceof YMap ? unit.get('meta') : undefined;
      if (!(seed instanceof YMap) || seed.get('shardId') !== id || seed.get('seedComplete') !== true) {
        throw new Error('The staged update is missing a seeded content unit.');
      }
    }
    return source.sha256Zip;
  } finally {
    staged.destroy();
  }
}
