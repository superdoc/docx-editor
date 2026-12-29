import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import {
  checkRedirects,
  checkSourceRoutes,
  generateRedirects,
  generateRouteManifest,
  markdownPathForDocumentationRoute,
  renderRedirects,
  routesForSourcePages,
  validateRouteHistory,
  validateRedirectState,
} from '../scripts/redirects.mts';
import { isDraftPageSource } from '../lib/draft-pages.ts';

type FixtureOptions = {
  redirects: unknown;
  routes: string[];
  pages: string[];
  files?: string[];
  sources?: string[];
  drafts?: string[];
  documentationRoot?: string;
};
type PriorState = { routes: string[]; pageMoves: Array<{ source: string }>; retiredRoutes: Array<{ path: string }> };

const isUnknownArray = (value: unknown): value is unknown[] => Array.isArray(value);
const isStringArray = (value: unknown): value is string[] =>
  isUnknownArray(value) && value.every((entry) => typeof entry === 'string');
const isPageMoveArray = (value: unknown): value is Array<{ source: string }> =>
  isUnknownArray(value) &&
  value.every(
    (entry) => typeof entry === 'object' && entry !== null && 'source' in entry && typeof entry.source === 'string',
  );
const isRetiredRouteArray = (value: unknown): value is Array<{ path: string }> =>
  isUnknownArray(value) &&
  value.every(
    (entry) => typeof entry === 'object' && entry !== null && 'path' in entry && typeof entry.path === 'string',
  );
const isRouteManifest = (value: unknown): value is { routes: string[] } =>
  typeof value === 'object' && value !== null && 'routes' in value && isStringArray(value.routes);
const isPriorState = (value: unknown): value is PriorState =>
  isRouteManifest(value) &&
  'pageMoves' in value &&
  'retiredRoutes' in value &&
  isPageMoveArray(value.pageMoves) &&
  isRetiredRouteArray(value.retiredRoutes);

async function createFixture(
  t: TestContext,
  { redirects, routes, pages, files = [], sources = [], drafts = [], documentationRoot }: FixtureOptions,
) {
  const root = await mkdtemp(join(tmpdir(), 'superdoc-docs-redirects-'));
  t.after(() => rm(root, { force: true, recursive: true }));

  const redirectsPath = join(root, 'redirects.json');
  const routesPath = join(root, 'routes.json');
  const outputDirectory = join(root, 'out');
  const contentRoot = join(root, 'content');
  await mkdir(contentRoot, { recursive: true });
  await writeFile(redirectsPath, `${JSON.stringify(redirects, null, 2)}\n`);
  await writeFile(routesPath, `${JSON.stringify({ routes }, null, 2)}\n`);

  for (const page of pages) {
    const outputPath = join(outputDirectory, page.replace(/^\//u, ''), 'index.html');
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, '<p>Page</p>');
  }

  for (const file of files) {
    const outputPath = join(outputDirectory, file.replace(/^\//u, ''));
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, 'Export');
  }

  for (const source of sources) {
    const sourcePath = join(contentRoot, source);
    await mkdir(dirname(sourcePath), { recursive: true });
    await writeFile(sourcePath, '# Page\n');
  }

  for (const draft of drafts) {
    const draftPath = join(contentRoot, draft);
    await mkdir(dirname(draftPath), { recursive: true });
    await writeFile(draftPath, '---\ntitle: Page\ndraft: true\n---\n\n# Page\n');
  }

  return {
    contentRoot,
    outputDirectory,
    redirectsPath,
    routesPath,
    ...(documentationRoot ? { documentationRoot } : {}),
  };
}

const emptyConfigSections = { pageMoves: [], retiredRoutes: [] };

test('generates and checks static redirects against built routes', async (t) => {
  const fixture = await createFixture(t, {
    redirects: {
      redirects: [
        {
          source: '/docs/old/',
          destination: '/docs/new/',
          status: 301,
          reason: 'The guide moved.',
        },
        {
          source: '/',
          destination: '/docs/',
          status: 302,
          reason: 'Documentation landing page.',
        },
      ],
      ...emptyConfigSections,
    },
    routes: ['/docs/', '/docs/new/', '/docs/old/'],
    pages: ['/docs/', '/docs/new/'],
  });

  const generated = await generateRedirects(fixture);
  assert.equal(generated.redirectCount, 2);
  assert.equal(
    await readFile(join(fixture.outputDirectory, '_redirects'), 'utf8'),
    '/ /docs/ 302\n/docs/old/ /docs/new/ 301\n',
  );

  const checked = await checkRedirects(fixture);
  assert.deepEqual(checked, { activeRouteCount: 2, redirectCount: 2 });
});

test('expands one page move into HTML and Markdown redirects', async (t) => {
  const fixture = await createFixture(t, {
    documentationRoot: 'docs',
    redirects: {
      pageMoves: [
        {
          source: '/docs/old/',
          destination: '/docs/new/',
          reason: 'The guide moved.',
        },
      ],
      redirects: [],
      retiredRoutes: [],
    },
    routes: ['/docs/new/', '/docs/old/'],
    pages: ['/docs/new/'],
    files: ['/md/new.md'],
  });

  const generated = await generateRedirects(fixture);
  assert.equal(generated.redirectCount, 3);
  assert.equal(
    await readFile(join(fixture.outputDirectory, '_redirects'), 'utf8'),
    ['/docs/old /docs/new/ 301', '/docs/old/ /docs/new/ 301', '/md/old.md /md/new.md 301', ''].join('\n'),
  );
  assert.deepEqual(await checkRedirects(fixture), { activeRouteCount: 1, redirectCount: 3 });
});

test('redirects moved Markdown exports without adding them to route history', async (t) => {
  const fixture = await createFixture(t, {
    redirects: {
      redirects: [
        {
          source: '/md/old.md',
          destination: '/md/new.md',
          status: 301,
          reason: 'The Markdown export moved with its guide.',
        },
      ],
      ...emptyConfigSections,
    },
    routes: ['/docs/new/'],
    pages: ['/docs/new/'],
    files: ['/md/new.md'],
  });

  await assert.doesNotReject(generateRedirects(fixture));
  assert.equal(await readFile(join(fixture.outputDirectory, '_redirects'), 'utf8'), '/md/old.md /md/new.md 301\n');
  assert.deepEqual(await checkRedirects(fixture), { activeRouteCount: 1, redirectCount: 1 });
});

test('rejects duplicate sources and redirect chains', () => {
  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/a/', '/docs/b/']),
        knownRoutes: new Set(),
        redirectConfig: {
          redirects: [
            { source: '/old/', destination: '/docs/a/', status: 301, reason: 'First.' },
            { source: '/old/', destination: '/docs/b/', status: 301, reason: 'Second.' },
          ],
          ...emptyConfigSections,
        },
      }),
    /Redirect source is duplicated/u,
  );

  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/new/']),
        knownRoutes: new Set(),
        redirectConfig: {
          redirects: [
            { source: '/docs/old/', destination: '/docs/middle/', status: 301, reason: 'First move.' },
            { source: '/docs/middle/', destination: '/docs/new/', status: 301, reason: 'Second move.' },
          ],
          ...emptyConfigSections,
        },
      }),
    /Redirect chains are not allowed/u,
  );
});

