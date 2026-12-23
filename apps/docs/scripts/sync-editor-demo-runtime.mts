#!/usr/bin/env node

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = path.join(here, '../config/editor-demo-runtime.json');
const HEADERS = path.join(here, '../public/_headers');
const SUPERDOC_MANIFEST = path.join(here, '../../../packages/superdoc/package.json');

const checkOnly = process.argv.includes('--check');

function readProperty(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function readRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`${label} must contain a JSON object`);
  }
  return Object.fromEntries(Object.entries(value));
}

const config = readRecord(JSON.parse(await readFile(CONFIG, 'utf8')), CONFIG);
const manifest: unknown = JSON.parse(await readFile(SUPERDOC_MANIFEST, 'utf8'));
const manifestName = readProperty(manifest, 'name');

const engineSpecifier = readProperty(readProperty(manifest, 'dependencies'), String(config.enginePackage));
if (!engineSpecifier) {
  process.stderr.write(`${String(config.enginePackage)} is not a dependency of ${String(manifestName)}\n`);
  process.exit(1);
}

const uiImport = readProperty(readProperty(readProperty(manifest, 'exports'), './ui'), 'import');
const uiModulePath = typeof uiImport === 'string' ? uiImport.slice(1) : undefined;
if (!uiModulePath) {
  process.stderr.write(`${String(manifestName)} does not export an ESM UI module\n`);
  process.exit(1);
}

for (const [name, version] of [
  ['runtimeVersion', config.runtimeVersion],
  ['engineVersion', config.engineVersion],
]) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/u.test(version)) {
    process.stderr.write(`${name} must be an exact stable version; received ${JSON.stringify(version)}\n`);
    process.exit(1);
  }
}

const expected: Record<string, unknown> = {
  ...config,
  runtimePackage: manifestName,
  uiModulePath,
};

const drifted = Object.keys(expected).filter((key) => expected[key] !== config[key]);

function retargetHeaders(headers: string): string {
  const runtime = `${String(expected.cdnOrigin)}/${String(expected.runtimePackage)}@`;
  const engine = `${String(expected.engineCdnOrigin ?? expected.cdnOrigin)}/${String(expected.enginePackage)}@`;
  return headers
    .replaceAll(new RegExp(`${escapeForRegExp(runtime)}[^/\\s]+`, 'gu'), `${runtime}${String(expected.runtimeVersion)}`)
    .replaceAll(new RegExp(`${escapeForRegExp(engine)}[^/\\s]+`, 'gu'), `${engine}${String(expected.engineVersion)}`);
}

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

const headers = await readFile(HEADERS, 'utf8');
const expectedHeaders = retargetHeaders(headers);
const headersDrifted = expectedHeaders !== headers;

if (drifted.length === 0 && !headersDrifted) {
  process.stdout.write('editor demo runtime already matches the stable package pin\n');
  process.exit(0);
}

const summary = [
  ...drifted.map((key) => `${key}: ${String(config[key])} -> ${String(expected[key])}`),
  ...(headersDrifted ? ['_headers CSP allowlist'] : []),
].join(', ');

if (checkOnly) {
  process.stderr.write(
    `editor demo runtime is stale (${summary}).\n` +
      'Run `pnpm --filter @superdoc/docs run sync:runtime` to update it.\n',
  );
  process.exit(1);
}

if (drifted.length > 0) await writeFile(CONFIG, `${JSON.stringify(expected, null, 2)}\n`);
if (headersDrifted) await writeFile(HEADERS, expectedHeaders);
process.stdout.write(`updated editor demo runtime (${summary})\n`);
