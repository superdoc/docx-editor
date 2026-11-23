import { en } from './en/index.js';
import type { LocaleMessages } from './types.js';

export type { LocaleMessages, SuperDocStringKey } from './types.js';

export const ENGLISH_MESSAGES: LocaleMessages = en;

const BUNDLED_PACKS = {
  en: () => Promise.resolve(en),
  'pt-BR': () => import('./pt-BR/index.js').then((pack) => pack.ptBR),
} satisfies Record<string, () => Promise<LocaleMessages>>;

export type BundledLocale = keyof typeof BUNDLED_PACKS;

export const LOCALE_PACK_LOADERS: ReadonlyMap<string, () => Promise<LocaleMessages>> = new Map(
  Object.entries(BUNDLED_PACKS),
);
