import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import ImageResizeOverlay from '@superdoc/common/components/editor/ImageResizeOverlay.vue';
import type { ImageResizeTarget } from '@superdoc/common/components/editor/image-resize-types.ts';

const image: ImageResizeTarget = {
  key: 'image-1',
  imageId: '7',
  box: { x: 10, y: 20, width: 100, height: 60 },
  handles: [
    { handle: 'nw', x: 4, y: 14, size: 12 },
    { handle: 'se', x: 104, y: 74, size: 12 },
  ],
};

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
});

function mountOverlay(props: Record<string, unknown> = {}) {
  const wrapper = mount(ImageResizeOverlay, {
    props: { images: [image], interactive: true, tooltip: null, ...props },
  });
  wrappers.push(wrapper);
  return wrapper;
}

describe('ImageResizeOverlay', () => {
  it('draws the selection border and handles at the given boxes', () => {
    const wrapper = mountOverlay();
    expect(wrapper.get('[data-sd-image-resize-border]').attributes()).toMatchObject({
      'data-sd-image-id': '7',
      style: 'left: 10px; top: 20px; width: 100px; height: 60px;',
    });
    const handles = wrapper.findAll('[data-sd-image-resize-handle]');
    expect(handles.map((handle) => handle.attributes('data-sd-image-resize-handle'))).toEqual(['nw', 'se']);
    expect(handles[1].classes()).toEqual(
      expect.arrayContaining(['sd-image-resize-handle--se', 'sd-image-resize-handle--interactive']),
    );
    expect(handles[1].attributes('style')).toBe('left: 104px; top: 74px; width: 12px; height: 12px;');
  });

  it('keeps handles inert without an image bridge', () => {
    const wrapper = mountOverlay({ interactive: false });
    expect(wrapper.find('.sd-image-resize-handle--interactive').exists()).toBe(false);
  });

  it('omits the border while an image has no visible box', () => {
    const wrapper = mountOverlay({ images: [{ ...image, box: null, handles: [] }] });
    expect(wrapper.find('[data-sd-image-resize-border]').exists()).toBe(false);
    expect(wrapper.find('[data-sd-image-resize-handle]').exists()).toBe(false);
  });

  it('shows the size tooltip with catalog text', () => {
    const wrapper = mountOverlay({ tooltip: { left: 30, top: 40, widthLabel: '1.5"', heightLabel: '1"' } });
    const tooltip = wrapper.get('[data-sd-image-resize-tooltip]');
    expect(tooltip.attributes('style')).toBe('left: 30px; top: 40px;');
    expect(tooltip.findAll('span').map((span) => span.text())).toEqual(['Width: 1.5"', 'Height: 1"']);
  });

  it('reports a handle press with its image and handle', async () => {
    const wrapper = mountOverlay();
    await wrapper.findAll('[data-sd-image-resize-handle]')[1].trigger('pointerdown');
    const [[event, key, handle]] = wrapper.emitted('handle-pointerdown') as [[Event, string, unknown]];
    expect(event.type).toBe('pointerdown');
    expect(key).toBe('image-1');
    expect(handle).toEqual(image.handles[1]);
  });
});
