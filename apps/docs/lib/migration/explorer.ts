import {
  DISPOSITION_DEFINITIONS,
  DISPOSITION_LABELS,
  MIGRATION_CATALOG,
} from '../../../../shared/common/migration/catalog';
import type {
  MigrationDisposition,
  MigrationEntry,
  MigrationFailureMode,
} from '../../../../shared/common/migration/types';

export type ExplorerRow = {
  id: string;
  v1: string;
  v1Symbols: string[];
  v2: string | null;
  disposition: MigrationDisposition;
  failureMode: MigrationFailureMode;
  symptom: string;
  notes: string;
  docsPath: string | null;
  searchText: string;
};

export type ExplorerFacet<Id extends string = string> = {
  id: Id;
  label: string;
  count: number;
};

export const FAILURE_MODE_LABELS: Record<MigrationFailureMode, string> = {
  'unresolved-path': 'Import path gone',
  'missing-export': 'Name gone',
  runtime: 'Fails at runtime',
  'config-silent': 'Silently ignored',
};

export { DISPOSITION_LABELS };

function toRow(entry: MigrationEntry): ExplorerRow {
  const v1Symbols = entry.v1Symbols ?? [];

  return {
    id: entry.id,
    v1: entry.v1,
    v1Symbols: [...v1Symbols],
    v2: entry.v2,
    disposition: entry.disposition,
    failureMode: entry.failureMode,
    symptom: entry.symptom,
    notes: entry.notes ?? '',
    docsPath: entry.docsPath ?? null,
    searchText: [entry.v1, ...v1Symbols, entry.v2 ?? '', entry.notes ?? ''].join(' ').toLowerCase(),
  };
}

export const EXPLORER_ROWS: ExplorerRow[] = MIGRATION_CATALOG.entries.map(toRow);

export function buildFacets(rows: readonly ExplorerRow[]): {
  failureModes: ExplorerFacet<MigrationFailureMode>[];
  dispositions: ExplorerFacet<MigrationDisposition>[];
} {
  const countBy = <T extends string>(pick: (row: ExplorerRow) => T, labels: Record<T, string>): ExplorerFacet<T>[] =>
    Object.entries<string>(labels).flatMap(([key, label]) => {
      const matching = rows.filter((row) => pick(row) === key);
      return matching[0] ? [{ id: pick(matching[0]), label, count: matching.length }] : [];
    });

  return {
    failureModes: countBy((row) => row.failureMode, FAILURE_MODE_LABELS),
    dispositions: countBy((row) => row.disposition, DISPOSITION_LABELS),
  };
}

export type ExplorerQuery = {
  search?: string;
  failureMode?: MigrationFailureMode | null;
  disposition?: MigrationDisposition | null;
};

export function filterRows(rows: readonly ExplorerRow[], query: ExplorerQuery): ExplorerRow[] {
  const search = query.search?.trim().toLowerCase() ?? '';

  return rows.filter((row) => {
    if (query.failureMode && row.failureMode !== query.failureMode) return false;
    if (query.disposition && row.disposition !== query.disposition) return false;
    return !search || row.searchText.includes(search);
  });
}

export const EXPLORER_META = {
  v1Version: MIGRATION_CATALOG.v1Version,
  total: EXPLORER_ROWS.length,
  dispositionDefinitions: DISPOSITION_DEFINITIONS,
};
