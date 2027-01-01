import type * as PageTree from 'fumadocs-core/page-tree';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test, type TestContext } from 'node:test';
import ts from 'typescript';
import { loader, type MetaData, type PageData, type VirtualFile } from 'fumadocs-core/source';
import type { ReactNode } from 'react';
import type { PermissionResolverParams, ProofingSegment, SuperDocMutationAffect } from 'superdoc';
import type { SelectionSlice, SelectionTarget, SliceStatus } from 'superdoc/ui';
import type { DocumentApiReferenceModel } from '../lib/document-api-reference/types.ts';
import { isRecord } from '../lib/object-guards.ts';
import { importWithFakes, setGlobals } from './support/snippet-modules.mts';
import {
  openSelectionPromptApp,
  rect,
  selectionRange,
  textRange,
  type Rect,
  type SelectionPromptSurface,
} from './support/selection-prompt.mts';
import { openDemo } from './support/demo-runtime.mts';
import {
  runtimeStub,
  uiModuleStub,
  type FakeDocumentApi,
  type FakeSuperDoc,
  type SuperDocOptions,
  type ZoomListener,
} from './support/superdoc-fakes.mts';
import { openReviewFindingsDemo } from './support/review-findings-demo.mts';

type JsonRecord = Record<string, unknown>;

function record(value: unknown, label: string): JsonRecord {
  assert.ok(isRecord(value), `${label} must be an object`);
  return value;
}

function list(value: unknown, label: string): unknown[] {
  assert.ok(Array.isArray(value), `${label} must be an array`);
  return value;
}

function text(value: unknown, label: string): string {
  assert.ok(typeof value === 'string', `${label} must be a string`);
  return value;
}

function strings(value: unknown, label: string): string[] {
  return list(value, label).map((item) => text(item, label));
}

function parseJson(source: string): unknown {
  const parsed: unknown = JSON.parse(source);
  return parsed;
}

async function readJson(url: URL): Promise<unknown> {
  return parseJson(await readFile(url, 'utf8'));
}

async function readMetaPages(url: URL): Promise<string[]> {
  return strings(record(await readJson(url), 'meta.json').pages, 'meta.json pages');
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isOptional(value: unknown, type: 'string' | 'boolean'): boolean {
  return value === undefined || typeof value === type;
}

function isMetaData(value: unknown): value is MetaData {
  return (
    isRecord(value) &&
    (value.pages === undefined || isStringArray(value.pages)) &&
    ['icon', 'title', 'pagesIndex', 'description'].every((key) => isOptional(value[key], 'string')) &&
    ['root', 'defaultOpen', 'collapsible'].every((key) => isOptional(value[key], 'boolean'))
  );
}

function metaData(value: unknown): MetaData {
  assert.ok(isMetaData(value), 'meta.json must match the Fumadocs meta shape');
  return value;
}

function at(value: unknown, ...keys: string[]): unknown {
  let current = value;
  for (const key of keys) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
}

async function readRecord(url: URL, label: string): Promise<JsonRecord> {
  return record(await readJson(url), label);
}

type PageMove = { source: string; destination: string; reason: string | undefined };

async function readRedirectsConfig(url: URL): Promise<{ pageMoves: PageMove[] }> {
  const config = await readRecord(url, 'redirects.json');
  const pageMoves = list(config.pageMoves, 'redirects.json pageMoves').map((entry) => {
    const move = record(entry, 'page move');
    return {
      source: text(move.source, 'page move source'),
      destination: text(move.destination, 'page move destination'),
      reason: move.reason === undefined ? undefined : text(move.reason, 'page move reason'),
    };
  });
  return { pageMoves };
}

function present<T>(value: T | null | undefined, label: string): T {
  assert.ok(value !== null && value !== undefined, `${label} is missing`);
  return value;
}

type GeneratedConfigField = {
  name: string;
  type?: string;
  typeName?: string;
  description?: string;
  default?: string;
  deprecated?: boolean;
};

function isGeneratedConfigField(value: unknown): value is GeneratedConfigField {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    ['type', 'typeName', 'description', 'default'].every((key) => isOptional(value[key], 'string')) &&
    isOptional(value.deprecated, 'boolean')
  );
}

async function readConfigReference(url: URL): Promise<{ fields: GeneratedConfigField[] }> {
  const fields = list((await readRecord(url, url.pathname)).fields, `${url.pathname} fields`);
  assert.ok(fields.every(isGeneratedConfigField), `${url.pathname} fields must be generated config fields`);
  return { fields };
}

function isReferenceModel(value: unknown): value is DocumentApiReferenceModel {
  if (!isRecord(value)) return false;
  const { schemaDialect, definitions, groups, operations, examples } = value;
  return (
    typeof schemaDialect === 'string' &&
    isRecord(definitions) &&
    Array.isArray(groups) &&
    groups.every((group) => isRecord(group) && typeof group.key === 'string' && isStringArray(group.operationIds)) &&
    isRecord(operations) &&
    Object.values(operations).every(
      (operation) =>
        isRecord(operation) &&
        typeof operation.operationId === 'string' &&
        typeof operation.path === 'string' &&
        isRecord(operation.schemas) &&
        isRecord(operation.metadata),
    ) &&
    isRecord(examples) &&
    Object.values(examples).every(
      (example) => isRecord(example) && typeof example.sourcePath === 'string' && typeof example.code === 'string',
    )
  );
}

async function readReferenceModel(url: URL): Promise<DocumentApiReferenceModel> {
  const model = await readJson(url);
  assert.ok(isReferenceModel(model), 'The generated Document API reference model must keep its shape');
  return model;
}

function resolverParams(permission: string): PermissionResolverParams {
  return {
    permission,
    role: undefined,
    isInternal: undefined,
    defaultDecision: true,
    comment: null,
    trackedChange: null,
    currentUser: null,
    superdoc: null,
  };
}

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const contentRoot = new URL('../content/docs/', import.meta.url);
const changelogRoot = new URL('../content/changelog/', import.meta.url);
const nodeExecutable = process.env.SUPERDOC_NODE_EXECUTABLE ?? process.execPath;

async function assertRecordedExample(actual: string, name: string) {
  const file = new URL(`__snapshots__/content/${name}.txt`, import.meta.url);
  assert.equal(actual, await readFile(file, 'utf8'), `Recorded example: ${name}`);
}

test('config, interface string, icon, and styling hook references regenerate to the committed files', async () => {
  const docsWorkspace = dirname(await realpath(new URL('../package.json', import.meta.url)));
  for (const script of [
    'generate:config-reference',
    'generate:interface-strings',
    'generate:icon-gallery',
    'generate:styling-hooks',
  ]) {
    const generate = spawnSync('pnpm', ['run', script], { cwd: docsWorkspace, encoding: 'utf8' });
    assert.equal(generate.status, 0, generate.stderr);
  }
  const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=all', '--', 'generated'], {
    cwd: docsWorkspace,
    encoding: 'utf8',
  });
  assert.equal(status.status, 0, status.stderr);
  assert.equal(
    status.stdout,
    '',
    'Commit the output of `pnpm run generate:config-reference`, `pnpm run generate:interface-strings`, `pnpm run generate:icon-gallery`, and `pnpm run generate:styling-hooks`.',
  );
});

test('icon gallery lists every ui.icons key with its built-in icons and surfaces', async () => {
  const { BUILT_IN_ICONS } = await import('../../../shared/common/icons/registry.js');
  const { iconGallery, renderIconGalleryMarkdown } = await import('../lib/icon-gallery.ts');
  const byId = new Map(iconGallery.icons.map((entry) => [entry.id, entry]));
  assert.equal(byId.size, iconGallery.icons.length, 'gallery ids are unique');
  for (const id of Object.keys(BUILT_IN_ICONS)) assert.ok(byId.get(id)?.shared, `${id} shows its registry icon`);
  for (const entry of iconGallery.icons) {
    assert.ok(entry.toolbar || entry.shared, `${entry.id} has a built-in icon`);
    assert.equal(entry.surfaces.includes('toolbar'), Boolean(entry.toolbar), `${entry.id} toolbar surface`);
    for (const svg of [entry.toolbar, entry.shared].filter(Boolean)) {
      assert.match(svg ?? '', /^<svg\b[^>]*width="100%" height="100%"/u, `${entry.id} renders at the cell size`);
    }
  }
  assert.deepEqual(byId.get('bold')?.surfaces, ['toolbar']);
  assert.deepEqual(byId.get('table')?.surfaces, ['toolbar', 'context-menu']);
  assert.deepEqual(byId.get('accept-change')?.surfaces, ['context-menu']);
  assert.deepEqual(byId.get('close')?.surfaces, ['dialog']);
  assert.deepEqual(byId.get('move-table')?.surfaces, ['on-page']);

  const page = await readFile(new URL('editor/built-in-ui/icons.mdx', contentRoot), 'utf8');
  assert.match(page, /^<IconGallery \/>$/mu);
  const markdown = renderIconGalleryMarkdown();
  for (const entry of iconGallery.icons)
    assert.ok(markdown.includes(`| \`${entry.id}\` |`), `${entry.id} in agent Markdown`);
  assert.match(markdown, /\| `table` \| Toolbar, Context menu \|/u);
});

test('styling hooks list the built-in UI class hooks and every deprecated class and variable name', async () => {
  const { DEPRECATED_CLASS_ALIASES } =
    await import('../../../packages/superdoc/src/components/deprecated-class-aliases.ts');
  const {
    deprecatedTokens,
    renderDeprecatedClassesMarkdown,
    renderDeprecatedTokensMarkdown,
    renderStylingHooksMarkdown,
    stylingHooks,
  } = await import('../lib/styling-hooks.ts');
  const { themeTokens } = await import('../lib/theme-token-reference.ts');
  const byName = new Map(stylingHooks.components.map((entry) => [entry.component, entry]));
  assert.equal(byName.size, stylingHooks.components.length, 'component names are unique');

  for (const entry of stylingHooks.components) {
    const appShellRoot = entry.component === 'SuperDoc' ? entry.root : [];
    for (const hook of [...entry.root, ...entry.parts].filter((hook) => !appShellRoot.includes(hook))) {
      assert.match(
        hook,
        /^(?:\.sd-[\w-]+|\[data-sd-part="[\w-]+"\]|\[class\*="sd-[\w-]+"\])$/u,
        `${entry.component} ${hook} is an sd- hook`,
      );
      assert.doesNotMatch(hook, /^\.sd-v2-/u, `${entry.component} ${hook} is not an engine class`);
    }
    assert.equal(new Set([...entry.root, ...entry.parts]).size, entry.root.length + entry.parts.length);
  }
  assert.deepEqual(
    byName.get('SuperDoc')?.root,
    ['.superdoc', '.superdoc--contained', '.superdoc--web-layout', '.superdoc--with-sidebar'],
    'the app shell keeps its documented .superdoc root and superdoc-- modifiers, the one root hook without the sd- prefix',
  );
  for (const [owner, pairs] of Object.entries(DEPRECATED_CLASS_ALIASES)) {
    const component = byName.get(
      owner
        .split('/')
        .pop()
        ?.replace(/\.vue$/u, '') ?? '',
    );
    for (const [name] of pairs) {
      assert.ok(!component?.root.includes(`.${name}`) && !component?.parts.includes(`.${name}`), `${owner} ${name}`);
    }
  }
  assert.ok(byName.get('BookmarkDialog')?.root.includes('.sd-bookmark-dialog'));
  assert.ok(byName.get('BookmarkDialog')?.parts.includes('.sd-bookmark-dialog__field'));
  assert.deepEqual(
    byName.get('FormTextInput')?.root.filter((hook) => !hook.includes('--')),
    ['.sd-bare-input', '.sd-form-field'],
  );
  assert.ok(byName.get('FormButton')?.root.includes('.sd-icon-button'), 'script-built root classes are found');
  assert.ok(byName.get('SurfaceFloating')?.root.includes('.sd-surface-floating--top-left'), 'templated modifiers');
  assert.ok(byName.get('ToolbarButton')?.root.includes('[data-sd-part="toolbar-item"]'));
  assert.ok(byName.get('ToolbarButton')?.parts.includes('.sd-disabled'), 'another component alias stays a hook');
  assert.ok(byName.get('HeaderFooterOverlay'), 'on-page controls are listed');
  assert.equal(byName.get('AIWriter'), undefined, 'deprecated components are not listed');
  assert.ok(
    byName.get('TablePropertiesDialog')?.parts.includes('.sd-table-properties-dialog__alignment-glyph--h-left'),
  );
  assert.ok(byName.get('ToolbarInsertTableGrid')?.parts.includes('.sd-selected'), 'script-built parts are found');
  assert.ok(byName.get('PasswordPromptDialog')?.parts.includes('.sd-password-prompt__btn--submit'), 'prop classes');
  assert.ok(byName.get('ButtonGroup')?.parts.includes('.sd-toolbar-dropdown-menu'), 'menu-props classes');
  assert.ok(byName.get('ToolbarButton')?.root.includes('.sd-toolbar-item--doc-mode-compact'), 'toolbar item classes');
  assert.ok(byName.get('ToolbarButton')?.root.includes('.sd-toolbar-overflow-trigger'), 'toolbar item classes');
  assert.ok(byName.get('ToolbarButtonIcon')?.parts.includes('[class*="sd-toolbar-icon__icon--"]'), 'class families');

  const listed = new Set(stylingHooks.components.flatMap((entry) => [...entry.root, ...entry.parts]));
  for (const { name, replacement } of stylingHooks.deprecatedClasses) {
    for (const [hook] of replacement.matchAll(/\.sd-[\w-]+|\[class\*="sd-[\w-]+"\]/gu)) {
      assert.ok(listed.has(hook), `${name} points to ${hook}, which the page lists as a hook`);
    }
  }

  const aliases = Object.values(DEPRECATED_CLASS_ALIASES).flat();
  assert.equal(stylingHooks.deprecatedClasses.length, aliases.length);
  for (const [name, replacement] of aliases) {
    assert.ok(
      stylingHooks.deprecatedClasses.some((entry) => entry.name === `.${name}` && entry.replacement === replacement),
      `${name} lists its replacement`,
    );
  }
  assert.deepEqual(
    deprecatedTokens.map((token) => token.name),
    themeTokens.filter((token) => token.replacedBy).map((token) => token.name),
  );
  assert.ok(deprecatedTokens.length > 0);

  const page = await readFile(new URL('editor/built-in-ui/styling-hooks.mdx', contentRoot), 'utf8');
  for (const component of ['<StylingHooks />', '<DeprecatedClassNames />', '<DeprecatedTokenNames />']) {
    assert.match(page, new RegExp(`^${component}$`, 'mu'));
  }
  assert.match(page, /through 2\.x and are planned for removal in the next major version/u);
  for (const heading of ['What you can target', "What you can't target", 'Target a component']) {
    assert.match(page, new RegExp(`^## ${heading}$`, 'mu'), heading);
  }
  for (const excluded of [
    'DOM structure',
    '`data-v-*` attributes',
    "Classes this page doesn't list",
    'Inline styles',
  ]) {
    assert.ok(page.includes(`**${excluded}.**`), `the page says ${excluded} is not a hook`);
  }
  assert.ok(page.includes('`.sd-theme-scope`'), 'the page keeps the theme scope the Theming guide documents');
  for (const portalPart of [
    '`[data-sd-part="dropdown-menu"]`',
    '`.sd-font-combobox__listbox`',
    '`.sd-toolbar-overflow-menu`',
  ]) {
    assert.ok(page.includes(portalPart), `the page says ${portalPart} renders apart from its component's root`);
  }
  assert.match(renderStylingHooksMarkdown(), /\| BookmarkDialog \| `\.sd-bookmark-dialog` \| /u);
  assert.match(
    renderStylingHooksMarkdown(),
    /\| BookmarkDialog \| [^\n]* \| `--sd-ui-danger`, `--sd-ui-field-border`[^\n]* \|$/mu,
    'agent Markdown lists the variables each component reads',
  );
  assert.match(renderDeprecatedClassesMarkdown(), /\| `\.bookmark-panel` \| `\.sd-bookmark-dialog` \| Dialogs \|/u);
  const onlyDialogs = { ...stylingHooks, components: stylingHooks.components.filter(({ area }) => area === 'dialogs') };
  assert.doesNotMatch(renderStylingHooksMarkdown(onlyDialogs), /### Toolbar/u, 'renders the hooks it is given');
  const withoutHooks = {
    ...onlyDialogs,
    components: [
      ...onlyDialogs.components,
      { component: 'HooklessDialog', area: 'dialogs' as const, root: [], parts: [], variables: ['--sd-ui-bg'] },
    ],
  };
  assert.match(renderStylingHooksMarkdown(withoutHooks), /\| BookmarkDialog \|/u);
  assert.doesNotMatch(
    renderStylingHooksMarkdown(withoutHooks),
    /\| HooklessDialog \|/u,
    'components without a root or part hook stay off the page',
  );
  const tokenMarkdown = renderDeprecatedTokensMarkdown();
  for (const token of deprecatedTokens) assert.ok(tokenMarkdown.includes(`| \`${token.name}\` |`), token.name);
});

const builtInUiRoots = [
  'packages/superdoc/src/components',
  'packages/superdoc/src/internal/toolbar',
  'shared/common/components',
];
const builtInUiFiles = ['packages/superdoc/src/SuperDoc.vue'];
const unlistedBuiltInUi = new Set(['AIWriter']);

test('styling hooks list every built-in UI component, its root hook, and the current variables it reads', async () => {
  const { stylingHooks } = await import('../lib/styling-hooks.ts');
  const { themeTokens } = await import('../lib/theme-token-reference.ts');
  const publicRoot = new URL('../../../', import.meta.url);
  const shipped = new Set<string>();
  for (const root of builtInUiRoots) {
    for (const file of await readdir(new URL(`${root}/`, publicRoot), { recursive: true })) {
      if (file.endsWith('.vue') && !file.includes('node_modules')) shipped.add(basename(file, '.vue'));
    }
  }
  for (const file of builtInUiFiles) {
    await access(new URL(file, publicRoot));
    shipped.add(basename(file, '.vue'));
  }
  const byName = new Map(stylingHooks.components.map((entry) => [entry.component, entry]));
  assert.deepEqual(
    [...byName.keys()].sort(),
    [...shipped].filter((name) => !unlistedBuiltInUi.has(name)).sort(),
    'every shipped built-in UI component has a styling hooks entry; run pnpm run generate:styling-hooks',
  );

  const withoutRootHook = stylingHooks.components
    .filter(({ root }) => root.length === 0)
    .map(({ component }) => component);
  assert.deepEqual(
    withoutRootHook,
    [],
    'a built-in UI component needs an sd- class on its root element, named sd-<component-name> in kebab case, so customer CSS can target it',
  );
  assert.ok(
    byName.get('FontSizeCombobox')?.root.includes('.sd-font-size-combobox'),
    'classes on a child component root',
  );

  const current = new Set(themeTokens.filter(({ replacedBy }) => replacedBy === null).map(({ name }) => name));
  for (const { component, variables } of stylingHooks.components) {
    assert.deepEqual(variables, [...new Set(variables)].sort(), `${component} variables are sorted and unique`);
    for (const name of variables) assert.ok(current.has(name), `${component} reads ${name}, a current variable`);
  }
  assert.ok(byName.get('CrossReferenceDialog')?.variables.includes('--sd-ui-cross-reference-list-height'));
  assert.ok(byName.get('Avatar')?.variables.length, 'components list the variables they read');
  assert.deepEqual(
    byName.get('SuperDoc')?.variables.filter((name) => name.startsWith('--sd-ui-tools-')),
    [
      '--sd-ui-tools-gap',
      '--sd-ui-tools-icon-size',
      '--sd-ui-tools-item-bg',
      '--sd-ui-tools-item-radius',
      '--sd-ui-tools-item-size',
    ],
    'the app shell lists the floating tool variables',
  );
  assert.ok(
    stylingHooks.components.every(({ variables }) => !variables.includes('--sd-action-primary')),
    'deprecated names are left out',
  );
});

test('interaction permissions guide separates instance actions, resolver checks, and backend authorization', async () => {
  const page = await readFile(new URL('editor/interaction-permissions.mdx', contentRoot), 'utf8');
  for (const layer of ['`interaction`', '`permissionResolver`', 'Trusted backend']) {
    assert.ok(page.includes(layer), `decision table must explain ${layer}`);
  }
  for (const level of ['read', 'write', 'resolve']) {
    assert.match(page, new RegExp('\\|\\s+`' + level + '`\\s+\\|', 'u'));
  }
  assert.match(page, /interaction\.trackedChanges\.allowDecisions/u);
  assert.match(page, /cannot override[\s\S]*interaction/u);
  assert.match(page, /Document API[\s\S]*permissionResolver/u);
  assert.match(page, /arbitrary DOCX[\s\S]*collaboration updates/u);
});

test('interaction permissions guide documents the resolver contract and runtime permission keys', async () => {
  const page = await readFile(new URL('editor/interaction-permissions.mdx', contentRoot), 'utf8');
  const { PERMISSIONS } = await import('../../../packages/superdoc/src/core/collaboration/permissions.js');
  for (const permission of Object.values(PERMISSIONS)) {
    assert.ok(page.includes(`\`${permission}\``), `missing resolver key ${permission}`);
  }
  assert.match(page, /synchronous/u);
  assert.match(page, /`undefined`[\s\S]*`defaultDecision`/u);
  assert.match(page, /COMMENTS_DELETE_OTHER/u);
  assert.match(page, /snippets\/editor\/interaction-permissions\.ts/u);
  const example = await readFile(new URL('../snippets/editor/interaction-permissions.ts', import.meta.url), 'utf8');
  assert.match(example, /return undefined/u);
  const { permissionOptions } = await import('../snippets/editor/interaction-permissions.ts');
  for (const permission of ['COMMENTS_DELETE_OTHER', 'REJECT_OTHER']) {
    assert.equal(permissionOptions.permissionResolver(resolverParams(permission)), false);
  }
  for (const permission of ['COMMENTS_DELETE_OWN', 'RESOLVE_OTHER', 'VERSION_HISTORY']) {
    assert.equal(permissionOptions.permissionResolver(resolverParams(permission)), undefined);
  }
  assert.match(page, /constants[\s\S]*do not/u);
});

test('interaction permissions guide is reachable from navigation, configuration, and comment workflows', async () => {
  const pages = await readMetaPages(new URL('editor/meta.json', contentRoot));
  assert.ok(pages.includes('interaction-permissions'));
  for (const path of [
    'editor/configuration.mdx',
    'editor/comments.mdx',
    'editor/built-in-ui/comments.mdx',
    'editor/custom-ui/comments.mdx',
    'editor/review-workflow.mdx',
  ]) {
    const page = await readFile(new URL(path, contentRoot), 'utf8');
    assert.ok(page.includes('/editor/interaction-permissions'), `${path} must link to the decision path`);
  }
});

test('locks guide separates each lock layer from backend authorization', async () => {
  const page = await readFile(new URL('editor/locks-and-protection.mdx', contentRoot), 'utf8');
  for (const api of ['setLocked', 'setLockMode', 'setEditingRestriction', 'permissionRanges.create', 'Your service']) {
    assert.ok(page.includes(api), `comparison table must include ${api}`);
  }
  assert.match(page, /does not block any edit/u);
  assert.match(page, /overrideContentLock: true/u);
  assert.match(page, /not a collaboration lock and not server authorization/u);
  assert.match(page, /runtimeEnforced/u);
  assert.match(page, /does\s+not ask for or verify the password/u);
  assert.match(page, /\/editor\/collaboration\/control-room-access/u);

  const pages = await readMetaPages(new URL('editor/meta.json', contentRoot));
  assert.equal(pages.indexOf('locks-and-protection'), pages.indexOf('interaction-permissions') + 1);
  for (const path of [
    'editor/interaction-permissions.mdx',
    'editor/secure-integration.mdx',
    'editor/content-controls/lock-template-fields.mdx',
    'editor/lifecycle-and-events.mdx',
  ]) {
    const linking = await readFile(new URL(path, contentRoot), 'utf8');
    assert.ok(linking.includes('/editor/locks-and-protection'), `${path} must link to the locks guide`);
  }
});

test('Editor navigation places setup and accessibility before feature depth', async () => {
  const pages = await readMetaPages(new URL('editor/meta.json', contentRoot));
  const sectionOf = (page: string) => {
    const position = pages.indexOf(page);
    assert.notEqual(position, -1, `${page} must remain discoverable`);
    return pages.slice(0, position).findLast((entry) => entry.startsWith('---'));
  };
  assert.ok(!pages.includes('---Production---'));
  for (const page of ['lifecycle-and-events', 'load-and-save-documents', 'export-options']) {
    assert.equal(sectionOf(page), '---Get started---');
  }
  assert.equal(sectionOf('accessibility'), '---Interface---');
  assert.equal(sectionOf('version-history'), '---Features---');
  for (const page of ['performance-and-large-documents', 'secure-integration', 'telemetry', 'license']) {
    assert.ok(!pages.includes(page), `${page} is listed under Resources, not the Editor section`);
  }

  const editorRoot = new URL('editor/', contentRoot);
  const files: VirtualFile[] = [];
  for (const path of await readdir(editorRoot, { recursive: true })) {
    if (path.endsWith('.mdx')) {
      files.push({ type: 'page', path, data: {} });
    } else if (path.endsWith('meta.json')) {
      files.push({ type: 'meta', path, data: metaData(await readJson(new URL(path, editorRoot))) });
    }
  }
  const source = loader({ baseUrl: '/editor', source: { files } });
  const nodes = source.pageTree.children;
  assert.deepEqual(
    nodes.filter((node) => node.type === 'separator').map((node) => node.name),
    ['Get started', 'Interface', 'Features'],
  );
  assert.ok(
    !nodes.some(
      (node) => node.type === 'page' && (node.name === '---' || ('url' in node && node.url.endsWith('/---'))),
    ),
  );
});
const snippetsRoot = fileURLToPath(new URL('../snippets/', import.meta.url));
const snippetsRootPrefix = snippetsRoot.endsWith('/') ? snippetsRoot : `${snippetsRoot}/`;
const examplesRoot = fileURLToPath(new URL('../../../examples/', import.meta.url));
const examplesRootPrefix = examplesRoot.endsWith('/') ? examplesRoot : `${examplesRoot}/`;
const runtimeConfigUrl = new URL('../config/editor-demo-runtime.json', import.meta.url);
const layoutUrl = new URL('../lib/layout.tsx', import.meta.url);
const docsHomeUrl = new URL('../components/docs-home.tsx', import.meta.url);
const builtInUiMetaUrl = new URL('../content/docs/editor/built-in-ui/meta.json', import.meta.url);
const builtInUiMapUrl = new URL('../components/embeds/built-in-ui-map.tsx', import.meta.url);
const fontsPageUrl = new URL('../content/docs/editor/fonts.mdx', import.meta.url);
const editorDemoUrl = new URL('../components/embeds/editor-demo.tsx', import.meta.url);
const customBoldDemoUrl = new URL('../components/embeds/custom-bold-demo.tsx', import.meta.url);
const customDocumentControlsDemoUrl = new URL(
  '../components/embeds/custom-document-controls-demo.tsx',
  import.meta.url,
);
const customCommandDemoUrl = new URL('../components/embeds/custom-command-demo.tsx', import.meta.url);
const customCommandShortcutUrl = new URL('../components/embeds/custom-command-shortcut.ts', import.meta.url);
const customCommandPageUrl = new URL('../content/docs/editor/custom-ui/custom-commands.mdx', import.meta.url);
const customCommandExampleUrl = new URL('../snippets/editor/custom-command.ts', import.meta.url);
const customCommandMarkupUrl = new URL('../snippets/editor/custom-command.html', import.meta.url);
const customUiMetaUrl = new URL('../content/docs/editor/custom-ui/meta.json', import.meta.url);
const customUiOverviewPageUrl = new URL('../content/docs/editor/custom-ui/overview.mdx', import.meta.url);
const customUiSetupPageUrl = new URL('../content/docs/editor/custom-ui/controller-setup.mdx', import.meta.url);
const customToolbarPageUrl = new URL('../content/docs/editor/custom-ui/formatting-controls.mdx', import.meta.url);
const customCommentsPageUrl = new URL('../content/docs/editor/custom-ui/comments.mdx', import.meta.url);
const customCommentsDemoUrl = new URL('../components/embeds/custom-comments-demo.tsx', import.meta.url);
const customTrackChangesPageUrl = new URL('../content/docs/editor/custom-ui/tracked-changes.mdx', import.meta.url);
const customTrackChangesDemoUrl = new URL('../components/embeds/custom-track-changes-demo.tsx', import.meta.url);
const customContentControlsPageUrl = new URL('../content/docs/editor/custom-ui/content-controls.mdx', import.meta.url);
const customContentControlsDemoUrl = new URL('../components/embeds/custom-content-controls-demo.tsx', import.meta.url);
const templatePopulationDemoUrl = new URL('../components/embeds/template-population-demo.tsx', import.meta.url);
const contentControlAuthoringDemoUrl = new URL(
  '../components/embeds/content-control-authoring-demo.tsx',
  import.meta.url,
);
const contentControlAuthoringFixtureUrl = new URL('../public/fixtures/service-agreement-draft.docx', import.meta.url);
const contentControlAuthoringExampleFixtureUrl = new URL(
  '../../../examples/content-controls/public/service-agreement-draft.docx',
  import.meta.url,
);
const contentControlLocksDemoUrl = new URL('../components/embeds/content-control-locks-demo.tsx', import.meta.url);
const editorDemoViewControlsUrl = new URL('../components/embeds/editor-demo-view-controls.tsx', import.meta.url);
const docsComponentsCssUrl = new URL('../components/docs-components.css', import.meta.url);
const pinnedV2MajorPackageInstall =
  /\b(?:pnpm add(?:\s+--global)?|npm (?:install|i|add)|yarn add|bun add)[^\n]*\s(?:superdoc|@superdoc\/[a-z0-9-]+)@(?:\^|~)?2(?:[.\w-]*)?(?=\s|$)/mu;
const focusedToolbarExampleUrl = new URL('../snippets/editor/focused-built-in-toolbar.ts', import.meta.url);
const focusedReactToolbarExampleUrl = new URL('../snippets/editor/react-focused-built-in-toolbar.tsx', import.meta.url);
const builtInToolbarPageUrl = new URL('../content/docs/editor/built-in-ui/configure-the-toolbar.mdx', import.meta.url);
const trackedChangesPageUrl = new URL('../content/docs/editor/track-changes.mdx', import.meta.url);
const builtInTrackedReviewExampleUrl = new URL('../snippets/editor/review-options.ts', import.meta.url);
const redirectsConfigUrl = new URL('../config/redirects.json', import.meta.url);
const builtInEditorDemoDataUrl = new URL('../lib/built-in-editor-demos.ts', import.meta.url);
const customUiControllerExampleUrl = new URL('../snippets/editor/custom-ui-controller.ts', import.meta.url);
const customUiControllerMarkupUrl = new URL('../snippets/editor/custom-ui-controller.html', import.meta.url);
const reactToolbarExampleUrl = new URL('../snippets/editor/react-custom-toolbar.tsx', import.meta.url);
const customToolbarExampleUrl = new URL('../snippets/editor/custom-toolbar.ts', import.meta.url);
const reactCustomToolbarExampleUrl = new URL('../snippets/editor/react-custom-formatting-toolbar.tsx', import.meta.url);
const customCommentsExampleUrl = new URL('../snippets/editor/custom-comments.ts', import.meta.url);
const customCommentsHtmlUrl = new URL('../snippets/editor/custom-comments.html', import.meta.url);
const reactCustomCommentsExampleUrl = new URL('../snippets/editor/react-custom-comments.tsx', import.meta.url);
const customTrackedReviewExampleUrl = new URL('../snippets/editor/custom-tracked-review.ts', import.meta.url);
const customTrackedReviewHtmlUrl = new URL('../snippets/editor/custom-tracked-review.html', import.meta.url);
const reactCustomTrackedReviewExampleUrl = new URL(
  '../snippets/editor/react-custom-tracked-review.tsx',
  import.meta.url,
);
const customContentControlsExampleUrl = new URL('../snippets/editor/custom-content-controls.ts', import.meta.url);
const reactCustomContentControlsExampleUrl = new URL(
  '../snippets/editor/react-custom-content-controls.tsx',
  import.meta.url,
);
const reactBuiltInCommentsExampleUrl = new URL('../snippets/editor/react-built-in-comments.tsx', import.meta.url);
const builtInContentControlsPageUrl = new URL(
  '../content/docs/editor/built-in-ui/content-controls.mdx',
  import.meta.url,
);
const builtInContentControlsExampleUrl = new URL('../snippets/editor/built-in-content-controls.ts', import.meta.url);
const reactBuiltInContentControlsExampleUrl = new URL(
  '../snippets/editor/react-built-in-content-controls.tsx',
  import.meta.url,
);
const reactBuiltInSearchExampleUrl = new URL('../snippets/editor/react-built-in-find-replace.tsx', import.meta.url);
const customSearchExampleUrl = new URL('../snippets/editor/custom-search.ts', import.meta.url);
const reactCustomSearchExampleUrl = new URL('../snippets/editor/react-custom-search.tsx', import.meta.url);
const customSearchPageUrl = new URL('../content/docs/editor/custom-ui/search.mdx', import.meta.url);
const customSearchDemoUrl = new URL('../components/embeds/custom-search-demo.tsx', import.meta.url);
const customSearchTrackedDeletionsUrl = new URL(
  '../snippets/editor/custom-search-tracked-deletions.ts',
  import.meta.url,
);
const reactBuiltInHyperlinksExampleUrl = new URL('../snippets/editor/react-built-in-hyperlinks.tsx', import.meta.url);
const builtInContextMenuExampleUrl = new URL('../snippets/editor/built-in-context-menu.ts', import.meta.url);
const reactBuiltInContextMenuExampleUrl = new URL(
  '../snippets/editor/react-built-in-context-menu.tsx',
  import.meta.url,
);
const customContextMenuExampleUrl = new URL('../snippets/editor/custom-context-menu.ts', import.meta.url);
const reactCustomContextMenuExampleUrl = new URL('../snippets/editor/react-custom-context-menu.tsx', import.meta.url);
const customDocumentControlsExampleUrl = new URL('../snippets/editor/custom-zoom-document.ts', import.meta.url);
const customDocumentControlsMarkupUrl = new URL('../snippets/editor/custom-zoom-document.html', import.meta.url);
const reactCustomDocumentControlsExampleUrl = new URL(
  '../snippets/editor/react-custom-zoom-document.tsx',
  import.meta.url,
);
const customDocumentControlsPageUrl = new URL(
  '../content/docs/editor/custom-ui/zoom-and-document-state.mdx',
  import.meta.url,
);
const surfaceLifecyclePageUrl = new URL('../content/docs/editor/dialogs-and-surfaces.mdx', import.meta.url);
const surfaceLifecycleDemoUrl = new URL('../components/embeds/surface-lifecycle-demo.tsx', import.meta.url);
const externalSurfaceExampleUrl = new URL('../snippets/editor/external-surface.ts', import.meta.url);
const localizationPageUrl = new URL('../content/docs/editor/localization/index.mdx', import.meta.url);
const localizationPlaygroundUrl = new URL('../components/embeds/localization-playground.tsx', import.meta.url);
const accessibilityStatementUrl = new URL('../content/docs/resources/accessibility.mdx', import.meta.url);
const accessibilityGuideUrl = new URL('../content/docs/editor/accessibility.mdx', import.meta.url);
const accessibilityPlaygroundUrl = new URL('../components/embeds/accessibility-playground.tsx', import.meta.url);
const themingPageUrl = new URL('../content/docs/editor/theming.mdx', import.meta.url);
const themePlaygroundUrl = new URL('../components/embeds/theme-playground.tsx', import.meta.url);
const themeExampleUrl = new URL('../snippets/editor/theme.ts', import.meta.url);
const themeTokenIndexUrl = new URL('../generated/theme-token-index.json', import.meta.url);
const themePresetsUrl = new URL(
  '../../../packages/superdoc/src/assets/styles/helpers/theme-presets.json',
  import.meta.url,
);
type ThemeTokenIndexEntry = {
  name: string;
  default: string | null;
  deprecated: { replacedBy: string } | null;
};
const customSelectionPageUrl = new URL('../content/docs/editor/custom-ui/selection-and-viewport.mdx', import.meta.url);
const customSelectionDemoUrl = new URL('../components/embeds/custom-selection-demo.tsx', import.meta.url);
const superdocRuntimeUrl = new URL('../components/embeds/superdoc-runtime.ts', import.meta.url);
const customSelectionMarkupUrl = new URL('../snippets/editor/selection-and-viewport.html', import.meta.url);
const customSelectionExampleUrl = new URL('../snippets/editor/selection-and-viewport.ts', import.meta.url);
const reactCustomSelectionExampleUrl = new URL('../snippets/editor/react-selection-and-viewport.tsx', import.meta.url);
const documentApiReferenceModelUrl = new URL('../generated/document-api-reference.json', import.meta.url);
const generatedProofingConfigUrl = new URL('../generated/proofing-config-reference.json', import.meta.url);
const generatedSearchConfigUrl = new URL('../generated/search-config-reference.json', import.meta.url);
const generatedSearchFloatingConfigUrl = new URL('../generated/search-floating-config-reference.json', import.meta.url);
const generatedSearchStringsUrl = new URL('../generated/search-strings-reference.json', import.meta.url);
const generatedHyperlinksConfigUrl = new URL('../generated/hyperlinks-config-reference.json', import.meta.url);
const generatedLoadingConfigUrl = new URL('../generated/loading-config-reference.json', import.meta.url);
const generatedRulerUiConfigUrl = new URL('../generated/ruler-ui-config-reference.json', import.meta.url);
const generatedRulerEditorConfigUrl = new URL('../generated/ruler-editor-config-reference.json', import.meta.url);
const generatedContextMenuConfigUrl = new URL('../generated/context-menu-config-reference.json', import.meta.url);
const generatedToolbarConfigUrl = new URL('../generated/toolbar-config-reference.json', import.meta.url);
const generatedCommentsConfigUrl = new URL('../generated/comments-config-reference.json', import.meta.url);
const generatedCommentsResponsiveConfigUrl = new URL(
  '../generated/comments-responsive-config-reference.json',
  import.meta.url,
);
const generatedCommentInteractionConfigUrl = new URL(
  '../generated/comment-interaction-config-reference.json',
  import.meta.url,
);
const superdocCoreTypesUrl = new URL('../../../packages/superdoc/src/core/types/index.ts', import.meta.url);
const reviewHighlightsExampleUrl = new URL('../snippets/editor/review-highlights.ts', import.meta.url);
const reviewHighlightsPageUrl = new URL('../content/docs/editor/custom-ui/review-highlights.mdx', import.meta.url);
const reviewFindingsSetupUrl = new URL('../snippets/editor/review-findings-setup.ts', import.meta.url);
const commentThreadExampleUrl = new URL('../snippets/document-api/comment-thread.ts', import.meta.url);
const documentStorageExampleUrl = new URL('../snippets/editor/document-storage.ts', import.meta.url);
const reactDocumentStorageExampleUrl = new URL('../snippets/editor/react-document-storage.tsx', import.meta.url);
const vanillaQuickstartExampleUrl = new URL('../../../examples/vanilla/src/main.ts', import.meta.url);
const reactQuickstartExampleUrl = new URL('../../../examples/react/src/App.tsx', import.meta.url);
const pythonSdkExampleUrl = new URL('../snippets/headless/python-accept-changes.py', import.meta.url);
const cliExampleUrl = new URL('../snippets/headless/cli-accept-changes.sh', import.meta.url);
const commandCatalogUrl = new URL('../../../packages/superdoc/src/public/ui/commands.ts', import.meta.url);
const superdocPackageUrl = new URL('../../../packages/superdoc/package.json', import.meta.url);
async function readContractOperationIds() {
  const { OPERATION_IDS } = await import('@superdoc/document-api');
  return new Set<string>(OPERATION_IDS);
}

const selectionPromptSurfaces: SelectionPromptSurface[] = ['Vanilla', 'React', 'Demo'];

const reviewHighlights: object = await importWithFakes(reviewHighlightsExampleUrl, {
  superdoc: { defineSuperDocExtension: (extension) => extension },
});
const createReviewFindings = Reflect.get(reviewHighlights, 'createReviewFindings');

type FindingPayload = {
  kind: string;
  question: string;
  quote: string;
  summary: string;
  suggestedText?: string;
  suggestionStatus?: unknown;
};

function isFindingPayload(value: unknown): value is FindingPayload {
  return (
    isRecord(value) &&
    typeof value.kind === 'string' &&
    typeof value.question === 'string' &&
    typeof value.quote === 'string' &&
    typeof value.summary === 'string' &&
    (value.suggestedText === undefined || typeof value.suggestedText === 'string')
  );
}

function findingPayload(value: unknown): FindingPayload {
  assert.ok(isFindingPayload(value), 'the review finding payload must keep its fields');
  return structuredClone(value);
}

type MutationHandler = (event: { affects: Set<SuperDocMutationAffect> }) => void;

function createReviewFindingsContext(onReplace: (targets: unknown) => unknown = () => {}) {
  const mutationHandlers: MutationHandler[] = [];
  return {
    disposables: { add() {} },
    visuals: {
      highlight: () => ({
        clear() {},
        replace(targets: unknown) {
          onReplace(targets);
        },
      }),
    },
    onMutation(filter: unknown, handler: MutationHandler) {
      mutationHandlers.push(handler);
      return () => {
        const index = mutationHandlers.indexOf(handler);
        if (index >= 0) mutationHandlers.splice(index, 1);
      };
    },
    emitMutation() {
      for (const handler of [...mutationHandlers]) handler({ affects: new Set<SuperDocMutationAffect>(['text']) });
    },
  };
}

function createReviewFindingsCapture() {
  return {
    status: 'ready',
    empty: false,
    target: {
      kind: 'text',
      coordinateSpace: 'visible',
      segments: [{ blockId: 'shared-block-id', range: { start: 0, end: 12 } }],
    },
    selectionTarget: null,
    activeMarks: [],
    activeCommentIds: [],
    activeChangeIds: [],
    quotedText: 'Twelve months',
    capturedAt: Date.now(),
  };
}

const registeredComponents = new Set([
  'AccessibilityPlayground',
  'Card',
  'Cards',
  'Callout',
  'CdnQuickstart',
  'BuiltInUiMap',
  'ClauseLibraryDemo',
  'CommandStateDemo',
  'ContentControlAuthoringDemo',
  'ContentControlLocksDemo',
  'ContentControlPatterns',
  'CommentsConfigReference',
  'ConfigReference',
  'ContextMenuConfigReference',
  'CustomBoldDemo',
  'CustomCommentsDemo',
  'CustomCommandDemo',
  'CustomContentControlsDemo',
  'CustomDocumentControlsDemo',
  'CustomReviewFindingsDemo',
  'CustomSearchDemo',
  'CustomSelectionDemo',
  'CustomTrackChangesDemo',
  'CustomToolbarDemo',
  'CustomUiArchitecture',
  'DeprecatedClassNames',
  'DeprecatedTokenNames',
  'CollaborationOverview',
  'CollaborationDemo',
  'DocumentPreview',
  'DocumentApiNamespace',
  'DocumentApiOperation',
  'DocumentApiReferenceLanding',
  'DocsHome',
  'EditorDemo',
  'FileDownload',
  'FontResolutionExplorer',
  'WordCompatibilityTable',
  'FrameworkExample',
  'FrameworkExampleTabs',
  'HyperlinksConfigReference',
  'IconGallery',
  'InterfaceOwnership',
  'LifecycleJourney',
  'LoadingConfigReference',
  'LocalizationPlayground',
  'MigrationAgentPrompt',
  'MigrationExplorer',
  'MigrationExample',
  'MigrationExampleTabs',
  'ProofingConfigReference',
  'ReceiptBar',
  'RuntimeExample',
  'RuntimeExampleTabs',
  'RulerConfigReference',
  'SearchConfigReference',
  'StylingHooks',
  'SurfaceLifecycleDemo',
  'ThemePlayground',
  'ThemeTokenReference',
  'ToolbarConfigReference',
  'TemplatePopulationDemo',
]);
const editorDemoPresets = new Set([
  'comments',
  'content-controls',
  'context-menu',
  'document-modes',
  'hyperlinks',
  'loading',
  'proofing',
  'ruler',
  'search',
  'toolbar',
  'tracked-review',
]);

test('Features exposes an interface-neutral Comments owner without moving existing recipes', async () => {
  const meta = { pages: await readMetaPages(new URL('../content/docs/editor/meta.json', import.meta.url)) };
  const featureStart = meta.pages.indexOf('---Features---');
  const nextSection = meta.pages.findIndex((page, index) => index > featureStart && page.startsWith('---'));
  const featureEnd = nextSection === -1 ? meta.pages.length : nextSection;
  assert.ok(featureEnd > featureStart);
  assert.deepEqual(meta.pages.slice(featureStart + 1, featureEnd), [
    'comments',
    'comment-mentions',
    'fonts',
    'track-changes',
    'content-controls',
    'collaboration',
    'version-history',
    '...platform',
  ]);
  for (const page of ['export-options']) {
    assert.ok(meta.pages.indexOf(page) > meta.pages.indexOf('load-and-save-documents'));
    assert.ok(meta.pages.indexOf(page) < meta.pages.indexOf('---Interface---'));
  }
  assert.ok(meta.pages.indexOf('comments') > featureStart);
  assert.ok(meta.pages.indexOf('comments') < featureEnd);

  const page = await readFile(new URL('../content/docs/editor/comments.mdx', import.meta.url), 'utf8');
  assert.match(page, /showConfiguration=\{false\}/);
  assert.match(page, /comments-sample\.docx/);
  for (const owner of ['built-in-ui/comments', 'custom-ui/comments', 'track-changes', 'load-and-save-documents']) {
    assert.ok(page.includes(`/editor/${owner}`), `missing owner: ${owner}`);
    await access(new URL(`../content/docs/editor/${owner}.mdx`, import.meta.url));
  }
});

async function collectMdxFiles(directory: URL): Promise<URL[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry): Promise<URL[]> | URL[] => {
      const path = new URL(entry.name, directory);
      if (entry.isDirectory()) return collectMdxFiles(new URL(`${entry.name}/`, directory));
      return entry.name.endsWith('.mdx') ? [path] : [];
    }),
  );
  return files.flat();
}

