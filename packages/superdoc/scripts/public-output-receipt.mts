import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import {
  ENGINE_EXPECTED_RECEIPT_DIGEST_ENV,
  canonicalJson,
  hashSourceInputClosure,
  observeEngineInputIdentity,
  readDeclaredEngineVersion,
  resolveEngineInputContract,
  verifyInstalledEngine,
  verifyPreparedEngine,
} from '../../../scripts/engine-prepared-input.mts';
import {
  ARTIFACT_ENVELOPE_SCHEMA,
  ARTIFACT_POINTER_SCHEMA,
  ARTIFACT_TREE_SCHEMA,
  artifactCanonicalSha256,
  computeArtifactContentSetDigest,
} from '../../../scripts/superdoc-artifact-store.mts';
import { isObjectRecord } from '../src/helpers/object-guards.ts';

export const PUBLIC_OUTPUT_RECEIPT_SCHEMA = 'superdoc-public-producer-receipt.v1';

export type PublicSurface = 'npm' | 'cdn';

const SURFACE_DIRECTORIES = Object.freeze({ npm: 'dist', cdn: 'dist-cdn' });
const SURFACE_NAMES: readonly PublicSurface[] = Object.freeze(['npm', 'cdn']);
const PUBLIC_SOURCE_IDENTITY_SCHEMA = 'superdoc-public-source-identity.v2';
const PUBLIC_BUILD_RECIPE_SCHEMA = 'superdoc-public-build-recipe.v1';
export type PublicRecord = Record<string, unknown>;

export interface PublicSurfaceSeal {
  directory: string;
  digest: string;
  fileCount: number;
  sizeBytes: number;
}

export interface PublicTreeFile {
  path: string;
  sha256: string;
  sizeBytes: number;
}

export interface PublicTreeIdentity {
  files: PublicTreeFile[];
  digest: string;
  fileCount: number;
  sizeBytes: number;
}

interface GitSourceIdentityBody {
  schema: string;
  mode: 'git';
  headSha: string;
  trackedDiffSha256: string;
  untracked: PublicTreeFile[];
}

interface ContentSourceIdentityBody {
  schema: string;
  mode: 'content';
  contentDigest: string;
  fileCount: number;
  sizeBytes: number;
}

export type PublicSourceIdentity = (GitSourceIdentityBody | ContentSourceIdentityBody) & { digest: string };

export type PublicEngineInput =
  | { mode: 'prepared'; engineVersion: string; producerReceiptDigest: string; distDigest: string }
  | { mode: 'installed'; engineVersion: string; packageManifestSha256: string; distDigest: string };

export type PublicSurfaceRoots = Partial<Record<PublicSurface, string>>;

export interface PublicOutputSelection {
  receipt: PublicRecord;
  receiptPath: string;
  surfaceRoots: Record<string, string>;
  pointer: PublicRecord | null;
}

export interface WritePublicOutputReceiptOptions {
  packageRoot: string;
  v2Root?: string;
  surfaces: unknown;
  env?: NodeJS.ProcessEnv;
  engineInput?: unknown;
  sourceIdentity?: unknown;
  surfaceRoot?: string;
  surfaceRoots?: PublicSurfaceRoots | null;
  receiptPath?: string;
}

export interface VerifyPublicOutputReceiptOptions {
  packageRoot: string;
  v2Root?: string;
  requiredSurfaces: unknown;
  env?: NodeJS.ProcessEnv;
  surfaceRoot?: string;
  surfaceRoots?: PublicSurfaceRoots | null;
  receiptPath?: string;
  verifyEngineInput?: boolean;
}

const HEX_64 = /^[a-f0-9]{64}$/u;

function isPublicSurface(value: unknown): value is PublicSurface {
  return value === 'npm' || value === 'cdn';
}

