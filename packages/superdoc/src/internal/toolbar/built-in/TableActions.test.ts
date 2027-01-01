import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vite-plus/test';
import TableActions from './TableActions.vue';

const OPTIONS = [
  {
    label: 'Merge cells',
    command: 'mergeCells',
    icon: '<svg />',
    bottomBorder: true,
    props: { 'data-item': 'btn-tableActions-option', ariaLabel: 'Merge cells' },
  },
  { label: 'Fix tables', command: 'fixTables', icon: '<svg />', disabled: true, props: { ariaLabel: 'Fix tables' } },
];

function findOption(wrapper: ReturnType<typeof mount>, label: string) {
  return wrapper.findAll('[role="menuitem"]').find((item) => item.text().includes(label))!;
}

describe('TableActions', () => {
  it('renders a disabled option as disabled and ignores clicks on it', async () => {
    const wrapper = mount(TableActions, { props: { options: OPTIONS } });
    const fixTables = findOption(wrapper, 'Fix tables');

    expect(fixTables.classes()).toContain('sd-disabled');
    expect(fixTables.attributes('aria-disabled')).toBe('true');

    await fixTables.trigger('click');
    expect(wrapper.emitted('select')).toBeUndefined();
  });

  it('keeps enabled options clickable', async () => {
    const wrapper = mount(TableActions, { props: { options: OPTIONS } });
    const mergeCells = findOption(wrapper, 'Merge cells');

    expect(mergeCells.classes()).not.toContain('sd-disabled');
    expect(mergeCells.attributes('aria-disabled')).toBeUndefined();

    await mergeCells.trigger('click');
    expect(wrapper.emitted('select')).toEqual([[{ command: 'mergeCells' }]]);
  });

  it('keeps the toolbar option attributes and draws a separator after a bordered option', () => {
    const wrapper = mount(TableActions, { props: { options: OPTIONS } });
    const mergeCells = findOption(wrapper, 'Merge cells');

    expect(mergeCells.attributes('data-item')).toBe('btn-tableActions-option');
    expect(mergeCells.attributes('aria-label')).toBe('Merge cells');
    expect(mergeCells.element.tagName).toBe('BUTTON');
    expect(wrapper.findAll('[role="separator"]')).toHaveLength(1);
    expect(wrapper.get('[role="menu"]').classes()).toContain('toolbar-table-actions');
  });

  it('opens as a named menu that takes focus on the first enabled action and runs actions from the keyboard', async () => {
    const options = [
      {
        label: 'Fix tables',
        command: 'fixTables',
        icon: '<svg />',
        disabled: true,
        props: { ariaLabel: 'Fix tables' },
      },
      ...OPTIONS.slice(0, 1),
      { label: 'Delete row', command: 'deleteRow', icon: '<svg />', props: { ariaLabel: 'Delete row' } },
    ];
    const wrapper = mount(TableActions, { props: { options, label: 'Table actions' }, attachTo: document.body });
    await nextTick();
    const menu = wrapper.get('[role="menu"]');
    const activeItem = () => document.getElementById(menu.attributes('aria-activedescendant') ?? '');

    expect(menu.attributes('aria-label')).toBe('Table actions');
    expect(document.activeElement).toBe(menu.element);
    expect(activeItem()?.getAttribute('aria-label')).toBe('Merge cells');

    await menu.trigger('keydown', { key: 'ArrowDown' });
    expect(activeItem()?.getAttribute('aria-label')).toBe('Delete row');
    await menu.trigger('keydown', { key: 'ArrowDown' });
    expect(activeItem()?.getAttribute('aria-label')).toBe('Merge cells');

    await menu.trigger('keydown', { key: 'End' });
    await menu.trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('select')).toEqual([[{ command: 'deleteRow' }]]);

    wrapper.unmount();
  });

  it('scrolls each action it highlights from the keyboard into view', async () => {
    const options = ['Insert row above', 'Insert row below', 'Delete row'].map((label) => ({
      label,
      command: label,
      icon: '<svg />',
      props: { ariaLabel: label },
    }));
    const revealed: (string | null)[] = [];
    const scrollIntoView = vi.fn(function (this: HTMLElement) {
      revealed.push(this.getAttribute('aria-label'));
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    const wrapper = mount(TableActions, { props: { options, label: 'Table actions' }, attachTo: document.body });
    try {
      await nextTick();
      const menu = wrapper.get('[role="menu"]');

      await menu.trigger('keydown', { key: 'End' });
      await menu.trigger('keydown', { key: 'ArrowUp' });
      await menu.trigger('keydown', { key: 'Home' });
      await menu.trigger('keydown', { key: 'ArrowDown' });

      expect(revealed).toEqual(['Delete row', 'Insert row below', 'Insert row above', 'Insert row below']);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
    } finally {
      wrapper.unmount();
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });
});
