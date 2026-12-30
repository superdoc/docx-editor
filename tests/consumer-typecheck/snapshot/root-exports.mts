import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, relative } from 'node:path';
import { createRequire } from 'node:module';
import type * as TypeScript from 'typescript';

import { errorMessage, isRecord, recordField } from '../script-guards.mts';
import { moduleSymbolOf } from '../typescript-internals.mts';

const SOURCE_KEYS = ['types.import', 'types.require', 'import', 'require'] as const;
type SourceKey = (typeof SOURCE_KEYS)[number];
type RootSources = Record<SourceKey, string | null>;

interface EnumeratedSource {
  path: string | null;
  names: string[];
  error: string | null | undefined;
}

interface RootSnapshot {
  generatedAt: string;
  ticket: string;
  package: string;
  rootExport: Record<string, unknown>;
  sources: Record<SourceKey, EnumeratedSource>;
  counts: Record<SourceKey | 'union', number>;
  divergences: {
    typesImportVsRequire: { onlyInImport: string[]; onlyInRequire: string[] };
    esmVsCjs: { onlyInEsm: string[]; onlyInCjs: string[] };
    typesVsRuntime: { typedOnly: string[]; runtimeOnly: string[] };
  };
}

interface DriftViolation {
  source: SourceKey;
  added: string[];
  removed: string[];
}

type CompareResult = { ok: false; reason: string } | { ok: boolean; reason?: undefined; violations: DriftViolation[] };

const HERE = dirname(fileURLToPath(import.meta.url));
const CONSUMER_TYPECHECK = resolve(HERE, '..');
const REPO_ROOT = resolve(CONSUMER_TYPECHECK, '..', '..');
const SNAPSHOT_DIR = resolve(CONSUMER_TYPECHECK, 'snapshots');
const FIXTURE_SUPERDOC = resolve(CONSUMER_TYPECHECK, 'node_modules', 'superdoc');
const SNAPSHOT_JSON = join(SNAPSHOT_DIR, 'superdoc-root-exports.json');
const SNAPSHOT_MD = join(SNAPSHOT_DIR, 'superdoc-root-exports.md');

export const FAMILY = 'root';
export const DESCRIPTION = '4-source root entry inventory + evidence report (SD-3212 A0)';
export const ON_DRIFT = [
  'Default: keep the root contract stable and remove the accidental public export.',
  'Only for an intended contract change: run --family root --write and commit the snapshot with the source change.',
  'Needs the packed fixture: run `node tests/consumer-typecheck/typecheck-matrix.mts` first; a stale fixture also fails here.',
  'Names only, not type shapes. superdoc-root-exports.md and the classification files are evidence, not drift gates.',
];

function loadTypescript(): typeof TypeScript {
  const req = createRequire(join(FIXTURE_SUPERDOC, 'package.json'));
  try {
    return req('typescript');
  } catch {
    return createRequire(join(CONSUMER_TYPECHECK, 'package.json'))('typescript');
  }
}

function exportPath(key: string, value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value;
  throw new TypeError(`Root export ${key} must be a path string.`);
}

function resolveRootSources(rootExport: Record<string, unknown>): RootSources {
  const out: RootSources = { 'types.import': null, 'types.require': null, import: null, require: null };
  const types = rootExport.types;
  if (isRecord(types)) {
    out['types.import'] = exportPath('types.import', types.import ?? types.default);
    out['types.require'] = exportPath('types.require', types.require);
  } else if (typeof rootExport.types === 'string') {
    out['types.import'] = rootExport.types;
  }
  out.import = exportPath('import', rootExport.import);
  out.require = exportPath('require', rootExport.require);
  return out;
}

function enumerateDtsExports(ts: typeof TypeScript, entryFile: string): string[] {
  const program = ts.createProgram({
    rootNames: [entryFile],
    options: {
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ESNext,
      noEmit: true,
      skipLibCheck: true,
      allowJs: false,
      declaration: false,
    },
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entryFile);
  if (!source) throw new Error('Cannot load: ' + entryFile);
  const symbol = checker.getSymbolAtLocation(source) ?? moduleSymbolOf(source);
  if (!symbol) return [];
  return [...new Set(checker.getExportsOfModule(symbol).map((e) => e.getName()))].sort();
}

function enumerateEsmBundleExports(entryFile: string): string[] {
  const src = readFileSync(entryFile, 'utf8');
  const names = new Set<string>();
  const blockRe = /export\s*\{([\s\S]*?)\}\s*;?/g;
  let m;
  while ((m = blockRe.exec(src))) {
    const body = m[1];
    for (const rawSpec of body.split(',')) {
      const spec = rawSpec
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/^type\s+/, '');
      if (!spec) continue;
      const asMatch = spec.match(/^\S+\s+as\s+(\S+)$/);
      const name = asMatch ? asMatch[1] : spec;
      if (/^[$A-Z_a-z][$\w]*$/.test(name)) names.add(name);
    }
  }
  if (/^[ \t]*export\s+default\s+/m.test(src)) names.add('default');
  return [...names].sort();
}

