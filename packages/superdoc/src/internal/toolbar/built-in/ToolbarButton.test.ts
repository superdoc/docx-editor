import { mount } from '@vue/test-utils';
import { parse } from 'vue/compiler-sfc';
import { describe, expect, it } from 'vite-plus/test';
import ToolbarButton from './ToolbarButton.vue';
import toolbarButtonSource from './ToolbarButton.vue?raw';
import { useToolbarItem } from './use-toolbar-item.js';

describe('ToolbarButton', () => {
  it('draws no inline min-width when the item has no style, even if the parent passes minWidth', () => {
    const toolbarItem = useToolbarItem({ type: 'button', name: 'bold', icon: '<svg />' });
    const wrapper = mount(ToolbarButton, {
      props: { toolbarItem },
      attrs: { minWidth: '99px' },
    });

    const root = wrapper.find('[data-sd-part="toolbar-item"]').element;
    expect(root instanceof HTMLElement && root.style.minWidth).toBe('');

    wrapper.unmount();
  });

  it("draws the item's own style on the root", () => {
    const toolbarItem = useToolbarItem({
      type: 'button',
      name: 'fontSize',
      defaultLabel: '12',
      style: { width: '71px', minWidth: '71px' },
    });
    const wrapper = mount(ToolbarButton, { props: { toolbarItem } });

    const root = wrapper.find('[data-sd-part="toolbar-item"]').element;
    expect(root instanceof HTMLElement && root.style.width).toBe('71px');
    expect(root instanceof HTMLElement && root.style.minWidth).toBe('71px');

    wrapper.unmount();
  });

  it('clips the inline font label in place on an RTL host (SD-8720)', () => {
    const host = document.createElement('div');
    host.dir = 'rtl';
    const style = document.createElement('style');
    const { descriptor } = parse(toolbarButtonSource);
    style.textContent = descriptor.styles.map(({ content }) => content).join('\n');
    document.head.append(style);
    document.body.append(host);

    const toolbarItem = useToolbarItem({
      type: 'dropdown',
      name: 'fontFamily',
      label: 'Arial',
      hasInlineTextInput: true,
      inlineTextInputVisible: true,
    });
    const wrapper = mount(ToolbarButton, { props: { toolbarItem }, attachTo: host });
    try {
      const label = wrapper.get('.sd-visually-hidden');
      expect(label.text()).toBe('Arial');
      const labelStyle = getComputedStyle(label.element);
      expect(labelStyle.left).toBe('');
      expect(labelStyle.clipPath).toBe('inset(50%)');
    } finally {
      wrapper.unmount();
      host.remove();
      style.remove();
    }
  });

  it('exposes a toggle state through aria-pressed and announces no state text of its own', () => {
    const toolbarItem = useToolbarItem({
      type: 'button',
      name: 'bold',
      icon: '<svg />',
      pressable: true,
      attributes: { ariaLabel: 'Negrito' },
    });
    toolbarItem.activate();
    const wrapper = mount(ToolbarButton, { props: { toolbarItem } });
    const root = wrapper.find('[data-sd-part="toolbar-item"]');
    expect(root.attributes('aria-pressed')).toBe('true');
    expect(wrapper.find('[aria-live]').exists()).toBe(false);
    expect(wrapper.text()).toBe('');
    wrapper.unmount();
  });

  it.each(['fontSize', 'fontFamily'])('names the %s inline input with the item aria-label', (name) => {
    const toolbarItem = useToolbarItem({
      type: 'button',
      name,
      defaultLabel: '12',
      hasInlineTextInput: true,
      inlineTextInputVisible: true,
      attributes: { ariaLabel: 'Tamanho da fonte' },
    });
    const wrapper = mount(ToolbarButton, { props: { toolbarItem } });
    expect(wrapper.get(`#inlineTextInput-${name}`).attributes('aria-label')).toBe('Tamanho da fonte');
    wrapper.unmount();
  });
});
