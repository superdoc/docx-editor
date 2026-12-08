import type { announcements as english } from '@superdoc/common/ui-strings/announcements';

export const announcements = {
  boldOn: 'Con Negrita',
  boldOff: 'Sin Negrita',
  italicOn: 'Con Cursiva',
  italicOff: 'Sin Cursiva',
  underlineOn: 'Con Subrayado',
  underlineOff: 'Sin Subrayado',
  strikethroughOn: 'Con Tachado',
  strikethroughOff: 'Sin Tachado',
  editingMode: 'Modo de edición',
  suggestingMode: 'Modo de revisión',
  viewingMode: 'Modo de visualización',
  leftDocument: 'Ha salido del documento. Presione Tab para continuar o escriba para volver.',
  tableSelected: 'Tabla seleccionada',
  changeAccepted: 'Cambio aceptado',
  changeRejected: 'Cambio rechazado',
  changesAccepted: 'Cambios aceptados',
  changesRejected: 'Cambios rechazados',
  allChangesAccepted: 'Todos los cambios aceptados',
  allChangesRejected: 'Todos los cambios rechazados',
} satisfies Partial<Record<keyof typeof english, string>>;