function enumerateCjsBundleExports(entryFile: string): string[] {
  const src = readFileSync(entryFile, 'utf8');
  const names = new Set<string>();
  const moduleExportsRe = /module\.exports\s*=\s*\{([\s\S]*?)\}\s*;/g;
  let m;
  while ((m = moduleExportsRe.exec(src))) {
    const body = m[1];
    const keyRe = /(?:^|,)\s*(?:get\s+)?["']?([$A-Z_a-z][$\w]*)["']?\s*(?::|[,}\n])/g;
    let km;
    while ((km = keyRe.exec(body))) names.add(km[1]);
  }
  const defPropRe = /Object\.defineProperty\((?:module\.)?exports\s*,\s*["']([$A-Z_a-z][$\w]*)["']/g;
  while ((m = defPropRe.exec(src))) names.add(m[1]);
  const expAssignRe = /(?:^|;|\n)\s*exports\.([$A-Z_a-z][$\w]*)\s*=/g;
  while ((m = expAssignRe.exec(src))) names.add(m[1]);
  return [...names].sort();
}

function walkFiles(
  dir: string,
  exts: string[],
  out: string[] = [],
  skip = new Set(['node_modules', 'dist', '.git', '.tmp', 'tmp']),
): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(p, exts, out, skip);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(p);
  }
  return out;
}

function countFixtureImports(allNames: string[]): Map<string, number> {
  const fixtureDir = resolve(CONSUMER_TYPECHECK, 'src');
  const files = walkFiles(fixtureDir, ['.ts', '.tsx', '.cts', '.mts']);
  const counts = new Map(allNames.map((n) => [n, 0]));
  const importBlockRe = /import\s+(?:type\s+)?\{([^}]+)\}\s*from\s+['"]superdoc['"]/g;
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    let m;
    while ((m = importBlockRe.exec(src))) {
      const block = m[1].replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const rawSpec of block.split(',')) {
        const spec = rawSpec.trim().replace(/^type\s+/, '');
        const name = spec.split(/\s+as\s+/)[0].trim();
        const count = counts.get(name);
        if (count !== undefined) counts.set(name, count + 1);
      }
    }
  }
  return counts;
}

function readJsdocTypedefs(): Set<string> {
  const indexJs = resolve(REPO_ROOT, 'packages/superdoc/src/index.js');
  if (!existsSync(indexJs)) return new Set();
  const src = readFileSync(indexJs, 'utf8');
  const set = new Set<string>();
  const re = /@typedef\s+\{[^}]+\}\s+([$A-Z_a-z][$\w]*)/g;
  let m;
  while ((m = re.exec(src))) set.add(m[1]);
  return set;
}

function countMentionsIn(rootDir: string, allNames: string[], exts: string[]): Map<string, number> {
  const counts = new Map(allNames.map((n) => [n, 0]));
  if (!existsSync(rootDir)) return counts;
  const files = walkFiles(rootDir, exts);
  for (let i = 0; i < allNames.length; i += 200) {
    const batch = allNames.slice(i, i + 200).filter((n) => /^[$A-Z_a-z][$\w]*$/.test(n));
    if (!batch.length) continue;
    const re = new RegExp('\\b(' + batch.join('|') + ')\\b', 'g');
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      let m;
      while ((m = re.exec(src))) counts.set(m[1], (counts.get(m[1]) ?? Number.NaN) + 1);
    }
  }
  return counts;
}

