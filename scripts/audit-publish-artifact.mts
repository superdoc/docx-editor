#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_MAPPING_URL_RE = /[#@]\s*sourceMappingURL\s*=/;

export const PRIVATE_SOURCE_PATH_MARKERS = [
  '../v2/src',
  '/v2/src/',
  'v2-browser-shell/src',
  'editor-core/src',
  'typed-core/src',
  'collaboration-upgrade/src',
  'collaboration-v2/src',
  'document-api-v2-adapter/src',
  'style-model/src',
  'v2-layout-adapter/src',
  'v2-host/src',
];

const PRIVATE_IMPL_PACKAGES = [
  '@superdoc/v2-browser-shell',
  '@superdoc/editor-core',
  '@superdoc/typed-core',
  '@superdoc/collaboration-upgrade',
  '@superdoc/collaboration-v2',
  '@superdoc/document-api-v2-adapter',
  '@superdoc/style-model',
  '@superdoc/v2-layout-adapter',
  '@superdoc/v2-host',
  '@superdoc/headless',
];

const TEXT_SCAN_RE = /\.(?:[cm]?jsx?|[cm]?tsx?|d\.[cm]?ts|css|json|map)$/;
const IMPORT_RE = /(?:\bfrom\s*|\brequire\(\s*|\bimport\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

export interface AuditOptions {
  label?: string;
  allowMaps?: boolean;
  allowPrivateImplImports?: boolean;
  ignore?: (relPath: string) => boolean;
}

export interface AuditResult {
  ok: boolean;
  violations: string[];
}

interface AuditEntry {
  relPath: string;
  getContent: () => string | Buffer;
}

function objectFields(value: unknown): Map<string, unknown> {
  if (typeof value !== 'object' || value === null) return new Map();
  return new Map(Object.entries(value));
}

function isRawSourceEntry(relPath: string): boolean {
  if (relPath.endsWith('.d.ts') || relPath.endsWith('.d.cts') || relPath.endsWith('.d.mts')) {
    return false;
  }
  return /\.(?:[cm]?tsx?|vue)$/.test(relPath);
}

function isMapEntry(relPath: string): boolean {
  return relPath.endsWith('.map');
}

function stripJsComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

export const ABSOLUTE_PATH_MARKERS = [
  /\/Users\/[^/"'\s]+\//,
  /\/home\/[^/"'\s]+\//,
  /[A-Za-z]:\\{1,2}Users\\{1,2}/,
  /\/private\/var\/folders\//,
];

const BINARY_ABSOLUTE_PATH_RES = [
  /\/Users\/[^/\s"'\x00]+(?:\/[^\s"'\x00]*)?/g,
  /\/home\/[^/\s"'\x00]+(?:\/[^\s"'\x00]*)?/g,
];
const BINARY_ALLOWED_ABSOLUTE_PATH_PREFIXES = [
  '/Users/runner/work/_temp/webkit-release/',
  '/Users/administrator/Library/Services/buildkite-agent/builds/bun-release/',
  '/Users/administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/',
  '/usr/local/etc/buildkite-agent/builds/darwin-x64-mini-2-1/bun/bun/',
];
const BINARY_ALLOWED_ABSOLUTE_PATH_RES = [
  /^\/Users\/administrator\/Library\/Services\/buildkite-agent\/builds\/darwin-(?:aarch64|x64)(?:-[a-z0-9]+)+\/bun\/bun\//,
];

function isAllowedBinaryAbsolutePath(candidate: string): boolean {
  return (
    BINARY_ALLOWED_ABSOLUTE_PATH_PREFIXES.some((prefix) => candidate.startsWith(prefix)) ||
    BINARY_ALLOWED_ABSOLUTE_PATH_RES.some((re) => re.test(candidate))
  );
}

function shouldScanBinaryEntry(relPath: string): boolean {
  const basename = path.basename(relPath).toLowerCase();
  return basename === 'superdoc' || basename === 'superdoc.exe' || /(?:^|\/)bin\/[^/]+$/.test(relPath);
}

function scanBinaryContent(relPath: string, content: string | Buffer): string[] {
  const body = Buffer.isBuffer(content) ? content.toString('latin1') : String(content);
  const violations: string[] = [];
  const offenders = new Set<string>();

  for (const marker of PRIVATE_SOURCE_PATH_MARKERS) {
    if (body.includes(marker)) offenders.add(marker);
  }
  for (const re of BINARY_ABSOLUTE_PATH_RES) {
    re.lastIndex = 0;
    for (const m of body.matchAll(re)) {
      const matchedPath = m[0];
      if (isAllowedBinaryAbsolutePath(matchedPath)) continue;
      offenders.add(matchedPath);
    }
  }

  for (const offender of offenders) {
    if (PRIVATE_SOURCE_PATH_MARKERS.includes(offender)) {
      violations.push(`${relPath}: native binary embeds private v2 source-path marker "${offender}"`);
    } else {
      violations.push(`${relPath}: native binary embeds local absolute filesystem path "${offender}"`);
    }
  }
  return violations;
}

function scanTextContent(relPath: string, content: string, opts: AuditOptions): string[] {
  const violations: string[] = [];
  const isDeclaration = /\.d\.[cm]?ts$/.test(relPath);
  const isManifest = path.basename(relPath) === 'package.json';

  if (SOURCE_MAPPING_URL_RE.test(content)) {
    violations.push(`${relPath}: contains a sourceMappingURL reference`);
  }

  const scanBody = isDeclaration ? content : stripJsComments(content);
  for (const marker of PRIVATE_SOURCE_PATH_MARKERS) {
    if (scanBody.includes(marker)) {
      violations.push(`${relPath}: contains private v2 source-path marker "${marker}"`);
    }
  }
  for (const marker of ABSOLUTE_PATH_MARKERS) {
    if (marker.test(scanBody)) {
      violations.push(`${relPath}: embeds a local absolute filesystem path`);
      break;
    }
  }

  if (!opts.allowPrivateImplImports) {
    if (isDeclaration) {
      for (const name of PRIVATE_IMPL_PACKAGES) {
        if (content.includes(name)) {
          violations.push(`${relPath}: declaration references private implementation package "${name}"`);
        }
      }
    } else if (!isManifest && /\.[cm]?jsx?$/.test(relPath)) {
      let m: RegExpExecArray | null;
      IMPORT_RE.lastIndex = 0;
      while ((m = IMPORT_RE.exec(scanBody)) !== null) {
        const spec = m[1];
        for (const name of PRIVATE_IMPL_PACKAGES) {
          if (spec === name || spec.startsWith(`${name}/`)) {
            violations.push(`${relPath}: unresolved private implementation import "${spec}"`);
          }
        }
      }
    }
  }

  return violations;
}

function scanManifest(relPath: string, content: string): string[] {
  const violations: string[] = [];
  let manifest: unknown;
  try {
    manifest = JSON.parse(content);
  } catch (error) {
    return [`${relPath}: manifest is not valid JSON (${error instanceof Error ? error.message : String(error)})`];
  }
  if (manifest === null) return [`${relPath}: manifest is null, not a JSON object`];
  const fields = objectFields(manifest);

  for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const deps = fields.get(section);
    if (!deps || typeof deps !== 'object') continue;
    for (const [name, spec] of objectFields(deps)) {
      if (typeof spec === 'string' && (spec.startsWith('workspace:') || spec.startsWith('file:'))) {
        violations.push(`${relPath}: ${section}.${name} uses local spec "${spec}"`);
      }
    }
  }

  for (const hook of ['preinstall', 'install', 'postinstall']) {
    if (objectFields(fields.get('scripts')).has(hook)) {
      violations.push(`${relPath}: scripts.${hook} executes during installation`);
    }
  }

  const visitExport = (value: unknown, parts: string[]): void => {
    if (value == null) return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => visitExport(item, [...parts, String(i)]));
      return;
    }
    if (typeof value !== 'object') return;
    for (const [key, nested] of objectFields(value)) {
      if (key === 'source') {
        violations.push(`${relPath}: exports.${[...parts, key].join('.')} uses a "source" export condition`);
        continue;
      }
      visitExport(nested, [...parts, key]);
    }
  };
  const exportsField = fields.get('exports');
  if (exportsField) visitExport(exportsField, []);

  return violations;
}

function shouldIgnore(relPath: string, opts: AuditOptions): boolean {
  if (typeof opts.ignore === 'function' && opts.ignore(relPath)) return true;
  return false;
}

function auditEntries(entries: AuditEntry[], opts: AuditOptions = {}): AuditResult {
  const violations: string[] = [];
  for (const entry of entries) {
    const relPath = entry.relPath.split(path.sep).join('/');
    if (shouldIgnore(relPath, opts)) continue;

    if (isMapEntry(relPath) && !opts.allowMaps) {
      violations.push(`${relPath}: source map files are not allowed in published artifacts`);
      continue;
    }
    if (isRawSourceEntry(relPath)) {
      violations.push(`${relPath}: raw source file (.ts/.tsx/.mts/.cts/.vue) is not allowed in published artifacts`);
      continue;
    }
    const shouldTextScan = TEXT_SCAN_RE.test(relPath);
    if (!shouldTextScan && !shouldScanBinaryEntry(relPath)) continue;

    let content: string | Buffer;
    try {
      content = entry.getContent();
    } catch {
      continue;
    }
    if (!shouldTextScan) {
      violations.push(...scanBinaryContent(relPath, content));
      continue;
    }
    const text = typeof content === 'string' ? content : content.toString('utf8');
    if (path.basename(relPath) === 'package.json') {
      violations.push(...scanManifest(relPath, text));
    }
    violations.push(...scanTextContent(relPath, text, opts));
  }
  return { ok: violations.length === 0, violations };
}

function walkDir(rootDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile() || statSync(abs).isFile()) out.push(abs);
    }
  };
  walk(rootDir);
  return out;
}

