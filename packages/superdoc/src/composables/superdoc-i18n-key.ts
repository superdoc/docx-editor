import type { InjectionKey } from 'vue';
import type { SuperDocI18n } from '../core/i18n/create-i18n.js';

export const SUPERDOC_I18N_KEY: InjectionKey<SuperDocI18n> = Symbol('superdoc-i18n');
