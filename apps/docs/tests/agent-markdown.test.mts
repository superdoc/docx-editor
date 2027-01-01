import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onRequest } from '../functions/_middleware.ts';
import { markdownPathFor, prefersMarkdown } from '../lib/agent-markdown.ts';
import {
  endpointRule,
  pageSectionRules,
  parseFunctionRoutes,
  parsePageRoutes,
  staticFileRules,
  withPageSections,
} from '../scripts/function-routes.mts';

const browserAccept = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';
const markdownBody = '# Open and edit your first DOCX\n';
const htmlBody = '<!doctype html><title>Quickstart</title>';

type Call = { kind: 'asset' | 'next'; url?: string };

function run(
  path: string,
  init: RequestInit = {},
  assets: Record<string, string> = { '/md/editor/quickstart.md': markdownBody },
) {
  const calls: Call[] = [];
  const request = new Request(`https://preview.superdoc-docs-next.pages.dev${path}`, init);
  const response = onRequest({
    request,
    env: {
      ASSETS: {
        async fetch(input) {
          const url = new URL(input instanceof Request ? input.url : input.toString());
          calls.push({ kind: 'asset', url: url.pathname });
          const body = assets[url.pathname];
          return body === undefined ? new Response('Not found', { status: 404 }) : new Response(body);
        },
      },
    },
    async next() {
      calls.push({ kind: 'next' });
      return new Response(htmlBody, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', Vary: 'Accept-Encoding' },
      });
    },
  });
  return { response, calls };
}

test('prefers Markdown only when the client ranks it at least as high as HTML', () => {
  assert.equal(prefersMarkdown('text/markdown'), true);
  assert.equal(prefersMarkdown('text/markdown, text/html;q=0.9, */*;q=0.1'), true);
  assert.equal(prefersMarkdown('text/html, text/markdown'), true);
  assert.equal(prefersMarkdown('text/x-markdown'), true);
  assert.equal(prefersMarkdown('text/html, text/markdown;q=0.5'), false);
  assert.equal(prefersMarkdown('text/markdown;q=0'), false);
  assert.equal(prefersMarkdown(browserAccept), false);
  assert.equal(prefersMarkdown('*/*'), false);
  assert.equal(prefersMarkdown(null), false);
});

test('maps a page path to its Markdown twin and the home page to llms.txt', () => {
  assert.equal(markdownPathFor('/'), '/llms.txt');
  assert.equal(markdownPathFor('/editor/quickstart/'), '/md/editor/quickstart.md');
  assert.equal(markdownPathFor('/editor/quickstart'), '/md/editor/quickstart.md');
  assert.equal(markdownPathFor('/editor/'), '/md/editor.md');
  assert.equal(markdownPathFor('/_next/static/chunks/app.js'), undefined);
  assert.equal(markdownPathFor('/md/editor/quickstart.md'), undefined);
  assert.equal(markdownPathFor('/api/search.json'), undefined);
  assert.equal(markdownPathFor('/editor/__next._tree.txt'), undefined);
});

