<script setup lang="ts">
import { computed } from 'vue';
import type { PropType } from 'vue';
import { superdocIcons } from '../../icons.js';
import { useSuperDocI18n } from '../../composables/use-superdoc-i18n.js';
import { useUiLang } from '../../composables/use-ui-lang.js';
import { isCommentResolved } from './comment-params';
import type { CommentModel } from './use-comment';

const props = defineProps({
  comment: {
    type: Object as PropType<CommentModel>,
    required: true,
  },
});

const { formatCommentDate, t } = useSuperDocI18n();
const uiLang = useUiLang();

const resolvedBadgeLabel = computed(() => {
  if (!isCommentResolved(props.comment)) return null;
  if (!props.comment.trackedChange) return t('comments.resolved');
  return props.comment.trackedChangeDecision === 'reject' ? t('comments.rejected') : t('comments.accepted');
});

const resolutionActor = computed(() => {
  if (!resolvedBadgeLabel.value || props.comment.trackedChange) return null;
  return (
    [props.comment.resolvedByName, props.comment.resolvedByEmail, props.comment.resolvedById]
      .find((value) => typeof value === 'string' && value.trim())
      ?.trim() ?? null
  );
});

const resolutionTime = computed(() => {
  if (!resolvedBadgeLabel.value || props.comment.trackedChange) return null;
  const value = props.comment.resolvedTime;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return { text: formatCommentDate(value), datetime: date.toISOString() };
});
</script>

<template>
  <div v-if="resolvedBadgeLabel" class="resolved-badge sd-comment-resolved-badge">
    <span class="resolved-badge__icon" v-html="superdocIcons.markDone"></span>
    {{ resolvedBadgeLabel }}
    <template v-if="resolutionActor"
      >{{ t('comments.resolvedBy') }}
      <span data-resolution-actor :lang="uiLang.documentText">{{ resolutionActor }}</span></template
    >
    <time v-if="resolutionTime" data-resolution-time :datetime="resolutionTime.datetime">{{
      resolutionTime.text
    }}</time>
  </div>
</template>

<style scoped>
.resolved-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--sd-ui-comments-resolved-size, 11px);
  font-weight: 500;
  color: var(--sd-ui-comments-resolved-text, #00803b);
  margin-bottom: 4px;
}
.resolved-badge__icon {
  display: inline-flex;
  width: 12px;
  height: 12px;
}
.resolved-badge__icon :deep(svg) {
  width: 100%;
  height: 100%;
  fill: currentColor;
}
</style>
