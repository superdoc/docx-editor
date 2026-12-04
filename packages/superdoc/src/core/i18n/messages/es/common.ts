import type { common as english } from '@superdoc/common/ui-strings/common';

export const common = {
  cancel: 'Cancelar',
  increase: 'Aumentar',
  decrease: 'Disminuir',
  downloadRecovery: 'Descargar copia de recuperación',
  recoveryDownloadBeforeReload:
    'Se detuvo la colaboración. Descargue su copia de recuperación antes de volver a cargar la página.',
  recoveryPreparing: 'Preparando una copia de recuperación. Mantenga abierta esta pestaña.',
  recoveryStored: 'Se guardó una copia de recuperación en este navegador.',
  recoveryStorageFailed:
    'El navegador no pudo guardar la copia de recuperación. Descárguela antes de volver a cargar la página.',
  recoveryDownloadFailed:
    'No se pudo descargar la copia de recuperación. Vuelva a intentarlo antes de volver a cargar la página.',
} satisfies Partial<Record<keyof typeof english, string>>;
