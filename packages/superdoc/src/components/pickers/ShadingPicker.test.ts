import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import ShadingPicker from '@superdoc/common/components/pickers/ShadingPicker.vue';

let wrapper: VueWrapper | null = null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

const render = async () => {
  wrapper = mount(ShadingPicker, { attachTo: document.body });
  await nextTick();
  return wrapper;
};

describe('ShadingPicker', () => {
  it('submits the chosen swatch as a bare hex and None as null', async () => {
    await render();

    await wrapper!.find('.sd-color-picker__swatch[aria-label="red"]').trigger('click');
    await wrapper!.find('.sd-color-picker__none').trigger('click');

    expect(wrapper!.emitted('submit')).toEqual([[{ color: 'D2003F' }], [{ color: null }]]);
  });

  it('names the swatch group and None, and focuses the first swatch', async () => {
    await render();

    expect(wrapper!.find('.sd-color-picker').attributes('aria-label')).toBe('Cell background colour');
    expect(wrapper!.find('.sd-color-picker__none').text()).toBe('None');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('black');
  });

  it('keeps navigation keys inside the panel and lets Escape reach the menu', async () => {
    await render();
    const reached: string[] = [];
    const listener = (event: KeyboardEvent) => reached.push(event.key);
    document.body.addEventListener('keydown', listener);

    try {
      const first = wrapper!.find('.sd-color-picker__swatch');
      await first.trigger('keydown', { key: 'ArrowRight' });
      expect(document.activeElement?.getAttribute('aria-label')).toBe('dark gray');
      await first.trigger('keydown', { key: 'Escape' });
    } finally {
      document.body.removeEventListener('keydown', listener);
    }

    expect(reached).toEqual(['Escape']);
    expect(wrapper!.emitted('cancel')).toHaveLength(1);
  });
});
