import type { common as english } from '@superdoc/common/ui-strings/common';

export const common = {
  cancel: 'Cancelar',
  downloadRecovery: 'Descargar copia de recuperación',
  recoveryDownloadBeforeReload:
    'El servidor rechazó un cambio grande de colaboración. Descargue su copia de recuperación antes de volver a cargar la página.',
  recoveryPreparing: 'Preparando una copia de recuperación. Mantenga abierta esta pestaña.',
  recoveryStored: 'Se guardó una copia de recuperación en este navegador.',
  recoveryStorageFailed:
    'El navegador no pudo guardar la copia de recuperación. Descárguela antes de volver a cargar la página.',
  recoveryDownloadFailed:
    'No se pudo descargar la copia de recuperación. Vuelva a intentarlo antes de volver a cargar la página.',
} satisfies Partial<Record<keyof typeof english, string>>;
