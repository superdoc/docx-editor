import type { SuperDocStringKey } from './types.js';

export const DEPRECATED_SINGULAR_KEY_ALIASES = {
  'comments.moreReply': 'comments.moreReplies',
  'trackChanges.changedListFormattingOneItem': 'trackChanges.changedListFormattingItems',
} as const satisfies Readonly<Record<string, SuperDocStringKey>>;

export const DEPRECATED_KEY_ALIASES = {
  ...DEPRECATED_SINGULAR_KEY_ALIASES,
} as const satisfies Readonly<Record<string, SuperDocStringKey>>;

export type DeprecatedStringKey = keyof typeof DEPRECATED_KEY_ALIASES;

export type DeprecatedKeyAliases = Readonly<Record<string, SuperDocStringKey>>;
