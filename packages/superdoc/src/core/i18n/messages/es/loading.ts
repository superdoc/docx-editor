import type { loading as english } from '@superdoc/common/ui-strings/loading';

export const loading = {
  title: 'Cargando documento',
  openingMessage: 'Abriendo documento...',
  preparingMessage: 'Preparando las primeras páginas...',
  almostReadyMessage: 'Casi listo. El documento aparecerá en breve...',
  renderingMoreMessage: 'Representando el resto del documento...',
  progress: 'Progreso',
  progressLabel: 'Progreso de carga del documento',
  progressComplete: '{title}. {message}. {percent} % completado.',
  failureTitle: 'No se pudo abrir el documento',
  confirmMetadataRecovery:
    'Este documento contiene metadatos que no se pueden leer. Es posible que se eliminen algunos valores de la copia recuperada. ¿Quieres recuperar y abrir el documento?',
  failureMetadataRecoveryRequired:
    'Debes aprobar la recuperación de los metadatos que no se pueden leer antes de abrir este documento.',
  failureMetadataRecoveryDeclined: 'El documento no se abrió porque se rechazó la recuperación.',
  failureLabel: '{title}. {message}',
  failureCollaborationAccessDenied: 'El servidor de colaboración denegó el acceso a esta sala.',
  failureWriterUpdateRequired: 'Actualiza SuperDoc a la versión {version} antes de editar esta sala.',
  failureWriterUpgradePending:
    'Consulta al administrador cuándo se podrá actualizar esta sala. Espera a que quienes estén editando terminen y guarden sus cambios.',
  failureCollaborationBoundedTransferUnavailable:
    'El servidor de colaboración no admite la transferencia en bloques que requiere este documento.',
  failureCollaborationConnectionFailed: 'Error en la conexión de colaboración.',
  failureCollaborationSyncTimeout: 'La sala de colaboración no terminó de sincronizarse a tiempo.',
  failureWorkerInitFailed:
    'No se pudo iniciar el proceso de documentos en segundo plano, por lo que este documento no se puede abrir aquí.',
  failureCollaborationUnsupportedHugeDocument:
    'Todavía no se pueden abrir documentos grandes con la colaboración habilitada.',
  failureCollaborationV1ConfigUnsupported:
    'Esta configuración usa la API de colaboración de SuperDoc v1 y no se puede abrir con SuperDoc v2.',
  failureCollaborationRoomFormatUnsupported:
    'Este estado de colaboración no está almacenado en el formato de sala de SuperDoc v2.',
  failureCollaborationRoomFormatConflict: 'Esta sala contiene formatos de colaboración en conflicto y no se abrió.',
  failureCollaborationRoomCorrupt: 'La estructura de esta sala de colaboración no es válida y no se abrió.',
  failureCollaborationV2RoomMissing: 'No se encontró ningún documento colaborativo con formato v2 en esta sala.',
  failureCollaborationV2RoomAlreadyExists: 'Esta sala de colaboración ya existe; únase a ella en lugar de crearla.',
  failureCollaborationV2RoomInitializing: 'Esta sala de colaboración todavía se está inicializando.',
  failureCollaborationV2RoomBootstrapStalled:
    'La inicialización de esta sala de colaboración parece detenida. Conserve los datos de la sala si un nuevo intento de creación no puede recuperarla.',
  failureCollaborationOpenIntentInvalid: 'El modo de la sala de colaboración no es válido.',
  failureCollaborationConfigInvalid: 'La configuración de colaboración no es válida.',
  failureSourceLoadFailed: 'No se pudo preparar el origen del documento.',
  failureUnsupportedCdnV2Editor: 'Esta compilación no incluye el entorno de ejecución del editor de documentos.',
  failureEditingMountRequired: 'El editor de documentos no se pudo adjuntar a la página.',
  failureInputTooLargeForInlineReview:
    'Este documento es demasiado grande para abrirlo sin el proceso de documentos en segundo plano.',
  failureDefault: 'Se produjo un error al abrir este documento.',
} satisfies Partial<Record<keyof typeof english, string>>;
