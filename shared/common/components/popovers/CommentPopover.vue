<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { contextMenu } from '../../ui-strings/contextMenu';
import FormButton from '../ui/FormButton.vue';
import PopoverLayout from '../ui/PopoverLayout.vue';
import { createUiTranslator } from '../../helpers/ui-text';
import { v2UiLang, type V2UiI18n } from '../../helpers/ui-i18n';
import CommentMentionInput from '../comments/CommentMentionInput.vue';

type CommentMentionUser = {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  role?: string | null;
  access?: { role?: string | null } | string | null;
};

const props = withDefaults(defineProps<{ users?: readonly CommentMentionUser[]; i18n?: V2UiI18n }>(), {
  users: () => [],
});
const t = computed(() => createUiTranslator('contextMenu', contextMenu, props.i18n));
const uiLang = computed(() => v2UiLang(props.i18n));

const emit = defineEmits<{
  (e: 'submit', value: { text: string; mentions: CommentMentionUser[] }): void;
  (e: 'cancel'): void;
}>();

const body = ref('');
const mentions = ref<CommentMentionUser[]>([]);
const input = ref<InstanceType<typeof CommentMentionInput> | null>(null);
const isSubmitting = ref(false);

const text = computed(() => body.value.trim());
const canSubmit = computed(() => text.value.length > 0 && !isSubmitting.value);

function submit(): void {
  if (!canSubmit.value) return;
  isSubmitting.value = true;
  emit('submit', { text: text.value, mentions: mentions.value });
}

function onKeydown(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault();
    submit();
  }
}

onMounted(() => input.value?.focus());
</script>

<template>
  <PopoverLayout
    class="sd-comment-popover comment-popover v2-comment-form"
    :title="t.string('commentTitle')"
    title-class="v2-comment-form__title"
    actions-class="v2-comment-form__actions"
    density="compact"
    trap-keys
    data-sd-context-menu-panel="comment-input"
    @keydown="onKeydown"
    @cancel="emit('cancel')"
  >
    <CommentMentionInput
      ref="input"
      v-model="body"
      v-model:mentions="mentions"
      :users="users"
      :ui-lang="uiLang"
      class="sd-comment-popover__input comment-popover__input v2-comment-form__input"
      :rows="4"
      :placeholder="t.string('commentPlaceholder')"
    />
    <template #actions>
      <FormButton
        variant="primary"
        size="compact"
        class="v2-comment-form__apply"
        :class="{ 'v2-comment-form__apply--disabled': !canSubmit }"
        :disabled="!canSubmit"
        data-sd-comment-apply
        @click.stop.prevent="submit"
      >
        {{ t.string('comment') }}
      </FormButton>
    </template>
  </PopoverLayout>
</template>

<style scoped>
:deep(.sd-comment-popover__input .sd-comment-mention-input) {
  box-sizing: border-box;
  min-width: 0;
  min-height: 72px;
  max-height: 140px;
  resize: vertical;
  padding: 6px var(--sd-ui-input-compact-padding-x, 8px);
  border: 1px solid var(--sd-ui-input-border, var(--sd-ui-dialog-input-border, #848c99));
  border-radius: var(--sd-ui-input-radius, 6px);
  background: var(--sd-ui-input-bg, var(--sd-ui-surface-bg, #fff));
  color: var(--sd-ui-input-text, var(--sd-ui-dialog-input-text, #252a33));
  font: inherit;
  font-size: var(--sd-ui-input-font-size, 12px);
}
:deep(.sd-comment-popover__input .sd-comment-mention-input:focus-visible) {
  outline: none;
  border-color: var(--sd-ui-input-focus-border, var(--sd-ui-action, #1355ff));
  box-shadow: 0 0 0 3px var(--sd-ui-input-focus-ring, color-mix(in srgb, var(--sd-ui-action, #1355ff) 15%, transparent));
}
@media (forced-colors: active) {
  :deep(.sd-comment-popover__input .sd-comment-mention-input:focus) {
    outline: 2px solid Highlight;
    outline-offset: 1px;
  }
}
</style>
