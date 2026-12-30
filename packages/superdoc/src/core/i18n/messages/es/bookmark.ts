import type { bookmark as english } from '@superdoc/common/ui-strings/bookmark';

export const bookmark = {
  title: 'Crear marcador',
  description: 'Asigne un nombre a un lugar de este documento para vincularlo más adelante.',
  close: 'Cerrar marcador',
  name: 'Nombre del marcador',
  nameHint:
    'Empiece por una letra o un guion bajo. Use letras, marcas diacríticas combinables, dígitos, guiones bajos o guiones normales solo en el interior.',
  checking: 'Comprobando la posición seleccionada…',
  create: 'Crear',
  selectPosition: 'Seleccione una posición para el marcador dentro de un párrafo.',
  bodyOnly: 'Los marcadores se pueden crear en el cuerpo del documento. Vuelva al cuerpo e inténtelo de nuevo.',
  documentChanged: 'El documento ha cambiado. Vuelva a abrir el menú y seleccione de nuevo la posición del marcador.',
  permissionDenied: 'No tiene permiso para crear un marcador en esta posición.',
  nameExists: 'Este nombre de marcador ya existe. Elija otro nombre.',
  invalidName:
    'Empiece el nombre por una letra o un guion bajo, use solo letras, marcas diacríticas combinables, dígitos, guiones bajos o guiones normales solo en el interior, y no supere los 40 caracteres. Algunas letras cuentan como dos.',
  invalidPosition:
    'Esta posición no puede contener un marcador. Vuelva a abrir el menú y seleccione una posición dentro de un párrafo.',
  createFailed: 'No se pudo crear el marcador. Vuelva a abrir el menú y seleccione de nuevo la posición del marcador.',
} satisfies Partial<Record<keyof typeof english, string>>;
