import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { shallowRef, defineComponent, h, nextTick } from 'vue';
import SurfaceHost from './SurfaceHost.vue';
import SurfaceDialog from './SurfaceDialog.vue';
import { SurfaceManager, type ActiveSurface } from '../../core/surface-manager.js';
import type { SurfaceHandle } from '../../core/types/index.js';
import { domRect } from '../../test-support/dom-rect.js';

function createManagerStub() {
  const activeDialog = shallowRef<SurfaceFixture | null>(null);
  const activeFloating = shallowRef<SurfaceFixture | null>(null);
  return {
    activeDialog,
    activeFloating,
    close: vi.fn((id: string) => {
      if (activeDialog.value?.id === id) {
        activeDialog.value.settle({ status: 'closed' });
        activeDialog.value = null;
      }
      if (activeFloating.value?.id === id) {
        activeFloating.value.settle({ status: 'closed' });
        activeFloating.value = null;
      }
    }),
  };
}

const TestContent = defineComponent({
  props: ['surfaceId', 'mode', 'request', 'resolve', 'close'],
  setup(props) {
    return () => h('div', { class: 'test-content' }, `Surface ${props.surfaceId}`);
  },
});

function createSurface(overrides: Partial<ActiveSurface> = {}) {
  let settled = false;
  return {
    id: 'test-1',
    mode: 'dialog',
    request: {
      id: 'test-1',
      mode: 'dialog',
      title: 'Test Title',
      closeOnEscape: true,
      closeOnBackdrop: true,
    },
    component: TestContent,
    props: {},
    resolve: vi.fn(),
    close: vi.fn(),
    settle: vi.fn(() => {
      if (settled) return false;
      settled = true;
      return true;
    }),
    get settled() {
      return settled;
    },
    ...overrides,
  } satisfies ActiveSurface;
}

type SurfaceFixture = ReturnType<typeof createSurface>;
type ManagerStub = ReturnType<typeof createManagerStub>;

function mountHost(managerStub: ManagerStub) {
  return mount(SurfaceHost, {
    global: {
      provide: {
        surfaceManager: managerStub,
      },
      stubs: {
        teleport: true,
      },
    },
  });
}

