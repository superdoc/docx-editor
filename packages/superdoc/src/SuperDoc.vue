<script setup lang="ts">
import { createCommentContextMenu } from './components/CommentsLayer/comment-context-menu.js';
import type { BuiltInToolbar } from './internal/toolbar/built-in-toolbar.js';
import {
  recordInteraction,
  isWorkflowRecordingEnabled,
  getWorkflowRecording,
} from './internal/diagnostics/interaction-history.js';
import { createTrackedChangePermissionResolver } from './core/collaboration/permissions.js';
import {
  executeFirstPartyCommandAsync,
  executeFirstPartyShortcutAsync,
  registerFirstPartyCommandMutation,
} from './public/ui/create-super-doc-ui.js';
import { getSuperDocUiOwnerId } from './core/superdoc-ui-owner.js';
import '@superdoc/common/styles/common-styles.css';
import { superdocIcons } from './icons.js';
//prettier-ignore
import {
  inject,
  ref,
  shallowRef,
  unref,
  onMounted,
  onBeforeUnmount,
  nextTick,
  computed,
  reactive,
  watch,
  defineAsyncComponent,
  markRaw,
  type Ref,
  type StyleValue,
} from 'vue';
import { storeToRefs } from 'pinia';
import type { HistoryState } from '@superdoc/document-api';
import type { SuperDocActiveEditorExtensions } from './core/extensions/types.js';
import type { SurfaceManager } from './core/surface-manager.js';
import type {
  CollaborationProvider,
  Editor,
  EditorUpdateEvent,
  SuperDocPageMarginsChangePayload,
  SuperDocWorkerFailureDetail,
  LinkPopoverResolution,
  SurfaceRequest,
  V2AuthoringFacade,
  V2AuthoringSelectionCollapse,
} from './core/types/index.js';
import type { V2EditorRuntimeAdapterOptions } from './core/editor-runtime/v2/v2-editor-runtime-adapter.js';

import CommentDialog from './components/CommentsLayer/CommentDialog.vue';
import PdfCommentsLayer from './components/CommentsLayer/PdfCommentsLayer.vue';
import { useWhiteboard } from './components/Whiteboard/use-whiteboard';
import useSelection from './helpers/use-selection';

import { useSuperdocStore } from './stores/superdoc-store';
import { useCommentsStore } from './stores/comments-store';

import { DOCX, PDF } from '@superdoc/common';
import { composeAuthorColorResolver } from '@superdoc/contracts';
import type { CommentModel } from './components/CommentsLayer/use-comment';
import { useHighContrastMode } from './composables/use-high-contrast-mode';
import { useSuperDocI18n } from './composables/use-superdoc-i18n.js';
import { engineUiI18n } from './core/i18n/create-i18n.js';
import { useSuperDocInstance } from './composables/use-superdoc-instance';
import { useCommentSmallScreen } from './composables/use-comment-small-screen.js';
import { useEditorContainerWidth } from './composables/use-editor-container-width.js';
import { useCommentSidebar } from './composables/use-comment-sidebar.js';
import { useCompactCommentPopover } from './composables/use-compact-comment-popover.js';
import { getVisibleThreadAnchorClientY } from './helpers/comment-focus.js';
import { isPlainObject, isThenable } from './helpers/object-guards.js';
import { escapeCssAttributeValue } from './helpers/css-escape.js';
import { mergeCommentsConfig } from './core/config/merge-comments-config.js';
import { normalizeHyperlinksConfig } from './core/config/normalize-hyperlinks-config.js';
import {
  applyV2CommentInvalidationFromMutation,
  getV2TrackedChangeMutationImpact,
  mutationCommittedEventChangedDocument,
} from './helpers/v2-review-mutation-impact.js';
import { resolveV2ReviewTargetCommentId } from './helpers/v2-review-target.js';
import {
  createV2ReviewTargetSidebarSync,
  type V2ReviewTargetSidebarSync,
  type V2SidebarReviewTarget,
} from './helpers/v2-review-target-sidebar-sync.js';
import { createReviewGeometryDelivery } from './helpers/v2-review-geometry-delivery.js';
import {
  createV2AuthorRequiredNotificationGate,
  isV2AuthorRequiredRejection,
  V2_AUTHOR_REQUIRED_CODE,
  V2_AUTHOR_REQUIRED_MESSAGE,
} from './helpers/v2-author-required-rejection.js';
import { toV2BulkDecisionEvent, type V2TrackedChangeBulkDecisionFact } from './helpers/v2-bulk-decision-event.js';
import { toV2TrackedChangesRestoredEvent } from './helpers/v2-tracked-changes-restored-event.js';
import {
  createV2KeyboardEditRejectionException,
  createV2KeyboardEditRejectionNotificationGate,
} from './helpers/v2-keyboard-edit-rejection.js';
import { createV2MutationRejectionCause } from './helpers/v2-mutation-exception.js';
import { DOCUMENT_EDITOR_SELECTION_SOURCE } from './helpers/selection-source.js';
import {
  hasOutsideV2DomRangeSelection,
  shouldPreserveHostV2Selection,
  shouldRetainV2FloatingSelection,
} from './helpers/v2-selection-sync.js';
import { useUiFontFamily } from './composables/useUiFontFamily.js';
import { usePasswordPrompt } from './composables/use-password-prompt.js';
import { useFindReplace } from './composables/use-find-replace.js';
import {
  claimFindShortcut,
  isFindShortcutEvent as isDefaultFindShortcutEvent,
  releaseFindShortcut,
  shouldHandleFindShortcut,
} from './composables/find-shortcut-owner.js';
import { useViewportFit } from './composables/use-viewport-fit.js';
import { useLinkPopover } from './composables/use-link-popover.js';
import { createV2EditorRuntimeAdapter } from './core/editor-runtime/v2/v2-editor-runtime-adapter.js';
import { createV2SessionShortcutRoutes } from './core/editor-runtime/v2/v2-session-shortcut-routes.js';
import { keyboardShortcutResolverKey, type compileKeyboardShortcuts } from './core/config/keyboard-shortcuts.js';
import { createV2SaveQueue } from './core/editor-runtime/v2/v2-save-queue.js';
import { resolveV2DocxExportOptions } from './core/helpers/resolve-docx-export.js';
import { markRuntimeRoot, unmarkRuntimeRoot } from './core/editor-runtime/root-marker.js';
import {
  createDefaultV2Integration,
  type V2GeometryPayload,
  type V2CommittedPageWindow,
  type V2GeometryPublishOptions,
} from './core/v2-integration/v2-integration.js';
import { resolveV2CollaborationTarget } from './core/collaboration/resolve-v2-collaboration-target.js';
import { createCollaborationException } from './core/collaboration/collaboration-exception.js';
import { createDocumentOpenTelemetry } from './core/document-open-telemetry.js';
import {
  translateUnzipDiagnostic,
  translateRenderReadinessDiagnostic,
  translateBootFailureReason,
  translateSsigParseDiagnostic,
} from './internal/diagnostics/translate-diagnostic.js';
import {
  getV2DiagnosticGeneration,
  createV2DiagnosticDedupe,
  isBootDiagnosticRedundant,
} from './internal/diagnostics/diagnostic-dedupe.js';
import type { EditorRendering } from './public/rendering.js';
import SurfaceHost from './components/surfaces/SurfaceHost.vue';
import {
  registerCommentComposerBridge,
  releaseCommentComposerBridge,
  type CommentComposerBridge,
  type CommentComposerResult,
} from './helpers/comment-composer-bridge.js';
import {
  getCommentsLayoutBridge,
  isActiveTrackedChangeContextMenuTarget,
  RIGHT_CLICK_COMMENT_SUPPRESS_MS,
} from './helpers/comment-small-screen.js';

type SuperDocInstance = typeof superdoc;
type StoreDocument = ReturnType<typeof getDocument> & {};
type ShellDocument = Omit<StoreDocument, 'provider'> & {
  html?: string;
  markdown?: string;
  provider?: CollaborationProvider | null;
  container?: unknown;
  setEditor?: (editor: unknown) => void;
  editorMountNonce?: number;
  documentMarginsLastChange?: unknown;
  fieldContext?: Record<string, unknown>;
};
type TrackChangeHighlightColorSet = {
  insertBorder?: string;
  insertBackground?: string;
  deleteBorder?: string;
  deleteBackground?: string;
  formatBorder?: string;
};
type ShellCommentsConfig = {
  highlightHoverColor?: string;
  trackChangeHighlightColors?: TrackChangeHighlightColorSet;
  trackChangeActiveHighlightColors?: TrackChangeHighlightColorSet;
  highlightColors?: unknown;
  highlightOpacity?: unknown;
  layout?: string;
  readOnly?: boolean;
};
type ShellToolbarItem = {
  disabled?: { value?: boolean };
  expand?: unknown;
};
type ShellToolbar = {
  getToolbarItemByName?: (name: string) => unknown;
  updateToolbarState?: () => void;
  pendingSelectionCapture?: BuiltInToolbar['pendingSelectionCapture'];
  ui?: { selection?: { capture?: () => BuiltInToolbar['pendingSelectionCapture'] } };
  toolbar?: BuiltInToolbar['toolbar'];
  toolbarContainer?: HTMLElement | null;
};
type LegacyLayoutEngineOptions = SuperDocInstance['config']['layoutEngineOptions'] & {
  proofing?: SuperDocInstance['config']['proofing'];
  debugLabel?: string;
};
type ShellConfig = SuperDocInstance['config'] & {
  collaboration?: unknown;
  benchmarkTraceEnabled?: boolean;
  annotations?: unknown;
};
type V2CommandMutation = {
  selectionReader?: {
    capture: () => { read: () => Promise<unknown>; isCurrent: (info: unknown) => boolean } | null;
  };
  supports: (memberPath: string) => boolean;
  run: (memberPath: string, args: readonly unknown[]) => unknown;
  runListApply: (input: unknown) => Promise<boolean>;
};
type V2ShortcutUnbind = (() => void) | void | null | undefined;
type V2CommandRoute = {
  executeAsync: (commandId: string, payload?: unknown) => Promise<unknown>;
  executeAfterSelection: (commandId: string, payload?: unknown) => Promise<unknown>;
  getState: (commandId: string) => unknown;
};
type V2BindEditShortcuts = (input: { commandRoute: V2CommandRoute; openLinkWorkflow?: () => void }) => V2ShortcutUnbind;
type V2BindSessionShortcuts = (input: {
  routes: ReturnType<typeof createV2SessionShortcutRoutes>;
  isMutationAllowed: () => boolean;
}) => V2ShortcutUnbind;
type V2SessionDocumentApi = Parameters<typeof createV2SessionShortcutRoutes>[0]['getDocumentApi'] extends () => infer T
  ? T
  : never;
type V2ShortcutBinding = { unbind: V2ShortcutUnbind };
type V2RuntimeHost = V2EditorRuntimeAdapterOptions['host'];
type V2RuntimeEntry = { runtimeId: string; adapter: ReturnType<typeof createV2EditorRuntimeAdapter> };
type V2RuntimeMount = Parameters<ReturnType<typeof createV2EditorRuntimeAdapter>['attachMountHandle']>[0];
type ShellCommentRecord = Record<string, unknown> & {
  commentId?: unknown;
  importedId?: unknown;
  fileId?: unknown;
  documentId?: unknown;
  trackedChange?: unknown;
  selection?: {
    source?: unknown;
    documentId?: unknown;
    selectionBounds?: Record<string, unknown> | null;
  } | null;
};
type ShellCommentPositionEntry = { bounds?: { top?: number } | null; [key: string]: unknown };
type RawCommentsStore = ReturnType<typeof useCommentsStore>;
type ShellCommentsStoreRefs = Omit<
  ReturnType<typeof storeToRefs<RawCommentsStore>>,
  'pendingComment' | 'activeComment' | 'editorCommentPositions'
> & {
  commentsByDocument?: unknown;
  pendingComment: Ref<ShellCommentRecord | null>;
  activeComment: Ref<string | null>;
  editorCommentPositions: Ref<Record<string, unknown>>;
};
type ShellCommentsStoreActions = Omit<
  RawCommentsStore,
  | 'showAddComment'
  | 'handleEditorLocationsUpdate'
  | 'getComment'
  | 'resolveCommentPositionEntry'
  | 'belongsToDocument'
  | 'requestInstantSidebarAlignment'
  | 'peekInstantSidebarAlignment'
  | 'getV2TrackedChangeRowCount'
  | 'reconcileTrackedChangeMutationFromV2'
  | 'remapTrackedChangeIdentities'
  | 'announceV2CommentCreated'
  | 'setActiveComment'
  | 'dropCommentsFromMutationImpact'
  | 'applyReviewWindowFromV2'
> & {
  applyReviewWindowFromV2?: (
    input: Record<string, unknown> & {
      patch: (callback: Parameters<RawCommentsStore['$patch']>[0]) => void;
    },
  ) => unknown;
  dropCommentsFromMutationImpact: NonNullable<
    NonNullable<Parameters<typeof applyV2CommentInvalidationFromMutation>[0]>['commentsStore']
  >['dropCommentsFromMutationImpact'];
  getV2TrackedChangeRowCount: (documentId?: string | null) => number;
  reconcileTrackedChangeMutationFromV2: (input: {
    superdoc: object;
    adapter: unknown;
    documentId: string | null;
    upsertIds?: Iterable<string>;
    removedIds?: Iterable<string>;
    remappedPairs?: Array<{ from: string; to: string }>;
    allResolved?: unknown;
    reconcileMode?: string;
  }) => Promise<{ ok?: boolean; allResolved?: boolean } | null | undefined>;
  remapTrackedChangeIdentities: (
    pairs: Array<{ from: string; to: string }>,
    options: { documentId: string | null },
  ) => void;
  announceV2CommentCreated: (input: { superdoc: object; commentId: unknown }) => Promise<unknown>;
  setActiveComment: (superdoc: object, id: string | null | undefined) => void;
  showAddComment: (
    superdoc: object,
    targetClientY?: number | null,
  ) => Promise<{ ok?: boolean; reason?: string } | null | undefined>;
  handleEditorLocationsUpdate: (
    positions: Record<string, unknown>,
    options?: { retainMissingTrackedChangeGeometry?: boolean; retainedTrackedChangeIds?: Iterable<string> },
  ) => void;
  getComment: (id: string) => ShellCommentRecord | null | undefined;
  resolveCommentPositionEntry: (commentOrId: unknown) => {
    key: string | null;
    entry: ShellCommentPositionEntry | null;
  };
  belongsToDocument: (comment: unknown, activeDocumentId: string) => boolean;
  requestInstantSidebarAlignment: (
    targetY?: number | null,
    threadId?: string | null,
    instanceId?: string | null,
  ) => void;
  peekInstantSidebarAlignment: () => number | null;
};
type V2EditorFailure = {
  reason: string;
  message: string;
  detail: string | null;
  workerFailure?: SuperDocWorkerFailureDetail;
};
type V2ActiveEditorView = {
  editorVersion?: 2;
  documentId?: string;
  options?: { documentId?: string };
  host?: { getHandles?: () => V2HostHandles | null | undefined } | null;
  mount?: { container?: HTMLElement | null } | null;
  pageMetrics?: { setZoom?: (percent: number) => unknown } | null;
  pageLayout?: V2RulerPageLayout | null;
};
type V2Failure = { ok: false; reason: string; detail?: string };
type V2SelectionTargetRead = {
  kind?: string;
  rejection?: { reason?: string; code?: string; detail?: string } | null;
  target?: unknown;
  mode?: string;
  story?: unknown;
};
type V2SelectionHandle = {
  getSnapshot?: () => V2SelectionSnapshot | null;
  toSelectionTarget?: () => V2SelectionTargetRead | null | undefined;
  applyDomSelection?: (selection: Selection | null) => { ok?: boolean; mode?: string } | null | undefined;
  syncVisibleOverlay?: () => void;
  clear?: () => void;
};
type V2SelectionTargetsHandle = {
  apply?: (target: unknown) => unknown;
  applyAndWait?: (target: unknown) => unknown;
  confirmedSelectionTarget?: () => Promise<{
    ok?: boolean;
    target?: unknown;
    mode?: string;
    story?: unknown;
    reason?: string;
  }>;
};
type V2HostHandles = {
  editing?: { selection?: V2SelectionHandle | null; selectionTargets?: V2SelectionTargetsHandle | null } | null;
  selection?: V2SelectionHandle | null;
  trackChanges: { moveFragmentWordIds: (ids: readonly string[]) => unknown };
};
type V2SaveOptions = Parameters<V2RuntimeHost['save']>[0];
type V2ExtensionCommandHandle = {
  id: string;
  getState: () => { disabled?: boolean; label?: string } | null | undefined;
};
type V2EditorHost = V2HostExtensions & V2RuntimeHost;
type V2HostExtensions = {
  save: (options?: V2SaveOptions | Record<string, never>) => Promise<ArrayBuffer>;
  getCapabilities?: () => unknown;
  getExtensionManager?: () => {
    commands: {
      execute: (id: string, payload?: unknown) => Promise<boolean | void>;
      get: (id: string) => V2ExtensionCommandHandle | null | undefined;
      list: () => V2ExtensionCommandHandle[];
    };
    diagnostics: () => ReturnType<SuperDocActiveEditorExtensions['diagnostics']['getSnapshot']>;
  } | null;
  getHostVisuals?: () => unknown;
  getFontRuntime?: () => unknown;
  releaseFocus?: () => boolean;
  getHandles: () => V2HostHandles;
  resolveReviewWindow: (input: unknown) => unknown;
};
type V2SelectionSnapshot = {
  anchor?: {
    fragmentId?: unknown;
    blockId?: unknown;
    blockOffset?: unknown;
    position?: { anchor?: { nativeId?: unknown } | null } | null;
  } | null;
  focus?: { blockId?: unknown; blockOffset?: unknown } | null;
  story?: unknown;
};
type V2RestampEvent = CustomEvent<{ itemIds?: unknown; refreshReason?: string } | null> | null | undefined;
type V2ReviewTarget = V2SidebarReviewTarget;
type V2HostEvent = Record<string, unknown> & {
  type: string;
  dryRun?: boolean;
  state?: Readonly<HistoryState>;
  reviewMutation?: { token?: string } | null;
  previous?: V2ReviewTarget | null;
  next?: V2ReviewTarget | null;
  reviewChanged?: boolean;
  diagnostics?: Parameters<typeof translateSsigParseDiagnostic>[0][];
  generation?: unknown;
  trackedChangeBulkDecision?: V2TrackedChangeBulkDecisionFact | null;
  trackedChangeAllResolved?: unknown;
  origin?: string;
  direction?: string;
  reviewSidecarOnly?: boolean;
};
type V2ReceiptFailure = { code?: string; message?: string; detail?: string; reason?: string };
type V2Receipt =
  | (V2ReceiptFailure & {
      ok?: boolean;
      success?: boolean;
      failure?: V2ReceiptFailure | null;
    })
  | null
  | undefined;
type V2DocumentApi = V2SessionDocumentApi & {
  query?: { match?: (input: unknown) => Promise<{ items?: unknown; total?: unknown } | null | undefined> };
  text?: { replace?: (input: unknown) => Promise<V2Receipt> };
  clipboard?: {
    serializeSelection?: (input: unknown) => Promise<{ payload?: unknown; plan?: unknown } | null | undefined>;
    insert?: (input: unknown) => Promise<V2Receipt>;
  };
  blocks?: { list?: (input: unknown) => unknown };
};
type V2QueryItem = { target?: unknown; handle?: { ref?: unknown } | null };
type V2SelectionTarget = { kind?: unknown; start?: unknown; end?: unknown; story?: unknown };
type V2AuthoringMode = 'direct' | 'tracked';
type V2EditorReadyPayload = {
  [key: string]: unknown;
  host: V2EditorHost;
  mount?: (V2RuntimeMount & { focus?: { focus?: (options?: unknown) => unknown } | null }) | null;
  documentId: string;
  capabilities?: unknown;
  bindEditShortcuts?: V2BindEditShortcuts | null;
  bindSessionShortcuts?: V2BindSessionShortcuts | null;
  commentsAdapter?: unknown;
  trackedChangesAdapter?: unknown;
  contextMenu?: unknown;
  viewportQuery?: unknown;
  imageSelection?: unknown;
  documentApi?: V2DocumentApi | null;
  documentMutationReadiness?: { whenPainted?: (receipt: unknown) => unknown } | null;
  documentApiUnavailableReason?: string | null;
  rendering?: EditorRendering;
  pageMetrics?: unknown;
  pageLayout?: V2RulerPageLayout | null;
  pageFurniture?: unknown;
  presence?: unknown;
  lock?: unknown;
  connection?: unknown;
  collaborationProvider?: CollaborationProvider | null;
  fonts?: unknown;
  replaceFile?: (source: unknown) => Promise<{ state?: string } | null | undefined>;
  upgradeToCollaboration?: (source: unknown, collaboration: unknown) => Promise<unknown>;
  documentOpenToken?: object | null;
};
type V2RulerPageLayout = {
  getActiveRulerContext?: () =>
    | { pageIndex?: number; base?: { widthPx?: number }; zoom?: { scale?: number } }
    | null
    | undefined;
  subscribeActiveRulerContext?: (listener: (context: { pageIndex?: number } | null | undefined) => void) => () => void;
  getViewedRulerPage?: () => unknown;
};
type V2EditorFailedPayload = {
  documentId?: string | null;
  reason?: unknown;
  detail?: unknown;
  workerFailure?: SuperDocWorkerFailureDetail | null;
  bootErrorName?: unknown;
  diagnostics?: unknown;
  generation?: unknown;
  cause?: unknown;
};
type V2DiagnosticRecord = Parameters<typeof translateUnzipDiagnostic>[0];
type V2Diagnostic = NonNullable<ReturnType<typeof translateUnzipDiagnostic>>;
type V2DiagnosticsPayload = {
  documentId?: unknown;
  diagnostics?: unknown;
  generation?: unknown;
  snapshot?: { diagnostics?: unknown; presentationStatus?: string; renderStage?: string } | null;
};
type ShellSelection = {
  selectionBounds?: { top: number; left: number; right?: number; bottom?: number } | null;
  source?: unknown;
};
type V2PageMarginsChangeEvent = Omit<SuperDocPageMarginsChangePayload, 'documentId' | 'editorVersion'>;
type ShellPdfViewer = { updateScale: (scale: number) => void };
type V2CollaborationResolution =
  | { state: 'absent' }
  | { state: 'invalid'; failure: { code: string; message: string } }
  | { state: 'valid'; config: Record<string, unknown> };