function matchesText(pattern: RegExp, value: unknown): boolean {
  return pattern.test(String(value ?? ''));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function preparedDistIdentity(surfaces: unknown): { root: string; digest: string } {
  const dist = isObjectRecord(surfaces) ? surfaces.dist : undefined;
  if (!isObjectRecord(dist) || typeof dist.root !== 'string' || typeof dist.digest !== 'string') {
    throw new PublicOutputReceiptError(
      'prepared engine verification returned no dist surface',
      'public-output-engine-input',
    );
  }
  return { root: dist.root, digest: dist.digest };
}

export class PublicOutputReceiptError extends Error {
  readonly code: string;

  constructor(message: string, code = 'public-output-receipt') {
    super(message);
    this.name = 'PublicOutputReceiptError';
    this.code = code;
  }
}

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function sha256Canonical(value: unknown): string {
  return sha256(canonicalJson(value));
}

function compareUtf8(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

function gitFailure(args: string[], stderr: string | Buffer | null): PublicOutputReceiptError {
  return new PublicOutputReceiptError(
    `cannot establish public source identity: git ${args.join(' ')} failed (${String(stderr ?? '').trim()})`,
    'public-output-source-identity',
  );
}

function runGit(repoRoot: string, args: string[]): string {
  const result = spawnSync('git', ['-C', repoRoot, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw gitFailure(args, result.stderr);
  return result.stdout;
}

function runGitBytes(repoRoot: string, args: string[]): Buffer {
  const result = spawnSync('git', ['-C', repoRoot, ...args], {
    encoding: null,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw gitFailure(args, result.stderr);
  return result.stdout;
}

function resolveGitRoot(packageRoot: string): string | null {
  const result = spawnSync('git', ['-C', packageRoot, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (result.error || result.status !== 0) return null;
  return path.resolve(result.stdout.trim());
}

function publicInputPaths(packageRoot: string, repoRoot: string): string[] {
  const publicRoot = path.resolve(realpathSync(packageRoot), '../..');
  const publicRelative = path.relative(repoRoot, publicRoot);
  if (publicRelative === '..' || publicRelative.startsWith(`..${path.sep}`) || path.isAbsolute(publicRelative)) {
    throw new PublicOutputReceiptError(
      `public package root is outside its git worktree: ${packageRoot}`,
      'public-output-source-identity',
    );
  }
  const inputs = new Set(['package.json', 'pnpm-lock.yaml', publicRelative || '.']);
  const wrapperRoot = path.dirname(publicRoot);
  const wrapperRelative = path.relative(repoRoot, wrapperRoot);
  if (
    publicRelative &&
    wrapperRelative !== '..' &&
    !wrapperRelative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(wrapperRelative)
  ) {
    inputs.add(path.join(wrapperRelative, 'package.json'));
    inputs.add(path.join(wrapperRelative, 'pnpm-lock.yaml'));
  }
  return [...inputs].map((entry) => entry.split(path.sep).join('/'));
}

export function observePublicSourceIdentity({
  packageRoot,
  repoRoot = null,
}: {
  packageRoot: string;
  repoRoot?: string | null;
}): PublicSourceIdentity {
  const gitRoot = resolveGitRoot(repoRoot ?? packageRoot);
  if (!gitRoot) {
    const publicRoot = path.resolve(realpathSync(packageRoot), '../..');
    const privateV2Source = path.resolve(publicRoot, '../v2/src/superdoc/index.ts');
    const contentRoot = realpathSync(
      repoRoot ?? (existsSync(privateV2Source) ? path.resolve(publicRoot, '../..') : publicRoot),
    );
    const closure = hashSourceInputClosure({
      root: contentRoot,
      inputPaths: publicInputPaths(packageRoot, contentRoot),
      label: 'public',
    });
    const body: ContentSourceIdentityBody = {
      schema: PUBLIC_SOURCE_IDENTITY_SCHEMA,
      mode: 'content',
      contentDigest: closure.digest,
      fileCount: closure.fileCount,
      sizeBytes: closure.sizeBytes,
    };
    return { ...body, digest: sha256Canonical(body) };
  }
  const gitRepoRoot = realpathSync(gitRoot);
  const inputPaths = publicInputPaths(packageRoot, gitRepoRoot);
  const headSha = runGit(gitRepoRoot, ['rev-parse', 'HEAD']).trim();
  const trackedDiff = runGitBytes(gitRepoRoot, ['diff', '--binary', 'HEAD', '--', ...inputPaths]);
  const untrackedOutput = runGit(gitRepoRoot, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    ...inputPaths,
  ]);
  const untracked = untrackedOutput
    .split('\0')
    .filter(Boolean)
    .sort(compareUtf8)
    .map((relative) => {
      const absolute = path.resolve(gitRepoRoot, relative);
      const info = lstatSync(absolute, { throwIfNoEntry: false });
      if (!info?.isFile() || info.isSymbolicLink()) {
        throw new PublicOutputReceiptError(
          `unexpected untracked public input entry: ${relative}`,
          'public-output-source-identity',
        );
      }
      const bytes = readFileSync(absolute);
      return { path: relative.split(path.sep).join('/'), sha256: sha256(bytes), sizeBytes: bytes.byteLength };
    });
  const body: GitSourceIdentityBody = {
    schema: PUBLIC_SOURCE_IDENTITY_SCHEMA,
    mode: 'git',
    headSha,
    trackedDiffSha256: sha256(trackedDiff),
    untracked,
  };
  return { ...body, digest: sha256Canonical(body) };
}

function isNonNegativeSafeInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function normalizePublicSourceIdentity(identity: unknown): PublicRecord {
  if (!isObjectRecord(identity)) {
    throw new PublicOutputReceiptError('public source identity has an invalid shape', 'public-output-source-identity');
  }
  const validGitIdentity =
    identity.mode === 'git' &&
    matchesText(/^[a-f0-9]{40,64}$/u, identity.headSha) &&
    matchesText(HEX_64, identity.trackedDiffSha256) &&
    Array.isArray(identity.untracked);
  const validContentIdentity =
    identity.mode === 'content' &&
    matchesText(HEX_64, identity.contentDigest) &&
    isNonNegativeSafeInteger(identity.fileCount) &&
    isNonNegativeSafeInteger(identity.sizeBytes);
  if (identity.schema !== PUBLIC_SOURCE_IDENTITY_SCHEMA || (!validGitIdentity && !validContentIdentity)) {
    throw new PublicOutputReceiptError('public source identity has an invalid shape', 'public-output-source-identity');
  }
  const { digest, ...body } = identity;
  if (!matchesText(HEX_64, digest) || digest !== sha256Canonical(body)) {
    throw new PublicOutputReceiptError(
      'public source identity failed its self-digest check',
      'public-output-source-identity',
    );
  }
  return identity;
}

function publicBuildRecipe(surfaces: readonly string[]) {
  const body = {
    schema: PUBLIC_BUILD_RECIPE_SCHEMA,
    surfaces,
    outputIdentity: 'sorted-path-sha256-exact-tree.v1',
    engineInputContract: 'verified-installed-or-prepared.v1',
    toolchain: { node: process.version },
  };
  return { ...body, digest: sha256Canonical(body) };
}

function assertPlainFile(filePath: string, label: string): void {
  const stat = lstatSync(filePath, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.isSymbolicLink()) {
    throw new PublicOutputReceiptError(`${label} must be a regular file: ${filePath}`, 'public-output-file');
  }
}

export function hashPublicTree(root: string): PublicTreeIdentity {
  const rootStat = lstatSync(root, { throwIfNoEntry: false });
  if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) {
    throw new PublicOutputReceiptError(`public output tree must be a regular directory: ${root}`, 'public-output-tree');
  }

  const relativeFiles: string[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new PublicOutputReceiptError(
          `public output tree contains a symlink: ${absolute}`,
          'public-output-symlink',
        );
      }
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile()) relativeFiles.push(path.relative(root, absolute).split(path.sep).join('/'));
      else {
        throw new PublicOutputReceiptError(
          `public output tree contains an unsupported filesystem entry: ${absolute}`,
          'public-output-entry',
        );
      }
    }
  };
  walk(root);

  const files = relativeFiles.sort(compareUtf8).map((relative) => {
    const data = readFileSync(path.join(root, ...relative.split('/')));
    return { path: relative, sha256: sha256(data), sizeBytes: data.byteLength };
  });
  return {
    files,
    digest: sha256Canonical(files),
    fileCount: files.length,
    sizeBytes: files.reduce((total, file) => total + file.sizeBytes, 0),
  };
}

export function sealPublicArtifactObject(root: string) {
  const rootState = lstatSync(root, { throwIfNoEntry: false });
  if (!rootState?.isDirectory() || rootState.isSymbolicLink()) {
    throw new PublicOutputReceiptError(
      `public artifact object must be a regular directory: ${root}`,
      'public-output-selection',
    );
  }
  const directories: string[] = [];
  const files: PublicTreeFile[] = [];
  const walk = (directory: string, relativeParent = ''): void => {
    const entries = readdirSync(directory, { withFileTypes: true }).sort((left, right) =>
      compareUtf8(left.name, right.name),
    );
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      const relative = relativeParent ? path.posix.join(relativeParent, entry.name) : entry.name;
      const state = lstatSync(absolute);
      if (state.isSymbolicLink()) {
        throw new PublicOutputReceiptError(
          `public artifact object contains a symlink: ${absolute}`,
          'public-output-selection',
        );
      }
      if (state.isDirectory()) {
        directories.push(relative);
        walk(absolute, relative);
      } else if (state.isFile()) {
        files.push({ path: relative, sha256: sha256(readFileSync(absolute)), sizeBytes: state.size });
      } else {
        throw new PublicOutputReceiptError(
          `public artifact object contains an unsupported filesystem entry: ${absolute}`,
          'public-output-selection',
        );
      }
    }
  };
  walk(root);
  directories.sort(compareUtf8);
  files.sort((left, right) => compareUtf8(left.path, right.path));
  const body = { schema: ARTIFACT_TREE_SCHEMA, directories, files };
  return {
    ...body,
    digest: artifactCanonicalSha256(body),
    fileCount: files.length,
    sizeBytes: files.reduce((total, file) => total + file.sizeBytes, 0),
  };
}

export function publicOutputReceiptPath(packageRoot: string): string {
  return path.join(packageRoot, 'build-receipts', 'public-producer-receipt.json');
}

export function publicArtifactStoreRoot(packageRoot: string): string {
  return path.join(packageRoot, '.build-artifacts', 'public');
}

function readSelfDigestedArtifactJson(filePath: string, label: string, schema: string): PublicRecord {
  const fileState = lstatSync(filePath, { throwIfNoEntry: false });
  if (!fileState?.isFile() || fileState.isSymbolicLink()) {
    throw new PublicOutputReceiptError(`${label} must be a regular file: ${filePath}`, 'public-output-selection');
  }
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new PublicOutputReceiptError(
      `${label} is not valid JSON: ${filePath} (${errorMessage(error)})`,
      'public-output-selection',
    );
  }
  if (!isObjectRecord(value) || value.schema !== schema) {
    throw new PublicOutputReceiptError(
      `${label} schema mismatch: expected ${schema}, got ${isObjectRecord(value) ? value.schema : undefined}`,
      'public-output-selection',
    );
  }
  const { digest, ...body } = value;
  if (!matchesText(HEX_64, digest) || digest !== artifactCanonicalSha256(body)) {
    throw new PublicOutputReceiptError(`${label} failed its self-digest check: ${filePath}`, 'public-output-selection');
  }
  return value;
}

function assertPathWithin(root: string, candidate: string, label: string): void {
  const relative = path.relative(root, candidate);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new PublicOutputReceiptError(`${label} escapes the public artifact store`, 'public-output-selection');
  }
}

