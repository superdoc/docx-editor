import { nextTick, toRaw } from 'vue';
import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import ContextMenu from '@superdoc/common/components/menu/ContextMenu.vue';
import type {
  ContextMenuSection,
  ContextMenuTableAction,
} from '@superdoc/common/components/menu/context-menu-types.ts';

const SECTIONS: ContextMenuSection[] = [
  {
    id: 'clipboard',
    items: [
      { id: 'copy', label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', disabled: false },
      { id: 'paste', label: 'Paste', icon: 'paste', disabled: true },
    ],
  },
  {
    id: 'table',
    items: [
      { id: 'edit-table', label: 'Edit table', icon: 'table', panel: 'table-actions', disabled: false },
      { id: 'quote', label: 'Quoted text', disabled: false, documentText: true },
    ],
  },
];

const TABLE_ACTIONS: ContextMenuTableAction[] = [
  { id: 'insert-row', label: 'Insert row above', icon: 'row', disabled: false, dividerAfter: true },
  { id: 'split', label: 'Split cell', icon: 'split', disabled: false, splitsCell: true },
];

const mounted: VueWrapper[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount();
});

async function mountMenu(props: Record<string, unknown> = {}) {
  const wrapper = mount(ContextMenu, {
    attachTo: document.body,
    global: { provide: { surfaceManager: null } },
    props: {
      open: false,
      x: 10,
      y: 20,
      trigger: 'programmatic',
      sections: SECTIONS,
      tableActions: TABLE_ACTIONS,
      ...props,
    },
  });
  mounted.push(wrapper);
  await wrapper.setProps({ open: true });
  await nextTick();
  return wrapper;
}

const keydown = (key: string) =>
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

describe('ContextMenu view', () => {
  it('renders contract sections with shortcut text, disabled state and document language', async () => {
    const menu = await mountMenu({ i18n: { locale: 'fr', lang: 'fr', lookup: () => undefined } });
    expect(menu.attributes('lang')).toBe('fr');
    expect(menu.get('[data-sd-context-menu-section="clipboard"]').exists()).toBe(true);
    expect(menu.get('[data-sd-context-menu-item="copy"]').text()).toContain('Ctrl+C');
    expect(menu.get('[data-sd-context-menu-item="paste"]').attributes('aria-disabled')).toBe('true');
    expect(menu.get('[data-sd-context-menu-item="quote"]').attributes('lang')).toBe('');
  });

  it('emits the chosen contract item and opens panels without emitting select', async () => {
    const menu = await mountMenu();
    await menu.get('[data-sd-context-menu-item="copy"]').trigger('click');
    expect(toRaw(menu.emitted<[object]>('select')?.[0]?.[0])).toBe(SECTIONS[0].items[0]);
    await menu.get('[data-sd-context-menu-item="paste"]').trigger('click');
    expect(menu.emitted('select')).toHaveLength(1);
    await menu.get('[data-sd-context-menu-item="edit-table"]').trigger('click');
    expect(menu.emitted('panel-open')?.[0]).toEqual(['table-actions']);
    expect(menu.emitted('select')).toHaveLength(1);
  });

  it('moves the highlight by keyboard from the document and closes on Escape', async () => {
    const menu = await mountMenu();
    expect(menu.get('[data-sd-context-menu-item="copy"]').classes()).toContain('sd-menu__item--highlighted');
    keydown('ArrowDown');
    await nextTick();
    expect(menu.get('[data-sd-context-menu-item="edit-table"]').classes()).toContain('sd-menu__item--highlighted');
    keydown('Enter');
    await nextTick();
    expect(menu.emitted('panel-open')?.[0]).toEqual(['table-actions']);
    keydown('Escape');
    await nextTick();
    expect(menu.find('[data-sd-context-menu-panel="table-actions"]').exists()).toBe(false);
    keydown('Escape');
    expect(menu.emitted('close')).toHaveLength(1);
  });

  it('hands table actions back by reference', async () => {
    const menu = await mountMenu();
    await menu.get('[data-sd-context-menu-item="edit-table"]').trigger('click');
    await menu.get('[data-sd-context-menu-item="insert-row"]').trigger('click');
    expect(toRaw(menu.emitted<[object]>('table-action')?.[0]?.[0])).toBe(TABLE_ACTIONS[0]);
  });

  it('asks before splitting a cell and emits counts as an intent', async () => {
    const menu = await mountMenu({ requestCellSplit: async () => true });
    await menu.get('[data-sd-context-menu-item="edit-table"]').trigger('click');
    await menu.get('[data-sd-context-menu-item="split"]').trigger('click');
    await nextTick();
    expect(menu.emitted('table-action')).toBeUndefined();
    expect(menu.attributes('data-sd-context-menu-panel-open')).toBe('table-split');
    await menu.get('form').trigger('submit');
    expect(menu.emitted('submit')?.[0]).toEqual([{ kind: 'table.splitCell', rows: 1, columns: 2 }]);
  });

  it('keeps the table actions open when the host refuses a cell split', async () => {
    const menu = await mountMenu({ requestCellSplit: async () => false });
    await menu.get('[data-sd-context-menu-item="edit-table"]').trigger('click');
    await menu.get('[data-sd-context-menu-item="split"]').trigger('click');
    await nextTick();
    expect(menu.attributes('data-sd-context-menu-panel-open')).toBe('table-actions');
    expect(menu.emitted('table-action')).toBeUndefined();
  });

  it('closes instead of opening a dialog panel when no surface manager is provided', async () => {
    const menu = await mountMenu({
      sections: [
        {
          id: 'table',
          items: [{ id: 'props', label: 'Table properties', disabled: false, panel: 'table-properties' }],
        },
      ],
    });
    await menu.get('[data-sd-context-menu-item="props"]').trigger('click');
    await nextTick();
    expect(menu.emitted('panel-open')?.[0]).toEqual(['table-properties']);
    expect(menu.emitted('close')).toHaveLength(1);
  });
});
