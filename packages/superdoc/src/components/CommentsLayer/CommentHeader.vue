<script setup lang="ts">
import { useSuperDocI18n } from '../../composables/use-superdoc-i18n.js';
import { useUiLang } from '../../composables/use-ui-lang.js';
import { superdocIcons } from '../../icons.js';
import { computed } from 'vue';
import type { PropType } from 'vue';
import { actorIdentitiesMatch, getActorIdentity, normalizeActorName } from '@superdoc/common';
import { isAllowed, PERMISSIONS } from '../../core/collaboration/permissions.js';
import { useCommentsStore } from '../../stores/comments-store';
import Avatar from './Avatar.vue';
import { useUiFontFamily } from '../../composables/useUiFontFamily.js';
import { useSuperDocInstance } from '../../composables/use-superdoc-instance';
import { useCommentAuthorColor } from './use-comment-author-color';
import CommentsDropdown from './CommentsDropdown.vue';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import { trackedChangeThreadParentIdForComment } from './tracked-change-threading.js';
import type { CommentModel } from './use-comment';
import { isCommentResolved } from './comment-params';

type HeaderConfig = { readOnly?: boolean; allowResolve?: boolean };

type HeaderCommentsStore = { pendingComment: object | null };

const emit = defineEmits(['resolve', 'reject', 'reopen', 'overflow-select']);
const commentsStore: HeaderCommentsStore = useCommentsStore();
const { formatCommentDate, t } = useSuperDocI18n();
const uiLang = useUiLang();

const props = defineProps({
  config: {
    type: Object as PropType<HeaderConfig>,
    required: true,
  },
  comment: {
    type: Object as PropType<CommentModel>,
    required: true,
  },
  isPendingInput: {
    type: Boolean,
    required: false,
    default: false,
  },
  isActive: {
    type: Boolean,
    default: false,
  },
  resolveDisabledReason: {
    type: String as PropType<string | null>,
    default: null,
  },
  rejectDisabledReason: {
    type: String as PropType<string | null>,
    default: null,
  },
  reopenDisabledReason: {
    type: String as PropType<string | null>,
    default: null,
  },
  reopenSupported: {
    type: Boolean,
    default: false,
  },
  writeDisabledReason: {
    type: String as PropType<string | null>,
    default: null,
  },
});

const { proxy, superdoc } = useSuperDocInstance();
const role = superdoc.config.role;
const isInternal = superdoc.config.isInternal;
const isCommentOwnedByCurrentUser = (comment: CommentModel) => {
  const currentUser = proxy.$superdoc.config.user;
  const otherUser = { id: comment?.creatorId, email: comment?.creatorEmail };
  if (actorIdentitiesMatch({ current: currentUser, other: otherUser })) return true;

  const currentIdentity = getActorIdentity(currentUser);
  const otherIdentity = getActorIdentity(otherUser);
  if (currentIdentity.hasId || currentIdentity.hasEmail || otherIdentity.hasId || otherIdentity.hasEmail) {
    return false;
  }

  const hasImportOrigin = comment?.origin != null || Boolean(comment?.importedAuthor?.name);
  if (hasImportOrigin) return false;

  const currentName = normalizeActorName(currentUser?.name);
  const commentName = normalizeActorName(comment?.creatorName);
  return Boolean(currentName && commentName && currentName === commentName);
};
const isTrackedChangeOwnedByCurrentUser = (comment: CommentModel) => {
  const currentUser = proxy.$superdoc.config.user;
  const current = getActorIdentity(currentUser);
  const author = getActorIdentity({
    id: comment?.creatorId,
    email: comment?.creatorEmail,
    name: comment?.creatorName,
  });
  if (current.hasId && author.hasId) {
    return current.id.toLowerCase() === author.id.toLowerCase();
  }
  if (current.hasEmail && author.hasEmail) {
    return current.email === author.email;
  }
  if (current.hasId || current.hasEmail || author.hasId || author.hasEmail) {
    return false;
  }
  const authorName = normalizeActorName(comment?.creatorName);
  if (!authorName) return true;
  const currentName = normalizeActorName(currentUser?.name);
  return Boolean(currentName && currentName === authorName);
};
const isOwnComment = computed(() => {
  if (props.comment?.trackedChange) return isTrackedChangeOwnedByCurrentUser(props.comment);
  return isCommentOwnedByCurrentUser(props.comment);
});
const trackedChangeThreadParentId = computed(() => trackedChangeThreadParentIdForComment(props.comment));

