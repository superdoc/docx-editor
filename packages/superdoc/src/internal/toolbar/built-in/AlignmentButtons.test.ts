import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import AlignmentButtons from './AlignmentButtons.vue';

let wrapper: VueWrapper | null = null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

const press = (key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.activeElement?.dispatchEvent(event);
  return event;
};

describe('AlignmentButtons', () => {
  it('is a named horizontal menu of buttons with one tab stop that the arrows, Home and End move', () => {
    wrapper = mount(AlignmentButtons, { props: { label: 'Text align' }, attachTo: document.body });
    const menu = wrapper.get('[role="menu"]');
    const items = wrapper.findAll('[role="menuitem"]');
    const focused = () => items.findIndex((item) => item.element === document.activeElement);

    expect([menu.attributes('aria-label'), menu.attributes('aria-orientation')]).toEqual(['Text align', 'horizontal']);
    expect(items.map((item) => item.element.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON']);
    expect(focused()).toBe(0);

    expect(press('ArrowRight').defaultPrevented).toBe(true);
    expect(focused()).toBe(1);
    expect(items.map((item) => item.attributes('tabindex'))).toEqual(['-1', '0', '-1', '-1']);
    press('End');
    expect(focused()).toBe(3);
    press('ArrowLeft');
    expect(focused()).toBe(2);
    press('Home');
    expect(focused()).toBe(0);
    expect(press('Tab').defaultPrevented).toBe(false);
  });

  it('applies the alignment of the activated button', async () => {
    wrapper = mount(AlignmentButtons, { attachTo: document.body });

    await wrapper.findAll('[role="menuitem"]')[1].trigger('click');

    expect(wrapper.emitted('select')).toEqual([['center']]);
  });
});
