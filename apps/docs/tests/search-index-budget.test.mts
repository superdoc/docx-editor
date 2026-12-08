import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';

const searchIndexUrl = new URL('../out/api/search.json', import.meta.url);
const searchIndexGzipByteBudget = 2_000_000;
const searchIndexDocumentBudget = 8_250;
const budgetAdvice =
  'Trim what the search index stores (see lib/search-structure.ts), or raise the budget in tests/search-index-budget.test.mts deliberately and say why in the PR.';

function objectField(value: unknown, key: string): Record<string, unknown> {
  const field: unknown = typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  assert.ok(typeof field === 'object' && field !== null, `the search index has no "${key}" object`);
  return Object(field);
}

async function readSearchIndex() {
  const bytes = await readFile(searchIndexUrl);
  const exported: unknown = JSON.parse(bytes.toString('utf8'));
  return { bytes, exported };
}

test('exports the search index as an Orama advanced export', async () => {
  const { exported } = await readSearchIndex();
  assert.equal(Reflect.get(Object(exported), 'type'), 'advanced');
  const searchableProperties = Reflect.get(objectField(exported, 'index'), 'searchableProperties');
  assert.ok(Array.isArray(searchableProperties) && searchableProperties.includes('content'));
  const documentIds = Reflect.get(objectField(exported, 'internalDocumentIDStore'), 'internalIdToId');
  assert.ok(Array.isArray(documentIds));
  assert.equal(Object.keys(objectField(objectField(exported, 'docs'), 'docs')).length, documentIds.length);
});

test('keeps the search index within its gzip size budget', async () => {
  const { bytes } = await readSearchIndex();
  const gzipBytes = gzipSync(bytes).length;
  assert.ok(
    gzipBytes <= searchIndexGzipByteBudget,
    `out/api/search.json is ${gzipBytes} bytes with gzip, over the ${searchIndexGzipByteBudget}-byte budget. ${budgetAdvice}`,
  );
});

test('keeps the search index within its document budget', async () => {
  const { exported } = await readSearchIndex();
  const documentCount = Object.keys(objectField(objectField(exported, 'docs'), 'docs')).length;
  assert.ok(
    documentCount <= searchIndexDocumentBudget,
    `out/api/search.json holds ${documentCount} search documents, over the ${searchIndexDocumentBudget}-document budget. ${budgetAdvice}`,
  );
});
