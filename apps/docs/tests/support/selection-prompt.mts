import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { TestContext } from 'node:test';
import { Window, type Element, type HTMLElement } from 'happy-dom';
import { act, createElement, useSyncExternalStore, type ReactNode } from 'react';
import { importWithFakes, setGlobals } from './snippet-modules.mts';
import { runtimeStub, type RuntimeStubUi, type SuperDocOptions } from './superdoc-fakes.mts';

export type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };
type SelectionHandle = RuntimeStubUi['selection'];
type Slice = ReturnType<SelectionHandle['getSnapshot']>;
type Capture = Exclude<ReturnType<SelectionHandle['capture']>, null>;
type SelectionListener = Parameters<SelectionHandle['observe']>[0];
export type SelectionAddress = Required<Pick<Capture, 'selectionTarget'>> | Required<Pick<Capture, 'target'>>;
export type SelectionPromptSurface = 'Vanilla' | 'React' | 'Demo';
export type PromptControl = 'action' | 'close' | 'question';

export function selectionRange(from: number, to: number): Exclude<Capture['selectionTarget'], undefined> {
  return {
    kind: 'selection',
    start: { kind: 'text', blockId: 'p1', offset: from },
    end: { kind: 'text', blockId: 'p1', offset: to },
  };
}

export function textRange(from: number, to: number): Exclude<Capture['target'], undefined> {
  return { kind: 'text', segments: [{ blockId: 'p1', range: { start: from, end: to } }] };
}

