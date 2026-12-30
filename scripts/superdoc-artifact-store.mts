import { createHash, randomUUID, type BinaryLike } from 'node:crypto';
import { createReadStream, type Stats } from 'node:fs';
import { cp, link, lstat, mkdir, open, readFile, readdir, rename, rm, type FileHandle } from 'node:fs/promises';
import { hostname } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isRecord } from './lib/object-guards.mts';

export const ARTIFACT_TREE_SCHEMA = 'superdoc-artifact-tree.v1';
export const ARTIFACT_CONTENT_SET_SCHEMA = 'superdoc-artifact-content-set.v1';
export const ARTIFACT_ENVELOPE_SCHEMA = 'superdoc-artifact-envelope.v1';
export const ARTIFACT_POINTER_SCHEMA = 'superdoc-artifact-pointer.v1';
export const ARTIFACT_PROMOTION_JOURNAL_SCHEMA = 'superdoc-artifact-promotion-journal.v1';
export const ARTIFACT_RETENTION_SCHEMA = 'superdoc-artifact-retention.v1';

const DIGEST_RE = /^[0-9a-f]{64}$/u;
const SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

export interface ArtifactTreeFile {
  path: string;
  sha256: string;
  sizeBytes: number;
}

export interface ArtifactTreeSeal {
  schema: string;
  directories: string[];
  files: ArtifactTreeFile[];
  digest: string;
  fileCount: number;
  sizeBytes: number;
}

export interface ArtifactComponent {
  id: string;
  objectDigest: string;
}

export interface ArtifactEnvelopeComponent extends ArtifactComponent {
  objectPath: string;
}

export interface ArtifactEnvelope {
  schema: string;
  contentSetDigest: string;
  components: ArtifactEnvelopeComponent[];
  digest: string;
}

export interface ArtifactPointer {
  schema: string;
  generation: number;
  contentSetDigest: string;
  envelopeDigest: string;
  envelopePath: string;
  previousPointerDigest: string | null;
  digest: string;
}

export interface ArtifactPointerWithEnvelope extends ArtifactPointer {
  envelope: ArtifactEnvelope;
}

interface ArtifactRetention {
  schema: string;
  retiredPointerDigests: string[];
}

export interface CompatibilityViewInput {
  id: string;
  componentId: string;
  destination: string;
}

interface CompatibilityView {
  id: string;
  componentId: string;
  objectDigest: string;
  destination: string;
  stagedPath: string;
  backupPath: string;
}

export interface PreparedCompatibilityView extends CompatibilityView {
  hadDestination: boolean;
  previousViewDigest: string | null;
  state: 'prepared' | 'backed-up' | 'switched';
}

interface PromotionJournalBody {
  schema: string;
  transactionId: string;
  state: string;
  previousPointer: ArtifactPointer | null;
  nextPointer: ArtifactPointer;
  views: PreparedCompatibilityView[];
}

interface PromotionJournal extends PromotionJournalBody {
  digest: string;
}

interface ReclaimClaim {
  schema: string;
  token: string;
  pid: number;
  hostname: string;
  acquiredAt: string;
  lockIdentity: string;
}

interface LockObservation {
  identity: string;
  mtimeMs: number;
  owner: unknown;
}

interface RunReference {
  runId: string;
  root: string;
}

export interface VerifiedArtifactObject {
  digest: string;
  root: string;
  relativePath: string;
  seal: ArtifactTreeSeal;
}

export interface RetentionReport {
  currentGeneration: number | null;
  generations: number;
  retainedGenerations: number;
  retiredGenerations: number;
  pinnedGenerations: number;
  activeRuns: string[];
  staleRuns: string[];
  objectBytes: number;
  reclaimableBytes: number;
  reclaimableObjects: number;
  staleIncomingObjects: number;
  applied: boolean;
}

interface ObjectStepDetail {
  digest: string;
  incoming: string;
  destination: string;
}

export type ArtifactCheckpointArgs =
  | ['run:created', { runId: string; producer: string; runRoot: string; stagingRoot: string }]
  | ['object:after-copy' | 'object:after-verify' | 'object:before-rename', ObjectStepDetail]
  | ['object:after-install', { digest: string; destination: string }]
  | [
      'compatibility:after-copy' | 'compatibility:after-backup' | 'compatibility:after-switch',
      { view: PreparedCompatibilityView },
    ]
  | ['recovery:completed-forward' | 'recovery:rolled-back' | 'promotion:after-journal', { transactionId: string }]
  | ['retention:after-record', RetentionReport]
  | ['retention:after-object', { digest: string; bytes: number }]
  | ['promotion:lock-acquired', { expectedPointerDigest: string | null }]
  | ['promotion:after-envelope', { envelope: ArtifactEnvelope }]
  | ['promotion:before-pointer' | 'promotion:after-pointer', { nextPointer: ArtifactPointer }]
  | ['promotion:complete', { pointer: ArtifactPointerWithEnvelope | null }];

export type ArtifactLockCheckpointArgs =
  | ['lock:stale-observed', { identity: string; owner: unknown }]
  | ['lock:reclaim-claimed', { identity: string; claimPath: string; token: string }]
  | ['lock:stale-quarantined', { identity: string; quarantinePath: string }];

export type ArtifactCheckpoint = (...args: ArtifactCheckpointArgs) => unknown;
export type ArtifactLockCheckpoint = (...args: ArtifactLockCheckpointArgs) => unknown;

export interface ArtifactStoreOptions {
  root: string;
  checkpoint?: ArtifactCheckpoint;
  lockPollMs?: number;
  lockTimeoutMs?: number;
  orphanedLockMs?: number;
  lockCheckpoint?: ArtifactLockCheckpoint;
}

export interface CreateRunOptions {
  runId?: string;
  producer?: string;
  metadata?: unknown;
  checkpoint?: ArtifactCheckpoint;
}

export interface InstallObjectOptions {
  sourceRoot: string;
  seal?: unknown;
  checkpoint?: ArtifactCheckpoint;
}

export interface ReadPointerOptions {
  verifyObjects?: boolean;
}

export interface PruneOptions {
  apply?: boolean;
  keepRecent?: number;
  minAgeMs?: number;
  checkpoint?: ArtifactCheckpoint;
}

export interface PromoteOptions {
  components?: readonly ArtifactComponent[];
  compatibilityViews?: readonly CompatibilityViewInput[];
  expectedPointerDigest?: string | null;
  checkpoint?: ArtifactCheckpoint;
  recoverOnError?: boolean;
}

type RecoveryResult =
  | { recovered: false; disposition: 'none' }
  | {
      recovered: true;
      disposition: 'completed-forward' | 'rolled-back';
      pointer: ArtifactPointerWithEnvelope | null;
    };

export class ArtifactStoreError extends Error {
  declare code: string;

