import type { tableActions as english } from '@superdoc/common/ui-strings/tableActions';

export const tableActions = {
  insertRowAbove: 'Inserir linha acima',
  insertRowBelow: 'Inserir linha abaixo',
  insertColumnLeft: 'Inserir coluna à esquerda',
  insertColumnRight: 'Inserir coluna à direita',
  deleteRow: 'Excluir linha',
  deleteColumn: 'Excluir coluna',
  deleteTable: 'Excluir tabela',
  removeBorders: 'Remover bordas',
  mergeCells: 'Mesclar células',
  splitCell: 'Dividir célula',
  fixTables: 'Corrigir tabelas',
  cellsChanged: 'O documento foi alterado. Abra o menu novamente e selecione as células de novo.',
  mergeFailed: 'Não é possível mesclar essas células. Selecione as células novamente.',
} satisfies Partial<Record<keyof typeof english, string>>;
