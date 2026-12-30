<script setup lang="ts">
import { computed, useAttrs } from 'vue';

defineOptions({ inheritAttrs: false });

const model = defineModel<boolean>({ default: false });

const attrs = useAttrs();
const labelAttrs = computed(() => ({ class: attrs.class, style: attrs.style }));
const inputAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs;
  return rest;
});
</script>

<template>
  <label class="sd-form-checkbox" v-bind="labelAttrs">
    <input v-model="model" type="checkbox" class="sd-form-checkbox__input" v-bind="inputAttrs" />
    <span class="sd-form-checkbox__label"><slot /></span>
  </label>
</template>

<style scoped>
.sd-form-checkbox {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--sd-ui-checkbox-label-text, var(--sd-ui-dialog-label-text, #475467));
  font-size: var(--sd-ui-checkbox-font-size, 11px);
  line-height: 1.2;
  cursor: pointer;
}

.sd-form-checkbox__input {
  flex: none;
  width: var(--sd-ui-checkbox-size, 13px);
  height: var(--sd-ui-checkbox-size, 13px);
  margin: 0;
  accent-color: var(--sd-ui-checkbox-accent, var(--sd-ui-dialog-accent, #1570ef));
  cursor: pointer;
}

.sd-form-checkbox__input:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 2px;
}

.sd-form-checkbox__input:disabled,
.sd-form-checkbox:has(.sd-form-checkbox__input:disabled) {
  cursor: not-allowed;
  opacity: 0.6;
}
</style>
