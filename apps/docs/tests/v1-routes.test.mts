import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  appendDispositionRedirects,
  archiveHost,
  collectShippedLinks,
  parseDispositions,
  readV1Manifest,
  renderDispositionRedirects,
  resolveTerminalPaths,
  shippedLinkPattern,
  shippedLinkRoute,
  toCloudflarePattern,
  validateDispositions,
  validateManifest,
  validateManifestConsistency,
  type V1Redirect,
} from '../scripts/v1-routes.mts';
import {
  INTENDED_MERGES,
  REPROBE_DELAYS_MS,
  collapsedRoutes,
  isShippedPage,
  probe,
  probeAll,
} from '../scripts/verify-route-matrix.mts';
import { isRecord } from '../lib/object-guards.ts';

const readConfig = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(`../config/${name}`, import.meta.url), 'utf8'));
const isUnknownArray = (value: unknown): value is unknown[] => Array.isArray(value);
const isRouteManifest = (value: unknown): value is { routes: string[] } =>
  isRecord(value) && isUnknownArray(value.routes) && value.routes.every((route) => typeof route === 'string');

test('route probe recovers from two transport timeouts and closes the successful response', async () => {
  let requests = 0;
  let bodyCanceled = false;
  const result = await probe(
    {
      source: '/document-api/reference/footnotes/get',
      kind: 'v2',
      destination: '/document-api/reference/footnotes/get/',
    },
    {
      probeOrigin: 'https://docs.example.test',
      retryDelayMs: 0,
      fetchImpl: async () => {
        requests++;
        if (requests < 3) throw new Error('The operation was aborted due to timeout');
        return {
          status: 200,
          url: 'https://docs.example.test/document-api/reference/footnotes/get/',
          body: {
            cancel: async () => {
              bodyCanceled = true;
            },
          },
        };
      },
    },
  );

  assert.equal(requests, 3);
  assert.equal(bodyCanceled, true);
  assert.equal(result.failure, undefined);
});

test('route probe reports a transport timeout that persists across every attempt', async () => {
  let requests = 0;
  const result = await probe(
    {
      source: '/document-api/reference/footnotes/get',
      kind: 'v2',
      destination: '/document-api/reference/footnotes/get/',
    },
    {
      probeOrigin: 'https://docs.example.test',
      retryDelayMs: 0,
      fetchImpl: async () => {
        requests++;
        throw new Error('The operation was aborted due to timeout');
      },
    },
  );

  assert.equal(requests, 3);
  assert.match(result.failure ?? '', /^request failed: /u);
});

test('route probe retries a server error and passes when the page then loads', async () => {
  let requests = 0;
  const result = await probe(
    { source: '/document-api/reference/lists/join', kind: 'v2', destination: '/document-api/reference/lists/join/' },
    {
      probeOrigin: 'https://docs.example.test',
      retryDelayMs: 0,
      fetchImpl: async () => {
        requests++;
        return {
          status: requests === 1 ? 500 : 200,
          url: 'https://docs.example.test/document-api/reference/lists/join/',
          body: null,
        };
      },
    },
  );

  assert.equal(requests, 2);
  assert.equal(result.failure, undefined);
});

test('route probe reports a server error that persists across every attempt', async () => {
  let requests = 0;
  const result = await probe(
    { source: '/document-api/reference/lists/join', kind: 'v2', destination: '/document-api/reference/lists/join/' },
    {
      probeOrigin: 'https://docs.example.test',
      retryDelayMs: 0,
      fetchImpl: async () => {
        requests++;
        return { status: 500, url: 'https://docs.example.test/document-api/reference/lists/join/', body: null };
      },
    },
  );

  assert.equal(requests, 3);
  assert.equal(result.failure, 'final status 500');
});

test('route probe reports a missing page without retrying it', async () => {
  let requests = 0;
  const result = await probe(
    { source: '/document-api/reference/lists/join', kind: 'v2', destination: '/document-api/reference/lists/join/' },
    {
      probeOrigin: 'https://docs.example.test',
      retryDelayMs: 0,
      fetchImpl: async () => {
        requests++;
        return { status: 404, url: 'https://docs.example.test/document-api/reference/lists/join/', body: null };
      },
    },
  );

  assert.equal(requests, 1);
  assert.equal(result.failure, 'final status 404');
});

