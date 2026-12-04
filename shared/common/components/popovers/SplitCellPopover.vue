<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { createUiTranslator } from '../../helpers/ui-text';
import type { V2UiI18n } from '../../helpers/ui-i18n';
import { splitCell } from '../../ui-strings/splitCell';
import { common } from '../../ui-strings/common';
import FormButton from '../ui/FormButton.vue';
import FormNumberInput from '../ui/FormNumberInput.vue';
import PopoverLayout from '../ui/PopoverLayout.vue';

const props = defineProps<{ state?: { busy: boolean; error: string }; i18n?: V2UiI18n }>();
const t = computed(() => createUiTranslator('splitCell', splitCell, props.i18n));
const shared = computed(() => createUiTranslator('common', common, props.i18n));
const emit = defineEmits<{
  (event: 'submit', size: { rows: number; columns: number }): void;
  (event: 'cancel'): void;
}>();
const columns = ref<number | string>(2);
const rows = ref<number | string>(1);
const columnInput = ref<InstanceType<typeof FormNumberInput> | null>(null);
const MAX_DIMENSION = 32;
const MAX_CELLS = 256;
const validationError = computed(() => {
  if (
    ![rows.value, columns.value].every(
      (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_DIMENSION,
    )
  ) {
    return t.value.string('dimensionRange', { max: MAX_DIMENSION });
  }
  return Number(rows.value) * Number(columns.value) <= MAX_CELLS
    ? null
    : t.value.string('maxCells', { max: MAX_CELLS });
});
const valid = computed(() => !validationError.value);
function submit(): void {
  if (valid.value && !props.state?.busy) emit('submit', { rows: Number(rows.value), columns: Number(columns.value) });
}
onMounted(() => {
  columnInput.value?.focus();
  columnInput.value?.select();
});
</script>

<template>
  <PopoverLayout
    as="form"
    class="sd-split-cell-popover split-cell-popover split-cell"
    actions-class="split-cell__actions"
    :aria-label="t.string('title')"
    density="compact"
    trap-keys
    :busy="state?.busy"
    data-sd-context-menu-panel="table-split"
    @submit.prevent="submit"
    @cancel="emit('cancel')"
  >
    <label
      ><span>{{ t.string('columns') }}</span>
      <FormNumberInput
        ref="columnInput"
        v-model="columns"
        class="sd-split-cell-popover__number split-cell-popover__number"
        size="compact"
        :i18n="i18n"
        name="columns"
        :max="MAX_DIMENSION"
        min="1"
        step="1"
        required
    /></label>
    <label
      ><span>{{ t.string('rows') }}</span>
      <FormNumberInput
        v-model="rows"
        class="sd-split-cell-popover__number split-cell-popover__number"
        size="compact"
        :i18n="i18n"
        name="rows"
        :max="MAX_DIMENSION"
        min="1"
        step="1"
        required
    /></label>
    <p v-if="validationError" role="alert">{{ validationError }}</p>
    <p v-if="state?.error" role="alert">{{ state.error }}</p>
    <template #actions>
      <FormButton size="compact" :disabled="state?.busy" @click="emit('cancel')">{{
        shared.string('cancel')
      }}</FormButton>
      <FormButton variant="primary" size="compact" type="submit" :disabled="!valid || state?.busy">{{
        t.string('submit')
      }}</FormButton>
    </template>
  </PopoverLayout>
</template>

<style scoped>
label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.sd-split-cell-popover .sd-split-cell-popover__number {
  width: 72px;
}
p {
  margin: 0;
  color: var(--sd-ui-danger, #b42318);
}
</style>
