<script setup lang="ts">
import { computed, ref, shallowRef, onMounted, onBeforeUnmount, nextTick, watch } from 'vue';
import type { ComponentPublicInstance, PropType, Ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useSuperDocInstance } from '../../composables/use-superdoc-instance';
import { getSuperDocUiOwnerId } from '../../core/superdoc-ui-owner.js';
import { useCommentsStore } from '../../stores/comments-store';
import { useSuperdocStore } from '../../stores/superdoc-store';
import {
  getPreferredCommentFocusTargetClientY,
  getVisibleThreadAnchorClientY,
  getVisibleThreadHighlightClientY,
  scrollThreadAnchorToFocusTarget,
} from '../../helpers/comment-focus.js';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import InternalDropdown from './InternalDropdown.vue';
import CommentHeader from './CommentHeader.vue';
import CommentInput from './CommentInput.vue';
import CommentCardBody from './CommentCardBody.vue';
import CommentCollapsedReplies from './CommentCollapsedReplies.vue';
import CommentComposer from './CommentComposer.vue';
import CommentFormActions from './CommentFormActions.vue';
import CommentResolvedBadge from './CommentResolvedBadge.vue';
import { COMMENT_RECONCILIATION_TOKEN, type CommentModel } from './use-comment';
import { isCommentOwnedByCurrentUser, isCommentResolved } from './comment-params';
import { isAllowed, PERMISSIONS } from '../../core/collaboration/permissions.js';
import { trackedChangeThreadParentIdForComment } from './tracked-change-threading.js';
import { useSuperDocI18n } from '../../composables/use-superdoc-i18n.js';
import { useUiLang } from '../../composables/use-ui-lang.js';
import { selectionTargetFromTextTarget } from '../../public/ui/selection-targets.js';
import { trackedChangeLabelText } from './tracked-change-review-text.js';
import { renderCommentHtml } from './comment-urls.js';
import { commentBodyAsHtml, commentBodyExcerpt } from './comment-text-html.js';
import { FOCUSABLE_SELECTOR } from '../surfaces/focusable-selector.js';
import { isFiniteNumber } from '../../helpers/is-finite-number.js';
import {
  captureReplyOwner,
  commentEditSessions,
  commentReplySessions,
  interruptedReplies,
  type CommentEditSession,
  type CommentReplySession,
} from './comment-dialog-sessions';
import type {
  ClickOutsideEvent,
  DialogCommentsStore,
  DialogCommentsStoreRefs,
  DialogComponentProxy,
  DialogEditor,
  DialogSuperDoc,
  FocusableInput,
  MutationOutcome,
  PositionEntry,
  TrackedChangeDecision,
  TrackedChangeDecisionFailure,
  V2CommentsAdapter,
  V2TrackedChangesAdapter,
} from './comment-dialog-types';
import { CLICK_OUTSIDE_IGNORED_SELECTORS, findIgnoredElementByGeometry } from './comment-dialog-click-outside';
import {
  getCommentFocusThreadId,
  getV2ExistingReplyParentId,
  getV2TrackedChangeCommentTarget,
  trackedChangeStoryType,
} from './comment-thread-targets';
import { isDialogAlreadyAlignedWithTarget, shouldIncludeThreadAlias } from './comment-thread-geometry';
import { useCommentV2Capabilities } from './use-comment-v2-capabilities';

const emit = defineEmits<{
  ready: [payload: { commentId: string | null | undefined; elementRef: Ref<HTMLElement | null> }];
  'dialog-exit': [];
  resize: [];
}>();
const i18n = useSuperDocI18n();
const { t } = i18n;
const uiLang = useUiLang();

const props = defineProps({
  comment: {
    type: Object as PropType<CommentModel>,
    required: true,
  },
  autoFocus: {
    type: Boolean,
    default: false,
  },
  parent: {
    type: Object as PropType<HTMLElement | null>,
    required: false,
  },
  floatingInstanceId: {
    type: String as PropType<string | null>,
    default: null,
  },
  floatingPageIndex: {
    type: Number as PropType<number | null>,
    default: null,
  },
  floatingPositionEntry: {
    type: Object as PropType<PositionEntry | null>,
    default: null,
  },
  isFloatingInstanceActive: {
    type: Boolean as PropType<boolean | undefined>,
    default: undefined,
  },
  inCommentsList: {
    type: Boolean,
    default: false,
  },
  threadComments: {
    type: Array as PropType<CommentModel[] | null>,
    default: null,
  },
});

const { proxy: componentProxy } = useSuperDocInstance();
const proxy = componentProxy as DialogComponentProxy;
const superdocStore = useSuperdocStore();
const piniaCommentsStore = useCommentsStore();
const commentsStore: DialogCommentsStore = piniaCommentsStore;
const editSessionOwner = {};
const replySessionOwner = {};
const retireOwnEditSession = () => {
  if (commentEditSessions.get(commentsStore)?.owner === editSessionOwner) {
    commentEditSessions.delete(commentsStore);
  }
};
const retireOwnReplySession = () => {
  if (commentReplySessions.get(superdocStore)?.owner === replySessionOwner) {
    commentReplySessions.delete(superdocStore);
    if (commentsStore.replyingCommentId === props.comment.commentId) commentsStore.replyingCommentId = null;
  }
};

const {
  addComment,
  cancelComment,
  deleteComment,
  getCommentAliasIds,
  removePendingComment,
  getCommentDocumentId,
  requestInstantSidebarAlignment,
  resolveCommentPositionEntry,
  clearInstantSidebarAlignment,
  setActiveFloatingCommentInstance,
} = commentsStore;
const {
  suppressInternalExternal,
  getConfig,
  activeComment,
  isActiveCommentFromCaret,
  activeFloatingCommentInstanceId,
  floatingCommentsOffset,
  pendingComment,
  currentCommentText,
  currentCommentMentions,
  editingCommentId,
  editorCommentPositions,
  isCommentHighlighted,
}: DialogCommentsStoreRefs = storeToRefs(piniaCommentsStore);

const isInternal = ref(true);
const commentInput = ref<FocusableInput | null>(null);
const editCommentInputs = ref(new Map<string, FocusableInput>());
const trackedChangeDecisionFailure = ref<TrackedChangeDecisionFailure | null>(null);

const setEditCommentInputRef = (commentId: string | undefined) => (el: Element | ComponentPublicInstance | null) => {
  if (!commentId) return;
  if (el) {
    editCommentInputs.value.set(commentId, el as FocusableInput);
    if (editingCommentId.value === commentId) {
      nextTick(() => {
        focusEditInput(commentId);
      });
    }
  } else {
    editCommentInputs.value.delete(commentId);
  }
};

const focusEditInput = (commentId: string) => {
  const input = editCommentInputs.value.get(commentId);
  input?.focus?.();
};
const commentDialogElement = ref<HTMLElement | null>(null);
const replyTextarea = () =>
  commentDialogElement.value?.querySelector<HTMLTextAreaElement>(
    ':scope > .sd-comment-composer textarea[data-sd-comment-text]',
  );
const activeElementForReply = (input: HTMLElement) => {
  const root = input.getRootNode();
  const win = input.ownerDocument.defaultView;
  return (win && root instanceof win.ShadowRoot ? root.activeElement : null) ?? input.ownerDocument.activeElement;
};

const canRestoreReplyFocus = (doc: Document) => doc.defaultView === doc.defaultView?.parent || doc.hasFocus();

const getThreadHighlightLookupIds = (commentOrId: CommentModel) => {
  const lookupIds = new Set(getCommentAliasIds(commentOrId));
  const { key, entry } = resolveCommentPositionEntry(commentOrId);

  if (key) {
    lookupIds.add(key);
  }

  if (!entry) {
    return [...lookupIds];
  }

  Object.entries(editorCommentPositions.value ?? {}).forEach(([id, candidateEntry]) => {
    if (shouldIncludeThreadAlias(entry, candidateEntry)) {
      lookupIds.add(id);
    }
  });

  return [...lookupIds];
};

const currentFloatingInstanceId = computed(() => {
  return props.floatingInstanceId ?? props.comment.commentId ?? null;
});

const isDialogActive = computed(() => {
  if (typeof props.isFloatingInstanceActive === 'boolean') {
    return props.isFloatingInstanceActive;
  }

  if (activeComment.value !== props.comment.commentId) {
    return false;
  }

  if (props.floatingInstanceId == null) {
    return true;
  }

  return activeFloatingCommentInstanceId.value === props.floatingInstanceId;
});

const beginActivation = () =>
  commentsStore.beginExplicitCommentActivation(props.inCommentsList ? (props.comment.commentId ?? null) : null);

const isPendingNewComment = computed(() => {
  return pendingComment.value && pendingComment.value.commentId === props.comment.commentId;
});

const showSeparator = computed(() => (index: number) => {
  const visible = visibleComments.value;
  if (showInputSection.value && index === visible.length - 1) return true;
  return visible.length > 1 && index !== visible.length - 1;
});

const commentsAreReadOnly = () => getConfig.value?.readOnly === true;
const resolveIsDisabled = () => getConfig.value?.allowResolve === false;

const showInputSection = computed(() => {
  return (
    !isActiveCommentFromCaret.value &&
    !commentsAreReadOnly() &&
    isDialogActive.value &&
    !isCommentResolved(props.comment) &&
    !isEditingAnyComment.value
  );
});

