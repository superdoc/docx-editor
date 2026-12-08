import {
  count,
  create,
  getByID,
  load,
  search,
  type GroupResult,
  type Orama,
  type RawData,
  type TypedDocument,
} from '@orama/orama';
import { createContentHighlighter, type SortedResult } from 'fumadocs-core/search';
import type { SearchClient } from 'fumadocs-core/search/client';

export const searchIndexPath = '/api/search.json';

export const catalogSearchTag = 'catalog';

const resultLimit = 60;
const sectionsPerPage = 8;
const catalogResultLimit = sectionsPerPage + 1;
const verbatimMatchLimit = 20;
const verbatimPhraseMinWords = 4;

const advancedSchema = {
  content: 'string',
  page_id: 'string',
  type: 'string',
  breadcrumbs: 'string[]',
  tags: 'enum[]',
  url: 'string',
  embeddings: 'vector[512]',
} as const;

type SearchDatabase = Orama<typeof advancedSchema>;
type PageGroup = GroupResult<TypedDocument<SearchDatabase>>[number];
type SearchHit = PageGroup['result'][number];

interface LiteralEntry {
  hit: SearchHit;
  text: string;
}

interface LoadedIndex {
  db: SearchDatabase;
  literalEntries: LiteralEntry[];
}
type Highlight = (content: string) => string;

export type SearchIndexStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface DocsSearchClient extends SearchClient {
  search: (query: string) => Promise<SortedResult[]>;
  preload: () => void;
  getIndexStatus: () => SearchIndexStatus;
  subscribeToIndexStatus: (listener: () => void) => () => void;
}

async function sectionLiteralEntries(db: SearchDatabase): Promise<LiteralEntry[]> {
  const everything = await search(db, { term: '', limit: count(db) });
  return everything.hits
    .filter((hit) => hit.document.type !== 'page')
    .map((hit) => ({ hit, text: comparableText(hit.document.content) }));
}

async function fetchSearchIndex(from: string): Promise<LoadedIndex> {
  const response = await fetch(from);
  if (!response.ok) throw new Error(`The search index request to ${from} failed with status ${response.status}.`);
  const data: RawData = await response.json();
  const db = create({ schema: advancedSchema, sort: { enabled: false } });
  load(db, data);
  return { db, literalEntries: await sectionLiteralEntries(db) };
}

function sectionType(type: string): 'heading' | 'text' {
  return type === 'heading' ? 'heading' : 'text';
}

function pageResults(db: SearchDatabase, group: PageGroup, highlight: Highlight): SortedResult[] {
  const pageId = String(group.values[0]);
  const page = getByID(db, pageId);
  if (!page) return [];

  const sections = group.result
    .filter((hit) => hit.document.type !== 'page')
    .map(
      (hit): SortedResult => ({
        id: hit.id,
        type: sectionType(hit.document.type),
        content: highlight(hit.document.content),
        breadcrumbs: hit.document.breadcrumbs,
        url: hit.document.url,
      }),
    );

  return [
    { id: pageId, type: 'page', content: highlight(page.content), breadcrumbs: page.breadcrumbs, url: page.url },
    ...sections,
  ];
}

function isCatalogGroup(group: PageGroup): boolean {
  return group.result.some((hit) => hit.document.tags?.includes(catalogSearchTag));
}

function matchesWholeTitle(db: SearchDatabase, group: PageGroup, comparableQuery: string): boolean {
  const title = comparableText(getByID(db, String(group.values[0]))?.content ?? '');
  return title.length > 0 && comparableQuery.includes(title);
}

function comparableText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

function verbatimHits(index: LoadedIndex, comparableQuery: string): SearchHit[] {
  if (comparableQuery.split(' ').length < verbatimPhraseMinWords) return [];
  return index.literalEntries
    .filter((entry) => ` ${entry.text}`.includes(` ${comparableQuery}`))
    .sort((first, second) => first.text.length - second.text.length)
    .slice(0, verbatimMatchLimit)
    .map((entry) => entry.hit);
}

function groupsLedByVerbatimHits(verbatim: SearchHit[], groups: PageGroup[]): PageGroup[] {
  const pageIds = [...new Set(verbatim.map((hit) => hit.document.page_id))];
  return pageIds.map((pageId) => {
    const pinned = verbatim.filter((hit) => hit.document.page_id === pageId);
    const ranked = groups.find((group) => String(group.values[0]) === pageId)?.result ?? [];
    const rest = ranked.filter((hit) => !pinned.some((pinnedHit) => pinnedHit.id === hit.id));
    return { values: [pageId], result: [...pinned, ...rest].slice(0, sectionsPerPage) };
  });
}

function rankedResults(index: LoadedIndex, groups: PageGroup[], query: string, highlight: Highlight) {
  const { db } = index;
  const comparableQuery = comparableText(query);
  const isDemotedCatalog = (group: PageGroup) =>
    isCatalogGroup(group) && !matchesWholeTitle(db, group, comparableQuery);
  const pinned = groupsLedByVerbatimHits(verbatimHits(index, comparableQuery), groups);
  const pinnedIds = new Set(pinned.map((group) => String(group.values[0])));
  const others = groups.filter((group) => !pinnedIds.has(String(group.values[0])));
  const leading = [...pinned, ...others.filter((group) => !isDemotedCatalog(group))].flatMap((group) =>
    pageResults(db, group, highlight),
  );
  const catalogs = others
    .filter(isDemotedCatalog)
    .flatMap((group) => pageResults(db, group, highlight))
    .slice(0, catalogResultLimit);
  return [...leading.slice(0, resultLimit - catalogs.length), ...catalogs];
}

async function searchIndex(index: LoadedIndex, query: string): Promise<SortedResult[]> {
  const highlighter = createContentHighlighter(query);
  const highlight: Highlight = (content) => highlighter.highlightMarkdown(content);
  const response = await search(index.db, {
    term: query,
    limit: resultLimit,
    properties: ['content'],
    groupBy: { properties: ['page_id'], maxResult: sectionsPerPage },
  });

  return rankedResults(index, response.groups ?? [], query, highlight);
}

function ignorePreloadFailure() {}

export function createSearchClient(from: string): DocsSearchClient {
  let status: SearchIndexStatus = 'idle';
  let pendingIndex: Promise<LoadedIndex> | undefined;
  const statusListeners = new Set<() => void>();

  function setStatus(next: SearchIndexStatus) {
    status = next;
    for (const listener of statusListeners) listener();
  }

  function loadIndex(): Promise<LoadedIndex> {
    if (!pendingIndex) {
      setStatus('loading');
      pendingIndex = fetchSearchIndex(from).then(
        (loaded) => {
          setStatus('ready');
          return loaded;
        },
        (error: unknown) => {
          pendingIndex = undefined;
          setStatus('failed');
          throw error;
        },
      );
    }
    return pendingIndex;
  }

  return {
    preload: () => {
      loadIndex().catch(ignorePreloadFailure);
    },
    getIndexStatus: () => status,
    subscribeToIndexStatus: (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    search: async (query) => searchIndex(await loadIndex(), query),
  };
}

export const searchClient = createSearchClient(searchIndexPath);
