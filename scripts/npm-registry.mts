#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isRecord } from './lib/object-guards.mts';

export interface Logger {
  log(message: string): void;
}

export interface ReleaseContext {
  nextRelease?: { channel?: string | null; version?: string } | null;
  logger?: Logger;
}

export interface PublishEffects {
  run: (command: string, args: string[], cwd?: string) => unknown;
  runCapture: (command: string, args: string[], cwd?: string) => string;
}

export interface Checksums {
  integrity?: string | null;
  shasum?: string | null;
}

export type RegistryLookup = (packageName: string, version: string) => boolean;
export type ChecksumLookup = (packageName: string, version: string) => Checksums;

export const rootDir = path.resolve(import.meta.dirname, '..');
export const defaultRegistry = (): string => process.env.NPM_CONFIG_REGISTRY || 'https://registry.npmjs.org';

export const defaultEffects: PublishEffects = {
  run: (command, args, cwd = rootDir) => execFileSync(command, args, { stdio: 'inherit', cwd }),
  runCapture: (command, args, cwd = rootDir) => execFileSync(command, args, { cwd, encoding: 'utf8' }).trim(),
};

export const isVersionLookupNotFoundError = (error: unknown): boolean => {
  const details = (isRecord(error) ? [error.stderr, error.stdout, error.message] : []).filter(Boolean).join('\n');

  if (/\bE40[13]\b|\bEAI_AGAIN\b|\bENOTFOUND\b|\bETIMEDOUT\b|\bECONNRESET\b/i.test(details)) {
    return false;
  }

  return /\bE404\b|Not found|not found|No match found/i.test(details);
};

const viewField = (effects: PublishEffects, packageName: string, version: string, field: string): string | null => {
  try {
    const value = effects.runCapture(
      'npm',
      ['view', `${packageName}@${version}`, field, '--registry', defaultRegistry()],
      rootDir,
    );
    const trimmed = value ? value.trim() : '';
    if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return null;
    return trimmed;
  } catch (error) {
    if (isVersionLookupNotFoundError(error)) return null;
    throw error;
  }
};

export const makeRegistryLookup =
  (effects: PublishEffects = defaultEffects): RegistryLookup =>
  (packageName, version) =>
    viewField(effects, packageName, version, 'version') !== null;

export const makeChecksumLookup =
  (effects: PublishEffects = defaultEffects): ChecksumLookup =>
  (packageName, version) => ({
    integrity: viewField(effects, packageName, version, 'dist.integrity'),
    shasum: viewField(effects, packageName, version, 'dist.shasum'),
  });

export const tarballIntegrity = (tarballPath: string): string =>
  `sha512-${createHash('sha512').update(readFileSync(tarballPath)).digest('base64')}`;

export const tarballShasum = (tarballPath: string): string =>
  createHash('sha1').update(readFileSync(tarballPath)).digest('hex');
