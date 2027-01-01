import type { Plugin } from 'vite';
import { buildPublishedMigrationCatalog } from '@superdoc/common/migration/catalog';

export const MIGRATION_CATALOG_FILE = 'migration/v1-to-v2.json';

export function migrationCatalogSource(v2Version: string): string {
  return `${JSON.stringify(buildPublishedMigrationCatalog(v2Version), null, 2)}\n`;
}

export function migrationCatalogPlugin(v2Version: string): Plugin {
  return {
    name: 'superdoc-migration-catalog',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: MIGRATION_CATALOG_FILE, source: migrationCatalogSource(v2Version) });
    },
  };
}
