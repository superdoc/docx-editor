import type { BrowserDocumentApi, DocumentApi } from 'superdoc/ui';

declare const doc: BrowserDocumentApi;
declare const syncDoc: DocumentApi;

const createInput: Parameters<DocumentApi['create']['contentControl']>[0] = {
  kind: 'inline',
  controlType: 'text',
  placeholder: 'Due date',
  at: {
    kind: 'selection',
    start: { kind: 'text', blockId: 'p1', offset: 0 },
    end: { kind: 'text', blockId: 'p1', offset: 0 },
  },
};
const created = syncDoc.create.contentControl(createInput);
if (created.success) {
  const target = created.contentControl;
  const shown = syncDoc.contentControls.patch({ target, placeholder: 'Invoice date', alias: 'Invoice date' });
  const hidden = syncDoc.contentControls.patch({ target, showingPlaceholder: false });
  const removed = syncDoc.contentControls.patch({ target, placeholder: null });
  const outcomes: boolean[] = [shown.success, hidden.success, removed.success];
  void outcomes;
  const info = syncDoc.contentControls.get({ target });
  const label: string | undefined = info.properties.placeholder;
  const showing: boolean | undefined = info.properties.showingPlaceholder;
  void label;
  void showing;
}

const browserCreated: ReturnType<BrowserDocumentApi['create']['contentControl']> =
  doc.create.contentControl(createInput);
void browserCreated;
