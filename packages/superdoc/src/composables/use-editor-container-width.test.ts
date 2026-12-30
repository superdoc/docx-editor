import { afterEach, describe, expect, it } from 'vite-plus/test';
import { defineComponent, h, ref } from 'vue';
import { mount } from '@vue/test-utils';
import { useEditorContainerWidth } from './use-editor-container-width.js';

const observers: Array<{ callback: () => void; observed: Element[]; disconnected: boolean }> = [];
const originalResizeObserver = Object.getOwnPropertyDescriptor(window, 'ResizeObserver');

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

function stubResizeObserver(value: typeof ResizeObserverStub | undefined) {
  Object.defineProperty(window, 'ResizeObserver', { configurable: true, writable: true, value });
}

const resize = (element: HTMLElement, width: number) => {
  Object.defineProperty(element, 'clientWidth', { configurable: true, get: () => width });
  for (const record of observers) {
    if (!record.disconnected && record.observed.includes(element)) record.callback();
  }
};

const mountWidth = (root: HTMLElement | null) => {
  const state: { width: ReturnType<typeof useEditorContainerWidth>['editorContainerWidth'] | null } = { width: null };
  const Harness = defineComponent({
    setup() {
      state.width = useEditorContainerWidth(ref(root)).editorContainerWidth;
      return () => h('div');
    },
  });
  const wrapper = mount(Harness);
  return { wrapper, width: () => state.width?.value };
};

const buildTree = () => {
  const shell = document.createElement('div');
  const host = document.createElement('div');
  const mountWrapper = document.createElement('div');
  mountWrapper.style.display = 'contents';
  const root = document.createElement('div');
  mountWrapper.appendChild(root);
  host.appendChild(mountWrapper);
  shell.appendChild(host);
  document.body.appendChild(shell);
  return { shell, host, root };
};

afterEach(() => {
  observers.splice(0);
  if (originalResizeObserver) Object.defineProperty(window, 'ResizeObserver', originalResizeObserver);
  else Reflect.deleteProperty(window, 'ResizeObserver');
  document.body.innerHTML = '';
});

describe('useEditorContainerWidth', () => {
  it('measures and observes the element the editor is mounted in', () => {
    stubResizeObserver(ResizeObserverStub);
    const { shell, host, root } = buildTree();
    resize(shell, 1300);
    resize(host, 640);

    const { wrapper, width } = mountWidth(root);

    expect(width()).toBe(640);
    expect(observers[0]?.observed).toEqual([root, host]);
    wrapper.unmount();
    expect(observers[0]?.disconnected).toBe(true);
  });

  it('follows the host when it resizes and keeps the last width while it has none', () => {
    stubResizeObserver(ResizeObserverStub);
    const { host, root } = buildTree();
    resize(host, 640);
    const { wrapper, width } = mountWidth(root);

    resize(host, 500);
    expect(width()).toBe(500);

    resize(host, 0);
    expect(width()).toBe(500);
    wrapper.unmount();
  });

  it('measures a host that was hidden at mount once it is shown, inside a shell that keeps its size', () => {
    stubResizeObserver(ResizeObserverStub);
    const { shell, host, root } = buildTree();
    resize(shell, 1300);
    host.style.display = 'none';
    resize(host, 0);

    const { wrapper, width } = mountWidth(root);
    expect(width()).toBe(0);

    host.style.display = 'block';
    resize(host, 640);

    expect(width()).toBe(640);
    wrapper.unmount();
  });

  it('leaves out the host padding', () => {
    stubResizeObserver(ResizeObserverStub);
    const { host, root } = buildTree();
    host.style.padding = '0 32px';
    resize(host, 704);

    const { wrapper, width } = mountWidth(root);

    expect(width()).toBe(640);
    wrapper.unmount();
  });

  it('moves to the parent when the host stops generating a box, and back when it generates one again', () => {
    stubResizeObserver(ResizeObserverStub);
    const { shell, host, root } = buildTree();
    resize(shell, 1000);
    resize(host, 1000);
    const { wrapper, width } = mountWidth(root);
    expect(width()).toBe(1000);

    host.style.display = 'contents';
    resize(host, 0);
    resize(shell, 640);
    resize(root, 640);
    expect(width()).toBe(640);
    expect(observers[0]?.observed).toEqual([root, shell]);

    host.style.display = 'block';
    host.style.padding = '0 70px';
    resize(host, 640);
    resize(root, 500);
    expect(width()).toBe(500);
    expect(observers[0]?.observed).toEqual([root, host]);
    wrapper.unmount();
  });

  it('measures once without ResizeObserver and stays at zero without a root', () => {
    stubResizeObserver(undefined);
    const { host, root } = buildTree();
    resize(host, 640);

    const measured = mountWidth(root);
    const detached = mountWidth(null);

    expect(measured.width()).toBe(640);
    expect(detached.width()).toBe(0);
    measured.wrapper.unmount();
    detached.wrapper.unmount();
  });
});
