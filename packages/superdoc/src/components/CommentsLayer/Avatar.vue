<script setup lang="ts">
import type { PropType } from 'vue';
import type { User } from '../../core/types/index.js';

const props = defineProps({
  user: {
    type: Object as PropType<User>,
    required: true,
  },
  color: {
    type: String as PropType<string | null>,
    default: null,
  },
});

const getInitials = (name: User['name'], email: User['email']) => {
  if (!name && !email) return;
  if (name) {
    const parts = name
      .trim()
      .split(/\s+/)
      .filter((p) => /^[a-zA-Z]/.test(p));
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    if (parts.length === 1) return parts[0][0].toUpperCase();
  }
  return email?.substring(0, 1)?.toUpperCase() || null;
};
</script>

<template>
  <div
    class="user-container sd-avatar"
    :style="color ? { '--sd-ui-comments-avatar-author-bg': color, '--sd-comment-avatar-author-bg': color } : undefined"
  >
    <img
      class="user-bg"
      v-if="user.image"
      :alt="user.name?.trim() || user.email || ''"
      :src="user.image.startsWith('http') ? user.image : `data:image/png;base64,${user.image}`"
    />
    <span class="user-bg" v-else>{{ getInitials(user.name, user.email) }}</span>
  </div>
</template>

<style scoped>
.user-container {
  border-radius: 50%;
  border: var(
    --sd-ui-comments-avatar-border,
    var(
      --sd-comment-avatar-border,
      2px solid var(--sd-ui-comments-avatar-author-bg, var(--sd-comment-avatar-author-bg, #333))
    )
  );
  font-size: var(--sd-ui-comments-avatar-font-size, var(--sd-comment-avatar-font-size, 11px));
  font-weight: 600;
  color: var(--sd-ui-comments-avatar-text, var(--sd-comment-avatar-color, #fff));
  background-color: var(
    --sd-ui-comments-avatar-bg,
    var(--sd-comment-avatar-bg, var(--sd-ui-comments-avatar-author-bg, var(--sd-comment-avatar-author-bg, #00000098)))
  );

  width: var(--sd-ui-comments-avatar-size, var(--sd-comment-avatar-size, 28px));
  height: var(--sd-ui-comments-avatar-size, var(--sd-comment-avatar-size, 28px));
  flex-shrink: 0;

  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

img {
  border-radius: 50%;
  width: 100%;
  background-color: transparent;
}
</style>
