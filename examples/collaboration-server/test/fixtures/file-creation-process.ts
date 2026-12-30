import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
import { Doc, encodeStateAsUpdate } from 'yjs';
import type { RoomCreationAttempt } from '../../src/storage/types.ts';

const [action, directory, room, identity] = process.argv.slice(2);
if (!directory || !room || !identity) throw new Error('Missing file creation fixture arguments.');
const attempt: RoomCreationAttempt = JSON.parse(identity);
if (action === 'publish') {
  const rename = fs.rename;
  fs.rename = async (from, to) => {
    if (basename(String(to)) === 'creation') process.exit(75);
    await rename(from, to);
  };
  syncBuiltinESMExports();
}
const { createFileRoomStore } = await import('../../src/storage/file.ts');
const store = createFileRoomStore(directory);
if (action === 'legacy') process.exit((await store.creation!.admitLegacyWrite(room, attempt.generation)) ? 0 : 1);
const seed = new Doc();
seed.getText('body').insert(0, 'complete seed');
await store.creation!.publish(room, attempt, encodeStateAsUpdate(seed));
throw new Error('Expected process interruption before publishing the creation record.');
