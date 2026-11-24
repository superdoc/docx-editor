import { useSuperDocI18n } from './use-superdoc-i18n.js';
import { uiLangFor, type UiLang } from '../core/i18n/ui-lang.js';

export { uiLangFor, type UiLang };

export function useUiLang(): UiLang {
  return uiLangFor(useSuperDocI18n().lang);
}
