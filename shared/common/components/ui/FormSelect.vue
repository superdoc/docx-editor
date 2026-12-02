<script setup lang="ts">
import { computed, useAttrs } from 'vue';

defineOptions({ inheritAttrs: false });

const model = defineModel<string | number>();

withDefaults(defineProps<{ size?: 'default' | 'compact' }>(), { size: 'default' });

const attrs = useAttrs();
const wrapperAttrs = computed(() => ({ class: attrs.class, style: attrs.style }));
const selectAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs;
  return rest;
});
</script>

<template>
  <span class="sd-form-select" :class="{ 'sd-form-select--compact': size === 'compact' }" v-bind="wrapperAttrs">
    <select v-model="model" class="sd-form-select__control" v-bind="selectAttrs">
      <slot />
    </select>
    <svg class="sd-form-select__chevron" viewBox="0 0 10 6" width="10" height="6" aria-hidden="true">
      <path d="m1 1 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
    </svg>
  </span>
</template>

<style scoped>
.sd-form-select {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
}

.sd-form-select__control {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: var(--sd-ui-input-height, 36px);
  margin: 0;
  padding: 0 22px 0 var(--sd-ui-input-padding-x, 10px);
  overflow: hidden;
  border: 1px solid var(--sd-ui-input-border, var(--sd-ui-dialog-input-border, #cfd4dc));
  border-radius: var(--sd-ui-input-radius, 6px);
  outline: none;
  background: var(--sd-ui-input-bg, var(--sd-ui-surface-bg, #fff));
  color: var(--sd-ui-input-text, var(--sd-ui-dialog-input-text, #252a33));
  font: inherit;
  font-size: var(--sd-ui-input-font-size, 12px);
  font-weight: var(--sd-ui-input-font-weight, 400);
  text-overflow: ellipsis;
  white-space: nowrap;
  appearance: none;
  cursor: pointer;
  transition:
    border-color 0.12s ease-out,
    box-shadow 0.12s ease-out;
}

.sd-form-select--compact .sd-form-select__control {
  height: var(--sd-ui-input-compact-height, 28px);
  padding-left: var(--sd-ui-input-compact-padding-x, 8px);
}

.sd-form-select__control:hover:not(:disabled) {
  border-color: var(--sd-ui-input-hover-border, var(--sd-ui-dialog-input-hover-border, #98a2b3));
}

.sd-form-select__control:focus-visible {
  border-color: var(--sd-ui-input-focus-border, var(--sd-ui-action, #1355ff));
  box-shadow: 0 0 0 3px
    var(--sd-ui-input-focus-ring, color-mix(in srgb, var(--sd-ui-action, #1355ff) 15%, transparent));
}

.sd-form-select__control:disabled {
  background: var(--sd-ui-input-disabled-bg, var(--sd-ui-dialog-input-disabled-bg, #f5f6f8));
  color: var(--sd-ui-input-disabled-text, var(--sd-ui-dialog-input-disabled-text, #98a2b3));
  cursor: not-allowed;
}

.sd-form-select__chevron {
  width: 10px;
  height: 6px;
  fill: none;
  position: absolute;
  right: 9px;
  color: var(--sd-ui-input-icon-color, var(--sd-ui-text-muted, #667085));
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .sd-form-select__control {
    transition: none;
  }
}
</style>
