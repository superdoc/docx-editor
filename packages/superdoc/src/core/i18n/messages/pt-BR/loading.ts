import type { loading as english } from '@superdoc/common/ui-strings/loading';

export const loading = {
  title: 'Carregando documento',
  openingMessage: 'Abrindo documento...',
  preparingMessage: 'Preparando as primeiras páginas...',
  almostReadyMessage: 'Quase pronto. Seu documento aparecerá em instantes...',
  renderingMoreMessage: 'Renderizando o restante do documento...',
  progress: 'Progresso',
  progressLabel: 'Progresso do carregamento do documento',
  progressComplete: '{title}. {message}. {percent}% concluído.',
  failureTitle: 'Não foi possível abrir o documento',
  confirmMetadataRecovery:
    'Este documento contém metadados que não podem ser lidos. Alguns valores podem ser removidos da cópia recuperada. Deseja recuperar e abrir o documento?',
  failureMetadataRecoveryRequired:
    'É preciso aprovar a recuperação dos metadados que não podem ser lidos antes de abrir este documento.',
  failureMetadataRecoveryDeclined: 'O documento não foi aberto porque a recuperação foi recusada.',
  failureLabel: '{title}. {message}',
  failureCollaborationAccessDenied: 'O servidor de colaboração recusou o acesso a esta sala.',
  failureWriterUpdateRequired: 'Atualize o SuperDoc para a versão {version} antes de editar esta sala.',
  failureWriterUpgradePending:
    'Consulte o administrador sobre a atualização desta sala. Aguarde até que as pessoas que estão editando terminem e salvem as alterações.',
  failureCollaborationBoundedTransferUnavailable:
    'O servidor de colaboração não oferece a transferência em blocos exigida por este documento.',
  failureCollaborationConnectionFailed: 'A conexão de colaboração falhou.',
  failureCollaborationSyncTimeout: 'A sala de colaboração não terminou de sincronizar a tempo.',
  failureWorkerInitFailed:
    'O processo do documento em segundo plano não pôde ser iniciado, então este documento não pode ser aberto aqui.',
  failureCollaborationUnsupportedHugeDocument:
    'Ainda não é possível abrir documentos grandes com a colaboração ativada.',
  failureCollaborationV1ConfigUnsupported:
    'Esta configuração usa a API de colaboração do SuperDoc v1 e não pode ser aberta pelo SuperDoc v2.',
  failureCollaborationRoomFormatUnsupported:
    'Este estado de colaboração não está armazenado no formato de sala do SuperDoc v2.',
  failureCollaborationRoomFormatConflict: 'Esta sala contém formatos de colaboração conflitantes e não foi aberta.',
  failureCollaborationRoomCorrupt: 'Esta sala de colaboração tem uma estrutura inválida e não foi aberta.',
  failureCollaborationV2RoomMissing: 'Nenhum documento colaborativo no formato v2 foi encontrado nesta sala.',
  failureCollaborationV2RoomAlreadyExists: 'Esta sala de colaboração já existe; entre nela em vez de criá-la.',
  failureCollaborationV2RoomInitializing: 'Esta sala de colaboração ainda está sendo inicializada.',
  failureCollaborationV2RoomBootstrapStalled:
    'A inicialização desta sala de colaboração parece ter travado. Preserve os dados da sala caso uma nova tentativa de criação não consiga recuperá-la.',
  failureCollaborationOpenIntentInvalid: 'O modo da sala de colaboração é inválido.',
  failureCollaborationConfigInvalid: 'A configuração de colaboração é inválida.',
  failureSourceLoadFailed: 'Não foi possível preparar a origem do documento.',
  failureUnsupportedCdnV2Editor: 'Esta versão não inclui o mecanismo do editor de documentos.',
  failureEditingMountRequired: 'O editor de documentos não pôde ser anexado à página.',
  failureInputTooLargeForInlineReview:
    'Este documento é grande demais para ser aberto sem o processo do documento em segundo plano.',
  failureDefault: 'Algo deu errado ao abrir este documento.',
} satisfies Partial<Record<keyof typeof english, string>>;
