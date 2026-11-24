import { ENGLISH_I18N, loadSuperDocI18n, type SuperDocI18n } from '../core/i18n/create-i18n.js';
import { LOCALE_PACK_LOADERS } from '../core/i18n/messages/index.js';

export interface BundledLocale {
  readonly name: string;
  readonly i18n: SuperDocI18n;
}

export const TRANSLATED_LOCALES: readonly string[] = [...LOCALE_PACK_LOADERS.keys()].filter(
  (locale) => locale !== 'en',
);

const LABEL_WIDTH = Math.max(...[...LOCALE_PACK_LOADERS.keys()].map((locale) => locale.length)) + 2;

export function localeLabel(locale: string): string {
  return `${locale}:`.padEnd(LABEL_WIDTH);
}

export async function loadBundledLocales(): Promise<readonly BundledLocale[]> {
  const translated = await Promise.all(
    TRANSLATED_LOCALES.map(async (locale) => ({ name: locale, i18n: await loadSuperDocI18n({ locale }) })),
  );
  return [{ name: 'en', i18n: ENGLISH_I18N }, ...translated];
}
