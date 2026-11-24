import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { uiStrings } from '@superdoc/common/ui-strings';
import { formatUiMessage, parseUiMessage, type UiMessage } from '@superdoc/common/helpers/format-ui-message';
import { ENGLISH_MESSAGES, LOCALE_PACK_LOADERS, type MessagePack } from './index.js';
import { loadBundledLocales, localeLabel } from '../../../test-support/bundled-locales.js';

const ENGLISH: MessagePack = uiStrings;

type PluralShape = { readonly name: string; readonly selectors: readonly string[] };

type MessageShape = { readonly arguments: readonly string[]; readonly plurals: readonly PluralShape[] };

function collectShape(message: UiMessage, names: Set<string>, plurals: PluralShape[]): void {
  for (const part of message) {
    if (part.kind === 'argument') names.add(part.name);
    if (part.kind !== 'plural') continue;
    names.add(part.name);
    plurals.push({ name: part.name, selectors: [...part.branches.keys()] });
    for (const branch of part.branches.values()) collectShape(branch, names, plurals);
  }
}

function messageShape(text: string): MessageShape | string {
  const message = parseUiMessage(text);
  if (message instanceof Error) return `malformed: ${message.message}`;
  const names = new Set<string>();
  const plurals: PluralShape[] = [];
  collectShape(message, names, plurals);
  return { arguments: [...names].sort(), plurals };
}

const EXACT_SELECTOR = /^=\d+$/;

function pluralProblems(locale: string, plurals: readonly PluralShape[]): string[] {
  const rules = new Intl.PluralRules(locale);
  const categories = new Set<string>(rules.resolvedOptions().pluralCategories);
  const wholeNumberForms = new Set(Array.from({ length: 1000 }, (_, count) => rules.select(count)));
  return plurals.flatMap(({ name, selectors }) => [
    ...selectors
      .filter((selector) => !categories.has(selector) && !EXACT_SELECTOR.test(selector))
      .map((selector) => `{${name}}: ${locale} has no "${selector}" form`),
    ...[...wholeNumberForms]
      .filter((form) => !selectors.includes(form))
      .map((form) => `{${name}}: missing the "${form}" form ${locale} uses for whole numbers`),
  ]);
}

function argumentNames(text: string): readonly string[] | string {
  const shape = messageShape(text);
  return typeof shape === 'string' ? shape : shape.arguments;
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

const ENGLISH_FOLDER = join(__dirname, '../../../../../../shared/common/ui-strings');

function areaFiles(folder: string): string[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith('.ts') && file !== 'index.ts' && !file.endsWith('.test.ts'))
    .map((file) => file.slice(0, -'.ts'.length))
    .sort();
}

function areaDifference(composed: Iterable<string>, expected: readonly string[]) {
  const composedAreas = new Set(composed);
  return {
    missing: expected.filter((area) => !composedAreas.has(area)),
    extra: [...composedAreas].filter((area) => !expected.includes(area)).sort(),
  };
}

const ENGLISH_AREAS = areaFiles(ENGLISH_FOLDER);
const NO_DIFFERENCE = { missing: [], extra: [] };

function glossaryRows(markdown: string): string[][] {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^\|[\s|:-]+\|$/.test(line))
    .slice(1)
    .map((line) =>
      line
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim()),
    );
}

const TRANSLATIONS = [...LOCALE_PACK_LOADERS]
  .filter(([locale]) => locale !== 'en')
  .map(([locale, load]) => ({ locale, load }));

