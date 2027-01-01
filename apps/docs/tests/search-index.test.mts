import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createSearchAPI, type AdvancedIndex } from 'fumadocs-core/search/server';
import { catalogSearchTag, createSearchClient } from '../lib/search-index.ts';

const realFetch = globalThis.fetch;
const indexPath = '/api/search.json';

afterEach(() => {
  globalThis.fetch = realFetch;
});

const quickstartPage: AdvancedIndex = {
  id: '/editor/quickstart/',
  title: 'Quickstart',
  url: '/editor/quickstart/',
  structuredData: {
    headings: [{ id: 'install', content: 'Install the editor' }],
    contents: [{ heading: 'install', content: 'Add comments to a document with the editor.' }],
  },
};

async function exportedIndex(pages: AdvancedIndex[] = [quickstartPage]): Promise<string> {
  const server = createSearchAPI('advanced', { indexes: pages, sort: { enabled: false } });
  return JSON.stringify(await server.export());
}

function respondInTurn(responses: Array<() => Promise<Response>>): { requests: string[] } {
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    const next = responses[requests.length - 1];
    if (!next) throw new Error(`Unexpected request ${requests.length} to ${String(input)}`);
    return next();
  };
  return { requests };
}

test('retries the index download after a network failure', async () => {
  const body = await exportedIndex();
  const { requests } = respondInTurn([
    async () => {
      throw new TypeError('network down');
    },
    async () => new Response(body, { headers: { 'Content-Type': 'application/json' } }),
  ]);
  const client = createSearchClient(indexPath);

  await assert.rejects(client.search('comments'), /network down/u);
  assert.equal(client.getIndexStatus(), 'failed');

  const results = await client.search('comments');

  assert.deepEqual(requests, [indexPath, indexPath]);
  assert.equal(client.getIndexStatus(), 'ready');
  assert.ok(results.some((result) => result.url === '/editor/quickstart/' && result.type === 'page'));
  assert.ok(results.some((result) => result.type === 'text' && /comments/u.test(result.content)));
});

test('retries the index download after an error response', async () => {
  const body = await exportedIndex();
  const { requests } = respondInTurn([
    async () => new Response('unavailable', { status: 503 }),
    async () => new Response(body),
  ]);
  const client = createSearchClient(indexPath);

  await assert.rejects(client.search('install'), /status 503/u);
  const results = await client.search('install');

  assert.equal(requests.length, 2);
  assert.ok(results.some((result) => result.type === 'heading'));
});

test('downloads the index once for preloads and repeated searches', async () => {
  const body = await exportedIndex();
  const { requests } = respondInTurn([async () => new Response(body)]);
  const client = createSearchClient(indexPath);

  client.preload();
  client.preload();
  await client.search('editor');
  const results = await client.search('nothing-matches-this');

  assert.equal(requests.length, 1);
  assert.deepEqual(results, []);
});

test('a failed preload leaves the next search free to retry', async () => {
  const body = await exportedIndex();
  const { requests } = respondInTurn([
    async () => new Response('missing', { status: 404 }),
    async () => new Response(body),
  ]);
  const client = createSearchClient(indexPath);

  client.preload();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const results = await client.search('quickstart');

  assert.equal(requests.length, 2);
  assert.ok(results.length > 0);
});

test('reports each index download state to subscribers, including a failed preload', async () => {
  const body = await exportedIndex();
  respondInTurn([async () => new Response('unavailable', { status: 503 }), async () => new Response(body)]);
  const client = createSearchClient(indexPath);
  const seen: string[] = [];
  const unsubscribe = client.subscribeToIndexStatus(() => seen.push(client.getIndexStatus()));

  assert.equal(client.getIndexStatus(), 'idle');
  client.preload();
  await new Promise((resolve) => setTimeout(resolve, 0));
  client.preload();
  await client.search('editor');
  unsubscribe();
  client.preload();

  assert.deepEqual(seen, ['loading', 'failed', 'loading', 'ready']);
});

test('ranks catalog pages after guides that match the same query', async () => {
  const catalogPage: AdvancedIndex = {
    id: '/editor/localization/interface-strings/',
    title: 'Interface strings',
    url: '/editor/localization/interface-strings/',
    tag: catalogSearchTag,
    structuredData: {
      headings: [{ id: 'comments', content: 'Comments' }],
      contents: [{ heading: 'comments', content: '`comments.add` · Add comments' }],
    },
  };
  const body = await exportedIndex([catalogPage, quickstartPage]);
  respondInTurn([async () => new Response(body)]);
  const client = createSearchClient(indexPath);

  const pages = (await client.search('comments'))
    .filter((result) => result.type === 'page')
    .map((result) => result.url);

  assert.deepEqual(pages, ['/editor/quickstart/', '/editor/localization/interface-strings/']);
});

test('keeps a matching catalog page when guides fill the result list', async () => {
  const guides: AdvancedIndex[] = Array.from({ length: 10 }, (_, page) => ({
    id: `/guide-${page}/`,
    title: `Comments guide ${page}`,
    url: `/guide-${page}/`,
    structuredData: {
      headings: [],
      contents: Array.from({ length: 8 }, (_, section) => ({
        heading: undefined,
        content: `Comments section ${section}`,
      })),
    },
  }));
  const catalogPage: AdvancedIndex = {
    id: '/catalog/',
    title: 'Catalog',
    url: '/catalog/',
    tag: catalogSearchTag,
    structuredData: { headings: [], contents: [{ heading: undefined, content: '`comments.add` · Add comments' }] },
  };
  const body = await exportedIndex([...guides, catalogPage]);
  respondInTurn([async () => new Response(body)]);
  const client = createSearchClient(indexPath);

  const results = await client.search('comments');

  assert.equal(results.length, 60);
  assert.equal(results.at(-2)?.url, '/catalog/');
  assert.equal(results.at(-2)?.type, 'page');
});

