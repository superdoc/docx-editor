import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import BookmarkDialog from '@superdoc/common/components/dialogs/BookmarkDialog.vue';
import CommentPopover from '@superdoc/common/components/popovers/CommentPopover.vue';
import ContextMenu from '@superdoc/common/components/menu/ContextMenu.vue';
import ContextMenuLinkPopover from '@superdoc/common/components/popovers/ContextMenuLinkPopover.vue';
import CrossReferenceDialog from '@superdoc/common/components/dialogs/CrossReferenceDialog.vue';
import DocumentLoadingOverlay from '@superdoc/common/components/overlays/DocumentLoadingOverlay.vue';
import HeaderFooterOverlay from '@superdoc/common/components/editor/HeaderFooterOverlay.vue';
import ImageResizeOverlay from '@superdoc/common/components/editor/ImageResizeOverlay.vue';
import TableMoveOverlay from '@superdoc/common/components/editor/TableMoveOverlay.vue';
import TableResizeOverlay from '@superdoc/common/components/editor/TableResizeOverlay.vue';
import FormSegmented from '@superdoc/common/components/ui/FormSegmented.vue';
import LinkPopover from '@superdoc/common/components/popovers/LinkPopover.vue';
import InsertTableGrid from '@superdoc/common/components/pickers/InsertTableGrid.vue';
import Ruler from '@superdoc/common/components/editor/Ruler.vue';
import ShadingPicker from '@superdoc/common/components/pickers/ShadingPicker.vue';
import SplitCellPopover from '@superdoc/common/components/popovers/SplitCellPopover.vue';
import TablePropertiesDialog from '@superdoc/common/components/dialogs/TablePropertiesDialog.vue';
import UntrackedTableChangeDialog from '@superdoc/common/components/dialogs/UntrackedTableChangeDialog.vue';
import ToolbarTableActions from '../internal/toolbar/built-in/TableActions.vue';
import ToolbarLinkPopover from '../internal/toolbar/built-in/ToolbarLinkPopover.vue';
import type { SuperDocUI } from '../public/ui/types.js';
import { DEPRECATED_CLASS_ALIASES as ALIASES } from './deprecated-class-aliases.js';

const PUBLIC_ROOT = resolve(__dirname, '../../../..');

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function sourceKeepsAlias(source: string, oldClass: string): boolean {
  if (oldClass.endsWith('--*')) return source.includes(`${oldClass.slice(0, -1)}\${`);
  return new RegExp(`(?<![\\w-])${escapeRegExp(oldClass)}(?![\\w-])`).test(source);
}

function expectRenderedAliases(root: Element, file: string): number {
  let checked = 0;
  for (const [oldClass, selector] of ALIASES[file]) {
    if (oldClass.endsWith('--*')) continue;
    const matches = [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
    for (const element of matches) {
      expect(element.classList, `${selector} keeps ${oldClass}`).toContain(oldClass);
      checked += 1;
    }
  }
  return checked;
}

const LOADING = {
  visible: true,
  phase: 'preparing',
  message: 'Preparing',
  title: 'Opening',
  progressLabel: 'Progress',
  progressPercent: 50,
  progressValueText: '50%',
  accessibleLabel: 'Opening',
  progressAriaLabel: 'Progress',
} as const;

const mounted: VueWrapper[] = [];
function track<T extends VueWrapper>(wrapper: T): T {
  mounted.push(wrapper);
  return wrapper;
}

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount();
});

