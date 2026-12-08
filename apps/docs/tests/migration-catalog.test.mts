import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { DISPOSITION_DEFINITIONS, MIGRATION_CATALOG } from '../../../shared/common/migration/catalog.ts';
import {
  collectFeaturesByStatus,
  parseRuntimeExports,
  parseTypeExports,
  readCodeSubpaths,
  resolveConfigPath,
} from '../lib/migration/exports.ts';

const v1SurfaceUrl = new URL('../lib/migration/v1-surface.json', import.meta.url);
const v2PackageJson = fileURLToPath(new URL('../../../packages/superdoc/package.json', import.meta.url));
const v2EntryUrl = new URL('../../../packages/superdoc/src/public/index.ts', import.meta.url);

type V1Surface = {
  version: string;
  runtimeExports: string[];
  codeSubpaths: string[];
  subpathExports: Partial<Record<string, string[]>>;
};

function readProperty(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function readStringList(value: unknown, label: string): string[] {
  assert.ok(Array.isArray(value), `${label} is not an array`);
  return value.map((item: unknown) => {
    assert.equal(typeof item, 'string', `${label} holds a non-string entry`);
    return String(item);
  });
}

function parseV1Surface(value: unknown): V1Surface {
  const version = readProperty(value, 'version');
  assert.equal(typeof version, 'string', 'the v1 surface snapshot has no version');
  const subpathExports: Partial<Record<string, string[]>> = {};
  const recorded = readProperty(value, 'subpathExports') ?? {};
  assert.ok(typeof recorded === 'object' && recorded !== null, 'the v1 surface subpathExports is not an object');
  for (const [subpath, names] of Object.entries(recorded)) {
    subpathExports[subpath] = readStringList(names, `subpathExports.${subpath}`);
  }
  return {
    version: String(version),
    runtimeExports: readStringList(readProperty(value, 'runtimeExports'), 'runtimeExports'),
    codeSubpaths: readStringList(readProperty(value, 'codeSubpaths'), 'codeSubpaths'),
    subpathExports,
  };
}

const v1Surface = parseV1Surface(JSON.parse(await readFile(v1SurfaceUrl, 'utf8')));
const v2EntrySource = await readFile(v2EntryUrl, 'utf8');
const v2RuntimeExports = parseRuntimeExports(v2EntrySource);
const v2TypeExports = parseTypeExports(v2EntrySource);
const v2CodeSubpaths = await readCodeSubpaths(v2PackageJson);

const catalogById = new Map(MIGRATION_CATALOG.entries.map((entry) => [entry.id, entry]));

test('catalog entry ids are unique', () => {
  assert.equal(catalogById.size, MIGRATION_CATALOG.entries.length, 'Duplicate migration catalog id');
});

test('catalog records the v1 version it was derived from', () => {
  assert.equal(MIGRATION_CATALOG.v1Version, v1Surface.version);
});

test('AI Writer migration points to an application-owned integration', () => {
  const entry = catalogById.get('root.AIWriter');

  assert.equal(entry?.v2, 'ui.toolbar.customItems + Document API');
  assert.match(entry?.notes ?? '', /`doc\.insert\(\)` or `doc\.replace\(\)`/u);
});

test('catalog v1 counts match the committed v1 surface', () => {
  assert.equal(MIGRATION_CATALOG.v1ExportCount, v1Surface.runtimeExports.length);
  assert.equal(MIGRATION_CATALOG.v1SubpathCount, v1Surface.codeSubpaths.length);
});

test('every removed v1 runtime export is documented', () => {
  const surviving = new Set(v2RuntimeExports);
  const removed = v1Surface.runtimeExports.filter((name) => !surviving.has(name));
  const documented = new Set(
    MIGRATION_CATALOG.entries.filter((entry) => entry.id.startsWith('root.')).map((entry) => entry.v1),
  );

  const missing = removed.filter((name) => !documented.has(name));
  assert.deepEqual(missing, [], `Removed v1 exports missing from the migration catalog: ${missing.join(', ')}`);
});

test('every removed v1 subpath is documented', () => {
  const surviving = new Set(v2CodeSubpaths);
  const removed = v1Surface.codeSubpaths.filter((subpath) => !surviving.has(subpath));
  const documented = new Set(
    MIGRATION_CATALOG.entries.filter((entry) => entry.id.startsWith('subpath.')).map((entry) => entry.v1),
  );

  const missing = removed.filter((subpath) => !documented.has(`superdoc${subpath.slice(1)}`));
  assert.deepEqual(missing, [], `Removed v1 subpaths missing from the migration catalog: ${missing.join(', ')}`);
});

test('names dropped from surviving subpaths are documented', async () => {
  const v2SubpathEntries = {
    'superdoc/ui': '../../../packages/superdoc/src/public/ui.ts',
    'superdoc/ui/react': '../../../packages/superdoc/src/public/ui-react.ts',
  };

  const documented = new Set<string>();
  for (const entry of MIGRATION_CATALOG.entries) {
    documented.add(entry.v1);
    for (const symbol of entry.v1Symbols ?? []) documented.add(symbol);
  }

  for (const [subpath, entryPath] of Object.entries(v2SubpathEntries)) {
    const v1Names = v1Surface.subpathExports?.[subpath];
    assert.ok(v1Names, `The v1 surface snapshot records no export list for the surviving subpath ${subpath}`);

    const source = await readFile(new URL(entryPath, import.meta.url), 'utf8');
    const surviving = new Set([...parseRuntimeExports(source), ...parseTypeExports(source)]);

    const missing = v1Names.filter((name) => !surviving.has(name)).filter((name) => !documented.has(name));

    assert.deepEqual(
      missing,
      [],
      `${subpath} no longer exports ${missing.length} name(s) the v1 subpath did, and the catalog does not ` +
        `document them: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`,
    );
  }
});

test('the catalog does not claim a surviving export was removed', () => {
  const surviving = new Set(v2RuntimeExports);
  const wrong = MIGRATION_CATALOG.entries
    .filter((entry) => entry.id.startsWith('root.'))
    .filter((entry) => surviving.has(entry.v1))
    .map((entry) => entry.v1);

  assert.deepEqual(wrong, [], `Catalog claims these were removed, but v2 still exports them: ${wrong.join(', ')}`);
});

test('the catalog does not claim a surviving subpath was removed', () => {
  const surviving = new Set(v2CodeSubpaths.map((subpath) => `superdoc${subpath.slice(1)}`));
  const wrong = MIGRATION_CATALOG.entries
    .filter((entry) => entry.id.startsWith('subpath.'))
    .filter((entry) => surviving.has(entry.v1))
    .map((entry) => entry.v1);

  assert.deepEqual(wrong, [], `Catalog claims these were removed, but v2 still exports them: ${wrong.join(', ')}`);
});

test('unsupported entries offer no v2 replacement', () => {
  for (const entry of MIGRATION_CATALOG.entries) {
    if (entry.disposition !== 'unsupported') continue;
    assert.equal(entry.v2, null, `${entry.id} is unsupported but names a v2 replacement`);
  }
});

test('mechanical and redesign entries name a v2 replacement', () => {
  for (const entry of MIGRATION_CATALOG.entries) {
    if (entry.disposition === 'unsupported') continue;
    assert.ok(entry.v2, `${entry.id} is ${entry.disposition} but names no v2 replacement`);
  }
});

test('no entry is mechanical without compiled-fixture validation', () => {
  const mechanical = MIGRATION_CATALOG.entries.filter((entry) => entry.disposition === 'mechanical').map((e) => e.id);

  assert.deepEqual(
    mechanical,
    [],
    `Mechanical entries require a compiled consumer fixture, which does not exist yet: ${mechanical.join(', ')}. ` +
      'Classify these as `redesign` until fixture validation lands.',
  );
});

test('mechanical package replacements preserve the exported names', () => {
  const survivingSubpaths = new Set(v2CodeSubpaths.map((subpath) => `superdoc${subpath.slice(1)}`));
  survivingSubpaths.add('superdoc');

  for (const entry of MIGRATION_CATALOG.entries) {
    if (entry.disposition !== 'mechanical') continue;
    if (!entry.v2?.startsWith('superdoc') || entry.v2.includes('.')) continue;

    assert.ok(
      survivingSubpaths.has(entry.v2),
      `${entry.id} is mechanical and points at ${entry.v2}, which v2 does not publish`,
    );

    const v1Names = v1Surface.subpathExports?.[entry.v1];
    assert.ok(
      v1Names,
      `${entry.id} is mechanical, but the v1 surface snapshot records no export list for ${entry.v1}. ` +
        'A mechanical label cannot be verified without one; use `redesign` or add the list.',
    );

    const surviving = new Set(v2RuntimeExports.concat(v2TypeExports));
    const missing = v1Names.filter((name) => !surviving.has(name));
    assert.deepEqual(
      missing,
      [],
      `${entry.id} is mechanical, but ${missing.length}/${v1Names.length} names from ${entry.v1} ` +
        `do not exist at ${entry.v2}: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`,
    );
  }
});

test('config replacements resolve against the v2 Config interface', async () => {
  const configSource = await readFile(
    new URL('../../../packages/superdoc/src/core/types/index.ts', import.meta.url),
    'utf8',
  );

  for (const entry of MIGRATION_CATALOG.entries) {
    if (!entry.v2?.startsWith('config.')) continue;

    assert.ok(
      resolveConfigPath(configSource, entry.v2),
      `${entry.id} points at ${entry.v2}, which does not resolve as a property chain under the v2 Config`,
    );
  }
});

test('no entry recommends a not-shipped v2 feature as its replacement', async () => {
  const superDocSource = await readFile(
    new URL('../../../packages/superdoc/src/core/SuperDoc.ts', import.meta.url),
    'utf8',
  );

  const notShipped = collectFeaturesByStatus(superDocSource, 'not-shipped');

  const claimed = { 'root.ContextMenu': 'shell.context-menu', 'root.SlashMenu': 'shell.context-menu' };

  const known = new Set([...notShipped, ...collectFeaturesByStatus(superDocSource, 'supported')]);
  for (const feature of new Set(Object.values(claimed))) {
    assert.ok(known.has(feature), `${feature} is not in getV2FeatureMatrix(); this guard's mapping is stale`);
  }

  for (const [id, feature] of Object.entries(claimed)) {
    if (!notShipped.has(feature)) continue;

    const entry = catalogById.get(id);
    assert.ok(entry, `${id} is missing from the catalog`);
    assert.equal(
      entry.disposition,
      'unsupported',
      `${feature} is not-shipped, so ${id} must be unsupported rather than pointing at it`,
    );
  }
});

test('every catalog entry reaches the generated page', async () => {
  const page = await readFile(
    new URL('../content/docs/editor/migrate-from-v1/removed-apis.mdx', import.meta.url),
    'utf8',
  );

  const renderedCounts = new Map();
  for (const match of page.matchAll(/^\| (?:`([^`]+)`|([^|`][^|]*?)) +\|/gm)) {
    const cell = (match[1] ?? match[2]).trim();
    renderedCounts.set(cell, (renderedCounts.get(cell) ?? 0) + 1);
  }

  const catalogCounts = new Map();
  for (const entry of MIGRATION_CATALOG.entries) {
    catalogCounts.set(entry.v1, (catalogCounts.get(entry.v1) ?? 0) + 1);
  }

  const missing = [...catalogCounts.entries()]
    .filter(([v1, count]) => (renderedCounts.get(v1) ?? 0) < count)
    .map(([v1, count]) => `${v1} (${renderedCounts.get(v1) ?? 0}/${count} rows)`);

  assert.deepEqual(missing, [], `These catalog entries render no table row on the page: ${missing.join(', ')}`);
});

