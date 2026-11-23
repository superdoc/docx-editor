// Main component
export { SuperDocEditor, default } from './SuperDocEditor';
export type {
  CommentInteractionConfig,
  CommentInteractionLevel,
  CommentsConfig,
  CommentsLayout,
  CommentsResponsiveConfig,
  ContextMenuConfig,
  ContextMenuItem,
  ContextMenuOpenContext,
  ContextMenuResolvedItem,
  ContextMenuResolvedSection,
  ContextMenuSection,
  ContextMenuSelectContext,
  ContextMenuSelectPayload,
  ContextMenuSelectReadiness,
  HyperlinkActivationContext,
  HyperlinkActivationHandler,
  HyperlinkActivationResult,
  HyperlinkRenderContext,
  HyperlinkTarget,
  HyperlinksConfig,
  RulerConfig,
  SearchConfig,
  SearchFloatingConfig,
  SearchStrings,
  SuperDocTranslations,
  ToolbarConfig,
  SuperDocExceptionHyperlinkPayload,
  SuperDocPageMarginsChangePayload,
} from 'superdoc';

// Types - extracted from superdoc package for convenience
export type {
  // Component props and ref
  SuperDocEditorProps,
  SuperDocRef,

  // Core types (extracted from superdoc constructor)
  DocumentMode,
  UserRole,
  SuperDocUser,
  SuperDocModules,
  SuperDocConfig,
  SuperDocInstance,

  // Callback props
  CallbackProps,

  // Callback event types
  EditorSurface,
  SuperDocRuntimeEditor,
  SuperDocRuntimeTransaction,
  SuperDocReadyEvent,
  SuperDocEditorCreateEvent,
  SuperDocEditorUpdateEvent,
  SuperDocTransactionEvent,
  SuperDocContentErrorEvent,
  SuperDocExceptionEvent,
  SuperDocZoomChangeEvent,
  SuperDocViewportChangeEvent,
  SuperDocPageMarginsChangeEvent,
} from './types';
