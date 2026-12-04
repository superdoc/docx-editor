import type { pasteOptions as english } from '@superdoc/common/ui-strings/pasteOptions';

export const pasteOptions = {
  keepSourceFormatting: 'Mantener formato de origen',
  matchDestinationFormatting: 'Hacer coincidir formato de destino',
  keepTextOnly: 'Conservar solo texto',
} satisfies Partial<Record<keyof typeof english, string>>;