async function collectAuthoredMdxFiles() {
  return [...(await collectMdxFiles(contentRoot)), ...(await collectMdxFiles(changelogRoot))];
}

async function pathExists(path: URL) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

test('internal content, fixture, and media references resolve', async () => {
  const missingReferences = [];

  for (const file of await collectAuthoredMdxFiles()) {
    const markdown = await readFile(file, 'utf8');
    const markdownLinks = [...markdown.matchAll(/\]\((\/[^)#?\s]+)/g)].map((match) => match[1]);
    const componentLinks = [...markdown.matchAll(/(?:href|fixture)=['"](\/[^'"#?\s]+)/g)].map((match) => match[1]);
    const markdownImages = [...markdown.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+['"][^'"]*['"])?\)/g)].map(
      (match) => match[1],
    );

    for (const link of new Set([...markdownLinks, ...componentLinks])) {
      if (/\.[a-z0-9]+$/iu.test(link)) {
        const assetPath = new URL(`../public${link}`, import.meta.url);
        if (!(await pathExists(assetPath))) missingReferences.push(`${file.pathname}: ${link}`);
        continue;
      }

      const route = link.slice('/'.length).replace(/\/$/, '');
      const page = new URL(`${route}.mdx`, contentRoot);
      const indexPage = new URL(`${route}/index.mdx`, contentRoot);
      if (!(await pathExists(page)) && !(await pathExists(indexPage))) {
        missingReferences.push(`${file.pathname}: ${link}`);
      }
    }

    for (const image of markdownImages) {
      if (/^https?:\/\//.test(image)) continue;
      const imagePath = image.startsWith('/') ? new URL(`../public${image}`, import.meta.url) : new URL(image, file);
      if (!(await pathExists(imagePath))) missingReferences.push(`${file.pathname}: ${image}`);
    }
  }

  assert.deepEqual(missingReferences, [], `Missing content references under ${appRoot}`);
});

test('authored guides use the generated local Document API reference', async () => {
  const staleReferences = [];

  for (const file of await collectAuthoredMdxFiles()) {
    const markdown = await readFile(file, 'utf8');
    if (/https:\/\/docs\.superdoc\.dev\/document-api\/reference|Mintlify reference remains canonical/u.test(markdown)) {
      staleReferences.push(file.pathname);
    }
  }

  assert.deepEqual(staleReferences, []);
});

test('published install guidance targets stable v2 packages', async () => {
  const staleInstallTargets = [];
  const unqualifiedCanonicalPackageInstall =
    /\b(?:pnpm add(?:\s+--global)?|npm (?:install|i)|yarn add|bun add)\s+@superdoc\/(?:sdk|cli)(?=\s|$)/mu;

  for (const file of await collectAuthoredMdxFiles()) {
    const markdown = await readFile(file, 'utf8');
    if (
      /(?:superdoc|@superdoc\/[a-z0-9-]+)@next|current `next` release|`next` dist-tag|@superdoc-dev\/(?:cli|sdk|mcp)/u.test(
        markdown,
      ) ||
      unqualifiedCanonicalPackageInstall.test(markdown) ||
      pinnedV2MajorPackageInstall.test(markdown)
    ) {
      staleInstallTargets.push(file.pathname);
    }
  }

  const docsHome = await readFile(docsHomeUrl, 'utf8');
  if (/superdoc@next/u.test(docsHome)) staleInstallTargets.push(docsHomeUrl.pathname);

  assert.deepEqual(staleInstallTargets, []);
  assert.match(docsHome, /npm install superdoc'/u);
});

test('install guidance cannot pin the current v2 major', () => {
  for (const command of ['pnpm add superdoc@2', 'npm install @superdoc/sdk@2.0.0', 'bun add @superdoc/react@^2']) {
    assert.match(command, pinnedV2MajorPackageInstall);
  }

  assert.doesNotMatch('pnpm add superdoc', pinnedV2MajorPackageInstall);
  assert.doesNotMatch('pnpm add @superdoc/sdk@latest', pinnedV2MajorPackageInstall);
});

test('Markdown images include alt text and accessible SVG metadata', async () => {
  const accessibilityIssues = [];

  for (const file of await collectAuthoredMdxFiles()) {
    const markdown = await readFile(file, 'utf8');
    const images = [...markdown.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+['"][^'"]*['"])?\)/g)];

    for (const image of images) {
      const altText = image[1].trim();
      const source = image[2];
      if (!altText) accessibilityIssues.push(`${file.pathname}: ${source} has empty alt text`);

      if (!source.endsWith('.svg') || /^https?:\/\//.test(source)) continue;
      const imagePath = source.startsWith('/') ? new URL(`../public${source}`, import.meta.url) : new URL(source, file);
      const svg = await readFile(imagePath, 'utf8');
      if (!/<title(?:\s|>)/.test(svg)) accessibilityIssues.push(`${file.pathname}: ${source} has no SVG title`);
      if (!/<desc(?:\s|>)/.test(svg)) accessibilityIssues.push(`${file.pathname}: ${source} has no SVG description`);
    }
  }

  assert.deepEqual(accessibilityIssues, []);
});

test('the editor demo runtime uses exact stable packages', async () => {
  const runtimeConfig = await readRecord(runtimeConfigUrl, 'editor-demo-runtime.json');
  const superdocPackage = await readRecord(superdocPackageUrl, 'superdoc package.json');
  const enginePackage = text(runtimeConfig.enginePackage, 'enginePackage');
  const engineSpecifier = at(superdocPackage, 'dependencies', enginePackage);
  const uiImport = at(superdocPackage, 'exports', './ui', 'import');

  assert.equal(runtimeConfig.runtimePackage, superdocPackage.name);
  assert.match(text(runtimeConfig.runtimeVersion, 'runtimeVersion'), /^2\.\d+\.\d+$/u);
  assert.match(text(runtimeConfig.engineVersion, 'engineVersion'), /^\d+\.\d+\.\d+$/u);
  assert.ok(engineSpecifier, `${enginePackage} must remain a SuperDoc dependency`);
  assert.equal(runtimeConfig.uiModulePath, typeof uiImport === 'string' ? uiImport.slice(1) : undefined);
});

test('the CDN quickstart loads the pinned stable runtime as a classic script', async () => {
  const { cdnQuickstartHtml } = await import('../lib/cdn-quickstart.ts');
  const runtimeConfig = await readRecord(runtimeConfigUrl, 'editor-demo-runtime.json');
  const packageUrl = `${runtimeConfig.cdnOrigin}/${runtimeConfig.runtimePackage}@${runtimeConfig.runtimeVersion}/dist-cdn`;

  assert.ok(cdnQuickstartHtml.includes(`<link rel="stylesheet" href="${packageUrl}/superdoc.min.css" />`));
  assert.ok(cdnQuickstartHtml.includes(`<script src="${packageUrl}/superdoc.min.js"></script>`));
  assert.doesNotMatch(cdnQuickstartHtml, /type="module"/u);
});

test('the custom UI overview demo uses the Editor-owned controller', async () => {
  const demo = await readFile(customBoldDemoUrl, 'utf8');

  assert.match(demo, /const ui = instance\.ui/u);
  assert.doesNotMatch(demo, /\b(?:createSuperDocUI|loadUIModule)\b/u);
});

test('the custom UI setup demo shows one control changing ownership', async () => {
  const [page, demo] = await Promise.all([customUiSetupPageUrl, customBoldDemoUrl].map((url) => readFile(url, 'utf8')));

  assert.match(page, /<CustomBoldDemo variant='handoff' \/>/u);
  assert.match(page, /Only the visible Bold control changed owner/u);
  assert.match(demo, /excludeItems: \['bold'\]/u);
  assert.match(demo, /const toolbarContainer = builtInToolbarRef\.current/u);
  assert.match(demo, /container: toolbarContainer/u);
  assert.match(demo, /data-variant=\{variant\}/u);
  assert.match(
    demo,
    /\{isHandoffVariant \? \([\s\S]*\{applicationControls\}[\s\S]*\{builtInControls\}[\s\S]*\) : null\}\s*<CollapsibleEditorPreview/u,
  );
  assert.match(demo, /<CollapsibleEditorPreview[\s\S]*\{!isHandoffVariant \? applicationControls : null\}/u);
});

test('the built-in toolbar examples use canonical public item ids', async () => {
  const examples = await Promise.all(
    [
      focusedToolbarExampleUrl,
      focusedReactToolbarExampleUrl,
      new URL('../snippets/editor/basic-built-in-toolbar.ts', import.meta.url),
      new URL('../snippets/editor/react-basic-built-in-toolbar.tsx', import.meta.url),
    ].map((url) => readFile(url, 'utf8')),
  );
  const publicTypes = await readFile(superdocCoreTypesUrl, 'utf8');
  const demoData = await readFile(builtInEditorDemoDataUrl, 'utf8');
  const itemType = publicTypes.match(/export type ToolbarItemId =([\s\S]*?);/u)?.[1];

  assert.ok(itemType, 'ToolbarItemId must remain a named public union.');
  const publicItems = new Set([...itemType.matchAll(/'([^']+)'/gu)].map((match) => match[1]));

  for (const example of examples) {
    const items = example.match(/items:\s*\{([\s\S]*?)\n\s*\},/u)?.[1];

    assert.ok(items, 'The focused toolbar example must define an explicit items allowlist.');

    const configuredItems = [...items.matchAll(/'([^']+)'/gu)].map((match) => match[1]);
    const unknownItems = configuredItems.filter((item) => !publicItems.has(item));

    assert.deepEqual(unknownItems, []);
    assert.ok(!configuredItems.includes('overflow'), 'Focused toolbars should list controls, not overflow chrome.');
  }

  const demoConfig = demoData.match(/toolbarDemoItems = \{([\s\S]*?)\n\} as const/u)?.[1];
  assert.ok(demoConfig, 'The toolbar demo must define the focused toolbar it renders.');
  const demoItems = new Set([...demoConfig.matchAll(/'([^']+)'/gu)].map((match) => match[1]));
  const unknownDemoItems = [...demoItems].filter((item) => !publicItems.has(item));

  assert.deepEqual(unknownDemoItems, []);
  assert.ok(!demoItems.has('overflow'), 'The toolbar demo data should not expose overflow chrome.');
  assert.match(demoData, /toolbarDemoExcludedItems = \['bold', 'italic'\] as const/u);
});

test('the hyperlink recipes provide a document with a link to activate', async () => {
  const page = await readFile(new URL('../content/docs/editor/built-in-ui/hyperlinks.mdx', import.meta.url), 'utf8');
  assert.match(page, /href='\/fixtures\/hyperlinks-sample\.docx'/u);
  assert.match(page, /public\/hyperlinks-sample\.docx/u);
  assert.match(page, /Click \*\*SuperDoc documentation\*\*/u);
  for (const name of ['built-in-hyperlinks.ts', 'react-built-in-hyperlinks.tsx']) {
    const snippet = await readFile(new URL(`../snippets/editor/${name}`, import.meta.url), 'utf8');
    assert.match(snippet, /document[:=]\s*'\/hyperlinks-sample\.docx'/u);
  }
});

test('the tracked-change guide uses the real built-in review controls', async () => {
  const [page, example, demo] = await Promise.all(
    [trackedChangesPageUrl, builtInTrackedReviewExampleUrl, editorDemoUrl].map((url) => readFile(url, 'utf8')),
  );

  assert.match(page, /fixture='\/fixtures\/tracked-review\.docx'/u);
  assert.match(page, /Use tracked changes when an edit needs review/u);
  assert.match(page, /You do not need to enable tracking separately/u);
  assert.match(page, /\/editor\/review-workflow/u);
  assert.match(page, /replacementMode: 'separate'/u);
  assert.doesNotMatch(page, /replacements: 'independent'/u);
  assert.doesNotMatch(page, /modules:\s*\{\s*trackChanges/u);
  assert.doesNotMatch(page, /modules\.trackChanges\.visible/u);

  assert.match(example, /satisfies Pick<Config, 'documentMode' \| 'user'>/u);
  assert.match(example, /documentMode: 'suggesting'/u);
  assert.match(page, /reviewOptions/u);

  assert.match(demo, /acceptTrackedChangeBySelection/u);
  assert.match(demo, /rejectTrackedChangeOnSelection/u);
  assert.match(demo, /Reset the review sample/u);
  assert.doesNotMatch(demo, /sd-editor-demo-review-controls/u);
});

function isComponent(value: unknown): value is () => ReactNode {
  return typeof value === 'function';
}

type ToolbarUploadSurface = { handleImageUpload: unknown; ui: unknown };

async function focusedToolbarSurfaces(t: TestContext): Promise<Array<[string, ToolbarUploadSurface]>> {
  const surfaces: Array<[string, ToolbarUploadSurface]> = [];
  const capture = (label: string) => (options: { handleImageUpload?: unknown; ui?: unknown }) => {
    surfaces.push([label, { handleImageUpload: options.handleImageUpload, ui: options.ui }]);
  };
  setGlobals(t, { window: { addEventListener() {} } });
  const captureVanilla = capture('Vanilla');
  await importWithFakes(focusedToolbarExampleUrl, {
    superdoc: {
      SuperDoc: class {
        constructor(options: SuperDocOptions) {
          captureVanilla(options);
        }
      },
    },
  });
  const captureReact = capture('React');
  const reactExample = await importWithFakes(focusedReactToolbarExampleUrl, {
    '@superdoc/react': {
      SuperDocEditor: (props) => {
        captureReact(props);
        return null;
      },
    },
  });
  const [{ createElement }, { renderToStaticMarkup }] = await Promise.all([
    import('react'),
    import('react-dom/server'),
  ]);
  const App = reactExample.default;
  assert.ok(isComponent(App), 'the React toolbar example must export its App component');
  renderToStaticMarkup(createElement(App));
  assert.deepEqual(
    surfaces.map(([label]) => label),
    ['Vanilla', 'React'],
  );
  return surfaces;
}

test('the toolbar guide preserves the built-in image upload workflow', async (t) => {
  const [page, redirectsConfig] = await Promise.all([
    readFile(builtInToolbarPageUrl, 'utf8'),
    readRedirectsConfig(redirectsConfigUrl),
  ]);
  const { Window } = await import('happy-dom');
  const browserWindow = new Window();
  t.after(() => browserWindow.happyDOM.close());
  setGlobals(t, { FileReader: browserWindow.FileReader });

  for (const [label, surface] of await focusedToolbarSurfaces(t)) {
    assert.ok(
      strings(at(surface.ui, 'toolbar', 'items', 'center'), `${label} toolbar center items`).includes('image'),
      `${label}: the toolbar shows the image button`,
    );
    const { handleImageUpload } = surface;
    assert.ok(typeof handleImageUpload === 'function', `${label}: the example passes handleImageUpload`);
    const upload = async (file: unknown): Promise<unknown> => handleImageUpload(file);

    const bytes = new Uint8Array([0, 127, 128, 255]);
    const encoded = Buffer.from(bytes).toString('base64');
    for (const [name, type, expectedType] of [
      ['typed.png', 'image/png', 'image/png'],
      ['typed.jpg', 'image/jpeg', 'image/jpeg'],
      ['legacy.jpg', 'image/jpg', 'image/jpg'],
      ['scan.PNG', '', 'image/png'],
      ['photo.JpEg', '', 'image/jpeg'],
      ['photo.jpg', '', 'image/jpeg'],
    ]) {
      assert.equal(
        await upload(new browserWindow.File([bytes], name, { type })),
        `data:${expectedType};base64,${encoded}`,
        `${label}: ${name} uploads as an embedded ${expectedType} data URL`,
      );
    }
    for (const [name, type] of [
      ['notes.txt', ''],
      ['notes.png', 'text/plain'],
      ['drawing.gif', 'image/gif'],
    ]) {
      await assert.rejects(
        upload(new browserWindow.File([bytes], name, { type })),
        /Choose a PNG or JPEG image\./u,
        `${label}: ${name} is refused`,
      );
    }
  }

  assert.match(page, /handleImageUpload/u);
  assert.match(page, /examples return data URLs/iu);
  assert.match(page, /no backend or temporary object URL/iu);
  assert.match(page, /extension-accepted PNG and JPEG files[^.]*browser leaves `file\.type` empty/iu);
  assert.match(page, /immediately fetches object or HTTP URLs/iu);
  assert.match(page, /embeds the image in the\s+DOCX/iu);
  assert.match(page, /same-origin/iu);
  assert.match(page, /public or presigned URL/iu);
  assert.match(page, /without cross-origin\s+cookies or custom authorization headers/iu);
  assert.match(page, /cross-origin requests \(CORS\)/iu);
  assert.match(page, /CORS[^.]*application's origin/iu);
  assert.doesNotMatch(page, /persistent (?:storage|URL)/iu);
  assert.match(page, /\[Configure content controls\]\(\/editor\/built-in-ui\/content-controls\)/u);

  const legacyRoute = redirectsConfig.pageMoves.find(
    ({ source }) => source === '/editor/built-in-ui/structured-content/',
  );
  assert.equal(legacyRoute?.destination, '/editor/built-in-ui/configure-the-toolbar/');
  assert.match(legacyRoute?.reason ?? '', /image/u);
});

test('the redirected toolbar guide preserves the built-in table controls', async () => {
  const [page, vanillaExample, reactExample, redirectsConfig] = await Promise.all([
    readFile(builtInToolbarPageUrl, 'utf8'),
    readFile(focusedToolbarExampleUrl, 'utf8'),
    readFile(focusedReactToolbarExampleUrl, 'utf8'),
    readRedirectsConfig(redirectsConfigUrl),
  ]);

  for (const example of [vanillaExample, reactExample]) {
    assert.match(example, /center: \[[^\]]*'table'[^\]]*'table-actions'/u);
  }

  assert.match(page, /\*\*Table\*\* inserts a table/iu);
  assert.match(page, /\*\*Table actions\*\*[^.]*selection is inside a table/iu);

  const legacyRoute = redirectsConfig.pageMoves.find(
    ({ source }) => source === '/editor/built-in-ui/structured-content/',
  );
  assert.equal(legacyRoute?.destination, '/editor/built-in-ui/configure-the-toolbar/');
  assert.match(legacyRoute?.reason ?? '', /table/u);
});

test('the React toolbar example uses command ids from the public v2 command catalog', async () => {
  const example = await readFile(reactToolbarExampleUrl, 'utf8');
  const catalog = await readFile(commandCatalogUrl, 'utf8');
  const configuredIds = new Set([
    ...[...example.matchAll(/<CommandButton\s+id='([^']+)'/gu)].map((match) => match[1]),
    ...[...example.matchAll(/useSuperDocCommand\('([^']+)'\)/gu)].map((match) => match[1]),
  ]);
  const catalogIds = new Set([...catalog.matchAll(/\bid:\s*'([^']+)'/gu)].map((match) => match[1]));
  const unknownIds = [...configuredIds].filter((id) => !catalogIds.has(id));

  assert.deepEqual(unknownIds, []);
});

test('the custom UI setup preserves selection and shares the Editor-owned controller', async () => {
  const [markup, vanilla, react] = await Promise.all(
    [customUiControllerMarkupUrl, customUiControllerExampleUrl, reactToolbarExampleUrl].map((url) =>
      readFile(url, 'utf8'),
    ),
  );

  for (const example of [vanilla, react]) {
    assert.match(example, /excludeItems: \['bold'\]/u);
    assert.match(example, /preventDefault\(\)/u);
    assert.doesNotMatch(example, /toolbar: false/u);
  }

  assert.match(markup, /id="toolbar"/u);
  assert.match(vanilla, /container: '#toolbar'/u);
  assert.match(vanilla, /const editorUi = \{/u);
  assert.match(vanilla, /ui: editorUi/u);
  assert.match(vanilla, /readySuperDoc\.ui\.commands\.get\('bold'\)/u);
  assert.match(vanilla, /bold\.executeAsync\(\)/u);
  assert.match(react, /const editorUi = \{/u);
  assert.match(react, /\} satisfies UIConfig/u);
  assert.doesNotMatch(react, /container: '#toolbar'/u);
  assert.match(react, /useSuperDocCommand\('bold'\)/u);
  assert.match(react, /bold\.executeAsync\(\)/u);
  assert.match(react, /disabled=\{!bold\.enabled \|\| pending\}/u);
  assert.match(react, /setStatus\(\(current\) => \(\{ id: current\.id \+ 1,/u);
  assert.match(react, /<span key=\{status\.id\}>\{status\.message\}<\/span>/u);
  assert.match(react, /onReady=\{\(\{ superdoc \}\) => setSuperDoc\(superdoc\)\}/u);
  assert.doesNotMatch(react, /\bui=\{\{/u);
});

test('the custom toolbar continues the setup project with selection-aware controls', async () => {
  const [vanilla, react] = await Promise.all(
    [customToolbarExampleUrl, reactCustomToolbarExampleUrl].map((url) => readFile(url, 'utf8')),
  );

  for (const example of [vanilla, react]) {
    assert.match(example, /document(?:=|:)\s*['"]\/sample\.docx['"]/u);
    assert.match(example, /toolbar: false/u);
    assert.match(example, /useSuperDocCommand|get\('bold'\)/u);
    assert.match(example, /font-family/u);
    assert.match(example, /font-size/u);
    assert.doesNotMatch(example, /contract\.docx|document-mode|paragraph-style/u);
  }

  assert.match(vanilla, /ui\.fonts\.observe\(render\)/u);
  assert.match(react, /fontFamily\.executeAsync\(event\.target\.value\)/u);
  assert.match(react, /fontSize\.executeAsync\(event\.target\.value\)/u);

  assert.match(vanilla, /mixed\.disabled = true/u);
  assert.equal(react.match(/<option disabled value=''>/gu)?.length, 2);

  assert.match(vanilla, /\[\{ value: selected, label: selected \}, \.\.\.options\]/u);
  assert.match(react, /getPickerChoices\(fontOptions, fontFamily\.value\)/u);
  assert.match(react, /getPickerChoices\(sizeOptions, fontSize\.value\)/u);

  assert.match(vanilla, /boldButton\.disabled = pending \|\| !boldState\.enabled/u);
  assert.match(vanilla, /if \(pending\) return;/u);
  assert.match(
    vanilla,
    /const value = fontFamilySelect\.value;\s+return run\(\(\) => fontFamily\.executeAsync\(value\)/u,
  );
  assert.match(vanilla, /const value = fontSizeSelect\.value;\s+return run\(\(\) => fontSize\.executeAsync\(value\)/u);
  assert.match(react, /disabled=\{pending \|\| !bold\.enabled\}/u);
  assert.match(react, /if \(pending\) return;/u);
});

test('the custom UI navigation has no internal section separators', async () => {
  const pages = await readMetaPages(customUiMetaUrl);

  assert.deepEqual(
    pages.filter((page) => typeof page === 'string' && page.startsWith('---')),
    [],
  );
});

test('the custom UI overview separates the core path from optional workflows', async () => {
  const pages = await readMetaPages(customUiMetaUrl);
  const [overview, toolbar, documentControls] = await Promise.all(
    [customUiOverviewPageUrl, customToolbarPageUrl, customDocumentControlsPageUrl].map((url) => readFile(url, 'utf8')),
  );

  assert.deepEqual(pages.slice(0, 5), [
    'overview',
    'controller-setup',
    'commands-and-state',
    'formatting-controls',
    'zoom-and-document-state',
  ]);

  assert.match(toolbar, /alternative recipe, \[[^\]]+\]\(\/editor\/custom-ui\/zoom-and-document-state\)/u);
  assert.match(documentControls, /Return to the \[Custom UI overview\]/u);
  assert.doesNotMatch(documentControls, /\/editor\/custom-ui\/comments/u);

  for (const page of pages.slice(1)) {
    assert.match(overview, new RegExp(`/editor/custom-ui/${page}(?:\\)|/)`, 'u'));
  }

  assert.match(overview, /\/editor\/dialogs-and-surfaces/u);
  assert.match(overview, /\/editor\/theming/u);
});

function orderedCorePathSlugs(overview: string) {
  const section = overview.split('## Start with one control')[1]?.split('\n## ')[0] ?? '';
  return [...section.matchAll(/^\d+\.\s.*?\/editor\/custom-ui\/([a-z0-9-]+)\)/gmu)].map(([, slug]) => slug);
}

function workflowTableSlugs(overview: string) {
  const section = overview.split('## Choose a workflow')[1]?.split('\n## ')[0] ?? '';
  return [...section.matchAll(/^\|.*?\/editor\/custom-ui\/([a-z0-9-]+)\)/gmu)].map(([, slug]) => slug);
}

test('the overview core-path list matches navigation order and excludes optional workflows', async () => {
  const pages = await readMetaPages(customUiMetaUrl);
  const overview = await readFile(customUiOverviewPageUrl, 'utf8');

  assert.deepEqual(orderedCorePathSlugs(overview), ['controller-setup', 'commands-and-state']);

  const optional = workflowTableSlugs(overview);
  assert.ok(optional.length > 0);
  for (const slug of pages.slice(1, 5)) {
    assert.ok(!optional.includes(slug), `${slug} is listed as both a core-path step and an optional workflow`);
  }
});

test('the core path promises only what its guides deliver', async () => {
  const [overview, toolbar, documentControls] = await Promise.all(
    [customUiOverviewPageUrl, customToolbarPageUrl, customDocumentControlsPageUrl].map((url) => readFile(url, 'utf8')),
  );

  assert.match(overview, /alternative recipes/u);
  assert.match(overview, /Each replaces the first control's Editor code; neither requires the other/u);
  assert.match(
    toolbar,
    /Continue with the `\/sample\.docx` project from \[[^\]]+\]\(\/editor\/custom-ui\/controller-setup\)/u,
  );
  assert.match(documentControls, /Start from \[[^\]]+\]\(\/editor\/custom-ui\/controller-setup\)/u);
});

test('the custom toolbar demo proves toggle, picker, and mixed selection state', async () => {
  const [page, demo] = await Promise.all([customToolbarPageUrl, customBoldDemoUrl].map((url) => readFile(url, 'utf8')));

  assert.match(page, /<CustomToolbarDemo \/>/u);
  assert.match(page, /Extend that formatted selection into the next plain sentence and the pickers show/u);
  assert.match(demo, /variant\?: 'standalone' \| 'handoff' \| 'toolbar'/u);
  assert.match(demo, /editorUi = \{ \.\.\.editorUi, toolbar: false \}/u);
  assert.match(demo, /ui\.fonts\.observe/u);
  assert.match(demo, /observerCleanupRef\.current/u);
  assert.match(demo, /ui\.commands\.get\(id\)\.executeAsync\(value\)/u);
  assert.match(demo, /runPickerCommand\('font-family'/u);
  assert.match(demo, /runPickerCommand\('font-size'/u);
  assert.match(demo, /fontSizeValue && !hasPickerOption\(fontSizeOptions, fontSizeValue\)/u);
  assert.equal(demo.match(/<option disabled value=''>/gu)?.length, 2);
});

test('the React comments example keeps restart-sensitive config identities stable', async () => {
  const example = await readFile(reactBuiltInCommentsExampleUrl, 'utf8');

  assert.match(example, /const editorConfig = \{/u);
  assert.match(example, /user=\{editorConfig\.user\}/u);
  assert.match(example, /ui=\{editorConfig\.ui\}/u);
  assert.doesNotMatch(example, /\b(?:user|ui)=\{\{/u);
});

test('the review findings app wires a complete standalone workflow', async () => {
  const app = await readFile(new URL('../snippets/editor/review-findings-app.ts', import.meta.url), 'utf8');
  const html = await readFile(new URL('../snippets/editor/review-findings-app.html', import.meta.url), 'utf8');
  for (const action of ['bindSelection', 'save', 'suggest', 'refresh']) assert.ok(app.includes(`review.${action}`));
  assert.match(app, /if \(pending \|\| !ready\) return/u);
  assert.match(app, /extensions: \[review.extension\]/u);
  assert.match(app, /isSupersededRefresh/u);
  assert.match(app, /triggerDownload: true/u);
  assert.match(html, /Simulated response/u);
  assert.match(html, /src="\/src\/main.ts"/u);
});

test('the review app serializes actions and recovers after a failure', async (t) => {
  const { Window } = await import('happy-dom');
  const browserWindow = new Window();
  t.after(() => browserWindow.happyDOM.close());
  browserWindow.document.body.innerHTML = await readFile(
    new URL('../snippets/editor/review-findings-app.html', import.meta.url),
    'utf8',
  );
  setGlobals(t, { window: browserWindow, document: browserWindow.document });

  const exports: Array<{ release: () => void; fail: (error: Error) => void }> = [];
  let onReady = () => {};
  await importWithFakes(new URL('../snippets/editor/review-findings-app.ts', import.meta.url), {
    superdoc: {
      defineSuperDocExtension: (extension) => extension,
      SuperDoc: class {
        activeEditor = {
          doc: { metadata: { list: async () => ({ evaluatedRevision: '1', items: [] }), get: async () => null } },
        };
        ui = {
          selection: { getSnapshot: () => ({ empty: true }), observe: () => () => {}, capture: () => null },
        };
        constructor(options: SuperDocOptions) {
          assert.ok(options.extensions, 'the app must register its review extension');
          for (const extension of options.extensions) void extension.activate(createReviewFindingsContext());
          const ready = options.onReady;
          assert.ok(ready, 'the app must wait for onReady');
          onReady = () => ready({ superdoc: this });
        }
        export() {
          return new Promise<Blob>((release, fail) =>
            exports.push({ release: () => release(new Blob(['docx'])), fail }),
          );
        }
        destroy() {}
      },
    },
  });

  const download = browserWindow.document.querySelector('#download');
  const status = browserWindow.document.querySelector('#status');
  assert.ok(download instanceof browserWindow.HTMLButtonElement && status);
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  download.click();
  assert.equal(exports.length, 0, 'actions wait for readiness');
  onReady();
  await settle();
  assert.equal(status.textContent, 'Select one short paragraph, then ask AI.');
  assert.equal(download.disabled, false);

  download.click();
  assert.equal(exports.length, 1);
  assert.equal(download.disabled, true, 'a pending action locks the controls');
  download.click();
  assert.equal(exports.length, 1, 'a second click cannot dispatch another action');
  exports[0].release();
  await settle();
  assert.equal(status.textContent, 'DOCX downloaded.');
  assert.equal(download.disabled, false);

  download.click();
  exports[1].fail(new Error('Export failed'));
  await settle();
  assert.equal(status.textContent, 'Export failed', 'the reader sees the failure');
  assert.equal(download.disabled, false, 'failures release the action lock');
  download.click();
  assert.equal(exports.length, 3, 'the reader can retry');
});

const regionMarker = /^\s*(?:\/\/|#|<!--|\/\*)\s*#?region\b\s*(.*?)\s*(?:-->|\*\/)?$/u;
const regionInclude = /<include[^>]*>([^<#]+)#([^<]+)<\/include>/gu;
const docsRoot = fileURLToPath(new URL('..', import.meta.url));

function regionNames(source: string): string[] {
  return source.split('\n').flatMap((line) => {
    const name = regionMarker.exec(line)?.[1];
    return name === undefined ? [] : [name];
  });
}

async function filesUnder(directory: string, extensions?: readonly string[]): Promise<string[]> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && (!extensions || extensions.includes(extname(entry.name))))
    .map((entry) => join(entry.parentPath, entry.name));
}

test('every snippet region is shown on a page and every region include names exactly one region', async () => {
  const snippetRegions = new Set<string>();
  for (const file of await filesUnder(join(docsRoot, 'snippets'))) {
    for (const name of regionNames(await readFile(file, 'utf8')))
      snippetRegions.add(`${relative(docsRoot, file)}#${name}`);
  }
  const included = new Set<string>();
  const unresolved: string[] = [];
  for (const page of await filesUnder(join(docsRoot, 'content'), ['.md', '.mdx'])) {
    for (const [, target = '', name = ''] of (await readFile(page, 'utf8')).matchAll(regionInclude)) {
      const file = fileURLToPath(new URL(target.trim(), pathToFileURL(page)));
      const region = `${relative(docsRoot, file)}#${name}`;
      const matches = regionNames(await readFile(file, 'utf8')).filter((found) => found === name).length;
      if (matches !== 1) unresolved.push(`${relative(docsRoot, page)} includes ${region}, found ${matches}`);
      included.add(region);
    }
  }
  assert.ok(included.size > 0, 'the guides include snippet regions');
  assert.deepEqual(unresolved, []);
  assert.deepEqual(
    [...snippetRegions].filter((region) => !included.has(region)),
    [],
  );
});

test('each snippet import loads its shared review controller with its own superdoc fake', async (t) => {
  const { Window } = await import('happy-dom');
  const browserWindow = new Window();
  t.after(() => browserWindow.happyDOM.close());
  browserWindow.document.body.innerHTML = await readFile(
    new URL('../snippets/editor/review-findings-app.html', import.meta.url),
    'utf8',
  );
  setGlobals(t, {
    window: browserWindow,
    document: browserWindow.document,
    renderFindingPanel: () => {},
    showError: () => {},
  });
  const definedBy = new Map<unknown, string>();
  const fakeSuperdoc = (name: string, registered: unknown[]) => ({
    defineSuperDocExtension: <T,>(extension: T) => {
      definedBy.set(extension, name);
      return extension;
    },
    SuperDoc: class {
      constructor(options: SuperDocOptions) {
        registered.push(...(options.extensions ?? []));
      }
    },
  });

  const setupExtensions: unknown[] = [];
  await importWithFakes(reviewFindingsSetupUrl, { superdoc: fakeSuperdoc('setup', setupExtensions) });
  const appExtensions: unknown[] = [];
  await importWithFakes(new URL('../snippets/editor/review-findings-app.ts', import.meta.url), {
    superdoc: fakeSuperdoc('app', appExtensions),
  });

  assert.deepEqual(
    [...setupExtensions, ...appExtensions].map((extension) => definedBy.get(extension)),
    ['setup', 'app'],
  );
});

test('the custom comments examples replace one surface with a focused workflow', async () => {
  const [page, demo, html, vanilla, react] = await Promise.all(
    [
      customCommentsPageUrl,
      customCommentsDemoUrl,
      customCommentsHtmlUrl,
      customCommentsExampleUrl,
      reactCustomCommentsExampleUrl,
    ].map((url) => readFile(url, 'utf8')),
  );

  assert.match(page, /<CustomCommentsDemo \/>/u);
  assert.match(page, /built-in comments UI/u);
  assert.match(page, /Document API comments/u);
  assert.doesNotMatch(page, /<CommentsConfigReference\b/u);
  assert.match(html, /id="toolbar"/u);
  assert.match(html, /id="editor" style="height: 70vh; overflow: auto"/u);

  for (const example of [vanilla, react]) {
    assert.match(example, /document(?:=|:)\s*['"]\/sample\.docx['"]/u);
    assert.match(example, /comments: false/u);
    assert.match(example, /selection\.capture\(\)/u);
    assert.match(example, /comments\.createFromCapture/u);
    assert.match(example, /comments\.setActive/u);
    assert.match(example, /comments\.scrollTo/u);
    assert.match(example, /comments\.resolve/u);
    assert.match(example, /comments\.reopen/u);
    assert.match(example, /Alex Rivera/u);
    assert.match(example, /parentCommentId/u);
    assert.doesNotMatch(example, /contract\.docx|comments\.(?:reply|edit|delete)\(/u);
  }

  assert.match(vanilla, /addEventListener\('mousedown', captureSelection\)/u);
  assert.match(vanilla, /toolbar: \{ container: toolbar, responsiveTo: 'container' \}/u);
  assert.match(vanilla, /startComment\.focus\(\)/u);
  assert.match(react, /onMouseDown=\{captureSelection\}/u);
  assert.match(react, /startCommentRef\.current\?\.focus\(\)/u);
  assert.match(react, /ref=\{startCommentRef\}/u);

  assert.match(page, /document moves between the first and final pages/u);
  assert.match(demo, /DEMO_DOCUMENT = '\/fixtures\/custom-comments-workflow\.docx'/u);
  assert.match(demo, /comments: false/u);
  assert.match(demo, /toolbar: \{ container: toolbarContainer/u);
  assert.match(demo, /EditorDemoViewControls/u);
  assert.match(demo, /contentClassName='sd-custom-comments-demo-workspace'/u);
  assert.match(demo, /expandedMaxHeight='80rem'/u);
  assert.match(demo, /value: 80/u);
  assert.match(demo, /initial: INITIAL_ZOOM\.value,\s+mode: INITIAL_ZOOM\.mode/u);
  assert.match(demo, /instance\.ui\.comments\.observe/u);
  assert.match(demo, /instance\.ui\.zoom\.observe/u);
  assert.match(demo, /instanceRef\.current\?\.ui\.zoom\.setMode\('fit-width'\)/u);
  assert.match(demo, /comments\.createFromCapture/u);
  assert.match(demo, /commentsHandle\?\.setActive/u);
  assert.match(demo, /commentsHandle\.scrollTo/u);
  assert.match(demo, /commentsHandle\.resolve/u);
  assert.match(demo, /commentsHandle\.reopen/u);
  assert.match(demo, /observerCleanupRef\.current/u);
  assert.match(demo, /capture\.quotedText/u);
  assert.match(demo, /key=\{thread\.address\.entityId\}/u);

  assert.match(vanilla, /if \(!capture \|\| pendingCapture\) return;/u);
  assert.match(vanilla, /pendingCapture = capture;/u);
  assert.match(react, /if \(!ui \|\| !capture \|\| pending\) return;/u);
  assert.match(react, /disabled=\{pending \|\| text\.trim\(\)\.length === 0\}/u);
});

test('the custom tracked-change examples build one application-owned review panel', async () => {
  const [page, demo, html, vanilla, react] = await Promise.all(
    [
      customTrackChangesPageUrl,
      customTrackChangesDemoUrl,
      customTrackedReviewHtmlUrl,
      customTrackedReviewExampleUrl,
      reactCustomTrackedReviewExampleUrl,
    ].map((url) => readFile(url, 'utf8')),
  );

  assert.match(page, /<CustomTrackChangesDemo \/>/u);
  assert.match(page, /custom-track-changes-workflow\.docx/u);
  assert.match(page, /A successful decision should remove one row and decrease the count/u);
  assert.match(page, /\/editor\/custom-ui\/overview/u);
  assert.match(html, /id="toolbar"/u);
  assert.match(html, /id="previous-change"/u);
  assert.match(html, /id="editor" style="height: 70vh; overflow: auto"/u);
  assert.match(html, /id="next-change"/u);

  for (const example of [vanilla, react]) {
    assert.match(example, /document(?:=|:)\s*['"]\/contract\.docx['"]/u);
    assert.match(example, /comments: false/u);
    assert.match(example, /trackChanges\.setActive\(target\)/u);
    assert.match(example, /trackChanges\.scrollTo\(target\)/u);
    assert.match(example, /trackChanges\.navigatePrevious/u);
    assert.match(example, /trackChanges\.navigateNext/u);
    assert.match(example, /await ui\.trackChanges\.acceptAsync\(target\)/u);
    assert.match(example, /await ui\.trackChanges\.rejectAsync\(target\)/u);
    assert.doesNotMatch(example, /trackChanges\.accept\(|trackChanges\.reject\(/u);
    assert.match(example, /const story = change\.address\?\.story;/u);
    assert.match(example, /Alex Rivera/u);
    assert.doesNotMatch(example, /commands\.executeAsync|acceptAllAsync|rejectAllAsync/u);
  }

  assert.match(vanilla, /trackChanges\.observe\(render\)/u);
  assert.match(vanilla, /toolbar: \{ container: toolbar, responsiveTo: 'container' \}/u);
  assert.match(vanilla, /lastChanges = changes;/u);
  assert.doesNotMatch(vanilla, /trackChanges\.getSnapshot\(\)/u);
  assert.match(react, /useSuperDocTrackChanges\(\)/u);
  assert.match(react, /key=\{rowKey\(change\)\}/u);
  for (const example of [vanilla, react]) {
    assert.match(example, /function isActiveRow\(/u);
    assert.match(example, /activeRow\.key === rowKey\(change\)/u);
    assert.doesNotMatch(example, /change\.id === (?:changes|trackChanges)\.activeId|activeId === change\.id/u);
  }
  assert.match(vanilla, /pendingDecision = \{ key: rowKey\(change\), decision \}/u);
  assert.match(react, /setPendingKey\(rowKey\(change\)\)/u);
  assert.match(react, /onContentError=\{\(\) => onLoadError\(/u);
  assert.match(demo, /key=\{rowKey\(change\)\}/u);
  assert.match(demo, /isActiveRow\(change, trackChanges\.activeId, activeRow\)/u);
  assert.match(demo, /pendingDecision\?\.key === rowKey\(change\)/u);
  assert.doesNotMatch(demo, /change\.id === trackChanges\.activeId/u);
  assert.match(demo, /DEMO_DOCUMENT = '\/fixtures\/custom-track-changes-workflow\.docx'/u);
  assert.match(demo, /comments: false/u);
  assert.match(demo, /toolbar: \{ container: toolbarContainer/u);
  assert.match(demo, /EditorDemoViewControls/u);
  assert.match(demo, /contentClassName='sd-custom-track-changes-demo-workspace'/u);
  assert.match(demo, /expandedMaxHeight='80rem'/u);
  assert.match(demo, /value: 80/u);
  assert.match(demo, /initial: INITIAL_ZOOM\.value,\s+mode: INITIAL_ZOOM\.mode/u);
  assert.match(demo, /instance\.ui\.trackChanges\.observe/u);
  assert.match(demo, /instance\.ui\.zoom\.observe/u);
  assert.match(demo, /instanceRef\.current\?\.ui\.zoom\.setMode\('fit-width'\)/u);
  assert.match(demo, /trackChangesHandle\.navigatePrevious/u);
  assert.match(demo, /trackChangesHandle\.navigateNext/u);
  assert.match(
    demo,
    /await doc\.trackChanges\.decide\(\{\s+decision,\s+target: story \? \{ kind: 'id', id: change\.id, story \}/u,
  );
  assert.doesNotMatch(demo, /commands\.executeAsync|trackChangesHandle\.accept\(|handle\.accept\(/u);
  assert.match(demo, /try \{\s+const receipt = await doc\.trackChanges\.decide\(/u);
  assert.match(demo, /\} catch \(cause\) \{[\s\S]{0,400}setPendingDecision\(null\)/u);
  assert.match(demo, /trackChangesHandle\?\.setActive\(target\)/u);
  assert.match(demo, /observerCleanupRef\.current/u);
  assert.match(demo, /disabled=\{pendingDecision !== null\}/u);
});

test('the custom content-control examples build one application-owned field panel', async () => {
  const [page, demo, vanilla, react] = await Promise.all(
    [
      customContentControlsPageUrl,
      customContentControlsDemoUrl,
      customContentControlsExampleUrl,
      reactCustomContentControlsExampleUrl,
    ].map((url) => readFile(url, 'utf8')),
  );

  assert.match(page, /<CustomContentControlsDemo \/>/u);
  assert.match(page, /custom-content-controls-workflow\.docx/u);
  assert.match(page, /Confirm the updated field value/u);
  assert.match(page, /superdoc@2\.12\.0/u);
  assert.match(page, /\/editor\/custom-ui\/overview/u);

  assert.match(demo, /value: 80/u);
  assert.match(demo, /initial: INITIAL_ZOOM\.value,\s+mode: INITIAL_ZOOM\.mode/u);
  assert.match(demo, /instance\.ui\.contentControls\.observe/u);
  assert.match(demo, /instance\.ui\.zoom\.observe/u);
  assert.match(demo, /instanceRef\.current\?\.ui\.zoom\.setMode\('fit-width'\)/u);
  assert.match(demo, /textControls\.setValue/u);
  assert.match(demo, /checkboxes\.setState/u);
  assert.match(demo, /mutationIsObserved/u);
  assert.match(demo, /observerCleanupRef\.current/u);
  assert.match(demo, /pendingMutation !== null/u);

  for (const example of [vanilla, react]) {
    assert.match(example, /document(?:=|:)\s*['"]\/contract\.docx['"]/u);
    assert.match(example, /contentControls\.focus/u);
    assert.match(example, /contentControls.*text/u);
    assert.match(example, /\.setValue/u);
    assert.match(example, /contentControls.*checkbox/u);
    assert.match(example, /\.setState/u);
    assert.match(example, /controlType === 'text'/u);
    assert.match(example, /controlType === 'checkbox'/u);
    assert.match(example, /contentLocked/u);
    assert.doesNotMatch(example, /querySelector.*\[data-/u);
    assert.match(example, /await refreshFields\(\)/u);
  }

  assert.match(vanilla, /contentControls\.observe\(\(snapshot\)/u);
  assert.match(vanilla, /drafts\.set\(control\.id, value\);\s+pendingMutation = \{ controlId/u);
  assert.match(vanilla, /lastControls = controls;/u);
  assert.match(vanilla, /request !== catalogRequest/u);
  assert.match(vanilla, /update\.disabled = locked \|\| pendingMutation !== null \|\| input\.value === currentValue/u);
  assert.match(vanilla, /drafts\.delete\(completedMutation\.controlId\)/u);
  assert.match(react, /delete next\[pendingMutation\.controlId\]/u);
  assert.match(react, /contentControls\.observe\(/u);
  assert.match(react, /request !== catalogRequest\.current/u);
  assert.match(react, /useSuperDocHost\(\)/u);
  assert.match(demo, /refreshPinnedRuntimeCatalog\(instance, mutation\)/u);
  assert.match(demo, /The field list will refresh on the next change\./u);

  assert.match(vanilla, /mutationIsObserved/u);
  assert.match(vanilla, /if \(!receipt\.success\) failMutation/u);
  assert.doesNotMatch(vanilla, /finally \{\s*pendingMutation = null;/u);
  assert.match(react, /mutationIsObserved/u);
  assert.match(react, /if \(!receipt\.success\) \{\s*setPendingMutation\(null\);/u);
  assert.doesNotMatch(react, /finally \{\s*setPendingMutation\(null\);/u);
});

test('the content-control examples use the canonical chrome config and typed click payload', async () => {
  const [page, vanilla, react] = await Promise.all(
    [builtInContentControlsPageUrl, builtInContentControlsExampleUrl, reactBuiltInContentControlsExampleUrl].map(
      (url) => readFile(url, 'utf8'),
    ),
  );

  assert.match(page, /href='\/fixtures\/content-controls-sample\.docx'/u);
  assert.match(page, /public\/content-controls-sample\.docx/u);
  for (const example of [vanilla, react]) {
    assert.match(example, /document(?:=|:)\s*['"]\/content-controls-sample\.docx['"]/u);
    assert.match(example, /contentControls: true/u);
    assert.match(example, /target\.alias/u);
    assert.match(example, /target\.tag/u);
    assert.match(example, /target\.controlType/u);
    assert.doesNotMatch(example, /\b(?:modules\.contentControls|chrome:)\b/u);
  }
  assert.match(vanilla, /onContentControlClick/u);
  assert.match(react, /ContentControlClickPayload/u);
  assert.match(react, /onContentControlClick=\{handleContentControlClick\}/u);
  assert.doesNotMatch(react, /\bui=\{\{/u);
});

test('the React search example enables the built-in search surface with stable config', async () => {
  const example = await readFile(reactBuiltInSearchExampleUrl, 'utf8');

  assert.match(example, /const editorConfig = \{/u);
  assert.match(example, /search: true/u);
  assert.match(example, /ui=\{editorConfig\.ui\}/u);
  assert.doesNotMatch(example, /\bui=\{\{/u);
});

test('the custom Search examples replace only the built-in surface', async () => {
  const [page, demo, vanilla, react] = await Promise.all(
    [customSearchPageUrl, customSearchDemoUrl, customSearchExampleUrl, reactCustomSearchExampleUrl].map((url) =>
      readFile(url, 'utf8'),
    ),
  );

  assert.match(page, /<CustomSearchDemo \/>/u);
  assert.match(page, /replaces only the Search surface/u);
  assert.match(page, /Gate \*\*Replace\s+all\*\* on `canReplaceAll`/u);
  assert.match(page, /disabled unless there is a match/u);
  assert.match(page, /application-owned context menu/u);

  assert.match(demo, /DEMO_DOCUMENT = '\/fixtures\/search-sample\.docx'/u);
  assert.match(demo, /search: false/u);
  assert.match(demo, /toolbar: \{ container: toolbarContainer/u);
  assert.match(demo, /EditorDemoViewControls/u);
  assert.match(demo, /contentClassName='sd-custom-search-demo-workspace'/u);
  assert.match(demo, /value: 80/u);
  assert.match(demo, /initial: INITIAL_ZOOM\.value,\s+mode: INITIAL_ZOOM\.mode/u);
  assert.match(demo, /instance\.ui\.search\.observe/u);
  assert.match(demo, /instance\.ui\.zoom\.observe/u);
  assert.match(demo, /instanceRef\.current\?\.ui\.zoom\.setMode\('fit-width'\)/u);
  assert.match(demo, /ui\.search\.close\(\)/u);
  assert.match(demo, /replacementPending/u);

  for (const example of [vanilla, react]) {
    assert.match(example, /document(?:=|:)\s*['"]\/search-sample\.docx['"]/u);
    assert.match(example, /const editorUi = \{ search: false \} satisfies UIConfig/u);
    assert.match(example, /\bsearch\.find\(/u);
    assert.match(example, /\bsearch\.previous\(\)/u);
    assert.match(example, /\bsearch\.next\(\)/u);
    assert.match(example, /\bsearch\.replace\(/u);
    assert.match(example, /\bsearch\.replaceAll\(/u);
    assert.match(example, /canReplace/u);
    assert.match(example, /!hasMatches \|\| !(?:snapshot|search)\.canReplace \|\| replacementPending/u);
    assert.match(example, /canReplaceAll/u);
    assert.match(example, /replacementPending/u);
    assert.match(example, /runReplacement/u);
    assert.doesNotMatch(example, /\/contract\.docx|includeDeletedText/u);
  }

  assert.match(vanilla, /search\.observe\(render\)/u);
  assert.match(react, /useSuperDocSearch\(\)/u);

  for (const example of [vanilla, react]) {
    assert.match(example, /includeTrackedDeletions: include/u);
  }
  assert.match(page, /Include pending deletions\*\* and search for `Legacy`/u);
});

test('the Vanilla custom Search example runs a query typed before the document opens', async (t) => {
  const { Window } = await import('happy-dom');
  const browserWindow = new Window();
  t.after(() => browserWindow.happyDOM.close());
  browserWindow.document.body.innerHTML = await readFile(
    new URL('../snippets/editor/custom-search.html', import.meta.url),
    'utf8',
  );
  setGlobals(t, { window: browserWindow, document: browserWindow.document });

  let onReady: (superdoc: FakeSuperDoc) => void = () => {};
  await importWithFakes(customSearchExampleUrl, {
    superdoc: {
      SuperDoc: class {
        constructor(options: SuperDocOptions) {
          const ready = options.onReady;
          assert.ok(ready, 'the example must wait for onReady');
          onReady = (superdoc) => ready({ superdoc });
        }
      },
    },
  });

  const query = browserWindow.document.querySelector('#search-query');
  const includeDeletions = browserWindow.document.querySelector('#include-deletions');
  assert.ok(query instanceof browserWindow.HTMLInputElement);
  assert.ok(includeDeletions instanceof browserWindow.HTMLInputElement);
  query.value = 'Legacy';
  includeDeletions.checked = true;

  const finds: unknown[][] = [];
  const snapshot = { total: 0, activeIndex: -1, canReplace: false, canReplaceAll: false };
  onReady({
    ui: {
      search: {
        find: (...args) => {
          finds.push(args);
          return snapshot;
        },
        clear: () => {},
        observe: () => () => {},
        getSnapshot: () => snapshot,
        close: () => {},
      },
    },
  });

  assert.deepEqual(finds, [['Legacy', { caseSensitive: false, includeTrackedDeletions: true }]]);
});

test('the custom Search example can include tracked deletions per query', async () => {
  const example = await readFile(customSearchTrackedDeletionsUrl, 'utf8');

  assert.match(example, /superdoc\.ui\.search\.find\('Legacy',/u);
  assert.match(example, /includeTrackedDeletions: true/u);
  assert.doesNotMatch(example, /\bincludeDeletedText\b/u);
});

test('the React hyperlinks example keeps restart-sensitive config identities stable', async () => {
  const example = await readFile(reactBuiltInHyperlinksExampleUrl, 'utf8');

  assert.match(example, /const editorConfig = \{/u);
  assert.match(example, /hyperlinks=\{editorConfig\.hyperlinks\}/u);
  assert.match(example, /ui=\{editorConfig\.ui\}/u);
  assert.doesNotMatch(example, /\b(?:hyperlinks|ui)=\{\{/u);
});

test('the context menu examples use the canonical composition fields', async () => {
  const examples = await Promise.all(
    [builtInContextMenuExampleUrl, reactBuiltInContextMenuExampleUrl].map((url) => readFile(url, 'utf8')),
  );

  for (const example of examples) {
    assert.match(example, /\bsections:\s*\[/u);
    assert.doesNotMatch(example, /\b(?:customItems|includeDefaultItems)\b/u);
  }
});

test('the custom context-menu examples replace only the built-in surface', async () => {
  const examples = await Promise.all(
    [customContextMenuExampleUrl, reactCustomContextMenuExampleUrl].map((url) => readFile(url, 'utf8')),
  );

  for (const example of examples) {
    assert.match(example, /document(?:=|:)\s*['"]\/contract\.docx['"]/u);
    assert.match(example, /const editorUi = \{ contextMenu: false \} satisfies UIConfig/u);
    assert.match(example, /contextMenu\.contextAt\(point\)/u);
    assert.match(example, /trackChanges\.acceptAsync/u);
    assert.match(example, /trackChanges\.rejectAsync/u);
    assert.match(example, /event\.shiftKey && event\.key === 'F10'/u);
    assert.match(example, /decisionPending/u);
    assert.match(example, /menuId(?:Ref\.current)? === (?:menuId|startedFrom)/u);
    assert.match(example, /closeMenu[\s\S]{0,200}menuId(?:Ref\.current)? \+= 1/u);
    assert.doesNotMatch(example, /viewport\.contextAt|commands\.executeAsync/u);
  }

  const [vanilla, react] = examples;
  assert.match(vanilla, /ui\.selection\.observe\(/u);
  assert.match(react, /useSuperDocSelection\(\)/u);
  assert.match(react, /closest\('\.superdoc-editor-container'\)/u);
  assert.match(vanilla, /editorHost\.addEventListener\('contextmenu'/u);

  const html = await readFile(new URL('../snippets/editor/custom-context-menu.html', import.meta.url), 'utf8');
  assert.match(html, /<script type="module" src="\/src\/main\.ts"><\/script>/u);
});

test('the custom document controls replace only built-in zoom', async () => {
  const [markup, vanilla, react] = await Promise.all(
    [customDocumentControlsMarkupUrl, customDocumentControlsExampleUrl, reactCustomDocumentControlsExampleUrl].map(
      (url) => readFile(url, 'utf8'),
    ),
  );

  for (const example of [vanilla, react]) {
    assert.match(example, /document(?:=|:)\s*['"]\/sample\.docx['"]/u);
    assert.match(example, /excludeItems: \['zoom'\]/u);
    assert.match(example, /ui(?::\s*editorUi|=\{editorUi\})/u);
    assert.match(example, /zoom\.set\(/u);
    assert.doesNotMatch(example, /zoom\.setMode\('fit-width'\)/u);
    assert.match(example, /document\.export\(\{ exportType: \['docx'\], triggerDownload: true \}\)/u);
    assert.match(example, /documentState\.mode|currentDocument\.mode/u);
    assert.match(example, /The document could not be read or updated\./u);
    assert.match(example, /The editor reported a runtime error\./u);
    assert.doesNotMatch(example, /\/contract\.docx|setMode\('manual'\)|toolbar: false/u);
  }

  assert.match(markup, /id="toolbar"/u);
  assert.match(markup, /id="document-error" role="alert"/u);
  assert.match(vanilla, /container: '#toolbar'/u);
  assert.match(vanilla, /ui\.zoom\.observe\(render\)/u);
  assert.match(vanilla, /ui\.document\.observe\(render\)/u);
  assert.match(vanilla, /if \(exportInFlight\) return;/u);
  assert.match(vanilla, /exportButton\.disabled = !currentDocument\.ready \|\| exportInFlight/u);
  assert.match(react, /useSuperDocZoom\(\)/u);
  assert.match(react, /useSuperDocDocument\(\)/u);
  assert.match(react, /if \(exportInFlight\.current\) return;/u);
  assert.match(react, /!documentState\.ready \|\| isExporting/u);
  assert.doesNotMatch(react, /container: '#toolbar'/u);
});

test('the custom document controls demo shows a partial ownership handoff', async () => {
  const [page, demo] = await Promise.all(
    [customDocumentControlsPageUrl, customDocumentControlsDemoUrl].map((url) => readFile(url, 'utf8')),
  );

  assert.match(page, /<CustomDocumentControlsDemo \/>/u);
  assert.match(demo, /data-custom-document-controls-demo/u);
  assert.match(demo, /excludeItems: \['zoom'\]/u);
  assert.match(demo, /ui\.zoom\.observe\(setZoom\)/u);
  assert.match(demo, /ui\.document\.observe\(setDocumentState\)/u);
  assert.match(demo, /if \(!ui \|\| exportInFlightRef\.current\) return;/u);
  assert.match(demo, /disabled=\{!controlsReady \|\| isExporting\}/u);
  assert.match(demo, /if \(readyRef\.current\) \{\s+setRuntimeError\(/u);
  assert.match(demo, />\s*Your application\s*</u);
  assert.match(demo, />\s*SuperDoc UI\s*</u);
});

test('the dialogs and surfaces guide demonstrates both lifecycle slots', async () => {
  const [page, demo, example, styles] = await Promise.all(
    [surfaceLifecyclePageUrl, surfaceLifecycleDemoUrl, externalSurfaceExampleUrl, docsComponentsCssUrl].map((url) =>
      readFile(url, 'utf8'),
    ),
  );

  assert.match(page, /<SurfaceLifecycleDemo \/>/u);
  assert.match(page, /are not part of it/u);
  assert.match(page, /`inert` on the surrounding region is enough/u);
  assert.match(page, /mode: 'dialog'/u);
  assert.match(page, /mode: 'floating'/u);
  assert.match(page, /Selection and viewport APIs/u);
  assert.match(page, /`submitted`.*`closed`.*`replaced`/su);
  assert.match(page, /Destroying the Editor produces.*`destroyed`/su);

  assert.match(demo, /DEMO_DOCUMENT = '\/fixtures\/getting-started\.docx'/u);
  assert.match(demo, /data-surface-lifecycle-demo/u);
  assert.match(demo, /openSurface<ConfirmationResult>/u);
  assert.match(demo, /mode: 'dialog'/u);
  assert.match(demo, /mode: 'floating'/u);
  assert.match(demo, /observeOutcome\('Inspector'/u);
  assert.match(demo, /EditorDemoViewControls/u);
  assert.match(demo, /contentClassName='sd-surface-lifecycle-demo-workspace'/u);
  assert.match(demo, /document\.documentElement\.requestFullscreen\(\)/u);
  assert.match(demo, /return \{\s+destroy\(\)/u);

  assert.match(example, /SurfaceOutcome<ConfirmationResult>/u);
  assert.match(example, /await confirmInEditor\(/u);
  assert.match(page, /external-surface\.html/u);
  assert.match(example, /document: '\/sample\.docx'/u);
  assert.match(example, /onContentError: reportDocumentError/u);
  assert.match(example, /onException: reportDocumentError/u);
  assert.match(example, /Could not open the document\. Reload to try again\./u);
  assert.match(demo, /disabled=\{!controlsReady \|\| isDialogOpen \|\| !isPreviewExpanded\}/u);
  assert.match(demo, /disabled=\{!controlsReady \|\| !isPreviewExpanded \|\| isDialogOpen\}/u);
  assert.match(demo, /toggleDisabled=\{isDialogOpen\}/u);
  assert.doesNotMatch(demo, /queueMicrotask/u);
  assert.match(demo, /restoreOpenerFocusRef\.current = true;/u);
  const openIndex = demo.indexOf('instance.openSurface<ConfirmationResult>(');
  const dismissIndex = demo.indexOf(
    "document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));",
  );
  assert.ok(openIndex > 0 && dismissIndex > openIndex, 'the toolbar dismissal runs after the dialog opens');
  assert.match(
    demo,
    /useLayoutEffect\(\(\) => \{\n    if \(isDialogOpen \|\| !restoreOpenerFocusRef\.current\) return;[\s\S]*?\}, \[isDialogOpen\]\);/u,
  );
  assert.match(demo, /if \(readyRef\.current\) \{[\s\S]*?Your edits are still here/u);
  assert.match(demo, /inert=\{isDialogOpen\}/u);
  assert.match(demo, /ownsFullscreenRef\.current && document\.fullscreenElement/u);
  assert.match(demo, /if \(!mountedRef\.current\) \{\s*\n\s*void document\.exitFullscreen/u);
  assert.doesNotMatch(demo, /rootRef\.current\?\.dataset\.fullscreen/u);
  assert.match(demo, /document\.exitFullscreen\(\)\.catch/u);
  assert.match(demo, /if \(activeRef\.current !== handle\)/u);
  assert.match(example, /case 'submitted'/u);
  assert.match(example, /case 'closed'/u);
  assert.match(example, /case 'replaced'/u);
  assert.match(example, /case 'destroyed'/u);
  assert.match(example, /return \{\s+destroy\(\)/u);

  assert.match(
    styles,
    /\.sd-editor-demo\[data-fullscreen='true'\][\s\S]*?z-index: calc\(var\(--sd-ui-surface-z-index, 100\) - 1\)/u,
  );
  assert.match(
    styles,
    /\.sd-surface-lifecycle-demo\[data-fullscreen='true'\][\s\S]*?z-index: calc\(var\(--sd-ui-surface-z-index, 100\) - 1\)/u,
  );
});

test('the theming guide moves from semantic tokens to one component override', async () => {
  const [page, demo, example, styles, preview] = await Promise.all(
    [
      themingPageUrl,
      themePlaygroundUrl,
      themeExampleUrl,
      docsComponentsCssUrl,
      new URL('../components/embeds/collapsible-editor-preview.tsx', import.meta.url),
    ].map((url) => readFile(url, 'utf8')),
  );

  assert.doesNotMatch(page, /<ThemePlayground\b/u);
  assert.match(demo, /if \(readyRef\.current\) \{[\s\S]*?Your edits are still here/u);
  assert.match(preview, /inert=\{!expanded\}/u);
  assert.match(page, /Start with semantic tokens/u);
  assert.match(page, /Override one component/u);
  assert.match(page, /document\.documentElement/u);
  assert.match(page, /`buildTheme\(\)`/u);
  assert.match(example, /'--sd-layout-page-bg': '#ffffff'/u);
  assert.match(page, /'--sd-layout-page-bg': '#ffffff'/u);
  assert.doesNotMatch(page, /fonts\.map|onFontsChanged/iu);
  assert.match(page, /Editors suggest the current names/u);
  assert.match(page, /Presets also set some component variables directly/u);
  assert.doesNotMatch(page, /superdoc@\d/u);
  assert.match(page, /Choose a token/u);
  assert.match(page, /It does not choose the fonts stored in the DOCX/u);
  assert.match(page, /Continue with\s*\n?\[Fonts\]\(\/editor\/fonts\)/u);

  assert.match(demo, /data-theme-playground/u);
  assert.match(demo, /aria-label=\{`\$\{label\} hex color`\}/u);
  assert.match(demo, /aria-invalid=\{!valid\}/u);
  assert.match(demo, /onBlur=\{\(\) => setText\(value\)\}/u);
  assert.match(demo, /EditorDemoViewControls/u);
  assert.match(demo, /value: 80/u);
  assert.match(demo, /loaded\.createTheme\(previewConfig\)/u);
  assert.match(demo, /ownsFullscreenRef\.current && document\.fullscreenElement/u);
  assert.match(demo, /className='sd-theme-playground-controls' inert=\{isDialogOpen\}/u);
  assert.match(demo, /className='sd-theme-playground-toolbar' inert=\{isDialogOpen\}/u);
  assert.match(demo, /className='sd-theme-playground-output' inert=\{isDialogOpen\}/u);
  assert.match(demo, /toggleDisabled=\{isDialogOpen\}/u);
  assert.match(demo, /disabled=\{!controlsReady \|\| !isPreviewExpanded\}/u);
  assert.doesNotMatch(demo, /queueMicrotask/u);
  assert.match(demo, /restoreOpenerFocusRef\.current = true;/u);
  assert.match(
    demo,
    /useLayoutEffect\(\(\) => \{\n    if \(isDialogOpen \|\| !restoreOpenerFocusRef\.current\) return;[\s\S]*?\}, \[isDialogOpen\]\);/u,
  );
  const themeOpenIndex = demo.indexOf('instance.openSurface(');
  const themeDismissIndex = demo.indexOf(
    "document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));",
  );
  assert.ok(themeOpenIndex > 0 && themeDismissIndex > themeOpenIndex, 'the dismissal runs after the dialog opens');
  assert.match(demo, /disabled=\{!controlsReady \|\| isDialogOpen \|\| !isPreviewExpanded\}/u);
  assert.match(demo, /if \(!mountedRef\.current\) \{\s*\n\s*void document\.exitFullscreen/u);
  assert.match(demo, /mode: 'dialog'/u);
  assert.match(demo, /return \{\s+destroy\(\)/u);

  assert.match(example, /satisfies ThemeConfig/u);
  assert.match(example, /document\.documentElement\.classList\.add\(themeClass\)/u);
  assert.doesNotMatch(example, /new SuperDoc\(/u);
  assert.match(page, /import '\.\/theme'/u);
  assert.doesNotMatch(example, /fonts|uiDisplayFallbackFont/iu);

  assert.match(styles, /\.sd-theme-playground\[data-fullscreen='true'\]/u);
});

function markdownTableAfter(page: string, heading: string) {
  const section = page.slice(page.indexOf(`\n${heading}\n`) + heading.length + 2);
  const lines = section.split('\n');
  const start = lines.findIndex((line) => line.startsWith('|'));
  const table = lines.slice(
    start,
    lines.findIndex((line, index) => index > start && !line.startsWith('|')),
  );
  return table.slice(2).map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );
}

function themeTokenSourceFallbacks(name: string, sources: readonly string[]) {
  const reads = new RegExp(`var\\(${name},\\s*([^;]+)`, 'gu');
  return sources.flatMap((source) => [...source.matchAll(reads)].map(([, fallback]) => fallback));
}

test('the theming guide leads with core variables whose defaults match the token index', async () => {
  const [page, index, sources] = await Promise.all([
    readFile(themingPageUrl, 'utf8'),
    readFile(themeTokenIndexUrl, 'utf8').then((text) => JSON.parse(text) as ThemeTokenIndexEntry[]),
    Promise.all(
      [new URL('../../../shared/', import.meta.url), new URL('../../../packages/superdoc/src/', import.meta.url)].map(
        async (dir) => {
          const files = await readdir(dir, { recursive: true });
          return Promise.all(
            files
              .filter((file) => /\.(?:vue|css|ts)$/u.test(file) && !/\.test\.|__snapshots__/u.test(file))
              .map((file) => readFile(new URL(file, dir), 'utf8')),
          );
        },
      ),
    ).then((groups) => groups.flat()),
  ]);
  const tokens = new Map(index.map((token) => [token.name, token]));
  const resolve = (value: string): string => {
    const call = /^var\((--sd-[\w-]+)(?:,\s*(.*))?\)$/u.exec(value.trim());
    if (!call) return value.trim();
    const [, name, fallback] = call;
    const declared = tokens.get(name)?.default;
    return declared ? resolve(declared) : resolve(fallback ?? '');
  };

  assert.ok(page.indexOf('## Core variables') < page.indexOf('## Start from a preset'));
  assert.ok(page.indexOf('## Start from a preset') < page.indexOf('## Advanced: every variable'));
  for (const heading of [
    'Try a theme',
    'Start with semantic tokens',
    'Override one component',
    'Control style injection',
  ]) {
    assert.match(
      page,
      new RegExp(`^##+ ${heading}$`, 'mu'),
      `the #${heading.toLowerCase().replaceAll(' ', '-')} anchor stays`,
    );
  }
  assert.match(page, /^### Choose a token$/mu);

  const rows = markdownTableAfter(page, '## Core variables');
  assert.ok(rows.length >= 10 && rows.length <= 14, `about twelve core variables, found ${rows.length}`);
  for (const [variable, , , documented] of rows) {
    const name = variable.replaceAll('`', '');
    const expected = documented.replaceAll('`', '');
    const token = tokens.get(name);
    assert.ok(token, `${name} is in the theme token index`);
    assert.equal(token.deprecated, null, `${name} is not deprecated`);
    if (token.default !== null) {
      const actual = expected.startsWith('--sd-') ? token.default : resolve(token.default);
      assert.ok(
        expected.startsWith('--sd-')
          ? actual.startsWith(`var(${expected}`)
          : actual.toLowerCase() === expected.toLowerCase(),
        `${name} default is ${actual}, the guide says ${expected}`,
      );
      continue;
    }
    const fallbacks = themeTokenSourceFallbacks(name, sources);
    assert.ok(fallbacks.length > 0, `${name} is read by public components`);
    for (const fallback of fallbacks) {
      assert.ok(
        fallback.startsWith(`var(${expected}`),
        `${name} falls back to ${fallback}, the guide says ${expected}`,
      );
    }
  }
});

test('the theming guide names every preset in themes.css', async () => {
  const [page, presets] = await Promise.all([
    readFile(themingPageUrl, 'utf8'),
    readFile(themePresetsUrl, 'utf8').then((text) => JSON.parse(text) as { className: string }[]),
  ]);
  const documented = markdownTableAfter(page, '## Start from a preset').map(([className]) =>
    className.replaceAll('`', ''),
  );
  assert.deepEqual(documented.toSorted(), presets.map(({ className }) => className).toSorted());
});

test('the theming guide lists every theme token by family in the page and its Markdown', async () => {
  const [page, index] = await Promise.all([
    readFile(themingPageUrl, 'utf8'),
    readFile(themeTokenIndexUrl, 'utf8').then((text) => JSON.parse(text) as ThemeTokenIndexEntry[]),
  ]);
  const { renderThemeTokenReferenceMarkdown, themeTokenFamilies } = await import('../lib/theme-token-reference.ts');
  const markdown = renderThemeTokenReferenceMarkdown();

  assert.match(page, /## Advanced: every variable\n[\s\S]*<ThemeTokenReference \/>/u);
  assert.equal(
    themeTokenFamilies.reduce((count, { tokens }) => count + tokens.length, 0),
    index.length,
  );
  for (const token of index) {
    const row = markdown.split('\n').find((line) => line.startsWith(`| \`${token.name}\` |`));
    assert.ok(row, `${token.name} has a row`);
    if (token.default !== null)
      assert.ok(row.includes(`\`${token.default.replace(/\|/gu, '\\|')}\``), `${token.name} shows its default`);
    if (token.deprecated)
      assert.ok(row.includes(`Use \`${token.deprecated.replacedBy}\``), `${token.name} names its replacement`);
  }
  const rowOf = (name: string) => markdown.split('\n').find((line) => line.startsWith(`| \`${name}\` |`)) ?? '';
  assert.match(rowOf('--sd-action-primary'), /Deprecated, still honored\. Use `--sd-ui-action`\./u);
  assert.match(rowOf('--sd-border-focus'), /setting it changes nothing\. Use `--sd-ui-action`\./u);
});

test('the theming guide turns on the opt-in cascade with library-neutral token names', async () => {
  const [page, themes] = await Promise.all([
    readFile(themingPageUrl, 'utf8'),
    readFile(
      new URL('../../../packages/superdoc/src/assets/styles/helpers/theme-cascade.css', import.meta.url),
      'utf8',
    ),
  ]);
  const section = page.slice(page.indexOf('## Use host design tokens'), page.indexOf('## Use with Tailwind CSS'));

  assert.match(themes, /^\.sd-cascade \{$/mu);
  assert.match(section, /classList\.add\('sd-cascade', hostTheme\)/u);
  assert.match(section, /action: 'var\(--app-accent\)'/u);
  assert.doesNotMatch(section, /var\(--(?:primary|background|foreground|muted-foreground)\)/u);
  assert.match(section, /### Let every surface follow the core/u);
  assert.match(section, /a component override wins when it is\s+declared on the element that carries the\s+theme/u);
  assert.match(section, /dark: \{\n\s+colors: \{\n\s+action: 'var\(--app-accent-dark\)'/u);
  assert.match(
    section,
    /State colors \(`hoverBg`, `activeBg`, `actionHover`, `disabledBg`, `textDisabled`\)\s+follow each Editor's own\s+core/u,
  );
  assert.match(page, /\[let every surface follow the core\]\(#let-every-surface-follow-the-core\)/u);
  assert.doesNotMatch(page, /^#+ .*(?:shadcn|MUI|Chakra)/imu);
});

test('the accessibility statement has no code, and the Editor guide holds the examples and the live demo', async () => {
  const [statement, guide, demo] = await Promise.all(
    [accessibilityStatementUrl, accessibilityGuideUrl, accessibilityPlaygroundUrl].map((url) => readFile(url, 'utf8')),
  );

  assert.doesNotMatch(statement, /```|<include>/u);
  assert.match(statement, /\(\/editor\/accessibility#turn-on-high-contrast-mode\)/u);
  assert.match(statement, /\(\/editor\/accessibility#add-image-descriptions-alt-text\)/u);
  assert.match(statement, /\(\/editor\/built-in-ui\/responsive-layout#reflow-document-content\)/u);

  for (const snippet of [
    'accessibility-high-contrast.ts',
    'accessibility-document-api.ts',
    'accessibility-testing.ts',
  ]) {
    assert.ok(guide.includes(`snippets/editor/${snippet}`), `the Editor guide includes ${snippet}`);
  }
  const keyboardHint = guide.indexOf("Tab from the demo's buttons into the toolbar");
  assert.ok(
    keyboardHint >= 0 && keyboardHint < guide.indexOf('<AccessibilityPlayground />'),
    'the keyboard hint comes before the demo',
  );
  assert.ok(
    guide.includes('<div id="toolbar"></div>'),
    'the guide adds the toolbar mount the high contrast example uses',
  );

  assert.match(demo, /setHighContrastMode\(next\)/u);
  assert.match(demo, /viewOptions: \{ layout: 'web' \}/u);
  assert.match(demo, /aria-pressed=\{highContrast\}/u);
  assert.match(demo, /aria-pressed=\{width === option\.id\}/u);
});

test('the localization guide opens with a live language playground', async () => {
  const [page, demo, styles] = await Promise.all(
    [localizationPageUrl, localizationPlaygroundUrl, docsComponentsCssUrl].map((url) => readFile(url, 'utf8')),
  );

  assert.match(page, /<LocalizationPlayground \/>/u);
  assert.ok(
    page.indexOf('<LocalizationPlayground />') < page.indexOf("## Show the reader's language"),
    'the playground comes before the first configuration step',
  );
  assert.doesNotMatch(page, /_media\/localization\/editor-(?:en|pt-br)\.webp/u);

  assert.match(demo, /data-localization-playground/u);
  assert.match(demo, /\/fixtures\/localization-sample\.docx/u);
  assert.match(demo, /\{ id: 'en', label: 'English' \}/u);
  assert.match(demo, /\{ id: 'pt-BR', label: 'Português' \}/u);
  assert.match(demo, /\{ id: 'es', label: 'Español' \}/u);
  assert.match(demo, /locale: language,/u);
  assert.match(demo, /aria-pressed=\{locale === language\.id\}/u);
  assert.match(demo, /onClick=\{\(\) => void start\(language\.id\)\}/u);
  assert.match(demo, /instanceRef\.current\?\.destroy\(\);/u);
  assert.match(
    demo,
    /comments: \{\s*layout: 'auto',\s*responsive: \{ target: rootRef\.current \?\? undefined, breakpoint: SIDEBAR_MIN_WIDTH \},?\s*\}/u,
  );
  assert.match(demo, /const SIDEBAR_MIN_WIDTH = 520;/u);
  assert.match(demo, /data-localization-playground[^>]*ref=\{rootRef\}/u);
  assert.match(styles, /\.sd-localization-playground-languages button\[aria-pressed='true'\]/u);

  const fallback = await readFile(new URL('../lib/llm-markdown.ts', import.meta.url), 'utf8');
  assert.match(fallback, /'LocalizationPlayground',/u);
  assert.match(fallback, /LocalizationPlayground\(\) \{/u);
  assert.match(fallback, /Replaced "30" with "60"/u);
  assert.match(fallback, /Substituído: "30" por "60"/u);
});

test('the theme playground page is reachable and lazy-loads the runtime', async () => {
  const [page, theming, demo, meta, routes] = await Promise.all([
    readFile(new URL('editor/theme-playground.mdx', contentRoot), 'utf8'),
    readFile(themingPageUrl, 'utf8'),
    readFile(themePlaygroundUrl, 'utf8'),
    readMetaPages(new URL('editor/meta.json', contentRoot)),
    readRecord(new URL('../config/routes.json', import.meta.url), 'routes.json'),
  ]);

  assert.match(page, /<ThemePlayground \/>/u);
  assert.match(page, /\/editor\/theming#theme-one-editor/u);
  assert.match(theming, /\[Theme playground\]\(\/editor\/theme-playground\)/u);
  assert.equal(meta.indexOf('theme-playground'), meta.indexOf('theming') + 1);
  assert.ok(strings(routes.routes, 'routes.json routes').includes('/editor/theme-playground/'));
  assert.match(demo, /new IntersectionObserver\(/u);
  assert.match(demo, /await loadRuntime\(\)/u);
  assert.match(demo, /instance\s*\.export\(\{ triggerDownload: false \}\)/u);
  assert.match(demo, /void start\(new File\(\[exported\]/u);
  assert.match(demo, /document: edited \?\? DEMO_DOCUMENT/u);
  assert.match(page, /pass the preset class itself/u);
  assert.match(page, /takes one class/u);
});

test('the theme playground copies only the values that differ from the preset', async (context) => {
  const {
    DARK_COLORS,
    LIGHT_DEFAULTS,
    THEME_PLAYGROUND_PRESETS,
    TOOLBAR_OVERRIDE_BACKGROUND,
    renderThemeCode,
    themeClassList,
    toThemeConfig,
  } = await import('../lib/theme-playground.ts');
  const manifest = list(
    await readJson(new URL('../../../packages/superdoc/src/assets/styles/helpers/theme-presets.json', import.meta.url)),
    'theme-presets.json',
  ).map((entry) => record(entry, 'theme preset'));
  assert.deepEqual(
    THEME_PLAYGROUND_PRESETS.map((preset) => preset.className),
    [null, ...manifest.map((preset) => preset.className)],
  );
  const untouched = { preset: 'word', appearance: 'light', values: {}, toolbarOverride: false } as const;

  assert.deepEqual(toThemeConfig(untouched, 'product'), { name: 'product' });
  assert.equal(themeClassList(untouched), 'sd-theme-word sd-theme-product');

  const custom = {
    preset: 'none',
    appearance: 'light',
    values: { action: '#4f46e5', bg: '#f8fafc', radius: '8px', font: "'Courier New', monospace" },
    toolbarOverride: true,
  } as const;
  assert.deepEqual(toThemeConfig(custom, 'product'), {
    name: 'product',
    colors: { action: '#4f46e5', bg: '#f8fafc', actionHover: '#4139bc' },
    radius: '8px',
    font: "'Courier New', monospace",
    vars: { '--sd-layout-page-bg': '#ffffff', '--sd-ui-toolbar-bg': '#eef2ff' },
  });

  const dark = toThemeConfig({ ...untouched, preset: 'none', appearance: 'dark' }, 'product');
  assert.equal(dark.colorScheme, 'dark');
  assert.deepEqual(dark.colors, DARK_COLORS);
  assert.equal(dark.vars?.['--sd-layout-page-bg'], '#ffffff');

  const relativeLuminance = (hex: string) => {
    const [red, green, blue] = [1, 3, 5].map((start) => {
      const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const contrast = (first: string, second: string) => {
    const [light, dark] = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  };
  for (const [appearance, text] of [
    ['light', LIGHT_DEFAULTS.text],
    ['dark', DARK_COLORS.text],
  ] as const) {
    const config = toThemeConfig({ ...untouched, preset: 'none', appearance, toolbarOverride: true }, 'product');
    const toolbar = config.vars?.['--sd-ui-toolbar-bg'];
    assert.equal(toolbar, TOOLBAR_OVERRIDE_BACKGROUND[appearance]);
    assert.ok(
      contrast(String(toolbar), config.colors?.text ?? text) >= 4.5,
      `${appearance} toolbar override is readable`,
    );
  }

  const directory = await mkdtemp(join(tmpdir(), 'theme-playground-code-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const drafts = [untouched, custom, { ...custom, preset: 'docs', appearance: 'dark' } as const];
  for (const [index, draft] of drafts.entries()) {
    const received: { config?: unknown; classes?: unknown[] } = {};
    const modulePath = join(directory, `theme-${index}.mjs`);
    await writeFile(
      modulePath,
      ts.transpileModule(renderThemeCode(draft), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      }).outputText,
    );
    setGlobals(context, {
      document: { documentElement: { classList: { add: (...classes: unknown[]) => (received.classes = classes) } } },
    });
    await importWithFakes(pathToFileURL(modulePath), {
      superdoc: {
        createTheme: (config) => {
          received.config = config;
          return 'sd-theme-product';
        },
      },
    });
    assert.deepEqual(received.config, toThemeConfig(draft, 'product'));
    assert.deepEqual(received.classes, themeClassList(draft).split(' '));
  }
});

test('the custom commands guide shares one application action across two controls', async () => {
  const [page, demo, example, markup] = await Promise.all(
    [customCommandPageUrl, customCommandDemoUrl, customCommandExampleUrl, customCommandMarkupUrl].map((url) =>
      readFile(url, 'utf8'),
    ),
  );

  assert.match(page, /title: Register an application command/u);
  assert.match(page, /A normal function is enough when one control owns an action/u);
  assert.match(page, /<CustomCommandDemo \/>/u);
  assert.match(page, /Both controls execute `application\.insertClause`/u);
  assert.match(page, /press \*\*Control-Shift-Y\*\*/u);
  assert.match(page, /`getState\(\)` describes availability; it does not block custom-command execution/u);
  assert.match(page, /Move focus outside the\s+Editor experience/u);

  assert.match(demo, /DEMO_DOCUMENT = '\/fixtures\/getting-started\.docx'/u);
  assert.match(demo, /CUSTOM_COMMAND_SHORTCUT/u);
  assert.match(demo, /value: 80/u);
  assert.match(demo, /commands\.register<InsertClausePayload>/u);
  assert.match(demo, /id: COMMAND_ID/u);
  assert.match(demo, /registration\.handle\.getState\(\)/u);
  assert.match(demo, /registration\.handle\.observe/u);
  assert.match(demo, /command\.getState\(\)/u);
  assert.match(demo, /command\.executeAsync\(\{ text: CLAUSE_TEXT, trigger \}\)/u);
  assert.match(demo, /event\.composedPath\(\)\.includes\(rootRef\.current\)/u);
  assert.match(demo, /if \(event\.repeat\) return/u);
  assert.match(demo, /matchesCustomCommandShortcut\(event\)/u);
  assert.match(demo, /shortcut: CUSTOM_COMMAND_SHORTCUT/u);
  assert.match(demo, /aria-keyshortcuts='Control\+Shift\+Y'/u);
  assert.match(demo, /window\.addEventListener\('keydown', runShortcut, true\)/u);
  assert.match(demo, /window\.removeEventListener\('keydown', runShortcut, true\)/u);
  assert.match(demo, /registration\.unregister\(\)/u);
  assert.match(demo, /onMouseDown=\{preserveSelection\}/u);
  assert.match(demo, /disabled=\{!controlsReady \|\| isPending \|\| !commandState\.enabled\}/u);
  assert.match(demo, /EditorDemoViewControls/u);
  assert.match(demo, /contentClassName='sd-custom-command-demo-workspace'/u);

  assert.match(markup, /id="command-demo"/u);
  assert.match(markup, /id="toolbar"/u);
  assert.match(markup, /aria-keyshortcuts="Control\+Shift\+Y"/u);
  assert.match(example, /document: '\/sample\.docx'/u);
  assert.match(example, /ui: \{ toolbar: \{ container: '#toolbar' \} \}/u);
  assert.match(example, /CustomCommandHandle<InsertClausePayload>/u);
  assert.match(example, /commands\.register<InsertClausePayload>/u);
  assert.match(example, /id: 'application\.insertClause'/u);
  assert.match(example, /shortcut: 'Ctrl-Shift-Y'/u);
  assert.match(example, /onReady:[\s\S]*stopCommandState\?\.\(\);[\s\S]*unregisterCommand\?\.\(\);/u);
  assert.match(example, /if \(!command\.getState\(\)\.enabled\)/u);
  assert.match(example, /command\.executeAsync\(\{ text: clauseText, trigger \}\)/u);
  assert.match(example, /event\.composedPath\(\)\.includes\(commandDemo\)/u);
  assert.match(example, /if \(event\.repeat\) return/u);
  assert.match(example, /event\.key\.toLowerCase\(\) !== 'y'/u);
  assert.match(example, /if \(event\.isComposing\) return;/u);
  assert.match(example, /insertClause\.addEventListener\('mousedown', preserveSelection\)/u);
  assert.match(example, /selection\.selectionTarget \?\? selection\.target/u);
  assert.match(example, /'selection-required'/u);
  assert.match(example, /&& selection\.empty/u);
  assert.match(demo, /&& selection\.empty/u);
  assert.match(demo, /if \(readyRef\.current\) \{[\s\S]*?Your edits are still here/u);
  assert.match(demo, /selection\.selectionTarget \?\? selection\.target/u);
  assert.match(page, /Custom commands do not create an authorization boundary/u);
  assert.match(page, /backend must still enforce document access/u);
  assert.match(example, /unregisterCommand\?\.\(\)/u);

  const { matchesCustomCommandShortcut } = await import(customCommandShortcutUrl.href);
  assert.equal(
    matchesCustomCommandShortcut({ altKey: false, ctrlKey: true, key: 'Y', metaKey: false, shiftKey: true }),
    true,
  );
  assert.equal(
    matchesCustomCommandShortcut({
      altKey: false,
      ctrlKey: true,
      isComposing: true,
      key: 'y',
      metaKey: false,
      shiftKey: true,
    }),
    false,
  );
  assert.equal(
    matchesCustomCommandShortcut({ altKey: true, ctrlKey: true, key: 'c', metaKey: false, shiftKey: false }),
    false,
  );
});

test('the custom selection examples preserve identity and remeasure geometry', async () => {
  const [markup, vanilla, react] = await Promise.all(
    [customSelectionMarkupUrl, customSelectionExampleUrl, reactCustomSelectionExampleUrl].map((url) =>
      readFile(url, 'utf8'),
    ),
  );

  for (const example of [vanilla, react]) {
    assert.match(example, /document(?:=|:)\s*['"]\/contract\.docx['"]/u);
    assert.match(example, /selection\.status !== 'ready' \|\| selection\.empty/u);
    assert.match(example, /selection\.capture\(\)/u);
    assert.match(example, /viewport\.getRect\(\{ target, relativeTo:/u);
    assert.match(example, /viewport\.observe\(positionPrompt\)/u);
    assert.match(example, /selection\.restore\(capture|selection\.restore\(currentCapture/u);
    assert.match(example, /selectionTarget \?\? .*\.target/u);
    assert.match(example, /context: currentCapture\.quotedText/u);
    assert.match(example, /fetch\('\/api\/selection-prompt'/u);
    assert.match(example, /typeof value\.answer !== 'string'/u);
    assert.doesNotMatch(example, /getSelection\(|querySelector\([^\n]*superdoc-/u);
  }

  assert.match(markup, /id="prompt-card" hidden/u);
  assert.match(markup, /aria-label="Actions for selected text"/u);
  assert.match(markup, /id="open-selection-prompt"/u);
  assert.match(markup, /id="selection-composer" hidden/u);
  assert.match(markup, /id="close-selection-prompt"/u);
  assert.match(markup, /id="selection-question"/u);
  assert.match(markup, /id="prompt-response" hidden/u);
  assert.match(vanilla, /stopSelection\?\.\(\)/u);
  assert.match(vanilla, /stopViewport\?\.\(\)/u);
  assert.match(vanilla, /setComposerOpen\(true\)/u);
  assert.match(vanilla, /resetComposer\(\)/u);
  assert.match(vanilla, /question\.focus\(\)/u);
  assert.match(vanilla, /openPromptButton\.focus\(\)/u);
  assert.match(vanilla, /openPromptButton\.removeEventListener/u);
  assert.match(vanilla, /status\.textContent = interactionStatus/u);
  assert.match(vanilla, /requestId !== promptRequestId/u);
  assert.match(react, /useSuperDocSelection\(\)/u);
  assert.match(react, /useEffect\(\(\) => ui\?\.viewport\.observe\(positionPrompt\)/u);
  assert.match(react, /const host = ui\.viewport\.getHost\(\)/u);
  assert.match(react, /requestId !== promptRequestIdRef\.current/u);
  assert.match(react, /setIsComposerOpen\(false\)/u);
  assert.match(react, /questionRef\.current\?\.focus\(\)/u);
  assert.match(react, /actionButtonRef\.current\?\.focus\(\)/u);
  assert.match(react, /geometryStatus \?\? status/u);
});

for (const surface of selectionPromptSurfaces) {
  test(`${surface} selection prompts reset only when the captured text changes`, async (t) => {
    for (const address of [{ selectionTarget: selectionRange(10, 20) }, { target: textRange(10, 20) }]) {
      await t.test(Object.keys(address)[0], async (attempt) => {
        const app = await openSelectionPromptApp(attempt, surface);
        await app.select(address, 'thirty days');
        await app.openComposer();
        await app.typeQuestion('What does this limit?');
        await app.select(address, 'thirty days');
        assert.equal(app.isComposerOpen(), true, 'recapturing unchanged context keeps the composer open');
        assert.equal(app.question(), 'What does this limit?', 'recapturing unchanged context keeps the question');
        await app.select(address, 'ninety days');
        assert.equal(app.isComposerOpen(), false, 'edited context must reset the prompt');
        await app.openComposer();
        assert.equal(app.question(), '', 'edited context must clear the question');
      });
    }
  });
}

const promptVisibilityCases: Array<[string, Rect[], boolean]> = [
  ['inside', [rect(200, 200)], true],
  ['clipped left', [rect(-30, 200)], false],
  ['clipped right', [rect(810, 200)], false],
  ['clipped above', [rect(200, -30)], false],
  ['clipped below', [rect(200, 610)], false],
  ['partly visible left', [rect(-10, 200)], true],
  ['partly visible right', [rect(790, 200)], true],
  ['later line visible', [rect(200, -30), rect(400, 200)], true],
  ['later page visible', [rect(200, -900), rect(400, 200)], true],
  ['all fragments clipped', [rect(200, -30), rect(200, 610)], false],
  ['not painted', [], false],
];

for (const surface of selectionPromptSurfaces) {
  test(`${surface} selection prompts hide only when their range is outside the viewport`, async (t) => {
    const app = await openSelectionPromptApp(t, surface);
    await app.select({ selectionTarget: selectionRange(10, 20) }, 'thirty days');
    const before = app.focused();
    for (const [name, rects, visible] of promptVisibilityCases) {
      await app.paint(rects);
      assert.equal(app.isPromptVisible(), visible, name);
      assert.equal(app.focused(), before, `${name} does not steal focus`);
    }
  });
}

for (const surface of ['React', 'Demo'] satisfies SelectionPromptSurface[]) {
  test(`${surface} selection prompts remount with an open composer without a render loop`, async (t) => {
    const app = await openSelectionPromptApp(t, surface);
    await app.select({ selectionTarget: selectionRange(10, 20) }, 'thirty days');
    await app.openComposer();
    for (const [rects, visible] of [
      [[rect(200, -30)], false],
      [[rect(200, 200)], true],
      [[rect(200, 610)], false],
      [[rect(400, 300)], true],
    ] satisfies Array<[Rect[], boolean]>) {
      await app.paint(rects);
      assert.equal(app.isPromptVisible(), visible);
      if (visible) assert.equal(app.isComposerOpen(), true, 'the composer survives the remount');
    }
  });
}

test('the comments guide does not promise the tracked panel continues its interface', async () => {
  const page = await readFile(new URL('../content/docs/editor/custom-ui/comments.mdx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /the same review interface/u);
  assert.match(page, /separate workflow rather than a panel you add to\nthis one/u);

  const fixture = await readFile(new URL('../snippets/editor/custom-tracked-review.html', import.meta.url), 'utf8');
  assert.doesNotMatch(fixture, /comment/iu, 'the tracked fixture still omits the comments panel');
});

test('the fidelity checklist requires line-break-safe evidence for substitutions', async () => {
  const page = await readFile(new URL('../content/docs/editor/fonts.mdx', import.meta.url), 'utf8');
  assert.match(page, /Rows whose `reason` is `bundled_substitute` or `category_fallback` also carry `evidence`/u);
  assert.match(page, /verdict: 'visual_only'/u);
  assert.match(page, /treat them as a layout change to review rather than a\n  passing fidelity check/u);
  assert.match(page, /the `custom_mapping` this page's Inter mapping produces, leaves\n  `evidence` undefined/u);

  const reportSource = await readFile(new URL('../../../shared/font-system/src/report.ts', import.meta.url), 'utf8');
  assert.match(
    reportSource,
    /reason === 'bundled_substitute' \|\| reason === 'category_fallback'/u,
    'evidence is still emitted for exactly these reasons',
  );

  const diagnostics = await readFile(new URL('../snippets/editor/fonts-diagnostics.ts', import.meta.url), 'utf8');
  assert.match(diagnostics, /evidence: font\.evidence,/u);
});

test('no source claims SuperDoc fetches no font assets without a pack', async () => {
  const sources = [
    '../../../packages/superdoc/src/core/types/index.ts',
    '../../../packages/superdoc/src/cdn-entry.ts',
    '../content/docs/editor/fonts.mdx',
    '../generated/editor-config-reference.json',
  ];
  const stale = [/fetches no bundled assets/iu, /ships no fonts/iu, /nothing fetches a bundled/iu];
  for (const source of sources) {
    const text = await readFile(new URL(source, import.meta.url), 'utf8');
    for (const pattern of stale) {
      assert.doesNotMatch(text, pattern, `${source} repeats a claim the core-symbol face contradicts`);
    }
  }

  const fallback = await readFile(
    new URL('../../../shared/font-system/src/core-symbol-fallback.ts', import.meta.url),
    'utf8',
  );
  assert.match(fallback, /export function installCoreSymbolFallback\(registry: FontRegistry\): void \{/u);
  assert.match(fallback, /registry\.register\(\{/u);
  assert.match(fallback, /CORE_SYMBOL_FALLBACK_ASSET_URL/u, 'it registers a bundled asset URL');
});

test('the surfaces guide qualifies the dialog focus trap', async () => {
  const page = await readFile(new URL('../content/docs/editor/dialogs-and-surfaces.mdx', import.meta.url), 'utf8');
  assert.match(page, /The trap also needs something to hold/u);
  assert.match(page, /has no cycle\nto enforce and Tab leaves it on the first press/u);
  assert.match(page, /at least one enabled control/u);

  const dialog = await readFile(
    new URL('../../../packages/superdoc/src/components/surfaces/SurfaceDialog.vue', import.meta.url),
    'utf8',
  );
  assert.match(dialog, /if \(focusable\.length === 0\) return;/u);
});

test('the fonts guide discloses the built-in core-symbol request', async () => {
  const page = await readFile(new URL('../content/docs/editor/fonts.mdx', import.meta.url), 'utf8');
  assert.match(page, /One built-in provider is the exception/u);
  assert.match(page, /Content Security Policy even before you add a provider/u);
  assert.match(page, /never substitutes a document\nfamily/u);

  const fallback = await readFile(
    new URL('../../../shared/font-system/src/core-symbol-fallback.ts', import.meta.url),
    'utf8',
  );
  assert.match(fallback, /U\+2022/u, 'the bullet is still covered by the core-symbol provider');

  const reference = await readFile(new URL('../generated/editor-config-reference.json', import.meta.url), 'utf8');
  assert.doesNotMatch(reference, /ships no fonts/u);
  assert.match(reference, /core-symbol provider requested whenever the document contains/u);
});

test('the selection reference separates SelectionTarget from the geometry fallback', async () => {
  const page = await readFile(
    new URL('../content/docs/editor/custom-ui/selection-reference.mdx', import.meta.url),
    'utf8',
  );
  assert.match(page, /`selection\.apply\(\)` takes a `SelectionTarget`/u);
  assert.match(page, /only `selectionTarget` is accepted by\n`apply\(\)`/u);
  assert.doesNotMatch(page, /`selection\.apply\(target\)`/u);
});

test('entityAt migrations reach the detailed selection reference', async () => {
  const catalog = await readJson(new URL('../public/migration/v1-to-v2.json', import.meta.url));
  const entries: JsonRecord[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isRecord(node)) return;
    if (node.v2 === 'superdoc.ui.viewport.entityAt') entries.push(node);
    Object.values(node).forEach(walk);
  };
  walk(catalog);
  assert.ok(entries.length >= 2, 'the catalog still routes entityAt migrations');

  const guide = await readFile(customSelectionPageUrl, 'utf8');
  assert.match(guide, /\/editor\/custom-ui\/selection-reference/u);
  assert.doesNotMatch(guide, /## Resolve entities under a point/u);
  const page = await readFile(
    new URL('../content/docs/editor/custom-ui/selection-reference.mdx', import.meta.url),
    'utf8',
  );
  for (const entry of entries) {
    assert.equal(
      entry.docsPath,
      '/editor/custom-ui/selection-reference',
      `${entry.id} must point at the page that documents entityAt`,
    );
  }
  assert.match(page, /ui\.viewport\.entityAt\(\{ x: event\.clientX, y: event\.clientY \}\)/u);
  assert.match(page, /ui\.viewport\.getHost\(\)/u);
  assert.match(page, /removeEventListener/u, 'the citation listener shows its cleanup');
  assert.match(page, /doc\.metadata\.resolve\(\{ id: hit\.tag \}\)/u);
  assert.match(page, /painted ids are unique only within that part/u);
  assert.match(page, /Only tracked-change hits carry it/u);
});

const outOfView = [rect(200, -30)];
const inView = [rect(200, 200)];

for (const surface of selectionPromptSurfaces) {
  test(`${surface} selection prompts return focus to the control the reader left`, async (t) => {
    for (const composer of [false, true]) {
      await t.test(composer ? 'composer' : 'actions', async (attempt) => {
        const app = await openSelectionPromptApp(attempt, surface);
        await app.select({ selectionTarget: selectionRange(10, 20) }, 'thirty days');
        if (composer) await app.openComposer();
        const name = composer ? 'close' : 'action';
        app.focus(name);
        await app.paint(outOfView);
        assert.equal(app.isPromptVisible(), false);
        app.window.document.body.focus();
        await app.paint(inView);
        assert.equal(app.focused(), name, 'scrolling back restores the control the reader was on');
      });
    }
  });

  test(`${surface} selection prompts never take focus back from a reader who moved on`, async (t) => {
    const app = await openSelectionPromptApp(t, surface);
    await app.select({ selectionTarget: selectionRange(10, 20) }, 'thirty days');
    await app.openComposer();
    app.focus('close');
    await app.paint(outOfView);
    await app.focusElsewhere();
    await app.paint(inView);
    assert.equal(app.focused(), 'elsewhere');
  });

  test(`${surface} selection prompts focus the question on open and the action after closing`, async (t) => {
    const app = await openSelectionPromptApp(t, surface);
    await app.select({ selectionTarget: selectionRange(10, 20) }, 'thirty days');
    await app.openComposer();
    assert.equal(app.focused(), 'question');
    await app.focusElsewhere();
    await app.closeComposer();
    assert.equal(app.focused(), 'action', 'closing the composer always lands focus');
  });
}

for (const surface of ['React', 'Demo'] satisfies SelectionPromptSurface[]) {
  test(`${surface} selection prompts fall back when the control the reader left is gone`, async (t) => {
    for (const composer of [false, true]) {
      await t.test(composer ? 'composer' : 'actions', async (attempt) => {
        const app = await openSelectionPromptApp(attempt, surface);
        await app.select({ selectionTarget: selectionRange(10, 20) }, 'thirty days');
        if (composer) await app.openComposer();
        const card = app.window.document.querySelector('aside');
        assert.ok(card, 'the prompt card is shown');
        const removed = app.window.document.createElement('button');
        removed.setAttribute('data-prompt-control', 'removed');
        card.append(removed);
        removed.focus();
        await app.paint(outOfView);
        app.window.document.body.focus();
        await app.paint(inView);
        assert.equal(app.focused(), composer ? 'question' : 'action');
      });
    }
  });

  test(`${surface} selection prompts forget the hidden card's focus when a new selection replaces it`, async (t) => {
    const app = await openSelectionPromptApp(t, surface);
    await app.select({ selectionTarget: selectionRange(10, 20) }, 'thirty days');
    await app.openComposer();
    app.focus('close');
    await app.paint(outOfView);
    await app.select({ selectionTarget: selectionRange(30, 40) }, 'ninety days');
    app.window.document.body.focus();
    await app.paint(inView);
    assert.equal(app.isPromptVisible(), true);
    assert.equal(app.focused(), 'body', 'the new selection does not pull focus into its card');
  });
}

test('the custom selection demo keeps the real editor and AI prompt in one frame', async () => {
  const [page, demo] = await Promise.all(
    [customSelectionPageUrl, customSelectionDemoUrl].map((url) => readFile(url, 'utf8')),
  );

  assert.match(page, /<CustomSelectionDemo \/>/u);
  assert.match(page, /creates its response locally and sends no text to a model/u);
  assert.match(page, /POST \/api\/selection-prompt/u);
  assert.match(page, /captured `quotedText`/u);
  assert.match(page, /keeps the quickstart `index\.html`/u);
  assert.match(page, /For Vanilla, replace the contents of `<body>` in\s+`index\.html` with:/u);
  assert.doesNotMatch(page, /\b(?:posAtCoords|coordsAtPos|editor\.view)\b/u);
  assert.match(demo, /data-custom-selection-demo/u);
  assert.match(demo, /custom-selection-workflow\.docx/u);
  assert.match(demo, /EditorDemoViewControls/u);
  assert.match(demo, /initial: INITIAL_ZOOM\.value,\s+mode: INITIAL_ZOOM\.mode/u);
  assert.match(demo, /ui\.selection\.observe\(handleSelection\)/u);
  assert.match(demo, /selection\.status !== 'ready' \|\| selection\.empty/u);
  assert.match(demo, /ui\.viewport\.observe\(\(\) => positionPrompt\(\)\)/u);
  assert.match(demo, /\}, \[isComposerOpen, isPromptVisible\]\);/u);
  assert.match(demo, /selection\.restore\(currentCapture\)/u);
  assert.match(demo, /geometryMessage \?\? interactionMessage/u);
  assert.match(demo, /data-mode=\{isComposerOpen \? 'composer' : 'actions'\}/u);
  assert.match(demo, /setIsComposerOpen\(true\)/u);
  assert.match(demo, /promptInputRef\.current\?\.focus\(\)/u);
  assert.match(demo, /actionButtonRef\.current\?\.focus\(\)/u);
  assert.match(demo, /instanceRef\.current\?\.ui\.zoom\.setMode\('fit-width'\)/u);
  assert.match(demo, /createDemoAnswer\(currentCapture\.quotedText, reviewFindings\)/u);
  assert.match(demo, />\s*Simulated response\s*</u);
  assert.match(demo, /disabled=\{!prompt\.trim\(\)\}/u);
  assert.match(demo, /<CollapsibleEditorPreview[\s\S]*sd-custom-selection-demo-document/u);
});

test('the review findings layout responds to its workspace width', async () => {
  const css = await readFile(new URL('../components/docs-components.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /\.sd-custom-review-findings-demo\s*\{[^}]*container-type: inline-size;[^}]*container-name: sd-review-findings;/u,
  );
  assert.match(
    css,
    /@container sd-review-findings \(max-width: 52rem\)\s*\{\s*\.sd-custom-review-findings-workspace\s*\{\s*grid-template-columns: 1fr;/u,
  );
});

test('the review findings guide turns an AI finding into a tracked suggestion', async () => {
  const [page, setup, demo, example, runtime] = await Promise.all(
    [
      reviewHighlightsPageUrl,
      reviewFindingsSetupUrl,
      customSelectionDemoUrl,
      reviewHighlightsExampleUrl,
      superdocRuntimeUrl,
    ].map((url) => readFile(url, 'utf8')),
  );

  assert.match(page, /title: Turn AI findings into tracked suggestions/u);
  assert.match(page, /navTitle: Review findings/u);
  assert.match(page, /<CustomReviewFindingsDemo \/>/u);
  assert.match(page, /Saving the finding and creating the tracked change use the real Document API/u);
  assert.match(page, /Metadata does not render by itself/u);
  assert.match(page, /Bind the selection before sending the model request/u);
  assert.match(page, /Do not call `replaceFile\(\)` while `save\(\)`, `suggest\(\)`, or `remove\(\)` is pending/u);
  assert.match(page, /prevent new review actions until replacement finishes/u);
  assert.match(page, /does not cancel a write already sent to the Editor/u);
  assert.match(page, /Set `user` to the identity that should author tracked suggestions/u);
  assert.match(page, /Track changes[\s\S]*owns navigation and accept\/reject controls/u);
  assert.match(page, /If the same application action[\s\S]*\[Custom commands\]/u);
  assert.match(setup, /onFindingsChanged: renderFindingPanel/u);
  assert.match(page, /refuses a selection that the reader edited while the model request was in flight/u);
  assert.match(page, /Only the newest `refresh\(\)` publishes/u);
  assert.match(page, /rejects a selection that spans\nparagraphs/u);
  assert.match(demo, /finding\.anchorStatus !== 'resolved'/u);
  assert.match(demo, /queueMutationRefresh/u);
  assert.match(demo, /highlightLayer\.replace\(\[\]\);\s*\n\s*setFindings\(\[\]\);/u);

  assert.match(demo, /export function CustomReviewFindingsDemo/u);
  assert.match(demo, /SuperDocCtor\.defineSuperDocExtension/u);
  assert.match(demo, /ctx\.visuals\.highlight\('findings'/u);
  assert.match(demo, /doc\.metadata\.attach\(/u);
  assert.match(demo, /doc\.metadata\.remove\(/u);
  assert.match(demo, /doc\.replace\([\s\S]*changeMode: 'tracked'/u);
  assert.match(demo, /metadata\.scrollIntoView/u);
  assert.match(demo, /'Save as finding'/u);
  assert.match(demo, />\s*Show in document\s*</u);
  assert.match(demo, /Suggest edit/u);
  assert.match(demo, /contentClassName=\{reviewFindings \? 'sd-custom-review-findings-workspace'/u);

  assert.match(example, /export type ReviewFindingPayload/u);
  assert.match(example, /export type BoundReviewSelection/u);
  assert.match(example, /function isReviewFindingPayload/u);
  assert.match(example, /function toSelectionTarget/u);
  assert.match(example, /activeSource = source/u);
  assert.match(example, /if \(activeSource === source\) activeSource = null/u);
  assert.match(example, /function bindSelection\(capture: SelectionCapture\)/u);
  assert.match(example, /captureIsCurrent\(context, doc\)/u);
  assert.doesNotMatch(example, /MAX_VERIFIABLE_CAPTURE_LENGTH/u);
  assert.match(example, /payload\.quote !== capture\.quotedText/u);
  assert.match(example, /finding\.payload\.suggestedText === undefined/u);
  assert.match(example, /sourceToken: string;/u);
  assert.match(example, /value\.sourceToken === activeSourceToken/u);
  assert.match(example, /crypto\.randomUUID\(\)/u);
  assert.doesNotMatch(example, /sourceBindings\.set\(row\.finding/u);
  assert.doesNotMatch(example, /if \(!suggestedText\)/u);
  assert.doesNotMatch(demo, /captureLength/u);
  assert.match(example, /ctx\.onMutation\(/u);
  assert.match(example, /sequence !== refreshSequence/u);
  assert.match(example, /sourceIsCurrent\(finding, doc\)/u);
  assert.match(example, /expectedRevision: overlapping\.evaluatedRevision/u);
  assert.match(example, /expectedRevision: current\.evaluatedRevision/u);
  assert.match(example, /changeMode: 'tracked'/u);
  assert.match(example, /return \{ bindSelection, extension, refresh, remove, save, suggest \}/u);
  assert.match(example, /layer\?\.replace/u);
  assert.match(runtime, /'BlankDOCX' \| 'buildTheme' \| 'createTheme' \| 'defineSuperDocExtension'/u);
});

test('the review findings guide refreshes after a rolled-back replacement', async () => {
  const page = await readFile(reviewHighlightsPageUrl, 'utf8');
  assert.match(page, /Refresh on both outcomes, not only on success/u);
  assert.match(page, /reopened and\nremounted/u);
});

test('rebinding the document retires rows and captures from the previous one', async () => {
  const reviewFindings = createReviewFindings();
  reviewFindings.extension.activate(createReviewFindingsContext());

  const makeDocument = () => ({
    metadata: {
      list: async () => ({ evaluatedRevision: 1, items: [{ anchorStatus: 'resolved', id: 'finding-1' }] }),
      get: async () => ({
        payload: { kind: 'risk', question: 'q', quote: 'Twelve months', summary: 's', suggestedText: 't' },
      }),
      remove: async ({ id }: { id: string }) => ({ id, success: true }),
      resolve: async () => null,
    },
  });

  const first = makeDocument();
  const capture = reviewFindings.bindSelection(createReviewFindingsCapture());
  const [fromFirst] = await reviewFindings.refresh(first);
  assert.ok(capture);
  assert.ok(fromFirst);

  const second = makeDocument();
  const [fromSecond] = await reviewFindings.refresh(second);
  assert.ok(fromSecond, 'refresh may bind a different document');

  assert.equal(fromFirst.sourceToken, fromSecond.sourceToken, 'same activation, so only the epoch differs');
  assert.deepEqual(await reviewFindings.remove(second, fromFirst), {
    message: 'The document changed after this finding was listed. Refresh the findings.',
    success: false,
  });
  assert.deepEqual(
    await reviewFindings.save(second, capture, { question: 'q', quote: 'Twelve months', summary: 's' }),
    { message: 'The document changed after this text was selected. Select the text again.', success: false },
  );

  assert.deepEqual(await reviewFindings.remove(second, fromSecond), { id: 'finding-1', success: true });
});

test('the review findings controller refuses actions carrying another document', async () => {
  const reviewFindings = createReviewFindings();

  reviewFindings.extension.activate(createReviewFindingsContext());
  const reviewSelection = reviewFindings.bindSelection(createReviewFindingsCapture());
  assert.ok(reviewSelection);

  let removedFromBoundDocument = null;
  const boundDocument = {
    metadata: {
      list: async () => ({ evaluatedRevision: 1, items: [{ anchorStatus: 'resolved', id: 'finding-1' }] }),
      get: async () => ({
        payload: {
          kind: 'risk',
          question: 'What should I review?',
          quote: 'Twelve months',
          summary: 'Review the liability cap.',
          suggestedText: 'the greater of twelve months of fees or USD 250,000',
        },
      }),
      remove: async ({ id }: { id: string }) => {
        removedFromBoundDocument = id;
        return { id, success: true };
      },
      resolve: async () => null,
    },
  };
  const [finding] = await reviewFindings.refresh(boundDocument);
  assert.ok(finding);

  let otherDocumentRead = false;
  const markRead = async () => {
    otherDocumentRead = true;
    return { evaluatedRevision: 1, items: [{ anchorStatus: 'resolved', id: 'finding-1' }] };
  };
  const otherDocument = { metadata: { get: markRead, list: markRead, remove: markRead, resolve: markRead } };

  assert.deepEqual(
    await reviewFindings.save(otherDocument, reviewSelection, {
      question: 'What should I review?',
      quote: 'Twelve months',
      summary: 'Review the liability cap.',
    }),
    { message: 'The document changed after this text was selected. Select the text again.', success: false },
  );
  assert.deepEqual(await reviewFindings.suggest(otherDocument, finding), {
    message: 'The document changed after this finding was listed. Refresh the findings.',
    success: false,
  });
  assert.deepEqual(await reviewFindings.remove(otherDocument, finding), {
    message: 'The document changed after this finding was listed. Refresh the findings.',
    success: false,
  });
  assert.equal(otherDocumentRead, false, 'the other document is never read');

  assert.deepEqual(await reviewFindings.remove(boundDocument, finding), { id: 'finding-1', success: true });
  assert.equal(removedFromBoundDocument, 'finding-1');
});

test('the review findings controller rejects selections and cards from a replaced document', async () => {
  const reviewFindings = createReviewFindings();

  reviewFindings.extension.activate(createReviewFindingsContext());
  const reviewSelection = reviewFindings.bindSelection(createReviewFindingsCapture());
  assert.ok(reviewSelection);

  const [finding] = await reviewFindings.refresh({
    metadata: {
      list: async () => ({ items: [{ id: 'finding-1', anchorStatus: 'resolved' }] }),
      get: async () => ({
        payload: {
          kind: 'risk',
          question: 'What should I review?',
          quote: 'Twelve months',
          summary: 'Review the liability cap.',
          suggestedText: 'the greater of twelve months of fees or USD 250,000',
        },
      }),
      resolve: async () => null,
    },
  });
  assert.ok(finding);

  reviewFindings.extension.activate(createReviewFindingsContext());
  let metadataRead = false;
  const result = await reviewFindings.save(
    {
      metadata: {
        list: async () => {
          metadataRead = true;
          return { evaluatedRevision: 1, items: [] };
        },
      },
    },
    reviewSelection,
    { question: 'What should I review?', quote: 'Twelve months', summary: 'Review the liability cap.' },
  );

  assert.deepEqual(result, {
    success: false,
    message: 'The document changed after this text was selected. Select the text again.',
  });
  assert.equal(metadataRead, false);

  const removeResult = await reviewFindings.remove(
    {
      metadata: {
        list: async () => {
          metadataRead = true;
          return { evaluatedRevision: 1, items: [{ id: 'finding-1' }] };
        },
      },
    },
    finding,
  );
  assert.deepEqual(removeResult, {
    success: false,
    message: 'The document changed after this finding was listed. Refresh the findings.',
  });
  assert.equal(metadataRead, false);

  const suggestResult = await reviewFindings.suggest(
    {
      metadata: {
        list: async () => {
          metadataRead = true;
          return { evaluatedRevision: 1, items: [{ id: 'finding-1' }] };
        },
      },
    },
    finding,
  );
  assert.deepEqual(suggestResult, {
    success: false,
    message: 'The document changed after this finding was listed. Refresh the findings.',
  });
  assert.equal(metadataRead, false);
});

test('the review findings controller creates a tracked suggestion from the current anchor', async () => {
  let suggestionStatus: unknown;
  const reviewFindings = createReviewFindings();
  const paintedTargets: unknown[] = [];
  reviewFindings.extension.activate({
    disposables: { add() {} },
    visuals: {
      highlight: () => ({
        clear() {},
        replace(targets: unknown) {
          paintedTargets.push(targets);
        },
      }),
    },
    onMutation: () => () => {},
  });

  const calls: Array<{ input: unknown; options: unknown }> = [];
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => ({ evaluatedRevision: 'revision-1', items: [{ id: 'finding-1', anchorStatus: 'resolved' }] }),
      update: async ({ payload }) => {
        assert.ok(isRecord(payload), 'the finding update must carry a payload');
        suggestionStatus = payload.suggestionStatus;
        return { success: true, id: 'finding-1' };
      },
      get: async () => ({
        payload: {
          kind: 'risk',
          question: 'What should I review?',
          quote: 'twelve months of fees',
          summary: 'The cap may be near zero.',
          suggestedText: 'the greater of twelve months of fees or USD 250,000',
          suggestionStatus,
        },
      }),
      resolve: async () => ({
        target: {
          kind: 'text',
          segments: [{ blockId: 'paragraph-1', range: { start: 12, end: 33 } }],
        },
      }),
    },
    ranges: { resolve: async () => ({ preview: { text: 'twelve months of fees', truncated: false } }) },
    replace: async (input: unknown, options: unknown) => {
      calls.push({ input, options });
      return { success: true };
    },
  };

  const [finding] = await reviewFindings.refresh(doc);
  assert.ok(finding);
  assert.equal(list(paintedTargets.at(-1), 'painted targets').length, 1);
  assert.deepEqual(await reviewFindings.suggest(doc, finding), { success: true, id: 'finding-1' });
  assert.deepEqual(paintedTargets.at(-1), []);
  assert.deepEqual(await reviewFindings.suggest(doc, finding), {
    success: false,
    message: 'This finding already has a tracked suggestion.',
  });
  const [reListed] = await reviewFindings.refresh(doc);
  assert.equal(reListed.suggested, true);
  assert.deepEqual(calls, [
    {
      input: {
        target: {
          kind: 'selection',
          start: { kind: 'text', blockId: 'paragraph-1', offset: 12 },
          end: { kind: 'text', blockId: 'paragraph-1', offset: 33 },
        },
        text: 'the greater of twelve months of fees or USD 250,000',
      },
      options: { changeMode: 'tracked', expectedRevision: 'revision-1' },
    },
  ]);
});

test('the review findings controller stops accepting actions as soon as its source is torn down', async () => {
  const reviewFindings = createReviewFindings();

  const activation = reviewFindings.extension.activate(createReviewFindingsContext());
  const reviewSelection = reviewFindings.bindSelection(createReviewFindingsCapture());
  assert.ok(reviewSelection);

  const [finding] = await reviewFindings.refresh({
    metadata: {
      list: async () => ({ items: [{ id: 'finding-1', anchorStatus: 'resolved' }] }),
      get: async () => ({
        payload: {
          kind: 'risk',
          question: 'What should I review?',
          quote: 'Twelve months',
          summary: 'Review the liability cap.',
          suggestedText: 'the greater of twelve months of fees or USD 250,000',
        },
      }),
      resolve: async () => null,
    },
  });
  assert.ok(finding);

  activation.dispose();

  let metadataRead = false;
  const replacementDoc = {
    metadata: {
      list: async () => {
        metadataRead = true;
        return { evaluatedRevision: 1, items: [] };
      },
    },
  };

  assert.equal(reviewFindings.bindSelection(createReviewFindingsCapture()), null);

  const saveResult = await reviewFindings.save(replacementDoc, reviewSelection, {
    question: 'What should I review?',
    quote: 'Twelve months',
    summary: 'Review the liability cap.',
  });
  assert.deepEqual(saveResult, {
    success: false,
    message: 'The document changed after this text was selected. Select the text again.',
  });

  const removeResult = await reviewFindings.remove(replacementDoc, finding);
  assert.deepEqual(removeResult, {
    success: false,
    message: 'The document changed after this finding was listed. Refresh the findings.',
  });

  const suggestResult = await reviewFindings.suggest(replacementDoc, finding);
  assert.deepEqual(suggestResult, {
    success: false,
    message: 'The document changed after this finding was listed. Refresh the findings.',
  });
  assert.equal(metadataRead, false);
});

test('the review findings controller refuses a capture that an edit moved', async () => {
  const reviewFindings = createReviewFindings();
  const ctx = createReviewFindingsContext();
  reviewFindings.extension.activate(ctx);

  const reviewSelection = reviewFindings.bindSelection(createReviewFindingsCapture());
  assert.ok(reviewSelection);

  ctx.emitMutation();

  let metadataRead = false;
  const result = await reviewFindings.save(
    {
      metadata: {
        list: async () => {
          metadataRead = true;
          return { evaluatedRevision: 1, items: [] };
        },
      },
    },
    reviewSelection,
    { question: 'What should I review?', quote: 'Twelve months', summary: 'Review the liability cap.' },
  );

  assert.deepEqual(result, {
    success: false,
    message: 'The document changed after this text was selected. Select the text again.',
  });
  assert.equal(metadataRead, false);
});

test('the review findings controller refuses a selection that spans paragraphs', async () => {
  const reviewFindings = createReviewFindings();
  reviewFindings.extension.activate(createReviewFindingsContext());

  const capture = createReviewFindingsCapture();
  capture.target.segments = [
    { blockId: 'paragraph-1', range: { start: 4, end: 12 } },
    { blockId: 'paragraph-2', range: { start: 0, end: 6 } },
  ];

  assert.equal(reviewFindings.bindSelection(capture), null);

  let metadataRead = false;
  const result = await reviewFindings.save(
    {
      metadata: {
        list: async () => {
          metadataRead = true;
          return { evaluatedRevision: 1, items: [] };
        },
      },
    },
    { capture },
    { question: 'What should I review?', quote: 'Twelve months', summary: 'Review the liability cap.' },
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Select text inside one paragraph of plain body text before saving the finding.',
  });
  assert.equal(metadataRead, false);
});

test('the review findings guide includes the stylesheet its controller imports', async () => {
  const page = await readFile(reviewHighlightsPageUrl, 'utf8');
  const example = await readFile(reviewHighlightsExampleUrl, 'utf8');
  const stylesheets = [...example.matchAll(/import '\.\/(.+\.css)';/gu)];
  assert.ok(stylesheets.length > 0);
  for (const [, filename] of stylesheets) {
    assert.ok(page.includes(`<include>../../../../snippets/editor/${filename}</include>`));
    assert.ok((await readFile(new URL(filename, reviewHighlightsExampleUrl), 'utf8')).trim());
  }
});

test('the review findings guide ignores superseded refreshes but reports real errors', async (t) => {
  const page = await readFile(reviewHighlightsPageUrl, 'utf8');
  const setup = await readFile(reviewFindingsSetupUrl, 'utf8');
  assert.ok(page.includes('<include>../../../../snippets/editor/review-findings-setup.ts#example</include>'));
  const guide = `${page}\n${setup}`;
  assert.equal((guide.match(/\.then\(renderFindingPanel, showRefreshError\)/gu) ?? []).length, 3);
  assert.doesNotMatch(guide, /\.then\(renderFindingPanel, showError\)/u);

  const errors: unknown[] = [];
  const panels: unknown[] = [];
  setGlobals(t, {
    renderFindingPanel: (rows: unknown) => panels.push(rows),
    showError: (error: unknown) => errors.push(error),
  });
  const configurations: SuperDocOptions[] = [];
  await importWithFakes(reviewFindingsSetupUrl, {
    superdoc: {
      defineSuperDocExtension: (extension) => extension,
      SuperDoc: class {
        constructor(value: SuperDocOptions) {
          configurations.push(value);
        }
      },
    },
  });
  const [configuration] = configurations;
  assert.ok(configuration, 'the setup must construct SuperDoc');
  const [extension] = configuration.extensions ?? [];
  assert.ok(extension, 'the setup must register its review extension');
  const ctx = createReviewFindingsContext();
  await extension.activate(ctx);
  const onReady = configuration.onReady;
  assert.ok(onReady, 'the setup must wait for onReady');
  const open = (doc: FakeDocumentApi) => onReady({ superdoc: { activeEditor: { doc } } });
  const settled = () => new Promise((resolve) => setImmediate(resolve));

  let release: (value?: unknown) => void = () => {};
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const gated: FakeDocumentApi = {
    metadata: {
      list: async () => {
        await gate;
        return { items: [] };
      },
    },
  };
  open(gated);
  open(gated);
  release();
  await settled();
  assert.deepEqual<unknown[]>(errors, []);
  assert.deepEqual<unknown[]>(panels, [[]], 'only the newest refresh renders the panel');

  const failure = new Error('Metadata unavailable');
  let fail = true;
  open({
    metadata: {
      list: async () => {
        if (fail) throw failure;
        return { items: [] };
      },
    },
  });
  await settled();
  assert.deepEqual<unknown[]>(errors, [failure]);
  assert.deepEqual<unknown[]>(panels, [[], []]);

  fail = false;
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => {
        if (fail) throw failure;
        return { items: [] };
      },
    },
  };
  open(doc);
  await settled();
  assert.deepEqual<unknown[]>(panels, [[], [], []]);
  fail = true;
  ctx.emitMutation();
  await settled();
  assert.deepEqual<unknown[]>(errors, [failure, failure]);
  assert.deepEqual<unknown[]>(panels, [[], [], [], []]);
});

test('the review findings controller lets only the newest refresh publish', async () => {
  const reviewFindings = createReviewFindings();
  const paintedTargets: unknown[] = [];
  reviewFindings.extension.activate(createReviewFindingsContext((targets: unknown) => paintedTargets.push(targets)));

  const gatedDoc = (ids: string[]) => {
    let release: (value?: unknown) => void = () => {};
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    return {
      release: () => release(),
      doc: {
        metadata: {
          list: async () => {
            await gate;
            return { evaluatedRevision: 'revision-1', items: ids.map((id) => ({ id, anchorStatus: 'resolved' })) };
          },
          get: async () => ({
            payload: { kind: 'risk', question: 'q', quote: 'c', summary: 's' },
          }),
          resolve: async () => ({
            target: { kind: 'text', segments: [{ blockId: 'paragraph-1', range: { start: 0, end: 4 } }] },
          }),
        },
      },
    };
  };

  const older = gatedDoc(['finding-1', 'finding-2']);
  const newer = gatedDoc(['finding-1']);
  const olderRefresh = reviewFindings.refresh(older.doc);
  const newerRefresh = reviewFindings.refresh(newer.doc);

  newer.release();
  const rows = await newerRefresh;
  assert.deepEqual(
    rows.map((row: unknown) => at(row, 'id')),
    ['finding-1'],
  );
  const paintedByNewer = paintedTargets.at(-1);

  older.release();
  await assert.rejects(olderRefresh, /A newer refresh replaced this one/u);
  assert.deepEqual(paintedTargets.at(-1), paintedByNewer);
});

test('an absent document retires pending finding refreshes and mutation reads', async () => {
  const painted: unknown[] = [];
  const ctx = createReviewFindingsContext((targets: unknown) => painted.push(targets));
  const controller = createReviewFindings();
  controller.extension.activate(ctx);
  let listCalls = 0;
  let release: (value?: unknown) => void = () => {};
  let gate: Promise<unknown> = Promise.resolve();
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => {
        listCalls += 1;
        await gate;
        return { items: [{ id: 'f1', anchorStatus: 'resolved' }] };
      },
      get: async () => ({ payload: { kind: 'risk', question: 'q', quote: 'c', summary: 's' } }),
      resolve: async () => ({ target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 1 } }] } }),
    },
  };
  await controller.refresh(doc);
  gate = new Promise((resolve) => {
    release = resolve;
  });
  const pending = controller.refresh(doc);
  assert.deepEqual(await controller.refresh(undefined), []);
  const stale = assert.rejects(pending, /A newer refresh replaced this one/u);
  release();
  await stale;
  const paintCount = painted.length;
  ctx.emitMutation();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(listCalls, 2, 'Mutations must not reread the absent document');
  assert.equal(painted.length, paintCount, 'Mutations must not restore cached paint');
  gate = Promise.resolve();
  assert.equal((await controller.refresh(doc)).length, 1, 'An explicit refresh can resume');
});

test('the review findings controller suggests the stored payload, not the listed row', async () => {
  let suggestionStatus: unknown;
  const reviewFindings = createReviewFindings();
  reviewFindings.extension.activate(createReviewFindingsContext());

  let storedSuggestion = 'the greater of twelve months of fees or USD 250,000';
  const calls: Array<{ input: unknown; options: unknown }> = [];
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => ({ evaluatedRevision: 'revision-1', items: [{ id: 'finding-1', anchorStatus: 'resolved' }] }),
      update: async ({ payload }) => {
        assert.ok(isRecord(payload), 'the finding update must carry a payload');
        suggestionStatus = payload.suggestionStatus;
        return { success: true, id: 'finding-1' };
      },
      get: async () => ({
        payload: {
          kind: 'risk',
          question: 'What should I review?',
          quote: 'twelve months of fees',
          summary: 'The cap may be near zero.',
          suggestedText: storedSuggestion,
          suggestionStatus,
        },
      }),
      resolve: async () => ({
        target: { kind: 'text', segments: [{ blockId: 'paragraph-1', range: { start: 12, end: 33 } }] },
      }),
    },
    ranges: { resolve: async () => ({ preview: { text: 'twelve months of fees', truncated: false } }) },
    replace: async (input: unknown, options: unknown) => {
      calls.push({ input, options });
      return { success: true };
    },
  };

  const [finding] = await reviewFindings.refresh(doc);
  assert.ok(finding);

  storedSuggestion = 'the greater of twelve months of fees or USD 500,000';

  assert.deepEqual(await reviewFindings.suggest(doc, finding), { success: true, id: 'finding-1' });
  assert.equal(calls.length, 1);
  assert.equal(at(calls[0].input, 'text'), 'the greater of twelve months of fees or USD 500,000');
});

test('the review findings controller re-resolves its anchors after an edit', async () => {
  const rendered: unknown[] = [];
  const reviewFindings = createReviewFindings({
    onFindingsChanged: (rows: unknown) => rendered.push(rows),
  });
  const paintedTargets: unknown[] = [];
  const ctx = createReviewFindingsContext((targets: unknown) => paintedTargets.push(targets));
  reviewFindings.extension.activate(ctx);

  let resolvedRange = { start: 12, end: 33 };
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => ({ evaluatedRevision: 'revision-1', items: [{ id: 'finding-1', anchorStatus: 'resolved' }] }),
      get: async () => ({
        payload: { kind: 'risk', question: 'q', quote: 'c', summary: 's' },
      }),
      resolve: async () => ({
        target: { kind: 'text', segments: [{ blockId: 'paragraph-1', range: { ...resolvedRange } }] },
      }),
    },
  };

  await reviewFindings.refresh(doc);
  assert.deepEqual(paintedTargets.at(-1), [{ kind: 'text', blockId: 'paragraph-1', range: { start: 12, end: 33 } }]);

  resolvedRange = { start: 40, end: 61 };
  ctx.emitMutation();
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(paintedTargets.at(-1), [{ kind: 'text', blockId: 'paragraph-1', range: { start: 40, end: 61 } }]);
  assert.equal(rendered.length, 1);
  assert.deepEqual(
    list(rendered[0], 'rendered rows').map((row) => at(row, 'id')),
    ['finding-1'],
  );
});

test('queued finding refreshes cannot publish pre-edit targets', async (t) => {
  for (const surface of ['demo', 'controller']) {
    let version = 0;
    const releases: Array<(value?: unknown) => void> = [];
    const doc: FakeDocumentApi = {
      metadata: {
        list: async () => ({ items: [{ id: 'f1', anchorStatus: 'resolved' }] }),
        get: async () => {
          if (version > 0) await new Promise((resolve) => releases.push(resolve));
          return { payload: { kind: 'risk', question: 'q', quote: 'c', summary: 's' } };
        },
        resolve: async () => ({
          target: { kind: 'text', segments: [{ blockId: `p${version}`, range: { start: 0, end: 1 } }] },
        }),
      },
    };
    let painted: unknown[];
    let mutate: () => Promise<void>;
    let settle: (action: () => unknown) => Promise<void>;
    if (surface === 'controller') {
      const controllerPainted: unknown[] = [];
      painted = controllerPainted;
      const ctx = createReviewFindingsContext((targets: unknown) => controllerPainted.push(targets));
      const controller = createReviewFindings();
      controller.extension.activate(ctx);
      await controller.refresh(doc);
      mutate = async () => {
        ctx.emitMutation();
        await new Promise((resolve) => setTimeout(resolve, 0));
      };
      settle = async (action) => {
        action();
        await new Promise((resolve) => setTimeout(resolve, 0));
      };
    } else {
      const demo = await openReviewFindingsDemo(t, doc);
      assert.equal(demo.findingCount(), 1);
      painted = demo.painted;
      mutate = demo.mutate;
      settle = demo.settle;
    }
    painted.length = 0;
    version = 1;
    await mutate();
    assert.equal(releases.length, 1);
    version = 2;
    await mutate();
    await settle(() => releases[0]());
    assert.deepEqual(painted, [], `${surface}: superseded targets must not publish`);
    assert.equal(releases.length, 2);
    await settle(() => releases[1]());
    assert.equal(painted.length, 1, `${surface}: only the newest refresh paints`);
    assert.match(JSON.stringify(painted), /p2/u);
  }
});

test('the review findings controller coalesces mutation refreshes and drops paint when one fails', async () => {
  const errors: unknown[] = [];
  const reviewFindings = createReviewFindings({
    onFindingsError: (error: unknown) => errors.push(error),
  });
  const paintedTargets: unknown[] = [];
  const ctx = createReviewFindingsContext((targets: unknown) => paintedTargets.push(targets));
  reviewFindings.extension.activate(ctx);

  let listCalls = 0;
  let failList = false;
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => {
        listCalls += 1;
        if (failList) throw new Error('the worker rejected the listing');
        return { evaluatedRevision: 'revision-1', items: [{ id: 'finding-1', anchorStatus: 'resolved' }] };
      },
      get: async () => ({ payload: { kind: 'risk', question: 'q', quote: 'c', summary: 's' } }),
      resolve: async () => ({
        target: { kind: 'text', segments: [{ blockId: 'paragraph-1', range: { start: 0, end: 4 } }] },
      }),
    },
  };

  await reviewFindings.refresh(doc);
  const afterInitial = listCalls;
  assert.equal(list(paintedTargets.at(-1), 'painted targets').length, 1);

  ctx.emitMutation();
  ctx.emitMutation();
  ctx.emitMutation();
  ctx.emitMutation();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(listCalls - afterInitial <= 2, `expected at most 2 coalesced refreshes, saw ${listCalls - afterInitial}`);

  failList = true;
  ctx.emitMutation();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(paintedTargets.at(-1), []);
  assert.equal(errors.length, 1);
});

test('a failed winning refresh clears paint even when a mutation refresh is pending', async () => {
  const painted: unknown[] = [];
  const controller = createReviewFindings();
  const ctx = createReviewFindingsContext((targets: unknown) => painted.push(targets));
  controller.extension.activate(ctx);
  let gate: Promise<unknown> = Promise.resolve();
  let release: (value?: unknown) => void = () => {};
  let fail = false;
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => {
        if (fail) throw new Error('Listing unavailable');
        await gate;
        return { items: [{ id: 'f1', anchorStatus: 'resolved' }] };
      },
      get: async () => ({ payload: { kind: 'risk', question: 'q', quote: 'c', summary: 's' } }),
      resolve: async () => ({ target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 1 } }] } }),
    },
  };
  await controller.refresh(doc);
  assert.equal(list(painted.at(-1), 'painted targets').length, 1);
  gate = new Promise((resolve) => {
    release = resolve;
  });
  ctx.emitMutation();
  fail = true;
  await assert.rejects(controller.refresh(doc), /Listing unavailable/u);
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(painted.at(-1), []);
});

test('a failed old mutation refresh cannot clear replacement findings', async () => {
  const errors: unknown[] = [];
  const controller = createReviewFindings({
    onFindingsError: (error: unknown) => errors.push(error),
  });
  const oldContext = createReviewFindingsContext();
  const oldActivation = controller.extension.activate(oldContext);
  const metadata: NonNullable<FakeDocumentApi['metadata']> = {
    list: async () => ({ evaluatedRevision: 'r1', items: [{ id: 'f1', anchorStatus: 'resolved' }] }),
    get: async () => ({ payload: { kind: 'risk', question: 'q', quote: 'c', summary: 's' } }),
    resolve: async () => ({ target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 1 } }] } }),
  };
  const doc: FakeDocumentApi = { metadata };
  await controller.refresh(doc);
  let rejectOld: (reason: unknown) => void = () => {};
  const originalList = metadata.list;
  metadata.list = () =>
    new Promise((_, reject) => {
      rejectOld = reject;
    });
  oldContext.emitMutation();
  oldActivation.dispose();
  const paint: unknown[] = [];
  controller.extension.activate(createReviewFindingsContext((targets: unknown) => paint.push(targets)));
  await controller.refresh({ metadata: { ...metadata, list: originalList } });
  assert.equal(list(paint.at(-1), 'painted targets').length, 1);
  rejectOld(new Error('old worker disposed'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(list(paint.at(-1), 'painted targets').length, 1);
  assert.deepEqual(errors, []);
});

test('suggestions refuse changed or truncated anchored text', async (t) => {
  for (const preview of [
    { text: 'reader edit', truncated: false },
    { text: 'old', truncated: true },
  ]) {
    let payload: FindingPayload = { kind: 'risk', question: 'q', quote: 'old', summary: 's', suggestedText: 'new' };
    let replaceCalls = 0;
    const doc: FakeDocumentApi = {
      metadata: {
        list: async () => ({ evaluatedRevision: 'r1', items: [{ id: 'f1', anchorStatus: 'resolved' }] }),
        get: async () => ({ payload: structuredClone(payload) }),
        resolve: async () => ({ target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 3 } }] } }),
        update: async (input) => {
          payload = findingPayload(input.payload);
          return { success: true, id: 'f1' };
        },
      },
      ranges: {
        resolve: async (input) => {
          assert.equal(input.expectedRevision, 'r1');
          return { preview };
        },
      },
      replace: async () => {
        replaceCalls++;
        return { success: true };
      },
    };
    const controller = createReviewFindings();
    controller.extension.activate(createReviewFindingsContext());
    const [finding] = await controller.refresh(doc);
    const result = await controller.suggest(doc, finding);
    const expected = preview.truncated
      ? 'The text is too long to verify. Remove this finding, then ask AI about a shorter selection.'
      : 'The text changed since this finding was saved. Ask AI about the current text.';
    assert.deepEqual(result, { success: false, message: expected });
    assert.equal(replaceCalls, 0);
    assert.equal(payload.suggestionStatus, undefined);
    await t.test(`the demo refuses ${preview.truncated ? 'truncated' : 'changed'} text`, async (attempt) => {
      const demo = await openReviewFindingsDemo(attempt, doc);
      await demo.suggest();
      assert.equal(demo.message(), expected);
      assert.equal(replaceCalls, 0);
      assert.equal(payload.suggestionStatus, undefined);
    });
  }
});

test('suggestions refuse a quote another writer changed after the reservation', async (t) => {
  const buildDoc = () => {
    let payload: FindingPayload = { kind: 'risk', question: 'q', quote: 'old', summary: 's', suggestedText: 'new' };
    const state = { pendingLeft: false, replaceCalls: 0, updates: 0 };
    const doc: FakeDocumentApi = {
      metadata: {
        list: async () => ({ evaluatedRevision: 'r1', items: [{ id: 'f1', anchorStatus: 'resolved' }] }),
        get: async () => ({ payload: structuredClone(payload) }),
        resolve: async () => ({ target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 3 } }] } }),
        update: async (input) => {
          payload = findingPayload(input.payload);
          state.updates += 1;
          if (state.updates === 1) payload.quote = 'rewritten by another writer';
          state.pendingLeft = payload.suggestionStatus === 'pending';
          return { success: true, id: 'f1' };
        },
      },
      ranges: { resolve: async () => ({ preview: { text: 'old', truncated: false } }) },
      replace: async () => {
        state.replaceCalls += 1;
        return { success: true };
      },
    };
    return { doc, state };
  };

  const { doc, state } = buildDoc();
  const controller = createReviewFindings();
  controller.extension.activate(createReviewFindingsContext());
  const [finding] = await controller.refresh(doc);
  const result = await controller.suggest(doc, finding);
  assert.equal(result.success, false);
  assert.match(result.message, /finding changed while requesting its suggestion/u);
  assert.equal(state.replaceCalls, 0);
  assert.equal(state.pendingLeft, false, 'the reservation is released after a quote-only refusal');

  const demoState = buildDoc();
  const demo = await openReviewFindingsDemo(t, demoState.doc);
  await demo.suggest();
  assert.match(demo.message(), /finding changed while requesting its suggestion/u);
  assert.equal(demoState.state.replaceCalls, 0);
  assert.equal(demoState.state.pendingLeft, false, 'the demo releases its reservation after a quote-only refusal');
});

test('a suggestion is not marked created from a quote rewritten after the edit', async () => {
  let payload: FindingPayload = { kind: 'risk', question: 'q', quote: 'old', summary: 's', suggestedText: 'new' };
  const statuses: unknown[] = [];
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => ({ evaluatedRevision: 'r1', items: [{ id: 'f1', anchorStatus: 'resolved' }] }),
      get: async () => ({ payload: structuredClone(payload) }),
      resolve: async () => ({ target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 3 } }] } }),
      update: async (input) => {
        payload = findingPayload(input.payload);
        statuses.push(payload.suggestionStatus);
        return { success: true, id: 'f1' };
      },
    },
    ranges: { resolve: async () => ({ preview: { text: 'old', truncated: false } }) },
    replace: async () => {
      payload.quote = 'rewritten after the edit';
      return { success: true };
    },
  };
  const controller = createReviewFindings();
  controller.extension.activate(createReviewFindingsContext());
  const [finding] = await controller.refresh(doc);
  const result = await controller.suggest(doc, finding);
  assert.equal(result.success, false);
  assert.match(result.message, /edit was added, but the finding changed/u);
  assert.ok(!statuses.includes('created'), 'the rewritten quote is never promoted to created');
});

test('an interrupted suggestion publishes its pending row to the active panel', async () => {
  const panels: unknown[] = [];
  const controller = createReviewFindings({
    onFindingsChanged: (rows: unknown) => panels.push(rows),
  });
  controller.extension.activate(createReviewFindingsContext());
  let payload: FindingPayload = { kind: 'risk', question: 'q', quote: 'old', summary: 's', suggestedText: 'new' };
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => ({ evaluatedRevision: 'r1', items: [{ id: 'f1', anchorStatus: 'resolved' }] }),
      get: async () => ({ payload: structuredClone(payload) }),
      resolve: async () => ({ target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 3 } }] } }),
      update: async (input) => {
        payload = findingPayload(input.payload);
        return { success: true, id: 'f1' };
      },
    },
    ranges: { resolve: async () => ({ preview: { text: 'old', truncated: false } }) },
    replace: async () => {
      throw new Error('connection interrupted');
    },
  };
  const [finding] = await controller.refresh(doc);
  assert.equal(finding.payload.suggestionStatus, undefined);
  assert.deepEqual(await controller.suggest(doc, finding), { success: false, message: 'connection interrupted' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(at(list(panels.at(-1), 'panel rows')[0], 'payload', 'suggestionStatus'), 'pending');
});

test('suggestion status survives a fresh controller and blocks interrupted retries', async () => {
  for (const failure of ['none', 'reserve', 'replace', 'record', 'changed-payload']) {
    let payload: FindingPayload = { kind: 'risk', question: 'q', quote: 'old', summary: 's', suggestedText: 'new' };
    let replaceCalls = 0;
    const doc: FakeDocumentApi = {
      metadata: {
        list: async () => ({ evaluatedRevision: 'r1', items: [{ id: 'f1', anchorStatus: 'resolved' }] }),
        get: async () => ({ payload: structuredClone(payload) }),
        resolve: async () => ({ target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 3 } }] } }),
        update: async (input) => {
          if (
            (failure === 'reserve' && findingPayload(input.payload).suggestionStatus === 'pending') ||
            (failure === 'record' && findingPayload(input.payload).suggestionStatus === 'created')
          ) {
            return { success: false, failure: { message: 'status write failed' } };
          }
          payload = findingPayload(input.payload);
          if (failure === 'changed-payload') payload.suggestedText = 'another writer changed this';
          return { success: true, id: 'f1' };
        },
      },
      ranges: { resolve: async () => ({ preview: { text: 'old', truncated: false } }) },
      replace: async () => {
        replaceCalls++;
        if (failure === 'replace') throw new Error('connection interrupted');
        return { success: true };
      },
    };
    const controller = createReviewFindings();
    controller.extension.activate(createReviewFindingsContext());
    const [finding] = await controller.refresh(doc);
    assert.equal((await controller.suggest(doc, finding)).success, failure === 'none');
    const reopened = createReviewFindings();
    const paint: unknown[] = [];
    reopened.extension.activate(createReviewFindingsContext((targets: unknown) => paint.push(targets)));
    const [row] = await reopened.refresh(doc);
    assert.equal(
      row.payload.suggestionStatus,
      failure === 'reserve' ? undefined : failure === 'none' ? 'created' : 'pending',
    );
    assert.equal((await reopened.suggest(doc, row)).success, false);
    assert.equal(replaceCalls, failure === 'reserve' || failure === 'changed-payload' ? 0 : 1);
    if (failure === 'none') assert.deepEqual(paint.at(-1), []);
  }
});

test("completed suggestions do not mark another writer's payload as created", async (t) => {
  for (const surface of ['controller', 'demo']) {
    for (const change of ['text', 'status']) {
      let payload: FindingPayload = { kind: 'risk', question: 'q', quote: 'old', summary: 's', suggestedText: 'new' };
      let updateCalls = 0;
      const doc: FakeDocumentApi = {
        metadata: {
          list: async () => ({ evaluatedRevision: 'r1', items: [{ id: 'f1', anchorStatus: 'resolved' }] }),
          get: async () => ({ payload: structuredClone(payload) }),
          resolve: async () => ({
            target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 3 } }] },
          }),
          update: async (input) => {
            updateCalls++;
            payload = findingPayload(input.payload);
            return { success: true, id: 'f1' };
          },
        },
        ranges: { resolve: async () => ({ preview: { text: 'old', truncated: false } }) },
        replace: async (input) => {
          assert.ok('text' in input, 'the suggestion replaces plain text');
          assert.equal(input.text, 'new');
          if (change === 'text') payload.suggestedText = 'another suggestion';
          else delete payload.suggestionStatus;
          return { success: true };
        },
      };
      if (surface === 'controller') {
        const controller = createReviewFindings();
        controller.extension.activate(createReviewFindingsContext());
        const [finding] = await controller.refresh(doc);
        const result = await controller.suggest(doc, finding);
        assert.equal(result.success, false, change);
        assert.match(result.message, /edit was added/u);
      } else {
        await t.test(`the demo after a ${change} change`, async (attempt) => {
          const demo = await openReviewFindingsDemo(attempt, doc);
          await demo.suggest();
          assert.match(demo.message(), /edit was added.*finding changed/u);
        });
      }
      assert.equal(updateCalls, 1, change);
      const reopened = createReviewFindings();
      reopened.extension.activate(createReviewFindingsContext());
      const [row] = await reopened.refresh(doc);
      assert.equal(row.payload.suggestedText, change === 'text' ? 'another suggestion' : 'new');
      assert.equal(row.payload.suggestionStatus, change === 'text' ? 'pending' : undefined);
    }
  }
});

test('confirmed replacement failures release reservations without overwriting newer findings', async (t) => {
  for (const surface of ['controller', 'demo']) {
    for (const failure of [
      'orphan',
      'receipt',
      'throw',
      'cleanup',
      'newer-status',
      'read-list',
      'read-get',
      'read-resolve',
    ]) {
      await t.test(`${surface}: ${failure}`, async (attempt) => {
        let payload: FindingPayload = { kind: 'risk', question: 'q', quote: 'old', summary: 's', suggestedText: 'new' };
        let revision = 1;
        let replaceCalls = 0;
        let readFailed = false;
        const failRead = (method: string) => {
          if (failure === `read-${method}` && payload.suggestionStatus === 'pending' && !readFailed) {
            readFailed = true;
            throw new Error('preflight read failed');
          }
        };
        const doc: FakeDocumentApi = {
          metadata: {
            list: async () => {
              failRead('list');
              return { evaluatedRevision: String(revision), items: [{ id: 'f1', anchorStatus: 'resolved' }] };
            },
            get: async () => {
              failRead('get');
              return { payload: structuredClone(payload) };
            },
            resolve: async () => {
              failRead('resolve');
              return failure === 'orphan' && payload.suggestionStatus === 'pending'
                ? null
                : { target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 3 } }] } };
            },
            update: async (input, options) => {
              assert.equal(options?.expectedRevision, String(revision));
              if (failure === 'cleanup' && findingPayload(input.payload).suggestionStatus === undefined) {
                return { success: false, failure: { message: 'cleanup rejected' } };
              }
              payload = findingPayload(input.payload);
              revision++;
              return { success: true, id: 'f1' };
            },
          },
          ranges: { resolve: async () => ({ preview: { text: 'old', truncated: false } }) },
          replace: async () => {
            replaceCalls++;
            revision++;
            if (failure === 'throw') throw new Error('connection interrupted');
            payload.summary = 'updated by another writer';
            if (failure === 'newer-status') payload.suggestionStatus = 'created';
            return { success: false, failure: { message: 'revision changed' } };
          },
        };
        let suggest: () => Promise<unknown>;
        let retry: () => Promise<unknown>;
        if (surface === 'controller') {
          const controller = createReviewFindings();
          controller.extension.activate(createReviewFindingsContext());
          const [finding] = await controller.refresh(doc);
          suggest = () => controller.suggest(doc, finding);
          retry = suggest;
        } else {
          const demo = await openReviewFindingsDemo(attempt, doc);
          suggest = demo.suggest;
          retry = async () => {
            if (payload.suggestionStatus === undefined) return demo.suggest();
            assert.equal(demo.suggestButton().disabled, true, 'a reserved suggestion offers no retry');
          };
        }
        await suggest();
        assert.equal(
          payload.suggestionStatus,
          failure === 'receipt' || failure === 'orphan' || failure.startsWith('read-')
            ? undefined
            : failure === 'newer-status'
              ? 'created'
              : 'pending',
          `${surface}: ${failure}`,
        );
        if (failure.startsWith('read-')) assert.equal(replaceCalls, 0, 'a failed preflight never attempts replacement');
        if (failure === 'receipt') assert.equal(payload.summary, 'updated by another writer');
        await retry();
        assert.equal(
          replaceCalls,
          failure === 'orphan' ? 0 : failure === 'receipt' ? 2 : 1,
          `${surface}: ${failure} retry`,
        );
      });
    }
  }
});

function createLongSelectionDocument(text: string) {
  const state: { attaches: number; replaces: number; payload?: FindingPayload } = { attaches: 0, replaces: 0 };
  const preview = () => ({ text: text.slice(0, 2000), truncated: text.length > 2000 });
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => ({
        evaluatedRevision: 'r1',
        items: state.payload ? [{ id: 'long-finding', anchorStatus: 'resolved' }] : [],
      }),
      attach: async (input) => {
        state.attaches++;
        state.payload = structuredClone(findingPayload(input.payload));
        return { success: true, id: 'long-finding' };
      },
      get: async () => (state.payload ? { payload: structuredClone(state.payload) } : null),
      resolve: async () => ({
        target: { kind: 'text', segments: [{ blockId: 'paragraph-1', range: { start: 0, end: text.length } }] },
      }),
      update: async (input) => {
        state.payload = structuredClone(findingPayload(input.payload));
        return { success: true, id: 'long-finding' };
      },
    },
    ranges: {
      resolve: async (input) => {
        assert.equal(input.expectedRevision, 'r1');
        return { preview: preview() };
      },
    },
    replace: async () => {
      state.replaces++;
      return { success: true };
    },
  };
  return { doc, state };
}

function createLongSelectionCapture(text: string) {
  const capture = createReviewFindingsCapture();
  capture.target.segments = [{ blockId: 'paragraph-1', range: { start: 0, end: text.length } }];
  capture.quotedText = text;
  return capture;
}

const TOO_LONG_TO_SAVE =
  'The selection is too long for a suggestion to verify. Select a shorter part of the paragraph.';

test('the review findings controller saves and suggests a 1,500-character selection', async () => {
  const quote = 'x'.repeat(1500);
  const { doc, state } = createLongSelectionDocument(quote);
  const controller = createReviewFindings();
  controller.extension.activate(createReviewFindingsContext());
  const context = controller.bindSelection(createLongSelectionCapture(quote));
  assert.ok(context);
  assert.deepEqual(await controller.save(doc, context, { question: 'q', quote, summary: 's', suggestedText: 'y' }), {
    success: true,
    id: 'long-finding',
  });
  const [finding] = await controller.refresh(doc);
  assert.deepEqual(await controller.suggest(doc, finding), { success: true, id: 'long-finding' });
  assert.equal(state.replaces, 1);
  assert.equal(state.payload?.suggestionStatus, 'created');
});

test('saving refuses a selection whose verification preview would be truncated', async (t) => {
  const quote = 'x'.repeat(2001);
  const { doc, state } = createLongSelectionDocument(quote);
  const controller = createReviewFindings();
  controller.extension.activate(createReviewFindingsContext());
  const context = controller.bindSelection(createLongSelectionCapture(quote));
  assert.ok(context);
  assert.deepEqual(await controller.save(doc, context, { question: 'q', quote, summary: 's', suggestedText: 'y' }), {
    success: false,
    message: TOO_LONG_TO_SAVE,
  });
  assert.equal(state.attaches, 0);

  await t.test('the demo refuses it too', async (attempt) => {
    const demo = await openReviewFindingsDemo(attempt, doc);
    await demo.select(
      { target: { kind: 'text', segments: [{ blockId: 'paragraph-1', range: { start: 0, end: quote.length } }] } },
      quote,
    );
    await demo.saveFinding('question');
    assert.equal(demo.message(), TOO_LONG_TO_SAVE);
    assert.equal(state.attaches, 0);
  });
});

test('saving a finding never copies caller-supplied suggestion status', async () => {
  for (const suggestionStatus of ['pending', 'created']) {
    const controller = createReviewFindings();
    controller.extension.activate(createReviewFindingsContext());
    let saved;
    const doc: FakeDocumentApi = {
      metadata: {
        list: async () => ({ evaluatedRevision: 'r1', items: [] }),
        attach: async ({ payload }) => {
          saved = payload;
          return { success: true, id: 'f1' };
        },
      },
      ranges: { resolve: async () => ({ preview: { text: 'Twelve months', truncated: false } }) },
    };
    const context = controller.bindSelection(createReviewFindingsCapture());
    const payload = { question: 'q', quote: 'Twelve months', summary: 's', suggestedText: 'new', suggestionStatus };
    assert.equal((await controller.save(doc, context, payload)).success, true);
    assert.deepEqual(saved, {
      kind: 'risk',
      question: 'q',
      quote: 'Twelve months',
      summary: 's',
      suggestedText: 'new',
    });
  }
});

test('the findings callback publishes created status after an early mutation refresh', async () => {
  const published: unknown[] = [];
  const controller = createReviewFindings({
    onFindingsChanged: (rows: unknown) => published.push(rows),
  });
  const context = createReviewFindingsContext();
  controller.extension.activate(context);
  let payload: FindingPayload = { kind: 'risk', question: 'q', quote: 'old', summary: 's', suggestedText: 'new' };
  const doc: FakeDocumentApi = {
    metadata: {
      list: async () => ({ evaluatedRevision: 'r1', items: [{ id: 'f1', anchorStatus: 'resolved' }] }),
      get: async () => ({ payload: structuredClone(payload) }),
      resolve: async () => ({ target: { kind: 'text', segments: [{ blockId: 'p1', range: { start: 0, end: 3 } }] } }),
      update: async (input) => {
        payload = findingPayload(input.payload);
        return { success: true, id: 'f1' };
      },
    },
    ranges: { resolve: async () => ({ preview: { text: 'old', truncated: false } }) },
    replace: async () => {
      context.emitMutation();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(at(list(published.at(-1), 'published rows')[0], 'payload', 'suggestionStatus'), 'pending');
      return { success: true };
    },
  };
  const [finding] = await controller.refresh(doc);
  assert.equal((await controller.suggest(doc, finding)).success, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(at(list(published.at(-1), 'published rows')[0], 'payload', 'suggestionStatus'), 'created');
  assert.equal(at(list(published.at(-1), 'published rows')[0], 'suggested'), true);
});

test('saving a demo finding rejects edits made while the metadata preflight is pending', async (t) => {
  for (const recapture of [false, true]) {
    await t.test(recapture ? 'after the reader selects the text again' : 'without a new selection', async (attempt) => {
      let attaches = 0;
      let editDuringPreflight = () => {};
      const doc: FakeDocumentApi = {
        metadata: {
          list: async (input) => {
            if (input?.within) editDuringPreflight();
            return { evaluatedRevision: 'after-edit', items: [] };
          },
          attach: async () => {
            attaches++;
            return { success: false, failure: { message: 'unexpected attach' } };
          },
        },
      };
      const demo = await openReviewFindingsDemo(attempt, doc);
      editDuringPreflight = () => {
        demo.emitMutation();
        if (recapture) demo.reselect();
      };
      await demo.select(
        {
          target: textRange(0, 8),
        },
        'old text',
      );
      await demo.saveFinding('question');
      assert.equal(attaches, 0, `recaptured during preflight: ${recapture}`);
      assert.match(demo.message(), /document changed after this text was selected/u);
    });
  }
});

test('the built-in Editor demos keep focused controls and restart-safe configuration changes', async () => {
  const demo = await readFile(editorDemoUrl, 'utf8');

  assert.match(demo, /customItems:\s*\[\s*\{\s*type: 'button',\s*id: 'addReviewNote',\s*region: 'center'/u);
  assert.match(demo, /onSelect: \(\{ insertText \}\) => insertText\('Review note: '\)/u);
  assert.doesNotMatch(demo, /customButtons:/u);
  assert.match(
    demo,
    /interaction:\s+preset === 'comments' \? \{ comments: \{ level: initialCommentsLevel \} \} : undefined/u,
  );
  assert.match(demo, /getPinnedCommentsOptions\(preset === 'comments' \? initialCommentsLayout : 'inline'\)/u);
  assert.match(demo, /return \{ displayMode: layout \}/u);
  assert.match(demo, /export\(\{ exportType: \['docx'\], triggerDownload: false \}\)/u);
  assert.match(demo, /const currentDocumentMode = instance\.config\.documentMode/u);
  assert.match(demo, /const hadMountedEditor = instanceRef\.current !== null/u);
  assert.match(demo, /setState\(replacedEditor \|\| !hadMountedEditor \? 'error' : 'ready'\)/u);
  assert.match(
    demo,
    /commentsLayout,\s+commentsLevel,\s+contentControlChrome,\s+contextMenuStrategy,\s+documentMode: currentDocumentMode,\s+hyperlinkBehavior,\s+includeTrackedDeletions,\s+replaceControls,\s+toolbarStrategy,/u,
  );
  assert.match(
    demo,
    /setDemoInteractionBlocked\(true\)[\s\S]*Promise\.all\([\s\S]*finally \{\s+if \(mountedRef\.current && loadId === loadIdRef\.current\) setDemoInteractionBlocked\(false\);/u,
  );
  assert.match(demo, /setDemoInteractionBlocked\(true\)[\s\S]*instance\.export/u);
  assert.match(demo, /retryMountRef\.current = retry/u);
  assert.match(demo, /document\.documentElement\.requestFullscreen\(\)/u);
  assert.match(demo, /finally \{\s+setDemoInteractionBlocked\(false\)/u);
  assert.match(demo, /onZoomChange: \(\{ zoom: nextZoom \}\)/u);
  assert.match(demo, /label='Mode'[\s\S]*options=\{documentModes\}/u);
  assert.match(demo, /documentMode === 'viewing'[\s\S]*label='Changes'[\s\S]*options=\{viewingTrackedChangesModes\}/u);
  assert.match(demo, /instance\.setViewingOptions\(\{ trackedChanges: mode \}\)/u);
  assert.match(demo, /className='sd-editor-demo-config-reset'/u);
  assert.doesNotMatch(demo, /sd-editor-demo-mode-(?:header|footer|switcher)/u);
  assert.match(demo, /label='Toolbar'[\s\S]*options=\{toolbarDemoStrategies\}/u);
  assert.match(demo, /label='Layout'[\s\S]*options=\{commentsDemoLayouts\}/u);
  assert.match(demo, /label='Actions'[\s\S]*options=\{commentsDemoLevels\}/u);
  assert.match(demo, /label='Built-in chrome'[\s\S]*value=\{contentControlChrome \? 'show' : 'hide'\}/u);
  assert.match(demo, /label='Menu'[\s\S]*options=\{contextMenuDemoStrategies\}/u);
  assert.match(demo, /label='Activation'[\s\S]*options=\{hyperlinkDemoBehaviors\}/u);
  assert.match(demo, /preset === 'ruler' \? \{ comments: false, ruler: true \} : \{\}/u);
  assert.match(demo, /instanceRef\.current\?\.toggleRuler\(\)/u);
  assert.match(demo, /instanceRef\.current\?\.setMeasurementUnit\(unit\)/u);
  assert.match(demo, /ui\.selection\.observe[\s\S]*setRulerActive\(hasRulerSelection\(snapshot\)\)/u);
  assert.match(demo, /getRulerHint\(rulerActive\)/u);
  assert.match(demo, /label='Ruler'[\s\S]*label='Measurements'/u);
  assert.match(demo, /label='Replace controls'/u);
  assert.match(demo, /label='Tracked deletions'/u);
});

test('the built-in Editor demos pin each toolbar preset to the toolbar mount', async (t) => {
  const pinnedItems = {
    left: ['undo', 'redo'],
    center: ['bold', 'italic', 'underline', 'link'],
    right: ['documentMode', 'zoom', 'overflow'],
  };
  const presets = [
    ['search', { left: ['search'] }],
    ['hyperlinks', { center: ['link'] }],
    ['tracked-review', { left: ['acceptTrackedChangeBySelection', 'rejectTrackedChangeOnSelection'] }],
    ['toolbar', pinnedItems],
  ] as const;
  for (const [preset, groups] of presets) {
    await t.test(preset, async (attempt) => {
      const configs: SuperDocOptions[] = [];
      const Runtime = class extends runtimeStub() {
        constructor(options: SuperDocOptions) {
          super(options);
          configs.push(options);
        }
      };
      const page = await openDemo(attempt, {
        url: editorDemoUrl,
        component: 'EditorDemo',
        props: { preset },
        runtime: () => Runtime,
        fakes: {
          './superdoc-runtime': {
            loadRuntime: async () => Runtime,
            loadUIModule: async () => uiModuleStub(),
          },
        },
      });
      await page.waitFor(() => configs.length > 0, `the ${preset} demo to configure SuperDoc`);
      const ui = record(configs[0].ui, 'ui');
      assert.deepEqual(ui.toolbar, {
        container: page.query('.sd-editor-demo-built-in-toolbar'),
        responsiveToContainer: true,
        groups,
      });
      if (preset === 'search') assert.deepEqual(ui.search, { replaceEnabled: true, includeDeletedText: false });
    });
  }
});

test('the built-in Editor demos remount SuperDoc with each changed search and toolbar choice', async (t) => {
  const openReadyDemo = async (attempt: TestContext, preset: string) => {
    const configs: SuperDocOptions[] = [];
    const Runtime = class extends runtimeStub() {
      constructor(options: SuperDocOptions) {
        super(options);
        configs.push(options);
        assert.ok(options.onReady, 'the demo must wait for onReady');
      }
    };
    const page = await openDemo(attempt, {
      url: editorDemoUrl,
      component: 'EditorDemo',
      props: { preset, title: preset },
      runtime: () => Runtime,
      fakes: {
        './superdoc-runtime': {
          loadRuntime: async () => Runtime,
          loadUIModule: async () => uiModuleStub(),
        },
      },
    });
    const choose = async (option: string) => {
      const mounts = configs.length;
      await page.waitFor(() => !page.button(option).disabled, `the ${option} choice to be ready`);
      await page.settle(() => page.button(option).click());
      await page.waitFor(() => configs.length > mounts, `the ${option} choice to remount SuperDoc`);
      return record(configs.at(-1)?.ui, 'ui');
    };
    return { choose, toolbar: page.query('.sd-editor-demo-built-in-toolbar') };
  };

  await t.test('search', async (attempt) => {
    const { choose } = await openReadyDemo(attempt, 'search');
    assert.deepEqual((await choose('Hide')).search, { replaceEnabled: false, includeDeletedText: false });
    assert.deepEqual((await choose('Include')).search, { replaceEnabled: false, includeDeletedText: true });
  });

  await t.test('toolbar', async (attempt) => {
    const { choose, toolbar } = await openReadyDemo(attempt, 'toolbar');
    assert.deepEqual((await choose('Remove')).toolbar, {
      container: toolbar,
      responsiveToContainer: true,
      excludeItems: ['bold', 'italic'],
    });
    const added = record((await choose('Add')).toolbar, 'toolbar');
    assert.equal(added.container, toolbar);
    assert.deepEqual(
      list(added.customItems, 'customItems').map((item) => record(item, 'custom item').id),
      ['addReviewNote'],
    );
  });
});

test('the Editor demos with a Fit button let fit-width fill a fullscreen canvas', async () => {
  const demos = [
    customCommandDemoUrl,
    customCommentsDemoUrl,
    customContentControlsDemoUrl,
    customSearchDemoUrl,
    customSelectionDemoUrl,
    customTrackChangesDemoUrl,
    surfaceLifecycleDemoUrl,
    themePlaygroundUrl,
  ];
  for (const url of demos) {
    const demo = await readFile(url, 'utf8');
    assert.match(demo, /EditorDemoViewControls/u, url.pathname);
    assert.match(demo, /mode: 'fit-width',\s+value: 80,/u, url.pathname);
    assert.match(demo, /max: 200,\s+min: 10,\s+fitWidth: \{ min: 10, max: 200 \},/u, url.pathname);
    assert.match(
      demo,
      /fitWidth: \{ \.\.\.INITIAL_ZOOM\.fitWidth, padding: EDITOR_DEMO_FIT_WIDTH_PADDING \}/u,
      url.pathname,
    );
    assert.match(demo, /instanceRef\.current\?\.ui\.zoom\.setMode\('fit-width'\)/u, url.pathname);
  }
});

test('the shared Editor demo view controls preserve every interaction contract', async (t) => {
  const { Window } = await import('happy-dom');
  const browserWindow = new Window({ url: 'https://docs.superdoc.dev/' });
  const globalNames = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT'];
  const originalGlobals = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: browserWindow },
    document: { configurable: true, value: browserWindow.document },
    navigator: { configurable: true, value: browserWindow.navigator },
    IS_REACT_ACT_ENVIRONMENT: { configurable: true, value: true },
  });

  const [{ act, createElement }, { createRoot }, { EditorDemoViewControls }] = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import(editorDemoViewControlsUrl.href),
  ]);
  const interactions: unknown[] = [];
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  const render = async (overrides: Record<string, unknown> = {}) => {
    await act(async () =>
      root.render(
        createElement(EditorDemoViewControls, {
          disabled: false,
          fitActive: false,
          isFullscreen: false,
          onFit: () => interactions.push('fit'),
          onFullscreen: () => interactions.push('fullscreen'),
          onZoom: (direction: unknown) => interactions.push(direction),
          zoom: { max: 150, min: 50, mode: 'manual', value: 100 },
          ...overrides,
        }),
      ),
    );
  };
  const button = (label: string) => {
    const match: unknown = container.querySelector(`button[aria-label='${label}']`);
    assert.ok(match instanceof browserWindow.HTMLButtonElement, `Missing ${label} button.`);
    return match;
  };
  const click = (label: string) => act(async () => button(label).click());

  try {
    await render();
    await click('Zoom out');
    await click('Fit document to width');
    await click('Zoom in');
    await click('Enter fullscreen');

    assert.deepEqual(interactions, [-1, 'fit', 1, 'fullscreen']);
    assert.equal(button('Fit document to width').getAttribute('aria-pressed'), 'false');
    assert.equal(button('Fit document to width').textContent, '100%');

    await render({ fitActive: true, isFullscreen: true });
    assert.equal(button('Fit document to width').getAttribute('aria-pressed'), 'true');
    assert.equal(button('Fit document to width').textContent, 'Fit');
    button('Exit fullscreen');

    await render({ zoom: { max: 150, min: 50, fitWidth: { min: 50, max: 150 }, mode: 'manual', value: 1 } });
    assert.equal(button('Zoom out').disabled, true);
    assert.equal(button('Zoom in').disabled, false);

    await render({ zoom: { max: 150, min: 50, fitWidth: { min: 50, max: 150 }, mode: 'manual', value: 150 } });
    assert.equal(button('Zoom out').disabled, false);
    assert.equal(button('Zoom in').disabled, false);
    await click('Zoom in');
    assert.equal(interactions.at(-1), 1);

    await render({ disabled: true });
    assert.ok([...container.querySelectorAll('button')].every((control) => control.disabled));

    await t.test('theme zoom fits through the runtime and buttons move past the fit-width bounds', async (attempt) => {
      const { computeAppliedFitZoom, resolveFitWidthOptions } =
        await import('../../../packages/superdoc/src/composables/use-viewport-fit.ts');
      const calls: number[] = [];
      const modes: string[] = [];
      const zoomConfigs: SuperDocOptions['zoom'][] = [];
      const commentsConfigs: Exclude<SuperDocOptions['ui'], false | undefined>['comments'][] = [];
      const zoomListeners = new Set<ZoomListener>();
      const page = await openDemo(attempt, {
        url: themePlaygroundUrl,
        component: 'ThemePlayground',
        runtime: () =>
          class extends runtimeStub() {
            constructor(options: SuperDocOptions) {
              super(options);
              zoomConfigs.push(options.zoom);
              commentsConfigs.push(options.ui ? options.ui.comments : undefined);
              assert.ok(options.onReady, 'the playground must wait for onReady');
              this.ui.zoom.observe = (listener) => {
                zoomListeners.add(listener);
                return () => zoomListeners.delete(listener);
              };
              this.ui.zoom.set = (value) => calls.push(value);
              this.ui.zoom.setMode = (mode) => modes.push(mode);
            }
          },
      });
      assert.deepEqual(zoomConfigs, [{ initial: 80, mode: 'fit-width', fitWidth: { min: 10, max: 200, padding: 2 } }]);
      assert.deepEqual(commentsConfigs, [{ layout: 'auto', responsive: { breakpoint: 1000 } }]);
      const fit = resolveFitWidthOptions(zoomConfigs[0]?.fitWidth);
      const letterPageWidth = 816;
      const inlineCanvasWidth = 643;
      const fullscreenCanvasWidth = 1423;
      const dockedCommentsWidth = 320;
      assert.equal(computeAppliedFitZoom(inlineCanvasWidth, letterPageWidth, fit), 79);
      assert.equal(computeAppliedFitZoom(fullscreenCanvasWidth, letterPageWidth, fit), 174);
      assert.equal(computeAppliedFitZoom(fullscreenCanvasWidth - dockedCommentsWidth, letterPageWidth, fit), 135);
      await page.waitFor(() => !page.button('Fit document to width').disabled, 'the theme zoom controls to be ready');
      await page.settle(() => page.button('Fit document to width').click());
      assert.deepEqual(modes, ['fit-width']);
      assert.deepEqual(calls, []);
      for (const [value, direction, expected] of [
        [200, 1, 210],
        [10, -1, 1],
        [2, -1, 1],
      ]) {
        await page.settle(() => {
          for (const listener of zoomListeners) {
            listener({ min: 10, max: 200, fitWidth: { min: 10, max: 200 }, mode: 'manual', value });
          }
        });
        await page.settle(() => page.button(direction === 1 ? 'Zoom in' : 'Zoom out').click());
        assert.equal(calls.at(-1), expected);
      }
    });

    await t.test('collaboration zoom buttons update both peers beyond fit bounds', async (attempt) => {
      const serverUrl = process.env.NEXT_PUBLIC_COLLABORATION_DEMO_URL;
      process.env.NEXT_PUBLIC_COLLABORATION_DEMO_URL = 'wss://collaboration.example.test';
      attempt.after(() => {
        if (serverUrl === undefined) delete process.env.NEXT_PUBLIC_COLLABORATION_DEMO_URL;
        else process.env.NEXT_PUBLIC_COLLABORATION_DEMO_URL = serverUrl;
      });
      setGlobals(attempt, { fetch: async () => new Response(new Blob(['docx'])) });
      const peers: number[][] = [];
      const page = await openDemo(attempt, {
        url: new URL('../components/embeds/collaboration-demo.tsx', import.meta.url),
        component: 'CollaborationDemo',
        runtime: () =>
          class extends runtimeStub() {
            zooms: number[] = [];
            activeEditor = {
              pageMetrics: { getSnapshot: () => ({ pages: [{ base: { widthPx: 100 } }] }) },
              authoring: { setSelectionByText: async () => ({ ok: true }) },
            };
            constructor(options: SuperDocOptions) {
              super(options);
              peers.push(this.zooms);
              const ready = options.onCollaborationReady;
              assert.ok(ready, 'the demo must wait for collaboration');
              queueMicrotask(() => ready({ editor: this.activeEditor }));
            }
            setZoom(value: number) {
              this.zooms.push(value);
            }
          },
      });
      await page.waitFor(
        () => peers.length === 2 && !page.button('Fit document to width').disabled,
        'Alex and Sam to open their editors',
      );
      const mounts = [...page.window.document.querySelectorAll('.sd-collaboration-demo-mount')];
      const resize = (width: number) => {
        for (const mount of mounts) Object.defineProperty(mount, 'clientWidth', { configurable: true, value: width });
      };
      const expectZoom = (expected: number) => {
        assert.deepEqual(
          peers.map((zooms) => zooms.at(-1)),
          [expected, expected],
        );
        assert.equal(page.button('Fit document to width').textContent, `${expected}%`);
      };
      resize(200);
      await page.settle(() => page.button('Fit document to width').click());
      expectZoom(120);
      await page.settle(() => page.button('Zoom in').click());
      expectZoom(130);
      resize(1);
      await page.settle(() => page.button('Fit document to width').click());
      expectZoom(20);
      await page.settle(() => page.button('Zoom out').click());
      expectZoom(10);
      await page.settle(() => page.button('Zoom out').click());
      expectZoom(1);
    });
  } finally {
    await act(async () => root.unmount());
    browserWindow.close();
    for (const [name, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

test('the Ruler demo derives its live hint from the current selection', async () => {
  const { getRulerHint, hasRulerSelection } = await import('../lib/built-in-editor-demos.ts');

  assert.equal(hasRulerSelection({}), false);
  assert.equal(getRulerHint(hasRulerSelection({})), 'Click in the document to enable the margin handles.');
  assert.equal(hasRulerSelection({ target: { from: 1, to: 1 } }), true);
  assert.equal(
    getRulerHint(hasRulerSelection({ target: { from: 1, to: 1 } })),
    'Drag either margin handle to reflow the page.',
  );
  assert.equal(hasRulerSelection({ selectionTarget: selectionRange(1, 1) }), true);
});

test('the generated reference model mirrors the canonical operation inventory', async () => {
  const model = await readReferenceModel(documentApiReferenceModelUrl);
  const contractOperationIds = await readContractOperationIds();
  const modelOperationIds = Object.keys(model.operations).sort();
  const operationPaths = Object.values(model.operations).map((operation) => operation.path);

  assert.deepEqual(modelOperationIds, [...contractOperationIds].sort());
  assert.equal(new Set(operationPaths).size, modelOperationIds.length);
});

test('the generated reference navigation does not repeat page-tree entries', async () => {
  const metadata = {
    pages: await readMetaPages(new URL('../content/docs/document-api/reference/meta.json', import.meta.url)),
  };

  assert.equal(new Set(metadata.pages).size, metadata.pages.length);
  assert.ok(metadata.pages.includes('document-index'));
});

test('the reference generator emits raw schemas as same-origin artifacts', async () => {
  const model = await readReferenceModel(documentApiReferenceModelUrl);
  const query = model.operations['query.match'];
  const rawSchemas = await readRecord(
    new URL(`../public/reference/document-api/${query.path}.json`, import.meta.url),
    'raw schema artifact',
  );
  const rawDefinitions = record(rawSchemas.$defs, 'raw schema $defs');

  assert.equal(rawSchemas.operationId, 'query.match');
  assert.equal(rawSchemas.$schema, model.schemaDialect);
  assert.deepEqual(rawSchemas.schemas, query.schemas);
  const references = [...JSON.stringify(rawSchemas).matchAll(/"#\/\$defs\/([^"]+)"/gu)].map((match) => match[1]);
  assert.ok(references.length > 0);
  assert.ok(Object.keys(rawDefinitions).length < Object.keys(model.definitions).length);
  assert.deepEqual(
    references.filter((reference) => !Object.hasOwn(rawDefinitions, reference)),
    [],
  );
});

test('the Content Controls curation covers every operation exactly once', async () => {
  const model = await readReferenceModel(documentApiReferenceModelUrl);
  const curation = await import('../lib/document-api-reference/curation.ts');
  const operationIds = present(
    model.groups.find((group) => group.key === 'contentControls'),
    'contentControls group',
  ).operationIds;
  const curatedIds = present(
    curation.getNamespaceJobs('contentControls', operationIds),
    'contentControls jobs',
  ).flatMap((job) => job.operationIds);

  assert.equal(new Set(curatedIds).size, curatedIds.length);
  assert.deepEqual([...curatedIds].sort(), [...operationIds].sort());
});

test('the proofing starter checks repeated words with segment-local UTF-16 offsets', async () => {
  const { proofing } = await import('../snippets/editor/proofing-provider.ts');
  const segments: ProofingSegment[] = [{ id: 'paragraph', text: '😀 teh teh other', metadata: { surface: 'body' } }];
  const result = await proofing.provider.check({ segments });
  assert.deepEqual(
    result.issues.map(({ start, end, segmentId }) => ({ start, end, segmentId })),
    [
      { start: 3, end: 6, segmentId: 'paragraph' },
      { start: 7, end: 10, segmentId: 'paragraph' },
    ],
  );
  assert.equal((await proofing.provider.check({ segments: [] })).issues.length, 0);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(proofing.provider.check({ segments, signal: controller.signal }), { name: 'AbortError' });
});

test('the proofing starter leaves words with Unicode letters, marks, or numbers intact', async () => {
  const { proofing } = await import('../snippets/editor/proofing-provider.ts');
  const segments: ProofingSegment[] = [
    { id: 'paragraph', text: 'caféteh teh猫 e\u0301teh teh\u0301 ١teh teh١ _teh teh_', metadata: { surface: 'body' } },
  ];
  assert.deepEqual((await proofing.provider.check({ segments })).issues, []);
  const punctuation: ProofingSegment[] = [{ id: 'paragraph', text: '(teh), teh!', metadata: { surface: 'body' } }];
  assert.deepEqual(
    (await proofing.provider.check({ segments: punctuation })).issues.map(({ start, end }) => ({ start, end })),
    [
      { start: 1, end: 4 },
      { start: 7, end: 10 },
    ],
  );
});

test('the generated proofing reference mirrors the exported fields', async () => {
  const generatedProofingConfig = await readConfigReference(generatedProofingConfigUrl);
  const superdocTypes = await readFile(superdocCoreTypesUrl, 'utf8');

  const configBody = superdocTypes.match(/export interface ProofingConfig \{([\s\S]*?)\n\}/u)?.[1] ?? '';
  const providerBody = superdocTypes.match(/export interface ProofingProvider \{([\s\S]*?)\n\}/u)?.[1] ?? '';
  const configFields = [...configBody.matchAll(/^\s{2}(\w+)\??:/gmu)].map((match) => match[1]).sort();
  const documentedFields = generatedProofingConfig.fields.map((field) => field.name).sort();
  assert.deepEqual(documentedFields, configFields);
  assert.equal(new Set(documentedFields).size, documentedFields.length);
  assert.ok(generatedProofingConfig.fields.every((field) => field.type && field.description));

  const providerField = generatedProofingConfig.fields.find((field) => field.name === 'provider');
  const providerTypeName = configBody.match(/^\s{2}provider\??:\s*([^;]+);/mu)?.[1];
  const providerCheck = providerBody.match(/^\s{2}check:\s*([^;]+);/mu)?.[1];
  const providerFields = [...providerBody.matchAll(/^\s{2}(\w+)\??:/gmu)].map((match) => match[1]).sort();
  const documentedProviderFields = [...(providerField?.type ?? '').matchAll(/^\s{2}(\w+)\??:/gmu)]
    .map((match) => match[1])
    .sort();

  assert.ok(providerField);
  assert.equal(providerField.typeName, providerTypeName);
  assert.deepEqual(documentedProviderFields, providerFields);
  assert.ok(providerCheck && providerField.type?.includes(`check: ${providerCheck};`));
});

test('the generated Search reference mirrors every canonical nested field', async () => {
  const [generatedSearchConfig, generatedSearchFloatingConfig, generatedSearchStrings, superdocTypes] =
    await Promise.all([
      readConfigReference(generatedSearchConfigUrl),
      readConfigReference(generatedSearchFloatingConfigUrl),
      readConfigReference(generatedSearchStringsUrl),
      readFile(superdocCoreTypesUrl, 'utf8'),
    ]);

  const sourceFields = (typeName: string) => {
    const body =
      superdocTypes.match(
        new RegExp(`export interface ${typeName}(?: extends [^{]+)? \\{([\\s\\S]*?)\\n\\}`, 'u'),
      )?.[1] ?? '';
    return [...body.matchAll(/^\s{2}(\w+)\??:/gmu)].map((match) => match[1]);
  };
  const generatedFields = (reference: { fields: GeneratedConfigField[] }) =>
    reference.fields.map((field) => field.name);

  assert.deepEqual(generatedFields(generatedSearchConfig), sourceFields('SearchConfig'));
  assert.deepEqual(generatedFields(generatedSearchFloatingConfig), sourceFields('SearchFloatingConfig'));
  assert.deepEqual(generatedFields(generatedSearchStrings), sourceFields('SearchStrings'));
  assert.ok(
    [generatedSearchConfig, generatedSearchFloatingConfig, generatedSearchStrings].every((reference) =>
      reference.fields.every((field) => field.type && field.description && !field.deprecated),
    ),
  );
});

test('the generated Hyperlinks reference mirrors every canonical field', async () => {
  const [generatedHyperlinksConfig, superdocTypes] = await Promise.all([
    readConfigReference(generatedHyperlinksConfigUrl),
    readFile(superdocCoreTypesUrl, 'utf8'),
  ]);
  const configBody = superdocTypes.match(/export interface HyperlinksConfig \{([\s\S]*?)\n\}/u)?.[1] ?? '';
  const sourceFields = [...configBody.matchAll(/^\s{2}(\w+)\??:/gmu)].map((match) => match[1]);
  const generatedFields = generatedHyperlinksConfig.fields.map((field) => field.name);

  assert.deepEqual(generatedFields, sourceFields);
  assert.equal(new Set(generatedFields).size, generatedFields.length);
  assert.ok(generatedHyperlinksConfig.fields.every((field) => field.type && field.description && !field.deprecated));
});

test('the Loading configuration explorer mirrors UIConfig.loading', async () => {
  const [generatedLoadingConfig, superdocTypes] = await Promise.all([
    readConfigReference(generatedLoadingConfigUrl),
    readFile(superdocCoreTypesUrl, 'utf8'),
  ]);
  const { loadingConfigExplorer } = await import('../lib/loading-config-explorer.ts');
  const { configFieldTemplate, renderConfigReferenceMarkdown } = await import('../lib/config-explorer.ts');
  const uiConfigBody = superdocTypes.match(/export interface UIConfig \{([\s\S]*?)\n\}/u)?.[1] ?? '';
  const loadingDeclaration = uiConfigBody.match(/^\s{2}loading\??:\s*([^;]+);/mu);
  const field = loadingConfigExplorer.fields[0];
  const group = loadingConfigExplorer.groups[0];

  assert.ok(loadingDeclaration, 'UIConfig.loading must remain public.');
  assert.deepEqual(
    generatedLoadingConfig.fields.map((candidate) => candidate.name),
    ['loading'],
  );
  assert.equal(field.name, 'loading');
  assert.equal(field.type, loadingDeclaration[1].trim());
  assert.equal(field.default, 'true');
  assert.equal(configFieldTemplate(loadingConfigExplorer, group, field), ['ui: {', '  loading: false', '}'].join('\n'));
  assert.match(renderConfigReferenceMarkdown(loadingConfigExplorer), /\| `loading` \| `boolean` \| `true` \|/u);
});

test('the Hyperlinks configuration explorer renders the canonical activation result', async () => {
  const { hyperlinksConfigExplorer } = await import('../lib/hyperlinks-config-explorer.ts');
  const { configFieldTemplate, renderConfigReferenceMarkdown } = await import('../lib/config-explorer.ts');
  const field = hyperlinksConfigExplorer.fields[0];
  const group = hyperlinksConfigExplorer.groups[0];

  assert.equal(field.name, 'onActivate');
  assert.equal(field.default, 'undefined');
  assert.match(configFieldTemplate(hyperlinksConfigExplorer, group, field), /type: 'suppress'/u);
  assert.match(renderConfigReferenceMarkdown(hyperlinksConfigExplorer), /\| `onActivate` \|/u);
  assert.doesNotMatch(renderConfigReferenceMarkdown(hyperlinksConfigExplorer), /type: 'none'/u);
});

test('the generated Context menu reference mirrors every canonical field', async () => {
  const [generatedContextMenuConfig, superdocTypes] = await Promise.all([
    readConfigReference(generatedContextMenuConfigUrl),
    readFile(superdocCoreTypesUrl, 'utf8'),
  ]);
  const configBody = superdocTypes.match(/export interface ContextMenuConfig \{([\s\S]*?)\n\}/u)?.[1] ?? '';
  const compatibilityFields = new Set(['customItems', 'includeDefaultItems']);
  const sourceFields = [...configBody.matchAll(/^\s{2}(?:readonly\s+)?(\w+)\??:/gmu)]
    .map((match) => match[1])
    .filter((name) => !compatibilityFields.has(name));
  const generatedFields = generatedContextMenuConfig.fields.map((field) => field.name);

  assert.deepEqual(generatedFields, sourceFields);
  assert.equal(new Set(generatedFields).size, generatedFields.length);
  assert.ok(generatedContextMenuConfig.fields.every((field) => field.type && field.description && !field.deprecated));
  assert.match(configBody, /@deprecated replaceWith=`sections`/u);
  assert.match(configBody, /@deprecated replaceWith=`defaultItems`/u);
});

test('the Ruler configuration explorer mirrors the canonical UI and Editor fields', async () => {
  const [{ rulerConfigExplorer }, { renderConfigReferenceMarkdown }, generatedUi, generatedEditor] = await Promise.all([
    import('../lib/ruler-config-explorer.ts'),
    import('../lib/config-explorer.ts'),
    readConfigReference(generatedRulerUiConfigUrl),
    readConfigReference(generatedRulerEditorConfigUrl),
  ]);

  assert.deepEqual(
    generatedUi.fields.map((field) => field.name),
    ['ruler'],
  );
  assert.deepEqual(generatedEditor.fields.map((field) => field.name).sort(), [
    'measurementUnit',
    'onPageMarginsChange',
  ]);
  assert.deepEqual(
    rulerConfigExplorer.fields.map((field) => field.name),
    ['ui.ruler', 'measurementUnit', 'onPageMarginsChange'],
  );
  assert.deepEqual(
    rulerConfigExplorer.groups.map((group) => group.label),
    ['Ruler', 'Measurements', 'Events'],
  );
  const markdown = renderConfigReferenceMarkdown(rulerConfigExplorer);
  assert.match(markdown, /\| `ui\.ruler` \|/u);
  assert.match(markdown, /\| `onPageMarginsChange` \|/u);
  assert.doesNotMatch(markdown, /\| `rulers` \||\| `rulerContainer` \|/u);
});

test('the Context menu configuration explorer renders valid canonical examples', async () => {
  const { contextMenuConfigExplorer } = await import('../lib/context-menu-config-explorer.ts');
  const { configFieldTemplate, renderConfigReferenceMarkdown } = await import('../lib/config-explorer.ts');
  const field = (name: string) =>
    present(
      contextMenuConfigExplorer.fields.find((candidate) => candidate.name === name),
      name,
    );
  const group = (id: string) =>
    present(
      contextMenuConfigExplorer.groups.find((candidate) => candidate.id === id),
      id,
    );
  const markdown = renderConfigReferenceMarkdown(contextMenuConfigExplorer);

  assert.deepEqual(
    contextMenuConfigExplorer.fields.map((candidate) => candidate.name),
    ['openOnSlash', 'sections', 'defaultItems', 'menuProvider'],
  );
  assert.match(configFieldTemplate(contextMenuConfigExplorer, group('items'), field('sections')), /ui: \{/u);
  assert.match(configFieldTemplate(contextMenuConfigExplorer, group('items'), field('sections')), /onSelect:/u);
  assert.match(
    configFieldTemplate(contextMenuConfigExplorer, group('advanced'), field('menuProvider')),
    /item\.disabled/u,
  );
  assert.doesNotMatch(markdown, /customItems|includeDefaultItems/u);
});

test('the Search configuration explorer renders valid nested examples', async () => {
  const { searchConfigExplorer } = await import('../lib/search-config-explorer.ts');
  const { configFieldTemplate, renderConfigReferenceMarkdown } = await import('../lib/config-explorer.ts');
  const names = searchConfigExplorer.fields.map((field) => field.name);
  const field = (name: string) =>
    present(
      searchConfigExplorer.fields.find((candidate) => candidate.name === name),
      name,
    );
  const group = (id: string) =>
    present(
      searchConfigExplorer.groups.find((candidate) => candidate.id === id),
      id,
    );

  assert.equal(names.length, 34);
  assert.equal(new Set(names).size, names.length);
  assert.ok(searchConfigExplorer.fields.every((candidate) => candidate.summary?.length));
  assert.deepEqual(
    searchConfigExplorer.groups.map((candidate) => candidate.id),
    ['behavior', 'position', 'focus', 'text', 'accessibility'],
  );
  assert.equal(field('replaceControls')?.default, 'true');
  assert.equal(field('floating.placement')?.default, "'top-right'");
  assert.equal(field('strings.noResults')?.default, "'No results'");

  const positionExample = configFieldTemplate(searchConfigExplorer, group('position'), field('floating.placement'));
  await assertRecordedExample(positionExample, 'search-floating-placement');
  const textExample = configFieldTemplate(searchConfigExplorer, group('text'), field('strings.noResults'));
  assert.match(textExample, /strings: \{\n\s+noResults: 'No matches'/u);
  assert.doesNotMatch(textExample, /noResultsLabel/u);

  const markdown = renderConfigReferenceMarkdown(searchConfigExplorer);
  assert.match(markdown, /\| `replaceControls` \| `boolean` \| `true` \|/u);
  assert.match(markdown, /\| `floating\.placement` \|/u);
  assert.match(markdown, /\| `strings\.findAriaLabel` \|/u);
  assert.doesNotMatch(markdown, /replaceEnabled|includeDeletedText|noResultsLabel/u);
});

test('the Toolbar configuration explorer covers every canonical option', async () => {
  const generatedToolbarConfig = await readConfigReference(generatedToolbarConfigUrl);
  const { toolbarConfigExplorer } = await import('../lib/toolbar-config-explorer.ts');
  const { configFieldTemplate, renderConfigReferenceMarkdown } = await import('../lib/config-explorer.ts');
  const generatedNames = generatedToolbarConfig.fields.map((field) => field.name);
  const names = toolbarConfigExplorer.fields.map((field) => field.name);
  const field = (name: string) =>
    present(
      toolbarConfigExplorer.fields.find((candidate) => candidate.name === name),
      name,
    );
  const group = (id: string) =>
    present(
      toolbarConfigExplorer.groups.find((candidate) => candidate.id === id),
      id,
    );

  assert.deepEqual(generatedNames, [
    'container',
    'items',
    'excludeItems',
    'icons',
    'strings',
    'overflow',
    'responsiveTo',
    'fontOptions',
    'customItems',
    'includeItems',
  ]);
  assert.deepEqual([...names].sort(), [...generatedNames].sort());
  assert.equal(new Set(names).size, names.length);
  assert.ok(toolbarConfigExplorer.fields.every((candidate) => candidate.summary?.length));
  assert.ok(
    generatedToolbarConfig.fields.every(
      (candidate) => candidate.type && candidate.description && !candidate.deprecated,
    ),
  );
  assert.deepEqual(
    toolbarConfigExplorer.groups.map((candidate) => candidate.id),
    ['controls', 'layout', 'appearance'],
  );
  assert.equal(field('overflow')?.default, "'menu'");
  assert.equal(field('responsiveTo')?.default, "'viewport'");
  assert.match(field('container')?.summary ?? '', /Leave this unset to let React's SuperDocEditor/u);

  const items = field('items');
  const controls = group('controls');
  assert.ok(items && controls);
  await assertRecordedExample(configFieldTemplate(toolbarConfigExplorer, controls, items), 'toolbar-items');

  const markdown = renderConfigReferenceMarkdown(toolbarConfigExplorer);
  assert.match(markdown, /\| `items` \|/u);
  assert.match(markdown, /\| `customItems` \|/u);
  assert.match(markdown, /\| `responsiveTo` \| `"container" \\| "viewport"` \| `'viewport'` \|/u);
  assert.doesNotMatch(
    markdown,
    /\| `(?:groups|texts|hideButtons|responsiveToContainer|fonts|customButtons|showFormattingMarksButton|showTableOfContentsButton)` \|/u,
  );
});

test('the Comments configuration explorer keeps layout and actions in their canonical namespaces', async () => {
  const [
    generatedCommentsConfig,
    generatedCommentsResponsiveConfig,
    generatedCommentInteractionConfig,
    publicTypes,
    page,
  ] = await Promise.all([
    readConfigReference(generatedCommentsConfigUrl),
    readConfigReference(generatedCommentsResponsiveConfigUrl),
    readConfigReference(generatedCommentInteractionConfigUrl),
    readFile(superdocCoreTypesUrl, 'utf8'),
    readFile(new URL('editor/built-in-ui/comments.mdx', contentRoot), 'utf8'),
  ]);
  const types = ts.createSourceFile('index.ts', publicTypes, ts.ScriptTarget.Latest);
  const commentsConfig = types.statements.find(
    (node): node is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(node) && node.name.text === 'CommentsConfig',
  );
  assert.ok(commentsConfig, 'The public CommentsConfig declaration must exist');
  const supportsOnAction = commentsConfig.members.some(
    (member) => ts.isPropertySignature(member) && ts.isIdentifier(member.name) && member.name.text === 'onAction',
  );
  const { commentsConfigExplorer } = await import('../lib/comments-config-explorer.ts');
  const { configFieldTemplate, renderConfigReferenceMarkdown } = await import('../lib/config-explorer.ts');
  const field = (name: string) =>
    present(
      commentsConfigExplorer.fields.find((candidate) => candidate.name === name),
      name,
    );
  const group = (id: string) =>
    present(
      commentsConfigExplorer.groups.find((candidate) => candidate.id === id),
      id,
    );

  assert.deepEqual(
    generatedCommentsConfig.fields.map((candidate) => candidate.name),
    [...(supportsOnAction ? ['onAction'] : []), 'panel', 'highlights', 'layout', 'responsive', 'resolvePlacement'],
  );
  assert.deepEqual(
    generatedCommentsResponsiveConfig.fields.map((candidate) => candidate.name),
    ['target', 'breakpoint'],
  );
  assert.deepEqual(
    generatedCommentInteractionConfig.fields.map((candidate) => candidate.name),
    ['level'],
  );
  assert.deepEqual(
    commentsConfigExplorer.fields.map((candidate) => candidate.name),
    [
      ...(supportsOnAction ? ['ui.comments.onAction'] : []),
      'ui.comments.panel',
      'ui.comments.highlights',
      'ui.comments.layout',
      'ui.comments.resolvePlacement',
      'ui.comments.responsive.target',
      'ui.comments.responsive.breakpoint',
      'interaction.comments.level',
    ],
  );
  assert.ok(commentsConfigExplorer.fields.every((candidate) => candidate.summary?.length));
  assert.deepEqual(commentsConfigExplorer.sources, [
    'CommentsConfig',
    'CommentsResponsiveConfig',
    'CommentInteractionConfig',
  ]);
  assert.equal(field('ui.comments.layout')?.default, "'sidebar'");
  assert.equal(field('ui.comments.panel')?.default, 'true');
  assert.equal(field('ui.comments.highlights')?.default, 'true');
  assert.equal(field('ui.comments.resolvePlacement')?.default, "'header'");
  assert.equal(field('interaction.comments.level')?.default, "'resolve'");

  const level = field('interaction.comments.level');
  const actions = group('actions');
  assert.ok(level && actions);
  await assertRecordedExample(
    configFieldTemplate(commentsConfigExplorer, actions, level),
    'comments-interaction-level',
  );

  const markdown = renderConfigReferenceMarkdown(commentsConfigExplorer);
  assert.equal(
    markdown.includes('| `ui.comments.onAction` |'),
    supportsOnAction,
    'The rendered reference must match the public callback',
  );
  if (supportsOnAction) {
    assert.match(page, /`ui\.comments\.onAction`/u, 'The guide must match the public callback');
    assert.equal(field('ui.comments.onAction')?.group, 'application');
    assert.deepEqual(group('application')?.path, ['ui', 'comments']);
  } else {
    assert.doesNotMatch(page, /\bonAction\b/u, 'The guide must omit an unsupported comment callback');
  }
  assert.match(markdown, /\| `ui\.comments\.layout` \|/u);
  assert.match(markdown, /\| `ui\.comments\.responsive\.breakpoint` \|/u);
  assert.match(markdown, /\| `interaction\.comments\.level` \|/u);
  assert.doesNotMatch(markdown, /\b(?:displayMode|readOnly|allowResolve|compactBreakpointPx)\b/u);
});

test('the Editor configuration reference starts with concise essential fields', async () => {
  const { editorConfigExplorer } = await import('../lib/editor-config-explorer.ts');
  const { configTemplate, renderConfigReferenceMarkdown } = await import('../lib/config-explorer.ts');
  const essentials = editorConfigExplorer.fields
    .filter((field) => field.group === 'essentials')
    .map((field) => field.name);
  const fieldContext = editorConfigExplorer.fields.find((field) => field.name === 'fieldContext');
  const fieldUpdatePolicy = editorConfigExplorer.fields.find((field) => field.name === 'fieldUpdatePolicy');
  assert.equal(fieldContext?.group, 'document');
  assert.match(fieldContext?.type ?? '', /fileName\?: null \| string/u);
  assert.match(fieldContext?.type ?? '', /currentUser\?:/u);
  assert.equal(fieldUpdatePolicy?.group, 'behavior');
  assert.match(fieldUpdatePolicy?.type ?? '', /refreshOnOpen/u);
  const lifecycle = editorConfigExplorer.fields
    .filter((field) => field.group === 'lifecycle')
    .map((field) => field.name);

  assert.deepEqual(essentials, ['selector', 'document', 'documentMode', 'user']);
  assert.ok(['onReady', 'onContentError', 'onException'].every((field) => lifecycle.includes(field)));
  const copiedSetup = configTemplate(editorConfigExplorer);
  assert.match(copiedSetup, /onReady:/u);
  assert.match(copiedSetup, /onContentError:/u);
  assert.match(copiedSetup, /onException:/u);
  assert.ok(editorConfigExplorer.fields.every((field) => field.summary?.length));
  assert.ok(editorConfigExplorer.fields.every((field) => !field.summary?.includes('Painter plan')));
  assert.equal(
    editorConfigExplorer.fields.find((field) => field.name === 'onSidebarToggle')?.type,
    '(isOpened: boolean) => void',
  );
  assert.equal(
    editorConfigExplorer.fields.find((field) => field.name === 'onException')?.type,
    '(params: SuperDocExceptionPayload) => void',
  );
  const onExceptionDescription =
    editorConfigExplorer.fields.find((field) => field.name === 'onException')?.description ?? '';
  assert.match(onExceptionDescription, /can accompany a legacy exception payload/iu);
  assert.match(onExceptionDescription, /filters unsupported internal records/iu);
  assert.match(
    onExceptionDescription,
    /translated package and readiness records[^.]*at most one structured diagnostic for each `\(documentId, generation, internalCode\)` tuple/iu,
  );
  assert.match(
    onExceptionDescription,
    /suppresses a generic boot diagnostic when a more specific package diagnostic/iu,
  );
  assert.doesNotMatch(onExceptionDescription, /one per underlying internal record/iu);
  assert.doesNotMatch(onExceptionDescription, /emitted in addition to, not instead of/iu);
  const interactionType = editorConfigExplorer.fields.find((field) => field.name === 'interaction')?.type ?? '';
  assert.match(interactionType, /comments\?: \{ level\?: CommentInteractionLevel; \}/u);
  assert.doesNotMatch(interactionType, /CommentInteractionConfig|readOnly|allowResolve/u);
  const permissionResolver = editorConfigExplorer.fields.find((field) => field.name === 'permissionResolver');
  assert.equal(permissionResolver?.summary, 'Customize client-side permission decisions.');
  assert.match(permissionResolver?.description ?? '', /^Customize client-side permission decisions\./u);
  assert.doesNotMatch(permissionResolver?.description ?? '', /comment and tracked-change permission decisions/iu);
  const trackChanges = editorConfigExplorer.fields.find((field) => field.name === 'trackChanges');
  assert.equal(trackChanges?.summary, 'Configure replacement review and tracked-change colors.');
  assert.equal(trackChanges?.default, "{ enabled: true, replacementMode: 'grouped' }");
  assert.match(trackChanges?.type ?? '', /replacementMode\?: "grouped" \| "separate"/u);
  const fieldNames = new Set(editorConfigExplorer.fields.map((field) => field.name));
  for (const legacyField of [
    'comments',
    'conversations',
    'editorExtensions',
    'format',
    'html',
    'jsonOverride',
    'markdown',
    'onEditorBeforeCreate',
    'onEditorDestroy',
    'onFontsResolved',
    'onListDefinitionsChange',
    'onTransaction',
    'onUnsupportedContent',
    'rulerContainer',
    'rulers',
    'suppressDefaultDocxStyles',
    'warnOnUnsupportedContent',
  ]) {
    assert.equal(fieldNames.has(legacyField), false, `${legacyField} should not appear in the current Config Explorer`);
  }
  assert.equal(fieldNames.has('experimental'), false);
  const useLayoutEngine = editorConfigExplorer.fields.find((field) => field.name === 'useLayoutEngine');
  assert.equal(useLayoutEngine?.type, 'boolean');
  assert.match(useLayoutEngine?.description ?? '', /omit `layoutEngineOptions`/u);
  assert.match(useLayoutEngine?.description ?? '', /initial non-default zoom/u);
  assert.match(useLayoutEngine?.description ?? '', /does not select a different DOCX renderer/u);
  assert.doesNotMatch(useLayoutEngine?.description ?? '', /Whether DOCX documents use the layout engine/u);
  assert.equal(useLayoutEngine?.deprecated, undefined);
  assert.equal(
    editorConfigExplorer.fields.find((field) => field.name === 'modules')?.type,
    '{\n  trackChanges?: TrackChangesModuleConfig;\n}',
  );
  assert.doesNotMatch(renderConfigReferenceMarkdown(editorConfigExplorer), /Deprecated\./u);
});

test('deprecated HTML and Markdown initializers name complete body replacements', async () => {
  const superdocTypes = await readFile(superdocCoreTypesUrl, 'utf8');
  assert.ok(
    superdocTypes.includes(
      "@deprecated replaceWith=`doc.replace({ target: { kind: 'story', storyType: 'body' }, type: 'html', value }) after onReady` removeIn=v3.0",
    ),
  );
  assert.ok(
    superdocTypes.includes(
      "@deprecated replaceWith=`doc.replace({ target: { kind: 'story', storyType: 'body' }, type: 'markdown', value }) after onReady` removeIn=v3.0",
    ),
  );
});

test('the lifecycle journey maps the application states to public Editor signals', async () => {
  const { lifecycleFailure, lifecycleStages, renderLifecycleJourneyMarkdown } =
    await import('../lib/lifecycle-journey.ts');

  assert.deepEqual(
    lifecycleStages.map((stage) => stage.id),
    ['mount', 'ready', 'edit', 'export', 'unmount'],
  );
  assert.deepEqual(
    lifecycleStages.map((stage) => stage.signal),
    ['new SuperDoc()', 'onReady', 'onEditorUpdate', 'export()', 'destroy()'],
  );
  assert.match(lifecycleFailure.signal, /onContentError.*onException/u);

  const exportStage = present(
    lifecycleStages.find((stage) => stage.id === 'export'),
    'export stage',
  );
  assert.equal(exportStage.appStatus, 'Unsaved changes');
  assert.equal(exportStage.appTone, 'dirty');
  assert.equal(exportStage.appView, 'exported');

  const markdown = renderLifecycleJourneyMarkdown();
  assert.match(markdown, /Changes remain unsaved in your application until your backend stores them/u);
  assert.match(markdown, /Show a retry path instead of an empty mount point/u);
});

test('the document storage example preserves unsaved state and reports failures', async () => {
  const [storage, reactStorage] = await Promise.all(
    [documentStorageExampleUrl, reactDocumentStorageExampleUrl].map((url) => readFile(url, 'utf8')),
  );

  assert.match(storage, /const version = superdoc\.ui\.document\.getVersion\(\)/u);
  assert.match(storage, /if \(version\) superdoc\.ui\.document\.markClean\(version\)/u);
  assert.match(storage, /Could not open the document\. Reload to try again\./u);
  assert.match(storage, /Save failed\. Try again\./u);
  assert.match(reactStorage, /if \(savingRef\.current\) return;/u);
  assert.match(reactStorage, /savingRef\.current = true;[\s\S]*finally \{\s+savingRef\.current = false;/u);
  assert.match(reactStorage, /const version = superdoc\.ui\.document\.getVersion\(\)/u);
  assert.match(reactStorage, /if \(version\) superdoc\.ui\.document\.markClean\(version\)/u);
  assert.match(storage, /stopObservingDocument\?\.\(\);\s+stopObservingDocument = ready\.ui\.document\.observe/u);
  assert.match(
    reactStorage,
    /stopObservingRef\.current\?\.\(\);\s+stopObservingRef\.current = superdoc\.ui\.document\.observe/u,
  );
  assert.match(reactStorage, /setSaveStatus\('Save failed\. Try again\.'\)/u);
  assert.match(reactStorage, /<output aria-live='polite'>/u);
  assert.match(reactStorage, /onContentError/u);
  assert.match(reactStorage, /onException/u);
});

test('Quickstart examples report both document failure paths', async () => {
  const [vanilla, react] = await Promise.all(
    [vanillaQuickstartExampleUrl, reactQuickstartExampleUrl].map((url) => readFile(url, 'utf8')),
  );

  for (const example of [vanilla, react]) {
    assert.match(example, /onContentError/u);
    assert.match(example, /onException/u);
  }
});

test('mutation and headless examples keep their safety guards', async () => {
  const [reviewHighlights, commentThread, pythonSdk, cli] = await Promise.all(
    [reviewHighlightsExampleUrl, commentThreadExampleUrl, pythonSdkExampleUrl, cliExampleUrl].map((url) =>
      readFile(url, 'utf8'),
    ),
  );

  assert.match(reviewHighlights, /expectedRevision: overlapping\.evaluatedRevision/u);
  assert.match(reviewHighlights, /expectedRevision: current\.evaluatedRevision/u);
  assert.match(commentThread, /expectedRevision: match\.evaluatedRevision/u);
  assert.match(commentThread, /expectedRevision: afterCreate\.evaluatedRevision/u);
  assert.match(commentThread, /expectedRevision: afterReply\.evaluatedRevision/u);
  assert.match(pythonSdk, /try:[\s\S]*finally:\s+document\.close\(\{"discard": True\}\)/u);
  assert.match(cli, /trap 'superdoc close --discard [^']+' EXIT/u);
});

test('every meta.json page entry resolves to real content', async () => {
  const unresolved: string[] = [];

  async function checkMeta(directory: URL): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });

    if (entries.some((entry) => entry.name === 'meta.json')) {
      const metaUrl = new URL('meta.json', directory);
      const meta = await readRecord(metaUrl, metaUrl.pathname);

      for (const page of list(meta.pages ?? [], `${metaUrl.pathname} pages`)) {
        if (typeof page !== 'string' || page.startsWith('...') || page.startsWith('---')) continue;

        const link = page.match(/^\[[^\]]+\]\((\/[^)]*)\)$/u);
        if (link) {
          const route = link[1].replace(/^\/|\/$/gu, '');
          const targets = [`${route}.mdx`, `${route}/index.mdx`];
          const found = await Promise.all(targets.map((path) => pathExists(new URL(path, contentRoot))));
          if (!found.some(Boolean)) unresolved.push(`${metaUrl.pathname}: "${page}"`);
          continue;
        }

        const candidates = [`${page}.mdx`, `${page}/meta.json`, `${page}/index.mdx`];
        const resolved = await Promise.all(candidates.map((path) => pathExists(new URL(path, directory))));
        if (!resolved.some(Boolean)) unresolved.push(`${metaUrl.pathname}: "${page}"`);
      }
    }

    for (const entry of entries) {
      if (entry.isDirectory()) await checkMeta(new URL(`${entry.name}/`, directory));
    }
  }

  await checkMeta(contentRoot);
  assert.deepEqual(unresolved, []);
});

test('a draft page is served by the local dev server and left out of the deployed site and its sidebar', async () => {
  const { withoutDraftPages } = await import('../lib/draft-pages.ts');
  type DraftAware = { pageData: PageData & { draft?: boolean }; metaData: MetaData };
  const files: VirtualFile<DraftAware>[] = [
    { type: 'page', path: 'published.mdx', data: { title: 'Published' } },
    { type: 'page', path: 'unfinished.mdx', data: { title: 'Unfinished', draft: true } },
    { type: 'meta', path: 'meta.json', data: { pages: ['published', 'unfinished'] } },
  ];
  const site = (includeDrafts: boolean) => {
    const built = loader({ baseUrl: '/', source: withoutDraftPages({ files }, includeDrafts) });
    return {
      pages: built.getPages().map((page) => page.url),
      sidebar: built.pageTree.children.map((node) => node.name),
    };
  };

  assert.deepEqual(site(true), { pages: ['/published', '/unfinished'], sidebar: ['Published', 'Unfinished'] });
  assert.deepEqual(site(false), { pages: ['/published'], sidebar: ['Published'] });
});

test('every sidebar section ends with the Resources group without repeating its own pages, and the section picker always lists Resources', async () => {
  const layout = await readFile(layoutUrl, 'utf8');
  assert.doesNotMatch(layout, /links:/u);

  const resources = JSON.parse(await readFile(new URL('resources/meta.json', contentRoot), 'utf8'));
  assert.equal(resources.root, true);
  assert.deepEqual(resources.pages, [
    'how-superdoc-works',
    'word-compatibility',
    'package-compatibility',
    'security',
    'accessibility',
    '[Migrate from v1](/editor/migrate-from-v1/overview)',
    'license',
    '[Performance](/editor/performance-and-large-documents)',
    '[Secure integration](/editor/secure-integration)',
    '[Telemetry](/editor/telemetry)',
    '[Editor license](/editor/license)',
  ]);

  const { resourcesGroupId, resourcesGroupLinks, sectionTabs, withResourcesGroup } =
    await import('../lib/sidebar-tree.ts');
  const page = (url: string): PageTree.Item => ({ type: 'page', name: url, url });
  const folder = (name: string, children: PageTree.Node[]): PageTree.Folder => ({
    type: 'folder',
    root: true,
    name,
    children,
  });
  const tree: PageTree.Root = {
    name: 'SuperDoc',
    children: [
      folder('Editor', [page('/editor/quickstart')]),
      folder('Migrate from v1', [page('/editor/migrate-from-v1/overview')]),
      folder('Resources', [
        page('/resources/security'),
        page('/editor/migrate-from-v1/overview'),
        page('/editor/telemetry'),
      ]),
    ],
  };

  const shown = withResourcesGroup(tree);
  const lastChild = (name: string) => {
    const section = shown.children.find((node) => node.name === name);
    assert.ok(section?.type === 'folder');
    return section.children.at(-1);
  };
  assert.equal(lastChild('Editor')?.$id, resourcesGroupId);
  assert.equal(lastChild('Migrate from v1')?.$id, resourcesGroupId);
  assert.notEqual(lastChild('Resources')?.$id, resourcesGroupId);

  const groupUrls = (name: string) => {
    const section = shown.children.find((node) => node.name === name);
    assert.ok(section?.type === 'folder');
    return resourcesGroupLinks(shown, section).map((node) => node.url);
  };
  assert.deepEqual(groupUrls('Editor'), [
    '/resources/security',
    '/editor/migrate-from-v1/overview',
    '/editor/telemetry',
  ]);
  assert.deepEqual(groupUrls('Migrate from v1'), ['/resources/security', '/editor/telemetry']);

  const tabs = sectionTabs(tree);
  assert.deepEqual(
    tabs.filter((tab) => !tab.unlisted).map((tab) => tab.title),
    ['Editor', 'Resources'],
  );
  assert.ok(tabs[0]?.urls?.has('/editor/quickstart'));
  const tabFor = (url: string) => tabs.findLast((tab) => tab.urls?.has(url))?.title;
  assert.equal(tabFor('/resources/security'), 'Resources');
  assert.equal(tabFor('/editor/telemetry'), 'Resources');
  assert.equal(tabFor('/editor/migrate-from-v1/overview'), 'Migrate from v1');
});

test('the agent example leaves tracked mode to the SDK policy', async () => {
  const example = await readFile(new URL('../snippets/agents/agent-loop.mts', import.meta.url), 'utf8');
  assert.match(example, /enforceChangeMode: 'tracked'/u);
  assert.doesNotMatch(example, /changeMode !==|getActionDispositions/u);
});

test('MDX components and demo presets use the supported authoring vocabulary', async () => {
  const unsupported = [];

  for (const file of await collectAuthoredMdxFiles()) {
    const markdown = await readFile(file, 'utf8');
    const prose = markdown.replace(/```[\s\S]*?```/g, '');
    const components = [...prose.matchAll(/<([A-Z][A-Za-z0-9]*)\b/g)].map((match) => match[1]);

    for (const component of new Set(components)) {
      if (!registeredComponents.has(component)) unsupported.push(`${file.pathname}: <${component}>`);
    }

    for (const match of prose.matchAll(/<EditorDemo\b[^>]*\bpreset=['"]([^'"]+)['"]/g)) {
      if (!editorDemoPresets.has(match[1])) unsupported.push(`${file.pathname}: EditorDemo preset ${match[1]}`);
    }
  }

  assert.deepEqual(unsupported, []);
});

test('the Content controls feature maps control shapes to focused workflows', async () => {
  const page = await readFile(new URL('../content/docs/editor/content-controls/index.mdx', import.meta.url), 'utf8');
  const meta = await readRecord(
    new URL('../content/docs/editor/content-controls/meta.json', import.meta.url),
    'content-controls meta.json',
  );
  assert.equal(meta.title, 'Templates and fields');
  assert.match(page, /^title: Templates and fields$/m);
  const { contentControlPatterns, renderContentControlPatternsMarkdown } =
    await import('../lib/content-control-patterns.ts');
  const markdown = renderContentControlPatternsMarkdown();

  assert.deepEqual(
    contentControlPatterns.map(({ id }) => id),
    ['inline', 'block', 'repeating'],
  );
  assert.match(page, /<ContentControlPatterns \/>/u);
  assert.match(page, /\/editor\/content-controls\/add-fields-to-a-docx-template/u);
  assert.match(page, /\/editor\/content-controls\/fill-a-docx-template/u);
  assert.match(page, /\/editor\/content-controls\/replace-clauses-from-your-application/u);
  assert.match(page, /\/editor\/content-controls\/lock-template-fields/u);
  assert.match(page, /\/editor\/custom-ui\/content-controls/u);
  assert.match(markdown, /Block-level/u);
  assert.match(markdown, /Repeating section/u);
  assert.doesNotMatch(markdown, /<ContentControlPatterns/u);
});

test('the Content controls template guides stay focused and agent-readable', async () => {
  const meta = {
    pages: await readMetaPages(new URL('../content/docs/editor/content-controls/meta.json', import.meta.url)),
  };
  assert.ok(meta.pages.indexOf('fill-a-docx-template') < meta.pages.indexOf('add-fields-to-a-docx-template'));
  const lockSnippet = await readFile(new URL('../snippets/editor/set-template-field-lock.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(lockSnippet, /from ['"]@superdoc\/document-api['"]/u);
  const authoring = await readFile(
    new URL('../content/docs/editor/content-controls/add-fields-to-a-docx-template.mdx', import.meta.url),
    'utf8',
  );
  const fill = await readFile(
    new URL('../content/docs/editor/content-controls/fill-a-docx-template.mdx', import.meta.url),
    'utf8',
  );
  const clauses = await readFile(
    new URL('../content/docs/editor/content-controls/replace-clauses-from-your-application.mdx', import.meta.url),
    'utf8',
  );
  const locks = await readFile(
    new URL('../content/docs/editor/content-controls/lock-template-fields.mdx', import.meta.url),
    'utf8',
  );
  const { renderClauseLibraryMarkdown } = await import('../lib/clause-library.ts');
  const { contentControlLockModes, getContentControlLockMode, renderContentControlLocksMarkdown } =
    await import('../lib/content-control-locks.ts');
  const { renderContentControlAuthoringMarkdown } = await import('../lib/content-control-authoring.ts');
  const { renderTemplatePopulationMarkdown, templatePopulationFields } = await import('../lib/template-population.ts');
  const authoringMarkdown = renderContentControlAuthoringMarkdown();
  const populationMarkdown = renderTemplatePopulationMarkdown();
  const clauseMarkdown = renderClauseLibraryMarkdown();
  const lockMarkdown = renderContentControlLocksMarkdown();

  assert.match(authoring, /<ContentControlAuthoringDemo \/>/u);
  assert.match(authoring, /snippets\/editor\/add-template-fields\.ts/u);
  assert.match(authoring, /examples\/content-controls/u);
  assert.match(fill, /<TemplatePopulationDemo \/>/u);
  assert.match(fill, /examples\/content-controls\/src\/field-schema\.ts/u);
  assert.match(fill, /examples\/content-controls\/src\/template-fields\.ts/u);
  assert.doesNotMatch(fill, /examples\/template-population/u);
  assert.match(clauses, /<ClauseLibraryDemo \/>/u);
  assert.match(clauses, /snippets\/editor\/replace-clause\.ts/u);
  assert.match(locks, /<ContentControlLocksDemo \/>/u);
  assert.match(locks, /snippets\/editor\/set-template-field-lock\.ts/u);
  assert.match(authoringMarkdown, /`client\.legalName`/u);
  assert.match(authoringMarkdown, /inline text field/u);
  assert.match(populationMarkdown, /`client\.legalName`/u);
  assert.match(
    populationMarkdown,
    new RegExp(`${templatePopulationFields.clientLegalName.occurrences} document occurrences`),
  );
  assert.match(clauseMarkdown, /`agreement\.confidentiality`/u);
  assert.deepEqual(
    contentControlLockModes.map(({ lockMode }) => lockMode),
    ['unlocked', 'sdtLocked', 'contentLocked', 'sdtContentLocked'],
  );
  assert.equal(getContentControlLockMode({ cannotDelete: true, cannotEdit: false }), 'sdtLocked');
  assert.equal(getContentControlLockMode({ cannotDelete: false, cannotEdit: true }), 'contentLocked');
  assert.match(lockMarkdown, /Content control cannot be deleted/u);
  assert.match(lockMarkdown, /Contents cannot be edited/u);
  assert.doesNotMatch(authoringMarkdown, /<ContentControlAuthoringDemo/u);
  assert.doesNotMatch(populationMarkdown, /<TemplatePopulationDemo/u);
  assert.doesNotMatch(clauseMarkdown, /<ClauseLibraryDemo/u);
  assert.doesNotMatch(lockMarkdown, /<ContentControlLocksDemo/u);
});

test('the content-control authoring demo uses real Document API mutations', async () => {
  const demo = await readFile(contentControlAuthoringDemoUrl, 'utf8');
  const { getReadyAuthoringTarget } = await import('../lib/content-control-authoring.ts');
  const selectionTarget: SelectionTarget = {
    kind: 'selection',
    start: { kind: 'text', blockId: 'client-name', offset: 0 },
    end: { kind: 'text', blockId: 'client-name', offset: 19 },
  };
  const slice = (status: SliceStatus, empty: boolean): SelectionSlice => ({
    status,
    empty,
    target: null,
    selectionTarget,
    activeMarks: [],
    activeCommentIds: [],
    activeChangeIds: [],
    quotedText: '',
  });

  assert.match(demo, /create\.contentControl/u);
  assert.match(demo, /kind: 'inline'/u);
  assert.match(demo, /kind: 'block'/u);
  assert.match(demo, /service-agreement-draft\.docx/u);
  assert.match(demo, /const canExport = hasClientField && hasClauseField;/u);
  assert.match(demo, /disabled=\{disabled \|\| !canExport\} onClick=\{\(\) => void exportDocument\(\)\}/u);
  assert.match(demo, /createdTags\.has\('client\.legalName'\) \|\|\s+controls\.some/u);
  assert.match(demo, /createdTags\.has\('agreement\.confidentiality'\) \|\|\s+controls\.some/u);
  for (const [handler, nextHandler, tag] of [
    ['addInlineField', 'addBlockField', 'client.legalName'],
    ['addBlockField', 'changeZoom', 'agreement.confidentiality'],
  ]) {
    const body = demo.slice(demo.indexOf(`async function ${handler}()`), demo.indexOf(`function ${nextHandler}(`));
    const receipt = body.indexOf('if (!receipt.success)');
    const lock = body.indexOf(`setCreatedTags((current) => new Set(current).add('${tag}'))`);
    const refresh = body.indexOf('await refreshControls()');

    assert.ok(receipt >= 0 && receipt < lock && lock < refresh, `${handler} must lock its tag before refresh`);
    assert.match(body, /field added, but the detected-fields list could not be refreshed\./u);
  }
  assert.match(
    demo,
    /selection\.observe\(\(snapshot\) => \{\s*latestSelectionRef\.current = snapshot;\s*\}\)/u,
    'the observer must replace the cached selection even when the snapshot is stale or targetless',
  );
  assert.equal(getReadyAuthoringTarget(slice('pending', false), false), null);
  assert.equal(getReadyAuthoringTarget(slice('stale', false), false), null);
  assert.equal(getReadyAuthoringTarget(slice('ready', false), false), selectionTarget);
  assert.equal(getReadyAuthoringTarget(slice('ready', true), true), selectionTarget);
  assert.equal(getReadyAuthoringTarget(slice('ready', false), true), null);
  assert.deepEqual(
    await readFile(contentControlAuthoringFixtureUrl),
    await readFile(contentControlAuthoringExampleFixtureUrl),
  );
});

test('the content-control lock demo uses real Document API mutations', async () => {
  const demo = await readFile(contentControlLocksDemoUrl, 'utf8');

  assert.match(demo, /contentControls\.setLockMode/u);
  assert.match(demo, /contentControls\.text\.setValue/u);
  assert.match(demo, /contentControls\.delete/u);
  assert.match(demo, /fieldTag = 'client\.address'/u);
  assert.match(demo, /service-agreement-template\.docx/u);
});

test('the template population demo flushes document updates before export', async () => {
  const demo = await readFile(templatePopulationDemoUrl, 'utf8');
  const exportBody = demo.match(/async function exportDocument\(\) \{([\s\S]*?)\n  \}/u)?.[1] ?? '';

  const flush = exportBody.indexOf('flushTextUpdate()');
  const wait = exportBody.indexOf('await updateQueueRef.current.wait()');
  const failureGate = exportBody.indexOf('updateQueueRef.current.hasFailures()');
  const download = exportBody.indexOf('await instance.export');

  assert.ok(flush >= 0 && flush < wait && wait < failureGate && failureGate < download);
  assert.match(demo, /inputTimerRef\.current = window\.setTimeout\(flushTextUpdate, 250\)/u);
  assert.match(demo, /await queueUpdate\('autoRenew', \(context\) => updateAutoRenew\(context, checked\)\)/u);
  assert.match(demo, /updateQueueRef\.current\.activate\(doc\)/u);
  assert.match(demo, /function resetDocument\(\) \{\s+updateQueueRef\.current\.invalidate\(\)/u);
  assert.match(demo, /if \(!isCurrent\(\)\) return false;/u);
  assert.match(demo, /inputTimerRef\.current = null;\s+pendingTextRef\.current = null;\s+destroyEditor\(\)/u);
});

test('the template population update queue drops reset-era work and retains failures until retry', async () => {
  const { createTemplatePopulationUpdateQueue } = await import('../lib/template-population.ts');
  const updates = createTemplatePopulationUpdateQueue();
  const originalDocument = { id: 'original' };
  const replacementDocument = { id: 'replacement' };
  let releaseFirstUpdate: (value?: unknown) => void = () => {};
  const firstUpdateBlocked = new Promise((resolve) => {
    releaseFirstUpdate = resolve;
  });
  let firstUpdateStarted: (value?: unknown) => void = () => {};
  const firstUpdateDidStart = new Promise((resolve) => {
    firstUpdateStarted = resolve;
  });
  const mutatedDocuments: unknown[] = [];

  updates.activate(originalDocument);
  const firstUpdate = updates.enqueue('clientLegalName', async ({ document, isCurrent }) => {
    firstUpdateStarted();
    await firstUpdateBlocked;
    if (!isCurrent()) return false;
    mutatedDocuments.push(document);
    return true;
  });
  const staleCheckboxUpdate = updates.enqueue('autoRenew', async ({ document }) => {
    mutatedDocuments.push(document);
    return true;
  });

  await firstUpdateDidStart;
  updates.invalidate();
  updates.activate(replacementDocument);
  releaseFirstUpdate();
  await Promise.all([firstUpdate, staleCheckboxUpdate]);

  assert.deepEqual<unknown[]>(mutatedDocuments, [], 'queued work from the old document must not run after reset');

  await updates.enqueue('autoRenew', async () => {
    throw new Error('selection failed');
  });
  await updates.wait();
  assert.equal(updates.hasFailures(), true, 'a rejected document update must keep export blocked');

  await updates.enqueue('autoRenew', async ({ document }) => {
    mutatedDocuments.push(document);
    return true;
  });
  assert.equal(updates.hasFailures(), false, 'a successful retry must clear the failed field');
  assert.deepEqual(mutatedDocuments, [replacementDocument]);
});

test('the built-in UI map follows its section navigation', async () => {
  const pages = await readMetaPages(builtInUiMetaUrl);
  const referenceStart = pages.indexOf('---Reference---');
  const { builtInUiSurfaces } = await import('../lib/built-in-ui-map.ts');
  const guideSlugs = builtInUiSurfaces.map((surface) => surface.slug);

  assert.deepEqual(guideSlugs, pages.slice(1, referenceStart === -1 ? undefined : referenceStart));
  assert.deepEqual(
    builtInUiSurfaces.map((surface) => surface.href),
    guideSlugs.map((slug) => `/editor/built-in-ui/${slug}`),
  );
});

test('the built-in UI map keeps its vertical tab semantics at responsive widths', async () => {
  const source = await readFile(builtInUiMapUrl, 'utf8');
  const css = await readFile(docsComponentsCssUrl, 'utf8');
  const tabRules = [...css.matchAll(/\.sd-builtin-map-tabs\s*\{([^}]*)\}/g)];

  assert.match(source, /orientation='vertical'/);
  assert.ok(tabRules.length > 0, 'the built-in UI map must define its tab layout');
  assert.match(tabRules[0][1], /display:\s*flex/);
  assert.match(tabRules[0][1], /flex-direction:\s*column/);
  for (const rule of tabRules.slice(1)) {
    assert.doesNotMatch(rule[1], /display:\s*grid|grid-template-columns/);
  }
});

test('the font resolution explorer keeps render providers separate from DOCX export names', async () => {
  const page = await readFile(fontsPageUrl, 'utf8');
  const { fontResolutionScenarios } = await import('../lib/font-resolution-explorer.ts');
  const byId = Object.fromEntries(fontResolutionScenarios.map((scenario) => [scenario.id, scenario]));

  assert.equal(byId.system.logicalFamily, 'Aptos');
  assert.equal(byId.system.physicalFamily, 'Aptos');
  assert.equal(at(byId.system.diagnostic, 'systemAvailability'), 'available');
  assert.equal(byId.hosted.diagnostic.reason, 'registered_face');
  assert.equal(byId.unavailable.physicalFamily, 'Aptos');
  assert.equal(at(byId.unavailable.diagnostic, 'systemAvailability'), 'unavailable');
  assert.equal(byId.unavailable.diagnostic.missing, true);
  assert.ok(fontResolutionScenarios.every((scenario) => scenario.exportFamily === scenario.logicalFamily));

  assert.match(page, /SuperDoc does not fetch a replacement/u);
  assert.match(page, /Host a proprietary font/u);
  assert.match(page, /The `Config\['fonts'\]` type/u);
  assert.match(page, /fonts\.onReport\(\)/u);
  assert.match(page, /\| `face`/u);
  assert.match(page, /bullet markers are set in `Symbol`/u);
  assert.match(page, /stopFontReport = observeDocumentFonts\(superdoc\)/u);
  assert.match(page, /Save this helper as `src\/font-report\.ts`/u);
  assert.equal((page.match(/import \{ observeDocumentFonts \} from '\.\/font-report';/gu) ?? []).length, 2);
  assert.equal((page.match(/additions to the file you already have/gu) ?? []).length, 2);
  assert.match(page, /import \{ useEffect \} from 'react';/u);
  assert.doesNotMatch(page, /const superdoc = new SuperDoc\(\{[\s\S]*?stopFontReport/u);
  assert.match(page, /stopFontReport\.current = observeDocumentFonts\(instance\)/u);
  assert.match(page, /stopFontReport\?\.\(\)/u);

  const [application, mapping, reactApplication, reactMapping] = await Promise.all(
    ['fonts-application.ts', 'fonts-mapping.ts', 'react-fonts-application-app.tsx', 'react-fonts-mapping-app.tsx'].map(
      (name) => readFile(new URL(`../snippets/editor/${name}`, import.meta.url), 'utf8'),
    ),
  );
  const consumed = application.match(/fonts:\s*(\w+)/u)?.[1];
  assert.ok(consumed, 'the hosted-font example must pass a named fonts config');
  assert.match(application, new RegExp(`const ${consumed}\\b`, 'u'));
  assert.match(mapping, new RegExp(`const ${consumed}\\b`, 'u'));
  assert.match(reactApplication, new RegExp(`const ${consumed}\\b`, 'u'));
  assert.match(reactApplication, new RegExp(`fonts=\\{${consumed}\\}`, 'u'));
  assert.match(page, /<FrameworkExample filename='src\/App\.tsx' framework='React'>/u);
  assert.match(reactApplication, /export default function App\(\)/u);
  assert.match(reactMapping, /export default function App\(\)/u);
  assert.match(reactMapping, /map: \{/u);
  for (const source of [reactApplication, reactMapping]) {
    assert.match(source, /if \(exportingRef\.current\) return;/u);
    assert.match(source, /disabled=\{!ready \|\| exporting\}/u);
  }
  for (const file of new Set([...mapping.matchAll(/\/fonts\/([\w.-]+)/gu)].map(([, name]) => name))) {
    assert.match(page, new RegExp(file.replace('.', '\\.'), 'u'));
  }
  const tabGroups = page.match(/<FrameworkExampleTabs>[\s\S]*?<\/FrameworkExampleTabs>/gu) ?? [];
  assert.ok(tabGroups.length >= 2);
  for (const group of tabGroups) {
    assert.match(group, /framework='Vanilla'/u);
    assert.match(group, /framework='React'/u);
  }
  const untabbed = (page.match(/snippets\/editor\/fonts-[\w-]+\.ts/gu) ?? []).filter(
    (include) => !tabGroups.some((group) => group.includes(include)),
  );
  assert.deepEqual(untabbed, ['snippets/editor/fonts-diagnostics.ts']);
  for (const source of [application, mapping, reactApplication, reactMapping]) {
    assert.match(source, /export(?:Button|Document|Type)/u);
  }
  assert.match(page, new RegExp(`\`${consumed}\``, 'u'));
  assert.match(page, /systemAvailability: 'unknown'/u);
  assert.match(page, /Both halves are needed/u);
  assert.match(page, /`category_fallback` loads successfully and still reports `missing: true`/u);
  assert.match(page, /Change only the `documentFonts` value in the file you already have/u);
  assert.match(page, /including the `observeDocumentFonts` wiring from the previous section/u);
  assert.match(page, /npm install @superdoc\/fonts/u);
  assert.match(page, /fonts: superdocFonts/u);
  assert.match(page, /createSuperDocFonts\(\{ include: \['Calibri', 'Cambria'\] \}\)/u);
  assert.match(page, /keep the package's `assets` directory beside `dist`/u);
  assert.match(page, /SuperDocFonts\.superdocFonts/u);
  assert.match(page, /`ui\.toolbar\.fontOptions`/u);
  assert.match(page, /Configure the built-in toolbar/u);
  assert.match(page, /@superdoc-dev\/fonts/u);
});

test('Document API calls in code examples match the generated contract', async () => {
  const operationIds = await readContractOperationIds();
  const callableAliases = new Map([['capabilities', 'capabilities.get']]);
  const documentHandleMethods = new Set(['close', 'invoke', 'save']);
  const unknownCalls = [];

  for (const file of await collectAuthoredMdxFiles()) {
    const markdown = await readFile(file, 'utf8');
    const codeBlocks = collectFencedCode(markdown);

    for (const example of collectCodeIncludes(markdown, file)) {
      codeBlocks.push(await readFile(example, 'utf8'));
    }

    for (const code of codeBlocks) {
      for (const match of code.matchAll(/\b(?:editor\.)?doc\.([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(/gu)) {
        const call = match[1];
        const operationId = callableAliases.get(call) ?? call;
        if (!operationIds.has(operationId) && !documentHandleMethods.has(call)) {
          unknownCalls.push(`${file.pathname}: doc.${call}()`);
        }
      }
    }
  }

  for (const example of await collectReferenceExampleSources()) {
    const code = await readFile(example, 'utf8');
    for (const match of code.matchAll(/\b(?:editor\.)?doc\.([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(/gu)) {
      const call = match[1];
      const operationId = callableAliases.get(call) ?? call;
      if (!operationIds.has(operationId) && !documentHandleMethods.has(call)) {
        unknownCalls.push(`${example.pathname}: doc.${call}()`);
      }
    }
  }

  assert.deepEqual(unknownCalls, []);
});

test('included Markdown is committed generator output', async () => {
  const generatedRoot = fileURLToPath(new URL('../generated/', import.meta.url));
  const invalidIncludes = [];
  for (const file of await collectMdxFiles(contentRoot)) {
    for (const include of collectMarkdownIncludes(await readFile(file, 'utf8'), file)) {
      if (!fileURLToPath(include).startsWith(generatedRoot) || !(await pathExists(include))) {
        invalidIncludes.push(`${file.pathname}: ${include.pathname}`);
      }
    }
  }
  assert.deepEqual(invalidIncludes, []);
});

test('interface string version comparison lists added, changed, and removed keys and stops on a missing catalog', async (context) => {
  const page = await readFile(new URL('editor/localization/interface-strings.mdx', contentRoot), 'utf8');
  const script = collectFencedCodeBlocks(page).find((block) => block.code.includes('englishCatalog'));
  assert.ok(script, 'interface-strings.mdx no longer shows the version comparison script');

  const directory = await mkdtemp(join(tmpdir(), 'interface-strings-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const scriptPath = join(directory, 'compare-en.mjs');
  const fetchStubPath = join(directory, 'fetch-stub.mjs');
  const catalogUrl = (version: string) => `https://cdn.jsdelivr.net/npm/superdoc@${version}/dist/locales/en.json`;
  const catalogs = {
    [catalogUrl('1.0.0')]: {
      'toolbar.bold': 'Bold',
      'toolbar.highlight': 'Highlight',
      'toolbar.italic': 'Italic',
      'toolbar.strike': 'Strikethrough',
    },
    [catalogUrl('1.1.0')]: {
      'toolbar.bold': 'Bold',
      'toolbar.italic': 'Italic text',
      'toolbar.strike': 'Strikethrough',
      'toolbar.underline': 'Underline',
    },
  };
  await writeFile(scriptPath, script.code);
  await writeFile(
    fetchStubPath,
    `const catalogs = ${JSON.stringify(catalogs)};
globalThis.fetch = async (url) =>
  Object.hasOwn(catalogs, url) ? Response.json(catalogs[url]) : new Response('Not found', { status: 404 });
`,
  );
  const compare = (...versions: string[]) =>
    spawnSync(nodeExecutable, ['--import', pathToFileURL(fetchStubPath).href, scriptPath, ...versions], {
      encoding: 'utf8',
    });

  const upgrade = compare('1.0.0', '1.1.0');
  assert.equal(upgrade.status, 0, upgrade.stderr);
  assert.equal(
    upgrade.stdout,
    'changed  toolbar.italic: Italic text\nadded    toolbar.underline: Underline\nremoved  toolbar.highlight\n',
  );

  const missing = compare('0.9.0', '1.1.0');
  assert.notEqual(missing.status, 0);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /superdoc@0\.9\.0 has no locales\/en\.json \(HTTP 404\)/u);
});

test('included code resolves inside a typechecked source directory', async () => {
  const invalidIncludes = [];
  const includedSnippets = new Set();

  for (const file of await collectAuthoredMdxFiles()) {
    const markdown = await readFile(file, 'utf8');

    for (const example of collectCodeIncludes(markdown, file)) {
      const examplePath = fileURLToPath(example);
      const isTypecheckedSource =
        examplePath.startsWith(snippetsRootPrefix) || examplePath.startsWith(examplesRootPrefix);
      if (!isTypecheckedSource || !(await pathExists(example))) {
        invalidIncludes.push(`${file.pathname}: ${example.pathname}`);
        continue;
      }

      includedSnippets.add(examplePath);

      if (/\.(?:js|mjs|cjs)$/u.test(examplePath)) {
        const syntax = spawnSync(nodeExecutable, ['--check', examplePath], { encoding: 'utf8' });
        if (syntax.status !== 0) invalidIncludes.push(`${file.pathname}: ${syntax.stderr.trim()}`);
      }
    }
  }

  const referenceModel = await readReferenceModel(documentApiReferenceModelUrl);
  for (const example of Object.values(referenceModel.examples)) {
    const exampleUrl = new URL(`../${example.sourcePath}`, import.meta.url);
    const examplePath = fileURLToPath(exampleUrl);
    if (!examplePath.startsWith(snippetsRootPrefix) || !(await pathExists(exampleUrl))) {
      invalidIncludes.push(`${documentApiReferenceModelUrl.pathname}: ${example.sourcePath}`);
      continue;
    }
    includedSnippets.add(examplePath);
  }

  for (const example of await collectSnippetFiles(new URL('../snippets/', import.meta.url))) {
    const examplePath = fileURLToPath(example);
    if (!examplePath.endsWith('.d.ts') && !includedSnippets.has(examplePath)) {
      invalidIncludes.push(`${example.pathname}: snippet source is not included by a documentation page`);
    }
  }

  assert.deepEqual(invalidIncludes, []);
});

async function collectSnippetFiles(directory: URL): Promise<URL[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry): Promise<URL[]> | URL[] => {
      const path = new URL(entry.name, directory);
      if (entry.isDirectory()) return collectSnippetFiles(new URL(`${entry.name}/`, directory));
      return /\.(?:ts|js|mjs|cjs)$/u.test(entry.name) ? [path] : [];
    }),
  );
  return files.flat();
}

async function collectReferenceExampleSources() {
  const model = await readReferenceModel(documentApiReferenceModelUrl);
  return Object.values(model.examples).map((example) => new URL(`../${example.sourcePath}`, import.meta.url));
}

test('identity claim example constructs SuperDoc and forwards the asynchronous claim', async (t) => {
  const page = await readFile(new URL('editor/collaboration/verify-claims.mdx', contentRoot), 'utf8');
  assert.ok(page.includes('<include>../../../../snippets/editor/identity-claim.ts#example</include>'));
  const calls: Array<{ documentId: unknown; clientId: unknown }> = [];
  setGlobals(t, {
    fetchClaim: async (documentId: unknown, clientId: unknown) => {
      calls.push({ documentId, clientId });
      return 'signed-identity-claim';
    },
  });
  const configurations: SuperDocOptions[] = [];
  await importWithFakes(new URL('../snippets/editor/identity-claim.ts', import.meta.url), {
    superdoc: {
      SuperDoc: class {
        constructor(value: SuperDocOptions) {
          configurations.push(value);
        }
      },
    },
  });
  const user = configurations[0]?.user;
  assert.ok(user, 'the example must identify its user');
  assert.equal(user.id, 'alex');
  assert.ok(typeof user.claim === 'function', 'the example must forward identity claims');
  assert.equal(await user.claim({ documentId: 'contract-123', clientId: 42 }), 'signed-identity-claim');
  assert.deepEqual(calls, [{ documentId: 'contract-123', clientId: 42 }]);
});

test('fenced code fragments parse', async () => {
  const issues = [];

  for (const file of await collectAuthoredMdxFiles()) {
    const markdown = await readFile(file, 'utf8');

    for (const block of collectFencedCodeBlocks(markdown)) {
      if (['ts', 'tsx', 'typescript', 'js', 'jsx', 'javascript'].includes(block.language)) {
        const result = ts.transpileModule(block.code, {
          fileName: `${file.pathname}.${block.language}`,
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            jsx: ts.JsxEmit.ReactJSX,
          },
          reportDiagnostics: true,
        });

        for (const diagnostic of result.diagnostics ?? []) {
          if (diagnostic.category === ts.DiagnosticCategory.Error) {
            issues.push(`${file.pathname}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`);
          }
        }
      }

      if (block.language === 'bash') {
        const syntax = spawnSync('bash', ['-n'], { input: block.code, encoding: 'utf8' });
        if (syntax.status !== 0) issues.push(`${file.pathname}: ${syntax.stderr.trim()}`);
      }

      if (block.language === 'html') {
        for (const issue of validateHtmlFragment(block.code)) issues.push(`${file.pathname}: ${issue}`);
      }
    }
  }

  assert.deepEqual(issues, []);
});

function validateHtmlFragment(html: string) {
  const issues: string[] = [];
  const stack: string[] = [];
  const voidElements = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source']);
  const ids = new Set();

  for (const match of html.matchAll(/<\/?([a-z][a-z0-9-]*)\b[^>]*>/giu)) {
    const tag = match[1].toLowerCase();
    const token = match[0];

    if (!token.startsWith('</')) {
      const id = token.match(/\bid=["']([^"']+)["']/u)?.[1];
      if (id && ids.has(id)) issues.push(`duplicate HTML id "${id}"`);
      if (id) ids.add(id);
      if (!voidElements.has(tag) && !token.endsWith('/>')) stack.push(tag);
      continue;
    }

    if (stack.pop() !== tag) issues.push(`unbalanced HTML tag </${tag}>`);
  }

  if (stack.length > 0) issues.push(`unclosed HTML tag <${stack.at(-1)}>`);
  return issues;
}

function collectIncludes(markdown: string, file: URL) {
  return [...markdown.matchAll(/<include(\s[^>]*)?>([^<]+)<\/include>/gu)].map((match) => {
    const reference = match[2].trim().split('#')[0];
    const base = /(?:^|\s)cwd(?:\s|$)/u.test(match[1] ?? '') ? new URL('../', import.meta.url) : file;
    return new URL(reference, base);
  });
}

function collectCodeIncludes(markdown: string, file: URL) {
  return collectIncludes(markdown, file).filter((include) => !include.pathname.endsWith('.md'));
}

function collectMarkdownIncludes(markdown: string, file: URL) {
  return collectIncludes(markdown, file).filter((include) => include.pathname.endsWith('.md'));
}

function collectFencedCode(markdown: string) {
  return collectFencedCodeBlocks(markdown).map((block) => block.code);
}

function collectFencedCodeBlocks(markdown: string) {
  const blocks: Array<{ language: string; code: string }> = [];
  let marker: string | undefined;
  let language = '';
  let lines: string[] = [];

  for (const line of markdown.split('\n')) {
    const fence = line.match(/^\s*(`{3,}|~{3,})([^`]*)$/u);

    if (!marker && fence) {
      marker = fence[1];
      language = fence[2].trim().split(/\s+/u)[0] ?? '';
      lines = [];
      continue;
    }

    if (marker && fence && fence[1][0] === marker[0] && fence[1].length >= marker.length) {
      blocks.push({ language, code: lines.join('\n') });
      marker = undefined;
      language = '';
      lines = [];
      continue;
    }

    if (marker) lines.push(line);
  }

  return blocks;
}

test('homepage agent prompts link to published guides and their Markdown routes', async () => {
  const { AGENT_TASKS } = await import('../lib/agent-tasks.ts');
  const { getMarkdownUrl } = await import('../lib/markdown-url.ts');
  const routes = strings(
    (await readRecord(new URL('../config/routes.json', import.meta.url), 'routes.json')).routes,
    'routes.json routes',
  );
  const guides = Object.fromEntries(AGENT_TASKS.map((task) => [task.id, task.guideHref]));

  assert.equal(guides['resolve'], '/agents/automation/node-sdk');
  assert.equal(guides['resolve-python'], '/agents/automation/python-sdk');
  assert.equal(guides['resolve-rust'], '/agents/automation/rust-sdk');

  for (const task of AGENT_TASKS) {
    assert.ok(routes.includes(`${task.guideHref}/`), `${task.id} links to an unpublished route ${task.guideHref}`);
    const slug = getMarkdownUrl(task.guideHref)
      .replace(/^\/md\//u, '')
      .replace(/\.md$/u, '');
    const sources = [`${slug}.mdx`, `${slug}/index.mdx`].map((path) => new URL(path, contentRoot));
    const found = await Promise.any(sources.map((source) => access(source))).then(
      () => true,
      () => false,
    );
    assert.ok(found, `${task.id} prompt points agents at a missing Markdown guide for ${task.guideHref}`);
  }
});

test('changelog entries are named after their feature', async () => {
  const issues = [];

  for (const file of await collectMdxFiles(changelogRoot)) {
    const name = basename(file.pathname, '.mdx');
    const cover = (await readFile(file, 'utf8')).match(/^cover: \/changelog\/covers\/(\S+)$/mu)?.[1];

    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)) issues.push(`${name}: use lowercase words joined by hyphens`);
    if (/^\d{4}-\d{2}-\d{2}-/u.test(name)) issues.push(`${name}: drop the date; the date: field holds it`);
    if (/^v\d+-\d+/u.test(name)) issues.push(`${name}: name the feature, not the version`);
    if (cover && basename(cover, extname(cover)) !== name) issues.push(`${name}: name the cover ${name}`);
  }

  assert.deepEqual(issues, []);
});

test('changelog entries have a cover or a superdoc release version', async () => {
  const issues = [];

  for (const file of await collectMdxFiles(changelogRoot)) {
    const frontmatter = (await readFile(file, 'utf8')).match(/^---\n([\s\S]*?)\n---/u)?.[1] ?? '';
    const cover = frontmatter.match(/^cover: (\S+)$/mu)?.[1];
    const isRelease = /^version: 'superdoc@\d+\.\d+\.\d+'$/mu.test(frontmatter);

    if (cover && !(await pathExists(new URL(`../public${cover}`, import.meta.url)))) {
      issues.push(`${file.pathname}: missing cover ${cover}`);
    }
    if (!cover && !isRelease) issues.push(`${file.pathname}: needs a cover or a superdoc@x.y.z version`);
  }

  assert.deepEqual(issues, []);
});
