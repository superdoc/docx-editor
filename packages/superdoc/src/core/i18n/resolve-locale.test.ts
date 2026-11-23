import { describe, expect, it } from 'vite-plus/test';
import { resolveLocale } from './resolve-locale.js';

const BUNDLED = ['en', 'pt-BR'];

describe('resolveLocale', () => {
  it('defaults to English when no locale is requested', () => {
    expect(resolveLocale(undefined, BUNDLED)).toEqual({ packLocale: 'en', formatLocale: 'en' });
    expect(resolveLocale([], BUNDLED)).toEqual({ packLocale: 'en', formatLocale: 'en' });
  });

  it('matches an exact pack after canonicalizing the tag', () => {
    expect(resolveLocale('pt-BR', BUNDLED)).toEqual({ packLocale: 'pt-BR', formatLocale: 'pt-BR' });
    expect(resolveLocale('PT-br', BUNDLED)).toEqual({ packLocale: 'pt-BR', formatLocale: 'pt-BR' });
  });

  it('strips the region and falls back to the base language', () => {
    expect(resolveLocale('en-GB', BUNDLED)).toEqual({ packLocale: 'en', formatLocale: 'en-GB' });
  });

  it('resolves pt and pt-PT to the only Portuguese pack', () => {
    expect(resolveLocale('pt', BUNDLED).packLocale).toBe('pt-BR');
    expect(resolveLocale('pt-PT', BUNDLED)).toEqual({ packLocale: 'pt-BR', formatLocale: 'pt-PT' });
  });

  it('keeps the script when stripping the region', () => {
    expect(resolveLocale('zh-Hant-TW', ['en', 'zh-Hant', 'zh-Hans']).packLocale).toBe('zh-Hant');
    expect(resolveLocale('zh-TW', ['en', 'zh-Hans', 'zh-Hant']).packLocale).toBe('zh-Hant');
  });

  it('does not match a pack written in another script', () => {
    expect(resolveLocale('zh-Hant-TW', ['en', 'zh-Hans']).packLocale).toBe('en');
  });

  it('skips a tag whose script no pack is written in, even when its language matches', () => {
    expect(resolveLocale(['en-Shaw', 'pt-BR'], BUNDLED).packLocale).toBe('pt-BR');
    expect(resolveLocale('sr-Cyrl', ['en', 'sr-Latn']).packLocale).toBe('en');
  });

  it('tries each requested tag in order', () => {
    expect(resolveLocale(['fr-FR', 'pt-BR', 'en'], BUNDLED).packLocale).toBe('pt-BR');
    expect(resolveLocale(['en-US', 'pt-BR'], BUNDLED).packLocale).toBe('en');
  });

  it('skips invalid tags without throwing', () => {
    expect(resolveLocale(['', 'not a tag', 'pt-BR'], BUNDLED).packLocale).toBe('pt-BR');
    expect(resolveLocale('xx-invalid-tag-!!', BUNDLED).packLocale).toBe('en');
  });

  it('ignores Unicode extensions when matching', () => {
    expect(resolveLocale('pt-BR-u-ca-gregory', BUNDLED)).toEqual({ packLocale: 'pt-BR', formatLocale: 'pt-BR' });
  });

  it('accepts navigator.languages', () => {
    const languages: readonly string[] = Object.freeze(['de-DE', 'pt-BR']);
    expect(resolveLocale(languages, BUNDLED).packLocale).toBe('pt-BR');
  });
});