  constructor(message: string, code: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ArtifactStoreError';
    this.code = code;
  }
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function fieldOf(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function memberOf(value: unknown, key: string): unknown {
  if (value === null || value === undefined) {
    throw new TypeError(`Cannot read properties of ${value} (reading '${key}')`);
  }
  return fieldOf(value, key);
}

function errorCode(error: unknown): string | undefined {
  const code = fieldOf(error, 'code');
  return typeof code === 'string' ? code : undefined;
}

function hasErrorCode(error: unknown, codes: readonly string[]): boolean {
  const code = errorCode(error);
  return code !== undefined && codes.includes(code);
}

function compareUtf8(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

export function canonicalArtifactJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new ArtifactStoreError('Canonical JSON rejects non-finite numbers.', 'json-value');
    return JSON.stringify(value);
  }
  if (isUnknownArray(value)) return `[${value.map((item) => canonicalArtifactJson(item)).join(',')}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).sort(compareUtf8);
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalArtifactJson(value[key])}`).join(',')}}`;
  }
  throw new ArtifactStoreError(`Canonical JSON cannot encode ${typeof value}.`, 'json-value');
}

export function artifactSha256(value: BinaryLike): string {
  return createHash('sha256').update(value).digest('hex');
}

export function artifactCanonicalSha256(value: unknown): string {
  return artifactSha256(canonicalArtifactJson(value));
}

function assertDigest(value: unknown, label: string): string {
  if (typeof value !== 'string' || !DIGEST_RE.test(value)) {
    throw new ArtifactStoreError(`${label} must be a lowercase SHA-256 digest.`, 'invalid-digest');
  }
  return value;
}

function assertSegment(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SEGMENT_RE.test(value)) {
    throw new ArtifactStoreError(`${label} must be one portable path segment.`, 'invalid-segment');
  }
  return value;
}

function assertPortableRelativePath(value: unknown, label: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    path.posix.normalize(value) !== value ||
    value === '.' ||
    value === '..' ||
    value.startsWith('../')
  ) {
    throw new ArtifactStoreError(`${label} must be a normalized portable relative path.`, 'invalid-path');
  }
  return value;
}

function withSelfDigest<T extends object>(body: T): T & { digest: string } {
  return { ...body, digest: artifactCanonicalSha256(body) };
}

function assertSelfDigest(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new ArtifactStoreError(`${label} must be an object.`, 'contract-shape');
  }
  const { digest, ...body } = value;
  assertDigest(digest, `${label}.digest`);
  if (digest !== artifactCanonicalSha256(body)) {
    throw new ArtifactStoreError(`${label} failed its self-digest check.`, 'contract-digest');
  }
  return value;
}

async function pathState(filePath: string): Promise<Stats | null> {
  return lstat(filePath).catch((error: unknown) => {
    if (errorCode(error) === 'ENOENT') return null;
    throw error;
  });
}

async function assertDirectory(directory: string, label: string): Promise<void> {
  const state = await pathState(directory);
  if (!state) throw new ArtifactStoreError(`${label} does not exist: ${directory}`, 'missing-directory');
  if (state.isSymbolicLink())
    throw new ArtifactStoreError(`${label} must not be a symlink: ${directory}`, 'tree-symlink');
  if (!state.isDirectory()) throw new ArtifactStoreError(`${label} must be a directory: ${directory}`, 'not-directory');
}

async function ensureDirectory(directory: string, label: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  await assertDirectory(directory, label);
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex');
}

function treeDigestBody(tree: { directories: unknown; files: unknown }) {
  return {
    schema: ARTIFACT_TREE_SCHEMA,
    directories: tree.directories,
    files: tree.files,
  };
}

function assertTreeSeal(tree: unknown, label: string): asserts tree is ArtifactTreeSeal {
  if (!isRecord(tree)) {
    throw new ArtifactStoreError(`${label} must be an object.`, 'tree-seal-shape');
  }
  if (tree.schema !== ARTIFACT_TREE_SCHEMA) {
    throw new ArtifactStoreError(`${label} has unsupported schema ${tree.schema}.`, 'tree-seal-schema');
  }
  const directoryList = tree.directories;
  const fileList = tree.files;
  if (!isUnknownArray(directoryList) || !isUnknownArray(fileList)) {
    throw new ArtifactStoreError(`${label} must contain directories and files arrays.`, 'tree-seal-shape');
  }
  const directories = new Set<string>();
  for (const [index, relative] of directoryList.entries()) {
    const directory = assertPortableRelativePath(relative, `${label}.directories[${index}]`);
    if (directories.has(directory))
      throw new ArtifactStoreError(`${label} repeats directory ${directory}.`, 'tree-seal-shape');
    directories.add(directory);
  }
  const files = new Set<string>();
  const keyedFiles: { entry: Record<string, unknown>; path: string }[] = [];
  let sizeBytes = 0;
  for (const [index, entry] of fileList.entries()) {
    if (!isRecord(entry)) {
      throw new ArtifactStoreError(`${label}.files[${index}] must be an object.`, 'tree-seal-shape');
    }
    const entryPath = assertPortableRelativePath(entry.path, `${label}.files[${index}].path`);
    assertDigest(entry.sha256, `${label}.files[${index}].sha256`);
    const entrySize = entry.sizeBytes;
    if (typeof entrySize !== 'number' || !Number.isSafeInteger(entrySize) || entrySize < 0) {
      throw new ArtifactStoreError(
        `${label}.files[${index}].sizeBytes must be a non-negative integer.`,
        'tree-seal-shape',
      );
    }
    if (files.has(entryPath)) throw new ArtifactStoreError(`${label} repeats file ${entryPath}.`, 'tree-seal-shape');
    files.add(entryPath);
    keyedFiles.push({ entry, path: entryPath });
    sizeBytes += entrySize;
  }
  const sortedDirectories = [...directories].sort(compareUtf8);
  const sortedFiles = [...keyedFiles]
    .sort((left, right) => compareUtf8(left.path, right.path))
    .map(({ entry }) => entry);
  if (canonicalArtifactJson(sortedDirectories) !== canonicalArtifactJson(directoryList)) {
    throw new ArtifactStoreError(`${label} directories are not in canonical order.`, 'tree-seal-order');
  }
  if (canonicalArtifactJson(sortedFiles) !== canonicalArtifactJson(fileList)) {
    throw new ArtifactStoreError(`${label} files are not in canonical order.`, 'tree-seal-order');
  }
  assertDigest(tree.digest, `${label}.digest`);
  if (tree.digest !== artifactCanonicalSha256(treeDigestBody({ directories: directoryList, files: fileList }))) {
    throw new ArtifactStoreError(`${label} digest does not match its exact tree.`, 'tree-seal-digest');
  }
  if (tree.fileCount !== fileList.length || tree.sizeBytes !== sizeBytes) {
    throw new ArtifactStoreError(`${label} summary does not match its files.`, 'tree-seal-summary');
  }
}

function validateTreeSeal(tree: unknown, label = 'artifact tree seal'): ArtifactTreeSeal {
  assertTreeSeal(tree, label);
  return tree;
}

export async function sealArtifactTree(root: string): Promise<ArtifactTreeSeal> {
  const absoluteRoot = path.resolve(root);
  await assertDirectory(absoluteRoot, 'artifact tree root');
  const directories: string[] = [];
  const files: ArtifactTreeFile[] = [];

  async function walk(directory: string, relativeParent = ''): Promise<void> {
    const entries = (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
      compareUtf8(left.name, right.name),
    );
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      const relative = relativeParent ? path.posix.join(relativeParent, entry.name) : entry.name;
      const current = await lstat(absolute);
      if (current.isSymbolicLink()) {
        throw new ArtifactStoreError(`Artifact trees must not contain symlinks: ${absolute}`, 'tree-symlink');
      }
      if (current.isDirectory()) {
        directories.push(relative);
        await walk(absolute, relative);
      } else if (current.isFile()) {
        files.push({ path: relative, sha256: await sha256File(absolute), sizeBytes: current.size });
      } else {
        throw new ArtifactStoreError(
          `Artifact trees contain only regular files and directories: ${absolute}`,
          'tree-entry',
        );
      }
    }
  }

  await walk(absoluteRoot);
  directories.sort(compareUtf8);
  files.sort((left, right) => compareUtf8(left.path, right.path));
  const body = { schema: ARTIFACT_TREE_SCHEMA, directories, files };
  return validateTreeSeal(
    {
      ...body,
      digest: artifactCanonicalSha256(body),
      fileCount: files.length,
      sizeBytes: files.reduce((total, file) => total + file.sizeBytes, 0),
    },
    'generated artifact tree seal',
  );
}

export async function verifyArtifactTree(root: string, expectedSeal: unknown): Promise<ArtifactTreeSeal> {
  const expected = validateTreeSeal(expectedSeal);
  const actual = await sealArtifactTree(root);
  if (
    actual.digest !== expected.digest ||
    canonicalArtifactJson(treeDigestBody(actual)) !== canonicalArtifactJson(treeDigestBody(expected))
  ) {
    throw new ArtifactStoreError(
      `Artifact tree ${path.resolve(root)} does not match seal ${expected.digest}; found ${actual.digest}.`,
      'tree-mismatch',
    );
  }
  return actual;
}

function normalizeComponents(components: unknown): ArtifactComponent[] {
  if (!isUnknownArray(components) || components.length === 0) {
    throw new ArtifactStoreError('A content set requires at least one component.', 'component-set');
  }
  const ids = new Set<string>();
  const normalized = components.map((component, index) => {
    if (!isRecord(component)) {
      throw new ArtifactStoreError(`components[${index}] must be an object.`, 'component-set');
    }
    const id = assertSegment(component.id, `components[${index}].id`);
    const objectDigest = assertDigest(component.objectDigest, `components[${index}].objectDigest`);
    if (ids.has(id)) throw new ArtifactStoreError(`Component id ${id} appears more than once.`, 'component-set');
    ids.add(id);
    return { id, objectDigest };
  });
  return normalized.sort((left, right) => compareUtf8(left.id, right.id));
}

export function computeArtifactContentSetDigest(components: unknown): string {
  return artifactCanonicalSha256({ schema: ARTIFACT_CONTENT_SET_SCHEMA, components: normalizeComponents(components) });
}

async function syncDirectory(directory: string): Promise<void> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(directory, 'r');
    await handle.sync();
  } catch (error) {
    if (!hasErrorCode(error, ['EINVAL', 'ENOTSUP', 'EPERM', 'EISDIR'])) throw error;
  } finally {
    await handle?.close();
  }
}

async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const parent = path.dirname(filePath);
  await ensureDirectory(parent, 'atomic JSON parent');
  const temporary = path.join(parent, `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  let handle: FileHandle | null | undefined;
  try {
    handle = await open(temporary, 'wx');
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(temporary, filePath);
    await syncDirectory(parent);
  } finally {
    await handle?.close();
    await rm(temporary, { force: true });
  }
}

