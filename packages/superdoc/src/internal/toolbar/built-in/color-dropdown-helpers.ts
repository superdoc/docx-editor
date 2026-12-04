import { h } from 'vue';
import type { Component } from 'vue';
import IconGrid from './IconGrid.vue';
import { toolbarIcons } from './toolbarIcons.js';
import { refocusEditorSurface } from './toolbar-focus-helpers.js';
import type { BuiltInToolbar, ToolbarItem } from '../built-in-toolbar.js';
import { COLOR_PALETTE } from '@superdoc/common/ui-strings/colors';
import type { SuperDocTranslate } from '../../../core/i18n/create-i18n.js';

type ColorOption = { label: string; icon: string; value: string; style: Record<string, string> };

type ColorDropdownToolbar = Pick<BuiltInToolbar, 'emitCommand' | 'superdoc' | 'activeEditor'>;

type ColorDropdownButton = Pick<
  ToolbarItem,
  'name' | 'type' | 'command' | 'isCustomToolbarItem' | 'iconColor' | 'expand'
>;

const closeDropdown = (dropdown: Pick<ToolbarItem, 'expand'>) => {
  dropdown.expand.value = false;
};

const makeColorOption = (color: string, label: string): ColorOption => {
  return {
    label,
    icon: toolbarIcons.colorOption,
    value: color,
    style: {
      color,
      boxShadow: '0 0 5px 1px rgba(0, 0, 0, 0.1)',
      borderRadius: '50%',
    },
  };
};

const paletteColorOptions = (t: SuperDocTranslate): ColorOption[][] =>
  COLOR_PALETTE.map((row) => row.map((swatch) => makeColorOption(`#${swatch.hex}`, t(`colors.${swatch.nameKey}`))));

export const renderColorOptions = (
  superToolbar: ColorDropdownToolbar,
  button: ColorDropdownButton,
  t: SuperDocTranslate,
  hasNoneIcon = false,
) => {
  const handleSelect = (color: string) => {
    button.iconColor.value = color;
    superToolbar.emitCommand({ item: button, argument: color });
    closeDropdown(button);
    refocusEditorSurface(superToolbar);
  };

  return h('div', {}, [
    h(IconGrid as Component, {
      icons: paletteColorOptions(t),
      activeColor: button.iconColor,
      hasNoneIcon,
      onSelect: handleSelect,
    }),
  ]);
};