const readOnlyMutationOutcome = () => ({ ok: false, reason: 'read-only-document' });
const resolveDisabledOutcome = () => ({ ok: false, reason: 'resolve-disabled' });
const trackedChangeDecisionsAreDisabled = () => {
  const allowDecisions = proxy.$superdoc?.interactionConfig?.trackedChanges?.allowDecisions;
  if (typeof allowDecisions === 'boolean') return !allowDecisions;
  return commentsAreReadOnly();
};
const trackedChangeDecisionDisabledOutcome = () => ({
  ok: false,
  reason: commentsAreReadOnly() ? 'read-only-document' : 'tracked-change-decisions-disabled',
});

const isReplying = ref(false);
watch(
  isReplying,
  (replying) => {
    if (replying) commentsStore.replyingCommentId = props.comment.commentId ?? null;
    else if (commentsStore.replyingCommentId === props.comment.commentId) commentsStore.replyingCommentId = null;
  },
  { flush: 'sync' },
);
const isSubmittingReply = ref(false);
const isSubmittingNewComment = ref(false);
const isSubmittingDelete = ref(false);
const editApplicationPending = shallowRef<CommentEditSession['applicationPending'] | null>(null);
const isSubmittingApplicationAction = computed(
  () => isSubmittingDelete.value || (isEditingAnyComment.value && editApplicationPending.value?.value === true),
);
const hasApplicationAction = () => {
  const ui = proxy.$superdoc.config.ui;
  return Boolean(ui && typeof ui.comments === 'object' && typeof ui.comments?.onAction === 'function');
};
const readV2CommentsAdapter = () =>
  (proxy.$superdoc?.activeEditor?.v2Comments as V2CommentsAdapter | null | undefined) ?? null;
const readV2TrackedChangesAdapter = () =>
  (proxy.$superdoc?.activeEditor?.v2TrackedChanges as V2TrackedChangesAdapter | null | undefined) ?? null;
const {
  refreshActiveEditor,
  isV2Mode,
  v2CommentsAdapter,
  v2WriteCapability,
  isV2WriteDisabled,
  v2ReplyDisabledReason,
  getDecisionDisabledReason,
  getReopenDisabledReason,
  v2OverflowWriteDisabledReason,
} = useCommentV2Capabilities({
  proxy,
  documentMode: () => commentsStore.viewingVisibility.documentMode,
  isPendingNewComment,
  isSubmittingReply,
  isSubmittingApplicationAction,
  commentsAreReadOnly,
  readV2CommentsAdapter,
  readV2TrackedChangesAdapter,
});
watch(
  [currentCommentText, currentCommentMentions],
  () => {
    const session = commentReplySessions.get(superdocStore);
    if (session?.owner === replySessionOwner) session.draftRevision++;
  },
  { deep: true, flush: 'sync' },
);
const commentSaveFailure = ref('');
const commentSaveFailureMessage = (outcome?: MutationOutcome, hasDraft = true) => {
  if (outcome?.noticeKey) {
    return `${t(outcome.noticeKey)}${hasDraft ? ` ${t('comments.actionDraftKept')}` : ''}`;
  }
  const failure =
    outcome?.detail === 'document-mode-read-only'
      ? t('comments.saveFailedReadOnly')
      : outcome?.code === 'PERMISSION_DENIED'
        ? t('comments.saveFailedPermission')
        : t('comments.saveFailed');
  return `${failure} ${hasDraft ? t('comments.saveFailedDraftKept') : t('comments.saveFailedTryAgain')}`;
};
const focusReplyContainer = (target: HTMLElement) => {
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  const clearTabIndex = () => target.removeAttribute('tabindex');
  if (activeElementForReply(target) === target) target.addEventListener('blur', clearTabIndex, { once: true });
  else clearTabIndex();
};

const retainReplyFocus = (session: CommentReplySession) => {
  const composer = commentDialogElement.value?.querySelector<HTMLElement>(':scope > .sd-comment-composer');
  if (!composer || !composer.contains(activeElementForReply(composer))) return;
  const popover = composer.closest('.superdoc__compact-comment-popover');
  const target = popover
    ? props.parent
    : composer.closest<HTMLElement>('.superdoc__right-sidebar[role="complementary"]');
  if (!target || (!popover && !isSidebarCard.value)) return;
  nextTick(() => {
    const doc = target.ownerDocument;
    if (composer.isConnected || popover?.isConnected || !target.isConnected || target.isContentEditable) return;
    if (!session.canResume() || !canRestoreReplyFocus(doc)) return;
    const focused = activeElementForReply(target);
    if (focused && focused !== doc.body && focused.isConnected) return;
    focusReplyContainer(target);
  });
};

const publishReplySession: CommentReplySession['publish'] = (session, reason) => {
  if (
    commentReplySessions.get(superdocStore) !== session ||
    session.owner !== replySessionOwner ||
    session.threadId !== props.comment.commentId ||
    session.fileId !== props.comment.fileId
  )
    return;
  isSubmittingReply.value = session.submission !== null;
  if (reason === 'submission') return;
  isReplying.value = session.open;
  if (reason === 'peer-resolution') retainReplyFocus(session);
  commentSaveFailure.value = session.failure;
  if (session.failure) nextTick(() => emit('resize'));
};
const readReplySelection = (): CommentReplySession['selection'] => {
  const input = replyTextarea();
  return input ? [input.selectionStart, input.selectionEnd, input.selectionDirection] : undefined;
};
const startReply = () => {
  if (commentsAreReadOnly()) return readOnlyMutationOutcome();
  if (isV2WriteDisabled.value) {
    return { ok: false, reason: v2WriteCapability.value?.reason ?? 'v2-write-unavailable' };
  }
  beginActivation();
  const ownsReply = captureReplyOwner(proxy.$superdoc.activeEditor, v2CommentsAdapter.value, superdocStore.user);
  const pendingDraft = pendingComment.value;
  const edit = editingCommentId.value;
  const session: CommentReplySession = {
    owner: replySessionOwner,
    ownsReply,
    readSelection: readReplySelection,
    threadId: props.comment.commentId,
    fileId: props.comment.fileId,
    canResume: () =>
      !commentsAreReadOnly() &&
      ownsReply(proxy.$superdoc.activeEditor, readV2CommentsAdapter(), superdocStore.user) &&
      pendingComment.value === pendingDraft &&
      editingCommentId.value === edit,
    isRecipientCurrent: () =>
      session.owner === replySessionOwner &&
      isDialogActive.value &&
      session.threadId === props.comment.commentId &&
      session.fileId === props.comment.fileId,
    draftRevision: 0,
    open: true,
    submission: null,
    failure: '',
    publish: publishReplySession,
  };
  const interrupted = interruptedReplies.get(superdocStore);
  interruptedReplies.delete(superdocStore);
  if (
    interrupted &&
    interrupted.threadId === session.threadId &&
    interrupted.fileId === session.fileId &&
    commentsStore.commentsList.includes(interrupted.thread) &&
    interrupted.ownsReply(proxy.$superdoc.activeEditor, readV2CommentsAdapter(), superdocStore.user) &&
    !commentsStore.hasCommentDraft &&
    session.canResume()
  ) {
    currentCommentText.value = interrupted.text;
    currentCommentMentions.value = interrupted.mentions;
    session.selection = interrupted.selection;
    session.submission = interrupted.submission;
    session.draftRevision = interrupted.submission?.revision ?? 0;
  }
  commentReplySessions.set(superdocStore, session);
  session.publish(session);
  nextTick(() => {
    if (commentReplySessions.get(superdocStore) !== session || !session.isRecipientCurrent()) return;
    commentInput.value?.focus?.();
    if (session.selection) replyTextarea()?.setSelectionRange(...session.selection);
    emit('resize');
  });
};

watch(
  [() => props.comment.commentId, () => props.comment.fileId],
  () => {
    const editSession = commentEditSessions.get(commentsStore);
    const replySession = commentReplySessions.get(superdocStore);
    if (editSession?.owner !== editSessionOwner && replySession?.owner !== replySessionOwner) return;
    if (editSession?.owner === editSessionOwner) {
      retireOwnEditSession();
    }
    retireOwnReplySession();
    isReplying.value = false;
    isSubmittingReply.value = false;
    commentSaveFailure.value = '';
  },
  { flush: 'sync' },
);

const comments = computed(() => {
  const parentComment = props.comment;
  if (Array.isArray(props.threadComments)) {
    return [...props.threadComments].sort((a, b) => {
      if (a.commentId === parentComment.commentId) return -1;
      if (b.commentId === parentComment.commentId) return 1;
      return a.createdTime - b.createdTime;
    });
  }
  if (parentComment.trackedChange) {
    return commentsStore.getTrackedChangeThread(parentComment);
  }
  const allComments = commentsStore.commentsList;
  const threadComments = allComments.filter((comment) => {
    const isThreadedComment = comment.parentCommentId === parentComment.commentId;
    const isThisComment = comment.commentId === parentComment.commentId;
    return isThreadedComment || isThisComment;
  });

  return threadComments.sort((a, b) => {
    if (a.commentId === parentComment.commentId) return -1;
    if (b.commentId === parentComment.commentId) return 1;
    return a.createdTime - b.createdTime;
  });
});

const renderedCommentTexts = computed(
  () => new Map(comments.value.map((comment) => [comment.commentId, renderCommentHtml(commentBodyAsHtml(comment))])),
);

const trackedChangeLabelFor = (comment: CommentModel) =>
  trackedChangeLabelText(i18n, comment.trackedChangeLabelMessage, comment.trackedChangeLabel);