test('serves the Markdown twin to an agent that asks for Markdown', async () => {
  const { response, calls } = run('/editor/quickstart/', { headers: { Accept: 'text/markdown, text/html;q=0.9' } });
  const served = await response;

  assert.equal(served.status, 200);
  assert.equal(served.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
  assert.equal(served.headers.get('Vary'), 'Accept');
  assert.equal(served.headers.get('Link'), '<https://docs.superdoc.dev/editor/quickstart/>; rel="canonical"');
  assert.equal(await served.text(), markdownBody);
  assert.deepEqual(calls, [{ kind: 'asset', url: '/md/editor/quickstart.md' }]);
});

test('points the canonical link at the slashed page URL when the request has no trailing slash', async () => {
  const served = await run('/editor/quickstart', { headers: { Accept: 'text/markdown' } }).response;

  assert.equal(served.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
  assert.equal(served.headers.get('Link'), '<https://docs.superdoc.dev/editor/quickstart/>; rel="canonical"');
});

test('answers a HEAD request for Markdown without a body', async () => {
  const served = await run('/editor/quickstart/', { method: 'HEAD', headers: { Accept: 'text/markdown' } }).response;

  assert.equal(served.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
  assert.equal(await served.text(), '');
});

test('serves llms.txt as the Markdown home page', async () => {
  const served = await run('/', { headers: { Accept: 'text/markdown' } }, { '/llms.txt': '# SuperDoc\n' }).response;

  assert.equal(served.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
  assert.equal(await served.text(), '# SuperDoc\n');
});

test('serves browsers the HTML page and tells caches the response depends on Accept', async () => {
  const { response, calls } = run('/editor/quickstart/', { headers: { Accept: browserAccept } });
  const served = await response;

  assert.equal(await served.text(), htmlBody);
  assert.equal(served.headers.get('Vary'), 'Accept-Encoding, Accept');
  assert.deepEqual(calls, [{ kind: 'next' }]);
});

test('falls back to HTML when a page has no Markdown twin', async () => {
  const { response, calls } = run('/changelog/', { headers: { Accept: 'text/markdown' } });
  const served = await response;

  assert.equal(await served.text(), htmlBody);
  assert.deepEqual(calls, [{ kind: 'asset', url: '/md/changelog.md' }, { kind: 'next' }]);
});

test('leaves requests other than GET and HEAD untouched', async () => {
  const { response, calls } = run('/editor/quickstart/', { method: 'POST', headers: { Accept: 'text/markdown' } });
  const served = await response;

  assert.equal(served.headers.get('Vary'), 'Accept-Encoding');
  assert.deepEqual(calls, [{ kind: 'next' }]);
});

test('maps function files to their endpoints and skips middleware', () => {
  assert.equal(endpointRule('api/github-stars.ts'), '/api/github-stars');
  assert.equal(endpointRule('api/index.ts'), '/api');
  assert.equal(endpointRule('_middleware.ts'), undefined);
  assert.equal(endpointRule('api/_middleware.ts'), undefined);
});

test('replaces the catch-all route with function endpoints and page sections', () => {
  const pageRoutes = ['/', '/editor/quickstart/', '/editor/', '/agents/mcp/connect/', '/changelog/'];
  const functionFiles = ['_middleware.ts', 'api/github-stars.ts'];

  assert.deepEqual(pageSectionRules(pageRoutes), ['/', '/agents/*', '/changelog/*', '/editor/*']);
  assert.deepEqual(withPageSections({ version: 1, include: ['/*'], exclude: [] }, pageRoutes, functionFiles).include, [
    '/api/github-stars',
    '/',
    '/agents/*',
    '/changelog/*',
    '/editor/*',
  ]);
});

test('keeps static files under page sections out of the function', () => {
  const sectionFiles = [
    'index.html',
    '__next._tree.txt',
    '__next.!KGFydGljbGVzKQ.$c$slug.txt',
    'release-cover.webp',
    'README',
  ];

  assert.deepEqual(staticFileRules(sectionFiles), ['/*.txt', '/*.webp']);
  assert.deepEqual(
    withPageSections({ version: 1, include: ['/*'], exclude: [] }, ['/changelog/'], [], sectionFiles).exclude,
    ['/*.txt', '/*.webp'],
  );
});

test('refuses a routes file over the Cloudflare Pages rule limit', () => {
  const pageRoutes = Array.from({ length: 100 }, (_, index) => `/section-${index}/page/`);

  assert.throws(
    () => withPageSections({ version: 1, include: [], exclude: [] }, pageRoutes, []),
    /Cloudflare Pages allows 100/u,
  );
});

test('keeps the keys Wrangler writes that the routes reader does not know', () => {
  const routes = parseFunctionRoutes({
    version: 1,
    description: 'Generated',
    include: ['/*'],
    exclude: [],
    future: true,
  });

  assert.deepEqual(withPageSections(routes, ['/editor/'], []), {
    version: 1,
    description: 'Generated',
    include: ['/', '/editor/*'],
    exclude: [],
    future: true,
  });
});

test('refuses a function routes file of the wrong shape', () => {
  const valid = { version: 1, include: [], exclude: [] };

  assert.throws(() => parseFunctionRoutes([]), /must hold an object/u);
  assert.throws(() => parseFunctionRoutes({ ...valid, version: '1' }), /numeric version/u);
  assert.throws(() => parseFunctionRoutes({ ...valid, include: ['/', 1] }), /include array of strings/u);
  assert.throws(() => parseFunctionRoutes({ ...valid, exclude: undefined }), /exclude array of strings/u);
  assert.throws(() => parseFunctionRoutes({ ...valid, description: 1 }), /description must be a string/u);
});

test('refuses a page routes file without a routes array of strings', () => {
  assert.deepEqual(parsePageRoutes({ routes: ['/editor/'] }), ['/editor/']);
  assert.throws(() => parsePageRoutes({ routes: '/editor/' }), /routes array of strings/u);
  assert.throws(() => parsePageRoutes(null), /routes array of strings/u);
});
