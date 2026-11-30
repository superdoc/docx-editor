#!/usr/bin/env node

import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  type Stats,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { canonicalJson, observeEngineInputIdentity, verifyPreparedEngine } from './engine-prepared-input.mjs';
import { isRecord } from './lib/object-guards.mts';

export const ENGINE_CONSUMER_ARTIFACT_SCHEMA = 'superdoc-engine-consumer-artifact.v1';

const publicRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const engineRoot = path.resolve(publicRoot, '..', 'v2');
const archiveRoot = path.join(publicRoot, '.ci-docx-engine');
const installedRoot = path.join(publicRoot, 'packages', 'superdoc', 'node_modules', '@superdoc', 'docx-engine');
const receiptName = 'engine-consumer-receipt.json';
const digestPattern = /^[0-9a-f]{64}$/u;

type JsonRecord = Record<string, unknown>;

export interface EngineConsumerReceiptBody {
  schema: typeof ENGINE_CONSUMER_ARTIFACT_SCHEMA;
  package: { name: '@superdoc/docx-engine'; version: unknown };
  producerReceiptDigest: string;
  producerInputIdentityDigest: string;
  surfaces: { dist: string; 'dist-cdn': string };
  tarball: { path: string; sha256: string; sizeBytes: number };
}

export interface EngineConsumerReceipt extends JsonRecord {
  schema: typeof ENGINE_CONSUMER_ARTIFACT_SCHEMA;
  package: JsonRecord & { name: '@superdoc/docx-engine'; version: string };
  producerReceiptDigest: string;
  producerInputIdentityDigest: string;
  surfaces: JsonRecord & { dist: string; 'dist-cdn': string };
  tarball: JsonRecord & { path: string; sha256: string; sizeBytes: number };
  digest: string;
}

export interface VerifiedEngineConsumerArtifact {
  engineArchive: string;
  receipt: EngineConsumerReceipt;
  receiptPath: string;
}

export interface WrittenEngineConsumerReceipt {
  filePath: string;
  receipt: EngineConsumerReceiptBody & { digest: string };
}

interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export type EngineArtifactCommandRunner = (executable: string, args: string[], options?: RunOptions) => void;

type Checkpoint = (name: string) => void;

interface PreparedEngineVerification {
  v2Root: string;
  expectedVersion: unknown;
  surfaces?: string[];
  currentInputIdentity?: unknown;
  expectedBuildProfile?: 'canonical' | 'eval-fast';
}

interface PreparedEngineInputs {
  verify(options: PreparedEngineVerification): { receipt: { digest: string; buildProfile: unknown } };
}

const preparedEngineInputs: PreparedEngineInputs = { verify: verifyPreparedEngine };

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function recordOrEmpty(value: unknown): JsonRecord {
  return isRecord(value) ? value : {};
}

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && digestPattern.test(value);
}

function errorMessage(error: unknown): unknown {
  return field(error, 'message');
}

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function sha256File(filePath: string): string {
  return sha256(readFileSync(filePath));
}

function withDigest<Body extends object>(body: Body): Body & { digest: string } {
  return { ...body, digest: sha256(canonicalJson(body)) };
}

function assertExactKeys(value: unknown, expected: readonly string[], label: string): asserts value is JsonRecord {
  const actual = Object.keys(value ?? {}).sort();
  const sortedExpected = [...expected].sort();
  if (canonicalJson(actual) !== canonicalJson(sortedExpected) || !isRecord(value)) {
    throw new Error(`${label} has unsupported fields: ${actual.join(', ')}.`);
  }
}

function hasConsumerReceiptShape(receipt: JsonRecord): receipt is EngineConsumerReceipt {
  const { package: identity, surfaces, tarball } = receipt;
  return (
    receipt.schema === ENGINE_CONSUMER_ARTIFACT_SCHEMA &&
    isDigest(receipt.digest) &&
    isRecord(identity) &&
    identity.name === '@superdoc/docx-engine' &&
    typeof identity.version === 'string' &&
    isDigest(receipt.producerReceiptDigest) &&
    isDigest(receipt.producerInputIdentityDigest) &&
    isRecord(surfaces) &&
    isDigest(surfaces.dist) &&
    isDigest(surfaces['dist-cdn']) &&
    isRecord(tarball) &&
    isDigest(tarball.sha256) &&
    typeof tarball.sizeBytes === 'number' &&
    Number.isSafeInteger(tarball.sizeBytes) &&
    tarball.sizeBytes >= 0 &&
    typeof tarball.path === 'string' &&
    /^superdoc-docx-engine-.+\.tgz$/u.test(tarball.path) &&
    !tarball.path.includes('/')
  );
}