export function rect(left: number, top: number, width = 20, height = 20): Rect {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

export const VIEWPORT = rect(0, 0, 800, 600);

const vanillaControls: Record<PromptControl, string> = {
  action: '#open-selection-prompt',
  close: '#close-selection-prompt',
  question: '#selection-question',
};

export function createFakeSelectionUi(host: Element) {
  let slice: Slice = { status: 'ready', empty: true, quotedText: '' };
  let capture: Capture | null = null;
  let painted: Rect[] = [rect(200, 200)];
  let capturedAt = 0;
  const selectionListeners = new Set<SelectionListener>();
  const viewportListeners = new Set<() => void>();
  const ui: Pick<RuntimeStubUi, 'selection' | 'viewport'> = {
    selection: {
      getSnapshot: () => slice,
      observe(listener) {
        selectionListeners.add(listener);
        return () => selectionListeners.delete(listener);
      },
      capture: () => capture,
      restore: () => ({ success: true }),
      apply: () => ({ ok: true }),
    },
    viewport: {
      getRect: () =>
        painted.length > 0
          ? { found: true, rect: painted[0], rects: painted }
          : { found: false, rects: [], reason: 'The selection is not currently painted.' },
      observe(listener) {
        viewportListeners.add(listener);
        return () => viewportListeners.delete(listener);
      },
      getHost: () => host,
    },
  };
  return {
    ui,
    subscribeSelection(listener: () => void) {
      selectionListeners.add(listener);
      return () => selectionListeners.delete(listener);
    },
    snapshot: () => slice,
    select(address: SelectionAddress, quotedText: string) {
      capturedAt += 1;
      capture = { ...address, quotedText, capturedAt };
      slice = { status: 'ready', empty: false, quotedText };
      for (const listener of [...selectionListeners]) listener(slice);
    },
    paint(rects: Rect[]) {
      painted = rects;
      for (const listener of [...viewportListeners]) listener();
    },
  };
}

export function measure(element: Element, bounds: Rect) {
  Object.defineProperty(element, 'getBoundingClientRect', { configurable: true, value: () => bounds });
}

export type SelectionPromptApp = {
  window: Window;
  select(address: SelectionAddress, quotedText: string): Promise<void>;
  paint(rects: Rect[]): Promise<void>;
  isPromptVisible(): boolean;
  isComposerOpen(): boolean;
  openComposer(): Promise<void>;
  closeComposer(): Promise<void>;
  typeQuestion(text: string): Promise<void>;
  question(): string;
  focus(control: PromptControl): void;
  focused(): PromptControl | 'body' | 'elsewhere' | 'unknown';
  focusElsewhere(): Promise<void>;
};

export async function interact(action: () => void | Promise<void>) {
  await act(async () => {
    await action();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

export function typeInto(window: Window, field: HTMLElement, text: string) {
  assert.ok(field instanceof window.HTMLTextAreaElement, 'the question must be a textarea');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
  assert.ok(setter, 'textarea value must be settable');
  setter.call(field, text);
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function focusedControl(
  document: Window['document'],
  outside: Element,
  controls: Record<PromptControl, () => Element | null>,
): PromptControl | 'body' | 'elsewhere' | 'unknown' {
  const active: Element | null = document.activeElement;
  if (active === null || active === document.body) return 'body';
  if (active === outside) return 'elsewhere';
  for (const name of ['action', 'close', 'question'] satisfies PromptControl[]) {
    if (controls[name]() === active) return name;
  }
  return 'unknown';
}

function isComponent(value: unknown): value is () => ReactNode {
  return typeof value === 'function';
}

export function htmlElement(window: Window, value: unknown, label: string): HTMLElement {
  assert.ok(value instanceof window.HTMLElement, `${label} is missing`);
  return value;
}

export async function openSelectionPromptApp(
  t: TestContext,
  surface: SelectionPromptSurface,
): Promise<SelectionPromptApp> {
  const window = new Window({ url: 'https://example.com/' });
  let cleanup: () => unknown = () => window.happyDOM.close();
  t.after(() => cleanup());
  setGlobals(t, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const document = window.document;
  const outside = document.createElement('button');
  outside.textContent = 'Elsewhere';
  const query = (selector: string) => htmlElement(window, document.querySelector(selector), selector);

  if (surface === 'Vanilla') {
    document.body.innerHTML = await readFile(
      new URL('../../snippets/editor/selection-and-viewport.html', import.meta.url),
      'utf8',
    );
    document.body.append(outside);
    measure(query('#editor'), VIEWPORT);
    const fake = createFakeSelectionUi(query('#editor'));
    let onReady: () => void = () => {};
    await importWithFakes(new URL('../../snippets/editor/selection-and-viewport.ts', import.meta.url), {
      superdoc: {
        SuperDoc: class {
          constructor(options: SuperDocOptions) {
            const ready = options.onReady;
            assert.ok(ready, 'the example must wait for onReady');
            onReady = () => ready({ superdoc: { ui: fake.ui } });
          }
          destroy() {}
        },
      },
    });
    cleanup = () => {
      window.dispatchEvent(new window.Event('beforeunload'));
      return window.happyDOM.close();
    };
    onReady();
    const card = query('#prompt-card');
    return {
      window,
      select: async (address, quotedText) => fake.select(address, quotedText),
      paint: async (rects) => fake.paint(rects),
      isPromptVisible: () => !card.hidden,
      isComposerOpen: () => !query('#selection-composer').hidden,
      openComposer: async () => query('#open-selection-prompt').click(),
      closeComposer: async () => query('#close-selection-prompt').click(),
      typeQuestion: async (text) => typeInto(window, query('#selection-question'), text),
      question: () => {
        const field = query('#selection-question');
        assert.ok(field instanceof window.HTMLTextAreaElement);
        return field.value;
      },
      focus: (name) => query(vanillaControls[name]).focus(),
      focused: () =>
        focusedControl(document, outside, {
          action: () => document.querySelector(vanillaControls.action),
          close: () => document.querySelector(vanillaControls.close),
          question: () => document.querySelector(vanillaControls.question),
        }),
      focusElsewhere: async () => outside.focus(),
    };
  }

  let App: unknown;
  let fake: ReturnType<typeof createFakeSelectionUi>;
  let measureViewport: () => void;
  if (surface === 'React') {
    const host = document.createElement('div');
    document.body.append(host);
    measure(host, VIEWPORT);
    const reactFake = createFakeSelectionUi(host);
    fake = reactFake;
    measureViewport = () => {};
    const reactExample = await importWithFakes(
      new URL('../../snippets/editor/react-selection-and-viewport.tsx', import.meta.url),
      {
        '@superdoc/react': { SuperDocEditor: () => null },
        'superdoc/ui/react': {
          SuperDocUIProvider: ({ children }) => children,
          useSetSuperDoc: () => () => {},
          useSuperDocUI: () => reactFake.ui,
          useSuperDocSelection: () => useSyncExternalStore(reactFake.subscribeSelection, reactFake.snapshot),
        },
      },
    );
    App = reactExample.default;
  } else {
    const canvas = () => query('.sd-custom-selection-demo-canvas');
    const demoFake = createFakeSelectionUi(document.createElement('div'));
    fake = demoFake;
    measureViewport = () => measure(canvas(), VIEWPORT);
    setGlobals(t, {
      IntersectionObserver: undefined,
      requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
      cancelAnimationFrame: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
    });
    Object.defineProperty(window, 'SuperDoc', {
      configurable: true,
      value: class extends runtimeStub() {
        constructor(options: SuperDocOptions) {
          super(options);
          assert.ok(options.onReady, 'the demo must wait for onReady');
          this.ui = { ...this.ui, ...demoFake.ui };
        }
      },
    });
    const demo = await importWithFakes(new URL('../../components/embeds/custom-selection-demo.tsx', import.meta.url));
    App = demo.CustomSelectionDemo;
  }
  assert.ok(isComponent(App), `the ${surface} example must export its component`);
  const { createRoot } = await import('react-dom/client');
  const container = globalThis.document.createElement('div');
  globalThis.document.body.append(container);
  const root = createRoot(container);
  await interact(() => root.render(createElement(App)));
  document.body.append(outside);
  measureViewport();
  cleanup = async () => {
    await interact(() => root.unmount());
    await window.happyDOM.close();
  };
  const card = () => document.querySelector('aside');
  const findControl = (name: PromptControl) => card()?.querySelector(`[data-prompt-control="${name}"]`) ?? null;
  const control = (name: PromptControl) => htmlElement(window, findControl(name), `${name} control`);
  return {
    window,
    select: (address, quotedText) => interact(() => fake.select(address, quotedText)),
    paint: (rects) => interact(() => fake.paint(rects)),
    isPromptVisible: () => card() !== null,
    isComposerOpen: () => card()?.getAttribute('role') === 'dialog',
    openComposer: () => interact(() => control('action').click()),
    closeComposer: () => interact(() => control('close').click()),
    typeQuestion: (text) => interact(() => typeInto(window, control('question'), text)),
    question: () => {
      const field = control('question');
      assert.ok(field instanceof window.HTMLTextAreaElement);
      return field.value;
    },
    focus: (name) => control(name).focus(),
    focused: () =>
      focusedControl(document, outside, {
        action: () => findControl('action'),
        close: () => findControl('close'),
        question: () => findControl('question'),
      }),
    focusElsewhere: () => interact(() => outside.focus()),
  };
}
