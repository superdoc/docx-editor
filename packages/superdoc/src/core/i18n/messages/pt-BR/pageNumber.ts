import type { pageNumber as english } from '@superdoc/common/ui-strings/pageNumber';

export const pageNumber = {
  title: 'Números de Página',
  positionAriaLabel: 'Posição',
  topOfPage: 'Início da Página',
  bottomOfPage: 'Fim da Página',
  alignLeft: 'esquerda',
  alignCenter: 'centro',
  alignRight: 'direita',
  tileLabel: '{position}, {alignment}',
  formatHebrewAlphabet: 'א, ב, ג (alfabeto)',
  showOnFirstPage: 'Mostrar na primeira página',
  format: 'Formato',
  startAt: 'Iniciar em',
  firstPageNumberAriaLabel: 'Número da primeira página',
  remove: 'Remover',
  removeAriaLabel: 'Remover Números de Página',
  apply: 'Aplicar',
  add: 'Adicionar Números de Página',
  insertAtCursor: 'Inserir no cursor',
  atCursorReady: 'No cabeçalho ou rodapé que você está editando',
  atCursorCollapse: 'Posicione o cursor sem selecionar texto',
  atCursorOutside: 'Clique primeiro em um cabeçalho ou rodapé',
  unavailableSuggesting:
    'Não é possível alterar os números de página como sugestão. Mude para o modo Editando para alterá-los.',
  unavailable: 'Não é possível alterar os números de página agora.',
  sharedLineHeader:
    'Um número de página está na mesma linha que outro texto. Edite o cabeçalho diretamente para alterá-lo.',
  sharedLineFooter:
    'Um número de página está na mesma linha que outro texto. Edite o rodapé diretamente para alterá-lo.',
  alreadyNumbered: 'Esta seção já tem números de página.',
  removeFailed: 'Não foi possível remover os números de página. Tente novamente.',
  changeFailed: 'Não foi possível alterar os números de página. Tente novamente.',
  addFailed: 'Não foi possível adicionar os números de página. Tente novamente.',
} satisfies Partial<Record<keyof typeof english, string>>;
