<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { PropType } from 'vue';
import { useHighContrastMode } from '../../../composables/use-high-contrast-mode';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import { focusMenuControl, moveMenuFocusFromKey } from './toolbar-roving-focus.js';

const { isHighContrastMode } = useHighContrastMode();
const emit = defineEmits(['select']);

interface StyleButton {
  key: string;
  icon: string;
  ariaLabel: string;
}

const props = defineProps({
  buttons: {
    type: Array as PropType<StyleButton[]>,
    required: true,
  },
  selectedStyle: {
    type: String as PropType<string | null>,
    default: null,
  },
  iconSize: {
    type: Number,
    default: 25,
  },
  label: {
    type: String,
    default: undefined,
  },
});

const menu = ref<HTMLElement | null>(null);

const iconStyle = computed(() => ({
  width: `${props.iconSize}px`,
  height: `${props.iconSize}px`,
}));

const select = (key: string) => {
  emit('select', key);
};

onMounted(() => {
  focusMenuControl(menu.value?.querySelector<HTMLElement>('[role="menuitem"]'));
});
</script>

<template>
  <div
    ref="menu"
    class="style-buttons-list sd-style-buttons-list"
    :class="{ 'high-contrast': isHighContrastMode }"
    role="menu"
    aria-orientation="horizontal"
    :aria-label="props.label"
  >
    <FormButton
      v-for="button in props.buttons"
      :key="button.key"
      variant="icon"
      class="sd-button-icon"
      :class="{ 'sd-selected': props.selectedStyle === button.key }"
      :style="iconStyle"
      role="menuitem"
      tabindex="-1"
      data-sd-focus-stop
      :aria-label="button.ariaLabel"
      @click="select(button.key)"
      @keydown="(event: KeyboardEvent) => moveMenuFocusFromKey(event, 'horizontal')"
    >
      <span aria-hidden="true" v-html="button.icon"></span>
    </FormButton>
  </div>
</template>

<style scoped>
.style-buttons-list {
  display: flex;
  justify-content: space-between;
  width: 100%;
  padding: 8px;
  box-sizing: border-box;

  .sd-button-icon {
    cursor: pointer;
    margin: 0;
    padding: 5px;
    font-size: var(--sd-ui-font-size-600, 16px);
    color: var(--sd-ui-dropdown-text, #47484a);
    border-radius: var(--sd-ui-dropdown-option-radius, 3px);
    display: flex;
    justify-content: center;
    align-items: center;
    box-sizing: border-box;

    &:hover {
      background-color: var(--sd-ui-dropdown-hover-bg, #d8dee5);
      color: var(--sd-ui-dropdown-hover-text, #47484a);
    }

    &:focus-visible {
      outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
      outline-offset: 0;
    }

    > span {
      display: contents;
    }

    :deep(svg) {
      width: 100%;
      height: 100%;
      display: block;
      fill: currentColor;
    }

    &.sd-selected {
      background-color: var(--sd-ui-dropdown-active-bg, #d8dee5);
      color: var(--sd-ui-dropdown-selected-text, #47484a);
    }
  }

  &.high-contrast {
    .sd-button-icon {
      &:hover,
      &.sd-selected {
        background-color: var(--sd-ui-toolbar-high-contrast-active-bg, #000);
        color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);
      }
    }
  }
}
</style>
