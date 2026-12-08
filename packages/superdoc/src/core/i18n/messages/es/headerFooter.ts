import type { headerFooter as english } from '@superdoc/common/ui-strings/headerFooter';

export const headerFooter = {
  header: 'Encabezado',
  footer: 'Pie de página',
  firstPageHeader: 'Encabezado de primera página',
  firstPageFooter: 'Pie de página de primera página',
  evenPageHeader: 'Encabezado de página par',
  evenPageFooter: 'Pie de página de página par',
  oddPageHeader: 'Encabezado de página impar',
  oddPageFooter: 'Pie de página de página impar',
  sectionLabel: '{label} -Sección {n}-',
  controls: 'Controles de encabezado y pie de página',
  optionsTitle: 'Opciones de encabezado y pie de página',
  options: 'Opciones',
  close: 'Cerrar encabezado y pie de página',
  differentFirstPage: 'Primera página diferente',
  differentOddEven: 'Páginas pares e impares diferentes',
  headerFromTop: 'Encabezado desde arriba',
  footerFromBottom: 'Pie de página desde abajo',
} satisfies Partial<Record<keyof typeof english, string>>;