export function readPublicOutputSelection({ packageRoot }: { packageRoot: string }): PublicOutputSelection {
  const storeRoot = publicArtifactStoreRoot(packageRoot);
  const pointerPath = path.join(storeRoot, 'pointers', 'current.json');
  if (!existsSync(pointerPath)) {
    const receiptPath = publicOutputReceiptPath(packageRoot);
    return {
      receipt: readPublicOutputReceipt({ packageRoot, receiptPath }),
      receiptPath,
      surfaceRoots: {
        npm: path.join(packageRoot, SURFACE_DIRECTORIES.npm),
        cdn: path.join(packageRoot, SURFACE_DIRECTORIES.cdn),
      },
      pointer: null,
    };
  }

  const pointer = readSelfDigestedArtifactJson(pointerPath, 'public artifact pointer', ARTIFACT_POINTER_SCHEMA);
  if (
    typeof pointer.generation !== 'number' ||
    !Number.isSafeInteger(pointer.generation) ||
    pointer.generation < 1 ||
    !matchesText(HEX_64, pointer.contentSetDigest) ||
    !matchesText(HEX_64, pointer.envelopeDigest) ||
    (pointer.previousPointerDigest !== null && !matchesText(HEX_64, pointer.previousPointerDigest))
  ) {
    throw new PublicOutputReceiptError('public artifact pointer has an invalid shape', 'public-output-selection');
  }
  const expectedEnvelopePath = path.posix.join('envelopes', `${pointer.contentSetDigest}.json`);
  const pointerEnvelopePath = pointer.envelopePath;
  if (typeof pointerEnvelopePath !== 'string' || pointerEnvelopePath !== expectedEnvelopePath) {
    throw new PublicOutputReceiptError(
      'public artifact pointer selects a non-content-addressed envelope path',
      'public-output-selection',
    );
  }
  const envelopePath = path.join(storeRoot, ...pointerEnvelopePath.split('/'));
  assertPathWithin(storeRoot, envelopePath, 'public artifact envelope');
  const envelope = readSelfDigestedArtifactJson(envelopePath, 'public artifact envelope', ARTIFACT_ENVELOPE_SCHEMA);
  if (envelope.digest !== pointer.envelopeDigest || envelope.contentSetDigest !== pointer.contentSetDigest) {
    throw new PublicOutputReceiptError(
      'public artifact pointer does not match its envelope',
      'public-output-selection',
    );
  }
  if (!Array.isArray(envelope.components) || envelope.components.length === 0) {
    throw new PublicOutputReceiptError('public artifact envelope has no components', 'public-output-selection');
  }
  const envelopeComponents: unknown[] = envelope.components;
  let computedContentSetDigest;
  try {
    computedContentSetDigest = computeArtifactContentSetDigest(envelopeComponents);
  } catch (error) {
    throw new PublicOutputReceiptError(
      `public artifact envelope has invalid components (${errorMessage(error)})`,
      'public-output-selection',
    );
  }
  if (computedContentSetDigest !== envelope.contentSetDigest) {
    throw new PublicOutputReceiptError(
      'public artifact envelope failed its content-set digest check',
      'public-output-selection',
    );
  }
  const components = new Map<string, PublicRecord>();
  for (const component of envelopeComponents) {
    const componentId = isObjectRecord(component) ? component.id : undefined;
    if (!isObjectRecord(component) || (componentId !== 'npm' && componentId !== 'cdn' && componentId !== 'receipt')) {
      throw new PublicOutputReceiptError(
        `public artifact envelope contains unsupported component ${componentId}`,
        'public-output-selection',
      );
    }
    if (components.has(componentId)) {
      throw new PublicOutputReceiptError(
        `public artifact envelope repeats component ${componentId}`,
        'public-output-selection',
      );
    }
    components.set(componentId, component);
  }
  const objectRoot = (component: PublicRecord, label: string): string => {
    const objectDigest = component.objectDigest;
    if (
      typeof objectDigest !== 'string' ||
      !HEX_64.test(objectDigest) ||
      component.objectPath !== path.posix.join('objects', objectDigest)
    ) {
      throw new PublicOutputReceiptError(
        `public artifact envelope has an invalid ${label} component path`,
        'public-output-selection',
      );
    }
    const root = path.join(storeRoot, 'objects', objectDigest);
    assertPathWithin(storeRoot, root, `public ${label} object`);
    const rootState = lstatSync(root, { throwIfNoEntry: false });
    if (!rootState?.isDirectory() || rootState.isSymbolicLink()) {
      throw new PublicOutputReceiptError(
        `public ${label} object must be an immutable directory: ${root}`,
        'public-output-selection',
      );
    }
    const objectSeal = sealPublicArtifactObject(root);
    if (objectSeal.digest !== objectDigest) {
      throw new PublicOutputReceiptError(
        `public ${label} object tree digest ${objectSeal.digest} does not match component ${objectDigest}`,
        'public-output-selection',
      );
    }
    return root;
  };

  const componentRoots = new Map<string, string>();
  for (const [id, component] of components) componentRoots.set(id, objectRoot(component, id));
  const receiptRoot = componentRoots.get('receipt');
  if (!receiptRoot) {
    throw new PublicOutputReceiptError('public artifact envelope has no receipt component', 'public-output-selection');
  }
  const receiptPath = path.join(receiptRoot, 'public-producer-receipt.json');
  const receipt = readPublicOutputReceipt({ packageRoot, receiptPath });
  const surfaceRoots: Record<string, string> = {};
  for (const surface of Object.keys(isObjectRecord(receipt.surfaces) ? receipt.surfaces : {})) {
    if (!isPublicSurface(surface)) {
      throw new PublicOutputReceiptError(
        `public producer receipt contains unsupported surface ${surface}`,
        'public-output-selection',
      );
    }
    const root = componentRoots.get(surface);
    if (!root) {
      throw new PublicOutputReceiptError(
        `public artifact envelope has no ${surface} component sealed by its receipt`,
        'public-output-selection',
      );
    }
    surfaceRoots[surface] = root;
  }
  return { receipt, receiptPath, surfaceRoots, pointer: { ...pointer, envelope } };
}

