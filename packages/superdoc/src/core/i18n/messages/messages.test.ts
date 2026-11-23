import { describe, expect, it } from 'vite-plus/test';
import { ENGLISH_MESSAGES, LOCALE_PACK_LOADERS, type LocaleMessages } from './index.js';

const LOCALE_PACKS = await Promise.all(
  [...LOCALE_PACK_LOADERS].map(async ([locale, load]): Promise<[string, LocaleMessages]> => [locale, await load()]),
);

const PLACEHOLDER = /\{(\w+)\}/g;

function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '').sort();
}

function flatten(messages: LocaleMessages): Map<string, string | undefined> {
  return new Map(
    Object.entries(messages).flatMap(([area, entries]) =>
      Object.entries(entries).map(([name, value]): [string, string | undefined] => [`${area}.${name}`, value]),
    ),
  );
}

const AREAS = [
  'toolbar',
  'comments',
  'search',
  'passwordPrompt',
  'watermark',
  'linkInput',
  'pageNumber',
  'contextMenu',
  'tableActions',
  'pasteOptions',
  'proofing',
  'dialogs',
  'loading',
  'headerFooter',
  'trackChanges',
  'common',
];

describe('message catalogs', () => {
  it('bundles English and pt-BR', () => {
    expect(LOCALE_PACKS.map(([locale]) => locale)).toEqual(['en', 'pt-BR']);
  });

  it('registers every area so follow-up surfaces only edit their own files', () => {
    expect(Object.keys(ENGLISH_MESSAGES).sort()).toEqual([...AREAS].sort());
  });

  for (const [locale, pack] of LOCALE_PACKS) {
    describe(locale, () => {
      it('has the same areas as English', () => {
        expect(Object.keys(pack).sort()).toEqual(Object.keys(ENGLISH_MESSAGES).sort());
      });

      it('covers every English key with the same placeholders', () => {
        const translated = flatten(pack);
        for (const [key, source] of flatten(ENGLISH_MESSAGES)) {
          const value = translated.get(key);
          expect(typeof value, `${locale} ${key}`).toBe('string');
          expect(placeholders(String(value)), `${locale} ${key}`).toEqual(placeholders(String(source)));
        }
      });

      it('defines no keys English lacks', () => {
        const english = flatten(ENGLISH_MESSAGES);
        expect([...flatten(pack).keys()].filter((key) => !english.has(key))).toEqual([]);
      });
    });
  }
});