describe('SurfaceHost', () => {
  let manager: ManagerStub;

  beforeEach(() => {
    manager = createManagerStub();
  });

  it('renders nothing when no surfaces are active', () => {
    const wrapper = mountHost(manager);
    expect(wrapper.find('.sd-surface-host').exists()).toBe(false);
  });

  it('renders a dialog when activeDialog is set', async () => {
    manager.activeDialog.value = createSurface({ mode: 'dialog' });
    const wrapper = mountHost(manager);
    await nextTick();

    expect(wrapper.find('.sd-surface-host').exists()).toBe(true);
    expect(wrapper.find('.sd-surface-dialog-backdrop').exists()).toBe(true);
  });

  it.each([true, false])('prevents backdrop focus loss with closeOnBackdrop=%s', async (closeOnBackdrop) => {
    const surface = createSurface();
    surface.request.closeOnBackdrop = closeOnBackdrop;
    manager.activeDialog.value = surface;
    const wrapper = mountHost(manager);
    await nextTick();

    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    wrapper.find('.sd-surface-dialog-backdrop').element.dispatchEvent(event);
    await nextTick();

    expect(event.defaultPrevented).toBe(true);
    expect(wrapper.find('[role="dialog"]').exists()).toBe(!closeOnBackdrop);
    wrapper.unmount();
  });

  it.each(['body', 'removed opener'] as const)(
    'preserves editor focus on dialog close after opening from %s',
    async (origin) => {
      const previousTabIndex = document.body.getAttribute('tabindex');
      const editor = document.createElement('textarea');
      const opener = document.createElement('button');
      document.body.append(editor, opener);
      document.body.tabIndex = -1;
      (origin === 'body' ? document.body : opener).focus();
      const wrapper = mount(SurfaceDialog, { attachTo: document.body, props: { surface: createSurface() } });
      try {
        await nextTick();
        if (origin === 'removed opener') opener.remove();
        editor.focus();
        wrapper.unmount();
        expect(document.activeElement).toBe(editor);
      } finally {
        editor.remove();
        opener.remove();
        if (previousTabIndex === null) document.body.removeAttribute('tabindex');
        else document.body.setAttribute('tabindex', previousTabIndex);
      }
    },
  );

  it('returns dialog focus to its connected opener', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const wrapper = mount(SurfaceDialog, { attachTo: document.body, props: { surface: createSurface() } });
    try {
      await nextTick();
      expect(document.activeElement).not.toBe(opener);
      wrapper.unmount();
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
    }
  });

  it('renders a floating when activeFloating is set', async () => {
    manager.activeFloating.value = createSurface({
      id: 'float-1',
      mode: 'floating',
      request: {
        id: 'float-1',
        mode: 'floating',
        closeOnEscape: true,
        floating: { placement: 'top-right' },
      },
    });
    const wrapper = mountHost(manager);
    await nextTick();

    expect(wrapper.find('.sd-surface-floating').exists()).toBe(true);
  });

  it('renders both dialog and floating simultaneously', async () => {
    manager.activeDialog.value = createSurface({ mode: 'dialog' });
    manager.activeFloating.value = createSurface({
      id: 'float-1',
      mode: 'floating',
      request: {
        id: 'float-1',
        mode: 'floating',
        closeOnEscape: true,
        floating: { placement: 'top-right' },
      },
    });
    const wrapper = mountHost(manager);
    await nextTick();

    expect(wrapper.find('.sd-surface-dialog-backdrop').exists()).toBe(true);
    expect(wrapper.find('.sd-surface-floating').exists()).toBe(true);
  });

  it('dialog renders with correct ARIA attributes', async () => {
    manager.activeDialog.value = createSurface({ mode: 'dialog' });
    const wrapper = mountHost(manager);
    await nextTick();

    const dialog = wrapper.find('[role="dialog"]');
    expect(dialog.exists()).toBe(true);
    expect(dialog.attributes('aria-modal')).toBe('true');
    expect(dialog.attributes('aria-labelledby')).toBe('sd-surface-title-test-1');
  });

  it('floating renders with role="dialog" (no aria-modal)', async () => {
    manager.activeFloating.value = createSurface({
      id: 'float-1',
      mode: 'floating',
      request: {
        id: 'float-1',
        mode: 'floating',
        title: 'Floating Title',
        closeOnEscape: true,
        floating: { placement: 'top-right' },
      },
    });
    const wrapper = mountHost(manager);
    await nextTick();

    const floating = wrapper.find('.sd-surface-floating[role="dialog"]');
    expect(floating.exists()).toBe(true);
    expect(floating.attributes('aria-modal')).toBeUndefined();
    expect(floating.attributes('aria-labelledby')).toBe('sd-surface-title-float-1');
  });

  it('floating uses aria-label when no title is provided but ariaLabel is set', async () => {
    manager.activeFloating.value = createSurface({
      id: 'float-1',
      mode: 'floating',
      request: {
        id: 'float-1',
        mode: 'floating',
        closeOnEscape: true,
        ariaLabel: 'Floating Label',
        floating: { placement: 'top-right' },
      },
    });
    const wrapper = mountHost(manager);
    await nextTick();

    const floating = wrapper.find('.sd-surface-floating[role="dialog"]');
    expect(floating.exists()).toBe(true);
    expect(floating.attributes('aria-label')).toBe('Floating Label');
    expect(floating.attributes('aria-labelledby')).toBeUndefined();
  });

  it('dialog title renders when provided', async () => {
    manager.activeDialog.value = createSurface();
    const wrapper = mountHost(manager);
    await nextTick();

    const title = wrapper.find('.sd-surface-dialog__title');
    expect(title.exists()).toBe(true);
    expect(title.text()).toBe('Test Title');
  });

  it('dialog title is absent when not provided', async () => {
    manager.activeDialog.value = createSurface({
      request: { id: 'test-1', mode: 'dialog', closeOnEscape: true, closeOnBackdrop: true },
    });
    const wrapper = mountHost(manager);
    await nextTick();

    expect(wrapper.find('.sd-surface-dialog__title').exists()).toBe(false);
  });

  it('dialog uses aria-label when no title is provided but ariaLabel is set', async () => {
    manager.activeDialog.value = createSurface({
      request: {
        id: 'test-1',
        mode: 'dialog',
        closeOnEscape: true,
        closeOnBackdrop: true,
        ariaLabel: 'Password Required',
      },
    });
    const wrapper = mountHost(manager);
    await nextTick();

    const dialog = wrapper.find('[role="dialog"]');
    expect(dialog.exists()).toBe(true);
    expect(dialog.attributes('aria-label')).toBe('Password Required');
    expect(dialog.attributes('aria-labelledby')).toBeUndefined();
  });

  it('dialog uses ariaLabelledBy when set (takes precedence over ariaLabel)', async () => {
    manager.activeDialog.value = createSurface({
      request: {
        id: 'test-1',
        mode: 'dialog',
        closeOnEscape: true,
        closeOnBackdrop: true,
        ariaLabelledBy: 'my-heading-id',
        ariaLabel: 'should-be-ignored',
      },
    });
    const wrapper = mountHost(manager);
    await nextTick();

    const dialog = wrapper.find('[role="dialog"]');
    expect(dialog.attributes('aria-labelledby')).toBe('my-heading-id');
    expect(dialog.attributes('aria-label')).toBeUndefined();
  });

  it('renders custom Vue component content inside dialog', async () => {
    manager.activeDialog.value = createSurface();
    const wrapper = mountHost(manager);
    await nextTick();

    expect(wrapper.find('.test-content').exists()).toBe(true);
    expect(wrapper.find('.test-content').text()).toContain('Surface test-1');
  });

  it('floating uses placement class', async () => {
    manager.activeFloating.value = createSurface({
      id: 'float-1',
      mode: 'floating',
      request: {
        id: 'float-1',
        mode: 'floating',
        closeOnEscape: true,
        floating: { placement: 'top-left' },
      },
    });
    const wrapper = mountHost(manager);
    await nextTick();

    expect(wrapper.find('.sd-surface-floating--top-left').exists()).toBe(true);
  });

  describe('floating dismissal with the real surface manager', () => {
    const realManagers: SurfaceManager[] = [];
    const hosts: VueWrapper[] = [];

    afterEach(() => {
      for (const host of hosts.splice(0)) host.unmount();
      for (const real of realManagers.splice(0)) real.destroy();
    });

    function openWithRealManager({
      floating = {},
      closeOnEscape,
      withDialog = false,
    }: {
      floating?: { closeOnOutsidePointerDown?: boolean };
      closeOnEscape?: boolean;
      withDialog?: boolean;
    } = {}) {
      const real = new SurfaceManager({ getModuleConfig: () => undefined });
      realManagers.push(real);
      const dialog = withDialog
        ? real.open({ id: 'dialog-1', mode: 'dialog', title: 'Dialog', component: TestContent })
        : null;
      const handle = real.open({
        id: 'float-1',
        mode: 'floating',
        component: TestContent,
        closeOnEscape,
        floating: { placement: 'top-right', ...floating },
      });
      const host = mount(SurfaceHost, {
        attachTo: document.body,
        global: { provide: { surfaceManager: real }, stubs: { teleport: true } },
      });
      hosts.push(host);
      const outcome = (target: SurfaceHandle | null = handle) =>
        Promise.race([target?.result, Promise.resolve('open')]);
      const floatingShown = () => host.find('.sd-surface-floating').exists();
      return { host, real, dialog, outcome, floatingShown };
    }

    const press = (key: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    const pointerDown = (target: EventTarget) =>
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

    it('closes the floating on Escape', async () => {
      const surface = openWithRealManager();
      await nextTick();
      expect(surface.floatingShown()).toBe(true);

      press('Escape');
      await nextTick();

      expect(surface.floatingShown()).toBe(false);
      expect(await surface.outcome()).toEqual({ status: 'closed', reason: undefined });
    });

    it.each([
      ['another key', { key: 'Enter' }],
      ['closeOnEscape is false', { key: 'Escape', closeOnEscape: false }],
      ['a dialog is also open', { key: 'Escape', withDialog: true }],
    ])('keeps the floating open on a keydown when %s', async (_case, { key, ...options }) => {
      const surface = openWithRealManager(options);
      await nextTick();

      press(key);
      await nextTick();

      expect(surface.floatingShown()).toBe(true);
      expect(await surface.outcome()).toBe('open');
      if (surface.dialog) expect(await surface.outcome(surface.dialog)).toBe('open');
    });

    it('closes a floating opened after the previous one was closed by its handle', async () => {
      const surface = openWithRealManager();
      await nextTick();
      surface.real.close('float-1');
      await nextTick();
      expect(surface.floatingShown()).toBe(false);

      const next = surface.real.open({ id: 'float-2', mode: 'floating', component: TestContent });
      await nextTick();
      expect(surface.floatingShown()).toBe(true);

      press('Escape');
      await nextTick();

      expect(surface.floatingShown()).toBe(false);
      expect(await surface.outcome(next)).toEqual({ status: 'closed', reason: undefined });
    });

    it('closes the floating on a pointer down outside it when closeOnOutsidePointerDown is true', async () => {
      const surface = openWithRealManager({ floating: { closeOnOutsidePointerDown: true } });
      await nextTick();

      pointerDown(document.body);
      await nextTick();

      expect(surface.floatingShown()).toBe(false);
      expect(await surface.outcome()).toEqual({ status: 'closed', reason: undefined });
    });

    it.each([
      ['closeOnOutsidePointerDown is left at its default', {}, 'outside'],
      ['a dialog is also open', { floating: { closeOnOutsidePointerDown: true }, withDialog: true }, 'outside'],
      ['the pointer goes down inside the floating', { floating: { closeOnOutsidePointerDown: true } }, 'inside'],
    ] as const)('keeps the floating open on a pointer down when %s', async (_case, options, where) => {
      const surface = openWithRealManager(options);
      await nextTick();

      pointerDown(where === 'inside' ? surface.host.get('.test-content').element : document.body);
      await nextTick();

      expect(surface.floatingShown()).toBe(true);
      expect(await surface.outcome()).toBe('open');
    });
  });

  describe('SurfaceExternalMount rendering', () => {
    it('calls render function with correct context for dialog', async () => {
      const renderFn = vi.fn((ctx) => {
        ctx.container.textContent = 'External content';
        return { destroy: vi.fn() };
      });

      manager.activeDialog.value = createSurface({
        component: null,
        render: renderFn,
      });
      const wrapper = mountHost(manager);
      await nextTick();

      expect(renderFn).toHaveBeenCalledTimes(1);
      const ctx = renderFn.mock.calls[0][0];
      expect(ctx.container).toBeInstanceOf(HTMLElement);
      expect(ctx.surfaceId).toBe('test-1');
      expect(ctx.mode).toBe('dialog');
      expect(typeof ctx.resolve).toBe('function');
      expect(typeof ctx.close).toBe('function');
      wrapper.unmount();
    });

    it('destroys an external floating renderer when the surface closes', async () => {
      const destroy = vi.fn();
      const renderFn = vi.fn(() => ({ destroy }));

      manager.activeFloating.value = createSurface({
        id: 'float-1',
        mode: 'floating',
        request: {
          id: 'float-1',
          mode: 'floating',
          closeOnEscape: true,
          floating: { placement: 'top-right' },
        },
        component: null,
        render: renderFn,
      });
      const wrapper = mountHost(manager);
      await nextTick();

      manager.close('float-1');
      await nextTick();

      expect(destroy).toHaveBeenCalledTimes(1);
      wrapper.unmount();
    });
  });

  describe('viewport-aware geometry', () => {
    function mountHostInSuperdoc(managerStub: ManagerStub) {
      const superdocRoot = document.createElement('div');
      superdocRoot.className = 'superdoc';
      const layers = document.createElement('div');
      layers.className = 'superdoc__layers';
      superdocRoot.appendChild(layers);
      document.body.appendChild(superdocRoot);

      const wrapper = mount(SurfaceHost, {
        props: { geometryTarget: layers },
        global: {
          provide: { surfaceManager: managerStub },
          stubs: { teleport: true },
        },
      });
      return { wrapper, superdocRoot, layers };
    }

    afterEach(() => {
      document.querySelectorAll('.superdoc').forEach((el) => el.remove());
    });

    async function flushGeometry() {
      await nextTick();
      await nextTick();
      await nextTick();
    }

    it('applies fixed position style to host element when surface is active', async () => {
      manager.activeDialog.value = createSurface({ mode: 'dialog' });
      const { wrapper } = mountHostInSuperdoc(manager);
      await flushGeometry();

      const host = wrapper.find<HTMLElement>('.sd-surface-host');
      expect(host.exists()).toBe(true);
      expect(host.element.style.position).toBe('fixed');
      wrapper.unmount();
    });

    it('recomputes geometry and locks dialog scroll when geometryTarget arrives after mount', async () => {
      const superdocRoot = document.createElement('div');
      superdocRoot.className = 'superdoc';
      document.body.appendChild(superdocRoot);

      const layers = document.createElement('div');
      layers.className = 'superdoc__layers';
      superdocRoot.appendChild(layers);

      manager.activeDialog.value = createSurface({ mode: 'dialog' });

      const wrapper = mount(SurfaceHost, {
        props: { geometryTarget: null },
        attachTo: superdocRoot,
        global: {
          provide: { surfaceManager: manager },
        },
      });

      await flushGeometry();

      const teleportedHostBefore = document.body.querySelector<HTMLElement>('.sd-surface-host');
      expect(teleportedHostBefore).not.toBeNull();
      expect(teleportedHostBefore?.style.position).toBe('');
      expect(layers.style.overflow).toBe('');

      await wrapper.setProps({ geometryTarget: layers });
      await flushGeometry();

      const teleportedHostAfter = document.body.querySelector<HTMLElement>('.sd-surface-host');
      expect(teleportedHostAfter?.style.position).toBe('fixed');
      expect(layers.style.overflow).toBe('hidden');
      expect(wrapper.findComponent(SurfaceDialog).props('scrollLockTarget')).toBe(layers);

      wrapper.unmount();

      expect(layers.style.overflow).toBe('');
      superdocRoot.remove();
    });

    it('attaches scroll and resize listeners when surface activates', async () => {
      const addSpy = vi.spyOn(window, 'addEventListener');
      manager.activeDialog.value = createSurface({ mode: 'dialog' });
      const { wrapper } = mountHostInSuperdoc(manager);
      await flushGeometry();

      const scrollCall = addSpy.mock.calls.find(([event, , capture]) => event === 'scroll' && capture === true);
      const resizeCall = addSpy.mock.calls.find(([event]) => event === 'resize');

      expect(scrollCall).toBeDefined();
      expect(resizeCall).toBeDefined();

      addSpy.mockRestore();
      wrapper.unmount();
    });

    it('detaches listeners when all surfaces are removed', async () => {
      const removeSpy = vi.spyOn(window, 'removeEventListener');
      manager.activeDialog.value = createSurface({ mode: 'dialog' });
      const { wrapper } = mountHostInSuperdoc(manager);
      await flushGeometry();

      manager.activeDialog.value = null;
      await flushGeometry();

      const scrollCall = removeSpy.mock.calls.find(([event, , capture]) => event === 'scroll' && capture === true);
      const resizeCall = removeSpy.mock.calls.find(([event]) => event === 'resize');

      expect(scrollCall).toBeDefined();
      expect(resizeCall).toBeDefined();

      removeSpy.mockRestore();
      wrapper.unmount();
    });

    it('cleans up listeners on unmount', async () => {
      const removeSpy = vi.spyOn(window, 'removeEventListener');
      manager.activeDialog.value = createSurface({ mode: 'dialog' });
      const { wrapper } = mountHostInSuperdoc(manager);
      await flushGeometry();

      wrapper.unmount();

      const scrollCall = removeSpy.mock.calls.find(([event, , capture]) => event === 'scroll' && capture === true);
      expect(scrollCall).toBeDefined();

      removeSpy.mockRestore();
    });

    it('resolves .superdoc__layers as geometry target over .superdoc', async () => {
      manager.activeDialog.value = createSurface({ mode: 'dialog' });
      const { wrapper, superdocRoot } = mountHostInSuperdoc(manager);
      await flushGeometry();

      const host = wrapper.find<HTMLElement>('.sd-surface-host');
      expect(host.element.style.position).toBe('fixed');
      expect(superdocRoot.querySelector('.superdoc__layers')).not.toBeNull();

      wrapper.unmount();
    });

    it('clips to a scrollable overflow ancestor, not just the browser viewport', async () => {
      const scrollWrapper = document.createElement('div');
      scrollWrapper.style.overflow = 'auto';
      document.body.appendChild(scrollWrapper);

      const superdocRoot = document.createElement('div');
      superdocRoot.className = 'superdoc';
      scrollWrapper.appendChild(superdocRoot);

      const layers = document.createElement('div');
      layers.className = 'superdoc__layers';
      superdocRoot.appendChild(layers);

      const origGetComputedStyle = globalThis.getComputedStyle;
      vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((el) => {
        const real = origGetComputedStyle(el);
        if (el === scrollWrapper) {
          return { ...real, overflowX: 'auto', overflowY: 'auto' };
        }
        return real;
      });

      vi.spyOn(scrollWrapper, 'getBoundingClientRect').mockReturnValue(
        domRect({
          top: 0,
          left: 0,
          right: 800,
          bottom: 300,
        }),
      );
      vi.spyOn(layers, 'getBoundingClientRect').mockReturnValue(
        domRect({
          top: -100,
          left: 0,
          right: 800,
          bottom: 600,
        }),
      );

      const origInnerWidth = window.innerWidth;
      const origInnerHeight = window.innerHeight;
      Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });

      manager.activeDialog.value = createSurface({ mode: 'dialog' });
      const wrapper = mount(SurfaceHost, {
        props: { geometryTarget: layers },
        global: {
          provide: { surfaceManager: manager },
          stubs: { teleport: true },
        },
      });
      await flushGeometry();

      const host = wrapper.find<HTMLElement>('.sd-surface-host');
      expect(host.element.style.position).toBe('fixed');
      expect(host.element.style.top).toBe('0px');
      expect(host.element.style.height).toBe('300px');
      expect(host.element.style.width).toBe('800px');

      Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: origInnerHeight, configurable: true });
      wrapper.unmount();
      scrollWrapper.remove();
    });
  });
});
