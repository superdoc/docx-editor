<script setup lang="ts">
import { ref } from 'vue';
import type { PropType } from 'vue';
import CommentInput from './CommentInput.vue';
import CommentFormActions from './CommentFormActions.vue';
import type { FocusableInput } from './comment-dialog-types';
import type { CommentModel } from './use-comment';

const props = defineProps({
  users: {
    type: Array as PropType<InstanceType<typeof CommentInput>['$props']['users']>,
    default: () => [],
  },
  config: {
    type: Object as PropType<InstanceType<typeof CommentInput>['$props']['config']>,
    required: true,
  },
  comment: {
    type: Object as PropType<CommentModel>,
    required: true,
  },
  submitLabel: {
    type: String,
    required: true,
  },
  submitDisabled: {
    type: Boolean,
    default: false,
  },
  submitOnCtrlEnter: {
    type: Boolean,
    default: false,
  },
  submitDisabledReason: {
    type: String as PropType<string | null>,
    default: null,
  },
});

const emit = defineEmits(['cancel', 'submit']);
const input = ref<FocusableInput | null>(null);

const onKeydown = (event: KeyboardEvent) => {
  if (
    !props.submitOnCtrlEnter ||
    !(event.target instanceof HTMLTextAreaElement) ||
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.key !== 'Enter' ||
    !event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    event.metaKey
  )
    return;

  event.preventDefault();
  event.stopPropagation();
  if (!props.submitDisabled && !event.repeat) emit('submit');
};

defineExpose({ focus: (options?: FocusOptions) => input.value?.focus?.(options) });
</script>

<template>
  <div class="reply-expanded sd-comment-composer">
    <div class="reply-input-wrapper" @keydown="onKeydown">
      <CommentInput ref="input" :users="users" :config="config" :comment="comment" :include-header="false" />
    </div>
    <CommentFormActions
      :submit-label="submitLabel"
      :submit-disabled="submitDisabled"
      :submit-disabled-reason="submitDisabledReason"
      @cancel="emit('cancel')"
      @submit="emit('submit')"
    />
  </div>
</template>

<style scoped>
.reply-expanded {
  margin-top: 10px;
}
.reply-input-wrapper {
  border: 1.5px solid var(--sd-ui-comments-input-border, #848c99);
  border-radius: var(--sd-ui-comments-composer-radius, 12px);
  padding: 8.5px 10.5px;
  background: var(--sd-ui-comments-input-bg, #ffffff);
  max-height: 150px;
  overflow: visible;
}
.reply-input-wrapper:focus-within {
  border-color: var(--sd-ui-comments-input-focus-border, #4f7cff);
  box-shadow: 0 0 0 2px var(--sd-ui-comments-input-focus-ring, rgba(79, 124, 255, 0.16));
}
@media (forced-colors: active) {
  .reply-input-wrapper:focus-within {
    outline: 2px solid Highlight;
    outline-offset: 1px;
  }
}
.reply-input-wrapper :deep(.comment-entry) {
  border-radius: 0;
}
.reply-input-wrapper :deep(.input-section) {
  margin: 0;
}
.reply-input-wrapper :deep(.superdoc-field) {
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
.reply-input-wrapper :deep(.superdoc-field:focus),
.reply-input-wrapper :deep(.superdoc-field:active) {
  border: none;
  box-shadow: none;
  outline: none;
}
</style>
