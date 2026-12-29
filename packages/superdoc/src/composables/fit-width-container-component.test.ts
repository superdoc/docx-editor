import { globalPropertiesWith } from '../test-support/global-properties.js';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { EventEmitter } from 'eventemitter3';
import { useSuperdocStore } from '../stores/superdoc-store.js';
import { normalizeUiConfig } from '../core/config/normalize-ui-config.js';
import SuperDoc from '../SuperDoc.vue';

vi.mock('@superdoc/v2-browser-shell/vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    V2SuperEditor: defineComponent({ setup: () => () => h('div') }),
    Ruler: defineComponent({ setup: () => () => h('div') }),
  };
});

const LETTER_PAGE_WIDTH_PX = 816;

const observers: Array<{ callback: () => void; observed: Element[]; disconnected: boolean }> = [];

class ResizeObserverStub {
  private readonly record: { callback: () => void; observed: Element[]; disconnected: boolean };
  constructor(callback: () => void) {
    this.record = { callback, observed: [], disconnected: false };
    observers.push(this.record);
  }
  observe(element: Element): void {
    this.record.observed.push(element);
  }
  unobserve(element: Element): void {
    this.record.observed = this.record.observed.filter((observed) => observed !== element);
  }
  disconnect(): void {
    this.record.disconnected = true;
  }
}

const setClientWidth = (element: HTMLElement, width: number) => {
  Object.defineProperty(element, 'clientWidth', { configurable: true, get: () => width });
};

const resize = (element: HTMLElement, width: number) => {
  setClientWidth(element, width);
  for (const record of observers) {
    if (!record.disconnected && record.observed.includes(element)) record.callback();
  }
};

const mounted: VueWrapper[] = [];
const originalResizeObserver = Object.getOwnPropertyDescriptor(window, 'ResizeObserver');
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
  observers.splice(0);
  vi.unstubAllGlobals();
  if (originalResizeObserver) Object.defineProperty(window, 'ResizeObserver', originalResizeObserver);
  else Reflect.deleteProperty(window, 'ResizeObserver');
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

async function mountFitWidth({
  canvasWidth,
  targetWidth,
  canvasStyle = '',
}: {
  canvasWidth: number;
  targetWidth: number;
  canvasStyle?: string;
}) {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  Object.defineProperty(window, 'ResizeObserver', { configurable: true, writable: true, value: ResizeObserverStub });
  const mountWrapperStyle = document.createElement('style');
  mountWrapperStyle.textContent = '#editor-canvas > div { display: contents; }';
  document.head.appendChild(mountWrapperStyle);
  const target = document.createElement('div');
  target.id = 'comments-target';
  const canvas = document.createElement('div');
  canvas.id = 'editor-canvas';
  canvas.setAttribute('style', canvasStyle);
  target.appendChild(canvas);
  document.body.appendChild(target);
  setClientWidth(target, targetWidth);
  setClientWidth(canvas, canvasWidth);

  const pinia = createPinia();
  const store = useSuperdocStore(pinia);
  store.zoomMode = 'fit-width';
  const config = {
    modules: { comments: { responsive: { target: '#comments-target' } } },
    documentMode: 'editing',
    zoom: { mode: 'fit-width', fitWidth: { min: 10, max: 200 } },
  };
  Object.assign(store.modules, config.modules);
  const superdoc = Object.assign(new EventEmitter(), {
    config,
    getCommentsLayout: () => ({ requested: 'sidebar', effective: 'sidebar' }),
    uiConfig: normalizeUiConfig(config),
    activeEditor: { getPageStyles: () => ({ pageSize: { width: LETTER_PAGE_WIDTH_PX / 96 } }) },
    canPerformPermission: vi.fn(() => true),
    user: { name: 'Fixture author' },
    users: [],
    colors: [],
    broadcastSidebarToggle: vi.fn(),
  });
  const wrapper = mount(SuperDoc, {
    attachTo: canvas,
    global: {
      plugins: [pinia],
      config: { globalProperties: globalPropertiesWith({ $superdoc: superdoc }) },
      stubs: {
        SurfaceHost: true,
        FloatingComments: true,
        CommentDialog: true,
        CommentHeader: true,
        CommentInput: true,
        InternalDropdown: true,
        Avatar: true,
      },
    },
  });
  mounted.push(wrapper);
  await flushPromises();
  store.isReady = true;
  await flushPromises();
  return { store, canvas, target };
}

const fitFor = (width: number) => Math.round((width / LETTER_PAGE_WIDTH_PX) * 100);

describe('fit-width zoom measures the editor container', () => {
  it('ignores a comments responsive target wider than the editor container', async () => {
    const { store } = await mountFitWidth({ canvasWidth: 640, targetWidth: 760 });

    expect(store.viewportMetrics?.availableWidth).toBe(640);
    expect(store.activeZoom).toBe(fitFor(640));
  });

  it('ignores a comments responsive target narrower than the editor container', async () => {
    const { store } = await mountFitWidth({ canvasWidth: 640, targetWidth: 400 });

    expect(store.viewportMetrics?.availableWidth).toBe(640);
    expect(store.activeZoom).toBe(fitFor(640));
  });

  it('refits when the editor container resizes and the comments target does not', async () => {
    const { store, canvas } = await mountFitWidth({ canvasWidth: 640, targetWidth: 760 });

    resize(canvas, 500);
    await flushPromises();

    expect(store.viewportMetrics?.availableWidth).toBe(500);
    expect(store.activeZoom).toBe(fitFor(500));
  });

  it('fits the canvas once a panel hidden at mount is shown inside a shell that keeps its size', async () => {
    const { store, canvas } = await mountFitWidth({ canvasWidth: 0, targetWidth: 1300, canvasStyle: 'display: none' });

    canvas.style.display = 'block';
    resize(canvas, 640);
    await flushPromises();

    expect(store.viewportMetrics?.availableWidth).toBe(640);
    expect(store.activeZoom).toBe(fitFor(640));
  });

  it('leaves the canvas padding out of the fitted width', async () => {
    const { store } = await mountFitWidth({ canvasWidth: 704, targetWidth: 760, canvasStyle: 'padding: 0 32px' });

    expect(store.viewportMetrics?.availableWidth).toBe(640);
    expect(store.activeZoom).toBe(fitFor(640));
  });
});
