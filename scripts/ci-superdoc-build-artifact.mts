#!/usr/bin/env node

import { createHash, randomBytes } from 'node:crypto';
import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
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
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

import {
  assertEngineInputIdentity,
  canonicalJson,
  ENGINE_PRODUCER_RECEIPT_SCHEMA,
  hashEngineTree,
  observeEngineInputIdentity,
  readEngineProducerSelection,
} from './engine-prepared-input.mts';
import { ARTIFACT_TREE_SCHEMA, artifactCanonicalSha256, canonicalArtifactJson } from './superdoc-artifact-store.mts';
import {
  type PublicEngineInput,
  type PublicRecord,
  normalizeEngineInput,
  readPublicOutputSelection,
  sealPublicArtifactObject,
  verifyPublicOutputReceipt,
} from '../packages/superdoc/scripts/public-output-receipt.mts';
import { type EngineConsumerReceipt, verifyEngineConsumerArtifact } from './ci-docx-engine-artifact.mts';
import {
  ENGINE_NATIVE_RUNTIME_ID,
  ENGINE_NATIVE_RUNTIME_DESTINATION,
  isEngineRuntimeOutputDestination,
} from './engine-native-runtime.mts';
import { isRecord } from './lib/object-guards.mts';

export const CI_SUPERDOC_BUILD_ARTIFACT_SCHEMA = 'superdoc-ci-build-artifact.v2';
export const CI_SUPERDOC_BUILD_ARCHIVE_SCHEMA = 'superdoc-ci-build-archive.v2';
export const CI_SUPERDOC_MATERIALIZATION_SCHEMA = 'superdoc-ci-build-materialization.v2';

type JsonRecord = Record<string, unknown>;

type Checkpoint = (name: string) => void;

interface ComponentSpec {
  readonly id: string;
  readonly payloadPath: string;
  readonly destination: string;
}

interface TreeFile {
  path: string;
  sha256: string;
  sizeBytes: number;
}

interface CollectedFile extends TreeFile {
  bytes: Buffer;
}

interface ArtifactTree {
  schema: string;
  directories: string[];
  files: TreeFile[];
  digest: string;
  fileCount: number;
  sizeBytes: number;
}

interface CollectedTree {
  tree: ArtifactTree;
  files: CollectedFile[];
}

interface PackedComponent {
  spec: ComponentSpec;
  collected: CollectedTree;
}

interface RuntimeOutput extends JsonRecord {
  digest: string;
  fileCount: number;
  sizeBytes: number;
  destination: string;
}

export interface EngineProducerReceipt extends JsonRecord {
  schema: typeof ENGINE_PRODUCER_RECEIPT_SCHEMA;
  digest: string;
  runtimeOutputs: Readonly<Record<string, RuntimeOutput | undefined>>;
}

interface CiBuildComponent {
  id: string;
  payloadPath: string;
  destination: string;
  tree: ArtifactTree;
}

interface CiBuildManifestSource {
  publicProducerReceiptDigest: string;
  publicSourceIdentityDigest: string;
  publicSourceHeadSha: string | undefined;
  engineProducerReceiptDigest: string;
  engineConsumerReceiptDigest: string;
  engineProducerReceipt: EngineProducerReceipt;
}

export interface CiBuildManifest {
  schema: string;
  package: unknown;
  source: CiBuildManifestSource;
  recipe: unknown;
  components: CiBuildComponent[];
  digest: string;
}

interface MaterializationComponent {
  id: string;
  treeDigest: string;
}

export interface CiMaterializationReceipt {
  schema: string;
  artifactDigest: string;
  publicProducerReceiptDigest: string;
  publicSourceIdentityDigest: string;
  engineProducerReceiptDigest: string;
  engineProducerReceipt: EngineProducerReceipt;
  components: MaterializationComponent[];
  digest: string;
}

interface PublicSurfaceRoots {
  npm?: string;
  cdn?: string;
}

type PreparedPublicEngineInput = Extract<PublicEngineInput, { mode: 'prepared' }>;

interface PublicProducerReceipt {
  digest: string;
  target: unknown;
  package: unknown;
  sourceIdentity: { digest: string; headSha: string | undefined };
  engineInput: PublicEngineInput;
}

function publicProducerReceipt(receipt: PublicRecord): PublicProducerReceipt {
  const { digest, sourceIdentity } = receipt;
  if (typeof digest !== 'string' || !isRecord(sourceIdentity) || typeof sourceIdentity.digest !== 'string') {
    throw new Error('Verified public producer receipt has no digest or source identity.');
  }
  return {
    digest,
    target: receipt.target,
    package: receipt.package,
    sourceIdentity: {
      digest: sourceIdentity.digest,
      headSha: typeof sourceIdentity.headSha === 'string' ? sourceIdentity.headSha : undefined,
    },
    engineInput: normalizeEngineInput(receipt.engineInput),
  };
}

export type CiSuperdocCommandRunner = (
  command: string,
  args: string[],
  options: SpawnSyncOptions,
) => { error?: Error; status: number | null };

const publicRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const digestPattern = /^[0-9a-f]{64}$/u;
const maximumExpandedArchiveBytes = 1024 * 1024 * 1024;
const archiveFileName = 'superdoc-build-artifact.json.gz';
const materializationDirectory = '.ci-superdoc-artifact';
const materializationReceiptName = 'materialized-receipt.json';

const baseComponentSpecs: readonly ComponentSpec[] = Object.freeze([
  Object.freeze({ id: 'public-npm', payloadPath: 'payload/public-npm', destination: 'packages/superdoc/dist' }),
  Object.freeze({ id: 'public-cdn', payloadPath: 'payload/public-cdn', destination: 'packages/superdoc/dist-cdn' }),
  Object.freeze({
    id: 'public-receipt',
    payloadPath: 'payload/public-receipt',
    destination: 'packages/superdoc/build-receipts',
  }),
  Object.freeze({
    id: 'document-api',
    payloadPath: 'payload/document-api',
    destination: 'packages/document-api/dist',
  }),
  Object.freeze({ id: 'engine-consumer', payloadPath: 'payload/engine-consumer', destination: '.ci-docx-engine' }),
]);

