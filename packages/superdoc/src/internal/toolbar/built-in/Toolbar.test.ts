import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import Toolbar from './Toolbar.vue';
import ButtonGroup from './ButtonGroup.vue';
import { getSuperDocUiOwnerId } from '../../../core/superdoc-ui-owner.js';
import { useToolbarItem, type ToolbarItem, type ToolbarItemType } from './use-toolbar-item.js';
import { globalPropertiesWith } from '../../../test-support/global-properties.js';

type ToolbarStub = {
  superdoc: object;
  config: { toolbarGroups: string[] };
  readonly overflowItems: ToolbarItem[];
  getToolbarItemByGroup: (group: string) => ToolbarItem[];
  getAvailableWidth: () => number;
  onToolbarResize: () => void;
  on: (event: string, listener: () => void) => void;
  off: (event: string) => void;
  activeEditor?: object;
  ui?: { selection: { capture: () => object; restore: () => void } };
  emitCommand?: (command: { item: ToolbarItem; argument?: unknown; option?: unknown }) => void;
  snapshot?: { commands: Record<string, { source: string }> };
};

let wrapper: VueWrapper | null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const makeWatermark = () =>
  useToolbarItem({
    type: 'button',
    name: 'watermark',
    defaultLabel: 'Watermark',
    attributes: { ariaLabel: 'Watermark' },
  });

function mountToolbar({ overflowBelow = 0, item = makeWatermark() } = {}) {
  let width = 1200;
  const listeners = new Map<string, () => void>();
  const overflow = useToolbarItem({
    type: 'overflow',
    name: 'overflow',
    defaultLabel: 'Overflow items',
    attributes: { ariaLabel: 'Overflow items' },
  });
  const toolbar: ToolbarStub = {
    superdoc: {},
    config: { toolbarGroups: ['left', 'center'] },
    get overflowItems() {
      return width < overflowBelow ? [item] : [];
    },
    getToolbarItemByGroup: (group: string) => (group === 'center' ? [width < overflowBelow ? overflow : item] : []),
    getAvailableWidth: () => width,
    onToolbarResize: vi.fn(),
    on: (event: string, listener: () => void) => listeners.set(event, listener),
    off: (event: string) => listeners.delete(event),
  };
  wrapper = mount(Toolbar, {
    attachTo: document.body,
    global: { config: { globalProperties: globalPropertiesWith({ $toolbar: toolbar }) } },
  });
  return {
    toolbar,
    overflow,
    setWidth: (value: number) => {
      width = value;
    },
    emit: (event: string) => listeners.get(event)?.(),
  };
}

