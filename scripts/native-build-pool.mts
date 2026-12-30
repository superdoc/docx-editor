import assert from 'node:assert/strict';
import { spawn, type SpawnOptions } from 'node:child_process';
import { isRecord } from './lib/object-guards.mts';

export type NativeCompilerRun = (command: string, args: readonly string[], options: SpawnOptions) => Promise<void>;

export async function mapNativeBuilds<T, R>(
  targets: readonly T[],
  build: (target: T) => R | Promise<R>,
  jobs = 1,
): Promise<R[]> {
  assert.ok(Number.isInteger(jobs) && jobs >= 1 && jobs <= 2, 'Native build concurrency must be one or two');
  const results = new Array<R>(targets.length);
  let next = 0;
  let failed = false;
  let failure: unknown;
  await Promise.all(
    Array.from({ length: Math.min(jobs, targets.length) }, async () => {
      while (!failed && next < targets.length) {
        const index = next++;
        try {
          results[index] = await build(targets[index]);
        } catch (error) {
          if (!failed) {
            failed = true;
            failure = error;
          }
        }
      }
    }),
  );
  if (failed) throw failure;
  return results;
}

const TOOLCHAIN_DOWNLOAD_FAILURE =
  /Failed to download '[^']+': (ConnectionRefused|ConnectionResetByPeer|ConnectionTimedOut|NetworkUnreachable|Timeout)|Network error downloading executable for '[^']+'/;

function runOnce(command: string, args: readonly string[], options: SpawnOptions): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['inherit', 'inherit', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk;
      process.stderr.write(chunk);
    });
    child.once('error', reject);
    child.once('close', (code, signal) =>
      code === 0 ? resolve() : reject(Object.assign(new Error(`${command} failed: ${signal ?? code}`), { stderr })),
    );
  });
}

export async function runNativeCompiler(
  command: string,
  args: readonly string[],
  options: SpawnOptions,
  {
    attempts = 3,
    wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    run = runOnce,
  }: { attempts?: number; wait?: (ms: number) => Promise<void>; run?: NativeCompilerRun } = {},
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run(command, args, options);
    } catch (error) {
      const stderr = isRecord(error) ? error.stderr : undefined;
      if (attempt >= attempts || !TOOLCHAIN_DOWNLOAD_FAILURE.test(String(stderr ?? ''))) throw error;
      console.error(`Retrying ${command} after a toolchain download failure (attempt ${attempt + 1} of ${attempts}).`);
      await wait(5_000 * attempt);
    }
  }
}
