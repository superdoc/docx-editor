<script setup lang="ts">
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
  SuperDocCommentsUpdatePayload,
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
import WhiteboardLayer from './components/Whiteboard/WhiteboardLayer.vue';
import useSelection from './helpers/use-selection';

import { useSuperdocStore } from './stores/superdoc-store';
import { useCommentsStore } from './stores/comments-store';

import { DOCX, PDF } from '@superdoc/common';
import { composeAuthorColorResolver } from '@superdoc/contracts';
import useComment, { type CommentModel, type UseCommentParams } from './components/CommentsLayer/use-comment';
import { collectRemovedCommentIds } from './components/CommentsLayer/collect-removed-comment-ids.js';
import { useHighContrastMode } from './composables/use-high-contrast-mode';
import { useSuperDocInstance } from './composables/use-superdoc-instance';
import { useCommentSmallScreen } from './composables/use-comment-small-screen.js';
import { useCommentSidebar } from './composables/use-comment-sidebar.js';
import { useCompactCommentPopover } from './composables/use-compact-comment-popover.js';
import { getVisibleThreadAnchorClientY } from './helpers/comment-focus.js';
import { isPlainObject, isThenable } from './helpers/object-guards.js';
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
import { claimFindShortcut, releaseFindShortcut, shouldHandleFindShortcut } from './composables/find-shortcut-owner.js';
import { useViewportFit } from './composables/use-viewport-fit.js';
import { useLinkPopover } from './composables/use-link-popover.js';
import { createV2EditorRuntimeAdapter } from './core/editor-runtime/v2/v2-editor-runtime-adapter.js';
import { createV2SessionShortcutRoutes } from './core/editor-runtime/v2/v2-session-shortcut-routes.js';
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
  'commentsList' | 'pendingComment' | 'activeComment' | 'editorCommentPositions'
> & {
  commentsByDocument?: unknown;
  commentsList: Ref<ShellCommentRecord[]>;
  pendingComment: Ref<ShellCommentRecord | null>;
  activeComment: Ref<string | null>;
  editorCommentPositions: Ref<Record<string, unknown>>;
};
type ShellCommentsStoreActions = Omit<
  RawCommentsStore,
  | 'showAddComment'
  | 'handleEditorLocationsUpdate'
  | 'handleTrackedChangeUpdate'
  | 'addHydratedComment'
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
  handleTrackedChangeUpdate: (input: { superdoc: object; params: object }) => void;
  addHydratedComment: (input: { superdoc: object; comment: unknown; skipEditorUpdate?: boolean }) => void;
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
  documentApi?: V2DocumentApi | null;
  documentMutationReadiness?: { whenPainted?: (receipt: unknown) => unknown } | null;
  documentApiUnavailableReason?: string | null;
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
};
type V2EditorFailedPayload = {
  documentId?: string | null;
  reason?: unknown;
  detail?: unknown;
  workerFailure?: SuperDocWorkerFailureDetail | null;
  bootErrorName?: unknown;
  diagnostics?: unknown;
  generation?: unknown;
};
type V2DiagnosticRecord = Parameters<typeof translateUnzipDiagnostic>[0];
type V2Diagnostic = NonNullable<ReturnType<typeof translateUnzipDiagnostic>>;
type V2DiagnosticsPayload = {
  documentId?: unknown;
  diagnostics?: unknown;
  generation?: unknown;
  snapshot?: { diagnostics?: unknown } | null;
};
type ReplayCommentPayload = Record<string, unknown> & {
  isDone?: unknown;
  resolvedTime?: unknown;
  resolvedById?: unknown;
  resolvedByEmail?: unknown;
  resolvedByName?: unknown;
  creatorId?: unknown;
  creatorEmail?: unknown;
  creatorName?: unknown;
  createdTime?: unknown;
  commentText?: unknown;
  text?: unknown;
  docxCommentJSON?: unknown;
  elements?: unknown;
  documentId?: unknown;
  fileId?: unknown;
  commentId?: unknown;
  importedId?: unknown;
};
type EditorCommentsUpdateParams = {
  activeCommentId?: string | null;
  type?: string;
  comment?: ReplayCommentPayload | null;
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

const PdfViewer = defineAsyncComponent(() => import('./components/PdfViewer/PdfViewer.vue'));
const FloatingComments = shallowRef<typeof import('./components/CommentsLayer/FloatingComments.vue').default | null>(
  null,
);
let floatingCommentsLoad: Promise<void> | null = null;
const floatingCommentsLoadFailed = ref(false);
const getDocumentLoadPassword = (doc: ShellDocument) => doc.password ?? proxy.$superdoc.config.password;
// Preserve the distinction between no collaboration request and a malformed
// request. Invalid input is a terminal preflight failure; it must never be
// silently reinterpreted as a local editor boot.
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

// Stores
const superdocStore = useSuperdocStore();
const commentsStore = useCommentsStore() as ShellCommentsStoreActions;
const emit = defineEmits(['selection-update']);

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

// Password prompt coordinator — uses surfaces to show a dialog for encrypted DOCX files.
const surfaceManager = inject<SurfaceManager | null>('surfaceManager', null);
const passwordPrompt = usePasswordPrompt({
  getSurfaceManager: () => surfaceManager,
  getPasswordPromptConfig: () => proxy.$superdoc?.config?.modules?.surfaces?.passwordPrompt,
  onUnhandled: (doc, errorCode, originalException) => {
    // The password prompt initially claimed this error but could not show a dialog
    // (resolver returned { type: 'none' }, config was invalid, or resolver threw).
    // Re-emit the original exception event so the app can handle it.
    proxy.$superdoc?.emit('exception', {
      error: originalException?.error ?? new Error(`Password prompt unhandled: ${errorCode}`),
      editor: originalException?.editor ?? null,
      code: errorCode,
      documentId: doc?.id,
    });
  },
});

/*
NOTE: new PdfViewer does not emit page-loaded. Hrbr fields/annotations
rely on handlePageReady; revisit when wiring fields for PDF.

From the old code:
const containerBounds = container.getBoundingClientRect();
containerBounds.originalWidth = width;
containerBounds.originalHeight = height;
emit('page-loaded', documentId, index, containerBounds);
*/

//prettier-ignore
const {
  getConfig,
  documentsWithConverations,
  commentsList,
  pendingComment,
  activeComment,
  skipSelectionUpdate,
  commentsByDocument,
  isCommentsListVisible,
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
  handleTrackedChangeUpdate,
  addComment,
  addHydratedComment,
  getComment,
  resolveCommentPositionEntry,
  belongsToDocument,
  COMMENT_EVENTS,
  requestInstantSidebarAlignment,
  peekInstantSidebarAlignment,
  clearInstantSidebarAlignment,
} = commentsStore;
const { proxy, superdoc } = useSuperDocInstance();
const commentsLayoutBridge = getCommentsLayoutBridge(superdoc);
(commentsStore as ShellCommentsStoreActions & { proxy?: typeof proxy }).proxy = proxy;
const documentOpenTelemetry = createDocumentOpenTelemetry(superdoc.config);

// Resolve the single v2 integration object. superdoc@2 source-resolves the
// private v2 browser shell locally; customers do not provide a runtime switch.
const resolvedEditorIntegration = createDefaultV2Integration();
// ui-phase2-001: the v2 DOCX editor wrapper comes from the private integration.
const V2DocumentEditor = markRaw(resolvedEditorIntegration.EditorComponent);
// ui-phase4-002: v2 ruler (optional). Falls back to the stub editor component's
// sibling null when the integration does not provide one.
const V2Ruler = resolvedEditorIntegration.RulerComponent ? markRaw(resolvedEditorIntegration.RulerComponent) : null;

const floatingComments = computed(() => {
  const currentFloatingComments = unref(commentsStore.getFloatingComments);
  return Array.isArray(currentFloatingComments) ? currentFloatingComments : [];
});

const { isHighContrastMode } = useHighContrastMode();
const { uiFontFamily } = useUiFontFamily();

// Review visibility reads the comments-store reactive authority
// (`viewingVisibility`), updated by `SuperDoc.ts#syncViewingVisibility` on init
// and on every `setDocumentMode`. Reading the reactive state instead of polling
// `proxy.$superdoc.config` keeps V2 geometry/layout-engine options and
// `shouldRenderCommentsInViewing` from running on stale computed values after a
// mode transition (the document-mode-change split-source-of-truth bug).
const isViewingMode = () => commentsStore.viewingVisibility.documentMode === 'viewing';
const allowSelectionInViewMode = () => !!proxy?.$superdoc?.config?.allowSelectionInViewMode;
const isViewingCommentsVisible = computed(
  () => isViewingMode() && commentsStore.viewingVisibility.commentsVisible === true,
);
const isFindReplaceEnabled = computed(() => {
  // Single source of truth: the profile already folds in `ui.search`,
  // `modules.surfaces.findReplace`, and `ui: false`.
  return proxy?.$superdoc?.uiConfig?.search?.enabled === true;
});
const isViewingTrackChangesVisible = computed(
  () => isViewingMode() && commentsStore.viewingVisibility.trackChangesVisible === true,
);
// One source of truth for "emit review geometry in viewing": the comments-store
// computed derived from the same reactive `viewingVisibility` state. Pinia
// auto-unwraps the store computed to its boolean value on access.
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
  // `modules.comments` is the live object: the runtime writes interaction
  // policy onto it and collaboration keeps reading it, so it stays the base
  // layer and only the profile's presentation options are layered over it.
  // Merging in this direction (rather than copying `ui` options back onto the
  // shared object) keeps policy and collaboration state untouched.
  const presentation = proxy.$superdoc?.uiConfig?.comments?.options;
  return mergeCommentsConfig(config, { ...presentation, layout: proxy.$superdoc.getCommentsLayout().requested });
});

