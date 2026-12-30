<script setup lang="ts" generic="T extends string">
const model = defineModel<T>({ required: true });

defineProps<{
  options: readonly { value: T; label: string; attrs?: Record<string, string> }[];
  ariaLabel: string;
  disabled?: boolean;
}>();
</script>

<template>
  <div class="sd-form-segmented" role="group" :aria-label="ariaLabel">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="sd-form-segmented__option"
      :class="model === option.value ? ['sd-form-segmented__option--active', 'is-active'] : []"
      :disabled="disabled"
      :aria-pressed="model === option.value"
      v-bind="option.attrs"
      @click="model = option.value"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.sd-form-segmented {
  display: grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
  padding: 2px;
  border: 1px solid var(--sd-ui-segmented-border, var(--sd-ui-dialog-segmented-border, #d0d5dd));
  border-radius: var(--sd-ui-segmented-radius, 6px);
  background: var(--sd-ui-segmented-bg, var(--sd-ui-dialog-segmented-bg, #f6f7f9));
}

.sd-form-segmented__option {
  min-width: 54px;
  padding: var(--sd-ui-segmented-option-padding, 5px 10px);
  border: 0;
  border-radius: var(--sd-ui-segmented-option-radius, calc(var(--sd-ui-segmented-radius, 6px) - 2px));
  background: transparent;
  color: var(--sd-ui-segmented-text, var(--sd-ui-dialog-text-muted, #667085));
  font: inherit;
  font-size: var(--sd-ui-segmented-font-size, 11px);
  font-weight: var(--sd-ui-segmented-font-weight, 600);
  letter-spacing: 0.02em;
  cursor: pointer;
}

.sd-form-segmented__option--active {
  background: var(--sd-ui-segmented-active-bg, var(--sd-ui-dialog-bg, #fff));
  box-shadow: var(
    --sd-ui-segmented-active-shadow,
    var(--sd-ui-dialog-segmented-active-shadow, 0 1px 2px rgba(16, 24, 40, 0.12))
  );
  color: var(--sd-ui-segmented-active-text, var(--sd-ui-dialog-selected-text, #174ea6));
}

.sd-form-segmented__option:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 2px;
}

.sd-form-segmented__option:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}
</style>