function writeJsonAtomic(filePath: string, value: unknown): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
    renameSync(temporaryPath, filePath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
}

function assertRegularFile(filePath: string, label: string): Stats {
  const state = lstatSync(filePath, { throwIfNoEntry: false });
  if (!state?.isFile() || state.isSymbolicLink()) {
    throw new Error(`${label} must be a regular file: ${filePath}.`);
  }
  return state;
}

function assertPlainTree(root: string, label: string): void {
  const state = lstatSync(root, { throwIfNoEntry: false });
  if (!state?.isDirectory() || state.isSymbolicLink()) {
    throw new Error(`${label} must be a regular directory: ${root}.`);
  }
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`${label} contains a symlink: ${absolute}.`);
      if (entry.isDirectory()) walk(absolute);
      else if (!entry.isFile()) throw new Error(`${label} contains an unsupported entry: ${absolute}.`);
    }
  };
  walk(root);
}

export function engineConsumerReceiptPath(root: string = archiveRoot): string {
  return path.join(root, receiptName);
}

export function createEnginePackArguments({
  v2Root = engineRoot,
  destination = archiveRoot,
  localOnly = false,
}: { v2Root?: string; destination?: string; localOnly?: boolean } = {}): string[] {
  return [
    path.join(v2Root, 'scripts', 'pack-v2-package.mjs'),
    '--package',
    v2Root,
    '--pack-destination',
    destination,
    '--no-build',
    '--no-document-api-build',
    ...(localOnly ? ['--local-only'] : []),
  ];
}

export function writeEngineConsumerArtifactReceipt({
  root = archiveRoot,
  engineArchive,
  verifiedEngine,
}: {
  root?: string;
  engineArchive: string;
  verifiedEngine: unknown;
}): WrittenEngineConsumerReceipt {
  const archiveState = assertRegularFile(engineArchive, 'DOCX Engine consumer tarball');
  const archiveRelative = path.relative(root, engineArchive).split(path.sep).join('/');
  if (archiveRelative.includes('/') || !/^superdoc-docx-engine-.+\.tgz$/u.test(archiveRelative)) {
    throw new Error('DOCX Engine consumer tarball must be one file directly under its artifact root.');
  }
  const producerReceipt = field(verifiedEngine, 'receipt');
  const producerReceiptDigest = field(producerReceipt, 'digest');
  const producerInputIdentityDigest = field(field(producerReceipt, 'inputIdentity'), 'digest');
  const surfaces = field(verifiedEngine, 'surfaces');
  const distDigest = field(field(surfaces, 'dist'), 'digest');
  const cdnDigest = field(field(surfaces, 'dist-cdn'), 'digest');
  if (
    !isDigest(producerReceiptDigest) ||
    !isDigest(producerInputIdentityDigest) ||
    !isDigest(distDigest) ||
    !isDigest(cdnDigest)
  ) {
    throw new Error('Verified DOCX Engine input is incomplete; cannot bind its consumer tarball.');
  }
  const body: EngineConsumerReceiptBody = {
    schema: ENGINE_CONSUMER_ARTIFACT_SCHEMA,
    package: { name: '@superdoc/docx-engine', version: field(verifiedEngine, 'engineVersion') },
    producerReceiptDigest,
    producerInputIdentityDigest,
    surfaces: {
      dist: distDigest,
      'dist-cdn': cdnDigest,
    },
    tarball: {
      path: archiveRelative,
      sha256: sha256File(engineArchive),
      sizeBytes: archiveState.size,
    },
  };
  const receipt = withDigest(body);
  const filePath = engineConsumerReceiptPath(root);
  writeJsonAtomic(filePath, receipt);
  return { filePath, receipt };
}

