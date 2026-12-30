import type { SliceStatus } from './types.js';

export interface HeavyDocReadPolicyEntry {
  key: string;
  match: 'exact' | 'prefix';
}

export const HEAVY_DOC_READ_POLICY: readonly HeavyDocReadPolicyEntry[] = [
  { key: 'contentControls', match: 'exact' },
  { key: 'contentControls:inRange:', match: 'prefix' },
  { key: 'hyperlinks:', match: 'prefix' },
  { key: 'styles:catalog:', match: 'prefix' },
  { key: 'comments', match: 'exact' },
  { key: 'trackChanges', match: 'exact' },
  { key: 'trackChanges:all', match: 'exact' },
  { key: 'tables', match: 'exact' },
  { key: 'sections', match: 'exact' },
];

export const COMMENTS_CATALOG_PART_URIS: ReadonlySet<string> = new Set([
  '/word/comments.xml',
  '/word/commentsExtended.xml',
  '/word/commentsIds.xml',
]);

export function isHeavyDocReadKey(key: string): boolean {
  return HEAVY_DOC_READ_POLICY.some((entry) =>
    entry.match === 'exact' ? entry.key === key : key.startsWith(entry.key),
  );
}

export const STATUS_RANK: Record<SliceStatus, number> = { ready: 0, stale: 1, pending: 2 };

export function combineStatus(...statuses: readonly SliceStatus[]): SliceStatus {
  let worst: SliceStatus = 'ready';
  for (const status of statuses) {
    if (STATUS_RANK[status] > STATUS_RANK[worst]) worst = status;
  }
  return worst;
}
