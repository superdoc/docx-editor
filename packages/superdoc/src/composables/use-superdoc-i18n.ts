import { inject } from 'vue';
import { ENGLISH_I18N, type SuperDocI18n } from '../core/i18n/create-i18n.js';
import { SUPERDOC_I18N_KEY } from './superdoc-i18n-key.js';

export { SUPERDOC_I18N_KEY } from './superdoc-i18n-key.js';

export function useSuperDocI18n(): SuperDocI18n {
  return inject(SUPERDOC_I18N_KEY, ENGLISH_I18N);
}
