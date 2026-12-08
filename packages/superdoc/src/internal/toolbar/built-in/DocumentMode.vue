<script setup lang="ts">
import { ref, onMounted } from 'vue';
import type { PropType } from 'vue';
import { useHighContrastMode } from '../../../composables/use-high-contrast-mode';
import { focusMenuControl, moveMenuFocusFromKey } from './toolbar-roving-focus.js';

interface DocumentModeOption {
  label: string;
  value: string;
  icon: string;
  description: string;
  disabled?: boolean;
}

const emit = defineEmits(['select']);

const menu = ref<HTMLElement | null>(null);
const { isHighContrastMode } = useHighContrastMode();

const props = defineProps({
  options: {
    type: Array as PropType<DocumentModeOption[]>,
  },
  label: {
    type: String,
    default: undefined,
  },
});

const handleClick = (item: DocumentModeOption) => {
  emit('select', item);
};

const handleKeyDown = (event: KeyboardEvent, option: DocumentModeOption) => {
  if (moveMenuFocusFromKey(event)) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  handleClick(option);
};

onMounted(() => {
  focusMenuControl(menu.value?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])'));
});
</script>

<template>
  <div
    ref="menu"
    class="document-mode sd-document-mode"
    :class="{ 'high-contrast': isHighContrastMode }"
    role="menu"
    :aria-label="props.label"
  >
    <div
      class="sd-option-item"
      v-for="option in options"
      @click="handleClick(option)"
      :class="{ 'sd-disabled': option.disabled }"
      data-item="btn-documentMode-option"
      role="menuitem"
      tabindex="-1"
      data-sd-focus-stop
      :aria-disabled="option.disabled ? 'true' : undefined"
      @keydown="(event) => handleKeyDown(event, option)"
    >
      <div class="document-mode-column icon-column">
        <div class="icon-column__icon" v-html="option.icon"></div>
      </div>

      <div class="document-mode-column text-column">
        <div class="document-mode-type">
          {{ option.label }}
        </div>
        <div class="document-mode-description">
          {{ option.description }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.document-mode {
  display: flex;
  flex-direction: column;
  padding: 10px;
  box-sizing: border-box;

  :deep(svg) {
    width: 100%;
    height: 100%;
    display: block;
    fill: currentColor;
  }

  .sd-option-item {
    display: flex;
    flex-direction: row;
    background-color: var(--sd-ui-dropdown-bg, #ffffff);
    padding: 10px;
    border-radius: var(--sd-ui-dropdown-option-radius, 3px);
    cursor: pointer;
    box-sizing: border-box;

    &:hover {
      background-color: var(--sd-ui-dropdown-hover-bg, #d8dee5);
    }
  }

  &.high-contrast {
    .sd-option-item {
      &:hover {
        background-color: var(--sd-ui-toolbar-high-contrast-active-bg, #000);
        color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);

        .icon-column__icon {
          color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);
        }

        .text-column {
          > .document-mode-type,
          > .document-mode-description {
            color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);
          }
        }
      }
    }
  }
}

.sd-disabled {
  opacity: 0.5;
  cursor: not-allowed !important;
  pointer-events: none;
}
.document-mode-column {
  display: flex;
  flex-direction: column;
}

.document-mode-type {
  font-weight: 400;
  font-size: var(--sd-ui-font-size-500, 15px);
  color: var(--sd-ui-text, #47484a);
}

.icon-column {
  margin-right: 5px;
  justify-content: flex-start;
  align-items: center;
  padding: 0 5px;
  color: var(--sd-ui-text, #47484a);
  height: 100%;
  box-sizing: border-box;

  &__icon {
    display: inline-flex;
    justify-content: center;
    align-items: center;
    flex-shrink: 0;
    height: 18px;
    color: var(--sd-ui-text, #47484a);
  }
}

.icon-column__icon :deep(svg) {
  width: auto;
  /* needed for safari */
  max-height: 18px;
}

.document-mode-description {
  font-size: var(--sd-ui-font-size-200, 12px);
  color: var(--sd-ui-text-muted, #666666);
}

.sd-option-item:hover .document-mode-description {
  color: var(--sd-ui-text, #47484a);
}
</style>
