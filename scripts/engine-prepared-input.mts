import { createHash, randomBytes, type BinaryLike } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { isEngineRuntimeOutputDestination } from './engine-native-runtime.mts';
import { isRecord } from './lib/object-guards.mts';

export const ENGINE_PACKAGE_NAME = '@superdoc/docx-engine';
export const ENGINE_PRODUCER_RECEIPT_SCHEMA = 'superdoc-engine-producer-receipt.v1';
export const ENGINE_BUILD_AUTHORITY_SCHEMA = 'superdoc-engine-build-authority.v1';
export const ENGINE_INPUT_ENV = 'SUPERDOC_ENGINE_INPUT';
export const ENGINE_EXPECTED_RECEIPT_DIGEST_ENV = 'SUPERDOC_ENGINE_EXPECTED_RECEIPT_DIGEST';
export const BUILD_ORCHESTRATED_ENV = 'SUPERDOC_BUILD_ORCHESTRATED';
export const ENGINE_BUILD_AUTHORITY_FILE_ENV = 'SUPERDOC_ENGINE_BUILD_AUTHORITY_FILE';
export const ENGINE_INPUT_IDENTITY_SCHEMA = 'superdoc-engine-input-identity.v2';
export const SOURCE_CONTENT_IDENTITY_SCHEMA = 'superdoc-source-content-identity.v1';
export const ENGINE_BUILD_PROFILES = Object.freeze(['canonical', 'eval-fast']);

export const ENGINE_INPUT_MODES = Object.freeze(['installed', 'prepared']);

export const ENGINE_PREPARE_COMMAND = 'pnpm run prepare:engine (from the Orbit repository root)';

export interface EngineInputErrorOptions {
  code?: string;
  remediation?: string | null;
}

export class EngineInputError extends Error {
  declare code: string;

  constructor(message: string, { code = 'engine-input', remediation = null }: EngineInputErrorOptions = {}) {
    super(remediation ? `${message}\nRemediation: ${remediation}` : message);
    this.name = 'EngineInputError';
    this.code = code;
  }
}

export interface EngineFileDigest {
  path: string;
  sha256: string;
  sizeBytes: number;
}

interface EngineSymlinkDigest {
  path: string;
  target: string;
  resolvedPath: string;
}

interface EngineInputEntry {
  path: string;
  type: 'missing' | 'symlink' | 'directory' | 'file';
}

export interface SourceInputClosure {
  digest: string;
  fileCount: number;
  sizeBytes: number;
  files: EngineFileDigest[];
}

export interface ContentEngineInputIdentity {
  schema: string;
  mode: 'content';
  contentDigest: string;
  fileCount: number;
  sizeBytes: number;
  digest: string;
}

export interface GitEngineInputIdentity {
  schema: string;
  mode: 'git';
  headSha: string;
  trackedDiffSha256: string;
  untracked: EngineFileDigest[];
  digest: string;
}

export type EngineInputIdentity = ContentEngineInputIdentity | GitEngineInputIdentity;

export interface EngineTreeHash {
  files: EngineFileDigest[];
  digest: string;
  sizeBytes: number;
}

export interface SelfDigestedRecord {
  [key: string]: unknown;
  schema: string;
  digest: string;
}

export interface EngineProducerSelection {
  receipt: SelfDigestedRecord;
  surfaceRoots: Record<string, string>;
  runtimeRoots: Record<string, string>;
  pointer: (SelfDigestedRecord & { envelope: SelfDigestedRecord }) | null;
}

export interface VerifiedEngineSurface {
  root: string;
  digest: string;
  fileCount: number;
  manifest: Record<string, unknown>;
}

