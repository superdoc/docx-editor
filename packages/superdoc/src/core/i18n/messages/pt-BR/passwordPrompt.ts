import type { passwordPrompt as english } from '@superdoc/common/ui-strings/passwordPrompt';

export const passwordPrompt = {
  title: 'Senha Necessária',
  invalidTitle: 'Senha Incorreta',
  description: 'Este documento está protegido por senha. Digite a senha para abri-lo.',
  placeholder: 'Digite a senha',
  inputAriaLabel: 'Senha do documento',
  submitLabel: 'Abrir',
  cancelLabel: 'Cancelar',
  busyLabel: 'Descriptografando…',
  invalidMessage: 'Senha incorreta. Tente novamente.',
  timeoutMessage: 'O tempo limite foi atingido ao descriptografar. Tente novamente.',
  genericErrorMessage: 'Não é possível descriptografar este documento.',
} satisfies Partial<Record<keyof typeof english, string>>;
