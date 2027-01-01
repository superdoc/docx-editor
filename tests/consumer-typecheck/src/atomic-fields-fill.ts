import type { BrowserDocumentApi, DocumentApi } from 'superdoc/ui';

declare const doc: BrowserDocumentApi;
const plan = {
  atomic: true,
  changeMode: 'direct',
  expectedRevision: 'revision',
  steps: [{ id: 'fill', op: 'fields.fill', args: { fields: [{ label: 'Mode', value: 'paper' }] } }],
} satisfies Parameters<DocumentApi['mutations']['apply']>[0];

void Promise.resolve(doc.mutations.preview(plan)).then((preview) => {
  preview.valid satisfies boolean;
  preview.steps[0]?.matchCount satisfies number | undefined;
});

void Promise.resolve(doc.mutations.apply(plan)).then((receipt) => {
  const step = receipt.steps[0];
  if (step?.data.domain === 'fields') {
    step.data.matchedCount satisfies number;
    step.data.changedCount satisfies number;
    step.data.prunedGroupCount satisfies number;
  }
});
