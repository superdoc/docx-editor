import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const markdownUrl = new URL('../out/md/editor/migrate-from-v1/overview.md', import.meta.url);
const pageUrl = new URL('../out/editor/migrate-from-v1/overview/index.html', import.meta.url);
const corpusUrl = new URL('../out/llms-full.txt', import.meta.url);

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const markdown = await readFile(markdownUrl, 'utf8');
const page = await readFile(pageUrl, 'utf8');
const corpus = await readFile(corpusUrl, 'utf8');

function readProperty(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

async function readCatalogEntries(): Promise<unknown[] | undefined> {
  const catalog: unknown = JSON.parse(
    await readFile(new URL('../out/migration/v1-to-v2.json', import.meta.url), 'utf8'),
  );
  const entries = readProperty(catalog, 'entries');
  if (!Array.isArray(entries)) return undefined;
  const list: unknown[] = entries;
  return list;
}

function entryNames(entry: unknown): unknown[] {
  const symbols = readProperty(entry, 'v1Symbols') ?? [];
  assert.ok(Array.isArray(symbols), 'a catalog entry has a v1Symbols value that is not an array');
  return [readProperty(entry, 'v1'), ...symbols];
}

function promptBlock(source: string, label: string): string {
  const match = source.match(/Help me migrate this project from SuperDoc v1 to v2\.[\s\S]*?(?:<\/pre>|```)/u);
  assert.ok(match, `${label} does not contain the prompt block`);
  return match[0];
}

const INSTRUCTIONS = [
  'Removed imports and package subpaths',
  'Any direct editor.* access, including commands, state, view, chain(), helpers, comments, presentationEditor, and on()',
  'Legacy configuration and collaboration usage',
  'Custom UI, extensions, and DOM selectors that require redesign',
  'Synchronous Document API reads such as doc.extract(), doc.getMarkdown(), and doc.selection.current()',
  'Do not change code yet',
  'Classify each finding using the migration catalog',
  'the smallest safe migration sequence',
  'a verification plan',
];

test('the rendered prompt and the exported prompt ask for the same things', () => {
  const rendered = promptBlock(page, 'the built page');
  const exported = promptBlock(markdown, 'the exported guide');
  const corpusPrompt = promptBlock(corpus, 'llms-full.txt');

  for (const instruction of INSTRUCTIONS) {
    assert.ok(rendered.includes(escapeHtml(instruction)), `the rendered page prompt is missing: ${instruction}`);
    assert.ok(exported.includes(instruction), `the exported prompt is missing: ${instruction}`);
    assert.ok(corpusPrompt.includes(instruction), `the llms-full.txt prompt is missing: ${instruction}`);
  }
});

test('the prompt tells the agent not to edit on the first pass', async () => {
  assert.match(promptBlock(markdown, 'the exported guide'), /Do not change code yet/);
  assert.match(promptBlock(page, 'the built page'), /Do not change code yet/);
  assert.match(promptBlock(corpus, 'llms-full.txt'), /Do not change code yet/);

  const entries = await readCatalogEntries();
  assert.ok(entries, 'the published catalog has no entries array');

  const malformed = entries
    .map((entry, index) => (entry && typeof readProperty(entry, 'disposition') === 'string' ? null : index))
    .filter((index) => index !== null);
  assert.deepEqual(malformed, [], 'these catalog entries are missing a disposition (by index)');

  const mechanical = entries.filter((entry) => readProperty(entry, 'disposition') === 'mechanical');

  assert.deepEqual(
    mechanical.map((entry) => readProperty(entry, 'id')),
    [],
    'the prompt tells agents to classify before editing because no entry is a safe rename',
  );
});

test('the prompt names both sources of truth', () => {
  const rendered = promptBlock(page, 'the built page');
  const exported = promptBlock(markdown, 'the exported guide');
  const corpusPrompt = promptBlock(corpus, 'llms-full.txt');

  for (const source of ['/md/editor/migrate-from-v1/overview.md', '/migration/v1-to-v2.json']) {
    assert.ok(rendered.includes(source), `the rendered prompt is missing: ${source}`);
    assert.ok(exported.includes(source), `the exported prompt is missing: ${source}`);
    assert.ok(corpusPrompt.includes(source), `the llms-full.txt prompt is missing: ${source}`);
  }
});

test('both sources the prompt cites are actually published', async () => {
  const entries = await readCatalogEntries();
  assert.ok(entries && entries.length > 0, 'the published catalog has no entries');

  assert.ok(markdown.length > 0);
});

test('the card renders on the page a reader lands on', () => {
  assert.match(page, /Migrating with an AI coding agent\?/);
  assert.match(page, /Copy prompt/);
});

test('the prompt covers every editor surface the catalog names', async () => {
  const entries = await readCatalogEntries();
  assert.ok(entries, 'the published catalog has no entries array');

  const surfaces = new Set<string>();
  for (const entry of entries) {
    for (const name of entryNames(entry)) {
      const match = /^editor\.([A-Za-z]+)/.exec(String(name ?? ''));
      if (match) surfaces.add(match[1]);
    }
  }
  assert.ok(surfaces.size > 0, 'found no editor.* surfaces in the catalog; the parse is probably broken');

  const inventoryLine = (block: string, label: string): string => {
    const line = block.split('\n').find((candidate) => /^\s*2\.\s/u.test(candidate));
    assert.ok(line, `${label} has no numbered editor-surface instruction in its prompt block`);
    return line;
  };

  const copies: Array<[string, string]> = [
    ['the built page', inventoryLine(promptBlock(page, 'the built page'), 'the built page')],
    ['the exported guide', inventoryLine(promptBlock(markdown, 'the exported guide'), 'the exported guide')],
    ['llms-full.txt', inventoryLine(promptBlock(corpus, 'llms-full.txt'), 'llms-full.txt')],
  ];

  const missing: string[] = [];
  for (const surface of [...surfaces].sort()) {
    const named = new RegExp(`\\b${surface}\\b`, 'u');
    for (const [label, block] of copies) {
      if (!named.test(block)) missing.push(`editor.${surface} (${label})`);
    }
  }
  assert.deepEqual(
    missing,
    [],
    `The catalog documents these editor surfaces but the prompt never asks the agent to look for them:\n  ${missing.join('\n  ')}\n` +
      'Name them in every prompt copy, or the audit misses code the catalog can already classify.',
  );
});

test('the prompt covers every synchronous Document API read the catalog names', async () => {
  const entries = await readCatalogEntries();
  assert.ok(entries, 'the published catalog has no entries array');

  const reads = new Set<string>();
  for (const entry of entries) {
    for (const name of entryNames(entry)) {
      for (const match of String(name ?? '').matchAll(/(?<![.\w])doc\.([A-Za-z]+(?:\.[A-Za-z]+)*)/gu)) {
        reads.add(match[1]);
      }
    }
  }
  assert.ok(reads.size > 0, 'found no doc.* reads in the catalog; the parse is probably broken');

  const readsLine = (block: string, label: string): string => {
    const line = block.split('\n').find((candidate) => /^\s*5\.\s/u.test(candidate));
    assert.ok(line, `${label} has no numbered Document API instruction in its prompt block`);
    return line;
  };

  const copies: Array<[string, string]> = [
    ['the built page', readsLine(promptBlock(page, 'the built page'), 'the built page')],
    ['the exported guide', readsLine(promptBlock(markdown, 'the exported guide'), 'the exported guide')],
    ['llms-full.txt', readsLine(promptBlock(corpus, 'llms-full.txt'), 'llms-full.txt')],
  ];

  const missing: string[] = [];
  for (const read of [...reads].sort()) {
    const named = new RegExp(`\\bdoc\\.${read.replace(/\./gu, '\\.')}\\b`, 'u');
    for (const [label, line] of copies) {
      if (!named.test(line)) missing.push(`doc.${read} (${label})`);
    }
  }
  assert.deepEqual(
    missing,
    [],
    `The catalog documents these Document API reads but the prompt never asks the agent to look for them:\n  ${missing.join('\n  ')}\n` +
      'Name them in every prompt copy, or a project that only needs awaits gets a clean audit.',
  );
});