describe('message catalogs', () => {
  it('registers English', () => {
    expect(LOCALE_PACK_LOADERS.has('en')).toBe(true);
  });

  it('composes every English area file in shared/common/ui-strings/index.ts', () => {
    expect(areaDifference(Object.keys(uiStrings), ENGLISH_AREAS), 'shared/common/ui-strings/index.ts').toEqual(
      NO_DIFFERENCE,
    );
  });

  it('bundles only the English the public UI renders, taken from the one English home', () => {
    expect(Object.keys(ENGLISH_MESSAGES).sort()).toEqual([...PUBLIC_UI_AREAS].sort());
    const englishByArea = new Map(Object.entries(uiStrings));
    for (const [area, strings] of Object.entries(ENGLISH_MESSAGES)) {
      expect(strings, area).toBe(englishByArea.get(area));
    }
  });

  it('writes every English string as a valid message with the forms English needs', () => {
    const problems = [...flatten(ENGLISH)].flatMap(([key, source]) => {
      const shape = messageShape(String(source));
      if (typeof shape === 'string') return [`${key}: ${shape}`];
      return pluralProblems('en', shape.plurals).map((problem) => `${key} ${problem}`);
    });
    expect(problems).toEqual([]);
  });

  it('loads the bundled English as the en pack', async () => {
    expect(await LOCALE_PACK_LOADERS.get('en')?.()).toBe(ENGLISH_MESSAGES);
  });

  it('registers every language folder', () => {
    const folders = readdirSync(__dirname, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== '__snapshots__')
      .map((entry) => entry.name);
    expect(folders.sort()).toEqual(TRANSLATIONS.map(({ locale }) => locale).sort());
  });

  describe.each(TRANSLATIONS)('$locale', ({ locale, load }) => {
    it('has one file per English area', () => {
      expect(areaDifference(areaFiles(join(__dirname, locale)), ENGLISH_AREAS), `${locale}/<area>.ts`).toEqual(
        NO_DIFFERENCE,
      );
    });

    it('ships a GLOSSARY.md that names a source for every term', () => {
      const glossary = join(__dirname, locale, 'GLOSSARY.md');
      expect(existsSync(glossary), `${locale}/GLOSSARY.md`).toBe(true);
      const rows = glossaryRows(readFileSync(glossary, 'utf8'));
      expect(rows.length, `${locale}/GLOSSARY.md terms`).toBeGreaterThan(0);
      expect(rows.filter((row) => row.length !== 3 || row.some((cell) => cell === ''))).toEqual([]);
    });

    it('composes every English area in its index.ts', async () => {
      expect(areaDifference(Object.keys(await load()), ENGLISH_AREAS), `${locale}/index.ts`).toEqual(NO_DIFFERENCE);
    });

    it('covers every English key with the same placeholders', async () => {
      const translated = flatten(await load());
      for (const [key, source] of flatten(ENGLISH)) {
        const value = translated.get(key);
        expect(typeof value, `${locale} ${key}`).toBe('string');
        expect(argumentNames(String(value)), `${locale} ${key}`).toEqual(argumentNames(String(source)));
      }
    });

    it('writes every plural with the forms the language uses', async () => {
      const problems = [...flatten(await load())].flatMap(([key, value]) => {
        const shape = messageShape(String(value));
        if (typeof shape === 'string') return [`${key}: ${shape}`];
        return pluralProblems(locale, shape.plurals).map((problem) => `${key} ${problem}`);
      });
      expect(problems).toEqual([]);
    });

    it('defines no keys English lacks', async () => {
      const english = flatten(ENGLISH);
      expect([...flatten(await load()).keys()].filter((key) => !english.has(key))).toEqual([]);
    });

    it('translates the same English phrase the same way in every area', async () => {
      const translated = flatten(await load());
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

describe('plural forms', () => {
  it('records every plural message in every bundled language at counts that take different forms', async () => {
    const locales = await loadBundledLocales();
    const lines = [...flatten(ENGLISH)].flatMap(([key, source]) => {
      const shape = messageShape(String(source));
      if (typeof shape === 'string' || shape.plurals.length === 0) return [];
      return [
        key,
        ...[0, 1, 2, 5, 21, 1000].flatMap((count) => {
          const params = Object.fromEntries(shape.arguments.map((name) => [name, count]));
          return locales.map(
            ({ name: locale, i18n }) =>
              `  ${count} ${localeLabel(locale)}${
                locale === 'en' ? formatUiMessage(String(source), params, 'en') : i18n.lookup(key, params)
              }`,
          );
        }),
      ];
    });
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./__snapshots__/plurals.txt');
  });
});

describe('string inventory', () => {
  const areas = Object.entries(ENGLISH)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([area, strings]) => ({ area, strings: strings ?? {} }));

  it.each(areas)('records every $area string in every bundled language', async ({ area, strings }) => {
    const locales = await loadBundledLocales();
    const entries = Object.entries(strings).map(([name, english]) => {
      const key = `${area}.${name}`;
      const lines = locales.map(
        ({ name: locale, i18n }) =>
          `  ${localeLabel(locale)}${locale === 'en' ? english : (i18n.lookup(key) ?? '(missing)')}`,
      );
      return [key, ...lines].join('\n');
    });
    await expect(`${entries.length ? entries.join('\n') : '(no strings)'}\n`).toMatchFileSnapshot(
      `./__snapshots__/inventory/${area}.txt`,
    );
  });
});
