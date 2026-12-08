import type { pageNumber as english } from '@superdoc/common/ui-strings/pageNumber';

export const pageNumber = {
  title: 'Números de página',
  positionAriaLabel: 'Posición',
  topOfPage: 'Principio de página',
  bottomOfPage: 'Final de página',
  alignLeft: 'izquierda',
  alignCenter: 'centro',
  alignRight: 'derecha',
  tileLabel: '{position}, {alignment}',
  formatHebrewAlphabet: 'א, ב, ג (alfabeto)',
  showOnFirstPage: 'Número en la primera página',
  format: 'Formato',
  startAt: 'Iniciar en',
  firstPageNumberAriaLabel: 'Número de la primera página',
  remove: 'Quitar',
  removeAriaLabel: 'Quitar números de página',
  apply: 'Aplicar',
  add: 'Agregar números de página',
  insertAtCursor: 'Insertar en el cursor',
  atCursorReady: 'En el encabezado o pie de página que está editando',
  atCursorCollapse: 'Coloque el cursor sin seleccionar texto',
  atCursorOutside: 'Haga clic primero en un encabezado o pie de página',
  unavailableSuggesting:
    'Los números de página no se pueden cambiar como sugerencia. Cambie al modo Edición para modificarlos.',
  unavailable: 'Los números de página no se pueden cambiar en este momento.',
  sharedLineHeader:
    'Un número de página comparte la línea con otro texto. Edite el encabezado directamente para cambiarlo.',
  sharedLineFooter:
    'Un número de página comparte la línea con otro texto. Edite el pie de página directamente para cambiarlo.',
  alreadyNumbered: 'Esta sección ya tiene números de página.',
  removeFailed: 'No se pudieron quitar los números de página. Inténtelo de nuevo.',
  changeFailed: 'No se pudieron cambiar los números de página. Inténtelo de nuevo.',
  addFailed: 'No se pudieron agregar los números de página. Inténtelo de nuevo.',
} satisfies Partial<Record<keyof typeof english, string>>;
