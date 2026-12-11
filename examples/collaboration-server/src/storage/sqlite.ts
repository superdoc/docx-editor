import { loadControlRecoveryEngine } from '../control-recovery-engine.ts';
import { documentIdFromRoomName } from '../room-name.ts';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RoomStoreInvalidatedError, type RoomAppendOptions, type RoomCreationAttempt, type RoomCreationOutcome, type RoomCreationStore, type RoomReadSelection, type RoomStore, type StoredRoom } from './types.ts';
import { MAX_TAIL_ENTRIES, compactUpdates, joinedUpdates, needsCheckpoint } from './update-journal.ts';

const CREATION_LEASE_MS = 24 * 60 * 60 * 1000;
const FIRST_LEGACY_WRITE_LEASE_MS = 5 * 60 * 1000;

export async function createSqliteRoomStore(filename: string): Promise<RoomStore & { close(): void }> {
  await mkdir(dirname(filename), { recursive: true });
  const database = new DatabaseSync(filename);
  async function write<T>(operation: () => T, onBusy?: () => Promise<T>): Promise<T> {
    const deadline = Date.now() + 5_000;
    while (true) {
      try {
        database.exec('BEGIN IMMEDIATE');
        break;
      } catch (error) {
        if (!(error instanceof Error) || !('errcode' in error) || error.errcode !== 5) throw error;
        if (onBusy) return onBusy();
        if (Date.now() >= deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
    try {
      const value = operation();
      database.exec('COMMIT');
      return value;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
  try {
    if (database.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'wal') database.exec('PRAGMA journal_mode=WAL');
    database.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=0;');
    if (database.prepare('PRAGMA user_version').get()?.user_version !== 2)
      await write(() => {
        const version = database.prepare('PRAGMA user_version').get()?.user_version;
        if (version === 2) return;
        if (version !== 0) throw new Error(`Unsupported collaboration database version ${version}.`);
        database.exec(`
        CREATE TABLE IF NOT EXISTS rooms (name TEXT PRIMARY KEY, generation TEXT NOT NULL, state BLOB);
        DROP TRIGGER IF EXISTS bump_room_revision;
        ALTER TABLE rooms RENAME TO room_snapshots;
        CREATE TABLE IF NOT EXISTS room_revisions (name TEXT PRIMARY KEY, revision INTEGER NOT NULL);
        ALTER TABLE room_revisions ADD COLUMN checkpoint INTEGER NOT NULL DEFAULT 0;
        UPDATE room_revisions SET checkpoint = revision;
        CREATE TABLE room_updates (name TEXT NOT NULL, revision INTEGER NOT NULL, state BLOB NOT NULL, PRIMARY KEY(name, revision)) WITHOUT ROWID;
        CREATE VIEW rooms AS SELECT 2 AS superdoc_storage_version;
        PRAGMA user_version=2;
      `);
      });
    const creationTable = database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'room_creations'");
    if (!creationTable.get()) {
      await write(() => database.exec(`
        CREATE TABLE IF NOT EXISTS room_creations (
          name TEXT PRIMARY KEY,
          generation TEXT NOT NULL,
          attempt TEXT NOT NULL,
          source_sha256 TEXT NOT NULL,
          principal TEXT NOT NULL,
          expires_at INTEGER NOT NULL,
          commit_id TEXT
        )
      `));
    }
  } catch (error) {
    database.close();
    throw error;
  }

  const lookupCreation = database.prepare('SELECT attempt, source_sha256, principal, expires_at, commit_id FROM room_creations WHERE name = ? AND generation = ?');
  const setCreation = database.prepare(`
    INSERT INTO room_creations (name, generation, attempt, source_sha256, principal, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET generation = excluded.generation, attempt = excluded.attempt,
      source_sha256 = excluded.source_sha256, principal = excluded.principal, expires_at = excluded.expires_at, commit_id = NULL
  `);
  const confirmCreation = database.prepare('UPDATE room_creations SET commit_id = ? WHERE name = ? AND generation = ? AND attempt = ?');
  const discardCreation = database.prepare('DELETE FROM room_creations WHERE name = ?');
  const occupied = (name: string) => Number(baseSize.get(name)?.size) > 2 || Number(history.get(name)?.count) > 0;

  const metadata = database.prepare(
    `SELECT generation, coalesce(checkpoint, 0) AS checkpoint, coalesce(revision, 0) AS revision FROM room_snapshots LEFT JOIN room_revisions USING(name) WHERE name = ?`,
  );
  const snapshot = database.prepare('SELECT state FROM room_snapshots WHERE name = ?');
  const tail = database.prepare('SELECT state FROM room_updates WHERE name = ? AND revision > ? ORDER BY revision');
  const initialize = database.prepare('INSERT OR IGNORE INTO room_snapshots (name, generation) VALUES (?, ?)');
  const bump = database.prepare(
    'INSERT INTO room_revisions(name, revision) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET revision = revision + 1 RETURNING revision',
  );
  const insert = database.prepare('INSERT INTO room_updates VALUES (?, ?, ?)');
  const history = database.prepare(
    'SELECT count(*) AS count, coalesce(sum(length(state)), 0) AS bytes FROM room_updates WHERE name = ?',
  );
  const baseSize = database.prepare('SELECT length(state) AS size FROM room_snapshots WHERE name = ?');
  const replace = database.prepare('UPDATE room_snapshots SET state = ? WHERE name = ?');
  const advanceCheckpoint = database.prepare('UPDATE room_revisions SET checkpoint = revision WHERE name = ?');
  const clear = database.prepare('DELETE FROM room_updates WHERE name = ?');
  const reset = database.prepare(
    'INSERT INTO room_snapshots (name, generation) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET generation = excluded.generation, state = NULL',
  );

  function updatesSince(name: string, checkpoint: number, since?: number | null): Uint8Array[] {
    const includeBase = since == null || since < checkpoint;
    const updates: Uint8Array[] = [];
    if (includeBase) {
      const base = snapshot.get(name)?.state;
      if (base instanceof Uint8Array) updates.push(base);
    }
    for (const row of tail.iterate(name, includeBase ? checkpoint : since!)) {
      if (!(row.state instanceof Uint8Array)) throw new Error('Invalid stored collaboration update.');
      updates.push(row.state);
    }
    return updates;
  }

  function readRow(name: string, selection?: RoomReadSelection): StoredRoom {
    const row = metadata.get(name);
    if (!row) return { generation: '', initialGeneration: true, revision: 0, state: null };
    if (typeof row.generation !== 'string' || typeof row.revision !== 'number' || typeof row.checkpoint !== 'number')
      throw new Error('Invalid room metadata.');
    const since =
      selection && selection !== 'metadata' && selection.generation === row.generation ? selection.revision : null;
    const state =
      selection === 'metadata' || since === row.revision
        ? null
        : joinedUpdates(updatesSince(name, row.checkpoint, since));
    return {
      generation: row.generation,
      initialGeneration: row.generation.startsWith('initial:'),
      revision: row.revision,
      state,
    };
  }

  async function read(name: string, selection?: RoomReadSelection): Promise<StoredRoom> {
    database.exec('BEGIN');
    try {
      const value = readRow(name, selection);
      database.exec('COMMIT');
      return value;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  const loadPreserver = async () => {
    const engine = await loadControlRecoveryEngine();
    const preserve = engine && Reflect.get(engine, 'preserveReleasedControlGroupInputs');
    return typeof preserve === 'function' ? preserve as NonNullable<Parameters<typeof compactUpdates>[1]> : undefined;
  };
  let preserver: ReturnType<typeof loadPreserver> | undefined;

  async function append(name: string, generation: string, revision: number | undefined, update: Uint8Array | null, options?: RoomAppendOptions): Promise<StoredRoom> {
    const v2Room = documentIdFromRoomName(name) !== null;
    const preserve = update && v2Room ? await (preserver ??= loadPreserver()) : undefined;
    const cursor = revision === undefined ? undefined : { generation, revision };
    return write<StoredRoom>(() => {
      const current = readRow(name, 'metadata');
      if (!current.generation || current.generation !== generation) throw new RoomStoreInvalidatedError('Room was reset.');
      if (update && options?.firstLegacyWrite) {
        const reservation = lookupCreation.get(name, generation);
        if (reservation?.attempt !== '' && (reservation?.commit_id || Number(reservation?.expires_at) > Date.now())) {
          throw new Error('A prepared creation owns the first persisted room state.');
        }
      }
      const previous = readRow(name, cursor);
      if (!update) return previous;
      if (options?.requireCurrentRevision && previous.revision !== revision) return { ...previous, retryAppend: true };
      const next = Number(bump.get(name)?.revision);
      const size = baseSize.get(name)?.size;
      if (size == null) {
        replace.run(update, name);
        advanceCheckpoint.run(name);
        return { ...previous, revision: next };
      }
      const stats = history.get(name)!;
      if (needsCheckpoint(Number(stats.bytes) + update.byteLength, Number(size))) {
        const updates = [...updatesSince(name, 0), update];
        const checkpoint = v2Room && !preserve ? joinedUpdates(updates) : compactUpdates(updates, preserve);
        replace.run(checkpoint, name);
        advanceCheckpoint.run(name);
        clear.run(name);
      } else if (Number(stats.count) + 1 >= MAX_TAIL_ENTRIES) {
        const packed = joinedUpdates([...updatesSince(name, 0, 0), update])!;
        clear.run(name);
        insert.run(name, next, packed);
      } else {
        insert.run(name, next, update);
      }
      return { ...previous, revision: next };
    }, options?.deferIfBusy ? async () => ({ ...await read(name, cursor), retryAppend: true }) : undefined);
  }

  function inspectCreation(name: string, attempt: RoomCreationAttempt): RoomCreationOutcome {
    const generation = metadata.get(name)?.generation;
    if (generation !== attempt.generation) return { status: 'reset' };
    const reserved = lookupCreation.get(name, attempt.generation);
    const matches = reserved?.attempt === attempt.attemptId &&
      reserved.source_sha256 === attempt.sourceSha256 && reserved.principal === attempt.principal;
    if (matches && typeof reserved.commit_id === 'string') {
      return { status: 'committed', commitId: reserved.commit_id, generation, published: false };
    }
    if (occupied(name) || reserved?.commit_id) return { status: 'occupied' };
    const active = Number(reserved?.expires_at) > Date.now();
    if (matches) return { status: active ? 'staging' : 'available' };
    if (active || reserved?.attempt === attempt.attemptId) return { status: 'conflict' };
    return { status: 'available' };
  }

  const creation: RoomCreationStore = {
    inspect: (name, attempt) => write(() => inspectCreation(name, attempt)),
    reserve: (name, attempt) => write(() => {
      const outcome = inspectCreation(name, attempt);
      if (outcome.status !== 'available' && outcome.status !== 'staging') return outcome;
      setCreation.run(name, attempt.generation, attempt.attemptId, attempt.sourceSha256, attempt.principal, Date.now() + CREATION_LEASE_MS);
      return { status: 'staging' };
    }),
    publish: (name, attempt, validatedState) => write(() => {
      const outcome = inspectCreation(name, attempt);
      if (outcome.status !== 'staging') return outcome;
      if (validatedState.byteLength <= 2) throw new Error('A complete creation requires a nonempty room update.');
      const commitId = randomUUID();
      const revision = Number(bump.get(name)?.revision);
      replace.run(validatedState, name);
      clear.run(name);
      advanceCheckpoint.run(name);
      confirmCreation.run(commitId, name, attempt.generation, attempt.attemptId);
      return { status: 'committed', commitId, generation: attempt.generation, published: true, revision };
    }),
    admitLegacyWrite: (name, generation) => write(() => {
      if (metadata.get(name)?.generation !== generation) return false;
      if (occupied(name)) return false;
      const reserved = lookupCreation.get(name, generation);
      if (reserved && Number(reserved.expires_at) > Date.now()) return reserved.attempt === '';
      setCreation.run(name, generation, '', '', '', Date.now() + FIRST_LEGACY_WRITE_LEASE_MS);
      return true;
    }),
  };

  return {
    creation,
    coordination: {
      sharedJournal: true,
      read,
      async open(name) {
        if (!metadata.get(name)) await write(() => initialize.run(name, `initial:${randomUUID()}`));
        return read(name);
      },
      append,
      async commit(name, generation, update) {
        const previous = await append(name, generation, undefined, update);
        return { ...previous, state: joinedUpdates(previous.state ? [previous.state, update] : [update]) };
      },
    },
    async load(name) {
      return (await read(name)).state;
    },
    async store() {
      throw new Error('SQLite room writes require generation-fenced coordination.commit.');
    },
    async delete(name) {
      await write(() => {
        reset.run(name, randomUUID());
        discardCreation.run(name);
        clear.run(name);
        bump.run(name);
        advanceCheckpoint.run(name);
      });
    },
    close() {
      database.close();
    },
  };
}
