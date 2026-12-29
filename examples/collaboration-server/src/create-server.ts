import { composeRunDefaults, isDefaultsRoom, retainRunDefaultBases, runDefaultsInput } from './run-defaults.ts';
import { randomUUID } from 'node:crypto';
import type { Socket } from 'node:net';
import { Connection, Hocuspocus, MessageType, type DirectConnection, type Document } from '@hocuspocus/server';
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding';
import { applyUpdate, decodeSnapshot, encodeStateAsUpdate, snapshot, type Snapshot } from 'yjs';
import { createHocuspocusBoundedTransport } from './bounded-transport.ts';
import { createRoomWriterAdmission, type ResolveCollaborationWriterPolicy } from './writer-compatibility.ts';
import type { Authorize } from './auth/types.ts';
import type { DocxAutosave } from './docx/types.ts';
import { createHocuspocusRoomCreation } from './room-creation.ts';
import { documentIdFromRoomName } from './room-name.ts';
import { appendIntegrated, bufferedCoverage } from './storage/pending-updates.ts';
import { loadControlRecoveryEngine } from './control-recovery-engine.ts';
import { RoomStoreInvalidatedError, type RoomStore, type StoredRoom } from './storage/types.ts';
import { joinedUpdates } from './storage/update-journal.ts';

export interface CollaborationServerOptions {
  port: number;
  host: string;
  roomStore: RoomStore;
  authorize: Authorize | null;
  writerCompatibility?: ResolveCollaborationWriterPolicy;
  docxAutosave: DocxAutosave | null;
  debounceMs?: number;
  maxDebounceMs?: number;
  boundedTransferDirectory?: string;
}

export type CollaborationServer = Hocuspocus & {
  stop(): Promise<void>;
  deleteRoom(roomName: string): Promise<void>;
  commitPreparedCreation(connection: Connection, attemptId: string, update: Uint8Array): Promise<void>;
};

const ROOM_DELETED_CLOSE = { code: 4403, reason: 'Room deleted.' };
const LEGACY_STORAGE_PROTOCOL = 'superdoc-room-storage-v1';
const COMPACT_STORAGE_PROTOCOL = 'superdoc-room-storage-v2';

function broadcastsStorageMessage(update: Uint8Array): boolean {
  try {
    const decoder = createDecoder(update);
    readVarString(decoder);
    if (readVarUint(decoder) !== MessageType.BroadcastStateless) return false;
    const message: unknown = JSON.parse(readVarString(decoder));
    return typeof message === 'object' && message !== null && 'protocol' in message &&
      (message.protocol === LEGACY_STORAGE_PROTOCOL || message.protocol === COMPACT_STORAGE_PROTOCOL);
  } catch {
    return false;
  }
}

function coversRevision(available: Snapshot, required: Snapshot): boolean {
  for (const [client, clock] of required.sv) {
    if ((available.sv.get(client) ?? 0) < clock) return false;
  }
  for (const [client, ranges] of required.ds.clients) {
    const availableRanges = available.ds.clients.get(client) ?? [];
    let index = 0;
    for (const range of ranges) {
      let covering = availableRanges[index];
      while (covering && covering.clock + covering.len <= range.clock) covering = availableRanges[++index];
      if (!covering || covering.clock > range.clock || covering.clock + covering.len < range.clock + range.len) return false;
    }
  }
  return true;
}

interface RoomAdmission {
  isAutosave: boolean;
  roomGeneration: number;
  storageGeneration: string | undefined;
}

interface AdmissionContext {
  superdocRoomAdmission?: Promise<RoomAdmission>;
}

