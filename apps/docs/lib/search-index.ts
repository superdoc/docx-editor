import {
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

const resultLimit = 60;
const sectionsPerPage = 8;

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
type Highlight = (content: string) => string;

export type SearchIndexStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface DocsSearchClient extends SearchClient {
  search: (query: string) => Promise<SortedResult[]>;
  preload: () => void;
  getIndexStatus: () => SearchIndexStatus;
  subscribeToIndexStatus: (listener: () => void) => () => void;
}

async function fetchSearchIndex(from: string): Promise<SearchDatabase> {
  const response = await fetch(from);
  if (!response.ok) throw new Error(`The search index request to ${from} failed with status ${response.status}.`);
  const data: RawData = await response.json();
  const db = create({ schema: advancedSchema });
  load(db, data);
  return db;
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

async function searchIndex(db: SearchDatabase, query: string): Promise<SortedResult[]> {
  const highlighter = createContentHighlighter(query);
  const highlight: Highlight = (content) => highlighter.highlightMarkdown(content);
  const response = await search(db, {
    term: query,
    limit: resultLimit,
    properties: ['content'],
    groupBy: { properties: ['page_id'], maxResult: sectionsPerPage },
  });

  return (response.groups ?? []).flatMap((group) => pageResults(db, group, highlight)).slice(0, resultLimit);
}

function ignorePreloadFailure() {}

export function createSearchClient(from: string): DocsSearchClient {
  let status: SearchIndexStatus = 'idle';
  let pendingIndex: Promise<SearchDatabase> | undefined;
  const statusListeners = new Set<() => void>();

  function setStatus(next: SearchIndexStatus) {
    status = next;
    for (const listener of statusListeners) listener();
  }

  function loadIndex(): Promise<SearchDatabase> {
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
