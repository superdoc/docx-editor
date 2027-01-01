import type { Plugin } from 'vite';
import type { UiStrings } from '@superdoc/common/ui-strings';

export const ENGLISH_CATALOG_FILE = 'locales/en.json';

export function englishCatalogSource(strings: UiStrings): string {
  const catalog = Object.fromEntries(
    Object.entries(strings).flatMap(([area, messages]) =>
      Object.entries(messages).map(([name, english]) => [`${area}.${name}`, english]),
    ),
  );
  return `${JSON.stringify(catalog, null, 2)}\n`;
}

export function englishCatalogPlugin(strings: UiStrings): Plugin {
  return {
    name: 'superdoc-english-catalog',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: ENGLISH_CATALOG_FILE, source: englishCatalogSource(strings) });
    },
  };
}