function normalizeSurfaces(surfaces: unknown, label: string): PublicSurface[] {
  if (!Array.isArray(surfaces) || surfaces.length === 0) {
    throw new PublicOutputReceiptError(`${label} must name at least one surface`, 'public-output-surface');
  }
  const requested: unknown[] = surfaces;
  const unique = [...new Set(requested)];
  for (const surface of unique) {
    if (!isPublicSurface(surface)) {
      throw new PublicOutputReceiptError(
        `${label} contains unsupported surface ${JSON.stringify(surface)}; expected npm or cdn`,
        'public-output-surface',
      );
    }
  }
  return SURFACE_NAMES.filter((surface) => unique.includes(surface));
}

function resolveSurfaceRoots({
  packageRoot,
  surfaceRoot = packageRoot,
  surfaceRoots = null,
  env = process.env,
}: {
  packageRoot: string;
  surfaceRoot?: string;
  surfaceRoots?: PublicSurfaceRoots | null;
  env?: NodeJS.ProcessEnv;
}): Record<PublicSurface, string> {
  const configured = {
    npm: env.SUPERDOC_PUBLIC_NPM_OUT_DIR,
    cdn: env.SUPERDOC_PUBLIC_CDN_OUT_DIR,
  };
  const rootFor = (surface: PublicSurface): string => {
    const explicit = surfaceRoots?.[surface];
    const root = explicit ?? configured[surface] ?? path.join(surfaceRoot, SURFACE_DIRECTORIES[surface]);
    return path.resolve(root);
  };
  return { npm: rootFor('npm'), cdn: rootFor('cdn') };
}