export const CI_SUPERDOC_CLI_RUNTIME_OUTPUT_DESTINATIONS = Object.freeze({
  [ENGINE_NATIVE_RUNTIME_ID]: ENGINE_NATIVE_RUNTIME_DESTINATION,
  'leaf-document-compare': 'document-compare/dist',
  'leaf-editor-core': 'editor-core/dist',
  'leaf-collaboration-v2': 'collaboration-v2/dist',
  'leaf-document-api-v2-adapter': 'document-api-v2-adapter/dist',
  'leaf-headless': 'headless/dist',
  'leaf-collaboration-upgrade': 'collaboration-upgrade/dist',
});

const documentApiRequiredFiles = Object.freeze(['index.js', 'index.d.ts', 'types/index.js', 'types/index.d.ts']);

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && digestPattern.test(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function errorMessage(error: unknown): unknown {
  return field(error, 'message');
}

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function compareUtf8(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

function assertRegularFile(filePath: string, label: string): Stats {
  const state = lstatSync(filePath, { throwIfNoEntry: false });
  if (!state?.isFile() || state.isSymbolicLink()) throw new Error(`${label} must be a regular file: ${filePath}.`);
  return state;
}

function isPortablePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.includes('\\') &&
    !path.posix.isAbsolute(value) &&
    path.posix.normalize(value) === value &&
    value !== '.' &&
    value !== '..' &&
    !value.startsWith('../')
  );
}

function assertPortablePath(value: unknown, label: string): string {
  if (!isPortablePath(value)) {
    throw new Error(`${label} must be a normalized portable relative path.`);
  }
  return value;
}

function assertExactKeys(value: unknown, expected: readonly string[], label: string): asserts value is JsonRecord {
  const actual = Object.keys(value ?? {}).sort(compareUtf8);
  const sortedExpected = [...expected].sort(compareUtf8);
  if (canonicalArtifactJson(actual) !== canonicalArtifactJson(sortedExpected) || !isRecord(value)) {
    throw new Error(`${label} has unsupported fields: ${actual.join(', ')}.`);
  }
}

function withDigest<Body extends object>(body: Body): Body & { digest: string } {
  return { ...body, digest: artifactCanonicalSha256(body) };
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

function collectTree(root: string): CollectedTree {
  const state = lstatSync(root, { throwIfNoEntry: false });
  if (!state?.isDirectory() || state.isSymbolicLink()) {
    throw new Error(`CI artifact component must be a regular directory: ${root}.`);
  }
  const directories: string[] = [];
  const files: CollectedFile[] = [];
  const walk = (directory: string, parent = ''): void => {
    const entries = readdirSync(directory, { withFileTypes: true }).sort((left, right) =>
      compareUtf8(left.name, right.name),
    );
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      const relative = parent ? path.posix.join(parent, entry.name) : entry.name;
      if (entry.isSymbolicLink()) throw new Error(`CI artifact component contains a symlink: ${absolute}.`);
      if (entry.isDirectory()) {
        directories.push(relative);
        walk(absolute, relative);
      } else if (entry.isFile()) {
        const bytes = readFileSync(absolute);
        files.push({ path: relative, sha256: sha256(bytes), sizeBytes: bytes.byteLength, bytes });
      } else {
        throw new Error(`CI artifact component contains an unsupported entry: ${absolute}.`);
      }
    }
  };
  walk(root);
  return createCollectedTree(directories, files);
}

function collectSingleFile(relative: string, bytes: Buffer): CollectedTree {
  assertPortablePath(relative, 'virtual component file');
  return createCollectedTree([], [{ path: relative, sha256: sha256(bytes), sizeBytes: bytes.byteLength, bytes }]);
}

function createCollectedTree(directories: string[], files: CollectedFile[]): CollectedTree {
  directories.sort(compareUtf8);
  files.sort((left, right) => compareUtf8(left.path, right.path));
  const fileMetadata = files.map(({ path: filePath, sha256: fileDigest, sizeBytes }) => ({
    path: filePath,
    sha256: fileDigest,
    sizeBytes,
  }));
  const body = { schema: ARTIFACT_TREE_SCHEMA, directories, files: fileMetadata };
  return {
    tree: {
      ...body,
      digest: artifactCanonicalSha256(body),
      fileCount: fileMetadata.length,
      sizeBytes: fileMetadata.reduce((total, file) => total + file.sizeBytes, 0),
    },
    files,
  };
}

function validateTree(tree: unknown, label: string): ArtifactTree {
  if (!isRecord(tree)) throw new Error(`${label} must be an object.`);
  assertExactKeys(tree, ['schema', 'directories', 'files', 'digest', 'fileCount', 'sizeBytes'], label);
  const { directories: rawDirectories, files: rawFiles } = tree;
  if (tree.schema !== ARTIFACT_TREE_SCHEMA || !isUnknownArray(rawDirectories) || !isUnknownArray(rawFiles)) {
    throw new Error(`${label} has an invalid tree shape.`);
  }
  const directories = new Set<string>();
  const directoryList: string[] = [];
  for (const [index, relative] of rawDirectories.entries()) {
    const directory = assertPortablePath(relative, `${label}.directories[${index}]`);
    if (directories.has(directory)) throw new Error(`${label} repeats directory ${directory}.`);
    directories.add(directory);
    directoryList.push(directory);
  }
  const files = new Set<string>();
  const fileList: TreeFile[] = [];
  let sizeBytes = 0;
  for (const [index, file] of rawFiles.entries()) {
    assertExactKeys(file, ['path', 'sha256', 'sizeBytes'], `${label}.files[${index}]`);
    const filePath = assertPortablePath(file.path, `${label}.files[${index}].path`);
    const { sha256: fileDigest, sizeBytes: fileSize } = file;
    if (!isDigest(fileDigest) || !isSafeInteger(fileSize) || fileSize < 0) {
      throw new Error(`${label}.files[${index}] has invalid content metadata.`);
    }
    if (files.has(filePath) || directories.has(filePath)) throw new Error(`${label} repeats path ${filePath}.`);
    files.add(filePath);
    sizeBytes += fileSize;
    fileList.push({ ...file, path: filePath, sha256: fileDigest, sizeBytes: fileSize });
  }
  if (
    canonicalArtifactJson([...directoryList].sort(compareUtf8)) !== canonicalArtifactJson(rawDirectories) ||
    canonicalArtifactJson([...fileList].sort((left, right) => compareUtf8(left.path, right.path))) !==
      canonicalArtifactJson(rawFiles)
  ) {
    throw new Error(`${label} paths are not in canonical order.`);
  }
  const body = { schema: tree.schema, directories: rawDirectories, files: rawFiles };
  const { digest, fileCount } = tree;
  if (
    typeof digest !== 'string' ||
    digest !== artifactCanonicalSha256(body) ||
    fileCount !== rawFiles.length ||
    tree.sizeBytes !== sizeBytes
  ) {
    throw new Error(`${label} failed its exact-tree digest check.`);
  }
  return {
    ...tree,
    schema: ARTIFACT_TREE_SCHEMA,
    directories: directoryList,
    files: fileList,
    digest,
    fileCount: rawFiles.length,
    sizeBytes,
  };
}

