import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closestPages, pathTerms, type PageLink } from '../lib/not-found-suggestions.ts';

const pages: PageLink[] = [
  { url: '/', title: 'SuperDoc documentation' },
  { url: '/editor/quickstart/', title: 'Quickstart' },
  { url: '/editor/custom-ui/controller-setup/', title: 'Set up the UI controller' },
  { url: '/editor/custom-ui/search/', title: 'Build custom find and replace controls' },
  { url: '/ai/agents/architecture/', title: 'Agent architecture' },
  { url: '/ai/agents/', title: 'Agents' },
  { url: '/document-api/comments/', title: 'Comments' },
];

const urls = (links: PageLink[]) => links.map((link) => link.url);

test('derives lowercase terms from a requested path', () => {
  assert.deepEqual(pathTerms('/ai/agents/architecture'), ['ai', 'agents', 'architecture']);
  assert.deepEqual(pathTerms('/Editor/custom_ui/controller-setup/'), ['editor', 'custom', 'ui', 'controller', 'setup']);
  assert.deepEqual(pathTerms('/md/editor/quickstart.md'), ['md', 'editor', 'quickstart']);
  assert.deepEqual(pathTerms('/'), []);
});

test('ranks the page that shares the most path words first', () => {
  assert.deepEqual(urls(closestPages('/ai/agents/architecture-xyz/', pages, 3)), [
    '/ai/agents/architecture/',
    '/ai/agents/',
  ]);
});

test('finds a moved page under a retired prefix', () => {
  assert.equal(urls(closestPages('/docs/editor/quickstart-gone/', pages, 3))[0], '/editor/quickstart/');
});

test('matches title words and partial words', () => {
  assert.deepEqual(urls(closestPages('/guides/comment/', pages, 3)), ['/document-api/comments/']);
  assert.equal(urls(closestPages('/controller/', pages, 3))[0], '/editor/custom-ui/controller-setup/');
});

test('returns nothing for paths without matching words', () => {
  assert.deepEqual(closestPages('/zz/', pages, 3), []);
  assert.deepEqual(closestPages('/', pages, 3), []);
});

test('limits the number of suggestions', () => {
  assert.equal(closestPages('/editor/', pages, 2).length, 2);
});
