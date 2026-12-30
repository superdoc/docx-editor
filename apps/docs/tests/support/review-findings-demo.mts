import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type { HTMLButtonElement, Window } from 'happy-dom';
import { openDemo, type DemoPage } from './demo-runtime.mts';
import { VIEWPORT, createFakeSelectionUi, measure, typeInto, type SelectionAddress } from './selection-prompt.mts';
import type { SuperDocMutationAffect } from 'superdoc';
import { runtimeStub, type ExtensionContext, type FakeDocumentApi, type SuperDocOptions } from './superdoc-fakes.mts';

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

const demoUrl = new URL('../../components/embeds/custom-selection-demo.tsx', import.meta.url);

export async function openReviewFindingsDemo(t: TestContext, doc: FakeDocumentApi): Promise<ReviewFindingsDemo> {
  const painted: unknown[] = [];
  const mutationListeners = new Set<Parameters<NonNullable<ExtensionContext['onMutation']>>[1]>();
  const context: ExtensionContext = {
    visuals: {
      highlight: () => ({
        replace(targets: unknown) {
          painted.push(targets);
        },
        dispose() {},
      }),
    },
    disposables: { add() {} },
    onMutation(_options, listener) {
      mutationListeners.add(listener);
      return () => mutationListeners.delete(listener);
    },
  };
  let selection: ReturnType<typeof createFakeSelectionUi> | undefined;
  let lastSelection: [SelectionAddress, string] | undefined;
  const runtime = (window: Window) => {
    const fake = createFakeSelectionUi(window.document.createElement('div'));
    selection = fake;
    return class extends runtimeStub() {
      activeEditor = { doc };
      constructor(options: SuperDocOptions) {
        super(options);
        this.ui = { ...this.ui, ...fake.ui };
        const extensions = options.extensions ?? [];
        assert.equal(extensions.length, 1, 'the review demo registers its findings extension');
        for (const extension of extensions) void extension.activate(context);
        assert.ok(options.onReady, 'the demo must wait for onReady');
      }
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
    for (const listener of [...mutationListeners]) listener({ affects: new Set<SuperDocMutationAffect>(['text']) });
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
