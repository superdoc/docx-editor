import type { splitCell as english } from '@superdoc/common/ui-strings/splitCell';

export const splitCell = {
  title: 'Dividir Célula',
  columns: 'Número de colunas',
  rows: 'Número de linhas',
  submit: 'Dividir',
  dimensionRange: 'Digite um número inteiro de 1 a {max} para cada dimensão.',
  maxCells:
    '{max, plural, one {Escolha uma divisão com no máximo # célula.} other {Escolha uma divisão com no máximo # células.}}',
  verticallyMerged: 'Esta célula mesclada verticalmente não pode ser dividida aqui.',
  mergedCellRestorable:
    'Esta célula mesclada pode voltar a ter 1 linha e {columns, plural, one {# coluna} other {# colunas}}.',
  failed: 'Esta célula não pode ser dividida nessas linhas e colunas.',
} satisfies Partial<Record<keyof typeof english, string>>;
