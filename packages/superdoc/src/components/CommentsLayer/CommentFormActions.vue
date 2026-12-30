<script setup lang="ts">
import type { PropType } from 'vue';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import { useSuperDocI18n } from '../../composables/use-superdoc-i18n.js';

defineProps({
  submitLabel: {
    type: String,
    required: true,
  },
  submitDisabled: {
    type: Boolean,
    default: false,
  },
  submitDisabledReason: {
    type: String as PropType<string | null>,
    default: null,
  },
});

const emit = defineEmits(['cancel', 'submit']);
const { t } = useSuperDocI18n();
</script>

<template>
  <div class="reply-actions sd-comment-form-actions">
    <FormButton variant="text" class="sd-button reply-btn-cancel" @click.stop.prevent="emit('cancel')">
      {{ t('comments.cancel') }}
    </FormButton>
    <FormButton
      variant="pill"
      class="sd-button primary reply-btn-primary"
      @click.stop.prevent="emit('submit')"
      :disabled="submitDisabled"
      :class="{ 'sd-is-disabled': submitDisabled }"
      :data-disabled-reason="submitDisabledReason"
    >
      {{ submitLabel }}
    </FormButton>
  </div>
</template>

<style scoped>
.reply-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 16px;
  margin-top: 8px;
}
.reply-btn-cancel {
  background: none;
  border: none;
  font-size: var(--sd-ui-comments-cancel-size, 13px);
  font-weight: 500;
  color: var(--sd-ui-text-muted, #666666);
  cursor: pointer;
  min-height: 24px;
  padding: 0;
  font-family: inherit;
  transition: color 150ms;
}
.reply-btn-cancel:hover {
  color: var(--sd-ui-text, #212121);
}
.reply-btn-primary {
  background: var(--sd-ui-action, #1355ff);
  border: none;
  font-size: var(--sd-ui-comments-submit-size, 13px);
  font-weight: 600;
  color: var(--sd-ui-action-text, #ffffff);
  cursor: pointer;
  padding: 6px 16px;
  border-radius: var(--sd-ui-comments-submit-radius, 9999px);
  font-family: inherit;
  transition: background 150ms;
}
.reply-btn-primary:hover {
  background: var(--sd-ui-action-hover, #0f44cc);
}
.reply-btn-primary.sd-is-disabled {
  background: var(--sd-ui-comments-button-disabled-bg, var(--sd-color-gray-400, #dbdbdb));
  color: var(--sd-ui-comments-button-disabled-text, var(--sd-color-gray-600, #888888));
  cursor: default;
  pointer-events: none;
}
</style>
