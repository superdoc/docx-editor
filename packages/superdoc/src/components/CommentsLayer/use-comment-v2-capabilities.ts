import { computed, ref, watch } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { DialogComponentProxy, V2CommentsAdapter, V2TrackedChangesAdapter } from './comment-dialog-types';
import type { CommentModel } from './use-comment';

type CommentV2CapabilityInputs = {
  proxy: DialogComponentProxy;
  documentMode: () => string;
  isPendingNewComment: ComputedRef<unknown>;
  isSubmittingReply: Ref<boolean>;
  isSubmittingApplicationAction: ComputedRef<boolean>;
  commentsAreReadOnly: () => boolean;
  readV2CommentsAdapter: () => V2CommentsAdapter | null;
  readV2TrackedChangesAdapter: () => V2TrackedChangesAdapter | null;
};

export function useCommentV2Capabilities({
  proxy,
  documentMode,
  isPendingNewComment,
  isSubmittingReply,
  isSubmittingApplicationAction,
  commentsAreReadOnly,
  readV2CommentsAdapter,
  readV2TrackedChangesAdapter,
}: CommentV2CapabilityInputs) {
  const activeEditorRevision = ref(0);
  const v2CapabilityRevision = ref(0);
  const refreshActiveEditor = () => {
    activeEditorRevision.value += 1;
  };
  const isV2Mode = computed(() => {
    void activeEditorRevision.value;
    return proxy.$superdoc?.activeEditor?.editorVersion === 2;
  });
  const v2CommentsAdapter = computed(() => {
    void activeEditorRevision.value;
    return isV2Mode.value ? readV2CommentsAdapter() : null;
  });
  const v2TrackedChangesAdapter = computed(() => {
    void activeEditorRevision.value;
    return isV2Mode.value ? readV2TrackedChangesAdapter() : null;
  });
  watch(
    () => {
      void activeEditorRevision.value;
      return isV2Mode.value ? (proxy.$superdoc?.activeEditor?.host ?? null) : null;
    },
    (host, _previous, onCleanup) => {
      v2CapabilityRevision.value += 1;
      const unsubscribe = host?.subscribe?.(() => {
        v2CapabilityRevision.value += 1;
      });
      onCleanup(() => unsubscribe?.());
    },
    { immediate: true },
  );
  const v2WriteCapability = computed(() => {
    void v2CapabilityRevision.value;
    if (!v2CommentsAdapter.value) return null;
    const command = isPendingNewComment.value ? 'comments.createFromSelection' : null;
    return v2CommentsAdapter.value.getCapabilityState?.(command) ?? null;
  });
  const isV2WriteDisabled = computed(() => {
    if (!isV2Mode.value) return false;
    const cap = v2WriteCapability.value;
    if (!cap) return false;
    return cap.canWrite === false;
  });
  const v2ReplyDisabledReason = computed(() => {
    if (isSubmittingReply.value) return 'reply-submit-in-flight';
    if (!isV2WriteDisabled.value) return null;
    return v2WriteCapability.value?.reason ?? 'v2-write-unavailable';
  });
  const v2TrackedChangeCapability = computed(() => {
    void v2CapabilityRevision.value;
    if (!v2TrackedChangesAdapter.value) return null;
    const mode = documentMode();
    const capability = v2TrackedChangesAdapter.value.getCapabilityState?.() ?? null;
    if (mode === 'viewing' && capability?.canDecide !== false) {
      return { canDecide: false, reason: 'review-surface-read-only' };
    }
    return capability;
  });

  const getDecisionDisabledReason = (comment: CommentModel) => {
    if (isV2Mode.value && comment?.trackedChange) {
      if (!v2TrackedChangesAdapter.value) return 'v2-tracked-change-adapter-missing';
      const cap = v2TrackedChangeCapability.value;
      if (cap && cap.canDecide === false) return cap.reason ?? 'v2-tracked-change-unavailable';
      return null;
    }
    if (isV2WriteDisabled.value) {
      return v2WriteCapability.value?.reason ?? 'v2-write-unavailable';
    }
    return null;
  };
  const getReopenDisabledReason = () => {
    if (!isV2Mode.value) return null;
    if (!v2CommentsAdapter.value) return 'v2-comments-adapter-missing';
    if (commentsAreReadOnly()) return 'read-only-document';
    if (isV2WriteDisabled.value) {
      return v2WriteCapability.value?.reason ?? 'v2-write-unavailable';
    }
    return null;
  };

  const v2OverflowWriteDisabledReason = computed(() => {
    if (isSubmittingApplicationAction.value) return 'comment-action-pending';
    if (!isV2Mode.value) return null;
    if (!isV2WriteDisabled.value) return null;
    return v2WriteCapability.value?.reason ?? 'v2-write-unavailable';
  });

  return {
    refreshActiveEditor,
    isV2Mode,
    v2CommentsAdapter,
    v2WriteCapability,
    isV2WriteDisabled,
    v2ReplyDisabledReason,
    getDecisionDisabledReason,
    getReopenDisabledReason,
    v2OverflowWriteDisabledReason,
  };
}