export interface VerifyPreparedEngineOptions {
  v2Root: string;
  expectedVersion: unknown;
  surfaces?: readonly string[];
  expectedReceiptDigest?: string | null;
  currentInputIdentity?: unknown;
  expectedBuildProfile?: string;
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

function entriesOf(value: unknown): [string, unknown][] {
  if (value === null || value === undefined) throw new TypeError('Cannot convert undefined or null to object');
  if (isRecord(value) || isUnknownArray(value) || typeof value === 'string') return Object.entries(value);
  return [];
}

function iterableArray(value: unknown, label: string): unknown[] {
  if (!isUnknownArray(value)) throw new TypeError(`${label} is not iterable`);
  return value;
}

function stringMember(value: unknown, key: string): string {
  const member = memberOf(value, key);
  if (typeof member !== 'string') throw new TypeError(`${key}.split is not a function`);
  return member;
}

function errorMessage(error: unknown): unknown {
  return fieldOf(error, 'message');
}

function sha256(value: BinaryLike): string {
  return createHash('sha256').update(value).digest('hex');
}

const ENGINE_INPUT_PATHS = Object.freeze([
  'package.json',
  'pnpm-lock.yaml',
  'superdoc/package.json',
  'superdoc/pnpm-lock.yaml',
  'superdoc/pnpm-workspace.yaml',
  'superdoc/v2',
  'superdoc/public/package.json',
  'superdoc/public/pnpm-lock.yaml',
  'superdoc/public/pnpm-workspace.yaml',
  'superdoc/public/scripts/audit-publish-artifact.mts',
  'superdoc/public/scripts/engine-prepared-input.mts',
  'superdoc/public/scripts/engine-native-runtime.mts',
  'superdoc/public/scripts/build-resources.mts',
  'superdoc/public/scripts/prepare-document-api.mts',
  'superdoc/public/scripts/superdoc-artifact-store.mts',
  'superdoc/public/scripts/superdoc-build-timing.mts',
  'superdoc/public/scripts/lib/object-guards.mts',
  'superdoc/public/packages/document-api',
  'superdoc/public/packages/layout-engine',
  'superdoc/public/packages/preset-geometry',
  'superdoc/public/packages/word-layout',
  'superdoc/public/shared',
]);

function runGit(repoRoot: string, args: string[], options?: { encoding?: 'utf8' }): string;
function runGit(repoRoot: string, args: string[], options: { encoding: null }): Buffer;
function runGit(
  repoRoot: string,
  args: string[],
  { encoding = 'utf8' }: { encoding?: 'utf8' | null } = {},
): string | Buffer {
  const result = spawnSync('git', ['-C', repoRoot, ...args], {
    encoding,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new EngineInputError(
      `cannot establish the prepared engine input identity: git ${args.join(' ')} failed (${String(result.stderr ?? '').trim()})`,
      { code: 'engine-input-identity', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
  return result.stdout;
}

const CONTENT_IDENTITY_EXCLUDED_DIRECTORIES = new Set([
  '.build-artifacts',
  '.cache',
  '.git',
  '.tmp',
  '.turbo',
  '.vite',
  'artifacts',
  'build-receipts',
  'build-timing',
  'coverage',
  'dist',
  'dist-cdn',
  'dist-native',
  'node_modules',
  'tmp',
]);

const AGENT_INSTRUCTION_PATH = /(?:^|\/)(?:(?:AGENTS|CLAUDE)(?:\.local)?\.md|\.claude\/rules\/[^/]+\.md)$/;
const AGENT_INSTRUCTION_EXCLUDES = Object.freeze(
  ['AGENTS.md', 'CLAUDE.md', 'CLAUDE.local.md', '.claude/rules/*.md'].map((glob) => `:(exclude,glob)**/${glob}`),
);

function isAgentInstructionPath(absolute: string, root: string): boolean {
  return AGENT_INSTRUCTION_PATH.test(path.relative(root, absolute).split(path.sep).join('/'));
}

function contentIdentityFileIsExcluded(name: string): boolean {
  return name === '.DS_Store' || name.endsWith('.log') || name.endsWith('.tgz') || name.endsWith('.tsbuildinfo');
}

function normalizeInputPath(relative: unknown): string {
  if (typeof relative !== 'string' || path.isAbsolute(relative)) {
    throw new EngineInputError(`source identity input path must be relative: ${relative}`, {
      code: 'engine-input-identity',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const normalized = path.normalize(relative || '.');
  if (normalized === '..' || normalized.startsWith(`..${path.sep}`)) {
    throw new EngineInputError(`source identity input path escapes its root: ${relative}`, {
      code: 'engine-input-identity',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  return normalized;
}

export function hashSourceInputClosure({
  root,
  inputPaths,
  label = 'source',
}: {
  root: string;
  inputPaths: readonly string[];
  label?: string;
}): SourceInputClosure {
  const requestedRoot = path.resolve(root);
  const rootInfo = lstatSync(requestedRoot, { throwIfNoEntry: false });
  if (!rootInfo?.isDirectory() || rootInfo.isSymbolicLink()) {
    throw new EngineInputError(`${label} identity root must be a regular directory: ${requestedRoot}`, {
      code: 'engine-input-identity',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const resolvedRoot = realpathSync(requestedRoot);
  const editingRuntimeOutput = path.join(resolvedRoot, 'superdoc', 'v2', 'dist-editing-runtime');

  const inputs: EngineInputEntry[] = [];
  const filesByPath = new Map<string, EngineFileDigest>();
  const linksByPath = new Map<string, EngineSymlinkDigest>();
  const addFile = (absolute: string): void => {
    const relative = path.relative(resolvedRoot, absolute).split(path.sep).join('/');
    const bytes = readFileSync(absolute);
    filesByPath.set(relative, { path: relative, sha256: sha256(bytes), sizeBytes: bytes.byteLength });
  };
  const addLink = (absolute: string): void => {
    const target = readlinkSync(absolute);
    let resolvedTarget: string;
    try {
      resolvedTarget = realpathSync(path.resolve(path.dirname(absolute), target));
    } catch (error) {
      throw new EngineInputError(`broken symlink in ${label} input closure: ${absolute} (${errorMessage(error)})`, {
        code: 'engine-input-identity',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
    const resolvedRelative = path.relative(resolvedRoot, resolvedTarget);
    if (
      resolvedRelative === '..' ||
      resolvedRelative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(resolvedRelative)
    ) {
      throw new EngineInputError(`symlink escapes the ${label} input root: ${absolute} -> ${target}`, {
        code: 'engine-input-identity',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
    const relative = path.relative(resolvedRoot, absolute).split(path.sep).join('/');
    linksByPath.set(relative, {
      path: relative,
      target: target.split(path.sep).join('/'),
      resolvedPath: resolvedRelative.split(path.sep).join('/'),
    });
  };
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (
        (CONTENT_IDENTITY_EXCLUDED_DIRECTORIES.has(entry.name) || absolute === editingRuntimeOutput) &&
        (entry.isDirectory() || entry.isSymbolicLink())
      ) {
        continue;
      }
      if (isAgentInstructionPath(absolute, resolvedRoot) && (entry.isSymbolicLink() || entry.isFile())) continue;
      if (entry.isSymbolicLink()) {
        addLink(absolute);
        continue;
      }
      if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.isFile()) {
        if (!contentIdentityFileIsExcluded(entry.name)) addFile(absolute);
      } else {
        throw new EngineInputError(`unexpected filesystem entry in ${label} input closure: ${absolute}`, {
          code: 'engine-input-identity',
          remediation: ENGINE_PREPARE_COMMAND,
        });
      }
    }
  };

  for (const requested of [...new Set(inputPaths)].sort(compareUtf8)) {
    const normalized = normalizeInputPath(requested);
    const absolute = path.resolve(resolvedRoot, normalized);
    if (isAgentInstructionPath(absolute, resolvedRoot)) continue;
    const relative = path.relative(resolvedRoot, absolute);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new EngineInputError(`${label} identity input escapes its root: ${requested}`, {
        code: 'engine-input-identity',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
    const info = lstatSync(absolute, { throwIfNoEntry: false });
    const normalizedPosix = (relative || '.').split(path.sep).join('/');
    if (!info) {
      inputs.push({ path: normalizedPosix, type: 'missing' });
    } else if (info.isSymbolicLink()) {
      inputs.push({ path: normalizedPosix, type: 'symlink' });
      addLink(absolute);
    } else if (info.isDirectory()) {
      inputs.push({ path: normalizedPosix, type: 'directory' });
      walk(absolute);
    } else if (info.isFile()) {
      inputs.push({ path: normalizedPosix, type: 'file' });
      if (!contentIdentityFileIsExcluded(path.basename(absolute))) addFile(absolute);
    } else {
      throw new EngineInputError(`unexpected filesystem entry in ${label} input closure: ${absolute}`, {
        code: 'engine-input-identity',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
  }

  const files = [...filesByPath.values()].sort((left, right) => compareUtf8(left.path, right.path));
  const links = [...linksByPath.values()].sort((left, right) => compareUtf8(left.path, right.path));
  const body = { schema: SOURCE_CONTENT_IDENTITY_SCHEMA, inputs, files, links };
  return {
    digest: sha256Canonical(body),
    fileCount: files.length,
    sizeBytes: files.reduce((total, file) => total + file.sizeBytes, 0),
    files,
  };
}

function resolveGitRoot(startDirectory: string): string | null {
  const result = spawnSync('git', ['-C', startDirectory, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) return null;
  return path.resolve(result.stdout.trim());
}

export function observeEngineContentIdentity({
  v2Root,
  repoRoot = path.resolve(v2Root, '../..'),
}: {
  v2Root: string;
  repoRoot?: string;
}): SourceInputClosure {
  const gitRoot = resolveGitRoot(repoRoot);
  const inputPaths = gitRoot
    ? runGit(gitRoot, [
        'ls-files',
        '--cached',
        '--others',
        '--exclude-standard',
        '-z',
        '--',
        ...ENGINE_INPUT_PATHS,
        'superdoc/public',
      ])
        .split('\0')
        .filter(Boolean)
    : [...ENGINE_INPUT_PATHS, 'superdoc/public'];
  return hashSourceInputClosure({ root: gitRoot ?? repoRoot, inputPaths, label: 'engine compilation' });
}

export function observeEngineInputIdentity({
  v2Root,
  repoRoot = path.resolve(v2Root, '../..'),
}: {
  v2Root: string;
  repoRoot?: string;
}): EngineInputIdentity {
  const gitRoot = resolveGitRoot(repoRoot);
  if (!gitRoot) {
    const closure = hashSourceInputClosure({ root: repoRoot, inputPaths: ENGINE_INPUT_PATHS, label: 'engine' });
    const body: Omit<ContentEngineInputIdentity, 'digest'> = {
      schema: ENGINE_INPUT_IDENTITY_SCHEMA,
      mode: 'content',
      contentDigest: closure.digest,
      fileCount: closure.fileCount,
      sizeBytes: closure.sizeBytes,
    };
    return { ...body, digest: sha256Canonical(body) };
  }
  const headSha = runGit(gitRoot, ['rev-parse', 'HEAD']).trim();
  const trackedDiff = runGit(
    gitRoot,
    ['diff', '--binary', 'HEAD', '--', ...ENGINE_INPUT_PATHS, ...AGENT_INSTRUCTION_EXCLUDES],
    {
      encoding: null,
    },
  );
  const untrackedOutput = runGit(
    gitRoot,
    ['ls-files', '--others', '--exclude-standard', '-z', '--', ...ENGINE_INPUT_PATHS, ...AGENT_INSTRUCTION_EXCLUDES],
    { encoding: 'utf8' },
  );
  const untracked = untrackedOutput
    .split('\0')
    .filter(Boolean)
    .sort(compareUtf8)
    .map((relative) => {
      const absolute = path.resolve(gitRoot, relative);
      const info = lstatSync(absolute, { throwIfNoEntry: false });
      if (!info?.isFile() || info.isSymbolicLink()) {
        throw new EngineInputError(`unexpected untracked engine input entry: ${relative}`, {
          code: 'engine-input-identity',
          remediation: ENGINE_PREPARE_COMMAND,
        });
      }
      const bytes = readFileSync(absolute);
      return { path: relative.split(path.sep).join('/'), sha256: sha256(bytes), sizeBytes: bytes.byteLength };
    });
  const body: Omit<GitEngineInputIdentity, 'digest'> = {
    schema: ENGINE_INPUT_IDENTITY_SCHEMA,
    mode: 'git',
    headSha,
    trackedDiffSha256: sha256(trackedDiff),
    untracked,
  };
  return { ...body, digest: sha256Canonical(body) };
}

export function assertEngineInputIdentity(receiptIdentity: unknown, currentIdentity: unknown): void {
  if (
    !isRecord(receiptIdentity) ||
    receiptIdentity.schema !== ENGINE_INPUT_IDENTITY_SCHEMA ||
    !receiptIdentity.digest
  ) {
    throw new EngineInputError('engine producer receipt has no supported build-input identity', {
      code: 'engine-input-identity-missing',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const { digest, ...unsigned } = receiptIdentity;
  if (digest !== sha256Canonical(unsigned)) {
    throw new EngineInputError('engine producer receipt build-input identity failed its self-digest check', {
      code: 'engine-input-identity-digest',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const { fileCount, sizeBytes } = receiptIdentity;
  const validGitIdentity =
    receiptIdentity.mode === 'git' &&
    /^[a-f0-9]{40,64}$/u.test(String(receiptIdentity.headSha ?? '')) &&
    /^[a-f0-9]{64}$/u.test(String(receiptIdentity.trackedDiffSha256 ?? '')) &&
    Array.isArray(receiptIdentity.untracked);
  const validContentIdentity =
    receiptIdentity.mode === 'content' &&
    /^[a-f0-9]{64}$/u.test(String(receiptIdentity.contentDigest ?? '')) &&
    typeof fileCount === 'number' &&
    Number.isSafeInteger(fileCount) &&
    fileCount >= 0 &&
    typeof sizeBytes === 'number' &&
    Number.isSafeInteger(sizeBytes) &&
    sizeBytes >= 0;
  if (!validGitIdentity && !validContentIdentity) {
    throw new EngineInputError('engine producer receipt build-input identity has an invalid shape', {
      code: 'engine-input-identity',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const currentDigest = fieldOf(currentIdentity, 'digest');
  if (currentDigest !== digest) {
    throw new EngineInputError(
      `prepared engine input identity ${digest} does not match the current checkout ${currentDigest ?? 'unknown'}`,
      { code: 'engine-input-stale', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
}

export function canonicalJson(value: unknown): string {
  if (isUnknownArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256Canonical(value: unknown): string {
  return sha256(canonicalJson(value));
}

function compareUtf8(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

export function listTreeFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new EngineInputError(`unexpected symlink in engine tree: ${absolute}`, { code: 'engine-tree-symlink' });
      }
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile()) files.push(path.relative(root, absolute).split(path.sep).join('/'));
      else
        throw new EngineInputError(`unexpected filesystem entry in engine tree: ${absolute}`, {
          code: 'engine-tree-entry',
        });
    }
  };
  walk(root);
  return files.sort(compareUtf8);
}

export function hashEngineTree(root: string): EngineTreeHash {
  if (lstatSync(root, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new EngineInputError(`engine tree root must not be a symlink: ${root}`, { code: 'engine-tree-symlink' });
  }
  const files = listTreeFiles(root).map((relative) => {
    const data = readFileSync(path.join(root, ...relative.split('/')));
    return { path: relative, sha256: sha256(data), sizeBytes: data.byteLength };
  });
  return {
    files,
    digest: sha256Canonical(files),
    sizeBytes: files.reduce((total, file) => total + file.sizeBytes, 0),
  };
}

function hashArtifactStoreObject(root: string): string {
  const directories: string[] = [];
  const files: EngineFileDigest[] = [];
  const walk = (directory: string, parent = ''): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      const relative = parent ? path.posix.join(parent, entry.name) : entry.name;
      if (entry.isSymbolicLink()) {
        throw new EngineInputError(`unexpected symlink in immutable engine object: ${absolute}`, {
          code: 'engine-pointer-object',
          remediation: ENGINE_PREPARE_COMMAND,
        });
      }
      if (entry.isDirectory()) {
        directories.push(relative);
        walk(absolute, relative);
      } else if (entry.isFile()) {
        const bytes = readFileSync(absolute);
        files.push({ path: relative, sha256: sha256(bytes), sizeBytes: bytes.byteLength });
      } else {
        throw new EngineInputError(`unexpected entry in immutable engine object: ${absolute}`, {
          code: 'engine-pointer-object',
          remediation: ENGINE_PREPARE_COMMAND,
        });
      }
    }
  };
  walk(root);
  directories.sort(compareUtf8);
  files.sort((left, right) => compareUtf8(left.path, right.path));
  return sha256Canonical({ schema: 'superdoc-artifact-tree.v1', directories, files });
}

export function engineProducerReceiptPath(v2Root: string): string {
  return path.join(v2Root, 'build-receipts', 'engine-producer-receipt.json');
}

export function engineArtifactStoreRoot(v2Root: string): string {
  return path.join(v2Root, '.build-artifacts', 'engine');
}

export function quarantineInvalidEngineProducerSelection(
  v2Root: string,
  error: unknown,
): { sourcePath: string; quarantinePath: string; kind: 'pointer' | 'receipt' } | null {
  const storeRoot = engineArtifactStoreRoot(v2Root);
  const pointerPath = path.join(storeRoot, 'pointers', 'current.json');
  const receiptPath = engineProducerReceiptPath(v2Root);
  const sourcePath = existsSync(pointerPath) ? pointerPath : receiptPath;
  if (!existsSync(sourcePath)) return null;

  const quarantineRoot = path.join(storeRoot, 'quarantine');
  mkdirSync(quarantineRoot, { recursive: true });
  const code = String(fieldOf(error, 'code') ?? 'invalid').replace(/[^a-z0-9_-]/giu, '-');
  const kind = sourcePath === pointerPath ? 'pointer' : 'receipt';
  const destination = path.join(
    quarantineRoot,
    `${Date.now()}-${process.pid}-${randomBytes(6).toString('hex')}-${code}-${kind}.json`,
  );
  try {
    renameSync(sourcePath, destination);
  } catch (renameError) {
    if (fieldOf(renameError, 'code') === 'ENOENT') return null;
    throw renameError;
  }
  return { sourcePath, quarantinePath: destination, kind };
}

function withReceiptDigest(receipt: Record<string, unknown>): Record<string, unknown> & { digest: string } {
  const { digest: _ignored, ...unsigned } = receipt;
  return { ...unsigned, digest: sha256Canonical(unsigned) };
}

export function writeEngineProducerReceipt({ v2Root, receipt }: { v2Root: string; receipt: Record<string, unknown> }): {
  filePath: string;
  receipt: Record<string, unknown> & { digest: string };
} {
  const complete = withReceiptDigest({ schema: ENGINE_PRODUCER_RECEIPT_SCHEMA, ...receipt });
  const filePath = engineProducerReceiptPath(v2Root);
  mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(temp, `${JSON.stringify(complete, null, 2)}\n`);
  renameSync(temp, filePath);
  return { filePath, receipt: complete };
}

function assertProducerReceipt(receipt: unknown, filePath: string): asserts receipt is SelfDigestedRecord {
  if (!isRecord(receipt) || receipt.schema !== ENGINE_PRODUCER_RECEIPT_SCHEMA) {
    throw new EngineInputError(
      `engine producer receipt schema mismatch: expected ${ENGINE_PRODUCER_RECEIPT_SCHEMA}, got ${fieldOf(receipt, 'schema')}`,
      { code: 'engine-receipt-schema', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
  const { digest, ...unsigned } = receipt;
  if (digest !== sha256Canonical(unsigned)) {
    throw new EngineInputError(`engine producer receipt failed its self-digest check: ${filePath}`, {
      code: 'engine-receipt-digest',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
}

function readEngineProducerReceiptFile(filePath: string): SelfDigestedRecord {
  if (!existsSync(filePath)) {
    throw new EngineInputError(
      `no engine producer receipt at ${filePath}. A dist tree without its producer receipt is not a valid prepared engine.`,
      { code: 'engine-receipt-missing', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
  let receipt: unknown;
  try {
    receipt = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new EngineInputError(`engine producer receipt is unreadable: ${filePath} (${errorMessage(error)})`, {
      code: 'engine-receipt-corrupt',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  assertProducerReceipt(receipt, filePath);
  return receipt;
}

function assertSelfDigestedJson(
  value: unknown,
  filePath: string,
  label: string,
  schema: string,
): asserts value is SelfDigestedRecord {
  if (!isRecord(value) || value.schema !== schema) {
    throw new EngineInputError(`${label} schema mismatch: expected ${schema}, got ${fieldOf(value, 'schema')}`, {
      code: 'engine-pointer-schema',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const { digest, ...unsigned } = value;
  if (digest !== sha256Canonical(unsigned)) {
    throw new EngineInputError(`${label} failed its self-digest check: ${filePath}`, {
      code: 'engine-pointer-digest',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
}

function readSelfDigestedJson(filePath: string, label: string, schema: string): SelfDigestedRecord {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new EngineInputError(`${label} is unreadable: ${filePath} (${errorMessage(error)})`, {
      code: 'engine-pointer-corrupt',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  assertSelfDigestedJson(value, filePath, label, schema);
  return value;
}

export function readEngineProducerSelection(v2Root: string): EngineProducerSelection {
  const storeRoot = engineArtifactStoreRoot(v2Root);
  const pointerPath = path.join(storeRoot, 'pointers', 'current.json');
  if (!existsSync(pointerPath)) {
    const receipt = readEngineProducerReceiptFile(engineProducerReceiptPath(v2Root));
    const runtimeRoots: Record<string, string> = Object.create(null);
    for (const [id, output] of entriesOf(receipt.runtimeOutputs ?? {})) {
      runtimeRoots[id] = resolveEngineRuntimeOutputRoot(v2Root, id, fieldOf(output, 'destination'));
    }
    return {
      receipt,
      surfaceRoots: { dist: path.join(v2Root, 'dist'), 'dist-cdn': path.join(v2Root, 'dist-cdn') },
      runtimeRoots,
      pointer: null,
    };
  }

  const pointer = readSelfDigestedJson(pointerPath, 'engine artifact pointer', 'superdoc-artifact-pointer.v1');
  const expectedEnvelopePath = path.posix.join('envelopes', `${pointer.contentSetDigest}.json`);
  if (pointer.envelopePath !== expectedEnvelopePath) {
    throw new EngineInputError('engine artifact pointer selects a non-content-addressed envelope path', {
      code: 'engine-pointer-envelope',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const envelopePath = path.join(storeRoot, ...expectedEnvelopePath.split('/'));
  const envelope = readSelfDigestedJson(envelopePath, 'engine artifact envelope', 'superdoc-artifact-envelope.v1');
  if (envelope.digest !== pointer.envelopeDigest || envelope.contentSetDigest !== pointer.contentSetDigest) {
    throw new EngineInputError('engine artifact pointer does not match its envelope', {
      code: 'engine-pointer-envelope',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const envelopeComponents = envelope.components;
  if (envelopeComponents !== null && envelopeComponents !== undefined && !isUnknownArray(envelopeComponents)) {
    throw new TypeError('envelope.components?.map is not a function');
  }
  const components = new Map<unknown, unknown>(
    envelopeComponents?.map((component): [unknown, unknown] => [memberOf(component, 'id'), component]) ?? [],
  );
  const receiptComponent = components.get('receipt');
  if (!fieldOf(receiptComponent, 'objectDigest')) {
    throw new EngineInputError('engine artifact envelope has no receipt component', {
      code: 'engine-pointer-receipt',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const listedComponents = envelopeComponents ?? [];
  const objectRoot = (component: unknown): string => {
    const objectDigest = fieldOf(component, 'objectDigest');
    if (
      !objectDigest ||
      typeof objectDigest !== 'string' ||
      fieldOf(component, 'objectPath') !== path.posix.join('objects', objectDigest)
    ) {
      throw new EngineInputError('engine artifact envelope contains an invalid component path', {
        code: 'engine-pointer-component',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
    const root = path.join(storeRoot, 'objects', objectDigest);
    if (hashArtifactStoreObject(root) !== objectDigest) {
      throw new EngineInputError(`immutable engine object ${objectDigest} failed exact-tree verification`, {
        code: 'engine-pointer-object',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
    return root;
  };
  if (components.size !== listedComponents.length) {
    throw new EngineInputError('engine artifact envelope contains duplicate component ids', {
      code: 'engine-pointer-component',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  for (const component of listedComponents) objectRoot(component);
  const receipt = readEngineProducerReceiptFile(
    path.join(objectRoot(receiptComponent), 'engine-producer-receipt.json'),
  );
  const surfaceRoots: Record<string, string> = {};
  for (const [surface] of entriesOf(receipt.surfaces ?? {})) {
    const component = components.get(surface);
    if (!component) {
      throw new EngineInputError(`engine artifact envelope has no ${surface} component sealed by its receipt`, {
        code: 'engine-pointer-component',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
    surfaceRoots[surface] = objectRoot(component);
  }
  const runtimeRoots: Record<string, string> = Object.create(null);
  for (const [id, output] of entriesOf(receipt.runtimeOutputs ?? {})) {
    resolveEngineRuntimeOutputRoot(v2Root, id, fieldOf(output, 'destination'));
    const component = components.get(id);
    if (!component) {
      throw new EngineInputError(`engine artifact envelope has no ${id} runtime component sealed by its receipt`, {
        code: 'engine-pointer-component',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
    runtimeRoots[id] = objectRoot(component);
  }
  return { receipt, surfaceRoots, runtimeRoots, pointer: { ...pointer, envelope } };
}

function resolveEngineRuntimeOutputRoot(v2Root: string, id: unknown, destination: unknown): string {
  if (
    typeof id !== 'string' ||
    !isEngineRuntimeOutputDestination(id, destination) ||
    typeof destination !== 'string' ||
    destination.length === 0 ||
    destination.includes('\\') ||
    path.posix.isAbsolute(destination) ||
    path.posix.normalize(destination) !== destination ||
    destination === '.' ||
    destination.startsWith('../')
  ) {
    throw new EngineInputError(`engine producer receipt has an invalid destination for runtime output ${id}`, {
      code: 'engine-receipt-runtime-output',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const root = path.resolve(v2Root, ...destination.split('/'));
  const relative = path.relative(v2Root, root);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new EngineInputError(`engine runtime output ${id} resolves outside the engine root`, {
      code: 'engine-receipt-runtime-output',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  return root;
}

export function readEngineProducerReceipt(v2Root: string): SelfDigestedRecord {
  return readEngineProducerSelection(v2Root).receipt;
}

export function normalizeExactEngineVersion(
  specifier: unknown,
  { label = 'engine dependency' }: { label?: string } = {},
): string {
  if (typeof specifier !== 'string' || specifier.length === 0) {
    throw new EngineInputError(`${label} specifier is missing`, { code: 'engine-version-spec' });
  }
  const version = specifier.startsWith('workspace:') ? specifier.slice('workspace:'.length) : specifier;
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new EngineInputError(`${label} must pin an exact version; got ${JSON.stringify(specifier)}`, {
      code: 'engine-version-spec',
    });
  }
  return version;
}

export function readDeclaredEngineVersion(superdocPackageRoot: string): string {
  const manifestPath = path.join(superdocPackageRoot, 'package.json');
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const specifier = fieldOf(memberOf(manifest, 'dependencies'), ENGINE_PACKAGE_NAME);
  return normalizeExactEngineVersion(specifier, { label: `${manifestPath} dependencies.${ENGINE_PACKAGE_NAME}` });
}

function verifyManifestFile(surfaceRoot: string, surfaceLabel: string): Record<string, unknown> {
  const manifestPath = path.join(surfaceRoot, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new EngineInputError(`${surfaceLabel} has no manifest.json`, {
      code: 'engine-manifest-missing',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (
    memberOf(manifest, 'schemaVersion') !== 1 ||
    memberOf(manifest, 'packageName') !== ENGINE_PACKAGE_NAME ||
    !isRecord(manifest)
  ) {
    throw new EngineInputError(`${surfaceLabel} manifest.json has an unsupported schema or package name`, {
      code: 'engine-manifest-schema',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  if (!fieldOf(manifest.protection, 'obfuscatedSetSha256') && !fieldOf(manifest.protection, 'contentSetSha256')) {
    throw new EngineInputError(`${surfaceLabel} manifest.json records no protection metadata`, {
      code: 'engine-manifest-protection',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  return manifest;
}

export function verifyEngineSurface(
  surfaceRoot: string,
  surfaceLabel: string,
): { manifest: Record<string, unknown>; tree: EngineTreeHash } {
  if (!existsSync(surfaceRoot)) {
    throw new EngineInputError(`${surfaceLabel} does not exist at ${surfaceRoot}`, {
      code: 'engine-surface-missing',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const manifest = verifyManifestFile(surfaceRoot, surfaceLabel);
  const tree = hashEngineTree(surfaceRoot);
  const byPath = new Map(tree.files.map((file) => [file.path, file]));
  const problems: string[] = [];
  for (const entry of iterableArray(manifest.files, 'manifest.files')) {
    const entryPath = memberOf(entry, 'path');
    const actual = typeof entryPath === 'string' ? byPath.get(entryPath) : undefined;
    if (!actual) problems.push(`missing: ${entryPath}`);
    else if (actual.sha256 !== memberOf(entry, 'sha256')) problems.push(`changed: ${entryPath}`);
    if (typeof entryPath === 'string') byPath.delete(entryPath);
  }
  byPath.delete('manifest.json');
  for (const stray of byPath.keys()) problems.push(`unexpected: ${stray}`);
  if (problems.length > 0) {
    throw new EngineInputError(
      `${surfaceLabel} does not match its manifest (${problems.length} problem(s)):\n  ${problems.slice(0, 20).join('\n  ')}${problems.length > 20 ? '\n  ...' : ''}`,
      { code: 'engine-surface-mismatch', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
  return { manifest, tree };
}

export function verifyPreparedEngine({
  v2Root,
  expectedVersion,
  surfaces = ['dist'],
  expectedReceiptDigest = null,
  currentInputIdentity = null,
  expectedBuildProfile = process.env.SUPERDOC_EVAL_FAST_BUILD === '1' ? 'eval-fast' : 'canonical',
}: VerifyPreparedEngineOptions) {
  const selection = readEngineProducerSelection(v2Root);
  const receipt = selection.receipt;
  if (expectedReceiptDigest && receipt.digest !== expectedReceiptDigest) {
    throw new EngineInputError(
      `engine producer receipt digest ${receipt.digest} does not match the orchestrator-expected digest ${expectedReceiptDigest}`,
      { code: 'engine-receipt-binding', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
  if (receipt.engineVersion !== expectedVersion) {
    throw new EngineInputError(
      `prepared engine version ${receipt.engineVersion} does not match the declared dependency ${expectedVersion}`,
      { code: 'engine-version-mismatch', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
  if (!ENGINE_BUILD_PROFILES.includes(expectedBuildProfile)) {
    throw new EngineInputError(`unsupported expected engine build profile: ${expectedBuildProfile}`, {
      code: 'engine-build-profile',
      remediation: ENGINE_PREPARE_COMMAND,
    });
  }
  const receiptBuildProfile = receipt.buildProfile ?? 'canonical';
  if (receiptBuildProfile !== expectedBuildProfile) {
    throw new EngineInputError(
      `prepared engine build profile ${receiptBuildProfile} does not match required profile ${expectedBuildProfile}`,
      { code: 'engine-build-profile', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
  if (currentInputIdentity) assertEngineInputIdentity(receipt.inputIdentity, currentInputIdentity);
  const enginePackage: unknown = JSON.parse(readFileSync(path.join(v2Root, 'package.json'), 'utf8'));
  const enginePackageVersion = memberOf(enginePackage, 'version');
  if (enginePackageVersion !== expectedVersion) {
    throw new EngineInputError(
      `superdoc/v2 package version ${enginePackageVersion} does not match the declared dependency ${expectedVersion}`,
      { code: 'engine-version-mismatch', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
  const verifiedSurfaces: Record<string, VerifiedEngineSurface> = {};
  for (const surface of surfaces) {
    const sealedDigest = fieldOf(fieldOf(receipt.surfaces, surface), 'digest');
    if (!sealedDigest) {
      throw new EngineInputError(`engine producer receipt does not seal surface ${surface}`, {
        code: 'engine-receipt-surface',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
    const surfaceRoot = selection.surfaceRoots[surface];
    if (!surfaceRoot) {
      throw new EngineInputError(`engine artifact selection does not contain surface ${surface}`, {
        code: 'engine-receipt-surface',
        remediation: ENGINE_PREPARE_COMMAND,
      });
    }
    const { manifest, tree } = verifyEngineSurface(surfaceRoot, `prepared engine ${surface}`);
    if (tree.digest !== sealedDigest) {
      throw new EngineInputError(
        `prepared engine ${surface} tree digest ${tree.digest} does not match its sealed producer receipt digest ${sealedDigest}. ` +
          'The output changed after the producer sealed it.',
        { code: 'engine-seal-mismatch', remediation: ENGINE_PREPARE_COMMAND },
      );
    }
    verifiedSurfaces[surface] = { root: surfaceRoot, digest: tree.digest, fileCount: tree.files.length, manifest };
  }
  return { mode: 'prepared' as const, engineVersion: receipt.engineVersion, receipt, surfaces: verifiedSurfaces };
}

export function findInstalledEngineRoot(packageRoot: string): string | null {
  let dir = packageRoot;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', ...ENGINE_PACKAGE_NAME.split('/'));
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const INSTALLED_REQUIRED_FILES = Object.freeze([
  'dist/docx-engine.es.js',
  'dist/collaboration-upgrade-engine.js',
  'dist/collaboration-worker.js',
  'dist/style.css',
  'dist/docx-engine.d.ts',
  'dist/collaboration-worker.d.ts',
  'dist/DOCX-ENGINE-LICENSE.md',
  'dist/NOTICE.md',
]);

export function verifyInstalledEngine({
  packageRoot,
  expectedVersion,
}: {
  packageRoot: string;
  expectedVersion: unknown;
}) {
  const engineRoot = findInstalledEngineRoot(packageRoot);
  if (!engineRoot) {
    throw new EngineInputError(`${ENGINE_PACKAGE_NAME} is not installed in any node_modules above ${packageRoot}`, {
      code: 'engine-not-installed',
      remediation: `install dependencies (pnpm install), or in an Orbit checkout run: ${ENGINE_PREPARE_COMMAND}`,
    });
  }
  if (existsSync(path.join(engineRoot, 'src', 'superdoc', 'index.ts'))) {
    throw new EngineInputError(
      `installed-engine resolution reached the private v2 workspace at ${engineRoot}. ` +
        'Use the prepared contract (default in Orbit) or install the packaged engine.',
      { code: 'engine-installed-private', remediation: ENGINE_PREPARE_COMMAND },
    );
  }
  const manifest: unknown = JSON.parse(readFileSync(path.join(engineRoot, 'package.json'), 'utf8'));
  const manifestName = memberOf(manifest, 'name');
  if (manifestName !== ENGINE_PACKAGE_NAME) {
    throw new EngineInputError(`installed engine package name is ${manifestName}`, { code: 'engine-installed-name' });
  }
  const manifestVersion = memberOf(manifest, 'version');
  if (manifestVersion !== expectedVersion) {
    throw new EngineInputError(
      `installed engine version ${manifestVersion} does not match the declared exact dependency ${expectedVersion}`,
      { code: 'engine-version-mismatch' },
    );
  }
  for (const relative of INSTALLED_REQUIRED_FILES) {
    if (!existsSync(path.join(engineRoot, ...relative.split('/')))) {
      throw new EngineInputError(`installed engine is missing ${relative}`, { code: 'engine-installed-shape' });
    }
  }
  const distManifestPath = path.join(engineRoot, 'dist', 'manifest.json');
  if (existsSync(distManifestPath)) {
    const distManifest: unknown = JSON.parse(readFileSync(distManifestPath, 'utf8'));
    const problems: string[] = [];
    for (const entry of iterableArray(memberOf(distManifest, 'files') ?? [], 'distManifest.files')) {
      const entryPath = stringMember(entry, 'path');
      const absolute = path.join(engineRoot, 'dist', ...entryPath.split('/'));
      if (!existsSync(absolute)) {
        problems.push(`missing: ${entryPath}`);
        continue;
      }
      if (sha256(readFileSync(absolute)) !== memberOf(entry, 'sha256')) problems.push(`changed: ${entryPath}`);
    }
    if (problems.length > 0) {
      throw new EngineInputError(
        `installed engine dist does not match its packaged manifest:\n  ${problems.slice(0, 20).join('\n  ')}`,
        { code: 'engine-installed-integrity' },
      );
    }
  }
  return { mode: 'installed' as const, engineRoot, engineVersion: manifestVersion };
}

export function resolveEngineInputContract({
  env = process.env,
  v2Root,
}: {
  env?: Record<string, string | undefined>;
  v2Root: string;
}): { mode: string; reason: string } {
  const requested = env[ENGINE_INPUT_ENV];
  if (requested !== undefined && !ENGINE_INPUT_MODES.includes(requested)) {
    throw new EngineInputError(
      `invalid ${ENGINE_INPUT_ENV}=${JSON.stringify(requested)}; expected one of ${ENGINE_INPUT_MODES.join(', ')}`,
      { code: 'engine-input-selection' },
    );
  }
  if (requested) return { mode: requested, reason: `explicit ${ENGINE_INPUT_ENV}=${requested}` };
  const privateV2SourceExists = existsSync(path.join(v2Root, 'src', 'superdoc', 'index.ts'));
  return privateV2SourceExists
    ? { mode: 'prepared', reason: 'private v2 workspace present (Orbit checkout default)' }
    : { mode: 'installed', reason: 'no private v2 workspace (public checkout default)' };
}
