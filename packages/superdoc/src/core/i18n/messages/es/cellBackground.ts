import type { cellBackground as english } from '@superdoc/common/ui-strings/cellBackground';

export const cellBackground = {
  label: 'Color de fondo de la celda',
  none: 'Ninguno',
} satisfies Partial<Record<keyof typeof english, string>>;
