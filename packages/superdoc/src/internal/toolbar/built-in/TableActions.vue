<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import type { PropType } from 'vue';
import { TOOLBAR_DROPDOWN_OPENED_BY_KEYBOARD } from './toolbar-focus-helpers.js';
import Menu from '@superdoc/common/components/menu/Menu.vue';
import type { MenuItem, MenuSection } from '@superdoc/common/components/menu/menu-types.ts';

interface TableActionOption {
  label: string;
  command: string;
  icon: string;
  disabled?: boolean;
  bottomBorder?: boolean;
  props?: { 'data-item'?: string; ariaLabel?: string };
}

const emit = defineEmits(['select']);

const props = defineProps({
  options: {
    type: Array as PropType<TableActionOption[]>,
    default: () => [],
  },
  label: {
    type: String,
    default: undefined,
  },
});

const openedByKeyboard = inject(TOOLBAR_DROPDOWN_OPENED_BY_KEYBOARD, ref(true));

const ITEM_CLASSES = {
  item: 'toolbar-table-actions__item',
  icon: 'toolbar-table-actions__icon',
  label: 'toolbar-table-actions__label',
};

const sections = computed<MenuSection[]>(() => {
  const result: MenuSection[] = [];
  let items: MenuItem[] = [];
  for (const option of props.options) {
    items.push({
      id: option.command,
      label: option.label,
      icon: option.icon,
      disabled: option.disabled,
      class: { 'sd-disabled': option.disabled, 'toolbar-table-actions__item--border': option.bottomBorder },
      attrs: { 'data-item': option.props?.['data-item'] || '', 'aria-label': option.props?.ariaLabel },
    });
    if (option.bottomBorder) {
      result.push({ id: `group-${result.length}`, items });
      items = [];
    }
  }
  if (items.length) result.push({ id: `group-${result.length}`, items });
  return result;
});

const handleSelect = (item: MenuItem) => {
  emit('select', { command: item.id });
};
</script>

<template>
  <Menu
    class="toolbar-table-actions sd-table-actions"
    :sections="sections"
    :label="props.label"
    :surface="false"
    :autofocus="openedByKeyboard"
    :highlight-first="openedByKeyboard"
    :classes="ITEM_CLASSES"
    @select="handleSelect"
  >
    <template #icon="{ item }"
      ><span class="toolbar-table-actions__glyph toolbar-table-actions__icon-wrapper" v-html="item.icon"></span
    ></template>
  </Menu>
</template>

<style scoped>
.toolbar-table-actions {
  --sd-ui-menu-item-spacing: 6px;
  --sd-ui-menu-item-padding: 4px 10px;
  --sd-ui-menu-item-radius: var(--sd-ui-dropdown-option-radius, 3px);
  --sd-ui-menu-item-font-size: var(--sd-ui-font-size-500, 15px);
  --sd-ui-menu-text: var(--sd-ui-text, #47484a);
  --sd-ui-menu-text-disabled: var(--sd-ui-text, #47484a);
  --sd-ui-menu-item-hover-bg: var(--sd-ui-dropdown-hover-bg, #d8dee5);
  --sd-ui-menu-item-hover-text: var(--sd-ui-text, #47484a);
  --sd-ui-menu-disabled-opacity: 0.5;
  --sd-ui-menu-icon-column-width: 25px;
  --sd-ui-menu-icon-gap: 5px;
  --sd-ui-menu-icon-size: 14px;
  --sd-ui-menu-separator: var(--sd-ui-border, #dbdbdb);
  --sd-ui-menu-separator-margin: -4px -10px -3px;
  padding: 10px;
  white-space: nowrap;
}

.toolbar-table-actions :deep(.toolbar-table-actions__item.sd-menu__item--disabled) {
  cursor: not-allowed;
}

.toolbar-table-actions__glyph {
  display: inline-flex;
}
</style>
