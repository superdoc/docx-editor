<script setup lang="ts">
import { computed, ref } from 'vue';
import { createUiTranslator } from '../../helpers/ui-text';
import type { V2UiI18n } from '../../helpers/ui-i18n';
import { linkInput } from '../../ui-strings/linkInput';
import LinkPopover from './LinkPopover.vue';

const props = defineProps<{
  selectionText?: string;
  editLink?: { href: string; text: string } | null;
  multiBlockDisabled?: boolean;
  i18n?: V2UiI18n;
}>();
const t = computed(() => createUiTranslator('linkInput', linkInput, props.i18n));

const emit = defineEmits<{
  (e: 'submit', value: { href: string; text?: string }): void;
  (e: 'remove'): void;
  (e: 'cancel'): void;
}>();

const text = ref(props.editLink?.text ?? props.selectionText ?? '');
const rawUrl = ref(props.editLink?.href ?? '');

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const href = computed<string>(() => {
  const v = rawUrl.value.trim();
  if (!v) return '';
  if (v.startsWith('#') || HAS_SCHEME.test(v)) return v;
  return `https://${v}`;
});

const isEditing = computed(() => props.editLink != null);
const multiBlockBlocked = computed(() => props.multiBlockDisabled === true && !isEditing.value);
const canApply = computed(() => !multiBlockBlocked.value && (isEditing.value || href.value.length > 0));

const LINK_FORM_CLASSES = {
  title: 'v2-link-form__title',
  row: 'v2-link-form__row',
  icon: 'v2-link-form__icon',
  textIcon: 'v2-link-form__icon--text',
  input: 'v2-link-form__input',
  open: 'v2-link-form__open',
  openDisabled: 'v2-link-form__open--disabled',
  actions: 'v2-link-form__actions',
  remove: 'v2-link-form__remove',
  apply: 'v2-link-form__apply',
  applyDisabled: 'v2-link-form__apply--disabled',
};

function translate(key: keyof typeof linkInput, params?: Record<string, string | number>): string {
  return t.value.string(key, params);
}

function apply(): void {
  if (!canApply.value) return;
  emit('submit', { href: href.value, text: text.value.trim() || undefined });
}

function openLink(): void {
  if (canApply.value) window.open(href.value, '_blank', 'noopener,noreferrer');
}
</script>

<template>
  <LinkPopover
    v-model:text="text"
    class="v2-link-form sd-context-menu-link-popover"
    :classes="LINK_FORM_CLASSES"
    v-model:url="rawUrl"
    :mode="isEditing ? 'edit' : 'add'"
    :translate="translate"
    :can-apply="canApply"
    :open-disabled="!href"
    :apply-title="multiBlockBlocked ? t.string('multiBlockUnsupported') : undefined"
    autofocus="url"
    density="compact"
    trap-keys
    data-sd-context-menu-panel="link-input"
    :data-sd-link-mode="isEditing ? 'edit' : 'add'"
    :data-sd-link-multi-block-disabled="multiBlockBlocked ? '' : undefined"
    @apply="apply"
    @remove="emit('remove')"
    @open="openLink"
    @cancel="emit('cancel')"
  />
</template>
