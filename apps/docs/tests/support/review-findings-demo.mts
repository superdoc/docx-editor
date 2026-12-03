import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type { HTMLButtonElement, Window } from 'happy-dom';
import { openDemo, type DemoPage } from './demo-runtime.mts';
import { VIEWPORT, createFakeSelectionUi, measure, typeInto, type SelectionAddress } from './selection-prompt.mts';

export type ReviewFindingsDemo = DemoPage & {
  painted: unknown[];
  message(): string;
  findingCount(): number;
  suggestButton(): HTMLButtonElement;
  suggest(): Promise<void>;
  emitMutation(): void;
  mutate(): Promise<void>;
  select(address: SelectionAddress, quotedText: string): Promise<void>;
  reselect(): void;
  saveFinding(question: string): Promise<void>;
};

type Extension = { activate(context: unknown): unknown };

function isExtension(value: unknown): value is Extension {
  return typeof value === 'object' && value !== null && 'activate' in value && typeof value.activate === 'function';
}

const demoUrl = new URL('../../components/embeds/custom-selection-demo.tsx', import.meta.url);

export async function openReviewFindingsDemo(t: TestContext, doc: object): Promise<ReviewFindingsDemo> {
  const painted: unknown[] = [];
  const mutationListeners = new Set<() => void>();
  const context = {
    visuals: {
      highlight: () => ({
        replace(targets: unknown) {
          painted.push(targets);
        },
        dispose() {},
      }),
    },
    disposables: { add() {} },
    onMutation(_options: unknown, listener: () => void) {
      mutationListeners.add(listener);
      return () => mutationListeners.delete(listener);
    },
  };
  let selection: ReturnType<typeof createFakeSelectionUi> | undefined;
  let lastSelection: [SelectionAddress, string] | undefined;
  const runtime = (window: Window) => {
    const fake = createFakeSelectionUi(window.document.createElement('div'));
    selection = fake;
    return class {
      static defineSuperDocExtension(definition: unknown) {
        return definition;
      }
      ui = {
        ...fake.ui,
        selection: { ...fake.ui.selection, apply() {} },
        zoom: { observe: () => () => {}, set() {} },
      };
      activeEditor = { doc };
      constructor(options: { extensions?: unknown; onReady?: unknown }) {
        const extensions: readonly unknown[] = Array.isArray(options.extensions) ? options.extensions : [];
        assert.equal(extensions.length, 1, 'the review demo registers its findings extension');
        for (const extension of extensions) {
          assert.ok(isExtension(extension), 'extensions must have activate()');
          extension.activate(context);
        }
        const ready = options.onReady;
        assert.ok(typeof ready === 'function', 'the demo must wait for onReady');
        queueMicrotask(() => ready({ superdoc: this }));
      }
      getViewportMetrics() {
        return null;
      }
      destroy() {}
    };
  };
  const page = await openDemo(t, { url: demoUrl, component: 'CustomReviewFindingsDemo', runtime });
  measure(page.query('.sd-custom-selection-demo-canvas'), VIEWPORT);
  const fakeSelection = () => {
    assert.ok(selection, 'the runtime must be constructed');
    return selection;
  };
  const control = (name: string) => page.query(`.sd-custom-selection-demo-card [data-prompt-control="${name}"]`);
  const emitMutation = () => {
    for (const listener of [...mutationListeners]) listener();
  };
  const suggestButton = () => {
    const button = page.query('.sd-custom-review-findings-list .sd-custom-review-findings-primary');
    assert.ok(button instanceof page.window.HTMLButtonElement, 'Suggest edit must be a button');
    return button;
  };
  return {
    ...page,
    painted,
    message: () => page.query('[data-custom-selection-demo] output').textContent,
    findingCount: () => page.window.document.querySelectorAll('.sd-custom-review-findings-list li').length,
    suggestButton,
    suggest: () =>
      page.settle(() => {
        const button = suggestButton();
        assert.equal(button.disabled, false, 'Suggest edit must be enabled');
        button.click();
      }),
    emitMutation,
    mutate: () => page.settle(emitMutation),
    select: (address, quotedText) =>
      page.settle(() => {
        lastSelection = [address, quotedText];
        fakeSelection().select(address, quotedText);
      }),
    reselect: () => {
      assert.ok(lastSelection, 'select text before selecting it again');
      fakeSelection().select(...lastSelection);
    },
    saveFinding: async (question) => {
      await page.settle(() => control('action').click());
      await page.settle(() => typeInto(page.window, control('question'), question));
      await page.settle(() => control('ask').click());
      await page.settle(() => control('save').click());
    },
  };
}