const WhiteboardLayer = defineAsyncComponent(() => import('./components/Whiteboard/WhiteboardLayer.vue'));
const PdfViewer = defineAsyncComponent(() => import('./components/PdfViewer/PdfViewer.vue'));
const FloatingComments = shallowRef<typeof import('./components/CommentsLayer/FloatingComments.vue').default | null>(
  null,
);
let floatingCommentsLoad: Promise<void> | null = null;
const floatingCommentsLoadFailed = ref(false);
const getDocumentLoadPassword = (doc: ShellDocument) => doc.password ?? proxy.$superdoc.config.password;
const resolveDocumentV2Collaboration = (doc: ShellDocument | null | undefined): V2CollaborationResolution => {
  const rawConfig = doc?.v2Collaboration;
  const config = rawConfig && typeof rawConfig === 'object' && 'value' in rawConfig ? rawConfig.value : rawConfig;
  if (config == null) return { state: 'absent' };
  const resolution = resolveV2CollaborationTarget({
    v2Collaboration: config,
    documentType: doc?.type ?? null,
    documentCount: documents.value.length,
    ...(typeof window !== 'undefined' ? { authEndpointBaseUrl: window.location.href } : {}),
  });
  if (!resolution.ok) {
    return {
      state: 'invalid',
      failure: {
        code:
          resolution.reason === 'invalid-room-mode'
            ? 'collaboration-open-intent-invalid'
            : 'collaboration-config-invalid',
        message: `SuperDoc rejected the v2 collaboration configuration (${resolution.reason}).`,
      },
    };
  }
  const { providerFamily: providerType, ...target } = resolution.target;
  return {
    state: 'valid',
    config: { providerType, ...target },
  };
};

const superdocStore = useSuperdocStore();
const commentsStore = useCommentsStore() as ShellCommentsStoreActions;

//prettier-ignore
const {
  documents,
  isReady,
  areDocumentsReady,
  selectionPosition,
  activeSelection,
  activeZoom,
  zoomMode,
  measurementUnit,
  viewportMetrics,
} = storeToRefs(superdocStore);
const { handlePageReady, modules, user, getDocument } = superdocStore;

const i18n = useSuperDocI18n();
const v2RulerI18n = computed(() => engineUiI18n(i18n));
const surfaceManager = inject<SurfaceManager | null>('surfaceManager', null);
const passwordPrompt = usePasswordPrompt({
  getSurfaceManager: () => surfaceManager,
  getPasswordPromptConfig: () => proxy.$superdoc?.config?.modules?.surfaces?.passwordPrompt,
  translate: i18n.t,
  onUnhandled: (doc, errorCode, originalException) => {
    proxy.$superdoc?.emit('exception', {
      error: originalException?.error ?? new Error(`Password prompt unhandled: ${errorCode}`),
      editor: originalException?.editor ?? null,
      code: errorCode,
      documentId: doc?.id,
    });
  },
});

//prettier-ignore
const {
  getConfig,
  documentsWithConverations,
  pendingComment,
  activeComment,
  skipSelectionUpdate,
  commentsByDocument,
  isCommentsListVisible,
  isActiveCommentFromCommentsList,
  isFloatingCommentsReady,
  generalCommentIds,
  hasSyncedCollaborationComments,
  editorCommentPositions,
  hasInitializedLocations,
  isCommentHighlighted,
  hasOpenTrackedChanges,
} = storeToRefs(commentsStore as RawCommentsStore) as ShellCommentsStoreRefs;
const {
  showAddComment,
  handleEditorLocationsUpdate,
  addComment,
  getComment,
  resolveCommentPositionEntry,
  requestInstantSidebarAlignment,
  peekInstantSidebarAlignment,
  clearInstantSidebarAlignment,
} = commentsStore;
const { proxy, superdoc } = useSuperDocInstance();
const resolveKeyboardShortcut = inject<ReturnType<typeof compileKeyboardShortcuts> | undefined>(
  keyboardShortcutResolverKey,
  undefined,
);
const commentsLayoutBridge = getCommentsLayoutBridge(superdoc);
const documentOpenTelemetry = createDocumentOpenTelemetry(superdoc.config);

const resolvedEditorIntegration = createDefaultV2Integration();
const V2DocumentEditor = markRaw(resolvedEditorIntegration.EditorComponent);
const V2Ruler = resolvedEditorIntegration.RulerComponent ? markRaw(resolvedEditorIntegration.RulerComponent) : null;

const floatingComments = computed(() => {
  const currentFloatingComments = unref(commentsStore.getFloatingComments);
  return Array.isArray(currentFloatingComments) ? currentFloatingComments : [];
});

const { isHighContrastMode } = useHighContrastMode();
const { configuredUiFontFamily } = useUiFontFamily();

const isViewingMode = () => commentsStore.viewingVisibility.documentMode === 'viewing';
const allowSelectionInViewMode = () => !!proxy?.$superdoc?.config?.allowSelectionInViewMode;
const isViewingCommentsVisible = computed(
  () => isViewingMode() && commentsStore.viewingVisibility.commentsVisible === true,
);
const isFindReplaceEnabled = computed(() => {
  return proxy?.$superdoc?.uiConfig?.search?.enabled === true;
});
const isViewingTrackChangesVisible = computed(
  () => isViewingMode() && commentsStore.viewingVisibility.trackChangesVisible === true,
);
const shouldRenderCommentsInViewing = computed(() => commentsStore.shouldRenderReviewInViewing);

const resolvedProofingConfig = computed(() => {
  if (proxy.$superdoc.config.proofing !== undefined) {
    return proxy.$superdoc.config.proofing;
  }
  return (proxy.$superdoc.config.layoutEngineOptions as LegacyLayoutEngineOptions | undefined)?.proofing;
});

const commentsModuleConfig = computed(() => {
  const config = modules.comments;
  if (config === false || config == null) return null;
  const presentation = proxy.$superdoc?.uiConfig?.comments?.options;
  return mergeCommentsConfig(config, { ...presentation, layout: proxy.$superdoc.getCommentsLayout().requested });
});

const superdocStyleVars = computed(() => {
  const vars: Record<string, string> = configuredUiFontFamily ? { '--sd-ui-font-family': configuredUiFontFamily } : {};

  const commentsConfig: ShellCommentsConfig | null = commentsModuleConfig.value;
  if (!commentsConfig) return vars;

  if (commentsConfig.highlightHoverColor) {
    vars['--sd-comments-highlight-hover'] = commentsConfig.highlightHoverColor;
  }

  const trackChangeColors: TrackChangeHighlightColorSet = commentsConfig.trackChangeHighlightColors || {};
  const activeTrackChangeColors: TrackChangeHighlightColorSet = {
    ...trackChangeColors,
    ...commentsConfig.trackChangeActiveHighlightColors,
  };
  if (activeTrackChangeColors.insertBorder)
    vars['--sd-tracked-changes-insert-border'] = activeTrackChangeColors.insertBorder;
  if (activeTrackChangeColors.insertBackground)
    vars['--sd-tracked-changes-insert-background'] = activeTrackChangeColors.insertBackground;
  if (activeTrackChangeColors.deleteBorder)
    vars['--sd-tracked-changes-delete-border'] = activeTrackChangeColors.deleteBorder;
  if (activeTrackChangeColors.deleteBackground)
    vars['--sd-tracked-changes-delete-background'] = activeTrackChangeColors.deleteBackground;
  if (activeTrackChangeColors.formatBorder)
    vars['--sd-tracked-changes-format-border'] = activeTrackChangeColors.formatBorder;

  return vars;
});

const superdocRoot = ref<HTMLDivElement | null>(null);
const layers = ref<HTMLDivElement | null>(null);
const rightSidebarRef = ref<HTMLDivElement | null>(null);
const pdfViewerRef = ref<ShellPdfViewer | ShellPdfViewer[] | null>(null);
const toolsMenuPosition = reactive<{ top: string | undefined | null; right: string; zIndex: number }>({
  top: null,
  right: '-25px',
  zIndex: 101,
});
const { editorContainerWidth } = useEditorContainerWidth(superdocRoot);
const {
  isCompactCommentsMode,
  recalculateCompactCommentsMode,
  resolveCompactCommentsMode,
  ensureCompactMeasurementObserver,
} = useCommentSmallScreen({
  commentsModuleConfig,
  superdocRoot,
  layers,
  onLayoutResolved: (compact) => commentsLayoutBridge?.setEffective(compact ? 'inline' : 'sidebar'),
});

const isV2Mode = computed(() => true);

const v2GeometryRender = shallowRef<V2GeometryPayload | null>(null);
const v2GeometryAvailable = ref(false);
const v2ReviewSidebarUnlocked = ref(false);
const v2GeometryEpoch = ref<number | null>(null);
let v2GeometryRafHandle = 0;
let v2GeometryReplayRafHandle = 0;
let v2GeometryReplayGeneration = 0;
let pendingInlineCommentDismissal: { documentId: string; refresh: () => void } | null = null;
const retireInlineCommentDismissal = (documentId?: string | null) => {
  if (documentId === undefined || pendingInlineCommentDismissal?.documentId === documentId)
    pendingInlineCommentDismissal = null;
};
const refreshInlineCommentDismissal = (documentId: string | null) => {
  if (pendingInlineCommentDismissal?.documentId === documentId) pendingInlineCommentDismissal.refresh();
};
let inlineCommentSelectionSignal: {
  documentId?: string;
  snapshot?: V2SelectionSnapshot | null;
  hasRangeSelection: boolean;
} | null = null;
let v2TrackedChangeRestampRetainPaints = 0;
let v2TrackedChangeRestampRetentionReason: string | null = null;
const TRACKED_CHANGE_CARRIERS_RESTAMPED_EVENT = 'superdoc:v2-tracked-change-carriers-restamped';

const activeEditorRef = computed(() => proxy.$superdoc.activeEditor);

const getSuperDocUI = () => proxy.$superdoc?.ui ?? null;
const UNAVAILABLE_COMMAND_STATE = Object.freeze({ enabled: false, active: false, supported: false });
const UNAVAILABLE_COMMAND_RESULT = false;

const findReplace = useFindReplace({
  getSurfaceManager: () => surfaceManager,
  getActiveEditor: () => proxy.$superdoc?.activeEditor,
  activeEditorRef,
  getFindReplaceConfig: () =>
    proxy.$superdoc?.uiConfig?.search?.enabled ? proxy.$superdoc.uiConfig.search.options : false,
  getSuperDocUI,
  translate: i18n.t,
});
const getLinkPopoverSurfaceManager = (): Pick<SurfaceManager, 'open'> | null => {
  if (surfaceManager) return surfaceManager;
  if (typeof proxy.$superdoc?.openSurface !== 'function') return null;
  return {
    open: (request: SurfaceRequest) => proxy.$superdoc.openSurface(request),
  };
};
const getHyperlinkActivationHandler = () => {
  const config = normalizeHyperlinksConfig(proxy.$superdoc?.config);
  return config.editableActivationDisabled ? (): LinkPopoverResolution => ({ type: 'none' }) : config.handler;
};
const getHyperlinkActivationSource = () => normalizeHyperlinksConfig(proxy.$superdoc?.config).handlerSource;
const getBuiltInLinkEditorDisabled = () => normalizeHyperlinksConfig(proxy.$superdoc?.config).builtInEditorDisabled;
const shouldInterceptNavigationOnlyHyperlinks = () =>
  normalizeHyperlinksConfig(proxy.$superdoc?.config).interceptsNavigationOnly;
const linkPopover = useLinkPopover({
  getSurfaceManager: getLinkPopoverSurfaceManager,
  getActiveEditor: () => proxy.$superdoc?.activeEditor,
  getUi: getSuperDocUI,
  getActivationHandler: getHyperlinkActivationHandler,
  getActivationHandlerSource: getHyperlinkActivationSource,
  getBuiltInEditorDisabled: getBuiltInLinkEditorDisabled,
  shouldInterceptNavigationOnlyHyperlinks,
  getLayerElement: () => layers.value,
  emitException: (payload) => {
    proxy.$superdoc?.emit('exception', {
      ...payload,
      editor: proxy.$superdoc?.activeEditor ?? null,
    });
  },
});

const pdfConfig: Partial<NonNullable<SuperDocInstance['config']['modules']['pdf']>> =
  superdoc.config.modules?.pdf || {};

const handleDocumentReady = (documentId: string, container: unknown) => {
  const doc: ShellDocument | undefined = getDocument(documentId);
  if (!doc || (doc.loadScope && !doc.loadScope.finish())) return;
  doc.isReady = true;
  doc.container = container;
  if (areDocumentsReady.value) {
    if (!(proxy.$superdoc.config as ShellConfig).collaboration) isReady.value = true;
  }

  ensureInitialFallbackZoom();
  isFloatingCommentsReady.value = true;
  hasInitializedLocations.value = true;
  proxy.$superdoc.broadcastPdfDocumentReady();
};

const getPendingCommentTargetClientY = () => {
  if (!selectionPosition.value || !layers.value) return null;

  const isPdf = selectionPosition.value.source === 'pdf';
  const zoom = isPdf ? (activeZoom.value ?? 100) / 100 : 1;
  const top = Number(selectionPosition.value.top);
  if (!Number.isFinite(top)) return null;

  return layers.value.getBoundingClientRect().top + top * zoom;
};

