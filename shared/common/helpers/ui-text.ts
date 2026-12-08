import { formatUiMessage } from './format-ui-message';
import type { V2UiI18n, V2UiStringParams } from './ui-i18n';

export interface V2UiText {
  readonly text: string;
  readonly lang?: string;
}

export interface V2UiTranslator<Key extends string> {
  text(key: Key, params?: V2UiStringParams): V2UiText;
  string(key: Key, params?: V2UiStringParams): string;
}

const ENGINE_TEXT_LOCALE = 'en';

export function interpolateUiText(template: string, params: V2UiStringParams | undefined): string {
  return formatUiMessage(template, params, ENGINE_TEXT_LOCALE);
}

export function createUiTranslator<Labels extends Readonly<Record<string, string>>>(
  area: string,
  english: Labels,
  i18n: V2UiI18n | null | undefined,
): V2UiTranslator<Extract<keyof Labels, string>> {
  const englishLang = i18n?.lang && i18n.locale === ENGINE_TEXT_LOCALE ? i18n.lang : undefined;
  const text = (key: Extract<keyof Labels, string>, params?: V2UiStringParams): V2UiText => {
    const translated = i18n?.lookup(`${area}.${key}`, params);
    if (translated === undefined) {
      const fallback = interpolateUiText(english[key] ?? key, params);
      return englishLang ? { text: fallback, lang: englishLang } : { text: fallback };
    }
    return i18n?.lang ? { text: translated, lang: i18n.lang } : { text: translated };
  };
  return { text, string: (key, params) => text(key, params).text };
}
