import { describe, expect, it } from 'vite-plus/test';
import { uiStrings } from '@superdoc/common/ui-strings';
import { loadSuperDocI18n } from '../create-i18n.js';
import { ENGLISH_MESSAGES, LOCALE_PACK_LOADERS, type MessagePack } from './index.js';

const ENGLISH: MessagePack = { ...ENGLISH_MESSAGES, ...uiStrings };

const PLACEHOLDER = /\{(\w+)\}/g;

function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '').sort();
}

function flatten(messages: MessagePack): Map<string, string | undefined> {
  return new Map(
    Object.entries(messages).flatMap(([area, entries]) =>
      Object.entries(entries ?? {}).map(([name, value]): [string, string | undefined] => [`${area}.${name}`, value]),
    ),
  );
}

const PUBLIC_UI_AREAS = [
  'toolbar',
  'comments',
  'search',
  'passwordPrompt',
  'watermark',
  'linkInput',
  'pageNumber',
  'trackChanges',
  'common',
  'colors',
  'styles',
];

const ENGINE_UI_AREAS = [
  'common',
  'contextMenu',
  'tableActions',
  'pasteOptions',
  'proofing',
  'loading',
  'headerFooter',
  'linkInput',
  'tableProperties',
  'cellBackground',
  'colors',
  'bookmark',
  'crossReference',
  'splitCell',
  'untrackedTableChange',
  'collaborators',
  'editor',
];

describe('message catalogs', () => {
  it('bundles English and pt-BR', () => {
    expect([...LOCALE_PACK_LOADERS.keys()]).toEqual(['en', 'pt-BR']);
  });

  it('keeps the public UI English in the bundle and the engine English in its shared module', () => {
    expect(Object.keys(ENGLISH_MESSAGES).sort()).toEqual([...PUBLIC_UI_AREAS].sort());
    expect(Object.keys(uiStrings).sort()).toEqual([...ENGINE_UI_AREAS].sort());
  });

  it('shares an area between the two only by re-exporting the same strings', () => {
    expect(PUBLIC_UI_AREAS.filter((name) => ENGINE_UI_AREAS.includes(name))).toEqual(['linkInput', 'common', 'colors']);
    expect(ENGLISH_MESSAGES.linkInput).toBe(uiStrings.linkInput);
    expect(ENGLISH_MESSAGES.common).toBe(uiStrings.common);
    expect(ENGLISH_MESSAGES.colors).toBe(uiStrings.colors);
  });

  it('loads the bundled English as the en pack', async () => {
    expect(await LOCALE_PACK_LOADERS.get('en')?.()).toBe(ENGLISH_MESSAGES);
  });

  describe('pt-BR', () => {
    const load = LOCALE_PACK_LOADERS.get('pt-BR');

    it('has the same areas as English', async () => {
      const pack = (await load?.()) ?? {};
      expect(Object.keys(pack).sort()).toEqual(Object.keys(ENGLISH).sort());
    });

    it('covers every English key with the same placeholders', async () => {
      const translated = flatten((await load?.()) ?? {});
      for (const [key, source] of flatten(ENGLISH)) {
        const value = translated.get(key);
        expect(typeof value, `pt-BR ${key}`).toBe('string');
        expect(placeholders(String(value)), `pt-BR ${key}`).toEqual(placeholders(String(source)));
      }
    });

    it('defines no keys English lacks', async () => {
      const english = flatten(ENGLISH);
      expect([...flatten((await load?.()) ?? {}).keys()].filter((key) => !english.has(key))).toEqual([]);
    });

    it('translates the same English phrase the same way in every area', async () => {
      const translated = flatten((await load?.()) ?? {});
      const wordingsByPhrase = new Map<string, Set<string>>();
      for (const [key, source] of flatten(ENGLISH)) {
        const phrase = String(source);
        if (!phrase.includes(' ')) continue;
        const wordings = wordingsByPhrase.get(phrase) ?? new Set<string>();
        wordings.add(String(translated.get(key)));
        wordingsByPhrase.set(phrase, wordings);
      }
      const inconsistent = [...wordingsByPhrase].filter(([, wordings]) => wordings.size > 1);
      expect(inconsistent).toEqual([]);
    });
  });
});

describe('string inventory', () => {
  const areas = Object.entries(ENGLISH)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([area, strings]) => ({ area, strings: strings ?? {} }));

  it.each(areas)('records every $area string in en and pt-BR', async ({ area, strings }) => {
    const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
    const entries = Object.entries(strings).map(([name, english]) => {
      const key = `${area}.${name}`;
      return `${key}\n  en:    ${english}\n  pt-BR: ${portuguese.lookup(key) ?? '(missing)'}`;
    });
    await expect(`${entries.length ? entries.join('\n') : '(no strings)'}\n`).toMatchFileSnapshot(
      `./__snapshots__/inventory/${area}.txt`,
    );
  });
});
