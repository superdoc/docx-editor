import { afterEach, describe, expect, it } from 'vite-plus/test';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';
import ColorPicker from '@superdoc/common/components/pickers/ColorPicker.vue';
import ToolbarDropdown from './ToolbarDropdown.vue';
import { renderColorOptions } from './color-dropdown-helpers';
import { checkColorFor, defaultColorPalette, type ColorPickerPalette } from '@superdoc/common/helpers/color-palette';

const swatch = (value: string) => ({ value, label: value });
const palette: ColorPickerPalette = [
  {
    rows: [
      [swatch('#000000'), swatch('#FF0000'), swatch('#00FF00')],
      [swatch('#FFFFFF'), swatch('#0000FF')],
    ],
  },
];

let wrapper: VueWrapper | null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

const render = (props: Record<string, unknown> = {}, slots: Record<string, () => unknown> = {}) => {
  wrapper = mount(ColorPicker, { props: { palette, ...props }, slots, attachTo: document.body });
  return wrapper;
};

const swatches = () => wrapper!.findAll('.sd-color-picker__swatch');
const focused = () => document.activeElement?.getAttribute('aria-label');
const press = async (key: string) => {
  const target = wrapper!.findAll('button').find((button) => button.element === document.activeElement);
  await target!.trigger('keydown', { key });
};

