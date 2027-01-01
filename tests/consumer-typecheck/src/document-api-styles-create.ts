import type { DocumentApi } from 'superdoc';

declare const api: DocumentApi;

const receipt = api.styles.create(
  {
    id: 'Kushya',
    name: 'Kushya',
    type: 'paragraph',
    basedOn: 'Normal',
    next: 'Terutz',
    aliases: ['Question'],
    priority: 21,
    qFormat: true,
    custom: true,
    conflictPolicy: 'replace',
    paragraph: { keepNext: true, rightToLeft: true },
    run: { bold: true, rtl: true, cs: true },
  },
  { dryRun: true },
);

if (receipt.success) {
  const changed: boolean = receipt.changed;
  const created: boolean = receipt.created;
  const scope: 'style' = receipt.resolution.scope;
  const styleId: string = receipt.resolution.id;
  const styleType: 'paragraph' | 'character' = receipt.resolution.type;
  const xmlPart: string = receipt.resolution.xmlPart;
  const runState = receipt.after.run;
  const paragraphState = receipt.before?.paragraph ?? null;
  void [changed, created, scope, styleId, styleType, xmlPart, runState, paragraphState];
} else {
  const code: string = receipt.failure.code;
  void code;
}

const characterReceipt = api.styles.create({
  id: 'Emphasis2',
  name: 'Emphasis 2',
  type: 'character',
  run: { italic: true, highlight: 'yellow' },
});

void characterReceipt;
