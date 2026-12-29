import type {
  SuperDocUI,
  CommentsHandle,
  CommentInfo,
  DocumentHandle,
  TrackChangesHandle,
  TrackChangesItem,
  ContentControlsHandle,
  ContentControlsSlice,
  ContentControlClickPayload,
  ContentControlRef,
  ContentControlFocusResult,
  ContentControlHighlightResult,
  MetadataHandle,
  SelectionHandle,
  SelectionInfo,
  SelectionTarget,
  StylesHandle,
  StylesUpdateToMatchSelectionInput,
  ActiveParagraphStyle,
  StyleCatalogItem,
  StylesGetCatalogResult,
  ContentControlInfo,
  ContentControlTarget,
  CommentAnchorCapture,
  WorkflowActionResult,
  WorkflowScrollResult,
  ScrollIntoViewOutput,
  ViewportRect,
  ViewportRectResult,
  WorkflowReceipt,
  CommandExecutionResult,
  SuperDocUIReason,
} from 'superdoc/ui';
import type { ExportParams } from 'superdoc';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AssertEqual<A, B> = Equal<A, B> extends true ? true : never;

declare const ui: SuperDocUI;

const comments: CommentsHandle = ui.comments;
const _commentsList: AssertEqual<ReturnType<CommentsHandle['list']>, readonly CommentInfo[]> = true;
const _commentGetById: AssertEqual<ReturnType<CommentsHandle['getById']>, CommentInfo | null> = true;
const _createFromSelection: AssertEqual<ReturnType<CommentsHandle['createFromSelection']>, WorkflowReceipt> = true;
const _openComposerParams: AssertEqual<Parameters<CommentsHandle['openComposer']>, []> = true;
const _openComposer: AssertEqual<ReturnType<CommentsHandle['openComposer']>, Promise<WorkflowActionResult>> = true;
const _closeComposerParams: AssertEqual<Parameters<CommentsHandle['closeComposer']>, []> = true;
const _closeComposer: AssertEqual<ReturnType<CommentsHandle['closeComposer']>, void> = true;
const _commentEdit: AssertEqual<
  Parameters<CommentsHandle['edit']>,
  [commentId: string, input: { text: string }]
> = true;
const _commentEditReturn: AssertEqual<ReturnType<CommentsHandle['edit']>, WorkflowReceipt> = true;
const _delete: AssertEqual<ReturnType<CommentsHandle['delete']>, WorkflowReceipt> = true;
const _commentSetActive: AssertEqual<ReturnType<CommentsHandle['setActive']>, boolean> = true;
const _commentScrollTo: AssertEqual<ReturnType<CommentsHandle['scrollTo']>, Promise<WorkflowScrollResult>> = true;
const _commentActiveId: AssertEqual<ReturnType<CommentsHandle['getSnapshot']>['activeId'], string | null> = true;
const minimalCapture: CommentAnchorCapture = { target: null };
void comments.list();
void comments.getById('c-1');
void comments.createFromCapture(minimalCapture, { text: 'note' });
void comments.createFromSelection({ text: 'note' });
void comments.openComposer().then((r) => {
  r.ok satisfies boolean;
  r.reason satisfies SuperDocUIReason | undefined;
});
comments.closeComposer();
void comments.edit('c-1', { text: 'corrected note' });
void comments.delete('c-1');
const _commentsSetActiveAccepted: boolean = comments.setActive('c-1');
const _commentsSetActiveCleared: boolean = comments.setActive(null);
const _commentScrollAsV1: Promise<ScrollIntoViewOutput> = comments.scrollTo('c-1');
void comments.scrollTo('c-1').then((r) => {
  r.success satisfies boolean;
  r.ok satisfies boolean;
  r.reason satisfies SuperDocUIReason | (string & {}) | undefined;
});