test('keeps a catalog page in relevance order when the query matches its title', async () => {
  const catalogPage: AdvancedIndex = {
    id: '/interface-strings/',
    title: 'Interface strings',
    url: '/interface-strings/',
    tag: catalogSearchTag,
    structuredData: { headings: [], contents: [{ heading: undefined, content: '`toolbar.bold` · Bold' }] },
  };
  const guidePage: AdvancedIndex = {
    id: '/localization/',
    title: 'Localization',
    url: '/localization/',
    structuredData: {
      headings: [],
      contents: [
        { heading: undefined, content: 'Every key is listed under interface strings, with more strings in recipes.' },
      ],
    },
  };
  const body = await exportedIndex([guidePage, catalogPage]);
  respondInTurn([async () => new Response(body)]);
  const client = createSearchClient(indexPath);

  const pages = (await client.search('Interface strings')).filter((result) => result.type === 'page');

  assert.equal(pages[0]?.url, '/interface-strings/');
});

test('leads with the entry that contains a long query word for word, past the per-page limit', async () => {
  const label = 'Name a place in this document to link to later.';
  const rows = Array.from({ length: 12 }, (_, row) => ({
    heading: undefined,
    content: `\`bookmark.other${row}\` · Name this place in the document · link it later`,
  }));
  const catalogPage: AdvancedIndex = {
    id: '/interface-strings/',
    title: 'Interface strings',
    url: '/interface-strings/',
    tag: catalogSearchTag,
    structuredData: {
      headings: [],
      contents: [...rows, { heading: undefined, content: `\`bookmark.description\` · ${label}` }],
    },
  };
  const body = await exportedIndex([quickstartPage, catalogPage]);
  respondInTurn([async () => new Response(body)]);
  const client = createSearchClient(indexPath);

  const results = await client.search(label);

  assert.equal(results[0]?.url, '/interface-strings/');
  assert.match(results[1]?.content ?? '', /bookmark\.description/u);
});

test('moves a catalog page after guides when the query matches only part of its title', async () => {
  const catalogPage: AdvancedIndex = {
    id: '/interface-strings/',
    title: 'Interface strings',
    url: '/interface-strings/',
    tag: catalogSearchTag,
    structuredData: {
      headings: [],
      contents: [{ heading: undefined, content: '`toolbar.bold` · Bold toolbar button' }],
    },
  };
  const guidePage: AdvancedIndex = {
    id: '/toolbar/',
    title: 'Configure the toolbar',
    url: '/toolbar/',
    structuredData: {
      headings: [],
      contents: [{ heading: undefined, content: 'The toolbar is part of the editor interface.' }],
    },
  };
  const body = await exportedIndex([catalogPage, guidePage]);
  respondInTurn([async () => new Response(body)]);
  const client = createSearchClient(indexPath);

  const pages = (await client.search('toolbar interface')).filter((result) => result.type === 'page');

  assert.deepEqual(
    pages.map((page) => page.url),
    ['/toolbar/', '/interface-strings/'],
  );
});

test('finds a label word for word even when the all-terms search would miss it', async () => {
  const label = 'Choose Text or Picture to add a watermark.';
  const catalogPage: AdvancedIndex = {
    id: '/interface-strings/',
    title: 'Interface strings',
    url: '/interface-strings/',
    tag: catalogSearchTag,
    structuredData: {
      headings: [],
      contents: [{ heading: undefined, content: `\`watermark.chooseTypeNotice\` · ${label}` }],
    },
  };
  const body = await exportedIndex([quickstartPage, catalogPage]);
  respondInTurn([async () => new Response(body)]);
  const client = createSearchClient(indexPath);

  const results = await client.search(label);

  assert.equal(results[0]?.url, '/interface-strings/');
  assert.match(results[1]?.content ?? '', /watermark\.chooseTypeNotice/u);
});

test('pins a long phrase only where it starts at a word boundary', async () => {
  const catalogPage: AdvancedIndex = {
    id: '/interface-strings/',
    title: 'Interface strings',
    url: '/interface-strings/',
    tag: catalogSearchTag,
    structuredData: {
      headings: [],
      contents: [{ heading: undefined, content: '`v.note` · Within a major version.' }],
    },
  };
  const guidePage: AdvancedIndex = {
    id: '/reference/',
    title: 'Localization reference',
    url: '/reference/',
    structuredData: {
      headings: [],
      contents: [{ heading: undefined, content: 'Keys only change in a major version of SuperDoc.' }],
    },
  };
  const body = await exportedIndex([catalogPage, guidePage]);
  respondInTurn([async () => new Response(body)]);
  const client = createSearchClient(indexPath);

  const results = await client.search('in a major version');

  assert.equal(results[0]?.url, '/reference/');
  assert.match((results[1]?.content ?? '').replace(/<[^>]+>/gu, ''), /change in a major version/u);
});
