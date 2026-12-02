<script setup lang="ts">
import { ref } from 'vue';
import FormTextInput from './FormTextInput.vue';

const model = defineModel<number | string>({ default: '' });

withDefaults(defineProps<{ unit?: string; size?: 'default' | 'compact' }>(), { unit: '', size: 'default' });

const field = ref<InstanceType<typeof FormTextInput> | null>(null);

function step(direction: 1 | -1): void {
  const input = field.value?.input;
  if (!input || input.disabled || input.readOnly) return;
  if (direction > 0) input.stepUp();
  else input.stepDown();
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

defineExpose({
  focus: (options?: FocusOptions) => field.value?.focus(options),
  select: () => field.value?.select(),
});
</script>

<template>
  <FormTextInput ref="field" v-model="model" type="number" class="sd-form-number" :size="size">
    <template #trailing>
      <span v-if="unit" class="sd-form-number__unit" aria-hidden="true">{{ unit }}</span>
      <span class="sd-form-number__stepper" aria-hidden="true">
        <button type="button" tabindex="-1" @mousedown.prevent @click="step(1)">
          <svg viewBox="0 0 10 6" width="8" height="5">
            <path d="M1 5 5 1l4 4" fill="none" stroke="currentColor" stroke-width="1.4" />
          </svg>
        </button>
        <button type="button" tabindex="-1" @mousedown.prevent @click="step(-1)">
          <svg viewBox="0 0 10 6" width="8" height="5">
            <path d="m1 1 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.4" />
          </svg>
        </button>
      </span>
    </template>
  </FormTextInput>
</template>

<style scoped>
.sd-form-field.sd-form-number {
  padding-right: 2px;
}

.sd-form-number__unit {
  flex: none;
  color: var(--sd-ui-input-unit-color, var(--sd-ui-dialog-text-subtle, #98a2b3));
  font-size: var(--sd-ui-input-unit-font-size, 11px);
  pointer-events: none;
}

.sd-form-number__stepper {
  display: flex;
  flex: none;
  flex-direction: column;
  align-self: stretch;
  justify-content: center;
  gap: 1px;
  padding: var(--sd-ui-input-stepper-padding, 3px 0);
}

.sd-form-number__stepper button {
  display: grid;
  flex: 1;
  place-items: center;
  width: 16px;
  max-height: 14px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--sd-ui-input-icon-color, var(--sd-ui-text-muted, #667085));
  cursor: pointer;
}

.sd-form-number__stepper svg {
  width: 8px;
  height: 5px;
  fill: none;
}

.sd-form-number__stepper button:hover {
  background: var(--sd-ui-input-stepper-hover-bg, var(--sd-ui-hover-bg, #f2f4f7));
}

.sd-form-field:has(input:disabled) .sd-form-number__stepper button {
  cursor: not-allowed;
  opacity: 0.5;
}
</style>
