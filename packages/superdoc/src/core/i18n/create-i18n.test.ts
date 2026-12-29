import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  loadSuperDocI18n,
  getSuperDocMessage,
  ENGLISH_I18N,
  engineUiI18n,
  resolveDeprecatedKeys,
  type SuperDocI18n,
} from './create-i18n.js';
import { LOCALE_PACK_LOADERS, type MessagePack } from './messages/index.js';

function replacePortuguesePackLoader(load: () => Promise<MessagePack>) {
  const get = LOCALE_PACK_LOADERS.get.bind(LOCALE_PACK_LOADERS);
  vi.spyOn(LOCALE_PACK_LOADERS, 'get').mockImplementation((locale) => (locale === 'pt-BR' ? load : get(locale)));
}

const loadOfflinePack = () => Promise.reject(new Error('offline'));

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
    name: 'malformed-tag-and-unused-app-language',
    options: {
      locale: 'pt-BR',
      translations: { pt_br: { 'toolbar.bold': 'malformed' }, fr: { 'toolbar.bold': 'Gras' } },
    },
  },
  { name: 'app-language', options: { locale: 'fr', translations: { fr: { 'toolbar.bold': 'Gras' } } } },
  { name: 'app-language-by-region', options: { locale: 'fr-CA', translations: { fr: { 'toolbar.bold': 'Gras' } } } },
  {
    name: 'partial-app-language-before-a-bundled-one',
    options: { locale: ['fr', 'pt-BR'], translations: { fr: { 'toolbar.bold': 'Gras' } } },
  },
  {
    name: 'app-language-falls-back-to-app-english',
    options: { locale: 'fr', translations: { fr: { 'toolbar.bold': 'Gras' }, en: { 'toolbar.italic': 'Slanted' } } },
  },
  {
    name: 'app-variant-of-a-bundled-language',
    options: {
      locale: 'pt-PT',
      translations: { 'pt-PT': { 'toolbar.bold': 'Negrito (PT)' }, 'pt-BR': { 'toolbar.italic': 'Itálico (BR)' } },
    },
  },
  {
    name: 'undefined-app-language-entry',
    options: { locale: ['fr-FR', 'es-ES'], translations: { fr: undefined } },
  },
  {
    name: 'app-language-entry-not-an-object',
    options: { locale: ['fr', 'es'], translations: { fr: 'Gras' } },
  },
  {
    name: 'app-language-with-a-tag-extension',
    options: { locale: 'fr-CA-u-nu-latn', translations: { 'fr-CA-u-nu-latn': { 'toolbar.bold': 'Gras' } } },
  },
  {
    name: 'base-tag-entry-beside-a-tag-extension',
    options: {
      locale: 'en',
      translations: { en: { 'toolbar.italic': 'Slanted' }, 'en-u-nu-latn': { 'toolbar.bold': 'Strong' } },
    },
  },
  {
    name: 'tag-extension-before-a-base-tag-entry',
    options: {
      locale: 'en',
      translations: { 'en-u-nu-latn': { 'toolbar.bold': 'Strong' }, en: { 'toolbar.italic': 'Slanted' } },
    },
  },
  { name: 'app-language-not-requested', options: { translations: { fr: { 'toolbar.bold': 'Gras' } } } },
  {
    name: 'placeholder-superdoc-does-not-fill',
    options: {
      locale: 'pt-BR',
      translations: { 'pt-BR': { 'comments.moreReplies': '{nome}: {count, plural, other {# respostas de {autor}}}' } },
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
  PROBES.forEach((key) => i18n.lookup(key));
  await Promise.resolve();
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

  it('formats an app-supplied language with its own plural rules', async () => {
    const i18n = await loadSuperDocI18n({
      locale: 'fr',
      translations: {
        fr: { 'comments.moreReplies': '{count, plural, one {# autre réponse} other {# autres réponses}}' },
      },
    });
    expect([0, 1, 2, 1000].map((count) => i18n.t('comments.moreReplies', { count }))).toEqual([
      '0 autre réponse',
      '1 autre réponse',
      '2 autres réponses',
      `${new Intl.NumberFormat('fr').format(1000)} autres réponses`,
    ]);
  });

  it('hands the engine an app-supplied language and its text', async () => {
    const french = engineUiI18n(
      await loadSuperDocI18n({ locale: 'fr-CA', translations: { fr: { 'tableProperties.title': 'Propriétés' } } }),
    );
    expect(french).toMatchObject({ locale: 'fr', formatLocale: 'fr-CA', lang: 'fr' });
    expect(french.lookup('tableProperties.title')).toBe('Propriétés');
    expect(french.lookup('editor.lineBreak')).toBeUndefined();
  });

  it('reports each missing string of an app-supplied language once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const i18n = await loadSuperDocI18n({ locale: 'fr', translations: { fr: { 'toolbar.bold': 'Gras' } } });
    const keys = ['toolbar.bold', 'toolbar.italic', 'toolbar.underline', 'contextMenu.copy', 'contextMenu.cut'];
    keys.forEach((key) => i18n.lookup(key));
    keys.forEach((key) => i18n.lookup(key));
    ['contextMenu.paste', 'toolbar.undo', 'toolbar.redo'].forEach((key) => i18n.lookup(key));
    await Promise.resolve();
    i18n.lookup('toolbar.italic');
    i18n.lookup('toolbar.strike');
    await Promise.resolve();
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      '[SuperDoc] translations["fr"] has no text for "toolbar.italic", "toolbar.underline", "contextMenu.copy", "contextMenu.cut", "contextMenu.paste" and 2 more; showing the en text.',
      '[SuperDoc] translations["fr"] has no text for "toolbar.strike"; showing the en text.',
    ]);
  });

  it('keeps an app-supplied language when its fallback pack cannot load', async () => {
    replacePortuguesePackLoader(loadOfflinePack);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const i18n = await loadSuperDocI18n({ locale: 'pt-PT', translations: { 'pt-PT': { 'toolbar.bold': 'Negrito' } } });
    expect(i18n).toMatchObject({ locale: 'pt-PT', lang: 'pt-PT' });
    expect([i18n.t('toolbar.bold'), i18n.t('toolbar.italic')]).toEqual(['Negrito', 'Italic']);
  });

  it('is immutable', async () => {
    expect(Object.isFrozen(await loadSuperDocI18n({ locale: 'pt-BR' }))).toBe(true);
  });

  it('formats a string that fell back to English with English plural rules', async () => {
    replacePortuguesePackLoader(async () => ({ comments: {} }));
    const i18n = await loadSuperDocI18n({
      locale: 'pt-BR',
      translations: { 'pt-BR': { 'toolbar.bold': '{count, plural, one {# negrito} other {# negritos}}' } },
    });
    expect(i18n.t('toolbar.bold', { count: 0 })).toBe('0 negrito');
    expect(i18n.t('comments.moreReplies', { count: 0 })).toBe('0 more replies');
  });

  it('records the English fallback when a pack cannot be loaded', async () => {
    replacePortuguesePackLoader(loadOfflinePack);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const options = {
      locale: 'pt-BR',
      translations: { en: { 'toolbar.italic': 'Slanted' }, 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } },
    };
    const i18n = await loadSuperDocI18n(options);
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

  it('keeps an old singular name in a language SuperDoc does not ship for exactly one item', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const i18n = await loadSuperDocI18n({
      locale: 'fr',
      translations: { fr: { 'comments.moreReply': '{count} autre réponse' } },
    });

    expect(i18n.t('comments.moreReplies', { count: 1 })).toBe('1 autre réponse');
    expect(i18n.t('comments.moreReplies', { count: 2 })).toBe('2 more replies');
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
  if (!process.versions.bun) vi.doUnmock('./messages/pt-BR/index.js');
  vi.restoreAllMocks();
});

