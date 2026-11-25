import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  loadSuperDocI18n,
  ENGLISH_I18N,
  engineUiI18n,
  resolveDeprecatedKeys,
  type SuperDocI18n,
} from './create-i18n.js';

const PROBES = ['toolbar.bold', 'toolbar.italic', 'contextMenu.copy', 'tableProperties.title'] as const;

type Scenario = { readonly name: string; readonly options: unknown };

const SCENARIOS: readonly Scenario[] = [
  { name: 'no-options', options: {} },
  { name: 'locale-list-resolves-to-pt-BR', options: { locale: ['fr', 'pt-PT'] } },
  { name: 'locale-en-US', options: { locale: 'en-US' } },
  {
    name: 'translations-for-the-resolved-language',
    options: {
      locale: ['fr', 'pt-PT'],
      translations: {
        en: { 'toolbar.bold': 'Strong' },
        'pt-BR': { 'toolbar.bold': 'Negrito (B)', 'contextMenu.copy': 'Copiar seleção' },
      },
    },
  },
  {
    name: 'translations-for-another-language',
    options: { locale: 'en', translations: { 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } } },
  },
  {
    name: 'en-translations-without-a-locale',
    options: {
      translations: {
        en: { 'toolbar.bold': 'Strong', 'tableProperties.title': 'Table settings' },
        'pt-BR': { 'toolbar.italic': 'Itálico (I)' },
      },
    },
  },
  {
    name: 'undefined-translation',
    options: { locale: 'pt-BR', translations: { 'pt-BR': { 'toolbar.bold': undefined } } },
  },
  {
    name: 'non-canonical-language-tag',
    options: { locale: 'pt-BR', translations: { 'PT-br': { 'toolbar.bold': 'Negrito (B)' } } },
  },
  {
    name: 'malformed-and-unbundled-language-tags',
    options: {
      locale: 'pt-BR',
      translations: { pt_br: { 'toolbar.bold': 'malformed' }, fr: { 'toolbar.bold': 'Gras' } },
    },
  },
  {
    name: 'two-tags-for-one-language',
    options: {
      locale: 'pt-BR',
      translations: {
        'pt-BR': { 'toolbar.bold': 'first', 'toolbar.italic': 'first' },
        'PT-br': { 'toolbar.bold': 'second' },
      },
    },
  },
  { name: 'translations-not-an-object', options: { locale: 'pt-BR', translations: 'pt-BR' } },
  { name: 'translation-not-a-string', options: { locale: 'pt-BR', translations: { 'pt-BR': { 'toolbar.bold': 42 } } } },
  {
    name: 'plural-forms-the-language-never-uses',
    options: {
      locale: 'pt-BR',
      translations: {
        'pt-BR': { 'toolbar.bold': '{count, plural, one {Negrito} few {Negritos} =2 {Dois} other {Negritos}}' },
      },
    },
  },
  {
    name: 'malformed-plural-translations',
    options: {
      locale: 'pt-BR',
      translations: {
        'pt-BR': {
          'toolbar.bold': '{count, plural, one {Negrito}}',
          'toolbar.italic': '{count, select, other {Itálico}}',
          'contextMenu.copy': '{count, plural',
        },
      },
    },
  },
];

function recordI18n(options: unknown, i18n: SuperDocI18n, warnings: readonly string[]): string {
  return [
    `options: ${options === undefined ? '(none)' : JSON.stringify(options, (_key, value: unknown) => (value === undefined ? '(undefined)' : value))}`,
    `locale: ${i18n.locale}`,
    `lang: ${i18n.lang ?? '(none)'}`,
    ...PROBES.map((key) => `lookup ${key}: ${i18n.lookup(key) ?? '(none)'}`),
    `warnings:${warnings.length ? '' : ' (none)'}`,
    ...warnings.map((warning) => `  ${warning}`),
    '',
  ].join('\n');
}

async function loadRecorded(options: unknown): Promise<string> {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const i18n = await loadSuperDocI18n(Object.assign({}, options));
  const warnings = warn.mock.calls.map(([message]) => String(message));
  warn.mockRestore();
  return recordI18n(options, i18n, warnings);
}

