export type MigrationDisposition = 'mechanical' | 'redesign' | 'unsupported';

export type MigrationFailureMode = 'unresolved-path' | 'missing-export' | 'runtime' | 'config-silent';

export type MigrationSurface =
  | 'package'
  | 'editor-internals'
  | 'custom-ui'
  | 'extensions'
  | 'collaboration'
  | 'converter';

type MigrationEntryBase = {
  id: string;
  v1: string;
  v2: string | null;
  disposition: MigrationDisposition;
  failureMode: MigrationFailureMode;
  surface: MigrationSurface;
  symptom: string;
  notes?: string;
  docsPath?: string;
  docsMarker?: string;
};

type MigrationSymbolEntry = MigrationEntryBase & {
  isGroup?: never;
  v1Symbols?: never;
};

type MigrationGroupEntry = MigrationEntryBase & {
  isGroup: true;
  v1Symbols: [string, ...string[]];
};

export type MigrationEntry = MigrationSymbolEntry | MigrationGroupEntry;

export type MigrationCatalog = {
  v1Version: string;
  v1ExportCount: number;
  v1SubpathCount: number;
  entries: MigrationEntry[];
};

export type PublishedMigrationEntry = Omit<MigrationEntry, 'docsMarker'>;

export type PublishedMigrationCatalog = {
  v1Version: string;
  v2Version: string;
  dispositions: Record<MigrationDisposition, string>;
  entries: PublishedMigrationEntry[];
};
