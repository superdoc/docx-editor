import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { nextTick, shallowRef } from 'vue';
import { PORTAL_TARGET_KEY } from '../../../core/theme/theme-scope.js';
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

const makeZoom = () =>
  useToolbarItem({
    type: 'dropdown',
    name: 'zoom',
    attributes: { ariaLabel: 'Zoom' },
    options: [{ key: 1.25, label: '125%' }],
  });

function openZoomWithEnter(trigger: HTMLElement, composed = false) {
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed });
  trigger.dispatchEvent(Object.assign(event, { _vts: Date.now() + 1 }));
}

function mountToolbar(
  { overflowBelow = 0, item = makeWatermark(), transitions = false, width = 1200 } = {},
  portal?: HTMLElement,
) {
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
    global: {
      config: { globalProperties: globalPropertiesWith({ $toolbar: toolbar }) },
      stubs: { transition: !transitions },
      provide: portal ? { [PORTAL_TARGET_KEY]: shallowRef(portal) } : {},
    },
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

  it.each([500, 1600])('retains a teleported overflow control across a resize to %i pixels', async (width) => {
    const { overflow, setWidth } = mountToolbar({ overflowBelow: 1300 });
    overflow.expand.value = true;
    await nextTick();
    await nextTick();
    const original = document.querySelector<HTMLElement>('.sd-toolbar-overflow-menu [aria-label="Watermark"]')!;
    original.focus();
    setWidth(width);
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    await nextTick();
    expect(original.isConnected).toBe(false);
    const label = width < 1300 ? 'Overflow items' : 'Watermark';
    expect(document.activeElement).toBe(wrapper!.get<HTMLElement>(`[aria-label="${label}"]`).element);
  });

  it.each([
    { width: 1200, expected: 'Zoom' },
    { width: 700, expected: 'Overflow items' },
  ])('returns focus from a main toolbar Zoom option to $expected on resize', async ({ width, expected }) => {
    const item = makeZoom();
    const { toolbar, setWidth } = mountToolbar({ width: 1400, overflowBelow: 1000, item });
    const trigger = wrapper!.get<HTMLElement>('[aria-label="Zoom"]');
    trigger.element.focus();
    await trigger.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    const option = document.activeElement!;
    expect(option.textContent).toBe('125%');
    toolbar.onToolbarResize = () => {
      item.expand.value = false;
    };
    setWidth(width);
    window.dispatchEvent(new Event('resize'));
    await flushPromises();
    expect(option.isConnected).toBe(false);
    expect(document.activeElement).toBe(wrapper!.get(`[aria-label="${expected}"]`).element);
  });

  it('ignores a Zoom menu owned by another toolbar during a rebuild', async () => {
    const { setWidth } = mountToolbar({ item: makeZoom() });
    const menu = document.body.appendChild(document.createElement('div'));
    menu.dataset.triggerItemId = makeZoom().id.value;
    const option = menu.appendChild(document.createElement('button'));
    option.focus();
    setWidth(700);
    window.dispatchEvent(new Event('resize'));
    menu.remove();
    await flushPromises();
    expect(document.activeElement).toBe(document.body);
  });

  it.each(['trigger', 'option'])(
    'returns focus to Overflow when a resize removes the Zoom %s from a shadow portal',
    async (part) => {
      const shadow = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
      const portal = shadow.appendChild(document.createElement('div'));
      const item = makeZoom();
      const { toolbar, overflow, setWidth } = mountToolbar({ overflowBelow: 1300, item }, portal);
      overflow.expand.value = true;
      await nextTick();
      const zoom = portal.querySelector<HTMLElement>('[aria-label="Zoom"]')!;
      zoom.focus();
      expect(shadow.activeElement).toBe(zoom);
      if (part === 'option') {
        openZoomWithEnter(zoom, true);
        await flushPromises();
        expect(shadow.activeElement?.textContent).toBe('125%');
      }
      toolbar.onToolbarResize = () => {
        item.expand.value = false;
        overflow.expand.value = false;
      };
      setWidth(500);
      window.dispatchEvent(new Event('resize'));
      await nextTick();
      await nextTick();
      expect(document.activeElement).toBe(wrapper!.get('[aria-label="Overflow items"]').element);
    },
  );

  it.each([
    { width: 500, expected: 'Overflow items' },
    { width: 1600, expected: 'Zoom' },
    { width: 500, expected: 'Editor' },
  ])('keeps focus on $expected when resizing before the Zoom dismissal frame', async ({ width, expected }) => {
    const item = makeZoom();
    const { toolbar, overflow, setWidth } = mountToolbar({ overflowBelow: 1300, item, transitions: true });
    toolbar.emitCommand = vi.fn();
    toolbar.onToolbarResize = () => {
      overflow.expand.value = false;
    };
    overflow.expand.value = true;
    await nextTick();
    const zoom = document.querySelector<HTMLElement>('[aria-label="Zoom"]')!;
    zoom.focus();
    openZoomWithEnter(zoom);
    await flushPromises();
    const option = document.activeElement!;
    expect(option.textContent).toBe('125%');
    option.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await nextTick();
    expect(toolbar.emitCommand).toHaveBeenCalledOnce();
    setWidth(width);
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    await nextTick();
    expect(document.activeElement).toBe(option);
    const editor = document.body.appendChild(document.createElement('textarea'));
    if (expected === 'Editor') editor.focus();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const target = expected === 'Editor' ? editor : wrapper!.get(`[aria-label="${expected}"]`).element;
    expect(document.activeElement).toBe(target);
  });

  it('retains focus when the font size field moves out of Overflow on resize', async () => {
    const item = useToolbarItem({
      type: 'dropdown',
      name: 'fontSize',
      inlineTextInputVisible: true,
      attributes: { ariaLabel: 'Font size' },
      options: [{ key: '12', label: '12' }],
    });
    const { overflow, setWidth } = mountToolbar({ overflowBelow: 1300, item });
    overflow.expand.value = true;
    await nextTick();
    const field = document.querySelector<HTMLInputElement>('.sd-toolbar-overflow-menu input[role="combobox"]')!;
    field.focus();
    expect(document.activeElement).toBe(field);
    setWidth(1600);
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    await nextTick();
    expect(field.isConnected).toBe(false);
    expect(document.activeElement).toBe(wrapper!.get('input[role="combobox"]').element);
  });

  it('does not take focus when another toolbar removes a teleported control during resize', async () => {
    const { overflow, setWidth } = mountToolbar({ overflowBelow: 1300 });
    overflow.expand.value = true;
    await nextTick();
    const menu = document.body.appendChild(document.createElement('div'));
    menu.className = 'sd-toolbar-overflow-menu';
    menu.id = 'foreign-menu';
    const control = menu.appendChild(document.createElement('button'));
    control.dataset.sdFocusStop = '';
    control.dataset.item = 'btn-watermark';
    control.focus();
    setWidth(500);
    window.dispatchEvent(new Event('resize'));
    menu.remove();
    await nextTick();
    await nextTick();
    expect(document.activeElement).toBe(document.body);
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