function readPackageIdentity(packageRoot: string) {
  const manifestPath = path.join(packageRoot, 'package.json');
  assertPlainFile(manifestPath, 'SuperDoc source manifest');
  const bytes = readFileSync(manifestPath);
  let manifest: unknown;
  try {
    manifest = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    throw new PublicOutputReceiptError(
      `SuperDoc source manifest is not valid JSON: ${manifestPath} (${errorMessage(error)})`,
      'public-output-package-manifest',
    );
  }
  if (!isObjectRecord(manifest) || manifest.name !== 'superdoc' || typeof manifest.version !== 'string') {
    throw new PublicOutputReceiptError(
      `SuperDoc source manifest has an unsupported name or version: ${manifestPath}`,
      'public-output-package-manifest',
    );
  }
  return { name: manifest.name, version: manifest.version, manifestSha256: sha256(bytes) };
}

function isHex64(value: unknown): value is string {
  return typeof value === 'string' && HEX_64.test(value);
}

export function normalizeEngineInput(value: unknown): PublicEngineInput {
  if (!isObjectRecord(value)) {
    throw new PublicOutputReceiptError('engine input identity is missing', 'public-output-engine-input');
  }
  if (value.mode === 'prepared') {
    const { engineVersion, producerReceiptDigest, distDigest } = value;
    if (typeof engineVersion !== 'string' || !isHex64(producerReceiptDigest) || !isHex64(distDigest)) {
      throw new PublicOutputReceiptError('prepared engine input identity is incomplete', 'public-output-engine-input');
    }
    return {
      mode: 'prepared',
      engineVersion,
      producerReceiptDigest,
      distDigest,
    };
  }
  if (value.mode === 'installed') {
    const { engineVersion, packageManifestSha256, distDigest } = value;
    if (typeof engineVersion !== 'string' || !isHex64(packageManifestSha256) || !isHex64(distDigest)) {
      throw new PublicOutputReceiptError('installed engine input identity is incomplete', 'public-output-engine-input');
    }
    return {
      mode: 'installed',
      engineVersion,
      packageManifestSha256,
      distDigest,
    };
  }
  throw new PublicOutputReceiptError(
    `unsupported engine input mode ${JSON.stringify(value.mode)}`,
    'public-output-engine-input',
  );
}