const superdocStyleVars = computed(() => {
  const vars: Record<string, string> = {
    '--sd-ui-font-family': uiFontFamily.value,
  };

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

// Refs
const superdocRoot = ref<HTMLDivElement | null>(null);
const layers = ref<HTMLDivElement | null>(null);
const rightSidebarRef = ref<HTMLDivElement | null>(null);
const pdfViewerRef = ref<ShellPdfViewer | ShellPdfViewer[] | null>(null);
const toolsMenuPosition = reactive<{ top: string | undefined | null; right: string; zIndex: number }>({
  top: null,
  right: '-25px',
  zIndex: 101,
});
const {
  superdocContainerWidth,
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

// V2 branch: DOCX is always routed through the v2 host shell wrapper
// (`V2DocumentEditor`). PDF keeps its viewer-specific path.
const isV2Mode = computed(() => true);

// ui-phase3-001: v2 geometry bridge state. `v2GeometryRender` holds the
// latest payload reported by `V2DocumentEditor` after each render-epoch change;
// `v2GeometryEpoch` is the last epoch we successfully published into the
// comments store so the RAF batcher can drop duplicate ticks. `v2Geometry-
// Available` flips true once we've published at least one geometry
// snapshot — it gates first appearance of `showCommentsSidebar` in v2 mode so
// the sidebar does not appear before painted carriers exist.
// `v2ReviewSidebarUnlocked` latches after that first publish so a transient
// remount on Enter cannot unmount the sidebar via the geometry gate.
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
let inlineCommentSelectionSignal: { snapshot?: V2SelectionSnapshot | null; hasRangeSelection: boolean } | null = null;
let v2TrackedChangeRestampRetainPaints = 0;
let v2TrackedChangeRestampRetentionReason: string | null = null;
const TRACKED_CHANGE_CARRIERS_RESTAMPED_EVENT = 'superdoc:v2-tracked-change-carriers-restamped';

// Create a ref to pass to the composable
const activeEditorRef = computed(() => proxy.$superdoc.activeEditor);

// The SuperDoc-owned UI controller (`superdoc.ui`). The shell is a consumer:
// SuperDoc creates it and destroys it, so nothing here may tear it down.
const getSuperDocUI = () => proxy.$superdoc?.ui ?? null;
const UNAVAILABLE_COMMAND_STATE = Object.freeze({ enabled: false, active: false, supported: false });
/** `CommandExecutionResult` is `boolean | receipt`, so `false` reads as "did not run". */
const UNAVAILABLE_COMMAND_RESULT = false;

// Find/replace controller — uses surfaces to show a floating find/replace popover.
const findReplace = useFindReplace({
  getSurfaceManager: () => surfaceManager,
  getActiveEditor: () => proxy.$superdoc?.activeEditor,
  activeEditorRef,
  // The profile folds `ui.search` over `modules.surfaces.findReplace`. Reading
  // the legacy field directly is what made `ui: { search: true }` draw the
  // toolbar button while `resolveConfig()` still saw `undefined` and refused to
  // open. `enabled` is the switch; `options` carries texts, placement, and the
  // custom renderer, so both have to come from the same resolved profile.
  getFindReplaceConfig: () =>
    proxy.$superdoc?.uiConfig?.search?.enabled ? proxy.$superdoc.uiConfig.search.options : false,
  // V2 find/replace routes through the shared UI controller's search slice,
  // which is backed by the single host search session (`host.search`).
  getSuperDocUI,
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

const handleCommentToolClick = async (): Promise<CommentComposerResult> => {
  if (!isCommentsEnabled.value) return { ok: false, reason: 'comments-disabled' };
  if (getConfig.value?.readOnly) return { ok: false, reason: 'read-only' };
  if (isV2Mode.value) {
    cancelScheduledV2DomSelectionSync();
    if (applyCurrentV2DomSelection()?.ok === false) return { ok: false, reason: 'editing-range-required' };
  }
  const result = await showAddComment(proxy.$superdoc, getPendingCommentTargetClientY());
  if (result?.ok === false) return { ok: false, reason: result.reason };
  if (!isV2Mode.value) return { ok: true };

  const pendingPosition = buildV2PendingPositionEntry();
  if (pendingPosition) publishV2PendingPositionEntry(pendingPosition);
  return { ok: true };
};

const handleToolClick = async (tool: string): Promise<CommentComposerResult> => {
  const toolOptions: Record<string, (selection?: unknown, position?: unknown) => Promise<CommentComposerResult>> = {
    comments: () => handleCommentToolClick(),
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
  open: () => handleToolClick('comments'),
  close: () => {
    if (pendingComment.value) commentsStore.removePendingComment(proxy.$superdoc);
    else commentsStore.cancelPendingCommentRequest();
  },
};
registerCommentComposerBridge(superdoc, commentComposerBridge);

const handleHighlightClick = () => (toolsMenuPosition.top = null);

// Shell-owned per-document state for the v2 runtime adapter.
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

const resolveV2LinkWorkflowOpener = () => {
  const toolbar: ShellToolbar | null | undefined = proxy.$superdoc?.toolbar;
  if (!toolbar || typeof toolbar.getToolbarItemByName !== 'function') return null;
  return () => {
    const linkItem = toolbar.getToolbarItemByName!('link') as ShellToolbarItem | null | undefined;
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
  // Track selection state before the first shortcut, including editors without
  // built-in UI. Creating the controller on that first key misses its selection.
  getSuperDocUI();
  const openLinkWorkflow = resolveV2LinkWorkflowOpener();
  const unbind = bindEditShortcuts({
    commandRoute: {
      // Fail closed, and keep the promise shape: a queued shortcut that
      // settles after teardown still gets an awaitable result rather than
      // `undefined`, which would throw for any caller chaining `.then()`.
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
      // Fail closed: a shortcut must never read as enabled when the shell has
      // outlived its SuperDoc instance.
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

// v2-keyboard-005: install the shell/session/reference shortcut binding. Toolbar
// focus routes to the built-in toolbar chrome; PAGE insertion runs the built-in
// page-number command; field updates retain first-party intent per mutation,
// while NUMPAGES insertion uses the public Document API facade. Header/footer focus and Escape session exit stay
// unprovided (no public host seam), so the binder fails closed for those rather
// than reaching V1 internals. Mutating reference shortcuts honor viewing/read-only
// suppression.
const installV2SessionShortcutBinding = ({
  documentId,
  bindSessionShortcuts,
  documentApi,
  firstPartyCommandMutation,
}: {
  documentId: string | null | undefined;
  bindSessionShortcuts: V2BindSessionShortcuts | null | undefined;
  documentApi: V2SessionDocumentApi;
  [key: string]: unknown;
}) => {
  if (!documentId) return;
  clearV2SessionShortcutBinding(documentId);
  if (typeof bindSessionShortcuts !== 'function') return;
  const routes = createV2SessionShortcutRoutes({
    resolveToolbarElement: () =>
      (proxy.$superdoc?.toolbar as ShellToolbar | null | undefined)?.toolbarContainer ?? null,
    getDocumentApi: () => documentApi ?? null,
    ...(firstPartyCommandMutation
      ? {
          runReferenceMutation: (memberPath, input) =>
            (firstPartyCommandMutation as V2CommandMutation).run(memberPath, [input]),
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
  v2SessionShortcutBindings.set(documentId, { unbind });
};

/**
 * Store the shell-owned wrapper for a document editor. This wrapper is outside
 * painter DOM and is the only element stamped with the runtime marker.
 * @param {Object} doc - the document model
 * @param {HTMLElement|null} el - the wrapper element, or null on unmount
 */
const setSubDocumentRoot = (doc: ShellDocument | null | undefined, el: HTMLElement | null) => {
  if (!doc?.id) return;
  if (el) subDocumentRoots.set(doc.id, el);
  else subDocumentRoots.delete(doc.id);
};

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

// ui-phase2-001: V2 ready / failure handlers. These DO NOT impersonate the v1
// `Editor` / `DocumentRendererRuntime` surface. Instead, the shell publishes a
// small v2 facade on `proxy.$superdoc.activeEditor` so existing read-only
// access patterns (`activeEditor.options.documentId`) keep working while
// v1-only methods (`commands`, `state`, `view`, `chain`, `can`) are absent by
// design. Visible shell chrome that previously called those v1-only methods
// is gated by `isV2Mode` and the editorVersion=2 capability surface.
// One committed paint carries the exact review identities for its mounted
// window. The isolated review worker resolves comments and tracked changes at
// one canonical coordinate; this controller applies both row families in one
// Pinia patch while the existing presentation owner remains in place.
// Rows and geometry stay separate: review work never delays canonical paint.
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

// ui-phase2-001 / plan §Workstream 3: renderable V2 terminal failure state for
// the active document surface, keyed by documentId. The visible failure UI is
// owned by the V2 browser shell overlay; this store lets shell chrome read the
// last typed failure (reason + content-safe detail) without re-deriving it.
const v2EditorFailures = ref<Record<string, V2EditorFailure>>({});

// SuperDoc Diagnostics MVP: dedupe/generation logic lives in
// internal/diagnostics/diagnostic-dedupe.ts (unit-tested there) so it's
// testable without mounting this whole component. `generation` is a
// per-attempt number the v2 shell stamps on `v2-editor-failed` /
// `v2-open-diagnostics` / `v2-render-readiness` payloads (bumped at the
// START of every `boot()` / `replaceFile()` / `collaboration:document-replaced`
// attempt in `V2SuperEditor.vue`) -- it must come from the shell, not be
// inferred here from `onV2EditorReady` timing: that event only fires on
// success, fires AFTER the diagnostics events on the success path, and
// never fires at all for a failed attempt.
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

// Build the narrow public `activeEditor.extensions` facet from the v2 host's
// extension manager. Exposes command execution + diagnostics without leaking
// the raw private manager or its command handles. Returns null when no
// extensions are registered on the active document.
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
        // The runtime command state has no dedicated reason channel; expose the
        // enabled flag and leave `reason` null until one is surfaced.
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
  // A successful open clears any prior terminal failure for this surface.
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
    documentApi,
    documentMutationReadiness,
    documentApiUnavailableReason,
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
    // Stable disabled / not-shipped status mirror — the host capability
    // snapshot is the source of truth; this is a convenience surface for the
    // shell so it does not have to re-read `host.getCapabilities()` on every
    // toolbar tick.
    capabilities: capabilities ?? host?.getCapabilities?.() ?? null,
    save: saveV2Bytes,
    exportDocx: exportV2Docx,
    replaceFile: replaceV2File,
    upgradeToCollaboration: upgradeV2ToCollaboration,
    // Mutation-plane consolidation: `activeEditor.doc` is the SuperDoc-facing
    // browser Document API surface. It is the host-provided,
    // contract-classified facade emitted by the v2 browser shell
    // (`host.getDocumentFacade().doc`). The host facade is the single read-only
    // enforcement plane: mutations fail closed in viewing/review mode, reads
    // pass through, and `doc.selection.current` is the host-owned live
    // selection. Worker-backed browser facades return promises; SDK/headless
    // inline callers keep the synchronous Document API.
    doc: documentApi ?? null,
    // Visual readiness helper emitted beside the document facade. Callers that
    // need painted overlay/sidebar/geometry evidence await
    // `documentMutationReadiness.whenPainted(...)` after a committed receipt.
    documentMutationReadiness: documentMutationReadiness ?? null,
    // Stable reason when the browser Document API facade is unavailable. Null
    // when `doc.comments` / `doc.trackChanges` are live.
    documentApiUnavailableReason: documentApiUnavailableReason ?? null,
    focus: focusV2Editable,
    // Bounded authoring bridge for browser proof/setup code. This is not a v1
    // ProseMirror compatibility projection; it resolves public Document API
    // targets and applies them through the v2 host's editable selection handle.
    authoring: v2Authoring,
    editCommands: editCommands ?? null,
    // ui-phase3-002: v2 comments adapter — used by comments-store and
    // CommentDialog to route create / reply / edit / resolve / delete through
    // v2 host APIs. Always present in v2 mode; null when the v2 editor host
    // boot failed.
    v2Comments: commentsAdapter ?? null,
    // ui-phase3-003: v2 tracked-change adapter — used by comments-store and
    // CommentDialog to list / focus / accept / reject tracked changes through
    // v2 host APIs. Always present in v2 mode; null when the v2 editor host
    // boot failed.
    v2TrackedChanges: trackedChangesAdapter ?? null,
    contextMenu: contextMenu ?? null,
    viewportQuery: viewportQuery ?? null,
    // ui-phase4-001: v2 page metrics + zoom runtime. Always present in v2
    // mode (null only if the v2 editor host boot failed). Consumers:
    //   - SuperDoc.vue's `activeZoom` watcher calls `pageMetrics.setZoom`
    //   - rulers, floating layers, whiteboard overlays consume
    //     `pageMetrics.getSnapshot()` / `subscribe(...)`.
    pageMetrics: pageMetrics ?? null,
    // ui-phase4-002: narrow v2 page-layout bridge for ruler / margin chrome.
    // Always present in v2 mode (null only if the v2 editor host boot failed).
    // Routes margin edits through `doc.sections.setPageMargins(...)` under
    // the hood; never exposes raw host/session/adapter handles to Vue.
    pageLayout: pageLayout ?? null,
    // Host-visible page-furniture geometry
    // readback. Always present in v2 mode (null only if the v2 editor host
    // boot failed). Host-visible proofs read
    // `superdoc.activeEditor.pageFurniture.getSnapshot()` to associate painted
    // header/footer regions with their story ref ids.
    pageFurniture: pageFurniture ?? null,
    // v2 collaboration cursor UI readback. Product-owned browser shell
    // facade; exposes normalized presence/overlay state only, never raw
    // provider/awareness/Yjs handles.
    presence: presence ?? null,
    // v2 collaboration lock metadata facade. Backed by the same single-doc
    // collaborative root Y.Doc as document content/presence.
    lock: lock ?? null,
    // SD-4997: v2 collaboration transport state (lost / reconnecting / recovered),
    // bridged to the public `collaboration-connection-change` event.
    connection: connection ?? null,
    provider: collaborationProvider ?? null,
    // Read-only review sidecar facet. The snapshot contains only rows from the
    // currently committed page window; custom UI consumes it without starting
    // an independent whole-document comments/track-changes catalog read.
    reviewWindow: {
      getDiagnostics: () => v2ReviewWindowController.getDiagnostics(),
      getSnapshot: () => v2ReviewWindowController.getSnapshot?.() ?? null,
      subscribe: (listener: Parameters<NonNullable<typeof v2ReviewWindowController.subscribe>>[0]) =>
        v2ReviewWindowController.subscribe?.(listener) ?? (() => undefined),
    },
    // Narrow public v2 extension facet (commands + diagnostics). Null when no
    // `config.extensions` are registered on the active document. Backed by the
    // host extension manager; never exposes the raw manager or command handles.
    extensions: createV2ExtensionsFacet(host),
    get visuals() {
      return typeof host?.getHostVisuals === 'function' ? host.getHostVisuals() : null;
    },
    // Font parity: the active document's font runtime facet (read/write font API + report stream).
    // `SuperDoc.ts` routes `superdoc.fonts.*` and the `fonts-changed` relay through this for v2.
    fonts: fonts ?? host?.getFontRuntime?.() ?? null,
    /**
     * The v2 active-editor facade explicitly does NOT carry v1 commands /
     * state / view / chain / can. Document mutations (comments, tracked
     * changes, history) go through `activeEditor.doc.*` — the browser
     * Document API facade above. Narrow read / focus / reveal / active-target
     * controls use their explicit bridge surfaces (`v2Comments` /
     * `v2TrackedChanges`); those are not review mutation routes. Chrome that
     * still expects the old surface must fail closed in superdoc@2.
     */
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
  installV2SessionShortcutBinding({ documentId, bindSessionShortcuts, documentApi, firstPartyCommandMutation });
  if (collaborationProvider && resolveDocumentV2Collaboration(getDocument(documentId)).state === 'valid') {
    onEditorCollaborationReady({ editor: facade });
  }
  // ui-phase4-002: flip the reactive readiness signal so the ruler template
  // re-evaluates `shouldShowV2Ruler(doc)` now that pageMetrics + pageLayout
  // are attached to the active editor facade.
  if (pageMetrics && pageLayout) {
    syncV2RulerActiveEditor();
  }

  // ui-phase3-002 / ui-phase3-003: register the v2 comment + tracked-change
  // adapters on the store so its adapter-identity guard
  // (`isCurrentV2TrackedChangesAdapter`) can drop stale async results, then
  // hand the committed-window controller its context. Committed page windows
  // are the sole passive source for built-in review presentation.
  const commentsModuleEnabled = proxy.$superdoc.config.modules?.comments !== false;
  if (commentsAdapter && commentsModuleEnabled) {
    commentsStore.setV2CommentsAdapter?.(commentsAdapter);
  }
  if (trackedChangesAdapter && commentsModuleEnabled) {
    commentsStore.setV2TrackedChangesAdapter?.(trackedChangesAdapter);
  }
  // Surface ownership is not capability ownership. `ui.comments: false`
  // suppresses the built-in sidebar but custom UI still consumes the bounded
  // review feed, so the controller must attach whenever either adapter exists.
  if (commentsAdapter || trackedChangesAdapter) {
    v2ReviewWindowController.setContext({
      superdoc: proxy.$superdoc,
      documentId,
      commentsAdapter: commentsAdapter ?? null,
      trackedChangesAdapter: trackedChangesAdapter ?? null,
      resolveReviewWindow: (input) => host.resolveReviewWindow(input),
      // SD-5008: internal, non-public batch read of a tracked move's
      // physical fragment wIds, never exported through
      // `@superdoc/document-api`. Same narrow-callback integration shape as
      // `resolveReviewWindow` above.
      moveFragmentWordIds: (ids) => host.getHandles().trackChanges.moveFragmentWordIds(ids),
    });
  }
  if (areDocumentsReady.value && !(proxy.$superdoc.config as ShellConfig).collaboration) {
    isReady.value = true;
  }
  // Mark floating-comments fallback so the v2-mode shell does not idle on
  // the v1-only locations-update event.
  isFloatingCommentsReady.value = true;
  hasInitializedLocations.value = true;
};

// ui-phase3-002: v2 selection mirror used to gate the create-comment
// affordance in v2 mode. v1's `selectionPosition` is fed by PM coordsAtPos
// which v2 never emits, so we maintain a separate flag and feed the floating
// "+" tool from the v2 selection snapshot instead.
const v2HasRangeSelection = ref(false);
const v2SelectionSnapshot = shallowRef<V2SelectionSnapshot | null>(null);
/** True after a viewing-mode range was mirrored from the browser DOM selection. */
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
    // ui-phase3-002: In editable modes the v2 host owns pointer text selection
    // and cancels the browser's native selectstart (see editable-input.ts), so
    // a held host range must never be overwritten by a leftover DOM slice.
    // When the host holds NO range, a native DOM range may still be the source
    // of truth (programmatic selection APIs and test scaffolding create one
    // without going through the host pointer path), so only then fall through
    // to the DOM-selection mirror below.
    const hostSnapshot = handles?.editing?.selection?.getSnapshot?.() ?? null;
    // Prefer the controller's tracked-space-aware range check over the raw
    // blockOffset comparison in `shouldPreserveHostV2Selection`: a selection
    // wholly inside a tracked deletion has zero visible width, so anchor and
    // focus land at the same blockOffset even though it is a real range.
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
    // Viewing suppresses native ::selection and paints the host overlay. Keep
    // that overlay while a pending comment dialog owns the selection. A
    // DOM-mirrored range that collapses (chrome click / focus loss) must clear
    // so the blue overlay does not stick. A programmatic SelectionTarget apply
    // never mirrored through the DOM must keep the model range so custom UI
    // createFromSelection still sees it (SD-4470).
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

const handleDocumentSelectionChange = () => {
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

const onV2SelectionChanged = ({
  hasRangeSelection,
  snapshot,
}: { hasRangeSelection?: boolean; snapshot?: V2SelectionSnapshot | null } = {}) => {
  inlineCommentSelectionSignal = { snapshot, hasRangeSelection: hasRangeSelection === true };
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

const escapeCssIdent = (value: unknown) => {
  const raw = String(value);
  if (globalThis.CSS?.escape) return globalThis.CSS.escape(raw);
  return raw.replace(/["\\]/g, '\\$&');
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
    const escaped = escapeCssIdent(id);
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
    // Reuse the document editor selection path so the comments shell can keep
    // using the same floating comment tool in v2 mode.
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
    // Repainted content controls can briefly have no painted selection anchor
    // even though the host still holds their range. Preserve the positioned
    // comment action until that range actually ends so the button remains
    // visible and clickable instead of blinking between paint frames.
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

// TCS Phase 0 / 002: framework-agnostic geometry publisher. Owns alias
// caching, pending-row preservation, missing-mount/layers clearing, and
// scroll/resize/zoom recollection (see `v2-geometry-publisher.js`). The
// SuperDoc.vue side only feeds payloads and observes the published state.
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
  // Render epochs and worker mutation events cross separate async channels.
  // Firefox can observe the new paint before its receipt reaches this shell,
  // so every render-epoch publish is a geometry handoff: retain last-known
  // positions for still-open TC rows. Scroll/resize/page-window recollects call
  // the publisher without this option and continue to clear stale geometry.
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

// ui-phase4-001: receive v2 page metrics snapshots from V2DocumentEditor so
// SuperDoc consumers receive a stable `pagination-update` event. Snapshot shape:
//   `{ snapshot: V2PageMetricsSnapshot, host, mount, stage }`.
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
  // The pagination-update event payload mirrors the v1 shape
  // (`{ totalPages, superdoc }`) so existing consumers don't need to
  // discriminate on editor version. The richer snapshot is reachable
  // through `superdoc.activeEditor.pageMetrics.getSnapshot()`.
  proxy.$superdoc.emit('pagination-update', { totalPages, superdoc: proxy.$superdoc });
  // ui-phase4-002: keep the ruler container offset aligned with the v2 paint
  // wrapper. Repaint may shift the wrapper bounds (zoom changes, page count
  // changes, scroll); sync once per snapshot so the ruler stays glued to the
  // page stack.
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
  // Invalidate the in-flight committed window before adapter teardown. The
  // controller's generation fence drops any late sidecar result.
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
  // Previews are forwarded for diagnostics only; they must not acquire
  // editor-update or review side effects through this subscription.
  if (event.type === 'mutation:committed' && event.dryRun) return;
  const documentId = document?.id ?? null;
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
    if (!isSidebarFollowedV2ReviewTarget(event.next)) retireSidebarActiveCommentFromV2ReviewTarget(event.previous);
    return;
  }
  if (event.type === 'collaboration:remote-changed') {
    refreshInlineCommentDismissal(documentId);
    if (event.reviewChanged !== false) {
      v2ReviewWindowController.invalidate('collaboration:remote-review-changed');
      // Comment-only remote commits do not necessarily repaint the document.
      // Re-read the last committed target set at the sidecar's latest exact
      // coordinate; the controller still coalesces rapid remote updates.
      v2ReviewWindowController.refreshCommittedWindow('collaboration:remote-review-changed');
    }
    emitV2EditorUpdate({ isRemote: true });
    return;
  }
  if (event.type === 'source:complete') {
    proxy.$superdoc.broadcastSourceComplete();
    return;
  }
  if (event.type === 'source:signals-complete') {
    // SuperDoc Diagnostics: the first stage-'parse' diagnostics ever
    // emitted. Additive -- the existing bare broadcastSourceSignalsComplete()
    // call below is unchanged.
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
    if (mutationCommittedEventChangedDocument(event)) emitV2EditorUpdate();
  }
  if (event.type !== 'mutation:committed') return;
  // Review-metadata-only commits do not produce a canonical page paint, so
  // explicitly refresh the last committed bounded window. Ordinary document
  // typing does paint again: the window controller compares the exact IDs and
  // keeps an identical in-flight/applied read instead of restarting it for
  // every fresh route id. Tracked-edit receipts reconcile their affected rows
  // below. A changed painted ID set naturally starts a new bounded read.
  // History can restore review metadata and a painted carrier in separate
  // scheduling turns. Re-read only the last committed target set at the
  // sidecar's latest exact coordinate so undo/redo cannot leave an active
  // highlight paired with a stale resolved sidebar row. This is one bounded
  // worker read per history action; typing continues to rely on committed
  // paints and does not take this path.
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
    // Keep the comments-list row continuous across review-group identity remaps
    // (common on the first keystroke after Enter in suggesting mode).
    commentsStore.remapTrackedChangeIdentities?.(reviewImpact.remappedPairs, { documentId });
  }
  if (reviewImpact) {
    // Typing/Enter in suggesting mode can repaint the remounted DOM before TC
    // annotation carriers are restamped. Render-epoch geometry publishes in
    // that window may legitimately be carrier-less; keep last-known TC geometry
    // there, while viewport scroll/resize recollects remain strict.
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
  // Scroll / resize / zoom may change layer-relative coords without advancing
  // the v2 paint epoch. The publisher reuses the per-epoch alias cache so a
  // recollect does not call `comments.list()` again (plan §4).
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

// Coordinate the V2 review surface across `setDocumentMode` transitions as one
// coherent step. By the time `document-mode-change` fires, SuperDoc.ts has
// already updated the reactive viewing-visibility authority and applied the
// tracked-change render preferences to the host runtime. We then refresh the
// last committed review window and republish floating geometry after repaint.
// Review rows and geometry stay separate; neither can delay canonical paint.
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
      // Force a fresh publish against the freshly painted carriers (anchors may
      // have moved when the inline tracked-change projection switched).
      if (v2GeometryRender.value) {
        scheduleV2GeometryPublish(v2GeometryRender.value);
      } else {
        recollectV2GeometryIfActive();
      }
    } else {
      // Both comments and tracked changes hidden in viewing mode: clear stale
      // floating geometry so cards do not hover over removed anchors.
      commentsStore.clearEditorCommentPositions?.();
      v2GeometryAvailable.value = false;
    }
  };

  // Wait for the host repaint that `setDocumentMode` triggered before reading
  // layer-relative bounds. nextTick flushes Vue's reactive update; a following
  // animation frame lets the v2 surface finish its repaint.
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
      return 'SuperDoc could not load the document editor because the bundled V2 runtime is unavailable in this environment.';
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
  const collaborationException = createCollaborationException(reason, documentId);
  const baseMessage = collaborationException?.error.message ?? getV2EditorFailureMessage(reason);
  const message = reason === 'collaboration-config-invalid' && detail ? `${baseMessage} ${detail}` : baseMessage;
  // plan §Workstream 3: store a renderable terminal failure state for the
  // active document surface. The worker failure detail is content-safe (typed
  // phase/reason, no document bytes or sensitive paths).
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
          error: new Error(message),
          code: reason,
          ...(documentId ? { documentId } : {}),
          editor: null,
          ...(workerFailure ? { workerFailure } : {}),
        },
  );
  // SuperDoc Diagnostics MVP: additive, structured diagnostics alongside the legacy payload above.
  // A single boot failure can produce 1 legacy payload + 0..N diagnostic
  // payloads (one per in-scope SDDiagnosticRecord the host returned), never
  // a synthetic aggregate.
  const bootErrorName = typeof payload?.bootErrorName === 'string' ? payload.bootErrorName : undefined;
  const bootDiagnostic = translateBootFailureReason(reason, detail, { documentId, editor: null, bootErrorName });
  const openDiagnostics: V2DiagnosticRecord[] = Array.isArray(payload?.diagnostics) ? payload.diagnostics : [];
  const generation = getV2DiagnosticGeneration(payload);
  const translatedRecords = openDiagnostics
    .map((record) => ({ record, diagnostic: translateUnzipDiagnostic(record, { documentId, editor: null }) }))
    .filter((entry) => entry.diagnostic) as { record: V2DiagnosticRecord; diagnostic: V2Diagnostic }[];
  // `bootDiagnostic.internalCode === reason` means it came from the generic
  // reason-string branch (e.g. `source-load-failed`), which is always a
  // proxy for a package-integrity failure that already has its own specific
  // `SDDiagnosticRecord` (confirmed by tracing `readiness.readiness ===
  // 'blocked'` — never anything else). Emitting both would produce two
  // PARSE_ERROR callbacks for one root cause, one strictly less specific
  // than the other. A `bootErrorName`-classified diagnostic is a distinct
  // render-pipeline signal, not redundant with package diagnostics, and is
  // always emitted regardless of `translatedRecords`.
  const bootDiagnosticIsRedundant = isBootDiagnosticRedundant(bootDiagnostic, reason, translatedRecords);
  if (bootDiagnostic && !bootDiagnosticIsRedundant) proxy.$superdoc.emit('exception', bootDiagnostic);
  for (const { diagnostic } of translatedRecords) {
    if (!v2DiagnosticDedupe.shouldEmit(documentId, generation, diagnostic.internalCode)) continue;
    proxy.$superdoc.emit('exception', diagnostic);
  }
};

// SuperDoc Diagnostics MVP: the v2 shell already emits `v2-render-readiness`
// on every render-readiness transition (debug-only console forwarding
// exists internally), but nothing here listened for it. Mid-session
// render/layout diagnostics reach `onException` through this handler.
const onV2RenderReadiness = (
  doc: ShellDocument | null | undefined,
  payload: V2DiagnosticsPayload | null | undefined,
) => {
  const documentId = doc?.id ?? null;
  const diagnostics = payload?.snapshot?.diagnostics;
  if (!Array.isArray(diagnostics) || diagnostics.length === 0) return;
  const generation = getV2DiagnosticGeneration(payload);
  for (const diag of diagnostics as Parameters<typeof translateRenderReadinessDiagnostic>[0][]) {
    const diagnostic = translateRenderReadinessDiagnostic(diag, { documentId, editor: null });
    if (!diagnostic) continue;
    if (!v2DiagnosticDedupe.shouldEmit(documentId, generation, diagnostic.internalCode)) continue;
    proxy.$superdoc.emit('exception', diagnostic);
  }
};

// SuperDoc Diagnostics MVP: non-fatal open/replacement diagnostics
// (`v2-open-diagnostics`, emitted only on success — failed opens route
// through `onV2EditorFailed` instead so one incident never produces both).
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

// Shell-owned product DOM hit capture. Real focus/pointer hits inside a marked
// runtime root activate the owning runtime through the registry. This handler
// stays deliberately minimal: it resolves a runtime from the event target and
// does nothing editor-semantic — no painter DOM inspection, no coordinate
// mapping, no command dispatch, no selection semantics. Activation outside any
// marked root is a no-op (the registry returns no owner).
const activateRuntimeFromEvent = (event: Event, reason: string) => {
  proxy.$superdoc?.['activateRuntimeFromEventTarget']?.(event.target, reason);
};
const handleRuntimeFocusIn = (event: Event) => activateRuntimeFromEvent(event, 'focusin');
const handleRuntimePointerDown = (event: Event) => activateRuntimeFromEvent(event, 'pointerdown');
// `mousedown` is a fallback for environments that do not dispatch pointer
// events consistently; it routes through the same idempotent activation path.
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
  // We only want to run the font check if the user has provided a callback
  // The font check might request extra permissions, and we don't want to run it unless the developer has requested it
  // So, if the callback is not defined, we won't run the font check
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
    documentId: doc.id,
    documentLoadScope: doc.loadScope,
    user: proxy.$superdoc.user,
    users: proxy.$superdoc.users,
    colors: proxy.$superdoc.colors,
    role: proxy.$superdoc.config.role,
    interaction: proxy.$superdoc.interactionConfig,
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
      // The profile already folded `ui.contextMenu` over both legacy spellings,
      // so reading `modules.*` here is what dropped `ui.contextMenu.sections`
      // on the floor. Boolean legacy forms carry no items and resolve to `{}`,
      // which the menu treats the same as the absent config it saw before.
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
    onCommentsUpdate: onEditorCommentsUpdate,
    onFontsResolved: onFontsResolvedFn,
    // Painter plan P7 §1: page-count seam (layout-end; v2 vertical only).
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
    // `fonts-changed` is relayed through SuperDoc.ts from the active v2 font facet.
    // Passing the config callback directly here would double-deliver every v2 report.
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
    // v2 extension runtime input. Forwarded to the v2 browser shell, which
    // passes the array into createV2EditorHost. Legacy v1 `editorExtensions`
    // (above) are not v2 extensions and are ignored by the v2 runtime.
    extensions: proxy.$superdoc.config.extensions || [],
    // The embedded-PDF EMF strategy loads PDF.js only when a document needs it.
    // An explicitly configured module keeps the caller's worker setup.
    ...(pdfConfig?.pdfLib
      ? { pdfLib: pdfConfig.pdfLib }
      : typeof __SUPERDOC_BUILD__ !== 'undefined' && __SUPERDOC_BUILD__ === 'cdn-iife'
        ? {}
        : {
            loadPdfJs: async () => {
              const [pdfJs, worker] = await Promise.all([
                import('pdfjs-dist/build/pdf.mjs'),
                import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
              ]);
              pdfJs.GlobalWorkerOptions.workerSrc = worker.default;
              return pdfJs;
            },
          }),
    suppressDefaultDocxStyles: proxy.$superdoc.config.suppressDefaultDocxStyles,
    // The profile can forbid the surface, but it is not the live state:
    // `setDisableContextMenu()` writes `config.disableContextMenu` after
    // mount, and `editorOptions` is re-evaluated per document, so reading only
    // the profile would revert the toggle on every remount.
    disableContextMenu:
      !proxy.$superdoc.uiConfig.contextMenu.enabled || proxy.$superdoc.config.disableContextMenu === true,
    jsonOverride: proxy.$superdoc.config.jsonOverride,
    viewOptions: proxy.$superdoc.config.viewOptions,
    contained: proxy.$superdoc.config.contained,
    styleNonce: proxy.$superdoc.config.cspNonce,
    // Presentation only: the shell resolves this to `enabled` and the host
    // keeps owning when the loader would be visible. `false` is what the shell
    // reads as "draw nothing", so pass the flag straight through rather than
    // omitting it, which resolves back to on.
    documentLoading: proxy.$superdoc.uiConfig.loading.enabled,
    // The editor host receives the same resolved activation handler as the shell.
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
          // Already resolved across both spellings by `normalizeUiConfig`. Do
          // not reach back into `config.modules.contentControls.chrome` here:
          // that legacy field carries `'none'` as a disable sentinel, and
          // re-reading it would let it outrank an explicit `ui.contentControls`.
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

// Replay updates should only patch mutable comment state.
// Identity and construction-time metadata are intentionally excluded.
const REPLAY_MUTABLE_COMMENT_FIELDS = new Set([
  'commentText',
  'isInternal',
  'parentCommentId',
  'trackedChangeParentId',
  'trackedChangeThreadParentId',
  'threadingParentCommentId',
  'trackedChange',
  'trackedChangeType',
  'trackedChangeText',
  'trackedChangeDisplayType',
  'semanticColorKey',
  'semanticColor',
  'trackedChangeStory',
  'trackedChangeStoryKind',
  'trackedChangeStoryLabel',
  'trackedChangeAnchorKey',
  'trackedChangeLabel',
  'trackedChangeDetailLines',
  'deletedText',
  'resolvedTime',
  'resolvedById',
  'resolvedByEmail',
  'resolvedByName',
  'importedAuthor',
  'docxCommentJSON',
]);

const applyReplayIsDoneResolutionFallback = (
  target: ReplayCommentPayload | null | undefined,
  payload: ReplayCommentPayload = {},
) => {
  if (!target || payload.isDone === undefined) return;
  if (
    payload.resolvedTime != null ||
    payload.resolvedById != null ||
    payload.resolvedByEmail != null ||
    payload.resolvedByName != null
  ) {
    return;
  }

  // Imported replay payloads often use `isDone` while resolved fields remain null.
  // When resolved fields are not explicitly populated, derive sidebar/export state from `isDone`.
  if (payload.isDone) {
    target.resolvedTime = target.resolvedTime || Date.now();
    target.resolvedById = target.resolvedById || payload.creatorId || null;
    target.resolvedByEmail = target.resolvedByEmail || payload.creatorEmail || null;
    target.resolvedByName = target.resolvedByName || payload.creatorName || null;
    return;
  }

  target.resolvedTime = null;
  target.resolvedById = null;
  target.resolvedByEmail = null;
  target.resolvedByName = null;
};

const applyReplayUpdateToComment = (
  commentModel: ReplayCommentPayload | null | undefined,
  payload: ReplayCommentPayload | null | undefined,
  resolvedText: unknown,
) => {
  if (!commentModel || !payload) return;

  if (Array.isArray(payload.elements)) {
    commentModel.docxCommentJSON = payload.elements;
  }

  Object.entries(payload).forEach(([key, value]) => {
    if (value === undefined) return;
    if (key === 'text') return;
    if (key === 'elements') return;
    if (!REPLAY_MUTABLE_COMMENT_FIELDS.has(key)) return;
    commentModel[key] = value;
  });

  if (resolvedText !== undefined) {
    commentModel.commentText = resolvedText;
  }

  applyReplayIsDoneResolutionFallback(commentModel, payload);
};

const normalizeReplayCommentModelPayload = (payload: ReplayCommentPayload = {}) => {
  const normalizedPayload: ReplayCommentPayload = { ...payload };
  if (!normalizedPayload.commentText && normalizedPayload.text) {
    normalizedPayload.commentText = normalizedPayload.text;
  }
  if (!normalizedPayload.docxCommentJSON && Array.isArray(normalizedPayload.elements)) {
    normalizedPayload.docxCommentJSON = normalizedPayload.elements;
  }
  applyReplayIsDoneResolutionFallback(normalizedPayload, normalizedPayload);
  return normalizedPayload;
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

const retireSidebarActiveCommentFromV2ReviewTarget = (previous: V2ReviewTarget | null | undefined) => {
  if (previous?.origin !== 'api' && previous?.origin !== 'panel') return;
  if (!isSameActiveCommentSelection(resolveV2ReviewTargetCommentId(previous, getComment))) return;
  activeComment.value = null;
};

const onEditorCommentsUpdate = (params: EditorCommentsUpdateParams = {}) => {
  // Set the active comment in the store
  let { activeCommentId, type, comment: commentPayload } = params;
  if (Object.prototype.hasOwnProperty.call(params, 'activeCommentId')) retireInlineCommentDismissal();
  // Only sync active state when the event explicitly requests it.
  // Replay add/update events often omit activeCommentId; inferring it here can
  // cause repeated focus toggles while replay emits batched updates.
  let shouldSyncActiveComment = Object.prototype.hasOwnProperty.call(params, 'activeCommentId');
  const resolveCommentEventIds = (payload: ReplayCommentPayload) => {
    const ids = [payload?.importedId, payload?.commentId].filter(Boolean).map((value) => String(value));
    return [...new Set(ids)];
  };
  const resolveDocumentScopedCommentMatch = (payload: ReplayCommentPayload) => {
    const candidateIds = [payload?.importedId, payload?.commentId].filter(Boolean).map((value) => String(value));
    const activeDocumentId =
      proxy.$superdoc?.activeEditor?.options?.documentId != null
        ? String(proxy.$superdoc.activeEditor.options.documentId)
        : null;

    for (const candidateId of candidateIds) {
      const existingComment = commentsList.value.find((comment) => {
        const commentId = comment?.commentId != null ? String(comment.commentId) : null;
        const importedId = comment?.importedId != null ? String(comment.importedId) : null;
        const isIdMatch = commentId === candidateId || importedId === candidateId;
        if (!isIdMatch) return false;
        if (!activeDocumentId || typeof belongsToDocument !== 'function') return true;
        return belongsToDocument(comment, activeDocumentId);
      });

      if (existingComment) {
        const matchedCommentId = existingComment?.commentId ?? existingComment?.importedId ?? candidateId;
        return {
          id: matchedCommentId != null ? String(matchedCommentId) : null,
          existingComment,
        };
      }
    }
    return {
      id: candidateIds[0] || null,
      existingComment: null,
    };
  };

  if (COMMENT_EVENTS?.ADD && type === COMMENT_EVENTS.ADD && commentPayload) {
    commentPayload = normalizeReplayCommentModelPayload(commentPayload);

    const currentUser = proxy.$superdoc?.user;
    if (currentUser) {
      if (!commentPayload.creatorId) commentPayload.creatorId = currentUser.id;
      if (!commentPayload.creatorName) commentPayload.creatorName = currentUser.name;
      if (!commentPayload.creatorEmail) commentPayload.creatorEmail = currentUser.email;
    }

    if (!commentPayload.createdTime) commentPayload.createdTime = Date.now();

    const primaryDocumentId = commentPayload.documentId || documents.value?.[0]?.id;
    if (!commentPayload.documentId && primaryDocumentId) {
      commentPayload.documentId = primaryDocumentId;
    }

    if (!commentPayload.fileId && primaryDocumentId) {
      commentPayload.fileId = primaryDocumentId;
    }

    const { id, existingComment } = resolveDocumentScopedCommentMatch(commentPayload);
    if (id && !existingComment) {
      const commentModel = useComment(commentPayload as UseCommentParams);
      addHydratedComment({
        superdoc: proxy.$superdoc,
        comment: commentModel,
        skipEditorUpdate: true,
      });
    }
  }

  if (COMMENT_EVENTS?.UPDATE && type === COMMENT_EVENTS.UPDATE && commentPayload) {
    const { id, existingComment } = resolveDocumentScopedCommentMatch(commentPayload);
    if (id) {
      const resolvedText = commentPayload.commentText || commentPayload.text;

      if (existingComment) {
        applyReplayUpdateToComment(existingComment, commentPayload, resolvedText);
      } else {
        const normalizedPayload = normalizeReplayCommentModelPayload(commentPayload);
        const commentModel = useComment(normalizedPayload as UseCommentParams);
        addHydratedComment({
          superdoc: proxy.$superdoc,
          comment: commentModel,
          skipEditorUpdate: true,
        });
      }
    }
  }

  if (COMMENT_EVENTS?.DELETED && type === COMMENT_EVENTS.DELETED && commentPayload) {
    const targetIds = resolveCommentEventIds(commentPayload);
    if (targetIds.length) {
      const activeDocumentId =
        proxy.$superdoc?.activeEditor?.options?.documentId != null
          ? String(proxy.$superdoc.activeEditor.options.documentId)
          : null;
      const isInActiveDocument = (comment: ShellCommentRecord) => {
        if (!activeDocumentId || typeof belongsToDocument !== 'function') return true;
        return belongsToDocument(comment, activeDocumentId);
      };

      // Remove the entire thread subtree (parent + all descendants), not only direct replies.
      const removedCommentIds = collectRemovedCommentIds(commentsList.value, targetIds, isInActiveDocument);

      if (removedCommentIds.size) {
        const previousComments = [...commentsList.value];
        commentsList.value = commentsList.value.filter((comment) => {
          if (!isInActiveDocument(comment)) return true;
          const commentId = comment.commentId != null ? String(comment.commentId) : null;
          const importedId = comment.importedId != null ? String(comment.importedId) : null;
          return !(
            (commentId && removedCommentIds.has(commentId)) ||
            (importedId && removedCommentIds.has(importedId))
          );
        });

        const activeCommentKey = activeComment.value != null ? String(activeComment.value) : null;
        const activeCommentModel =
          activeCommentKey != null
            ? previousComments.find((comment) => {
                const commentId = comment.commentId != null ? String(comment.commentId) : null;
                const importedId = comment.importedId != null ? String(comment.importedId) : null;
                return commentId === activeCommentKey || importedId === activeCommentKey;
              })
            : null;
        const activeCommentInActiveDocument = activeCommentModel ? isInActiveDocument(activeCommentModel) : false;
        if (activeCommentKey && removedCommentIds.has(activeCommentKey) && activeCommentInActiveDocument) {
          activeCommentId = null;
          shouldSyncActiveComment = true;
        }
      }
    }
  }

  if (type === 'trackedChange') {
    handleTrackedChangeUpdate({ superdoc: proxy.$superdoc, params });
  }

  if (shouldSyncActiveComment && activeCommentId != null && shouldSuppressCommentActivation()) {
    shouldSyncActiveComment = false;
  }

  if (shouldSyncActiveComment && (activeCommentId == null || !isSameActiveCommentSelection(activeCommentId))) {
    syncInstantSidebarAlignmentFromEditorSelection(activeCommentId);
  }

  nextTick(() => {
    if (pendingComment.value) return;
    if (shouldSyncActiveComment) {
      commentsStore.setActiveComment(proxy.$superdoc, activeCommentId);
    }
    // Briefly suppress click-outside so the same click that selected the comment
    // highlight in the editor doesn't immediately deactivate it via the sidebar.
    // Reset after the event loop settles so subsequent outside clicks work normally.
    if (shouldSyncActiveComment) {
      isCommentHighlighted.value = true;
      setTimeout(() => {
        isCommentHighlighted.value = false;
      }, 0);
    }
  });

  // Bubble up the event to the user, if handled
  if (typeof proxy.$superdoc.config.onCommentsUpdate === 'function') {
    proxy.$superdoc.config.onCommentsUpdate(params as SuperDocCommentsUpdatePayload);
  }
};

const isCommentsEnabled = computed(() => Boolean(commentsModuleConfig.value));

// PDF surface predicates (SD-3497). These are keyed off the document type, NOT
// off `isV2Mode`. `isV2Mode` means the DOCX host is v2; it must not be read as
// "remove every non-DOCX overlay". PDF documents are rendered by PdfViewer (not
// V2DocumentEditor) and own their overlay adapters (PdfCommentsLayer +
// WhiteboardLayer).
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
// Any submitted or pending PDF comment that can position from selection bounds.
const hasPdfFloatingComments = computed(() => {
  if (!hasPdfDocument.value) return false;
  const fromSubmitted = floatingComments.value.some((comment) => isPositionablePdfComment(comment));
  const fromPending = isPositionablePdfComment(pendingComment.value);
  return fromSubmitted || fromPending;
});

const shouldUseSidebarComments = computed(() => proxy.$superdoc.getCommentsLayout().effective === 'sidebar');
const sidebarEnabled = computed(() => {
  // ui-phase3-001: v2 mode is no longer a hard gate. The sidebar may render
  // once `V2DocumentEditor` has published at least one render-epoch-checked
  // geometry snapshot into `editorCommentPositions`. The v1 path is
  // unchanged.
  //
  // DOCX v2 on-document overlays remain blocked until they have v2 adapters; the
  // v2 geometry gate below keeps the sidebar from appearing before painted
  // carriers exist. SD-3497: PDF is rendered by PdfViewer (not V2DocumentEditor)
  // and positions its sidebar/floating comments from PDF selection bounds, so it
  // must NOT be blocked by DOCX v2 geometry availability. Only apply the v2
  // geometry gate when there are no PDF comment rows that can self-position.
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
  if (!activeComment.value) return null;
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

// Viewport fit tracking: maintains viewport metrics, emits `viewport-change`,
// and applies the fit-width zoom policy. See composables/use-viewport-fit.ts.
useViewportFit({
  getSuperdoc: () => proxy.$superdoc,
  superdocContainerWidth,
  isReady,
  activeZoom,
  zoomMode,
  viewportMetrics,
  showCommentsSidebar,
  rightSidebarRef,
  superdocRoot,
  documents,
});
/**
 * Scroll the page to a given commentId
 *
 * @param {String} commentId The commentId to scroll to
 */
const scrollToComment = (commentId: string) => {
  proxy.$superdoc.scrollToComment(commentId);
};

const retireInlineCommentDismissalOnEditorChange = () => {
  retireInlineCommentDismissal();
};

// ui-phase3-001: viewport listeners for v2 geometry refresh. The immediate
// scroll recollection keeps cards anchor-coupled in contained layouts where
// the document scrolls independently of the sidebar. When scrolling also
// replaces the virtualized page window, the geometry publisher follows with
// one bounded recollection at the painter's canonical post-commit stamp.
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
  // Ambient find-shortcut ownership: the most recently mounted instance owns
  // it initially; any interaction inside this instance re-claims it.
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

  // Capture-phase product hit routing: activate the owning runtime from real
  // focus/pointer hits. Capture so a marked root nested under shells that stop
  // propagation still resolves; the handler is idempotent and a no-op outside
  // any marked runtime root.
  document.addEventListener('focusin', handleRuntimeFocusIn, true);
  document.addEventListener('pointerdown', handleRuntimePointerDown, true);
  document.addEventListener('mousedown', handleRuntimeMouseDown, true);
  document.addEventListener('pointerup', handleDocumentSelectionChange, true);
  document.addEventListener('mouseup', handleDocumentSelectionChange, true);
  document.addEventListener('selectionchange', handleDocumentSelectionChange);

  // Refresh the committed review window and republish geometry as one transition on every
  // document-mode change (viewing/editing/suggesting). See handler comment.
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

// ui-phase3-001: when comments / track-changes are hidden in viewing mode
// (or the layers / v2 mount disappears), clear the published v2 geometry so
// the sidebar does not float over stale bounds. The recompute path picks up
// again on the next render epoch after the user re-enables them.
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

// ui-phase3-001: contained-mode and layout-shell repositioning use the
// `.superdoc--contained` / `--web-layout` class toggles which can shift the
// layers element. Re-collect geometry whenever the layers ref reattaches.
watch(layers, () => {
  recollectV2GeometryIfActive();
});

function isFindShortcutEvent(e: KeyboardEvent) {
  return (e.metaKey || e.ctrlKey) && !e.altKey && e.key?.toLowerCase?.() === 'f';
}

function isFormattingMarksShortcutEvent(e: KeyboardEvent) {
  return (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && (e.code === 'Digit8' || e.key === '8' || e.key === '*');
}

function isFocusInsideSuperDoc() {
  const root = superdocRoot.value;
  const activeElement = document.activeElement;
  if (!(activeElement instanceof Node)) return false;

  if (root?.contains(activeElement)) {
    return true;
  }

  const activeEditorDom = (proxy.$superdoc?.activeEditor?.view as { dom?: unknown } | null | undefined)?.dom;
  return (
    activeEditorDom instanceof Node && (activeElement === activeEditorDom || activeEditorDom.contains?.(activeElement))
  );
}

/**
 * Find (Cmd/Ctrl+F) should open the SuperDoc find bar whenever the editor is
 * the page's active surface, matching Word/Docs. That means focus inside
 * SuperDoc OR no specific element focused (fresh load, or a click on the page
 * chrome), but NOT when the user is typing in some other input/editable outside
 * SuperDoc — there the browser's native find must win. With several SuperDoc
 * instances mounted, the ambient (no-focus) case is gated through the shared
 * find-shortcut owner registry so only the last-interacted instance opens.
 */
const findShortcutOwner = {};

function handleFindShortcut(e: KeyboardEvent) {
  if (!isFindShortcutEvent(e)) return;
  if (!isFindReplaceEnabled.value) return;
  if (!shouldHandleFindShortcut(e, { focusInside: isFocusInsideSuperDoc(), owner: findShortcutOwner })) return;

  // Only steal the shortcut if the composable will actually open a surface.
  // `wouldOpen()` is the single guard for both V1 (command-backed) and V2
  // (`host.search`-backed) drivers: for V2 it returns false unless the host
  // exposes a usable search facade, so Cmd+F still falls through to the
  // browser on worker/pre-ready hosts or when a resolver returns `none`.
  if (!findReplace.wouldOpen()) return;

  retireInlineCommentDismissal();
  e.preventDefault();
  e.stopPropagation();
  claimFindShortcut(findShortcutOwner);
  findReplace.open();
}

// The instance the user last touched owns the ambient (no-focus) shortcut.
function handleFindOwnershipInteraction() {
  retireInlineCommentDismissal();
  claimFindShortcut(findShortcutOwner);
}

// The toolbar search button (shell-owned) requests the find bar via a
// `search:open` event on the SuperDoc instance so both the built-in and any
// external toolbar open the same surface as Cmd/Ctrl+F.
function handleOpenFindRequest() {
  if (!isFindReplaceEnabled.value) return;
  if (findReplace.wouldOpen()) retireInlineCommentDismissal();
  findReplace.open();
}

function handleFormattingMarksShortcut(e: KeyboardEvent) {
  if (!isFormattingMarksShortcutEvent(e)) return;
  // ui-phase2-001: formatting-marks toggling is a v1 layout-engine
  // preference. The v2 host does not expose a formatting-marks layout
  // toggle in this phase; leave the shortcut to the browser.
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
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'a' || key === 'z' || (!isMac && key === 'y'))) return true;
  if (e.key === 'Backspace' && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && /Mac/.test(platform)) return true;
  return (
    e.key === 'Enter' ||
    ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.shiftKey && (isMac ? !e.ctrlKey : !e.altKey))
  );
}

/**
 * Handle document-level shortcuts before browser or shell handlers.
 * Use a capture listener because the dev shell and presentation-mode bridge
 * do not always leave keyboard focus on a node that bubbles through the root.
 */
function handleDocumentShortcut(e: KeyboardEvent) {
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

  // Place the tools menu at the level of the selection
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

  // Initialize the selection position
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

  // Reverse the selection if the user drags up or left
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

// ui-phase4-002: reactive ruler state. `proxy.$superdoc.activeEditor` itself is
// a plain property (no Vue tracking), so readiness and active-document changes
// are shadowed through refs for template updates.
const v2RulerReady = ref(false);
const v2RulerActiveDocumentId = ref<string | null>(null);

const unwrapDocField = (value: unknown) => {
  if (value && typeof value === 'object' && 'value' in value) return value.value;
  return value;
};

const shouldShowV2Ruler = (doc: ShellDocument) => {
  if (!isV2Mode.value) return false;
  if (!doc || doc.type !== DOCX) return false;
  // Parity contract (plan WS1): the ruler is paginated-only. v1 hid the ruler
  // in web layout, and v2 has no dedicated web-layout ruler contract yet, so
  // suppress it there until one is deliberately designed.
  if (proxy.$superdoc.config.viewOptions?.layout === 'web') return false;
  // `doc.rulers` is a Ref produced by `useDocument`; unwrap defensively in
  // case the proxy access surface ever changes. It stays the live source
  // because `toggleRuler` writes to it. The profile can only veto when the
  // consumer forbade the surface — `enabled` alone would also veto the
  // historical default, where `rulers` starts false and the toolbar button
  // is what turns the ruler on.
  if (proxy.$superdoc.uiConfig.ruler.suppressed) return false;
  const rulersOn = Boolean(unwrapDocField(doc.rulers));
  if (!rulersOn) return false;
  // Re-evaluate when v2RulerReady changes.
  if (!v2RulerReady.value) return false;
  const editor = proxy.$superdoc?.activeEditor;
  if (!editor || editor.editorVersion !== 2) return false;
  const docId = unwrapDocField(doc.id);
  const activeDocumentId = v2RulerActiveDocumentId.value;
  if (docId && activeDocumentId && docId !== activeDocumentId) return false;
  return Boolean(editor.pageMetrics && editor.pageLayout);
};

// ui-phase4-002: ruler container alignment. Mirrors v1 document editor's
// `syncRulerOffset` but anchors to the active v2 page instead of a
// v1-specific viewport class.
const v2RulerHostStyle = ref<{ paddingLeft?: string; paddingRight?: string }>({});
const v2RulerPageRect = ref<{ left: number; top: number; width: number; height: number } | null>(null);
let v2RulerEditorObserver: ResizeObserver | null = null;
let v2RulerContainerObserver: ResizeObserver | null = null;
let v2RulerObservedLayers: HTMLElement | null = null;
let v2RulerObservedContainer: HTMLElement | null = null;
let v2RulerActivePageIndex = 0;
let v2RulerContextPageLayout: V2RulerPageLayout | null = null;
let unsubscribeV2RulerContext: (() => void) | null = null;

// Where the ruler mounts, resolved once from the built-in UI profile. The
// profile folds `ui.ruler.container` over the legacy `rulerContainer` alias and
// reports `null` for a suppressed ruler, so reading the raw config here would
// both ignore the newer spelling and hand back a target for a surface that must
// not render.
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

const syncV2RulerOffset = () => {
  if (!isV2Mode.value) {
    if (Object.keys(v2RulerHostStyle.value).length) v2RulerHostStyle.value = {};
    if (v2RulerPageRect.value !== null) v2RulerPageRect.value = null;
    return;
  }
  const alignmentContainer = resolveV2RulerAlignmentContainer();
  if (!alignmentContainer) {
    if (Object.keys(v2RulerHostStyle.value).length) v2RulerHostStyle.value = {};
    if (v2RulerPageRect.value !== null) v2RulerPageRect.value = null;
    return;
  }
  const activePageRect = getV2ActivePageRect();
  const pageRect = activePageRect ?? getV2VisiblePageRect();
  if (!pageRect) {
    if (Object.keys(v2RulerHostStyle.value).length) v2RulerHostStyle.value = {};
    if (v2RulerPageRect.value !== null) v2RulerPageRect.value = null;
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
  if (!activePageRect) {
    if (v2RulerPageRect.value !== null) v2RulerPageRect.value = null;
    return;
  }
  const previousRect = v2RulerPageRect.value;
  if (
    !previousRect ||
    previousRect.left !== pageRect.left ||
    previousRect.top !== pageRect.top ||
    previousRect.width !== pageRect.width ||
    previousRect.height !== pageRect.height
  ) {
    v2RulerPageRect.value = {
      left: pageRect.left,
      top: pageRect.top,
      width: pageRect.width,
      height: pageRect.height,
    };
  }
};

const cleanupV2RulerContextSubscription = () => {
  const unsubscribe = unsubscribeV2RulerContext;
  unsubscribeV2RulerContext = null;
  v2RulerContextPageLayout = null;
  v2RulerActivePageIndex = 0;
  try {
    unsubscribe?.();
  } catch {
    /* ignore */
  }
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
  if (typeof window !== 'undefined') window.removeEventListener('scroll', syncV2RulerOffset, true);
  try {
    v2RulerEditorObserver?.disconnect();
  } catch {
    /* ignore */
  }
  v2RulerEditorObserver = null;
  try {
    v2RulerContainerObserver?.disconnect();
  } catch {
    /* ignore */
  }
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
  if (typeof window !== 'undefined') window.addEventListener('scroll', syncV2RulerOffset, true);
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

// ui-phase4-002: handle margin change events from V2Ruler. Mirrors the v1
// `handledocument editorPageMarginsChange` path so existing consumers reading
// `doc.documentMarginsLastChange` keep working without per-version branching.
const handleV2PageMarginsChange = (
  doc: ShellDocument | null | undefined,
  event: V2PageMarginsChangeEvent | null | undefined,
) => {
  if (!doc || !event) return;
  doc.documentMarginsLastChange = event.pageMargins ?? null;
  // Emit a `page-margins-change` event so external listeners can react. The
  // payload includes the section that was edited for v2 multi-section
  // discoverability.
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

// Web layout without layout engine - apply CSS transform directly
// to non-PDF sub-document containers so zoom works for PM fallback rendering.
// PDF documents are excluded because pdfViewer.updateScale() handles their zoom
// separately; applying both would result in double-zoom.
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

// One-time initial application for surfaces that only consume zoom
// imperatively. A seeded `zoom.initial` never fires the activeZoom watcher
// (the ref starts at the seeded value), and the fallback transform targets
// elements that do not exist until documents render - so apply once from
// the per-document ready hooks. DocumentRendererRuntime and PdfViewer take
// their initial value at creation (layoutEngineOptions.zoom /
// :initial-scale) and need nothing here.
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

    // Route DOCX zoom through the v2 page metrics runtime. The PDF viewer
    // stays on its existing path (still set below).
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

// Ensure hasInitializedLocations is set when comments arrive (backup for cases
// where handleDocumentReady hasn't fired yet). Never toggle false→true→false —
// the virtualized FloatingComments reacts to comment changes via computed properties.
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

// SD-3497: mount the whiteboard overlay only for PDF documents with the
// whiteboard module configured. `whiteboardInteractive` separates "show the
// overlay" (driven by data + module config) from "the overlay owns pointer
// events": when the whiteboard is disabled the layer stays visible but
// pointer-inert so PDF text/comment selection is not blocked. When the
// whiteboard is enabled it intentionally owns the PDF surface (documented mode
// tradeoff; see plan section 3 pointer ownership).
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
  >
    <div class="superdoc__layers layers" ref="layers" role="group">
      <!-- Floating tools menu (shows up when user has text selection)-->
      <!-- ui-phase3-002: v2 reuses the existing shell comment tool by
           synthesizing the same selection state the v1 path consumes. -->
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
          <!-- PDF renderer -->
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

          <!-- V2 DOCX editor branch. The wrapper owns createV2EditorHost/open/mount/save/dispose. -->
          <!-- ui-phase4-002: v2 ruler. Teleported to `rulerContainer` when
               supplied; rendered inline above the v2 stage otherwise. Visibility tracks the existing
               `rulers` setting per document. -->
          <template v-if="doc.type === DOCX && V2Ruler && shouldShowV2Ruler(doc)">
            <Teleport v-if="resolvedRulerContainer" :to="resolvedRulerContainer">
              <div class="v2-ruler-host" :style="v2RulerHostStyle">
                <V2Ruler
                  :page-layout="(proxy.$superdoc.activeEditor as V2ActiveEditorView).pageLayout"
                  :measurement-unit="measurementUnit"
                  :active-page-rect="v2RulerPageRect"
                  @page-margins-change="(event: V2PageMarginsChangeEvent) => handleV2PageMarginsChange(doc, event)"
                />
              </div>
            </Teleport>
            <div v-else class="v2-ruler-host" :style="v2RulerHostStyle">
              <V2Ruler
                :page-layout="(proxy.$superdoc.activeEditor as V2ActiveEditorView).pageLayout"
                :measurement-unit="measurementUnit"
                :active-page-rect="v2RulerPageRect"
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
            @v2-selection-changed="onV2SelectionChanged"
            @v2-host-event="(event: V2HostEvent) => onV2HostEvent(doc, event)"
            @v2-link-click="onV2LinkClick"
            @v2-comment-created="onV2CommentCreated"
            @v2-page-metrics="onV2PageMetrics"
            @v2-render-readiness="(payload: V2DiagnosticsPayload) => onV2RenderReadiness(doc, payload)"
            @v2-open-diagnostics="(payload: V2DiagnosticsPayload) => onV2OpenDiagnostics(doc, payload)"
          />
        </div>

        <!-- SD-3497: PDF-scoped overlays. WhiteboardLayer mounts under the
             comment anchors so anchors stay clickable even when the whiteboard
             owns pointer events. PdfCommentsLayer renders the durable, clickable
             PDF comment anchors. Neither renders for DOCX v2 documents. -->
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

    <div ref="rightSidebarRef" class="superdoc__right-sidebar right-sidebar" v-if="showCommentsSidebar">
      <div class="floating-comments">
        <FloatingComments
          v-if="hasInitializedLocations"
          v-for="doc in documentsWithConverations"
          :parent="layers!"
          :current-document="doc"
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

    <!-- Surface host — generic dialog/floating overlay system -->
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
