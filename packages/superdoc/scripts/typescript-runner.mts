import { spawnSync } from 'node:child_process';
import type { SpawnSyncOptions, SpawnSyncOptionsWithStringEncoding, SpawnSyncReturns } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const packageRoot = path.resolve(import.meta.dirname, '..');
export const typescriptEntry = createRequire(import.meta.url).resolve('typescript/bin/tsc', { paths: [packageRoot] });

export interface TypeScriptLaunchResult {
  error?: Error;
  status?: number | null;
}

export type TypeScriptSpawn<Result> = (command: string, args: string[], options: SpawnSyncOptions) => Result;

export function runTypeScript(args: string[], options: SpawnSyncOptionsWithStringEncoding): SpawnSyncReturns<string>;
export function runTypeScript(args: string[], options?: SpawnSyncOptions): SpawnSyncReturns<string | Buffer>;
export function runTypeScript<Result>(
  args: string[],
  options: SpawnSyncOptions,
  spawn: TypeScriptSpawn<Result>,
): Result;
export function runTypeScript<Result>(
  args: string[],
  options: SpawnSyncOptions = {},
  spawn?: TypeScriptSpawn<Result>,
): Result | SpawnSyncReturns<string | Buffer> {
  if (spawn) return spawn(process.execPath, [typescriptEntry, ...args], options);
  return spawnSync(process.execPath, [typescriptEntry, ...args], options);
}

export function formatTypeScriptLaunchError(result: TypeScriptLaunchResult, context: string): string | null {
  if (!result.error) return null;
  return `failed to invoke TypeScript for ${context}: ${result.error.message}`;
}
