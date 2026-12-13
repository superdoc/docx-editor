import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileCreation, releaseLegacyAdmission } from './file-creation.ts';
import { createAtomicWriter, syncDirectory } from './atomic-write.ts';
import { RoomStoreInvalidatedError, type RoomAppendOptions, type RoomCreationStore, type RoomReadSelection, type RoomStore, type StoredRoom } from './types.ts';
import { MAX_TAIL_ENTRIES, compactUpdates, joinedUpdates, needsCheckpoint } from './update-journal.ts';

async function info(filename: string) {
  try {
    return await stat(filename);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

const uint8View = (data: Buffer) => new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
const encoding = new TextEncoder();
const operations = new Map<string, Promise<unknown>>();
const missingRoom = (): StoredRoom => ({ generation: '', initialGeneration: true, revision: 0, state: null });

export function createFileRoomStore(directory: string): RoomStore {
  const write = createAtomicWriter(directory);
  const fileFor = (name: string) => path.resolve(directory, `${createHash('sha256').update(name).digest('hex')}.yjs`);
  async function locked<T>(name: string, run: (file: string) => Promise<T>): Promise<T> {
    const file = fileFor(name);
    const operation = (operations.get(file)?.catch(() => {}) ?? Promise.resolve()).then(() => run(file));
    operations.set(file, operation);
    try {
      return await operation;
    } finally {
      if (operations.get(file) === operation) operations.delete(file);
    }
  }

  async function journal(file: string, { create = false, confirm = true } = {}) {
    const source = await info(file);
    const importing = `${file}.import`;
    if (!source?.isDirectory() && !create && !(await info(importing))) return null;
    // SD-5723: A rename can be visible after its directory fsync failed, including to a freshly opened store.
    if (confirm && source?.isDirectory()) await syncDirectory(file);
    if (source?.isFile()) {
      await rename(file, importing);
      await syncDirectory(directory);
    }
    const generationFile = path.join(file, 'generation');
    let generation: string;
    if (await info(generationFile)) {
      generation = await readFile(generationFile, 'utf8');
      if (!/^(?:initial:)?[a-f0-9-]{36}$/.test(generation)) throw new Error('Invalid file room generation.');
    } else {
      await write.prepareDirectory();
      if (!source?.isDirectory()) await mkdir(file);
      await syncDirectory(directory);
      generation = `initial:${randomUUID()}`;
      await write(generationFile, encoding.encode(generation));
    }
    const prefix = generation.replace('initial:', '') + '.';
    const entryName = (revision: number, bytes: number, kind: 'base' | 'edit' | 'pack') =>
      `${prefix}${revision}.${bytes}.${kind}`;
    const backup = await info(importing);
    if (backup) {
      if (generation.startsWith('initial:')) {
        await rename(importing, path.join(file, entryName(0, backup.size, 'base')));
        await syncDirectory(file);
        await syncDirectory(directory);
      } else {
        await rm(importing, { force: true });
        await syncDirectory(directory);
      }
    }
    const names = await readdir(file);
    const creation = await fileCreation(file, names, generation, write);
    const history = names
      .flatMap((name) => {
        const match = name.startsWith(prefix) && /^(\d+)\.(\d+)\.(base|edit|pack)$/.exec(name.slice(prefix.length));
        return match ? [{ name, revision: Number(match[1]), size: Number(match[2]), kind: match[3] }] : [];
      })
      .sort((a, b) => a.revision - b.revision);
    let checkpoint = history.filter((entry) => entry.kind === 'base').at(-1);
    if (creation.commit && (!checkpoint || checkpoint.revision < creation.commit.revision)) {
      if (!names.includes(creation.seedName)) throw new Error('Missing committed room seed.');
      checkpoint = {
        name: creation.seedName,
        revision: creation.commit.revision,
        size: creation.commit.bytes,
        kind: 'base',
      };
      history.push(checkpoint);
    }
    const afterCheckpoint = history.filter((entry) => entry.revision > (checkpoint?.revision ?? -1));
    const packed = afterCheckpoint.filter((entry) => entry.kind === 'pack').at(-1);
    const edits = afterCheckpoint.filter((entry) => entry.kind === 'edit' && entry.revision > (packed?.revision ?? -1));
    const tail = packed ? [packed, ...edits] : edits;
    const revision = tail.at(-1)?.revision ?? checkpoint?.revision ?? 0;
    const occupied = (checkpoint?.size ?? 0) > 2 || tail.some((entry) => entry.size > 2);
    if (create) {
      const live = new Set(['generation', checkpoint?.name, ...tail.map((entry) => entry.name)]);
      if (creation.recorded) live.add('creation');
      for (const name of names) if (!live.has(name)) await rm(path.join(file, name), { force: true });
    }
    async function updates(since?: number): Promise<Uint8Array[]> {
      const from = since ?? -1;
      const entries = tail.filter((entry) => entry.revision > from);
      if (checkpoint && from < checkpoint.revision) entries.unshift(checkpoint);
      return Promise.all(entries.map(async (entry) => uint8View(await readFile(path.join(file, entry.name)))));
    }
    async function read(selection?: RoomReadSelection): Promise<StoredRoom> {
      const since =
        selection && selection !== 'metadata' && selection.generation === generation ? selection.revision : undefined;
      const state = selection === 'metadata' || since === revision ? null : joinedUpdates(await updates(since));
      return { generation, initialGeneration: generation.startsWith('initial:'), revision, state };
    }
    async function append(update: Uint8Array) {
      const next = revision + 1;
      const bytes = tail.reduce((total, entry) => total + entry.size, update.byteLength);
      if (!checkpoint || needsCheckpoint(bytes, checkpoint.size)) {
        const snapshot = checkpoint ? compactUpdates([...(await updates()), update]) : update;
        await write(path.join(file, entryName(next, snapshot.byteLength, 'base')), snapshot);
        for (const old of history) await rm(path.join(file, old.name), { force: true });
      } else if (tail.length + 1 >= MAX_TAIL_ENTRIES) {
        const packed = joinedUpdates([...(await updates(checkpoint.revision)), update])!;
        await write(path.join(file, entryName(next, packed.byteLength, 'pack')), packed);
        for (const old of tail) await rm(path.join(file, old.name), { force: true });
      } else {
        await write(path.join(file, entryName(next, update.byteLength, 'edit')), update);
      }
      return next;
    }
    async function replace(state: Uint8Array | null) {
      const fresh = randomUUID();
      if (state !== null) await write(path.join(file, `${fresh}.0.${state.byteLength}.base`), state);
      await write(generationFile, encoding.encode(fresh));
      for (const filename of names.filter((n) => n !== 'generation'))
        await rm(path.join(file, filename), { force: true });
    }
    return { read, append, replace, creation, occupied, revision };
  }

  async function read(name: string, selection?: RoomReadSelection) {
    return locked(name, async (file) => (await journal(file))?.read(selection) ?? missingRoom());
  }
  async function append(
    name: string,
    generation: string,
    revision: number | undefined,
    update: Uint8Array | null,
    options?: RoomAppendOptions,
  ) {
    return locked(name, async (file) => {
      const store = await journal(file, { confirm: !update });
      if (!store) throw new RoomStoreInvalidatedError('Room was reset.');
      if (update && options?.firstLegacyWrite && !store.creation.acceptsPendingLegacyWrite)
        throw new Error('Room creation superseded the first legacy write.');
      const before = await store.read(revision === undefined ? undefined : { generation, revision });
      if (before.generation !== generation) throw new RoomStoreInvalidatedError('Room was reset.');
      if (!update) return before;
      const next = await store.append(update);
      releaseLegacyAdmission(file);
      return { ...before, revision: next };
    });
  }
  const coordination: NonNullable<RoomStore['coordination']> = {
    singleServer: true,
    read,
    open: (name) => locked(name, async (file) => (await journal(file, { create: true }))!.read()),
    append,
    async commit(name, generation, state) {
      const previous = await append(name, generation, undefined, state);
      return { ...previous, state: joinedUpdates(previous.state ? [previous.state, state] : [state]) };
    },
  };
  const creation: RoomCreationStore = {
    inspect: (name, attempt) =>
      locked(name, async (file) => {
        const room = await journal(file);
        return room ? room.creation.inspect(attempt, room.occupied) : { status: 'reset' };
      }),
    reserve: (name, attempt) =>
      locked(name, async (file) => {
        const room = await journal(file);
        return room ? room.creation.reserve(attempt, room.occupied) : { status: 'reset' };
      }),
    publish: (name, attempt, update) =>
      locked(name, async (file) => {
        const room = await journal(file);
        return room ? room.creation.publish(attempt, room.occupied, room.revision, update) : { status: 'reset' };
      }),
    admitLegacyWrite: (name, generation) =>
      locked(name, async (file) => {
        const room = await journal(file);
        return room ? room.creation.admitLegacy(generation, room.occupied) : false;
      }),
  };
  const store: RoomStore = {
    load: (name) =>
      locked(name, async (file) => {
        const existing = await journal(file);
        if (existing) return (await existing.read()).state;
        return (await info(file)) ? uint8View(await readFile(file)) : null;
      }),
    store: (name, state) =>
      locked(name, async (file) => {
        const existing = await journal(file);
        if (existing) await existing.replace(state);
        else await write(file, state);
      }),
    delete: (name) =>
      locked(name, async (file) => {
        const existing = await journal(file, { create: true });
        await existing!.replace(null);
        releaseLegacyAdmission(file);
      }),
  };
  // SD-5723: Fallback to the public read/write methods when an operator decorates either one.
  const { store: originalWrite, load: originalRead } = store;
  const usesOriginalStorage = (target: RoomStore) => target.store === originalWrite && target.load === originalRead;
  Object.defineProperties(store, {
    coordination: {
      get(this: RoomStore) {
        return usesOriginalStorage(this) ? coordination : undefined;
      },
    },
    creation: {
      get(this: RoomStore) {
        return usesOriginalStorage(this) ? creation : undefined;
      },
    },
  });
  return store;
}