const handleDialogClick = (event: MouseEvent) => {
  if (event.target instanceof Element && event.target.closest('.comment a[href]')) return;
  event.preventDefault();
  return setFocus();
};

let isPointerPressed = false;
const releasePointerPress = () => {
  isPointerPressed = false;
};
const notePointerPress = () => {
  isPointerPressed = true;
  document.addEventListener('pointerup', releasePointerPress, { capture: true, once: true });
  document.addEventListener('pointercancel', releasePointerPress, { capture: true, once: true });
};

const handleDialogFocusIn = (event: FocusEvent) => {
  if (isPointerPressed || commentsStore.hasCommentDraft) return;
  const cameFrom = event.relatedTarget;
  if (cameFrom instanceof Node && commentDialogElement.value?.contains(cameFrom)) return;
  if (isDialogActive.value && !isActiveCommentFromCaret.value) return;
  void setFocus();
};

const handleDialogKeydown = (event: KeyboardEvent) => {
  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  if (!commentsStore.hasCommentDraft) void setFocus();
};

const isSidebarCard = computed(() => props.floatingInstanceId != null && !props.inCommentsList);
const hasOwnKeyboardControl = ref(true);
const isReplyControl = (element: Element) => element.closest('.reply-pill, .sd-comment-composer') !== null;
const measureOwnKeyboardControls = () => {
  const card = commentDialogElement.value;
  if (!card || document.activeElement === card) return;
  hasOwnKeyboardControl.value = Array.from(card.querySelectorAll(FOCUSABLE_SELECTOR)).some(
    (element) => !isReplyControl(element),
  );
};
const cardTabIndex = computed(() => (isSidebarCard.value && !hasOwnKeyboardControl.value ? 0 : undefined));
let keyboardControlObserver: MutationObserver | null = null;
const observeOwnKeyboardControls = () => {
  const card = commentDialogElement.value;
  if (!card) return;
  measureOwnKeyboardControls();
  keyboardControlObserver = new MutationObserver(measureOwnKeyboardControls);
  keyboardControlObserver.observe(card, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['disabled', 'href', 'tabindex'],
  });
};

const dialogAccessibleLabel = computed(() => {
  if (props.comment.trackedChangeLabel) return trackedChangeLabelFor(props.comment)?.text;
  if (props.comment.trackedChange) return t('comments.trackedChangeThread');
  if (!props.comment.creatorName) return t('comments.commentThread');
  const excerpt = isPendingNewComment.value ? '' : commentBodyExcerpt(props.comment);
  return excerpt
    ? t('comments.commentThreadByExcerpt', { name: props.comment.creatorName, excerpt })
    : t('comments.commentThreadBy', { name: props.comment.creatorName });
});

const textExpanded = ref(false);
const parentBodyRef = ref<HTMLElement | null>(null);
const isTextOverflowing = ref(false);
const shouldTruncate = computed(() => !textExpanded.value);
const bodyOverflowClass = computed(() => ({
  'is-truncated': shouldTruncate.value,
  'is-scrollable': textExpanded.value && isTextOverflowing.value,
}));
const overflowToggle = computed(() => {
  if (!isTextOverflowing.value) return null;
  return shouldTruncate.value ? 'more' : 'less';
});
const toggleTruncation = () => {
  textExpanded.value = !textExpanded.value;
  nextTick(() => emit('resize'));
};
const setParentBodyRef = (el: Element | ComponentPublicInstance | null) => {
  parentBodyRef.value = el as HTMLElement | null;
};
const checkOverflow = () => {
  if (textExpanded.value) return;
  const el = parentBodyRef.value;
  if (!el) {
    isTextOverflowing.value = false;
    return;
  }
  isTextOverflowing.value = el.scrollHeight > el.clientHeight + 1;
};
watch(parentBodyRef, () => {
  nextTick(checkOverflow);
});

const isEditingCommentInThisThread = () => {
  if (!editingCommentId.value) return false;
  return comments.value.some((comment) => comment.commentId === editingCommentId.value);
};

let pendingResolveCompletion: { activationRevision: number } | null = null;

watch(isDialogActive, (active) => {
  if (!active) {
    const completion = pendingResolveCompletion;
    const ownsCleanup = completion?.activationRevision === commentsStore.commentActivationRevision;
    if (isReplying.value || isEditingCommentInThisThread()) {
      currentCommentText.value = '';
      currentCommentMentions.value = [];
      editingCommentId.value = null;
    }
    textExpanded.value = false;
    threadExpanded.value = false;
    isReplying.value = false;
    retireOwnReplySession();
    if (completion && ownsCleanup) completion.activationRevision = commentsStore.commentActivationRevision;
    nextTick(() => emit('resize'));
  }
});

const threadExpanded = ref(false);
const childComments = computed(() => comments.value.slice(1));

const shouldCollapseThread = computed(() => {
  if (threadExpanded.value) return false;
  return childComments.value.length >= 2;
});

const visibleComments = computed(() => {
  if (!shouldCollapseThread.value) return comments.value;
  const parent = comments.value[0];
  const last = childComments.value[childComments.value.length - 1];
  return [parent, last].filter(Boolean);
});

const overflowMeasurementKey = computed(() => {
  const comment = visibleComments.value[0];
  if (!comment) return '';
  return JSON.stringify({
    commentId: comment.commentId,
    commentText: comment.commentText,
    trackedChange: comment.trackedChange,
    trackedChangeText: comment.trackedChangeText,
    deletedText: comment.deletedText,
    trackedChangeLabel: comment.trackedChangeLabel,
    trackedChangeDisplayType: comment.trackedChangeDisplayType,
    trackedChangeDetailLines: comment.trackedChangeDetailLines,
  });
});

watch(overflowMeasurementKey, () => {
  nextTick(checkOverflow);
});

const collapsedReplyCount = computed(() => {
  if (!shouldCollapseThread.value) return 0;
  return childComments.value.length - 1;
});