const { uiFontFamily } = useUiFontFamily();
const authorColor = useCommentAuthorColor();

type OverflowOption = {
  key: 'edit' | 'delete' | 'resolve';
  label: string;
  disabled?: boolean;
  attrs?: Record<string, string | undefined>;
};

const commentMutationsVisible = computed(() => props.config.readOnly !== true);
const trackedChangeDecisionsVisible = computed(() => {
  const allowDecisions = proxy.$superdoc?.interactionConfig?.trackedChanges?.allowDecisions;
  if (typeof allowDecisions === 'boolean') return allowDecisions;
  return commentMutationsVisible.value;
});

const generallyAllowed = computed(() => {
  if (!props.comment) return false;
  if (isCommentResolved(props.comment)) return false;
  if (commentsStore.pendingComment) return false;
  if (props.isPendingInput) return false;
  return true;
});

const resolveIsDisabled = () => props.config.allowResolve === false;

const allowResolve = computed(() => {
  if (!generallyAllowed.value) return false;
  if (props.comment.trackedChange) {
    if (!trackedChangeDecisionsVisible.value) return false;
  } else if (!commentMutationsVisible.value || resolveIsDisabled()) {
    return false;
  }

  if (props.comment.parentCommentId) return false;
  if (trackedChangeThreadParentId.value) return false;

  const context = {
    comment: props.comment,
    currentUser: proxy.$superdoc.config.user,
    superdoc: proxy.$superdoc,
  };

  if (isOwnComment.value) {
    return isAllowed(PERMISSIONS.RESOLVE_OWN, role, isInternal, context);
  }
  return isAllowed(PERMISSIONS.RESOLVE_OTHER, role, isInternal, context);
});

const allowReject = computed(() => {
  if (!generallyAllowed.value) return false;
  if (!props.comment.trackedChange) return false;
  if (!trackedChangeDecisionsVisible.value) return false;

  const context = {
    comment: props.comment,
    currentUser: proxy.$superdoc.config.user,
    superdoc: proxy.$superdoc,
  };

  if (isOwnComment.value) {
    return isAllowed(PERMISSIONS.REJECT_OWN, role, isInternal, context);
  }
  return isAllowed(PERMISSIONS.REJECT_OTHER, role, isInternal, context);
});

const allowReopen = computed(() => {
  if (!commentMutationsVisible.value) return false;
  if (resolveIsDisabled()) return false;
  if (!props.reopenSupported) return false;
  if (!props.comment) return false;
  if (!isCommentResolved(props.comment)) return false;
  if (commentsStore.pendingComment) return false;
  if (props.isPendingInput) return false;
  if (props.comment.parentCommentId) return false;
  if (trackedChangeThreadParentId.value) return false;
  if (props.comment.trackedChange) return false;

  const context = {
    comment: props.comment,
    currentUser: proxy.$superdoc.config.user,
    superdoc: proxy.$superdoc,
  };

  if (isOwnComment.value) {
    return isAllowed(PERMISSIONS.RESOLVE_OWN, role, isInternal, context);
  }
  return isAllowed(PERMISSIONS.RESOLVE_OTHER, role, isInternal, context);
});

const isTrackedChange = computed(() => Boolean(props.comment?.trackedChange));
const resolveInMenu = superdoc.uiConfig?.comments.resolvePlacement === 'menu';
const allowAccept = computed(() => isTrackedChange.value && allowResolve.value);
const allowHeaderResolve = computed(() => !isTrackedChange.value && !resolveInMenu && allowResolve.value);
const allowResolveThread = computed(() => !isTrackedChange.value && resolveInMenu && allowResolve.value);

const allowOverflow = computed(() => {
  if (!generallyAllowed.value) return false;
  if (isTrackedChange.value) return false;
  return getOverflowOptions.value.length > 0;
});

