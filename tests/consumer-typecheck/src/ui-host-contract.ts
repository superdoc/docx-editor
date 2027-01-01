import { SuperDoc } from 'superdoc';
import { createSuperDocUI } from 'superdoc/ui';
import type { SuperDocLike, SuperDocEditorLike, SuperDocUI, ViewportEntityHit } from 'superdoc/ui';
import type { BrowserDocumentApi, DocumentApi, PartialBrowserDocumentApi } from 'superdoc/ui';

const instance = new SuperDoc({ selector: '#editor' });

const asHost: SuperDocLike = instance;
void asHost;

const built: SuperDocUI = createSuperDocUI({ superdoc: instance });
void built;

const customEntityHit: ViewportEntityHit = { type: 'integrationEntity', id: 'custom-1' };
void customEntityHit;
const textboxControlHit: ViewportEntityHit = {
  type: 'contentControl',
  id: '7',
  story: { kind: 'story', storyType: 'textbox', textboxId: 'tb-1' },
};
void textboxControlHit;

declare const activeEditor: NonNullable<typeof instance.activeEditor>;
const asEditor: SuperDocEditorLike = activeEditor;
void asEditor;

instance.on('ready', (payload) => void payload);

declare const browserDoc: BrowserDocumentApi;
const editorDoc: SuperDocEditorLike['doc'] = browserDoc;
void editorDoc;

createSuperDocUI({ superdoc: { activeEditor: { doc: { getText: () => 'hi' } } } });
createSuperDocUI({ superdoc: { activeEditor: { doc: {} } } });

// @ts-expect-error `list` must be callable, not a number.
createSuperDocUI({ superdoc: { activeEditor: { doc: { comments: { list: 42 } } } } });
// @ts-expect-error `getTxt` is not an operation on the facade.
createSuperDocUI({ superdoc: { activeEditor: { doc: { getTxt: () => 'x' } } } });

built.commands.register({
  id: 'host-contract-doc-shape',
  getState: () => ({ enabled: true, disabled: false, active: false, supported: true }),
  execute: (context) => {
    const partial: PartialBrowserDocumentApi | null = context.doc;
    // @ts-expect-error `doc` is not the complete facade; guard before calling.
    const complete: BrowserDocumentApi | null = context.doc;

    const borrowedFromContext: PartialBrowserDocumentApi | null = context.doc;
    void borrowedFromContext;
    // @ts-expect-error `context.ui` is borrowed; only the owner may destroy.
    context.ui.destroy();

    void context.doc?.capabilities?.();
    void context.doc?.capabilities?.get?.();

    void [partial, complete];
    return true as never;
  },
});

declare const syncDoc: DocumentApi;
void syncDoc;