const collapsedReplyAuthors = computed(() => {
  if (!shouldCollapseThread.value) return [];
  const hidden = childComments.value.slice(0, -1);
  const seen = new Set<string | null | undefined>();
  return hidden
    .map((c: CommentModel & { email?: string | null }) =>
      typeof c.getCommentUser === 'function'
        ? c.getCommentUser()
        : { name: c.creatorName, email: c.creatorEmail || c.email },
    )
    .filter((u) => {
      if (!u) return false;
      const key = u.email || u.name;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3);
});

const expandThread = async () => {
  threadExpanded.value = true;
  setFocus();
  await nextTick();
  emit('resize');
  focusFirstRevealedReply();
};

const focusFirstRevealedReply = () => {
  const reply = commentDialogElement.value?.querySelectorAll<HTMLElement>('.conversation-item')[1];
  if (!reply) return;
  reply.tabIndex = -1;
  reply.addEventListener('blur', () => reply.removeAttribute('tabindex'), { once: true });
  reply.focus({ preventScroll: true });
};

const isInternalDropdownDisabled = computed(() => {
  if (isCommentResolved(props.comment)) return true;
  return commentsAreReadOnly();
});

const isEditingThisComment = computed(() => (comment: CommentModel) => {
  return isDialogActive.value && editingCommentId.value === comment.commentId;
});

const isEditingAnyComment = computed(() => {
  if (!editingCommentId.value || !isDialogActive.value) return false;
  return comments.value.some((c) => c.commentId === editingCommentId.value);
});

const shouldShowInternalExternal = computed(() => {
  if (commentsAreReadOnly()) return false;
  if (!proxy.$superdoc.config.isInternal) return false;
  if (isV2Mode.value) return false;
  return !suppressInternalExternal.value && !props.comment.trackedChange;
});

const hasTextContent = computed(() => {
  return Boolean(currentCommentText.value?.replace(/<[^>]*>/g, '').trim());
});

const setFocus = async () => {
  beginActivation();
  const editor = proxy.$superdoc.activeEditor;
  const v2Adapter = editor?.editorVersion === 2 ? readV2CommentsAdapter() : null;
  const isTrackedChange = Boolean(props.comment?.trackedChange);
  const targetClientY = getPreferredCommentFocusTargetClientY();
  const isInstanceScopedDialog = props.floatingInstanceId != null;
  const willChangeActiveDialog =
    !isCommentResolved(props.comment) &&
    (activeComment.value !== props.comment.commentId ||
      (isInstanceScopedDialog && currentFloatingInstanceId.value !== activeFloatingCommentInstanceId.value));
  let instantAlignmentTargetY = targetClientY;

  if (v2Adapter) {
    const linkedTrackedChangeId =
      !isTrackedChange && !isCommentResolved(props.comment) && String(props.comment?.trackedChangeParentId ?? '').trim()
        ? props.comment.trackedChangeParentId
        : null;
    const trackedChangeAdapter =
      editor?.editorVersion === 2 && (isTrackedChange || linkedTrackedChangeId != null)
        ? readV2TrackedChangesAdapter()
        : null;
    const linkedTrackedChange = linkedTrackedChangeId != null ? commentsStore.getComment(linkedTrackedChangeId) : null;
    const trackedChangeTarget = isTrackedChange
      ? props.comment
      : linkedTrackedChange?.trackedChange
        ? linkedTrackedChange
        : linkedTrackedChangeId;
    let result = await (trackedChangeAdapter
      ? trackedChangeAdapter.focusTrackedChange(trackedChangeTarget)
      : v2Adapter.focusComment(props.comment));
    if (!isTrackedChange && result?.reason === 'tracked-change-anchor-not-found') {
      result = await v2Adapter.focusComment(props.comment);
    }
    if (!result?.ok) {
      clearInstantSidebarAlignment();
      return result;
    }
    beginActivation();
    if (!isCommentResolved(props.comment)) {
      activeComment.value = props.comment.commentId;
      if (props.floatingInstanceId) {
        setActiveFloatingCommentInstance(props.floatingInstanceId);
      }
    }
    if (willChangeActiveDialog && !isInstanceScopedDialog) {
      requestInstantSidebarAlignment(targetClientY, props.comment.commentId, props.floatingInstanceId ?? null);
    } else if (isInstanceScopedDialog && !isCommentResolved(props.comment)) {
      await nextTick();
      const { entry } = resolveCommentPositionEntry(props.comment);
      const anchorClientY = getVisibleThreadAnchorClientY(props.parent, props.floatingPositionEntry ?? entry);
      if (Number.isFinite(anchorClientY)) {
        requestInstantSidebarAlignment(anchorClientY, props.comment.commentId, props.floatingInstanceId);
      } else {
        clearInstantSidebarAlignment();
      }
    } else {
      clearInstantSidebarAlignment();
    }
    return result;
  }

  if (editor) {
    const { entry: resolvedFocusEntry } = resolveCommentPositionEntry(props.comment);
    const focusEntry = props.floatingPositionEntry ?? resolvedFocusEntry;
    const usePageScopedAnchorOnly =
      Number.isFinite(props.floatingPageIndex) &&
      trackedChangeStoryType(props.comment?.trackedChangeStory) === 'headerFooterPart';
    const visibleAnchorTargetY = getVisibleThreadAnchorClientY(props.parent, focusEntry);
    const visibleHighlightTargetY = usePageScopedAnchorOnly
      ? null
      : getVisibleThreadHighlightClientY(getThreadHighlightLookupIds(props.comment));
    const visibleThreadTargetY = Number.isFinite(visibleHighlightTargetY)
      ? visibleHighlightTargetY
      : visibleAnchorTargetY;
    const shouldSkipFocusScroll = isDialogAlreadyAlignedWithTarget(commentDialogElement.value, visibleThreadTargetY);
    const presentation = null;
    let reachableTargetY = null;

    if (!isTrackedChange) {
      const cursorId = getCommentFocusThreadId(props.comment);
      const fallbackThreadId = props.comment.commentId;
      reachableTargetY = shouldSkipFocusScroll
        ? null
        : scrollThreadAnchorToFocusTarget(presentation, cursorId, fallbackThreadId, targetClientY);
    }
    if (isFiniteNumber(visibleHighlightTargetY)) {
      instantAlignmentTargetY = visibleHighlightTargetY;
    } else if (isFiniteNumber(visibleAnchorTargetY)) {
      instantAlignmentTargetY = visibleAnchorTargetY;
    } else if (isFiniteNumber(reachableTargetY)) {
      instantAlignmentTargetY = reachableTargetY;
    }
  }

  if (willChangeActiveDialog && !isInstanceScopedDialog) {
    if (props.floatingInstanceId) {
      requestInstantSidebarAlignment(instantAlignmentTargetY, props.comment.commentId, props.floatingInstanceId);
    } else {
      requestInstantSidebarAlignment(instantAlignmentTargetY, props.comment.commentId);
    }
  } else {
    clearInstantSidebarAlignment();
  }

  if (!isCommentResolved(props.comment)) {
    activeComment.value = props.comment.commentId;
    if (props.floatingInstanceId) {
      setActiveFloatingCommentInstance(props.floatingInstanceId);
    }
  }
};

defineExpose({ activate: setFocus });

const handleClickOutside = (e: ClickOutsideEvent) => {
  const targetElement = e.target instanceof Element ? e.target : e.target?.parentElement;
  const elementAtPoint = document.elementFromPoint(e.clientX, e.clientY);
  const isOwnLayoutControl = (element: Element | null | undefined) => {
    const control = element?.closest(
      '.sd-comments-layout-control, .sd-toolbar-overflow-trigger, [data-sd-comments-layout-option]',
    );
    const owner = control?.closest('[data-superdoc-ui-owner]')?.getAttribute('data-superdoc-ui-owner');
    return Boolean(owner && owner === getSuperDocUiOwnerId(proxy.$superdoc));
  };
  const clickedIgnoredTarget =
    targetElement?.closest?.(CLICK_OUTSIDE_IGNORED_SELECTORS) ||
    elementAtPoint?.closest?.(CLICK_OUTSIDE_IGNORED_SELECTORS) ||
    findIgnoredElementByGeometry(e.clientX, e.clientY);

  if (
    isOwnLayoutControl(targetElement) ||
    isOwnLayoutControl(elementAtPoint) ||
    clickedIgnoredTarget ||
    isCommentHighlighted.value
  )
    return;

  if (e.target.closest?.('.comments-dialog') && !commentDialogElement.value?.contains(e.target)) return;

  if (isPendingNewComment.value) {
    cancelComment(proxy.$superdoc);
    return;
  }

  if (!isDialogActive.value) return;

  floatingCommentsOffset.value = 0;
  emit('dialog-exit');
  activeComment.value = null;
  commentsStore.setActiveComment(proxy.$superdoc, activeComment.value);
  isCommentHighlighted.value = false;
};

const captureCommentEditorOwner = (editor = proxy.$superdoc.activeEditor!) => {
  const readAdapter = () => editor.v2Comments as V2CommentsAdapter;
  const adapter = readAdapter();
  const document = editor.doc;
  return {
    adapter,
    document,
    isCurrent: () => proxy.$superdoc.activeEditor === editor && readAdapter() === adapter && editor.doc === document,
  };
};

const focusReplyAfterPosting = () => {
  const reply = commentDialogElement.value?.querySelector<HTMLElement>('.reply-pill');
  if (!reply || !canRestoreReplyFocus(reply.ownerDocument)) return;
  const focused = activeElementForReply(reply);
  if (focused && focused !== reply.ownerDocument.body && focused.isConnected) return;
  reply.focus({ preventScroll: true });
};

const handleAddComment = async () => {
  if (commentsAreReadOnly()) return readOnlyMutationOutcome();
  if (isV2WriteDisabled.value) {
    return { ok: false, reason: v2WriteCapability.value?.reason ?? 'v2-write-unavailable' };
  }

  if (isV2Mode.value && v2CommentsAdapter.value && !isPendingNewComment.value) {
    if (isSubmittingReply.value) {
      return { ok: false, reason: 'reply-submit-in-flight' };
    }

    const session = commentReplySessions.get(superdocStore);
    const dialog = commentDialogElement.value;
    const focusWasInThread = dialog?.contains(activeElementForReply(dialog));
    const submit = dialog?.querySelector<HTMLButtonElement>(':scope > .sd-comment-composer .reply-btn-primary:focus');
    isSubmittingReply.value = true;
    commentSaveFailure.value = '';
    const submission = { revision: session?.draftRevision ?? 0 };
    let committed = false;
    let failure = '';
    if (session?.owner === replySessionOwner) {
      session.submission = submission;
      session.failure = '';
      session.publish(session);
    }
    try {
      const draftRevision = session?.draftRevision;
      const editorOwner = captureCommentEditorOwner();
      const threadId = props.comment.commentId;
      const fileId = props.comment.fileId;
      const pendingDraft = pendingComment.value;
      const edit = editingCommentId.value;
      const parentCommentId = getV2ExistingReplyParentId(props.comment);
      const trackedChangeTarget = getV2TrackedChangeCommentTarget(props.comment);
      const outcome = await commentsStore.replyCommentV2({
        superdoc: proxy.$superdoc,
        parentCommentId,
        text: currentCommentText.value,
        ...(currentCommentMentions.value.length ? { mentions: currentCommentMentions.value } : {}),
        ...(trackedChangeTarget ? { trackedChangeTarget } : {}),
        actionDraft: session,
        actionIsCurrent: () =>
          editorOwner.isCurrent() &&
          isDialogActive.value &&
          isReplying.value &&
          props.comment.commentId === threadId &&
          props.comment.fileId === fileId &&
          pendingComment.value === pendingDraft &&
          editingCommentId.value === edit &&
          commentReplySessions.get(superdocStore) === session &&
          session?.draftRevision === draftRevision,
      });
      committed = outcome?.ok === true || outcome?.committed === true;
      if (!outcome?.ok) failure = commentSaveFailureMessage(outcome);
      if (
        !session?.owner ||
        commentReplySessions.get(superdocStore) !== session ||
        !session.isRecipientCurrent() ||
        !session.canResume() ||
        !editorOwner.isCurrent() ||
        props.comment.commentId !== threadId ||
        props.comment.fileId !== fileId ||
        pendingComment.value !== pendingDraft ||
        editingCommentId.value !== edit ||
        !isDialogActive.value ||
        !isReplying.value
      )
        return outcome;
      if (!outcome?.ok) {
        session.failure = failure;
        session.publish(session);
        if (submit) {
          nextTick(() => {
            if (
              submit.isConnected &&
              !submit.disabled &&
              commentReplySessions.get(superdocStore) === session &&
              session.isRecipientCurrent() &&
              session.canResume() &&
              canRestoreReplyFocus(submit.ownerDocument) &&
              activeElementForReply(submit) === submit.ownerDocument.body
            ) {
              submit.focus({ preventScroll: true });
            }
          });
        }
        return outcome;
      }
      if (session.draftRevision !== draftRevision) return outcome;
      session.open = false;
      session.submission = null;
      session.failure = '';
      session.publish(session);
      commentReplySessions.delete(superdocStore);
      isReplying.value = false;
      currentCommentText.value = '';
      currentCommentMentions.value = [];
      nextTick(() => {
        emit('resize');
        if (focusWasInThread) focusReplyAfterPosting();
      });
      return outcome;
    } finally {
      const interrupted = interruptedReplies.get(superdocStore);
      if (interrupted?.submission === submission) {
        if (committed) interruptedReplies.delete(superdocStore);
        else interrupted.submission = null;
      }
      const currentSession = commentReplySessions.get(superdocStore);
      if (session) session.submission = null;
      if (currentSession && currentSession !== session && currentSession.submission === submission) {
        currentSession.submission = null;
        if (committed && currentSession.draftRevision === submission.revision && currentSession.canResume()) {
          currentCommentText.value = '';
          currentCommentMentions.value = [];
        }
        if (!committed && failure && currentSession.canResume() && currentSession.isRecipientCurrent()) {
          currentSession.failure = failure;
          currentSession.publish(currentSession);
        } else {
          currentSession.publish(currentSession, 'submission');
        }
      }
      if (session?.owner && currentSession === session && session.isRecipientCurrent()) {
        session.publish(session, 'submission');
      } else if (!currentSession || currentSession === session) {
        isSubmittingReply.value = false;
      }
    }
  }

  if (isPendingNewComment.value) {
    if (isSubmittingNewComment.value) {
      return { ok: false, reason: 'comment-submit-in-flight' };
    }
    isSubmittingNewComment.value = true;
    commentSaveFailure.value = '';
  }

  const options: Parameters<DialogCommentsStore['getPendingComment']>[0] = {
    documentId: props.comment.fileId,
    isInternal: pendingComment.value ? pendingComment.value.isInternal : isInternal.value,
    parentCommentId: pendingComment.value ? null : props.comment.commentId,
  };

  if (pendingComment.value) {
    const selection = pendingComment.value.selection.getValues();
    options.selection = selection;
  }

  const comment = commentsStore.getPendingComment(options);
  if (!pendingComment.value && currentCommentText.value) {
    comment.setText({ text: currentCommentText.value, suppressUpdate: true });
  }
  Promise.resolve()
    .then(() => addComment({ superdoc: proxy.$superdoc, comment, builtInAction: true }))
    .then((outcome) => {
      if (isPendingNewComment.value && outcome?.ok === false) {
        commentSaveFailure.value = commentSaveFailureMessage(outcome);
      }
    })
    .catch((err) => {
      commentSaveFailure.value = commentSaveFailureMessage();
      console.error('[SuperDoc] addComment failed', err);
    })
    .finally(() => {
      isSubmittingNewComment.value = false;
      isReplying.value = false;
      nextTick(() => emit('resize'));
    });
};

const reportTrackedChangeDecisionFailure = (decision: TrackedChangeDecision, outcome: MutationOutcome | undefined) => {
  trackedChangeDecisionFailure.value = {
    decision,
    reason: outcome?.reason ?? null,
  };
  nextTick(() => emit('resize'));
};

const clearTrackedChangeDecisionFailure = () => {
  if (!trackedChangeDecisionFailure.value) return;
  trackedChangeDecisionFailure.value = null;
  nextTick(() => emit('resize'));
};

const trackedChangeDecisionFailureMessage = computed(() => {
  const failure = trackedChangeDecisionFailure.value;
  if (!failure) return null;
  const rejected = failure.decision === 'reject';
  if (failure.reason === 'stale-catalog') {
    return rejected ? t('comments.rejectFailedStale') : t('comments.acceptFailedStale');
  }
  return rejected ? t('comments.rejectFailed') : t('comments.acceptFailed');
});

const retryTrackedChangeDecision = () => {
  const failure = trackedChangeDecisionFailure.value;
  if (!failure) return;
  trackedChangeDecisionFailure.value = null;
  if (failure.decision === 'reject') {
    handleReject();
    return;
  }
  handleResolve();
};

const ownsTrackedChangeDecision = (superdoc: DialogSuperDoc, editor: DialogEditor | null) =>
  editor !== null && proxy.$superdoc === superdoc && superdoc.activeEditor === editor;

const restoreTrackedChangeDecisionFocus = (superdoc: DialogSuperDoc, editor: DialogEditor | null) => {
  nextTick(() => {
    if (!ownsTrackedChangeDecision(superdoc, editor)) return;
    commentsStore.lastUpdate = new Date();
    activeComment.value = null;
    commentsStore.setActiveComment(superdoc, activeComment.value);
    if (ownsTrackedChangeDecision(superdoc, editor)) superdoc.focus?.({ preventScroll: true });
  });
};

const handleReject = async () => {
  if (props.comment.trackedChange) {
    if (trackedChangeDecisionsAreDisabled()) return trackedChangeDecisionDisabledOutcome();
  } else if (commentsAreReadOnly()) {
    return readOnlyMutationOutcome();
  }

  const customHandler = proxy.$superdoc.config.onTrackedChangeBubbleReject;

  if (props.comment.trackedChange) {
    if (isV2Mode.value) {
      const superdoc = proxy.$superdoc;
      const editor = superdoc.activeEditor;
      const outcome = await commentsStore.decideTrackedChangeFromSidebar({
        superdoc,
        comment: props.comment,
        decision: 'reject',
      });
      if (!ownsTrackedChangeDecision(superdoc, editor)) return;
      if (!outcome?.ok || outcome.success === false) {
        reportTrackedChangeDecisionFailure('reject', outcome);
        return;
      }
      clearTrackedChangeDecisionFailure();
      if (typeof customHandler === 'function') {
        customHandler(props.comment, editor);
      }
      restoreTrackedChangeDecisionFocus(superdoc, editor);
      return;
    }

    let decisionApplied = true;
    if (typeof customHandler === 'function') {
      customHandler(props.comment, proxy.$superdoc.activeEditor);
    } else {
      const outcome = await commentsStore.decideTrackedChangeFromSidebar({
        superdoc: proxy.$superdoc,
        comment: props.comment,
        decision: 'reject',
      });
      decisionApplied = Boolean(outcome?.ok) && outcome.success !== false;
    }

    if (decisionApplied) {
      props.comment.resolveComment({
        id: superdocStore.user.id,
        email: superdocStore.user.email,
        name: superdocStore.user.name,
        superdoc: proxy.$superdoc,
        decision: 'reject',
        reconciliationToken: COMMENT_RECONCILIATION_TOKEN,
      });
    }
  } else if (isV2Mode.value && v2CommentsAdapter.value) {
    const outcome = await commentsStore.deleteComment({
      superdoc: proxy.$superdoc,
      commentId: props.comment.commentId,
      builtInAction: true,
    });
    if (!outcome?.ok) return;
  } else {
    commentsStore.deleteComment({ superdoc: proxy.$superdoc, commentId: props.comment.commentId });
  }

  nextTick(() => {
    commentsStore.lastUpdate = new Date();
    activeComment.value = null;
    commentsStore.setActiveComment(proxy.$superdoc, activeComment.value);
    proxy.$superdoc.focus?.();
  });
};

const handleResolve = async () => {
  if (props.comment.trackedChange) {
    if (trackedChangeDecisionsAreDisabled()) return trackedChangeDecisionDisabledOutcome();
  } else {
    if (commentsAreReadOnly()) return readOnlyMutationOutcome();
    if (resolveIsDisabled()) return resolveDisabledOutcome();
  }

  const customHandler = proxy.$superdoc.config.onTrackedChangeBubbleAccept;

  if (props.comment.trackedChange && isV2Mode.value) {
    const superdoc = proxy.$superdoc;
    const editor = superdoc.activeEditor;
    const outcome = await commentsStore.decideTrackedChangeFromSidebar({
      superdoc,
      comment: props.comment,
      decision: 'accept',
    });
    if (!ownsTrackedChangeDecision(superdoc, editor)) return;
    if (!outcome?.ok || outcome.success === false) {
      reportTrackedChangeDecisionFailure('accept', outcome);
      return;
    }
    clearTrackedChangeDecisionFailure();
    if (typeof customHandler === 'function') {
      customHandler(props.comment, editor);
    }
    restoreTrackedChangeDecisionFocus(superdoc, editor);
    return;
  }

  let v1TrackedChangeDecisionApplied = true;
  if (props.comment.trackedChange && typeof customHandler === 'function') {
    customHandler(props.comment, proxy.$superdoc.activeEditor);
  } else if (props.comment.trackedChange) {
    const outcome = await commentsStore.decideTrackedChangeFromSidebar({
      superdoc: proxy.$superdoc,
      comment: props.comment,
      decision: 'accept',
    });
    v1TrackedChangeDecisionApplied = Boolean(outcome?.ok) && outcome.success !== false;
  } else if (isV2Mode.value && v2CommentsAdapter.value) {
    const superdoc = proxy.$superdoc;
    const editor = superdoc.activeEditor;
    const owner = editor && captureCommentEditorOwner(editor);
    const document = owner?.document;
    const commentId = props.comment.commentId;
    const completion = { activationRevision: commentsStore.commentActivationRevision };
    pendingResolveCompletion = completion;
    let documentReplaced = false;
    const onDocumentReplaced = () => {
      documentReplaced = true;
    };
    const ownsDocument = () => !documentReplaced && proxy.$superdoc === superdoc && owner?.isCurrent() === true;
    const ownsResolution = () =>
      ownsDocument() &&
      pendingResolveCompletion === completion &&
      commentsStore.commentActivationRevision === completion.activationRevision;
    const stopTrackingResolvedClear = watch(
      () => commentsStore.activeComment,
      (active, previous) => {
        if (
          previous === commentId &&
          active === null &&
          isCommentResolved(props.comment) &&
          commentsStore.commentActivationRevision === completion.activationRevision + 1
        ) {
          completion.activationRevision = commentsStore.commentActivationRevision;
          stopTrackingResolvedClear();
        }
      },
      { flush: 'sync' },
    );
    superdoc.on?.('document-replaced', onDocumentReplaced);
    try {
      const outcome = await commentsStore.resolveCommentV2({ superdoc, commentId });
      stopTrackingResolvedClear();
      if (!ownsResolution()) return outcome;
      if (!outcome?.ok) {
        commentSaveFailure.value = commentSaveFailureMessage(outcome, false);
        return outcome;
      }
      commentSaveFailure.value = '';
      try {
        const comment = commentId ? await document?.comments.get({ commentId }) : null;
        if (!ownsResolution()) return outcome;
        const target = comment?.target;
        const selection = selectionTargetFromTextTarget(target ?? null);
        if (selection) {
          await editor?.authoring?.setSelectionTarget({
            target: {
              ...selection,
              ...(target?.coordinateSpace ? { coordinateSpace: target.coordinateSpace } : {}),
            },
            focus: false,
          });
        }
      } catch {}
      if (!ownsResolution()) return outcome;
      await nextTick();
      if (!ownsResolution()) return outcome;
      commentsStore.lastUpdate = new Date();
      activeComment.value = null;
      commentsStore.setActiveComment(superdoc, activeComment.value);
      if (ownsDocument()) superdoc.focus?.({ preventScroll: true });
      return outcome;
    } finally {
      if (pendingResolveCompletion === completion) pendingResolveCompletion = null;
      stopTrackingResolvedClear();
      superdoc.off?.('document-replaced', onDocumentReplaced);
    }
  } else {
    props.comment.resolveComment({
      id: superdocStore.user.id,
      email: superdocStore.user.email,
      name: superdocStore.user.name,
      superdoc: proxy.$superdoc,
    });
  }

  if (props.comment.trackedChange && !isV2Mode.value && v1TrackedChangeDecisionApplied) {
    props.comment.resolveComment({
      id: superdocStore.user.id,
      email: superdocStore.user.email,
      name: superdocStore.user.name,
      superdoc: proxy.$superdoc,
      decision: 'accept',
      reconciliationToken: COMMENT_RECONCILIATION_TOKEN,
    });
  }

  nextTick(() => {
    commentsStore.lastUpdate = new Date();
    activeComment.value = null;
    commentsStore.setActiveComment(proxy.$superdoc, activeComment.value);
    proxy.$superdoc.focus?.();
  });
};

const handleReopen = async () => {
  if (commentsAreReadOnly()) return readOnlyMutationOutcome();
  if (resolveIsDisabled()) return resolveDisabledOutcome();
  if (!isV2Mode.value || !v2CommentsAdapter.value) return;
  const outcome = await commentsStore.reopenCommentV2({
    superdoc: proxy.$superdoc,
    commentId: props.comment.commentId,
  });
  if (!outcome?.ok) {
    commentSaveFailure.value = commentSaveFailureMessage(outcome, false);
    return outcome;
  }
  commentSaveFailure.value = '';
  nextTick(() => {
    commentsStore.lastUpdate = new Date();
    commentsStore.setActiveComment(proxy.$superdoc, activeComment.value);
    proxy.$superdoc.focus?.();
  });
};

const handleOverflowSelect = async (value: string, comment: CommentModel) => {
  if (commentsAreReadOnly()) return readOnlyMutationOutcome();
  if (isSubmittingApplicationAction.value) return;

  switch (value) {
    case 'edit':
      {
        const editorOwner = isV2Mode.value && v2CommentsAdapter.value ? captureCommentEditorOwner() : null;
        const documentId = editorOwner?.adapter.documentId;
        const threadId = props.comment.commentId;
        const fileId = props.comment.fileId;
        commentSaveFailure.value = '';
        const session: CommentEditSession = {
          owner: editSessionOwner,
          submission: null,
          applicationPending: ref(false),
          thread: props.comment,
          canResume: () =>
            editorOwner !== null &&
            isV2Mode.value &&
            editorOwner.isCurrent() &&
            editorOwner.adapter.documentId === documentId &&
            editingCommentId.value === comment.commentId,
          isRecipientCurrent: () =>
            session.owner === editSessionOwner &&
            isDialogActive.value &&
            props.comment.commentId === threadId &&
            props.comment.fileId === fileId,
          failure: '',
          reportFailure: (failure) => {
            if (session.isRecipientCurrent()) commentSaveFailure.value = failure;
          },
        };
        commentEditSessions.set(commentsStore, session);
        editApplicationPending.value = session.applicationPending;
      }
      currentCommentText.value = comment ? commentBodyAsHtml(comment) : '';
      currentCommentMentions.value = Array.isArray(comment?.mentions) ? [...comment.mentions] : [];
      activeComment.value = props.comment.commentId;
      if (props.floatingInstanceId) {
        setActiveFloatingCommentInstance(props.floatingInstanceId);
      }
      editingCommentId.value = comment.commentId;
      commentsStore.setActiveComment(proxy.$superdoc, activeComment.value);
      nextTick(() => {
        focusEditInput(comment.commentId);
      });
      break;
    case 'delete':
      {
        const root = props.comment;
        const selectResolvedReply =
          isV2Mode.value &&
          isCommentResolved(root) &&
          comment.parentCommentId === root.commentId &&
          !root.trackedChange &&
          !comment.trackedChange &&
          !trackedChangeThreadParentIdForComment(root) &&
          !trackedChangeThreadParentIdForComment(comment);
        isSubmittingDelete.value = selectResolvedReply || hasApplicationAction();
        try {
          let isCurrent: ((phase?: 'confirm-handled') => boolean) | undefined;
          if (selectResolvedReply) {
            beginActivation();
            const owner = captureCommentEditorOwner();
            const documentId = owner.adapter.documentId;
            const mode = commentsStore.viewingVisibility.documentMode;
            const configuredMode = proxy.$superdoc.config.documentMode;
            let selectionCurrent = () => true;
            const canDelete = () => {
              const user = proxy.$superdoc.config.user;
              return isAllowed(
                isCommentOwnedByCurrentUser(comment, user)
                  ? PERMISSIONS.COMMENTS_DELETE_OWN
                  : PERMISSIONS.COMMENTS_DELETE_OTHER,
                proxy.$superdoc.config.role,
                proxy.$superdoc.config.isInternal,
                { comment, currentUser: user, superdoc: componentProxy.$superdoc },
              );
            };
            const isRecipientCurrent = (confirmHandled = false) =>
              owner.isCurrent() &&
              owner.adapter.documentId === documentId &&
              Boolean(commentDialogElement.value?.isConnected) &&
              props.comment === root &&
              activeComment.value === root.commentId &&
              commentsStore.commentsList.includes(root) &&
              (confirmHandled || commentsStore.commentsList.includes(comment)) &&
              comment.parentCommentId === root.commentId &&
              commentsStore.viewingVisibility.documentMode === mode &&
              proxy.$superdoc.config.documentMode === configuredMode &&
              !commentsAreReadOnly() &&
              isCommentResolved(root) &&
              canDelete() &&
              owner.adapter.getCapabilityState?.('review.commentDelete')?.canWrite !== false;
            isCurrent = (phase) =>
              isRecipientCurrent(phase === 'confirm-handled') && (phase === 'confirm-handled' || selectionCurrent());
            if (!isCurrent()) {
              commentSaveFailure.value = commentSaveFailureMessage(undefined, false);
              return;
            }
            const selected = await owner.adapter.focusComment(root, {
              selectRange: true,
              isCurrent: isRecipientCurrent,
            });
            if (!selected?.ok || !isCurrent()) {
              commentSaveFailure.value = commentSaveFailureMessage(selected, false);
              return;
            }
            selectionCurrent = selected.isSelectionCurrent ?? (() => false);
            if (!isCurrent()) {
              commentSaveFailure.value = commentSaveFailureMessage(undefined, false);
              return;
            }
          }
          const outcome = await deleteComment({
            superdoc: proxy.$superdoc,
            commentId: comment.commentId,
            builtInAction: true,
            ...(isCurrent ? { isCurrent } : {}),
          });
          commentSaveFailure.value = outcome?.ok ? '' : commentSaveFailureMessage(outcome, false);
        } catch (error) {
          commentSaveFailure.value = commentSaveFailureMessage({ detail: String(error) }, false);
        } finally {
          isSubmittingDelete.value = false;
        }
      }
      break;
  }
};

const handleCommentUpdate = async (comment: CommentModel) => {
  if (commentsAreReadOnly()) return readOnlyMutationOutcome();

  if (isV2Mode.value && v2CommentsAdapter.value) {
    const session = commentEditSessions.get(commentsStore);
    if (isSubmittingApplicationAction.value || session?.applicationPending.value) {
      return { ok: false, reason: 'comment-edit-in-flight' };
    }
    const submission = Symbol('comment-edit-submission');
    if (session?.owner === editSessionOwner) {
      session.submission = submission;
      session.applicationPending.value = hasApplicationAction();
    }
    const editorOwner = captureCommentEditorOwner();
    const documentId = editorOwner.adapter.documentId;
    const threadId = props.comment.commentId;
    const fileId = props.comment.fileId;
    const draft = currentCommentText.value;
    const actionIsCurrent = () =>
      commentEditSessions.get(commentsStore) === session &&
      session?.submission === submission &&
      editorOwner.isCurrent() &&
      editorOwner.adapter.documentId === documentId &&
      props.comment.commentId === threadId &&
      props.comment.fileId === fileId &&
      editingCommentId.value === comment.commentId &&
      currentCommentText.value === draft;
    const outcome = await commentsStore
      .editCommentV2({
        superdoc: proxy.$superdoc,
        commentId: comment.commentId,
        text: draft,
        actionIsCurrent,
        actionDraft: session,
      })
      .finally(() => {
        if (session?.submission === submission) session.applicationPending.value = false;
      });
    const ownsDraft = session?.owner && session.isRecipientCurrent() && actionIsCurrent();
    if (session?.submission === submission) session.submission = null;
    if (!ownsDraft) return outcome;
    if (!outcome?.ok) {
      session.failure = commentSaveFailureMessage(outcome);
      session.reportFailure(session.failure);
      return outcome;
    }
    session.failure = '';
    session.reportFailure('');
    commentEditSessions.delete(commentsStore);
    editingCommentId.value = null;
    removePendingComment(proxy.$superdoc);
    return outcome;
  }
  editingCommentId.value = null;
  comment.setText({ text: currentCommentText.value, superdoc: proxy.$superdoc });
  removePendingComment(proxy.$superdoc);
};

const handleInternalExternalSelect = (value: string) => {
  if (commentsAreReadOnly()) return readOnlyMutationOutcome();

  const isPendingComment = !!pendingComment.value;
  const isInternal = value.toLowerCase() === 'internal';

  if (!isPendingComment) props.comment.setIsInternal({ isInternal: isInternal, superdoc: proxy.$superdoc });
  else pendingComment.value!.isInternal = isInternal;
};

const getSidebarCommentStyle = computed(() => {
  const style: { zIndex?: number } = {};

  if (isDialogActive.value || isPendingNewComment.value || isEditingAnyComment.value) {
    style.zIndex = 50;
  }

  return style;
});

const handleCancel = () => {
  commentSaveFailure.value = '';
  retireOwnEditSession();
  retireOwnReplySession();
  editingCommentId.value = null;
  isReplying.value = false;
  cancelComment(proxy.$superdoc);
};

const usersFiltered = computed(() => {
  const users = proxy.$superdoc.users;

  if (props.comment.isInternal === true) {
    return users.filter(
      (user) => user.access === 'internal' || (typeof user.access === 'object' && user.access?.role === 'internal'),
    );
  }

  return users;
});

onMounted(() => {
  const session = commentEditSessions.get(commentsStore);
  if (session?.owner === null && session.thread === props.comment && session.canResume() && isDialogActive.value) {
    session.owner = editSessionOwner;
    editApplicationPending.value = session.applicationPending;
    const threadId = props.comment.commentId;
    const fileId = props.comment.fileId;
    session.isRecipientCurrent = () =>
      session.owner === editSessionOwner &&
      isDialogActive.value &&
      props.comment.commentId === threadId &&
      props.comment.fileId === fileId;
    commentSaveFailure.value = session.failure;
    session.reportFailure = (failure) => {
      if (session.isRecipientCurrent()) commentSaveFailure.value = failure;
    };
  }
  const replySession = commentReplySessions.get(superdocStore);
  if (
    replySession?.owner === null &&
    replySession.open &&
    replySession.threadId === props.comment.commentId &&
    replySession.fileId === props.comment.fileId &&
    replySession.canResume() &&
    isDialogActive.value
  ) {
    replySession.owner = replySessionOwner;
    replySession.isRecipientCurrent = () =>
      replySession.owner === replySessionOwner &&
      isDialogActive.value &&
      replySession.threadId === props.comment.commentId &&
      replySession.fileId === props.comment.fileId;
    replySession.readSelection = readReplySelection;
    replySession.publish = publishReplySession;
    replySession.publish(replySession);
    const selection = replySession.selection;
    if (selection) {
      nextTick(() => {
        const input = replyTextarea();
        if (
          !input ||
          commentReplySessions.get(superdocStore) !== replySession ||
          replySession.owner !== replySessionOwner ||
          !replySession.canResume() ||
          !replySession.isRecipientCurrent()
        )
          return;
        const activeElement = activeElementForReply(input);
        if (activeElement && activeElement !== input.ownerDocument.body && activeElement !== input) return;
        input.focus({ preventScroll: true });
        input.setSelectionRange(...selection);
      });
    }
  }
  proxy.$superdoc?.on?.('active-editor-change', refreshActiveEditor);
  observeOwnKeyboardControls();
  if (props.autoFocus) {
    nextTick(() => setFocus());
  }

  if (isPendingNewComment.value) {
    nextTick(() => {
      commentInput.value?.focus?.({ preventScroll: true });
    });
  }

  nextTick(() => {
    const commentId =
      props.floatingInstanceId ??
      (props.comment.importedId !== undefined ? props.comment.importedId : props.comment.commentId);
    emit('ready', { commentId, elementRef: commentDialogElement });
    checkOverflow();
  });
});

onBeforeUnmount(() => {
  keyboardControlObserver?.disconnect();
  keyboardControlObserver = null;
  const session = commentEditSessions.get(commentsStore);
  if (session?.owner === editSessionOwner && session.canResume()) {
    session.owner = null;
    nextTick(() => {
      if (session.owner === null && commentEditSessions.get(commentsStore) === session) {
        commentEditSessions.delete(commentsStore);
      }
    });
  } else retireOwnEditSession();
  const replySession = commentReplySessions.get(superdocStore);
  if (
    replySession?.owner === replySessionOwner &&
    replySession.canResume() &&
    isReplying.value &&
    isDialogActive.value
  ) {
    const input = replyTextarea();
    const active = input && activeElementForReply(input);
    if (input && active === input) {
      replySession.selection = readReplySelection();
    } else if (input && active && input.closest('.sd-comment-composer')?.contains(active)) {
      replySession.selection = [input.value.length, input.value.length, 'none'];
    } else {
      replySession.selection = undefined;
    }
    replySession.owner = null;
    nextTick(() => {
      if (replySession.owner === null && commentReplySessions.get(superdocStore) === replySession) {
        commentReplySessions.delete(superdocStore);
        if (commentsStore.replyingCommentId === replySession.threadId) commentsStore.replyingCommentId = null;
      }
    });
  } else retireOwnReplySession();
  proxy.$superdoc?.off?.('active-editor-change', refreshActiveEditor);
});

watch(
  showInputSection,
  (isVisible) => {
    if (!isVisible) return;
    nextTick(() => {
      if (isReplying.value) return;
      commentInput.value?.focus?.(isPendingNewComment.value ? { preventScroll: true } : undefined);
    });
  },
  { immediate: true },
);

watch(editingCommentId, (commentId) => {
  if (!commentId || !isDialogActive.value) return;
  const entry = comments.value.find((comment) => comment.commentId === commentId);
  if (!entry || entry.trackedChange) return;
  nextTick(() => {
    focusEditInput(commentId);
  });
});

watch(
  commentsAreReadOnly,
  (readOnly) => {
    if (!readOnly) return;

    isReplying.value = false;
    retireOwnReplySession();
    if (comments.value.some((comment) => comment.commentId === editingCommentId.value)) {
      editingCommentId.value = null;
    }
    if (isPendingNewComment.value) {
      cancelComment(proxy.$superdoc);
    }
    nextTick(() => emit('resize'));
  },
  { immediate: true },
);

watch(isV2WriteDisabled, (isDisabled) => {
  if (!isDisabled) return;
  isReplying.value = false;
  retireOwnReplySession();
  nextTick(() => emit('resize'));
});
</script>

<template>
  <div
    class="comments-dialog"
    :class="{ 'is-active': isDialogActive || isPendingNewComment, 'is-resolved': isCommentResolved(props.comment) }"
    v-click-outside="handleClickOutside"
    @click.stop="handleDialogClick"
    @pointerdown="notePointerPress"
    @focusin="handleDialogFocusIn"
    @blur="measureOwnKeyboardControls"
    @keydown="handleDialogKeydown"
    :tabindex="cardTabIndex"
    :style="getSidebarCommentStyle"
    ref="commentDialogElement"
    role="article"
    :aria-label="dialogAccessibleLabel"
    :aria-busy="isSubmittingApplicationAction || isSubmittingNewComment || isSubmittingReply"
    :lang="uiLang.surface"
    data-sd-part="comment-thread"
    data-editor-ui-surface
    :data-comment-instance-id="props.floatingInstanceId ?? ''"
    :data-comment-thread-id="props.comment.commentId ?? ''"
    :data-comment-position-key="props.comment.trackedChangeAnchorKey ?? ''"
    :data-comment-page-index="Number.isFinite(props.floatingPageIndex) ? props.floatingPageIndex : ''"
  >
    <template v-if="isPendingNewComment">
      <div v-if="shouldShowInternalExternal" class="existing-internal-input">
        <InternalDropdown
          @click.stop.prevent
          class="sd-internal-dropdown"
          :is-disabled="false"
          :state="pendingComment!.isInternal ? 'internal' : 'external'"
          @select="handleInternalExternalSelect"
        />
      </div>

      <CommentHeader :config="getConfig" :comment="props.comment" :is-pending-input="true" />

      <div class="new-comment-input-wrapper">
        <CommentInput
          ref="commentInput"
          :users="usersFiltered"
          :config="getConfig"
          :comment="props.comment"
          :include-header="false"
        />
      </div>
      <p v-if="commentSaveFailure" class="tracked-change-decision-alert" role="alert">
        {{ commentSaveFailure }}
      </p>
      <CommentFormActions
        :submit-label="t('comments.addComment')"
        :submit-disabled="!hasTextContent || isSubmittingNewComment"
        @cancel="handleCancel"
        @submit="handleAddComment"
      />
    </template>

    <template v-else>
      <CommentResolvedBadge :comment="props.comment" />

      <div v-if="shouldShowInternalExternal" class="existing-internal-input">
        <InternalDropdown
          @click.stop.prevent
          class="sd-internal-dropdown"
          :is-disabled="isInternalDropdownDisabled"
          :state="comment.isInternal ? 'internal' : 'external'"
          @select="handleInternalExternalSelect"
        />
      </div>

      <p v-if="commentSaveFailure" class="tracked-change-decision-alert" role="alert">
        {{ commentSaveFailure }}
      </p>

      <div v-for="(comment, index) in visibleComments" :key="comment.commentId" class="conversation-item">
        <CommentHeader
          :config="getConfig"
          :comment="comment"
          :is-active="isDialogActive"
          :in-comments-list="props.inCommentsList"
          :resolve-disabled-reason="getDecisionDisabledReason(comment) ?? undefined"
          :reject-disabled-reason="getDecisionDisabledReason(comment) ?? undefined"
          :reopen-supported="isV2Mode && Boolean(v2CommentsAdapter)"
          :reopen-disabled-reason="getReopenDisabledReason() ?? undefined"
          :write-disabled-reason="v2OverflowWriteDisabledReason ?? undefined"
          @resolve="handleResolve"
          @reject="handleReject"
          @reopen="handleReopen"
          @overflow-select="handleOverflowSelect($event, comment)"
        />

        <CommentCardBody
          :comment="comment"
          :html="renderedCommentTexts.get(comment.commentId)"
          :editing="!comment.trackedChange && isEditingThisComment(comment)"
          :body-class="index === 0 ? bodyOverflowClass : undefined"
          :body-ref="index === 0 ? setParentBodyRef : undefined"
          :overflow-toggle="index === 0 ? overflowToggle : null"
          @toggle-overflow="toggleTruncation"
        >
          <CommentComposer
            :ref="setEditCommentInputRef(comment.commentId)"
            :config="getConfig"
            :comment="comment"
            :submit-label="t('comments.update')"
            :submit-disabled="!hasTextContent || isV2WriteDisabled || isSubmittingApplicationAction"
            :submit-disabled-reason="isV2WriteDisabled ? (v2WriteCapability?.reason ?? null) : null"
            @cancel="handleCancel"
            @submit="handleCommentUpdate(comment)"
          />
        </CommentCardBody>

        <template v-if="shouldCollapseThread && index === 0">
          <div class="comment-separator"></div>
          <CommentCollapsedReplies
            :authors="collapsedReplyAuthors"
            :count="collapsedReplyCount"
            @expand="expandThread"
          />
        </template>

        <div class="comment-separator" v-if="showSeparator(index)"></div>
      </div>

      <div v-if="trackedChangeDecisionFailure" class="tracked-change-decision-alert" role="alert">
        <span class="tracked-change-decision-alert__message">{{ trackedChangeDecisionFailureMessage }}</span>
        <FormButton
          variant="text"
          class="sd-button tracked-change-decision-alert__retry"
          @click.stop.prevent="retryTrackedChangeDecision"
        >
          {{ t('comments.retry') }}
        </FormButton>
      </div>

      <template v-if="showInputSection">
        <FormButton
          v-if="!isReplying"
          variant="text"
          class="reply-pill"
          @click.stop.prevent="startReply"
          :disabled="isV2WriteDisabled"
          :class="{ 'sd-is-disabled': isV2WriteDisabled }"
          :data-disabled-reason="isV2WriteDisabled ? (v2WriteCapability?.reason ?? null) : null"
        >
          {{ t('comments.replyPrompt') }}
        </FormButton>
        <CommentComposer
          v-else
          ref="commentInput"
          :users="usersFiltered"
          :config="getConfig"
          :comment="props.comment"
          :submit-label="t('comments.addReply')"
          submit-on-ctrl-enter
          :submit-disabled="!hasTextContent || isV2WriteDisabled || isSubmittingReply"
          :submit-disabled-reason="v2ReplyDisabledReason"
          @cancel="handleCancel"
          @submit="handleAddComment"
        />
      </template>
    </template>
  </div>
</template>

<style scoped>
.comments-dialog {
  display: flex;
  flex-direction: column;
  padding: var(--sd-ui-comments-card-padding, 16px);
  border-radius: var(--sd-ui-comments-card-radius, 12px);
  background-color: var(--sd-ui-comments-card-bg, #f3f6fd);
  border: 1px solid transparent;
  font-family: var(--sd-ui-font-family, Arial, Helvetica, sans-serif);
  font-size: var(--sd-ui-comments-body-size, 14px);
  line-height: 1.5;
  transition: var(--sd-ui-comments-transition, all 200ms ease);
  box-shadow: none;
  z-index: 5;
  max-width: 300px;
  min-width: 200px;
  width: 100%;
  overflow-wrap: break-word;
  word-break: break-word;
}
.comments-dialog:not(.is-active) {
  cursor: pointer;
}
.comments-dialog:not(.is-active):not(.is-resolved):hover {
  background-color: var(--sd-ui-comments-card-hover-bg, #f3f6fd);
}
.comments-dialog:not(.is-resolved):hover :deep(.overflow-menu) {
  opacity: 1;
  pointer-events: auto;
}
.comments-dialog.is-active {
  background-color: var(--sd-ui-comments-card-active-bg, #ffffff);
  border-color: var(--sd-ui-comments-card-active-border, #8a8a8a);
  box-shadow: var(--sd-ui-comments-card-shadow, 0px 4px 12px 0px rgba(50, 50, 50, 0.15));
  z-index: 10;
}
.comments-dialog.is-resolved {
  background-color: var(--sd-ui-comments-card-resolved-bg, #f0f0f0);
}
.comments-dialog:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 2px;
}

.comment-separator {
  background-color: var(--sd-ui-comments-separator, #e0e0e0);
  height: 1px;
  width: 100%;
  margin: 10px 0;
}

.tracked-change-decision-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: var(--sd-ui-comments-alert-radius, 8px);
  border: 1px solid var(--sd-ui-comments-alert-border, #f0b4b4);
  background-color: var(--sd-ui-comments-alert-bg, #fdf3f3);
  color: var(--sd-ui-comments-alert-text, #a4262c);
  font-size: var(--sd-ui-comments-body-size, 14px);
  line-height: 1.4;
}
.tracked-change-decision-alert__retry {
  flex-shrink: 0;
}

.new-comment-input-wrapper {
  border: 1.5px solid var(--sd-ui-comments-input-border, #848c99);
  border-radius: var(--sd-ui-comments-composer-radius, 12px);
  padding: 8.5px 10.5px;
  background: var(--sd-ui-comments-input-bg, #ffffff);
  margin-top: 4px;
  max-height: 150px;
  overflow: visible;
}
.new-comment-input-wrapper:focus-within {
  border-color: var(--sd-ui-comments-input-focus-border, #4f7cff);
  box-shadow: 0 0 0 2px var(--sd-ui-comments-input-focus-ring, rgba(79, 124, 255, 0.16));
}
@media (forced-colors: active) {
  .new-comment-input-wrapper:focus-within {
    outline: 2px solid Highlight;
    outline-offset: 1px;
  }
}
.new-comment-input-wrapper :deep(.comment-entry) {
  border-radius: 0;
}
.new-comment-input-wrapper :deep(.input-section) {
  margin: 0;
}
.new-comment-input-wrapper :deep(.superdoc-field) {
  font-size: var(--sd-ui-comments-composer-size, 14px);
  line-height: 20px;
  border: none;
  padding: 4px 0;
  border-radius: 0;
  min-height: 28px;
  height: 28px;
  max-height: 132px;
  resize: none;
}
.new-comment-input-wrapper :deep(.superdoc-field:focus),
.new-comment-input-wrapper :deep(.superdoc-field:active) {
  border: none;
  box-shadow: none;
  outline: none;
}

.reply-pill {
  width: 100%;
  padding: 8.5px 10.5px;
  border: 1.5px solid transparent;
  border-radius: var(--sd-ui-comments-reply-pill-radius, 9999px);
  font-family: inherit;
  font-size: var(--sd-ui-comments-reply-pill-size, 14px);
  text-align: left;
  color: var(--sd-ui-comments-reply-pill-text, var(--sd-color-gray-700, #666666));
  background: var(--sd-ui-comments-reply-pill-bg, var(--sd-color-gray-100, #f5f5f5));
  margin-top: 10px;
  cursor: text;
  transition: background 150ms ease;
}
.reply-pill:hover {
  background: var(--sd-ui-comments-reply-pill-hover-bg, var(--sd-color-gray-200, #f2f2f2));
}
.reply-pill:disabled {
  cursor: not-allowed;
}

.existing-internal-input {
  margin-bottom: 10px;
}

.sd-internal-dropdown {
  display: inline-block;
}
</style>
