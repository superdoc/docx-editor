import { useSuperDocI18n } from './use-superdoc-i18n.js';

export interface UiLang {
  readonly surface: string | undefined;
  readonly documentText: '' | undefined;
}

export function uiLangFor(lang: string | undefined): UiLang {
  return Object.freeze({ surface: lang, documentText: lang === undefined ? undefined : '' });
}

export function useUiLang(): UiLang {
  return uiLangFor(useSuperDocI18n().lang);
}
