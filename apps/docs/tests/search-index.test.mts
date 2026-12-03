import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createSearchAPI } from 'fumadocs-core/search/server';
import { createSearchClient } from '../lib/search-index.ts';

const realFetch = globalThis.fetch;
const indexPath = '/api/search.json';

afterEach(() => {
  globalThis.fetch = realFetch;
});

async function exportedIndex(): Promise<string> {
  const server = createSearchAPI('advanced', {
    indexes: [
      {
        id: '/editor/quickstart/',
        title: 'Quickstart',
        url: '/editor/quickstart/',
        structuredData: {
          headings: [{ id: 'install', content: 'Install the editor' }],
          contents: [{ heading: 'install', content: 'Add comments to a document with the editor.' }],
        },
      },
    ],
  });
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
