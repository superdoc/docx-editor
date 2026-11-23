import { inject, type InjectionKey } from 'vue';
import { ENGLISH_I18N, type SuperDocI18n } from '../core/i18n/create-i18n.js';

export const SUPERDOC_I18N_KEY: InjectionKey<SuperDocI18n> = Symbol('superdoc-i18n');

export function useSuperDocI18n(): SuperDocI18n {
  return inject(SUPERDOC_I18N_KEY, ENGLISH_I18N);
}
