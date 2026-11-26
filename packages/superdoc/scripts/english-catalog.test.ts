import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { uiStrings } from '@superdoc/common/ui-strings';
import { describe, expect, it } from 'vite-plus/test';
import { ENGLISH_CATALOG_FILE, englishCatalogPlugin, englishCatalogSource } from './english-catalog.js';

const INVENTORY = join(__dirname, '../src/core/i18n/messages/__snapshots__/inventory');

function recordedEnglish(): Map<string, string> {
  const english = new Map<string, string>();
  for (const file of readdirSync(INVENTORY).filter((name) => name.endsWith('.txt'))) {
    let key = '';
    for (const line of readFileSync(join(INVENTORY, file), 'utf8').split('\n')) {
      if (line && !line.startsWith(' ')) key = line;
      const value = /^ {2}en: {4}(.*)$/u.exec(line)?.[1];
      if (value !== undefined) english.set(key, value);
    }
  }
  return english;
}

describe('English catalog', () => {
  it('holds every key the string inventory records, with its English text', () => {
    const catalog = new Map(Object.entries(JSON.parse(englishCatalogSource(uiStrings))));
    const recorded = recordedEnglish();

    expect(recorded.size).toBeGreaterThan(800);
    expect(catalog).toEqual(recorded);
  });

  it('is emitted as locales/en.json in the build', () => {
    const emitted: unknown[] = [];
    const plugin = englishCatalogPlugin(uiStrings);
    const generateBundle = plugin.generateBundle;
    if (typeof generateBundle !== 'function') throw new Error('generateBundle is not a function');

    Reflect.apply(generateBundle, { emitFile: (file: unknown) => emitted.push(file) }, []);

    expect(emitted).toEqual([
      { type: 'asset', fileName: ENGLISH_CATALOG_FILE, source: englishCatalogSource(uiStrings) },
    ]);
    expect(ENGLISH_CATALOG_FILE).toBe('locales/en.json');
  });
});
