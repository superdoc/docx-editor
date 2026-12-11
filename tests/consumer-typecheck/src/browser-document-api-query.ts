import type { SuperDoc } from 'superdoc';

declare const superdoc: SuperDoc;

if (superdoc.activeEditor?.doc) {
  void superdoc.activeEditor.doc.query.match({
    select: { type: 'text', pattern: 'Confidential Information' },
    require: 'exactlyOne',
  });

  void superdoc.activeEditor.doc.query.match({ type: 'text', pattern: 'Confidential Information' });

  const last = superdoc.activeEditor.doc.query.match({
    select: { type: 'text', pattern: 'Confidential Information' },
    require: 'last',
  });
  void Promise.resolve(last).then((result) => {
    const revision: string = result.evaluatedRevision;
    const offset: number = result.page.offset;
    const ref: string | undefined = result.items[0]?.handle.ref;
    void [revision, offset, ref];
  });

  const doc = superdoc.activeEditor.doc;
  void (async () => {
    const { selectionTarget } = await doc.selection.current({});
    if (!selectionTarget) return;
    const select = { type: 'text', pattern: 'Confidential Information' } as const;
    const matches = await doc.query.match({ select, within: selectionTarget });
    const receipt = await doc.mutations.apply({
      atomic: true,
      changeMode: 'direct',
      expectedRevision: matches.evaluatedRevision,
      steps: [
        {
          id: 'rewrite',
          op: 'text.rewrite',
          where: { by: 'select', select, within: selectionTarget, require: 'all' },
          args: { replacement: { text: 'Restricted Information' } },
        },
      ],
    });
    matches.total satisfies number;
    receipt.success satisfies boolean;
  })();
}

async function clearListedFooter() {
  const doc = superdoc.activeEditor?.doc;
  if (!doc) return;
  const { items } = await doc.headerFooters.list({});
  const slot = items.find((item) => item.kind === 'footer' && item.variant === 'default' && item.refId);
  if (!slot) return;
  return doc.headerFooters.refs.clear({
    target: { kind: 'headerFooterSlot', section: slot.section, headerFooterKind: slot.kind, variant: slot.variant },
  });
}
void clearListedFooter;