export function verifyEngineConsumerArtifact({
  root = archiveRoot,
  expectedProducerReceiptDigest = null,
}: { root?: string; expectedProducerReceiptDigest?: string | null } = {}): VerifiedEngineConsumerArtifact {
  assertPlainTree(root, 'DOCX Engine consumer artifact');
  const receiptPath = engineConsumerReceiptPath(root);
  assertRegularFile(receiptPath, 'DOCX Engine consumer receipt');
  let receipt: unknown;
  try {
    receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
  } catch (error) {
    throw new Error(`DOCX Engine consumer receipt is unreadable: ${errorMessage(error)}`);
  }
  const schema = field(receipt, 'schema');
  if (schema !== ENGINE_CONSUMER_ARTIFACT_SCHEMA) {
    throw new Error(`Unsupported DOCX Engine consumer receipt schema: ${schema}.`);
  }
  assertExactKeys(
    receipt,
    ['schema', 'package', 'producerReceiptDigest', 'producerInputIdentityDigest', 'surfaces', 'tarball', 'digest'],
    'DOCX Engine consumer receipt',
  );
  assertExactKeys(receipt.package, ['name', 'version'], 'DOCX Engine consumer package');
  assertExactKeys(receipt.surfaces, ['dist', 'dist-cdn'], 'DOCX Engine consumer surfaces');
  assertExactKeys(receipt.tarball, ['path', 'sha256', 'sizeBytes'], 'DOCX Engine consumer tarball');
  const { digest, ...body } = receipt;
  if (!isDigest(digest) || digest !== sha256(canonicalJson(body))) {
    throw new Error('DOCX Engine consumer receipt failed its self-digest check.');
  }
  if (!hasConsumerReceiptShape(receipt)) {
    throw new Error('DOCX Engine consumer receipt has an invalid shape.');
  }
  if (expectedProducerReceiptDigest && receipt.producerReceiptDigest !== expectedProducerReceiptDigest) {
    throw new Error('DOCX Engine consumer artifact does not match the public producer receipt engine input.');
  }
  const entries = readdirSync(root).sort();
  const expectedEntries = [receiptName, receipt.tarball.path].sort();
  if (canonicalJson(entries) !== canonicalJson(expectedEntries)) {
    throw new Error(`DOCX Engine consumer artifact has unexpected entries: ${entries.join(', ')}.`);
  }
  const engineArchive = path.join(root, receipt.tarball.path);
  const archiveState = assertRegularFile(engineArchive, 'DOCX Engine consumer tarball');
  if (archiveState.size !== receipt.tarball.sizeBytes || sha256File(engineArchive) !== receipt.tarball.sha256) {
    throw new Error('DOCX Engine consumer tarball does not match its receipt.');
  }
  return { engineArchive, receipt, receiptPath };
}