const trackChanges: TrackChangesHandle = ui.trackChanges;
const _trackChangesList: AssertEqual<ReturnType<TrackChangesHandle['list']>, readonly TrackChangesItem[]> = true;
const _trackChangesListLabel: AssertEqual<TrackChangesItem['listLabel'], string | undefined> = true;
const _accept: AssertEqual<ReturnType<TrackChangesHandle['accept']>, CommandExecutionResult> = true;
const _acceptAsync: AssertEqual<ReturnType<TrackChangesHandle['acceptAsync']>, Promise<CommandExecutionResult>> = true;
const _reject: AssertEqual<ReturnType<TrackChangesHandle['reject']>, CommandExecutionResult> = true;
const _rejectAsync: AssertEqual<ReturnType<TrackChangesHandle['rejectAsync']>, Promise<CommandExecutionResult>> = true;
const _acceptAll: AssertEqual<ReturnType<TrackChangesHandle['acceptAll']>, CommandExecutionResult> = true;
const _acceptAllAsync: AssertEqual<
  ReturnType<TrackChangesHandle['acceptAllAsync']>,
  Promise<CommandExecutionResult>
> = true;
const _rejectAll: AssertEqual<ReturnType<TrackChangesHandle['rejectAll']>, CommandExecutionResult> = true;
const _rejectAllAsync: AssertEqual<
  ReturnType<TrackChangesHandle['rejectAllAsync']>,
  Promise<CommandExecutionResult>
> = true;
const _next: AssertEqual<ReturnType<TrackChangesHandle['next']>, string | null> = true;
const _previous: AssertEqual<ReturnType<TrackChangesHandle['previous']>, string | null> = true;
const _navigateNext: AssertEqual<ReturnType<TrackChangesHandle['navigateNext']>, Promise<ScrollIntoViewOutput>> = true;
const _navigatePrevious: AssertEqual<
  ReturnType<TrackChangesHandle['navigatePrevious']>,
  Promise<ScrollIntoViewOutput>
> = true;
const _tcSetActive: AssertEqual<ReturnType<TrackChangesHandle['setActive']>, boolean> = true;
const _tcScrollTo: AssertEqual<ReturnType<TrackChangesHandle['scrollTo']>, Promise<WorkflowScrollResult>> = true;
void trackChanges.list();
void trackChanges.accept('tc-1');
void trackChanges.acceptAsync('tc-1');
void trackChanges.reject('tc-1');
void trackChanges.rejectAsync('tc-1');
void trackChanges.acceptAsync({ id: 'tc-footnote', story: { kind: 'story', storyType: 'footnote', noteId: 'fn-1' } });
void trackChanges.acceptAll();
void trackChanges.acceptAllAsync();
void trackChanges.rejectAll();
void trackChanges.rejectAllAsync();
const navResult: string | null = trackChanges.next();
void navResult;
void trackChanges.navigateNext();
void trackChanges.navigatePrevious();
const _tcSetActiveAccepted: boolean = trackChanges.setActive('tc-1');
const _tcScrollAsV1: Promise<ScrollIntoViewOutput> = trackChanges.scrollTo('tc-1');
const _tcSetActiveStory: boolean = trackChanges.setActive({ id: 'tc-1', story: { kind: 'story' } });
void trackChanges.scrollTo({ id: 'tc-1', story: { kind: 'story' } });
void _tcSetActiveStory;
void _tcSetActiveAccepted;

const contentControls: ContentControlsHandle = ui.contentControls;
const _ccList: AssertEqual<ReturnType<ContentControlsHandle['list']>, readonly ContentControlInfo[]> = true;
const _ccGetById: AssertEqual<ReturnType<ContentControlsHandle['getById']>, ContentControlInfo | null> = true;
const _ccGetRect: AssertEqual<ReturnType<ContentControlsHandle['getRect']>, ViewportRectResult> = true;
const _ccScrollIntoView: AssertEqual<
  ReturnType<ContentControlsHandle['scrollIntoView']>,
  Promise<ScrollIntoViewOutput>
> = true;
const _ccFocus: AssertEqual<ReturnType<ContentControlsHandle['focus']>, Promise<ContentControlFocusResult>> = true;
const _ccHighlight: AssertEqual<
  ReturnType<ContentControlsHandle['highlight']>,
  Promise<ContentControlHighlightResult>