describe('Toolbar responsive layout', () => {
  it('provides its editor identity to the teleported overflow menu', async () => {
    const { toolbar, overflow } = mountToolbar({ overflowBelow: 1300 });
    overflow.expand.value = true;
    await nextTick();
    await nextTick();
    const owner = getSuperDocUiOwnerId(toolbar.superdoc);
    expect(wrapper!.get('[role="toolbar"]').attributes('data-superdoc-ui-owner')).toBe(owner);
    expect(document.querySelector('.sd-toolbar-overflow-menu')?.getAttribute('data-superdoc-ui-owner')).toBe(owner);
  });

  it('preserves mounted focus targets when duplicate resize notifications report the same width', async () => {
    vi.useFakeTimers();
    const { toolbar, setWidth, emit } = mountToolbar();
    setWidth(320);
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    await nextTick();
    const opener = wrapper!.get<HTMLElement>('[aria-label="Watermark"]').element;
    opener.focus();

    window.dispatchEvent(new Event('resize'));
    await vi.advanceTimersByTimeAsync(300);
    await nextTick();

    expect(opener.isConnected).toBe(true);
    expect(document.activeElement).toBe(opener);
    expect(toolbar.onToolbarResize).toHaveBeenCalledOnce();

    setWidth(768);
    window.dispatchEvent(new Event('resize'));
    await vi.advanceTimersByTimeAsync(300);
    await nextTick();
    expect(toolbar.onToolbarResize).toHaveBeenCalledTimes(2);
    expect(opener.isConnected).toBe(false);

    const resizedButton = wrapper!.get<HTMLElement>('[aria-label="Watermark"]').element;
    expect(wrapper!.get<HTMLElement>('.superdoc-toolbar-group-side').element.style.minWidth).toBe('auto');
    setWidth(1366);
    emit('toolbar-items-changed');
    await nextTick();
    expect(resizedButton.isConnected).toBe(false);
    expect(wrapper!.get<HTMLElement>('.superdoc-toolbar-group-side').element.style.minWidth).toBe('120px');
  });

  it.each(['resize', 'items'])('keeps the currently focused control after a %s rebuild', async (source) => {
    const { setWidth, emit } = mountToolbar();
    const original = wrapper!.get<HTMLElement>('[aria-label="Watermark"]').element;
    original.focus();
    if (source === 'resize') {
      setWidth(768);
      window.dispatchEvent(new Event('resize'));
    } else {
      emit('toolbar-items-changed');
    }
    await nextTick();
    await nextTick();
    expect(original.isConnected).toBe(false);
    expect(document.activeElement).toBe(wrapper!.get<HTMLElement>('[aria-label="Watermark"]').element);
  });

  it.each(['Bulleted list', 'Bulleted list options'])(
    'keeps focus on the %j part of a split button after a rebuild',
    async (label) => {
      const bulletList = useToolbarItem({
        type: 'dropdown',
        name: 'list',
        command: 'toggleBulletListStyle',
        splitButton: true,
        splitButtonCommand: 'toggleBulletList',
        hasCaret: true,
        attributes: { ariaLabel: 'Bulleted list' },
        options: [{ label: 'Disc', key: 'disc' }],
      });
      const { emit } = mountToolbar({ item: bulletList });
      const original = wrapper!.get<HTMLElement>(`[aria-label="${label}"]`).element;
      original.focus();

      emit('toolbar-items-changed');
      await nextTick();
      await nextTick();

      expect(original.isConnected).toBe(false);
      expect(document.activeElement).toBe(wrapper!.get<HTMLElement>(`[aria-label="${label}"]`).element);
    },
  );

  it('moves focus to its own overflow trigger when the focused control moves into overflow', async () => {
    const { setWidth } = mountToolbar({ overflowBelow: 600 });
    wrapper!.get<HTMLElement>('[aria-label="Watermark"]').element.focus();
    setWidth(320);
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    await nextTick();
    expect(document.activeElement).toBe(wrapper!.get<HTMLElement>('[aria-label="Overflow items"]').element);
  });

  it.each(['before', 'during'])('does not take focus from an external dialog focused %s rebuilding', async (timing) => {
    const { setWidth } = mountToolbar();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const close = document.createElement('button');
    close.textContent = 'Close dialog';
    dialog.append(close);
    document.body.append(dialog);
    wrapper!.get<HTMLElement>('[aria-label="Watermark"]').element.focus();
    if (timing === 'before') close.focus();
    setWidth(768);
    window.dispatchEvent(new Event('resize'));
    if (timing === 'during') close.focus();
    await nextTick();
    await nextTick();
    expect(document.activeElement).toBe(close);
  });

  it('cancels queued resize work when the toolbar unmounts', async () => {
    vi.useFakeTimers();
    const { toolbar, setWidth } = mountToolbar();
    setWidth(768);
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    setWidth(320);
    window.dispatchEvent(new Event('resize'));
    wrapper!.unmount();
    wrapper = null;
    await vi.advanceTimersByTimeAsync(300);
    expect(toolbar.onToolbarResize).toHaveBeenCalledOnce();
  });
});

describe('Toolbar keyboard entry', () => {
  it('passes focus given to the toolbar itself, as by Mod+Alt+Shift+M, to its Tab stop without becoming one', () => {
    mountToolbar();
    const root = wrapper!.get<HTMLElement>('[role="toolbar"]').element;
    const watermark = wrapper!.get<HTMLElement>('[aria-label="Watermark"]').element;

    expect(root.getAttribute('tabindex')).toBe('-1');
    expect(watermark.getAttribute('tabindex')).toBe('0');

    root.focus();

    expect(document.activeElement).toBe(watermark);
  });
});

describe('Toolbar selection restoration', () => {
  it.each<{ name: string; type: ToolbarItemType; custom?: boolean; source?: string; restored: boolean }>([
    { name: 'bold', type: 'button', restored: false },
    { name: 'italic', type: 'button', restored: false },
    { name: 'underline', type: 'button', restored: false },
    { name: 'strike', type: 'button', restored: false },
    { name: 'watermark', type: 'button', restored: true },
    { name: 'bold', type: 'dropdown', restored: true },
    { name: 'bold', type: 'button', custom: true, restored: true },
    { name: 'bold', type: 'button', source: 'custom', restored: true },
  ])(
    '$name $type restores the cached selection: $restored',
    async ({ name, type, custom, source = 'builtin', restored }) => {
      const { toolbar } = mountToolbar();
      const capture = { empty: false };
      toolbar.activeEditor = {};
      toolbar.ui = { selection: { capture: vi.fn(() => capture), restore: vi.fn() } };
      toolbar.emitCommand = vi.fn();
      toolbar.snapshot = { commands: { [name === 'strike' ? 'strikethrough' : name]: { source } } };
      const item = useToolbarItem({ type, name, defaultLabel: name });
      item.isCustomToolbarItem = custom;
      await wrapper!.get('[role="toolbar"]').trigger('mousedown');
      wrapper!.findComponent(ButtonGroup).vm.$emit('command', { item });
      expect(toolbar.ui.selection.restore).toHaveBeenCalledTimes(restored ? 1 : 0);
      expect(toolbar.emitCommand).toHaveBeenCalledWith({ item, argument: undefined, option: undefined });
    },
  );
});