describe('deprecated class aliases', () => {
  it.each(Object.keys(ALIASES))('%s keeps every deprecated class', (file) => {
    const source = readFileSync(resolve(PUBLIC_ROOT, file), 'utf8');
    const missing = ALIASES[file]
      .filter(([oldClass]) => !sourceKeepsAlias(source, oldClass))
      .map(([oldClass]) => oldClass);
    expect(missing).toEqual([]);
  });

  it('puts the popover and dialog aliases on the same elements as the new classes', async () => {
    const fixtures: Array<[string, VueWrapper]> = [
      [
        'shared/common/components/popovers/ContextMenuLinkPopover.vue',
        mount(ContextMenuLinkPopover, { props: { editLink: { href: '', text: 'Docs' } } }),
      ],
      [
        'shared/common/components/popovers/ContextMenuLinkPopover.vue',
        mount(ContextMenuLinkPopover, { props: { multiBlockDisabled: true } }),
      ],
      ['shared/common/components/popovers/CommentPopover.vue', mount(CommentPopover)],
      ['shared/common/components/popovers/SplitCellPopover.vue', mount(SplitCellPopover)],
      ['shared/common/components/pickers/ShadingPicker.vue', mount(ShadingPicker)],
      ['shared/common/components/pickers/InsertTableGrid.vue', mount(InsertTableGrid)],
      [
        'shared/common/components/dialogs/BookmarkDialog.vue',
        mount(BookmarkDialog, { props: { state: { loading: false, busy: false, error: 'Failed', blocked: false } } }),
      ],
      [
        'shared/common/components/dialogs/CrossReferenceDialog.vue',
        mount(CrossReferenceDialog, {
          props: { state: { candidates: [], loading: false, busy: false, error: 'Failed' } },
        }),
      ],
      [
        'shared/common/components/dialogs/UntrackedTableChangeDialog.vue',
        mount(UntrackedTableChangeDialog, { props: { action: 'merge' } }),
      ],
      [
        'shared/common/components/overlays/DocumentLoadingOverlay.vue',
        mount(DocumentLoadingOverlay, { props: { state: { ...LOADING, terminal: 'none' } } }),
      ],
      [
        'shared/common/components/overlays/DocumentLoadingOverlay.vue',
        mount(DocumentLoadingOverlay, { props: { state: { ...LOADING, terminal: 'failed' } } }),
      ],
      [
        'shared/common/components/ui/FormSegmented.vue',
        mount(FormSegmented, {
          props: { modelValue: 'cell', ariaLabel: 'Apply to', options: [{ value: 'cell', label: 'Cell' }] },
        }),
      ],
      [
        'shared/common/components/popovers/LinkPopover.vue',
        mount(LinkPopover, {
          props: {
            mode: 'anchor',
            url: '#_Toc1',
            translate: (key: string) => key,
            canApply: true,
            openDisabled: false,
          },
        }),
      ],
    ];
    for (const [file, wrapper] of fixtures) {
      track(wrapper);
      expect(expectRenderedAliases(wrapper.element, file), file).toBeGreaterThan(0);
    }
    const grid = fixtures.find(([file]) => file.endsWith('InsertTableGrid.vue'))![1];
    await grid.get('.sd-insert-table-grid__cell').trigger('mouseenter');
    expectRenderedAliases(grid.element, 'shared/common/components/pickers/InsertTableGrid.vue');
  });
  it('puts the context menu aliases on the same elements as the new classes', async () => {
    const menu = track(
      mount(ContextMenu, {
        attachTo: document.body,
        global: { provide: { surfaceManager: null } },
        props: {
          open: true,
          x: 20,
          y: 30,
          trigger: 'programmatic',
          sections: [
            {
              id: 'clipboard',
              items: [
                { id: 'copy', label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', disabled: false },
                { id: 'paste', label: 'Paste', icon: 'paste', disabled: true },
                { id: 'spelling', label: 'Suggestion', icon: '', disabled: false },
              ],
            },
            {
              id: 'table',
              items: [
                { id: 'edit-table', label: 'Edit table', icon: 'table', panel: 'table-actions', disabled: false },
              ],
            },
          ],
          tableActions: [
            { id: 'a', label: 'Insert row above', icon: 'row', disabled: false, dividerAfter: true },
            { id: 'b', label: 'Merge cells', icon: 'merge', disabled: true },
          ],
        },
      }),
    );
    await menu.vm.$nextTick();
    const file = 'shared/common/components/menu/ContextMenu.vue';
    expect(expectRenderedAliases(menu.element, file)).toBeGreaterThan(8);
    expect(menu.get('[data-sd-context-menu-item="spelling"] .sd-menu__icon').classes()).not.toContain(
      'v2-context-menu__icon',
    );
    await menu.get('[data-sd-context-menu-item="edit-table"]').trigger('click');
    expect(menu.find('.v2-table-actions').exists()).toBe(true);
    expect(expectRenderedAliases(menu.element, file)).toBeGreaterThan(6);
  });
  it('puts the Table Properties aliases on the same elements and keeps the swatch hooks', async () => {
    const dialog = track(mount(TablePropertiesDialog, { attachTo: document.body }));
    const file = 'shared/common/components/dialogs/TablePropertiesDialog.vue';
    expect(dialog.find('#sd-table-properties-title').exists()).toBe(true);
    expect(expectRenderedAliases(dialog.element, file)).toBeGreaterThan(25);
    await dialog.get('[data-sd-table-properties-border-color-trigger]').trigger('click');
    expectRenderedAliases(dialog.element, file);
    expect(dialog.find('[data-sd-table-properties-color-swatch="#111111"]').exists()).toBe(true);
    await dialog.get('[data-sd-table-properties-border-target-trigger]').trigger('click');
    expectRenderedAliases(dialog.element, file);
    await dialog.get('[data-sd-table-properties-scope="cell"]').trigger('click');
    await dialog.get('[data-sd-table-properties-alignment="bottom-right"]').trigger('click');
    expect(dialog.findAll('.sd-table-properties-dialog__alignment-option--active.is-active')).toHaveLength(1);
    expect(dialog.findAll('.h-right.v-bottom.sd-table-properties-dialog__alignment-glyph--h-right')).toHaveLength(1);
    expectRenderedAliases(dialog.element, file);
    await dialog.get('[data-sd-table-properties-scope="table"]').trigger('click');
    expect(dialog.find('.sd-table-properties-dialog__preview-grid--table.is-table').exists()).toBe(true);
    expectRenderedAliases(dialog.element, file);
  });
  it('puts the header and footer aliases on the same elements as the new classes', () => {
    const region = { key: 'p0', kind: 'header' as const, line: { x: 0, y: 40, width: 600 }, label: { x: 0, y: 44 } };
    const box = { x: 10, y: 20, width: 1, height: 17 };
    const props = {
      active: true,
      anchor: region,
      continuations: [{ ...region, key: 'p1' }],
      label: 'Header',
      variant: 'default',
      refId: 'rId1',
      optionsAvailable: true,
      optionsOpen: true,
      optionsPosition: { x: 0, y: 64 },
      section: { titlePage: false, oddEven: false },
      headerFromTop: '0.5',
      footerFromBottom: '0.5',
    };
    const file = 'shared/common/components/editor/HeaderFooterOverlay.vue';
    const caret = track(mount(HeaderFooterOverlay, { props: { ...props, pendingCaret: box, typingPreview: null } }));
    expect(expectRenderedAliases(caret.element, file)).toBeGreaterThan(15);
    const typing = track(
      mount(HeaderFooterOverlay, { props: { ...props, pendingCaret: box, typingPreview: { box, text: 'Acme' } } }),
    );
    expect(typing.find('.v2-hf-pending-caret--inline').exists()).toBe(true);
    expect(typing.find('.v2-hf-typing-preview').exists()).toBe(true);
    expectRenderedAliases(typing.element, file);
  });
  it('puts the image resize aliases on the same elements as the new classes', () => {
    const box = { x: 10, y: 20, width: 100, height: 60 };
    const handles = (['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map((handle) => ({
      handle,
      x: 0,
      y: 0,
      size: 12,
    }));
    const overlay = track(
      mount(ImageResizeOverlay, {
        props: {
          images: [{ key: 'image-1', imageId: '7', box, handles }],
          interactive: true,
          tooltip: { left: 0, top: 0, widthLabel: '1 in', heightLabel: '0.6 in' },
        },
      }),
    );
    expect(overlay.find('.v2-image-resize-handle--se').exists()).toBe(true);
    expect(expectRenderedAliases(overlay.element, 'shared/common/components/editor/ImageResizeOverlay.vue')).toBe(19);
  });
  it('puts the table move aliases on the same elements as the new classes', () => {
    const box = { left: 40, top: 40, width: 400, height: 120 };
    const overlay = track(
      mount(TableMoveOverlay, {
        props: {
          fragments: [{ key: 'fragment-1', nodeId: 'table-1', box, selected: true, handle: { left: 18, top: 18 } }],
          ghost: box,
          dropCue: { left: 40, top: 200, width: 400 },
        },
      }),
    );
    expect(expectRenderedAliases(overlay.element, 'shared/common/components/editor/TableMoveOverlay.vue')).toBe(5);
  });
  it('puts the table resize aliases on the same elements as the new classes', () => {
    const handle = { boundaryIndex: 1, left: 0, top: 0, width: 8, height: 100 };
    const overlay = track(
      mount(TableResizeOverlay, {
        props: {
          tables: [
            {
              key: 'fragment-1',
              blockId: 'block-1',
              handles: [
                { ...handle, axis: 'column' as const, resizable: true, interactive: true },
                { ...handle, axis: 'row' as const, resizable: false, interactive: false },
              ],
            },
          ],
          guideline: { axis: 'column' as const, left: 0, top: 0, width: 1, height: 100 },
        },
      }),
    );
    expect(overlay.find('.v2-table-resize-handle--column').exists()).toBe(true);
    expect(overlay.find('.v2-table-resize-guideline--column').exists()).toBe(true);
    expect(expectRenderedAliases(overlay.element, 'shared/common/components/editor/TableResizeOverlay.vue')).toBe(8);
  });
  it('puts the ruler aliases on the same elements as the new classes', async () => {
    const base = {
      widthPx: 816,
      heightPx: 1056,
      marginTopPx: 96,
      marginRightPx: 96,
      marginBottomPx: 96,
      marginLeftPx: 96,
    };
    const context = (editable: boolean) => ({
      sectionId: 's0',
      sectionIndex: 0,
      pageIndex: 0,
      base,
      zoom: { scale: 1 },
      editable,
      renderEpoch: 1,
    });
    const pageLayout = (editable: boolean) => ({
      setMargins: async () => ({ status: 'rejected' as const, reason: 'invalid-input' }),
      listSections: () => [],
      getActiveRulerContext: () => context(editable),
      subscribeActiveRulerContext: () => () => {},
    });
    const file = 'shared/common/components/editor/Ruler.vue';
    const editable = track(mount(Ruler, { props: { pageLayout: pageLayout(true) } }));
    await editable.vm.$nextTick();
    expect(expectRenderedAliases(editable.element, file)).toBeGreaterThan(20);
    expect(editable.find('.v2-ruler__numbering--edge-start').exists()).toBe(true);
    await editable.get('[data-superdoc-v2-ruler-handle="left"]').trigger('mousedown');
    expect(editable.find('.v2-ruler__drag-indicator').exists()).toBe(true);
    expectRenderedAliases(editable.element, file);
    window.dispatchEvent(new MouseEvent('mouseup'));
    const readOnly = track(mount(Ruler, { props: { pageLayout: pageLayout(false) } }));
    await readOnly.vm.$nextTick();
    expect(readOnly.findAll('.v2-ruler__margin-handle--display-only')).toHaveLength(4);
    expectRenderedAliases(readOnly.element, file);
  });
  it('puts the toolbar Edit table menu aliases only on the matching items', () => {
    const option = (command: string, bottomBorder = false) => ({
      label: command,
      command,
      icon: '<svg></svg>',
      bottomBorder,
    });
    const menu = track(
      mount(ToolbarTableActions, {
        props: {
          options: [
            option('insertRowBefore'),
            option('insertRowAfter', true),
            option('deleteRow'),
            option('deleteTable', true),
          ],
        },
      }),
    );
    const file = 'packages/superdoc/src/internal/toolbar/built-in/TableActions.vue';
    expect(expectRenderedAliases(menu.element, file)).toBe(5);
    const bordered = menu.findAll('.toolbar-table-actions__item--border').map((item) => item.attributes('data-item'));
    expect(bordered).toHaveLength(2);
    expect(menu.findAll('.toolbar-table-actions__item')).toHaveLength(4);
  });
  it('puts the toolbar link aliases on the same elements in add, edit and anchor modes', async () => {
    const file = 'packages/superdoc/src/internal/toolbar/built-in/ToolbarLinkPopover.vue';
    const ui = {
      selection: { getSnapshot: () => ({ quotedText: '' }) },
      document: { getSnapshot: () => ({ mode: 'editing' }) },
    } as unknown as SuperDocUI;
    const link = (href: string) => {
      const element = document.createElement('a');
      element.href = href;
      element.textContent = 'Docs';
      return element;
    };
    const add = track(mount(ToolbarLinkPopover, { props: { ui } }));
    await add.vm.$nextTick();
    expect(expectRenderedAliases(add.element, file)).toBeGreaterThan(8);
    const addFields = add.get('.link-input-wrapper');
    expect(addFields.find('input[name="text"]').exists()).toBe(true);
    expect(addFields.find('input[name="link"]').exists()).toBe(true);
    expect(addFields.find('.remove-btn__icon').exists()).toBe(false);
    expect(add.find('.disable-btn').exists()).toBe(true);
    await add.get('input[name="link"]').setValue('not a url');
    expectRenderedAliases(add.element, file);
    const edit = track(
      mount(ToolbarLinkPopover, {
        props: { ui, href: 'https://example.com/', clickedElement: link('https://example.com/') },
      }),
    );
    await edit.vm.$nextTick();
    expectRenderedAliases(edit.element, file);
    expect(edit.find('.link-input-wrapper .remove-btn .remove-btn__icon svg').exists()).toBe(true);
    expect(edit.find('.sd-submit-btn').exists()).toBe(true);
    const anchor = track(
      mount(ToolbarLinkPopover, { props: { ui, href: '#section', clickedElement: link('#section') } }),
    );
    await anchor.vm.$nextTick();
    expect(expectRenderedAliases(anchor.element, file)).toBeGreaterThan(0);
    expect(anchor.find('.link-input-wrapper').exists()).toBe(false);
    expect(anchor.find('.remove-btn__icon').exists()).toBe(false);
  });
  it('keeps the toolbar link replacement hooks without the deprecated classes', () => {
    const popover = track(
      mount(LinkPopover, {
        props: {
          mode: 'edit',
          translate: (key: string) => key,
          canApply: true,
          openDisabled: false,
          wrapBody: true,
          showRemoveIcon: true,
        },
      }),
    );
    const body = popover.get('.sd-link-popover > .sd-popover-body');
    expect(body.find(':scope > .sd-form-field').exists()).toBe(true);
    expect(body.find('[data-item="btn-link-remove"] .sd-link-popover__remove-icon svg').exists()).toBe(true);
    expect(body.find('.remove-btn__icon').exists()).toBe(false);
    expect(body.classes()).not.toContain('link-input-wrapper');
  });
  it('keeps the cell background swatch hooks', () => {
    const picker = track(mount(ShadingPicker));
    expect(picker.find('[data-sd-cell-bg="none"]').exists()).toBe(true);
    expect(picker.find('[data-sd-cell-bg="111111"]').exists()).toBe(true);
  });
});