const shippedRoute = {
  source: '/document-api/reference/content-controls/get',
  kind: 'v2',
  destination: '/document-api/reference/content-controls/get/',
};

test('a shipped page that answers 404 once is probed again after the first pass and passes, with the re-probe recorded', async () => {
  let requests = 0;
  const sleeps: number[] = [];
  const [result] = await probeAll([shippedRoute], {
    probeOrigin: 'https://docs.example.test',
    retryDelayMs: 0,
    isShipped: () => true,
    sleep: async (ms) => sleeps.push(ms),
    fetchImpl: async () => {
      requests++;
      return requests === 1
        ? { status: 404, url: 'https://docs.example.test/document-api/reference/content-controls/get', body: null }
        : { status: 200, url: 'https://docs.example.test/document-api/reference/content-controls/get/', body: null };
    },
  });

  assert.equal(requests, 2);
  assert.deepEqual(sleeps, [5_000]);
  assert.equal(result.failure, undefined);
  assert.deepEqual(result.reprobes, [{ afterMs: 5_000, failure: undefined }]);
});

test('a shipped page that answers 404 through the 5, 10 and 20 second re-probes passes on the 45 second one', async () => {
  let requests = 0;
  const sleeps: number[] = [];
  const [result] = await probeAll([shippedRoute], {
    probeOrigin: 'https://docs.example.test',
    retryDelayMs: 0,
    isShipped: () => true,
    sleep: async (ms) => sleeps.push(ms),
    fetchImpl: async () => {
      requests++;
      return requests <= 4
        ? { status: 404, url: 'https://docs.example.test/document-api/reference/content-controls/get', body: null }
        : { status: 200, url: 'https://docs.example.test/document-api/reference/content-controls/get/', body: null };
    },
  });

  assert.equal(requests, 5);
  assert.deepEqual(sleeps, [5_000, 10_000, 20_000, 45_000]);
  assert.equal(result.failure, undefined);
  assert.deepEqual(
    result.reprobes?.map(({ afterMs, failure }) => [afterMs, failure]),
    [
      [5_000, 'final status 404'],
      [10_000, 'final status 404'],
      [20_000, 'final status 404'],
      [45_000, undefined],
    ],
  );
});

test('a shipped page that keeps answering 404 fails after the 5, 10, 20 and 45 second re-probes', async () => {
  let requests = 0;
  const sleeps: number[] = [];
  const [result] = await probeAll([shippedRoute], {
    probeOrigin: 'https://docs.example.test',
    retryDelayMs: 0,
    isShipped: () => true,
    sleep: async (ms) => sleeps.push(ms),
    fetchImpl: async () => {
      requests++;
      return { status: 404, url: 'https://docs.example.test/document-api/reference/content-controls/get', body: null };
    },
  });

  assert.deepEqual(REPROBE_DELAYS_MS, [5_000, 10_000, 20_000, 45_000]);
  assert.deepEqual(sleeps, REPROBE_DELAYS_MS);
  assert.equal(requests, 5);
  assert.equal(result.failure, 'final status 404');
  assert.deepEqual(
    result.reprobes?.map(({ afterMs, failure }) => [afterMs, failure]),
    REPROBE_DELAYS_MS.map((afterMs) => [afterMs, 'final status 404']),
  );
});

test('every failing shipped page shares the same four waits, however many batches they fall in', async () => {
  const targets = Array.from({ length: 47 * 12 }, (_, index) => ({
    source: `/document-api/reference/page-${index}`,
    kind: 'v2',
    destination: `/document-api/reference/page-${index}/`,
  }));
  const sleeps: number[] = [];
  const results = await probeAll(targets, {
    probeOrigin: 'https://docs.example.test',
    retryDelayMs: 0,
    isShipped: () => true,
    sleep: async (ms) => sleeps.push(ms),
    fetchImpl: async (input) => ({ status: input.endsWith('0') ? 404 : 200, url: `${input}/`, body: null }),
  });

  assert.deepEqual(sleeps, REPROBE_DELAYS_MS);
  assert.equal(results.filter((result) => result.failure).length, 57);
  assert.equal(results.filter((result) => result.reprobes).length, 57);
});

