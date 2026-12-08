<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'icon' | 'pill' | 'text';
    size?: 'default' | 'compact';
    type?: 'button' | 'submit';
  }>(),
  { variant: 'secondary', size: 'default', type: 'button' },
);

const classes = computed(() =>
  props.variant === 'primary' || props.variant === 'secondary'
    ? ['sd-form-button', `sd-form-button--${props.variant}`, `sd-form-button--${props.size}`]
    : [`sd-${props.variant}-button`],
);
</script>

<template>
  <button :type="type" :class="classes">
    <slot />
  </button>
</template>

<style scoped>
.sd-form-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: var(--sd-ui-button-min-width, 72px);
  min-height: var(--sd-ui-button-min-height, 32px);
  padding: var(--sd-ui-button-padding, 7px 12px);
  border: 1px solid transparent;
  border-radius: var(--sd-ui-button-radius, 6px);
  font: inherit;
  font-size: var(--sd-ui-button-font-size, 12px);
  font-weight: var(--sd-ui-button-font-weight, 600);
  cursor: pointer;
}

.sd-form-button--compact {
  min-width: 0;
  min-height: 0;
  padding: var(--sd-ui-button-compact-padding, 6px 16px);
  border-radius: var(--sd-ui-button-compact-radius, 5px);
  font-size: var(--sd-ui-button-compact-font-size, 12.5px);
  font-weight: var(--sd-ui-button-compact-font-weight, 400);
}

.sd-form-button--secondary {
  border-color: var(--sd-ui-button-secondary-border, var(--sd-ui-surface-border, #cfd4dc));
  background: var(--sd-ui-button-secondary-bg, var(--sd-ui-surface-bg, #fff));
  color: var(--sd-ui-button-secondary-text, var(--sd-ui-text, #344054));
}

.sd-form-button--secondary:hover:not(:disabled) {
  background: var(--sd-ui-button-secondary-hover-bg, var(--sd-ui-hover-bg, #f2f4f7));
}

.sd-form-button--primary {
  border-color: var(--sd-ui-button-primary-bg, var(--sd-ui-action, #1355ff));
  background: var(--sd-ui-button-primary-bg, var(--sd-ui-action, #1355ff));
  color: var(--sd-ui-button-primary-text, var(--sd-ui-action-text, #fff));
}

.sd-form-button--primary:hover:not(:disabled) {
  border-color: var(--sd-ui-button-primary-hover-bg, var(--sd-ui-action-hover, #0f44cc));
  background: var(--sd-ui-button-primary-hover-bg, var(--sd-ui-action-hover, #0f44cc));
}

.sd-form-button:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 2px;
}

.sd-form-button:disabled {
  cursor: not-allowed;
  opacity: var(--sd-ui-button-disabled-opacity, 0.55);
}

:where(.sd-icon-button, .sd-pill-button, .sd-text-button) {
  border: 0;
  background: transparent;
  cursor: pointer;
}

:where(.sd-icon-button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

:where(.sd-pill-button) {
  padding: var(--sd-ui-button-pill-padding, 6px 16px);
  border-radius: var(--sd-ui-button-pill-radius, 9999px);
  background: var(--sd-ui-action, #1355ff);
  color: var(--sd-ui-action-text, #fff);
}
</style>
