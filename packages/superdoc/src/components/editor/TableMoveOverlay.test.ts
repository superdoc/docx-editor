import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import TableMoveOverlay from '@superdoc/common/components/editor/TableMoveOverlay.vue';
import type { TableMoveFragment } from '@superdoc/common/components/editor/table-move-types.ts';

const fragment: TableMoveFragment = {
  key: 'fragment-1',
  nodeId: 'table-1',
  box: { left: 40, top: 50, width: 400, height: 120 },
  selected: true,
  handle: { left: 18, top: 28 },
};

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
});

function mountOverlay(props: Record<string, unknown> = {}) {
  const wrapper = mount(TableMoveOverlay, { props: { fragments: [fragment], ghost: null, dropCue: null, ...props } });
  wrappers.push(wrapper);
  return wrapper;
}

describe('TableMoveOverlay', () => {
  it('draws the selection outline and the move handle', () => {
    const wrapper = mountOverlay();
    expect(wrapper.get('[data-sd-table-move-selection]').attributes('style')).toBe(
      'left: 40px; top: 50px; width: 400px; height: 120px;',
    );
    const handle = wrapper.get('[data-sd-table-move-handle]');
    expect(handle.attributes()).toMatchObject({
      type: 'button',
      'data-sd-table-node-id': 'table-1',
      'aria-label': 'Move table',
      style: 'left: 18px; top: 28px;',
    });
    expect(handle.find('svg').exists()).toBe(true);
  });

  it('hides the outline and handle when the table is neither selected nor hovered', () => {
    const wrapper = mountOverlay({ fragments: [{ ...fragment, selected: false, handle: null }] });
    expect(wrapper.find('[data-sd-table-move-selection]').exists()).toBe(false);
    expect(wrapper.find('[data-sd-table-move-handle]').exists()).toBe(false);
  });

  it('draws the drag ghost and the drop cue', () => {
    const wrapper = mountOverlay({
      ghost: { left: 100, top: 110, width: 400, height: 120 },
      dropCue: { left: 40, top: 300, width: 400 },
    });
    expect(wrapper.get('[data-sd-table-move-ghost]').attributes('style')).toBe(
      'left: 100px; top: 110px; width: 400px; height: 120px;',
    );
    expect(wrapper.get('[data-sd-table-move-drop-cue]').attributes('style')).toBe(
      'left: 40px; top: 300px; width: 400px;',
    );
  });

  it('reports handle presses and lost pointer capture, and exposes its root', async () => {
    const wrapper = mountOverlay();
    await wrapper.get('[data-sd-table-move-handle]').trigger('pointerdown');
    await wrapper.trigger('lostpointercapture');
    expect((wrapper.emitted('handle-pointerdown') as [[Event, string]])[0][1]).toBe('fragment-1');
    expect(wrapper.emitted('lost-pointer-capture')).toHaveLength(1);
    expect(wrapper.vm.root).toBe(wrapper.element);
  });
});
