import { vi } from 'vite-plus/test';
import type { Component } from 'vue';
import type { SuperDocI18n } from '../core/i18n/create-i18n.js';
import ToolbarLinkPopover from '../internal/toolbar/built-in/ToolbarLinkPopover.vue';
import PageNumberMenu from '../internal/toolbar/built-in/PageNumberMenu.vue';
import ColorPicker from '@superdoc/common/components/pickers/ColorPicker.vue';
import { colorPickerProps } from '../internal/toolbar/built-in/color-dropdown-helpers.js';
import AlignmentButtons from '../internal/toolbar/built-in/AlignmentButtons.vue';
import LinkedStyle from '../internal/toolbar/built-in/LinkedStyle.vue';
import AIWriter from '../internal/toolbar/built-in/AIWriter.vue';

const pageNumberProps = {
  pageNumbersState: { enabled: true, disabled: false },
  applyPageNumbers: vi.fn(async () => true),
  removePageNumbers: vi.fn(async () => true),
  insertAtCursor: vi.fn(async () => true),
  close: vi.fn(),
};

export const LINKED_STYLES = [
  { id: 'Normal', name: 'Normal' },
  { id: 'Heading1', name: 'heading 1' },
  { id: 'ListParagraph', name: 'List Paragraph' },
  { id: 'ContractClause', name: 'Contract clause' },
];

type SurfaceProps = Record<string, unknown> | ((i18n: SuperDocI18n) => Record<string, unknown>);

export interface ToolbarPopupSurface {
  readonly name: string;
  readonly component: Component;
  readonly props?: SurfaceProps;
}

export function propsFor(props: SurfaceProps | undefined, i18n: SuperDocI18n): Record<string, unknown> {
  return typeof props === 'function' ? props(i18n) : (props ?? {});
}

export const TOOLBAR_POPUP_SURFACES: readonly ToolbarPopupSurface[] = [
  { name: 'link-input-add', component: ToolbarLinkPopover },
  { name: 'link-input-edit', component: ToolbarLinkPopover, props: { href: 'https://superdoc.dev' } },
  { name: 'link-input-anchor', component: ToolbarLinkPopover, props: { href: '#_Toc1' } },
  { name: 'page-number-menu', component: PageNumberMenu, props: pageNumberProps },
  { name: 'color-grid', component: ColorPicker, props: (i18n) => colorPickerProps(i18n.t, true) },
  { name: 'alignment', component: AlignmentButtons },
  {
    name: 'linked-style',
    component: LinkedStyle,
    props: (i18n) => ({ styles: LINKED_STYLES, updateLabel: i18n.t('toolbar.updateLinkedStyle') }),
  },
  { name: 'ai-writer', component: AIWriter, props: { handleClose: vi.fn() } },
];