function assertDocumentApiComplete(root: string): void {
  const missing = documentApiRequiredFiles.filter((relative) => {
    const state = lstatSync(path.join(root, ...relative.split('/')), { throwIfNoEntry: false });
    return !state?.isFile() || state.isSymbolicLink();
  });
  if (missing.length > 0) throw new Error(`Document API artifact is incomplete; missing ${missing.join(', ')}.`);
}

function isRuntimeOutput(id: string, output: JsonRecord): output is RuntimeOutput {
  const { destination, digest, fileCount, sizeBytes } = output;
  return (
    typeof destination === 'string' &&
    isEngineRuntimeOutputDestination(id, destination) &&
    isDigest(digest) &&
    isSafeInteger(fileCount) &&
    fileCount >= 1 &&
    isSafeInteger(sizeBytes) &&
    sizeBytes >= 1
  );
}

function runtimeOutputEntries(receipt: unknown): [string, RuntimeOutput][] {
  const runtimeOutputs = field(receipt, 'runtimeOutputs');
  if (!isRecord(runtimeOutputs)) {
    throw new Error('Engine producer receipt has no sealed runtime output set.');
  }
  const entries = Object.entries(runtimeOutputs).sort(([left], [right]) => compareUtf8(left, right));
  if (entries.length === 0) throw new Error('Engine producer receipt has no sealed runtime output set.');
  const checked: [string, RuntimeOutput][] = [];
  for (const [id, output] of entries) {
    if (!isRecord(output)) {
      throw new Error(`Engine producer receipt has an invalid runtime output ${id}.`);
    }
    assertExactKeys(output, ['digest', 'fileCount', 'sizeBytes', 'destination'], `engine runtime output ${id}`);
    assertPortablePath(output.destination, `engine runtime output ${id}.destination`);
    if (!isRuntimeOutput(id, output)) {
      throw new Error(`Engine producer receipt has invalid content metadata for runtime output ${id}.`);
    }
    checked.push([id, output]);
  }
  return checked;
}

function hasRuntimeOutputs(receipt: JsonRecord): receipt is EngineProducerReceipt {
  const { runtimeOutputs } = receipt;
  return (
    receipt.schema === ENGINE_PRODUCER_RECEIPT_SCHEMA &&
    isDigest(receipt.digest) &&
    isRecord(runtimeOutputs) &&
    Object.entries(runtimeOutputs).every(([id, output]) => isRecord(output) && isRuntimeOutput(id, output))
  );
}

function componentSpecsForEngineReceipt(receipt: unknown): ComponentSpec[] {
  return [
    ...baseComponentSpecs,
    ...runtimeOutputEntries(receipt).map(([id, output]) =>
      Object.freeze({
        id,
        payloadPath: path.posix.join('payload', 'engine-runtime', id),
        destination: path.posix.join('../v2', output.destination),
      }),
    ),
  ];
}

