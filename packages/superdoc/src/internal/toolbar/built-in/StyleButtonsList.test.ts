import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import StyleButtonsList from './StyleButtonsList.vue';

const buttons = [
  { key: 'decimal', icon: '<svg></svg>', ariaLabel: 'Decimal' },
  { key: 'upperRoman', icon: '<svg></svg>', ariaLabel: 'Upper Roman' },
  { key: 'lowerLetter', icon: '<svg></svg>', ariaLabel: 'Lower letter' },
];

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

describe('StyleButtonsList', () => {
  it('is a named horizontal menu of buttons with one tab stop that the arrows, Home and End move', () => {
    wrapper = mount(StyleButtonsList, { props: { buttons, label: 'Numbered list' }, attachTo: document.body });
    const menu = wrapper.get('[role="menu"]');
    const items = wrapper.findAll('[role="menuitem"]');
    const focused = () => items.findIndex((item) => item.element === document.activeElement);

    expect([menu.attributes('aria-label'), menu.attributes('aria-orientation')]).toEqual([
      'Numbered list',
      'horizontal',
    ]);
    expect(items.map((item) => item.element.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON']);
    expect(focused()).toBe(0);

    expect(press('ArrowRight').defaultPrevented).toBe(true);
    expect(focused()).toBe(1);
    expect(items.map((item) => item.attributes('tabindex'))).toEqual(['-1', '0', '-1']);
    press('End');
    expect(focused()).toBe(2);
    press('ArrowLeft');
    expect(focused()).toBe(1);
    press('Home');
    expect(focused()).toBe(0);
    expect(press('Tab').defaultPrevented).toBe(false);
  });

  it('applies the activated style', async () => {
    wrapper = mount(StyleButtonsList, { props: { buttons }, attachTo: document.body });

    await wrapper.findAll('[role="menuitem"]')[2].trigger('click');

    expect(wrapper.emitted('select')).toEqual([['lowerLetter']]);
  });
});
