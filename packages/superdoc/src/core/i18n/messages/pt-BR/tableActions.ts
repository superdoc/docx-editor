import type { tableActions as english } from '@superdoc/common/ui-strings/tableActions';

export const tableActions = {
  insertRowAbove: 'Inserir Linha Acima',
  insertRowBelow: 'Inserir Linha Abaixo',
  insertColumnLeft: 'Inserir Coluna à Esquerda',
  insertColumnRight: 'Inserir Coluna à Direita',
  deleteRow: 'Excluir Linha',
  deleteColumn: 'Excluir Coluna',
  deleteTable: 'Excluir Tabela',
  removeBorders: 'Remover Bordas',
  mergeCells: 'Mesclar Células',
  splitCell: 'Dividir Célula',
  fixTables: 'Corrigir Tabelas',
  cellsChanged: 'O documento foi alterado. Abra o menu novamente e selecione as células de novo.',
  mergeFailed: 'Não é possível mesclar essas células. Selecione as células novamente.',
} satisfies Partial<Record<keyof typeof english, string>>;
