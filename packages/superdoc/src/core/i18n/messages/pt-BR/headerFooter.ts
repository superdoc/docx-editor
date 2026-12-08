import type { headerFooter as english } from '@superdoc/common/ui-strings/headerFooter';

export const headerFooter = {
  header: 'Cabeçalho',
  footer: 'Rodapé',
  firstPageHeader: 'Cabeçalho da primeira página',
  firstPageFooter: 'Rodapé da primeira página',
  evenPageHeader: 'Cabeçalho das páginas pares',
  evenPageFooter: 'Rodapé das páginas pares',
  oddPageHeader: 'Cabeçalho das páginas ímpares',
  oddPageFooter: 'Rodapé das páginas ímpares',
  sectionLabel: '{label} -Seção {n}-',
  controls: 'Controles de cabeçalho e rodapé',
  optionsTitle: 'Opções de cabeçalho e rodapé',
  options: 'Opções',
  close: 'Fechar Cabeçalho e Rodapé',
  differentFirstPage: 'Primeira Página Diferente',
  differentOddEven: 'Páginas Pares e Ímpares Diferentes',
  headerFromTop: 'Cabeçalho de Cima para Baixo',
  footerFromBottom: 'Rodapé de Baixo para Cima',
} satisfies Partial<Record<keyof typeof english, string>>;
