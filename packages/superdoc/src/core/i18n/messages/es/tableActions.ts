import type { tableActions as english } from '@superdoc/common/ui-strings/tableActions';

export const tableActions = {
  insertRowAbove: 'Insertar fila encima',
  insertRowBelow: 'Insertar fila debajo',
  insertColumnLeft: 'Insertar columna a la izquierda',
  insertColumnRight: 'Insertar columna a la derecha',
  deleteRow: 'Eliminar fila',
  deleteColumn: 'Eliminar columna',
  deleteTable: 'Eliminar tabla',
  removeBorders: 'Quitar bordes',
  mergeCells: 'Combinar celdas',
  splitCell: 'Dividir celdas',
  fixTables: 'Corregir tablas',
  cellsChanged: 'El documento ha cambiado. Vuelva a abrir el menú y seleccione de nuevo las celdas.',
  mergeFailed: 'Estas celdas no se pueden combinar. Seleccione de nuevo las celdas.',
} satisfies Partial<Record<keyof typeof english, string>>;