test('validates page moves and collisions with manual redirects', () => {
  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/new/']),
        knownRoutes: new Set(['/docs/old/', '/docs/new/']),
        redirectConfig: {
          pageMoves: [{ source: '/docs/old', destination: '/docs/new/', reason: 'Moved.' }],
          redirects: [],
          retiredRoutes: [],
        },
      }),
    /must be a canonical documentation page route/u,
  );

  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/new/']),
        knownRoutes: new Set(['/docs/new/']),
        redirectConfig: {
          pageMoves: [{ source: '/docs/old/', destination: '/docs/new/', reason: 'Moved.' }],
          redirects: [],
          retiredRoutes: [],
        },
      }),
    /source was never recorded in the route manifest/u,
  );

  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/new/']),
        builtPaths: new Set(['/docs/new/', '/md/new.md']),
        knownRoutes: new Set(['/docs/old/', '/docs/new/']),
        redirectConfig: {
          pageMoves: [{ source: '/docs/old/', destination: '/docs/new/', reason: 'Moved.' }],
          redirects: [{ source: '/docs/old', destination: '/docs/new/', status: 301, reason: 'Duplicate.' }],
          retiredRoutes: [],
        },
      }),
    /Redirect source is duplicated/u,
  );
});

test('requires page-move HTML and Markdown destinations and rejects chains', () => {
  assert.throws(
    () =>
      validateRedirectState({
        documentationRoot: 'docs',
        activeRoutes: new Set(['/docs/new/']),
        builtPaths: new Set(['/docs/new/']),
        knownRoutes: new Set(['/docs/old/', '/docs/new/']),
        redirectConfig: {
          pageMoves: [{ source: '/docs/old/', destination: '/docs/new/', reason: 'Moved.' }],
          redirects: [],
          retiredRoutes: [],
        },
      }),
    /destination does not exist[\s\S]*\/md\/new\.md/u,
  );

  assert.throws(
    () =>
      validateRedirectState({
        documentationRoot: 'docs',
        activeRoutes: new Set(['/docs/final/']),
        knownRoutes: new Set(['/docs/old/', '/docs/middle/', '/docs/final/']),
        redirectConfig: {
          pageMoves: [
            { source: '/docs/old/', destination: '/docs/middle/', reason: 'First move.' },
            { source: '/docs/middle/', destination: '/docs/final/', reason: 'Second move.' },
          ],
          redirects: [],
          retiredRoutes: [],
        },
      }),
    /Redirect chains are not allowed[\s\S]*point directly to the final destination/u,
  );
});

