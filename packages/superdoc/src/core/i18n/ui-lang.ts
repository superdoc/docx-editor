export interface UiLang {
  readonly surface: string | undefined;
  readonly documentText: '' | undefined;
}

export function uiLangFor(lang: string | undefined): UiLang {
  return Object.freeze({ surface: lang, documentText: lang === undefined ? undefined : '' });
}
