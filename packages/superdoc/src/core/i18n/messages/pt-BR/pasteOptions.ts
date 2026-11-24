import type { pasteOptions as english } from '@superdoc/common/ui-strings/pasteOptions';

export const pasteOptions = {
  keepSourceFormatting: 'Manter Formatação Original',
  matchDestinationFormatting: 'Mesclar Formatação',
  keepTextOnly: 'Manter Somente Texto',
} satisfies Partial<Record<keyof typeof english, string>>;