let composerOpenRequest = 0;
const handleCommentToolClick = async (revealSelection: boolean): Promise<CommentComposerResult> => {
  const request = ++composerOpenRequest;
  if (!isCommentsEnabled.value) return { ok: false, reason: 'comments-disabled' };
  if (getConfig.value?.readOnly) return { ok: false, reason: 'read-only' };
  if (commentsStore.hasCommentDraft) return { ok: false, reason: 'comment-draft-active' };
  if (isV2Mode.value) {
    cancelScheduledV2DomSelectionSync();
    if (applyCurrentV2DomSelection()?.ok === false) return { ok: false, reason: 'editing-range-required' };
    if (revealSelection && v2HasRangeSelection.value) {
      const ui = superdoc.ui;
      const editor = superdoc.activeEditor;
      const activation = commentsStore.commentActivationRevision;
      const originalSelection = JSON.stringify(v2SelectionSnapshot.value);
      const target = ui.selection.getSnapshot().target;
      if (target) {
        const revealed = await ui.viewport.scrollIntoView({ target, block: 'center', behavior: 'instant' });
        if (
          request !== composerOpenRequest ||
          superdoc.activeEditor !== editor ||
          commentsStore.hasCommentDraft ||
          activation !== commentsStore.commentActivationRevision ||
          JSON.stringify(v2SelectionSnapshot.value) !== originalSelection ||
          JSON.stringify(ui.selection.getSnapshot().target) !== JSON.stringify(target)
        ) {
          return { ok: false, reason: 'pending-comment-superseded' };
        }
        if (!revealed.success) return { ok: false, reason: 'selection-not-visible' };
      }
      const anchor = findV2SelectionAnchorElement();
      if (!anchor?.getClientRects().length) return { ok: false, reason: 'selection-not-visible' };
      const bounds = anchor.getBoundingClientRect();
      if (!target || bounds.bottom <= 0 || bounds.top >= anchor.ownerDocument.documentElement.clientHeight) {
        anchor.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
    }
  }
  const result = await showAddComment(proxy.$superdoc, getPendingCommentTargetClientY());
  if (result?.ok === false) return { ok: false, reason: result.reason };
  if (!isV2Mode.value) return { ok: true };

  const pendingPosition = buildV2PendingPositionEntry();
  if (pendingPosition) publishV2PendingPositionEntry(pendingPosition);
  return { ok: true };
};

const handleToolClick = async (tool: string, revealSelection = false): Promise<CommentComposerResult> => {
  const toolOptions: Record<string, (selection?: unknown, position?: unknown) => Promise<CommentComposerResult>> = {
    comments: () => handleCommentToolClick(revealSelection),
  };

  const result =
    tool in toolOptions
      ? await toolOptions[tool](activeSelection.value, selectionPosition.value)
      : { ok: false, reason: 'unknown-tool' };

  activeSelection.value = null;
  toolsMenuPosition.top = null;
  return result;
};

const commentComposerBridge: CommentComposerBridge = {
  open: () => handleToolClick('comments', true),
  close: () => {
    ++composerOpenRequest;
    if (pendingComment.value) commentsStore.removePendingComment(proxy.$superdoc);
    else commentsStore.cancelPendingCommentRequest();
  },
};
registerCommentComposerBridge(superdoc, commentComposerBridge);

const handleHighlightClick = () => (toolsMenuPosition.top = null);

const subDocumentRoots = new Map<string, HTMLElement>();
const v2Runtimes = new Map<string, V2RuntimeEntry>();
const v2CommandShortcutBindings = new Map<string, V2ShortcutBinding>();
const v2SessionShortcutBindings = new Map<string, V2ShortcutBinding>();
const v2ReviewTargetSidebarSyncs = new Map<string, V2ReviewTargetSidebarSync>();
let v2RuntimeSeq = 0;

const clearV2ReviewTargetSidebarSync = (documentId: string) => {
  const sync = v2ReviewTargetSidebarSyncs.get(documentId);
  if (!sync) return;
  v2ReviewTargetSidebarSyncs.delete(documentId);
  sync.detach();
};

const installV2ReviewTargetSidebarSync = (documentId: string, trackedChangesAdapter: unknown) => {
  clearV2ReviewTargetSidebarSync(documentId);
  const sync = createV2ReviewTargetSidebarSync((target) => syncSidebarActiveCommentFromV2ReviewTarget(target));
  sync.attach(trackedChangesAdapter);
  v2ReviewTargetSidebarSyncs.set(documentId, sync);
};

const clearV2CommandShortcutBinding = (documentId: string) => {
  const entry = v2CommandShortcutBindings.get(documentId);
  if (!entry) return;
  v2CommandShortcutBindings.delete(documentId);
  try {
    entry.unbind?.();
  } catch (err) {
    console.warn('[SuperDoc] v2 command-shortcut unbind failed', err);
  }
};

const getShellToolbarItem = (toolbar: ShellToolbar, name: string) =>
  toolbar.getToolbarItemByName?.(name) as ShellToolbarItem | undefined;

const resolveV2LinkWorkflowOpener = () => {
  const toolbar: ShellToolbar | null | undefined = proxy.$superdoc?.toolbar;
  if (!toolbar || typeof toolbar.getToolbarItemByName !== 'function') return null;
  return () => {
    const linkItem = getShellToolbarItem(toolbar, 'link');
    if (!linkItem || linkItem.disabled?.value === true) return;
    toolbar.pendingSelectionCapture = toolbar.ui?.selection?.capture?.() ?? null;
    if (linkItem.expand && typeof linkItem.expand === 'object' && 'value' in linkItem.expand) {
      linkItem.expand.value = true;
    }
    toolbar.updateToolbarState?.();
  };
};

const installV2CommandShortcutBinding = ({
  documentId,
  bindEditShortcuts,
}: {
  documentId: string | null | undefined;
  bindEditShortcuts: V2BindEditShortcuts | null | undefined;
}) => {
  if (!documentId) return;
  clearV2CommandShortcutBinding(documentId);
  if (typeof bindEditShortcuts !== 'function') return;
  getSuperDocUI();
  const openLinkWorkflow = resolveV2LinkWorkflowOpener();
  const unbind = bindEditShortcuts({
    commandRoute: {
      executeAsync: (commandId: string, payload?: unknown) => {
        const ui = getSuperDocUI();
        if (!ui) return Promise.resolve(UNAVAILABLE_COMMAND_RESULT);
        return executeFirstPartyCommandAsync(ui, commandId, payload);
      },
      executeAfterSelection: (commandId: string, payload?: unknown) => {
        const ui = getSuperDocUI();
        return ui
          ? executeFirstPartyShortcutAsync(ui, commandId, payload)
          : Promise.resolve(UNAVAILABLE_COMMAND_RESULT);
      },
      getState: (commandId: string) => getSuperDocUI()?.commands.get(commandId).getState() ?? UNAVAILABLE_COMMAND_STATE,
    },
    ...(openLinkWorkflow ? { openLinkWorkflow } : {}),
  });
  v2CommandShortcutBindings.set(documentId, { unbind });
};

const clearV2SessionShortcutBinding = (documentId: string) => {
  const entry = v2SessionShortcutBindings.get(documentId);
  if (!entry) return;
  v2SessionShortcutBindings.delete(documentId);
  try {
    entry.unbind?.();
  } catch (err) {
    console.warn('[SuperDoc] v2 session-shortcut unbind failed', err);
  }
};

const installV2SessionShortcutBinding = ({
  documentId,
  host,
  bindSessionShortcuts,
  documentApi,
  firstPartyCommandMutation,
}: {
  documentId: string | null | undefined;
  host: Pick<V2EditorHost, 'releaseFocus'> | null | undefined;
  bindSessionShortcuts: V2BindSessionShortcuts | null | undefined;
  documentApi: V2SessionDocumentApi;
  [key: string]: unknown;
}) => {
  if (!documentId) return;
  clearV2SessionShortcutBinding(documentId);
  if (typeof bindSessionShortcuts !== 'function') return;
  const mutation = firstPartyCommandMutation as V2CommandMutation | undefined;
  let current = true;
  const routes = createV2SessionShortcutRoutes({
    documentMode: {
      get: () => {
        if (!current || getConfig.value?.readOnly) return null;
        const toolbar: ShellToolbar | null | undefined = proxy.$superdoc?.toolbar;
        if (!toolbar) return null;
        const item = getShellToolbarItem(toolbar, 'documentMode');
        if (!item || item.disabled?.value) return null;
        const control = toolbar.toolbarContainer?.querySelector('[data-item="btn-documentMode"]');
        if (!control || control.closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"], :disabled')) {
          return null;
        }
        const visible =
          control.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ??
          control.getClientRects().length > 0;
        return visible ? proxy.$superdoc?.config?.documentMode : null;
      },
      set: (mode) => proxy.$superdoc?.setDocumentMode(mode),
    },
    captureTotalPageCountContext: () => {
      const mount = getActiveV2MountContainer();
      const selection = inlineCommentSelectionSignal;
      if (
        !mount ||
        selection?.documentId !== documentId ||
        !selection.snapshot ||
        !mount.hasAttribute('data-sd-active-header-footer-kind') ||
        !mount.contains(mount.ownerDocument.activeElement)
      )
        return null;
      return () =>
        current &&
        !isViewingMode() &&
        getActiveV2MountContainer() === mount &&
        mount.hasAttribute('data-sd-active-header-footer-kind') &&
        mount.contains(mount.ownerDocument.activeElement) &&
        inlineCommentSelectionSignal === selection;
    },
    resolveToolbarElement: () =>
      (proxy.$superdoc?.toolbar as ShellToolbar | null | undefined)?.toolbarContainer ?? null,
    releaseDocumentFocus: () => current && host?.releaseFocus?.() === true,
    getDocumentApi: () => documentApi ?? null,
    ...(mutation
      ? {
          ...(mutation.supports?.('fields.refresh')
            ? { refreshFields: async () => (await mutation.run('fields.refresh', [])) === true }
            : {}),
          runReferenceMutation: (memberPath, input) =>
            current && !isViewingMode() ? mutation.run(memberPath, [input]) : undefined,
        }
      : {}),
    pageNumberCommand: {
      isEnabled: () => getSuperDocUI()?.commands.get('page-number-insert').getState().enabled === true,
      execute: () => {
        const ui = getSuperDocUI();
        return ui
          ? executeFirstPartyCommandAsync(ui, 'page-number-insert')
          : Promise.resolve(UNAVAILABLE_COMMAND_RESULT);
      },
    },
  });
  const unbind = bindSessionShortcuts({
    routes,
    isMutationAllowed: () => !isViewingMode(),
  });
  v2SessionShortcutBindings.set(documentId, {
    unbind: () => {
      current = false;
      unbind?.();
    },
  });
};

const setSubDocumentRoot = (doc: ShellDocument | null | undefined, el: HTMLElement | null) => {
  if (!doc?.id) return;
  if (el) subDocumentRoots.set(doc.id, el);
  else subDocumentRoots.delete(doc.id);
};

const readDocumentPaintOrigin = (documentId: string | undefined) =>
  (documentId &&
    subDocumentRoots.get(documentId)?.querySelector('[data-sd-worker-dom-root]')?.getBoundingClientRect()) ||
  null;

const clearV2RuntimeRegistration = (documentId: string) => {
  clearV2ReviewTargetSidebarSync(documentId);
  clearV2CommandShortcutBinding(documentId);
  clearV2SessionShortcutBinding(documentId);
  const document: ShellDocument | undefined = getDocument(documentId);
  const provider = document?.provider ?? null;
  if (provider && proxy.$superdoc.provider === provider) {
    proxy.$superdoc.provider = undefined;
  }
  if (document && provider?.sendStateless) {
    document.provider = null;
  }
  const entry = v2Runtimes.get(documentId);
  if (!entry) return;
  entry.adapter.detach();
  proxy.$superdoc['unregisterEditorRuntime'](entry.runtimeId);
  v2Runtimes.delete(documentId);
  const hostRoot = subDocumentRoots.get(documentId);
  if (hostRoot) unmarkRuntimeRoot(hostRoot);
};

const registerV2Runtime = ({
  documentId,
  host,
  mount,
  facade,
}: {
  documentId: string;
  host: V2RuntimeHost;
  mount: V2RuntimeMount | null | undefined;
  facade: unknown;
}) => {
  const root = subDocumentRoots.get(documentId);
  if (!root) {
    console.warn('[SuperDoc] v2 runtime host root unavailable; skipping runtime registration for', documentId);
    return false;
  }

  if (v2Runtimes.has(documentId)) {
    clearV2RuntimeRegistration(documentId);
  }

  const runtimeId = `v2:${documentId}:${++v2RuntimeSeq}`;
  const adapter = createV2EditorRuntimeAdapter({
    id: runtimeId,
    documentId,
    root,
    host,
    getLegacyEditorProjection: () => facade,
    onUnregister: (id) => {
      proxy.$superdoc['unregisterEditorRuntime'](id);
      const current = v2Runtimes.get(documentId);
      if (current && current.runtimeId === id) v2Runtimes.delete(documentId);
      const hostRoot = subDocumentRoots.get(documentId);
      if (hostRoot) unmarkRuntimeRoot(hostRoot);
    },
  });

  adapter.attachMountHandle(mount ?? null);
  markRuntimeRoot(root, runtimeId);
  proxy.$superdoc['registerEditorRuntime'](adapter.runtime);
  v2Runtimes.set(documentId, { runtimeId, adapter });
  proxy.$superdoc['setActiveRuntime'](runtimeId, 'v2-editor-ready');
  return true;
};

const v2ReviewWindowController = resolvedEditorIntegration.createReviewWindowController({
  applyReviewWindow: (ctx, result) =>
    commentsStore.applyReviewWindowFromV2?.({
      superdoc: ctx?.superdoc,
      commentsAdapter: ctx?.commentsAdapter,
      trackedChangesAdapter: ctx?.trackedChangesAdapter,
      documentId: ctx?.documentId,
      commentItems: result?.comments?.items,
      trackedChangeItems: result?.trackedChanges?.items,
      preparedReview: result?.preparedReview,
      requestedCommentIds: result?.comments?.requestedIds,
      requestedTrackedChangeIds: result?.trackedChanges?.requestedIds,
      unresolvedCommentIds: result?.comments?.unresolvedCommentIds,
      trackedList: {
        complete: false,
        visibleWindowSource: 'visible-window',
      },
      patch: (callback) => commentsStore.$patch(callback),
    }) ?? { ok: false, reason: 'store-action-missing' },
});

const v2EditorFailures = ref<Record<string, V2EditorFailure>>({});

const v2DiagnosticDedupe = createV2DiagnosticDedupe();

const v2AuthorRequiredGate = createV2AuthorRequiredNotificationGate();
const v2EditRejectedGate = createV2KeyboardEditRejectionNotificationGate();
const v2MutationNoticeScope = (documentId: string | null | undefined) =>
  typeof documentId === 'string' && documentId.length > 0 ? `document:${documentId}` : 'document:default';

const clearV2MutationRejectionNotifications = (documentId: string | null | undefined) => {
  const scope = v2MutationNoticeScope(documentId);
  v2AuthorRequiredGate.clear(scope);
  v2EditRejectedGate.clear(scope);
};

const maybeNotifyV2AuthorRequired = (documentId: string | null, event: V2HostEvent) => {
  if (!v2AuthorRequiredGate.shouldNotify(v2MutationNoticeScope(documentId), event)) return;
  proxy.$superdoc.emit('exception', {
    error: new Error(V2_AUTHOR_REQUIRED_MESSAGE, { cause: createV2MutationRejectionCause(event) }),
    code: V2_AUTHOR_REQUIRED_CODE,
    editor: null,
    ...(typeof documentId === 'string' && documentId.length > 0 ? { documentId } : {}),
  });
};

const maybeNotifyV2EditRejected = (documentId: string | null, event: V2HostEvent) => {
  if (!v2EditRejectedGate.shouldNotify(v2MutationNoticeScope(documentId), event)) return;
  proxy.$superdoc.emit('exception', createV2KeyboardEditRejectionException(documentId, event));
};

const getV2EditorFailure = (documentId: string | null | undefined) =>
  documentId && v2EditorFailures.value[documentId] ? v2EditorFailures.value[documentId] : null;

const setV2EditorFailure = (documentId: string | null, failure: V2EditorFailure) => {
  if (!documentId) return;
  v2EditorFailures.value = { ...v2EditorFailures.value, [documentId]: failure };
};

const clearV2EditorFailure = (documentId: string | null | undefined) => {
  if (!documentId || !v2EditorFailures.value[documentId]) return;
  const next = { ...v2EditorFailures.value };
  delete next[documentId];
  v2EditorFailures.value = next;
};

const clearActiveV2EditorFacade = (documentId: string | null = null) => {
  const activeEditor = proxy.$superdoc?.activeEditor as V2ActiveEditorView | null | undefined;
  const activeDocumentId = documentId ?? activeEditor?.documentId ?? activeEditor?.options?.documentId ?? null;
  if (!activeDocumentId) {
    if (activeEditor?.editorVersion === 2) {
      proxy.$superdoc.setActiveEditor(null);
    }
    return;
  }

  if (documentId && activeEditor?.editorVersion === 2) {
    const currentDocumentId = activeEditor.documentId ?? activeEditor.options?.documentId ?? null;
    if (currentDocumentId && currentDocumentId !== documentId) return;
  }

  const doc: ShellDocument | null | undefined = activeDocumentId ? getDocument(activeDocumentId) : null;
  if (doc) {
    doc.isReady = false;
    if (typeof doc.setEditor === 'function') doc.setEditor(null);
  }
  const hadRegisteredRuntime = v2Runtimes.has(activeDocumentId);
  clearV2RuntimeRegistration(activeDocumentId);
  if (!hadRegisteredRuntime && activeEditor?.editorVersion === 2) {
    const currentDocumentId = activeEditor.documentId ?? activeEditor.options?.documentId ?? null;
    if (currentDocumentId === activeDocumentId) {
      proxy.$superdoc.setActiveEditor(null);
    }
  }
};

const createV2ExtensionsFacet = (host: V2EditorHost | null | undefined): SuperDocActiveEditorExtensions | null => {
  const manager = typeof host?.getExtensionManager === 'function' ? host.getExtensionManager() : null;
  if (!manager) return null;
  const registry = manager.commands;
  return {
    commands: {
      execute: (id: string, payload?: unknown) => registry.execute(id, payload),
      getState: (id: string) => {
        const handle = registry.get(id);
        if (!handle) return null;
        const state = handle.getState() ?? {};
        return { enabled: !state.disabled, reason: null };
      },
      list: () =>
        registry.list().map((handle: V2ExtensionCommandHandle) => {
          const state = handle.getState() ?? {};
          return state.label ? { id: handle.id, label: state.label } : { id: handle.id };
        }),
    },
    diagnostics: {
      getSnapshot: () => manager.diagnostics(),
    },
  };
};

const clearDocumentFieldContext = (documentId: string | null | undefined) => {
  const document: ShellDocument | undefined = documents.value.find((entry) => entry.id === documentId);
  const configDocument = proxy.$superdoc.config.documents.find((entry) => entry.id === documentId);
  if (document) document.fieldContext = {};
  if (configDocument) configDocument.fieldContext = {};
};

const onV2EditorReady = (payload: V2EditorReadyPayload | null | undefined) => {
  if (!payload) return;
  const loadingDocument = documents.value.find((doc) => doc.id === payload.documentId);
  if (loadingDocument?.loadScope && !loadingDocument.loadScope.finish()) return;
  clearV2EditorFailure(payload.documentId ?? null);
  clearV2MutationRejectionNotifications(payload.documentId ?? null);
  const {
    host,
    firstPartyCommandMutation,
    mount,
    documentId,
    capabilities,
    editCommands,
    bindEditShortcuts,
    bindSessionShortcuts,
    commentsAdapter,
    trackedChangesAdapter,
    contextMenu,
    viewportQuery,
    imageSelection,
    documentApi,
    documentMutationReadiness,
    documentApiUnavailableReason,
    rendering,
    pageMetrics,
    pageLayout,
    pageFurniture,
    presence,
    lock,
    connection,
    collaborationProvider,
    fonts,
    replaceFile,
    upgradeToCollaboration,
    documentOpenToken,
  } = payload;
  documentOpenTelemetry?.trackDocumentOpen(documentOpenToken ?? null, documentId ?? null);
  const saveV2Bytes = createV2SaveQueue(async (saveOptions: V2SaveOptions | Record<string, never> = {}) => {
    if (!host || typeof host.save !== 'function') {
      throw new Error('v2-editor: save unavailable');
    }
    return host.save(saveOptions);
  });
  const exportV2Docx = async (options: Parameters<typeof resolveV2DocxExportOptions>[0] = {}) => {
    const bytes = await saveV2Bytes({ format: 'docx', ...resolveV2DocxExportOptions(options) });
    return new Blob([bytes], { type: DOCX });
  };
  const replaceV2File = async (source: unknown) => {
    if (typeof replaceFile !== 'function') {
      throw new Error('v2-editor: replaceFile unavailable');
    }
    const result = await replaceFile(source);
    if (result?.state === 'review-ready' || result?.state === 'editing-ready') clearDocumentFieldContext(documentId);
    return result;
  };
  const upgradeV2ToCollaboration = async (source: unknown, collaboration: unknown) => {
    if (typeof upgradeToCollaboration !== 'function') {
      throw new Error('v2-editor: upgradeToCollaboration unavailable');
    }
    return upgradeToCollaboration(source, collaboration);
  };
  const focusV2Editable = (options: unknown = {}) => {
    if (mount?.focus && typeof mount.focus.focus === 'function') {
      return mount.focus.focus(options);
    }
    return false;
  };
  const createV2AuthoringFailure = (reason: string, detail: string | undefined = undefined): V2Failure => {
    const result: V2Failure = { ok: false, reason };
    if (detail) result.detail = detail;
    return result;
  };
  const readV2QueryItems = (result: { items?: unknown } | null | undefined): V2QueryItem[] =>
    Array.isArray(result?.items) ? result.items : [];
  const normalizeV2Occurrence = (occurrence: unknown) => {
    const value = Number(occurrence);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  };
  const resolveV2TextMatch = async ({ text, occurrence = 0 }: { text?: unknown; occurrence?: unknown } = {}) => {
    if (typeof text !== 'string' || text.length === 0) {
      return createV2AuthoringFailure('invalid-text', 'text must be a non-empty string');
    }
    if (!documentApi?.query || typeof documentApi.query.match !== 'function') {
      return createV2AuthoringFailure('query-unavailable', 'activeEditor.doc.query.match is not available');
    }
    const occurrenceIndex = normalizeV2Occurrence(occurrence);
    const result = await documentApi.query.match({
      select: { type: 'text', pattern: text },
      limit: occurrenceIndex + 1,
    });
    const items = readV2QueryItems(result);
    const item = items[occurrenceIndex] ?? null;
    if (!item?.target) {
      return createV2AuthoringFailure('text-not-found', `text not found: ${text}`);
    }
    return {
      ok: true,
      item,
      target: item.target,
      ref: typeof item?.handle?.ref === 'string' ? item.handle.ref : null,
      text,
      occurrence: occurrenceIndex,
      total: Number.isFinite(Number(result?.total)) ? Number(result!.total) : items.length,
    };
  };
  const collapseV2SelectionTarget = (target: V2SelectionTarget, collapse: V2AuthoringSelectionCollapse | undefined) => {
    if (!target || typeof target !== 'object' || target.kind !== 'selection') return target;
    if (collapse !== 'start' && collapse !== 'end') return target;
    const point = collapse === 'start' ? target.start : target.end;
    if (!point) return target;
    return {
      kind: 'selection',
      start: point,
      end: point,
      ...(target.story ? { story: target.story } : {}),
    };
  };
  const applyV2SelectionTarget = async ({
    target,
    collapse = null,
    focus = true,
  }: { target?: unknown; collapse?: V2AuthoringSelectionCollapse; focus?: boolean } = {}) => {
    retireInlineCommentDismissal(documentId);
    if (!target || typeof target !== 'object') {
      return createV2AuthoringFailure('invalid-target', 'target must be a SelectionTarget object');
    }
    const selectionTarget = collapseV2SelectionTarget(target as V2SelectionTarget, collapse);
    const editing = host?.getHandles?.()?.editing ?? null;
    const selectionTargets = editing?.selectionTargets ?? null;
    if (typeof selectionTargets?.apply !== 'function') {
      return createV2AuthoringFailure(
        'selection-target-unavailable',
        'editing.selectionTargets.apply is not available',
      );
    }
    let result: { ok?: boolean; reason?: string; detail?: string; mode?: string } | null | undefined;
    try {
      const apply = selectionTargets.applyAndWait ?? selectionTargets.apply;
      result = (await apply.call(selectionTargets, selectionTarget)) as typeof result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return createV2AuthoringFailure('selection-target-threw', message);
    }
    if (!result?.ok) {
      return createV2AuthoringFailure(result?.reason ?? 'selection-target-rejected', result?.detail);
    }
    if (focus !== false) await Promise.resolve(focusV2Editable());
    return { ok: true, mode: result.mode ?? 'range' };
  };
  const currentV2AuthoringMode = () => (proxy.$superdoc.config.documentMode === 'suggesting' ? 'tracked' : 'direct');
  const confirmedV2SelectionTarget = async () => {
    const selectionTargets = host?.getHandles?.()?.editing?.selectionTargets;
    if (typeof selectionTargets?.confirmedSelectionTarget !== 'function') {
      return createV2AuthoringFailure('selection-confirmation-unavailable');
    }
    try {
      const result = await selectionTargets.confirmedSelectionTarget();
      if (!result?.ok || !result.target) {
        return createV2AuthoringFailure(result?.reason ?? 'selection-unconfirmed');
      }
      const target = result.target;
      return {
        ok: true,
        target,
        mode: result.mode,
        story: result.story,
      };
    } catch (error) {
      return createV2AuthoringFailure('selection-unconfirmed', error instanceof Error ? error.message : String(error));
    }
  };
  const failureFromV2Receipt = (receipt: V2Receipt, fallbackReason: string) => {
    const failure: V2ReceiptFailure | null | undefined = receipt?.failure ?? receipt;
    return createV2AuthoringFailure(
      failure?.code ?? receipt?.reason ?? fallbackReason,
      failure?.message ?? failure?.detail ?? receipt?.detail,
    );
  };
  const v2Authoring = {
    focusEditable: focusV2Editable,
    readBlocks: (input: Record<string, unknown> = { includeText: true }) => documentApi?.blocks?.list?.(input),
    setSelectionTarget: (input: Partial<Parameters<V2AuthoringFacade['setSelectionTarget']>[0]> = {}) =>
      applyV2SelectionTarget(input),
    setSelectionByText: async (input: Partial<Parameters<V2AuthoringFacade['setSelectionByText']>[0]> = {}) => {
      retireInlineCommentDismissal(documentId);
      const resolved = await resolveV2TextMatch(input);
      if (!resolved.ok) return resolved;
      const applied = await applyV2SelectionTarget({
        target: resolved.target,
        collapse: input?.collapse ?? null,
        focus: input?.focus,
      });
      if (!applied.ok) return applied;
      return {
        ok: true,
        mode: applied.mode,
        text: resolved.text,
        occurrence: resolved.occurrence,
        target: resolved.target,
      };
    },
    replaceTextByText: async ({
      findText,
      replacement,
      occurrence = 0,
      mode = 'direct',
    }: { findText?: unknown; replacement?: unknown; occurrence?: unknown; mode?: unknown } = {}) => {
      if (typeof replacement !== 'string') {
        return createV2AuthoringFailure('invalid-replacement', 'replacement must be a string');
      }
      if (!documentApi?.text || typeof documentApi.text.replace !== 'function') {
        return createV2AuthoringFailure('text-replace-unavailable', 'activeEditor.doc.text.replace is not available');
      }
      const resolved = await resolveV2TextMatch({ text: findText, occurrence });
      if (!resolved.ok) return resolved;
      const input = resolved.ref
        ? { ref: resolved.ref, text: replacement, mode }
        : { target: resolved.target, text: replacement, mode };
      const receipt = await documentApi.text.replace(input);
      if (receipt?.ok === false) {
        return createV2AuthoringFailure(receipt.reason ?? 'text-replace-failed', receipt.detail);
      }
      await Promise.resolve(documentMutationReadiness?.whenPainted?.(receipt));
      return {
        ok: true,
        receipt,
        text: replacement,
        replacedText: findText,
        occurrence: normalizeV2Occurrence(occurrence),
      };
    },
    replaceSelection: async ({
      target,
      replacement = '',
      mode = 'direct',
    }: { target?: unknown; replacement?: unknown; mode?: unknown } = {}) => {
      if (!target || typeof target !== 'object') {
        return createV2AuthoringFailure('invalid-target', 'target must be a SelectionTarget object');
      }
      if (typeof replacement !== 'string') {
        return createV2AuthoringFailure('invalid-replacement', 'replacement must be a string');
      }
      if (!documentApi?.text || typeof documentApi.text.replace !== 'function') {
        return createV2AuthoringFailure('text-replace-unavailable', 'activeEditor.doc.text.replace is not available');
      }
      const receipt = await documentApi.text.replace({ target, text: replacement, mode });
      if (receipt?.ok === false) {
        return createV2AuthoringFailure(receipt.reason ?? 'text-replace-failed', receipt.detail);
      }
      await Promise.resolve(documentMutationReadiness?.whenPainted?.(receipt));
      return {
        ok: true,
        receipt,
        text: replacement,
      };
    },
    serializeSelectionToClipboard: async ({ includeHtml = true }: { includeHtml?: boolean } = {}) => {
      if (!documentApi?.clipboard || typeof documentApi.clipboard.serializeSelection !== 'function') {
        return createV2AuthoringFailure(
          'clipboard-serialize-unavailable',
          'activeEditor.doc.clipboard.serializeSelection is not available',
        );
      }
      const selected = await confirmedV2SelectionTarget();
      if (!selected.ok) return selected;
      let serialized;
      try {
        serialized = await documentApi.clipboard.serializeSelection({
          target: selected.target,
          includeHtml: includeHtml !== false,
        });
      } catch (error) {
        return createV2AuthoringFailure(
          'clipboard-serialize-threw',
          error instanceof Error ? error.message : String(error),
        );
      }
      if (!serialized?.payload) {
        return createV2AuthoringFailure(
          'clipboard-serialize-failed',
          'clipboard serialization did not return a payload',
        );
      }
      return {
        ok: true,
        payload: serialized.payload,
        plan: serialized.plan,
        target: selected.target,
        mode: selected.mode,
      };
    },
    pasteClipboardPayload: async ({
      payload,
      target = null,
      mode = currentV2AuthoringMode(),
      fallback = undefined,
    }: { payload?: unknown; target?: unknown; mode?: unknown; fallback?: unknown } = {}) => {
      if (!payload || typeof payload !== 'object') {
        return createV2AuthoringFailure('invalid-clipboard-payload', 'payload must be a ClipboardPayload object');
      }
      if (!documentApi?.clipboard || typeof documentApi.clipboard.insert !== 'function') {
        return createV2AuthoringFailure(
          'clipboard-insert-unavailable',
          'activeEditor.doc.clipboard.insert is not available',
        );
      }
      let pasteTarget = target;
      let selectionMode = null;
      if (!pasteTarget) {
        const selected = await confirmedV2SelectionTarget();
        if (!selected.ok) return selected;
        pasteTarget = selected.target;
        selectionMode = selected.mode;
      }
      if (!pasteTarget || typeof pasteTarget !== 'object') {
        return createV2AuthoringFailure('invalid-target', 'target must be a SelectionTarget or ClipboardTarget object');
      }
      const input = {
        payload,
        target: pasteTarget,
        changeMode: mode === 'tracked' ? 'tracked' : 'direct',
        ...(fallback !== undefined ? { fallback } : {}),
      };
      const receipt = await documentApi.clipboard.insert(input);
      if (!receipt || receipt.success === false || receipt.ok === false) {
        return failureFromV2Receipt(receipt, 'clipboard-insert-failed');
      }
      await Promise.resolve(documentMutationReadiness?.whenPainted?.(receipt));
      return {
        ok: true,
        receipt,
        target: pasteTarget,
        mode: selectionMode,
      };
    },
    pastePlainText: async ({
      text,
      target = null,
      mode = currentV2AuthoringMode(),
    }: { text?: unknown; target?: unknown; mode?: unknown } = {}) => {
      if (typeof text !== 'string') {
        return createV2AuthoringFailure('invalid-text', 'text must be a string');
      }
      return v2Authoring.pasteClipboardPayload({
        payload: {
          source: 'api',
          items: [{ type: 'text/plain', kind: 'string', data: text }],
        },
        target,
        mode,
      });
    },
  };
  const facade: Omit<Editor, 'getHTML'> & Partial<Pick<Editor, 'getHTML'>> = {
    editorVersion: 2 as const,
    documentId,
    host,
    mount,
    options: {
      documentId,
      documentMode: proxy.$superdoc.config.documentMode,
    },
    capabilities: capabilities ?? host?.getCapabilities?.() ?? null,
    save: saveV2Bytes,
    exportDocx: exportV2Docx,
    replaceFile: replaceV2File,
    upgradeToCollaboration: upgradeV2ToCollaboration,
    doc: documentApi ?? null,
    documentMutationReadiness: documentMutationReadiness ?? null,
    documentApiUnavailableReason: documentApiUnavailableReason ?? null,
    focus: focusV2Editable,
    authoring: v2Authoring,
    editCommands: editCommands ?? null,
    v2Comments: commentsAdapter ?? null,
    v2TrackedChanges: trackedChangesAdapter ?? null,
    contextMenu: contextMenu ?? null,
    viewportQuery: viewportQuery ?? null,
    imageSelection: imageSelection ?? null,
    rendering: rendering ?? null,
    pageMetrics: pageMetrics ?? null,
    pageLayout: pageLayout ?? null,
    pageFurniture: pageFurniture ?? null,
    presence: presence ?? null,
    lock: lock ?? null,
    connection: connection ?? null,
    provider: collaborationProvider ?? null,
    reviewWindow: {
      getDiagnostics: () => v2ReviewWindowController.getDiagnostics(),
      getSnapshot: () => v2ReviewWindowController.getSnapshot?.() ?? null,
      subscribe: (listener: Parameters<NonNullable<typeof v2ReviewWindowController.subscribe>>[0]) =>
        v2ReviewWindowController.subscribe?.(listener) ?? (() => undefined),
    },
    extensions: createV2ExtensionsFacet(host),
    get visuals() {
      return typeof host?.getHostVisuals === 'function' ? host.getHostVisuals() : null;
    },
    fonts: fonts ?? host?.getFontRuntime?.() ?? null,
    commands: null,
    state: null,
    view: null,
  };

  const doc: ShellDocument | undefined = getDocument(documentId);
  if (doc) {
    doc.isReady = true;
    if (typeof doc.setEditor === 'function') doc.setEditor(facade);
  }
  const runtimeRegistered = registerV2Runtime({ documentId, host, mount, facade });
  if (!runtimeRegistered) {
    proxy.$superdoc.setActiveEditor(facade);
  }
  if (collaborationProvider) {
    const provider = markRaw(collaborationProvider);
    proxy.$superdoc.provider = provider;
    if (doc) doc.provider = provider;
  }
  proxy.$superdoc.broadcastEditorCreate(facade);
  if (host && firstPartyCommandMutation) {
    registerFirstPartyCommandMutation(proxy.$superdoc, host, firstPartyCommandMutation as V2CommandMutation);
  }
  installV2CommandShortcutBinding({ documentId, bindEditShortcuts });
  installV2ReviewTargetSidebarSync(documentId, trackedChangesAdapter);
  installV2SessionShortcutBinding({ documentId, host, bindSessionShortcuts, documentApi, firstPartyCommandMutation });
  if (collaborationProvider && resolveDocumentV2Collaboration(getDocument(documentId)).state === 'valid') {
    onEditorCollaborationReady({ editor: facade });
  }
  if (pageMetrics && pageLayout) {
    syncV2RulerActiveEditor();
  }

  const commentsModuleEnabled = proxy.$superdoc.config.modules?.comments !== false;
  if (commentsAdapter && commentsModuleEnabled) {
    commentsStore.setV2CommentsAdapter?.(commentsAdapter);
  }
  if (trackedChangesAdapter && commentsModuleEnabled) {
    commentsStore.setV2TrackedChangesAdapter?.(trackedChangesAdapter);
  }
  if (commentsAdapter || trackedChangesAdapter) {
    v2ReviewWindowController.setContext({
      superdoc: proxy.$superdoc,
      documentId,
      commentsAdapter: commentsAdapter ?? null,
      trackedChangesAdapter: trackedChangesAdapter ?? null,
      resolveReviewWindow: (input) => host.resolveReviewWindow(input),
      moveFragmentWordIds: (ids) => host.getHandles().trackChanges.moveFragmentWordIds(ids),
    });
  }
  if (areDocumentsReady.value && !(proxy.$superdoc.config as ShellConfig).collaboration) {
    isReady.value = true;
  }
  isFloatingCommentsReady.value = true;
  hasInitializedLocations.value = true;
};

const v2HasRangeSelection = ref(false);
const v2SelectionSnapshot = shallowRef<V2SelectionSnapshot | null>(null);
const v2DomMirroredRange = ref(false);
let v2SelectionToolbarRafHandle = 0;
let v2SelectionToolbarTimeoutHandle: ReturnType<typeof setTimeout> | 0 = 0;
let v2DomSelectionRafHandle = 0;
const V2_SELECTION_TOOLBAR_SYNC_RETRY_FRAMES = 3;
const buildV2EditorUpdatePayload = ({
  editor,
  sourceEditor,
  surface = 'body',
  headerId = null,
  sectionType = null,
  isRemote = false,
}: Partial<EditorUpdateEvent> = {}): EditorUpdateEvent => {
  const activeEditor = proxy.$superdoc?.activeEditor ?? null;
  const effectiveEditor = editor ?? sourceEditor ?? activeEditor ?? undefined;
  return {
    editor: effectiveEditor,
    sourceEditor: sourceEditor ?? effectiveEditor,
    surface,
    headerId,
    sectionType,
    isRemote,
  };
};

const emitV2EditorUpdate = (payload: Partial<EditorUpdateEvent> = {}) => {
  proxy.$superdoc.emit('editor-update', buildV2EditorUpdatePayload(payload));
};

const cancelScheduledV2SelectionToolbarSync = () => {
  if (v2SelectionToolbarRafHandle && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(v2SelectionToolbarRafHandle);
  }
  if (v2SelectionToolbarTimeoutHandle) {
    clearTimeout(v2SelectionToolbarTimeoutHandle);
  }
  v2SelectionToolbarRafHandle = 0;
  v2SelectionToolbarTimeoutHandle = 0;
};

const scheduleV2SelectionToolbarStateSync = (remainingAttempts = V2_SELECTION_TOOLBAR_SYNC_RETRY_FRAMES) => {
  cancelScheduledV2SelectionToolbarSync();

  const run = () => {
    v2SelectionToolbarRafHandle = 0;
    v2SelectionToolbarTimeoutHandle = 0;
    syncV2SelectionToolbarState();

    if (v2HasRangeSelection.value && isCommentsEnabled.value && !selectionPosition.value && remainingAttempts > 0) {
      scheduleV2SelectionToolbarStateSync(remainingAttempts - 1);
    }
  };

  if (typeof requestAnimationFrame === 'function') {
    v2SelectionToolbarRafHandle = requestAnimationFrame(run);
    return;
  }

  v2SelectionToolbarTimeoutHandle = setTimeout(run, 0);
};

const cancelScheduledV2DomSelectionSync = () => {
  if (v2DomSelectionRafHandle && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(v2DomSelectionRafHandle);
  }
  v2DomSelectionRafHandle = 0;
};

const clearV2SelectionToolbarState = () => {
  v2HasRangeSelection.value = false;
  v2SelectionSnapshot.value = null;
  cancelScheduledV2SelectionToolbarSync();
  syncV2SelectionToolbarState();
};

const isV2DomRangeSelection = (selection: Selection | null, root: HTMLElement | null) => {
  if (!selection || selection.rangeCount < 1 || selection.isCollapsed || !root) return false;
  const range = selection.getRangeAt(0);
  return root.contains(range.startContainer) && root.contains(range.endContainer);
};

const applyCurrentV2DomSelection = () => {
  v2DomSelectionRafHandle = 0;
  if (!isV2Mode.value) return;

  let handles: V2HostHandles | null = null;
  try {
    handles = (proxy.$superdoc?.activeEditor as V2ActiveEditorView | null | undefined)?.host?.getHandles?.() ?? null;
  } catch {
    handles = null;
  }

  const documentMode = proxy.$superdoc?.config?.documentMode;
  if (documentMode === 'editing' || documentMode === 'suggesting') {
    const hostSnapshot = handles?.editing?.selection?.getSnapshot?.() ?? null;
    const renderedHostTarget = handles?.editing?.selection?.toSelectionTarget?.();
    const hasHostRange = renderedHostTarget
      ? renderedHostTarget.kind === 'ok' && renderedHostTarget.mode === 'range'
      : shouldPreserveHostV2Selection(documentMode, hostSnapshot);
    if (hasHostRange) {
      const root = getActiveV2MountContainer();
      const selection = window.getSelection?.() ?? null;
      if (hasOutsideV2DomRangeSelection(selection, root)) {
        clearV2SelectionToolbarState();
        return;
      }

      v2HasRangeSelection.value = true;
      v2SelectionSnapshot.value = hostSnapshot;
      scheduleV2SelectionToolbarStateSync();
      return;
    }
  } else if (documentMode !== 'viewing') {
    clearV2SelectionToolbarState();
    return;
  }

  const root = getActiveV2MountContainer();
  const selection = window.getSelection?.() ?? null;

  if (!isV2DomRangeSelection(selection, root)) {
    const renderedHostTarget = handles?.selection?.toSelectionTarget?.();
    const hasHostRange = renderedHostTarget?.kind === 'ok' && renderedHostTarget.mode === 'range';
    if (hasHostRange && pendingComment.value) {
      v2HasRangeSelection.value = true;
      v2SelectionSnapshot.value = handles?.selection?.getSnapshot?.() ?? null;
      handles?.selection?.syncVisibleOverlay?.();
      scheduleV2SelectionToolbarStateSync();
      return;
    }
    if (hasHostRange && v2DomMirroredRange.value) {
      handles?.selection?.clear?.();
      v2DomMirroredRange.value = false;
    }
    clearV2SelectionToolbarState();
    return;
  }

  const result = handles?.selection?.applyDomSelection?.(selection);
  if (!result?.ok || result.mode !== 'range') {
    clearV2SelectionToolbarState();
    return { ok: false };
  }

  v2DomMirroredRange.value = true;
  v2HasRangeSelection.value = true;
  v2SelectionSnapshot.value = handles?.selection?.getSnapshot?.() ?? null;
  scheduleV2SelectionToolbarStateSync();
};

const scheduleV2DomSelectionSync = () => {
  if (!isV2Mode.value) return;
  cancelScheduledV2DomSelectionSync();
  if (typeof requestAnimationFrame !== 'function') {
    applyCurrentV2DomSelection();
    return;
  }
  v2DomSelectionRafHandle = requestAnimationFrame(applyCurrentV2DomSelection);
};

const handleV2ViewingSelectAll = (event: Event) => {
  if (event.target instanceof Node && getActiveV2MountContainer()?.contains(event.target)) {
    cancelScheduledV2DomSelectionSync();
  }
};

const handleDocumentSelectionChange = (event: Event) => {
  if (event.type === 'selectionchange' && event.target !== document) return;
  scheduleV2DomSelectionSync();
};

watch(pendingComment, (next, previous) => {
  if (previous && !next && proxy.$superdoc?.config?.documentMode === 'viewing') scheduleV2DomSelectionSync();
});

let v2CommentSelectionRequest = 0;
const canActivateV2CommentFromCaret = () => proxy.$superdoc.config.documentMode !== 'viewing';
const invalidateV2CommentSelection = () => {
  v2CommentSelectionRequest += 1;
  commentsStore.setActiveCommentFromCaret('', []);
};
const syncV2CommentFromCaret = async (hasRangeSelection: boolean) => {
  const request = ++v2CommentSelectionRequest;
  const editor = proxy.$superdoc.activeEditor;
  const documentId = editor?.options?.documentId;
  const selection = editor?.doc?.selection;
  if (hasRangeSelection) {
    commentsStore.setActiveCommentFromCaret('', []);
    return;
  }
  if (
    editor?.editorVersion !== 2 ||
    !documentId ||
    !selection ||
    !canActivateV2CommentFromCaret() ||
    commentsStore.hasCommentDraft
  )
    return;
  const activationRevision = commentsStore.commentActivationRevision;
  try {
    const current = await selection.current();
    if (
      request !== v2CommentSelectionRequest ||
      proxy.$superdoc.activeEditor !== editor ||
      editor.options?.documentId !== documentId ||
      !canActivateV2CommentFromCaret() ||
      commentsStore.commentActivationRevision !== activationRevision ||
      commentsStore.hasCommentDraft
    )
      return;
    commentsStore.setActiveCommentFromCaret(
      documentId,
      current.empty && current.target ? current.activeCommentIds : [],
      current.empty && current.target ? current.activeChangeIds : [],
    );
  } catch {
    return;
  }
};

const onV2SelectionChanged = (
  { hasRangeSelection, snapshot }: { hasRangeSelection?: boolean; snapshot?: V2SelectionSnapshot | null } = {},
  documentId?: string,
) => {
  inlineCommentSelectionSignal = { documentId, snapshot, hasRangeSelection: hasRangeSelection === true };
  recordInteraction(proxy.$superdoc, 'selection:changed', () => ({ hasRangeSelection, selection: snapshot }));
  v2HasRangeSelection.value = hasRangeSelection === true;
  v2SelectionSnapshot.value = hasRangeSelection === true ? (snapshot ?? null) : null;
  void syncV2CommentFromCaret(v2HasRangeSelection.value);
  if (v2HasRangeSelection.value) {
    scheduleV2SelectionToolbarStateSync();
    return;
  }

  cancelScheduledV2SelectionToolbarSync();
  syncV2SelectionToolbarState();
};

const getActiveV2MountContainer = (): HTMLElement | null => {
  return (
    v2GeometryRender.value?.mountContainer ??
    (proxy.$superdoc?.activeEditor as V2ActiveEditorView | null | undefined)?.mount?.container ??
    null
  );
};

const findV2SelectionAnchorElement = () => {
  const snapshot = v2SelectionSnapshot.value;
  const root = getActiveV2MountContainer();
  if (!snapshot || !root?.querySelector) return null;
  const anchor = snapshot.anchor ?? null;
  const ids = [anchor?.fragmentId, anchor?.blockId, anchor?.position?.anchor?.nativeId].filter(
    (id) => id != null && id !== '',
  );

  for (const id of ids) {
    const escaped = escapeCssAttributeValue(String(id));
    const match =
      root.querySelector(`[data-source-node-id="${escaped}"]`) ??
      root.querySelector(`[data-layout-block-ref="${escaped}"]`) ??
      root.querySelector(`[data-layout-fragment-id="${escaped}"]`);
    if (match instanceof HTMLElement) return match;
  }
  return null;
};

function getSelectionBoundingBox(root: HTMLElement | null = null) {
  const selection = window.getSelection?.();
  if (!selection || selection.rangeCount < 1 || selection.isCollapsed) return null;

  const range = selection.getRangeAt(0);
  if (!range) return null;

  if (root) {
    const { startContainer, endContainer } = range;
    if (!root.contains(startContainer) || !root.contains(endContainer)) return null;
  }

  try {
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width <= 0 && rect.height <= 0)) return null;
    return rect;
  } catch {
    return null;
  }
}

