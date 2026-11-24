import type { pasteOptions as english } from '@superdoc/common/ui-strings/pasteOptions';

export const pasteOptions = {
  keepSourceFormatting: 'Manter Formatação Original',
  matchDestinationFormatting: 'Corresponder Formatação de Destino',
  keepTextOnly: 'Manter Somente Texto',
} satisfies Partial<Record<keyof typeof english, string>>;
