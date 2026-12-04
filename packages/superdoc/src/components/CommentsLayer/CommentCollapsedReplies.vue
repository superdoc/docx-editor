<script setup lang="ts">
import type { PropType } from 'vue';
import { useSuperDocI18n } from '../../composables/use-superdoc-i18n.js';
import type { User } from '../../core/types/index.js';
import Avatar from '../general/Avatar.vue';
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
  <div class="collapsed-replies" @click.stop.prevent="emit('expand')">
    <div class="collapsed-avatars">
      <Avatar
        v-for="author in authors"
        :key="(author.email || author.name) ?? undefined"
        :user="author"
        :color="authorColor(author)"
        class="mini-avatar"
      />
    </div>
    <span>{{ t('comments.moreReplies', { count }) }}</span>
  </div>
</template>

<style scoped>
.collapsed-replies {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 0;
  font-size: var(--sd-ui-comments-collapsed-replies-size, 12px);
  color: var(--sd-ui-action, #1355ff);
  font-weight: 500;
  cursor: pointer;
  user-select: none;
}
.collapsed-replies:hover {
  text-decoration: underline;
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
