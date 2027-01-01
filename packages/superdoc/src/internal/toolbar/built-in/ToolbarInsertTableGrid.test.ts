import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import ToolbarInsertTableGrid from './ToolbarInsertTableGrid.vue';

let wrapper: VueWrapper | null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

const cell = (cols: number, rows: number) => wrapper!.find(`[data-cols="${cols}"][data-rows="${rows}"]`);

describe('ToolbarInsertTableGrid', () => {
  it('highlights every cell up to the hovered row and column', async () => {
    wrapper = mount(ToolbarInsertTableGrid, { attachTo: document.body });

    await cell(3, 2).trigger('mouseover');

    const selected = wrapper
      .findAll('.sd-selected')
      .map((item) => [item.attributes('data-cols'), item.attributes('data-rows')]);
    expect(selected).toEqual([
      ['1', '1'],
      ['2', '1'],
      ['3', '1'],
      ['1', '2'],
      ['2', '2'],
      ['3', '2'],
    ]);
  });

  it('emits select with the clicked size', async () => {
    wrapper = mount(ToolbarInsertTableGrid, { attachTo: document.body });

    await cell(4, 3).trigger('click');

    expect(wrapper.emitted('select')).toEqual([[{ cols: 4, rows: 3 }]]);
  });

  it('offers each size as a named button with one tab stop that arrow keys move', async () => {
    wrapper = mount(ToolbarInsertTableGrid, { attachTo: document.body });
    await nextTick();

    const cells = wrapper.findAll('[data-item]');
    expect(cells).toHaveLength(25);
    expect(cells.every((item) => item.element.tagName === 'BUTTON')).toBe(true);
    expect(cell(3, 2).attributes('aria-label')).toBe('2 x 3');
    expect(document.activeElement).toBe(cell(1, 1).element);
    expect(cells.filter((item) => item.attributes('tabindex') === '0')).toHaveLength(1);

    await cell(1, 1).trigger('keydown', { key: 'ArrowRight' });
    await cell(2, 1).trigger('keydown', { key: 'ArrowDown' });

    expect(document.activeElement).toBe(cell(2, 2).element);
    expect(cell(2, 2).attributes('tabindex')).toBe('0');
    expect(cell(1, 1).attributes('tabindex')).toBe('-1');
    expect(wrapper.get('.toolbar-table-grid-value').text()).toBe('2 x 2');
  });

  it('keeps the tab stop on the focused cell while the pointer previews another size', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    wrapper = mount(ToolbarInsertTableGrid, { attachTo: document.body });
    await nextTick();

    await cell(4, 4).trigger('mouseover');

    expect(wrapper.get('.toolbar-table-grid-value').text()).toBe('4 x 4');
    expect(document.activeElement).toBe(cell(1, 1).element);
    expect(cell(1, 1).attributes('tabindex')).toBe('0');
    expect(cell(4, 4).attributes('tabindex')).toBe('-1');

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    cell(1, 1).element.dispatchEvent(tab);

    expect(tab.defaultPrevented).toBe(true);
    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('leaves Enter and Space to the focused button', async () => {
    wrapper = mount(ToolbarInsertTableGrid, { attachTo: document.body });

    for (const key of ['Enter', ' ']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      cell(1, 1).element.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(wrapper.emitted('select')).toBeUndefined();
  });

  it.each([false, true])(
    'closes on Tab (shift: %s) and returns focus to the control that opened it',
    async (shiftKey) => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      wrapper = mount(ToolbarInsertTableGrid, { attachTo: document.body });
      expect(document.activeElement).toBe(cell(1, 1).element);

      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
      cell(1, 1).element.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(wrapper.emitted('close')).toHaveLength(1);
      expect(wrapper.emitted('select')).toBeUndefined();
      expect(document.activeElement).toBe(opener);
      opener.remove();
    },
  );
});