test('keeps trailing-slash source variants distinct', () => {
  assert.doesNotThrow(() =>
    validateRedirectState({
      activeRoutes: new Set(['/docs/a/', '/docs/b/']),
      knownRoutes: new Set(),
      redirectConfig: {
        redirects: [
          { source: '/old', destination: '/docs/a/', status: 301, reason: 'No-slash route.' },
          { source: '/old/', destination: '/docs/b/', status: 301, reason: 'Slash route.' },
        ],
        ...emptyConfigSections,
      },
    }),
  );
});

test('renders redirects in locale-independent code-point order', () => {
  assert.equal(
    renderRedirects([
      { source: '/ä/', destination: '/docs/a/', status: 301 },
      { source: '/z/', destination: '/docs/z/', status: 301 },
    ]),
    '/z/ /docs/z/ 301\n/ä/ /docs/a/ 301\n',
  );
});

test('rejects unsupported statuses and non-static paths', () => {
  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/new/']),
        knownRoutes: new Set(),
        redirectConfig: {
          redirects: [{ source: '/docs/old/', destination: '/docs/new/', status: 308, reason: 'Moved.' }],
          ...emptyConfigSections,
        },
      }),
    /status must be 301 or 302/u,
  );

  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/new/']),
        knownRoutes: new Set(),
        redirectConfig: {
          redirects: [{ source: '/docs/:slug', destination: '/docs/new/', status: 301, reason: 'Moved.' }],
          ...emptyConfigSections,
        },
      }),
    /must be a static path/u,
  );

  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/new/']),
        knownRoutes: new Set(),
        redirectConfig: {
          redirects: Array.from({ length: 2001 }, (_, index) => ({
            source: `/old-${index}/`,
            destination: '/docs/new/',
            status: 301,
            reason: 'Moved.',
          })),
          ...emptyConfigSections,
        },
      }),
    /limit of 2,000 static redirects/u,
  );
});

test('rejects missing destinations and active redirect sources', () => {
  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/current/']),
        knownRoutes: new Set(),
        redirectConfig: {
          redirects: [{ source: '/docs/old/', destination: '/docs/missing/', status: 301, reason: 'Moved.' }],
          ...emptyConfigSections,
        },
      }),
    /destination does not exist/u,
  );

  assert.throws(
    () =>
      validateRedirectState({
        activeRoutes: new Set(['/docs/current/', '/docs/new/']),
        knownRoutes: new Set(),
        redirectConfig: {
          redirects: [{ source: '/docs/current/', destination: '/docs/new/', status: 301, reason: 'Invalid.' }],
          ...emptyConfigSections,
        },
      }),
    /source is still an active documentation route/u,
  );
});

test('requires disappeared routes to be redirected or explicitly retired', () => {
  const state = {
    activeRoutes: new Set(['/docs/current/']),
    knownRoutes: new Set(['/docs/current/', '/docs/removed/']),
  };

  assert.throws(
    () =>
      validateRedirectState({
        ...state,
        redirectConfig: { redirects: [], ...emptyConfigSections },
      }),
    /disappeared without a redirect or retirement/u,
  );

  assert.doesNotThrow(() =>
    validateRedirectState({
      ...state,
      redirectConfig: {
        pageMoves: [],
        redirects: [],
        retiredRoutes: [{ path: '/docs/removed/', reason: 'The unsupported workflow was removed.' }],
      },
    }),
  );
});

test('requires new routes to be recorded and keeps route history append-only', async (t) => {
  const fixture = await createFixture(t, {
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/docs/existing/'],
    pages: ['/docs/existing/', '/docs/new/'],
    sources: ['docs/existing.mdx', 'docs/new.mdx'],
  });
  await generateRedirects(fixture);

  await assert.rejects(checkRedirects(fixture), /missing from config\/routes\.json/u);

  const result = await generateRouteManifest(fixture);
  assert.deepEqual(result, { addedRouteCount: 1, retiredRouteCount: 0, routeCount: 2 });
  assert.deepEqual(JSON.parse(await readFile(fixture.routesPath, 'utf8')), {
    routes: ['/docs/existing/', '/docs/new/'],
  });
  await assert.doesNotReject(checkRedirects(fixture));
});

test('rejects deleting routes from the previous manifest', () => {
  assert.throws(
    () => validateRouteHistory(new Set(['/docs/current/']), new Set(['/docs/current/', '/docs/removed/'])),
    /config\/routes\.json is append-only[\s\S]*\/docs\/removed\//u,
  );
});