function expectedProducerReceiptDigest(expectedIdentity: unknown, env: NodeJS.ProcessEnv): string | null {
  if (isObjectRecord(expectedIdentity) && expectedIdentity.mode === 'prepared') {
    const digest = expectedIdentity.producerReceiptDigest;
    return typeof digest === 'string' ? digest : null;
  }
  return env[ENGINE_EXPECTED_RECEIPT_DIGEST_ENV] ?? null;
}

export function observePublicEngineInput({
  packageRoot,
  v2Root,
  env = process.env,
  expectedIdentity = null,
}: {
  packageRoot: string;
  v2Root: string;
  env?: NodeJS.ProcessEnv;
  expectedIdentity?: unknown;
}): PublicEngineInput {
  if (env.SUPERDOC_V2_RUNTIME_MODE === 'source') {
    throw new PublicOutputReceiptError(
      'source-mode public output is a development surface and cannot be sealed for packing',
      'public-output-source-mode',
    );
  }
  const expectedVersion = readDeclaredEngineVersion(packageRoot);
  const contract = resolveEngineInputContract({ env, v2Root });
  let identity: PublicEngineInput;
  if (contract.mode === 'prepared') {
    const verified = verifyPreparedEngine({
      v2Root,
      expectedVersion,
      surfaces: ['dist'],
      expectedReceiptDigest: expectedProducerReceiptDigest(expectedIdentity, env),
      currentInputIdentity: observeEngineInputIdentity({ v2Root }),
      expectedBuildProfile: env.SUPERDOC_EVAL_FAST_BUILD === '1' ? 'eval-fast' : 'canonical',
    });
    identity = {
      mode: 'prepared',
      engineVersion: expectedVersion,
      producerReceiptDigest: verified.receipt.digest,
      distDigest: preparedDistIdentity(verified.surfaces).digest,
    };
  } else {
    const verified = verifyInstalledEngine({ packageRoot, expectedVersion });
    const manifestPath = path.join(verified.engineRoot, 'package.json');
    assertPlainFile(manifestPath, 'installed engine manifest');
    identity = {
      mode: 'installed',
      engineVersion: expectedVersion,
      packageManifestSha256: sha256(readFileSync(manifestPath)),
      distDigest: hashPublicTree(path.join(verified.engineRoot, 'dist')).digest,
    };
  }
  const normalized = normalizeEngineInput(identity);
  if (expectedIdentity && canonicalJson(normalized) !== canonicalJson(normalizeEngineInput(expectedIdentity))) {
    throw new PublicOutputReceiptError(
      'the current engine input does not match the engine identity sealed by the public producer receipt',
      'public-output-engine-binding',
    );
  }
  return normalized;
}

