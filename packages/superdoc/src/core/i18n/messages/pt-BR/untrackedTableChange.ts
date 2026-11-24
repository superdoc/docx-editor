import type { untrackedTableChange as english } from '@superdoc/common/ui-strings/untrackedTableChange';

export const untrackedTableChange = {
  label: 'Alteração de tabela não controlada',
  mergeTitle: 'Mesclar células',
  splitTitle: 'Dividir célula',
  message: 'Esta alteração não será controlada. Ela não poderá ser aceita nem rejeitada como sugestão. Continuar?',
  continue: 'Continuar',
} satisfies Partial<Record<keyof typeof english, string>>;