test('citation presentation guidance uses the visual handle API', () => {
  const entry = catalogById.get('runtime.citations.presentation');

  assert.ok(entry, 'runtime.citations.presentation is missing from the catalog');
  assert.ok(entry.notes, 'runtime.citations.presentation has no notes');
  assert.match(entry.notes, /ctx\.visuals\.inlineBox\([^)]*\)/);
  assert.match(entry.notes, /\.replace\(\[target\]\)/);
});

test('citation replacement guidance requires a collapsed insertion target', () => {
  const entry = catalogById.get('runtime.commands.replaceWithFieldAnnotation.citation');

  assert.ok(entry, 'runtime.commands.replaceWithFieldAnnotation.citation is missing from the catalog');
  assert.ok(entry.notes, 'runtime.commands.replaceWithFieldAnnotation.citation has no notes');
  assert.match(entry.notes, /citations\.insert.*accepts only a collapsed target/);
  assert.match(entry.notes, /derive .*insertion caret.*delete .*then pass the resulting collapsed caret/);
});

test('grouped entries list their symbols as structured data', () => {
  for (const entry of MIGRATION_CATALOG.entries) {
    if (entry.isGroup) {
      assert.ok(
        entry.v1Symbols?.length,
        `${entry.id} is marked isGroup but lists no v1Symbols, so its names are not addressable in the JSON`,
      );
    }

    if (entry.v1Symbols !== undefined) {
      assert.equal(
        entry.isGroup,
        true,
        `${entry.id} lists v1Symbols but is not marked isGroup; readers cannot tell whether v1 is a real symbol`,
      );
      assert.ok(
        entry.v1Symbols.length > 0,
        `${entry.id} declares an empty v1Symbols; omit the field or list the names it covers`,
      );
    }
  }
});

