import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vite-plus/test';
import { defineComponent, h, ref, type Ref } from 'vue';
import { mount } from '@vue/test-utils';
import {
  COMMENTS_SIDEBAR_MIN_WIDTH_PX,
  DEFAULT_COMMENTS_MIN_GUTTER_PX,
  DEFAULT_COMMENTS_SIDEBAR_LANE_PX,
  DEFAULT_DOCUMENT_VISIBLE_MIN_WIDTH_PX,
} from '../helpers/comment-small-screen.js';
import { useCommentSmallScreen } from './use-comment-small-screen.js';
import type { CommentsConfig } from '../core/types/index.js';

type ResizeObserverStub = { observe: Mock<(target: Element) => void>; disconnect: Mock<() => void>; _cb: () => void };

type RectWidthStub = { getBoundingClientRect: () => { width: number } };

type StubbableResizeObserverWindow = { ResizeObserver?: unknown };

const setClientWidth = (el: HTMLElement, value: number) => {
  Object.defineProperty(el, 'clientWidth', {
    configurable: true,
    get: () => value,
  });
};

const setRectWidth = (el: RectWidthStub, value: number) => {
  el.getBoundingClientRect = vi.fn(() => ({ width: value }));
};

describe('useCommentSmallScreen', () => {
  let root: HTMLDivElement;
  let parent: HTMLDivElement;
  let layers: HTMLDivElement;
  let commentsModuleConfig: Ref<CommentsConfig>;

  const mountComposable = () => {
    let api: ReturnType<typeof useCommentSmallScreen> | undefined;
    const Harness = defineComponent({
      setup() {
        api = useCommentSmallScreen({ commentsModuleConfig, superdocRoot: ref(root), layers: ref(layers) });
        return () => h('div');
      },
    });
    const wrapper = mount(Harness);
    return { api: api!, wrapper };
  };

  const createMockResizeObserver = () => {
    const instances: ResizeObserverStub[] = [];
    const Original = window.ResizeObserver;
    const stubbableWindow: StubbableResizeObserverWindow = window;
    stubbableWindow.ResizeObserver = vi.fn(function ResizeObserverStub(cb: () => void) {
      const instance: ResizeObserverStub = {
        observe: vi.fn(),
        disconnect: vi.fn(),
        _cb: cb,
      };
      instances.push(instance);
      return instance;
    });
    return {
      instances,
      restore: () => {
        window.ResizeObserver = Original;
      },
    };
  };

  beforeEach(() => {
    document.body.innerHTML = '';

    parent = document.createElement('div');
    root = document.createElement('div');
    layers = document.createElement('div');

    root.appendChild(layers);
    parent.appendChild(root);
    document.body.appendChild(parent);

    setClientWidth(parent, 1200);
    setClientWidth(root, 1000);
    setClientWidth(layers, 816);

    commentsModuleConfig = ref<CommentsConfig>({ layout: 'auto' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('forces sidebar layout', () => {
    commentsModuleConfig.value = { layout: 'sidebar' };
    const { api: state, wrapper } = mountComposable();

    state.recalculateCompactCommentsMode();

    expect(state.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
  });

  it('keeps the sidebar only while the document beside it keeps 320 CSS pixels', () => {
    expect(COMMENTS_SIDEBAR_MIN_WIDTH_PX).toBe(320 + DEFAULT_COMMENTS_SIDEBAR_LANE_PX + DEFAULT_COMMENTS_MIN_GUTTER_PX);
    commentsModuleConfig.value = { layout: 'sidebar' };
    const { api: state, wrapper } = mountComposable();

    setClientWidth(parent, COMMENTS_SIDEBAR_MIN_WIDTH_PX);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(false);

    setClientWidth(parent, COMMENTS_SIDEBAR_MIN_WIDTH_PX - 1);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);

    setClientWidth(parent, 320);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);

    setClientWidth(parent, 1200);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
  });

  it('keeps the sidebar when the width cannot be measured', () => {
    commentsModuleConfig.value = { layout: 'sidebar' };
    setClientWidth(parent, 0);
    setRectWidth(parent, 0);
    const { api: state, wrapper } = mountComposable();

    expect(state.resolveCompactCommentsMode(undefined, true)).toBe(false);
    wrapper.unmount();
  });

  it('applies the reflow floor under a narrower configured breakpoint', () => {
    commentsModuleConfig.value = { layout: 'auto', responsive: { breakpoint: 500 } };
    const { api: state, wrapper } = mountComposable();

    setClientWidth(parent, 600);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);

    setClientWidth(parent, 700);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
  });

  it('forces inline layout', () => {
    commentsModuleConfig.value = { layout: 'inline' };
    const { api: state, wrapper } = mountComposable();

    state.recalculateCompactCommentsMode();

    expect(state.isCompactCommentsMode.value).toBe(true);
    wrapper.unmount();
  });

  it('uses the configured responsive breakpoint', () => {
    commentsModuleConfig.value = { layout: 'auto', responsive: { breakpoint: 1100 } };
    const { api: state, wrapper } = mountComposable();

    state.recalculateCompactCommentsMode();

    expect(state.isCompactCommentsMode.value).toBe(false);

    setClientWidth(parent, 900);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);
    wrapper.unmount();
  });

  it('uses measured document width formula when no explicit breakpoint', () => {
    commentsModuleConfig.value = { layout: 'auto' };
    const documentEl = document.createElement('div');
    documentEl.className = 'superdoc__document';
    root.appendChild(documentEl);
    setClientWidth(documentEl, 840);

    const { api: state, wrapper } = mountComposable();

    const required = 840 + DEFAULT_COMMENTS_SIDEBAR_LANE_PX + DEFAULT_COMMENTS_MIN_GUTTER_PX;
    setClientWidth(parent, required - 1);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);

    setClientWidth(parent, required + 1);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
  });

  it('falls back to default document width when document/layers width is unavailable', () => {
    commentsModuleConfig.value = { layout: 'auto' };
    setClientWidth(layers, 0);
    setRectWidth(layers, 0);

    const { api: state, wrapper } = mountComposable();

    const required =
      DEFAULT_DOCUMENT_VISIBLE_MIN_WIDTH_PX + DEFAULT_COMMENTS_SIDEBAR_LANE_PX + DEFAULT_COMMENTS_MIN_GUTTER_PX;
    setClientWidth(parent, required - 1);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);

    setClientWidth(parent, required + 1);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
  });

  it('uses the configured responsive target selector', () => {
    const shell = document.createElement('div');
    shell.id = 'measurement-shell';
    document.body.appendChild(shell);
    setClientWidth(shell, 777);

    commentsModuleConfig.value = {
      layout: 'auto',
      responsive: { target: '#measurement-shell', breakpoint: 800 },
    };

    const { api: state, wrapper } = mountComposable();
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);

    setClientWidth(shell, 900);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
  });

  it('uses a responsive target element without a selector lookup', () => {
    const shell = document.createElement('div');
    document.body.appendChild(shell);
    setClientWidth(shell, 888);

    commentsModuleConfig.value = {
      layout: 'auto',
      responsive: { target: shell, breakpoint: 900 },
    };

    const { api: state, wrapper } = mountComposable();
    state.recalculateCompactCommentsMode();

    expect(state.isCompactCommentsMode.value).toBe(true);
    wrapper.unmount();
  });

  it('falls back to the nearest measurable ancestor for an invalid target selector', () => {
    commentsModuleConfig.value = {
      layout: 'auto',
      responsive: { target: '[', breakpoint: 1100 },
    };

    const { api: state, wrapper } = mountComposable();

    expect(() => state.recalculateCompactCommentsMode()).not.toThrow();
    expect(state.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
  });

  it('falls back to rect width when clientWidth is zero', () => {
    const selectorTarget = document.createElement('div');
    selectorTarget.id = 'rect-only';
    document.body.appendChild(selectorTarget);
    setClientWidth(selectorTarget, 0);
    setRectWidth(selectorTarget, 654);

    commentsModuleConfig.value = {
      layout: 'auto',
      responsive: { target: '#rect-only', breakpoint: 700 },
    };

    const { api: state, wrapper } = mountComposable();
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);
    wrapper.unmount();
  });

  it('falls back to layers width when document width is unavailable', () => {
    commentsModuleConfig.value = { layout: 'auto' };
    const documentEl = document.createElement('div');
    documentEl.className = 'superdoc__document';
    root.appendChild(documentEl);
    setClientWidth(documentEl, 0);
    setRectWidth(documentEl, 0);

    setClientWidth(layers, 700);

    const { api: state, wrapper } = mountComposable();
    const required = 700 + DEFAULT_COMMENTS_SIDEBAR_LANE_PX + DEFAULT_COMMENTS_MIN_GUTTER_PX;
    setClientWidth(parent, required - 1);
    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);
    wrapper.unmount();
  });

  it('calls recalculate from ResizeObserver callback', () => {
    const ro = createMockResizeObserver();
    commentsModuleConfig.value = { layout: 'auto', responsive: { breakpoint: 500 } };
    const { api: state, wrapper } = mountComposable();

    state.ensureCompactMeasurementObserver();
    expect(ro.instances.length).toBeGreaterThan(0);
    expect(state.isCompactCommentsMode.value).toBe(false);

    setClientWidth(parent, 432);
    ro.instances[0]._cb();

    expect(state.isCompactCommentsMode.value).toBe(true);
    wrapper.unmount();
    ro.restore();
  });

  it('returns null measurement target when root is missing', () => {
    const detachedConfig = ref<CommentsConfig>({ layout: 'auto' });
    let api: ReturnType<typeof useCommentSmallScreen> | undefined;
    const Harness = defineComponent({
      setup() {
        api = useCommentSmallScreen({
          commentsModuleConfig: detachedConfig,
          superdocRoot: ref(null),
          layers: ref(null),
        });
        return () => h('div');
      },
    });
    const wrapper = mount(Harness);
    api?.recalculateCompactCommentsMode();
    expect(api?.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
  });

  it('does not throw when ResizeObserver is unavailable', () => {
    const originalResizeObserver = window.ResizeObserver;
    const stubbableWindow: StubbableResizeObserverWindow = window;
    delete stubbableWindow.ResizeObserver;

    const { api: state, wrapper } = mountComposable();
    expect(() => state.ensureCompactMeasurementObserver()).not.toThrow();
    wrapper.unmount();

    window.ResizeObserver = originalResizeObserver;
  });

  it('disconnects ResizeObserver on unmount', () => {
    const disconnect = vi.fn();
    const observe = vi.fn();
    const originalResizeObserver = window.ResizeObserver;
    const stubbableWindow: StubbableResizeObserverWindow = window;
    stubbableWindow.ResizeObserver = vi.fn(function ResizeObserverStub() {
      return { observe, disconnect };
    });

    const { api, wrapper } = mountComposable();
    api.ensureCompactMeasurementObserver();

    expect(observe).toHaveBeenCalled();
    wrapper.unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);

    window.ResizeObserver = originalResizeObserver;
  });

  it('re-evaluates when the layers element resizes on its own, with the container untouched', () => {
    commentsModuleConfig.value = { layout: 'auto' };
    setClientWidth(parent, 1890);
    setClientWidth(layers, 1890);

    const ro = createMockResizeObserver();
    const { api: state, wrapper } = mountComposable();

    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);

    const documentWidthObserver = ro.instances.find((instance) =>
      instance.observe.mock.calls.some(([el]) => el === layers),
    );
    expect(documentWidthObserver).toBeTruthy();

    setClientWidth(layers, 816);
    documentWidthObserver!._cb();

    expect(state.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
    ro.restore();
  });

  it('re-evaluates when .superdoc__document resizes on its own, with the container untouched', () => {
    commentsModuleConfig.value = { layout: 'auto' };
    const documentEl = document.createElement('div');
    documentEl.className = 'superdoc__document';
    root.appendChild(documentEl);
    setClientWidth(parent, 1890);
    setClientWidth(documentEl, 1890);

    const ro = createMockResizeObserver();
    const { api: state, wrapper } = mountComposable();

    state.recalculateCompactCommentsMode();
    expect(state.isCompactCommentsMode.value).toBe(true);

    const documentWidthObserver = ro.instances.find((instance) =>
      instance.observe.mock.calls.some(([el]) => el === documentEl),
    );
    expect(documentWidthObserver).toBeTruthy();

    setClientWidth(documentEl, 816);
    documentWidthObserver!._cb();

    expect(state.isCompactCommentsMode.value).toBe(false);
    wrapper.unmount();
    ro.restore();
  });
});
