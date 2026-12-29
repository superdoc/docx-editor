import { defineStore } from 'pinia';
import { ref, shallowRef, reactive, computed, watch, toRaw, unref, type Ref } from 'vue';
import type * as Y from 'yjs';
import { comments_module_events, type CommentEvent } from '@superdoc/common';
import {
  useSuperdocStore,
  type ActiveSelection,
  type SelectionPosition,
  type StoreDocument,
} from './superdoc-store.js';
import { syncCommentsToClients } from '../core/collaboration/helpers.js';
import useComment, {
  COMMENT_RECONCILIATION_TOKEN,
  type CommentModel,
} from '../components/CommentsLayer/use-comment.js';
import {
  isCommentResolved,
  type CommentInputParams,
  type CommentMention,
  type CommentIdentity,
  type CommentSelectionParams,
  type TrackedChangeDecision,
} from '../components/CommentsLayer/comment-params.js';
import type {
  BrowserDocumentApi,
  Config,
  Editor,
  Modules,
  SuperDocCommentsUpdatePayload,
  User,
} from '../core/types/index.js';
import { isStoryLocator, type SelectionInfo, type TrackedChangeCommentTarget } from '@superdoc/document-api';
import { isPlainObject, isThenable } from '../helpers/object-guards.js';
import { DOCUMENT_EDITOR_SELECTION_SOURCE } from '../helpers/selection-source.js';
import { buildFloatingCommentInstances } from './helpers/floating-comment-instances.js';
import { createCommentDocumentScope, getCommentDocumentId } from './helpers/comment-document-scope.js';
import { getPendingSelectionSnapshot } from './helpers/pending-selection-snapshot.js';
import { groupCommittedComments, groupComments, hasOpenTrackedChange } from './helpers/comment-grouping.js';
import {
  isSyntheticTrackedChangeCommentLaneItem,
  isV2SyntheticTrackedChangeRow,
} from '../core/v2-integration/v2-integration.js';
import { endInteractionSpan, startInteractionSpan, withInteractionSpan } from '../helpers/interaction-trace.js';
import {
  buildTrackedChangeDecisionLinkIndex,
  buildTrackedChangeThreadIndex,
} from './helpers/tracked-change-thread-index.js';
import {
  clearV2ActiveTrackedChangeTarget,
  type TrackedChangeDecisionReceipt,
  collectReliableDecidedTrackedChangeIds,
  collectTrackedChangeDecisionIdsWithAliases,
  trackedChangeDecisionKeepsCommentAnchor,
  waitForTrackedDecisionCanonicalPaint,
} from './helpers/tracked-change-decision.js';
import { normalizeV2CommentDraftText } from './helpers/comment-draft-text.js';
import {
  commentReplySessions,
  interruptedReplies,
  replyAuthor,
  type CommentReplySession,
} from '../components/CommentsLayer/comment-dialog-sessions.js';
import { commentBodyAsHtml, isBlankCommentBody } from '../components/CommentsLayer/comment-text-html.js';
import { createCommentIdentity, trackedChangeThreadParentIdForComment } from './helpers/comment-identity.js';
import type { TrackedChangeSideGroup } from './helpers/tracked-change-thread-index.js';
import {
  cloneV2TrackedChangeStory,
  normalizeTrackedChangeCustomAttributes,
  normalizeTrackedChangeDetailLines,
  normalizeTrackedChangeImagePreview,
  shallowEqual,
  trackedChangeCustomAttributesEqual,
  trackedChangeDetailLinesEqual,
  normalizeTrackedChangeLabelMessage,
  trackedChangeLabelMessageEqual,
} from './helpers/tracked-change-row-values.js';
import {
  BODY_TRACKED_CHANGE_STORY,
  buildBodyTrackedChangeAnchorKey,
  buildTrackedChangeAnchorKeyForStory,
  getTrackedChangeStoryKey,
  isBodyTrackedChangeComment,
  normalizeCommentId,
  normalizeTrackedChangePositionAliases,
  normalizeTrackedChangeStoryKey,
  parseTrackedChangeAnchorKey,
  positionEntryMatchesTrackedChangeStory,
  trackedChangeStoryKeysAreCompatible,
} from './helpers/tracked-change-identity.js';
import {
  createDroppedCommentIdMap,
  groupBodyTrackedChangeCommentsByIdentity,
  mergeDuplicateBodyTrackedChangeComments,
} from './helpers/tracked-change-compaction.js';
import {
  isV2CommentsAdapter,
  getPendingCommentRange,
  isV2TrackedChangesAdapter,
  type V2CommentMutationOutcome,
  type V2CommentsAdapter,
  type V2TrackedChangeCommentParams,
  type V2TrackedChangesAdapter,
} from './helpers/v2-review-adapters.js';
import type { CommentPositionEntry, CommentPositions } from './helpers/comment-identity.js';
import { captureDeletedCommentSelection } from './helpers/deleted-comment-selection.js';
import type { SelectionTarget } from '../public/ui/types.js';
import type { CommittedReviewPresentation } from './helpers/review-presentation.js';

export type CommentId = string | number;

type CommentsSuperdocStore = {
  documents: StoreDocument[];
  getDocument: (documentId: string) => StoreDocument | undefined;
  user: User;
  activeSelection: ActiveSelection | null;
  selectionPosition: SelectionPosition | null;
};

export type CommentsUpdateEvent = SuperDocCommentsUpdatePayload & { type: CommentEvent };

type SyncedCommentsUpdateEvent = CommentsUpdateEvent & Required<Pick<CommentsUpdateEvent, 'comment'>>;

type CommentModelHost = Parameters<CommentModel['setIsInternal']>[0]['superdoc'];

type CommentModelEvent = Parameters<CommentModelHost['emit']>[1];

export type CommentsStoreEditor = Pick<Editor, 'editorVersion' | 'options'> & {
  [adapterKey: string]: unknown;
  documentId?: string | null;
  doc?: {
    comments?: Partial<Pick<BrowserDocumentApi['comments'], 'get'>>;
    trackChanges?: Partial<Pick<BrowserDocumentApi['trackChanges'], 'decide'>>;
    selection?: Partial<Pick<BrowserDocumentApi['selection'], 'current'>>;
  } | null;
  focus?: (options: { restoreSelection: boolean }) => unknown;
  host?: {
    getForegroundInteractionLifetime?: () => AbortSignal;
    getHandles?: () =>
      | {
          selection?: { clear?: () => unknown; selectionRequestGeneration?: () => number } | null;
          editing?: { sourceRevision?: () => Promise<string> } | null;
        }
      | null
      | undefined;
  } | null;
  documentMutationReadiness?: { whenPainted?: (receipt: TrackedChangeDecisionReceipt) => unknown } | null;
};

export type CommentsStoreHost = {
  activeEditor?: CommentsStoreEditor | null;
  ui?: { selection?: { applyAndWait: (target: SelectionTarget) => Promise<{ ok: boolean }> } };
  user?: { id?: string | null; name?: string | null; email?: string | null } | null;
  config: { isInternal?: boolean; modules?: Modules; ui?: Config['ui']; user?: User };
  interactionConfig?: { trackedChanges?: { allowDecisions?: boolean } };
  isCollaborative?: boolean;
  ydoc?: Y.Doc;
  emit(event: 'comments-update', payload: SuperDocCommentsUpdatePayload | CommentModelEvent): unknown;
};

type TrackedChangeResolutionSnapshot = Pick<
  CommentModel,
  'resolvedTime' | 'resolvedById' | 'resolvedByEmail' | 'resolvedByName' | 'trackedChangeDecision'
>;

type PreparedReview = {
  comments: CommentInputParams[];
  trackedChanges: V2TrackedChangeCommentParams[];
  presentation?: CommittedReviewPresentation | null;
  reuseCatalog?: boolean;
  catalogVersion?: number;
};

type TrackedChangeIdentityCandidatesInput = {
  changeId?: string | null;
  importedId?: string | null;
  anchorKey?: string | null;
  canonicalId?: string | null;
  positionAliases?: readonly string[];
};

type TrackedChangeBatchIdentityIndex = {
  inUse: boolean;
  add: (comment: CommentModel) => void;
  aliasesFor: (comment: CommentModel) => string[];
  isCurrent: () => boolean;
  work: () => Record<string, number>;
  candidates: (input?: TrackedChangeIdentityCandidatesInput) => Set<CommentModel>;
};

type PendingCommentSelection = {
  source?: string | null;
  documentId?: unknown;
  page?: number;
  selectionBounds?: CommentSelectionParams['selectionBounds'];
  [key: string]: unknown;
};

type NewCommentInput = Omit<CommentInputParams, 'selection'> & {
  selection?: PendingCommentSelection;
  documentId?: unknown;
};

type AddCommentInput = {
  superdoc: CommentsStoreHost;
  comment: CommentModel;
  skipEditorUpdate?: boolean;
  broadcastChanges?: boolean;
  builtInAction?: boolean;
};

export type StoreMutationOutcome = V2CommentMutationOutcome & { comment?: CommentModel | null };

export type ReconcileResult = { added: CommentModel | null; dropped?: string; lifecycleUpdated?: number };

export type ReconcileCommentsInput = {
  superdoc?: CommentsStoreHost | null;
  adapter?: V2CommentsAdapter | null;
  documentId?: CommentId | null;
  items?: readonly unknown[] | null;
  preparedInputs?: CommentInputParams[] | null;
  completeThreadRoots?: ReadonlySet<string>;
  pruneStale: boolean;
  hydrationGeneration?: unknown;
};

type ReconcileTrackedChangesInput = {
  superdoc?: CommentsStoreHost | null;
  adapter?: V2TrackedChangesAdapter | null;
  documentId?: CommentId | null;
  items?: readonly unknown[] | null;
  pruneStale?: boolean;
  preparedParams?: (V2TrackedChangeCommentParams | null)[] | null;
  preparedPresentation?: CommittedReviewPresentation | null;
  previousPreparedPresentation?: CommittedReviewPresentation | null;
  liveIds?: Set<string> | null;
  liveAnchorKeys?: Set<string> | null;
  hydrationGeneration?: unknown;
  preserveDraft?: boolean;
};

type ApplyReviewWindowInput = {
  superdoc?: CommentsStoreHost | null;
  commentsAdapter?: unknown;
  trackedChangesAdapter?: unknown;
  documentId?: CommentId | null;
  commentItems?: readonly unknown[];
  trackedChangeItems?: readonly unknown[];
  preparedReview?: PreparedReview | null;
  requestedCommentIds?: readonly string[];
  requestedTrackedChangeIds?: readonly string[];
  unresolvedCommentIds?: readonly string[];
  trackedList?: { complete?: boolean; visibleWindowSource?: string } | null;
  sourceCoverageRevision?: string;
  evaluatedRevision?: string;
  patch?: (mutate: () => void) => void;
};

type RemappedPair = { from?: unknown; to?: unknown };

type TrackedChangeReplyTarget = {
  kind?: 'trackedChange';
  trackedChangeId?: unknown;
  story?: unknown;
  side?: TrackedChangeSideGroup;
};

type CommentsStoreConfig = {
  name?: string;
  readOnly?: boolean;
  allowResolve?: boolean;
  showResolved?: boolean;
  suppressInternalExternal?: boolean;
  comments?: CommentInputParams[];
};

const requireHost = (superdoc: CommentsStoreHost | null | undefined, action: string): CommentsStoreHost => {
  if (!superdoc) throw new TypeError(`${action} requires superdoc`);
  return superdoc;
};

const commentSelection = (editor: CommentsStoreHost['activeEditor']) => {
  const currentHost = () => editor?.host;
  const host = currentHost();
  const handles = host?.getHandles?.();
  const selection = handles?.selection;
  return {
    clear: () => selection?.clear?.(),
    get generation() {
      return selection?.selectionRequestGeneration?.bind(selection);
    },
    get sourceRevision() {
      return handles?.editing?.sourceRevision;
    },
    getLifetime: () => (currentHost() === host ? host?.getForegroundInteractionLifetime?.() : undefined),
  };
};

const PARENT_LINK_FIELDS: readonly (
  | 'trackedChangeThreadParentId'
  | 'trackedChangeParentId'
  | 'threadingParentCommentId'
  | 'parentCommentId'
)[] = ['trackedChangeThreadParentId', 'trackedChangeParentId', 'threadingParentCommentId', 'parentCommentId'];

const hasCommentParentId = (value: unknown): boolean => Boolean(normalizeCommentId(value));

const commentHasThreadParent = (comment: CommentModel): boolean =>
  hasCommentParentId(comment.parentCommentId) ||
  hasCommentParentId(comment.threadingParentCommentId) ||
  hasCommentParentId(trackedChangeThreadParentIdForComment(comment));

const isPresent = <Value>(value: Value): value is NonNullable<Value> => Boolean(value);

const errorDetail = (error: unknown): unknown =>
  (error == null ? undefined : Reflect.get(Object(error), 'message')) ?? String(error);

const commentActionHandler = (owner: CommentsStoreHost | null | undefined) => {
  const ui = owner?.config?.ui;
  const comments = ui ? ui.comments : undefined;
  return typeof comments === 'object' && typeof comments?.onAction === 'function' ? comments.onAction : undefined;
};

type CommentActionRunner = ReturnType<(typeof import('./helpers/comment-actions.js'))['createCommentActions']>;

