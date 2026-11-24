import type { headerFooter as english } from '@superdoc/common/ui-strings/headerFooter';

export const headerFooter = {
  header: 'Cabeçalho',
  footer: 'Rodapé',
  firstPageHeader: 'Cabeçalho da Primeira Página',
  firstPageFooter: 'Rodapé da Primeira Página',
  evenPageHeader: 'Cabeçalho de Página Par',
  evenPageFooter: 'Rodapé de Página Par',
  oddPageHeader: 'Cabeçalho de Página Ímpar',
  oddPageFooter: 'Rodapé de Página Ímpar',
  sectionLabel: '{label} -Seção {n}-',
  controls: 'Controles de cabeçalho e rodapé',
  optionsTitle: 'Opções de cabeçalho e rodapé',
  options: 'Opções',
  close: 'Fechar cabeçalho e rodapé',
  differentFirstPage: 'Primeira Página Diferente',
  differentOddEven: 'Páginas Pares e Ímpares Diferentes',
  headerFromTop: 'Cabeçalho a partir da parte superior',
  footerFromBottom: 'Rodapé a partir da parte inferior',
} satisfies Partial<Record<keyof typeof english, string>>;