test('a page the build did not ship, a wrong destination and an unshipped server error fail without a re-probe', async () => {
  const sleeps: number[] = [];
  const shippedChecks: string[] = [];
  const results = await probeAll(
    [
      { source: '/document-api/reference/lists/join', kind: 'v2', destination: '/document-api/reference/lists/join/' },
      {
        source: '/document-api/reference/footnotes/get',
        kind: 'v2',
        destination: '/document-api/reference/footnotes/get/',
      },
    ],
    {
      probeOrigin: 'https://docs.example.test',
      retryDelayMs: 0,
      isShipped: (path) => {
        shippedChecks.push(path);
        return path.includes('footnotes');
      },
      sleep: async (ms) => sleeps.push(ms),
      fetchImpl: async (input) =>
        input.includes('lists')
          ? { status: 404, url: `${input}/`, body: null }
          : { status: 200, url: 'https://docs.example.test/', body: null },
    },
  );

  assert.deepEqual(sleeps, []);
  assert.deepEqual(shippedChecks, ['/document-api/reference/lists/join/']);
  assert.deepEqual(
    results.map(({ failure, reprobes }) => [failure, reprobes]),
    [
      ['final status 404', undefined],
      ['expected /document-api/reference/footnotes/get/', undefined],
    ],
  );
});