export function auditDirectory(dir: string, opts: AuditOptions = {}): AuditResult {
  if (!existsSync(dir)) {
    return { ok: false, violations: [`${opts.label ?? dir}: directory does not exist`] };
  }
  const files = walkDir(dir);
  const entries = files.map((abs): AuditEntry => ({
    relPath: path.relative(dir, abs),
    getContent: () => {
      const relPath = path.relative(dir, abs).split(path.sep).join('/');
      return TEXT_SCAN_RE.test(relPath) ? readFileSync(abs, 'utf8') : readFileSync(abs);
    },
  }));
  return auditEntries(entries, opts);
}

export function auditNativeBinary(binaryPath: string, opts: AuditOptions = {}): AuditResult {
  if (!existsSync(binaryPath)) {
    return { ok: false, violations: [`${opts.label ?? binaryPath}: native binary does not exist`] };
  }
  const relPath = opts.label ?? path.basename(binaryPath);
  const violations = scanBinaryContent(relPath, readFileSync(binaryPath));
  return { ok: violations.length === 0, violations };
}

export function assertNativeBinaryClean(binaryPath: string, opts: AuditOptions = {}): AuditResult {
  const result = auditNativeBinary(binaryPath, opts);
  const label = opts.label ?? binaryPath;
  if (!result.ok) {
    const detail = result.violations.map((v) => `  - ${v}`).join('\n');
    throw new Error(`[audit-publish-artifact] FAIL ${label} failed native-binary audit:\n${detail}`);
  }
  return result;
}