test('dropped subpath names are addressable in the published JSON', async () => {
  const addressable = new Set<string>();
  for (const entry of MIGRATION_CATALOG.entries) {
    addressable.add(entry.v1);
    for (const symbol of entry.v1Symbols ?? []) addressable.add(symbol);
  }

  const source = await readFile(new URL('../../../packages/superdoc/src/public/ui.ts', import.meta.url), 'utf8');
  const surviving = new Set([...parseRuntimeExports(source), ...parseTypeExports(source)]);

  const missing = (v1Surface.subpathExports?.['superdoc/ui'] ?? [])
    .filter((name) => !surviving.has(name))
    .filter((name) => !addressable.has(name));

  assert.deepEqual(missing, [], `Dropped names not addressable by exact lookup in the JSON: ${missing.join(', ')}`);
});

test('the export parser handles every facade declaration form', () => {
  const source = [
    'export function NewApi() {}',
    'export class NewClass {}',
    'export enum NewEnum { A }',
    'export const NewConst = 1;',
    'export type NewType = string;',
    'export interface NewInterface {}',
    "export { Named, Renamed as Alias } from './x';",
    "export type { NamedType } from './y';",
  ].join('\n');

  assert.deepEqual(parseRuntimeExports(source), ['Alias', 'Named', 'NewApi', 'NewClass', 'NewConst', 'NewEnum']);
  assert.deepEqual(parseTypeExports(source), ['NamedType', 'NewInterface', 'NewType']);
});

