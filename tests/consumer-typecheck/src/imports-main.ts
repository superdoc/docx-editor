import {
  BlankDOCX,
  DOCX,
  HTML,
  PDF,
  SuperDoc,
  buildTheme,
  compareVersions,
  createTheme,
  defineSuperDocExtension,
  getFileObject,
} from 'superdoc';

import type {
  AwarenessState,
  Config,
  Document,
  DocumentMode,
  ExportParams,
  SearchMatch,
  SuperDocExtension,
  SuperDocExtensionContext,
  SuperDocReadyPayload,
  SuperDocState,
  BorrowedSuperDocUI,
  SuperDocUI,
  SuperDocVisibleRange,
  SuperDocVisualApi,
  SuperDocVisualHandle,
  SuperDocVisualOptions,
  SuperDocVisualTarget,
  SuperDocViewportMetrics,
  SuperDocZoomState,
  SurfaceRequest,
  UpgradeToCollaborationOptions,
  ViewingVisibilityConfig,
} from 'superdoc';

type IsAny<T> = 0 extends 1 & T ? true : false;
type AssertNotAny<T> = IsAny<T> extends true ? never : true;

const _SuperDoc: AssertNotAny<typeof SuperDoc> = true;
const _createTheme: AssertNotAny<typeof createTheme> = true;
const _buildTheme: AssertNotAny<typeof buildTheme> = true;
const _defineExtension: AssertNotAny<typeof defineSuperDocExtension> = true;
const _getFileObject: AssertNotAny<typeof getFileObject> = true;
const _compareVersions: AssertNotAny<typeof compareVersions> = true;
const _BlankDOCX: AssertNotAny<typeof BlankDOCX> = true;

const _mimeTypes: string[] = [DOCX, PDF, HTML];

const config: Config = {
  selector: '#editor',
  documentMode: 'editing',
};

declare const toolbarElement: HTMLElement;
const _mountBySelector: Config = { selector: '#editor', toolbar: '#toolbar' };
const _mountByElement: Config = { selector: toolbarElement, toolbar: toolbarElement };

const _nestedSelectorRejectsElement: Config = {
  selector: '#editor',
  // @ts-expect-error modules.toolbar.selector accepts a string selector only
  modules: { toolbar: { selector: toolbarElement } },
};

const _blankDocument: Config = { selector: '#editor' };

const instance = new SuperDoc(config);

const documentMode: DocumentMode = 'viewing';
const exportParams: ExportParams = { exportType: ['docx'] };
const state: SuperDocState = instance.state;
const viewingVisibility: ViewingVisibilityConfig = { visible: true };

const ui: BorrowedSuperDocUI = instance.ui;

// @ts-expect-error `destroy()` belongs to the owner; `superdoc.destroy()` does it.
instance.ui.destroy();

declare const ownedController: SuperDocUI;
ownedController.destroy();

const stopObservingComments: () => void = ui.comments.observe((comments) => {
  const total: number = comments.total;
  const status: 'ready' | 'pending' | 'stale' = comments.listStatus;
  void [total, status];
});
const stopObservingChanges: () => void = ui.trackChanges.observe((changes) => {
  const total: number = changes.total;
  const listStatus: 'ready' | 'pending' | 'stale' = changes.listStatus;
  const status: 'ready' | 'pending' | 'stale' = changes.status;
  void [total, listStatus, status];
});

const bold = ui.commands.get('bold');
const boldEnabled: boolean = bold.getState().enabled;
const boldActive: boolean = bold.getState().active;
const stopObservingBold: () => void = bold.observe((commandState) => void commandState.enabled);
const boldExecution: Promise<unknown> = ui.commands.executeAsync('bold');

new SuperDoc({
  selector: '#editor',
  onReady: ({ superdoc: readySuperDoc }) => {
    const readyUi: BorrowedSuperDocUI = readySuperDoc.ui;
    const readyBoldEnabled: boolean = readyUi.commands.get('bold').getState().enabled;
    void readyBoldEnabled;
  },
});

declare const document: Document;
declare const awareness: AwarenessState;
declare const searchMatch: SearchMatch;
declare const viewportMetrics: SuperDocViewportMetrics;
declare const zoomState: SuperDocZoomState;
declare const readyPayload: SuperDocReadyPayload;
declare const extension: SuperDocExtension;
declare const extensionContext: SuperDocExtensionContext;
declare const visibleRange: SuperDocVisibleRange;
declare const surfaceRequest: SurfaceRequest;
declare const upgradeOptions: UpgradeToCollaborationOptions;

const searchHighlights: SuperDocExtension = defineSuperDocExtension({
  id: 'acme.search',
  activate(ctx) {
    const visualApi: SuperDocVisualApi = ctx.visuals;
    const options: SuperDocVisualOptions = { className: 'acme-hl', data: { source: 'search' }, scope: 'text' };
    const highlights: SuperDocVisualHandle = visualApi.highlight('matches', options);

    ctx.commands.register({
      id: 'acme.search.refresh',
      async execute({ doc }) {
        const result = await doc.query.match({ select: { type: 'text', pattern: 'ACME' } });
        const targets: SuperDocVisualTarget[] = result.items.map((item) => item.target);
        highlights.replace(targets);
        highlights.add([{ target: result.items[0]!.target, className: 'acme-hl-strong' }]);
      },
    });

    ctx.onMutation({ affects: ['text'] }, () => highlights.invalidate());

    ctx.decorations.register({
      id: 'acme.search.lowlevel',
      provide: ({ visible }) =>
        ctx.anchors
          .collection('acme.search.lowlevel')
          .visibleIn(visible)
          .map((anchor) => ({ type: 'text', anchor, className: 'acme-hl' })),
    });
  },
});

void [
  _SuperDoc,
  _mountBySelector,
  _mountByElement,
  _nestedSelectorRejectsElement,
  _blankDocument,
  _createTheme,
  _buildTheme,
  _defineExtension,
  _getFileObject,
  _compareVersions,
  _BlankDOCX,
  _mimeTypes,
  documentMode,
  exportParams,
  state,
  viewingVisibility,
  ui,
  stopObservingComments,
  boldEnabled,
  boldActive,
  stopObservingBold,
  boldExecution,
  document,
  awareness,
  searchMatch,
  viewportMetrics,
  zoomState,
  readyPayload,
  extension,
  extensionContext,
  visibleRange,
  surfaceRequest,
  upgradeOptions,
  searchHighlights,
];