const rectToLayerBounds = (rect: DOMRect | null) => {
  if (!rect || !layers.value) return null;
  const layerRect = layers.value.getBoundingClientRect();
  return {
    top: rect.top - layerRect.top,
    left: rect.left - layerRect.left,
    right: rect.right - layerRect.left,
    bottom: rect.bottom - layerRect.top,
    width: rect.width,
    height: rect.height,
  };
};

const readV2PageIndex = (element: HTMLElement | null) => {
  let current: HTMLElement | null = element;
  while (current && current.nodeType === 1) {
    const raw = current.dataset?.pageIndex;
    if (raw != null && raw !== '') {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
    current = current.parentElement;
  }
  return null;
};

const buildV2FloatingSelection = () => {
  if (!v2HasRangeSelection.value || !isCommentsEnabled.value) return null;

  const selectionRect = getSelectionBoundingBox(getActiveV2MountContainer());
  const bounds = rectToLayerBounds(selectionRect) ?? buildV2PendingPositionEntry()?.bounds ?? null;
  if (!bounds) return null;

  const documentId = proxy.$superdoc?.activeEditor?.options?.documentId ?? proxy.$superdoc?.activeEditor?.documentId;
  if (!documentId) return null;

  const pageIndex = readV2PageIndex(findV2SelectionAnchorElement());
  return useSelection({
    selectionBounds: bounds,
    page: pageIndex != null ? pageIndex + 1 : 1,
    documentId,
    source: DOCUMENT_EDITOR_SELECTION_SOURCE,
  });
};

const buildV2PendingPositionEntry = () => {
  if (!layers.value) return null;
  const target = findV2SelectionAnchorElement();
  if (!target) return null;
  const rect = target.getBoundingClientRect();
  if (!rect || (rect.width <= 0 && rect.height <= 0)) return null;
  const layerRect = layers.value.getBoundingClientRect();
  const bounds = {
    top: rect.top - layerRect.top,
    left: rect.left - layerRect.left,
    right: rect.right - layerRect.left,
    bottom: rect.bottom - layerRect.top,
    width: rect.width,
    height: rect.height,
  };
  const pageIndex = readV2PageIndex(target);
  return {
    threadId: 'pending',
    key: 'pending',
    kind: 'pending',
    storyKey: 'body',
    bounds,
    ...(pageIndex != null ? { pageIndex } : {}),
    ...(v2GeometryEpoch.value != null ? { generation: v2GeometryEpoch.value } : {}),
  };
};

const syncV2SelectionToolbarState = () => {
  if (!isV2Mode.value) return;
  if (!v2HasRangeSelection.value) {
    activeSelection.value = null;
    resetSelection();
    return;
  }

  const selection = buildV2FloatingSelection();
  if (!selection) {
    if (shouldRetainV2FloatingSelection(v2HasRangeSelection.value, selectionPosition.value)) return;
    activeSelection.value = null;
    resetSelection();
    return;
  }

  handleSelectionChange(selection);
};

const publishV2PendingPositionEntry = (entry: ReturnType<typeof buildV2PendingPositionEntry>) => {
  if (!entry) return;
  handleEditorLocationsUpdate({
    ...editorCommentPositions.value,
    pending: entry,
  });
};

let scheduleV2GeometryReplay: (payload: V2GeometryPayload | null) => void = () => {};
const v2GeometryPublisherOptions = {
  getLayersContainer: () => layers.value ?? null,
  isCommentsEnabled: () => Boolean(commentsModuleConfig.value) && shouldRenderCommentsInViewing.value,
  publishPositions: (positions, options) => handleEditorLocationsUpdate(positions, options),
  clearPositions: () => {
    commentsStore.clearEditorCommentPositions?.();
  },
  readCurrentPositions: () => editorCommentPositions.value ?? {},
  setGeometryAvailable: (value) => {
    const next = Boolean(value);
    v2GeometryAvailable.value = next;
    if (next) {
      v2ReviewSidebarUnlocked.value = true;
      v2GeometryEpoch.value = v2GeometryPublisher.getLastEpoch();
    }
  },
  onCommittedPagePaint: ({ payload }: { payload: V2GeometryPayload | null }) => scheduleV2GeometryReplay(payload),
} satisfies Parameters<typeof resolvedEditorIntegration.createGeometryPublisher>[0] & {
  onCommittedPagePaint: (event: { payload: V2GeometryPayload | null }) => void;
};
const v2GeometryPublisher = resolvedEditorIntegration.createGeometryPublisher(v2GeometryPublisherOptions);

const armV2TrackedChangeRestampGeometryRetention = (reason = 'tracked-change-restamp') => {
  v2TrackedChangeRestampRetainPaints = Math.max(v2TrackedChangeRestampRetainPaints, 3);
  v2TrackedChangeRestampRetentionReason = reason;
};

const takeV2TrackedChangeRestampGeometryRetention = () => {
  const reason =
    v2TrackedChangeRestampRetainPaints > 0
      ? (v2TrackedChangeRestampRetentionReason ?? 'tracked-change-restamp')
      : 'render-epoch-handoff';
  if (v2TrackedChangeRestampRetainPaints > 0) v2TrackedChangeRestampRetainPaints -= 1;
  if (v2TrackedChangeRestampRetainPaints <= 0) {
    v2TrackedChangeRestampRetentionReason = null;
  }
  return {
    retainMissingTrackedChangeGeometry: true,
    reason,
  };
};

const clearV2TrackedChangeRestampGeometryRetention = () => {
  v2TrackedChangeRestampRetainPaints = 0;
  v2TrackedChangeRestampRetentionReason = null;
};

type V2GeometryPublishOptionsInput = V2GeometryPublishOptions | (() => V2GeometryPublishOptions) | undefined;

const resolveV2GeometryPublishOptions = (options: V2GeometryPublishOptionsInput) =>
  typeof options === 'function' ? options() : options;

const isV2GeometryReady = (current: V2GeometryPayload | null): current is V2GeometryPayload => {
  if (!current?.mountContainer || !commentsModuleConfig.value || !shouldRenderCommentsInViewing.value) return false;
  const mount = current.mount as { getRenderEpoch?: () => number | null | undefined } | null | undefined;
  let liveEpoch: number | null | undefined;
  try {
    liveEpoch = mount?.getRenderEpoch?.();
  } catch {
    return false;
  }
  return (
    v2GeometryPublisher.getLastPayload() === current &&
    v2GeometryPublisher.getLastEpoch() != null &&
    v2GeometryPublisher.getLastEpoch() === current.epoch &&
    (liveEpoch == null || liveEpoch === current.epoch)
  );
};

const scheduleV2GeometryPublish = (payload: V2GeometryPayload, options: V2GeometryPublishOptionsInput = undefined) => {
  v2GeometryRender.value = payload;
  if (v2GeometryRafHandle && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(v2GeometryRafHandle);
  }
  const publish = () => {
    const current = v2GeometryRender.value;
    void Promise.resolve(v2GeometryPublisher.publish(current, resolveV2GeometryPublishOptions(options))).then(() => {
      if (current === v2GeometryRender.value && isV2GeometryReady(current)) v2ReviewGeometryDelivery.flush(current);
    });
  };
  if (typeof requestAnimationFrame !== 'function') {
    publish();
    return;
  }
  v2GeometryRafHandle = requestAnimationFrame(() => {
    v2GeometryRafHandle = 0;
    publish();
  });
};

const v2ReviewGeometryDelivery = createReviewGeometryDelivery((current: V2GeometryPayload, packet) => {
  v2GeometryPublisher.noteCommittedPageWindow?.(packet);
  scheduleV2GeometryPublish(current);
});

scheduleV2GeometryReplay = (payload) => {
  if (!payload || payload !== v2GeometryRender.value) return;
  const generation = ++v2GeometryReplayGeneration;
  if (v2GeometryReplayRafHandle && typeof cancelAnimationFrame === 'function')
    cancelAnimationFrame(v2GeometryReplayRafHandle);
  const replay = () => {
    v2GeometryReplayRafHandle = 0;
    if (generation === v2GeometryReplayGeneration && payload === v2GeometryRender.value && isV2GeometryReady(payload)) {
      v2ReviewGeometryDelivery.replay(payload);
    }
  };
  if (typeof requestAnimationFrame === 'function') v2GeometryReplayRafHandle = requestAnimationFrame(replay);
  else queueMicrotask(replay);
};

const onV2Render = (payload: V2GeometryPayload | null | undefined) => {
  if (!payload) return;
  v2ReviewGeometryDelivery.observe(payload);
  scheduleV2GeometryPublish(payload, () => takeV2TrackedChangeRestampGeometryRetention());
  if (v2HasRangeSelection.value) scheduleV2SelectionToolbarStateSync();
};

const v2PageMetricsSnapshot = shallowRef<{ pages?: unknown } | null>(null);
const v2MountStagesByDocumentId = new Map<string, HTMLElement>();
let latestV2MountStage: HTMLElement | null = null;
const onV2PageMetrics = (payload: { snapshot?: { pages?: unknown } | null; stage?: unknown } | null | undefined) => {
  if (!payload?.snapshot) return;
  const snapshot = payload.snapshot;
  const metricStage = payload.stage;
  if (typeof HTMLElement !== 'undefined' && metricStage instanceof HTMLElement) {
    latestV2MountStage = metricStage;
    const stageDocumentId = metricStage.dataset?.superdocV2DocumentId;
    if (stageDocumentId) v2MountStagesByDocumentId.set(stageDocumentId, metricStage);
  }
  v2PageMetricsSnapshot.value = snapshot;
  const totalPages = Array.isArray(snapshot.pages) ? snapshot.pages.length : 0;
  proxy.$superdoc.emit('pagination-update', { totalPages, superdoc: proxy.$superdoc });
  nextTick(() => {
    syncV2RulerOffset();
    setupV2RulerObservers();
  });
};

const onV2RenderCleared = (payload: { documentId?: string | null } | null | undefined) => {
  retireInlineCommentDismissal();
  linkPopover.destroy();
  cancelScheduledV2DomSelectionSync();
  cancelScheduledV2SelectionToolbarSync();
  if (v2GeometryRafHandle && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(v2GeometryRafHandle);
  }
  v2GeometryRafHandle = 0;
  if (v2GeometryReplayRafHandle && typeof cancelAnimationFrame === 'function')
    cancelAnimationFrame(v2GeometryReplayRafHandle);
  v2GeometryReplayRafHandle = 0;
  v2GeometryReplayGeneration++;
  v2GeometryRender.value = null;
  v2ReviewGeometryDelivery.reset();
  v2GeometryEpoch.value = null;
  v2GeometryAvailable.value = false;
  v2ReviewSidebarUnlocked.value = false;
  clearV2TrackedChangeRestampGeometryRetention();
  v2GeometryPublisher.reset();
  v2HasRangeSelection.value = false;
  v2SelectionSnapshot.value = null;
  activeSelection.value = null;
  resetSelection();
  v2PageMetricsSnapshot.value = null;
  const clearedDocumentId = payload?.documentId == null ? null : String(payload.documentId);
  clearV2MutationRejectionNotifications(clearedDocumentId);
  if (clearedDocumentId) v2MountStagesByDocumentId.delete(clearedDocumentId);
  if (
    latestV2MountStage &&
    (clearedDocumentId == null || latestV2MountStage.dataset?.superdocV2DocumentId === clearedDocumentId)
  ) {
    latestV2MountStage = null;
  }
  v2ReviewWindowController.reset('render-cleared');
  commentsStore.setV2CommentsAdapter?.(null);
  commentsStore.setV2TrackedChangesAdapter?.(null);
  commentsStore.clearEditorCommentPositions?.();
  clearActiveV2EditorFacade(payload?.documentId ?? null);
  syncV2RulerActiveEditor();
};

const onV2HostEvent = (document: ShellDocument | null | undefined, event: V2HostEvent | null | undefined) => {
  if (!event) return;
  recordInteraction(proxy.$superdoc, event.type, () => ({ ...event, documentId: document?.id ?? null }));
  if (event.type === 'mutation:committed' && event.dryRun) return;
  const documentId = document?.id ?? null;
  if (event.type === 'collaboration:document-replaced' || event.documentReplaced === true) {
    commentsStore.discardReply(documentId);
  }
  if (event.type === 'collaboration:document-replaced') retireInlineCommentDismissal(documentId);
  if (event.type === 'history:changed' && event.state) {
    proxy.$superdoc.emit('history-change', { documentId, history: event.state });
    return;
  }
  if (event.type === 'collaboration:document-replaced') clearDocumentFieldContext(documentId);
  if (event.type === 'review-mutation:started') {
    v2ReviewWindowController.beginMutation(event.reviewMutation);
    return;
  }
  if (event.type === 'review-mutation:aborted') {
    v2ReviewWindowController.settleMutation(event.reviewMutation?.token, {
      outcome: 'aborted',
      resumeDomains: ['comments', 'trackedChanges'],
      trackedRowCount: commentsStore.getV2TrackedChangeRowCount?.(documentId) ?? null,
    });
    return;
  }
  if (event.type === 'reviewTarget:changed') {
    if (
      event.reason === 'user-click' ||
      event.reason === 'panel-focus' ||
      event.reason === 'history' ||
      event.reason === 'dispose'
    )
      retireInlineCommentDismissal(documentId);
    else if (event.reason === 'receipt-remap' || event.reason === 'receipt-invalidate')
      refreshInlineCommentDismissal(documentId);
    const sync = document?.id ? v2ReviewTargetSidebarSyncs.get(document.id) : undefined;
    if (sync) sync.onReviewTargetChanged(event.next);
    else syncSidebarActiveCommentFromV2ReviewTarget(event.next);
    if (!isSidebarFollowedV2ReviewTarget(event.next))
      retireSidebarActiveCommentFromV2ReviewTarget(event.previous, event.next);
    return;
  }
  if (event.type === 'collaboration:remote-changed') {
    refreshInlineCommentDismissal(documentId);
    if (event.reviewChanged !== false) {
      v2ReviewWindowController.invalidate('collaboration:remote-review-changed');
      v2ReviewWindowController.refreshCommittedWindow('collaboration:remote-review-changed');
    }
    if (event.displayOnly !== true) emitV2EditorUpdate({ isRemote: true });
    return;
  }
  if (event.type === 'source:complete') {
    proxy.$superdoc.broadcastSourceComplete();
    return;
  }
  if (event.type === 'source:signals-complete') {
    const generation = getV2DiagnosticGeneration(event);
    for (const record of event.diagnostics ?? []) {
      const diagnostic = translateSsigParseDiagnostic(record, { documentId, editor: null });
      if (!diagnostic) continue;
      if (!v2DiagnosticDedupe.shouldEmit(documentId, generation, diagnostic.internalCode)) continue;
      proxy.$superdoc.emit('exception', diagnostic);
    }
    proxy.$superdoc.broadcastSourceSignalsComplete();
    return;
  }
  if (event.type === 'mutation:rejected') {
    if (event.reviewMutation?.token) {
      v2ReviewWindowController.settleMutation(event.reviewMutation.token, {
        outcome: 'rejected',
        resumeDomains: ['comments', 'trackedChanges'],
        trackedRowCount: commentsStore.getV2TrackedChangeRowCount?.(documentId) ?? null,
      });
    }
    if (isV2AuthorRequiredRejection(event)) {
      maybeNotifyV2AuthorRequired(documentId, event);
    } else {
      maybeNotifyV2EditRejected(documentId, event);
    }
    return;
  }
  if (event.type === 'mutation:committed') {
    const receipt = isPlainObject(event.receipt) ? event.receipt : null;
    const result = isPlainObject(event.result) ? event.result : null;
    if (
      mutationCommittedEventChangedDocument(event) &&
      receipt?.success !== false &&
      receipt?.ok !== false &&
      result?.success !== false &&
      result?.ok !== false
    ) {
      retireInlineCommentDismissal(documentId);
      dismissInlineCommentAfterV2Insertion(document, event);
    }
    const bulkDecisionEvent = toV2BulkDecisionEvent(documentId, event.trackedChangeBulkDecision);
    if (bulkDecisionEvent) {
      proxy.$superdoc.emit('tracked-changes:bulk-decision', bulkDecisionEvent);
    }
    const restoredEvent = toV2TrackedChangesRestoredEvent(documentId, event);
    if (restoredEvent) {
      proxy.$superdoc.emit('tracked-changes:restored', restoredEvent);
    }
    if (mutationCommittedEventChangedDocument(event)) emitV2EditorUpdate();
  }
  if (event.type !== 'mutation:committed') return;
  if (event.origin === 'history') {
    v2ReviewWindowController.refreshCommittedWindow(`history-${event.direction}`);
  } else if (event.reviewSidecarOnly === true) {
    v2ReviewWindowController.refreshCommittedWindow('review-sidecar-committed');
  }
  const reviewImpact = getV2TrackedChangeMutationImpact(event);
  applyV2CommentInvalidationFromMutation({
    event,
    commentsStore,
    superdoc: proxy.$superdoc,
    documentId,
  });
  if (Array.isArray(reviewImpact?.remappedPairs) && reviewImpact.remappedPairs.length > 0) {
    commentsStore.remapTrackedChangeIdentities?.(reviewImpact.remappedPairs, { documentId });
  }
  if (reviewImpact) {
    armV2TrackedChangeRestampGeometryRetention('tracked-change-mutation');
  }
  const activeEditor = proxy.$superdoc?.activeEditor ?? null;
  const reconciliation = reviewImpact
    ? commentsStore.reconcileTrackedChangeMutationFromV2?.({
        superdoc: proxy.$superdoc,
        adapter: activeEditor?.v2TrackedChanges ?? null,
        documentId,
        ...reviewImpact,
      })
    : Promise.resolve({ ok: true });
  if (event.reviewMutation?.token) {
    const reviewMutation = event.reviewMutation;
    const allResolved = Boolean(reviewImpact?.allResolved ?? event.trackedChangeAllResolved);
    const settleReviewMutation = (result: { ok?: boolean; allResolved?: boolean } | null | undefined) => {
      const reconciledAllResolved = allResolved && result?.ok === true && result?.allResolved === true;
      v2ReviewWindowController.settleMutation(reviewMutation.token, {
        outcome: 'committed',
        allResolved: reconciledAllResolved,
        resumeDomains: reconciledAllResolved ? ['comments'] : ['comments', 'trackedChanges'],
        trackedRowCount: commentsStore.getV2TrackedChangeRowCount?.(documentId) ?? null,
      });
    };
    void Promise.resolve(reconciliation).then(settleReviewMutation, () => settleReviewMutation(null));
    return;
  }
  void Promise.resolve(reconciliation).catch(() => undefined);
};

const onV2LinkClick = (payload: Parameters<typeof linkPopover.handleLinkClick>[0]) => {
  linkPopover.handleLinkClick(payload);
};

const onV2DocumentModeChange = (mode: 'editing' | 'suggesting') => {
  proxy.$superdoc.setDocumentMode(mode);
};

const onV2CommentCreated = async (payload: { commentId?: unknown } | null | undefined) => {
  try {
    await commentsStore.announceV2CommentCreated?.({
      superdoc: proxy.$superdoc,
      commentId: payload?.commentId,
    });
  } catch (err) {
    console.warn('[SuperDoc][v2] context-menu comment reconciliation failed', err);
  }
};

const recollectV2GeometryIfActive = (options: V2GeometryPublishOptionsInput = undefined) => {
  if (!isV2Mode.value) return;
  if (!v2GeometryPublisher.getLastPayload()) return;
  if (v2GeometryRafHandle && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(v2GeometryRafHandle);
  }
  const recollect = () => {
    v2GeometryRafHandle = 0;
    const current = v2GeometryRender.value;
    void Promise.resolve(v2GeometryPublisher.recollect(resolveV2GeometryPublishOptions(options))).then(() => {
      if (current === v2GeometryRender.value && isV2GeometryReady(current)) v2ReviewGeometryDelivery.replay(current);
    });
  };
  if (typeof requestAnimationFrame !== 'function') recollect();
  else v2GeometryRafHandle = requestAnimationFrame(recollect);
};

const handleV2DocumentModeChange = () => {
  invalidateV2CommentSelection();
  if (!isV2Mode.value) return;
  try {
    v2ReviewWindowController.refreshCommittedWindow('document-mode-change');
  } catch (err) {
    console.warn('[SuperDoc][v2] document-mode review-window refresh failed', err);
  }

  const republishGeometry = () => {
    if (!isV2Mode.value) return;
    if (shouldRenderCommentsInViewing.value) {
      if (v2GeometryRender.value) {
        scheduleV2GeometryPublish(v2GeometryRender.value);
      } else {
        recollectV2GeometryIfActive();
      }
    } else {
      commentsStore.clearEditorCommentPositions?.();
      v2GeometryAvailable.value = false;
    }
  };

  void nextTick(() => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => republishGeometry());
    } else {
      republishGeometry();
    }
  });
};