function tick(v: boolean): string {
  return v ? '✓' : ' ';
}
function renderMarkdown(
  snapshot: RootSnapshot,
  allNames: string[],
  inDts: Set<string>,
  inDcts: Set<string>,
  inEsm: Set<string>,
  inCjs: Set<string>,
  fixtureCounts: Map<string, number>,
  jsdocSet: Set<string>,
  docCounts: Map<string, number>,
  exampleCounts: Map<string, number>,
  demoCounts: Map<string, number>,
): string {
  const lines: string[] = [];
  lines.push('# superdoc root export inventory (SD-3212 PR A0)');
  lines.push('');
  lines.push(`Generated: ${snapshot.generatedAt}`);
  lines.push(`Source: packed and installed \`tests/consumer-typecheck/node_modules/superdoc\``);
  lines.push('');
  lines.push('## Counts');
  lines.push('');
  lines.push('| Source | Path | Count |');
  lines.push('|---|---|---|');
  for (const key of SOURCE_KEYS) {
    const s = snapshot.sources[key];
    lines.push(`| ${key} | \`${s.path || '(missing)'}\` | ${s.names.length} |`);
  }
  lines.push(`| **union** |  | **${snapshot.counts.union}** |`);
  lines.push('');
  lines.push('## Divergences');
  lines.push('');
  const d = snapshot.divergences;
  lines.push(`- types.import only (not in types.require): ${d.typesImportVsRequire.onlyInImport.length}`);
  lines.push(`- types.require only (not in types.import): ${d.typesImportVsRequire.onlyInRequire.length}`);
  lines.push(`- ESM only (not in CJS): ${d.esmVsCjs.onlyInEsm.length}`);
  lines.push(`- CJS only (not in ESM): ${d.esmVsCjs.onlyInCjs.length}`);
  lines.push(`- typed but no runtime export (phantom risk): ${d.typesVsRuntime.typedOnly.length}`);
  lines.push(`- runtime export but not typed (silent shadow on root): ${d.typesVsRuntime.runtimeOnly.length}`);
  lines.push('');
  if (d.typesVsRuntime.runtimeOnly.length > 0) {
    lines.push('### Runtime-only names (no type)');
    lines.push('');
    for (const n of d.typesVsRuntime.runtimeOnly) lines.push(`- \`${n}\``);
    lines.push('');
  }
  if (d.typesVsRuntime.typedOnly.length > 0) {
    lines.push('### Type-only names (no runtime)');
    lines.push('');
    for (const n of d.typesVsRuntime.typedOnly) lines.push(`- \`${n}\``);
    lines.push('');
  }
  lines.push('## Evidence table');
  lines.push('');
  lines.push('| Name | dts | dcts | esm | cjs | fixtures | jsdoc | docs | examples | demos |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const n of allNames) {
    lines.push(
      `| \`${n}\` | ${tick(inDts.has(n))} | ${tick(inDcts.has(n))} | ${tick(inEsm.has(n))} | ${tick(inCjs.has(n))} | ` +
        `${fixtureCounts.get(n) || 0} | ${tick(jsdocSet.has(n))} | ${docCounts.get(n) || 0} | ${exampleCounts.get(n) || 0} | ` +
        `${demoCounts.get(n) || 0} |`,
    );
  }
  return lines.join('\n') + '\n';
}

function committedNames(committed: unknown, key: SourceKey): unknown[] {
  const names = recordField(recordField(committed, 'sources'), key)?.names;
  return Array.isArray(names) ? names : [];
}

function compareLocked(actualSnapshot: RootSnapshot): CompareResult {
  if (!existsSync(SNAPSHOT_JSON)) {
    return { ok: false, reason: `Snapshot does not exist at ${relative(REPO_ROOT, SNAPSHOT_JSON)}. Run --write.` };
  }
  const committed: unknown = JSON.parse(readFileSync(SNAPSHOT_JSON, 'utf8'));
  const violations: DriftViolation[] = [];
  for (const key of SOURCE_KEYS) {
    const a = actualSnapshot.sources[key].names.join(',');
    const c = committedNames(committed, key).join(',');
    if (a !== c) {
      const aSet = new Set<unknown>(actualSnapshot.sources[key].names);
      const cSet = new Set(committedNames(committed, key));
      const added = [...aSet]
        .filter((n) => !cSet.has(n))
        .map(String)
        .sort();
      const removed = [...cSet]
        .filter((n) => !aSet.has(n))
        .map(String)
        .sort();
      violations.push({ source: key, added, removed });
    }
  }
  return { ok: violations.length === 0, violations };
}

function enumerateSource(ts: typeof TypeScript, key: SourceKey, relPath: string | null): EnumeratedSource {
  if (!relPath) {
    return { path: null, names: [], error: 'not declared in package.json#exports' };
  }
  const abs = resolve(FIXTURE_SUPERDOC, relPath);
  if (!existsSync(abs)) {
    return { path: relPath, names: [], error: 'file missing' };
  }
  try {
    if (key === 'types.import' || key === 'types.require') {
      return { path: relPath, names: enumerateDtsExports(ts, abs), error: null };
    }
    if (key === 'import') {
      return { path: relPath, names: enumerateEsmBundleExports(abs), error: null };
    }
    return { path: relPath, names: enumerateCjsBundleExports(abs), error: null };
  } catch (err) {
    return { path: relPath, names: [], error: errorMessage(err) };
  }
}

