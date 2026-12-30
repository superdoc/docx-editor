import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';

export const ENGINE_NATIVE_RUNTIME_ID = 'native-runtime';
export const ENGINE_NATIVE_RUNTIME_DESTINATION = 'dist-native';
export const ENGINE_NATIVE_RUNTIME_FILE = 'native-runtime.js';
export const ENGINE_NATIVE_RUNTIME_TYPES = "export * from '../../src/native-runtime.js';\n";
export const ENGINE_NATIVE_RUNTIME_LEGAL_FILES = Object.freeze([
  'DOCX-ENGINE-LICENSE.md',
  'NOTICE.md',
  'THIRD_PARTY_NOTICES',
]);
export const ENGINE_NATIVE_CLI_LEGAL_FILES = Object.freeze([...ENGINE_NATIVE_RUNTIME_LEGAL_FILES, 'YJS-LICENSE']);
export const ENGINE_NATIVE_RUNTIME_EXPORTS = Object.freeze(
  [
    'COLLAB_V2_DIAGNOSTICS',
    'CollabV2DiagnosticError',
    'DocumentRpcInvalidParamsError',
    'MAX_DOCUMENT_HOST_REQUEST_TIMEOUT_MS',
    'createDocumentHost',
    'createDocumentRuntimeSessionManager',
    'createHocuspocusSingleDocAdapter',
    'createLiveblocksSingleDocAdapter',
    'createYWebsocketSingleDocAdapter',
    'documentRpcErrorData',
    'isDocumentHostError',
    'isDocumentRpcMethod',
    'isDocumentRuntimeError',
    'openDocumentEngineHost',
    'openDocumentRuntime',
    'openTypedCollaborativeDocumentEngineHost',
    'redactForDiagnostics',
    'resolveDocumentRpcResponseTimeout',
    'selectedDocumentEngine',
  ].sort(),
);

export function isEngineRuntimeOutputDestination(id: string, destination: unknown): boolean {
  if (id === ENGINE_NATIVE_RUNTIME_ID) return destination === ENGINE_NATIVE_RUNTIME_DESTINATION;
  return (
    typeof destination === 'string' &&
    destination.endsWith('/dist') &&
    /^leaf-[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(id) &&
    id === `leaf-${destination.slice(0, -'/dist'.length).replaceAll('/', '-')}`
  );
}

type JsonRecord = Record<string, unknown>;

export interface NativeRuntimeProtectionEntry extends JsonRecord {
  path: string;
  target: string;
  identifierNamesGenerator: string;
}

export interface NativeRuntimeManifest extends JsonRecord {
  schema: string;
  banner: string;
  inventorySha256: string;
  outputSha256: string;
  protection: JsonRecord & { entries: [NativeRuntimeProtectionEntry] };
}

export interface NativeRuntimeModuleOrigin extends JsonRecord {
  path: string;
  renderedLength: number;
}

export interface NativeRuntimeInventory extends JsonRecord {
  schema: string;
  imports: string[];
  modules: NativeRuntimeModuleOrigin[];
}

export interface VerifiedEngineNativeRuntime {
  path: string;
  manifest: NativeRuntimeManifest;
  inventory: NativeRuntimeInventory;
}

const sha256 = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');
const builtins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)]);

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function isProtectionEntry(value: unknown): value is NativeRuntimeProtectionEntry {
  return (
    field(value, 'path') === ENGINE_NATIVE_RUNTIME_FILE &&
    field(value, 'target') === 'node' &&
    field(value, 'identifierNamesGenerator') === 'hexadecimal'
  );
}

function isModuleOrigin(value: unknown): value is NativeRuntimeModuleOrigin {
  const modulePath = field(value, 'path');
  const renderedLength = field(value, 'renderedLength');
  return (
    typeof modulePath === 'string' &&
    modulePath.startsWith('superdoc/v2/') &&
    !modulePath.split('/').some((part) => part === '..' || part === '.') &&
    !modulePath.includes('\\') &&
    /^[a-f0-9]{64}$/u.test(String(field(value, 'sourceSha256'))) &&
    typeof renderedLength === 'number' &&
    Number.isSafeInteger(renderedLength) &&
    renderedLength > 0
  );
}

function isAllowedImport(specifier: unknown): specifier is string {
  return (
    typeof specifier === 'string' && (specifier === 'yjs' || specifier === '@napi-rs/canvas' || builtins.has(specifier))
  );
}

function isManifest(value: unknown): value is NativeRuntimeManifest {
  const entries = field(field(value, 'protection'), 'entries');
  const banner = field(value, 'banner');
  return (
    field(value, 'schema') === 'superdoc-native-runtime.v1' &&
    typeof field(value, 'inventorySha256') === 'string' &&
    typeof field(value, 'outputSha256') === 'string' &&
    typeof banner === 'string' &&
    banner.length > 0 &&
    Array.isArray(entries) &&
    entries.length === 1 &&
    isProtectionEntry(entries[0])
  );
}

function isInventory(value: unknown): value is NativeRuntimeInventory {
  const imports = field(value, 'imports');
  const modules = field(value, 'modules');
  return (
    field(value, 'schema') === 'superdoc-native-runtime-origins.v1' &&
    JSON.stringify(field(value, 'exports')) === JSON.stringify(ENGINE_NATIVE_RUNTIME_EXPORTS) &&
    Array.isArray(imports) &&
    imports.every(isAllowedImport) &&
    Array.isArray(modules) &&
    modules.length > 0 &&
    modules.every(isModuleOrigin) &&
    new Set(modules.map((module) => field(module, 'path'))).size === modules.length
  );
}

function matchesOrigins(
  manifest: NativeRuntimeManifest,
  inventory: NativeRuntimeInventory,
  inventoryBytes: Buffer,
  code: string,
  expectedProtection: unknown,
): boolean {
  const [entry] = manifest.protection.entries;
  return (
    Boolean(expectedProtection) &&
    sha256(inventoryBytes) === manifest.inventorySha256 &&
    sha256(code) === manifest.outputSha256 &&
    ['schema', 'tool', 'optionsSha256'].every(
      (key) => field(manifest.protection, key) === field(expectedProtection, key),
    ) &&
    entry.sourceSha256 === inventory.rawSha256 &&
    code.startsWith(manifest.banner) &&
    sha256(code.slice(manifest.banner.length)) === entry.obfuscatedSha256
  );
}

export function verifyEngineNativeRuntime(directory: string, expectedProtection: unknown): VerifiedEngineNativeRuntime {
  const manifest: unknown = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  const inventoryBytes = readFileSync(path.join(directory, 'rendered-origins.json'));
  const inventory: unknown = JSON.parse(inventoryBytes.toString('utf8'));
  const runtimePath = path.join(directory, 'runtime', ENGINE_NATIVE_RUNTIME_FILE);
  const code = readFileSync(runtimePath, 'utf8');
  if (
    !isManifest(manifest) ||
    !isInventory(inventory) ||
    !matchesOrigins(manifest, inventory, inventoryBytes, code, expectedProtection)
  )
    throw new Error('Protected native runtime does not match its origins, protection policy or export contract.');
  return { path: runtimePath, manifest, inventory };
}