const getV2EditorFailureMessage = (reason: string) => {
  switch (reason) {
    case 'editing-mount-required':
      return 'SuperDoc could not load the document editor because the page did not provide a mount container.';
    case 'source-load-failed':
      return 'SuperDoc could not load the document editor because the document source could not be prepared.';
    case 'unsupported-cdn-v2-editor':
      return 'SuperDoc could not load the document editor because this build does not include the V2 runtime.';
    case 'v2-integration-unavailable':
      return 'SuperDoc could not load the document editor because the DOCX Engine is not available.';
    case 'worker-init-failed':
      return 'SuperDoc could not load the document editor because the browser worker failed to start.';
    case 'input-too-large-for-inline-review':
      return 'SuperDoc could not load the document editor because this document is too large to open without the browser worker.';
    case 'collaboration-unsupported-huge-document':
      return 'SuperDoc could not load the document editor because large documents cannot be opened with collaboration enabled yet.';
    case 'collaboration-v1-config-unsupported':
      return 'SuperDoc v2 cannot use modules.collaboration because it is the SuperDoc v1 collaboration API. SuperDoc did not attach the provider or change the document. Configure Document.collaboration with a v2 room instead.';
    case 'collaboration-room-format-unsupported':
      return 'SuperDoc v2 cannot open this collaboration state because it is not stored in the SuperDoc v2 room format. No changes were made.';
    case 'collaboration-room-format-conflict':
      return 'SuperDoc v2 found conflicting room formats in one collaboration document. No changes were made.';
    case 'collaboration-room-corrupt':
      return 'SuperDoc v2 found a structurally invalid collaboration room. No changes were made.';
    case 'collaboration-v2-room-missing':
      return 'SuperDoc v2 could not find a committed v2 collaboration room. No changes were made. Use roomMode: "create" only when creating a new room.';
    case 'collaboration-v2-room-already-exists':
      return 'SuperDoc v2 was asked to create a collaboration room that already exists. Use roomMode: "join" to open it.';
    case 'collaboration-session-invalidated':
      return 'This collaboration session is no longer current. Please reopen the shared document with roomMode: "join".';
    case 'collaboration-v2-room-initializing':
      return 'The SuperDoc v2 collaboration room has not completed initialization. This open attempt did not modify it.';
    case 'collaboration-v2-room-bootstrap-stalled':
      return 'The SuperDoc v2 collaboration room bootstrap appears stalled. This open attempt did not modify it. Preserve the room data if a create retry cannot recover it.';
    case 'collaboration-open-intent-invalid':
      return 'SuperDoc v2 received an invalid collaboration room mode. No provider was connected.';
    case 'collaboration-config-invalid':
      return 'SuperDoc v2 received an invalid collaboration configuration. No provider was connected.';
    default:
      return 'SuperDoc could not load the document editor.';
  }
};

const normalizeV2EditorFailureDetail = (detail: unknown) =>
  typeof detail === 'string' && detail.trim().length > 0 ? detail.trim() : null;

const onV2EditorFailed = (payload: V2EditorFailedPayload | null | undefined) => {
  documents.value.find((doc) => doc.id === payload?.documentId)?.loadScope?.finish();
  const reason = typeof payload?.reason === 'string' && payload.reason.length > 0 ? payload.reason : 'open-failed';
  const detail = normalizeV2EditorFailureDetail(payload?.detail);
  const documentId =
    typeof payload?.documentId === 'string' && payload.documentId.length > 0 ? payload.documentId : null;
  const retiredDocument: ShellDocument | null | undefined =
    reason === 'collaboration-session-invalidated' && documentId ? getDocument(documentId) : null;
  const retiredExporter = retiredDocument?.getEditor?.();
  clearActiveV2EditorFacade(payload?.documentId ?? null);
  if (retiredExporter?.editorVersion === 2 && typeof retiredExporter.exportDocx === 'function') {
    retiredDocument!.isReady = false;
    if (v2Runtimes.has(documentId!)) clearV2RuntimeRegistration(documentId!);
    retiredDocument!.setEditor?.(retiredExporter);
  }
  if (reason === 'worker-transport-failed') {
    proxy.$superdoc.emit('exception', {
      error: new Error('Worker transport failed.'),
      code: reason,
      ...(documentId ? { documentId } : {}),
      editor: null,
      ...(payload?.workerFailure ? { workerFailure: payload.workerFailure } : {}),
    });
    return;
  }
  const collaborationException = createCollaborationException(reason, documentId, detail);
  const baseMessage = collaborationException?.error.message ?? getV2EditorFailureMessage(reason);
  const message =
    (reason === 'collaboration-config-invalid' || reason === 'v2-integration-unavailable') && detail
      ? `${baseMessage} ${detail}`
      : baseMessage;
  const workerFailure =
    payload?.workerFailure && typeof payload.workerFailure === 'object' ? payload.workerFailure : null;
  setV2EditorFailure(documentId, {
    reason,
    message,
    detail,
    ...(workerFailure ? { workerFailure } : {}),
  });
  const logContext = {
    ...(detail ? { detail } : {}),
    ...(documentId ? { documentId } : {}),
    ...(workerFailure ? { workerFailure } : {}),
    reason,
  };
  if (
    reason === 'collaboration-v1-config-unsupported' ||
    reason === 'collaboration-room-format-unsupported' ||
    reason === 'collaboration-room-format-conflict' ||
    reason === 'collaboration-room-corrupt' ||
    reason === 'collaboration-v2-room-missing' ||
    reason === 'collaboration-v2-room-already-exists' ||
    reason === 'collaboration-session-invalidated' ||
    reason === 'collaboration-v2-room-initializing' ||
    reason === 'collaboration-v2-room-bootstrap-stalled' ||
    reason === 'collaboration-open-intent-invalid' ||
    reason === 'collaboration-config-invalid'
  ) {
    console.warn(`[SuperDoc] ${message}`, logContext);
  } else {
    console.error(`[SuperDoc] ${message}`, logContext);
  }
  proxy.$superdoc.emit(
    'exception',
    collaborationException && reason !== 'collaboration-config-invalid'
      ? collaborationException
      : {
          error: payload && 'cause' in payload ? new Error(message, { cause: payload.cause }) : new Error(message),
          code: reason,
          ...(documentId ? { documentId } : {}),
          editor: null,
          ...(workerFailure ? { workerFailure } : {}),
        },
  );
  const bootErrorName = typeof payload?.bootErrorName === 'string' ? payload.bootErrorName : undefined;
  const bootDiagnostic = translateBootFailureReason(reason, detail, { documentId, editor: null, bootErrorName });
  const openDiagnostics: V2DiagnosticRecord[] = Array.isArray(payload?.diagnostics) ? payload.diagnostics : [];
  const generation = getV2DiagnosticGeneration(payload);
  const translatedRecords = openDiagnostics
    .map((record) => ({ record, diagnostic: translateUnzipDiagnostic(record, { documentId, editor: null }) }))
    .filter((entry) => entry.diagnostic) as { record: V2DiagnosticRecord; diagnostic: V2Diagnostic }[];
  const bootDiagnosticIsRedundant = isBootDiagnosticRedundant(bootDiagnostic, reason, translatedRecords);
  if (bootDiagnostic && !bootDiagnosticIsRedundant) proxy.$superdoc.emit('exception', bootDiagnostic);
  for (const { diagnostic } of translatedRecords) {
    if (!v2DiagnosticDedupe.shouldEmit(documentId, generation, diagnostic.internalCode)) continue;
    proxy.$superdoc.emit('exception', diagnostic);
  }
};

const onV2RenderReadiness = (
  doc: ShellDocument | null | undefined,
  payload: V2DiagnosticsPayload | null | undefined,
) => {
  const documentId = doc?.id ?? null;
  const generation = getV2DiagnosticGeneration(payload);
  const presentationCurrent =
    payload?.snapshot?.presentationStatus === 'current' && payload.snapshot.renderStage === 'render-complete';
  if (presentationCurrent) v2DiagnosticDedupe.markRenderRecovered(documentId, generation);
  const diagnostics = payload?.snapshot?.diagnostics;
  if (!Array.isArray(diagnostics) || diagnostics.length === 0) return;
  for (const diag of diagnostics as Parameters<typeof translateRenderReadinessDiagnostic>[0][]) {
    const diagnostic = translateRenderReadinessDiagnostic(diag, { documentId, editor: null });
    if (!diagnostic) continue;
    if (!v2DiagnosticDedupe.shouldEmit(documentId, generation, diagnostic.internalCode, presentationCurrent)) continue;
    proxy.$superdoc.emit('exception', diagnostic);
  }
};

const onV2OpenDiagnostics = (
  doc: ShellDocument | null | undefined,
  payload: V2DiagnosticsPayload | null | undefined,
) => {
  const documentId = doc?.id ?? (typeof payload?.documentId === 'string' ? payload.documentId : null);
  const diagnostics = payload?.diagnostics;
  if (!Array.isArray(diagnostics) || diagnostics.length === 0) return;
  const generation = getV2DiagnosticGeneration(payload);
  for (const record of diagnostics as V2DiagnosticRecord[]) {
    const diagnostic = translateUnzipDiagnostic(record, { documentId, editor: null });
    if (!diagnostic) continue;
    if (!v2DiagnosticDedupe.shouldEmit(documentId, generation, diagnostic.internalCode)) continue;
    proxy.$superdoc.emit('exception', diagnostic);
  }
};