export function run({ mode }: { mode: 'check' | 'write' }): { code: number } {
  if (!existsSync(FIXTURE_SUPERDOC)) {
    console.error('[SD-3212] superdoc is not installed in the fixture.');
    console.error('Run `node tests/consumer-typecheck/typecheck-matrix.mts` first (packs and installs).');
    return { code: 1 };
  }

  const ts = loadTypescript();
  const superdocPkg: unknown = JSON.parse(readFileSync(join(FIXTURE_SUPERDOC, 'package.json'), 'utf8'));
  const rootExport = recordField(recordField(superdocPkg, 'exports'), '.');
  if (!rootExport) {
    console.error('[SD-3212] No root export found in installed superdoc package.json#exports');
    return { code: 1 };
  }

  const sources = resolveRootSources(rootExport);
  const enumerated: Record<SourceKey, EnumeratedSource> = {
    'types.import': enumerateSource(ts, 'types.import', sources['types.import']),
    'types.require': enumerateSource(ts, 'types.require', sources['types.require']),
    import: enumerateSource(ts, 'import', sources.import),
    require: enumerateSource(ts, 'require', sources.require),
  };

  const allNames = [
    ...new Set([
      ...enumerated['types.import'].names,
      ...enumerated['types.require'].names,
      ...enumerated['import'].names,
      ...enumerated['require'].names,
    ]),
  ].sort();

  const inDts = new Set(enumerated['types.import'].names);
  const inDcts = new Set(enumerated['types.require'].names);
  const inEsm = new Set(enumerated['import'].names);
  const inCjs = new Set(enumerated['require'].names);

  const snapshot: RootSnapshot = {
    generatedAt: new Date().toISOString(),
    ticket: 'SD-3212 PR A0',
    package: 'superdoc',
    rootExport,
    sources: {
      'types.import': enumerated['types.import'],
      'types.require': enumerated['types.require'],
      import: enumerated['import'],
      require: enumerated['require'],
    },
    counts: {
      'types.import': enumerated['types.import'].names.length,
      'types.require': enumerated['types.require'].names.length,
      import: enumerated['import'].names.length,
      require: enumerated['require'].names.length,
      union: allNames.length,
    },
    divergences: {
      typesImportVsRequire: {
        onlyInImport: enumerated['types.import'].names.filter((n) => !inDcts.has(n)),
        onlyInRequire: enumerated['types.require'].names.filter((n) => !inDts.has(n)),
      },
      esmVsCjs: {
        onlyInEsm: enumerated['import'].names.filter((n) => !inCjs.has(n)),
        onlyInCjs: enumerated['require'].names.filter((n) => !inEsm.has(n)),
      },
      typesVsRuntime: {
        typedOnly: allNames.filter((n) => (inDts.has(n) || inDcts.has(n)) && !inEsm.has(n) && !inCjs.has(n)),
        runtimeOnly: allNames.filter((n) => !inDts.has(n) && !inDcts.has(n) && (inEsm.has(n) || inCjs.has(n))),
      },
    },
  };

  if (mode === 'write') {
    const fixtureCounts = countFixtureImports(allNames);
    const jsdocSet = readJsdocTypedefs();
    const docCounts = countMentionsIn(resolve(REPO_ROOT, 'apps/docs/content'), allNames, [
      '.md',
      '.mdx',
      '.ts',
      '.tsx',
    ]);
    const exampleCounts = countMentionsIn(resolve(REPO_ROOT, 'examples'), allNames, [
      '.js',
      '.ts',
      '.tsx',
      '.vue',
      '.md',
    ]);
    const demoCounts = countMentionsIn(resolve(REPO_ROOT, 'demos'), allNames, ['.js', '.ts', '.tsx', '.vue', '.md']);
    writeFileSync(SNAPSHOT_JSON, JSON.stringify(snapshot, null, 2) + '\n');
    writeFileSync(
      SNAPSHOT_MD,
      renderMarkdown(
        snapshot,
        allNames,
        inDts,
        inDcts,
        inEsm,
        inCjs,
        fixtureCounts,
        jsdocSet,
        docCounts,
        exampleCounts,
        demoCounts,
      ),
    );
    console.log(`[SD-3212] Wrote ${relative(REPO_ROOT, SNAPSHOT_JSON)}`);
    console.log(`[SD-3212] Wrote ${relative(REPO_ROOT, SNAPSHOT_MD)}`);
    console.log('Counts:');
    for (const key of SOURCE_KEYS) {
      console.log(`  ${key}: ${snapshot.sources[key].names.length}`);
    }
    console.log(`  union: ${snapshot.counts.union}`);
    return { code: 0 };
  }

  const result = compareLocked(snapshot);
  if (result.reason !== undefined) {
    console.error(`[SD-3212] ${result.reason}`);
    return { code: 1 };
  }
  if (!result.ok) {
    console.error('[SD-3212] Root export drift detected:');
    for (const v of result.violations) {
      console.error(`  source: ${v.source}`);
      if (v.added.length) console.error(`    + added: ${v.added.join(', ')}`);
      if (v.removed.length) console.error(`    - removed: ${v.removed.join(', ')}`);
    }
    return { code: 1 };
  }
  console.log('[SD-3212] Root exports match the committed snapshot.');
  return { code: 0 };
}
