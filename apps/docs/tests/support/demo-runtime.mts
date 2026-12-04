import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { Window, type HTMLButtonElement, type HTMLElement } from 'happy-dom';
import { createElement, type ReactNode } from 'react';
import { importWithFakes, setGlobals } from './snippet-modules.mts';
import type { FakeModules, RuntimeStub } from './superdoc-fakes.mts';
import { htmlElement, interact } from './selection-prompt.mts';

export type DemoPage = {
  window: Window;
  settle(action?: () => unknown): Promise<void>;
  waitFor(ready: () => boolean, description: string): Promise<void>;
  query(selector: string): HTMLElement;
  button(name: string): HTMLButtonElement;
};

const waitDeadlineMs = 5000;

export type DemoOptions = {
  url: URL;
  component: string;
  runtime: (window: Window) => RuntimeStub;
  fakes?: FakeModules;
  props?: Record<string, unknown>;
};

function isComponent(value: unknown): value is (props: Record<string, unknown>) => ReactNode {
  return typeof value === 'function';
}

export async function openDemo(t: TestContext, options: DemoOptions): Promise<DemoPage> {
  const window = new Window({ url: 'https://docs.superdoc.dev/' });
  let cleanup: () => Promise<void> = () => window.happyDOM.close();
  t.after(() => cleanup());
  setGlobals(t, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    getComputedStyle: window.getComputedStyle.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
    IntersectionObserver: undefined,
    requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
    cancelAnimationFrame: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
  });
  Object.defineProperty(window, 'SuperDoc', { configurable: true, value: options.runtime(window) });
  const loaded = await importWithFakes(options.url, options.fakes);
  const Component = loaded[options.component];
  assert.ok(isComponent(Component), `${options.component} must be a component`);
  const { createRoot } = await import('react-dom/client');
  const container = globalThis.document.createElement('div');
  globalThis.document.body.append(container);
  const root = createRoot(container);
  cleanup = async () => {
    await interact(() => root.unmount());
    await window.happyDOM.close();
  };
  await interact(() => root.render(createElement(Component, options.props)));
  const document = window.document;
  return {
    window,
    settle: (action = () => {}) =>
      interact(async () => {
        await action();
      }),
    waitFor: async (ready, description) => {
      const deadline = performance.now() + waitDeadlineMs;
      while (!ready() && performance.now() < deadline) await interact(() => {});
      assert.ok(ready(), `Timed out waiting for ${description}.`);
    },
    query: (selector) => htmlElement(window, document.querySelector(selector), selector),
    button: (name) => {
      const match = [...document.querySelectorAll('button')].find(
        (button) => (button.getAttribute('aria-label') ?? button.textContent.trim()) === name,
      );
      assert.ok(match instanceof window.HTMLButtonElement, `Missing ${name} button.`);
      return match;
    },
  };
}