const activateRuntimeFromEvent = (event: Event, reason: string) => {
  proxy.$superdoc?.['activateRuntimeFromEventTarget']?.(event.target, reason);
};
const handleRuntimeFocusIn = (event: Event) => activateRuntimeFromEvent(event, 'focusin');
const handleRuntimePointerDown = (event: Event) => activateRuntimeFromEvent(event, 'pointerdown');
const handleRuntimeMouseDown = (event: Event) => activateRuntimeFromEvent(event, 'mousedown');

const onEditorCollaborationReady = ({ editor }: { editor: Editor }) => {
  proxy.$superdoc.emit('collaboration-ready', { editor });

  nextTick(() => {
    isReady.value = true;

    const urlParams = new URLSearchParams(window.location.search);
    const commentId = urlParams.get('commentId');
    if (commentId) scrollToComment(commentId);
  });
};

let suppressCommentActivationUntilTs = 0;

const markContextMenuOpen = () => {
  suppressCommentActivationUntilTs = Date.now() + RIGHT_CLICK_COMMENT_SUPPRESS_MS;
};

const shouldSuppressCommentActivation = () => Date.now() < suppressCommentActivationUntilTs;

const handleDocumentContextMenu = (event: Event) => {
  const root = superdocRoot.value;
  if (!root) return;
  if (!(event.target instanceof Node) || !root.contains(event.target)) return;
  if (layers.value?.contains(event.target)) {
    if (!isActiveTrackedChangeContextMenuTarget(event.target)) {
      commentsStore.setActiveComment(proxy.$superdoc, null);
    }
    commentsStore.removePendingComment(proxy.$superdoc);
    resetClickAnchor();
  }
  markContextMenuOpen();
};

const editorOptions = (doc: ShellDocument) => {
  const onFontsResolvedFn =
    proxy.$superdoc.listeners?.('fonts-resolved')?.length > 0 ? proxy.$superdoc.listeners('fonts-resolved')[0] : null;
  const useLayoutEngine = proxy.$superdoc.config.useLayoutEngine !== false;

  const isNewFile = doc.isNewFile;
  const benchmarkTraceEnabled = (proxy.$superdoc.config as ShellConfig)?.benchmarkTraceEnabled === true;
  const collaborationResolution = resolveDocumentV2Collaboration(doc);
  const v2Collaboration = collaborationResolution.state === 'valid' ? collaborationResolution.config : null;
  const collaborationPreflightFailure =
    proxy.$superdoc.config.v2CollaborationPreflightFailure ??
    (collaborationResolution.state === 'invalid' ? collaborationResolution.failure : null);
  const options: { onReviewWindowCommitted: (payload: V2CommittedPageWindow) => void; [key: string]: unknown } = {
    ...(isWorkflowRecordingEnabled(proxy.$superdoc.config)
      ? { isInteractionRecording: () => getWorkflowRecording(proxy.$superdoc)?.active === true }
      : {}),
    isDebug: proxy.$superdoc.config.isDebug || false,
    i18n: engineUiI18n(i18n),
    documentId: doc.id,
    documentLoadScope: doc.loadScope,
    resolveKeyboardShortcut,
    resolveToolbarElement: () => {
      if (getActiveV2DocumentId() !== doc.id) return null;
      const toolbar: ShellToolbar | null | undefined = proxy.$superdoc?.toolbar;
      const element: unknown = toolbar?.toolbar?.$el;
      return element instanceof HTMLElement ? element : null;
    },
    user: proxy.$superdoc.user,
    users: proxy.$superdoc.users,
    colors: proxy.$superdoc.colors,
    role: proxy.$superdoc.config.role,
    interaction: proxy.$superdoc.interactionConfig,
    commentContextMenu: createCommentContextMenu(proxy.$superdoc, commentsStore, String(doc.id)),
    html: doc.html,
    markdown: doc.markdown,
    documentMode: proxy.$superdoc.config.documentMode,
    ...(benchmarkTraceEnabled ? { benchmarkTraceEnabled: true } : {}),
    allowSelectionInViewMode: proxy.$superdoc.config.allowSelectionInViewMode,
    rulers: doc.rulers,
    rulerContainer: resolvedRulerContainer.value,
    isInternal: proxy.$superdoc.config.isInternal,
    annotations: (proxy.$superdoc.config as ShellConfig).annotations,
    isCommentsEnabled: Boolean(commentsModuleConfig.value),
    isAiEnabled: proxy.$superdoc.config.modules?.ai,
    contextMenuConfig: (() => {
      if (proxy.$superdoc.config.modules?.slashMenu && !proxy.$superdoc.config.modules?.contextMenu) {
        console.warn('[SuperDoc] modules.slashMenu is deprecated. Use modules.contextMenu instead.');
      }
      return proxy.$superdoc.uiConfig.contextMenu.options;
    })(),
    /** @deprecated Use contextMenuConfig instead */
    slashMenuConfig: proxy.$superdoc.config.modules?.contextMenu ?? proxy.$superdoc.config.modules?.slashMenu,
    comments: {
      highlightColors: commentsModuleConfig.value?.highlightColors,
      highlightOpacity: commentsModuleConfig.value?.highlightOpacity,
    },
    trackedChanges: proxy.$superdoc.config.modules?.trackChanges,
    experimental: proxy.$superdoc.config.experimental,
    ...(v2Collaboration ? { v2Collaboration } : {}),
    ...(collaborationPreflightFailure ? { collaborationPreflightFailure } : {}),
    onCollaborationReady: onEditorCollaborationReady,
    onFontsResolved: onFontsResolvedFn,
    onPageCountKnown: proxy.$superdoc.config.onPageCountKnown ?? null,
    onReviewAnalysisProgress: (progress: { state: string; done: number; total: number; stage: string | null }) => {
      v2ReviewWindowController.noteAnalysisProgress?.(progress);
    },
    onReviewWindowCommitted: (payload) => {
      v2ReviewWindowController.onCommittedPagePaint?.({ ...payload, documentId: doc.id });
      if (payload.reviewGeometry && Array.isArray(payload.pageIndices)) {
        const current = v2GeometryRender.value;
        v2ReviewGeometryDelivery.notify(String(doc.id), payload, current, isV2GeometryReady(current));
      } else {
        v2GeometryPublisher.noteCommittedPageWindow?.(payload);
      }
    },
    fontAssets: proxy.$superdoc.config.fonts,
    workerUrls: proxy.$superdoc.config.workerUrls,
    fieldContext: doc.fieldContext,
    fieldUpdatePolicy: proxy.$superdoc.config.fieldUpdatePolicy,
    workerStartupTimeoutMs: proxy.$superdoc.config.workerStartupTimeoutMs,
    ...(proxy.$superdoc.config.changes ? { changes: proxy.$superdoc.config.changes } : {}),
    proofing: resolvedProofingConfig.value,
    isNewFile,
    password: getDocumentLoadPassword(doc),
    handleImageUpload: proxy.$superdoc.config.handleImageUpload,
    externalExtensions: proxy.$superdoc.config.editorExtensions || [],
    extensions: proxy.$superdoc.config.extensions || [],
    ...(pdfConfig?.pdfLib
      ? { pdfLib: pdfConfig.pdfLib }
      : typeof __SUPERDOC_BUILD__ !== 'undefined' && __SUPERDOC_BUILD__ === 'cdn-iife'
        ? {}
        : { loadPdfJs: async () => (await import('./helpers/bundled-pdfjs')).loadBundledPdfJs() }),
    suppressDefaultDocxStyles: proxy.$superdoc.config.suppressDefaultDocxStyles,
    disableContextMenu:
      !proxy.$superdoc.uiConfig.contextMenu.enabled || proxy.$superdoc.config.disableContextMenu === true,
    jsonOverride: proxy.$superdoc.config.jsonOverride,
    viewOptions: proxy.$superdoc.config.viewOptions,
    contained: proxy.$superdoc.config.contained,
    styleNonce: proxy.$superdoc.config.cspNonce,
    documentLoading: proxy.$superdoc.uiConfig.loading.enabled,
    linkPopoverResolver: getHyperlinkActivationHandler(),
    layoutEngineOptions: useLayoutEngine
      ? {
          ...proxy.$superdoc.config.layoutEngineOptions,
          proofing: resolvedProofingConfig.value,
          debugLabel:
            (proxy.$superdoc.config.layoutEngineOptions as LegacyLayoutEngineOptions | undefined)?.debugLabel ??
            doc.name ??
            doc.id,
          zoom: (activeZoom.value ?? 100) / 100,
          emitCommentPositionsInViewing: isViewingMode() && shouldRenderCommentsInViewing.value,
          enableCommentsInViewing: isViewingCommentsVisible.value,
          contentControlsChrome: proxy.$superdoc.uiConfig.contentControls.options.chrome,
          commentHighlights: proxy.$superdoc.uiConfig.comments.highlights,
          contentControlPresentations: proxy.$superdoc.uiConfig.contentControls.options.presentations,
          resolveTrackedChangeColor: composeAuthorColorResolver(
            proxy.$superdoc.config.modules?.trackChanges?.authorColors,
          ),
        }
      : undefined,
    permissionResolver: createTrackedChangePermissionResolver(proxy.$superdoc),
  };

  return options;
};

const syncInstantSidebarAlignmentFromEditorSelection = (commentId: string | null | undefined) => {
  if (Number.isFinite(peekInstantSidebarAlignment())) {
    return;
  }

  if (commentId == null) {
    clearInstantSidebarAlignment();
    return;
  }

  const layersElement = layers.value;
  const { key, entry } = resolveCommentPositionEntry(commentId);
  const targetClientY = getVisibleThreadAnchorClientY(layersElement, entry);

  if (Number.isFinite(targetClientY)) {
    requestInstantSidebarAlignment(targetClientY, commentId, key ?? commentId);
    return;
  }

  clearInstantSidebarAlignment();
};

const isSameActiveCommentSelection = (commentId: string | null | undefined) => {
  if (commentId == null || activeComment.value == null) {
    return false;
  }

  return String(activeComment.value) === String(commentId);
};

const isSidebarFollowedV2ReviewTarget = (target: V2ReviewTarget | null | undefined) =>
  target?.origin === 'document' || target?.origin === 'api';

const syncSidebarActiveCommentFromV2ReviewTarget = (target: V2ReviewTarget | null | undefined) => {
  if (!isSidebarFollowedV2ReviewTarget(target)) return;
  if (target?.origin === 'document' && shouldSuppressCommentActivation()) return;

  const commentId = resolveV2ReviewTargetCommentId(target, getComment);
  if (!commentId) return;

  syncInstantSidebarAlignmentFromEditorSelection(commentId);
  commentsStore.beginExplicitCommentActivation();
  activeComment.value = commentId;
  isCommentHighlighted.value = true;
  setTimeout(() => {
    isCommentHighlighted.value = false;
  }, 0);
};

const retireSidebarActiveCommentFromV2ReviewTarget = (
  previous: V2ReviewTarget | null | undefined,
  next: V2ReviewTarget | null | undefined,
) => {
  if (
    previous?.origin !== 'api' &&
    previous?.origin !== 'panel' &&
    !(previous?.origin === 'document' && previous.entityType === 'trackedChange')
  )
    return;
  const previousCommentId = resolveV2ReviewTargetCommentId(previous, getComment);
  if (previousCommentId === resolveV2ReviewTargetCommentId(next, getComment)) return;
  if (!isSameActiveCommentSelection(previousCommentId)) {
    const activeRow = activeComment.value ? getComment(activeComment.value) : null;
    if (
      previous?.origin !== 'document' ||
      previous.entityType !== 'trackedChange' ||
      typeof previous.entityId !== 'string' ||
      (next?.entityType === previous.entityType && next.entityId === previous.entityId) ||
      !activeRow?.trackedChange ||
      activeRow.trackedChangeCanonicalId !== previous.entityId
    )
      return;
  }
  activeComment.value = null;
};

const isCommentsEnabled = computed(() => Boolean(commentsModuleConfig.value));

const pdfDocuments = computed(() =>
  Array.isArray(documents.value) ? documents.value.filter((doc) => doc?.type === PDF) : [],
);
const hasPdfDocument = computed(() => pdfDocuments.value.length > 0);
const shouldRenderPdfCommentAnchors = computed(() => hasPdfDocument.value && isCommentsEnabled.value);
const openPdfDocumentIds = computed(() => new Set(pdfDocuments.value.map((doc) => String(doc.id))));
const isFinitePdfBound = (value: unknown) => {
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string' && value.trim() !== '') return Number.isFinite(Number(value));
  return false;
};
const hasFinitePdfSelectionBounds = (comment: ShellCommentRecord | null | undefined) => {
  const bounds = comment?.selection?.selectionBounds;
  return (
    !!bounds &&
    isFinitePdfBound(bounds.top) &&
    isFinitePdfBound(bounds.left) &&
    isFinitePdfBound(bounds.right) &&
    isFinitePdfBound(bounds.bottom)
  );
};
const getPdfCommentDocumentId = (comment: ShellCommentRecord | null | undefined) => {
  const id = comment?.fileId ?? comment?.documentId ?? comment?.selection?.documentId;
  return id != null ? String(id) : null;
};
const belongsToOpenPdfDocument = (comment: ShellCommentRecord | null | undefined) => {
  const ids = openPdfDocumentIds.value;
  if (!ids.size) return false;
  const documentId = getPdfCommentDocumentId(comment);
  if (documentId) return ids.has(documentId);
  return ids.size === 1;
};
const isPositionablePdfComment = (comment: ShellCommentRecord | null | undefined) =>
  comment?.selection?.source === 'pdf' && hasFinitePdfSelectionBounds(comment) && belongsToOpenPdfDocument(comment);
const hasPdfFloatingComments = computed(() => {
  if (!hasPdfDocument.value) return false;
  const fromSubmitted = floatingComments.value.some((comment) => isPositionablePdfComment(comment));
  const fromPending = isPositionablePdfComment(pendingComment.value);
  return fromSubmitted || fromPending;
});

const shouldUseSidebarComments = computed(() => proxy.$superdoc.getCommentsLayout().effective === 'sidebar');
const sidebarEnabled = computed(() => {
  if (isV2Mode.value && !v2GeometryAvailable.value && !v2ReviewSidebarUnlocked.value && !hasPdfFloatingComments.value) {
    return false;
  }
  if (!shouldRenderCommentsInViewing.value) return false;
  if (!shouldUseSidebarComments.value) return false;
  return Boolean(
    pendingComment.value || (isReady.value && layers.value && isCommentsEnabled.value && !isCommentsListVisible.value),
  );
});
const requestedCommentsSidebar = useCommentSidebar({
  documentKey: computed(() => JSON.stringify(documents.value.map((document) => document.id))),
  enabled: sidebarEnabled,
  hasContent: computed(() =>
    Boolean(pendingComment.value || floatingComments.value.length || hasOpenTrackedChanges.value),
  ),
});
watch(
  requestedCommentsSidebar,
  (visible) => {
    if (!visible || FloatingComments.value || floatingCommentsLoad) return;
    floatingCommentsLoadFailed.value = false;
    floatingCommentsLoad = import('./components/CommentsLayer/FloatingComments.vue')
      .then(({ default: component }) => {
        FloatingComments.value = component;
      })
      .catch((error: unknown) => {
        floatingCommentsLoad = null;
        floatingCommentsLoadFailed.value = true;
        proxy.$superdoc.emit('exception', { error, editor: null });
      });
  },
  { immediate: true },
);
const showCommentsSidebar = computed(() => requestedCommentsSidebar.value && FloatingComments.value !== null);
const compactCommentPopover = shallowRef<HTMLDivElement | null>(null);
const activeCompactComment = computed(() => {
  if (showCommentsSidebar.value) return null;
  if (requestedCommentsSidebar.value && !compactCommentPopover.value && !floatingCommentsLoadFailed.value) return null;
  if (!isCommentsEnabled.value) return null;
  if (pendingComment.value) return pendingComment.value;
  if (!activeComment.value || isActiveCommentFromCommentsList.value) return null;
  const comment = getComment(activeComment.value) ?? null;
  if (isV2Mode.value && shouldUseSidebarComments.value && comment?.trackedChange && !hasPdfFloatingComments.value) {
    return null;
  }
  return comment;
});
const dismissInlineCommentAfterV2Insertion = (sourceDocument: ShellDocument | null | undefined, event: V2HostEvent) => {
  if (
    event.origin !== 'command' ||
    event.cause !== 'user' ||
    event.editableCommandKind !== 'insert-text' ||
    !isPlainObject(event.receipt)
  )
    return;
  const editor = proxy.$superdoc.activeEditor;
  const comment = activeCompactComment.value;
  const thread = typeof comment?.parentCommentId === 'string' ? getComment(comment.parentCommentId) : comment;
  const documentId = sourceDocument?.id;
  if (!documentId) return;
  const isCurrentPresentation = () =>
    isCommentsEnabled.value &&
    !shouldUseSidebarComments.value &&
    !pendingComment.value &&
    activeCompactComment.value === comment &&
    !!thread &&
    !thread.trackedChange &&
    thread.selection?.source !== 'pdf' &&
    sourceDocument?.type === DOCX &&
    documents.value.some((document) => document === sourceDocument) &&
    editor?.editorVersion === 2 &&
    proxy.$superdoc.activeEditor === editor &&
    editor.documentId === documentId &&
    (editor.options?.documentId == null || editor.options.documentId === documentId) &&
    commentsStore.belongsToDocument(thread, documentId) &&
    !superdocRoot.value
      ?.querySelector('.superdoc__compact-comment-popover')
      ?.contains(globalThis.document.activeElement);
  if (!isCurrentPresentation()) return;
  const intent = {
    documentId,
    serial: 0,
    inFlight: false,
    queued: false,
    refresh: () => {
      intent.serial++;
      scheduleRead();
    },
  };
  const reconcile = (
    selection: unknown,
    selectionSignal: typeof inlineCommentSelectionSignal,
  ): 'keep' | 'dismiss' | 'refresh' => {
    if (!isPlainObject(selection)) return 'keep';
    if (
      selection.empty !== true ||
      !Array.isArray(selection.activeCommentIds) ||
      !selection.activeCommentIds.every((id: unknown) => typeof id === 'string')
    )
      return 'keep';
    const target = selection.target;
    const selectionTarget = selection.selectionTarget;
    const start = isPlainObject(selectionTarget) ? selectionTarget.start : null;
    const end = isPlainObject(selectionTarget) ? selectionTarget.end : null;
    const hasSelectionTarget =
      isPlainObject(selectionTarget) &&
      selectionTarget.kind === 'selection' &&
      isPlainObject(start) &&
      isPlainObject(end) &&
      start.kind === 'text' &&
      end.kind === 'text' &&
      typeof start.blockId === 'string' &&
      start.blockId.length > 0 &&
      start.blockId === end.blockId &&
      typeof start.offset === 'number' &&
      Number.isSafeInteger(start.offset) &&
      start.offset >= 0 &&
      start.offset === end.offset;
    const segment =
      isPlainObject(target) && target.kind === 'text' && Array.isArray(target.segments) && target.segments.length === 1
        ? target.segments[0]
        : null;
    const range = isPlainObject(segment) ? segment.range : null;
    const hasTextTarget =
      isPlainObject(segment) &&
      typeof segment.blockId === 'string' &&
      segment.blockId.length > 0 &&
      isPlainObject(range) &&
      typeof range.start === 'number' &&
      Number.isSafeInteger(range.start) &&
      range.start >= 0 &&
      range.start === range.end;
    if (selectionTarget == null ? !hasTextTarget : !hasSelectionTarget) return 'keep';
    if (inlineCommentSelectionSignal !== selectionSignal && inlineCommentSelectionSignal?.snapshot) {
      const snapshot = inlineCommentSelectionSignal?.snapshot;
      const blockId =
        hasSelectionTarget && isPlainObject(start) ? start.blockId : isPlainObject(segment) ? segment.blockId : null;
      const offset =
        hasSelectionTarget && isPlainObject(start) ? start.offset : isPlainObject(range) ? range.start : null;
      const story = isPlainObject(selectionTarget)
        ? selectionTarget.story
        : isPlainObject(target)
          ? target.story
          : null;
      if (
        typeof snapshot.anchor?.blockId === 'string' &&
        typeof snapshot.focus?.blockId === 'string' &&
        typeof snapshot.anchor?.blockOffset === 'number' &&
        typeof snapshot.focus?.blockOffset === 'number' &&
        (inlineCommentSelectionSignal.hasRangeSelection ||
          snapshot.anchor?.blockId !== blockId ||
          snapshot.focus?.blockId !== blockId ||
          snapshot.anchor?.blockOffset !== offset ||
          snapshot.focus?.blockOffset !== offset ||
          JSON.stringify(snapshot.story) !== JSON.stringify(story))
      )
        return 'refresh';
    }
    const touchesThread = selection.activeCommentIds.some((id: unknown) => {
      if (typeof id !== 'string') return false;
      const member = getComment(id);
      const root = typeof member?.parentCommentId === 'string' ? getComment(member.parentCommentId) : member;
      return root === thread;
    });
    return touchesThread ? 'keep' : 'dismiss';
  };
  const scheduleRead = (): void => {
    if (pendingInlineCommentDismissal !== intent || intent.inFlight || intent.queued) return;
    intent.queued = true;
    queueMicrotask(() => {
      intent.queued = false;
      read();
    });
  };
  const read = (): void => {
    if (pendingInlineCommentDismissal !== intent || intent.inFlight) return;
    if (!isCurrentPresentation()) {
      retireInlineCommentDismissal();
      return;
    }
    intent.inFlight = true;
    const serial = intent.serial;
    const selectionSignal = inlineCommentSelectionSignal;
    const complete = (selection?: unknown) => {
      intent.inFlight = false;
      if (pendingInlineCommentDismissal !== intent) return;
      if (!isCurrentPresentation()) {
        retireInlineCommentDismissal();
        return;
      }
      if (serial !== intent.serial) {
        scheduleRead();
        return;
      }
      const outcome = reconcile(selection, selectionSignal);
      if (outcome === 'refresh') {
        intent.refresh();
        return;
      }
      retireInlineCommentDismissal();
      if (outcome === 'dismiss') commentsStore.setActiveComment(proxy.$superdoc, null);
    };
    try {
      const selection = editor?.doc?.selection?.current?.({ includeText: false });
      if (isThenable(selection)) void Promise.resolve(selection).then(complete, () => complete());
      else complete(selection);
    } catch {
      complete();
    }
  };
  pendingInlineCommentDismissal = intent;
  read();
};
watch(
  [activeComment, pendingComment, activeCompactComment, shouldUseSidebarComments, isCommentsEnabled],
  () => {
    retireInlineCommentDismissal();
  },
  { flush: 'sync' },
);
const { compactCommentPopoverStyle, closeCompactCommentPopover, resetClickAnchor } = useCompactCommentPopover({
  activeComment,
  pendingComment,
  activeCompactComment,
  showCommentsSidebar,
  superdocRoot,
  layers,
  documents,
  resolveCommentPositionEntry,
  selectionPosition,
  activeZoom,
  clearActiveComment: () => commentsStore.setActiveComment(proxy.$superdoc, null),
  clearPendingComment: () => commentsStore.removePendingComment(proxy.$superdoc),
});
const showToolsFloatingMenu = computed(() => {
  if (!isCommentsEnabled.value) return false;
  return selectionPosition.value && toolsMenuPosition.top && !getConfig.value?.readOnly;
});
const showActiveSelection = computed(() => {
  if (!isCommentsEnabled.value) return false;
  return !getConfig.value?.readOnly && selectionPosition.value;
});
watch(
  () => Boolean(showCommentsSidebar.value),
  (isOpened) => {
    proxy.$superdoc.broadcastSidebarToggle(isOpened);
  },
);

