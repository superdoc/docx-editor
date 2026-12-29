import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { cycloneDxName, npmPurl, renderPublishedInventory } from '../../../shared/bundle-sbom.mts';
import { isObjectRecord } from '../src/helpers/object-guards.ts';

export { npmPurl };

const NODE_MODULES_SEGMENT = '/node_modules/';
const CYCLONEDX_SPEC_VERSION = '1.5';

export interface BundledChunk {
  fileName: string;
  moduleIds: string[];
  imports: string[];
}

export interface ResolvedPackage {
  name: string;
  version: string;
  license: string | null;
}

export type PackageResolver = (moduleId: string) => ResolvedPackage | null;

/** Lists packages compiled into a prebuilt module file, which the bundler sees as one module of its host package. */
export type EmbeddedPackageResolver = (moduleId: string, host: ResolvedPackage) => ResolvedPackage[];

export type DeclaredDependencies = Readonly<Record<string, 'dependencies' | 'peerDependencies'>>;

export interface BundledPackage extends ResolvedPackage {
  declaredAs: 'dependencies' | 'peerDependencies' | null;
  files: string[];
  /** `name@version` of each bundled package whose prebuilt file carries this one. */
  embeddedIn: string[];
}

export interface ArtifactInventory {
  artifact: string;
  product: { name: string; version: string };
  packages: BundledPackage[];
  externalImports: string[];
}

interface RollupLikeChunk {
  type: 'chunk';
  fileName: string;
  modules: Record<string, { renderedLength: number }>;
  imports: string[];
  dynamicImports: string[];
}

interface RollupLikeAsset {
  type: 'asset';
}

export type RollupLikeBundle = Record<string, RollupLikeChunk | RollupLikeAsset>;

/** Strips Rollup's virtual-module prefix, query strings, and Windows separators from a module id. */
export function normalizeModuleId(moduleId: string): string {
  let id = moduleId.startsWith('\0') ? moduleId.slice(1) : moduleId;
  const queryIndex = id.indexOf('?');
  if (queryIndex !== -1) id = id.slice(0, queryIndex);
  return id.replaceAll('\\', '/');
}

/**
 * Returns the directory of the package that owns a module under node_modules,
 * using the innermost node_modules segment, so pnpm's `.pnpm/<id>/node_modules/<name>`
 * layout and nested installs resolve to the package that was actually bundled.
 */
export function packageRootOfModule(moduleId: string): string | null {
  const id = normalizeModuleId(moduleId);
  const segmentIndex = id.lastIndexOf(NODE_MODULES_SEGMENT);
  if (segmentIndex === -1) return null;
  const rest = id.slice(segmentIndex + NODE_MODULES_SEGMENT.length).split('/');
  const nameSegments = rest[0]?.startsWith('@') ? 2 : 1;
  if (rest.length <= nameSegments || rest.slice(0, nameSegments).some((segment) => segment === '')) return null;
  return id.slice(0, segmentIndex + NODE_MODULES_SEGMENT.length) + rest.slice(0, nameSegments).join('/');
}

function readManifestPackage(manifestPath: string): ResolvedPackage | null {
  if (!existsSync(manifestPath)) return null;
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!isObjectRecord(manifest)) return null;
  const { name, version, license } = manifest;
  if (typeof name !== 'string' || typeof version !== 'string') return null;
  return { name, version, license: typeof license === 'string' ? license : null };
}

/** Resolves a module id to the name and version in its package's manifest, caching per package root. */
export function createPackageResolver(): PackageResolver {
  const cache = new Map<string, ResolvedPackage>();
  return (moduleId) => {
    const packageRoot = packageRootOfModule(moduleId);
    if (!packageRoot) return null;
    const cached = cache.get(packageRoot);
    if (cached) return cached;
    const resolved = readManifestPackage(path.join(packageRoot, 'package.json'));
    if (!resolved) {
      throw new Error(
        `cannot record bundled module ${normalizeModuleId(moduleId)}: ${packageRoot}/package.json has no name and version`,
      );
    }
    cache.set(packageRoot, resolved);
    return resolved;
  };
}

const PREBUILT_FILES_WITHOUT_SOURCEMAP: Readonly<
  Record<string, { files: readonly string[]; embedded: Readonly<Record<string, readonly ResolvedPackage[]>> }>
