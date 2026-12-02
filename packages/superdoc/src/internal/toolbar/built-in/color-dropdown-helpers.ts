import { h } from 'vue';
import type { Component } from 'vue';
import ColorPicker from '@superdoc/common/components/ColorPicker.vue';
import DropIcon from '@superdoc/common/icons/droplet-slash.svg?raw';
import { defaultColorPalette } from '@superdoc/common/helpers/color-palette';
import { refocusEditorSurface } from './toolbar-focus-helpers.js';
import type { BuiltInToolbar, ToolbarItem } from '../built-in-toolbar.js';
import type { SuperDocTranslate } from '../../../core/i18n/create-i18n.js';

type ColorDropdownToolbar = Pick<BuiltInToolbar, 'emitCommand' | 'superdoc' | 'activeEditor'>;

type ColorDropdownButton = Pick<
  ToolbarItem,
  'name' | 'type' | 'command' | 'isCustomToolbarItem' | 'iconColor' | 'expand'
>;

export const colorPickerProps = (t: SuperDocTranslate, hasNoneIcon = false) => ({
  palette: defaultColorPalette((key) => t(`colors.${key}`)),
  itemRole: 'menuitemradio' as const,
  noneLabel: hasNoneIcon ? t('toolbar.colorNone') : undefined,
  noneAriaLabel: hasNoneIcon ? t('toolbar.colorNoneAriaLabel') : undefined,
});

export const renderColorOptions = (
  superToolbar: ColorDropdownToolbar,
  button: ColorDropdownButton,
  t: SuperDocTranslate,
  hasNoneIcon = false,
) => {
  const handleSelect = (value: string | null) => {
    const color = value ?? 'none';
    button.iconColor.value = color;
    superToolbar.emitCommand({ item: button, argument: color });
    button.expand.value = false;
    refocusEditorSurface(superToolbar);
  };

  return h(
    ColorPicker as Component,
    {
      ...colorPickerProps(t, hasNoneIcon),
      selected: button.iconColor.value ?? null,
      autofocus: true,
      onSelect: handleSelect,
    },
    { 'none-icon': () => h('span', { innerHTML: DropIcon }) },
  );
};
