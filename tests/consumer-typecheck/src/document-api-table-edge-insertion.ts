import type { DocumentApi, BrowserDocumentApi } from 'superdoc/ui';

declare const doc: DocumentApi;
declare const browserDoc: BrowserDocumentApi;
const target = { kind: 'block', nodeType: 'table', nodeId: 'tbl:20000001' } as const;
const row = { kind: 'block', nodeType: 'tableRow', nodeId: 'tr:20000001' } as const;
for (const position of ['above', 'below'] as const) {
  doc.tables.insertRow({ nodeId: 'tbl:20000001', position, count: 2 });
  browserDoc.tables.insertRow({ nodeId: 'header:/word/header1.xml#tbl:30000001', position, count: 2 });
  doc.tables.insertRow({ target, position, count: 2 });
  browserDoc.tables.insertRow({ target, position, count: 2 });
  doc.tables.insertRow({ nodeId: 'tbl:20000001', rowIndex: 0, position });
  browserDoc.tables.insertRow({ target: row, position });
}
doc.tables.insertRow({ nodeId: 'tbl:20000001' });
browserDoc.tables.insertRow({ target });
// @ts-expect-error Row insertion uses above/below, not column positions.
doc.tables.insertRow({ nodeId: 'tbl:20000001', position: 'left' });
// @ts-expect-error Indexed insertion requires its relative position.
browserDoc.tables.insertRow({ target, rowIndex: 0 });
