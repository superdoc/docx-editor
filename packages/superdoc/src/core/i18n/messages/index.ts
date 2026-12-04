import { publicUiEnglish } from './public-ui-english.js';
import type { MessagePack } from './types.js';

export type { LocaleMessages, MessagePack, PublicUiStringKey, SuperDocStringKey } from './types.js';

export const ENGLISH_MESSAGES: MessagePack = publicUiEnglish;

const BUNDLED_PACKS = {
  en: () => Promise.resolve(publicUiEnglish),
  'pt-BR': () => import('./pt-BR/index.js').then((pack) => pack.ptBR),
  es: () => import('./es/index.js').then((pack) => pack.es),
} satisfies Record<string, () => Promise<MessagePack>>;

export type BundledLocale = keyof typeof BUNDLED_PACKS;

export const LOCALE_PACK_LOADERS: ReadonlyMap<string, () => Promise<MessagePack>> = new Map(
  Object.entries(BUNDLED_PACKS),
);