async function readRegularJson(filePath: string, label: string): Promise<unknown> {
  const state = await pathState(filePath);
  if (!state) return null;
  if (state.isSymbolicLink() || !state.isFile()) {
    throw new ArtifactStoreError(`${label} must be a regular file: ${filePath}`, 'contract-file');
  }
  try {
    const parsed: unknown = JSON.parse(await readFile(filePath, 'utf8'));
    return parsed;
  } catch (error) {
    throw new ArtifactStoreError(`${label} is not valid JSON: ${filePath}`, 'contract-json', { cause: error });
  }
}

function isPathWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function pointerDigest(pointer: { digest: string } | null | undefined): string | null {
  return pointer?.digest ?? null;
}

function withoutEnvelope(pointer: ArtifactPointer & { envelope?: ArtifactEnvelope }): ArtifactPointer {
  const { envelope: _envelope, ...contract } = pointer;
  return contract;
}

async function invokeCheckpoint<Args extends unknown[]>(
  checkpoint: ((...args: Args) => unknown) | undefined,
  ...args: NoInfer<Args>
): Promise<void> {
  if (checkpoint) await checkpoint(...args);
}

export function createSuperDocArtifactStore(options: ArtifactStoreOptions) {
  if (!options?.root) throw new ArtifactStoreError('Artifact store root is required.', 'store-root');
  const root = path.resolve(options.root);
  const paths = Object.freeze({
    root,
    runs: path.join(root, 'runs'),
    objects: path.join(root, 'objects'),
    envelopes: path.join(root, 'envelopes'),
    pointers: path.join(root, 'pointers'),
    pointerVersions: path.join(root, 'pointers', 'versions'),
    pointer: path.join(root, 'pointers', 'current.json'),
    journal: path.join(root, 'promotion-journal.json'),
    lock: path.join(root, 'promotion.lock'),
    retention: path.join(root, 'retention.json'),
    pins: path.join(root, 'pins'),
  });
  const defaultCheckpoint = options.checkpoint;
  const lockPollMs = options.lockPollMs ?? 20;
  const lockTimeoutMs = options.lockTimeoutMs ?? 120_000;
  const orphanedLockMs = options.orphanedLockMs ?? 30_000;
  const lockCheckpoint = options.lockCheckpoint;

  async function ensureLayout(): Promise<void> {
    await ensureDirectory(paths.root, 'artifact store root');
    await Promise.all([
      ensureDirectory(paths.runs, 'artifact run root'),
      ensureDirectory(paths.objects, 'artifact object root'),
      ensureDirectory(paths.envelopes, 'artifact envelope root'),
      ensureDirectory(paths.pointers, 'artifact pointer root'),
      ensureDirectory(paths.pointerVersions, 'artifact pointer version root'),
      ensureDirectory(paths.pins, 'artifact pin root'),
    ]);
  }

  async function createRun({ runId = randomUUID(), producer, metadata = null, checkpoint }: CreateRunOptions = {}) {
    await ensureLayout();
    assertSegment(runId, 'runId');
    const producerName = assertSegment(producer, 'producer');
    const runRoot = path.join(paths.runs, runId);
    const stagingRoot = path.join(runRoot, 'staging', producerName);
    await withPromotionLock(async () => {
      try {
        await mkdir(runRoot);
      } catch (error) {
        if (errorCode(error) === 'EEXIST') {
          throw new ArtifactStoreError(`Artifact run ${runId} already exists.`, 'run-exists');
        }
        throw error;
      }
      try {
        await mkdir(stagingRoot, { recursive: true });
        await writeJsonAtomic(path.join(runRoot, 'run.json'), {
          schema: 'superdoc-artifact-run.v1',
          runId,
          producer: producerName,
          createdAt: new Date().toISOString(),
          pid: process.pid,
          hostname: hostname(),
          metadata,
        });
      } catch (error) {
        await rm(runRoot, { recursive: true, force: true });
        throw error;
      }
    });
    await invokeCheckpoint(checkpoint ?? defaultCheckpoint, 'run:created', {
      runId,
      producer: producerName,
      runRoot,
      stagingRoot,
    });
    return Object.freeze({ runId, producer: producerName, root: runRoot, stagingRoot });
  }

  async function discardRun(run: RunReference): Promise<void> {
    if (!run?.runId) throw new ArtifactStoreError('A created run is required.', 'run-reference');
    assertSegment(run.runId, 'run.runId');
    const expected = path.join(paths.runs, run.runId);
    if (path.resolve(run.root) !== expected)
      throw new ArtifactStoreError('Run root is outside this artifact store.', 'run-reference');
    await rm(expected, { recursive: true, force: true });
  }

  async function verifyObject(objectDigest: unknown): Promise<VerifiedArtifactObject> {
    const digest = assertDigest(objectDigest, 'objectDigest');
    const objectRoot = path.join(paths.objects, digest);
    const seal = await sealArtifactTree(objectRoot);
    if (seal.digest !== digest) {
      throw new ArtifactStoreError(`Immutable object ${digest} has tree digest ${seal.digest}.`, 'object-corrupt');
    }
    return { digest, root: objectRoot, relativePath: path.posix.join('objects', digest), seal };
  }

  async function installObject({ sourceRoot, seal, checkpoint }: InstallObjectOptions) {
    await ensureLayout();
    const selectedCheckpoint = checkpoint ?? defaultCheckpoint;
    const expected = seal ? validateTreeSeal(seal) : await sealArtifactTree(sourceRoot);
    if (seal) await verifyArtifactTree(sourceRoot, expected);
    const destination = path.join(paths.objects, expected.digest);
    if (await pathState(destination)) {
      const existing = await verifyObject(expected.digest);
      return { ...existing, reused: true };
    }

    const incoming = path.join(paths.objects, `.incoming-${expected.digest}-${process.pid}-${randomUUID()}`);
    let installed = false;
    try {
      await cp(path.resolve(sourceRoot), incoming, {
        recursive: true,
        force: false,
        errorOnExist: true,
        dereference: false,
      });
      await invokeCheckpoint(selectedCheckpoint, 'object:after-copy', {
        digest: expected.digest,
        incoming,
        destination,
      });
      await verifyArtifactTree(incoming, expected);
      await invokeCheckpoint(selectedCheckpoint, 'object:after-verify', {
        digest: expected.digest,
        incoming,
        destination,
      });
      await invokeCheckpoint(selectedCheckpoint, 'object:before-rename', {
        digest: expected.digest,
        incoming,
        destination,
      });
      try {
        await rename(incoming, destination);
        installed = true;
        await syncDirectory(paths.objects);
      } catch (error) {
        if (!hasErrorCode(error, ['EEXIST', 'ENOTEMPTY', 'EPERM']) || !(await pathState(destination))) throw error;
      }
      let object: VerifiedArtifactObject;
      try {
        object = await verifyObject(expected.digest);
      } catch (error) {
        if (installed) {
          await rm(destination, { recursive: true, force: true });
          await syncDirectory(paths.objects);
        }
        throw error;
      }
      await invokeCheckpoint(selectedCheckpoint, 'object:after-install', { digest: expected.digest, destination });
      return { ...object, reused: !installed };
    } finally {
      await rm(incoming, { recursive: true, force: true });
    }
  }

  function createEnvelope(components: ArtifactComponent[]): ArtifactEnvelope {
    const normalized = normalizeComponents(components).map((component) => ({
      ...component,
      objectPath: path.posix.join('objects', component.objectDigest),
    }));
    const contentSetDigest = computeArtifactContentSetDigest(normalized);
    return withSelfDigest({ schema: ARTIFACT_ENVELOPE_SCHEMA, contentSetDigest, components: normalized });
  }

  function assertEnvelope(envelope: unknown): asserts envelope is ArtifactEnvelope {
    const record = assertSelfDigest(envelope, 'artifact envelope');
    if (record.schema !== ARTIFACT_ENVELOPE_SCHEMA) {
      throw new ArtifactStoreError(`Unsupported artifact envelope schema ${record.schema}.`, 'envelope-schema');
    }
    const normalized = normalizeComponents(record.components);
    if (computeArtifactContentSetDigest(normalized) !== record.contentSetDigest) {
      throw new ArtifactStoreError('Artifact envelope content-set digest is invalid.', 'envelope-content-set');
    }
    const listed = isUnknownArray(record.components) ? record.components : [];
    for (const [index, component] of listed.entries()) {
      const expectedPath = path.posix.join('objects', normalized[index].objectDigest);
      if (fieldOf(component, 'id') !== normalized[index].id || fieldOf(component, 'objectPath') !== expectedPath) {
        throw new ArtifactStoreError(
          'Artifact envelope component ordering or object path is invalid.',
          'envelope-component',
        );
      }
    }
  }

  function validateEnvelope(envelope: unknown): ArtifactEnvelope {
    assertEnvelope(envelope);
    return envelope;
  }

  async function writeEnvelope(envelope: ArtifactEnvelope): Promise<string> {
    validateEnvelope(envelope);
    const outputPath = path.join(paths.envelopes, `${envelope.contentSetDigest}.json`);
    const existing = await readRegularJson(outputPath, 'artifact envelope');
    if (existing) {
      validateEnvelope(existing);
      if (canonicalArtifactJson(existing) !== canonicalArtifactJson(envelope)) {
        throw new ArtifactStoreError(
          `Immutable envelope ${envelope.contentSetDigest} already has different bytes.`,
          'envelope-conflict',
        );
      }
      return outputPath;
    }
    await writeJsonAtomic(outputPath, envelope);
    return outputPath;
  }

  function assertPointer(pointer: unknown): asserts pointer is ArtifactPointer {
    const record = assertSelfDigest(pointer, 'artifact pointer');
    if (record.schema !== ARTIFACT_POINTER_SCHEMA) {
      throw new ArtifactStoreError(`Unsupported artifact pointer schema ${record.schema}.`, 'pointer-schema');
    }
    const generation = record.generation;
    if (typeof generation !== 'number' || !Number.isSafeInteger(generation) || generation < 1) {
      throw new ArtifactStoreError('Artifact pointer generation must be a positive integer.', 'pointer-generation');
    }
    const contentSetDigest = assertDigest(record.contentSetDigest, 'artifact pointer contentSetDigest');
    assertDigest(record.envelopeDigest, 'artifact pointer envelopeDigest');
    if (record.previousPointerDigest !== null)
      assertDigest(record.previousPointerDigest, 'artifact pointer previousPointerDigest');
    const expectedEnvelopePath = path.posix.join('envelopes', `${contentSetDigest}.json`);
    if (record.envelopePath !== expectedEnvelopePath) {
      throw new ArtifactStoreError('Artifact pointer envelope path is not content-addressed.', 'pointer-envelope');
    }
  }

  function validatePointer(pointer: unknown): ArtifactPointer {
    assertPointer(pointer);
    return pointer;
  }

  function pointerContract(pointer: ArtifactPointer & { envelope?: ArtifactEnvelope }): ArtifactPointer {
    return validatePointer(withoutEnvelope(pointer));
  }

  async function writePointerVersion(pointer: ArtifactPointer & { envelope?: ArtifactEnvelope }): Promise<string> {
    const contract = pointerContract(pointer);
    const outputPath = path.join(paths.pointerVersions, `${contract.digest}.json`);
    const existing = await readRegularJson(outputPath, 'artifact pointer version');
    if (existing) {
      validatePointer(existing);
      if (canonicalArtifactJson(existing) !== canonicalArtifactJson(contract)) {
        throw new ArtifactStoreError(
          `Immutable pointer version ${contract.digest} has different bytes.`,
          'pointer-conflict',
        );
      }
      return outputPath;
    }
    await writeJsonAtomic(outputPath, contract);
    return outputPath;
  }

  async function readEnvelopeForPointer(
    pointer: ArtifactPointer,
    { verifyObjects = true }: ReadPointerOptions = {},
  ): Promise<ArtifactEnvelope> {
    const envelopePath = path.join(root, ...pointer.envelopePath.split('/'));
    const envelope = validateEnvelope(await readRegularJson(envelopePath, 'artifact envelope'));
    if (envelope.digest !== pointer.envelopeDigest || envelope.contentSetDigest !== pointer.contentSetDigest) {
      throw new ArtifactStoreError('Artifact pointer does not match its envelope.', 'pointer-envelope');
    }
    if (verifyObjects) {
      for (const component of envelope.components) await verifyObject(component.objectDigest);
    }
    return envelope;
  }

  async function readCurrentPointer({
    verifyObjects = true,
  }: ReadPointerOptions = {}): Promise<ArtifactPointerWithEnvelope | null> {
    await ensureLayout();
    const value = await readRegularJson(paths.pointer, 'artifact pointer');
    if (!value) return null;
    const pointer = validatePointer(value);
    const envelope = await readEnvelopeForPointer(pointer, { verifyObjects });
    return { ...pointer, envelope };
  }

  async function readPointerVersion(
    pointerVersionDigest: unknown,
    { verifyObjects = true }: ReadPointerOptions = {},
  ): Promise<ArtifactPointerWithEnvelope | null> {
    await ensureLayout();
    const digest = assertDigest(pointerVersionDigest, 'pointerVersionDigest');
    const value = await readRegularJson(path.join(paths.pointerVersions, `${digest}.json`), 'artifact pointer version');
    if (!value) return null;
    const pointer = validatePointer(value);
    if (pointer.digest !== digest) {
      throw new ArtifactStoreError(`Pointer version path ${digest} contains ${pointer.digest}.`, 'pointer-version');
    }
    if (verifyObjects && (await readRetention()).retiredPointerDigests.includes(digest)) {
      throw new ArtifactStoreError(
        `Artifact generation ${pointer.generation} was retired by retention.`,
        'history-pruned',
      );
    }
    const envelope = await readEnvelopeForPointer(pointer, { verifyObjects });
    return { ...pointer, envelope };
  }

  function assertRetention(value: unknown): asserts value is ArtifactRetention {
    const record = assertSelfDigest(value, 'artifact retention record');
    const retired = record.retiredPointerDigests;
    if (record.schema !== ARTIFACT_RETENTION_SCHEMA || !isUnknownArray(retired)) {
      throw new ArtifactStoreError('Artifact retention record has an unsupported shape.', 'retention-shape');
    }
    const digests = retired.map((digest) => assertDigest(digest, 'retired pointer digest'));
    if (
      new Set(digests).size !== digests.length ||
      canonicalArtifactJson([...digests].sort(compareUtf8)) !== canonicalArtifactJson(digests)
    ) {
      throw new ArtifactStoreError('Artifact retention digests must be sorted and unique.', 'retention-shape');
    }
  }

  async function readRetention(): Promise<ArtifactRetention> {
    const value = await readRegularJson(paths.retention, 'artifact retention record');
    if (!value) return { schema: ARTIFACT_RETENTION_SCHEMA, retiredPointerDigests: [] };
    assertRetention(value);
    return value;
  }

  function lockOwnerAlive(owner: unknown): boolean {
    if (!isRecord(owner) || owner.hostname !== hostname()) return true;
    const pid = owner.pid;
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid)) return true;
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return errorCode(error) !== 'ESRCH';
    }
  }

  function lockObservationIdentity(state: Stats, owner: unknown): string {
    return artifactCanonicalSha256({
      device: String(state.dev),
      inode: String(state.ino),
      ownerDigest: owner ? artifactCanonicalSha256(owner) : null,
    });
  }

  async function observePromotionLock(): Promise<LockObservation | null> {
    const state = await pathState(paths.lock);
    if (!state) return null;
    if (state.isSymbolicLink() || !state.isDirectory()) {
      throw new ArtifactStoreError(`Promotion lock must be a directory: ${paths.lock}`, 'promotion-lock-shape');
    }
    const owner = await readRegularJson(path.join(paths.lock, 'owner.json'), 'promotion lock owner');
    return {
      identity: lockObservationIdentity(state, owner),
      mtimeMs: state.mtimeMs,
      owner,
    };
  }

  function assertReclaimClaim(claim: unknown, expectedLockIdentity: string): asserts claim is ReclaimClaim {
    if (
      !isRecord(claim) ||
      claim.schema !== 'superdoc-artifact-promotion-lock-reclaim.v1' ||
      claim.lockIdentity !== expectedLockIdentity ||
      typeof claim.token !== 'string' ||
      !SEGMENT_RE.test(claim.token) ||
      typeof claim.pid !== 'number' ||
      !Number.isSafeInteger(claim.pid) ||
      typeof claim.hostname !== 'string' ||
      typeof claim.acquiredAt !== 'string'
    ) {
      throw new ArtifactStoreError('Promotion lock reclaim claim is invalid.', 'promotion-lock-reclaim');
    }
  }

  function validateReclaimClaim(claim: unknown, expectedLockIdentity: string): ReclaimClaim {
    assertReclaimClaim(claim, expectedLockIdentity);
    return claim;
  }

  async function retireAbandonedReclaimClaim(
    claimPath: string,
    claim: ReclaimClaim,
    lockIdentity: string,
  ): Promise<boolean> {
    if (lockOwnerAlive(claim)) return false;
    const retiredPath = path.join(paths.lock, `.reclaim-abandoned-${lockIdentity}-${artifactSha256(claim.token)}.json`);
    try {
      await link(claimPath, retiredPath);
    } catch (error) {
      if (hasErrorCode(error, ['ENOENT', 'EEXIST'])) return false;
      throw error;
    }
    const [claimState, retiredState] = await Promise.all([pathState(claimPath), pathState(retiredPath)]);
    if (claimState && retiredState && claimState.dev === retiredState.dev && claimState.ino === retiredState.ino) {
      await rm(claimPath, { force: true });
    }
    return true;
  }

  async function claimAbandonedPromotionLock(
    observation: LockObservation,
  ): Promise<{ claim: ReclaimClaim; claimPath: string } | null> {
    const claimPath = path.join(paths.lock, `.reclaim-${observation.identity}.json`);
    for (;;) {
      const token = randomUUID();
      const candidatePath = path.join(paths.root, `.promotion-lock-reclaim-${token}.json`);
      const claim: ReclaimClaim = {
        schema: 'superdoc-artifact-promotion-lock-reclaim.v1',
        token,
        pid: process.pid,
        hostname: hostname(),
        acquiredAt: new Date().toISOString(),
        lockIdentity: observation.identity,
      };
      try {
        await writeJsonAtomic(candidatePath, claim);
        try {
          await link(candidatePath, claimPath);
          await syncDirectory(paths.lock);
          return { claim, claimPath };
        } catch (error) {
          const code = errorCode(error);
          if (code === 'ENOENT') return null;
          if (code !== 'EEXIST') throw error;
        }

        const existing = validateReclaimClaim(
          await readRegularJson(claimPath, 'promotion lock reclaim claim'),
          observation.identity,
        );
        if (!(await retireAbandonedReclaimClaim(claimPath, existing, observation.identity))) return null;
      } finally {
        await rm(candidatePath, { force: true });
      }
    }
  }

  async function clearAbandonedLocalLock(): Promise<boolean> {
    const observed = await observePromotionLock();
    if (!observed) return false;
    const abandoned = observed.owner
      ? !lockOwnerAlive(observed.owner)
      : Date.now() - observed.mtimeMs >= orphanedLockMs;
    if (!abandoned) return false;

    await invokeCheckpoint(lockCheckpoint, 'lock:stale-observed', {
      identity: observed.identity,
      owner: observed.owner,
    });
    const reclaim = await claimAbandonedPromotionLock(observed);
    if (!reclaim) return false;
    await invokeCheckpoint(lockCheckpoint, 'lock:reclaim-claimed', {
      identity: observed.identity,
      claimPath: reclaim.claimPath,
      token: reclaim.claim.token,
    });

    const current = await observePromotionLock();
    if (!current || current.identity !== observed.identity) return false;
    const quarantinePath = path.join(paths.root, `.promotion-lock-abandoned-${observed.identity}`);
    try {
      await rename(paths.lock, quarantinePath);
      await syncDirectory(paths.root);
    } catch (error) {
      if (hasErrorCode(error, ['ENOENT', 'EEXIST', 'ENOTEMPTY'])) return false;
      throw error;
    }
    await invokeCheckpoint(lockCheckpoint, 'lock:stale-quarantined', {
      identity: observed.identity,
      quarantinePath,
    });
    return true;
  }

  async function acquirePromotionLock(): Promise<() => Promise<void>> {
    await ensureLayout();
    const token = randomUUID();
    const started = Date.now();
    for (;;) {
      let lockCreated = false;
      try {
        await mkdir(paths.lock);
        lockCreated = true;
        await writeJsonAtomic(path.join(paths.lock, 'owner.json'), {
          schema: 'superdoc-artifact-promotion-lock.v1',
          token,
          pid: process.pid,
          hostname: hostname(),
          acquiredAt: new Date().toISOString(),
        });
        return async () => {
          const owner = await readRegularJson(path.join(paths.lock, 'owner.json'), 'promotion lock owner');
          if (fieldOf(owner, 'token') !== token) {
            throw new ArtifactStoreError('Promotion lock ownership changed before release.', 'promotion-lock-owner');
          }
          await rm(paths.lock, { recursive: true, force: true });
        };
      } catch (error) {
        if (lockCreated) {
          await rm(paths.lock, { recursive: true, force: true });
          throw error;
        }
        if (errorCode(error) !== 'EEXIST') throw error;
        if (await clearAbandonedLocalLock()) continue;
        if (Date.now() - started >= lockTimeoutMs) {
          throw new ArtifactStoreError(
            `Timed out waiting for artifact promotion lock ${paths.lock}.`,
            'promotion-lock-timeout',
          );
        }
        await delay(lockPollMs);
      }
    }
  }

  function compatibilitySiblingPaths(destination: string, transactionId: string) {
    const parent = path.dirname(destination);
    const basename = path.basename(destination);
    return {
      stagedPath: path.join(parent, `.${basename}.superdoc-next-${transactionId}`),
      backupPath: path.join(parent, `.${basename}.superdoc-previous-${transactionId}`),
    };
  }

  function normalizeCompatibilityViews(
    views: unknown,
    components: ArtifactComponent[],
    transactionId: string,
  ): CompatibilityView[] {
    if (!isUnknownArray(views))
      throw new ArtifactStoreError('compatibilityViews must be an array.', 'compatibility-view');
    const componentMap = new Map(components.map((component) => [component.id, component.objectDigest]));
    const ids = new Set<string>();
    const destinations: string[] = [];
    const normalized = views.map((view, index) => {
      if (!isRecord(view)) {
        throw new ArtifactStoreError(`compatibilityViews[${index}] must be an object.`, 'compatibility-view');
      }
      const id = assertSegment(view.id, `compatibilityViews[${index}].id`);
      const componentId = assertSegment(view.componentId, `compatibilityViews[${index}].componentId`);
      if (ids.has(id))
        throw new ArtifactStoreError(`Compatibility view id ${id} appears more than once.`, 'compatibility-view');
      ids.add(id);
      const objectDigest = componentMap.get(componentId);
      if (!objectDigest)
        throw new ArtifactStoreError(
          `Compatibility view ${id} references unknown component ${componentId}.`,
          'compatibility-view',
        );
      const viewDestination = view.destination;
      if (typeof viewDestination !== 'string' || !path.isAbsolute(viewDestination)) {
        throw new ArtifactStoreError(`Compatibility view ${id} destination must be absolute.`, 'compatibility-view');
      }
      const destination = path.resolve(viewDestination);
      if (isPathWithin(root, destination)) {
        throw new ArtifactStoreError(
          `Compatibility view ${id} must not target the artifact store.`,
          'compatibility-view',
        );
      }
      for (const other of destinations) {
        if (isPathWithin(other, destination) || isPathWithin(destination, other)) {
          throw new ArtifactStoreError(
            `Compatibility view destinations overlap: ${other} and ${destination}.`,
            'compatibility-view',
          );
        }
      }
      destinations.push(destination);
      return { id, componentId, objectDigest, destination, ...compatibilitySiblingPaths(destination, transactionId) };
    });
    return normalized.sort((left, right) => compareUtf8(left.id, right.id));
  }

  function assertJournal(journal: unknown): asserts journal is PromotionJournal {
    const record = assertSelfDigest(journal, 'artifact promotion journal');
    if (record.schema !== ARTIFACT_PROMOTION_JOURNAL_SCHEMA) {
      throw new ArtifactStoreError(
        `Unsupported promotion journal schema ${record.schema}.`,
        'promotion-journal-schema',
      );
    }
    const transactionId = assertSegment(record.transactionId, 'promotion journal transactionId');
    if (record.previousPointer !== null) validatePointer(record.previousPointer);
    validatePointer(record.nextPointer);
    const views = record.views;
    if (!isUnknownArray(views))
      throw new ArtifactStoreError('Promotion journal views must be an array.', 'promotion-journal-shape');
    for (const view of views) {
      assertSegment(memberOf(view, 'id'), 'promotion journal view id');
      assertSegment(memberOf(view, 'componentId'), 'promotion journal component id');
      assertDigest(memberOf(view, 'objectDigest'), 'promotion journal object digest');
      const previousViewDigest = memberOf(view, 'previousViewDigest');
      if (previousViewDigest !== null) assertDigest(previousViewDigest, 'promotion journal previous view digest');
      const destination = memberOf(view, 'destination');
      if (typeof destination !== 'string' || !path.isAbsolute(destination)) {
        throw new ArtifactStoreError('Promotion journal destination must be absolute.', 'promotion-journal-shape');
      }
      const expected = compatibilitySiblingPaths(destination, transactionId);
      if (
        memberOf(view, 'stagedPath') !== expected.stagedPath ||
        memberOf(view, 'backupPath') !== expected.backupPath
      ) {
        throw new ArtifactStoreError('Promotion journal sibling paths are invalid.', 'promotion-journal-path');
      }
      if (isPathWithin(root, destination)) {
        throw new ArtifactStoreError('Promotion journal must not target the artifact store.', 'promotion-journal-path');
      }
    }
  }

  function validateJournal(journal: unknown): PromotionJournal {
    assertJournal(journal);
    return journal;
  }

  async function writeJournal(body: PromotionJournalBody): Promise<PromotionJournal> {
    const journal = withSelfDigest(body);
    validateJournal(journal);
    await writeJsonAtomic(paths.journal, journal);
    return journal;
  }

  async function readJournal(): Promise<PromotionJournal | null> {
    const value = await readRegularJson(paths.journal, 'artifact promotion journal');
    return value ? validateJournal(value) : null;
  }

  async function removeCompatibilityScratch(
    views: readonly { stagedPath: string; backupPath: string }[],
  ): Promise<void> {
    for (const view of views) {
      await rm(view.stagedPath, { recursive: true, force: true });
      await rm(view.backupPath, { recursive: true, force: true });
    }
  }

  async function prepareCompatibilityViews(
    views: CompatibilityView[],
    checkpoint: ArtifactCheckpoint | undefined,
  ): Promise<PreparedCompatibilityView[]> {
    const prepared: PreparedCompatibilityView[] = [];
    try {
      for (const view of views) {
        await mkdir(path.dirname(view.destination), { recursive: true });
        if ((await pathState(view.stagedPath)) || (await pathState(view.backupPath))) {
          throw new ArtifactStoreError(
            `Compatibility scratch paths already exist for ${view.id}.`,
            'compatibility-scratch',
          );
        }
        const destinationState = await pathState(view.destination);
        if (destinationState?.isSymbolicLink()) {
          throw new ArtifactStoreError(
            `Compatibility destination must not be a symlink: ${view.destination}`,
            'compatibility-symlink',
          );
        }
        if (destinationState && !destinationState.isDirectory()) {
          throw new ArtifactStoreError(
            `Compatibility destination must be a directory: ${view.destination}`,
            'compatibility-view',
          );
        }
        const previousSeal = destinationState ? await sealArtifactTree(view.destination) : null;
        const object = await verifyObject(view.objectDigest);
        await cp(object.root, view.stagedPath, {
          recursive: true,
          force: false,
          errorOnExist: true,
          dereference: false,
        });
        await verifyArtifactTree(view.stagedPath, object.seal);
        const preparedView: PreparedCompatibilityView = {
          ...view,
          hadDestination: Boolean(destinationState),
          previousViewDigest: previousSeal?.digest ?? null,
          state: 'prepared',
        };
        prepared.push(preparedView);
        await invokeCheckpoint(checkpoint, 'compatibility:after-copy', { view: preparedView });
      }
      return prepared;
    } catch (error) {
      await removeCompatibilityScratch([
        ...prepared,
        ...views.filter((view) => !prepared.some((item) => item.id === view.id)),
      ]);
      throw error;
    }
  }

  async function rollbackCompatibilityViews(journal: PromotionJournal): Promise<void> {
    for (const view of [...journal.views].reverse()) {
      const backupState = await pathState(view.backupPath);
      if (backupState) {
        if (backupState.isSymbolicLink() || !backupState.isDirectory()) {
          throw new ArtifactStoreError(`Compatibility backup is invalid: ${view.backupPath}`, 'compatibility-backup');
        }
        await rm(view.destination, { recursive: true, force: true });
        await rename(view.backupPath, view.destination);
      } else if (!view.hadDestination) {
        await rm(view.destination, { recursive: true, force: true });
      }

      if (view.hadDestination) {
        const destinationState = await pathState(view.destination);
        if (!destinationState) {
          throw new ArtifactStoreError(
            `Cannot restore previous compatibility view ${view.destination}.`,
            'compatibility-rollback',
          );
        }
        const restored = await sealArtifactTree(view.destination);
        if (restored.digest !== view.previousViewDigest) {
          throw new ArtifactStoreError(
            `Restored compatibility view ${view.destination} does not match its prior tree.`,
            'compatibility-rollback',
          );
        }
      }
      await rm(view.stagedPath, { recursive: true, force: true });
      await rm(view.backupPath, { recursive: true, force: true });
    }
  }

  async function finishForwardCompatibilityViews(journal: { views: PreparedCompatibilityView[] }): Promise<void> {
    for (const view of journal.views) {
      const destinationState = await pathState(view.destination);
      let ready = false;
      if (destinationState?.isDirectory() && !destinationState.isSymbolicLink()) {
        ready = (await sealArtifactTree(view.destination)).digest === view.objectDigest;
      }
      if (!ready) {
        await rm(view.destination, { recursive: true, force: true });
        let stagedState = await pathState(view.stagedPath);
        if (stagedState) {
          try {
            const stagedSeal = await sealArtifactTree(view.stagedPath);
            if (stagedSeal.digest !== view.objectDigest) {
              await rm(view.stagedPath, { recursive: true, force: true });
              stagedState = null;
            }
          } catch {
            await rm(view.stagedPath, { recursive: true, force: true });
            stagedState = null;
          }
        }
        if (!stagedState) {
          const object = await verifyObject(view.objectDigest);
          await cp(object.root, view.stagedPath, {
            recursive: true,
            force: false,
            errorOnExist: true,
            dereference: false,
          });
          await verifyArtifactTree(view.stagedPath, object.seal);
        }
        await rename(view.stagedPath, view.destination);
      }
      const finalSeal = await sealArtifactTree(view.destination);
      if (finalSeal.digest !== view.objectDigest) {
        throw new ArtifactStoreError(
          `Forward compatibility recovery failed for ${view.destination}.`,
          'compatibility-forward',
        );
      }
      await rm(view.backupPath, { recursive: true, force: true });
      await rm(view.stagedPath, { recursive: true, force: true });
    }
  }

  async function recoverPromotionUnderLock(checkpoint: ArtifactCheckpoint | undefined): Promise<RecoveryResult> {
    const journal = await readJournal();
    if (!journal) return { recovered: false, disposition: 'none' };
    const current = await readCurrentPointer();
    const currentDigest = pointerDigest(current);
    const previousDigest = pointerDigest(journal.previousPointer);
    if (currentDigest === journal.nextPointer.digest) {
      await finishForwardCompatibilityViews(journal);
      await rm(paths.journal, { force: true });
      await invokeCheckpoint(checkpoint, 'recovery:completed-forward', { transactionId: journal.transactionId });
      return { recovered: true, disposition: 'completed-forward', pointer: current };
    }
    if (currentDigest === previousDigest) {
      await rollbackCompatibilityViews(journal);
      await rm(paths.journal, { force: true });
      await invokeCheckpoint(checkpoint, 'recovery:rolled-back', { transactionId: journal.transactionId });
      return { recovered: true, disposition: 'rolled-back', pointer: current };
    }
    throw new ArtifactStoreError(
      `Promotion journal expects pointer ${previousDigest ?? 'absent'} or ${journal.nextPointer.digest}, found ${currentDigest ?? 'absent'}.`,
      'promotion-recovery-diverged',
    );
  }

  async function withPromotionLock<T>(operation: () => Promise<T>): Promise<T> {
    const release = await acquirePromotionLock();
    let outcome: { ok: true; value: T } | { ok: false; error: unknown };
    try {
      outcome = { ok: true, value: await operation() };
    } catch (error) {
      outcome = { ok: false, error };
    }
    let releaseError: unknown = null;
    try {
      await release();
    } catch (error) {
      releaseError = error;
    }
    if (!outcome.ok) throw outcome.error;
    if (releaseError) throw releaseError;
    return outcome.value;
  }

  async function recoverPromotion({ checkpoint }: { checkpoint?: ArtifactCheckpoint } = {}): Promise<RecoveryResult> {
    const selectedCheckpoint = checkpoint ?? defaultCheckpoint;
    return withPromotionLock(() => recoverPromotionUnderLock(selectedCheckpoint));
  }

  async function listPins(): Promise<string[]> {
    const digests: string[] = [];
    for (const entry of await readdir(paths.pins, { withFileTypes: true })) {
      const match = /^([0-9a-f]{64})\.json$/u.exec(entry.name);
      if (!match || !entry.isFile() || entry.isSymbolicLink()) {
        throw new ArtifactStoreError(`Unrecognized artifact pin: ${entry.name}`, 'retention-pin');
      }
      const pin = await readRegularJson(path.join(paths.pins, entry.name), 'artifact pin');
      if (fieldOf(pin, 'schema') !== 'superdoc-artifact-pin.v1' || fieldOf(pin, 'pointerDigest') !== match[1]) {
        throw new ArtifactStoreError(`Invalid artifact pin: ${entry.name}`, 'retention-pin');
      }
      digests.push(match[1]);
    }
    return digests.sort(compareUtf8);
  }

  async function pinPointerVersion(pointerVersionDigest: unknown): Promise<ArtifactPointerWithEnvelope> {
    await ensureLayout();
    const digest = assertDigest(pointerVersionDigest, 'pointerVersionDigest');
    return withPromotionLock(async () => {
      if ((await readRetention()).retiredPointerDigests.includes(digest)) {
        throw new ArtifactStoreError(`Artifact pointer ${digest} was already retired.`, 'history-pruned');
      }
      const pointer = await readPointerVersion(digest);
      if (!pointer) throw new ArtifactStoreError(`Artifact pointer ${digest} does not exist.`, 'pointer-version');
      await writeJsonAtomic(path.join(paths.pins, `${digest}.json`), {
        schema: 'superdoc-artifact-pin.v1',
        pointerDigest: digest,
      });
      return pointer;
    });
  }

  async function unpinPointerVersion(pointerVersionDigest: unknown): Promise<void> {
    await ensureLayout();
    const digest = assertDigest(pointerVersionDigest, 'pointerVersionDigest');
    return withPromotionLock(async () => {
      await rm(path.join(paths.pins, `${digest}.json`), { force: true });
    });
  }

  async function entryBytes(target: string): Promise<number> {
    const state = await lstat(target);
    if (state.isSymbolicLink()) {
      throw new ArtifactStoreError(`Artifact retention found a symlink: ${target}`, 'tree-symlink');
    }
    if (state.isFile()) return state.size;
    if (!state.isDirectory()) {
      throw new ArtifactStoreError(`Artifact retention found a non-file entry: ${target}`, 'tree-entry');
    }
    let bytes = 0;
    for (const entry of await readdir(target)) bytes += await entryBytes(path.join(target, entry));
    return bytes;
  }

  async function inspectRuns(minAgeMs: number): Promise<{ active: RunReference[]; stale: RunReference[] }> {
    const active: RunReference[] = [];
    const stale: RunReference[] = [];
    for (const entry of await readdir(paths.runs, { withFileTypes: true })) {
      assertSegment(entry.name, 'artifact run directory');
      if (!entry.isDirectory() || entry.isSymbolicLink()) {
        throw new ArtifactStoreError(`Artifact run is not a directory: ${entry.name}`, 'run-reference');
      }
      const runRoot = path.join(paths.runs, entry.name);
      const run = await readRegularJson(path.join(runRoot, 'run.json'), 'artifact run');
      if (run && (fieldOf(run, 'schema') !== 'superdoc-artifact-run.v1' || fieldOf(run, 'runId') !== entry.name)) {
        throw new ArtifactStoreError(`Invalid artifact run: ${entry.name}`, 'run-reference');
      }
      const runCreatedAt = fieldOf(run, 'createdAt');
      const createdAt = runCreatedAt ? Date.parse(String(runCreatedAt)) : (await lstat(runRoot)).mtimeMs;
      if (!Number.isFinite(createdAt))
        throw new ArtifactStoreError(`Invalid artifact run timestamp: ${entry.name}`, 'run-reference');
      const old = Date.now() - createdAt >= minAgeMs;
      const runHostname = fieldOf(run, 'hostname');
      const runPid = fieldOf(run, 'pid');
      const foreignOwner = Boolean(runHostname && runHostname !== hostname());
      const localOwnerAlive =
        runHostname === hostname() && typeof runPid === 'number' && Number.isSafeInteger(runPid)
          ? lockOwnerAlive(run)
          : null;
      (old && !foreignOwner && localOwnerAlive !== true ? stale : active).push({ runId: entry.name, root: runRoot });
    }
    return { active, stale };
  }

  async function prune({
    apply = false,
    keepRecent = 2,
    minAgeMs = 24 * 60 * 60 * 1000,
    checkpoint,
  }: PruneOptions = {}): Promise<RetentionReport> {
    if (!Number.isSafeInteger(keepRecent) || keepRecent < 0 || !Number.isSafeInteger(minAgeMs) || minAgeMs < 0) {
      throw new ArtifactStoreError('Retention limits must be non-negative integers.', 'retention-policy');
    }
    await ensureLayout();
    return withPromotionLock(async () => {
      if (apply) await recoverPromotionUnderLock(checkpoint ?? defaultCheckpoint);
      else if (await readJournal()) {
        throw new ArtifactStoreError(
          'A promotion journal requires recovery before retention inspection.',
          'retention-journal',
        );
      }
      const retention = await readRetention();
      const current = await readCurrentPointer({ verifyObjects: false });
      const pins = await listPins();
      const versions = new Map<string, ArtifactPointerWithEnvelope | null>();
      const versionTimes = new Map<string, number>();
      for (const entry of await readdir(paths.pointerVersions, { withFileTypes: true })) {
        const match = /^([0-9a-f]{64})\.json$/u.exec(entry.name);
        if (!match || !entry.isFile() || entry.isSymbolicLink()) {
          throw new ArtifactStoreError(`Unrecognized artifact pointer version: ${entry.name}`, 'pointer-version');
        }
        const pointer = await readPointerVersion(match[1], { verifyObjects: false });
        versions.set(match[1], pointer);
        versionTimes.set(match[1], (await lstat(path.join(paths.pointerVersions, entry.name))).mtimeMs);
      }
      const protectedDigests = new Set(pins);
      let ancestor: ArtifactPointer | null = current;
      let depth = 0;
      while (ancestor) {
        if (!versions.has(ancestor.digest)) {
          throw new ArtifactStoreError(`Missing current pointer ancestor ${ancestor.digest}.`, 'retention-history');
        }
        if (depth <= keepRecent) protectedDigests.add(ancestor.digest);
        const previous = ancestor.previousPointerDigest;
        if (!previous) break;
        const parent = versions.get(previous);
        if (!parent || parent.generation !== ancestor.generation - 1 || depth > versions.size) {
          throw new ArtifactStoreError(`Invalid pointer ancestry at ${ancestor.digest}.`, 'retention-history');
        }
        ancestor = parent;
        depth += 1;
      }
      for (const [digest, modifiedAt] of versionTimes) {
        if (Date.now() - modifiedAt < minAgeMs) protectedDigests.add(digest);
      }
      for (const digest of protectedDigests) {
        if (!versions.has(digest) || retention.retiredPointerDigests.includes(digest)) {
          throw new ArtifactStoreError(`Protected pointer ${digest} is missing or retired.`, 'retention-history');
        }
      }
      const protectedObjects = new Set<string>();
      for (const digest of protectedDigests) {
        const version = versions.get(digest);
        if (!version) throw new TypeError(`Cannot read properties of ${version} (reading 'envelope')`);
        for (const component of version.envelope.components) protectedObjects.add(component.objectDigest);
      }
      for (const digest of protectedObjects) await verifyObject(digest);
      const retired = [...versions.keys()].filter((digest) => !protectedDigests.has(digest));
      const objects: { digest: string; bytes: number }[] = [];
      const incoming: string[] = [];
      let totalBytes = 0;
      let reclaimableBytes = 0;
      for (const entry of await readdir(paths.objects, { withFileTypes: true })) {
        if (entry.name.startsWith('.incoming-')) {
          if (
            !/^\.incoming-[0-9a-f]{64}-[0-9]+-[A-Za-z0-9-]+$/u.test(entry.name) ||
            !entry.isDirectory() ||
            entry.isSymbolicLink()
          ) {
            throw new ArtifactStoreError(`Invalid incoming artifact object: ${entry.name}`, 'retention-object');
          }
          const incomingRoot = path.join(paths.objects, entry.name);
          if (Date.now() - (await lstat(incomingRoot)).mtimeMs >= minAgeMs) incoming.push(incomingRoot);
          continue;
        }
        if (!DIGEST_RE.test(entry.name) || !entry.isDirectory() || entry.isSymbolicLink()) {
          throw new ArtifactStoreError(`Unrecognized artifact object: ${entry.name}`, 'retention-object');
        }
        const objectRoot = path.join(paths.objects, entry.name);
        const bytes = await entryBytes(objectRoot);
        totalBytes += bytes;
        const old = Date.now() - (await lstat(objectRoot)).mtimeMs >= minAgeMs;
        if (!protectedObjects.has(entry.name) && old) {
          objects.push({ digest: entry.name, bytes });
          reclaimableBytes += bytes;
        }
      }
      const runs = await inspectRuns(minAgeMs);
      const report: RetentionReport = {
        currentGeneration: current?.generation ?? null,
        generations: versions.size,
        retainedGenerations: protectedDigests.size,
        retiredGenerations: retired.length,
        pinnedGenerations: pins.length,
        activeRuns: runs.active.map((run) => run.runId),
        staleRuns: runs.stale.map((run) => run.runId),
        objectBytes: totalBytes,
        reclaimableBytes,
        reclaimableObjects: objects.length,
        staleIncomingObjects: incoming.length,
        applied: false,
      };
      if (!apply) return report;
      if (runs.active.length > 0) {
        throw new ArtifactStoreError(
          `Retention refused ${runs.active.length} active artifact run(s).`,
          'retention-active-run',
        );
      }
      for (const run of runs.stale) await rm(run.root, { recursive: true, force: true });
      for (const incomingRoot of incoming) await rm(incomingRoot, { recursive: true, force: true });
      await syncDirectory(paths.objects);
      const retiredPointerDigests = [...new Set([...retention.retiredPointerDigests, ...retired])].sort(compareUtf8);
      if (retiredPointerDigests.length !== retention.retiredPointerDigests.length) {
        await writeJsonAtomic(
          paths.retention,
          withSelfDigest({ schema: ARTIFACT_RETENTION_SCHEMA, retiredPointerDigests }),
        );
      }
      await invokeCheckpoint(checkpoint ?? defaultCheckpoint, 'retention:after-record', report);
      for (const object of objects) {
        await rm(path.join(paths.objects, object.digest), { recursive: true, force: true });
        await invokeCheckpoint(checkpoint ?? defaultCheckpoint, 'retention:after-object', object);
      }
      await syncDirectory(paths.objects);
      return { ...report, applied: true };
    });
  }

  async function promote({
    components,
    compatibilityViews = [],
    expectedPointerDigest,
    checkpoint,
    recoverOnError = true,
  }: PromoteOptions = {}) {
    await ensureLayout();
    const selectedCheckpoint = checkpoint ?? defaultCheckpoint;
    const normalizedComponents = normalizeComponents(components);
    const observedBeforeLock = await readCurrentPointer();
    const expected = expectedPointerDigest === undefined ? pointerDigest(observedBeforeLock) : expectedPointerDigest;
    if (expected !== null) assertDigest(expected, 'expectedPointerDigest');

    return withPromotionLock(async () => {
      await invokeCheckpoint(selectedCheckpoint, 'promotion:lock-acquired', { expectedPointerDigest: expected });
      await recoverPromotionUnderLock(selectedCheckpoint);
      const previousPointer = await readCurrentPointer();
      if (pointerDigest(previousPointer) !== expected) {
        throw new ArtifactStoreError(
          `Stale promotion expected pointer ${expected ?? 'absent'}, found ${pointerDigest(previousPointer) ?? 'absent'}.`,
          'stale-promotion',
        );
      }

      for (const component of normalizedComponents) await verifyObject(component.objectDigest);
      const envelope = createEnvelope(normalizedComponents);
      await writeEnvelope(envelope);
      if (previousPointer) await writePointerVersion(previousPointer);
      await invokeCheckpoint(selectedCheckpoint, 'promotion:after-envelope', { envelope });

      const transactionId = randomUUID();
      const views = normalizeCompatibilityViews(compatibilityViews, normalizedComponents, transactionId);
      let preparedViews: PreparedCompatibilityView[] = [];
      let journalWritten = false;
      try {
        preparedViews = await prepareCompatibilityViews(views, selectedCheckpoint);
        const nextPointer = withSelfDigest({
          schema: ARTIFACT_POINTER_SCHEMA,
          generation: (previousPointer?.generation ?? 0) + 1,
          contentSetDigest: envelope.contentSetDigest,
          envelopeDigest: envelope.digest,
          envelopePath: path.posix.join('envelopes', `${envelope.contentSetDigest}.json`),
          previousPointerDigest: pointerDigest(previousPointer),
        });
        let journalBody: PromotionJournalBody = {
          schema: ARTIFACT_PROMOTION_JOURNAL_SCHEMA,
          transactionId,
          state: 'prepared',
          previousPointer: previousPointer ? withoutEnvelope(previousPointer) : null,
          nextPointer,
          views: preparedViews,
        };
        await writePointerVersion(nextPointer);
        await writeJournal(journalBody);
        journalWritten = true;
        await invokeCheckpoint(selectedCheckpoint, 'promotion:after-journal', { transactionId });

        for (let index = 0; index < preparedViews.length; index += 1) {
          const view = preparedViews[index];
          if (view.hadDestination) await rename(view.destination, view.backupPath);
          const backedUpView: PreparedCompatibilityView = { ...view, state: 'backed-up' };
          await invokeCheckpoint(selectedCheckpoint, 'compatibility:after-backup', { view: backedUpView });
          preparedViews[index] = backedUpView;
          journalBody = { ...journalBody, state: 'switching-views', views: preparedViews };
          await writeJournal(journalBody);

          await rename(view.stagedPath, view.destination);
          const switchedView: PreparedCompatibilityView = { ...preparedViews[index], state: 'switched' };
          await invokeCheckpoint(selectedCheckpoint, 'compatibility:after-switch', { view: switchedView });
          preparedViews[index] = switchedView;
          journalBody = { ...journalBody, views: preparedViews };
          await writeJournal(journalBody);
        }

        for (const view of preparedViews) {
          const finalSeal = await sealArtifactTree(view.destination);
          if (finalSeal.digest !== view.objectDigest) {
            throw new ArtifactStoreError(
              `Compatibility view ${view.id} changed before pointer promotion.`,
              'compatibility-verify',
            );
          }
        }
        await invokeCheckpoint(selectedCheckpoint, 'promotion:before-pointer', { nextPointer });
        await writeJsonAtomic(paths.pointer, nextPointer);
        await invokeCheckpoint(selectedCheckpoint, 'promotion:after-pointer', { nextPointer });
        journalBody = { ...journalBody, state: 'pointer-switched', views: preparedViews };
        await writeJournal(journalBody);
        await finishForwardCompatibilityViews(withSelfDigest(journalBody));
        await rm(paths.journal, { force: true });
        const promoted = await readCurrentPointer();
        await invokeCheckpoint(selectedCheckpoint, 'promotion:complete', { pointer: promoted });
        return { pointer: promoted, envelope, transactionId };
      } catch (error) {
        if (journalWritten && recoverOnError) {
          try {
            await recoverPromotionUnderLock(selectedCheckpoint);
          } catch (recoveryError) {
            throw new AggregateError(
              [error, recoveryError],
              'Artifact promotion failed and automatic recovery also failed.',
            );
          }
        } else if (!journalWritten) {
          await removeCompatibilityScratch(preparedViews.length > 0 ? preparedViews : views);
        }
        throw error;
      }
    });
  }

  return Object.freeze({
    root,
    paths,
    acquireExclusiveLock: acquirePromotionLock,
    createRun,
    discardRun,
    sealTree: sealArtifactTree,
    verifyTree: verifyArtifactTree,
    computeContentSetDigest: computeArtifactContentSetDigest,
    installObject,
    verifyObject,
    readCurrentPointer,
    readPointerVersion,
    pinPointerVersion,
    unpinPointerVersion,
    prune,
    promote,
    recoverPromotion,
  });
}