export function packEngine({
  publicWorkspaceRoot = publicRoot,
  v2Root = engineRoot,
  root = archiveRoot,
  run = runChecked,
  checkpoint = () => {},
  expectedBuildProfile,
}: {
  publicWorkspaceRoot?: string;
  v2Root?: string;
  root?: string;
  run?: EngineArtifactCommandRunner;
  checkpoint?: Checkpoint;
  expectedBuildProfile?: 'canonical' | 'eval-fast';
} = {}): WrittenEngineConsumerReceipt | null {
  if (!existsSync(path.join(v2Root, 'package.json'))) {
    rmSync(root, { recursive: true, force: true });
    console.log('[ci:docx-engine] No internal engine workspace found; using the installed package.');
    return null;
  }

  const temporaryParent = path.join(publicWorkspaceRoot, '.tmp');
  mkdirSync(temporaryParent, { recursive: true });
  const transactionRoot = mkdtempSync(path.join(temporaryParent, 'ci-docx-engine-pack-'));
  const nextRoot = path.join(transactionRoot, 'next');
  const previousRoot = path.join(transactionRoot, 'previous');
  let previousMoved = false;
  let nextMoved = false;
  try {
    mkdirSync(nextRoot);
    const manifest: unknown = JSON.parse(readFileSync(path.join(v2Root, 'package.json'), 'utf8'));
    const verifiedInput = preparedEngineInputs.verify({
      v2Root,
      expectedVersion: field(manifest, 'version'),
      surfaces: ['dist', 'dist-cdn'],
      currentInputIdentity: observeEngineInputIdentity({ v2Root }),
      ...(expectedBuildProfile ? { expectedBuildProfile } : {}),
    });
    const localOnly = verifiedInput.receipt.buildProfile === 'eval-fast';
    run(process.execPath, createEnginePackArguments({ v2Root, destination: nextRoot, localOnly }), {
      cwd: publicWorkspaceRoot,
      env: localOnly ? { ...process.env, SUPERDOC_EVAL_FAST_BUILD: '1' } : process.env,
    });
    const engineArchive = findEngineArchive(nextRoot);
    for (const file of readdirSync(nextRoot)) {
      if (file.endsWith('.tgz') && path.join(nextRoot, file) !== engineArchive) rmSync(path.join(nextRoot, file));
    }
    const verifiedEngine = preparedEngineInputs.verify({
      v2Root,
      expectedVersion: field(manifest, 'version'),
      surfaces: ['dist', 'dist-cdn'],
      currentInputIdentity: observeEngineInputIdentity({ v2Root }),
      ...(expectedBuildProfile ? { expectedBuildProfile } : {}),
    });
    const written = writeEngineConsumerArtifactReceipt({ root: nextRoot, engineArchive, verifiedEngine });
    verifyEngineConsumerArtifact({ root: nextRoot, expectedProducerReceiptDigest: verifiedEngine.receipt.digest });
    checkpoint('after-verify');
    if (existsSync(root)) {
      renameSync(root, previousRoot);
      previousMoved = true;
    }
    checkpoint('after-backup');
    renameSync(nextRoot, root);
    nextMoved = true;
    checkpoint('after-promote');
    rmSync(previousRoot, { recursive: true, force: true });
    console.log(`[ci:docx-engine] Packed ${path.basename(engineArchive)} (${written.receipt.digest.slice(0, 12)}).`);
    return { ...written, filePath: engineConsumerReceiptPath(root) };
  } catch (error) {
    if (nextMoved) rmSync(root, { recursive: true, force: true });
    if (previousMoved && existsSync(previousRoot)) renameSync(previousRoot, root);
    throw error;
  } finally {
    rmSync(transactionRoot, { recursive: true, force: true });
  }
}

export function materializeEngine({
  publicWorkspaceRoot = publicRoot,
  root = archiveRoot,
  destination = installedRoot,
  consumerRoots = null,
  run = runChecked,
  checkpoint = () => {},
}: {
  publicWorkspaceRoot?: string;
  root?: string;
  destination?: string;
  consumerRoots?: readonly string[] | null;
  run?: EngineArtifactCommandRunner;
  checkpoint?: Checkpoint;
} = {}): (VerifiedEngineConsumerArtifact & { linkedRoots: string[] }) | null {
  if (!existsSync(root)) {
    console.log('[ci:docx-engine] No internal engine artifact found; using the installed package.');
    return null;
  }

  const verified = verifyEngineConsumerArtifact({ root });
  const destinationParent = path.dirname(destination);
  mkdirSync(destinationParent, { recursive: true });
  const temporaryRoot = mkdtempSync(path.join(destinationParent, '.docx-engine-materialize-'));
  const extractedRoot = path.join(temporaryRoot, 'next');
  const backupRoot = path.join(temporaryRoot, 'previous');
  mkdirSync(extractedRoot);
  let previousMoved = false;
  let nextMoved = false;
  try {
    run('tar', ['-xzf', verified.engineArchive, '-C', extractedRoot, '--strip-components=1'], {
      cwd: publicWorkspaceRoot,
    });
    assertPlainTree(extractedRoot, 'Materialized DOCX Engine package');
    const manifest: unknown = JSON.parse(readFileSync(path.join(extractedRoot, 'package.json'), 'utf8'));
    const name = field(manifest, 'name');
    const version = field(manifest, 'version');
    if (name !== '@superdoc/docx-engine' || version !== verified.receipt.package.version) {
      throw new Error(`Unexpected materialized package identity: ${name}@${version}.`);
    }
    for (const required of [
      'DOCX-ENGINE-LICENSE.md',
      'build/license-banner.txt',
      'dist/docx-engine.es.js',
      'dist-cdn/docx-engine.es.js',
    ]) {
      assertRegularFile(path.join(extractedRoot, required), `Materialized DOCX Engine ${required}`);
    }
    checkpoint('after-verify');
    if (existsSync(destination)) {
      renameSync(destination, backupRoot);
      previousMoved = true;
    }
    checkpoint('after-backup');
    renameSync(extractedRoot, destination);
    nextMoved = true;
    checkpoint('after-promote');
    rmSync(backupRoot, { recursive: true, force: true });
  } catch (error) {
    if (nextMoved) rmSync(destination, { recursive: true, force: true });
    if (previousMoved && existsSync(backupRoot)) renameSync(backupRoot, destination);
    throw error;
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }

  const roots = consumerRoots ?? findSuperdocConsumerRoots(publicWorkspaceRoot);
  const linkedRoots = linkEngineIntoConsumerRoots(destination, roots);
  console.log(
    `[ci:docx-engine] Materialized @superdoc/docx-engine@${verified.receipt.package.version} for ${linkedRoots.length} workspace consumer(s).`,
  );
  return { ...verified, linkedRoots };
}