> = true;
const _ccHighlightInput: AssertEqual<Parameters<ContentControlsHandle['highlight']>, [input: { id: string }]> = true;
const _ccClearHighlight: AssertEqual<ReturnType<ContentControlsHandle['clearHighlight']>, void> = true;
const _ccClearHighlightInput: AssertEqual<Parameters<ContentControlsHandle['clearHighlight']>, []> = true;
void contentControls.highlight({ id: 'cc-1' });
contentControls.clearHighlight();
// @ts-expect-error Appearance is configured through inherited CSS variables.
void contentControls.highlight({ id: 'cc-1', color: 'green' });
// @ts-expect-error A control id is required.
void contentControls.highlight({});
void _ccHighlight;
void _ccHighlightInput;
void _ccClearHighlight;
void _ccClearHighlightInput;
void contentControls.list();
const _ccSnapshotFromGet: ContentControlsSlice = contentControls.get();
const _ccFromMainGet: ContentControlInfo | null = contentControls.get({ id: 'cc-1' });
void contentControls.getById('cc-1');
void contentControls.getRect({ id: 'cc-1' });
void contentControls.scrollIntoView({ id: 'cc-1' });
void contentControls.focus({ id: 'cc-1' });
const _ccObserveActivePath: AssertEqual<
  Parameters<ContentControlsHandle['observeActivePath']>,
  Parameters<ContentControlsHandle['observe']>
> = true;
const _ccObserveActivePathReturn: AssertEqual<
  ReturnType<ContentControlsHandle['observeActivePath']>,
  () => void
> = true;
const _ccObserveReturn: AssertEqual<ReturnType<ContentControlsHandle['observe']>, () => void> = true;
const stopActivePath = contentControls.observeActivePath(() => undefined);
stopActivePath();
void [_ccObserveActivePath, _ccObserveActivePathReturn, _ccObserveReturn];
const _ccOnClick: AssertEqual<
  Parameters<ContentControlsHandle['onClick']>,
  [listener: (payload: ContentControlClickPayload) => void]
> = true;
const _ccOnClickReturn: AssertEqual<ReturnType<ContentControlsHandle['onClick']>, () => void> = true;
const _ccClickTarget: AssertEqual<ContentControlClickPayload['target'], ContentControlRef> = true;
const stopClicks = contentControls.onClick(({ target, source }) => {
  target.id satisfies string;
  target.controlType satisfies ContentControlRef['controlType'];
  target.scope satisfies 'inline' | 'block';
  source satisfies 'pointer';
});
stopClicks();
// @ts-expect-error A click listener is required; the handle never raises clicks.
void contentControls.onClick();
void [_ccOnClick, _ccOnClickReturn, _ccClickTarget];
const _ccItems: AssertEqual<ReturnType<ContentControlsHandle['getSnapshot']>['items'], readonly ContentControlInfo[]> =
  true;

const metadata: MetadataHandle = ui.metadata;
const _metaScrollIntoView: AssertEqual<
  ReturnType<MetadataHandle['scrollIntoView']>,
  Promise<ScrollIntoViewOutput>
> = true;
void metadata.getRect({ id: 'cite-001' });
void metadata.scrollIntoView({ id: 'cite-001' });

const selection: SelectionHandle = ui.selection;
const releaseImageToolbar: () => void = selection.registerExternalToolbar(globalThis.document.createElement('div'));
const selectedImageId: string | undefined = selection.getSnapshot().selectedImage?.sdImageId;
selection.observe(({ selectedImage }) => {
  selectedImage?.sdImageId satisfies string | undefined;
});
releaseImageToolbar();
void selectedImageId;
const _selectionCurrent: AssertEqual<ReturnType<SelectionHandle['current']>, SelectionInfo | null> = true;
const _selectionApplyAndWaitInput: AssertEqual<
  Parameters<SelectionHandle['applyAndWait']>,
  [target: SelectionTarget]
> = true;
const _selectionApplyAndWaitResult: AssertEqual<
  ReturnType<SelectionHandle['applyAndWait']>,
  Promise<WorkflowActionResult>
> = true;
void selection.applyAndWait({
  kind: 'selection',
  start: { kind: 'text', blockId: 'p', offset: 0 },
  end: { kind: 'text', blockId: 'p', offset: 0 },
});
const _getRects: AssertEqual<ReturnType<SelectionHandle['getRects']>, readonly ViewportRect[]> = true;
const _placeAroundContentControlInput: AssertEqual<
  Parameters<SelectionHandle['placeAroundContentControl']>,
  [input: { target: ContentControlTarget & { kind: 'inline' }; edge: 'before' | 'after' }]