> = {
  jszip: {
    files: ['dist/jszip.js', 'dist/jszip.min.js'],
    embedded: {
      '3.10.1': [
        { name: 'immediate', version: '3.0.6', license: 'MIT' },
        { name: 'lie', version: '3.3.0', license: 'MIT' },
        { name: 'pako', version: '1.0.5', license: '(MIT AND Zlib)' },
        { name: 'setimmediate', version: '1.0.5', license: 'MIT' },
      ],
    },
  },
};

const SOURCE_MAPPING_URL = /\/\/[#@]\s*sourceMappingURL=(\S+)\s*$/;
const BASE64_JSON_DATA_URL = /^data:application\/json;(?:charset=[\w-]+;)?base64,/;

/**
 * Reads `name@version` from a sourcemap source path under pnpm's store layout,
 * `.pnpm/<name>@<version>[_<suffix>]/node_modules/<name>/...`. Returns null for other layouts.
 */
export function pnpmStorePackage(source: string): { name: string; version: string } | null {
  const id = normalizeModuleId(source);
  const packageRoot = packageRootOfModule(id);
  if (!packageRoot) return null;
  const name = packageRoot.slice(packageRoot.lastIndexOf(NODE_MODULES_SEGMENT) + NODE_MODULES_SEGMENT.length);
  const storeDir = /\/\.pnpm\/([^/]+)\/node_modules\/[^/]/.exec(id.slice(0, packageRoot.length + 1))?.[1];
  const prefix = `${name.replace('/', '+')}@`;
  if (!storeDir?.startsWith(prefix)) return null;
  const version = /^[^_(]+/.exec(storeDir.slice(prefix.length))?.[0];
  return version ? { name, version } : null;
}

function readSourceMapSources(moduleFile: string): string[] {
  if (!existsSync(moduleFile)) return [];
  const content = readFileSync(moduleFile, 'utf8').trimEnd();
  const lastLine = content.slice(content.lastIndexOf('\n') + 1);
  const reference = SOURCE_MAPPING_URL.exec(lastLine)?.[1];
  if (!reference) return [];
  let mapText: string;
  if (BASE64_JSON_DATA_URL.test(reference)) {
    mapText = Buffer.from(reference.replace(BASE64_JSON_DATA_URL, ''), 'base64').toString('utf8');
  } else if (reference.startsWith('data:')) {
    return [];
  } else {
    const mapFile = path.resolve(path.dirname(moduleFile), decodeURIComponent(reference));
    if (!existsSync(mapFile)) return [];
    mapText = readFileSync(mapFile, 'utf8');
  }
  const map: unknown = JSON.parse(mapText);
  return isObjectRecord(map) && Array.isArray(map.sources) ? map.sources.filter((s) => typeof s === 'string') : [];
}

/**
 * Finds packages compiled into prebuilt files: from the file's sourcemap when it has one,
 * otherwise from {@link PREBUILT_FILES_WITHOUT_SOURCEMAP}. Fails closed when a sourcemap
 * names a package whose version it does not record.
 */
export function createEmbeddedPackageResolver(): EmbeddedPackageResolver {
  const cache = new Map<string, ResolvedPackage[]>();
  return (moduleId, host) => {
    const moduleFile = normalizeModuleId(moduleId);
    const packageRoot = packageRootOfModule(moduleFile);
    if (!packageRoot) return [];
    const cached = cache.get(moduleFile);
    if (cached) return cached;

    const embedded = new Map<string, ResolvedPackage>();
    for (const source of readSourceMapSources(moduleFile)) {
      if (!normalizeModuleId(source).includes(NODE_MODULES_SEGMENT)) continue;
      const identity = pnpmStorePackage(source);
      if (!identity) {
        throw new Error(
          `cannot record ${source}, compiled into bundled ${moduleFile}: its sourcemap path has no version`,
        );
      }
      if (identity.name === host.name) continue;
      embedded.set(`${identity.name}@${identity.version}`, { ...identity, license: null });
    }

    const prebuilt = Object.hasOwn(PREBUILT_FILES_WITHOUT_SOURCEMAP, host.name)
      ? PREBUILT_FILES_WITHOUT_SOURCEMAP[host.name]
      : null;
    if (prebuilt?.files.includes(moduleFile.slice(packageRoot.length + 1))) {
      const listed = Object.hasOwn(prebuilt.embedded, host.version) ? prebuilt.embedded[host.version] : null;
      if (!listed) {
        throw new Error(
          `${host.name}@${host.version} ships ${moduleFile} with packages compiled in and no sourcemap. ` +
            `Add this version to PREBUILT_FILES_WITHOUT_SOURCEMAP in scripts/bundle-inventory.mts, taking each ` +
            `compiled-in package's version from ${host.name}'s lockfile at its release tag and checking it against the file.`,
        );
      }
      for (const entry of listed) embedded.set(`${entry.name}@${entry.version}`, entry);
    }

    const result = [...embedded.values()];
    cache.set(moduleFile, result);
    return result;
  };
}

export interface ProductManifest {
  name: string;
  version: string;
  declared: DeclaredDependencies;
}

/** Reads the published package's identity and its runtime and peer dependency names. */
export function readProductManifest(manifestPath: string): ProductManifest {
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!isObjectRecord(manifest) || typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
    throw new Error(`${manifestPath} has no name and version`);
  }
  const declared: Record<string, 'dependencies' | 'peerDependencies'> = {};
  for (const field of ['peerDependencies', 'dependencies'] as const) {
    const entries = manifest[field];
    if (typeof entries !== 'object' || entries === null) continue;
    for (const name of Object.keys(entries)) declared[name] = field;
  }
  return { name: manifest.name, version: manifest.version, declared };
}

/** Lists each output chunk's shipped modules (tree-shaken modules render nothing and are left out). */
export function chunksFromBundle(bundle: RollupLikeBundle): BundledChunk[] {
  const chunks: BundledChunk[] = [];
  for (const output of Object.values(bundle)) {
    if (output.type !== 'chunk') continue;
    chunks.push({
      fileName: output.fileName,
      moduleIds: Object.entries(output.modules)
        .filter(([, rendered]) => rendered.renderedLength > 0)
        .map(([id]) => id),
      imports: [...output.imports, ...output.dynamicImports].filter((specifier) => !(specifier in bundle)),
    });
  }
  return chunks;
}

function byCodeUnit(left: string, right: string): number {
  if (left < right) return -1;
  return left > right ? 1 : 0;
}

function isBareSpecifier(specifier: string): boolean {
  return !specifier.startsWith('.') && !specifier.startsWith('/') && !/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(specifier);
}

export function buildArtifactInventory({
  artifact,
  product,
  chunks,
  declared,
  resolvePackage,
  resolveEmbedded,
}: {
  artifact: string;
  product: { name: string; version: string };
  chunks: BundledChunk[];
  declared: DeclaredDependencies;
  resolvePackage: PackageResolver;
  resolveEmbedded: EmbeddedPackageResolver;
}): ArtifactInventory {
  const packages = new Map<string, BundledPackage>();
  const externalImports = new Set<string>();
  const record = (resolved: ResolvedPackage, fileName: string, embeddedIn: string | null): void => {
    const key = `${resolved.name}@${resolved.version}`;
    let entry = packages.get(key);
    if (!entry) {
      const declaredAs = Object.hasOwn(declared, resolved.name) ? declared[resolved.name] : null;
      entry = { ...resolved, declaredAs, files: [], embeddedIn: [] };
      packages.set(key, entry);
    }
    if (!entry.files.includes(fileName)) entry.files.push(fileName);
    if (embeddedIn && !entry.embeddedIn.includes(embeddedIn)) entry.embeddedIn.push(embeddedIn);
  };
  for (const chunk of chunks) {
    for (const specifier of chunk.imports) if (isBareSpecifier(specifier)) externalImports.add(specifier);
    for (const moduleId of chunk.moduleIds) {
      const resolved = resolvePackage(moduleId);
      if (!resolved) continue;
      record(resolved, chunk.fileName, null);
      const host = `${resolved.name}@${resolved.version}`;
      for (const embedded of resolveEmbedded(moduleId, resolved)) record(embedded, chunk.fileName, host);
    }
  }
  const sorted = [...packages.values()]
    .map((entry) => ({ ...entry, files: entry.files.sort(), embeddedIn: entry.embeddedIn.sort() }))
    .sort((left, right) => byCodeUnit(left.name, right.name) || byCodeUnit(left.version, right.version));
  return { artifact, product, packages: sorted, externalImports: [...externalImports].sort() };
}

function cycloneDxLicenses(license: string | null): unknown[] | undefined {
  if (!license) return undefined;
  if (/^SEE LICEN[CS]E IN /i.test(license) || license === 'UNLICENSED') return [{ license: { name: license } }];
  return [{ expression: license }];
}

/**
 * Serializes an inventory as a CycloneDX SBOM. Customers' scanners cannot see bundled code,
 * so this file is what osv-scanner scans (`osv-scanner scan source -L <artifact>.cdx.json`).
 * The output has no timestamp or random
 * serial number, so the same build produces the same bytes.
 */
export function toCycloneDx(inventory: ArtifactInventory): Record<string, unknown> {
  const productRef = npmPurl(inventory.product.name, inventory.product.version);
  const components = inventory.packages.map((entry) => {
    const purl = npmPurl(entry.name, entry.version);
    const properties = [
      ...(entry.declaredAs ? [{ name: 'superdoc:declared-in', value: entry.declaredAs }] : []),
      ...entry.embeddedIn.map((host) => ({ name: 'superdoc:embedded-in', value: host })),
      ...entry.files.map((file) => ({ name: 'superdoc:bundled-in-file', value: file })),
    ];
    const licenses = cycloneDxLicenses(entry.license);
    return {
      type: 'library',
      'bom-ref': purl,
      ...cycloneDxName(entry.name),
      version: entry.version,
      purl,
      ...(licenses ? { licenses } : {}),
      properties,
    };
  });
  return {
    $schema: `http://cyclonedx.org/schema/bom-${CYCLONEDX_SPEC_VERSION}.schema.json`,
    bomFormat: 'CycloneDX',
    specVersion: CYCLONEDX_SPEC_VERSION,
    version: 1,
    metadata: {
      component: {
        type: 'library',
        'bom-ref': productRef,
        ...cycloneDxName(inventory.product.name),
        version: inventory.product.version,
        purl: productRef,
      },
      properties: [
        { name: 'superdoc:artifact', value: inventory.artifact },
        ...inventory.externalImports.map((specifier) => ({ name: 'superdoc:external-import', value: specifier })),
      ],
    },
    components,
    dependencies: [{ ref: productRef, dependsOn: components.map((component) => component['bom-ref']) }],
  };
}

/** Lists bundled packages that the published manifest also declares, so customers may receive two copies. */
export function bundledAndDeclared(inventory: ArtifactInventory): BundledPackage[] {
  return inventory.packages.filter((entry) => entry.declaredAs !== null);
}

const NPM_OUTPUTS = [
  'npm-es',
  'npm-cjs',
  'npm-url-es',
  'npm-collaboration-upgrade-engine-es',
  'npm-collaboration-upgrade-engine-cjs',
  'npm-collaboration-validation-es',
];

export function writePublishedInventory(
  receiptDir: string,
  dist: string,
  product: ProductManifest,
  includeCdn: boolean,
) {
  const expected = includeCdn ? [...NPM_OUTPUTS, 'cdn-iife'] : NPM_OUTPUTS;
  const files = readdirSync(receiptDir).filter((file) => file.endsWith('.cdx.json'));
  const packages: { name: string; version: string }[] = [];
  for (const artifact of expected) {
    const file = `${artifact}.cdx.json`;
    if (!files.includes(file)) throw new Error(`Missing bundle inventory for ${artifact}`);
    const receipt: unknown = JSON.parse(readFileSync(path.join(receiptDir, file), 'utf8'));
    if (
      !isObjectRecord(receipt) ||
      receipt.bomFormat !== 'CycloneDX' ||
      !isObjectRecord(receipt.metadata) ||
      !isObjectRecord(receipt.metadata.component) ||
      receipt.metadata.component.purl !== npmPurl(product.name, product.version) ||
      !Array.isArray(receipt.metadata.properties) ||
      !receipt.metadata.properties.some(
        (p: unknown) => isObjectRecord(p) && p.name === 'superdoc:artifact' && p.value === artifact,
      ) ||
      !Array.isArray(receipt.components) ||
      (!artifact.startsWith('npm-collaboration-') && !receipt.components.length)
    ) {
      throw new Error(`Invalid or stale bundle inventory for ${artifact}`);
    }
    for (const component of receipt.components) {
      if (!isObjectRecord(component)) throw new Error(`Invalid component in ${file}`);
      const { group, name, version, purl } = component;
      if (
        typeof name !== 'string' ||
        typeof version !== 'string' ||
        (group !== undefined && typeof group !== 'string')
      ) {
        throw new Error(`Invalid component identity in ${file}`);
      }
      const fullName = group ? `${group}/${name}` : name;
      if (purl !== npmPurl(fullName, version)) throw new Error(`Invalid component purl in ${file}`);
      packages.push({ name: fullName, version });
    }
  }
  if (files.length !== expected.length) throw new Error('Unexpected bundle inventory output');
  writeFileSync(path.join(dist, 'sbom.cdx.json'), renderPublishedInventory(product.name, packages), { flag: 'wx' });
}