test('the feature-matrix parser is insensitive to formatting', () => {
  const forms = {
    multiline: "const m = [{ feature: 'a.b',\n  status: 'not-shipped',\n  reason: 'x' }];",
    oneLine: "const m = [{ feature: 'a.b', status: 'not-shipped' }];",
    doubleQuoted: 'const m = [{ feature: "a.b", status: "not-shipped" }];',
    reorderedKeys: "const m = [{ status: 'not-shipped', feature: 'a.b' }];",
  };

  for (const [form, source] of Object.entries(forms)) {
    assert.ok(collectFeaturesByStatus(source, 'not-shipped').has('a.b'), `Missed the ${form} form`);
  }
});

test('config path resolution rejects paths that do not exist', async () => {
  const configSource = await readFile(
    new URL('../../../packages/superdoc/src/core/types/index.ts', import.meta.url),
    'utf8',
  );

  for (const valid of ['config.toolbar', 'config.modules.ai', 'config.modules.comments']) {
    assert.ok(resolveConfigPath(configSource, valid), `${valid} should resolve`);
  }
  for (const invalid of ['config.notReal.contextMenu', 'config.modules.notReal.ai', 'config.completelyWrong.toolbar']) {
    assert.equal(resolveConfigPath(configSource, invalid), false, `${invalid} should not resolve`);
  }

  assert.ok(
    resolveConfigPath(configSource, 'config.ui.contextMenu.sections'),
    'config.ui.contextMenu.sections should resolve through the opt-out union',
  );
  assert.equal(
    resolveConfigPath(configSource, 'config.ui.contextMenu.notReal'),
    false,
    'a wrong leaf under a union branch should still fail',
  );

  const ambiguous = [
    'interface Config { ambiguous?: LeftShape | RightShape }',
    'interface LeftShape { shared?: { leaf?: string } }',
    'interface RightShape { shared?: { other?: string } }',
  ].join('\n');
  assert.equal(
    resolveConfigPath(ambiguous, 'config.ambiguous.shared'),
    false,
    'a multi-object union should not resolve to an arbitrary branch',
  );
});

test('unsupported entries do not quietly name a replacement', () => {
  const explained = new Set(['subpath.converter', 'root.SuperConverter']);

  const contradictory = MIGRATION_CATALOG.entries
    .filter((entry) => entry.disposition === 'unsupported' && !explained.has(entry.id))
    .filter((entry) => /`(SuperDoc|superdoc\.[\w.]+|config\.[\w.]+)`/.test(entry.notes ?? ''))
    .map((entry) => entry.id);

  assert.deepEqual(
    contradictory,
    [],
    `These are marked unsupported but their notes point at a v2 API: ${contradictory.join(', ')}. ` +
      'Either reclassify as `redesign`, or say in the notes why that surface is not a replacement.',
  );
});

test('every entry describes an observable symptom', () => {
  for (const entry of MIGRATION_CATALOG.entries) {
    assert.ok(entry.symptom.length > 0, `${entry.id} has no symptom`);
  }
});

test('runtime symptoms reach the generated page', async () => {
  const page = await readFile(
    new URL('../content/docs/editor/migrate-from-v1/removed-apis.mdx', import.meta.url),
    'utf8',
  );

  for (const entry of MIGRATION_CATALOG.entries) {
    if (entry.failureMode !== 'runtime' && entry.failureMode !== 'config-silent') continue;
    assert.ok(page.includes(entry.symptom), `${entry.id}'s symptom is missing from the generated page`);
  }
});