describe('createSuperDocI18n', () => {
  it.each(SCENARIOS)('records $name', async ({ name, options }) => {
    await expect(await loadRecorded(options)).toMatchFileSnapshot(`./__snapshots__/create-i18n/${name}.txt`);
  });

  it('records the English instance used before any locale loads', async () => {
    await expect(recordI18n(undefined, ENGLISH_I18N, [])).toMatchFileSnapshot(
      './__snapshots__/create-i18n/english-instance.txt',
    );
  });

  it('fills {name} placeholders and leaves unknown ones in place', async () => {
    const i18n = await loadSuperDocI18n({ translations: { en: { 'toolbar.bold': 'Bold {who} {missing}' } } });
    expect(i18n.t('toolbar.bold', { who: 'Ana' })).toBe('Bold Ana {missing}');
    expect(i18n.t('toolbar.bold')).toBe('Bold {who} {missing}');
  });

  it('chooses plural forms with the rules of the interface language', async () => {
    const english = await loadSuperDocI18n({ locale: 'en' });
    const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
    expect([0, 1, 2].map((count) => english.t('comments.moreReplies', { count }))).toEqual([
      '0 more replies',
      '1 more reply',
      '2 more replies',
    ]);
    expect([0, 1, 2, 1000].map((count) => portuguese.t('comments.moreReplies', { count }))).toEqual([
      'Mais 0 resposta',
      'Mais 1 resposta',
      'Mais 2 respostas',
      'Mais 1.000 respostas',
    ]);
  });

  it('formats plural syntax in translations, with exact matches and nested placeholders', async () => {
    const i18n = await loadSuperDocI18n({
      locale: 'pt-BR',
      translations: {
        'pt-BR': {
          'comments.moreReplies':
            '{count, plural, =0 {Sem respostas} one {Mais uma resposta de {name}} other {Mais # respostas de {name}}}',
        },
      },
    });
    expect([0, 1, 3].map((count) => i18n.t('comments.moreReplies', { count, name: 'Ana' }))).toEqual([
      'Sem respostas',
      'Mais uma resposta de Ana',
      'Mais 3 respostas de Ana',
    ]);
  });

  it('looks up untyped keys for the engine and reports unknown keys as undefined', async () => {
    const i18n = await loadSuperDocI18n({ locale: 'pt-BR' });
    expect(i18n.lookup('contextMenu.updateTableOfContents')).toBe('Atualizar Sumário');
    expect(i18n.lookup('contextMenu.notAKey')).toBeUndefined();
  });

  it('leaves engine keys to the engine English when no pack or override translates them', async () => {
    expect(ENGLISH_I18N.lookup('tableProperties.title')).toBeUndefined();
    expect((await loadSuperDocI18n({ locale: 'en' })).lookup('editor.lineBreak')).toBeUndefined();
    const i18n = await loadSuperDocI18n({ translations: { en: { 'tableProperties.title': 'Table settings' } } });
    expect(i18n.lookup('tableProperties.title')).toBe('Table settings');
  });

  it('formats numbers with the resolved locale', async () => {
    const twoDecimals = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    expect(ENGLISH_I18N.formatNumber(1234.5, twoDecimals)).toBe('1,234.50');
    expect((await loadSuperDocI18n({ locale: 'pt-BR' })).formatNumber(1234.5, twoDecimals)).toBe('1.234,50');
    expect((await loadSuperDocI18n({ locale: 'pt-PT' })).formatNumber(0.5)).toBe('0,5');
    const southAfricanEnglish = await loadSuperDocI18n({ locale: 'en-ZA' });
    expect(southAfricanEnglish).toMatchObject({ locale: 'en', formatLocale: 'en-ZA' });
    expect(southAfricanEnglish.formatNumber(1.15)).toBe(new Intl.NumberFormat('en-ZA').format(1.15));
  });

  it('hands the engine the pack locale for text and the requested region for numbers', async () => {
    const germanyEnglish = engineUiI18n(await loadSuperDocI18n({ locale: 'en-DE' }));
    expect(germanyEnglish).toMatchObject({ locale: 'en', formatLocale: 'en-DE', lang: 'en' });
    expect(engineUiI18n(ENGLISH_I18N)).toMatchObject({ locale: 'en', formatLocale: 'en', lang: undefined });
  });

  it('is immutable', async () => {
    expect(Object.isFrozen(await loadSuperDocI18n({ locale: 'pt-BR' }))).toBe(true);
  });

  it('formats a string that fell back to English with English plural rules', async () => {
    vi.resetModules();
    vi.doMock('./messages/pt-BR/index.js', () => ({ ptBR: { comments: {} } }));
    const { loadSuperDocI18n: loadPartialPack } = await import('./create-i18n.js');
    const i18n = await loadPartialPack({
      locale: 'pt-BR',
      translations: { 'pt-BR': { 'toolbar.bold': '{count, plural, one {# negrito} other {# negritos}}' } },
    });
    expect(i18n.t('toolbar.bold', { count: 0 })).toBe('0 negrito');
    expect(i18n.t('comments.moreReplies', { count: 0 })).toBe('0 more replies');
  });

  it('records the English fallback when a pack cannot be loaded', async () => {
    vi.resetModules();
    vi.doMock('./messages/pt-BR/index.js', () => Promise.reject(new Error('offline')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { loadSuperDocI18n: loadWithoutPack } = await import('./create-i18n.js');
    const options = {
      locale: 'pt-BR',
      translations: { en: { 'toolbar.italic': 'Slanted' }, 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } },
    };
    const i18n = await loadWithoutPack(options);
    const warnings = warn.mock.calls.map(([message]) => String(message));
    await expect(recordI18n(options, i18n, warnings)).toMatchFileSnapshot(
      './__snapshots__/create-i18n/pack-load-failure.txt',
    );
  });
});

describe('deprecated singular translations', () => {
  const cases = [
    {
      locale: 'en',
      key: 'comments.moreReplies',
      deprecatedKey: 'comments.moreReply',
      zero: '0 more replies',
      many: '2 more replies',
    },
    {
      locale: 'pt-BR',
      key: 'comments.moreReplies',
      deprecatedKey: 'comments.moreReply',
      zero: 'Mais 0 resposta',
      many: 'Mais 2 respostas',
    },
    {
      locale: 'en',
      key: 'trackChanges.changedListFormattingItems',
      deprecatedKey: 'trackChanges.changedListFormattingOneItem',
      zero: 'Changed list formatting (0 items)',
      many: 'Changed list formatting (2 items)',
    },
    {
      locale: 'pt-BR',
      key: 'trackChanges.changedListFormattingItems',
      deprecatedKey: 'trackChanges.changedListFormattingOneItem',
      zero: 'Formatação da lista alterada (0 item)',
      many: 'Formatação da lista alterada (2 itens)',
    },
  ] as const;

  it.each(cases)('keeps $locale $deprecatedKey overrides for exactly one item', async (scenario) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const i18n = await loadSuperDocI18n({
      locale: scenario.locale,
      translations: { [scenario.locale]: { [scenario.deprecatedKey]: 'Legacy {count} item' } },
    });

    expect(i18n.t(scenario.key, { count: 1 })).toBe('Legacy 1 item');
    expect(engineUiI18n(i18n).lookup(scenario.key, { count: 1 })).toBe('Legacy 1 item');
    expect(i18n.t(scenario.key, { count: 0 })).toBe(scenario.zero);
    expect(i18n.t(scenario.key, { count: 2 })).toBe(scenario.many);
    expect(warn.mock.calls).toEqual([
      [
        `[SuperDoc] translations["${scenario.locale}"]["${scenario.deprecatedKey}"] is deprecated; use "${scenario.key}". The old name stops working in the next major version.`,
      ],
    ]);
  });

  it.each(cases)('keeps the current $locale $key plural override ahead of its old name', async (scenario) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const i18n = await loadSuperDocI18n({
      locale: scenario.locale,
      translations: {
        [scenario.locale]: {
          [scenario.deprecatedKey]: 'Legacy {count} item',
          [scenario.key]: '{count, plural, one {Current # item} other {Current # items}}',
        },
      },
    });

    expect(i18n.t(scenario.key, { count: 1 })).toBe('Current 1 item');
    expect(i18n.t(scenario.key, { count: 2 })).toBe('Current 2 items');
  });

  it.each(cases)('keeps a plain current $locale $key override ahead of its old name', async (scenario) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const i18n = await loadSuperDocI18n({
      locale: scenario.locale,
      translations: {
        [scenario.locale]: { [scenario.deprecatedKey]: 'Legacy {count} item', [scenario.key]: 'Current {count}' },
      },
    });

    expect(i18n.t(scenario.key, { count: 1 })).toBe('Current 1');
    expect(i18n.t(scenario.key, { count: 2 })).toBe('Current 2');
  });
});