test('serves documentation pages from the root namespace', async (t) => {
  const fixture = await createFixture(t, {
    documentationRoot: '.',
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/editor/quickstart/'],
    pages: ['/editor/quickstart/'],
  });

  await generateRedirects(fixture);
  await assert.doesNotReject(checkRedirects(fixture));
});

test('keeps reserved root namespaces out of the page routes', async (t) => {
  const fixture = await createFixture(t, {
    documentationRoot: '.',
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/editor/quickstart/'],
    pages: ['/editor/quickstart/'],
    files: ['/md/editor/quickstart.md', '/llms.txt', '/api/search.json'],
  });

  await generateRedirects(fixture);
  await assert.doesNotReject(checkRedirects(fixture));
});

test('rejects a page route that would occupy a reserved root namespace', () => {
  assert.throws(
    () =>
      validateRedirectState({
        redirectConfig: {
          pageMoves: [
            { source: '/md/guide/', destination: '/guide/', reason: 'The guide moved out of the Markdown namespace.' },
          ],
          redirects: [],
          retiredRoutes: [],
        },
        documentationRoot: '.',
        knownRoutes: new Set(['/md/guide/']),
        activeRoutes: new Set(['/guide/']),
      }),
    /reserved root namespace \(md\)/u,
  );
});

test('lets a declared launch epoch retire a namespace that never shipped', () => {
  const launchEpoch = { retiredPrefix: '/docs/', reason: 'The pages moved to the root before launch.' };

  assert.doesNotThrow(() =>
    validateRouteHistory(new Set(['/editor/quickstart/']), new Set(['/docs/editor/quickstart/']), launchEpoch),
  );

  assert.throws(
    () =>
      validateRouteHistory(
        new Set(['/editor/quickstart/']),
        new Set(['/docs/editor/quickstart/', '/guides/unrelated/']),
        launchEpoch,
      ),
    /append-only outside the \/docs\/ launch epoch[\s\S]*\/guides\/unrelated\//u,
  );
});

test('requires a launch epoch to explain itself', () => {
  assert.throws(
    () =>
      validateRedirectState({
        redirectConfig: {
          pageMoves: [],
          redirects: [],
          retiredRoutes: [],
          launchEpoch: { retiredPrefix: '/docs/', reason: '  ' },
        },
        knownRoutes: new Set(),
        activeRoutes: new Set(),
      }),
    /must explain why/u,
  );
});

test('drops the retired namespace when regenerating the manifest', async (t) => {
  const fixture = await createFixture(t, {
    documentationRoot: '.',
    redirects: {
      redirects: [],
      ...emptyConfigSections,
      launchEpoch: { retiredPrefix: '/docs/', reason: 'The pages moved to the root before launch.' },
    },
    routes: ['/docs/editor/quickstart/'],
    pages: ['/editor/quickstart/'],
    sources: ['editor/quickstart.mdx'],
  });

  const result = await generateRouteManifest(fixture);
  assert.deepEqual(result, { addedRouteCount: 1, retiredRouteCount: 1, routeCount: 1 });
  assert.deepEqual(JSON.parse(await readFile(fixture.routesPath, 'utf8')), {
    routes: ['/editor/quickstart/'],
  });
});

test('derives Markdown redirects from the namespace each route carries', () => {
  const namespacePrefixes = ['/docs/', '/'];

  assert.equal(markdownPathForDocumentationRoute('/docs/foo/', namespacePrefixes), '/md/foo.md');
  assert.equal(markdownPathForDocumentationRoute('/foo/', namespacePrefixes), '/md/foo.md');
  assert.equal(
    markdownPathForDocumentationRoute('/docs/editor/quickstart/', namespacePrefixes),
    '/md/editor/quickstart.md',
  );

  assert.notEqual(markdownPathForDocumentationRoute('/docs/foo/', namespacePrefixes), '/md/docs/foo.md');

  const slugChange = validateRedirectState({
    documentationRoot: 'docs',
    redirectConfig: {
      pageMoves: [{ source: '/docs/old/', destination: '/docs/new/', reason: 'The guide was renamed.' }],
      redirects: [],
      retiredRoutes: [],
    },
    knownRoutes: new Set(['/docs/old/', '/docs/new/']),
    activeRoutes: new Set(['/docs/new/']),
    builtPaths: new Set(['/docs/new/', '/md/new.md']),
  });
  assert.ok(
    slugChange.redirects.some((r) => r.source === '/md/old.md' && r.destination === '/md/new.md'),
    'a real slug change keeps its Markdown redirect',
  );
});