const getOverflowOptions = computed(() => {
  if (!commentMutationsVisible.value) return [];
  if (!generallyAllowed.value) return [];

  const resolveThreadAllowed = allowResolveThread.value;
  const options: OverflowOption[] = [];
  if (!props.writeDisabledReason) {
    const isOwnComment = isCommentOwnedByCurrentUser(props.comment);
    const context = {
      comment: props.comment,
      currentUser: proxy.$superdoc.config.user,
      superdoc: proxy.$superdoc,
    };
    if (isOwnComment) options.push({ key: 'edit', label: t('comments.edit') });
    const deletePermission = isOwnComment ? PERMISSIONS.COMMENTS_DELETE_OWN : PERMISSIONS.COMMENTS_DELETE_OTHER;
    if (isAllowed(deletePermission, role, isInternal, context)) {
      options.push({ key: 'delete', label: t('comments.delete') });
    }
  }
  if (resolveThreadAllowed) {
    options.push({
      key: 'resolve',
      label: t('comments.resolveThread'),
      disabled: Boolean(props.resolveDisabledReason),
      attrs: {
        'data-comment-action': 'resolve',
        'data-disabled-reason': props.resolveDisabledReason || undefined,
      },
    });
  }
  return options;
});

const handleResolve = () => {
  if (props.comment?.trackedChange) {
    if (!trackedChangeDecisionsVisible.value) return;
  } else if (!commentMutationsVisible.value || resolveIsDisabled()) {
    return;
  }
  if (props.resolveDisabledReason) return;
  emit('resolve');
};
const handleReject = () => {
  if (!trackedChangeDecisionsVisible.value) return;
  if (props.rejectDisabledReason) return;
  emit('reject');
};
const handleReopen = () => {
  if (!commentMutationsVisible.value || resolveIsDisabled()) return;
  if (props.reopenDisabledReason) return;
  emit('reopen');
};
const handleSelect = (value: string) => {
  if (value === 'resolve') return handleResolve();
  if (!commentMutationsVisible.value) return;
  emit('overflow-select', value);
};

const isImported = computed(() => {
  const hasImportOrigin = props.comment.origin != null || !!props.comment.importedAuthor?.name;
  if (!hasImportOrigin) return false;
  if (isCommentOwnedByCurrentUser(props.comment)) return false;
  return true;
});

const getCurrentUser = computed(() => {
  if (props.isPendingInput) return proxy.$superdoc.config.user;
  const user = props.comment.getCommentUser();
  if (user?.name) {
    const cleaned = user.name.replace(/\s*\(imported\)\s*/gi, '').trim();
    if (cleaned) return { ...user, name: cleaned };
  }
  return user;
});
</script>

<template>
  <div class="card-section comment-header sd-comment-header">
    <div class="comment-header-left">
      <Avatar :user="getCurrentUser" :color="authorColor(getCurrentUser)" class="avatar" />
      <div class="user-info">
        <div class="user-name" :lang="uiLang.documentText">
          {{ getCurrentUser.name
          }}<span v-if="isImported" class="imported-tag" :lang="uiLang.surface">{{ t('comments.imported') }}</span>
        </div>
        <div class="user-timestamp" v-if="props.comment.createdTime">
          {{ formatCommentDate(props.comment.createdTime) }}
        </div>
      </div>
    </div>

    <div class="overflow-menu" :class="{ 'is-visible': props.isActive || allowReopen }">
      <FormButton
        v-if="allowAccept"
        variant="icon"
        class="overflow-menu__icon overflow-menu__icon--labeled"
        data-comment-action="resolve"
        :class="{ 'sd-is-disabled': Boolean(resolveDisabledReason) }"
        :data-disabled-reason="resolveDisabledReason || null"
        :aria-disabled="Boolean(resolveDisabledReason)"
        :aria-label="t('comments.acceptChange')"
        @click.stop.prevent="handleResolve"
      >
        <span class="overflow-menu__glyph" v-html="superdocIcons.markDone"></span>
        <span class="overflow-menu__label">{{ t('comments.accept') }}</span>
      </FormButton>

      <FormButton
        v-if="allowHeaderResolve"
        variant="icon"
        class="overflow-menu__icon"
        data-comment-action="resolve"
        :class="{ 'sd-is-disabled': Boolean(resolveDisabledReason) }"
        :data-disabled-reason="resolveDisabledReason || null"
        :aria-disabled="Boolean(resolveDisabledReason)"
        :aria-label="t('comments.resolve')"
        @click.stop.prevent="handleResolve"
      >
        <span class="overflow-menu__svg" v-html="superdocIcons.markDone"></span>
      </FormButton>

      <FormButton
        v-if="allowReject"
        variant="icon"
        class="overflow-menu__icon overflow-menu__icon--labeled"
        data-comment-action="reject"
        :class="{ 'sd-is-disabled': Boolean(rejectDisabledReason) }"
        :data-disabled-reason="rejectDisabledReason || null"
        :aria-disabled="Boolean(rejectDisabledReason)"
        :aria-label="t('comments.rejectChange')"
        @click.stop.prevent="handleReject"
      >
        <span class="overflow-menu__glyph" v-html="superdocIcons.rejectChange"></span>
        <span class="overflow-menu__label">{{ t('comments.reject') }}</span>
      </FormButton>

      <FormButton
        v-if="allowReopen"
        variant="icon"
        class="overflow-menu__icon overflow-menu__icon--reopen"
        :class="{ 'sd-is-disabled': Boolean(reopenDisabledReason) }"
        :data-disabled-reason="reopenDisabledReason || null"
        :data-comment-reopen="true"
        :aria-disabled="Boolean(reopenDisabledReason)"
        :aria-label="t('comments.reopen')"
        :title="t('comments.reopen')"
        @click.stop.prevent="handleReopen"
      >
        <span class="overflow-menu__svg" v-html="superdocIcons.reopen"></span>
      </FormButton>

      <CommentsDropdown
        v-if="allowOverflow"
        data-comment-action="overflow"
        :options="getOverflowOptions"
        @select="handleSelect"
        :content-style="{ fontFamily: uiFontFamily }"
      >
        <template #default="{ open }">
          <FormButton
            variant="icon"
            class="overflow-menu__icon"
            aria-haspopup="menu"
            :aria-expanded="open ? 'true' : 'false'"
            :aria-label="t('comments.moreActions')"
            :title="t('comments.moreActions')"
          >
            <span class="overflow-icon" v-html="superdocIcons.overflow"></span>
          </FormButton>
        </template>
      </CommentsDropdown>
    </div>
  </div>
