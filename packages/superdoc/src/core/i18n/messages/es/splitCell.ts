import type { splitCell as english } from '@superdoc/common/ui-strings/splitCell';

export const splitCell = {
  title: 'Dividir celdas',
  columns: 'Número de columnas',
  rows: 'Número de filas',
  submit: 'Dividir',
  dimensionRange: 'Escriba un número entero entre 1 y {max} para cada dimensión.',
  maxCells:
    '{max, plural, one {Elija una división con un máximo de # celda.} other {Elija una división con un máximo de # celdas.}}',
  verticallyMerged: 'Esta celda combinada verticalmente no se puede dividir aquí.',
  mergedCellRestorable:
    'Esta celda combinada se puede restaurar a 1 fila y {columns, plural, one {# columna} other {# columnas}}.',
  failed: 'Esta celda no se puede dividir en esas filas y columnas.',
} satisfies Partial<Record<keyof typeof english, string>>;