export function createCollaborationServer(options: CollaborationServerOptions): CollaborationServer {
  const { authorize, docxAutosave, roomStore } = options;
  const admitWriter = createRoomWriterAdmission(options.writerCompatibility);
  if (options.writerCompatibility && !authorize) throw new Error('Writer compatibility requires authenticated editor identities.');
  if (options.writerCompatibility && roomStore.coordination && !roomStore.coordination.singleServer) {
    throw new Error('Use a single admission owner per room when enabling writer compatibility.');
  }
  const pendingWriterSockets = new WeakMap<Socket, Set<() => void>>();
  const roomWrites = new Map<string, Promise<Uint8Array | null>>();
  const deletions = new Map<string, Promise<void>>();
  const roomGenerations = new Map<string, number>();
  const serverGeneration = randomUUID();
  const roomGeneration = (roomName: string) => roomGenerations.get(roomName) ?? 0;
  const deletedDocuments = new WeakSet<Document>();
  const storedGenerations = new WeakMap<Document, string>();
  const storedRevisions = new WeakMap<Document, { generation: string; revision: number }>();
  const rememberRevision = (document: Document, stored: StoredRoom) => {
    if (stored.revision !== undefined && stored.revision >= (storedRevisions.get(document)?.revision ?? 0)) {
      storedRevisions.set(document, { generation: stored.generation, revision: stored.revision });
    }
  };
  const diskOrigin = Symbol('durable room update');
  const journalOrigin = Symbol('generation-fenced room journal');
  const watchedJournals = new WeakMap<Document, { replaying: boolean; records: Uint8Array[] }>();
  const applyStored = (document: Document, state: Uint8Array) => {
    const journal = watchedJournals.get(document);
    if (!journal) return applyUpdate(document, state, diskOrigin);
    const previous = journal.replaying;
    journal.replaying = true;
    try { applyUpdate(document, state, journalOrigin); }
    finally { journal.replaying = previous; }
  };
  const pendingUpdates = new WeakMap<Document, Uint8Array[]>();
  const multiServer = roomStore.coordination && !roomStore.coordination.singleServer;
  const initialStoredDocuments = new WeakSet<Document>();
  let synchronizing = false;
  let shuttingDown = false;
  let shutdown: Promise<void> | undefined;

  const matchesAdmission = (admitted: unknown, generation: string, initialGeneration: boolean) =>
    admitted === generation || admitted === '' && initialGeneration;

  const loadedAdmissionGeneration = (document: Document, admitted: unknown) => {
    const generation = storedGenerations.get(document);
    if (roomStore.coordination && (deletedDocuments.has(document) || generation === undefined || !matchesAdmission(admitted, generation, initialStoredDocuments.has(document)))) throw new Error('Room was reset.');
    return generation;
  };

  const identity = {
    generation(connection: Connection) {
      const document = connection.document;
      if (deletedDocuments.has(document) || server.documents.get(document.name) !== document ||
          connection.context?.roomGeneration !== roomGeneration(document.name)) return undefined;
      try { return loadedAdmissionGeneration(document, connection.context?.storageGeneration); }
      catch { return undefined; }
    },
    principal(connection: Connection) {
      const userId: unknown = connection.context?.userId;
      return typeof userId === 'string' ? userId : '';
    },
  };
  const orderedDefaults = Boolean(authorize && roomStore.coordination?.singleServer);
  function authenticatedWriter(connection: Connection) {
    return orderedDefaults && identity.principal(connection) && identity.generation(connection) !== undefined;
  }
  function composeDefaults(connection: Connection, payload: Uint8Array) {
    if (authenticatedWriter(connection) && isDefaultsRoom(connection)) return composeRunDefaults(connection.document, payload);
  }
  function admitDefaults(connection: Connection, frame: Uint8Array) {
    if (!authenticatedWriter(connection)) return;
    const update = runDefaultsInput(connection, frame);
    if (update) applyUpdate(connection.document, update, connection);
  }
  const boundedTransferDirectory = roomStore.coordination ? options.boundedTransferDirectory : undefined;
  const creation = roomStore.creation && roomStore.coordination && createHocuspocusRoomCreation({
    store: roomStore.creation,
    refresh: document => loadStoredState(document.name, document),
    activate(document, generation, update, revision, observe) {
      if (observe) observe(diskOrigin, () => applyUpdate(document, update, diskOrigin));
      else applyUpdate(document, update, diskOrigin);
      if (revision !== undefined) storedRevisions.set(document, { generation, revision });
      docxAutosave?.roomChanged(document.name);
    },
  });

  const readAdmission = async (documentName: string, requestParameters: URLSearchParams): Promise<RoomAdmission> => {
    const generation = roomGeneration(documentName);
    if (deletions.has(documentName)) throw new Error('Room is being deleted.');
    const isAutosave = docxAutosave !== null && requestParameters.get(docxAutosave.marker.name) === docxAutosave.marker.value;
    if (shuttingDown && !isAutosave) throw new Error('Server is shutting down.');
    const stored = await roomStore.coordination?.read(documentName, 'metadata');
    const requestedGeneration = requestParameters.get('sdRoomGeneration');
    if (stored && requestedGeneration !== null && !matchesAdmission(requestedGeneration, stored.generation, stored.initialGeneration)) throw new Error('Room was reset.');
    const loaded = server.documents.get(documentName);
    if (stored && loaded && !loaded.isLoading && storedGenerations.get(loaded) !== stored.generation) {
      const current = await roomStore.coordination?.read(documentName, 'metadata');
      if (current && server.documents.get(documentName) === loaded && storedGenerations.get(loaded) !== current.generation) {
        deletedDocuments.add(loaded);
        docxAutosave?.roomDeleted(documentName);
        await unloadDeletedDocument(documentName, loaded);
      }
    }
    return { isAutosave, roomGeneration: generation, storageGeneration: stored?.generation };
  };

  const admissionFor = (context: AdmissionContext, documentName: string, parameters: URLSearchParams) =>
    context.superdocRoomAdmission ??= readAdmission(documentName, parameters);

  const loadStoredState = async (roomName: string, document: Document) => {
    const coordination = roomStore.coordination;
    if (!coordination) return;
    const stored = await coordination.read(roomName, storedRevisions.get(document));
    if (deletedDocuments.has(document) || server.documents.get(roomName) !== document) throw new Error('Room was reset.');
    if (storedGenerations.get(document) !== stored.generation) {
      deletedDocuments.add(document);
      docxAutosave?.roomDeleted(roomName);
      await disconnectDirectConnections(roomName);
      for (const connection of document.getConnections()) connection.close(ROOM_DELETED_CLOSE);
      throw new Error('Room was reset.');
    }
    if (stored.state) applyStored(document, stored.state);
    rememberRevision(document, stored);
  };

  const storeDocument = async (roomName: string, document: Document, mode: 'updates' | 'snapshot' | 'recovery' = 'updates') => {
    if (deletedDocuments.has(document)) throw new RoomStoreInvalidatedError('Room was deleted.');
    const lastRequested = mode === 'recovery' ? undefined : pendingUpdates.get(document)?.at(-1);
    const previous = roomWrites.get(roomName)?.catch(() => {}) ?? Promise.resolve();
    const write = previous.then(async () => {
      if (deletedDocuments.has(document)) throw new RoomStoreInvalidatedError('Room was deleted.');
      const generation = storedGenerations.get(document);
      if (roomStore.coordination) {
        if (generation === undefined) throw new Error('A coordinated room needs a loaded storage generation.');
        const pending = pendingUpdates.get(document);
        if (roomStore.coordination.append && pending) {
          const journal = watchedJournals.get(document);
          let count = lastRequested ? pending.lastIndexOf(lastRequested) + 1 : 0;
          for (;;) {
            const recordCount = journal?.records.length ?? 0;
            const batch = pending.slice(0, count);
            const update = joinedUpdates(journal && recordCount ? batch.concat(journal.records) : batch);
            const firstLegacyWrite = count > 0 && (creation?.hasFirstLegacyWrite(document) ?? false);
            const stored = await roomStore.coordination.append(roomName, generation, storedRevisions.get(document)?.revision, update, {
              firstLegacyWrite, requireCurrentRevision: watchedJournals.has(document), deferIfBusy: mode === 'recovery',
            });
            const roomWasInvalidated = deletedDocuments.has(document) || stored.generation !== generation;
            if (roomWasInvalidated) throw new RoomStoreInvalidatedError('Room was reset.');
            if (!stored.retryAppend) {
              if (count) creation?.persistedLegacyWrite(document);
              pending.splice(0, count);
              count = 0;
              journal?.records.splice(0, recordCount);
            }
            if (stored.state) applyStored(document, stored.state);
            rememberRevision(document, stored);
            if (mode === 'recovery' || (!stored.retryAppend && !journal?.records.length)) break;
          }
          if (mode !== 'snapshot') return null;
          const durable = await roomStore.coordination.read(roomName);
          if (durable.generation !== generation) throw new Error('Room was reset.');
          return durable.state ?? new Uint8Array([0, 0]);
        }
        const stored = await roomStore.coordination.commit(roomName, generation, encodeStateAsUpdate(document));
        if (!stored.state) throw new Error('The store did not return the committed room state.');
        applyUpdate(document, stored.state);
        rememberRevision(document, stored);
        return stored.state;
      } else {
        const state = encodeStateAsUpdate(document);
        await roomStore.store(roomName, state);
        return state;
      }
    });
    roomWrites.set(roomName, write);
    try { return await write; } finally { if (roomWrites.get(roomName) === write) roomWrites.delete(roomName); }
  };

  const storeRecoveredRecords = async (roomName: string, document: Document) => {
    if (watchedJournals.get(document)?.records.length && !roomWrites.has(roomName)) {
      await storeDocument(roomName, document, 'recovery');
    }
  };

  const server: Hocuspocus = new Hocuspocus({
    port: options.port,
    address: options.host,
    quiet: true,
    stopOnSignals: false,
    extensions: [
      ...(boundedTransferDirectory ? [createHocuspocusBoundedTransport({
        directory: boundedTransferDirectory,
        ...identity,
        admitDefaults, composeDefaults,
        creation,
        persist(connection) {
          return storeDocument(connection.document.name, connection.document);
        },
      })] : []),
      {
        async beforeUnloadDocument({ documentName }) {
          for (let write = roomWrites.get(documentName); write; write = roomWrites.get(documentName)) {
            await write.catch(() => {});
          }
        },
      },
    ],
    ...(multiServer ? { debounce: 0, maxDebounce: 0 } : {}),
    ...(options.debounceMs === undefined ? {} : { debounce: options.debounceMs }),
    ...(options.maxDebounceMs === undefined ? {} : { maxDebounce: options.maxDebounceMs }),

    async onConnect({ documentName, requestParameters, context, connection }) {
      connection.requiresAuthentication = Boolean(authorize);
      return admissionFor(context, documentName, requestParameters);
    },

    async connected({ connectionInstance, context, requestParameters }) {
      context?.writerConnected?.();
      try {
        const generation = loadedAdmissionGeneration(connectionInstance.document, context?.storageGeneration);
        if (generation !== undefined) context.storageGeneration = generation;
      } catch { connectionInstance.close(ROOM_DELETED_CLOSE); return; }
      if (typeof context?.storageGeneration === 'string') {
        const nonce = requestParameters.get('sdRoomGenerationNonce');
        connectionInstance.sendStateless(JSON.stringify({
          protocol: LEGACY_STORAGE_PROTOCOL,
          generation: context.storageGeneration,
          ...(nonce ? { nonce } : {}),
        }));
      }
    },

    async onStateless({ connection, documentName, document, payload }) {
      let message: unknown;
      try { message = JSON.parse(payload); } catch { return; }
      if (!message || typeof message !== 'object' || !('protocol' in message) || message.protocol !== LEGACY_STORAGE_PROTOCOL) return;
      if (!('id' in message) || typeof message.id !== 'string' || message.id.length > 100 || !('action' in message)) return;
      if (message.action !== 'initial' && message.action !== 'commit') return;
      const { id, action } = message;
      const compact = 'receiptVersion' in message && message.receiptVersion === 2;
      const protocol = compact ? COMPACT_STORAGE_PROTOCOL : LEGACY_STORAGE_PROTOCOL;
      const receipt = { protocol, id, action };
      try {
        const generation = () => {
          const current = roomGeneration(documentName);
          if (deletedDocuments.has(document) || current !== connection.context?.roomGeneration ||
              server.documents.get(documentName) !== document) throw new Error('Room was reset.');
          return loadedAdmissionGeneration(document, connection.context?.storageGeneration) ?? `${serverGeneration}:${current}`;
        };
        const admitted = generation();
        if (compact && 'generation' in message && message.generation !== admitted) throw new Error('Room was reset.');
        await loadStoredState(documentName, document);
        if (generation() !== admitted) throw new Error('Room was reset.');
        if (compact) {
          if (action === 'commit') {
            if (!('revision' in message) || typeof message.revision !== 'string') throw new Error('Missing requested room revision.');
            const required = decodeSnapshot(Buffer.from(message.revision, 'base64'));
            if (!coversRevision(snapshot(document), required)) {
              connection.sendStateless(JSON.stringify({ ...receipt, generation: admitted, pending: true }));
              return;
            }
            await storeDocument(documentName, document);
          }
          if (generation() !== admitted) throw new Error('Room was reset.');
          connection.sendStateless(JSON.stringify({ ...receipt, generation: admitted, stored: action === 'commit' }));
          return;
        }
        const state = action === 'commit' ? (await storeDocument(documentName, document, 'snapshot'))! : encodeStateAsUpdate(document);
        if (generation() !== admitted) throw new Error('Room was reset.');
        connection.sendStateless(JSON.stringify({ ...receipt, stored: action === 'commit', state: Buffer.from(state).toString('base64') }));
      } catch {
        connection.sendStateless(JSON.stringify({ ...receipt, error: 'STORAGE_FAILED' }));
      }
    },

    async beforeHandleMessage({ connection, context, documentName, document, update }) {
      if (broadcastsStorageMessage(update)) throw new Error('Room storage messages come from the server.');
      if (context?.roomGeneration !== roomGeneration(documentName)) throw new Error('Room was deleted.');
      if (deletedDocuments.has(document)) throw new Error('Room was deleted.');
      const generation = loadedAdmissionGeneration(document, context?.storageGeneration);
      if (generation !== undefined) context.storageGeneration = generation;
      if (shuttingDown && context?.isAutosave !== true) connection.readOnly = true;
      if (!boundedTransferDirectory) {
        await creation?.beforeHandleMessage(identity, connection, update);
        admitDefaults(connection, update);
      }
    },

    async onAuthenticate({ token, documentName, connection, request, requestParameters, context }) {
      const admission = await admissionFor(context, documentName, requestParameters);
      if (!authorize) return admission;
      const access = await authorize({
        token,
        roomName: documentName,
        documentId: documentIdFromRoomName(documentName),
      });
      if (!access) throw new Error('Access denied.');
      if (
        shuttingDown &&
        (!docxAutosave || requestParameters.get(docxAutosave.marker.name) !== docxAutosave.marker.value)
      ) {
        throw new Error('Server is shutting down.');
      }
      if (access.readOnly) connection.readOnly = true;
      const release = await admitWriter({
        roomName: documentName,
        documentId: documentIdFromRoomName(documentName),
        userId: access.userId,
        editorVersion: access.editorVersion ?? null,
        requiresEnrolledRoom: access.requiresEnrolledRoom,
      }, Boolean(access.readOnly));
      if (!release) return { ...admission, userId: access.userId };
      if (request.socket.destroyed) {
        release();
        throw new Error('Connection closed during writer admission.');
      }
      let pending = pendingWriterSockets.get(request.socket);
      if (!pending) {
        const reservations = new Set<() => void>();
        pending = reservations;
        pendingWriterSockets.set(request.socket, reservations);
        request.socket.once('close', () => {
          for (const undo of reservations) undo();
          reservations.clear();
        });
      }
      pending.add(release);
      const writerConnected = () => pending.delete(release);
      const releaseWriter = () => {
        writerConnected();
        release();
      };
      return { ...admission, userId: access.userId, writerConnected, releaseWriter };
    },

    async onLoadDocument({ documentName, document, context }) {
      if (context?.roomGeneration !== roomGeneration(documentName)) throw new Error('Room was deleted.');
      const existing = await roomStore.coordination?.read(documentName, 'metadata');
      if (existing && !matchesAdmission(context?.storageGeneration, existing.generation, existing.initialGeneration)) throw new Error('Room was reset.');
      const stored = await roomStore.coordination?.open(documentName);
      if (stored && !matchesAdmission(context?.storageGeneration, stored.generation, stored.initialGeneration)) throw new Error('Room was reset.');
      if (stored) {
        storedGenerations.set(document, stored.generation);
        if (stored.initialGeneration) initialStoredDocuments.add(document);
        context.storageGeneration = stored.generation;
      }
      const state = stored ? stored.state : await roomStore.load(documentName);

      if (authorize && documentIdFromRoomName(documentName) !== null) {
        if (orderedDefaults) retainRunDefaultBases(document);
        const engine = await loadControlRecoveryEngine();
        const watch = engine && Reflect.get(engine, 'watchReleasedControlGroupIngress');
        if (typeof watch === 'function') {
          if (roomStore.coordination?.sharedJournal && stored) watchedJournals.set(document, { replaying: false, records: [] });
          let authenticatedWrite = false, readingJournal = false;
          document.on('beforeObserverCalls', ({ origin }) => {
            readingJournal = origin === journalOrigin && watchedJournals.has(document);
            authenticatedWrite = readingJournal ||
              (origin instanceof Connection && !origin.readOnly && Boolean(identity.principal(origin)));
          });
          watch(document, () => authenticatedWrite, () => readingJournal);
        }
      }
      if (roomStore.coordination?.append) {
        const pending: Uint8Array[] = [];
        pendingUpdates.set(document, pending);
        // SD-5723: Yjs emits no update when it must buffer an edit or deletion until a dependency arrives.
        let previousStructs = document.store.pendingStructs?.update;
        let previousDeletes = document.store.pendingDs;
        let structRanges = bufferedCoverage(previousStructs, 'structs');
        let deleteRanges = bufferedCoverage(previousDeletes, 'deletes');
        const priorCoverage = new WeakMap<object, [typeof structRanges, typeof deleteRanges]>();
        document.on('afterTransaction', (transaction) => {
          const { origin } = transaction;
          const structs = document.store.pendingStructs?.update;
          const deletes = document.store.pendingDs;
          if (structRanges || deleteRanges) priorCoverage.set(transaction, [structRanges, deleteRanges]);
          const count = pending.length;
          const queue = origin === diskOrigin || origin === journalOrigin ? undefined : pending;
          if (structs !== previousStructs) structRanges = bufferedCoverage(structs, 'structs', structRanges, queue);
          if (deletes !== previousDeletes) deleteRanges = bufferedCoverage(deletes, 'deletes', deleteRanges, queue);
          previousStructs = structs;
          previousDeletes = deletes;
          if (pending.length === count) return;
          if (origin instanceof Connection) {
            void server.storeDocumentHooks(document, {
              instance: server, document, documentName, clientsCount: document.getConnectionsCount(),
              socketId: origin.socketId, context: origin.context, transactionOrigin: origin,
              requestHeaders: origin.request.headers,
              requestParameters: new URLSearchParams(origin.request.url?.split('?')[1]),
            });
          }
        });
        document.on('update', (update: Uint8Array, origin: unknown, _document, transaction) => {
          if (origin === diskOrigin || origin === journalOrigin) return;
          const previous = priorCoverage.get(transaction);
          const journal = watchedJournals.get(document);
          const queue = journal?.replaying && origin === 'stock-control-ingress' ? journal.records : pending;
          appendIntegrated(update, previous?.[0], previous?.[1], queue);
        });
      }
      if (stored) rememberRevision(document, stored);
      if (state) applyStored(document, state);
      await storeRecoveredRecords(documentName, document);
      return document;
    },

    async onStoreDocument({ documentName, document, socketId, transactionOrigin }) {
      if (deletedDocuments.has(document)) return;
      try {
        if (pendingUpdates.get(document)?.length === 0) {
          await storeRecoveredRecords(documentName, document);
          return;
        }
        await storeDocument(documentName, document);
      } catch (error) {
        const isBackgroundSocketWrite = socketId !== 'server' && transactionOrigin instanceof Connection;
        if (!isBackgroundSocketWrite || !(error instanceof RoomStoreInvalidatedError)) throw error;
      }
    },

    async onDestroy() { shuttingDown = true; clearInterval(synchronization); },

    async onDisconnect({ documentName, document, clientsCount, context }) {
      try {
        if ((!boundedTransferDirectory && clientsCount === 0) || context?.releaseWriter) await creation?.waitForLegacyWrites(document);
        if (clientsCount === 0 && document.getConnectionsCount() === 0 && !deletedDocuments.has(document)) {
          docxAutosave?.roomEmptied(documentName);
        }
      } finally { context?.releaseWriter?.(); }
    },

    ...(docxAutosave && {
      async onChange({ documentName, document, context }) {
        if (context?.isAutosave !== true && !deletedDocuments.has(document)) docxAutosave.roomChanged(documentName);
      },
    }),
  });

  const synchronization = multiServer ? setInterval(() => {
    if (synchronizing || shuttingDown) return;
    synchronizing = true;
    void Promise.all([...server.documents].map(async ([name, document]) => {
      if (document.isLoading || deletedDocuments.has(document)) return;
      await loadStoredState(name, document);
      await storeRecoveredRecords(name, document);
    })).catch(() => {}).finally(() => { synchronizing = false; });
  }, 50) : undefined;
  synchronization?.unref();

  if (options.writerCompatibility) {
    const createDocument = server.createDocument.bind(server);
    server.createDocument = async (name, request, id, connection, context) => {
      try { return await createDocument(name, request, id, connection, context); }
      catch (error) {
        context?.releaseWriter?.();
        throw error;
      }
    };
  }

  const directConnections = new Map<string, Set<DirectConnection>>();
  const openDirectConnection = server.openDirectConnection.bind(server);
  server.openDirectConnection = async (documentName: string, context?: unknown) => {
    if (deletions.has(documentName)) throw new Error('Room is being deleted.');
    const principal = typeof context === 'object' && context !== null ? context : {};
    const releaseWriter = await admitWriter({
      roomName: documentName,
      documentId: documentIdFromRoomName(documentName),
      userId: 'userId' in principal && typeof principal.userId === 'string' ? principal.userId : 'direct',
      editorVersion: 'editorVersion' in principal && typeof principal.editorVersion === 'string' ? principal.editorVersion : null,
      requiresEnrolledRoom: 'requiresEnrolledRoom' in principal && principal.requiresEnrolledRoom === true,
    }, false);
    let connection: Awaited<ReturnType<typeof openDirectConnection>>;
    try {
      connection = await openDirectConnection(documentName, {
        ...principal,
        roomGeneration: roomGeneration(documentName),
        storageGeneration: (await roomStore.coordination?.read(documentName, 'metadata'))?.generation,
      });
    } catch (error) {
      releaseWriter?.();
      throw error;
    }
    if (deletions.has(documentName)) {
      try { await connection.disconnect(); } finally { releaseWriter?.(); }
      throw new Error('Room is being deleted.');
    }
    const open = directConnections.get(documentName) ?? new Set<DirectConnection>();
    directConnections.set(documentName, open);
    open.add(connection);
    const transact = connection.transact.bind(connection);
    connection.transact = async (transaction, origin) => {
      const document = connection.document;
      if (!document) return transact(transaction, origin);
      if (deletedDocuments.has(document)) throw new Error('Room was deleted.');
      await creation?.admitLegacyWrite(document, () => deletedDocuments.has(document) || server.documents.get(document.name) !== document
        ? undefined : storedGenerations.get(document));
      if (deletedDocuments.has(document)) throw new Error('Room was deleted.');
      return transact(transaction, origin);
    };
    const disconnect = connection.disconnect.bind(connection);
    connection.disconnect = async () => {
      open.delete(connection);
      if (open.size === 0 && directConnections.get(documentName) === open) directConnections.delete(documentName);
      try { await disconnect(); } finally { releaseWriter?.(); }
    };
    return connection;
  };

  const disconnectDirectConnections = async (roomName: string) => {
    const open = [...(directConnections.get(roomName) ?? [])];
    await Promise.all(open.map((connection) => connection.disconnect()));
  };

  const unloadDeletedDocument = async (roomName: string, document: Document) => {
    const storeHook = `onStoreDocument-${roomName}`;
    while (server.documents.get(roomName) === document) {
      if (server.debouncer.isDebounced(storeHook)) await server.debouncer.executeNow(storeHook);
      else if (document.getConnectionsCount() === 0) await server.unloadDocument(document);
      else {
        await disconnectDirectConnections(roomName);
        for (const connection of document.getConnections()) connection.close(ROOM_DELETED_CLOSE);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
  };

  const deleteRoom = async (roomName: string) => {
    await server.loadingDocuments.get(roomName)?.catch(() => {});
    const document = server.documents.get(roomName);
    if (document) {
      deletedDocuments.add(document);
      await unloadDeletedDocument(roomName, document);
    }
    for (let write = roomWrites.get(roomName); write; write = roomWrites.get(roomName)) {
      await write.catch(() => {});
    }
    await roomStore.delete(roomName);
    docxAutosave?.roomDeleted(roomName);
  };

  return Object.assign(server, {
    async commitPreparedCreation(connection: Connection, attemptId: string, update: Uint8Array) {
      if (!creation || !boundedTransferDirectory) throw new Error('Room creation is unavailable on this connection.');
      await creation.commit(identity, connection, attemptId, update);
    },
    deleteRoom(roomName: string) {
      const running = deletions.get(roomName);
      if (running) return running;
      roomGenerations.set(roomName, roomGeneration(roomName) + 1);
      const deletion = deleteRoom(roomName).finally(() => deletions.delete(roomName));
      deletions.set(roomName, deletion);
      return deletion;
    },
    stop() {
      if (!shutdown) {
        shuttingDown = true;
        for (const document of server.documents.values()) {
          for (const connection of document.getConnections()) {
            if (connection.context?.isAutosave !== true) connection.readOnly = true;
          }
        }
        shutdown = (async () => {
          try {
            await docxAutosave?.stop();
          } finally {
            await server.destroy();
          }
        })();
      }
      return shutdown;
    },
  });
}