useViewportFit({
  getSuperdoc: () => proxy.$superdoc,
  editorContainerWidth,
  isReady,
  activeZoom,
  zoomMode,
  viewportMetrics,
  showCommentsSidebar,
  rightSidebarRef,
  superdocRoot,
  documents,
});
const scrollToComment = (commentId: string) => {
  proxy.$superdoc.scrollToComment(commentId);
};

const retireInlineCommentDismissalOnEditorChange = () => {
  retireInlineCommentDismissal();
};

const handleViewportScrollOrResize = () => {
  recollectV2GeometryIfActive();
};

const handleV2TrackedChangeCarriersRestamped = (event: V2RestampEvent) => {
  if (!isV2Mode.value) return;
  const itemIds: string[] = Array.isArray(event?.detail?.itemIds)
    ? event.detail.itemIds.map((id: unknown) => (id == null ? '' : String(id))).filter(Boolean)
    : [];
  armV2TrackedChangeRestampGeometryRetention(event?.detail?.refreshReason ?? 'tracked-change-restamp');
  recollectV2GeometryIfActive({
    retainMissingTrackedChangeGeometry: true,
    ...(itemIds.length > 0 ? { retainedTrackedChangeIds: itemIds } : {}),
    reason: 'tracked-change-restamp',
  });
};

onMounted(() => {
  document.addEventListener('contextmenu', handleDocumentContextMenu, true);
  document.addEventListener('keydown', handleDocumentShortcut, true);
  proxy.$superdoc?.on?.('search:open', handleOpenFindRequest);
  claimFindShortcut(findShortcutOwner);
  superdocRoot.value?.addEventListener('pointerdown', handleFindOwnershipInteraction, true);
  superdocRoot.value?.addEventListener('focusin', handleFindOwnershipInteraction, true);
  superdocRoot.value?.addEventListener(
    TRACKED_CHANGE_CARRIERS_RESTAMPED_EVENT,
    handleV2TrackedChangeCarriersRestamped as EventListener,
  );
  if (typeof window !== 'undefined') {
    window.addEventListener('scroll', handleViewportScrollOrResize, true);
    window.addEventListener('resize', handleViewportScrollOrResize, true);
  }

  document.addEventListener('focusin', handleRuntimeFocusIn, true);
  document.addEventListener('pointerdown', handleRuntimePointerDown, true);
  document.addEventListener('mousedown', handleRuntimeMouseDown, true);
  document.addEventListener('pointerup', handleDocumentSelectionChange, true);
  document.addEventListener('mouseup', handleDocumentSelectionChange, true);
  document.addEventListener('selectionchange', handleDocumentSelectionChange);

  proxy.$superdoc?.on?.('document-mode-change', handleV2DocumentModeChange);
  proxy.$superdoc?.on?.('active-editor-change', syncV2RulerActiveEditor);
  proxy.$superdoc?.on?.('active-editor-change', invalidateV2CommentSelection);
  proxy.$superdoc?.on?.('active-editor-change', retireInlineCommentDismissalOnEditorChange);

  commentsLayoutBridge?.setResolver((layout) => {
    const compact = resolveCompactCommentsMode(layout, proxy.$superdoc.getCommentsLayout().effective === 'inline');
    isCompactCommentsMode.value = compact;
    return compact ? 'inline' : 'sidebar';
  });
  recalculateCompactCommentsMode();
  ensureCompactMeasurementObserver();
});

watch(shouldRenderCommentsInViewing, (value) => {
  if (!isV2Mode.value) return;
  if (value) {
    if (v2GeometryRender.value) {
      scheduleV2GeometryPublish(v2GeometryRender.value);
    }
  } else {
    commentsStore.clearEditorCommentPositions?.();
    v2GeometryAvailable.value = false;
  }
});

watch(layers, () => {
  recollectV2GeometryIfActive();
});

function isFindShortcutEvent(e: KeyboardEvent) {
  if (isV2Mode.value && resolveKeyboardShortcut) {
    return resolveKeyboardShortcut(e)?.commandId === 'find';
  }
  return isDefaultFindShortcutEvent(e);
}

function isFormattingMarksShortcutEvent(e: KeyboardEvent) {
  return (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && (e.code === 'Digit8' || e.key === '8' || e.key === '*');
}

function isFocusInsideSuperDoc() {
  const root = superdocRoot.value;
  const activeElement = document.activeElement;
  if (!(activeElement instanceof Node)) return false;
  return root?.contains(activeElement) === true;
}

const findShortcutOwner = {};

function handleFindShortcut(e: KeyboardEvent) {
  if (!isFindShortcutEvent(e)) return;
  if (!isFindReplaceEnabled.value) return;
  if (!shouldHandleFindShortcut(e, { focusInside: isFocusInsideSuperDoc(), owner: findShortcutOwner })) return;

  if (!findReplace.wouldOpen()) return;

  retireInlineCommentDismissal();
  e.preventDefault();
  e.stopPropagation();
  claimFindShortcut(findShortcutOwner);
  findReplace.open();
}

function handleFindOwnershipInteraction() {
  retireInlineCommentDismissal();
  claimFindShortcut(findShortcutOwner);
}

function handleOpenFindRequest() {
  if (!isFindReplaceEnabled.value) return;
  if (findReplace.wouldOpen()) retireInlineCommentDismissal();
  findReplace.open();
}

function handleFormattingMarksShortcut(e: KeyboardEvent) {
  if (!isFormattingMarksShortcutEvent(e)) return;
  if (isV2Mode.value) return;
  if (!isFocusInsideSuperDoc()) return;

  e.preventDefault();
  e.stopPropagation();
  proxy.$superdoc.toggleFormattingMarks?.();
}

function isV2NativeSelectionIntent(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.key === 'Dead') return false;
  const mount = getActiveV2MountContainer();
  const target = e.target;
  if (
    !mount ||
    (target !== mount &&
      !(target instanceof HTMLTextAreaElement && target.dataset.v2ImeHost === 'true' && mount.contains(target)))
  )
    return false;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Tab'].includes(e.key))
    return true;
  const key = e.key.toLowerCase();
  const platform = mount.ownerDocument.defaultView?.navigator.platform ?? '';
  const isMac = /Mac|iPhone|iPad|iPod/.test(platform);
  if (resolveKeyboardShortcut) {
    const command = resolveKeyboardShortcut(e)?.commandId;
    if (
      command === 'collapse-selection' ||
      command === 'select-all' ||
      command === 'undo' ||
      command === 'redo' ||
      command === 'insert-page-break'
    )
      return true;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) return false;
  } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'a' || key === 'z' || (!isMac && key === 'y')))
    return true;
  if (e.key === 'Backspace' && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && /Mac/.test(platform)) return true;
  if (e.key === 'Backspace' && e.altKey && !e.ctrlKey && !e.metaKey && platform.startsWith('Win'))
    return resolveKeyboardShortcut?.isCommandEnabled(e.shiftKey ? 'redo' : 'undo') !== false;
  return (
    e.key === 'Enter' ||
    ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.shiftKey && (isMac ? !e.ctrlKey : !e.altKey))
  );
}

function handleDocumentShortcut(e: KeyboardEvent) {
  if (typeof e.key !== 'string') return;
  if (isV2NativeSelectionIntent(e)) retireInlineCommentDismissal();
  if (e.key === 'Escape' && activeCompactComment.value) {
    retireInlineCommentDismissal();
    e.preventDefault();
    e.stopPropagation();
    closeCompactCommentPopover();
    return;
  }
  handleFindShortcut(e);
  if (e.defaultPrevented) return;
  handleFormattingMarksShortcut(e);
}

function handleContainerKeydown(e: KeyboardEvent) {
  handleFindShortcut(e);
  if (e.defaultPrevented) return;
  handleFormattingMarksShortcut(e);
}

onBeforeUnmount(() => {
  v2CommentSelectionRequest += 1;
  commentsLayoutBridge?.setResolver(null);
  releaseCommentComposerBridge(superdoc, commentComposerBridge);
  passwordPrompt.destroy();
  findReplace.destroy();
  retireInlineCommentDismissal();
  linkPopover.destroy();
  cancelScheduledV2DomSelectionSync();
  cancelScheduledV2SelectionToolbarSync();
  cleanupV2RulerObservers();
  cleanupV2RulerContextSubscription();
  for (const documentId of Array.from(v2Runtimes.keys())) {
    clearV2RuntimeRegistration(documentId);
  }
  for (const documentId of Array.from(v2CommandShortcutBindings.keys())) {
    clearV2CommandShortcutBinding(documentId);
  }
  for (const documentId of Array.from(v2ReviewTargetSidebarSyncs.keys())) {
    clearV2ReviewTargetSidebarSync(documentId);
  }
  for (const documentId of Array.from(v2SessionShortcutBindings.keys())) {
    clearV2SessionShortcutBinding(documentId);
  }
  v2Runtimes.clear();
  subDocumentRoots.clear();
  document.removeEventListener('contextmenu', handleDocumentContextMenu, true);
  document.removeEventListener('keydown', handleDocumentShortcut, true);
  proxy.$superdoc?.off?.('search:open', handleOpenFindRequest);
  superdocRoot.value?.removeEventListener('pointerdown', handleFindOwnershipInteraction, true);
  superdocRoot.value?.removeEventListener('focusin', handleFindOwnershipInteraction, true);
  superdocRoot.value?.removeEventListener(
    TRACKED_CHANGE_CARRIERS_RESTAMPED_EVENT,
    handleV2TrackedChangeCarriersRestamped as EventListener,
  );
  releaseFindShortcut(findShortcutOwner);
  if (typeof window !== 'undefined') {
    window.removeEventListener('scroll', handleViewportScrollOrResize, true);
    window.removeEventListener('resize', handleViewportScrollOrResize, true);
  }
  if (v2GeometryRafHandle && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(v2GeometryRafHandle);
    v2GeometryRafHandle = 0;
  }
  document.removeEventListener('focusin', handleRuntimeFocusIn, true);
  document.removeEventListener('pointerdown', handleRuntimePointerDown, true);
  document.removeEventListener('mousedown', handleRuntimeMouseDown, true);
  document.removeEventListener('pointerup', handleDocumentSelectionChange, true);
  document.removeEventListener('mouseup', handleDocumentSelectionChange, true);
  document.removeEventListener('selectionchange', handleDocumentSelectionChange);
  proxy.$superdoc?.off?.('document-mode-change', handleV2DocumentModeChange);
  proxy.$superdoc?.off?.('active-editor-change', syncV2RulerActiveEditor);
  proxy.$superdoc?.off?.('active-editor-change', invalidateV2CommentSelection);
  proxy.$superdoc?.off?.('active-editor-change', retireInlineCommentDismissalOnEditorChange);
});

const selectionLayer = ref<HTMLDivElement | null>(null);
const isDragging = ref(false);

const getSelectionPosition = computed(() => {
  if (!selectionPosition.value || selectionPosition.value.source === DOCUMENT_EDITOR_SELECTION_SOURCE) {
    return { x: null, y: null };
  }

  const isPdf = selectionPosition.value.source === 'pdf';
  const zoom = isPdf ? (activeZoom.value ?? 100) / 100 : 1;
  const top = selectionPosition.value.top * zoom;
  const left = selectionPosition.value.left * zoom;
  const right = selectionPosition.value.right! * zoom;
  const bottom = selectionPosition.value.bottom! * zoom;
  const style = {
    zIndex: 500,
    borderRadius: '4px',
    top: top + 'px',
    left: left + 'px',
    height: Math.abs(top - bottom) + 'px',
    width: Math.abs(left - right) + 'px',
  };
  return style;
});

const handleSelectionChange = (selection: ShellSelection) => {
  if (isViewingMode() && !allowSelectionInViewMode()) {
    resetSelection();
    return;
  }
  if (!selection.selectionBounds || !isCommentsEnabled.value) return;

  resetSelection();

  const isMobileView = window.matchMedia('(max-width: 768px)').matches;

  updateSelection({
    startX: selection.selectionBounds.left,
    startY: selection.selectionBounds.top,
    x: selection.selectionBounds.right,
    y: selection.selectionBounds.bottom,
    source: selection.source,
  });

  if (!selectionPosition.value) return;
  const selectionIsWideEnough = Math.abs(selectionPosition.value.left - selectionPosition.value.right!) > 5;
  const selectionIsTallEnough = Math.abs(selectionPosition.value.top - selectionPosition.value.bottom!) > 5;
  if (!selectionIsWideEnough || !selectionIsTallEnough) {
    if (selectionLayer.value?.style) selectionLayer.value.style.pointerEvents = 'none';
    resetSelection();
    return;
  }

  activeSelection.value = selection as Record<string, unknown>;

  const isPdf = selection.source === 'pdf' || (selection.source as { value?: unknown } | null)?.value === 'pdf';
  const zoom = isPdf ? (activeZoom.value ?? 100) / 100 : 1;
  const top = selection.selectionBounds!.top * zoom;
  toolsMenuPosition.top = top + 'px';
  toolsMenuPosition.right = isMobileView ? '0' : '-25px';
};

const resetSelection = () => {
  selectionPosition.value = null;
  toolsMenuPosition.top = null;
};

const updateSelection = ({
  startX,
  startY,
  x,
  y,
  source,
  page,
}: {
  startX?: number;
  startY?: number;
  x?: number;
  y?: number;
  source?: unknown;
  page?: number | null;
}) => {
  const hasStartCoords = typeof startX === 'number' || typeof startY === 'number';
  const hasEndCoords = typeof x === 'number' || typeof y === 'number';

  if (!hasStartCoords && !hasEndCoords) {
    resetSelection();
    return;
  }

  if (!selectionPosition.value) {
    if (startY == null || startX == null) return;
    selectionPosition.value = {
      top: startY,
      left: startX,
      right: startX,
      bottom: startY,
      startX,
      startY,
      source: source as string | null,
      page: page ?? null,
    };
  }

  if (typeof startX === 'number') selectionPosition.value.startX = startX;
  if (typeof startY === 'number') selectionPosition.value.startY = startY;

  if (typeof y === 'number') {
    const selectionTop = selectionPosition.value.startY!;
    if (y < selectionTop) {
      selectionPosition.value.top = y;
    } else {
      selectionPosition.value.bottom = y;
    }
  }

  if (typeof x === 'number') {
    const selectionLeft = selectionPosition.value.startX!;
    if (x < selectionLeft) {
      selectionPosition.value.left = x;
    } else {
      selectionPosition.value.right = x;
    }
  }
};

const getPdfPageNumberFromEvent = (event: MouseEvent | null | undefined) => {
  const x = event?.clientX;
  const y = event?.clientY;
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  const elements = document.elementsFromPoint(x, y);
  const pageEl = (elements as HTMLElement[]).find((el) => el?.dataset?.pdfPage != null);
  if (pageEl) {
    const pageNumber = Number(pageEl.dataset?.pageNumber);
    return Number.isFinite(pageNumber) ? pageNumber : null;
  }
  return null;
};

const handleSelectionStart = (e: MouseEvent) => {
  resetSelection();
  selectionLayer.value!.style.pointerEvents = 'auto';

  nextTick(() => {
    const layer = selectionLayer.value;
    if (!layer) return;
    isDragging.value = true;
    layer.style.pointerEvents = 'none';
    const pageNumber = getPdfPageNumberFromEvent(e);
    layer.style.pointerEvents = 'auto';
    if (!pageNumber) {
      isDragging.value = false;
      layer.style.pointerEvents = 'none';
      return;
    }
    const layerBounds = layer.getBoundingClientRect();
    const zoom = activeZoom.value / 100;
    const x = (e.clientX - layerBounds.left) / zoom;
    const y = (e.clientY - layerBounds.top) / zoom;
    updateSelection({ startX: x, startY: y, page: pageNumber, source: 'pdf' });
    layer.addEventListener('mousemove', handleDragMove);
  });
};

const handleDragMove = (e: MouseEvent) => {
  if (!isDragging.value) return;
  const layerBounds = selectionLayer.value!.getBoundingClientRect();
  const zoom = activeZoom.value / 100;
  const x = (e.clientX - layerBounds.left) / zoom;
  const y = (e.clientY - layerBounds.top) / zoom;
  updateSelection({ x, y });
};

const handleDragEnd = (e: MouseEvent) => {
  if (!isDragging.value) return;
  selectionLayer.value!.removeEventListener('mousemove', handleDragMove);

  if (!selectionPosition.value) return;
  const pageNumber = selectionPosition.value.page ?? getPdfPageNumberFromEvent(e);
  const selection = useSelection({
    selectionBounds: {
      top: selectionPosition.value.top,
      left: selectionPosition.value.left,
      right: selectionPosition.value.right,
      bottom: selectionPosition.value.bottom,
    },
    page: pageNumber ?? 1,
    documentId: documents.value[0].id,
    source: 'pdf',
  });

  handleSelectionChange(selection);
  selectionLayer.value!.style.pointerEvents = 'none';
};

const shouldShowSelection = computed(() => {
  if (!proxy.$superdoc.uiConfig.comments.enabled) return false;
  const config: ShellCommentsConfig | false | null | undefined = proxy.$superdoc.config.modules?.comments;
  if (!config || (config as unknown) === false) return false;
  return !config.readOnly;
});

const v2RulerReady = ref(false);
const v2RulerActiveDocumentId = ref<string | null>(null);

const unwrapDocField = (value: unknown) => {
  if (value && typeof value === 'object' && 'value' in value) return value.value;
  return value;
};

const shouldShowV2Ruler = (doc: ShellDocument) => {
  if (!isV2Mode.value) return false;
  if (!doc || doc.type !== DOCX) return false;
  if (proxy.$superdoc.config.viewOptions?.layout === 'web') return false;
  if (proxy.$superdoc.uiConfig.ruler.suppressed) return false;
  const rulersOn = Boolean(unwrapDocField(doc.rulers));
  if (!rulersOn) return false;
  if (!v2RulerReady.value) return false;
  const editor = proxy.$superdoc?.activeEditor;
  if (!editor || editor.editorVersion !== 2) return false;
  const docId = unwrapDocField(doc.id);
  const activeDocumentId = v2RulerActiveDocumentId.value;
  if (docId && activeDocumentId && docId !== activeDocumentId) return false;
  return Boolean(editor.pageMetrics && editor.pageLayout);
};

const v2RulerHostStyle = ref<{ paddingLeft?: string; paddingRight?: string }>({});
const v2ViewedRulerPage = shallowRef<unknown>(null);
let v2ViewedRulerFrame = 0;
let v2RulerEditorObserver: ResizeObserver | null = null;
let v2RulerContainerObserver: ResizeObserver | null = null;
let v2RulerObservedLayers: HTMLElement | null = null;
let v2RulerObservedContainer: HTMLElement | null = null;
let v2RulerActivePageIndex = 0;
let v2RulerContextPageLayout: V2RulerPageLayout | null = null;
let unsubscribeV2RulerContext: (() => void) | null = null;

const resolvedRulerContainer = computed(() => proxy.$superdoc?.uiConfig?.ruler?.container ?? null);

const resolveV2RulerContainer = (): HTMLElement | null => {
  const container = resolvedRulerContainer.value;
  if (!container) return null;
  if (typeof container === 'string') {
    const doc = typeof document !== 'undefined' ? document : globalThis.document;
    return doc?.querySelector<HTMLElement>(container) ?? null;
  }
  return typeof HTMLElement !== 'undefined' && container instanceof HTMLElement ? container : null;
};

const getActiveV2DocumentId = (): string | null =>
  (proxy.$superdoc?.activeEditor as V2ActiveEditorView | null | undefined)?.documentId ??
  proxy.$superdoc?.activeEditor?.options?.documentId ??
  null;

const resolveV2RulerAlignmentContainer = () => {
  if (resolvedRulerContainer.value) return resolveV2RulerContainer();
  const activeDocumentId = getActiveV2DocumentId();
  if (activeDocumentId == null) return null;
  return subDocumentRoots.get(activeDocumentId) ?? subDocumentRoots.get(String(activeDocumentId)) ?? null;
};

const getV2ActiveStage = () => {
  const activeDocumentId = getActiveV2DocumentId();
  const stage =
    activeDocumentId == null ? latestV2MountStage : (v2MountStagesByDocumentId.get(String(activeDocumentId)) ?? null);
  return stage?.isConnected ? stage : null;
};

const getV2ActivePageRect = () => {
  const stage = getV2ActiveStage();
  if (!stage) return null;
  const workerRoots = stage.querySelectorAll('[data-sd-worker-dom-root]');
  if (workerRoots.length) {
    if (workerRoots.length !== 1) return null;
    const page = workerRoots[0].querySelector(
      `.superdoc-page[data-worker-page-id][data-page-index="${v2RulerActivePageIndex}"]`,
    );
    return page?.getBoundingClientRect() ?? null;
  }
  const wrapper =
    (Array.from(stage.children) as HTMLElement[]).find((element) => element.dataset?.v2PaintWrapper === 'true') ??
    stage;
  const pages = (Array.from(wrapper.children) as HTMLElement[]).filter((element) =>
    element.classList?.contains('superdoc-page'),
  );
  const activePage = pages.find((element) => Number(element.dataset?.pageIndex) === v2RulerActivePageIndex) ?? pages[0];
  return (activePage ?? wrapper).getBoundingClientRect();
};