function withReceiptDigest<T extends object>(unsigned: T): T & { digest: string } {
  return { ...unsigned, digest: sha256Canonical(unsigned) };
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

export function invalidatePublicOutputReceipt({
  packageRoot,
  receiptPath = publicOutputReceiptPath(packageRoot),
}: {
  packageRoot: string;
  receiptPath?: string;
}): string {
  rmSync(receiptPath, { force: true });
  return receiptPath;
}

export function writePublicOutputReceipt({
  packageRoot,
  v2Root = path.resolve(packageRoot, '../../../v2'),
  surfaces,
  env = process.env,
  engineInput = null,
  sourceIdentity = null,
  surfaceRoot = packageRoot,
  surfaceRoots = null,
  receiptPath = publicOutputReceiptPath(packageRoot),
}: WritePublicOutputReceiptOptions) {
  const selectedSurfaces = normalizeSurfaces(surfaces, 'surfaces');
  const roots = resolveSurfaceRoots({ packageRoot, surfaceRoot, surfaceRoots, env });
  const packageIdentity = readPackageIdentity(packageRoot);
  const currentSourceIdentity = observePublicSourceIdentity({ packageRoot });
  const sealedSourceIdentity = sourceIdentity ? normalizePublicSourceIdentity(sourceIdentity) : currentSourceIdentity;
  if (canonicalJson(sealedSourceIdentity) !== canonicalJson(currentSourceIdentity)) {
    throw new PublicOutputReceiptError(
      'public source inputs changed while the public outputs were being built',
      'public-output-source-race',
    );
  }
  const observedEngineInput = engineInput
    ? normalizeEngineInput(engineInput)
    : observePublicEngineInput({ packageRoot, v2Root, env });
  const sealedSurfaces: Record<string, PublicSurfaceSeal> = {};
  for (const surface of selectedSurfaces) {
    const tree = hashPublicTree(roots[surface]);
    sealedSurfaces[surface] = {
      directory: SURFACE_DIRECTORIES[surface],
      digest: tree.digest,
      fileCount: tree.fileCount,
      sizeBytes: tree.sizeBytes,
    };
  }
  const receipt = withReceiptDigest({
    schema: PUBLIC_OUTPUT_RECEIPT_SCHEMA,
    package: packageIdentity,
    sourceIdentity: sealedSourceIdentity,
    recipe: publicBuildRecipe(selectedSurfaces),
    target: selectedSurfaces.length === SURFACE_NAMES.length ? 'all' : selectedSurfaces[0],
    engineInput: observedEngineInput,
    surfaces: sealedSurfaces,
    toolchain: { node: process.version },
    createdAtIso: new Date().toISOString(),
  });
  writeJsonAtomic(receiptPath, receipt);
  return { filePath: receiptPath, receipt };
}

export function readPublicOutputReceipt({
  packageRoot,
  receiptPath = publicOutputReceiptPath(packageRoot),
}: {
  packageRoot: string;
  receiptPath?: string;
}): PublicRecord {
  if (!existsSync(receiptPath)) {
    throw new PublicOutputReceiptError(
      `no public producer receipt at ${receiptPath}; run the complete public build before packing`,
      'public-output-receipt-missing',
    );
  }
  let receipt: unknown;
  try {
    receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
  } catch (error) {
    throw new PublicOutputReceiptError(
      `public producer receipt is unreadable: ${receiptPath} (${errorMessage(error)})`,
      'public-output-receipt-corrupt',
    );
  }
  if (!isObjectRecord(receipt) || receipt.schema !== PUBLIC_OUTPUT_RECEIPT_SCHEMA) {
    throw new PublicOutputReceiptError(
      `public producer receipt schema mismatch: expected ${PUBLIC_OUTPUT_RECEIPT_SCHEMA}, got ${isObjectRecord(receipt) ? receipt.schema : undefined}`,
      'public-output-receipt-schema',
    );
  }
  const { digest, ...unsigned } = receipt;
  if (digest !== sha256Canonical(unsigned)) {
    throw new PublicOutputReceiptError(
      `public producer receipt failed its self-digest check: ${receiptPath}`,
      'public-output-receipt-digest',
    );
  }
  return receipt;
}

export function verifyPublicOutputReceipt({
  packageRoot,
  v2Root = path.resolve(packageRoot, '../../../v2'),
  requiredSurfaces,
  env = process.env,
  surfaceRoot = packageRoot,
  surfaceRoots = null,
  receiptPath = publicOutputReceiptPath(packageRoot),
  verifyEngineInput = true,
}: VerifyPublicOutputReceiptOptions): PublicRecord {
  const selectedSurfaces = normalizeSurfaces(requiredSurfaces, 'requiredSurfaces');
  const receipt = readPublicOutputReceipt({ packageRoot, receiptPath });
  const currentPackage = readPackageIdentity(packageRoot);
  if (canonicalJson(receipt.package) !== canonicalJson(currentPackage)) {
    throw new PublicOutputReceiptError(
      'the public producer receipt does not match the current SuperDoc package manifest',
      'public-output-package-binding',
    );
  }
  const currentSourceIdentity = observePublicSourceIdentity({ packageRoot });
  if (canonicalJson(receipt.sourceIdentity) !== canonicalJson(currentSourceIdentity)) {
    throw new PublicOutputReceiptError(
      'the public producer receipt does not match the current public source inputs',
      'public-output-source-binding',
    );
  }
  const receiptSurfaces = isObjectRecord(receipt.surfaces) ? receipt.surfaces : {};
  const expectedRecipe = publicBuildRecipe(Object.keys(receiptSurfaces).filter(isPublicSurface));
  if (canonicalJson(receipt.recipe) !== canonicalJson(expectedRecipe)) {
    throw new PublicOutputReceiptError(
      'the public producer receipt uses a different build recipe',
      'public-output-recipe-binding',
    );
  }
  const roots = resolveSurfaceRoots({ packageRoot, surfaceRoot, surfaceRoots, env });
  for (const surface of selectedSurfaces) {
    const sealed = receiptSurfaces[surface];
    if (
      !isObjectRecord(sealed) ||
      sealed.directory !== SURFACE_DIRECTORIES[surface] ||
      !matchesText(HEX_64, sealed.digest)
    ) {
      throw new PublicOutputReceiptError(
        `public producer receipt does not seal required surface ${surface}`,
        'public-output-receipt-surface',
      );
    }
    const tree = hashPublicTree(roots[surface]);
    if (tree.digest !== sealed.digest || tree.fileCount !== sealed.fileCount || tree.sizeBytes !== sealed.sizeBytes) {
      throw new PublicOutputReceiptError(
        `public ${surface} output does not match its producer receipt; the tree changed after it was sealed`,
        'public-output-seal-mismatch',
      );
    }
  }
  if (verifyEngineInput) {
    observePublicEngineInput({ packageRoot, v2Root, env, expectedIdentity: receipt.engineInput });
  } else {
    normalizeEngineInput(receipt.engineInput);
  }
  return receipt;
}
