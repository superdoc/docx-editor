import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { loadSuperDocI18n, ENGLISH_I18N, type SuperDocI18nOptions } from './create-i18n.js';

describe('createSuperDocI18n', () => {
  it('translates into English with no locale and sets no lang', async () => {
    expect(ENGLISH_I18N.locale).toBe('en');
    expect(ENGLISH_I18N.lang).toBeUndefined();
    expect(ENGLISH_I18N.t('toolbar.bold')).toBe('Bold');
    expect(ENGLISH_I18N.t('contextMenu.cut')).toBe('Cut');
  });

  it('translates through the resolved pack and reports it as lang', async () => {
    const i18n = await loadSuperDocI18n({ locale: ['fr', 'pt-PT'] });
    expect(i18n.locale).toBe('pt-BR');
    expect(i18n.lang).toBe('pt-BR');
    expect(i18n.t('toolbar.bold')).toBe('Negrito');
    expect(i18n.t('contextMenu.cut')).toBe('Recortar');
  });

  it('sets lang when the requested locale resolves to English', async () => {
    expect((await loadSuperDocI18n({ locale: 'en-US' })).lang).toBe('en');
  });

  it('applies the translations for the resolved language over the pack and English', async () => {
    const i18n = await loadSuperDocI18n({
      locale: ['fr', 'pt-PT'],
      translations: {
        en: { 'toolbar.bold': 'Strong' },
        'pt-BR': { 'toolbar.bold': 'Negrito (B)', 'contextMenu.copy': 'Copiar seleção' },
      },
    });
    expect(i18n.t('toolbar.bold')).toBe('Negrito (B)');
    expect(i18n.t('contextMenu.copy')).toBe('Copiar seleção');
    expect(i18n.t('toolbar.italic')).toBe('Itálico');
  });

  it('ignores translations written for another language', async () => {
    const i18n = await loadSuperDocI18n({ locale: 'en', translations: { 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } } });
    expect(i18n.t('toolbar.bold')).toBe('Bold');
  });

  it('applies the en translations without a locale and keeps lang unset', async () => {
    const i18n = await loadSuperDocI18n({
      translations: { en: { 'toolbar.bold': 'Strong' }, 'pt-BR': { 'toolbar.italic': 'Itálico (I)' } },
    });
    expect(i18n.t('toolbar.bold')).toBe('Strong');
    expect(i18n.t('toolbar.italic')).toBe('Italic');
    expect(i18n.lang).toBeUndefined();
  });

  it('falls through an undefined translation', async () => {
    const i18n = await loadSuperDocI18n({ locale: 'pt-BR', translations: { 'pt-BR': { 'toolbar.bold': undefined } } });
    expect(i18n.t('toolbar.bold')).toBe('Negrito');
  });

  it('fills {name} placeholders and leaves unknown ones in place', async () => {
    const i18n = await loadSuperDocI18n({ translations: { en: { 'toolbar.bold': 'Bold {who} {missing}' } } });
    expect(i18n.t('toolbar.bold', { who: 'Ana' })).toBe('Bold Ana {missing}');
    expect(i18n.t('toolbar.bold')).toBe('Bold {who} {missing}');
  });

  describe('translations from untyped JavaScript', () => {
    async function loadUntyped(translations: unknown) {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const options: SuperDocI18nOptions = { locale: 'pt-BR' };
      const i18n = await loadSuperDocI18n(Object.assign(options, { translations }));
      return { i18n, warnings: warn.mock.calls.map(([message]) => String(message)) };
    }

    it('canonicalizes the language tag', async () => {
      const { i18n, warnings } = await loadUntyped({ 'PT-br': { 'toolbar.bold': 'Negrito (B)' } });
      expect(i18n.t('toolbar.bold')).toBe('Negrito (B)');
      expect(warnings).toEqual([]);
    });

    it('ignores malformed and non-bundled language tags with a warning, without throwing', async () => {
      const { i18n, warnings } = await loadUntyped({
        pt_br: { 'toolbar.bold': 'malformed' },
        fr: { 'toolbar.bold': 'Gras' },
      });
      expect(i18n.t('toolbar.bold')).toBe('Negrito');
      expect(warnings).toEqual([
        '[SuperDoc] Ignoring translations["pt_br"]: it is not a valid BCP 47 language tag.',
        '[SuperDoc] Ignoring translations["fr"]: SuperDoc bundles only en, pt-BR.',
      ]);
    });

    it('uses the later of two tags for the same language and warns', async () => {
      const { i18n, warnings } = await loadUntyped({
        'pt-BR': { 'toolbar.bold': 'first', 'toolbar.italic': 'first' },
        'PT-br': { 'toolbar.bold': 'second' },
      });
      expect(i18n.t('toolbar.bold')).toBe('second');
      expect(i18n.t('toolbar.italic')).toBe('Itálico');
      expect(warnings).toEqual([
        '[SuperDoc] translations has more than one entry for pt-BR; using translations["PT-br"].',
      ]);
    });

    it('ignores non-object translations and non-string values', async () => {
      expect((await loadUntyped('pt-BR')).i18n.t('toolbar.bold')).toBe('Negrito');
      expect((await loadUntyped({ 'pt-BR': { 'toolbar.bold': 42 } })).i18n.t('toolbar.bold')).toBe('Negrito');
    });
  });

  it('looks up untyped keys for the engine and reports unknown keys as undefined', async () => {
    const i18n = await loadSuperDocI18n({ locale: 'pt-BR' });
    expect(i18n.lookup('contextMenu.updateTableOfContents')).toBe('Atualizar sumário');
    expect(i18n.lookup('contextMenu.notAKey')).toBeUndefined();
  });

  it('is immutable', async () => {
    expect(Object.isFrozen(await loadSuperDocI18n({ locale: 'pt-BR' }))).toBe(true);
  });

  it('falls back to English and its translations when a pack cannot be loaded', async () => {
    vi.resetModules();
    vi.doMock('./messages/pt-BR/index.js', () => Promise.reject(new Error('offline')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { loadSuperDocI18n: loadWithoutPack } = await import('./create-i18n.js');
    const i18n = await loadWithoutPack({
      locale: 'pt-BR',
      translations: { en: { 'toolbar.italic': 'Slanted' }, 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } },
    });
    expect(i18n.locale).toBe('en');
    expect(i18n.lang).toBe('en');
    expect(i18n.t('toolbar.bold')).toBe('Bold');
    expect(i18n.t('toolbar.italic')).toBe('Slanted');
    expect(warn).toHaveBeenCalledOnce();
  });
});

afterEach(() => {
  vi.doUnmock('./messages/pt-BR/index.js');
  vi.restoreAllMocks();
});