test('retires page moves and retirements along with their namespace', () => {
  const launchEpoch = { retiredPrefix: '/docs/', reason: 'The pages moved to the root before launch.' };
  const withConfig = (extra: Record<string, unknown>) =>
    validateRedirectState({
      redirectConfig: { pageMoves: [], redirects: [], retiredRoutes: [], launchEpoch, ...extra },
      documentationRoot: '.',
      knownRoutes: new Set(['/new/']),
      activeRoutes: new Set(['/new/']),
      builtPaths: new Set(['/new/', '/md/new.md']),
    });

  assert.throws(
    () => withConfig({ pageMoves: [{ source: '/docs/old/', destination: '/new/', reason: 'Renamed.' }] }),
    /Page move source belongs to the retired \/docs\/ namespace/u,
  );
  assert.throws(
    () => withConfig({ retiredRoutes: [{ path: '/docs/gone/', reason: 'Withdrawn.' }] }),
    /Retired route belongs to the retired \/docs\/ namespace/u,
  );
});

test('requires every route leaving a retired namespace to arrive somewhere', () => {
  const launchEpoch = { retiredPrefix: '/docs/', reason: 'The pages moved to the root before launch.' };
  const baseRoutes = new Set(['/docs/editor/kept/', '/docs/editor/lost/']);

  assert.throws(
    () => validateRouteHistory(new Set(['/editor/kept/']), baseRoutes, launchEpoch),
    /launch epoch moves routes[\s\S]*\/docs\/editor\/lost\//u,
  );

  assert.doesNotThrow(() => validateRouteHistory(new Set(['/editor/kept/', '/editor/lost/']), baseRoutes, launchEpoch));
  assert.doesNotThrow(() =>
    validateRouteHistory(new Set(['/editor/kept/']), baseRoutes, launchEpoch, {
      redirectSources: new Set(['/docs/editor/lost/']),
    }),
  );
  assert.doesNotThrow(() =>
    validateRouteHistory(new Set(['/editor/kept/']), baseRoutes, launchEpoch, {
      retiredPaths: new Set(['/docs/editor/lost/']),
    }),
  );
});

test('completes the real launch-epoch transition through the CI path', async (t) => {
  const priorState: unknown = JSON.parse(
    await readFile(new URL('./fixtures/pre-launch-routes.json', import.meta.url), 'utf8'),
  );
  assert.ok(isPriorState(priorState));
  const baseRoutes = new Set(priorState.routes);
  const supersededRoutes = new Set([
    ...priorState.pageMoves.map((pageMove) => pageMove.source),
    ...priorState.retiredRoutes.map((retiredRoute) => retiredRoute.path),
  ]);
  const migrated = [...baseRoutes]
    .filter((route) => !supersededRoutes.has(route))
    .map((route) => `/${route.slice('/docs/'.length)}`);
  const launchEpoch = { retiredPrefix: '/docs/', reason: 'The pages moved to the root before launch.' };

  const fixture = await createFixture(t, {
    documentationRoot: '.',
    redirects: { redirects: [], pageMoves: [], retiredRoutes: [], launchEpoch },
    routes: [...baseRoutes],
    pages: migrated,
    sources: migrated.map((route) => (route === '/' ? 'index.mdx' : `${route.slice(1, -1)}.mdx`)),
    files: ['/404/index.html', '/_not-found/index.html'],
  });

  const generated = await generateRouteManifest(fixture);
  assert.equal(generated.routeCount, 520);
  assert.equal(generated.retiredRouteCount, baseRoutes.size);
  assert.equal(generated.addedRouteCount, 520);

  const manifest: unknown = JSON.parse(await readFile(fixture.routesPath, 'utf8'));
  assert.ok(isRouteManifest(manifest));
  const { routes: newRoutes } = manifest;
  assert.equal(newRoutes.length, 520);
  assert.ok(!newRoutes.some((route) => route.startsWith('/docs/')), 'the retired namespace is gone');
  assert.ok(!newRoutes.includes('/404/') && !newRoutes.includes('/_not-found/'), 'generated pages stay out');

  await generateRedirects(fixture);
  await assert.doesNotReject(
    checkRedirects({
      ...fixture,
      baseRef: 'pre-launch',
      readBase: {
        routes: async () => baseRoutes,
        supersededPaths: async () => supersededRoutes,
      },
    }),
  );
});

