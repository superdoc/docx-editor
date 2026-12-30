<script setup lang="ts">
import { computed } from 'vue';
import { createUiTranslator } from '../../helpers/ui-text';
import { v2UiLang, type V2UiI18n } from '../../helpers/ui-i18n';
import { untrackedTableChange } from '../../ui-strings/untrackedTableChange';
import { common } from '../../ui-strings/common';
import DialogLayout from '../ui/DialogLayout.vue';

const props = defineProps<{ action: 'merge' | 'split'; i18n?: V2UiI18n }>();
const t = computed(() => createUiTranslator('untrackedTableChange', untrackedTableChange, props.i18n));
const shared = computed(() => createUiTranslator('common', common, props.i18n));
const uiLang = computed(() => v2UiLang(props.i18n));
const titleKey = computed(() => (props.action === 'merge' ? 'mergeTitle' : 'splitTitle'));
const emit = defineEmits<{ (event: 'confirm'): void; (event: 'cancel'): void }>();
</script>

<template>
  <DialogLayout
    class="sd-untracked-table-change-dialog"
    data-sd-untracked-table-change
    :lang="uiLang.surface"
    :title="t.string(titleKey)"
    :secondary-label="shared.string('cancel')"
    :secondary-attrs="{ 'data-sd-autofocus': '' }"
    :primary-label="t.string('continue')"
    @secondary="emit('cancel')"
    @primary="emit('confirm')"
  >
    <p class="sd-untracked-table-change__message untracked-table-change__message">{{ t.string('message') }}</p>
  </DialogLayout>
</template>

<style scoped>
.sd-untracked-table-change__message {
  margin: 0;
  line-height: 1.5;
}
</style>
