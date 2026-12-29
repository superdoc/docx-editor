<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue';
import type { Ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useCommentsStore } from '../../../stores/comments-store';
import ReviewDirectoryListItem from './ReviewDirectoryListItem.vue';
import type { PositionEntry, ReviewDirectoryItem } from './ReviewDirectoryListItem.vue';
import type { CommentModel } from '../use-comment';
import { useSuperDocI18n } from '../../../composables/use-superdoc-i18n.js';
import { useUiLang } from '../../../composables/use-ui-lang.js';

type FloatingInstance = {
  id: string;
  comment: CommentModel;
  positionEntry?: PositionEntry | null;
  pageIndex?: number | null;
  isPrimary?: boolean;
};

type GroupedComments = {
  parentComments: CommentModel[];
  resolvedComments: CommentModel[];
};

type CommentsListStore = {
  isCommentsListVisible: boolean;
  getFloatingCommentInstances: FloatingInstance[];
  getGroupedComments: GroupedComments;
  getGroupedReviewDirectory: GroupedComments;
};

type CommentsListStoreRefs = {
  activeComment: Ref<string | null | undefined>;
  activeFloatingCommentInstanceId: Ref<string | null>;
  commentsList: Ref<CommentModel[]>;
  reviewDirectoryList: Ref<CommentModel[]>;
  isReviewDirectoryActive: Ref<boolean>;
  isReviewDirectoryLoading: Ref<boolean>;
  reviewAnalysisProgress: Ref<{ done: number; total: number; stage: string | null } | null>;
};

type NavigationRequest = { index: number; key: string };

const props = defineProps({
  showMainComments: {
    type: Boolean,
    default: true,
  },
  showResolvedComments: {
    type: Boolean,
    default: true,
  },
});

const REPEATED_HEADER_FOOTER_STORY_TYPE = 'headerFooterPart';

const piniaCommentsStore = useCommentsStore();
const { t } = useSuperDocI18n();
const uiLang = useUiLang();
const commentsStore: CommentsListStore = piniaCommentsStore;
const listRoot = ref<HTMLElement | null>(null);
const rovingIndex = ref(0);
const isCommentsListVisible = toRef(commentsStore, 'isCommentsListVisible');
const floatingCommentInstances = computed(() => commentsStore.getFloatingCommentInstances);
const {
  activeComment,
  activeFloatingCommentInstanceId,
  commentsList,
  reviewDirectoryList,
  isReviewDirectoryActive,
  isReviewDirectoryLoading,
  reviewAnalysisProgress,
}: CommentsListStoreRefs = storeToRefs(piniaCommentsStore);
const reviewAnalysisLabel = computed(() => {
  const progress = reviewAnalysisProgress.value;
  if (!isReviewDirectoryActive.value || !isReviewDirectoryLoading.value || !progress) return null;
  return t('comments.analysingChanges', { done: Math.min(progress.done, progress.total), total: progress.total });
});
const groupedComments = computed(() =>
  isReviewDirectoryActive.value ? commentsStore.getGroupedReviewDirectory : commentsStore.getGroupedComments,
);
const reviewRows = computed(() => (isReviewDirectoryActive.value ? reviewDirectoryList.value : commentsList.value));

const commentAliases = (comment: CommentModel) =>
  [comment?.commentId, comment?.importedId, comment?.trackedChangeCanonicalId].filter((id) => id != null).map(String);

const directoryThreads = computed(() => {
  const threadsByAlias = new Map<string, CommentModel[]>();
  for (const comment of reviewRows.value) {
    const thread = [comment];
    for (const alias of commentAliases(comment)) threadsByAlias.set(alias, thread);
  }
  for (const comment of reviewRows.value) {
    const parentAliases = [
      comment?.parentCommentId,
      comment?.threadingParentCommentId,
      comment?.trackedChangeThreadParentId,
    ]
      .filter((id) => id != null)
      .map(String);
    const parentThread = parentAliases.map((alias) => threadsByAlias.get(alias)).find(Boolean);
    if (parentThread && !parentThread.includes(comment)) parentThread.push(comment);
  }
  return threadsByAlias;
});

const threadCommentsFor = (parentComment: CommentModel) => {
  for (const alias of commentAliases(parentComment)) {
    const thread = directoryThreads.value.get(alias);
    if (thread) return thread;
  }
  return [parentComment];
};

const getStoryType = (comment: CommentModel) => {
  const story = comment?.trackedChangeStory;
  return typeof story === 'object' && story !== null ? story.storyType : undefined;
};

const getRepeatedHeaderFooterInstances = (comment: CommentModel) => {
  const matchingInstances = floatingCommentInstances.value.filter(
    (instance) => instance?.comment?.commentId === comment?.commentId,
  );

  if (matchingInstances.length < 2) {
    return [];
  }

  if (!comment?.trackedChange) {
    return [];
  }

  if (getStoryType(comment) !== REPEATED_HEADER_FOOTER_STORY_TYPE) {
    return [];
  }

  return matchingInstances;
};