export const useCommentsStore = defineStore('comments', () => {
  let commentActionRunner: Promise<CommentActionRunner> | undefined;
  const loadCommentActions = () =>
    (commentActionRunner ??= import('./helpers/comment-actions.js').then((module) => module.createCommentActions()));
  const runBuiltInCommentAction = (
    owner: CommentsStoreHost | null | undefined,
    adapter: Parameters<CommentActionRunner['run']>[2],
    proposal: Parameters<CommentActionRunner['run']>[3],
    operation: Parameters<CommentActionRunner['run']>[4],
    isCurrent: Parameters<CommentActionRunner['run']>[5] | undefined,
    draft?: object,
  ) => {
    const handler = commentActionHandler(owner);
    if (!handler || !isCurrent) return operation();
    return loadCommentActions().then(({ run }) =>
      run(
        handler,
        owner,
        adapter,
        proposal,
        operation,
        (phase) => commentActionHandler(owner) === handler && isCurrent(phase),
        draft,
      ),
    );
  };
  const superdocStore: CommentsSuperdocStore = useSuperdocStore();
  const findDocument = (documentId: unknown) =>
    typeof documentId === 'string' ? superdocStore.getDocument(documentId) : undefined;
  const defaultCommentsConfig = (): CommentsStoreConfig => ({
    name: 'comments',
    readOnly: false,
    allowResolve: true,
    showResolved: false,
  });
  const commentsConfig: CommentsStoreConfig = reactive(defaultCommentsConfig());
  const readOnlyMutationOutcome = () => ({ ok: false, reason: 'read-only-document' });
  const resolveDisabledOutcome = () => ({ ok: false, reason: 'resolve-disabled' });
  const resolveIsDisabled = () => commentsConfig.allowResolve === false;
  const commentsAreReadOnly = () => commentsConfig.readOnly === true;
  const trackedChangeDecisionDisabledReason = (superdoc: CommentsStoreHost | null | undefined) => {
    const allowDecisions = superdoc?.interactionConfig?.trackedChanges?.allowDecisions;
    if (allowDecisions === true) return null;
    if (allowDecisions === false) {
      return commentsAreReadOnly() ? 'read-only-document' : 'tracked-change-decisions-disabled';
    }
    return commentsAreReadOnly() ? 'read-only-document' : null;
  };
  const viewingVisibility = reactive({
    documentMode: 'editing',
    commentsVisible: false,
    trackChangesVisible: false,
  });

  const debounceTimers: Record<string, ReturnType<typeof setTimeout>> = {};
  const trackedChangeResolutionSnapshots = new WeakMap<CommentModel, TrackedChangeResolutionSnapshot>();
  let cachedTrackedChangeBatchIdentityIndex: {
    documentId: string | null;
    index: TrackedChangeBatchIdentityIndex;
  } | null = null;

  const isBenchmarkCommentsDebugEnabled = () => {
    if (typeof window === 'undefined') return false;
    return '__labsSuperDocV2BenchmarkDebug' in window;
  };

  const traceBenchmarkComments = (label: string, payload: Record<string, unknown> | null = null) => {
    if (!isBenchmarkCommentsDebugEnabled()) return;
    if (payload !== null) {
      console.debug('[SuperDoc][comments-store]', label, payload);
      return;
    }
    console.debug('[SuperDoc][comments-store]', label);
  };

  const COMMENT_EVENTS = comments_module_events;
  const hasSyncedCollaborationComments = ref(false);
  const commentsParentElement = ref<HTMLElement | null>(null);
  const hasInitializedLocations = ref(false);
  const activeComment = ref<string | null>(null);
  const caretActivatedCommentId = ref<string | null>(null);
  let resolvedCommentDismissedFromCaret: CommentModel | null = null;
  const isCommentsListVisible = ref(false);
  const commentsListActivatedCommentId = ref<string | null>(null);
  const commentActivationRevision = ref(0);
  const replyingCommentId = ref<string | null>(null);
  const isActiveCommentFromCaret = computed(
    () => activeComment.value !== null && activeComment.value === caretActivatedCommentId.value,
  );
  const isActiveCommentFromCommentsList = computed(
    () =>
      isCommentsListVisible.value &&
      activeComment.value !== null &&
      activeComment.value === commentsListActivatedCommentId.value,
  );
  const beginExplicitCommentActivation = (commentsListThreadId: string | null = null) => {
    caretActivatedCommentId.value = null;
    commentsListActivatedCommentId.value = commentsListThreadId;
    commentActivationRevision.value += 1;
  };
  const activeFloatingCommentInstanceId = ref<string | null>(null);
  const editingCommentId = ref<string | null>(null);
  const suppressInternalExternal = ref(true);
  const currentCommentText = ref('');
  const currentCommentMentions = ref<CommentMention[]>([]);
  let commentDraftRevision = 0;
  watch([currentCommentText, currentCommentMentions], () => commentDraftRevision++, { deep: true, flush: 'sync' });
  const commentsList = ref<CommentModel[]>([]);
  const reviewDirectoryList = shallowRef<CommentModel[]>([]);
  let priorTrackedChangeThreadIndex: ReturnType<typeof buildTrackedChangeThreadIndex<CommentModel>> = new Map();
  const trackedChangeThreadIndex = computed(() => {
    const next = buildTrackedChangeThreadIndex(commentsList.value, priorTrackedChangeThreadIndex);
    priorTrackedChangeThreadIndex = next;
    return next;
  });
  const getTrackedChangeThread = (parentComment: CommentModel | null | undefined): readonly CommentModel[] => {
    const id = parentComment?.commentId ?? null;
    return (id != null ? trackedChangeThreadIndex.value.get(id) : null) ?? (parentComment ? [parentComment] : []);
  };
  let priorTrackedChangeDecisionLinkIndex: ReturnType<typeof buildTrackedChangeDecisionLinkIndex<CommentModel>> =
    new Map();
  const trackedChangeDecisionLinkIndex = computed(() => {
    const next = buildTrackedChangeDecisionLinkIndex(commentsList.value, priorTrackedChangeDecisionLinkIndex);
    priorTrackedChangeDecisionLinkIndex = next;
    return next;
  });
  const isReviewDirectoryActive = ref(false);
  const isReviewDirectoryLoading = ref(false);
  const reviewAnalysisProgress = ref<{ done: number; total: number; stage: string | null } | null>(null);
  const editorCommentIds = ref<string[]>([]);
  const editorCommentPositions = ref<CommentPositions>({});
  const isCommentHighlighted = ref(false);

  const floatingCommentsOffset = ref(0);
  const committedReviewPresentations = shallowRef<Record<string, CommittedReviewPresentation | undefined>>({});
  const skipSelectionUpdate = ref(false);
  const isFloatingCommentsReady = ref(false);
  const generalCommentIds = ref<string[]>([]);
  const instantSidebarAlignmentTargetY = ref<number | null>(null);
  const instantSidebarAlignmentThreadId = ref<string | null>(null);
  const instantSidebarAlignmentInstanceId = ref<string | null>(null);

  const pendingComment = ref<CommentModel | null>(null);
  const hasCommentDraft = computed(() =>
    Boolean(
      pendingComment.value ||
      editingCommentId.value ||
      replyingCommentId.value ||
      currentCommentText.value ||
      currentCommentMentions.value.length,
    ),
  );
  watch(
    [activeComment, pendingComment, editingCommentId, replyingCommentId, currentCommentText, currentCommentMentions],
    () => commentActivationRevision.value++,
    { deep: true, flush: 'sync' },
  );
  watch(
    [commentsList, hasCommentDraft, commentsAreReadOnly],
    ([rows, drafting, readOnly]) => {
      const interrupted = interruptedReplies.get(superdocStore);
      if (interrupted && (drafting || readOnly || !rows.includes(interrupted.thread))) {
        interruptedReplies.delete(superdocStore);
      }
    },
    { flush: 'sync' },
  );
  const pendingV2CommentTarget = shallowRef<unknown>(null);
  let pendingCapture: { snapshot: SelectionInfo | null; isCurrent: () => boolean } | null = null;
  let pendingCommentRequest = 0;
  const isViewingMode = computed(() => viewingVisibility.documentMode === 'viewing');

  const shouldRenderReviewInViewing = computed(() => {
    if (!isViewingMode.value) return true;
    return viewingVisibility.commentsVisible || viewingVisibility.trackChangesVisible;
  });

  const v2CommentsAdapter = shallowRef<V2CommentsAdapter | null>(null);
  const setV2CommentsAdapter = (adapter: unknown) => {
    const next = isV2CommentsAdapter(adapter) ? adapter : null;
    if (v2CommentsAdapter.value !== next) {
      pendingCommentRequest += 1;
      interruptedReplies.delete(superdocStore);
    }
    v2CommentsAdapter.value = next;
  };
  const getV2CommentsAdapter = (superdoc: CommentsStoreHost | null | undefined): V2CommentsAdapter | null => {
    const fromFacade = superdoc?.activeEditor?.v2Comments;
    if (isV2CommentsAdapter(fromFacade)) return fromFacade;
    return v2CommentsAdapter.value;
  };
  const isV2EditorActive = (superdoc: CommentsStoreHost | null | undefined) =>
    superdoc?.activeEditor?.editorVersion === 2 || v2CommentsAdapter.value !== null;

  const v2TrackedChangesAdapter = shallowRef<V2TrackedChangesAdapter | null>(null);
  const setV2TrackedChangesAdapter = (adapter: unknown) => {
    cachedTrackedChangeBatchIdentityIndex = null;
    v2TrackedChangesAdapter.value = isV2TrackedChangesAdapter(adapter) ? adapter : null;
  };
  const getV2TrackedChangesAdapter = (
    superdoc: CommentsStoreHost | null | undefined,
  ): V2TrackedChangesAdapter | null => {
    const fromFacade = superdoc?.activeEditor?.v2TrackedChanges;
    if (isV2TrackedChangesAdapter(fromFacade)) return fromFacade;
    return v2TrackedChangesAdapter.value;
  };
  const init = (config: CommentsStoreConfig = {}) => {
    const updatedConfig = { ...commentsConfig, ...config };
    Object.assign(commentsConfig, updatedConfig);

    suppressInternalExternal.value = commentsConfig.suppressInternalExternal || false;

    if (config.comments && config.comments.length) {
      commentsList.value = config.comments?.map((c) => useComment(c)) || [];
    }
  };

  const { getComment, getThreadParent, getCommentPositionKey, getCommentAliasIds, resolveCommentPositionEntry } =
    createCommentIdentity({
      getComments: () => commentsList.value,
      getReviewDirectory: () => reviewDirectoryList.value,
      getPositions: () => editorCommentPositions.value,
    });

  const clearResolvedMetadata = (comment: CommentModel | null | undefined) => {
    if (!comment) return;
    if (
      comment.resolvedTime != null ||
      comment.resolvedById != null ||
      comment.resolvedByEmail != null ||
      comment.resolvedByName != null
    ) {
      trackedChangeResolutionSnapshots.set(comment, {
        resolvedTime: comment.resolvedTime ?? null,
        resolvedById: comment.resolvedById ?? null,
        resolvedByEmail: comment.resolvedByEmail ?? null,
        resolvedByName: comment.resolvedByName ?? null,
        trackedChangeDecision: comment.trackedChangeDecision ?? null,
      });
    }
    comment.resolvedTime = null;
    comment.resolvedById = null;
    comment.resolvedByEmail = null;
    comment.resolvedByName = null;
    comment.trackedChangeDecision = null;
  };

  const getCommentEventPayload = (comment: CommentModel) =>
    typeof comment?.getValues === 'function' ? comment.getValues() : { ...comment };

  const getDeletedCommentChanges = (
    sources: readonly (Pick<CommentIdentity, 'commentId' | 'importedId'> | null | undefined)[],
    fileId: string | null | undefined,
  ) => {
    const commentId = [...sources.map((source) => source?.commentId), ...sources.map((source) => source?.importedId)]
      .map(normalizeCommentId)
      .find(Boolean);
    return commentId ? [{ key: 'deleted', commentId, fileId }] : [];
  };

  const isEditorBackedComment = (comment: CommentModel | null | undefined) => {
    const source = comment?.selection?.source;
    if (source == null) return true;
    return source === DOCUMENT_EDITOR_SELECTION_SOURCE;
  };

  const isTrackedChangeThread = (comment: CommentModel | null | undefined) =>
    Boolean(comment?.trackedChange) || Boolean(trackedChangeThreadParentIdForComment(comment));

  const syncResolvedCommentsWithDocument = () => {
    if (v2CommentsAdapter.value) return 0;
    const docPositions = editorCommentPositions.value || {};
    const activeKeys = new Set(Object.keys(docPositions));
    if (!activeKeys.size) return 0;

    let changed = 0;
    commentsList.value.forEach((comment) => {
      if (!isEditorBackedComment(comment) || isTrackedChangeThread(comment)) return;

      const { key } = resolveCommentPositionEntry(comment);
      if (!key) return;

      const hasActiveAnchor = activeKeys.has(String(key));
      if (hasActiveAnchor && comment.resolvedTime != null) {
        clearResolvedMetadata(comment);
        changed += 1;
      }
    });

    return changed;
  };

  watch(editorCommentPositions, () => {
    syncResolvedCommentsWithDocument();
  });

  watch(
    commentsList,
    () => {
      canonicalizeActiveCommentAlias();
      syncResolvedCommentsWithDocument();
    },
    { deep: false },
  );

  const getCommentPosition = (commentOrId: CommentModel | string | null | undefined) => {
    return resolveCommentPositionEntry(commentOrId).entry ?? null;
  };

  const isThreadVisible = (comment: CommentModel) => {
    if (!isViewingMode.value) return true;
    const parent = getThreadParent(comment);
    if (!parent && comment?.parentCommentId) return false;
    const isTrackedChange = Boolean(parent?.trackedChange) || Boolean(trackedChangeThreadParentIdForComment(comment));
    return isTrackedChange ? viewingVisibility.trackChangesVisible : viewingVisibility.commentsVisible;
  };

  const setActiveComment = (superdoc: CommentsStoreHost | null | undefined, id: string | null | undefined) => {
    beginExplicitCommentActivation();
    const v2Adapter = getV2CommentsAdapter(superdoc);

    if (id === undefined || id === null) {
      clearActiveCommentSelection();
      if (v2Adapter) void v2Adapter.setActiveComment(null);
      return;
    }

    resolvedCommentDismissedFromCaret = null;
    const comment = getComment(id);
    if (!comment) {
      return;
    }

    activeComment.value = comment.commentId;
    syncActiveFloatingInstanceWithComment(comment.commentId);
    if (v2Adapter) void v2Adapter.setActiveComment(comment.commentId);
  };

  const handleTrackedChangeUpdate = ({
    superdoc,
    params,
    broadcastChanges = true,
    trackedChangeIdentityIndex = null,
    preserveDraft = false,
  }: {
    superdoc: CommentsStoreHost | null | undefined;
    params: V2TrackedChangeCommentParams;
    broadcastChanges?: boolean;
    trackedChangeIdentityIndex?: TrackedChangeBatchIdentityIndex | null;
    preserveDraft?: boolean;
  }) => {
    const span = startInteractionSpan('store.trackedChanges.handleUpdate', 'store-reconciliation', {
      event: params?.event ?? null,
      changeId: params?.changeId ?? null,
      documentId: params?.documentId ?? null,
    });
    try {
      const {
        event,
        changeId,
        trackedChangeText,
        trackedChangeType,
        trackedChangeDisplayType,
        semanticColorKey,
        semanticColor,
        deletedText,
        trackedChangeLabel,
        trackedChangeLabelMessage,
        trackedChangeDetailLines,
        trackedChangeImagePreview,
        customAttributes,
        authorId,
        authorEmail,
        authorImage,
        date,
        author: authorName,
        importedAuthor,
        documentId,
        coords,
        trackedChangeStory,
        trackedChangeStoryKind,
        trackedChangeStoryLabel,
        trackedChangeAnchorKey,
        trackedChangeCanonicalId,
        trackedChangePositionAliases,
        importedId,
      } = params;
      const normalizedChangeId = changeId != null ? String(changeId) : null;
      const normalizedTrackedChangeCanonicalId =
        trackedChangeCanonicalId != null ? String(trackedChangeCanonicalId) : null;
      const hasTrackedChangePositionAliases = Object.prototype.hasOwnProperty.call(
        params,
        'trackedChangePositionAliases',
      );
      const normalizedTrackedChangePositionAliases = hasTrackedChangePositionAliases
        ? normalizeTrackedChangePositionAliases(trackedChangePositionAliases)
        : undefined;
      const hasImportedId = Object.prototype.hasOwnProperty.call(params, 'importedId');
      const hasCustomAttributes = Object.prototype.hasOwnProperty.call(params, 'customAttributes');
      const normalizedCustomAttributes = hasCustomAttributes
        ? normalizeTrackedChangeCustomAttributes(customAttributes)
        : undefined;
      const normalizedImportedId = hasImportedId ? (importedId != null ? String(importedId) : null) : undefined;
      const normalizedDocumentId = documentId != null ? String(documentId) : null;

      const hasStoryMetadata =
        trackedChangeStory !== undefined ||
        trackedChangeStoryKind !== undefined ||
        trackedChangeStoryLabel !== undefined ||
        trackedChangeAnchorKey !== undefined;
      const normalizedTrackedChangeStory = hasStoryMetadata ? (trackedChangeStory ?? null) : BODY_TRACKED_CHANGE_STORY;
      const normalizedTrackedChangeStoryKind = hasStoryMetadata ? (trackedChangeStoryKind ?? null) : 'body';
      const normalizedTrackedChangeStoryLabel =
        hasStoryMetadata && trackedChangeStoryLabel !== undefined ? trackedChangeStoryLabel : '';
      const normalizedTrackedChangeAnchorKey =
        trackedChangeAnchorKey !== undefined
          ? (trackedChangeAnchorKey ?? null)
          : hasStoryMetadata
            ? null
            : buildBodyTrackedChangeAnchorKey(normalizedChangeId);
      const normalizedTrackedChangeLabel =
        typeof trackedChangeLabel === 'string' && trackedChangeLabel.length > 0 ? trackedChangeLabel : null;
      const normalizedTrackedChangeLabelMessage = normalizeTrackedChangeLabelMessage(trackedChangeLabelMessage);
      const normalizedTrackedChangeDetailLines = normalizeTrackedChangeDetailLines(trackedChangeDetailLines);
      const normalizedTrackedChangeImagePreview = normalizeTrackedChangeImagePreview(trackedChangeImagePreview);

      const hasDraft =
        preserveDraft &&
        (pendingComment.value !== null || currentCommentText.value !== '' || currentCommentMentions.value.length > 0);
      const comment = getPendingComment({
        documentId,
        ...(hasDraft ? { commentText: '' } : {}),
        commentId: normalizedChangeId ?? undefined,
        trackedChange: true,
        trackedChangeText,
        trackedChangeType,
        trackedChangeDisplayType,
        semanticColorKey,
        semanticColor,
        deletedText,
        trackedChangeLabel: normalizedTrackedChangeLabel,
        trackedChangeLabelMessage: normalizedTrackedChangeLabelMessage,
        trackedChangeDetailLines: normalizedTrackedChangeDetailLines,
        trackedChangeImagePreview: normalizedTrackedChangeImagePreview,
        ...(hasCustomAttributes ? { customAttributes: normalizedCustomAttributes } : {}),
        createdTime: date,
        creatorId: authorId ?? null,
        creatorName: authorName,
        creatorEmail: authorEmail,
        creatorImage: authorImage,
        isInternal: false,
        importedAuthor,
        ...(hasImportedId ? { importedId: normalizedImportedId } : {}),
        trackedChangeStory: normalizedTrackedChangeStory,
        trackedChangeStoryKind: normalizedTrackedChangeStoryKind,
        trackedChangeStoryLabel: normalizedTrackedChangeStoryLabel,
        trackedChangeAnchorKey: normalizedTrackedChangeAnchorKey,
        trackedChangeCanonicalId: normalizedTrackedChangeCanonicalId,
        ...(hasTrackedChangePositionAliases
          ? { trackedChangePositionAliases: normalizedTrackedChangePositionAliases }
          : {}),
        selection: {
          source: DOCUMENT_EDITOR_SELECTION_SOURCE,
          selectionBounds: coords,
        },
      });

      const findTrackedChangeById = () => {
        const normalizedAnchorKey =
          normalizedTrackedChangeAnchorKey != null ? String(normalizedTrackedChangeAnchorKey) : null;
        if (!normalizedChangeId) return null;
        const incomingStoryKey = getTrackedChangeStoryKey(comment);

        const matchesId = (trackedComment: CommentModel | null | undefined) => {
          if (!trackedComment) return false;
          const commentAnchorKey =
            trackedComment.trackedChangeAnchorKey != null ? String(trackedComment.trackedChangeAnchorKey) : null;
          const commentId = trackedComment.commentId != null ? String(trackedComment.commentId) : null;
          const importedId = trackedComment.importedId != null ? String(trackedComment.importedId) : null;
          const commentCanonicalId =
            trackedComment.trackedChangeCanonicalId != null ? String(trackedComment.trackedChangeCanonicalId) : null;
          if (
            normalizedTrackedChangeCanonicalId &&
            commentCanonicalId &&
            normalizedTrackedChangeCanonicalId !== commentCanonicalId
          ) {
            return false;
          }
          const hasCompatibleStory = trackedChangeStoryKeysAreCompatible(
            getTrackedChangeStoryKey(trackedComment),
            incomingStoryKey,
          );
          const commentAliasIds = hasCompatibleStory
            ? (trackedChangeIdentityIndex?.aliasesFor?.(trackedComment) ?? getCommentAliasIds(trackedComment))
            : [];
          if (hasCompatibleStory && commentAliasIds.includes(normalizedChangeId)) return true;
          const incomingAliasIds = new Set(normalizedTrackedChangePositionAliases ?? []);
          if (
            hasCompatibleStory &&
            incomingAliasIds.size > 0 &&
            [commentId, importedId, commentCanonicalId, commentAnchorKey, ...commentAliasIds].some(
              (id) => id != null && incomingAliasIds.has(id),
            )
          ) {
            return true;
          }

          const hasSyntheticSideIdentity =
            (normalizedTrackedChangeCanonicalId && normalizedTrackedChangeCanonicalId !== normalizedChangeId) ||
            (commentCanonicalId && commentCanonicalId !== commentId);
          if (hasCompatibleStory && commentId === normalizedChangeId) return true;
          if (
            hasCompatibleStory &&
            !hasSyntheticSideIdentity &&
            (importedId === normalizedChangeId ||
              (normalizedImportedId !== undefined &&
                normalizedImportedId != null &&
                importedId === normalizedImportedId))
          ) {
            return true;
          }
          if (hasSyntheticSideIdentity) return false;

          if (normalizedAnchorKey && commentAnchorKey) {
            return commentAnchorKey === normalizedAnchorKey;
          }
          return false;
        };

        if (trackedChangeIdentityIndex) {
          const candidates = trackedChangeIdentityIndex.candidates({
            changeId: normalizedChangeId,
            importedId: normalizedImportedId,
            anchorKey: normalizedAnchorKey,
            canonicalId: normalizedTrackedChangeCanonicalId,
            positionAliases: normalizedTrackedChangePositionAliases,
          });
          for (const trackedComment of candidates) {
            if (
              matchesId(trackedComment) &&
              (!normalizedDocumentId || belongsToTrackedChangeSyncDocument(trackedComment, normalizedDocumentId))
            ) {
              return trackedComment;
            }
          }
          return null;
        }

        if (normalizedDocumentId) {
          return commentsList.value.find(
            (trackedComment) =>
              matchesId(trackedComment) && belongsToTrackedChangeSyncDocument(trackedComment, normalizedDocumentId),
          );
        }

        return commentsList.value.find(matchesId);
      };

      const emitTrackedChangeEvent = (event: SyncedCommentsUpdateEvent) => {
        if (!broadcastChanges) return;
        syncCommentsToClients(requireHost(superdoc, 'handleTrackedChangeUpdate'), event);
        debounceEmit(changeId, event, superdoc);
      };

      const setIfChanged = (target: Record<string, unknown> | null | undefined, key: string, value: unknown) => {
        if (target?.[key] == null && value == null) return false;
        if (!target || shallowEqual(target[key], value)) return false;
        target[key] = value;
        return true;
      };

      const applyStoryMetadata = (target: CommentModel | null | undefined) => {
        if (!target) return false;
        let didChange = false;
        if (normalizedTrackedChangeStory !== undefined && normalizedTrackedChangeStory !== null) {
          didChange = setIfChanged(target, 'trackedChangeStory', normalizedTrackedChangeStory) || didChange;
        }
        if (normalizedTrackedChangeStoryKind !== undefined && normalizedTrackedChangeStoryKind !== null) {
          didChange = setIfChanged(target, 'trackedChangeStoryKind', normalizedTrackedChangeStoryKind) || didChange;
        }
        if (normalizedTrackedChangeStoryLabel !== undefined && normalizedTrackedChangeStoryLabel !== '') {
          didChange = setIfChanged(target, 'trackedChangeStoryLabel', normalizedTrackedChangeStoryLabel) || didChange;
        }
        if (normalizedTrackedChangeAnchorKey !== undefined && normalizedTrackedChangeAnchorKey !== null) {
          didChange = setIfChanged(target, 'trackedChangeAnchorKey', normalizedTrackedChangeAnchorKey) || didChange;
        }
        return didChange;
      };

      const applyChangedFields = (target: CommentModel) => {
        const fields: Record<string, unknown> = {
          trackedChangeText: trackedChangeText ?? null,
          trackedChangeType: trackedChangeType ?? null,
          trackedChangeDisplayType: trackedChangeDisplayType ?? null,
          semanticColorKey: semanticColorKey ?? null,
          semanticColor: semanticColor ?? null,
          deletedText: deletedText ?? null,
          trackedChangeLabel: normalizedTrackedChangeLabel,
          trackedChangeImagePreview: normalizedTrackedChangeImagePreview,
          trackedChangeCanonicalId: normalizedTrackedChangeCanonicalId,
          creatorId: authorId ?? null,
          creatorName: authorName ?? null,
          creatorEmail: authorEmail ?? null,
          creatorImage: authorImage ?? null,
          createdTime: date ?? null,
        };
        if (hasImportedId) {
          fields.importedId = normalizedImportedId;
        }
        if (hasTrackedChangePositionAliases) {
          const targetIdentityIds = new Set(
            [
              target?.commentId,
              target?.importedId,
              target?.trackedChangeCanonicalId,
              target?.trackedChangeAnchorKey,
              ...getCommentAliasIds(target),
            ]
              .map((id) => normalizeCommentId(id))
              .filter(isPresent),
          );
          const incomingAliases = normalizedTrackedChangePositionAliases ?? [];
          const retainsCurrentIdentity = incomingAliases.some((alias) => targetIdentityIds.has(alias));
          fields.trackedChangePositionAliases = retainsCurrentIdentity
            ? normalizeTrackedChangePositionAliases([
                ...(Array.isArray(target?.trackedChangePositionAliases) ? target.trackedChangePositionAliases : []),
                ...incomingAliases,
              ])
            : incomingAliases;
        }

        let didChange = false;
        for (const [key, value] of Object.entries(fields)) {
          didChange = setIfChanged(target, key, value) || didChange;
        }
        if (
          target &&
          !trackedChangeLabelMessageEqual(target.trackedChangeLabelMessage, normalizedTrackedChangeLabelMessage)
        ) {
          target.trackedChangeLabelMessage = normalizedTrackedChangeLabelMessage;
          didChange = true;
        }
        if (
          target &&
          !(target.trackedChangeDetailLines == null && normalizedTrackedChangeDetailLines == null) &&
          !trackedChangeDetailLinesEqual(target.trackedChangeDetailLines, normalizedTrackedChangeDetailLines)
        ) {
          target.trackedChangeDetailLines = normalizedTrackedChangeDetailLines;
          didChange = true;
        }
        if (
          hasCustomAttributes &&
          target &&
          !trackedChangeCustomAttributesEqual(target.customAttributes, normalizedCustomAttributes)
        ) {
          target.customAttributes = normalizedCustomAttributes ?? null;
          didChange = true;
        }
        return applyStoryMetadata(target) || didChange;
      };

      const updateExistingTrackedChange = (trackedComment: CommentModel) => {
        const wasResolved = Boolean(
          isCommentResolved(trackedComment) ||
          trackedComment.resolvedById ||
          trackedComment.resolvedByEmail ||
          trackedComment.resolvedByName,
        );
        if (wasResolved) clearResolvedMetadata(trackedComment);
        return applyChangedFields(trackedComment) || wasResolved;
      };

      if (event === 'add') {
        const existing = findTrackedChangeById();
        if (existing) {
          if (!updateExistingTrackedChange(existing)) return;
          trackedChangeIdentityIndex?.add(existing);

          const emitData = {
            type: COMMENT_EVENTS.UPDATE,
            comment: getCommentEventPayload(existing),
          };

          emitTrackedChangeEvent(emitData);
          return;
        }
        void addHydratedComment({
          superdoc: requireHost(superdoc, 'handleTrackedChangeUpdate'),
          comment,
          broadcastChanges,
          preserveDraft: hasDraft,
        });
        trackedChangeIdentityIndex?.add(comment);
      } else if (event === 'update') {
        const existingTrackedChange = findTrackedChangeById();
        if (!existingTrackedChange) return;
        if (!updateExistingTrackedChange(existingTrackedChange)) return;
        trackedChangeIdentityIndex?.add(existingTrackedChange);

        const emitData = {
          type: COMMENT_EVENTS.UPDATE,
          comment: getCommentEventPayload(existingTrackedChange),
        };

        emitTrackedChangeEvent(emitData);
      } else if (event === 'resolve') {
        const existingTrackedChange = findTrackedChangeById();
        const resolveArgs = {
          id: params.resolvedById ?? superdoc?.user?.id ?? null,
          email: params.resolvedByEmail ?? superdoc?.user?.email ?? null,
          name: params.resolvedByName ?? superdoc?.user?.name ?? null,
          decision: params.decision ?? undefined,
          superdoc,
        };

        if (existingTrackedChange && !isCommentResolved(existingTrackedChange)) {
          existingTrackedChange.resolveComment({
            ...resolveArgs,
            superdoc: requireHost(superdoc, 'handleTrackedChangeUpdate'),
            reconciliationToken: COMMENT_RECONCILIATION_TOKEN,
          });
        }
      }
    } finally {
      endInteractionSpan(span);
    }
  };

  const requestInstantSidebarAlignment = (
    targetY: number | null = null,
    threadId: string | null = null,
    instanceId: string | null = null,
  ) => {
    const hasTargetY = Number.isFinite(targetY);
    instantSidebarAlignmentTargetY.value = hasTargetY ? targetY : null;
    instantSidebarAlignmentThreadId.value = hasTargetY && threadId != null ? String(threadId) : null;
    const resolvedInstanceId = instanceId ?? threadId;
    instantSidebarAlignmentInstanceId.value =
      hasTargetY && resolvedInstanceId != null ? String(resolvedInstanceId) : null;
  };

  const peekInstantSidebarAlignment = () => {
    const targetY = instantSidebarAlignmentTargetY.value;
    return Number.isFinite(targetY) ? targetY : null;
  };

  const clearInstantSidebarAlignment = () => {
    instantSidebarAlignmentTargetY.value = null;
    instantSidebarAlignmentThreadId.value = null;
    instantSidebarAlignmentInstanceId.value = null;
  };

  const debounceEmit = (
    commentId: CommentId | null | undefined,
    event: CommentsUpdateEvent,
    superdoc: CommentsStoreHost | null | undefined,
    delay = 1000,
  ) => {
    const timerKey = String(commentId);
    if (debounceTimers[timerKey]) {
      clearTimeout(debounceTimers[timerKey]);
    }

    debounceTimers[timerKey] = setTimeout(() => {
      if (superdoc) {
        superdoc.emit('comments-update', event);
      }
      delete debounceTimers[timerKey];
    }, delay);
  };

  const showAddComment = (superdoc: CommentsStoreHost, targetClientY: number | null = null) => {
    beginExplicitCommentActivation();
    const request = ++pendingCommentRequest;
    const editor = superdoc?.activeEditor;
    const v2Adapter = getV2CommentsAdapter(superdoc);
    const ownsRequest = () => pendingCommentRequest === request;
    const emitPending = (snapshot: SelectionInfo | null) => {
      if (!ownsRequest()) return;
      superdoc.emit('comments-update', {
        type: COMMENT_EVENTS.PENDING,
        pendingSelection: superdoc?.activeEditor === editor && isPlainObject(snapshot) ? snapshot : null,
      });
    };

    if (v2Adapter) {
      const cap = v2Adapter.getCapabilityState?.();
      if (cap && cap.canWrite === false) return { ok: false, reason: cap.reason };

      const document = editor?.doc;
      const sameDocument = () =>
        superdoc.activeEditor === editor && editor?.doc === document && getV2CommentsAdapter(superdoc) === v2Adapter;
      const publishText = Boolean(commentActionHandler(superdoc));
      let selectionSnapshot: SelectionInfo | null = null;
      return Promise.resolve(
        v2Adapter.captureCurrentSelection?.({
          includeText: true,
          retainPendingComment: !publishText,
          beforeReady: (snapshot: SelectionInfo) => {
            selectionSnapshot = structuredClone(snapshot);
            if (sameDocument()) {
              const pendingSelection = { ...snapshot };
              if (!publishText) delete pendingSelection.text;
              emitPending(pendingSelection);
            }
          },
        }),
      )
        .then((capture) => {
          if (!ownsRequest()) return { ok: false, reason: 'pending-comment-superseded' };
          if (!sameDocument()) return { ok: false, reason: 'document-replaced' };
          if (!capture?.ok)
            return { ok: false, reason: capture?.reason ?? 'editing-range-required', detail: capture?.detail };
          pendingV2CommentTarget.value = capture.target ?? null;
          pendingCapture = { snapshot: selectionSnapshot, isCurrent: sameDocument };
          const docId = v2Adapter.documentId ?? superdoc?.activeEditor?.options?.documentId ?? null;
          pendingComment.value = getPendingComment({
            selection: {
              source: DOCUMENT_EDITOR_SELECTION_SOURCE,
              documentId: docId,
              page: 1,
              selectionBounds: {},
            },
            documentId: docId,
            parentCommentId: null,
          });
          if (!superdoc.config.isInternal) pendingComment.value.isInternal = false;
          requestInstantSidebarAlignment(targetClientY, 'pending');
          setActiveFloatingCommentInstance(null);
          activeComment.value = pendingComment.value.commentId;
          return { ok: true };
        })
        .catch((err) => ({ ok: false, reason: 'selection-capture-failed', detail: errorDetail(err) }));
    }

    const pendingSelection = getPendingSelectionSnapshot(superdoc, superdocStore.activeSelection);
    if (!isThenable(pendingSelection)) emitPending(pendingSelection);

    const showLegacyPending = (selection: PendingCommentSelection) => {
      selection.selectionBounds = { ...selection.selectionBounds };

      if (superdocStore.selectionPosition?.source && superdocStore.selectionPosition.source !== 'pdf') {
        superdocStore.selectionPosition.source = null;
      }

      pendingComment.value = getPendingComment({ selection, documentId: selection.documentId, parentCommentId: null });
      if (!superdoc.config.isInternal) pendingComment.value.isInternal = false;

      if (
        pendingComment.value.selection.source === DOCUMENT_EDITOR_SELECTION_SOURCE &&
        superdocStore.selectionPosition
      ) {
        superdocStore.selectionPosition.source = DOCUMENT_EDITOR_SELECTION_SOURCE;
      }

      requestInstantSidebarAlignment(targetClientY, 'pending');
      setActiveFloatingCommentInstance(null);
      activeComment.value = pendingComment.value.commentId;
      return { ok: true };
    };
    if (isThenable(pendingSelection)) {
      const selection: PendingCommentSelection = { ...superdocStore.activeSelection };
      selection.selectionBounds = { ...selection.selectionBounds };
      return Promise.resolve(pendingSelection).then((snapshot) => {
        if (!ownsRequest()) return { ok: false, reason: 'pending-comment-superseded' };
        emitPending(snapshot);
        if (!ownsRequest()) return { ok: false, reason: 'pending-comment-superseded' };
        return superdoc?.activeEditor === editor
          ? showLegacyPending(selection)
          : { ok: false, reason: 'document-replaced' };
      });
    }
    return ownsRequest()
      ? showLegacyPending({ ...superdocStore.activeSelection })
      : { ok: false, reason: 'pending-comment-superseded' };
  };

  const getGroupedComments = computed(() =>
    groupCommittedComments(commentsList.value, committedReviewPresentations.value, isThreadVisible),
  );
  const getGroupedReviewDirectory = computed(() => groupComments(reviewDirectoryList.value, isThreadVisible));

  const hasOpenTrackedChanges = computed(() => hasOpenTrackedChange(getGroupedComments.value));

  const documentsWithConverations = computed(() => {
    return superdocStore.documents;
  });

  const getConfig = computed(() => {
    return commentsConfig;
  });

  const getPendingComment = ({ selection, documentId, parentCommentId, ...options }: NewCommentInput) => {
    return _getNewcomment({ selection, documentId, parentCommentId, ...options });
  };

  const _getNewcomment = ({ selection, documentId, parentCommentId, ...options }: NewCommentInput) => {
    let activeDocument;
    if (documentId) activeDocument = findDocument(documentId);
    else if (selection) activeDocument = findDocument(selection.documentId);

    if (!activeDocument) activeDocument = superdocStore.documents[0];

    return useComment({
      fileId: activeDocument.id,
      fileType: activeDocument.type,
      parentCommentId,
      creatorId: superdocStore.user.id,
      creatorEmail: superdocStore.user.email,
      creatorName: superdocStore.user.name,
      creatorImage: superdocStore.user.image,
      commentText: currentCommentText.value,
      selection,
      ...options,
    });
  };

  const resetPendingCommentState = (superdoc: CommentsStoreHost | null | undefined, clearViewingSelection = true) => {
    const hadPending = !!pendingComment.value;
    currentCommentText.value = '';
    currentCommentMentions.value = [];
    pendingComment.value = null;
    pendingV2CommentTarget.value = null;
    pendingCapture = null;
    superdocStore.selectionPosition = null;

    if (hadPending) {
      clearActiveCommentSelection();
    }

    if (isV2EditorActive(superdoc)) {
      if (hadPending && clearViewingSelection && isViewingMode.value) {
        try {
          commentSelection(superdoc?.activeEditor).clear();
        } catch {}
      }
    }
  };

  const removePendingComment = (superdoc: CommentsStoreHost | null | undefined) => {
    pendingCommentRequest += 1;
    resetPendingCommentState(superdoc);
  };

  const cancelPendingCommentRequest = () => {
    pendingCommentRequest += 1;
  };

  const getV2CreatedComment = ({
    outcome,
    reconciled,
    documentId,
  }: {
    outcome: V2CommentMutationOutcome | null | undefined;
    reconciled: { added?: CommentModel | null } | null | undefined;
    documentId: CommentId | null | undefined;
  }) => {
    const createdId = normalizeCommentId(outcome?.createdCommentId);
    if (!createdId) return reconciled?.added ?? null;
    return (
      commentsList.value.find(
        (row) =>
          String(row.commentId) === createdId && (documentId == null || String(row.fileId) === String(documentId)),
      ) ?? null
    );
  };

  const addCommentInternal = ({
    superdoc,
    comment,
    skipEditorUpdate = false,
    broadcastChanges = true,
    isHydration = false,
    preserveDraft = false,
    builtInAction = false,
  }: AddCommentInput & { isHydration?: boolean; preserveDraft?: boolean }) => {
    if (commentsAreReadOnly() && !isHydration) {
      return readOnlyMutationOutcome();
    }

    const v2Adapter = !skipEditorUpdate && !isHydration ? getV2CommentsAdapter(superdoc) : null;
    if (v2Adapter && !comment.trackedChange) {
      const pendingDraft = pendingComment.value;
      const draftRevision = commentDraftRevision;
      const draftActiveComment = activeComment.value;
      const draftActiveInstance = activeFloatingCommentInstanceId.value;
      const submittedPendingRequest = pendingCommentRequest;
      const text = normalizeV2CommentDraftText(pendingDraft ? currentCommentText.value : commentBodyAsHtml(comment));
      const mentions = pendingComment.value ? currentCommentMentions.value : (comment.mentions ?? []);
      const target = pendingComment.value ? pendingV2CommentTarget.value : null;
      const parentCommentId = comment.parentCommentId
        ? String(comment.parentCommentId)
        : pendingComment.value
          ? null
          : null;
      const invocation = (async () => {
        try {
          const handler =
            builtInAction && pendingDraft && !parentCommentId ? commentActionHandler(superdoc) : undefined;
          if (handler) {
            const snapshot = pendingCapture?.snapshot ?? null;
            const { create } = await loadCommentActions();
            return await create(
              handler,
              superdoc,
              v2Adapter,
              snapshot,
              target,
              text,
              mentions,
              () =>
                commentActionHandler(superdoc) === handler &&
                !commentsAreReadOnly() &&
                getV2CommentsAdapter(superdoc) === v2Adapter &&
                pendingCommentRequest === submittedPendingRequest &&
                pendingComment.value === pendingDraft &&
                commentDraftRevision === draftRevision,
              pendingDraft,
            );
          }
          const body = { text, ...(mentions.length ? { mentions } : {}) };
          if (parentCommentId) return await v2Adapter.reply({ ...body, parentCommentId });
          const capture = pendingCapture;
          const original = capture?.snapshot;
          if (pendingDraft && capture && !capture.isCurrent()) return { ok: false, reason: 'document-replaced' };
          const outcome = await v2Adapter.commitPendingComment({ ...body, target });
          if (
            !builtInAction ||
            !original?.text ||
            outcome.ok ||
            outcome.committed ||
            outcome.reason !== 'receipt-failure' ||
            outcome.code !== 'PRECONDITION_FAILED'
          )
            return outcome;

          const originalRange = getPendingCommentRange(original, target);
          if (
            !originalRange ||
            commentsAreReadOnly() ||
            !capture?.isCurrent() ||
            pendingCommentRequest !== submittedPendingRequest ||
            pendingComment.value !== pendingDraft ||
            commentDraftRevision !== draftRevision
          )
            return outcome;
          return await v2Adapter.commitPendingComment({ ...body, ...originalRange, rebasePendingComment: true });
        } catch (err) {
          return { ok: false, reason: 'adapter-threw', detail: errorDetail(err) };
        }
      })();
      return invocation.then((outcome) => {
        if (!isCurrentV2CommentsAdapter(v2Adapter)) {
          return { ok: false, reason: 'adapter-stale' };
        }
        if (!outcome?.ok) {
          if (broadcastChanges) {
            superdoc.emit('comments-update', {
              type: COMMENT_EVENTS.PENDING,
              rejected: true,
              reason: outcome?.reason ?? 'v2-create-failed',
              ...(outcome?.committed ? { committed: true } : {}),
            });
          }
          return outcome;
        }
        const ownsActiveDraftBeforeReconcile =
          activeComment.value === draftActiveComment && activeFloatingCommentInstanceId.value === draftActiveInstance;
        const reconciled = reconcileCommentsFromV2({
          superdoc,
          adapter: v2Adapter,
          documentId: v2Adapter.documentId,
          items: outcome.items,
          pruneStale: outcome.complete !== false,
        });
        const created = getV2CreatedComment({ outcome, reconciled, documentId: v2Adapter.documentId });
        const createdId = created?.commentId ?? null;
        const createdIsActive = createdId !== null && activeComment.value === createdId;
        const createdInstance = createdIsActive ? activeFloatingCommentInstanceId.value : null;
        const ownsSubmittedRequest = pendingCommentRequest === submittedPendingRequest;
        const reconciliationClearedActiveDraft =
          ownsActiveDraftBeforeReconcile &&
          activeComment.value === null &&
          activeFloatingCommentInstanceId.value === null;
        const ownsPendingDraft =
          pendingDraft !== null &&
          pendingComment.value === pendingDraft &&
          commentDraftRevision === draftRevision &&
          (createdIsActive ||
            reconciliationClearedActiveDraft ||
            (activeComment.value === draftActiveComment &&
              activeFloatingCommentInstanceId.value === draftActiveInstance));
        if (ownsPendingDraft) {
          if (ownsSubmittedRequest) removePendingComment(superdoc);
          else resetPendingCommentState(superdoc, false);
        }
        if (ownsPendingDraft && ownsSubmittedRequest && createdId) {
          setActiveComment(superdoc, createdId);
          setActiveFloatingCommentInstance(createdInstance ?? createdId);
        }
        if (broadcastChanges) {
          superdoc.emit('comments-update', {
            type: COMMENT_EVENTS.ADD,
            comment: created?.getValues?.() ?? null,
          });
        }
        return { ok: true, comment: created };
      });
    }

    const activeId = activeComment.value;
    const parent = toRaw(commentsList.value).find((c) => unref(c.commentId) === activeId);
    let parentComment = parent ? reactive(parent) : undefined;
    if (!parentComment) parentComment = comment;

    const newComment = useComment(comment.getValues());

    const usesDraft = Boolean(pendingComment.value) && !preserveDraft;
    const text = usesDraft ? currentCommentText.value : comment.commentText;
    if (text === '') {
      newComment.commentText = '';
      newComment.mentions = [];
    } else if (!usesDraft && newComment.commentFormat === 'text') {
      newComment.commentText = text;
    } else {
      newComment.setText({ text, suppressUpdate: true });
    }
    if (!preserveDraft)
      newComment.selection.source = pendingComment.value?.selection?.source ?? newComment.selection.source;

    if (parentComment) {
      const isParentInternal = parentComment.isInternal;
      newComment.isInternal = isParentInternal;
    }

    if (!superdoc.config.isInternal) newComment.isInternal = false;

    commentsList.value.push(newComment);

    const hadPendingComment = !preserveDraft && !!pendingComment.value;
    if (!isHydration || hadPendingComment) removePendingComment(superdoc);
    if (hadPendingComment) {
      activeComment.value = newComment.commentId;
      setActiveFloatingCommentInstance(newComment.commentId);
    }

    const event = { type: COMMENT_EVENTS.ADD, comment: newComment.getValues() };

    if (broadcastChanges) {
      syncCommentsToClients(superdoc, event);

      superdoc.emit('comments-update', event);
    }
    return { ok: true, comment: newComment };
  };

  const addComment = ({
    superdoc,
    comment,
    skipEditorUpdate = false,
    broadcastChanges = true,
    builtInAction,
  }: AddCommentInput) => addCommentInternal({ superdoc, comment, skipEditorUpdate, broadcastChanges, builtInAction });

  const addHydratedComment = ({
    superdoc,
    comment,
    skipEditorUpdate = false,
    broadcastChanges = true,
    preserveDraft = false,
  }: AddCommentInput & { preserveDraft?: boolean }) =>
    addCommentInternal({ superdoc, comment, skipEditorUpdate, broadcastChanges, isHydration: true, preserveDraft });

  const deleteComment = ({
    commentId: commentIdToDelete,
    superdoc,
    builtInAction = false,
    isCurrent,
  }: {
    commentId: string | null | undefined;
    superdoc: CommentsStoreHost;
    builtInAction?: boolean;
    isCurrent?: (phase?: 'confirm-handled') => boolean;
  }) => {
    if (isCurrent && !isCurrent()) return Promise.resolve({ ok: false, reason: 'comment-action-superseded' });
    if (commentsAreReadOnly()) return Promise.resolve(readOnlyMutationOutcome());

    const commentIndex = commentsList.value.findIndex((c) => c.commentId === commentIdToDelete);
    const comment = commentsList.value[commentIndex];
    if (!comment) {
      return Promise.resolve({ ok: false, reason: 'comment-not-found' });
    }
    const { commentId, importedId } = comment;
    const { fileId } = comment;

    const v2Adapter = getV2CommentsAdapter(superdoc);
    if (v2Adapter && !comment.trackedChange) {
      const editor = superdoc.activeEditor;
      const editorDoc = editor?.doc;
      const isDeleteCurrent = (phase?: 'confirm-handled') =>
        !commentsAreReadOnly() &&
        superdoc.activeEditor === editor &&
        editor?.doc === editorDoc &&
        getV2CommentsAdapter(superdoc) === v2Adapter &&
        (!isCurrent || isCurrent(phase));
      let deletedSelection: Awaited<ReturnType<typeof captureDeletedCommentSelection>> = null;
      const invocation = (async () => {
        try {
          if (builtInAction && commentId != null) {
            if (!commentHasThreadParent(comment)) {
              deletedSelection = await captureDeletedCommentSelection(
                superdoc,
                v2Adapter,
                String(commentId),
                () => getV2CommentsAdapter(superdoc) === v2Adapter && isCurrentV2CommentsAdapter(v2Adapter),
                commentSelection,
              ).catch(() => null);
            }
            if (!isDeleteCurrent()) return { ok: false, reason: 'comment-action-superseded' };
            return await runBuiltInCommentAction(
              superdoc,
              v2Adapter,
              { type: 'delete', commentId: String(commentId) },
              async () => {
                await deletedSelection?.refresh();
                if (!isDeleteCurrent()) return { ok: false, reason: 'comment-action-superseded' };
                return v2Adapter.delete({ commentId });
              },
              isDeleteCurrent,
            );
          }
          return await v2Adapter.delete({ commentId });
        } catch (err) {
          return { ok: false, reason: 'adapter-threw', detail: errorDetail(err) };
        }
      })();
      return invocation
        .then(async (outcome) => {
          if (!isCurrentV2CommentsAdapter(v2Adapter)) {
            return { ok: false, reason: 'adapter-stale' };
          }
          if (!outcome?.ok) {
            superdoc.emit('comments-update', {
              type: COMMENT_EVENTS.DELETED,
              rejected: true,
              comment: comment.getValues(),
              reason: outcome?.reason ?? 'v2-delete-failed',
              ...(outcome?.code !== undefined ? { code: outcome.code } : {}),
              ...(outcome?.detail !== undefined ? { detail: outcome.detail } : {}),
              ...(outcome?.committed ? { committed: true } : {}),
            });
            return outcome;
          }
          const { pruneRemovedCommentThread } = await import('./helpers/comment-mutation.js');
          if (!isCurrentV2CommentsAdapter(v2Adapter)) return { ok: false, reason: 'adapter-stale' };
          const pruned = pruneRemovedCommentThread(
            commentsList.value,
            outcome.removedCommentIds,
            commentId,
            importedId,
            normalizeCommentId,
          );
          if (pruned) {
            commentsList.value = pruned.rows;
            if (pruned.ids.has(normalizeCommentId(activeComment.value) ?? '')) clearActiveCommentSelection();
          } else {
            reconcileCommentsFromV2({
              superdoc,
              adapter: v2Adapter,
              documentId: v2Adapter.documentId ?? fileId,
              items: outcome.items ?? [],
              pruneStale: outcome.complete !== false,
            });
          }
          const payload = comment.getValues();
          superdoc.emit('comments-update', {
            type: COMMENT_EVENTS.DELETED,
            comment: payload,
            changes: getDeletedCommentChanges([{ commentId, importedId }, payload], fileId),
          });
          await deletedSelection?.apply();
          return { ok: true };
        })
        .finally(() => deletedSelection?.dispose());
    }

    commentsList.value.splice(commentIndex, 1);

    const childCommentIds = commentsList.value
      .filter((c) => c.parentCommentId === commentId)
      .map((c) => c.commentId || c.importedId);
    commentsList.value = commentsList.value.filter((c) => !childCommentIds.includes(c.commentId));

    if (activeComment.value === commentId || childCommentIds.includes(activeComment.value)) {
      clearActiveCommentSelection();
    }

    const payload = comment.getValues();
    const event = {
      type: COMMENT_EVENTS.DELETED,
      comment: payload,
      changes: getDeletedCommentChanges([{ commentId, importedId }, payload], fileId),
    };

    superdoc.emit('comments-update', event);
    syncCommentsToClients(superdoc, event);
    return Promise.resolve({ ok: true });
  };

  const dropCommentsFromMutationImpact = ({
    superdoc,
    documentId,
    removedIds,
  }: {
    superdoc?: CommentsStoreHost | null | undefined;
    documentId?: CommentId | null;
    removedIds?: Iterable<unknown> | null;
  } = {}) => {
    const seedIds = new Set(
      [...(removedIds instanceof Set ? removedIds : (removedIds ?? []))]
        .map((id) => normalizeCommentId(id))
        .filter(isPresent),
    );
    if (!seedIds.size) return { ok: true, removedIds: [] };

    const normalizedDocumentId = documentId != null ? String(documentId) : null;
    const belongsToDocument = (comment: CommentModel) => {
      if (normalizedDocumentId == null) return true;
      const fid = comment?.fileId != null ? String(comment.fileId) : null;
      if (fid == null) return true;
      return fid === normalizedDocumentId;
    };
    const isDroppableCommentRow = (comment: CommentModel) => {
      if (!comment || comment.trackedChange === true || isV2SyntheticTrackedChangeRow(comment)) return false;
      return belongsToDocument(comment);
    };

    const droppedIds = new Set(seedIds);
    let added = true;
    while (added) {
      added = false;
      for (const row of commentsList.value) {
        if (!isDroppableCommentRow(row)) continue;
        const aliases = getCommentAliasIds(row);
        const alreadyDropped = aliases.some((alias) => droppedIds.has(alias));
        const parentDropped =
          droppedIds.has(normalizeCommentId(row?.parentCommentId) ?? '') ||
          droppedIds.has(normalizeCommentId(row?.threadingParentCommentId) ?? '');
        if (!alreadyDropped && !parentDropped) continue;
        for (const alias of aliases) {
          if (droppedIds.has(alias)) continue;
          droppedIds.add(alias);
          added = true;
        }
      }
    }

    const previous = [...commentsList.value];
    commentsList.value = commentsList.value.filter((row) => {
      if (!isDroppableCommentRow(row)) return true;
      return !getCommentAliasIds(row).some((alias) => droppedIds.has(alias));
    });
    const removedComments = previous.filter((comment) => !commentsList.value.includes(comment));
    if (removedComments.length === 0) return { ok: true, removedIds: [] };

    const activeId = normalizeCommentId(activeComment.value);
    if (activeId && droppedIds.has(activeId)) clearActiveCommentSelection();

    const adapter = getV2CommentsAdapter(superdoc);
    removedComments.forEach((comment) => {
      const payload = typeof comment.getValues === 'function' ? comment.getValues() : comment;
      if (isCurrentV2CommentsAdapter(adapter) && adapter.isPendingCommentCreation?.(payload?.commentId)) return;
      const event = {
        type: COMMENT_EVENTS.DELETED,
        comment: payload,
        changes: getDeletedCommentChanges([payload, comment], payload?.fileId),
      };
      superdoc?.emit?.('comments-update', event);
    });
    return { ok: true, removedIds: [...droppedIds] };
  };

  const runV2CommentMutation = async ({
    operation,
    ...input
  }: Parameters<(typeof import('./helpers/comment-mutation.js'))['settleV2CommentMutation']>[0] & {
    operation: () => Promise<V2CommentMutationOutcome>;
  }) => {
    let outcome: V2CommentMutationOutcome;
    try {
      outcome = await operation();
    } catch (err) {
      outcome = { ok: false, reason: 'adapter-threw', detail: errorDetail(err) };
    }
    const { settleV2CommentMutation } = await import('./helpers/comment-mutation.js');
    return settleV2CommentMutation(input, outcome, {
      comments: commentsList.value,
      isCommentResolved,
      isV2SyntheticTrackedChangeRow,
      normalizeCommentId,
      isCurrent: isCurrentV2CommentsAdapter,
      reconcile: reconcileCommentsFromV2,
    });
  };

  const trackedChangeDirectoryComment = (params: V2TrackedChangeCommentParams | null) => {
    if (!params || params.event === 'omit' || params.changeId == null) return null;
    return getPendingComment({
      documentId: params.documentId,
      commentId: String(params.changeId),
      trackedChange: true,
      trackedChangeText: params.trackedChangeText,
      trackedChangeType: params.trackedChangeType,
      trackedChangeDisplayType: params.trackedChangeDisplayType,
      semanticColorKey: params.semanticColorKey,
      semanticColor: params.semanticColor,
      deletedText: params.deletedText,
      trackedChangeLabel:
        typeof params.trackedChangeLabel === 'string' && params.trackedChangeLabel.length > 0
          ? params.trackedChangeLabel
          : null,
      trackedChangeLabelMessage: normalizeTrackedChangeLabelMessage(params.trackedChangeLabelMessage),
      trackedChangeDetailLines: normalizeTrackedChangeDetailLines(params.trackedChangeDetailLines),
      trackedChangeImagePreview: normalizeTrackedChangeImagePreview(params.trackedChangeImagePreview),
      ...(Object.prototype.hasOwnProperty.call(params, 'customAttributes')
        ? { customAttributes: normalizeTrackedChangeCustomAttributes(params.customAttributes) }
        : {}),
      createdTime: params.date,
      creatorId: params.authorId ?? null,
      creatorName: params.author,
      creatorEmail: params.authorEmail,
      creatorImage: params.authorImage,
      isInternal: false,
      importedAuthor: params.importedAuthor,
      ...(Object.prototype.hasOwnProperty.call(params, 'importedId')
        ? { importedId: params.importedId != null ? String(params.importedId) : null }
        : {}),
      trackedChangeStory: params.trackedChangeStory ?? null,
      trackedChangeStoryKind: params.trackedChangeStoryKind ?? null,
      trackedChangeStoryLabel: params.trackedChangeStoryLabel ?? '',
      trackedChangeAnchorKey: params.trackedChangeAnchorKey ?? null,
      trackedChangeCanonicalId: params.trackedChangeCanonicalId ?? null,
      trackedChangePositionAliases: normalizeTrackedChangePositionAliases(params.trackedChangePositionAliases),
      selection: {
        source: DOCUMENT_EDITOR_SELECTION_SOURCE,
        selectionBounds: params.coords ?? null,
      },
    });
  };

  const setReviewDirectoryFromV2 = ({
    superdoc,
    commentItems = [],
    trackedChangeItems = [],
  }: {
    superdoc?: CommentsStoreHost | null | undefined;
    commentItems?: readonly unknown[];
    trackedChangeItems?: readonly unknown[];
  } = {}) => {
    const commentsAdapter = getV2CommentsAdapter(superdoc);
    const trackedChangesAdapter = getV2TrackedChangesAdapter(superdoc);
    if (
      !commentsAdapter ||
      !trackedChangesAdapter ||
      typeof commentsAdapter.mapV2CommentToUseCommentInput !== 'function' ||
      typeof trackedChangesAdapter.mapV2TrackedChangeToCommentParams !== 'function'
    ) {
      reviewDirectoryList.value = [];
      return { ok: false, reason: 'adapter-unavailable' };
    }

    const documentId =
      superdoc?.activeEditor?.documentId ??
      superdoc?.activeEditor?.options?.documentId ??
      commentsAdapter.documentId ??
      trackedChangesAdapter.documentId ??
      null;
    const document = documentId != null ? superdocStore.getDocument(String(documentId)) : null;
    const mappedCommentInputs = commentItems
      .filter((item) => !isSyntheticTrackedChangeCommentLaneItem(item))
      .map((item) =>
        commentsAdapter.mapV2CommentToUseCommentInput(item, {
          fileId: documentId,
          fileType: document?.type ?? null,
        }),
      )
      .filter(isPresent);
    const trackedParentBySidecarId = new Map();
    for (const input of mappedCommentInputs) {
      if (
        input.trackedChange !== true &&
        input.trackedChangeThreadParentId &&
        !input.parentCommentId &&
        isBlankCommentBody(input)
      ) {
        trackedParentBySidecarId.set(String(input.commentId), String(input.trackedChangeThreadParentId));
      }
    }
    const commentRows = mappedCommentInputs
      .filter((input) => !trackedParentBySidecarId.has(String(input.commentId)))
      .map((input) => {
        const trackedParent = input.parentCommentId
          ? trackedParentBySidecarId.get(String(input.parentCommentId))
          : null;
        if (trackedParent) {
          input.threadingParentCommentId = trackedParent;
          input.trackedChangeThreadParentId ??= trackedParent;
        }
        return useComment(input);
      });
    const trackedRows = trackedChangeItems
      .map((item) => trackedChangesAdapter.mapV2TrackedChangeToCommentParams(item))
      .map((params) => trackedChangeDirectoryComment(params))
      .filter(isPresent);

    reviewDirectoryList.value = [...commentRows, ...trackedRows];
    return { ok: true, count: reviewDirectoryList.value.length };
  };

  const clearReviewDirectory = () => {
    reviewDirectoryList.value = [];
  };

  const replyCommentV2 = async ({
    superdoc,
    parentCommentId,
    text,
    mentions = [],
    trackedChangeTarget,
    actionIsCurrent,
    actionDraft,
  }: {
    superdoc?: CommentsStoreHost | null | undefined;
    parentCommentId?: string | null;
    text?: string;
    mentions?: CommentMention[];
    trackedChangeTarget?: TrackedChangeReplyTarget;
    actionIsCurrent?: () => boolean;
    actionDraft?: object;
  } = {}): Promise<StoreMutationOutcome> => {
    if (commentsAreReadOnly()) return readOnlyMutationOutcome();

    const v2Adapter = getV2CommentsAdapter(superdoc);
    if (!v2Adapter) return { ok: false, reason: 'v2-comments-adapter-missing' };

    const normalizedParent = parentCommentId != null ? String(parentCommentId) : null;
    if (!normalizedParent) return { ok: false, reason: 'parent-comment-id-missing' };
    const plainText = normalizeV2CommentDraftText(text);
    if (plainText.trim().length === 0) {
      return { ok: false, reason: 'comment-text-empty' };
    }

    let normalizedTrackedChangeTarget: TrackedChangeCommentTarget | null = null;
    if (trackedChangeTarget != null) {
      const trackedChangeId =
        trackedChangeTarget?.trackedChangeId != null ? String(trackedChangeTarget.trackedChangeId) : null;
      if (!trackedChangeId) return { ok: false, reason: 'tracked-change-id-missing' };
      if (trackedChangeId !== normalizedParent) {
        return { ok: false, reason: 'tracked-change-target-mismatch' };
      }
      const story = cloneV2TrackedChangeStory(trackedChangeTarget.story);
      normalizedTrackedChangeTarget = {
        kind: 'trackedChange',
        trackedChangeId,
        ...(trackedChangeTarget.side != null ? { side: trackedChangeTarget.side } : {}),
        ...(isStoryLocator(story) ? { story } : {}),
      };
    }

    const parent = commentsList.value.find(
      (c) =>
        String(c.commentId) === normalizedParent ||
        (c.trackedChange === true && String(c.trackedChangeCanonicalId) === normalizedParent),
    );
    const fileId = parent?.fileId ?? v2Adapter.documentId ?? null;

    const reply = async () => {
      const replyOutcome = await v2Adapter.reply({
        parentCommentId: normalizedParent,
        text: plainText,
        ...(mentions.length ? { mentions } : {}),
      });
      if (replyOutcome?.ok || replyOutcome?.code !== 'TARGET_NOT_FOUND' || !normalizedTrackedChangeTarget) {
        return replyOutcome;
      }
      if (actionIsCurrent && commentActionHandler(superdoc) && !actionIsCurrent()) {
        return { ok: false, reason: 'comment-action-superseded' };
      }
      return v2Adapter.commitPendingComment({
        text: plainText,
        target: normalizedTrackedChangeTarget,
        ...(mentions.length ? { mentions } : {}),
      });
    };
    return runV2CommentMutation({
      superdoc,
      adapter: v2Adapter,
      fileId,
      operation: () =>
        runBuiltInCommentAction(
          superdoc,
          v2Adapter,
          {
            type: 'reply',
            parentCommentId: normalizedParent,
            text: plainText,
            mentions,
            ...(normalizedTrackedChangeTarget ? { trackedChangeTarget: normalizedTrackedChangeTarget } : {}),
          },
          reply,
          actionIsCurrent &&
            (() => !commentsAreReadOnly() && getV2CommentsAdapter(superdoc) === v2Adapter && actionIsCurrent()),
          actionDraft,
        ),
      eventType: COMMENT_EVENTS.ADD,
      rejectionFallbackReason: 'v2-reply-failed',
      rejectionEventExtras: parent ? { comment: getCommentEventPayload(parent) } : {},
      successEventBuilder: ({ outcome, reconciled }) => ({
        type: COMMENT_EVENTS.ADD,
        comment: getV2CreatedComment({ outcome, reconciled, documentId: v2Adapter.documentId })?.getValues?.() ?? null,
      }),
    });
  };

  const editCommentV2 = async ({
    superdoc,
    commentId,
    text,
    actionIsCurrent,
    actionDraft,
  }: {
    superdoc?: CommentsStoreHost | null | undefined;
    commentId?: string | null;
    text?: string;
    actionIsCurrent?: () => boolean;
    actionDraft?: object;
  } = {}): Promise<StoreMutationOutcome> => {
    if (commentsAreReadOnly()) return readOnlyMutationOutcome();

    const v2Adapter = getV2CommentsAdapter(superdoc);
    if (!v2Adapter) return { ok: false, reason: 'v2-comments-adapter-missing' };

    const id = commentId != null ? String(commentId) : null;
    if (!id) return { ok: false, reason: 'comment-id-missing' };
    const plainText = normalizeV2CommentDraftText(text);
    if (plainText.trim().length === 0) {
      return { ok: false, reason: 'comment-text-empty' };
    }

    const existing = commentsList.value.find((c) => String(c.commentId) === id);
    const fileId = existing?.fileId ?? v2Adapter.documentId ?? null;

    return runV2CommentMutation({
      superdoc,
      adapter: v2Adapter,
      fileId,
      operation: () =>
        runBuiltInCommentAction(
          superdoc,
          v2Adapter,
          { type: 'edit', commentId: id, text: plainText },
          () => v2Adapter.edit({ commentId: id, text: plainText }),
          actionIsCurrent &&
            (() => !commentsAreReadOnly() && getV2CommentsAdapter(superdoc) === v2Adapter && actionIsCurrent()),
          actionDraft,
        ),
      eventType: COMMENT_EVENTS.UPDATE,
      rejectionFallbackReason: 'v2-edit-failed',
      rejectionEventExtras: existing
        ? { comment: getCommentEventPayload(existing), changes: [{ key: 'text', value: plainText }] }
        : {},
      successEventBuilder: () => {
        const refreshed = commentsList.value.find((c) => String(c.commentId) === id) ?? existing;
        if (!refreshed) return null;
        return {
          type: COMMENT_EVENTS.UPDATE,
          comment: getCommentEventPayload(refreshed),
          changes: [{ key: 'text', value: refreshed.commentText ?? plainText }],
        };
      },
    });
  };

  const localResolutions = new WeakSet<CommentModel>();
  const resolveCommentV2 = async ({
    superdoc,
    commentId,
  }: {
    superdoc?: CommentsStoreHost | null | undefined;
    commentId?: string | null;
  } = {}): Promise<StoreMutationOutcome> => {
    if (commentsAreReadOnly()) return readOnlyMutationOutcome();
    if (resolveIsDisabled()) return resolveDisabledOutcome();

    const v2Adapter = getV2CommentsAdapter(superdoc);
    if (!v2Adapter) return { ok: false, reason: 'v2-comments-adapter-missing' };

    const id = commentId != null ? String(commentId) : null;
    if (!id) return { ok: false, reason: 'comment-id-missing' };

    const existing = commentsList.value.find((c) => String(c.commentId) === id);
    const fileId = existing?.fileId ?? v2Adapter.documentId ?? null;

    if (existing) localResolutions.add(existing);
    const result = await runV2CommentMutation({
      superdoc,
      adapter: v2Adapter,
      fileId,
      operation: () => v2Adapter.resolve({ commentId: id }),
      eventType: COMMENT_EVENTS.RESOLVED,
      rejectionFallbackReason: 'v2-resolve-failed',
      rejectionEventExtras: existing ? { comment: getCommentEventPayload(existing) } : {},
      lifecycle: { commentId: id, operation: 'resolve' },
      successEventBuilder: () => {
        const refreshed = commentsList.value.find((c) => String(c.commentId) === id) ?? existing;
        if (!refreshed) return null;
        return {
          type: COMMENT_EVENTS.RESOLVED,
          comment: getCommentEventPayload(refreshed),
        };
      },
    }).finally(() => {
      if (existing) localResolutions.delete(existing);
    });

    if (result?.ok) {
      const refreshed = commentsList.value.find((c) => String(c.commentId) === id);
      const isResolved = isCommentResolved(refreshed);
      const activeKey = activeComment.value != null ? String(activeComment.value) : null;
      if (isResolved && activeKey === id) {
        resolvedCommentDismissedFromCaret = refreshed ?? null;
        clearActiveCommentSelection();
      }
    }

    return result;
  };

  const reopenCommentV2 = async ({
    superdoc,
    commentId,
  }: {
    superdoc?: CommentsStoreHost | null | undefined;
    commentId?: string | null;
  } = {}): Promise<StoreMutationOutcome> => {
    if (commentsAreReadOnly()) return readOnlyMutationOutcome();
    if (resolveIsDisabled()) return resolveDisabledOutcome();

    const v2Adapter = getV2CommentsAdapter(superdoc);
    if (!v2Adapter) return { ok: false, reason: 'v2-comments-adapter-missing' };

    const id = commentId != null ? String(commentId) : null;
    if (!id) return { ok: false, reason: 'comment-id-missing' };

    const existing = commentsList.value.find((c) => String(c.commentId) === id);
    const fileId = existing?.fileId ?? v2Adapter.documentId ?? null;

    return runV2CommentMutation({
      superdoc,
      adapter: v2Adapter,
      fileId,
      operation: () => v2Adapter.reopen({ commentId: id }),
      eventType: COMMENT_EVENTS.UPDATE,
      rejectionFallbackReason: 'v2-reopen-failed',
      rejectionEventExtras: existing
        ? { comment: getCommentEventPayload(existing), changes: [{ key: 'resolvedTime', value: null }] }
        : {},
      lifecycle: { commentId: id, operation: 'reopen' },
      successEventBuilder: () => {
        const refreshed = commentsList.value.find((c) => String(c.commentId) === id);
        if (!refreshed || isCommentResolved(refreshed)) return null;
        return {
          type: COMMENT_EVENTS.UPDATE,
          comment: getCommentEventPayload(refreshed),
          changes: [{ key: 'resolvedTime', value: null }],
        };
      },
    });
  };

  const isCurrentV2CommentsAdapter = (adapter: unknown): adapter is V2CommentsAdapter => {
    if (!adapter) return false;
    return v2CommentsAdapter.value === adapter;
  };
  const isCurrentV2TrackedChangesAdapter = (adapter: unknown): adapter is V2TrackedChangesAdapter => {
    if (!adapter) return false;
    return v2TrackedChangesAdapter.value === adapter;
  };

  const reviewPresentationIdentityIds = (row: CommentModel) =>
    new Set(
      [
        ...getCommentAliasIds(row),
        row?.commentId,
        row?.importedId,
        row?.trackedChangeCanonicalId,
        row?.trackedChangeAnchorKey,
        row?.parentCommentId,
        row?.threadingParentCommentId,
        row?.trackedChangeParentId,
        row?.trackedChangeThreadParentId,
      ]
        .map((value) => normalizeCommentId(value))
        .filter(isPresent),
    );

  const boundReviewPresentationRows = ({ documentId, visibleIds }: { documentId: string; visibleIds: Set<string> }) => {
    const currentRows = commentsList.value;
    if (
      currentRows.every((row) => {
        if (!belongsToTrackedChangeSyncDocument(row, documentId)) return true;
        const id = normalizeCommentId(row.commentId);
        return Boolean(id && visibleIds.has(id));
      })
    )
      return;
    const identityIdsByRow = new Map<CommentModel, Set<string>>();
    const identityIdsFor = (row: CommentModel) => {
      let ids = identityIdsByRow.get(row);
      if (!ids) {
        ids = reviewPresentationIdentityIds(row);
        identityIdsByRow.set(row, ids);
      }
      return ids;
    };
    const retainedIds = new Set(
      [
        ...visibleIds,
        interruptedReplies.get(superdocStore)?.threadId,
        activeComment.value,
        activeFloatingCommentInstanceId.value,
        editingCommentId.value,
        pendingComment.value?.commentId,
        instantSidebarAlignmentThreadId.value,
        instantSidebarAlignmentInstanceId.value,
      ]
        .map((value) => normalizeCommentId(value))
        .filter(isPresent),
    );

    let changed = true;
    while (changed) {
      changed = false;
      for (const row of currentRows) {
        if (!belongsToTrackedChangeSyncDocument(row, documentId)) continue;
        const ids = identityIdsFor(row);
        if (![...ids].some((id) => retainedIds.has(id))) continue;
        for (const id of ids) {
          if (retainedIds.has(id)) continue;
          retainedIds.add(id);
          changed = true;
        }
      }
    }

    const nextRows = currentRows.filter((row) => {
      if (!belongsToTrackedChangeSyncDocument(row, documentId)) return true;
      if (row === pendingComment.value) return true;
      return [...identityIdsFor(row)].some((id) => retainedIds.has(id));
    });
    if (nextRows.length !== currentRows.length) commentsList.value = nextRows;
  };

  const applyReviewWindowFromV2 = ({
    superdoc,
    commentsAdapter,
    trackedChangesAdapter,
    documentId,
    commentItems,
    trackedChangeItems,
    preparedReview,
    requestedCommentIds,
    requestedTrackedChangeIds,
    unresolvedCommentIds,
    trackedList,
    sourceCoverageRevision,
    evaluatedRevision,
    patch,
  }: ApplyReviewWindowInput = {}) =>
    withInteractionSpan(
      'store.reviewWindow.apply',
      'store-reconciliation',
      {
        commentItemCount: Array.isArray(commentItems) ? commentItems.length : null,
        trackedItemCount: Array.isArray(trackedChangeItems) ? trackedChangeItems.length : null,
      },
      () => {
        if (!isCurrentV2CommentsAdapter(commentsAdapter)) {
          return { ok: false, reason: 'comments-adapter-stale' };
        }
        if (!isCurrentV2TrackedChangesAdapter(trackedChangesAdapter)) {
          return { ok: false, reason: 'tracked-changes-adapter-stale' };
        }
        const normalizedDocumentId = documentId != null ? String(documentId) : null;
        const activeDocumentId =
          superdoc?.activeEditor?.documentId ?? superdoc?.activeEditor?.options?.documentId ?? null;
        if (!normalizedDocumentId) return { ok: false, reason: 'document-mismatch' };
        for (const candidate of [commentsAdapter.documentId, trackedChangesAdapter.documentId, activeDocumentId]) {
          if (candidate == null || String(candidate) !== normalizedDocumentId) {
            return { ok: false, reason: 'document-mismatch' };
          }
        }
        if (
          preparedReview &&
          (!Array.isArray(preparedReview.comments) ||
            !Array.isArray(preparedReview.trackedChanges) ||
            preparedReview.comments.length > 4096 ||
            preparedReview.trackedChanges.length > 4096)
        )
          return { ok: false, reason: 'items-invalid' };
        if (!Array.isArray(commentItems) || !Array.isArray(trackedChangeItems)) {
          return { ok: false, reason: 'items-invalid' };
        }
        if (trackedList?.complete !== false || trackedList?.visibleWindowSource !== 'visible-window') {
          return { ok: false, reason: 'tracked-list-not-partial-visible-window' };
        }
        if (preparedReview?.reuseCatalog === true && committedReviewPresentations.value[normalizedDocumentId]) {
          const previous = committedReviewPresentations.value[normalizedDocumentId];
          const next = preparedReview.presentation;
          const catalogVersion = preparedReview.catalogVersion ?? Number.NaN;
          if (
            !next ||
            !Number.isSafeInteger(catalogVersion) ||
            catalogVersion < 1 ||
            (previous.catalogVersion ?? 0) > catalogVersion ||
            next.catalogVersion !== preparedReview.catalogVersion ||
            previous.coordinate?.documentEpoch !== next.coordinate?.documentEpoch ||
            previous.coordinate?.mountId !== next.coordinate?.mountId ||
            next.coordinate?.reviewVersion <= previous.coordinate?.reviewVersion ||
            next.coordinate?.commitSequence < previous.coordinate?.commitSequence
          ) {
            return { ok: false, reason: 'review-catalog-stale' };
          }
          if (typeof patch !== 'function') return { ok: false, reason: 'patch-missing' };
          if (previous.catalogVersion === preparedReview.catalogVersion) {
            if (
              next.unchanged === true &&
              next.fontRevision === previous.fontRevision &&
              next.epoch === previous.epoch &&
              next.baseVersion === previous.version &&
              next.version === next.baseVersion + 1
            ) {
              previous.version = next.version;
              previous.coordinate = next.coordinate;
              previous.readPaintOrigin = next.readPaintOrigin;
              previous.readFontRevision = next.readFontRevision;
              previous.updateContext = next.updateContext;
              return { ok: true, geometryOnly: true };
            }
            patch(() => {
              committedReviewPresentations.value = {
                ...committedReviewPresentations.value,
                [normalizedDocumentId]: next,
              };
            });
            return { ok: true, geometryOnly: true };
          }
        }
        if (
          typeof commentsAdapter.mapV2CommentToUseCommentInput !== 'function' ||
          typeof trackedChangesAdapter.mapV2TrackedChangeToCommentParams !== 'function'
        ) {
          return { ok: false, reason: 'adapter-mapper-missing' };
        }

        const presentation = preparedReview?.presentation;
        const previousPresentation = committedReviewPresentations.value[normalizedDocumentId];
        if (
          preparedReview?.catalogVersion == null &&
          presentation?.unchanged === true &&
          previousPresentation &&
          presentation.fontRevision === previousPresentation.fontRevision &&
          presentation.epoch === previousPresentation.epoch &&
          presentation.baseVersion === previousPresentation.version &&
          presentation.version === presentation.baseVersion + 1
        ) {
          previousPresentation.version = presentation.version;
          previousPresentation.coordinate = presentation.coordinate;
          previousPresentation.readPaintOrigin = presentation.readPaintOrigin;
          previousPresentation.readFontRevision = presentation.readFontRevision;
          previousPresentation.updateContext = presentation.updateContext;
          return {
            ok: true,
            commentItems: preparedReview?.comments.length,
            trackedItems: preparedReview?.trackedChanges.length,
          };
        }

        let effectiveCommentItems = commentItems;
        if (!preparedReview && typeof commentsAdapter.seedReviewCatalog === 'function') {
          const seeded = commentsAdapter.seedReviewCatalog(commentItems, {
            sourceCoverageRevision,
            evaluatedRevision,
          });
          if (seeded?.ok !== true) return { ok: false, reason: seeded?.reason ?? 'comment-catalog-seed-failed' };
          const selected = commentsAdapter.selectVisibleReviewComments?.();
          if (
            !isThenable(selected) &&
            selected?.ok === true &&
            Array.isArray(selected.items) &&
            (!Array.isArray(selected.unresolvedIds) || selected.unresolvedIds.length === 0)
          ) {
            effectiveCommentItems = selected.items;
          }
        }

        const document = normalizedDocumentId ? superdocStore.getDocument(normalizedDocumentId) : null;
        const fileType = document?.type ?? null;
        let preparedInputs;
        let preparedParams;
        try {
          preparedInputs = preparedReview
            ? preparedReview.comments.map((input) => ({
                ...input,
                fileId: normalizedDocumentId,
                fileType,
                selection: { ...input.selection, documentId: normalizedDocumentId },
              }))
            : effectiveCommentItems
                .filter((item) => !isSyntheticTrackedChangeCommentLaneItem(item))
                .map((item) =>
                  commentsAdapter.mapV2CommentToUseCommentInput(item, {
                    fileId: normalizedDocumentId,
                    fileType,
                  }),
                )
                .filter(isPresent);
          preparedParams = preparedReview
            ? preparedReview.trackedChanges.map((params) => ({ ...params, documentId: normalizedDocumentId }))
            : trackedChangeItems
                .map((item) => trackedChangesAdapter.mapV2TrackedChangeToCommentParams(item))
                .filter(isPresent);
        } catch (error) {
          return { ok: false, reason: 'mapper-failed', detail: errorDetail(error) };
        }
        if (typeof patch !== 'function') return { ok: false, reason: 'patch-missing' };
        const visibleIds = new Set(
          [
            ...(Array.isArray(requestedCommentIds) ? requestedCommentIds : []),
            ...(Array.isArray(requestedTrackedChangeIds) ? requestedTrackedChangeIds : []),
            ...(Array.isArray(unresolvedCommentIds) ? unresolvedCommentIds : []),
            ...effectiveCommentItems.flatMap((item) => [item?.id, item?.commentId, item?.importedId]),
            ...trackedChangeItems.flatMap((item) => [item?.id, item?.changeId]),
            ...preparedInputs.flatMap((input) => [
              input?.commentId,
              input?.importedId,
              input?.parentCommentId,
              input?.trackedChangeThreadParentId,
            ]),
            ...preparedParams.flatMap((params) => [
              params?.changeId,
              params?.trackedChangeCanonicalId,
              params?.trackedChangeAnchorKey,
            ]),
          ]
            .map((value) => normalizeCommentId(value))
            .filter(isPresent),
        );
        patch(() => {
          const previousPreparedPresentation = committedReviewPresentations.value[normalizedDocumentId] ?? null;
          if (preparedReview?.presentation)
            committedReviewPresentations.value = {
              ...committedReviewPresentations.value,
              [normalizedDocumentId]: preparedReview.presentation,
            };
          reconcileTrackedChangesFromV2({
            superdoc,
            adapter: trackedChangesAdapter,
            documentId: normalizedDocumentId,
            items: trackedChangeItems,
            preparedParams,
            preparedPresentation: preparedReview?.presentation ?? null,
            previousPreparedPresentation,
            pruneStale: false,
            preserveDraft: true,
          });
          reconcileCommentsFromV2({
            superdoc,
            adapter: commentsAdapter,
            documentId: normalizedDocumentId,
            items: effectiveCommentItems,
            preparedInputs,
            completeThreadRoots:
              preparedReview && !unresolvedCommentIds?.length
                ? new Set(
                    preparedInputs
                      .filter((input) => input.parentCommentId == null)
                      .map((input) => normalizeCommentId(input.commentId))
                      .filter(isPresent),
                  )
                : undefined,
            pruneStale: false,
          });
          boundReviewPresentationRows({
            documentId: normalizedDocumentId,
            visibleIds,
          });
        });
        return {
          ok: true,
          commentItems: preparedInputs.length,
          trackedItems: preparedParams.length,
        };
      },
    );

  const closeReply = (session: CommentReplySession, reason?: 'peer-resolution') => {
    session.open = false;
    session.publish(session, reason);
    commentReplySessions.delete(superdocStore);
    replyingCommentId.value = null;
    currentCommentText.value = '';
    currentCommentMentions.value = [];
  };

  const discardReply = (documentId?: string | null) => {
    const matchesDocument = (fileId?: string | null) => !documentId || !fileId || fileId === documentId;
    if (matchesDocument(interruptedReplies.get(superdocStore)?.fileId)) interruptedReplies.delete(superdocStore);
    const session = commentReplySessions.get(superdocStore);
    if (session && matchesDocument(session.fileId) && !pendingComment.value && !editingCommentId.value) {
      closeReply(session);
    }
  };
  watch(
    () => replyAuthor(superdocStore.user),
    () => {
      if (!commentReplySessions.get(superdocStore)?.canResume()) discardReply();
    },
  );

  const interruptResolvedReply = (thread: CommentModel) => {
    const session = commentReplySessions.get(superdocStore);
    if (
      !thread.commentId ||
      replyingCommentId.value !== thread.commentId ||
      session?.threadId !== thread.commentId ||
      session.fileId !== thread.fileId ||
      !session.open ||
      pendingComment.value ||
      editingCommentId.value
    )
      return;

    const interruptedByPeer = !localResolutions.has(thread) && session.canResume();
    if (interruptedByPeer && (currentCommentText.value || currentCommentMentions.value.length)) {
      interruptedReplies.set(superdocStore, {
        threadId: thread.commentId,
        fileId: thread.fileId,
        thread,
        ownsReply: session.ownsReply,
        submission: session.submission?.revision === session.draftRevision ? session.submission : null,
        text: currentCommentText.value,
        mentions: currentCommentMentions.value,
        selection: session.readSelection() ?? session.selection,
      });
    }
    closeReply(session, interruptedByPeer ? 'peer-resolution' : undefined);
  };

  const reconcileCommentsFromV2 = ({
    superdoc,
    adapter,
    documentId,
    items,
    preparedInputs = null,
    completeThreadRoots,
    pruneStale,
    hydrationGeneration,
  }: ReconcileCommentsInput): ReconcileResult =>
    withInteractionSpan(
      'store.comments.reconcile',
      'store-reconciliation',
      {
        documentId: documentId ?? null,
        itemCount: Array.isArray(items) ? items.length : null,
        hydrationGeneration: hydrationGeneration ?? null,
      },
      () => {
        if (!adapter || !Array.isArray(items)) return { added: null };
        if (!isCurrentV2CommentsAdapter(adapter)) return { added: null, dropped: 'adapter-stale' };

        const effectiveDocumentId = documentId ?? adapter.documentId ?? null;
        const normalizedEffectiveDocumentId = effectiveDocumentId != null ? String(effectiveDocumentId) : null;
        const document = effectiveDocumentId ? findDocument(effectiveDocumentId) : null;
        const fileType = document?.type ?? null;
        const isV2TrackedChangeSidecarCommentInput = (input: CommentInputParams | null | undefined) => {
          if (!input || input.trackedChange === true) return false;
          if (!input.trackedChangeThreadParentId || input.parentCommentId) return false;
          return isBlankCommentBody(input);
        };

        const activeKey = activeComment.value != null ? String(activeComment.value) : null;
        const previousActiveRow = activeKey
          ? (commentsList.value.find((c) => String(c.commentId) === activeKey) ?? null)
          : null;
        const previousActivePendingMatch =
          previousActiveRow != null &&
          pendingComment.value != null &&
          (previousActiveRow === pendingComment.value ||
            (pendingComment.value.commentId != null &&
              String(previousActiveRow.commentId ?? '') === String(pendingComment.value.commentId)));
        const activeWasRealCommentInThisDoc =
          previousActiveRow != null &&
          !previousActivePendingMatch &&
          previousActiveRow.trackedChange !== true &&
          !isV2SyntheticTrackedChangeRow(previousActiveRow) &&
          (normalizedEffectiveDocumentId == null ||
            previousActiveRow.fileId == null ||
            String(previousActiveRow.fileId) === normalizedEffectiveDocumentId);

        const incomingByCommentId = new Map();
        const trackedChangeSidecarParentByCommentId = new Map();
        const mappedInputs = [];
        const candidateInputs = Array.isArray(preparedInputs)
          ? preparedInputs
          : items
              .filter((item) => !isSyntheticTrackedChangeCommentLaneItem(item))
              .map((item) =>
                adapter.mapV2CommentToUseCommentInput(item, {
                  fileId: effectiveDocumentId,
                  fileType,
                }),
              )
              .filter(isPresent);
        for (const input of candidateInputs) {
          if (isV2TrackedChangeSidecarCommentInput(input)) {
            trackedChangeSidecarParentByCommentId.set(
              String(input.commentId),
              String(input.trackedChangeThreadParentId),
            );
            traceBenchmarkComments('hydrate:drop-v2-sidecar-comment', {
              commentId: input.commentId ?? null,
              importedId: input.importedId ?? null,
              parentCommentId: input.parentCommentId ?? null,
              trackedChangeParentId: input.trackedChangeParentId ?? null,
              trackedChangeThreadParentId: input.trackedChangeThreadParentId ?? null,
              trackedChangeSide: input.trackedChangeSide ?? null,
              commentText: input.commentText ?? null,
            });
            continue;
          }
          mappedInputs.push(input);
        }

        for (const input of mappedInputs) {
          const parentId = input.parentCommentId != null ? String(input.parentCommentId) : null;
          const trackedChangeThreadId = parentId ? trackedChangeSidecarParentByCommentId.get(parentId) : null;
          if (trackedChangeThreadId) {
            input.threadingParentCommentId = trackedChangeThreadId;
            if (input.trackedChangeThreadParentId == null) {
              input.trackedChangeThreadParentId = trackedChangeThreadId;
            }
          }
          const cid = input.commentId != null ? String(input.commentId) : null;
          if (!cid) continue;
          incomingByCommentId.set(cid, input);
        }

        const belongsToReconciledDocument = (comment: CommentModel) => {
          if (normalizedEffectiveDocumentId == null) return true;
          const fid = comment?.fileId != null ? String(comment.fileId) : null;
          if (fid == null) return true;
          return fid === normalizedEffectiveDocumentId;
        };

        const pendingCommentId =
          pendingComment.value?.commentId != null ? String(pendingComment.value.commentId) : null;
        const isPendingRow = (comment: CommentModel) => {
          if (!comment || !pendingComment.value) return false;
          if (comment === pendingComment.value) return true;
          if (pendingCommentId != null && String(comment.commentId ?? '') === pendingCommentId) return true;
          return false;
        };

        const isRealCommentFamilyRow = (comment: CommentModel) => {
          if (!comment) return false;
          if (isPendingRow(comment)) return false;
          if (comment.trackedChange === true) return false;
          if (isV2SyntheticTrackedChangeRow(comment)) return false;
          return comment.commentId != null;
        };

        const parentByCommentId = new Map<string, string>();
        if (completeThreadRoots?.size) {
          for (const row of commentsList.value) {
            if (!isRealCommentFamilyRow(row) || !belongsToReconciledDocument(row)) continue;
            const parentId = normalizeCommentId(row.parentCommentId);
            if (parentId) parentByCommentId.set(String(row.commentId), parentId);
          }
        }
        const belongsToCompleteThread = (row: CommentModel) => {
          let parentId = normalizeCommentId(row.parentCommentId);
          const seen = new Set<string>();
          while (parentId && !seen.has(parentId)) {
            if (completeThreadRoots?.has(parentId)) return true;
            seen.add(parentId);
            parentId = parentByCommentId.get(parentId) ?? null;
          }
          return false;
        };

        const applyUpdate = (existing: CommentModel, input: CommentInputParams) => {
          existing.commentText = input.commentText ?? existing.commentText;
          existing.commentFormat = input.commentFormat ?? existing.commentFormat;
          existing.mentions = Array.isArray(input.mentions) ? input.mentions : [];
          existing.isInternal = typeof input.isInternal === 'boolean' ? input.isInternal : existing.isInternal;
          const resolved = isCommentResolved(input);
          if (
            resolved &&
            !isCommentResolved(existing) &&
            !isTrackedChangeThread(existing) &&
            activeComment.value === existing.commentId
          ) {
            interruptResolvedReply(existing);
            resolvedCommentDismissedFromCaret = existing;
            clearActiveCommentSelection();
          }
          existing.isResolved = input.isResolved;
          existing.resolvedTime = resolved ? (input.resolvedTime ?? null) : null;
          existing.resolvedById = resolved ? (input.resolvedById ?? null) : null;
          existing.resolvedByEmail = resolved ? (input.resolvedByEmail ?? null) : null;
          existing.resolvedByName = resolved ? (input.resolvedByName ?? null) : null;
          if (input.parentCommentId !== undefined) {
            existing.parentCommentId = input.parentCommentId;
          } else {
            delete existing.parentCommentId;
          }
          if (input.trackedChangeParentId !== undefined) {
            existing.trackedChangeParentId = input.trackedChangeParentId;
          } else {
            delete existing.trackedChangeParentId;
          }
          if (input.trackedChangeThreadParentId !== undefined) {
            existing.trackedChangeThreadParentId = input.trackedChangeThreadParentId;
          } else {
            existing.trackedChangeThreadParentId = undefined;
          }
          if (input.trackedChangeSide !== undefined) {
            existing.trackedChangeSide = input.trackedChangeSide;
          } else {
            existing.trackedChangeSide = undefined;
          }
          if (input.threadingParentCommentId !== undefined) {
            existing.threadingParentCommentId = input.threadingParentCommentId;
          } else {
            delete existing.threadingParentCommentId;
          }
          if (typeof existing.updateIdentityValues === 'function') {
            existing.updateIdentityValues({
              parentCommentId: input.parentCommentId,
              trackedChangeParentId: input.trackedChangeParentId,
              trackedChangeThreadParentId: input.trackedChangeThreadParentId,
              threadingParentCommentId: input.threadingParentCommentId,
            });
          }
        };

        const nextList = [];
        const seenIncoming = new Set();
        const addedComments = [];

        for (const existing of commentsList.value) {
          if (!isRealCommentFamilyRow(existing) || !belongsToReconciledDocument(existing)) {
            nextList.push(existing);
            continue;
          }
          const cid = String(existing.commentId);
          const input = incomingByCommentId.get(cid);
          if (input) {
            applyUpdate(existing, input);
            seenIncoming.add(cid);
            nextList.push(existing);
          }
          if (!input && !pruneStale && !belongsToCompleteThread(existing)) nextList.push(existing);
        }

        for (const [cid, input] of incomingByCommentId.entries()) {
          if (seenIncoming.has(cid)) continue;
          const created = useComment(input);
          nextList.push(created);
          addedComments.push(created);
        }

        if (
          mappedInputs.length > 0 ||
          nextList.length !== commentsList.value.length ||
          nextList.some((row, index) => row !== commentsList.value[index])
        ) {
          commentsList.value = nextList;
        }

        if (activeWasRealCommentInThisDoc && activeKey && !nextList.some((c) => String(c.commentId) === activeKey)) {
          clearActiveCommentSelection();
        }

        void superdoc;
        return { added: addedComments[addedComments.length - 1] ?? null };
      },
    );

  const announceV2CommentCreated = async ({
    superdoc,
    commentId,
  }: { superdoc?: CommentsStoreHost | null | undefined; commentId?: unknown } = {}) => {
    const id = normalizeCommentId(commentId);
    const adapter = getV2CommentsAdapter(superdoc);
    const commentsApi = superdoc?.activeEditor?.doc?.comments;
    if (!id) return { ok: false, reason: 'comment-id-missing' };
    if (!adapter || !isCurrentV2CommentsAdapter(adapter)) {
      return { ok: false, reason: 'comments-adapter-stale' };
    }
    if (typeof commentsApi?.get !== 'function') {
      return { ok: false, reason: 'document-api-unavailable' };
    }

    let item;
    try {
      item = await commentsApi.get({ commentId: id });
    } catch (err) {
      return { ok: false, reason: 'comment-read-failed', detail: errorDetail(err) };
    }
    if (!isCurrentV2CommentsAdapter(adapter)) {
      return { ok: false, reason: 'comments-adapter-stale' };
    }

    const reconciled = reconcileCommentsFromV2({
      superdoc,
      adapter,
      documentId: adapter.documentId,
      items: [item],
      pruneStale: false,
    });
    const comment =
      reconciled?.added ??
      commentsList.value.find(
        (candidate) => String(candidate?.commentId ?? '') === id || String(candidate?.importedId ?? '') === id,
      ) ??
      null;
    const event = {
      type: COMMENT_EVENTS.ADD,
      comment: comment?.getValues?.() ?? null,
    };
    superdoc?.emit?.('comments-update', event);
    return { ok: true, comment };
  };

  const cancelComment = (superdoc: CommentsStoreHost | null | undefined) => {
    removePendingComment(superdoc);
  };

  function removeCommentsForDocument(documentId: CommentId | null | undefined) {
    const activeDocumentId = documentId != null ? String(documentId) : null;
    if (!activeDocumentId) return;
    if (committedReviewPresentations.value[activeDocumentId]) {
      const next = { ...committedReviewPresentations.value };
      delete next[activeDocumentId];
      committedReviewPresentations.value = next;
    }

    const removedComments = commentsList.value.filter((comment) =>
      belongsToDocument(comment, activeDocumentId, { allowSingleDocumentMismatch: true }),
    );
    if (!removedComments.length) return;

    const removedAliasIds = new Set<string>();
    removedComments.forEach((comment) => {
      getCommentAliasIds(comment).forEach((id) => removedAliasIds.add(id));
    });

    commentsList.value = commentsList.value.filter((comment) => !removedComments.includes(comment));

    if (removedAliasIds.size) {
      const nextPositions = { ...editorCommentPositions.value };
      removedAliasIds.forEach((id) => {
        delete nextPositions[id];
      });
      editorCommentPositions.value = nextPositions;
    }

    const activeCommentId = activeComment.value != null ? String(activeComment.value) : null;
    if (activeCommentId && removedAliasIds.has(activeCommentId)) {
      clearActiveCommentSelection();
    }
  }

  const { belongsToDocument, belongsToTrackedChangeSyncDocument } = createCommentDocumentScope(
    () => superdocStore.documents,
  );

  const remapTrackedChangeReferences = (droppedCommentIds: Map<string, string>, activeDocumentId: string) => {
    const remapSelection = (selection: Ref<string | null>) => {
      const selectedId = normalizeCommentId(selection.value);
      const replacementId = selectedId ? droppedCommentIds.get(selectedId) : undefined;
      if (replacementId) selection.value = replacementId;
    };
    remapSelection(activeComment);
    remapSelection(activeFloatingCommentInstanceId);
    commentsList.value.forEach((row) => {
      if (!belongsToTrackedChangeSyncDocument(row, activeDocumentId)) return;
      const rowIdentityUpdates: CommentIdentity = {};
      for (const field of PARENT_LINK_FIELDS) {
        const replacementId = droppedCommentIds.get(normalizeCommentId(row?.[field]) ?? '');
        if (!replacementId) continue;
        row[field] = replacementId;
        rowIdentityUpdates[field] = replacementId;
      }
      if (Object.keys(rowIdentityUpdates).length && typeof row.updateIdentityValues === 'function') {
        row.updateIdentityValues(rowIdentityUpdates);
      }
    });
  };

  const compactDuplicateBodyTrackedChangeComments = (activeDocumentId: string) => {
    const candidates = commentsList.value.filter(
      (comment) => isBodyTrackedChangeComment(comment) && belongsToTrackedChangeSyncDocument(comment, activeDocumentId),
    );
    const groups = groupBodyTrackedChangeCommentsByIdentity(candidates);
    const duplicates = mergeDuplicateBodyTrackedChangeComments(groups);

    if (!duplicates.size) return 0;
    commentsList.value = commentsList.value.filter((comment) => !duplicates.has(comment));
    remapTrackedChangeReferences(createDroppedCommentIdMap(duplicates), activeDocumentId);
    return duplicates.size;
  };

  const pruneStaleTrackedChangeComments = (
    liveTrackedChangeIds: Set<string>,
    liveTrackedChangeAnchorKeys: Set<string> | null | undefined,
    activeDocumentId: string,
    superdoc: CommentsStoreHost | null | undefined = null,
    { broadcastChanges = true }: { broadcastChanges?: boolean } = {},
  ) =>
    withInteractionSpan(
      'store.trackedChanges.pruneStaleComments',
      'store-reconciliation',
      {
        activeDocumentId: activeDocumentId ?? null,
        liveIdCount: liveTrackedChangeIds instanceof Set ? liveTrackedChangeIds.size : null,
        liveAnchorKeyCount: liveTrackedChangeAnchorKeys instanceof Set ? liveTrackedChangeAnchorKeys.size : null,
      },
      () => {
        if (!(liveTrackedChangeIds instanceof Set) || !activeDocumentId) return;

        const removedIds = new Set();
        const restoredComments: CommentModel[] = [];
        const previousComments = [...commentsList.value];

        commentsList.value = commentsList.value.filter((comment) => {
          if (!comment?.trackedChange) return true;
          if (!belongsToTrackedChangeSyncDocument(comment, activeDocumentId)) return true;

          const commentId = comment.commentId != null ? String(comment.commentId) : null;
          const importedId = comment.importedId != null ? String(comment.importedId) : null;
          const anchorKey = comment.trackedChangeAnchorKey != null ? String(comment.trackedChangeAnchorKey) : null;
          const hasLiveCommentId = Boolean(commentId && liveTrackedChangeIds.has(commentId));
          const hasLiveImportedId = Boolean(importedId && liveTrackedChangeIds.has(importedId));
          const hasLiveAnchorKey = Boolean(anchorKey && liveTrackedChangeAnchorKeys?.has(anchorKey));

          if ((!commentId && !importedId && !anchorKey) || hasLiveCommentId || hasLiveImportedId || hasLiveAnchorKey) {
            return true;
          }
          if (isCommentResolved(comment)) return true;

          const resolutionSnapshot = trackedChangeResolutionSnapshots.get(comment);
          if (resolutionSnapshot) {
            comment.resolvedTime = resolutionSnapshot.resolvedTime ?? Date.now();
            comment.resolvedById = resolutionSnapshot.resolvedById ?? null;
            comment.resolvedByEmail = resolutionSnapshot.resolvedByEmail ?? null;
            comment.resolvedByName = resolutionSnapshot.resolvedByName ?? null;
            comment.trackedChangeDecision = resolutionSnapshot.trackedChangeDecision ?? null;
            restoredComments.push(comment);
            return true;
          }

          if (commentId) removedIds.add(commentId);
          if (importedId) removedIds.add(importedId);
          return false;
        });

        compactDuplicateBodyTrackedChangeComments(activeDocumentId);

        restoredComments.forEach((comment) => {
          if (!commentsList.value.includes(comment)) return;
          const payload = getCommentEventPayload(comment);
          const event = {
            type: COMMENT_EVENTS.UPDATE,
            comment: payload,
          };
          if (broadcastChanges) {
            syncCommentsToClients(requireHost(superdoc, 'pruneStaleTrackedChangeComments'), event);
            superdoc?.emit?.('comments-update', event);
          }
        });

        if (!removedIds.size) return;

        let didRemoveDescendants = true;
        while (didRemoveDescendants) {
          didRemoveDescendants = false;
          commentsList.value = commentsList.value.filter((comment) => {
            if (!belongsToTrackedChangeSyncDocument(comment, activeDocumentId)) return true;

            const parentCommentId = comment.parentCommentId != null ? String(comment.parentCommentId) : null;
            const trackedChangeThreadParentId =
              trackedChangeThreadParentIdForComment(comment) != null
                ? String(trackedChangeThreadParentIdForComment(comment))
                : null;
            const isLinkedToRemovedParent =
              (parentCommentId && removedIds.has(parentCommentId)) ||
              (trackedChangeThreadParentId && removedIds.has(trackedChangeThreadParentId));

            if (!isLinkedToRemovedParent) return true;
            if (isCommentResolved(comment)) return true;

            const commentId = comment.commentId != null ? String(comment.commentId) : null;
            const importedId = comment.importedId != null ? String(comment.importedId) : null;
            if (commentId) removedIds.add(commentId);
            if (importedId) removedIds.add(importedId);
            didRemoveDescendants = true;
            return false;
          });
        }

        const removedComments = previousComments.filter((comment) => {
          if (!belongsToTrackedChangeSyncDocument(comment, activeDocumentId)) return false;
          const commentId = comment.commentId != null ? String(comment.commentId) : null;
          const importedId = comment.importedId != null ? String(comment.importedId) : null;
          return (commentId && removedIds.has(commentId)) || (importedId && removedIds.has(importedId));
        });

        removedComments.forEach((comment) => {
          const payload = getCommentEventPayload(comment);
          const event = {
            type: COMMENT_EVENTS.DELETED,
            comment: payload,
            changes: getDeletedCommentChanges([payload, comment], payload.fileId),
          };
          if (broadcastChanges) {
            syncCommentsToClients(requireHost(superdoc, 'pruneStaleTrackedChangeComments'), event);
            superdoc?.emit?.('comments-update', event);
          }
        });

        const activeCommentId = activeComment.value != null ? String(activeComment.value) : null;
        const activeCommentBelongsToActiveDocument = previousComments.some((comment) => {
          const commentId = comment.commentId != null ? String(comment.commentId) : null;
          const importedId = comment.importedId != null ? String(comment.importedId) : null;
          return (
            belongsToTrackedChangeSyncDocument(comment, activeDocumentId) &&
            ((commentId && commentId === activeCommentId) || (importedId && importedId === activeCommentId))
          );
        });
        if (activeCommentId && removedIds.has(activeCommentId) && activeCommentBelongsToActiveDocument) {
          clearActiveCommentSelection();
        }
      },
    );

  const resolveLinkedCommentsForTrackedChangeDecision = ({
    superdoc,
    comment,
    decision,
  }: {
    superdoc?: CommentsStoreHost | null | undefined;
    comment?: CommentModel | null;
    decision?: TrackedChangeDecision;
  } = {}) => {
    if (!comment?.trackedChange) return 0;
    if (trackedChangeDecisionKeepsCommentAnchor({ comment, decision })) return 0;
    const trackedChangeIds = collectTrackedChangeDecisionIds(comment);
    if (!trackedChangeIds.size) return 0;

    const resolveArgs = {
      email: superdoc?.user?.email ?? null,
      name: superdoc?.user?.name ?? null,
      reconciliationToken: COMMENT_RECONCILIATION_TOKEN,
    };
    let resolvedCount = 0;

    getTrackedChangeDecisionLinks(comment).forEach((linkedComment) => {
      if (!linkedComment || linkedComment === comment) return;
      if (isCommentResolved(linkedComment)) return;
      const parentKeys = [
        trackedChangeThreadParentIdForComment(linkedComment),
        linkedComment.threadingParentCommentId,
        linkedComment.parentCommentId,
      ]
        .map((id) => normalizeCommentId(id))
        .filter(isPresent);
      if (!parentKeys.some((id) => trackedChangeIds.has(id))) return;
      if (typeof linkedComment.resolveComment === 'function') {
        linkedComment.resolveComment({
          ...resolveArgs,
          superdoc: requireHost(superdoc, 'resolveLinkedCommentsForTrackedChangeDecision'),
        });
        resolvedCount += 1;
      }
    });

    return resolvedCount;
  };

  const collectTrackedChangeDecisionIds = (comment: CommentModel) =>
    collectTrackedChangeDecisionIdsWithAliases(comment, getCommentAliasIds(comment));

  const getTrackedChangeDecisionLinks = (comment: CommentModel) => {
    const linked: CommentModel[] = [];
    const seen = new Set<CommentModel>();
    for (const id of collectTrackedChangeDecisionIds(comment)) {
      for (const candidate of trackedChangeDecisionLinkIndex.value.get(String(id)) ?? []) {
        if (seen.has(candidate)) continue;
        seen.add(candidate);
        linked.push(candidate);
      }
    }
    return linked;
  };

  const detachLinkedCommentsForTrackedChangeDecision = ({
    comment,
    decision,
  }: { comment?: CommentModel | null; decision?: TrackedChangeDecision } = {}) => {
    if (!comment?.trackedChange) return 0;
    if (!trackedChangeDecisionKeepsCommentAnchor({ comment, decision })) return 0;
    const trackedChangeIds = collectTrackedChangeDecisionIds(comment);
    if (!trackedChangeIds.size) return 0;
    let detachedCount = 0;
    getTrackedChangeDecisionLinks(comment).forEach((linkedComment) => {
      if (!linkedComment || linkedComment === comment) return;
      const trackedChangeParentId = normalizeCommentId(linkedComment.trackedChangeParentId);
      const trackedChangeThreadParentId = normalizeCommentId(linkedComment.trackedChangeThreadParentId);
      const threadingParentCommentId = normalizeCommentId(linkedComment.threadingParentCommentId);
      const parentCommentId = normalizeCommentId(linkedComment.parentCommentId);
      const isLinked =
        (trackedChangeParentId && trackedChangeIds.has(trackedChangeParentId)) ||
        (trackedChangeThreadParentId && trackedChangeIds.has(trackedChangeThreadParentId)) ||
        (threadingParentCommentId && trackedChangeIds.has(threadingParentCommentId)) ||
        (parentCommentId && trackedChangeIds.has(parentCommentId));
      if (!isLinked) return;
      delete linkedComment.trackedChangeParentId;
      linkedComment.trackedChangeThreadParentId = undefined;
      linkedComment.trackedChangeSide = undefined;
      delete linkedComment.threadingParentCommentId;
      if (parentCommentId && trackedChangeIds.has(parentCommentId)) delete linkedComment.parentCommentId;
      detachedCount += 1;
    });
    return detachedCount;
  };

  const remapTrackedChangeIdentities = (
    pairs: readonly RemappedPair[] = [],
    { documentId }: { documentId?: CommentId | null } = {},
  ) => {
    const normalizedDocumentId = normalizeCommentId(documentId);
    if (!Array.isArray(pairs) || pairs.length === 0 || !normalizedDocumentId) return;
    const positions = editorCommentPositions.value || {};
    let positionsChanged = false;

    const rewriteIfMatch = (
      target: CommentModel,
      field: 'commentId' | 'importedId' | 'trackedChangeCanonicalId',
      fromId: string,
      toId: string,
    ) => {
      if (normalizeCommentId(target?.[field]) !== fromId) return false;
      target[field] = toId;
      return true;
    };

    const matchesRemapSource = (row: CommentModel, fromId: string) =>
      row?.trackedChange &&
      belongsToTrackedChangeSyncDocument(row, normalizedDocumentId) &&
      [row.commentId, row.importedId, row.trackedChangeCanonicalId, ...getCommentAliasIds(row)]
        .map((id) => normalizeCommentId(id))
        .includes(fromId);

    for (const pair of pairs) {
      const fromId = normalizeCommentId(pair?.from);
      const toId = normalizeCommentId(pair?.to);
      if (!fromId || !toId || fromId === toId) continue;

      const comment = commentsList.value.find((row) => matchesRemapSource(row, fromId));
      if (!comment) continue;
      const presentation = committedReviewPresentations.value[normalizedDocumentId];
      if (
        normalizeCommentId(comment.fileId) === normalizedDocumentId &&
        presentation &&
        Object.prototype.hasOwnProperty.call(presentation.rowVersions ?? {}, String(comment.commentId))
      )
        continue;

      const previousCommentId = normalizeCommentId(comment.commentId);
      const previousCanonicalId = normalizeCommentId(comment.trackedChangeCanonicalId);
      const previousPositionEntry = resolveCommentPositionEntry(comment).entry;
      const directIdentityMatch = [comment.commentId, comment.importedId, comment.trackedChangeCanonicalId]
        .map((id) => normalizeCommentId(id))
        .includes(fromId);
      const advancesRemapLineage =
        !directIdentityMatch &&
        previousCommentId != null &&
        previousCanonicalId != null &&
        previousCommentId === previousCanonicalId;
      const commentIdentityUpdates: CommentIdentity & { trackedChangeCanonicalId?: string } = {};
      const identityFields: readonly ('commentId' | 'importedId')[] = ['commentId', 'importedId'];
      for (const field of identityFields) {
        if (rewriteIfMatch(comment, field, fromId, toId)) commentIdentityUpdates[field] = toId;
      }
      if (rewriteIfMatch(comment, 'trackedChangeCanonicalId', fromId, toId)) {
        commentIdentityUpdates.trackedChangeCanonicalId = toId;
      }
      if (advancesRemapLineage) {
        comment.commentId = toId;
        comment.trackedChangeCanonicalId = toId;
        commentIdentityUpdates.commentId = toId;
        commentIdentityUpdates.trackedChangeCanonicalId = toId;
      }
      const currentAnchorParts = parseTrackedChangeAnchorKey(comment.trackedChangeAnchorKey);
      const storyKey =
        currentAnchorParts?.storyKey ?? normalizeTrackedChangeStoryKey(getTrackedChangeStoryKey(comment));
      const toAnchor = buildTrackedChangeAnchorKeyForStory(storyKey, toId);
      const anchorSourceIds = new Set([fromId]);
      if (advancesRemapLineage) {
        if (previousCommentId) anchorSourceIds.add(previousCommentId);
        if (previousCanonicalId) anchorSourceIds.add(previousCanonicalId);
      }
      if (comment.trackedChangeAnchorKey == null || anchorSourceIds.has(currentAnchorParts?.rawId ?? '')) {
        comment.trackedChangeAnchorKey = toAnchor;
      }
      comment.trackedChangePositionAliases = normalizeTrackedChangePositionAliases([
        ...(Array.isArray(comment.trackedChangePositionAliases) ? comment.trackedChangePositionAliases : []),
        fromId,
      ]);

      const identitySourceIds = new Set([fromId]);
      if (advancesRemapLineage) {
        if (previousCommentId) identitySourceIds.add(previousCommentId);
        if (previousCanonicalId) identitySourceIds.add(previousCanonicalId);
      }

      commentsList.value.forEach((row) => {
        if (row === comment) return;
        if (!belongsToTrackedChangeSyncDocument(row, normalizedDocumentId)) return;
        const rowIdentityUpdates: CommentIdentity = {};
        for (const field of PARENT_LINK_FIELDS) {
          if (!identitySourceIds.has(normalizeCommentId(row?.[field]) ?? '')) continue;
          row[field] = toId;
          rowIdentityUpdates[field] = toId;
        }
        if (Object.keys(rowIdentityUpdates).length && typeof row.updateIdentityValues === 'function') {
          row.updateIdentityValues(rowIdentityUpdates);
        }
      });

      if (Object.keys(commentIdentityUpdates).length && typeof comment.updateIdentityValues === 'function') {
        comment.updateIdentityValues(commentIdentityUpdates);
      }

      const previousEntry =
        previousPositionEntry ??
        [positions[fromId], positions[String(buildBodyTrackedChangeAnchorKey(fromId))]].find(
          (entry) => entry && positionEntryMatchesTrackedChangeStory(entry, comment),
        );
      if (previousEntry) {
        for (const key of [toId, String(toAnchor)]) {
          if (positions[key] === undefined) {
            positions[key] = previousEntry;
            positionsChanged = true;
          }
        }
      }

      if (identitySourceIds.has(normalizeCommentId(activeComment.value) ?? '')) activeComment.value = toId;
      if (identitySourceIds.has(normalizeCommentId(activeFloatingCommentInstanceId.value) ?? '')) {
        activeFloatingCommentInstanceId.value = toId;
      }
    }

    if (positionsChanged) {
      editorCommentPositions.value = { ...positions };
    }
  };

  const pruneDecidedTrackedChangeRow = ({
    superdoc,
    comment: targetComment,
    decidedId,
    decidedIds,
    documentId,
  }: {
    superdoc?: CommentsStoreHost | null | undefined;
    comment?: CommentModel | null;
    decidedId?: string | null;
    decidedIds?: Iterable<string> | null;
    documentId?: CommentId | null;
  } = {}) => {
    const normalizedDecidedIds = new Set(
      (Array.isArray(decidedIds) || decidedIds instanceof Set ? Array.from(decidedIds) : [decidedId])
        .map((id) => normalizeCommentId(id))
        .filter(isPresent),
    );
    const normalizedDocumentId = normalizeCommentId(documentId);
    if (!normalizedDecidedIds.size || !normalizedDocumentId) return { removed: false, removedIds: new Set() };

    const removedIds = new Set();
    let removed = false;
    const targetIndex = targetComment ? commentsList.value.indexOf(targetComment) : -1;
    const targetIds = targetComment?.trackedChange ? collectTrackedChangeDecisionIds(targetComment) : new Set<string>();
    const targetMatches =
      targetIndex >= 0 &&
      belongsToTrackedChangeSyncDocument(targetComment, normalizedDocumentId) &&
      Array.from(targetIds).some((id) => normalizedDecidedIds.has(id));
    if (targetMatches) {
      targetIds.forEach((id) => removedIds.add(id));
      commentsList.value.splice(targetIndex, 1);
      removed = true;
    } else {
      commentsList.value = commentsList.value.filter((comment) => {
        if (!comment?.trackedChange) return true;
        if (!belongsToTrackedChangeSyncDocument(comment, normalizedDocumentId)) return true;
        const ids = collectTrackedChangeDecisionIds(comment);
        if (!Array.from(ids).some((id) => normalizedDecidedIds.has(id))) return true;
        removed = true;
        ids.forEach((id) => removedIds.add(id));
        return false;
      });
    }

    if (!removed) return { removed: false, removedIds };

    const activeCommentId = activeComment.value != null ? String(activeComment.value) : null;
    if (activeCommentId && removedIds.has(activeCommentId)) {
      clearActiveCommentSelection();
    }

    void superdoc;
    return { removed: true, removedIds };
  };

  const clearAllResolvedTrackedChangeRows = ({
    adapter,
    documentId,
  }: { adapter?: V2TrackedChangesAdapter | null; documentId?: CommentId | null } = {}) => {
    const normalizedDocumentId = normalizeCommentId(documentId);
    if (!adapter || !normalizedDocumentId) return { removed: 0, removedIds: new Set() };
    const removedIds = new Set();
    const activeId = normalizeCommentId(activeComment.value);
    let activeWasRemoved = false;
    const next = commentsList.value.filter((comment) => {
      if (!comment?.trackedChange || !belongsToTrackedChangeSyncDocument(comment, normalizedDocumentId)) {
        return true;
      }
      const aliases = collectTrackedChangeDecisionIds(comment);
      aliases.forEach((id) => removedIds.add(id));
      if (activeId && aliases.has(activeId)) activeWasRemoved = true;
      return false;
    });
    const removed = commentsList.value.length - next.length;
    if (removed > 0) commentsList.value = next;
    if (activeWasRemoved) clearActiveCommentSelection();
    return { removed, removedIds };
  };

  const decideTrackedChangeFromSidebar = ({
    superdoc,
    comment,
    decision,
  }: {
    superdoc: CommentsStoreHost | null | undefined;
    comment: CommentModel | null | undefined;
    decision: TrackedChangeDecision;
  }) => {
    const disabledReason = trackedChangeDecisionDisabledReason(superdoc);
    if (disabledReason) return { ok: false, reason: disabledReason };
    if (!comment?.trackedChange) return { ok: false };

    const v2Adapter = getV2TrackedChangesAdapter(superdoc);
    if (v2Adapter) {
      if (decision !== 'accept' && decision !== 'reject') {
        return Promise.resolve({ ok: false, reason: 'decision-invalid' });
      }
      const decidedId =
        comment?.trackedChangeCanonicalId != null
          ? String(comment.trackedChangeCanonicalId)
          : comment?.commentId != null
            ? String(comment.commentId)
            : comment?.trackedChangeAnchorKey?.startsWith?.('tc::body::')
              ? comment.trackedChangeAnchorKey.slice('tc::body::'.length)
              : null;
      const wasActiveBeforeDecide = decidedId != null && String(activeComment.value ?? '') === decidedId;
      return withInteractionSpan('store.trackedChanges.sidebarDecision', 'command', { decision, decidedId }, () => {
        const invocation = (async () => {
          try {
            return await (decision === 'accept' ? v2Adapter.accept(comment) : v2Adapter.reject(comment));
          } catch (err) {
            return { ok: false, reason: 'adapter-threw', detail: errorDetail(err) };
          }
        })();
        return invocation.then(async (outcome) => {
          if (!isCurrentV2TrackedChangesAdapter(v2Adapter)) {
            return { ok: false, reason: 'adapter-stale' };
          }
          if (!outcome?.ok) return { ok: false, reason: outcome?.reason, detail: outcome?.detail };

          const receiptDecidedIds = collectReliableDecidedTrackedChangeIds(outcome);
          const localDecidedIds = receiptDecidedIds.size ? receiptDecidedIds : collectTrackedChangeDecisionIds(comment);
          const effectiveDocumentId =
            outcome?.documentId ??
            v2Adapter.documentId ??
            superdoc?.activeEditor?.documentId ??
            superdoc?.activeEditor?.options?.documentId ??
            null;
          if (!localDecidedIds.size || !effectiveDocumentId) {
            return { ok: false, committed: true, reason: 'decision-scope-missing' };
          }

          localDecidedIds.forEach((id) => clearV2ActiveTrackedChangeTarget(v2Adapter, id));

          await waitForTrackedDecisionCanonicalPaint({ superdoc, receipt: outcome.receipt });
          resolveLinkedCommentsForTrackedChangeDecision({ superdoc, comment, decision });
          detachLinkedCommentsForTrackedChangeDecision({ comment, decision });
          pruneDecidedTrackedChangeRow({
            superdoc,
            comment,
            decidedIds: localDecidedIds,
            documentId: effectiveDocumentId,
          });
          if (wasActiveBeforeDecide) clearActiveCommentSelection();

          return { ok: true, success: true };
        });
      });
    }

    const activeEditor = superdoc?.activeEditor;
    if (!activeEditor) return { ok: false };

    const id = comment.commentId ?? comment.importedId;
    if (!id) return { ok: false };

    const rawStory = comment.trackedChangeStory ?? undefined;
    const story = isStoryLocator(rawStory) ? rawStory : undefined;
    const documentApi = typeof activeEditor.doc === 'object' ? activeEditor.doc : null;

    if (documentApi?.trackChanges?.decide) {
      try {
        if (rawStory && !story) throw new TypeError('trackedChangeStory must be a valid StoryLocator');
        const target = story ? { id, story } : { id };
        return Promise.resolve(documentApi.trackChanges.decide({ decision, target })).then((receipt) => ({
          ok: true,
          success: Boolean(receipt?.success),
        }));
      } catch (error) {
        if (rawStory) {
          return { ok: false, error };
        }
      }
    }

    return { ok: false };
  };

  const reconcileTrackedChangeMutationFromV2 = async ({
    superdoc,
    adapter,
    documentId,
    upsertIds = [],
    removedIds = [],
    remappedPairs = [],
    allResolved,
  }: {
    superdoc?: CommentsStoreHost | null | undefined;
    adapter?: V2TrackedChangesAdapter | null;
    documentId?: CommentId | null;
    upsertIds?: Iterable<unknown> | null;
    removedIds?: Iterable<unknown> | null;
    remappedPairs?: readonly RemappedPair[] | null;
    allResolved?: { logicalTargetCount?: number; physicalCarrierCount?: number } | null;
  } = {}) => {
    const effectiveAdapter = adapter ?? getV2TrackedChangesAdapter(superdoc);
    if (!effectiveAdapter) return { ok: false, reason: 'adapter-missing' };
    if (!isCurrentV2TrackedChangesAdapter(effectiveAdapter)) {
      return { ok: false, reason: 'adapter-stale' };
    }

    const effectiveDocumentId = documentId ?? effectiveAdapter.documentId ?? superdoc?.activeEditor?.documentId ?? null;
    if (allResolved && effectiveDocumentId == null) {
      return { ok: false, reason: 'document-id-missing' };
    }
    if (allResolved) {
      const cleared = withInteractionSpan(
        'store.trackedChanges.allResolved',
        'store-reconciliation',
        {
          documentId: String(effectiveDocumentId),
          logicalTargetCount: allResolved.logicalTargetCount ?? null,
          physicalCarrierCount: allResolved.physicalCarrierCount ?? null,
        },
        () =>
          clearAllResolvedTrackedChangeRows({
            adapter: effectiveAdapter,
            documentId: effectiveDocumentId,
          }),
      );
      return {
        ok: true,
        items: [],
        resolvedIds: [],
        unresolvedIds: [],
        allResolved: true,
        removedRows: cleared.removed,
      };
    }
    const normalizedRemovedIds = new Set(
      Array.from(removedIds ?? [])
        .map((id) => normalizeCommentId(id))
        .filter(isPresent),
    );
    const normalizedUpsertIds = [
      ...new Set(
        Array.from(upsertIds ?? [])
          .map((id) => normalizeCommentId(id))
          .filter(isPresent),
      ),
    ];
    const remappedSourceIds = new Set(
      (Array.isArray(remappedPairs) ? remappedPairs : [])
        .map((pair) => normalizeCommentId(pair?.from))
        .filter(isPresent),
    );
    const locallyRemovedIds = new Set([...normalizedRemovedIds].filter((id) => !remappedSourceIds.has(id)));
    if (locallyRemovedIds.size > 0 && effectiveDocumentId != null) {
      pruneDecidedTrackedChangeRow({
        superdoc,
        decidedIds: locallyRemovedIds,
        documentId: effectiveDocumentId,
      });
    }
    return {
      ok: true,
      items: [],
      resolvedIds: [],
      unresolvedIds: normalizedUpsertIds,
      removedIds: [...locallyRemovedIds],
    };
  };

  const createTrackedChangeBatchIdentityIndex = (documentId: string | null): TrackedChangeBatchIdentityIndex => {
    const byIdentityAlias = new Map<string, Set<CommentModel>>();
    const aliasesByRow = new Map<CommentModel, string[]>();
    const indexedRows = new Set<CommentModel>();
    const indexedIdentities: { row: CommentModel; aliases: string[]; canonicalId: string | null }[] = [];
    let building = true;
    let reusable = true;
    let reused = false;
    let aliasLookups = 0;
    let candidateVisits = 0;
    let rowAliasBuilds = 0;
    let rowAliasCacheHits = 0;
    const aliasesFor = (comment: CommentModel) => {
      const cached = aliasesByRow.get(comment);
      if (cached) {
        rowAliasCacheHits += 1;
        return cached;
      }
      rowAliasBuilds += 1;
      const aliases = getCommentAliasIds(comment);
      aliasesByRow.set(comment, aliases);
      return aliases;
    };
    const addAlias = (index: Map<string, Set<CommentModel>>, value: unknown, comment: CommentModel) => {
      const alias = normalizeCommentId(value);
      if (!alias) return;
      const bucket = index.get(alias) ?? new Set();
      bucket.add(comment);
      index.set(alias, bucket);
    };
    const add = (comment: CommentModel) => {
      if (!building) reusable = false;
      if (!comment?.trackedChange) return;
      if (documentId && !belongsToTrackedChangeSyncDocument(comment, documentId)) return;
      indexedRows.add(comment);
      addAlias(byIdentityAlias, comment.commentId, comment);
      addAlias(byIdentityAlias, comment.importedId, comment);
      addAlias(byIdentityAlias, comment.trackedChangeCanonicalId, comment);
      addAlias(byIdentityAlias, comment.trackedChangeAnchorKey, comment);
      const aliases = getCommentAliasIds(comment);
      rowAliasBuilds += 1;
      aliasesByRow.set(comment, aliases);
      aliases.forEach((alias) => addAlias(byIdentityAlias, alias, comment));
      if (building)
        indexedIdentities.push({
          row: comment,
          aliases,
          canonicalId: normalizeCommentId(comment.trackedChangeCanonicalId),
        });
    };
    commentsList.value.forEach(add);
    building = false;
    return {
      inUse: false,
      add,
      aliasesFor,
      isCurrent: () => {
        if (!reusable) return false;
        let index = 0;
        for (const row of commentsList.value) {
          if (!row?.trackedChange || (documentId && !belongsToTrackedChangeSyncDocument(row, documentId))) continue;
          const previous = indexedIdentities[index++];
          if (
            !previous ||
            previous.row !== row ||
            previous.canonicalId !== normalizeCommentId(row.trackedChangeCanonicalId)
          )
            return false;
          const aliases = getCommentAliasIds(row);
          rowAliasBuilds += 1;
          if (aliases.length !== previous.aliases.length || aliases.some((alias, i) => alias !== previous.aliases[i]))
            return false;
        }
        reused = index === indexedIdentities.length;
        return reused;
      },
      work: () => {
        const result = {
          trackedRowsIndexed: indexedRows.size,
          invalidatedIdMembershipChecks: 0,
          incomingAliasLookups: aliasLookups,
          candidateVisits,
          rowAliasBuilds,
          rowAliasCacheHits,
          indexReused: Number(reused),
        };
        aliasLookups = 0;
        candidateVisits = 0;
        rowAliasBuilds = 0;
        rowAliasCacheHits = 0;
        reused = false;
        return result;
      },
      candidates({ changeId, importedId, anchorKey, canonicalId, positionAliases = [] } = {}) {
        const out = new Set<CommentModel>();
        const include = (value: unknown) => {
          const alias = normalizeCommentId(value);
          if (!alias) return;
          aliasLookups += 1;
          const bucket = byIdentityAlias.get(alias);
          if (!bucket) return;
          candidateVisits += bucket.size;
          bucket.forEach((comment) => out.add(comment));
        };
        new Set([changeId, importedId, canonicalId, anchorKey, ...positionAliases]).forEach(include);
        return out;
      },
    };
  };

  const getTrackedChangeBatchIdentityIndex = (documentId: string | null) => {
    const cached = cachedTrackedChangeBatchIdentityIndex;
    if (cached?.documentId === documentId && !cached.index.inUse) {
      cached.index.inUse = true;
      let current = false;
      try {
        current = cached.index.isCurrent() && cachedTrackedChangeBatchIdentityIndex === cached;
      } finally {
        if (!current) {
          cached.index.inUse = false;
          if (cachedTrackedChangeBatchIdentityIndex === cached) cachedTrackedChangeBatchIdentityIndex = null;
        }
      }
      if (current) return cached.index;
    }
    const index = createTrackedChangeBatchIdentityIndex(documentId);
    index.inUse = true;
    cachedTrackedChangeBatchIdentityIndex = { documentId, index };
    return index;
  };

  const reconcileTrackedChangesFromV2 = ({
    superdoc,
    adapter,
    documentId,
    items,
    pruneStale = true,
    preparedParams = null,
    preserveDraft = false,
    preparedPresentation = null,
    previousPreparedPresentation = null,
    liveIds: suppliedLiveIds = null,
    liveAnchorKeys: suppliedLiveAnchorKeys = null,
    hydrationGeneration,
  }: ReconcileTrackedChangesInput = {}) =>
    withInteractionSpan(
      'store.trackedChanges.reconcile',
      'store-reconciliation',
      {
        documentId: documentId ?? null,
        itemCount: Array.isArray(items) ? items.length : null,
        pruneStale,
        hydrationGeneration: hydrationGeneration ?? null,
      },
      () => {
        if (!adapter || !Array.isArray(items)) return;
        if (!isCurrentV2TrackedChangesAdapter(adapter)) return;
        const effectiveDocumentId = documentId ?? adapter.documentId ?? superdoc?.activeEditor?.documentId ?? null;
        const liveAnchorKeys = suppliedLiveAnchorKeys instanceof Set ? suppliedLiveAnchorKeys : new Set<string>();
        const liveIds = suppliedLiveIds instanceof Set ? suppliedLiveIds : new Set<string>();
        let appliedCount = 0;
        const trackedChangeIdentityIndex = getTrackedChangeBatchIdentityIndex(
          effectiveDocumentId == null ? null : String(effectiveDocumentId),
        );
        const identitySpan = startInteractionSpan('store.trackedChanges.batchIdentity', 'store-reconciliation', {
          itemCount: items.length,
        });

        let enteredBatch = false;
        try {
          const paramsList = Array.isArray(preparedParams)
            ? preparedParams
            : items.map((item) => adapter.mapV2TrackedChangeToCommentParams(item));
          const previousCoordinate = previousPreparedPresentation?.coordinate;
          const coordinate = preparedPresentation?.coordinate;
          const retainUnchangedRows =
            !pruneStale &&
            previousCoordinate &&
            coordinate &&
            coordinate.documentEpoch === preparedPresentation.epoch &&
            coordinate.documentEpoch === previousPreparedPresentation.epoch &&
            coordinate.documentEpoch === previousCoordinate.documentEpoch &&
            typeof coordinate.mountId === 'string' &&
            coordinate.mountId.length > 0 &&
            coordinate.mountId === previousCoordinate.mountId &&
            preparedPresentation.baseVersion === previousPreparedPresentation.version &&
            preparedPresentation.version === preparedPresentation.baseVersion + 1 &&
            coordinate.reviewVersion === preparedPresentation.version &&
            previousCoordinate.reviewVersion === previousPreparedPresentation.version &&
            Number.isSafeInteger(coordinate.commitSequence) &&
            Number.isSafeInteger(previousCoordinate.commitSequence) &&
            coordinate.commitSequence >= previousCoordinate.commitSequence;
          enteredBatch = true;
          for (const params of paramsList) {
            if (!params) continue;
            let retainUnchangedRow = false;
            const anchorParts = parseTrackedChangeAnchorKey(params.trackedChangeAnchorKey);
            const anchorStoryKey = anchorParts ? normalizeTrackedChangeStoryKey(anchorParts.storyKey) : undefined;
            if (preparedPresentation) {
              if (preparedPresentation !== committedReviewPresentations.value[String(effectiveDocumentId)]) continue;
              if (params.documentId != null && String(params.documentId) !== String(effectiveDocumentId)) continue;
              const id = normalizeCommentId(params.changeId);
              const version = preparedPresentation.rowVersions?.[String(id)] ?? Number.NaN;
              if (!id || !Number.isSafeInteger(version) || version < 1) continue;
              const existing = [...trackedChangeIdentityIndex.candidates({ changeId: id })].filter(
                (row) => String(row.fileId) === String(effectiveDocumentId) && String(row.commentId) === id,
              );
              if (existing.length > 1) continue;
              const row = existing[0];
              if (row && row.trackedChangeCanonicalId !== params.trackedChangeCanonicalId) {
                const previousVersion = previousPreparedPresentation?.rowVersions?.[id] ?? Number.NaN;
                if (
                  !row.trackedChange ||
                  params.event !== 'add' ||
                  typeof params.trackedChangeCanonicalId !== 'string' ||
                  !params.trackedChangeCanonicalId ||
                  !Number.isSafeInteger(previousVersion) ||
                  previousVersion < 1 ||
                  version <= previousVersion ||
                  normalizeTrackedChangeStoryKey(getTrackedChangeStoryKey(row)) !== anchorStoryKey ||
                  row.trackedChangeType !== params.trackedChangeType ||
                  row.trackedChangeDisplayType !== params.trackedChangeDisplayType
                )
                  continue;
                row.trackedChangeCanonicalId = params.trackedChangeCanonicalId;
                trackedChangeIdentityIndex.add(row);
              }
              retainUnchangedRow =
                retainUnchangedRows === true &&
                row?.trackedChange === true &&
                previousPreparedPresentation.rowVersions?.[id] === version &&
                row.trackedChangeCanonicalId === params.trackedChangeCanonicalId &&
                row.trackedChangeType === params.trackedChangeType &&
                row.trackedChangeDisplayType === params.trackedChangeDisplayType &&
                normalizeTrackedChangeStoryKey(getTrackedChangeStoryKey(row)) === anchorStoryKey &&
                !isCommentResolved(row) &&
                !row.resolvedById &&
                !row.resolvedByEmail &&
                !row.resolvedByName;
            }
            if (params.event === 'omit') {
              if (params.changeId != null) liveIds.add(String(params.changeId));
              continue;
            }
            if (effectiveDocumentId && params.documentId == null) {
              params.documentId = effectiveDocumentId;
            }
            if (params.changeId != null) liveIds.add(String(params.changeId));
            if (params.trackedChangeAnchorKey != null) {
              liveAnchorKeys.add(String(params.trackedChangeAnchorKey));
            }

            if (retainUnchangedRow) continue;
            handleTrackedChangeUpdate({
              superdoc,
              params,
              broadcastChanges: false,
              trackedChangeIdentityIndex,
              preserveDraft,
            });
            appliedCount += 1;
          }
        } finally {
          const work = trackedChangeIdentityIndex.work();
          trackedChangeIdentityIndex.inUse = false;
          if (enteredBatch) endInteractionSpan(identitySpan, work);
        }

        if (!effectiveDocumentId || !pruneStale) {
          if (effectiveDocumentId) compactDuplicateBodyTrackedChangeComments(String(effectiveDocumentId));
          return { liveIds, liveAnchorKeys, appliedCount };
        }
        pruneStaleTrackedChangeComments(liveIds, liveAnchorKeys, String(effectiveDocumentId), superdoc, {
          broadcastChanges: false,
        });
        return { liveIds, liveAnchorKeys, appliedCount };
      },
    );

  const getV2TrackedChangeRowCount = (documentId: CommentId | null = null) => {
    const normalizedDocumentId = documentId == null ? null : String(documentId);
    return commentsList.value.filter((comment) => {
      if (comment?.trackedChange !== true) return false;
      if (normalizedDocumentId == null) return true;
      const rowDocumentId = Reflect.get(comment, 'documentId') ?? comment?.fileId ?? null;
      return rowDocumentId != null && String(rowDocumentId) === normalizedDocumentId;
    }).length;
  };

  const handleEditorLocationsUpdate = (
    allCommentPositions: CommentPositions | null | undefined,
    options: { retainMissingTrackedChangeGeometry?: boolean; retainedTrackedChangeIds?: Iterable<unknown> | null } = {},
  ) => {
    if (allCommentPositions == null) {
      return;
    }
    const retainMissingTrackedChangeGeometry = options?.retainMissingTrackedChangeGeometry === true;
    const retainedTrackedChangeIds =
      retainMissingTrackedChangeGeometry && options?.retainedTrackedChangeIds != null
        ? new Set(Array.from(options.retainedTrackedChangeIds, (id) => normalizeCommentId(id)).filter(isPresent))
        : null;
    const previousPositions = editorCommentPositions.value || {};
    const normalizedPositions: CommentPositions = {};
    Object.entries(allCommentPositions).forEach(([key, entry]) => {
      normalizedPositions[key] = entry;
      const rawTrackedChangeKey =
        entry?.kind === 'trackedChange' && entry?.storyKey === 'body' && entry?.threadId != null
          ? String(entry.threadId)
          : null;
      if (rawTrackedChangeKey && normalizedPositions[rawTrackedChangeKey] === undefined) {
        normalizedPositions[rawTrackedChangeKey] = entry;
      }
      const canonicalKey = typeof entry?.key === 'string' ? entry.key : null;
      if (canonicalKey && normalizedPositions[canonicalKey] === undefined) {
        normalizedPositions[canonicalKey] = entry;
      }
    });

    const aliases = new Map<CommentModel, string[]>();
    const aliasesFor = (comment: CommentModel) => {
      let ids = aliases.get(comment);
      if (!ids) {
        ids = getCommentAliasIds(comment);
        aliases.set(comment, ids);
      }
      return ids;
    };

    const findTrackedChangePosition = (comment: CommentModel, positions: CommentPositions) => {
      for (const aliasId of aliasesFor(comment)) {
        const entry = positions[aliasId];
        if (entry !== undefined && positionEntryMatchesTrackedChangeStory(entry, comment)) return entry;
      }
      return null;
    };

    const writeTrackedChangeAliases = (
      entry: CommentPositionEntry,
      comment: CommentModel,
      extraKeys: readonly unknown[] = [],
    ) => {
      const keys = [...aliasesFor(comment), ...extraKeys.map((id) => normalizeCommentId(id)).filter(isPresent)];
      for (const key of new Set(keys)) {
        if (normalizedPositions[key] === undefined) normalizedPositions[key] = entry;
      }
    };

    commentsList.value.forEach((comment) => {
      if (!comment?.trackedChange || isCommentResolved(comment)) return;
      const live = findTrackedChangePosition(comment, normalizedPositions);
      if (live) {
        writeTrackedChangeAliases(live, comment);
        return;
      }
      if (!retainMissingTrackedChangeGeometry) return;
      if (retainedTrackedChangeIds && !aliasesFor(comment).some((id) => retainedTrackedChangeIds.has(id))) {
        return;
      }
      const previous = findTrackedChangePosition(comment, previousPositions);
      if (!previous) return;
      writeTrackedChangeAliases(previous, comment, [previous.key, previous.threadId]);
    });

    editorCommentPositions.value = normalizedPositions;
  };

  const clearEditorCommentPositions = () => {
    editorCommentPositions.value = {};
  };

  const resolvedOrdinaryRoots = computed(() =>
    getGroupedComments.value.resolvedComments.filter((c) => !c.parentCommentId && !isTrackedChangeThread(c)),
  );

  const getFloatingComments = computed(() => {
    const comments = [
      ...getGroupedComments.value.parentComments,
      ...resolvedOrdinaryRoots.value.filter((c) => c.commentId === activeComment.value),
    ].filter((c) => {
      if (isCommentResolved(c)) return Boolean(resolveCommentPositionEntry(c).entry);
      if (!isEditorBackedComment(c)) return true;
      if (isTrackedChangeThread(c)) return true;
      return Boolean(resolveCommentPositionEntry(c).entry);
    });
    return comments;
  });

  const getFloatingCommentInstances = computed(() => {
    const instances = getFloatingComments.value.flatMap((comment) => {
      const { key, entry } = resolveCommentPositionEntry(comment);
      const fallbackId = normalizeCommentId(comment?.commentId) ?? getCommentAliasIds(comment)[0] ?? null;

      return buildFloatingCommentInstances({
        comment,
        positionKey: key,
        positionEntry: entry,
        fallbackId,
      });
    });
    return instances;
  });

  const normalizeFloatingCommentInstanceId = (instanceId: unknown) => {
    return instanceId == null ? null : String(instanceId);
  };

  const setActiveFloatingCommentInstance = (instanceId: unknown = null) => {
    activeFloatingCommentInstanceId.value = normalizeFloatingCommentInstanceId(instanceId);
  };

  const clearActiveCommentSelection = () => {
    caretActivatedCommentId.value = null;
    activeComment.value = null;
    setActiveFloatingCommentInstance(null);
  };

  const doesFloatingInstanceBelongToComment = (instanceId: unknown, commentId: unknown) => {
    if (instanceId == null || commentId == null) {
      return false;
    }

    return getFloatingCommentInstances.value.some(
      (instance) =>
        String(instance.id) === String(instanceId) &&
        String(instance.comment?.commentId ?? instance.threadId ?? '') === String(commentId),
    );
  };

  const syncActiveFloatingInstanceWithComment = (commentId: unknown) => {
    if (!doesFloatingInstanceBelongToComment(activeFloatingCommentInstanceId.value, commentId)) {
      setActiveFloatingCommentInstance(null);
    }
  };

  const setActiveCommentFromCaret = (
    documentId: string,
    ids: readonly string[],
    activeChangeIds: readonly string[] = [],
  ) => {
    if (hasCommentDraft.value) return;
    const dismissed = resolvedCommentDismissedFromCaret;
    if (
      dismissed &&
      (!commentsList.value.includes(dismissed) ||
        !isCommentResolved(dismissed) ||
        !belongsToDocument(dismissed, documentId) ||
        !ids.some((id) => getCommentAliasIds(dismissed).includes(id)))
    ) {
      resolvedCommentDismissedFromCaret = null;
    }
    const active = getComment(activeComment.value);
    if (
      !isActiveCommentFromCaret.value &&
      active?.trackedChange &&
      belongsToDocument(active, documentId) &&
      activeChangeIds.some((id) => id === active.trackedChangeCanonicalId || getCommentAliasIds(active).includes(id))
    )
      return;
    const candidates = ids.flatMap((id) => {
      const comment = [...getGroupedComments.value.parentComments, ...resolvedOrdinaryRoots.value].find(
        (row) =>
          !isTrackedChangeThread(row) &&
          row !== resolvedCommentDismissedFromCaret &&
          belongsToDocument(row, documentId) &&
          getCommentAliasIds(row).includes(id),
      );
      return comment ? [comment] : [];
    });
    const comment = candidates.find((row) => row.commentId === activeComment.value) ?? candidates[0];
    if (!comment) {
      if (isActiveCommentFromCaret.value) clearActiveCommentSelection();
      return;
    }
    if (comment.commentId === activeComment.value && !isActiveCommentFromCaret.value) return;
    caretActivatedCommentId.value = comment.commentId;
    commentsListActivatedCommentId.value = null;
    activeComment.value = comment.commentId;
    syncActiveFloatingInstanceWithComment(comment.commentId);
  };

  function canonicalizeActiveCommentAlias() {
    const activeId = normalizeCommentId(activeComment.value);
    if (!activeId) return false;

    const comment = getComment(activeId);
    const canonicalId = normalizeCommentId(comment?.commentId);
    if (!canonicalId || canonicalId === activeId) return false;

    activeComment.value = canonicalId;
    syncActiveFloatingInstanceWithComment(canonicalId);
    return true;
  }

  const setViewingVisibility = ({
    documentMode,
    commentsVisible,
    trackChangesVisible,
  }: { documentMode?: unknown; commentsVisible?: unknown; trackChangesVisible?: unknown } = {}) => {
    if (typeof documentMode === 'string') {
      viewingVisibility.documentMode = documentMode;
    }
    if (typeof commentsVisible === 'boolean') {
      viewingVisibility.commentsVisible = commentsVisible;
    }
    if (typeof trackChangesVisible === 'boolean') {
      viewingVisibility.trackChangesVisible = trackChangesVisible;
    }
  };

  const release = () => {
    discardReply();
    resolvedCommentDismissedFromCaret = null;
    for (const timer of Object.values(debounceTimers)) clearTimeout(timer);
    committedReviewPresentations.value = {};
    commentsList.value = [];
    reviewDirectoryList.value = [];
    pendingComment.value = null;
    commentsParentElement.value = null;
    for (const key of Object.keys(commentsConfig)) Reflect.deleteProperty(commentsConfig, key);
    Object.assign(commentsConfig, defaultCommentsConfig());
  };

  return {
    release,
    discardReply,
    COMMENT_EVENTS,
    hasSyncedCollaborationComments,
    editingCommentId,
    activeComment,
    isActiveCommentFromCaret,
    isActiveCommentFromCommentsList,
    commentActivationRevision,
    replyingCommentId,
    hasCommentDraft,
    activeFloatingCommentInstanceId,
    suppressInternalExternal,
    pendingComment,
    currentCommentText,
    currentCommentMentions,
    commentsList,
    reviewDirectoryList,
    isCommentsListVisible,
    isReviewDirectoryActive,
    isReviewDirectoryLoading,
    reviewAnalysisProgress,
    generalCommentIds,
    editorCommentIds,
    commentsParentElement,
    editorCommentPositions,
    hasInitializedLocations,
    isCommentHighlighted,

    floatingCommentsOffset,
    committedReviewPresentations,
    skipSelectionUpdate,
    isFloatingCommentsReady,
    instantSidebarAlignmentTargetY,
    instantSidebarAlignmentThreadId,
    instantSidebarAlignmentInstanceId,
    getConfig,
    documentsWithConverations,
    getGroupedComments,
    getGroupedReviewDirectory,
    hasOpenTrackedChanges,
    getFloatingComments,
    getFloatingCommentInstances,
    getCommentAliasIds,
    getTrackedChangeThread,
    getCommentPositionKey,
    getCommentPosition,
    resolveCommentPositionEntry,
    getCommentDocumentId,
    belongsToDocument,

    viewingVisibility,
    isViewingMode,
    shouldRenderReviewInViewing,

    init,
    setViewingVisibility,
    getComment,
    setActiveComment,
    beginExplicitCommentActivation,
    setActiveCommentFromCaret,
    getPendingComment,
    showAddComment,
    addComment,
    addHydratedComment,
    cancelComment,
    deleteComment,
    removePendingComment,
    cancelPendingCommentRequest,
    removeCommentsForDocument,
    setReviewDirectoryFromV2,
    clearReviewDirectory,
    handleEditorLocationsUpdate,
    clearEditorCommentPositions,
    handleTrackedChangeUpdate,
    syncResolvedCommentsWithDocument,
    setActiveFloatingCommentInstance,
    requestInstantSidebarAlignment,
    peekInstantSidebarAlignment,
    clearInstantSidebarAlignment,
    decideTrackedChangeFromSidebar,

    v2CommentsAdapter,
    setV2CommentsAdapter,
    getV2CommentsAdapter,
    applyReviewWindowFromV2,
    reconcileCommentsFromV2,
    announceV2CommentCreated,
    dropCommentsFromMutationImpact,
    isV2EditorActive,

    replyCommentV2,
    editCommentV2,
    resolveCommentV2,
    reopenCommentV2,

    v2TrackedChangesAdapter,
    setV2TrackedChangesAdapter,
    getV2TrackedChangesAdapter,
    getV2TrackedChangeRowCount,
    reconcileTrackedChangeMutationFromV2,
    reconcileTrackedChangesFromV2,
    remapTrackedChangeIdentities,
  };
});

export type CommentsStore = ReturnType<typeof useCommentsStore>;
