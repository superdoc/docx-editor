import type { crossReference as english } from '@superdoc/common/ui-strings/crossReference';

export const crossReference = {
  title: 'Insertar referencias cruzadas',
  description: 'Vincule a un título o un marcador de este documento.',
  close: 'Cerrar referencia cruzada',
  searchLabel: 'Buscar un destino',
  searchPlaceholder: 'Buscar títulos y marcadores',
  loading: 'Cargando destinos…',
  destinations: 'Destinos de referencia',
  untitledHeading: 'Título sin nombre',
  heading: 'Título',
  bookmark: 'Marcador',
  empty: 'No se encontraron destinos.',
  hint: 'El texto de la referencia se mantiene tal como se insertó.',
  insert: 'Insertar',
  documentChanged: 'El documento ha cambiado. Vuelva a abrir el menú y seleccione de nuevo el punto de inserción.',
  loadFailed: 'No se pudieron cargar los destinos de referencia.',
  unavailable: 'La creación de referencias no está disponible. Vuelva a abrir el documento e inténtelo de nuevo.',
  insertFailed: 'No se pudo insertar la referencia.',
  targetUnavailable:
    'El destino de la referencia no está disponible. Vuelva a abrir el menú para elegir un destino actual.',
  selectText: 'Seleccione texto dentro de un párrafo para insertar una referencia.',
  bodyOnly:
    'Las referencias cruzadas se pueden insertar en el cuerpo del documento. Vuelva al cuerpo e inténtelo de nuevo.',
  changedWhileChoosing:
    'El documento cambió mientras elegía una referencia. Vuelva a abrir el menú, seleccione el punto de inserción e inténtelo de nuevo.',
  permissionDenied: 'No tiene permiso para insertar una referencia en esta posición.',
  overlapsLink: 'Las referencias no pueden superponerse a un vínculo existente. Elija otra posición.',
  paragraphHasFields: 'Este párrafo contiene campos. Elija otro párrafo para la referencia.',
  paragraphHasReview:
    'Este párrafo contiene cambios con seguimiento o comentarios. Elija otro párrafo para la referencia.',
  unsupportedRange: 'Elija una posición de texto admitida dentro de un párrafo.',
  unsupportedPosition: 'Esta posición no puede contener una referencia. Elija otro párrafo.',
  noAuthor: 'Su identidad de edición no está disponible. Vuelva a abrir el documento e inténtelo de nuevo.',
  headingDestinationFailed: 'No se pudo crear un destino de título.',
  headingCreatedReopen:
    'Se creó el destino de título. Vuelva a abrir el menú y seleccione el punto de inserción para insertar su referencia.',
  headingCreatedInsertFailed:
    'Se creó el destino de título, pero no se pudo insertar la referencia. Vuelva a abrir el menú, seleccione el punto de inserción e inténtelo de nuevo.',
  insertCheck: 'No se pudo insertar la referencia. Compruebe el destino y la selección.',
} satisfies Partial<Record<keyof typeof english, string>>;
