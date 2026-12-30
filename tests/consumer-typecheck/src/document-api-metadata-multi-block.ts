import type { DocumentApi, SelectionTarget, TextTarget } from 'superdoc/ui';

declare const doc: DocumentApi;

const singleBlockTarget: SelectionTarget = {
  kind: 'selection',
  start: { kind: 'text', blockId: 'paragraph-1', offset: 0 },
  end: { kind: 'text', blockId: 'paragraph-1', offset: 4 },
};

const multiBlockTarget: TextTarget = {
  kind: 'text',
  segments: [
    { blockId: 'paragraph-1', range: { start: 10, end: 22 } },
    { blockId: 'paragraph-2', range: { start: 0, end: 6 } },
  ],
};

const attachSingle = doc.metadata.attach({
  namespace: 'urn:example:citations',
  target: singleBlockTarget,
  payload: { sourceId: 'source-1' },
});
const attachMulti = doc.metadata.attach({
  namespace: 'urn:example:citations',
  target: multiBlockTarget,
  payload: { sourceId: 'source-2' },
});
void [attachSingle, attachMulti];

void doc.metadata.list({ within: singleBlockTarget });
void doc.metadata.list({ within: multiBlockTarget });

const resolved = doc.metadata.resolve({ id: 'source-2' });
if (resolved) {
  const target: SelectionTarget | TextTarget = resolved.target;
  if (target.kind === 'text') {
    const segments: TextTarget['segments'] = target.segments;
    void segments;
  } else {
    const start: SelectionTarget['start'] = target.start;
    void start;
  }
}