</template>

<style scoped>
.comment-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.comment-header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}
.user-info {
  display: flex;
  flex-direction: column;
}
.user-name {
  font-size: var(--sd-ui-comments-author-size, 14px);
  font-weight: var(--sd-ui-comments-author-weight, 600);
  color: var(--sd-ui-comments-author-text, #212121);
  line-height: 1.2em;
}
.imported-tag {
  display: inline-block;
  font-size: var(--sd-ui-comments-tag-size, 9px);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--sd-ui-comments-tag-text, #888888);
  background: var(--sd-ui-comments-tag-bg, #f2f2f2);
  border-radius: var(--sd-ui-comments-tag-radius, 3px);
  padding: 1px 4px;
  margin-left: 6px;
  vertical-align: middle;
  line-height: 1.4;
}
.user-timestamp {
  line-height: 1.2em;
  font-size: var(--sd-ui-comments-timestamp-size, 12px);
  color: var(--sd-ui-comments-timestamp-text, #888888);
}
.overflow-menu {
  flex-shrink: 1;
  display: flex;
  gap: 2px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 150ms ease;
}
.overflow-menu.is-visible,
.overflow-menu:focus-within {
  opacity: 1;
  pointer-events: auto;
}
.overflow-menu__icon {
  display: flex;
  box-sizing: content-box;
  justify-content: center;
  align-items: center;
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  padding: 5px;
  border-radius: 50%;
  border: 0;
  background-color: transparent;
  font: inherit;
  color: var(--sd-ui-text, #47484a);
  cursor: pointer;
  transition: all 250ms ease;
}
.overflow-menu__icon:hover {
  background-color: var(--sd-ui-comments-separator, #dbdbdb);
}
.overflow-menu__icon.sd-is-disabled {
  opacity: 0.4;
  cursor: not-allowed;
  pointer-events: auto;
}
.overflow-menu__icon.sd-is-disabled:hover {
  background-color: transparent;
}
.overflow-menu__icon :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
  fill: currentColor;
}
.overflow-menu__icon--labeled {
  width: auto;
  height: auto;
  gap: 4px;
  padding: 4px 8px 4px 6px;
  border-radius: var(--sd-ui-comments-action-radius, 4px);
  font-size: var(--sd-ui-comments-action-size, 12px);
  line-height: 16px;
}
.overflow-menu__svg {
  display: contents;
}
.overflow-menu__glyph {
  display: inline-flex;
  width: 14px;
  height: 14px;
}
.overflow-icon {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  flex-shrink: 0;
  width: 10px;
  height: 16px;
}
</style>