describe('ColorPicker', () => {
  it('renders every swatch with its label and emits its value when clicked', async () => {
    render();

    expect(swatches().map((button) => button.attributes('aria-label'))).toEqual([
      '#000000',
      '#FF0000',
      '#00FF00',
      '#FFFFFF',
      '#0000FF',
    ]);
    await swatches()[1].trigger('click');

    expect(wrapper!.emitted('select')).toEqual([['#FF0000']]);
  });

  it('builds the default palette from the shared color names', () => {
    const [section] = defaultColorPalette((key) => `name:${key}`);

    expect(section.rows).toHaveLength(8);
    expect(section.rows[0][0]).toEqual({ value: '#111111', label: 'name:black' });
  });

  it('shows None only when it has a label, with the default or slotted icon, and emits null', async () => {
    render();
    expect(wrapper!.find('.sd-color-picker__none').exists()).toBe(false);
    wrapper!.unmount();

    render(
      { noneLabel: 'None', noneAriaLabel: 'Clear color selection' },
      { 'none-icon': () => h('svg', { class: 'custom' }) },
    );
    const none = wrapper!.find('.sd-color-picker__none');
    expect(none.text()).toBe('None');
    expect(none.attributes('aria-label')).toBe('Clear color selection');
    expect(none.find('svg.custom').exists()).toBe(true);
    await none.trigger('click');

    expect(wrapper!.emitted('select')).toEqual([[null]]);
  });

  it('marks the selected color case-insensitively with a check that contrasts with it', () => {
    render({ selected: 'ff0000' });

    const [black, red] = swatches();
    expect(black.find('.sd-color-picker__check').exists()).toBe(false);
    expect(red.find('.sd-color-picker__check').exists()).toBe(true);
    expect(red.classes()).toContain('sd-color-picker__swatch--selected');
    expect(red.attributes('aria-pressed')).toBe('true');
    expect(black.attributes('aria-pressed')).toBe('false');
    expect(checkColorFor('#FFFFFF')).toBe('#000');
    expect(checkColorFor('#FAFF09')).toBe('#000');
    expect(checkColorFor('#111111')).toBe('#FFF');
    expect(checkColorFor('#D2003F')).toBe('#FFF');
  });

  it('leaves selection unannounced when no current value is known', () => {
    render();

    expect(swatches()[0].attributes('aria-pressed')).toBeUndefined();
    expect(wrapper!.find('.sd-color-picker__check').exists()).toBe(false);
  });

  it('uses checked menu item radios inside a menu, with None as a plain menu item', () => {
    render({ selected: '#0000FF', itemRole: 'menuitemradio', noneLabel: 'None' });

    expect(wrapper!.find('.sd-color-picker__none').attributes('role')).toBe('menuitem');
    expect(swatches().map((button) => button.attributes('role'))).toEqual(Array(5).fill('menuitemradio'));
    expect(swatches().map((button) => button.attributes('aria-checked'))).toEqual([
      'false',
      'false',
      'false',
      'false',
      'true',
    ]);
  });

  it('labels named sections as groups', () => {
    render({
      palette: [
        { label: 'Theme colors', rows: [[swatch('#000000')]] },
        { label: 'Standard colors', rows: [[swatch('#FF0000')]] },
      ],
    });

    const groups = wrapper!.findAll('.sd-color-picker__section[role="group"]');
    expect(
      groups.map((group) => document.getElementById(group.attributes('aria-labelledby')!)?.textContent?.trim()),
    ).toEqual(['Theme colors', 'Standard colors']);
  });

  it('keeps one tab stop and focuses the selected swatch on open', async () => {
    render({ selected: '#00ff00', autofocus: true, noneLabel: 'None' });
    await nextTick();

    expect(focused()).toBe('#00FF00');
    expect(wrapper!.findAll('button').filter((button) => button.attributes('tabindex') === '0')).toHaveLength(1);
  });

  it('scrolls the focused swatch into view on open and while moving', async () => {
    const scrolled: (string | null)[] = [];
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.getAttribute('aria-label'));
    };
    try {
      render({ selected: '#0000ff', autofocus: true });
      await nextTick();
      await press('ArrowUp');
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }

    expect(scrolled).toEqual(['#0000FF', '#FF0000']);
  });

  it('scrolls the selected swatch into view after the toolbar dropdown limits its height', async () => {
    const heights: string[] = [];
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      heights.push(this.closest<HTMLElement>('.toolbar-dropdown-menu')?.style.maxHeight ?? '');
    };
    try {
      wrapper = mount(ToolbarDropdown, {
        props: {
          show: false,
          options: [
            {
              type: 'render',
              key: 'picker',
              render: () => h(ColorPicker, { palette, selected: '#0000ff', autofocus: true }),
            },
          ],
        },
        attachTo: document.body,
      });
      await wrapper.setProps({ show: true });
      await flushPromises();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }

    expect(focused()).toBe('#0000FF');
    expect(heights.at(-1)).toMatch(/^\d+px$/);
  });

  it('focuses the first swatch on open when nothing is selected', async () => {
    render({ autofocus: true, noneLabel: 'None' });
    await nextTick();

    expect(focused()).toBe('#000000');
  });

  it('moves focus with the arrow, Home and End keys', async () => {
    render({ autofocus: true, noneLabel: 'None', noneAriaLabel: 'Clear' });
    await nextTick();

    await press('ArrowRight');
    expect(focused()).toBe('#FF0000');
    await press('ArrowDown');
    expect(focused()).toBe('#0000FF');
    await press('ArrowRight');
    expect(focused()).toBe('#0000FF');
    await press('Home');
    expect(focused()).toBe('#FFFFFF');
    await press('ArrowLeft');
    expect(focused()).toBe('#00FF00');
    await press('End');
    expect(focused()).toBe('#00FF00');
    await press('ArrowUp');
    expect(focused()).toBe('Clear');
    await press('ArrowDown');
    expect(focused()).toBe('#000000');
    expect(document.activeElement?.getAttribute('tabindex')).toBe('0');
  });

  it('keeps the column when moving into a shorter row', async () => {
    render({ autofocus: true });
    await nextTick();

    await press('End');
    await press('ArrowDown');

    expect(focused()).toBe('#0000FF');
  });

  it('emits cancel on Escape', async () => {
    render({ autofocus: true });
    await nextTick();

    await press('Escape');

    expect(wrapper!.emitted('cancel')).toHaveLength(1);
  });

  it('keeps the pre-refactor color grid classes on the toolbar picker parts', () => {
    const button = {
      name: 'color',
      type: 'dropdown',
      command: 'setColor',
      isCustomToolbarItem: false,
      iconColor: ref('#111111'),
      expand: ref(true),
    };
    const toolbar = { emitCommand: () => {}, superdoc: null, activeEditor: null };
    const Host = defineComponent({
      setup: () => () => renderColorOptions(toolbar as never, button as never, (key: string) => key, true),
    });
    wrapper = mount(Host);
    const legacy = {
      '.sd-color-picker': 'options-grid-wrap',
      '.sd-color-picker__section': 'option-grid-ctn',
      '.sd-color-picker__none': 'none-option',
      '.sd-color-picker__none-icon > span': 'none-icon',
      '.sd-color-picker__row': 'sd-option-row',
      '.sd-color-picker__swatch': 'sd-option',
      '.sd-color-picker__chip': 'sd-option__icon',
      '.sd-color-picker__check': 'sd-option__check',
    };
    for (const [selector, oldClass] of Object.entries(legacy)) {
      const parts = [wrapper.element, ...wrapper.element.querySelectorAll(selector)].filter((element) =>
        element.matches(selector),
      );
      expect(parts.length, selector).toBeGreaterThan(0);
      for (const part of parts) expect(part.classList, selector).toContain(oldClass);
    }
    expect(wrapper.findAll('.sd-option__check')).toHaveLength(1);
  });
});
