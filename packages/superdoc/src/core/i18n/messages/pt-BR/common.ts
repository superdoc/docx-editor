import type { common as english } from '@superdoc/common/ui-strings/common';

export const common = {
  editorLoadFailed: 'Não foi possível carregar o editor. Consulte o console para obter detalhes.',
  pdfLoading: 'Carregando PDF…',
  pdfPageLoading: 'Carregando página…',
  pdfPage: 'Página {page} de {total}',
  cancel: 'Cancelar',
  increase: 'Aumentar',
  decrease: 'Diminuir',
  downloadRecovery: 'Baixar cópia de recuperação',
  recoveryDownloadBeforeReload:
    'A colaboração foi interrompida. Baixe sua cópia de recuperação antes de recarregar a página.',
  recoveryPreparing: 'Preparando uma cópia de recuperação. Mantenha esta guia aberta.',
  recoveryStored: 'Uma cópia de recuperação foi salva neste navegador.',
  recoveryStorageFailed:
    'O navegador não conseguiu armazenar a cópia de recuperação. Baixe-a antes de recarregar a página.',
  recoveryDownloadFailed:
    'Não foi possível baixar a cópia de recuperação. Tente novamente antes de recarregar a página.',
} satisfies Partial<Record<keyof typeof english, string>>;
