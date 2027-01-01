import { inject } from 'vue';
import { SUPERDOC_I18N_KEY } from './superdoc-i18n-key.js';
import { uiLangFor, type UiLang } from '../core/i18n/ui-lang.js';

export { uiLangFor, type UiLang };

export function useUiLang(): UiLang {
  return uiLangFor(inject(SUPERDOC_I18N_KEY, undefined)?.lang);
}
