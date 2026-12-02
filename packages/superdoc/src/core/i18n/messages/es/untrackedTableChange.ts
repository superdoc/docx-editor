import type { untrackedTableChange as english } from '@superdoc/common/ui-strings/untrackedTableChange';

export const untrackedTableChange = {
  label: 'Cambio de tabla sin seguimiento',
  mergeTitle: 'Combinar celdas',
  splitTitle: 'Dividir celdas',
  message:
    'No se realizará el seguimiento de este cambio. No se podrá aceptar ni rechazar como sugerencia. ¿Desea continuar?',
  continue: 'Continuar',
} satisfies Partial<Record<keyof typeof english, string>>;