export function main(
  argv: string[] = process.argv.slice(2),
): ReturnType<typeof packEngine> | ReturnType<typeof materializeEngine> {
  const command = argv[0];
  if (argv.length !== 1) throw new Error('Usage: node scripts/ci-docx-engine-artifact.mts <pack|materialize>');
  if (command === 'pack') return packEngine();
  if (command === 'materialize') return materializeEngine();
  throw new Error('Usage: node scripts/ci-docx-engine-artifact.mts <pack|materialize>');
}

function hasSuperdocDependency(manifest: unknown): boolean {
  const dependencies = {
    ...recordOrEmpty(field(manifest, 'dependencies')),
    ...recordOrEmpty(field(manifest, 'devDependencies')),
    ...recordOrEmpty(field(manifest, 'peerDependencies')),
  };
  return Boolean(field(dependencies, 'superdoc') || field(dependencies, '@superdoc/react'));
}

function findSuperdocConsumerRoots(workspaceRoot: string = publicRoot): string[] {
  const result = spawnSync('pnpm', ['--recursive', 'list', '--depth', '-1', '--json'], {
    cwd: workspaceRoot,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Failed to enumerate SuperDoc workspace consumers.');

  const workspaces: unknown = JSON.parse(result.stdout);
  if (!Array.isArray(workspaces)) throw new TypeError('pnpm workspace list is not an array.');
  return workspaces
    .map((workspace: unknown) => field(workspace, 'path'))
    .filter(
      (workspacePath): workspacePath is string =>
        typeof workspacePath === 'string' && workspacePath.startsWith(workspaceRoot),
    )
    .filter((workspacePath) => {
      const manifestPath = path.join(workspacePath, 'package.json');
      if (!existsSync(manifestPath)) return false;
      return hasSuperdocDependency(JSON.parse(readFileSync(manifestPath, 'utf8')));
    });
}

export function linkEngineIntoConsumerRoots(
  materializedEngineRoot: string,
  consumerRoots: readonly string[],
): string[] {
  const linkedRoots: string[] = [];
  for (const consumerRoot of consumerRoots) {
    const nodeModulesRoot = path.join(consumerRoot, 'node_modules');
    if (!existsSync(nodeModulesRoot)) continue;
    const scopeRoot = path.join(nodeModulesRoot, '@superdoc');
    const target = path.join(scopeRoot, 'docx-engine');
    if (path.resolve(target) === path.resolve(materializedEngineRoot)) continue;

    mkdirSync(scopeRoot, { recursive: true });
    rmSync(target, { recursive: true, force: true });
    symlinkSync(path.relative(scopeRoot, materializedEngineRoot), target, 'dir');
    linkedRoots.push(consumerRoot);
  }
  return linkedRoots;
}

function findEngineArchive(root: string = archiveRoot): string {
  const archives = readdirSync(root)
    .filter((file) => /^superdoc-docx-engine-.+\.tgz$/u.test(file))
    .map((file) => path.join(root, file));
  const [archive] = archives;
  if (archives.length !== 1 || archive === undefined)
    throw new Error(`Expected one DOCX Engine archive, found ${archives.length}.`);
  return archive;
}

function runChecked(
  executable: string,
  args: string[],
  { cwd = publicRoot, env = process.env }: RunOptions = {},
): void {
  const result = spawnSync(executable, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${executable} exited with ${result.status ?? result.signal}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
