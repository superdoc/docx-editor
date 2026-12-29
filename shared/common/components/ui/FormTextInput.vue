<script setup lang="ts">
import { computed, ref, useAttrs } from 'vue';

defineOptions({ inheritAttrs: false });

const [model, modifiers] = defineModel<string | number>({ default: '' });

withDefaults(
  defineProps<{
    type?: 'text' | 'search' | 'number' | 'password';
    variant?: 'default' | 'bare';
    size?: 'default' | 'compact';
    invalid?: boolean;
    inputClass?: string;
  }>(),
  { type: 'text', variant: 'default', size: 'default', invalid: false },
);

const attrs = useAttrs();
const fieldAttrs = computed(() => ({ class: attrs.class, style: attrs.style }));
const inputAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs;
  return rest;
});

const input = ref<HTMLInputElement | null>(null);

defineExpose({
  input,
  focus: (options?: FocusOptions) => input.value?.focus(options),
  select: () => input.value?.select(),
});
</script>

<template>
  <input
    v-if="variant === 'bare' && modifiers.trim"
    ref="input"
    v-model.trim="model"
    :type="type"
    class="sd-bare-input"
    :class="inputClass"
    :aria-invalid="invalid ? 'true' : undefined"
    v-bind="$attrs"
  />
  <input
    v-else-if="variant === 'bare'"
    ref="input"
    v-model="model"
    :type="type"
    class="sd-bare-input"
    :class="inputClass"
    :aria-invalid="invalid ? 'true' : undefined"
    v-bind="$attrs"
  />
  <span
    v-else
    class="sd-form-field"
    :class="{ 'sd-form-field--compact': size === 'compact', 'sd-form-field--invalid': invalid }"
    v-bind="fieldAttrs"
  >
    <span v-if="$slots.leading" class="sd-form-field__leading" aria-hidden="true"><slot name="leading" /></span>
    <input
      ref="input"
      v-model="model"
      :type="type"
      class="sd-form-field__input"
      :class="inputClass"
      :aria-invalid="invalid ? 'true' : undefined"
      v-bind="inputAttrs"
    />
    <slot name="trailing" />
  </span>
</template>

<style scoped>
.sd-form-field {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  height: var(--sd-ui-input-height, 36px);
  padding: 0 var(--sd-ui-input-padding-x, 10px);
  border: 1px solid var(--sd-ui-input-border, var(--sd-ui-dialog-input-border, #848c99));
  border-radius: var(--sd-ui-input-radius, 6px);
  background: var(--sd-ui-input-bg, var(--sd-ui-surface-bg, #fff));
  color: var(--sd-ui-input-text, var(--sd-ui-dialog-input-text, #252a33));
  font-size: var(--sd-ui-input-font-size, 12px);
  font-weight: var(--sd-ui-input-font-weight, 400);
  transition:
    border-color 0.12s ease-out,
    box-shadow 0.12s ease-out;
}

.sd-form-field--compact {
  height: var(--sd-ui-input-compact-height, 28px);
  padding: 0 var(--sd-ui-input-compact-padding-x, 8px);
}

.sd-form-field:focus-within {
  border-color: var(--sd-ui-input-focus-border, var(--sd-ui-action, #1355ff));
  box-shadow: 0 0 0 3px var(--sd-ui-input-focus-ring, color-mix(in srgb, var(--sd-ui-action, #1355ff) 15%, transparent));
}

.sd-form-field:has(:where(.sd-form-field__input[readonly])):focus-within {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 1px;
}

@media (forced-colors: active) {
  .sd-form-field:focus-within {
    outline: 2px solid Highlight;
    outline-offset: 1px;
  }
}

.sd-form-field--invalid,
.sd-form-field--invalid:focus-within {
  border-color: var(--sd-ui-input-invalid-border, var(--sd-ui-danger, #b42318));
}

.sd-form-field--invalid:focus-within {
  box-shadow:
    inset 0 0 0 1px var(--sd-ui-input-invalid-border, var(--sd-ui-danger, #b42318)),
    0 0 0 3px var(--sd-ui-input-focus-ring, color-mix(in srgb, var(--sd-ui-action, #1355ff) 15%, transparent));
}

.sd-form-field:has(.sd-form-field__input:disabled),
.sd-form-field:has(.sd-form-field__input[readonly]) {
  background: var(--sd-ui-input-disabled-bg, var(--sd-ui-dialog-input-disabled-bg, #f5f6f8));
}

.sd-form-field:has(.sd-form-field__input:disabled) {
  color: var(--sd-ui-input-disabled-text, var(--sd-ui-dialog-input-disabled-text, #98a2b3));
}

.sd-form-field__leading {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 14px;
  color: var(--sd-ui-input-icon-color, var(--sd-ui-text-muted, #9ca3af));
}

.sd-form-field__input {
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font: inherit;
  user-select: text;
}

.sd-form-field__input:disabled {
  cursor: not-allowed;
}

.sd-form-field__input::placeholder {
  color: var(--sd-ui-input-placeholder, var(--sd-ui-dialog-text-subtle, #667085));
}

.sd-form-field__input[type='number'] {
  appearance: textfield;
}

.sd-form-field__input[type='number']::-webkit-inner-spin-button,
.sd-form-field__input[type='number']::-webkit-outer-spin-button {
  margin: 0;
  appearance: none;
}

.sd-form-field__input[type='search']::-webkit-search-decoration {
  appearance: none;
}

:where(.sd-bare-input) {
  box-sizing: border-box;
  border: 0;
  background: transparent;
}

@media (prefers-reduced-motion: reduce) {
  .sd-form-field {
    transition: none;
  }
}
</style>
