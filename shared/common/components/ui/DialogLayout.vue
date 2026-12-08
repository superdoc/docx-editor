<script setup lang="ts">
import FormButton from './FormButton.vue';
import Icon from './Icon.vue';
import { useIconOverrides } from '../../icons/registry';

withDefaults(
  defineProps<{
    as?: 'section' | 'form' | 'div';
    title: string;
    titleId?: string;
    subtitle?: string;
    closeLabel?: string;
    closeDisabled?: boolean;
    primaryLabel?: string;
    primaryType?: 'button' | 'submit';
    primaryDisabled?: boolean;
    primaryAttrs?: Record<string, string>;
    secondaryLabel?: string;
    secondaryDisabled?: boolean;
    secondaryAttrs?: Record<string, string>;
    flush?: boolean;
    classes?: {
      header?: string;
      heading?: string;
      title?: string;
      headerActions?: string;
      close?: string;
      body?: string;
      footer?: string;
    };
  }>(),
  { as: 'section', primaryType: 'button', classes: () => ({}) },
);

const emit = defineEmits<{ close: []; primary: []; secondary: [] }>();
const hasCloseIcon = 'close' in useIconOverrides();
</script>

<template>
  <component :is="as" class="sd-dialog-content">
    <header class="sd-dialog-header" :class="classes.header">
      <div class="sd-dialog-heading" :class="classes.heading">
        <h2 :id="titleId" class="sd-dialog-title" :class="classes.title">{{ title }}</h2>
        <p v-if="subtitle" class="sd-dialog-subtitle">{{ subtitle }}</p>
      </div>
      <div
        v-if="$slots['header-actions'] || closeLabel"
        class="sd-dialog-header-actions"
        :class="classes.headerActions"
      >
        <slot name="header-actions" />
        <button
          v-if="closeLabel"
          type="button"
          class="sd-dialog-close"
          :class="classes.close"
          :aria-label="closeLabel"
          :disabled="closeDisabled"
          @click="emit('close')"
        >
          <Icon v-if="hasCloseIcon" id="close" :size="16" />
          <template v-else>×</template>
        </button>
      </div>
    </header>
    <div class="sd-dialog-body" :class="[{ 'sd-dialog-body--flush': flush }, classes.body]">
      <slot />
    </div>
    <footer v-if="secondaryLabel || primaryLabel" class="sd-dialog-footer" :class="classes.footer">
      <FormButton
        v-if="secondaryLabel"
        class="sd-dialog-secondary"
        variant="secondary"
        :disabled="secondaryDisabled"
        v-bind="secondaryAttrs"
        @click="emit('secondary')"
      >
        {{ secondaryLabel }}
      </FormButton>
      <FormButton
        v-if="primaryLabel"
        class="sd-dialog-primary"
        variant="primary"
        :type="primaryType"
        :disabled="primaryDisabled"
        v-bind="primaryAttrs"
        @click="primaryType === 'button' && emit('primary')"
      >
        {{ primaryLabel }}
      </FormButton>
    </footer>
  </component>
</template>