const isRepeatedInstanceActive = (instance: FloatingInstance) => {
  if (!instance?.comment?.commentId) {
    return false;
  }

  if (activeComment.value !== instance.comment.commentId) {
    return false;
  }

  if (activeFloatingCommentInstanceId.value == null) {
    return instance.isPrimary === true;
  }

  return String(activeFloatingCommentInstanceId.value) === String(instance.id);
};

const buildParentCommentDisplayItems = (comment: CommentModel): ReviewDirectoryItem[] => {
  const repeatedInstances = getRepeatedHeaderFooterInstances(comment);
  if (!repeatedInstances.length) {
    return [
      {
        id: comment.commentId,
        comment,
        floatingInstanceId: null,
        floatingPageIndex: null,
        floatingPositionEntry: null,
        isFloatingInstanceActive: undefined,
        threadComments: threadCommentsFor(comment),
      },
    ];
  }

  return repeatedInstances.map((instance) => ({
    id: instance.id,
    comment,
    floatingInstanceId: String(instance.id),
    floatingPageIndex: instance.pageIndex,
    floatingPositionEntry: instance.positionEntry ?? null,
    isFloatingInstanceActive: isRepeatedInstanceActive(instance),
    threadComments: threadCommentsFor(comment),
  }));
};

const parentCommentDisplayItems = computed(() => {
  return groupedComments.value.parentComments.flatMap((comment) => buildParentCommentDisplayItems(comment));
});

const shouldShowResolvedComments = computed(() => {
  return props.showResolvedComments && groupedComments.value?.resolvedComments?.length > 0;
});

const resolvedCommentDisplayItems = computed(() =>
  groupedComments.value.resolvedComments.map((comment): ReviewDirectoryItem => ({
    id: comment.commentId,
    comment,
    floatingInstanceId: null,
    floatingPageIndex: null,
    floatingPositionEntry: null,
    isFloatingInstanceActive: undefined,
    threadComments: threadCommentsFor(comment),
  })),
);

const displayedMainCount = computed(() => (props.showMainComments ? parentCommentDisplayItems.value.length : 0));
const totalDisplayItems = computed(
  () => displayedMainCount.value + (shouldShowResolvedComments.value ? resolvedCommentDisplayItems.value.length : 0),
);

watch(totalDisplayItems, (total) => {
  rovingIndex.value = Math.max(0, Math.min(rovingIndex.value, total - 1));
});

const focusDirectoryItem = async ({ index, key }: NavigationRequest) => {
  const lastIndex = totalDisplayItems.value - 1;
  if (lastIndex < 0) return;
  const nextIndex =
    key === 'Home'
      ? 0
      : key === 'End'
        ? lastIndex
        : key === 'ArrowUp'
          ? Math.max(0, index - 1)
          : Math.min(lastIndex, index + 1);
  rovingIndex.value = nextIndex;
  await nextTick();
  const target = listRoot.value?.querySelector?.(`[data-review-directory-index="${nextIndex}"]`);
  if (!(target instanceof HTMLElement)) return;
  target.scrollIntoView?.({ block: 'nearest' });
  target.focus?.({ preventScroll: true });
};

onMounted(() => {
  isCommentsListVisible.value = true;
});

onBeforeUnmount(() => {
  isCommentsListVisible.value = false;
});
</script>

<template>
  <div
    v-if="reviewAnalysisLabel"
    class="review-analysis"
    :lang="uiLang.surface"
    role="status"
    data-testid="review-analysis-progress"
  >
    {{ reviewAnalysisLabel }}
  </div>
  <div
    ref="listRoot"
    class="comments-list sd-comments-list"
    :lang="uiLang.surface"
    :role="totalDisplayItems ? 'list' : undefined"
    :aria-busy="isReviewDirectoryActive && isReviewDirectoryLoading ? 'true' : 'false'"
  >
    <div v-if="showMainComments">
      <ReviewDirectoryListItem
        v-for="(item, index) in parentCommentDisplayItems"
        :key="item.id"
        :item="item"
        :index="index"
        :total="totalDisplayItems"
        :tab-index="index === rovingIndex ? 0 : -1"
        @focus-item="rovingIndex = $event"
        @navigate="focusDirectoryItem"
      />
    </div>

    <div v-if="shouldShowResolvedComments">
      <div class="comment-title">{{ t('comments.resolvedSection') }}</div>
      <ReviewDirectoryListItem
        v-for="(item, index) in resolvedCommentDisplayItems"
        :key="item.id"
        :item="item"
        :index="displayedMainCount + index"
        :total="totalDisplayItems"
        :tab-index="displayedMainCount + index === rovingIndex ? 0 : -1"
        @focus-item="rovingIndex = $event"
        @navigate="focusDirectoryItem"
      />
    </div>
  </div>
</template>

<style scoped>
.comments-list {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-width: 400px;
}
.comment-title {
  font-size: var(--sd-ui-comments-list-title-size, 16px);
  font-weight: 600;
  margin-bottom: 5px;
  color: var(--sd-ui-comments-list-title-text, #333);
}
.review-analysis {
  font-size: var(--sd-ui-comments-list-status-size, 13px);
  color: var(--sd-ui-comments-list-status-text, #666);
  padding: 8px 0;
}
</style>
