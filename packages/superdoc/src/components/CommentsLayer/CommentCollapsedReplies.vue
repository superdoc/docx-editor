<script setup lang="ts">
import type { PropType } from 'vue';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import { useSuperDocI18n } from '../../composables/use-superdoc-i18n.js';
import type { User } from '../../core/types/index.js';
import Avatar from './Avatar.vue';
import { useCommentAuthorColor } from './use-comment-author-color';

defineProps({
  authors: {
    type: Array as PropType<User[]>,
    required: true,
  },
  count: {
    type: Number,
    required: true,
  },
});

const emit = defineEmits(['expand']);
const { t } = useSuperDocI18n();
const authorColor = useCommentAuthorColor();
</script>

<template>
  <FormButton
    variant="text"
    class="collapsed-replies sd-comment-collapsed-replies"
    aria-expanded="false"
    @click.stop.prevent="emit('expand')"
  >
    <span class="collapsed-avatars" aria-hidden="true">
      <Avatar
        v-for="author in authors"
        :key="(author.email || author.name) ?? undefined"
        :user="author"
        :color="authorColor(author)"
        class="mini-avatar"
      />
    </span>
    <span>{{ t('comments.moreReplies', { count }) }}</span>
  </FormButton>
</template>

<style scoped>
.collapsed-replies {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 8px 0;
  font: inherit;
  text-align: left;
  font-size: var(--sd-ui-comments-collapsed-replies-size, 12px);
  color: var(--sd-ui-action, #1355ff);
  font-weight: 500;
  cursor: pointer;
  user-select: none;
}
.collapsed-replies:hover {
  text-decoration: underline;
}
.collapsed-replies:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 2px;
}
.collapsed-avatars {
  display: flex;
}
.collapsed-avatars .mini-avatar {
  --sd-ui-comments-avatar-size: 20px;
  --sd-ui-comments-avatar-font-size: 8px;
  margin-left: -4px;
  border: 2px solid var(--sd-ui-comments-card-active-bg, #ffffff);
}
.collapsed-avatars .mini-avatar:first-child {
  margin-left: 0;
}
</style>
