export type V2UiStringParams = Readonly<Record<string, string | number>>;

export type V2UiStringLookup = (key: string, params?: V2UiStringParams) => string | undefined;

export interface V2UiI18n {
  readonly locale: string;
  readonly formatLocale?: string;
  readonly lang?: string;
  readonly lookup: V2UiStringLookup;
}

const ENGLISH_NUMBER_LOCALE = 'en';

export function v2UiNumberLocale(i18n: V2UiI18n | null | undefined): string {
  return i18n?.formatLocale ?? i18n?.locale ?? ENGLISH_NUMBER_LOCALE;
}

export interface V2UiLang {
  readonly surface: string | undefined;
  readonly documentText: '' | undefined;
}

export function v2UiLang(i18n: V2UiI18n | undefined): V2UiLang {
  const lang = i18n?.lang;
  return Object.freeze({ surface: lang, documentText: lang === undefined ? undefined : '' });
}