function resolveRuntimeOutputRoot(v2Root: string, id: string, output: RuntimeOutput): string {
  if (!isEngineRuntimeOutputDestination(id, output.destination))
    throw new Error(`Engine runtime output ${id} does not match its destination.`);
  const root = path.resolve(v2Root, ...output.destination.split('/'));
  const relative = path.relative(v2Root, root);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Engine runtime output ${id} resolves outside the engine root.`);
  }
  return root;
}

function resolveComponentDestination(
  workspaceRoot: string,
  v2Root: string,
  spec: ComponentSpec,
  engineProducerReceipt: EngineProducerReceipt,
): string {
  const output = engineProducerReceipt.runtimeOutputs[spec.id];
  if (!output) return path.resolve(workspaceRoot, spec.destination);
  const runtimeRoot = resolveRuntimeOutputRoot(v2Root, spec.id, output);
  if (runtimeRoot !== path.resolve(workspaceRoot, spec.destination)) {
    throw new Error(`CI SuperDoc runtime component ${spec.id} does not target the selected engine root.`);
  }
  return runtimeRoot;
}

function assertRuntimeTreeMatches(
  tree: { digest: string; files: readonly unknown[]; sizeBytes: number },
  output: RuntimeOutput,
  id: string,
  label: string,
): void {
  if (tree.digest !== output.digest || tree.files.length !== output.fileCount || tree.sizeBytes !== output.sizeBytes) {
    throw new Error(`${label} ${id} does not match the engine producer receipt.`);
  }
}

export function assertCiSuperdocCliRuntimeClosure<Receipt>(engineProducerReceipt: Receipt): Receipt {
  const runtimeOutputs = field(engineProducerReceipt, 'runtimeOutputs');
  const missing = Object.entries(CI_SUPERDOC_CLI_RUNTIME_OUTPUT_DESTINATIONS)
    .filter(([id, destination]) => field(field(runtimeOutputs, id), 'destination') !== destination)
    .map(([id, destination]) => `${id} (${destination})`);
  if (missing.length > 0) {
    throw new Error(`CI SuperDoc artifact is missing sealed CLI runtime outputs: ${missing.join(', ')}.`);
  }
  return engineProducerReceipt;
}

function validateEngineProducerReceipt(receipt: unknown, expectedDigest: unknown): EngineProducerReceipt {
  if (!isRecord(receipt) || receipt.schema !== ENGINE_PRODUCER_RECEIPT_SCHEMA) {
    throw new Error(`Unsupported engine producer receipt schema: ${field(receipt, 'schema')}.`);
  }
  const { digest, ...body } = receipt;
  if (!isDigest(digest) || digest !== sha256(canonicalJson(body)) || digest !== expectedDigest) {
    throw new Error('Engine producer receipt failed its digest binding.');
  }
  runtimeOutputEntries(receipt);
  assertCiSuperdocCliRuntimeClosure(receipt);
  if (!hasRuntimeOutputs(receipt)) throw new Error('Engine producer receipt has no sealed runtime output set.');
  return receipt;
}

function createManifest({
  publicReceipt,
  engineInput,
  engineReceipt,
  engineProducerReceipt,
  components,
}: {
  publicReceipt: PublicProducerReceipt;
  engineInput: PreparedPublicEngineInput;
  engineReceipt: EngineConsumerReceipt;
  engineProducerReceipt: EngineProducerReceipt;
  components: PackedComponent[];
}): CiBuildManifest {
  const componentSpecs = componentSpecsForEngineReceipt(engineProducerReceipt);
  const body = {
    schema: CI_SUPERDOC_BUILD_ARTIFACT_SCHEMA,
    package: publicReceipt.package,
    source: {
      publicProducerReceiptDigest: publicReceipt.digest,
      publicSourceIdentityDigest: publicReceipt.sourceIdentity.digest,
      publicSourceHeadSha: publicReceipt.sourceIdentity.headSha,
      engineProducerReceiptDigest: engineInput.producerReceiptDigest,
      engineConsumerReceiptDigest: engineReceipt.digest,
      engineProducerReceipt,
    },
    recipe: {
      schema: 'superdoc-ci-build-artifact-recipe.v2',
      archive: CI_SUPERDOC_BUILD_ARCHIVE_SCHEMA,
      components: componentSpecs.map(({ id }) => id),
    },
    components: components.map(({ spec, collected }) => ({
      id: spec.id,
      payloadPath: spec.payloadPath,
      destination: spec.destination,
      tree: collected.tree,
    })),
  };
  return withDigest(body);
}

function requireSourceDigest(source: JsonRecord, name: string): string {
  const value = source[name];
  if (!isDigest(value)) throw new Error(`CI build manifest source.${name} is invalid.`);
  return value;
}

function validateManifest(manifest: unknown): CiBuildManifest {
  if (!isRecord(manifest)) {
    throw new Error('CI SuperDoc build manifest must be an object.');
  }
  assertExactKeys(manifest, ['schema', 'package', 'source', 'recipe', 'components', 'digest'], 'CI build manifest');
  const { digest, ...body } = manifest;
  if (
    manifest.schema !== CI_SUPERDOC_BUILD_ARTIFACT_SCHEMA ||
    !isDigest(digest) ||
    digest !== artifactCanonicalSha256(body)
  ) {
    throw new Error('CI SuperDoc build manifest failed its schema or self-digest check.');
  }
  const identity = manifest.package;
  if (field(identity, 'name') !== 'superdoc' || typeof field(identity, 'version') !== 'string') {
    throw new Error('CI SuperDoc build manifest has an invalid package identity.');
  }
  assertExactKeys(identity, ['name', 'version', 'manifestSha256'], 'CI build manifest package');
  if (!isDigest(identity.manifestSha256)) {
    throw new Error('CI SuperDoc build manifest package digest is invalid.');
  }
  const source = manifest.source;
  assertExactKeys(
    source,
    [
      'publicProducerReceiptDigest',
      'publicSourceIdentityDigest',
      'publicSourceHeadSha',
      'engineProducerReceiptDigest',
      'engineConsumerReceiptDigest',
      'engineProducerReceipt',
    ],
    'CI build manifest source binding',
  );
  const publicProducerReceiptDigest = requireSourceDigest(source, 'publicProducerReceiptDigest');
  const publicSourceIdentityDigest = requireSourceDigest(source, 'publicSourceIdentityDigest');
  const engineProducerReceiptDigest = requireSourceDigest(source, 'engineProducerReceiptDigest');
  const engineConsumerReceiptDigest = requireSourceDigest(source, 'engineConsumerReceiptDigest');
  const engineProducerReceipt = validateEngineProducerReceipt(
    source.engineProducerReceipt,
    engineProducerReceiptDigest,
  );
  const componentSpecs = componentSpecsForEngineReceipt(engineProducerReceipt);
  const publicSourceHeadSha = source.publicSourceHeadSha;
  if (typeof publicSourceHeadSha !== 'string' || !/^[0-9a-f]{40,64}$/u.test(publicSourceHeadSha)) {
    throw new Error('CI build manifest source head is invalid.');
  }
  const recipe = manifest.recipe;
  assertExactKeys(recipe, ['schema', 'archive', 'components'], 'CI build manifest recipe');
  if (
    recipe.schema !== 'superdoc-ci-build-artifact-recipe.v2' ||
    recipe.archive !== CI_SUPERDOC_BUILD_ARCHIVE_SCHEMA ||
    canonicalArtifactJson(recipe.components) !== canonicalArtifactJson(componentSpecs.map(({ id }) => id))
  ) {
    throw new Error('CI SuperDoc build manifest uses an unsupported recipe.');
  }
  const rawComponents = manifest.components;
  if (!isUnknownArray(rawComponents) || rawComponents.length !== componentSpecs.length) {
    throw new Error('CI SuperDoc build manifest has an incomplete component set.');
  }
  const components: CiBuildComponent[] = [];
  for (const [index, spec] of componentSpecs.entries()) {
    const component = rawComponents[index];
    assertExactKeys(component, ['id', 'payloadPath', 'destination', 'tree'], `CI build component ${index}`);
    if (
      component.id !== spec.id ||
      component.payloadPath !== spec.payloadPath ||
      component.destination !== spec.destination
    ) {
      throw new Error(`CI SuperDoc build component ${index} violates its fixed path contract.`);
    }
    components.push({
      ...component,
      id: spec.id,
      payloadPath: spec.payloadPath,
      destination: spec.destination,
      tree: validateTree(component.tree, `CI build component ${spec.id}`),
    });
  }
  return {
    ...manifest,
    schema: CI_SUPERDOC_BUILD_ARTIFACT_SCHEMA,
    package: identity,
    source: {
      ...source,
      publicProducerReceiptDigest,
      publicSourceIdentityDigest,
      publicSourceHeadSha,
      engineProducerReceiptDigest,
      engineConsumerReceiptDigest,
      engineProducerReceipt,
    },
    recipe,
    components,
    digest,
  };
}

function createArchiveObject(
  manifest: CiBuildManifest,
  components: PackedComponent[],
): { schema: string; manifest: CiBuildManifest; entries: { path: string; content: string }[] } {
  const entries: { path: string; content: string }[] = [];
  for (const { spec, collected } of components) {
    for (const file of collected.files) {
      entries.push({
        path: path.posix.join(spec.payloadPath, file.path),
        content: file.bytes.toString('base64'),
      });
    }
  }
  entries.sort((left, right) => compareUtf8(left.path, right.path));
  return { schema: CI_SUPERDOC_BUILD_ARCHIVE_SCHEMA, manifest, entries };
}

function decodeArchive(bytes: Buffer): {
  archive: JsonRecord;
  decoded: Map<string, Buffer>;
  manifest: CiBuildManifest;
} {
  let archive: unknown;
  try {
    archive = JSON.parse(gunzipSync(bytes, { maxOutputLength: maximumExpandedArchiveBytes }).toString('utf8'));
  } catch (error) {
    throw new Error(`CI SuperDoc build archive is unreadable: ${errorMessage(error)}`);
  }
  if (!isRecord(archive)) throw new Error('CI build archive must be an object.');
  assertExactKeys(archive, ['schema', 'manifest', 'entries'], 'CI build archive');
  const entries = archive.entries;
  if (archive.schema !== CI_SUPERDOC_BUILD_ARCHIVE_SCHEMA || !isUnknownArray(entries)) {
    throw new Error('CI SuperDoc build archive has an unsupported schema.');
  }
  const manifest = validateManifest(archive.manifest);
  const expectedFiles = new Map<string, TreeFile>();
  for (const component of manifest.components) {
    for (const file of component.tree.files) {
      expectedFiles.set(path.posix.join(component.payloadPath, file.path), file);
    }
  }
  const decoded = new Map<string, Buffer>();
  let previousPath: string | null = null;
  for (const [index, entry] of entries.entries()) {
    assertExactKeys(entry, ['path', 'content'], `CI build archive entry ${index}`);
    const entryPath = assertPortablePath(entry.path, `CI build archive entry ${index}.path`);
    if (previousPath !== null && compareUtf8(previousPath, entryPath) >= 0) {
      throw new Error('CI SuperDoc build archive entries are duplicated or not canonically ordered.');
    }
    previousPath = entryPath;
    const expected = expectedFiles.get(entryPath);
    const encoded = entry.content;
    if (!expected || typeof encoded !== 'string')
      throw new Error(`CI build archive has unexpected entry ${entryPath}.`);
    const content = Buffer.from(encoded, 'base64');
    if (content.toString('base64') !== encoded)
      throw new Error(`CI build archive entry ${entryPath} is not canonical base64.`);
    if (content.byteLength !== expected.sizeBytes || sha256(content) !== expected.sha256) {
      throw new Error(`CI build archive entry ${entryPath} failed its content hash check.`);
    }
    decoded.set(entryPath, content);
  }
  if (decoded.size !== expectedFiles.size) {
    const missing = [...expectedFiles.keys()].filter((entry) => !decoded.has(entry));
    throw new Error(`CI SuperDoc build archive is incomplete; missing ${missing.join(', ')}.`);
  }
  return { archive, decoded, manifest };
}

function readArchive(archivePath: string): ReturnType<typeof decodeArchive> {
  assertRegularFile(archivePath, 'CI SuperDoc build archive');
  return decodeArchive(readFileSync(archivePath));
}

function writeDecodedComponent(root: string, component: CiBuildComponent, decoded: Map<string, Buffer>): void {
  mkdirSync(root, { recursive: true });
  for (const relative of component.tree.directories)
    mkdirSync(path.join(root, ...relative.split('/')), { recursive: true });
  for (const file of component.tree.files) {
    const destination = path.join(root, ...file.path.split('/'));
    const entryPath = path.posix.join(component.payloadPath, file.path);
    const content = decoded.get(entryPath);
    if (content === undefined) throw new Error(`CI SuperDoc build archive is incomplete; missing ${entryPath}.`);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, content, { flag: 'wx' });
  }
  const sealed = sealPublicArtifactObject(root);
  if (
    sealed.digest !== component.tree.digest ||
    sealed.fileCount !== component.tree.fileCount ||
    sealed.sizeBytes !== component.tree.sizeBytes
  ) {
    throw new Error(`Staged CI build component ${component.id} failed exact-tree verification.`);
  }
}

function stagedRoot(stagingRoots: Map<string, string>, id: string): string {
  const root = stagingRoots.get(id);
  if (root === undefined) throw new Error(`CI build archive is missing component ${id}.`);
  return root;
}

function verifyStagedComponents({
  workspaceRoot,
  stagingRoots,
  manifest,
  v2Root,
}: {
  workspaceRoot: string;
  stagingRoots: Map<string, string>;
  manifest: CiBuildManifest;
  v2Root: string;
}): { engine: ReturnType<typeof verifyEngineConsumerArtifact>; publicReceipt: PublicProducerReceipt } {
  const byId = new Map(manifest.components.map((component) => [component.id, component]));
  const receiptPath = path.join(stagedRoot(stagingRoots, 'public-receipt'), 'public-producer-receipt.json');
  const publicReceipt = publicProducerReceipt(
    verifyPublicOutputReceipt({
      packageRoot: path.join(workspaceRoot, 'packages', 'superdoc'),
      v2Root,
      requiredSurfaces: ['npm', 'cdn'],
      surfaceRoots: {
        npm: stagedRoot(stagingRoots, 'public-npm'),
        cdn: stagedRoot(stagingRoots, 'public-cdn'),
      },
      receiptPath,
      verifyEngineInput: false,
    }),
  );
  if (
    publicReceipt.digest !== manifest.source.publicProducerReceiptDigest ||
    publicReceipt.sourceIdentity.digest !== manifest.source.publicSourceIdentityDigest ||
    publicReceipt.sourceIdentity.headSha !== manifest.source.publicSourceHeadSha ||
    publicReceipt.engineInput.mode !== 'prepared' ||
    publicReceipt.engineInput.producerReceiptDigest !== manifest.source.engineProducerReceiptDigest
  ) {
    throw new Error('CI build archive public producer/source binding does not match its manifest.');
  }
  assertDocumentApiComplete(stagedRoot(stagingRoots, 'document-api'));
  const engine = verifyEngineConsumerArtifact({
    root: stagedRoot(stagingRoots, 'engine-consumer'),
    expectedProducerReceiptDigest: publicReceipt.engineInput.producerReceiptDigest,
  });
  if (engine.receipt.digest !== manifest.source.engineConsumerReceiptDigest) {
    throw new Error('CI build archive engine consumer receipt does not match its manifest.');
  }
  const engineProducerReceipt = validateEngineProducerReceipt(
    manifest.source.engineProducerReceipt,
    publicReceipt.engineInput.producerReceiptDigest,
  );
  assertEngineInputIdentity(engineProducerReceipt.inputIdentity, observeEngineInputIdentity({ v2Root }));
  for (const [id, output] of runtimeOutputEntries(engineProducerReceipt)) {
    const root = stagingRoots.get(id);
    if (!root) throw new Error(`CI build archive is missing runtime component ${id}.`);
    assertRuntimeTreeMatches(hashEngineTree(root), output, id, 'CI build archive runtime');
  }
  for (const [id, component] of byId) {
    const sealed = sealPublicArtifactObject(stagedRoot(stagingRoots, id));
    if (sealed.digest !== component.tree.digest)
      throw new Error(`CI build archive component ${id} changed during verification.`);
  }
  return { engine, publicReceipt };
}

function markerPathFor(workspaceRoot: string): string {
  return path.join(workspaceRoot, materializationDirectory, materializationReceiptName);
}

function buildMaterializationReceipt(manifest: CiBuildManifest): CiMaterializationReceipt {
  return withDigest({
    schema: CI_SUPERDOC_MATERIALIZATION_SCHEMA,
    artifactDigest: manifest.digest,
    publicProducerReceiptDigest: manifest.source.publicProducerReceiptDigest,
    publicSourceIdentityDigest: manifest.source.publicSourceIdentityDigest,
    engineProducerReceiptDigest: manifest.source.engineProducerReceiptDigest,
    engineProducerReceipt: manifest.source.engineProducerReceipt,
    components: manifest.components.map((component) => ({ id: component.id, treeDigest: component.tree.digest })),
  });
}

function readMaterializationReceipt(receiptPath: string): CiMaterializationReceipt {
  assertRegularFile(receiptPath, 'CI SuperDoc materialization receipt');
  let receipt: unknown;
  try {
    receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
  } catch (error) {
    throw new Error(`CI SuperDoc materialization receipt is unreadable: ${errorMessage(error)}`);
  }
  if (!isRecord(receipt) || receipt.schema !== CI_SUPERDOC_MATERIALIZATION_SCHEMA) {
    throw new Error(`Unsupported CI SuperDoc materialization receipt schema: ${field(receipt, 'schema')}.`);
  }
  assertExactKeys(
    receipt,
    [
      'schema',
      'artifactDigest',
      'publicProducerReceiptDigest',
      'publicSourceIdentityDigest',
      'engineProducerReceiptDigest',
      'engineProducerReceipt',
      'components',
      'digest',
    ],
    'CI SuperDoc materialization receipt',
  );
  const { digest, ...body } = receipt;
  if (!isDigest(digest) || digest !== artifactCanonicalSha256(body)) {
    throw new Error('CI SuperDoc materialization receipt failed its self-digest check.');
  }
  const {
    artifactDigest,
    publicProducerReceiptDigest,
    publicSourceIdentityDigest,
    engineProducerReceiptDigest,
    components: rawComponents,
  } = receipt;
  const engineProducerReceipt = validateEngineProducerReceipt(
    receipt.engineProducerReceipt,
    engineProducerReceiptDigest,
  );
  const componentSpecs = componentSpecsForEngineReceipt(engineProducerReceipt);
  if (
    !isDigest(artifactDigest) ||
    !isDigest(publicProducerReceiptDigest) ||
    !isDigest(publicSourceIdentityDigest) ||
    !isDigest(engineProducerReceiptDigest) ||
    !isUnknownArray(rawComponents) ||
    canonicalArtifactJson(rawComponents.map((component) => field(component, 'id'))) !==
      canonicalArtifactJson(componentSpecs.map(({ id }) => id))
  ) {
    throw new Error('CI SuperDoc materialization receipt has an invalid shape.');
  }
  const components: MaterializationComponent[] = [];
  for (const component of rawComponents) {
    assertExactKeys(component, ['id', 'treeDigest'], 'CI materialization component');
    const { id, treeDigest } = component;
    if (!isDigest(treeDigest)) throw new Error('CI materialization component digest is invalid.');
    if (typeof id !== 'string') throw new Error('CI SuperDoc materialization receipt has an invalid shape.');
    components.push({ ...component, id, treeDigest });
  }
  return {
    ...receipt,
    schema: CI_SUPERDOC_MATERIALIZATION_SCHEMA,
    artifactDigest,
    publicProducerReceiptDigest,
    publicSourceIdentityDigest,
    engineProducerReceiptDigest,
    engineProducerReceipt,
    components,
    digest,
  };
}

export function defaultCiSuperdocArchivePath(workspaceRoot: string = publicRoot): string {
  return path.join(workspaceRoot, archiveFileName);
}

export function defaultCiSuperdocMaterializationReceiptPath(workspaceRoot: string = publicRoot): string {
  return markerPathFor(workspaceRoot);
}

function surfaceRoot(roots: PublicSurfaceRoots, surface: keyof PublicSurfaceRoots): string {
  const root = roots[surface];
  if (root === undefined) throw new Error(`CI artifact component must be a regular directory: ${root}.`);
  return root;
}

function collectedComponent(sources: Map<string, CollectedTree>, spec: ComponentSpec): PackedComponent {
  const collected = sources.get(spec.id);
  if (collected === undefined) throw new Error(`CI SuperDoc build artifact has no collected tree for ${spec.id}.`);
  return { spec, collected };
}

export function packCiSuperdocBuildArtifact({
  workspaceRoot = publicRoot,
  packageRoot = path.join(workspaceRoot, 'packages', 'superdoc'),
  v2Root = path.resolve(workspaceRoot, '..', 'v2'),
  documentApiRoot = path.join(workspaceRoot, 'packages', 'document-api', 'dist'),
  engineArtifactRoot = path.join(workspaceRoot, '.ci-docx-engine'),
  archivePath = defaultCiSuperdocArchivePath(workspaceRoot),
  env = process.env,
  checkpoint = () => {},
}: {
  workspaceRoot?: string;
  packageRoot?: string;
  v2Root?: string;
  documentApiRoot?: string;
  engineArtifactRoot?: string;
  archivePath?: string;
  env?: NodeJS.ProcessEnv;
  checkpoint?: Checkpoint;
} = {}): { archivePath: string; manifest: CiBuildManifest } {
  const selection = readPublicOutputSelection({ packageRoot });
  const publicReceipt = publicProducerReceipt(
    verifyPublicOutputReceipt({
      packageRoot,
      v2Root,
      requiredSurfaces: ['npm', 'cdn'],
      surfaceRoots: selection.surfaceRoots,
      receiptPath: selection.receiptPath,
      env,
    }),
  );
  if (publicReceipt.target !== 'all' || publicReceipt.engineInput.mode !== 'prepared') {
    throw new Error('CI SuperDoc build artifact requires a complete prepared-engine public producer receipt.');
  }
  assertDocumentApiComplete(documentApiRoot);
  const engine = verifyEngineConsumerArtifact({
    root: engineArtifactRoot,
    expectedProducerReceiptDigest: publicReceipt.engineInput.producerReceiptDigest,
  });
  const engineSelection = readEngineProducerSelection(v2Root);
  const engineProducerReceipt = validateEngineProducerReceipt(
    engineSelection.receipt,
    publicReceipt.engineInput.producerReceiptDigest,
  );
  const runtimeSources = new Map<string, CollectedTree>();
  for (const [id, output] of runtimeOutputEntries(engineProducerReceipt)) {
    const root = engineSelection.runtimeRoots[id];
    if (!root) throw new Error(`Prepared engine selection has no sealed runtime root for ${id}.`);
    assertRuntimeTreeMatches(hashEngineTree(root), output, id, 'Prepared engine runtime');
    runtimeSources.set(id, collectTree(root));
  }
  const receiptBytes = readFileSync(selection.receiptPath);
  const componentSources = new Map<string, CollectedTree>([
    ['public-npm', collectTree(surfaceRoot(selection.surfaceRoots, 'npm'))],
    ['public-cdn', collectTree(surfaceRoot(selection.surfaceRoots, 'cdn'))],
    ['public-receipt', collectSingleFile('public-producer-receipt.json', receiptBytes)],
    ['document-api', collectTree(documentApiRoot)],
    ['engine-consumer', collectTree(engineArtifactRoot)],
    ...runtimeSources,
  ]);
  const componentSpecs = componentSpecsForEngineReceipt(engineProducerReceipt);
  const components = componentSpecs.map((spec) => collectedComponent(componentSources, spec));
  const manifest = createManifest({
    publicReceipt,
    engineInput: publicReceipt.engineInput,
    engineReceipt: engine.receipt,
    engineProducerReceipt,
    components,
  });
  const archiveObject = createArchiveObject(manifest, components);
  const archiveBytes = gzipSync(Buffer.from(JSON.stringify(archiveObject)), { level: 9 });
  checkpoint('before-write');
  const temporaryPath = `${archivePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    mkdirSync(path.dirname(archivePath), { recursive: true });
    writeFileSync(temporaryPath, archiveBytes, { flag: 'wx' });
    const verified = readArchive(temporaryPath);
    if (verified.manifest.digest !== manifest.digest)
      throw new Error('Written CI build archive changed before promotion.');
    checkpoint('before-promote');
    renameSync(temporaryPath, archivePath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
  return { archivePath, manifest };
}

export function materializeCiSuperdocBuildArtifact({
  workspaceRoot = publicRoot,
  v2Root = path.resolve(workspaceRoot, '..', 'v2'),
  archivePath = defaultCiSuperdocArchivePath(workspaceRoot),
  checkpoint = () => {},
}: {
  workspaceRoot?: string;
  v2Root?: string;
  archivePath?: string;
  checkpoint?: Checkpoint;
} = {}): { manifest: CiBuildManifest; receipt: CiMaterializationReceipt; receiptPath: string } {
  const { decoded, manifest } = readArchive(archivePath);
  checkpoint('after-archive-verify');
  const temporaryParent = path.join(workspaceRoot, '.tmp');
  mkdirSync(temporaryParent, { recursive: true });
  const temporaryRoot = mkdtempSync(path.join(temporaryParent, 'ci-superdoc-materialize-'));
  const stagingRoots = new Map<string, string>();
  const promotions: { id: string; candidate: string; destination: string }[] = [];
  const engineProducerReceipt = manifest.source.engineProducerReceipt;
  let materializedReceipt: CiMaterializationReceipt;
  try {
    for (const component of manifest.components) {
      const candidate = path.join(temporaryRoot, 'components', component.id);
      writeDecodedComponent(candidate, component, decoded);
      stagingRoots.set(component.id, candidate);
      promotions.push({
        id: component.id,
        candidate,
        destination: resolveComponentDestination(workspaceRoot, v2Root, component, engineProducerReceipt),
      });
    }
    verifyStagedComponents({ workspaceRoot, stagingRoots, manifest, v2Root });
    const markerCandidate = path.join(temporaryRoot, 'marker');
    writeJsonAtomic(path.join(markerCandidate, materializationReceiptName), buildMaterializationReceipt(manifest));
    promotions.push({
      id: 'materialization-receipt',
      candidate: markerCandidate,
      destination: path.join(workspaceRoot, materializationDirectory),
    });
    checkpoint('after-stage-verify');

    const promoted: {
      id: string;
      candidate: string;
      destination: string;
      backup: string;
      hadPrevious: boolean;
      installed: boolean;
    }[] = [];
    try {
      for (const promotion of promotions) {
        const backup = path.join(temporaryRoot, 'backups', promotion.id);
        mkdirSync(path.dirname(backup), { recursive: true });
        const hadPrevious = existsSync(promotion.destination);
        if (hadPrevious) renameSync(promotion.destination, backup);
        const state = { ...promotion, backup, hadPrevious, installed: false };
        promoted.push(state);
        checkpoint(`after-backup:${promotion.id}`);
        mkdirSync(path.dirname(promotion.destination), { recursive: true });
        renameSync(promotion.candidate, promotion.destination);
        state.installed = true;
        checkpoint(`after-promote:${promotion.id}`);
      }
      materializedReceipt = verifyCiSuperdocMaterialization({
        workspaceRoot,
        v2Root,
        expectedDigest: manifest.digest,
        receiptPath: markerPathFor(workspaceRoot),
      });
      checkpoint('after-post-verify');
      checkpoint('before-commit');
      for (const promotion of promoted) {
        try {
          rmSync(promotion.backup, { recursive: true, force: true });
        } catch {}
      }
    } catch (error) {
      for (const promotion of promoted.reverse()) {
        if (promotion.installed) rmSync(promotion.destination, { recursive: true, force: true });
        if (promotion.hadPrevious && existsSync(promotion.backup)) renameSync(promotion.backup, promotion.destination);
      }
      throw error;
    }
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
  const receiptPath = markerPathFor(workspaceRoot);
  return { manifest, receipt: materializedReceipt, receiptPath };
}

export function verifyCiSuperdocMaterialization({
  workspaceRoot = publicRoot,
  v2Root = path.resolve(workspaceRoot, '..', 'v2'),
  expectedDigest,
  receiptPath = markerPathFor(workspaceRoot),
}: {
  workspaceRoot?: string;
  v2Root?: string;
  expectedDigest?: string;
  receiptPath?: string;
} = {}): CiMaterializationReceipt {
  if (!isDigest(expectedDigest)) {
    throw new Error('A lowercase SHA-256 CI SuperDoc artifact digest is required.');
  }
  const receipt = readMaterializationReceipt(receiptPath);
  if (receipt.artifactDigest !== expectedDigest) {
    throw new Error('Restored CI SuperDoc artifact digest does not match the required digest.');
  }
  const componentDigests = new Map(receipt.components.map((component) => [component.id, component.treeDigest]));
  const engineProducerReceipt = validateEngineProducerReceipt(
    receipt.engineProducerReceipt,
    receipt.engineProducerReceiptDigest,
  );
  const componentSpecs = componentSpecsForEngineReceipt(engineProducerReceipt);
  for (const spec of componentSpecs) {
    const root = resolveComponentDestination(workspaceRoot, v2Root, spec, engineProducerReceipt);
    const sealed = sealPublicArtifactObject(root);
    if (sealed.digest !== componentDigests.get(spec.id)) {
      throw new Error(`Restored CI SuperDoc component ${spec.id} does not match its materialization receipt.`);
    }
  }
  const packageRoot = path.join(workspaceRoot, 'packages', 'superdoc');
  const publicReceiptPath = path.join(packageRoot, 'build-receipts', 'public-producer-receipt.json');
  const publicReceipt = publicProducerReceipt(
    verifyPublicOutputReceipt({
      packageRoot,
      v2Root,
      requiredSurfaces: ['npm', 'cdn'],
      receiptPath: publicReceiptPath,
      verifyEngineInput: false,
    }),
  );
  if (
    publicReceipt.digest !== receipt.publicProducerReceiptDigest ||
    publicReceipt.sourceIdentity.digest !== receipt.publicSourceIdentityDigest ||
    publicReceipt.engineInput.mode !== 'prepared' ||
    publicReceipt.engineInput.producerReceiptDigest !== receipt.engineProducerReceiptDigest
  ) {
    throw new Error('Restored CI SuperDoc public receipt does not match the materialization receipt.');
  }
  assertEngineInputIdentity(engineProducerReceipt.inputIdentity, observeEngineInputIdentity({ v2Root }));
  for (const [id, output] of runtimeOutputEntries(engineProducerReceipt)) {
    const root = resolveRuntimeOutputRoot(v2Root, id, output);
    assertRuntimeTreeMatches(hashEngineTree(root), output, id, 'Restored engine runtime');
  }
  assertDocumentApiComplete(path.join(workspaceRoot, 'packages', 'document-api', 'dist'));
  verifyEngineConsumerArtifact({
    root: path.join(workspaceRoot, '.ci-docx-engine'),
    expectedProducerReceiptDigest: receipt.engineProducerReceiptDigest,
  });
  return receipt;
}

export function runWithCiSuperdocMaterialization({
  workspaceRoot = publicRoot,
  v2Root = path.resolve(workspaceRoot, '..', 'v2'),
  command,
  env = process.env,
  run = spawnSync,
}: {
  workspaceRoot?: string;
  v2Root?: string;
  command?: readonly string[];
  env?: NodeJS.ProcessEnv;
  run?: CiSuperdocCommandRunner;
} = {}): number {
  if (!Array.isArray(command) || command.length === 0) throw new Error('Restored-artifact command is required.');
  const [executable, ...commandArgs]: readonly string[] = command;
  const receiptPath = markerPathFor(workspaceRoot);
  const marker = readMaterializationReceipt(receiptPath);
  verifyCiSuperdocMaterialization({ workspaceRoot, v2Root, expectedDigest: marker.artifactDigest, receiptPath });
  const result = run(executable, commandArgs, {
    cwd: workspaceRoot,
    stdio: 'inherit',
    env: {
      ...env,
      SUPERDOC_CLI_REQUIRE_PREBUILT_INPUTS: 'restored',
      SUPERDOC_CLI_RESTORED_ARTIFACT_DIGEST: marker.artifactDigest,
    },
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function resolveCliArchivePath(argv: string[]): string {
  if (argv.length === 0) return defaultCiSuperdocArchivePath();
  if (argv.length === 2 && argv[0] === '--archive') return path.resolve(publicRoot, argv[1]);
  throw new Error('Expected optional --archive <path>.');
}

export function main(argv: string[] = process.argv.slice(2)): number {
  const [command, ...args] = argv;
  if (command === 'pack') {
    const result = packCiSuperdocBuildArtifact({ archivePath: resolveCliArchivePath(args) });
    process.stdout.write(`${result.manifest.digest}\n`);
    return 0;
  }
  if (command === 'materialize') {
    const result = materializeCiSuperdocBuildArtifact({ archivePath: resolveCliArchivePath(args) });
    process.stdout.write(`${result.manifest.digest}\n`);
    return 0;
  }
  if (command === 'run') {
    const separator = args[0] === '--' ? 1 : 0;
    return runWithCiSuperdocMaterialization({ command: args.slice(separator) });
  }
  throw new Error(
    'Usage: node scripts/ci-superdoc-build-artifact.mts <pack|materialize> [--archive <path>] | run -- <command ...>',
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
