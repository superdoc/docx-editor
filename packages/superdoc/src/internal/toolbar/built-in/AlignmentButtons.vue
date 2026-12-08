<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useHighContrastMode } from '../../../composables/use-high-contrast-mode';
import { useSuperDocI18n } from '../../../composables/use-superdoc-i18n.js';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import { focusMenuControl, moveMenuFocusFromKey } from './toolbar-roving-focus.js';

import { toolbarIcons } from './toolbarIcons.js';

const { isHighContrastMode } = useHighContrastMode();
const { t } = useSuperDocI18n();
const emit = defineEmits(['select']);
const props = defineProps({
  label: {
    type: String,
    default: undefined,
  },
});

const menu = ref<HTMLElement | null>(null);
const alignmentButtons = [
  {
    key: 'left',
    ariaLabel: t('toolbar.alignLeft'),
    icon: toolbarIcons.alignLeft,
  },
  {
    key: 'center',
    ariaLabel: t('toolbar.alignCenter'),
    icon: toolbarIcons.alignCenter,
  },
  {
    key: 'right',
    ariaLabel: t('toolbar.alignRight'),
    icon: toolbarIcons.alignRight,
  },
  {
    key: 'justify',
    ariaLabel: t('toolbar.alignJustify'),
    icon: toolbarIcons.alignJustify,
  },
];
const select = (alignment: string) => {
  emit('select', alignment);
};

onMounted(() => {
  focusMenuControl(menu.value?.querySelector<HTMLElement>('[role="menuitem"]'));
});
</script>

<template>
  <div
    ref="menu"
    class="alignment-buttons sd-alignment-buttons"
    :class="{ 'high-contrast': isHighContrastMode }"
    role="menu"
    aria-orientation="horizontal"
    :aria-label="props.label"
  >
    <FormButton
      v-for="button in alignmentButtons"
      :key="button.key"
      variant="icon"
      class="sd-button-icon"
      data-item="btn-textAlign-option"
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
.alignment-buttons {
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
    width: 25px;
    height: 25px;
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
      height: auto;
      display: block;
      fill: currentColor;
    }
  }

  &.high-contrast {
    .sd-button-icon {
      &:hover {
        background-color: var(--sd-ui-toolbar-high-contrast-active-bg, #000);
        color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);
      }
    }
  }
}
</style>