describe('getSuperDocMessage before an editor exists', () => {
  it.each([
    [undefined, 'Failed to load editor. Check console for details.'],
    ['pt-BR', 'Não foi possível carregar o editor. Consulte o console para obter detalhes.'],
    [['fr', 'pt-PT'], 'Não foi possível carregar o editor. Consulte o console para obter detalhes.'],
    ['zz', 'Failed to load editor. Check console for details.'],
  ])('resolves the startup message for %j', async (locale, expected) => {
    expect(await getSuperDocMessage('common.editorLoadFailed', { locale })).toBe(expected);
  });

  it('falls back to English when the requested language pack cannot load', async () => {
    let withoutPack = getSuperDocMessage;
    if (process.versions.bun) {
      replacePortuguesePackLoader(loadOfflinePack);
    } else {
      vi.resetModules();
      vi.doMock('./messages/pt-BR/index.js', loadOfflinePack);
      ({ getSuperDocMessage: withoutPack } = await import('./create-i18n.js'));
    }
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await withoutPack('common.editorLoadFailed', { locale: 'pt-BR' })).toBe(
      'Failed to load editor. Check console for details.',
    );
  });

  it('uses custom-only language overrides and formats parameters', async () => {
    expect(
      await getSuperDocMessage('common.editorLoadFailed', {
        locale: 'fr-CA',
        translations: { fr: { 'common.editorLoadFailed': 'Éditeur indisponible.' } },
      }),
    ).toBe('Éditeur indisponible.');
    expect(await getSuperDocMessage('comments.moreReplies', { locale: 'en' }, { count: 3 })).toBe('3 more replies');
  });
});