test('the disposition legend is published in both projections', async () => {
  const page = await readFile(
    new URL('../content/docs/editor/migrate-from-v1/removed-apis.mdx', import.meta.url),
    'utf8',
  );
  const json: unknown = JSON.parse(
    await readFile(new URL('../public/migration/v1-to-v2.json', import.meta.url), 'utf8'),
  );
  const dispositions = readProperty(json, 'dispositions');

  assert.ok(dispositions, 'The JSON does not publish disposition definitions');

  const used = new Set(MIGRATION_CATALOG.entries.map((entry) => entry.disposition));
  for (const [disposition, definition] of Object.entries(DISPOSITION_DEFINITIONS)) {
    assert.equal(
      readProperty(dispositions, disposition),
      definition,
      `The JSON definition for ${disposition} has drifted`,
    );
    assert.ok(page.includes(definition), `The page is missing the ${disposition} definition`);
  }

  for (const disposition of used) {
    assert.ok(DISPOSITION_DEFINITIONS[disposition], `Entries use ${disposition} but it has no published definition`);
  }
});

test('every docsPath resolves to a real page', async () => {
  const contentRoot = new URL('../content/docs/', import.meta.url);

  for (const entry of MIGRATION_CATALOG.entries) {
    if (!entry.docsPath) continue;

    const relative = entry.docsPath.replace(/^\/?/, '');
    const candidates = [new URL(`${relative}.mdx`, contentRoot), new URL(`${relative}/index.mdx`, contentRoot)];

    const found = await Promise.all(
      candidates.map((url) =>
        readFile(url, 'utf8').then(
          () => true,
          () => false,
        ),
      ),
    );
    assert.ok(found.includes(true), `${entry.id} links to ${entry.docsPath}, which has no page`);
  }
});

const DOCS_PATH_TEACHES_EXEMPT = new Map([
  ['subpath.types', 'links to the mental model for the whole surface, not one export'],
  ['subpath.super-editor', 'conceptual page; `activeEditor` is shown in query-content'],
  ['root.Editor', 'conceptual page; `activeEditor` is shown in query-content'],
]);

test('a docsPath teaches the replacement its row names', async () => {
  const contentRoot = new URL('../content/docs/', import.meta.url);

  const silent: string[] = [];
  const undeclared: string[] = [];
  for (const entry of MIGRATION_CATALOG.entries) {
    if (!entry.docsPath || !entry.v2) continue;
    if (DOCS_PATH_TEACHES_EXEMPT.has(entry.id)) continue;

    const relative = entry.docsPath.replace(/^\/?/, '');
    let page: string | null = null;
    for (const candidate of [`${relative}.mdx`, `${relative}/index.mdx`]) {
      page = await readFile(new URL(candidate, contentRoot), 'utf8').then(
        (text) => text,
        () => page,
      );
    }
    if (page == null) continue;

    const named = entry.v2.split(' ')[0];
    const derivable = named.includes('.') || named.includes('/');
    if (!entry.docsMarker && !derivable) {
      undeclared.push(`${entry.id} -> v2 \`${entry.v2}\` names no member path; set docsMarker`);
      continue;
    }

    const marker = entry.docsMarker ?? (named.split('.').pop() ?? '').replace(/\(\)$/, '');
    if (marker && !page.includes(marker)) {
      silent.push(`${entry.id} -> ${entry.docsPath} never mentions \`${marker}\``);
    }
  }

  assert.deepEqual(
    undeclared,
    [],
    `These rows link to a page but give this check nothing specific to look for:\n  ${undeclared.join('\n  ')}\n` +
      'Set docsMarker to the text the page must contain.',
  );

  assert.deepEqual(
    silent,
    [],
    `These rows link to a page that does not teach the replacement they name:\n  ${silent.join('\n  ')}\n` +
      'Point docsPath at a page that documents the method, add that section, or omit docsPath.',
  );
});

test('generated migration outputs are current', async () => {
  const outputs = ['content/docs/editor/migrate-from-v1/removed-apis.mdx', 'public/migration/v1-to-v2.json'];
  const before = await Promise.all(outputs.map((path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')));

  await import('../scripts/generate-migration-catalog.ts');

  const after = await Promise.all(outputs.map((path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')));

  for (const [index, path] of outputs.entries()) {
    assert.equal(
      after[index],
      before[index],
      `${path} is stale. Run: pnpm --filter @superdoc/docs generate:migration-catalog`,
    );
  }
});