test('reports authored pages that collide with a reserved root namespace', async (t) => {
  const fixture = await createFixture(t, {
    documentationRoot: '.',
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/editor/quickstart/'],
    pages: ['/editor/quickstart/', '/md/guide/'],
  });

  await assert.rejects(generateRedirects(fixture), /reserved root namespace[\s\S]*\/md\/guide\//u);
});

test('spends the launch epoch on exactly one transition', () => {
  const launchEpoch = { retiredPrefix: '/docs/', reason: 'The pages moved to the root before launch.' };

  assert.doesNotThrow(() =>
    validateRouteHistory(new Set(['/foo/', '/bar/']), new Set(['/docs/foo/', '/docs/bar/']), launchEpoch),
  );

  assert.throws(
    () => validateRouteHistory(new Set(['/foo/', '/docs/foo/']), new Set(['/foo/']), launchEpoch),
    /retires the whole namespace, but these routes remain[\s\S]*\/docs\/foo\//u,
  );

  assert.throws(
    () => validateRouteHistory(new Set(['/foo/']), new Set(['/foo/', '/other/']), launchEpoch),
    /has already been applied/u,
  );

  assert.throws(
    () => validateRouteHistory(new Set(['/foo/']), new Set(['/foo/']), launchEpoch),
    /has already been applied/u,
  );
});

test('leaves the namespace root out of the Markdown redirects', () => {
  assert.equal(markdownPathForDocumentationRoute('/docs/', ['/docs/', '/']), undefined);
  assert.equal(markdownPathForDocumentationRoute('/', ['/']), undefined);
  assert.equal(
    markdownPathForDocumentationRoute('/docs/editor/quickstart/', ['/docs/', '/']),
    '/md/editor/quickstart.md',
  );

  const movedHome = validateRedirectState({
    documentationRoot: 'docs',
    redirectConfig: {
      pageMoves: [{ source: '/docs/', destination: '/docs/start/', reason: 'The home moved into the section.' }],
      redirects: [],
      retiredRoutes: [],
    },
    knownRoutes: new Set(['/docs/', '/docs/start/']),
    activeRoutes: new Set(['/docs/start/']),
    builtPaths: new Set(['/docs/start/', '/md/start.md']),
  });
  assert.deepEqual(
    movedHome.redirects.map(({ source, destination }) => `${source} -> ${destination}`),
    ['/docs -> /docs/start/', '/docs/ -> /docs/start/'],
  );

  assert.doesNotThrow(() =>
    validateRedirectState({
      documentationRoot: 'docs',
      redirectConfig: {
        pageMoves: [{ source: '/docs/start/', destination: '/docs/', reason: 'The section became the home.' }],
        redirects: [],
        retiredRoutes: [],
      },
      knownRoutes: new Set(['/docs/', '/docs/start/']),
      activeRoutes: new Set(['/docs/']),
      builtPaths: new Set(['/docs/']),
    }),
  );
});

test('limits the launch epoch to a single top-level namespace', () => {
  const withPrefix = (retiredPrefix: string) =>
    validateRedirectState({
      redirectConfig: { pageMoves: [], redirects: [], retiredRoutes: [], launchEpoch: { retiredPrefix, reason: 'x' } },
      knownRoutes: new Set(),
      activeRoutes: new Set(),
    });

  assert.doesNotThrow(() => withPrefix('/docs/'));

  assert.throws(() => withPrefix('/docs/editor/quickstart/'), /single top-level namespace/u);
  assert.throws(() => withPrefix('/editor/platform/'), /single top-level namespace/u);
  assert.throws(() => withPrefix('/'), /single top-level namespace/u);
  assert.throws(() => withPrefix('/md/'), /must not name a reserved root namespace/u);
});

test('accepts the root home as a page move endpoint', () => {
  const moved = validateRedirectState({
    redirectConfig: {
      pageMoves: [{ source: '/', destination: '/start/', reason: 'The home moved into the section.' }],
      redirects: [],
      retiredRoutes: [],
    },
    documentationRoot: '.',
    knownRoutes: new Set(['/', '/start/']),
    activeRoutes: new Set(['/start/']),
    builtPaths: new Set(['/start/', '/md/start.md']),
  });

  assert.deepEqual(
    moved.redirects.map(({ source, destination }) => `${source} -> ${destination}`),
    ['/ -> /start/'],
  );
});

test('requires a migrated route to be new, not a coincidental match', () => {
  const launchEpoch = { retiredPrefix: '/docs/', reason: 'The pages moved to the root before launch.' };

  assert.doesNotThrow(() =>
    validateRouteHistory(new Set(['/editor/lost/']), new Set(['/docs/editor/lost/']), launchEpoch),
  );

  assert.throws(
    () =>
      validateRouteHistory(new Set(['/editor/lost/']), new Set(['/docs/editor/lost/', '/editor/lost/']), launchEpoch),
    /moves routes; it does not delete them[\s\S]*\/docs\/editor\/lost\//u,
  );
});

test('reserves the generated metadata routes', async (t) => {
  for (const artifact of ['sitemap.xml', 'robots.txt']) {
    const fixture = await createFixture(t, {
      documentationRoot: '.',
      redirects: { redirects: [], ...emptyConfigSections },
      routes: ['/guide/'],
      pages: ['/guide/', `/${artifact}/guide/`],
    });

    await assert.rejects(generateRedirects(fixture), /reserved root namespace/u);
  }
});

test('accepts the root as a page route only where it is one', () => {
  const move = (documentationRoot: string, destination: string) =>
    validateRedirectState({
      redirectConfig: {
        pageMoves: [{ source: '/', destination, reason: 'The home moved into the section.' }],
        redirects: [],
        retiredRoutes: [],
      },
      documentationRoot,
      knownRoutes: new Set(['/', destination]),
      activeRoutes: new Set([destination]),
      builtPaths: new Set([destination, '/md/start.md']),
    });

  assert.doesNotThrow(() => move('.', '/start/'));

  assert.throws(() => move('docs', '/docs/start/'), /not a documentation page route while the pages live under/u);
});

test('maps source pages to the routes Fumadocs serves', () => {
  assert.deepEqual(
    [...routesForSourcePages(['index.mdx', 'editor/index.mdx', 'editor/quickstart.mdx', 'editor/notes.md'])].sort(),
    ['/', '/editor/', '/editor/notes/', '/editor/quickstart/'],
  );
  assert.deepEqual([...routesForSourcePages(['editor/quickstart.mdx'], 'docs')], ['/docs/editor/quickstart/']);
  assert.deepEqual([...routesForSourcePages(['(guides)/setup.mdx'])], ['/setup/']);
  assert.deepEqual([...routesForSourcePages(['guide.mdx', 'guide/index.mdx'])].sort(), ['/guide/', '/guide/index/']);
});

test('rejects a manifest missing the index page that shares a name with a sibling page', async (t) => {
  const fixture = await createFixture(t, {
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/guide/'],
    pages: [],
    sources: ['guide.mdx', 'guide/index.mdx'],
  });

  await assert.rejects(checkSourceRoutes(fixture), /- \/guide\/index\//u);
});

test('skips dot-prefixed source files and folders the way Fumadocs does', async (t) => {
  const fixture = await createFixture(t, {
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/'],
    pages: [],
    sources: ['index.mdx', 'editor/visible.mdx', 'editor/.draft.md', 'editor/.hidden/page.mdx'],
  });

  await assert.rejects(checkSourceRoutes(fixture), {
    message: [
      'Documentation source pages are missing from config/routes.json:',
      '- /editor/visible/',
      '',
      'Run pnpm --filter @superdoc/docs generate:routes.',
    ].join('\n'),
  });
  await generateRouteManifest(fixture);
  assert.deepEqual(JSON.parse(await readFile(fixture.routesPath, 'utf8')), { routes: ['/', '/editor/visible/'] });
});

test("reads the draft flag from a page's frontmatter only", () => {
  const page = (frontmatter: string, body = '# Page') => `---\n${frontmatter}\n---\n\n${body}\n`;

  for (const draft of [
    page('title: Page\ndraft: true'),
    page('draft: true\ntitle: Page'),
    page('title: Page\ndraft: True'),
    page('title: Page\ndraft: true # not ready'),
    page('title: Page\ndraft: true').replaceAll('\n', '\r\n'),
  ]) {
    assert.equal(isDraftPageSource(draft), true, JSON.stringify(draft));
  }

  for (const published of [
    page('title: Page'),
    page('title: Page\ndraft: false'),
    page('title: Page\ndraft: trueish'),
    page('title: Page\noptions:\n  draft: true'),
    page('title: Page', 'draft: true'),
    'draft: true\n',
    '',
  ]) {
    assert.equal(isDraftPageSource(published), false, JSON.stringify(published));
  }
});

test('needs no route or retirement for a draft page that has never shipped', async (t) => {
  const fixture = await createFixture(t, {
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/'],
    pages: ['/'],
    sources: ['index.mdx'],
    drafts: ['guides/unfinished.mdx'],
  });

  assert.deepEqual(await checkSourceRoutes(fixture), { sourceRouteCount: 1 });
  assert.deepEqual(await generateRouteManifest(fixture), { addedRouteCount: 0, retiredRouteCount: 0, routeCount: 1 });
  assert.deepEqual(JSON.parse(await readFile(fixture.routesPath, 'utf8')), { routes: ['/'] });
  assert.deepEqual(await generateRedirects(fixture), {
    outputPath: join(fixture.outputDirectory, '_redirects'),
    redirectCount: 0,
  });
  assert.deepEqual(await checkRedirects(fixture), { activeRouteCount: 1, redirectCount: 0 });

  await writeFile(join(fixture.contentRoot, 'guides/unfinished.mdx'), '---\ntitle: Page\n---\n\n# Page\n');
  await assert.rejects(checkSourceRoutes(fixture), {
    message: [
      'Documentation source pages are missing from config/routes.json:',
      '- /guides/unfinished/',
      '',
      'Run pnpm --filter @superdoc/docs generate:routes.',
    ].join('\n'),
  });
});

test('still requires a redirect or retirement when a shipped page becomes a draft', async (t) => {
  const shippedThenDrafted = (retiredRoutes: Array<{ path: string; reason: string }>) =>
    createFixture(t, {
      redirects: { redirects: [], pageMoves: [], retiredRoutes },
      routes: ['/', '/guides/shipped/'],
      pages: ['/'],
      sources: ['index.mdx'],
      drafts: ['guides/shipped.mdx'],
    });

  const undecided = await shippedThenDrafted([]);
  assert.deepEqual(await checkSourceRoutes(undecided), { sourceRouteCount: 1 });
  await assert.rejects(generateRedirects(undecided), {
    message: 'Known documentation route disappeared without a redirect or retirement: /guides/shipped/',
  });

  const retired = await shippedThenDrafted([{ path: '/guides/shipped/', reason: 'The page is a draft again.' }]);
  assert.deepEqual(await generateRedirects(retired), {
    outputPath: join(retired.outputDirectory, '_redirects'),
    redirectCount: 0,
  });
  assert.deepEqual(await checkRedirects(retired), { activeRouteCount: 1, redirectCount: 0 });
});

test('routes an index page as the deployed site does when its sibling page is a draft', async (t) => {
  const fixture = await createFixture(t, {
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/guide/'],
    pages: [],
    sources: ['guide/index.mdx'],
    drafts: ['guide.mdx'],
  });

  assert.deepEqual(await checkSourceRoutes(fixture), { sourceRouteCount: 1 });
  await generateRouteManifest(fixture);
  assert.deepEqual(JSON.parse(await readFile(fixture.routesPath, 'utf8')), { routes: ['/guide/'] });
});

test('accepts an exported dot-prefixed file as a redirect destination', async (t) => {
  const fixture = await createFixture(t, {
    redirects: {
      redirects: [
        { source: '/app-links/', destination: '/.well-known/assetlinks.json', status: 301, reason: 'Probe.' },
      ],
      ...emptyConfigSections,
    },
    routes: ['/'],
    pages: ['/'],
    files: ['/.well-known/assetlinks.json'],
  });

  assert.deepEqual(await generateRedirects(fixture), {
    outputPath: join(fixture.outputDirectory, '_redirects'),
    redirectCount: 1,
  });
});

test('records source pages the same way on every run when a previous export is present', async (t) => {
  const fixture = await createFixture(t, {
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/'],
    pages: ['/', '/old-draft/'],
    sources: ['index.mdx', 'new-page.mdx'],
  });

  for (const addedRouteCount of [1, 0]) {
    assert.deepEqual(await generateRouteManifest(fixture), { addedRouteCount, retiredRouteCount: 0, routeCount: 2 });
    assert.deepEqual(JSON.parse(await readFile(fixture.routesPath, 'utf8')), { routes: ['/', '/new-page/'] });
  }
});

test('rejects a source page missing from the route manifest and names the fix', async (t) => {
  const fixture = await createFixture(t, {
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/', '/editor/'],
    pages: [],
    sources: ['index.mdx', 'editor/index.mdx', 'editor/new-page.mdx', 'editor/_media/diagram.png'],
  });

  await assert.rejects(checkSourceRoutes(fixture), {
    message: [
      'Documentation source pages are missing from config/routes.json:',
      '- /editor/new-page/',
      '',
      'Run pnpm --filter @superdoc/docs generate:routes.',
    ].join('\n'),
  });
});

test('accepts recorded and historical routes when checking source pages', async (t) => {
  const fixture = await createFixture(t, {
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/', '/editor/', '/editor/quickstart/', '/editor/removed-page/'],
    pages: [],
    sources: ['index.mdx', 'editor/index.mdx', 'editor/quickstart.mdx'],
  });

  assert.deepEqual(await checkSourceRoutes(fixture), { sourceRouteCount: 3 });
});

test('records source pages without a built export', async (t) => {
  const fixture = await createFixture(t, {
    redirects: { redirects: [], ...emptyConfigSections },
    routes: ['/', '/editor/removed-page/'],
    pages: [],
    sources: ['index.mdx', 'editor/new-page.mdx'],
  });

  const result = await generateRouteManifest(fixture);
  assert.deepEqual(result, { addedRouteCount: 1, retiredRouteCount: 0, routeCount: 3 });
  assert.deepEqual(JSON.parse(await readFile(fixture.routesPath, 'utf8')), {
    routes: ['/', '/editor/new-page/', '/editor/removed-page/'],
  });
  await assert.doesNotReject(checkSourceRoutes(fixture));
});
