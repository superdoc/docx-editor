import type { linkInput as english } from '@superdoc/common/ui-strings/linkInput';

export const linkInput = {
  addLinkTitle: 'Agregar vínculo',
  editLinkTitle: 'Editar vínculo',
  textPlaceholder: 'Texto',
  urlPlaceholder: 'Escriba o pegue un vínculo',
  openLink: 'Abrir vínculo',
  remove: 'Quitar',
  apply: 'Aplicar',
  multiBlockUnsupported: 'No se admite un vínculo que abarque varios bloques',
  pageAnchorTitle: 'Delimitador de página',
  linkDetailsTitle: 'Detalles del vínculo',
  applyFailed: 'No se pudo aplicar el vínculo. Compruebe la selección e inténtelo de nuevo.',
  goToAnchor: 'Ir a {anchor}',
  anchorUnavailable: 'El destino de la referencia no está disponible',
} satisfies Partial<Record<keyof typeof english, string>>;