> = true;
const _placeAroundContentControlResult: AssertEqual<
  ReturnType<SelectionHandle['placeAroundContentControl']>,
  Promise<WorkflowActionResult>
> = true;
void selection.placeAroundContentControl({
  target: { kind: 'inline', nodeType: 'sdt', nodeId: 'token' },
  edge: 'after',
});
void selection.placeAroundContentControl({
  // @ts-expect-error Outside caret placement only addresses an inline control.
  target: { kind: 'block', nodeType: 'sdt', nodeId: 'token' },
  edge: 'after',
});
void selection.placeAroundContentControl({
  target: { kind: 'inline', nodeType: 'sdt', nodeId: 'token' },
  // @ts-expect-error Only before and after are valid edges.
  edge: 'middle',
});
void selection.current();
void selection.getRects();
void selection.getRects({ relativeTo: undefined as unknown as HTMLElement });

const styles: StylesHandle = ui.styles;
const _stylesCatalog: AssertEqual<ReturnType<StylesHandle['getCatalog']>, StylesGetCatalogResult | null> = true;
const _stylesQuickGallery: AssertEqual<ReturnType<StylesHandle['getQuickGallery']>, readonly StyleCatalogItem[]> = true;
const _stylesActive: AssertEqual<ReturnType<StylesHandle['getActiveParagraphStyle']>, ActiveParagraphStyle> = true;
const _stylesSnapshotMixed: AssertEqual<ReturnType<StylesHandle['getSnapshot']>['mixedSelection'], boolean> = true;
const _stylesActiveId: AssertEqual<ActiveParagraphStyle['styleId'], string | null> = true;
void styles.getCatalog();
void styles.getQuickGallery();
void styles.getActiveParagraphStyle();
const _stylesUpdateParams: AssertEqual<
  Parameters<StylesHandle['updateToMatchSelection']>,
  [input?: StylesUpdateToMatchSelectionInput]
> = true;
const _stylesUpdateResult: AssertEqual<ReturnType<StylesHandle['updateToMatchSelection']>, WorkflowReceipt> = true;
const _stylesUpdateStyleId: AssertEqual<StylesUpdateToMatchSelectionInput['styleId'], string | undefined> = true;
void styles.updateToMatchSelection();
void styles.updateToMatchSelection({ styleId: 'Heading1' });
// @ts-expect-error styleId is a string
void styles.updateToMatchSelection({ styleId: 1 });

const document: DocumentHandle = ui.document;
const _documentGetText: AssertEqual<ReturnType<DocumentHandle['getText']>, string | null> = true;
const _documentExportParams: AssertEqual<Parameters<DocumentHandle['export']>, [input?: ExportParams]> = true;
const _documentExportResult: AssertEqual<ReturnType<DocumentHandle['export']>, Promise<Blob> | undefined> = true;
void document.getText();
void document.export({ exportType: ['docx'], triggerDownload: false });

const _wfReason: WorkflowActionResult['reason'] = 'host-capability-unavailable';

void [
  _createFromSelection,
  _openComposerParams,
  _openComposer,
  _closeComposerParams,
  _closeComposer,
  _commentEdit,
  _commentEditReturn,
  _delete,
  _commentsList,
  _commentGetById,
  _commentSetActive,
  _commentScrollTo,
  _commentScrollAsV1,
  _commentActiveId,
  _trackChangesList,
  _trackChangesListLabel,
  _acceptAll,
  _rejectAll,
  _next,
  _previous,
  _navigateNext,
  _navigatePrevious,
  _tcSetActive,
  _tcScrollTo,
  _tcScrollAsV1,
  _ccList,
  _ccGetById,
  _ccSnapshotFromGet,
  _ccFromMainGet,
  _ccItems,
  _ccGetRect,
  _ccScrollIntoView,
  _ccFocus,
  _metaScrollIntoView,
  _selectionCurrent,
  _getRects,
  _stylesCatalog,
  _stylesQuickGallery,
  _stylesActive,
  _stylesSnapshotMixed,
  _stylesActiveId,
  _documentGetText,
  _wfReason,
];
