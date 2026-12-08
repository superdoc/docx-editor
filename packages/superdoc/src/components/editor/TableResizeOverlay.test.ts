import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import TableResizeOverlay from '@superdoc/common/components/editor/TableResizeOverlay.vue';
import type { TableResizeTable } from '@superdoc/common/components/editor/table-resize-types.ts';

const table: TableResizeTable = {
  key: 'fragment-1',
  blockId: 'block-1',
  handles: [
    { axis: 'column', boundaryIndex: 1, resizable: true, interactive: true, left: 96, top: 40, width: 8, height: 120 },
    { axis: 'row', boundaryIndex: 0, resizable: true, interactive: false, left: 40, top: 76, width: 400, height: 8 },
    {
      axis: 'column',
      boundaryIndex: 2,
      resizable: false,
      interactive: false,
      left: 196,
      top: 40,
      width: 8,
      height: 120,
    },
  ],
};

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
});

function mountOverlay(props: Record<string, unknown> = {}) {
  const wrapper = mount(TableResizeOverlay, { props: { tables: [table], guideline: null, ...props } });
  wrappers.push(wrapper);
  return wrapper;
}

describe('TableResizeOverlay', () => {
  it('draws each handle with its axis, state and position', () => {
    const handles = mountOverlay().findAll('.sd-table-resize-handle');
    expect(handles.map((handle) => handle.attributes('data-sd-resize-axis'))).toEqual(['column', 'row', 'column']);
    expect(handles[0].attributes()).toMatchObject({
      'data-sd-resize-index': '1',
      'data-sd-block-id': 'block-1',
      style: 'left: 96px; top: 40px; width: 8px; height: 120px;',
    });
    expect(handles[0].classes()).toContain('sd-table-resize-handle--interactive');
    expect(handles[1].classes()).not.toContain('sd-table-resize-handle--interactive');
    expect(handles[2].classes()).toContain('sd-table-resize-handle--blocked');
    expect(handles[2].attributes('data-sd-resize-blocked')).toBe('');
    expect(handles[0].attributes('data-sd-resize-blocked')).toBeUndefined();
    expect(handles[0].find('.sd-table-resize-handle__line').exists()).toBe(true);
  });

  it('draws the drag guideline', () => {
    const wrapper = mountOverlay({ guideline: { axis: 'row', left: 40, top: 160, width: 400, height: 1 } });
    const guideline = wrapper.get('.sd-table-resize-guideline');
    expect(guideline.classes()).toContain('sd-table-resize-guideline--row');
    expect(guideline.attributes('style')).toBe('left: 40px; top: 160px; width: 400px; height: 1px;');
  });

  it('reports a handle press with its table and handle index', async () => {
    const wrapper = mountOverlay();
    await wrapper.findAll('.sd-table-resize-handle')[1].trigger('pointerdown');
    const [[event, key, index]] = wrapper.emitted('handle-pointerdown') as [[Event, string, number]];
    expect(event.type).toBe('pointerdown');
    expect(key).toBe('fragment-1');
    expect(index).toBe(1);
  });
});