const getV2VisiblePageRect = () => {
  const stage = getV2ActiveStage();
  if (!stage) return null;
  const workerRoots = stage.querySelectorAll<HTMLElement>('[data-sd-worker-dom-root]');
  if (workerRoots.length !== 1) return null;
  const root = workerRoots[0];
  let top = 0;
  let bottom = window.innerHeight;
  for (let ancestor = root.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
    if (!/^(auto|scroll|hidden|clip)$/.test(getComputedStyle(ancestor).overflowY) || !ancestor.clientHeight) continue;
    const rect = ancestor.getBoundingClientRect();
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
  }
  const pages = Array.from(
    root.querySelectorAll<HTMLElement>('.superdoc-page[data-worker-page-id][data-page-index]'),
  ).filter((page) => page.closest('[data-sd-worker-dom-root]') === root);
  let nearest: DOMRect | null = null;
  let nearestDistance = Infinity;
  for (const page of pages) {
    const rect = page.getBoundingClientRect();
    const distance = rect.bottom < top ? top - rect.bottom : rect.top > bottom ? rect.top - bottom : 0;
    if (distance < nearestDistance) {
      nearest = rect;
      nearestDistance = distance;
    }
  }
  return nearest;
};

const scheduleV2ViewedRulerPage = () => {
  if (v2ViewedRulerFrame || !v2RulerContextPageLayout || typeof window === 'undefined') return;
  v2ViewedRulerFrame = window.requestAnimationFrame(() => {
    v2ViewedRulerFrame = 0;
    v2ViewedRulerPage.value = v2RulerContextPageLayout?.getViewedRulerPage?.() ?? null;
  });
};

const syncV2RulerOffset = () => {
  if (!isV2Mode.value) {
    if (Object.keys(v2RulerHostStyle.value).length) v2RulerHostStyle.value = {};
    return;
  }
  scheduleV2ViewedRulerPage();
  const alignmentContainer = resolveV2RulerAlignmentContainer();
  if (!alignmentContainer) {
    if (Object.keys(v2RulerHostStyle.value).length) v2RulerHostStyle.value = {};
    return;
  }
  const activePageRect = getV2ActivePageRect();
  const pageRect = activePageRect ?? getV2VisiblePageRect();
  if (!pageRect) {
    if (Object.keys(v2RulerHostStyle.value).length) v2RulerHostStyle.value = {};
    return;
  }
  const containerRect = alignmentContainer.getBoundingClientRect();
  const context = v2RulerContextPageLayout?.getActiveRulerContext?.();
  const rulerWidth = activePageRect
    ? pageRect.width
    : (context?.base?.widthPx ?? pageRect.width) * (context?.zoom?.scale ?? 1);
  const rulerLeft = pageRect.left + (pageRect.width - rulerWidth) / 2;
  const paddingLeft = Math.max(0, rulerLeft - containerRect.left);
  const paddingRight = Math.max(0, containerRect.right - rulerLeft - rulerWidth);
  const left = `${paddingLeft}px`;
  const right = `${paddingRight}px`;
  if (v2RulerHostStyle.value.paddingLeft !== left || v2RulerHostStyle.value.paddingRight !== right) {
    v2RulerHostStyle.value = { paddingLeft: left, paddingRight: right };
  }
};

const cleanupV2RulerContextSubscription = () => {
  const unsubscribe = unsubscribeV2RulerContext;
  unsubscribeV2RulerContext = null;
  v2RulerContextPageLayout = null;
  v2RulerActivePageIndex = 0;
  if (v2ViewedRulerFrame) window.cancelAnimationFrame(v2ViewedRulerFrame);
  v2ViewedRulerFrame = 0;
  v2ViewedRulerPage.value = null;
  try {
    unsubscribe?.();
  } catch {}
};

const setupV2RulerContextSubscription = (pageLayout: V2RulerPageLayout | null | undefined) => {
  cleanupV2RulerContextSubscription();
  if (!pageLayout) return;
  v2RulerContextPageLayout = pageLayout;
  try {
    v2RulerActivePageIndex = pageLayout.getActiveRulerContext?.()?.pageIndex ?? 0;
    unsubscribeV2RulerContext =
      pageLayout.subscribeActiveRulerContext?.((context: { pageIndex?: number } | null | undefined) => {
        if (v2RulerContextPageLayout !== pageLayout) return;
        scheduleV2ViewedRulerPage();
        const pageIndex = context?.pageIndex ?? 0;
        if (pageIndex === v2RulerActivePageIndex) return;
        v2RulerActivePageIndex = pageIndex;
        nextTick(() => syncV2RulerOffset());
      }) ?? null;
  } catch {
    cleanupV2RulerContextSubscription();
  }
};

const syncV2RulerActiveEditor = () => {
  const editor = proxy.$superdoc?.activeEditor as V2ActiveEditorView | null | undefined;
  const activeDocumentId = editor?.documentId ?? editor?.options?.documentId ?? null;
  v2RulerActiveDocumentId.value = activeDocumentId;

  if (editor?.editorVersion !== 2 || !editor.pageMetrics || !editor.pageLayout) {
    cleanupV2RulerObservers();
    cleanupV2RulerContextSubscription();
    v2RulerHostStyle.value = {};
    v2RulerReady.value = false;
    return;
  }

  if (v2RulerContextPageLayout !== editor.pageLayout) {
    setupV2RulerContextSubscription(editor.pageLayout);
  }
  v2RulerReady.value = true;
  nextTick(() => {
    syncV2RulerOffset();
    setupV2RulerObservers();
  });
};

const cleanupV2RulerObservers = () => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('scroll', syncV2RulerOffset, true);
    window.removeEventListener('resize', scheduleV2ViewedRulerPage);
    window.visualViewport?.removeEventListener('scroll', scheduleV2ViewedRulerPage);
    window.visualViewport?.removeEventListener('resize', scheduleV2ViewedRulerPage);
  }
  try {
    v2RulerEditorObserver?.disconnect();
  } catch {}
  v2RulerEditorObserver = null;
  try {
    v2RulerContainerObserver?.disconnect();
  } catch {}
  v2RulerContainerObserver = null;
  v2RulerObservedLayers = null;
  v2RulerObservedContainer = null;
};

const setupV2RulerObservers = () => {
  const layersEl = layers.value;
  const alignmentContainer = resolveV2RulerAlignmentContainer();
  if (layersEl === v2RulerObservedLayers && alignmentContainer === v2RulerObservedContainer) return;
  cleanupV2RulerObservers();
  v2RulerObservedLayers = layersEl;
  v2RulerObservedContainer = alignmentContainer;
  if (typeof window !== 'undefined') {
    window.addEventListener('scroll', syncV2RulerOffset, true);
    window.addEventListener('resize', scheduleV2ViewedRulerPage);
    window.visualViewport?.addEventListener('scroll', scheduleV2ViewedRulerPage);
    window.visualViewport?.addEventListener('resize', scheduleV2ViewedRulerPage);
  }
  if (typeof ResizeObserver === 'undefined') return;
  if (layersEl) {
    v2RulerEditorObserver = new ResizeObserver(() => syncV2RulerOffset());
    v2RulerEditorObserver.observe(layersEl);
  }
  if (alignmentContainer) {
    v2RulerContainerObserver = new ResizeObserver(() => syncV2RulerOffset());
    v2RulerContainerObserver.observe(alignmentContainer);
  }
};

const handleV2PageMarginsChange = (
  doc: ShellDocument | null | undefined,
  event: V2PageMarginsChangeEvent | null | undefined,
) => {
  if (!doc || !event) return;
  doc.documentMarginsLastChange = event.pageMargins ?? null;
  proxy.$superdoc.emit('page-margins-change', {
    documentId: doc.id!,
    editorVersion: 2,
    sectionId: event.sectionId,
    sectionIndex: event.sectionIndex,
    side: event.side,
    value: event.value,
    pageMargins: event.pageMargins,
  });
};

const handlePdfClick = (e: MouseEvent) => {
  if (!isCommentsEnabled.value) return;
  resetSelection();
  isDragging.value = true;
  handleSelectionStart(e);
};

const handlePdfSelectionRaw = ({
  selectionBounds,
  documentId,
  page,
}: {
  selectionBounds?: ShellSelection['selectionBounds'];
  documentId?: string;
  page?: number;
}) => {
  if (!selectionBounds || !documentId) return;
  const selection = useSelection({
    selectionBounds,
    documentId,
    page,
    source: 'pdf',
  });
  handleSelectionChange(selection);
};

const applyFallbackZoomStyles = (zoomFactor: number) => {
  const subDocs = layers.value?.querySelectorAll<HTMLElement>('.superdoc__sub-document');
  subDocs?.forEach((el) => {
    if (el.querySelector('.sd-pdf-viewer')) return;
    if (zoomFactor === 1) {
      el.style.transformOrigin = '';
      el.style.transform = '';
      el.style.width = '';
    } else {
      el.style.transformOrigin = 'top left';
      el.style.transform = `scale(${zoomFactor})`;
      el.style.width = `${100 / zoomFactor}%`;
    }
  });
};

let initialFallbackZoomApplied = false;
const ensureInitialFallbackZoom = () => {
  if (initialFallbackZoomApplied) return;
  if (proxy.$superdoc.config.useLayoutEngine !== false) return;
  const zoomFactor = (activeZoom.value ?? 100) / 100;
  if (zoomFactor === 1) return;
  initialFallbackZoomApplied = true;
  nextTick(() => applyFallbackZoomStyles(zoomFactor));
};

watch(
  () => activeZoom.value,
  (zoom) => {
    const zoomFactor = (zoom ?? 100) / 100;
    const zoomPercent = zoom ?? 100;

    const v2PageMetrics = proxy.$superdoc?.activeEditor?.pageMetrics ?? null;
    const v2FacadeActive = isV2Mode.value && proxy.$superdoc?.activeEditor?.editorVersion === 2;

    if (v2FacadeActive && v2PageMetrics?.setZoom) {
      try {
        v2PageMetrics.setZoom(zoomPercent);
      } catch (err) {
        console.warn('[SuperDoc][v2] setZoom failed', err);
      }
    } else {
      initialFallbackZoomApplied = true;
      applyFallbackZoomStyles(zoomFactor);
    }

    const pdfViewer = getPDFViewer();
    pdfViewer?.updateScale(zoomFactor);

    nextTick(() => {
      updateWhiteboardPageSizes();
      updateWhiteboardPageOffsets();
    });
  },
);

watch(floatingComments, () => {
  if (!hasInitializedLocations.value) {
    hasInitializedLocations.value = true;
  }
});

const {
  whiteboardModuleConfig,
  whiteboard,
  whiteboardPages,
  whiteboardPageSizes,
  whiteboardPageOffsets,
  whiteboardEnabled,
  whiteboardOpacity,
  handleWhiteboardPageReady,
  updateWhiteboardPageSizes,
  updateWhiteboardPageOffsets,
} = useWhiteboard({
  proxy,
  layers,
  documents,
  modules,
});

const getPDFViewer = () => {
  return Array.isArray(pdfViewerRef.value) ? pdfViewerRef.value[0] : pdfViewerRef.value;
};

const shouldRenderPdfWhiteboard = computed(() => hasPdfDocument.value && Boolean(whiteboardModuleConfig.value));
const whiteboardInteractive = computed(() => whiteboardEnabled.value);
</script>

<template>
  <div
    ref="superdocRoot"
    class="superdoc"
    :data-superdoc-ui-owner="getSuperDocUiOwnerId(proxy.$superdoc)"
    :class="{
      'superdoc--with-sidebar': showCommentsSidebar,
      'superdoc--web-layout': proxy.$superdoc.config.viewOptions?.layout === 'web',
      'superdoc--contained': proxy.$superdoc.config.contained,
      'high-contrast': isHighContrastMode,
    }"
    :style="superdocStyleVars"
    @keydown="handleContainerKeydown"
    @superdoc:v2-viewing-select-all="handleV2ViewingSelectAll"
  >
    <div class="superdoc__layers layers" ref="layers" role="group">
      <div v-if="showToolsFloatingMenu" class="superdoc__tools tools" :style="toolsMenuPosition as StyleValue">
        <div class="tools-item" data-id="is-tool" @mousedown.stop.prevent="handleToolClick('comments')">
          <div class="superdoc__tools-icon" v-html="superdocIcons.comment"></div>
        </div>
      </div>

      <div class="superdoc__document document">
        <div
          v-if="isCommentsEnabled"
          class="superdoc__selection-layer selection-layer"
          @mousedown="handleSelectionStart"
          @mouseup="handleDragEnd"
          ref="selectionLayer"
        >
          <div
            :style="getSelectionPosition as StyleValue"
            class="superdoc__temp-selection temp-selection sd-highlight sd-initial-highlight"
            v-if="selectionPosition && shouldShowSelection"
          ></div>
        </div>

        <div
          class="superdoc__sub-document sub-document"
          v-for="doc in documents"
          :key="`${doc.id}:${(doc as ShellDocument).editorMountNonce}`"
          :ref="(el) => setSubDocumentRoot(doc, el as HTMLElement | null)"
        >
          <PdfViewer
            v-if="doc.type === PDF"
            :file="doc.data!"
            :file-id="doc.id"
            :initial-scale="(activeZoom ?? 100) / 100"
            :config="pdfConfig"
            @selection-raw="handlePdfSelectionRaw"
            @bypass-selection="handlePdfClick"
            @page-rendered="handleWhiteboardPageReady"
            @document-ready="({ documentId, viewerContainer }) => handleDocumentReady(documentId, viewerContainer)"
            ref="pdfViewerRef"
          />

          <template v-if="doc.type === DOCX && V2Ruler && shouldShowV2Ruler(doc)">
            <Teleport v-if="resolvedRulerContainer" :to="resolvedRulerContainer">
              <div class="v2-ruler-host" :style="v2RulerHostStyle">
                <V2Ruler
                  :page-layout="(proxy.$superdoc.activeEditor as V2ActiveEditorView).pageLayout"
                  :measurement-unit="measurementUnit"
                  :viewed-page="v2ViewedRulerPage"
                  :i18n="v2RulerI18n"
                  @page-margins-change="(event: V2PageMarginsChangeEvent) => handleV2PageMarginsChange(doc, event)"
                />
              </div>
            </Teleport>
            <div v-else class="v2-ruler-host" :style="v2RulerHostStyle">
              <V2Ruler
                :page-layout="(proxy.$superdoc.activeEditor as V2ActiveEditorView).pageLayout"
                :measurement-unit="measurementUnit"
                :viewed-page="v2ViewedRulerPage"
                :i18n="v2RulerI18n"
                @page-margins-change="(event: V2PageMarginsChangeEvent) => handleV2PageMarginsChange(doc, event)"
              />
            </div>
          </template>

          <V2DocumentEditor
            v-if="doc.type === DOCX"
            :file-source="doc.data"
            :document-id="doc.id"
            :options="editorOptions(doc)"
            :measurement-unit="measurementUnit"
            @v2-editor-ready="onV2EditorReady"
            @v2-editor-failed="onV2EditorFailed"
            @v2-render="onV2Render"
            @v2-render-cleared="onV2RenderCleared"
            @v2-selection-changed="onV2SelectionChanged($event, doc.id)"
            @v2-host-event="(event: V2HostEvent) => onV2HostEvent(doc, event)"
            @v2-link-click="onV2LinkClick"
            @v2-comment-created="onV2CommentCreated"
            @v2-document-mode-change="onV2DocumentModeChange"
            @v2-page-metrics="onV2PageMetrics"
            @v2-render-readiness="(payload: V2DiagnosticsPayload) => onV2RenderReadiness(doc, payload)"
            @v2-open-diagnostics="(payload: V2DiagnosticsPayload) => onV2OpenDiagnostics(doc, payload)"
          />
        </div>

        <WhiteboardLayer
          v-if="shouldRenderPdfWhiteboard && whiteboard"
          class="superdoc__whiteboard-layer"
          :whiteboard="whiteboard"
          :pages="whiteboardPages"
          :page-sizes="whiteboardPageSizes"
          :page-offsets="whiteboardPageOffsets"
          :enabled="whiteboardEnabled"
          :interactive="whiteboardInteractive"
          :opacity="whiteboardOpacity"
        />

        <PdfCommentsLayer v-if="shouldRenderPdfCommentAnchors" @anchor-activate="handleHighlightClick" />
      </div>
    </div>

    <div
      ref="rightSidebarRef"
      class="superdoc__right-sidebar right-sidebar"
      v-if="showCommentsSidebar"
      role="complementary"
      :aria-label="i18n.t('comments.sidebar')"
    >
      <div class="floating-comments">
        <FloatingComments
          v-if="hasInitializedLocations"
          v-for="doc in documentsWithConverations"
          :parent="layers!"
          :current-document="doc"
          :is-web-layout="proxy.$superdoc.config.viewOptions?.layout === 'web'"
          :get-document-paint-origin="() => readDocumentPaintOrigin(doc.id)"
        />
      </div>
    </div>

    <div
      ref="compactCommentPopover"
      v-if="activeCompactComment"
      class="superdoc__compact-comment-popover"
      :style="compactCommentPopoverStyle"
    >
      <CommentDialog :comment="activeCompactComment as CommentModel" :parent="layers!" />
    </div>

    <SurfaceHost :geometry-target="layers!" />
  </div>
</template>

<style scoped>
.superdoc {
  display: flex;
  justify-content: safe center;
  position: relative;
}

.right-sidebar {
  min-width: 320px;
  height: 100%;
}

.floating-comments {
  min-width: 300px;
  width: 300px;
  height: 100%;
  overflow: visible;
}

.superdoc__layers {
  height: 100%;
  position: relative;
  box-sizing: border-box;
}

.superdoc__document {
  width: 100%;
  position: relative;
}

.superdoc__sub-document {
  width: 100%;
  position: relative;
}

.superdoc__selection-layer {
  position: absolute;
  min-width: 100%;
  min-height: 100%;
  z-index: 10;
  pointer-events: none;
}

/* SD-3497: PDF whiteboard overlay sits above the rendered PDF canvas but below
   the PDF comment anchors (z-index 6 in PdfCommentsLayer) so anchors stay
   clickable, and below the selection layer (z-index 10). */
.superdoc__whiteboard-layer {
  z-index: 4;
}

.superdoc__temp-selection {
  position: absolute;
}

.superdoc__right-sidebar {
  width: 320px;
  min-width: 320px;
  padding: 0 10px;
  min-height: 100%;
  position: relative;
  z-index: 2;
}

.superdoc__layers:focus-visible::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 11;
  pointer-events: none;
}

.superdoc__layers:focus-visible::after,
.superdoc__right-sidebar:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: -2px;
}

.superdoc__compact-comment-popover {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 11;
  width: min(320px, calc(100% - 24px));
}

/* Tools styles */
.tools {
  position: absolute;
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: var(--sd-ui-tools-gap, 6px);
}

.tools-item {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--sd-ui-tools-item-size, 50px);
  height: var(--sd-ui-tools-item-size, 50px);
  background-color: var(--sd-ui-tools-item-bg, rgba(219, 219, 219, 0.6));
  border-radius: var(--sd-ui-tools-item-radius, 12px);
  cursor: pointer;
  position: relative;
}

.tools-item i {
  cursor: pointer;
}

.superdoc__tools-icon {
  width: var(--sd-ui-tools-icon-size, 20px);
  height: var(--sd-ui-tools-icon-size, 20px);
  flex-shrink: 0;
}

/* Tools styles - end */

/* .docx {
  border: 1px solid #dfdfdf;
  pointer-events: auto;
} */

/* 834px is iPad screen size in portrait orientation */
@media (max-width: 834px) {
  .superdoc .superdoc__layers {
    margin: 0;
    border: 0 !important;
    box-shadow: none;
  }

  .superdoc__sub-document {
    max-width: 100%;
  }

  .superdoc__right-sidebar {
    padding: 10px;
    position: relative;
  }
}

/* AI Writer styles */
.ai-writer-container {
  position: fixed;
  z-index: 1000;
  background: white;
  border-radius: 8px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.15);
}

/* Remove the AI Sidebar styles */
/* .ai-sidebar-container {
  position: absolute;
  right: 20px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 50;
} */

.ai-tool > svg {
  fill: transparent;
}

.ai-tool::before {
  content: '';
  position: absolute;
  width: 20px;
  height: 20px;

  z-index: 1;
  background: linear-gradient(
    270deg,
    rgba(218, 215, 118, 0.5) -20%,
    rgba(191, 100, 100, 1) 30%,
    rgba(77, 82, 217, 1) 60%,
    rgb(255, 219, 102) 150%
  );
  -webkit-mask: url("data:image/svg+xml;charset=utf-8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'><path d='M224 96l16-32 32-16-32-16-16-32-16 32-32 16 32 16 16 32zM80 160l26.7-53.3L160 80l-53.3-26.7L80 0 53.3 53.3 0 80l53.3 26.7L80 160zm352 128l-26.7 53.3L352 368l53.3 26.7L432 448l26.7-53.3L512 368l-53.3-26.7L432 288zm70.6-193.8L417.8 9.4C411.5 3.1 403.3 0 395.2 0c-8.2 0-16.4 3.1-22.6 9.4L9.4 372.5c-12.5 12.5-12.5 32.8 0 45.3l84.9 84.9c6.3 6.3 14.4 9.4 22.6 9.4 8.2 0 16.4-3.1 22.6-9.4l363.1-363.2c12.5-12.5 12.5-32.8 0-45.2zM359.5 203.5l-50.9-50.9 86.6-86.6 50.9 50.9-86.6 86.6z'/></svg>")
    center / contain no-repeat;
  mask: url("data:image/svg+xml;charset=utf-8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'><path d='M224 96l16-32 32-16-32-16-16-32-16 32-32 16 32 16 16 32zM80 160l26.7-53.3L160 80l-53.3-26.7L80 0 53.3 53.3 0 80l53.3 26.7L80 160zm352 128l-26.7 53.3L352 368l53.3 26.7L432 448l26.7-53.3L512 368l-53.3-26.7L432 288zm70.6-193.8L417.8 9.4C411.5 3.1 403.3 0 395.2 0c-8.2 0-16.4 3.1-22.6 9.4L9.4 372.5c-12.5 12.5-12.5 32.8 0 45.3l84.9 84.9c6.3 6.3 14.4 9.4 22.6 9.4 8.2 0 16.4-3.1 22.6-9.4l363.1-363.2c12.5-12.5 12.5-32.8 0-45.2zM359.5 203.5l-50.9-50.9 86.6-86.6 50.9 50.9-86.6 86.6z'/></svg>")
    center / contain no-repeat;
  filter: brightness(1.2);
  transition: filter 0.2s ease;
}

.ai-tool:hover::before {
  filter: brightness(1.3);
}

/* Tools styles - end */
</style>
