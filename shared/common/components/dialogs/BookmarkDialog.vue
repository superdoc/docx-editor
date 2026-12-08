<script setup lang="ts">
import { computed, ref } from 'vue';
import { createUiTranslator } from '../../helpers/ui-text';
import { v2UiLang, type V2UiI18n } from '../../helpers/ui-i18n';
import { bookmark } from '../../ui-strings/bookmark';
import { common } from '../../ui-strings/common';
import DialogLayout from '../ui/DialogLayout.vue';
import FormTextInput from '../ui/FormTextInput.vue';

const props = defineProps<{
  state?: { loading: boolean; busy: boolean; error: string; blocked: boolean };
  i18n?: V2UiI18n;
}>();
const t = computed(() => createUiTranslator('bookmark', bookmark, props.i18n));
const shared = computed(() => createUiTranslator('common', common, props.i18n));
const uiLang = computed(() => v2UiLang(props.i18n));
const emit = defineEmits<{
  (e: 'submit', name: string): void;
  (e: 'edit'): void;
  (e: 'cancel'): void;
}>();
const name = ref('');
const canCreate = computed(
  () => name.value.length > 0 && !props.state?.loading && !props.state?.busy && !props.state?.blocked,
);
function create(): void {
  if (canCreate.value) emit('submit', name.value);
}
function keydown(event: KeyboardEvent): void {
  event.stopPropagation();
  if (event.key === 'Escape') {
    event.preventDefault();
    if (!props.state?.busy) emit('cancel');
  }
  if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
    event.preventDefault();
    create();
  }
}
</script>

<template>
  <DialogLayout
    class="sd-bookmark-dialog bookmark-dialog bookmark-panel"
    :classes="{ body: 'bookmark-panel__body' }"
    data-sd-bookmark-panel
    :lang="uiLang.surface"
    :title="t.string('title')"
    :subtitle="t.string('description')"
    :close-label="t.string('close')"
    :close-disabled="state?.busy"
    :secondary-label="shared.string('cancel')"
    :secondary-disabled="state?.busy"
    :primary-label="t.string('create')"
    :primary-disabled="!canCreate"
    @keydown="keydown"
    @close="emit('cancel')"
    @secondary="emit('cancel')"
    @primary="create"
  >
    <label class="sd-bookmark-dialog__field bookmark-dialog__field">
      <span>{{ t.string('name') }}</span>
      <FormTextInput v-model="name" data-sd-autofocus @input="emit('edit')" />
    </label>
    <p>{{ t.string('nameHint') }}</p>
    <p v-if="state?.loading" role="status">{{ t.string('checking') }}</p>
    <p v-if="state?.error" role="alert" class="sd-bookmark-dialog__error bookmark-dialog__error">{{ state.error }}</p>
  </DialogLayout>
</template>

<style scoped>
.sd-bookmark-dialog {
  --sd-ui-input-text: var(--sd-ui-text, #212121);
  --sd-ui-input-border: var(--sd-ui-field-border, #848c99);
  --sd-ui-dialog-subtitle-text: var(--sd-ui-text-muted, #667085);
  color: var(--sd-ui-text, #212121);
  font: 13px/1.4 var(--sd-ui-font-family, Arial, sans-serif);
}
.sd-bookmark-dialog__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-weight: 600;
}
p {
  margin: 0;
  font-size: var(--sd-ui-font-size-200, 12px);
}
.sd-bookmark-dialog__error {
  color: var(--sd-ui-danger, #b42318);
}
</style>
