import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { MIGRATION_CATALOG } from '@superdoc/common/migration/catalog';
import { MIGRATION_CATALOG_FILE, migrationCatalogPlugin, migrationCatalogSource } from './migration-catalog.js';

const DOCS_CATALOG = join(__dirname, '../../../apps/docs/public/migration/v1-to-v2.json');

describe('Migration catalog', () => {
  it('publishes the same entries as the docs site, without the docs-only markers', () => {
    const docs: { v2Version: string } = JSON.parse(readFileSync(DOCS_CATALOG, 'utf8'));
    const packaged = JSON.parse(migrationCatalogSource(docs.v2Version));

    expect(packaged).toEqual(docs);
    expect(packaged.entries).toHaveLength(MIGRATION_CATALOG.entries.length);
    expect(packaged.entries.some((entry: object) => 'docsMarker' in entry)).toBe(false);
  });

  it('records the version it was built for', () => {
    expect(JSON.parse(migrationCatalogSource('9.9.9')).v2Version).toBe('9.9.9');
  });

  it('is emitted as migration/v1-to-v2.json in the build', () => {
    const emitted: unknown[] = [];
    const plugin = migrationCatalogPlugin('2.0.0');
    const generateBundle = plugin.generateBundle;
    if (typeof generateBundle !== 'function') throw new Error('generateBundle is not a function');

    Reflect.apply(generateBundle, { emitFile: (file: unknown) => emitted.push(file) }, []);

    expect(emitted).toEqual([
      { type: 'asset', fileName: MIGRATION_CATALOG_FILE, source: migrationCatalogSource('2.0.0') },
    ]);
    expect(MIGRATION_CATALOG_FILE).toBe('migration/v1-to-v2.json');
  });
});