function listTarballEntries(tarballPath: string): string[] {
  return execFileSync('tar', ['-tf', tarballPath], { encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function readTarballEntry(tarballPath: string, entry: string): string {
  return execFileSync('tar', ['-xOf', tarballPath, entry], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function auditTarball(tarballPath: string, opts: AuditOptions = {}): AuditResult {
  if (!existsSync(tarballPath)) {
    return { ok: false, violations: [`${opts.label ?? tarballPath}: tarball does not exist`] };
  }
  const rawEntries = listTarballEntries(tarballPath).filter((e) => !e.endsWith('/'));
  const entries = rawEntries.map((entry): AuditEntry => ({
    relPath: entry.replace(/^package\//, ''),
    getContent: () => readTarballEntry(tarballPath, entry),
  }));
  return auditEntries(entries, opts);
}

function listWheelEntries(wheelPath: string): string[] {
  return execFileSync('unzip', ['-Z1', wheelPath], { encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function readWheelEntry(wheelPath: string, entry: string): string {
  return execFileSync('unzip', ['-p', wheelPath, entry], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function auditWheel(wheelPath: string, opts: AuditOptions = {}): AuditResult {
  if (!existsSync(wheelPath)) {
    return { ok: false, violations: [`${opts.label ?? wheelPath}: wheel does not exist`] };
  }
  const entries = listWheelEntries(wheelPath)
    .filter((e) => !e.endsWith('/'))
    .map((entry): AuditEntry => ({
      relPath: entry,
      getContent: () => readWheelEntry(wheelPath, entry),
    }));
  return auditEntries(entries, opts);
}

export function assertArtifactClean(target: string, opts: AuditOptions = {}): AuditResult {
  const result = auditArtifact(target, opts);
  const label = opts.label ?? target;
  if (!result.ok) {
    const detail = result.violations.map((v) => `  - ${v}`).join('\n');
    throw new Error(`[audit-publish-artifact] FAIL ${label} failed publish-artifact audit:\n${detail}`);
  }
  return result;
}

export function auditArtifact(target: string, opts: AuditOptions = {}): AuditResult {
  if (target.endsWith('.tgz') || target.endsWith('.tar.gz')) return auditTarball(target, opts);
  if (target.endsWith('.whl')) return auditWheel(target, opts);
  return auditDirectory(target, opts);
}

const DOCX_ENGINE_PACKAGE = '@superdoc/docx-engine';
const EXACT_ENGINE_VERSION_RE = /^0\.\d+\.\d+(?:-next\.\d+)?$/;
const EXACT_ENGINE_SPECIFIER_RE = /["']@superdoc\/docx-engine["']/u;
const ENGINE_BANNER_MARKERS: ReadonlyArray<readonly [string, RegExp]> = [
  ['version banner', /DOCX Engine v\d+\.\d+\.\d+/u],
  ['license title', /DOCX Engine \S+ License Agreement/u],
  ['license filename', /DOCX-ENGINE-LICENSE\.md/u],
];
const ENGINE_WORKER_RE = /^(?:browser|dom|collaboration)-worker-entry-[A-Za-z0-9_-]+\.js$/;

interface SuperdocArtifact {
  entries: string[];
  read: (entry: string) => string;
  tarball: boolean;
}

function artifactSource(sources: ReadonlyMap<string, string>, entry: string, target: string): string {
  const source = sources.get(entry);
  if (source === undefined) throw new Error(`${entry} is not an entry of ${target}`);
  return source;
}

function superdocArtifact(target: string): SuperdocArtifact {
  if (target.endsWith('.tgz') || target.endsWith('.tar.gz')) {
    const rawEntries = listTarballEntries(target).filter((entry) => !entry.endsWith('/'));
    const entries = rawEntries.map((entry) => entry.replace(/^package\//, ''));
    const sourceByEntry = new Map(rawEntries.map((entry, index): [string, string] => [entries[index], entry]));
    return {
      entries,
      read: (entry) => readTarballEntry(target, artifactSource(sourceByEntry, entry, target)),
      tarball: true,
    };
  }
  if (!existsSync(target)) return { entries: [], read: () => '', tarball: false };
  const files = walkDir(target);
  const byEntry = new Map(
    files.map((file): [string, string] => [path.relative(target, file).split(path.sep).join('/'), file]),
  );
  return {
    entries: [...byEntry.keys()],
    read: (entry) => readFileSync(artifactSource(byEntry, entry, target), 'utf8'),
    tarball: false,
  };
}

export function auditSuperdocPackageArtifact(target: string, opts: AuditOptions = {}): AuditResult {
  const base = auditArtifact(target, opts);
  const artifact = superdocArtifact(target);
  const entries = new Set(artifact.entries);
  const violations = [...base.violations];
  const distPrefix = artifact.tarball ? 'dist/' : '';

  if (artifact.tarball) {
    for (const required of ['LICENSE', 'NOTICE', 'README.md', 'package.json']) {
      if (!entries.has(required)) violations.push(`missing SuperDoc package file ${required}`);
    }
    for (const forbidden of [
      'DOCX-ENGINE-LICENSE.md',
      'THIRD_PARTY_NOTICES',
      'build/license-banner.txt',
      'scripts/verify-package.mjs',
    ]) {
      if (entries.has(forbidden)) violations.push(`${forbidden} belongs to the separate DOCX Engine package`);
    }
    if (entries.has('package.json')) {
      const manifest: unknown = JSON.parse(artifact.read('package.json'));
      const fields = objectFields(manifest);
      if (fields.get('license') !== 'AGPL-3.0') violations.push('package.json must keep license AGPL-3.0');
      const engineVersion = objectFields(fields.get('dependencies')).get(DOCX_ENGINE_PACKAGE);
      if (!EXACT_ENGINE_VERSION_RE.test(String(engineVersion ?? ''))) {
        violations.push(`package.json dependencies.${DOCX_ENGINE_PACKAGE} must be an exact 0.x version`);
      }
      for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
        if (objectFields(fields.get(section)).has('rollup-plugin-copy')) {
          violations.push(`package.json ${section}.rollup-plugin-copy is build-only and must not be published`);
        }
      }
    }
  }

  const jsEntries = artifact.entries.filter((entry) => /\.[cm]?js$/.test(entry));
  for (const entry of jsEntries) {
    const source = artifact.read(entry);
    for (const [label, marker] of ENGINE_BANNER_MARKERS) {
      if (marker.test(source)) violations.push(`${entry} contains DOCX Engine package ${label}`);
    }
  }

  for (const entry of artifact.entries) {
    if (ENGINE_WORKER_RE.test(path.basename(entry))) violations.push(`${entry} is a DOCX Engine worker asset`);
  }

  const esmEntry = `${distPrefix}superdoc.es.js`;
  const cjsEntry = `${distPrefix}superdoc.cjs`;
  if (!entries.has(esmEntry)) violations.push(`missing SuperDoc ESM entry ${esmEntry}`);
  if (!entries.has(cjsEntry)) violations.push(`missing SuperDoc CJS entry ${cjsEntry}`);
  const esmGraph = [...entries].filter((entry) => entry.endsWith('.es.js'));
  const cjsGraph = [...entries].filter((entry) => entry.endsWith('.cjs'));
  if (!esmGraph.some((entry) => EXACT_ENGINE_SPECIFIER_RE.test(artifact.read(entry)))) {
    violations.push('SuperDoc ESM output must import the separate DOCX Engine package');
  }
  if (!cjsGraph.some((entry) => EXACT_ENGINE_SPECIFIER_RE.test(artifact.read(entry)))) {
    violations.push('SuperDoc CJS output must import the separate DOCX Engine package');
  }

  const iifeEntry = `${distPrefix}superdoc.min.js`;
  if (entries.has(iifeEntry)) violations.push(`${iifeEntry} is a CDN artifact and must not ship in the npm package`);

  const styleEntry = `${distPrefix}style.css`;
  if (!entries.has(styleEntry)) violations.push(`missing SuperDoc stylesheet ${styleEntry}`);
  else {
    const styles = artifact.read(styleEntry);
    if (!styles.includes('@superdoc/docx-engine/style.css')) {
      violations.push(`${styleEntry} must reference the separate DOCX Engine stylesheet`);
    }
    if (styles.includes('document-loading-overlay')) {
      violations.push(`${styleEntry} contains inlined DOCX Engine styles`);
    }
  }

  return { ok: violations.length === 0, violations };
}

function isCliEntry(): boolean {
  return process.argv[1] != null && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isCliEntry()) {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    process.stdout.write(
      [
        'audit-publish-artifact - fail closed on maps / private source leakage',
        '',
        'Usage:',
        '  node scripts/audit-publish-artifact.mts <dir|tarball.tgz|wheel.whl> [more...] [--label NAME] [--superdoc]',
        '',
        'Rejects: *.map, sourceMappingURL, raw .ts/.tsx/.vue, private v2 source',
        'path markers, workspace:/file: deps, "source" export conditions, and',
        'unresolved private implementation imports in published JS.',
        '',
      ].join('\n'),
    );
    process.exit(args.length === 0 ? 1 : 0);
  }
  const allowPrivateImplImports = args.includes('--allow-private-impl-imports');
  const allowMaps = args.includes('--allow-maps');
  const superdocPackage = args.includes('--superdoc');
  const flagless = args.filter(
    (a) => a !== '--allow-private-impl-imports' && a !== '--allow-maps' && a !== '--superdoc',
  );
  const labelIdx = flagless.indexOf('--label');
  let label: string | undefined;
  let targets = flagless;
  if (labelIdx >= 0) {
    label = flagless[labelIdx + 1];
    targets = flagless.filter((_, i) => i !== labelIdx && i !== labelIdx + 1);
  }
  let failed = false;
  for (const target of targets) {
    const result = superdocPackage
      ? auditSuperdocPackageArtifact(target, { label: label ?? target, allowPrivateImplImports, allowMaps })
      : auditArtifact(target, { label: label ?? target, allowPrivateImplImports, allowMaps });
    if (result.ok) {
      console.log(`[audit-publish-artifact] OK ${label ?? target} clean`);
    } else {
      failed = true;
      console.error(`[audit-publish-artifact] FAIL ${label ?? target}:`);
      for (const v of result.violations) console.error(`  - ${v}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