test('a shipped page is an index.html or a direct file in the deployed artifact', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'docs-out-'));
  try {
    await mkdir(join(directory, 'document-api/reference/content-controls/get'), { recursive: true });
    await writeFile(join(directory, 'document-api/reference/content-controls/get/index.html'), '<html></html>');
    assert.equal(isShippedPage('/document-api/reference/content-controls/get/', directory), true);
    assert.equal(isShippedPage('/document-api/reference/content-controls/set-type/', directory), false);
    await mkdir(join(directory, 'md/editor'), { recursive: true });
    await writeFile(join(directory, 'md/editor/dialogs-and-surfaces.md'), '# Dialogs');
    await writeFile(join(directory, 'llms.txt'), '# SuperDoc');
    assert.equal(isShippedPage('/md/editor/dialogs-and-surfaces.md', directory), true);
    assert.equal(isShippedPage('/llms.txt', directory), true);
    assert.equal(isShippedPage('/md/editor/missing.md', directory), false);
    assert.equal(isShippedPage('/md/editor', directory), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('route probe reports a wrong destination without retrying it', async () => {
  let requests = 0;
  const result = await probe(
    {
      source: '/document-api/reference/footnotes/get',
      kind: 'v2',
      destination: '/document-api/reference/footnotes/get/',
    },
    {
      probeOrigin: 'https://docs.example.test',
      fetchImpl: async () => {
        requests++;
        return { status: 200, url: 'https://docs.example.test/', body: null };
      },
    },
  );

  assert.equal(requests, 1);
  assert.equal(result.failure, 'expected /document-api/reference/footnotes/get/');
});

async function writeManifestFixture(
  directory: string,
  { redirects = [], redirectPatterns = [] }: { redirects?: V1Redirect[]; redirectPatterns?: V1Redirect[] } = {},
) {
  const manifestPath = join(directory, 'v1-manifest.json');
  await writeFile(
    manifestPath,
    JSON.stringify({
      capture: {
        capturedFrom: 'https://docs.superdoc.dev',
        capturedAt: '2026-07-30',
        sourceRepository: 'https://github.com/superdoc/orbit',
        sourceCommit: '0000000000000000000000000000000000000000',
        sourcePath: 'superdoc/public/apps/docs',
        archiveOrigin: archiveHost,
      },
      live: ['/legacy/guide'],
      dead: [],
      candidates: ['/legacy/guide'],
      redirects,
      redirectPatterns,
    }),
  );
  return manifestPath;
}

test('every URL the V1 archive answers has exactly one disposition', async () => {
  const [manifest, dispositionConfig, routeManifest] = await Promise.all([
    readV1Manifest(),
    readConfig('v1-dispositions.json'),
    readConfig('routes.json'),
  ]);
  assert.ok(isRouteManifest(routeManifest));

  const problems = validateDispositions({
    manifest,
    dispositions: parseDispositions(dispositionConfig),
    v2Routes: new Set(routeManifest.routes.map((route) => route.replace(/\/$/u, ''))),
    shippedLinks: await collectShippedLinks(['packages', 'apps/cli', 'apps/mcp', 'apps/vscode-ext']),
  });

  assert.deepEqual(problems, []);
});

test('routes the migrated V1 fonts guide to its V2 replacement', async () => {
  const dispositions = parseDispositions(await readConfig('v1-dispositions.json'));

  assert.deepEqual(dispositions.get('/getting-started/fonts'), {
    source: '/getting-started/fonts',
    kind: 'v2',
    destination: '/editor/fonts/',
    reason: undefined,
  });
});

test('reports a released-package link that no rule would answer', async () => {
  const [manifest, dispositionConfig, routeManifest] = await Promise.all([
    readV1Manifest(),
    readConfig('v1-dispositions.json'),
    readConfig('routes.json'),
  ]);
  assert.ok(isRouteManifest(routeManifest));

  const problems = validateDispositions({
    manifest: { ...manifest, live: [] },
    dispositions: parseDispositions(dispositionConfig),
    v2Routes: new Set(routeManifest.routes.map((route) => route.replace(/\/$/u, ''))),
    shippedLinks: ['/a-guide-that-never-existed'],
  });

  assert.deepEqual(problems, [
    'Released packages link to a route with no V2 page or V1 disposition: /a-guide-that-never-existed',
  ]);
});

test('accepts a released-package link that resolves directly to a V2 page', () => {
  const problems = validateDispositions({
    manifest: { live: [], dead: [], redirectPatterns: [] },
    dispositions: new Map(),
    v2Routes: new Set(['/editor/quickstart']),
    shippedLinks: ['/editor/quickstart'],
  });

  assert.deepEqual(problems, []);
});

test('accepts the Markdown copy of a V2 page and reports one for a missing page', () => {
  const problems = validateDispositions({
    manifest: { live: [], dead: [], redirectPatterns: [] },
    dispositions: new Map(),
    v2Routes: new Set(['/editor/quickstart']),
    shippedLinks: ['/md/editor/quickstart.md', '/md/editor/a-page-that-never-existed.md', '/md'],
  });

  assert.deepEqual(problems, [
    'Released packages link to a route with no V2 page or V1 disposition: /md/editor/a-page-that-never-existed.md',
    'Released packages link to a route with no V2 page or V1 disposition: /md',
  ]);
});

test('reads a released-package link as the route it names', () => {
  assert.equal(shippedLinkRoute('https://docs.superdoc.dev/llms.txt.'), '/llms.txt');
  assert.equal(shippedLinkRoute('https://docs.superdoc.dev/editor/quickstart/#install'), '/editor/quickstart');
  assert.equal(shippedLinkRoute('https://docs.superdoc.dev/md/editor/quickstart.md?raw=1'), '/md/editor/quickstart.md');
  assert.equal(shippedLinkRoute('https://docs.superdoc.dev/md/<page>.md'), undefined);
  assert.equal(
    shippedLinkRoute('https://docs.superdoc.dev/a-guide-that-never-existed.'),
    '/a-guide-that-never-existed',
  );
});

test('scans a Markdown autolink as its route and skips a link template', () => {
  const text = [
    'See <https://docs.superdoc.dev/a-guide-that-never-existed>.',
    'Every page has a copy at `https://docs.superdoc.dev/md/<page>.md`.',
    'Start at [the index](https://docs.superdoc.dev/llms.txt).',
    '<a href="#">https://docs.superdoc.dev/a-guide-in-link-text</a>',
    '| https://docs.superdoc.dev/a-guide-in-a-cell<br>next |',
  ].join('\n');
  const routes = [...text.matchAll(new RegExp(shippedLinkPattern, 'gu'))].map(([link]) => shippedLinkRoute(link));

  assert.deepEqual(routes, [
    '/a-guide-that-never-existed',
    undefined,
    '/llms.txt',
    '/a-guide-in-link-text',
    '/a-guide-in-a-cell',
  ]);
});

test('translates Mintlify patterns into Cloudflare splats', () => {
  assert.deepEqual(toCloudflarePattern({ source: '/modules/:path*', destination: '/editor/built-in-ui/:path*' }), {
    source: '/modules/*',
    destination: '/editor/built-in-ui/:splat',
  });
});

test('orders redirect rules so the most specific pattern wins', async () => {
  const manifest = await readV1Manifest();
  const dispositions = parseDispositions(await readConfig('v1-dispositions.json'));
  const rules = renderDispositionRedirects(
    dispositions,
    manifest.redirectPatterns,
    resolveTerminalPaths(manifest.redirects),
  )
    .split('\n')
    .map((line) => {
      const [source, destination, status] = line.split(' ');
      return { source, destination, status };
    });

  const firstMatch = (path: string) =>
    rules.find((rule) =>
      rule.source.endsWith('/*') ? path.startsWith(rule.source.slice(0, -1)) : rule.source === path,
    );
  const resolve = (path: string) => {
    const rule = firstMatch(path);
    if (!rule) return undefined;
    return rule.destination.replace(':splat', path.slice(rule.source.length - 1));
  };

  assert.equal(resolve('/core/superdoc/configuration'), 'https://docs-v1.superdoc.dev/editor/superdoc/configuration');
  assert.equal(
    resolve('/modules/collaboration/overview'),
    'https://docs-v1.superdoc.dev/editor/collaboration/overview',
  );
  assert.equal(resolve('/modules/toolbar'), 'https://docs-v1.superdoc.dev/editor/built-in-ui/toolbar');

  const patternIndex = (source: string) => rules.findIndex((rule) => rule.source === source);
  assert.ok(
    patternIndex('/modules/collaboration/*') < patternIndex('/modules/*'),
    'the narrower pattern must come first',
  );
});

test('emits both slash variants and stays inside the Cloudflare rule limit', async () => {
  const manifest = await readV1Manifest();
  const dispositions = parseDispositions(await readConfig('v1-dispositions.json'));
  const rules = renderDispositionRedirects(
    dispositions,
    manifest.redirectPatterns,
    resolveTerminalPaths(manifest.redirects),
  ).split('\n');

  assert.ok(rules.some((rule) => rule.startsWith('/getting-started/quickstart ')));
  assert.ok(rules.some((rule) => rule.startsWith('/getting-started/quickstart/ ')));
  assert.ok(rules.length <= 2000, `redirect output must fit the Cloudflare limit, got ${rules.length}`);
});

test('refuses a disposition for a URL the site never answered', async () => {
  const manifest = await readV1Manifest();
  const problems = validateDispositions({
    manifest: { ...manifest, live: [], dead: ['/document-api/reference/export'] },
    dispositions: parseDispositions({
      dispositions: [{ source: '/document-api/reference/export', kind: 'archive' }],
    }),
    v2Routes: new Set(),
  });

  assert.deepEqual(problems, ['Disposition for a V1 route the site does not answer: /document-api/reference/export']);
});

test('resolves V1 redirect chains to their terminal destination', () => {
  const terminal = resolveTerminalPaths([
    { source: '/a', destination: '/b' },
    { source: '/b', destination: '/c' },
    { source: '/loop', destination: '/loop' },
    { source: '/anchored', destination: '/target#section' },
  ]);

  assert.equal(terminal.get('/a'), '/c');
  assert.equal(terminal.get('/b'), '/c');
  assert.equal(terminal.get('/loop'), '/loop');
  assert.equal(terminal.get('/anchored'), '/target#section');
});

test('writes the V1 rules into the redirect file the deployment serves', async (t) => {
  const outputDirectory = await mkdtemp(join(tmpdir(), 'superdoc-v1-redirects-'));
  t.after(() => rm(outputDirectory, { force: true, recursive: true }));
  const dispositionsPath = join(outputDirectory, 'dispositions.json');
  const manifestPath = await writeManifestFixture(outputDirectory);

  await writeFile(join(outputDirectory, '_redirects'), '/docs/old/ /docs/new/ 301\n');
  await writeFile(dispositionsPath, JSON.stringify({ dispositions: [{ source: '/legacy/guide', kind: 'archive' }] }));

  const result = await appendDispositionRedirects({ dispositionsPath, outputDirectory, manifestPath });
  const written = await readFile(join(outputDirectory, '_redirects'), 'utf8');

  assert.match(written, /^\/docs\/old\/ \/docs\/new\/ 301$/mu);
  assert.match(written, /^\/legacy\/guide https:\/\/docs-v1\.superdoc\.dev\/legacy\/guide 302$/mu);
  assert.equal(result.v1RuleCount, 2);
  assert.equal(result.totalRuleCount, 3);
});

test('refuses to overwrite a rule the V2 tooling already generated', async (t) => {
  const outputDirectory = await mkdtemp(join(tmpdir(), 'superdoc-v1-redirects-'));
  t.after(() => rm(outputDirectory, { force: true, recursive: true }));
  const dispositionsPath = join(outputDirectory, 'dispositions.json');
  const manifestPath = await writeManifestFixture(outputDirectory);

  await writeFile(join(outputDirectory, '_redirects'), '/legacy/guide /docs/guide/ 301\n');
  await writeFile(dispositionsPath, JSON.stringify({ dispositions: [{ source: '/legacy/guide', kind: 'archive' }] }));

  await assert.rejects(
    appendDispositionRedirects({ dispositionsPath, outputDirectory, manifestPath }),
    /collide with rules the V2 tooling already generated[\s\S]*\/legacy\/guide/u,
  );
});

test('drops a V1 rule the V2 tooling already generated identically', async (t) => {
  const outputDirectory = await mkdtemp(join(tmpdir(), 'superdoc-v1-redirects-'));
  t.after(() => rm(outputDirectory, { force: true, recursive: true }));
  const dispositionsPath = join(outputDirectory, 'dispositions.json');
  const manifestPath = await writeManifestFixture(outputDirectory);

  await writeFile(join(outputDirectory, '_redirects'), '/docs/old /docs/new/ 301\n/docs/old/ /docs/new/ 301\n');
  await writeFile(
    dispositionsPath,
    JSON.stringify({ dispositions: [{ source: '/docs/old', kind: 'v2', destination: '/docs/new/' }] }),
  );

  const result = await appendDispositionRedirects({ dispositionsPath, outputDirectory, manifestPath });
  const written = await readFile(join(outputDirectory, '_redirects'), 'utf8');

  assert.equal(result.v1RuleCount, 0);
  assert.equal(result.totalRuleCount, 2);
  assert.equal(written.match(/^\/docs\/old\/ /gmu)?.length, 1);
});

test('propagates a failed package scan instead of reporting no links', async () => {
  await assert.rejects(collectShippedLinks(['no-such-directory']), /these paths do not exist/u);
  assert.ok((await collectShippedLinks(['packages'])).length > 0);
});

test('keeps a more specific V1 redirect that its wildcard would get wrong', async () => {
  const manifest = await readV1Manifest();
  const dispositions = parseDispositions(await readConfig('v1-dispositions.json'));
  const rules = renderDispositionRedirects(
    dispositions,
    manifest.redirectPatterns,
    resolveTerminalPaths(manifest.redirects),
  ).split('\n');

  assert.ok(
    rules.includes(
      '/modules/collaboration/backend https://docs-v1.superdoc.dev/editor/collaboration/configuration 302',
    ),
    'the specific redirect survives its wildcard',
  );

  assert.ok(!rules.some((rule) => rule.startsWith('/modules/toolbar ')));
});

test('a retired route is refused rather than redirected', async () => {
  const dispositions = parseDispositions({
    dispositions: [
      { source: '/a-guide-nothing-replaces', kind: 'retired', reason: 'superseded with no equivalent page' },
    ],
  });

  assert.deepEqual(renderDispositionRedirects(dispositions).split('\n').filter(Boolean), []);

  assert.throws(
    () => parseDispositions({ dispositions: [{ source: '/x', kind: 'retired' }] }),
    /must explain why \/x was retired/u,
  );
});

test('the frozen manifest records where it came from and where those URLs now resolve', async () => {
  const manifest = await readV1Manifest();

  assert.equal(manifest.capture.sourcePath, 'superdoc/public/apps/docs');
  assert.equal(manifest.capture.sourceRepository, 'https://github.com/superdoc/orbit');
  assert.equal(manifest.capture.archiveOrigin, archiveHost);
  assert.match(manifest.capture.sourceCommit, /^[0-9a-f]{40}$/u);
  assert.ok(manifest.live.length > 0);

  assert.deepEqual(validateManifest({ ...manifest, live: [] }), [
    'live must not be empty; V1 answered routes and an empty capture would silently pass every check.',
  ]);
  assert.deepEqual(validateManifest({ ...manifest, capture: { ...manifest.capture, sourceCommit: '' } }), [
    'capture.sourceCommit must be recorded so the capture stays reproducible.',
  ]);
  assert.deepEqual(
    validateManifest({ ...manifest, capture: { ...manifest.capture, archiveOrigin: 'https://x.dev' } }),
    [`capture.archiveOrigin must match the archive host this app redirects to: ${archiveHost}`],
  );
});

test('the frozen manifest agrees with itself about what was crawled', async () => {
  const manifest = await readV1Manifest();

  assert.deepEqual(validateManifestConsistency(manifest), []);
  assert.deepEqual(
    validateManifestConsistency({ ...manifest, candidates: [...manifest.candidates, '/invented-by-hand'] }),
    ['Inventoried but never crawled, so nothing knows whether V1 answers it: /invented-by-hand'],
  );
  assert.deepEqual(validateManifestConsistency({ ...manifest, live: [...manifest.live, '/never-inventoried'] }), [
    'Crawled but not in the inventory that produced the crawl: /never-inventoried',
  ]);
});

test('generates the same redirect file however often it runs', async (t) => {
  const outputDirectory = await mkdtemp(join(tmpdir(), 'superdoc-v1-redirects-'));
  t.after(() => rm(outputDirectory, { force: true, recursive: true }));
  const dispositionsPath = join(outputDirectory, 'dispositions.json');
  const manifestPath = await writeManifestFixture(outputDirectory);

  await writeFile(join(outputDirectory, '_redirects'), '/docs/old/ /docs/new/ 301\n');
  await writeFile(
    dispositionsPath,
    JSON.stringify({
      dispositions: [
        { source: '/legacy/guide', kind: 'archive' },
        { source: '/legacy/moved', kind: 'v2', destination: '/docs/new/' },
      ],
    }),
  );

  const first = await appendDispositionRedirects({ dispositionsPath, outputDirectory, manifestPath });
  const afterFirst = await readFile(join(outputDirectory, '_redirects'), 'utf8');
  const second = await appendDispositionRedirects({ dispositionsPath, outputDirectory, manifestPath });
  const afterSecond = await readFile(join(outputDirectory, '_redirects'), 'utf8');

  assert.equal(afterFirst, afterSecond);
  assert.deepEqual(first, second);
  assert.match(afterSecond, /^\/docs\/old\/ \/docs\/new\/ 301$/mu);
});

test('replaces a V1 section written under the previous generator name', async (t) => {
  const outputDirectory = await mkdtemp(join(tmpdir(), 'superdoc-v1-redirects-'));
  t.after(() => rm(outputDirectory, { force: true, recursive: true }));
  const dispositionsPath = join(outputDirectory, 'dispositions.json');
  const manifestPath = await writeManifestFixture(outputDirectory);

  await writeFile(
    join(outputDirectory, '_redirects'),
    [
      '/docs/old/ /docs/new/ 301',
      '# V1 route dispositions -- generated by scripts/v1-routes.mjs',
      '/legacy/guide /docs/old/ 301',
      '',
    ].join('\n'),
  );
  await writeFile(dispositionsPath, JSON.stringify({ dispositions: [{ source: '/legacy/guide', kind: 'archive' }] }));

  const result = await appendDispositionRedirects({ dispositionsPath, outputDirectory, manifestPath });
  const written = await readFile(join(outputDirectory, '_redirects'), 'utf8');

  assert.equal(result.totalRuleCount, 3);
  assert.doesNotMatch(written, /v1-routes\.mjs|^\/legacy\/guide \/docs\/old\/ 301$/mu);
  assert.match(written, /^\/docs\/old\/ \/docs\/new\/ 301$/mu);
  assert.match(written, /^\/legacy\/guide https:\/\/docs-v1\.superdoc\.dev\/legacy\/guide 302$/mu);
});

test('requires V2 destinations to be the route the export actually serves', async () => {
  assert.throws(
    () => parseDispositions({ dispositions: [{ source: '/old', kind: 'v2', destination: '/docs/new' }] }),
    /must be a canonical V2 route ending in a slash/u,
  );
  assert.doesNotThrow(() =>
    parseDispositions({ dispositions: [{ source: '/old', kind: 'v2', destination: '/docs/new/' }] }),
  );

  const registry = await readConfig('v1-dispositions.json');
  assert.ok(isRecord(registry) && isUnknownArray(registry.dispositions));
  const uncanonical = registry.dispositions.filter(
    (entry) =>
      isRecord(entry) &&
      entry.kind === 'v2' &&
      entry.destination !== '/' &&
      (typeof entry.destination !== 'string' || !entry.destination.endsWith('/')),
  );
  assert.deepEqual(uncanonical, []);
});

test('serves a same-path replacement directly instead of redirecting to itself', () => {
  const dispositions = parseDispositions({
    dispositions: [
      { source: '/document-api/reference', kind: 'v2', destination: '/document-api/reference/' },
      { source: '/getting-started/quickstart', kind: 'v2', destination: '/editor/quickstart/' },
    ],
  });

  const rules = renderDispositionRedirects(dispositions).split('\n').filter(Boolean);

  assert.deepEqual(rules, [
    '/getting-started/quickstart /editor/quickstart/ 301',
    '/getting-started/quickstart/ /editor/quickstart/ 301',
  ]);
});

test('suppresses same-path rules across the whole shipped registry', async () => {
  const dispositions = parseDispositions(await readConfig('v1-dispositions.json'));
  const rules = new Set(
    renderDispositionRedirects(dispositions)
      .split('\n')
      .filter(Boolean)
      .map((rule) => rule.split(' ')[0]),
  );

  const samePath = [...dispositions.values()].filter(
    (entry) => entry.kind === 'v2' && entry.destination === `${entry.source}/`,
  );
  assert.ok(samePath.length > 400, `expected the bulk of the registry to be same-path, got ${samePath.length}`);
  for (const { source } of samePath) {
    assert.ok(!rules.has(source), `same-path replacement must not emit a rule: ${source}`);
    assert.ok(!rules.has(`${source}/`), `same-path replacement must not emit a slash variant: ${source}/`);
  }
});

test('the deployed-route verifier accepts the intended setup-page merge and nothing wider', () => {
  const origin = 'https://example.pages.dev';
  const landed = (path: string) => `${origin}${path}/`;

  const setup = '/editor/custom-ui/controller-setup';

  assert.deepEqual(INTENDED_MERGES.get(setup), [setup, '/editor/custom-ui/react-setup']);

  const merged = [
    { source: setup, kind: 'v2', landed: landed(setup) },
    { source: '/editor/custom-ui/react-setup', kind: 'v2', landed: landed(setup) },
  ];
  assert.deepEqual(collapsedRoutes(merged), []);

  const widened = [...merged, { source: '/editor/custom-ui/vue-setup', kind: 'v2', landed: landed(setup) }];
  assert.equal(collapsedRoutes(widened).length, 1);
});
