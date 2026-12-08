import type { announcements as english } from '@superdoc/common/ui-strings/announcements';

export const announcements = {
  boldOn: 'Com negrito',
  boldOff: 'Sem negrito',
  italicOn: 'Com itálico',
  italicOff: 'Sem itálico',
  underlineOn: 'Com sublinhado',
  underlineOff: 'Sem sublinhado',
  strikethroughOn: 'Com tachado',
  strikethroughOff: 'Sem tachado',
  editingMode: 'Modo de edição',
  suggestingMode: 'Modo de sugestão',
  viewingMode: 'Modo de exibição',
  leftDocument: 'Você saiu do documento. Pressione Tab para continuar ou digite para voltar.',
  tableSelected: 'Tabela selecionada',
  changeAccepted: 'Alteração aceita',
  changeRejected: 'Alteração rejeitada',
  changesAccepted: 'Alterações aceitas',
  changesRejected: 'Alterações rejeitadas',
  allChangesAccepted: 'Todas as alterações aceitas',
  allChangesRejected: 'Todas as alterações rejeitadas',
} satisfies Partial<Record<keyof typeof english, string>>;
