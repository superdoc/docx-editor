import { randomUUID } from 'node:crypto';
import { mkdir, open, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

function hasCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof Error && 'code' in error && codes.some(code => error.code === code);
}

export async function syncDirectory(directory: string, provisionedAncestor = false): Promise<void> {
  if (process.platform === 'win32') return;
  const handle = await open(directory, 'r').catch(error => {
    if (!provisionedAncestor || !hasCode(error, 'EACCES', 'EPERM')) throw error;
  });
  if (!handle) return;
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function ensureDirectory(directory: string): Promise<string> {
  try {
    return await realpath(directory);
  } catch (error) {
    if (!hasCode(error, 'ENOENT') || dirname(directory) === directory) throw error;
  }
  const parent = await ensureDirectory(dirname(directory));
  const path = join(parent, basename(directory));
  const handle = await open(parent, 'r');
  try {
    await mkdir(path).catch(error => {
      if (!hasCode(error, 'EEXIST')) throw error;
    });
  } finally {
    await handle.close();
  }
  return realpath(path);
}

export function createAtomicWriter(directory: string) {
  const absoluteDirectory = resolve(directory);
  let ready: Promise<void> | undefined;

  function prepareDirectory() {
    ready ??= (async () => {
      if (process.platform === 'win32') {
        await mkdir(absoluteDirectory, { recursive: true });
        return;
      }
      let path = await ensureDirectory(absoluteDirectory);
      while (dirname(path) !== path) {
        path = dirname(path);
        await syncDirectory(path, true);
      }
    })().catch((error) => {
      ready = undefined;
      throw error;
    });
    return ready;
  }

  async function writeFileAtomically(target: string, bytes: Uint8Array) {
    await prepareDirectory();
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, bytes, { flag: 'wx', flush: true });
      await rename(temporary, target);
      await syncDirectory(dirname(target));
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {});
      throw error;
    }
  }

  return Object.assign(writeFileAtomically, { prepareDirectory });
}
