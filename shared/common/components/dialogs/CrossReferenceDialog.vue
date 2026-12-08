<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CrossReferenceCandidate, CrossReferenceTarget } from '../panel-types';
import { createUiTranslator } from '../../helpers/ui-text';
import { v2UiLang, type V2UiI18n } from '../../helpers/ui-i18n';
import { crossReference } from '../../ui-strings/crossReference';
import { common } from '../../ui-strings/common';
import DialogLayout from '../ui/DialogLayout.vue';
import FormButton from '../ui/FormButton.vue';
import FormTextInput from '../ui/FormTextInput.vue';

const props = defineProps<{
  state?: {
    candidates: CrossReferenceCandidate[];
    loading: boolean;
    busy: boolean;
    error: string;
  };
  i18n?: V2UiI18n;
}>();
const t = computed(() => createUiTranslator('crossReference', crossReference, props.i18n));
const shared = computed(() => createUiTranslator('common', common, props.i18n));
const uiLang = computed(() => v2UiLang(props.i18n));
const emit = defineEmits<{
  (e: 'submit', target: CrossReferenceTarget): void;
  (e: 'cancel'): void;
}>();
const search = ref('');
const selectedId = ref<string | null>(null);
const candidates = computed(() =>
  (props.state?.candidates ?? []).filter((candidate) =>
    candidate.label.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()),
  ),
);
const selected = computed(() => candidates.value.find((candidate) => candidate.id === selectedId.value));
const canInsert = computed(
  () =>
    selected.value && !selected.value.unavailable && !props.state?.loading && !props.state?.busy && !props.state?.error,
);
function kindKey(candidate: CrossReferenceCandidate): 'heading' | 'bookmark' {
  return candidate.target.kind === 'heading' ? 'heading' : 'bookmark';
}
function insert(): void {
  if (canInsert.value && selected.value) emit('submit', selected.value.target);
}
</script>

<template>
  <DialogLayout
    as="form"
    class="sd-cross-reference-dialog cross-reference-dialog"
    :classes="{ body: 'cross-reference-dialog__body' }"
    :lang="uiLang.surface"
    data-sd-cross-reference-panel
    :title="t.string('title')"
    :subtitle="t.string('description')"
    :close-label="t.string('close')"
    :secondary-label="shared.string('cancel')"
    :primary-label="t.string('insert')"
    primary-type="submit"
    :primary-disabled="!canInsert"
    @submit.prevent="insert"
    @close="emit('cancel')"
    @secondary="emit('cancel')"
  >
    <label class="sd-cross-reference-dialog__search cross-reference-dialog__search">
      <span>{{ t.string('searchLabel') }}</span>
      <FormTextInput v-model="search" type="search" data-sd-autofocus :placeholder="t.string('searchPlaceholder')" />
    </label>
    <p v-if="state?.loading" role="status">{{ t.string('loading') }}</p>
    <ul
      v-else
      class="sd-cross-reference-dialog__targets cross-reference-dialog__targets"
      :aria-label="t.string('destinations')"
    >
      <li v-for="candidate in candidates" :key="candidate.id">
        <FormButton
          variant="text"
          :aria-pressed="selectedId === candidate.id"
          :disabled="candidate.unavailable || state?.busy"
          :data-sd-cross-reference-target="candidate.id"
          @click="selectedId = candidate.id"
        >
          <span v-if="candidate.label" :lang="uiLang.documentText">{{ candidate.label }}</span>
          <span v-else>{{ t.string('untitledHeading') }}</span>
          <small>{{ t.string(kindKey(candidate)) }}</small>
        </FormButton>
      </li>
      <li v-if="candidates.length === 0" class="sd-cross-reference-dialog__empty cross-reference-dialog__empty">
        {{ t.string('empty') }}
      </li>
    </ul>
    <p class="sd-cross-reference-dialog__hint cross-reference-dialog__hint">{{ t.string('hint') }}</p>
    <p v-if="state?.error" class="sd-cross-reference-dialog__error cross-reference-dialog__error" role="alert">
      {{ state.error }}
    </p>
  </DialogLayout>
</template>

<style scoped>
.sd-cross-reference-dialog {
  --sd-ui-input-text: var(--sd-ui-text, #212121);
  --sd-ui-input-border: var(--sd-ui-field-border, #848c99);
  --sd-ui-dialog-subtitle-text: var(--sd-ui-text-muted, #667085);
  color: var(--sd-ui-text, #212121);
  font: 13px/1.4 var(--sd-ui-font-family, Arial, sans-serif);
}
.sd-cross-reference-dialog__search {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-weight: 600;
}
.sd-cross-reference-dialog__targets button:focus-visible {
  outline: 2px solid var(--sd-ui-action, #1355ff);
  outline-offset: 2px;
}
.sd-cross-reference-dialog__targets {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 100px;
  max-height: var(--sd-ui-cross-reference-list-height, 320px);
  gap: 4px;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  list-style: none;
  border: 1px solid var(--sd-ui-border, #dbdbdb);
  border-radius: var(--sd-radius-200, 6px);
}
.sd-cross-reference-dialog__targets button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  padding: 10px;
  border: 1px solid transparent;
  border-radius: var(--sd-radius-200, 6px);
  background: transparent;
  color: var(--sd-ui-text, #212121);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.sd-cross-reference-dialog__targets button > span {
  overflow-wrap: anywhere;
}
.sd-cross-reference-dialog__targets button:hover {
  background: var(--sd-ui-hover-bg, #f2f4f7);
}
.sd-cross-reference-dialog__targets button[aria-pressed='true'] {
  border-color: var(--sd-ui-action, #1355ff);
  background: var(
    --sd-ui-cross-reference-selected-bg,
    color-mix(in srgb, var(--sd-ui-action, #1355ff) 8%, var(--sd-ui-surface-bg, #fff))
  );
}
.sd-cross-reference-dialog__targets small {
  flex: none;
  color: var(--sd-ui-text-muted, #667085);
  font-size: var(--sd-ui-font-size-100, 11px);
}
.sd-cross-reference-dialog__targets button:hover small {
  color: var(--sd-ui-text, #47484a);
}
.sd-cross-reference-dialog__targets button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.sd-cross-reference-dialog__empty {
  padding: 16px 10px;
  text-align: center;
  color: var(--sd-ui-text-muted, #667085);
}
.sd-cross-reference-dialog p {
  margin: 0;
  font-size: var(--sd-ui-font-size-200, 12px);
}
.sd-cross-reference-dialog__hint {
  color: var(--sd-ui-text-muted, #667085);
}
.sd-cross-reference-dialog__error {
  color: var(--sd-ui-danger, #b42318);
}
</style>