describe('resolveDeprecatedKeys', () => {
  const aliases = { 'toolbar.boldText': 'toolbar.bold' } as const;

  it('reads a value under its deprecated name as the current key and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const resolved = resolveDeprecatedKeys(new Map([['toolbar.boldText', 'Negrito (B)']]), aliases, 'pt-BR');
    expect(resolved.get('toolbar.bold')).toBe('Negrito (B)');
    expect(warn.mock.calls).toEqual([
      [
        '[SuperDoc] translations["pt-BR"]["toolbar.boldText"] is deprecated; use "toolbar.bold". The old name stops working in the next major version.',
      ],
    ]);
  });

  it('keeps the current key when both names are given', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const table = new Map([
      ['toolbar.boldText', 'Old'],
      ['toolbar.bold', 'New'],
    ]);
    expect(resolveDeprecatedKeys(table, aliases, 'pt-BR').get('toolbar.bold')).toBe('New');
  });

  it('leaves tables without deprecated names unchanged and silent', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const table = new Map([['toolbar.italic', 'Itálico']]);
    expect([...resolveDeprecatedKeys(table, aliases, 'pt-BR')]).toEqual([...table]);
    expect(warn).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  vi.doUnmock('./messages/pt-BR/index.js');
  vi.restoreAllMocks();
});
