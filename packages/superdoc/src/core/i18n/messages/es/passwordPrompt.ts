import type { passwordPrompt as english } from '@superdoc/common/ui-strings/passwordPrompt';

export const passwordPrompt = {
  title: 'Contraseña obligatoria',
  invalidTitle: 'Contraseña incorrecta',
  description: 'Este documento está protegido con contraseña. Escriba la contraseña para abrirlo.',
  placeholder: 'Escriba la contraseña',
  inputAriaLabel: 'Contraseña del documento',
  submitLabel: 'Abrir',
  cancelLabel: 'Cancelar',
  busyLabel: 'Descifrando…',
  invalidMessage: 'Contraseña incorrecta. Inténtelo de nuevo.',
  timeoutMessage: 'Se agotó el tiempo de espera al descifrar. Inténtelo de nuevo.',
  genericErrorMessage: 'No se puede descifrar este documento.',
} satisfies Partial<Record<keyof typeof english, string>>;
