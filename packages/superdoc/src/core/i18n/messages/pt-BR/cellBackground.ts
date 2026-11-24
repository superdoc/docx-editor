import type { cellBackground as english } from '@superdoc/common/ui-strings/cellBackground';

export const cellBackground = {
  label: 'Cor de fundo da célula',
  none: 'Nenhuma',
} satisfies Partial<Record<keyof typeof english, string>>;
