import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { RoomReadSelection, RoomStore, StoredRoom } from './types.ts';
import { MAX_TAIL_ENTRIES, compactUpdates, joinedUpdates, needsCheckpoint } from './update-journal.ts';

export async function createSqliteRoomStore(filename: string): Promise<RoomStore & { close(): void }> {
  await mkdir(dirname(filename), { recursive: true });
  const database = new DatabaseSync(filename);
  async function write<T>(operation: () => T): Promise<T> {
    const deadline = Date.now() + 5_000;
    while (true) {
      try {
        database.exec('BEGIN IMMEDIATE');
        break;
      } catch (error) {
        if (!(error instanceof Error) || !('errcode' in error) || error.errcode !== 5 || Date.now() >= deadline)
          throw error;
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
  } catch (error) {
    database.close();
    throw error;
  }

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

  async function append(name: string, generation: string, revision: number | undefined, update: Uint8Array | null) {
    return write(() => {
      const current = readRow(name, 'metadata');
      if (!current.generation || current.generation !== generation) throw new Error('Room was reset.');
      const previous = readRow(name, revision === undefined ? undefined : { generation, revision });
      if (!update) return previous;
      const next = Number(bump.get(name)?.revision);
      const size = baseSize.get(name)?.size;
      if (size == null) {
        replace.run(update, name);
        advanceCheckpoint.run(name);
        return { ...previous, revision: next };
      }
      const stats = history.get(name)!;
      if (needsCheckpoint(Number(stats.bytes) + update.byteLength, Number(size))) {
        replace.run(compactUpdates([...updatesSince(name, 0), update]), name);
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
    });
  }

  return {
    coordination: {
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
