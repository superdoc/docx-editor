import { groupMountedMixedParagraphReviewItems, mountedMixedParagraphDecision } from './mixed-paragraph-review.js';
import { PARAGRAPH_BATCH_MAX_TARGETS, PARAGRAPH_BATCH_MAX_EXPANDED_WRITES } from '@superdoc/document-api';
import { readViewportBatch } from './viewport-batch.js';
import { readBuiltInTrackedChangePermissionPolicy } from '../../core/collaboration/permissions.js';
import { beginInteraction, recordInteraction } from '../../internal/diagnostics/interaction-history.js';

import { shallowEqual } from './equality.js';
import { stepFontSize } from './font-size-steps.js';
import { fileToDataUri, isSupportedImageFile } from '../../internal/toolbar/image-upload.js';
import { createWatermarkController } from './watermark-controller.js';
import { superDocI18nOf } from '../../core/i18n/instance-i18n.js';
import { internalSurfaceOpenerOf, internalWatermarkSurfaceOf } from '../../core/internal-surface-opener.js';
import { FORMAT_PAINTER_SELECTION_READ_KEYS, selectionKey } from './format-painter-helpers.js';
import {
  getV2TrackedChangeMutationImpact,
  mutationCommittedEventChangedDocument,
  mutationCommittedEventChangedVisibleContent,
} from '../../helpers/v2-review-mutation-impact.js';
import { isV2EditableTextMutationEvent } from '../../helpers/v2-typing-mutation-event.js';
import { isSyntheticTrackedChangeCommentLaneItem } from '../../helpers/tracked-change-comment-lane.js';
import { ALL_BUILT_IN_COMMAND_IDS, getCommandDescriptor, type CommandDescriptor, type UiDocRoute } from './commands.js';
import type { ResolvedBlockListState } from './paragraph-command-reads.js';
import { SUPERDOC_UI_REASONS, type SuperDocUIReason } from './reasons.js';
import { remoteChangeRecordsOf, remoteDocumentChange } from './document-change-records.js';
import type { ChangeRecord } from '@superdoc/document-api';
import type {
  CommandHandle,
  CommandExecutionResult,
  CommandState,
  CommandsHandle,
  FormatPainterHandle,
  CommentInfo,
  CommentsHandle,
  CommentsSlice,
  CommentsLayoutState,
  ContextMenuItem,
  ContentControlInfo,
  BookmarksHandle,
  BookmarkAddress,
  ContentControlsSlice,
  ContextMenuHandle,
  CustomCommandContext,
  CustomCommandHandle,
  CustomCommandRegistration,
  CustomCommandRegistrationResult,
  DocumentHandle,
  DocumentSlice,
  DocumentVersion,
  SuperDocDocumentChange,
  EqualityFn,
  FontsHandle,
  FontsSlice,
  SelectionInfo,
  SelectionHandle,
  SelectionSlice,
  SliceStatus,
  ReviewAnalysisProgress,
  SelectorFn,
  SelectionCapture,
  SelectionRestoreResult,
  SelectionTarget,
  ScrollIntoViewInput,
  ScrollIntoViewOutput,
  TextAddress,
  TextTarget,
  SnapshotSubscribable,
  Subscribable,
  SuperDocUI,
  SuperDocUIOptions,
  SuperDocUIScope,
  SuperDocUIState,
  TablesHandle,
  TableContextInfo,
  ToolbarHandle,
  TrackChangeInfo,
  TrackChangePointHit,
  TrackChangesHandle,
  TrackChangesItem,
  TrackChangesSlice,
  ViewportContext,
  ViewportGetRectInput,
  MetadataHandle,
  Receipt,
  SuperDocUIFailureReceipt,
  SuperDocUIReceipt,
  ViewportHandle,
  DecorationsHandle,
  DecorationPointerEvent,
  ViewportRect,
  ViewportRectResult,
  WorkflowActionResult,
  WorkflowReceipt,
  WorkflowScrollResult,
  ZoomHandle,
  ZoomSlice,
  HistoryHandle,
  HistorySlice,
} from './types.js';
import { collectDecorationProvidersFromChain } from './entity-at.js';

import {
  getParagraphInlineDirection,
  trackedChangeListPresentation,
  translateTrackedChangeLabel,
} from '@superdoc/contracts';
import type { SuperDocStringLookup } from '../../core/i18n/create-i18n.js';
import { isPlainObject } from '../../helpers/object-guards.js';
import { isFiniteNumber } from '../../helpers/is-finite-number.js';
import type { SurfaceHandle } from '../../core/types/index.js';
import { readRecord, type AnyFn, type LooseRecord } from './loose-record.js';
import {
  CLEAR_INLINE_PATCH,
  EFFECTIVE_MARK_KEYS,
  TRACKED_CLEAR_INLINE_PATCH,
  buildInlineFormatInput,
  collectProjectionTextBlocks,
  inlineFormatMethod,
  isProjectedInlineSelectionValueKey,
  normalizeLayoutFontFamily,
  normalizeLayoutFontSizePt,
  normalizeOptimisticInlineSelectionValue,
  pickSelectionTextQueryItem,
  projectInlineValuesFromQueryItem,
  projectionBlockMatchesId,
  projectionRunSelectionLength,
  readEffectiveInlineUniformityStates,
  selectionEffectiveUniformitySignature,
  selectionInlineValueSignature,
  selectionStoryLocator,
  selectionTextSegments,
  type EffectiveInlineUniformityState,
  type EffectiveMarkKey,
  type EffectiveMarkValues,
  type OptimisticInlineSelectionValue,
  type OptimisticInlineToggle,
  type OptimisticParagraphAlignment,
  type PendingInlineToggleMutation,
  type ProjectedInlineSelectionValueKey,
  type ProjectedInlineSelectionValues,
} from './inline-values.js';
import type { FormatPainterMode, FormatPainterSnapshot, FormatPainterState } from './format-painter-state.js';
import {
  MIRRORED_EDIT_COMMAND_IDS,
  coerceSuperDocUIReason,
  combineCommandResults,
  commandIsActive,
  commandResultFromOperationResult,
  commandResultSucceeded,
  failedReceipt,
  hasAbortedFlag,
  hostMethod,
  isPromiseLike,
  isSuccessfulReceipt,
  listToggleKind,
  normalizeCommandState,
  normalizeCommentComposerResult,
  normalizeHostSelectionApplyResult,
  partialLinkEditFailure,
  presetFromToolbarStyleKey,
  rectFailure,
  rectResult,
  relativizeRects,
  resolveDocOperation,
  safeCall,
  trackDecisionCommand,
} from './command-results.js';
import { buildTableCommandInput, readMergeRange, type ResolvedTableContext } from './block-commands.js';
import {
  entityRowMatchesRequest,
  isHostGeometryTarget,
  readEntityId,
  readEntityRequestStory,
  readEntityStory,
  readEntityTarget,
  readMoveSideTarget,
  readTrackedChangeMoveSide,
  readTrackedChangeNavigationTarget,
  storyLocatorSignature,
  trackedChangeMoveSidesById,
  type TrackedChangeMoveSide,
} from './entity-rows.js';
import {
  acquireSharedUiTrackedChangesCatalog,
  registerUiTrackedChangesCatalogRead,
  releaseSharedUiTrackedChangesCatalog,
} from './shared-tracked-changes-catalog.js';
import {
  buildStoryScopedTrackedChangeIdContext,
  buildTrackedChangeIdContext,
  isNonCollapsedHostSelection,
  readCollapsedHostTrackChangeId,
  resolveActiveCommentId,
  resolveSelectionActiveChangeId,
  trackChangesItemPayload,
  trackedChangeOwnedByCurrentUser,
  type SelectionTrackDecisionPlan,
} from './tracked-change-ids.js';
import { emitUiBenchTiming, readUiBenchRuntime, uiBenchNowMs } from './ui-bench-timing.js';
import { createAsyncReadCache, type AsyncReadEntry } from './async-read-cache.js';
import { COMMENTS_CATALOG_PART_URIS, combineStatus } from './heavy-read-policy.js';
import { createHeavyReadGate, HEAVY_READ_IDLE_POLL_MS, type DirectoryFamily } from './heavy-read-gate.js';
import {
  EMPTY_SELECTION,
  canProbeEverySelectedBlock,
  capturedTableCellTarget,
  collapsedTextAddressFromSelection,
  collapsedTextAddressFromTarget,
  createLocationAt,
  hyperlinkAddressToSelectionTarget,
  hyperlinkTargetFromHref,
  isHeaderFooterCaret,
  listsBlockTarget,
  paragraphTarget,
  resolveInlineSelectionTarget,
  selectionTouchesDeletedText,
  selectionBlockIds,
  selectionCellParagraphScope,
  selectionBlockRange,
  selectionStory,
  selectionTargetForRestore,
  selectionTextAddresses,
  selectionTargetFromTextTarget,
  textAddressesFromTarget,
  textTargetSegments,
  type CellSelectionCapture,
  type TextSelectionTarget,
} from './selection-targets.js';
import {
  DEFAULT_FONT_SIZE_OPTIONS,
  composeFontFamilyOptions,
  normalizeDocumentFontOptions,
  normalizePickerFontOptions,
} from './font-options.js';
import { HOST_EVENTS } from './host-events.js';
import { createContentControlsHandle } from './content-controls-handle.js';
import { createSearchHandle } from './search-handle.js';
import { createDocumentPolicy } from './document-policy.js';
import { createViewportPointQueries } from './viewport-point-queries.js';
import { createStyleReads, createStylesHandle, documentDefaultParagraphStyleId } from './styles-handle.js';
import { schedulePostFrame } from './post-frame.js';
import { getCommentComposerBridge } from '../../helpers/comment-composer-bridge.js';

type FirstPartyCommandMutation = {
  selectionReader?: {
    capture: () => { read: () => Promise<unknown>; isCurrent: (info: unknown) => boolean } | null;
  };
  supports: (memberPath: string) => boolean;
  run: (memberPath: string, args: readonly unknown[]) => unknown;
  runListApply: (input: unknown) => Promise<unknown>;
};

const firstPartyCommandMutations = new WeakMap<object, WeakMap<object, FirstPartyCommandMutation>>();
const controllerRegistries: WeakMap<object, unknown>[] = [];

function controllerRegistry<V>(): WeakMap<object, V> {
  const registry = new WeakMap<object, V>();
  controllerRegistries.push(registry);
  return registry;
}

function releaseControllerRegistries(ui: object): void {
  for (const registry of controllerRegistries) registry.delete(ui);
}

const firstPartyCommandExecutors =
  controllerRegistry<(id: string, payload?: unknown, requireEnabled?: boolean) => Promise<CommandExecutionResult>>();

export function registerFirstPartyCommandMutation(
  superdoc: object,
  host: object,
  mutation: FirstPartyCommandMutation,
): void {
  let hosts = firstPartyCommandMutations.get(superdoc);
  if (!hosts) {
    hosts = new WeakMap();
    firstPartyCommandMutations.set(superdoc, hosts);
  }
  hosts.set(host, mutation);
}

const firstPartyPageNumberReaders = controllerRegistry<() => Promise<unknown>>();

/**
 * Read the page numbers of the caret's section for the built-in popover. Resolves
 * null when the controller has no page-number support or no section yet.
 */
export function readFirstPartyPageNumbers(ui: object): Promise<unknown> {
  return firstPartyPageNumberReaders.get(ui)?.() ?? Promise.resolve(null);
}

export function executeFirstPartyCommandAsync(
  ui: Pick<SuperDocUI, 'commands'>,
  id: string,
  payload?: unknown,
): Promise<CommandExecutionResult> {
  return firstPartyCommandExecutors.get(ui)?.(id, payload) ?? ui.commands.executeAsync(id, payload);
}

export function executeFirstPartyShortcutAsync(
  ui: object,
  id: string,
  payload?: unknown,
): Promise<CommandExecutionResult> {
  return firstPartyCommandExecutors.get(ui)?.(id, payload, true) ?? Promise.resolve(false);
}

type DocumentChangeFacts = Omit<SuperDocDocumentChange, 'documentEpoch' | 'seq'>;

function readNullableRecord(value: unknown): LooseRecord | null {
  return readRecord(value) ?? null;
}

function readTxId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function documentChangeScope(stories: unknown): SuperDocDocumentChange['scope'] {
  return Array.isArray(stories) && stories.length > 0
    ? { kind: 'known', stories: stories as Extract<SuperDocDocumentChange['scope'], { kind: 'known' }>['stories'] }
    : { kind: 'unknown' };
}

function documentChangeFromHostEvent(event: LooseRecord): DocumentChangeFacts | null {
  if (event.type !== 'mutation:committed') return null;
  if (event.origin === 'history') {
    const result = isPlainObject(event.result) ? event.result : null;
    if (!result || result.noop === true) return null;
    const history = isPlainObject(result.history) ? result.history : null;
    return {
      cause: event.direction === 'redo' ? 'redo' : 'undo',
      changeTag: null,
      txId: readTxId(history?.txId),
      scope: documentChangeScope(result.affectedStories),
    };
  }
  if (!mutationCommittedEventChangedDocument(event)) return null;
  const receipt = isPlainObject(event.receipt) ? event.receipt : {};
  return {
    cause: event.cause === 'user' ? 'user' : 'api',
    changeTag: typeof receipt.changeTag === 'string' ? receipt.changeTag : null,
    txId: readTxId(receipt.txId),
    scope: documentChangeScope(receipt.affectedStories),
  };
}

function projectTrackChangesItemFor(item: unknown, lookup: SuperDocStringLookup | undefined): TrackChangesItem | null {
  if (!isPlainObject(item)) return null;
  const change = isPlainObject(item.change) ? item.change : item;
  const listPresentation = trackedChangeListPresentation(change);
  const translatedListLabel =
    listPresentation && lookup ? translateTrackedChangeLabel(listPresentation.labelMessage, lookup) : undefined;
  const listLabel = translatedListLabel ?? listPresentation?.label;
  const projected: Record<string, unknown> = {
    ...item,
    id: item.id ?? change.id,
    change,
    ...(listLabel ? { listLabel } : {}),
  };
  return projected as unknown as TrackChangesItem;
}

function groupMountedControlReviewItems(items: readonly TrackChangesItem[]): readonly TrackChangesItem[] {
  if (!items.some((item) => typeof (item as unknown as LooseRecord).adjacentControlReviewTextId === 'string'))
    return items;
  const byId = new Map(items.map((item) => [item.id, item]));
  const groups = new Map<string, TrackChangesItem>();
  const children = new Set<string>();
  for (const item of items) {
    if (item.subtype !== 'content-control-insertion') continue;
    const textId = (item as unknown as LooseRecord).adjacentControlReviewTextId;
    if (typeof textId !== 'string' || children.has(textId)) continue;
    const text = byId.get(textId);
    if (text?.subtype !== 'text-insertion') continue;
    const insertedText = (item.insertedText ?? '') + (text.insertedText ?? '');
    groups.set(item.id, {
      ...item,
      insertedText,
      change: { ...item.change, insertedText },
      presentationGroup: { kind: 'adjacent-control-text-insertion', memberIds: [item.id, text.id] },
    });
    children.add(textId);
  }
  return groups.size
    ? items.filter((item) => !children.has(item.id)).map((item) => groups.get(item.id) ?? item)
    : items;
}

const FRAME_RECOMPUTE_FALLBACK_MS = 100;
const CONTROLLER_REVIEW_TARGET_ORIGIN = 'api';
const isRequestedReviewFocusOrigin = (origin: unknown): boolean =>
  origin === 'panel' || origin === CONTROLLER_REVIEW_TARGET_ORIGIN;
const DEFAULT_COMMENTS_LAYOUT_STATE: CommentsLayoutState = Object.freeze({
  requested: 'sidebar',
  effective: 'sidebar',
});

export function createSuperDocUI(options: SuperDocUIOptions): SuperDocUI {
  const superdoc = options.superdoc as unknown as LooseRecord;
  const projectTrackChangesItem = (item: unknown): TrackChangesItem | null =>
    projectTrackChangesItemFor(item, superDocI18nOf(superdoc)?.lookup);
  const optimisticInlineValues = new Map<ProjectedInlineSelectionValueKey, OptimisticInlineSelectionValue>();
  const optimisticInlineToggles = new Map<string, OptimisticInlineToggle>();
  let optimisticParagraphAlignment: OptimisticParagraphAlignment | null = null;
  let optimisticParagraphAlignmentGeneration = 0;
  const pendingInlineToggleMutations: PendingInlineToggleMutation[] = [];
  let lastOptimisticInlineSelectionSignature: string | null = null;
  let optimisticInlineToggleGeneration = 0;
  let inlineToggleMutationActive = false;
  let inlineToggleMutationIdle: Promise<void> = Promise.resolve();
  let resolveInlineToggleMutationIdle: (() => void) | null = null;

  let painter: FormatPainterState = {
    mode: 'idle',
    snapshot: null,
    sourceSelectionKey: null,
    lastClickAt: 0,
    pointerSelecting: false,
    keyboardSelecting: false,
  };
  const paintedInlineTargets = new WeakSet<object>();
  let painterCaptureEpoch = 0;
  let painterSettlement: Promise<boolean> = Promise.resolve(false);
  let painterMutation: Promise<void> = Promise.resolve();
  let painterSingleApplication: object | null = null;
  let painterCommandDoc: LooseRecord | null = null;
  const painterModeListeners = new Set<(mode: FormatPainterMode) => void>();
  let frozenProjectedValues: ProjectedInlineSelectionValues = {};
  let frozenProjectedValuesKey = '';
  let heldSettledInlineValues: { key: string; values: ProjectedInlineSelectionValues } | null = null;

  const getEditor = (): LooseRecord | null => readNullableRecord(superdoc?.activeEditor);

  const { resolveVisibleHost, pointHitElements, entityAt, positionAt, contextAt } = createViewportPointQueries({
    superdoc,
    getEditor,
    isDisposed: () => disposed,
    contentToken: () => contentToken(),
    computeSelection: () => computeSelection(),
    readPublicTrackChangeItems: () => trackChangesSub.get().items,
    readAllStoryTrackChanges: () => readAllStoryTrackChanges(),
    decorationOwnerForProvider: (providerId) => decorationOwnerForProvider(providerId),
  });

  const contextMenu: ContextMenuHandle = {
    open: (): WorkflowActionResult => {
      if (disposed) return { ok: false, reason: SUPERDOC_UI_REASONS.notReady };
      const editor = getEditor();
      if (!editor) return { ok: false, reason: SUPERDOC_UI_REASONS.notReady };
      const open = hostMethod(editor.contextMenu, 'open');
      if (!open) {
        return { ok: false, reason: SUPERDOC_UI_REASONS.operationUnavailable };
      }
      try {
        const result = open();
        if (isPlainObject(result) && result.ok === false) {
          return {
            ok: false,
            reason: coerceSuperDocUIReason(result.reason, SUPERDOC_UI_REASONS.operationUnavailable),
          };
        }
        return { ok: true };
      } catch {
        return { ok: false, reason: SUPERDOC_UI_REASONS.operationUnavailable };
      }
    },
    close: (): void => {
      if (disposed) return;
      const close = hostMethod(getEditor()?.contextMenu, 'close');
      if (!close) return;
      try {
        close();
      } catch {}
    },
    contextAt,
  };

  let firstPartyCommandDoc: LooseRecord | null | undefined;
  let imageSelectionSource: unknown = null;
  let detachImageSelection: (() => void) | null = null;
  let imageSelectionEnded = false;
  const externalToolbarLeases = new Set<{ element: HTMLElement; release: (() => void) | null }>();

  const bindExternalToolbar = (element: HTMLElement): (() => void) | null => {
    const release = hostMethod(imageSelectionSource, 'registerExternalToolbar')?.(element);
    return typeof release === 'function' ? () => release() : null;
  };

  const syncImageSelectionSource = (): void => {
    const next = getEditor()?.imageSelection ?? null;
    if (next === imageSelectionSource) return;
    detachImageSelection?.();
    detachImageSelection = null;
    for (const lease of externalToolbarLeases) {
      lease.release?.();
      lease.release = null;
    }
    imageSelectionSource = next;
    const off = hostMethod(next, 'subscribe')?.(() => recompute('image-selection'));
    if (typeof off === 'function') detachImageSelection = () => off();
    for (const lease of externalToolbarLeases) lease.release = bindExternalToolbar(lease.element);
  };

  const isSelectedImage = (value: unknown): value is NonNullable<SelectionSlice['selectedImage']> =>
    isPlainObject(value) && typeof value.sdImageId === 'string';

  const selectedImageSnapshot = (): SelectionSlice['selectedImage'] => {
    if (imageSelectionEnded) return null;
    const value = hostMethod(imageSelectionSource, 'getSnapshot')?.();
    if (isSelectedImage(value)) return value;
    return null;
  };

  const clearImageSelection = (): void => {
    hostMethod(imageSelectionSource, 'clear')?.();
  };

  const getDoc = (): LooseRecord | null =>
    firstPartyCommandDoc === undefined ? readNullableRecord(getEditor()?.doc) : firstPartyCommandDoc;

  const getV2TrackedChanges = (): LooseRecord | null => readNullableRecord(getEditor()?.v2TrackedChanges);

  const getV2ReviewWindowSource = (): LooseRecord | null => {
    const editor = getEditor();
    if (editor?.editorVersion !== 2) return null;
    const reviewWindow = editor.reviewWindow;
    return reviewWindow && typeof reviewWindow === 'object' ? (reviewWindow as LooseRecord) : null;
  };

  const getV2ReviewWindowSnapshot = (): LooseRecord | null => {
    const getSnapshot = hostMethod(getV2ReviewWindowSource(), 'getSnapshot');
    if (!getSnapshot) return null;
    const snapshot = safeCall<unknown>(() => getSnapshot(), null);
    return isPlainObject(snapshot) ? snapshot : null;
  };

  const hasV2ReviewWindowFeed = (): boolean => typeof getV2ReviewWindowSource()?.getSnapshot === 'function';

  const reviewWindowSliceStatus = (snapshot: LooseRecord | null): SliceStatus => {
    const status = snapshot?.status;
    return status === 'ready' || status === 'stale' ? status : 'pending';
  };
  const reviewWindowAnalysis = (snapshot: LooseRecord | null): ReviewAnalysisProgress | null => {
    const analysis = snapshot?.analysis;
    if (!isPlainObject(analysis)) return null;
    const done = analysis.done;
    const total = analysis.total;
    if (typeof done !== 'number' || typeof total !== 'number' || total <= 0) return null;
    return { done, total, stage: typeof analysis.stage === 'string' ? analysis.stage : null };
  };

  const getHost = (): LooseRecord | null => readNullableRecord(getEditor()?.host);

  const selectionHostSnapshots = new WeakMap<object, object>();
  const reviewWarmingSelections = new WeakSet<SelectionSlice>();
  const selectionInfoReviewWarming = (info: SelectionInfo): boolean => Reflect.get(info, 'reviewWarming') === true;
  let wholeTableParagraphSeed: {
    editor: LooseRecord;
    host: LooseRecord;
    doc: unknown;
    mount: unknown;
    lifetime: { readonly aborted: boolean };
    sourceToken: string;
    mode: string;
    info: SelectionInfo;
    nativeSelection: object | null;
  } | null = null;
  const readHostSelectionSnapshot = (): object | null => {
    const handles = safeCall<unknown>(() => hostMethod(getHost(), 'getHandles')?.() ?? null, null);
    const editing = isPlainObject(handles) ? handles.editing : undefined;
    const getSnapshot =
      hostMethod(isPlainObject(editing) ? editing.selection : undefined, 'getSnapshot') ??
      hostMethod(isPlainObject(handles) ? handles.selection : undefined, 'getSnapshot');
    if (!getSnapshot) return null;
    const snapshot = safeCall<unknown>(() => getSnapshot(), null);
    return readNullableRecord(snapshot);
  };

  const createFirstPartyCommandDoc = (): LooseRecord | null => {
    const editor = getEditor();
    const doc = editor?.doc as LooseRecord | null;
    if (editor?.editorVersion !== 2) return doc;
    const host = getHost();
    const mutation = host ? firstPartyCommandMutations.get(superdoc)?.get(host) : null;
    if (!doc || !host || !mutation) return null;
    const wrap = (source: LooseRecord, prefix: string): LooseRecord =>
      new Proxy(source, {
        get(target, key, receiver) {
          const value = Reflect.get(target, key, receiver);
          if (typeof key !== 'string') return value;
          const memberPath = prefix ? `${prefix}.${key}` : key;
          if (typeof value === 'function' && mutation.supports(memberPath)) {
            return (...args: unknown[]) => {
              if (getEditor() !== editor || getHost() !== host || editor.doc !== doc) return false;
              return mutation.run(memberPath, args);
            };
          }
          return value && (typeof value === 'object' || typeof value === 'function')
            ? wrap(value as LooseRecord, memberPath)
            : value;
        },
      });
    return wrap(doc, '');
  };

  const resolveActiveHeaderFooterSlot = (story: LooseRecord): LooseRecord | null => {
    if (story.storyType !== 'headerFooterPart' || typeof story.refId !== 'string') return null;
    const editor = getEditor();
    const host = getHost();
    const pageLayout = editor?.pageLayout ?? host?.pageLayout;
    if (!pageLayout || typeof pageLayout !== 'object') return null;
    const getActiveRulerContext = (pageLayout as LooseRecord).getActiveRulerContext;
    const resolveEditTarget = host?.resolveHeaderFooterEditTarget;
    if (typeof getActiveRulerContext !== 'function' || typeof resolveEditTarget !== 'function') return null;

    const active = safeCall<LooseRecord | null>(
      () => getActiveRulerContext.call(pageLayout) as LooseRecord | null,
      null,
    );
    if (!active || typeof active.pageIndex !== 'number') return null;

    for (const headerFooterKind of ['header', 'footer'] as const) {
      const resolved = safeCall<LooseRecord | null>(
        () => resolveEditTarget.call(host, { pageIndex: active.pageIndex, kind: headerFooterKind }) as LooseRecord,
        null,
      );
      if (
        resolved?.status !== 'ready' ||
        resolved.refId !== story.refId ||
        typeof resolved.sectionId !== 'string' ||
        !['default', 'first', 'even'].includes(String(resolved.slotVariant))
      ) {
        continue;
      }
      return {
        kind: 'story',
        storyType: 'headerFooterSlot',
        section: { kind: 'section', sectionId: resolved.sectionId },
        headerFooterKind,
        variant: resolved.slotVariant,
      };
    }
    return null;
  };

  const readPendingInlineFormat = (): LooseRecord | null => {
    const host = getHost();
    const fn = host?.getPendingInlineFormat;
    if (typeof fn !== 'function') return null;
    const pending = safeCall<LooseRecord | null>(() => fn.call(host), null);
    return readNullableRecord(pending);
  };

  const pendingInlineActive = (descriptor: CommandDescriptor): boolean | null => {
    const method = inlineFormatMethod(descriptor);
    if (!method) return null;
    const pending = readPendingInlineFormat();
    if (!pending || !(method in pending)) return null;
    const value = pending[method];
    if (descriptor.inline?.kind === 'toggle') return value === true;
    return value != null && value !== '';
  };

  const pendingInlineValueFor = (descriptor: CommandDescriptor): string | undefined => {
    const method = inlineFormatMethod(descriptor);
    if (!method) return undefined;
    const pending = readPendingInlineFormat();
    if (!pending || !(method in pending)) return undefined;
    const value = pending[method];
    if (typeof value === 'string' && value !== '') return value;
    if (isFiniteNumber(value)) return String(value);
    return undefined;
  };

  const setPendingInlineFormatOnHost = (method: string, value: boolean | string | number | null): void => {
    const host = getHost();
    const fn = host?.setPendingInlineFormat;
    if (typeof fn === 'function') safeCall(() => fn.call(host, method, value), undefined);
  };

  const clearPendingInlineFormatOnHost = (method?: string): void => {
    const host = getHost();
    const fn = host?.clearPendingInlineFormat;
    if (typeof fn === 'function') safeCall(() => fn.call(host, method), undefined);
  };

  const BOOLEAN_INLINE_FORMAT_METHODS: ReadonlySet<string> = new Set(['bold', 'italic', 'underline', 'strikethrough']);

  const reconcilePendingInlineFormat = (selection: SelectionSlice): void => {
    const pending = readPendingInlineFormat();
    if (!pending) return;
    const activeMarks = Array.isArray(selection.activeMarks) ? (selection.activeMarks as string[]) : [];
    let projected: ProjectedInlineSelectionValues | null = null;
    for (const method of Object.keys(pending)) {
      const value = pending[method];
      let matched: boolean;
      if (BOOLEAN_INLINE_FORMAT_METHODS.has(method)) {
        if (value === false) continue;
        matched = activeMarks.includes(method) === (value === true);
      } else if (isProjectedInlineSelectionValueKey(method)) {
        if (value == null) continue;
        if (!projected) projected = projectSelectionInlineValues(selection);
        const current = projected[method];
        matched = current === value;
      } else {
        matched = false;
      }
      if (matched) clearPendingInlineFormatOnHost(method);
    }
  };

  const getEditCommands = (): LooseRecord | null => {
    const editor = getEditor();
    const editCommands = editor?.editCommands;
    return editCommands && typeof editCommands === 'object' ? (editCommands as LooseRecord) : null;
  };

  let editCommandReadScope: { source: LooseRecord | null; snapshot: unknown; read: boolean } | null = null;

  const readEditCommandSnapshot = (): unknown => {
    const source = getEditCommands();
    const getSnapshot = hostMethod(source, 'getSnapshot');
    if (!getSnapshot) return null;
    const scope = editCommandReadScope;
    const snap = scope?.read && scope.source === source ? scope.snapshot : safeCall<unknown>(() => getSnapshot(), null);
    if (scope) {
      scope.source = source;
      scope.snapshot = snap;
      scope.read = true;
    }
    return snap;
  };

  const readEditCommandStateEntry = (commandId: string): LooseRecord | null => {
    const snap = readEditCommandSnapshot();
    const commands = isPlainObject(snap) ? snap.commands : undefined;
    const entry = isPlainObject(commands) ? commands[commandId] : undefined;
    return isPlainObject(entry) ? entry : null;
  };

  const readListApplyStateEntry = (): LooseRecord | null => {
    return readEditCommandStateEntry('lists.apply');
  };

  const readListActiveSeed = (entry: LooseRecord | null): 'bullet' | 'ordered' | null => {
    const seed = (entry?.value as LooseRecord | undefined)?.seed;
    return seed === 'bullet' || seed === 'ordered' ? seed : null;
  };

  const readMirroredEditCommandStateEntry = (commandId: string): LooseRecord | null => {
    const mirrored = (MIRRORED_EDIT_COMMAND_IDS as Record<string, string | undefined>)[commandId];
    return mirrored ? readEditCommandStateEntry(mirrored) : null;
  };

  const readHostTableContext = (): LooseRecord | null => {
    const getTableContext = hostMethod(getHost(), 'getTableContext');
    if (!getTableContext) return null;
    const snapshot = safeCall<unknown>(() => getTableContext(), null);
    return isPlainObject(snapshot) ? snapshot : null;
  };

  const resolveTableContext = (): ResolvedTableContext | null => {
    const snapshot = readHostTableContext();
    if (!snapshot || snapshot.inTable !== true || (snapshot.status && snapshot.status !== 'ready')) return null;
    const table = snapshot.table as LooseRecord | undefined;
    const tableNodeId = typeof table?.nodeId === 'string' && table.nodeId.length > 0 ? table.nodeId : null;
    if (!tableNodeId) return null;
    const row = snapshot.row as LooseRecord | undefined;
    const column = snapshot.column as LooseRecord | undefined;
    const cell = snapshot.cell as LooseRecord | undefined;
    const rowIndex = typeof row?.index === 'number' && Number.isInteger(row.index) ? row.index : null;
    const columnIndex = typeof column?.index === 'number' && Number.isInteger(column.index) ? column.index : null;
    if (rowIndex == null || columnIndex == null) return null;
    const cellNodeId = typeof cell?.nodeId === 'string' && cell.nodeId.length > 0 ? cell.nodeId : null;
    const range = snapshot.cellRange as LooseRecord | undefined;
    const mergeRange = readMergeRange(range);
    const metadata = snapshot.tableSelection as SelectionInfo['tableSelection'];
    const canMerge = metadata == null || (metadata.selectionMode === 'cells' && metadata.isRectangular === true);
    const selected = metadata?.cells?.find((selected) => selected.nodeId === cellNodeId);
    let splitCellRows: ResolvedTableContext['splitCellRows'] = 1;
    if (selected && selected.rowspan > 1) {
      if (selected.rowspan !== 2 || selected.colspan !== 1) splitCellRows = null;
      else if (readDocumentMode() !== 'suggesting') splitCellRows = 2;
    }
    return { tableNodeId, rowIndex, columnIndex, cellNodeId, mergeRange, canMerge, splitCellRows };
  };

  const customCommands = new Map<string, CustomCommandRegistration>();

  let explicitActiveCommentId: string | null = null;
  type ExplicitActiveChange = { id: string; story?: unknown; paintedEntityId?: string };
  let explicitActiveChange: ExplicitActiveChange | null = null;
  let explicitActiveChangeRevision = 0;
  let queuedTrackChangeNavigationInvalidation = 0;
  let trackChangeRevealInvalidation = 0;
  const pendingTrackChangeRevealFocuses = new Set<ExplicitActiveChange>();
  const explicitActiveChangesEqual = (
    left: ExplicitActiveChange | null,
    right: ExplicitActiveChange | null,
  ): boolean => {
    if (left === right) return true;
    if (!left || !right) return false;
    return (
      left.id === right.id &&
      left.paintedEntityId === right.paintedEntityId &&
      storyLocatorSignature(left.story) === storyLocatorSignature(right.story)
    );
  };
  const hasPendingTrackChangeRevealFocus = (focus: ExplicitActiveChange): boolean =>
    Array.from(pendingTrackChangeRevealFocuses).some((pendingFocus) => explicitActiveChangesEqual(pendingFocus, focus));
  const mirrorReviewFocusToHost = (
    entityType: 'comment' | 'trackedChange',
    next: { id: string; paintedEntityId?: string; story?: unknown } | null,
  ): void => {
    const readHandles = hostMethod(getHost(), 'getHandles');
    if (!readHandles) return;
    const handles = safeCall<unknown>(() => readHandles(), null);
    if (!isPlainObject(handles)) return;
    const review = handles.review;

    if (next) {
      const setActiveReviewTarget = hostMethod(review, 'setActiveReviewTarget');
      if (!setActiveReviewTarget) return;
      const layout = isPlainObject(handles.layout) ? handles.layout : undefined;
      safeCall(
        () =>
          setActiveReviewTarget({
            entityType,
            entityId: next.id,
            ...(next.paintedEntityId ? { paintedEntityId: next.paintedEntityId } : {}),
            origin: CONTROLLER_REVIEW_TARGET_ORIGIN,
            layoutEpoch: typeof layout?.generation === 'number' ? layout.generation : 0,
            ...(entityType === 'trackedChange' ? { story: next.story ?? { kind: 'story', storyType: 'body' } } : {}),
          }),
        null,
      );
      return;
    }

    const getActiveReviewTarget = hostMethod(review, 'getActiveReviewTarget');
    const clearActiveReviewTarget = hostMethod(review, 'clearActiveReviewTarget');
    if (!getActiveReviewTarget || !clearActiveReviewTarget) return;
    const activeTarget = safeCall<unknown>(() => getActiveReviewTarget(), null);
    if (isPlainObject(activeTarget) && activeTarget.entityType === entityType) {
      safeCall(() => clearActiveReviewTarget(), undefined);
    }
  };
  const mirrorTrackedChangeFocusToHost = (next: ExplicitActiveChange | null): void =>
    mirrorReviewFocusToHost('trackedChange', next);
  type ReviewFocus = { change: ExplicitActiveChange | null; commentId: string | null };
  const readReviewFocus = (): ReviewFocus => ({ change: explicitActiveChange, commentId: explicitActiveCommentId });
  const restoreReviewFocus = (previous: ReviewFocus): void => {
    setExplicitActiveChange(previous.change, { invalidateQueuedNavigation: false });
    explicitActiveCommentId = previous.commentId;
    if (previous.commentId) mirrorReviewFocusToHost('comment', { id: previous.commentId });
    else mirrorTrackedChangeFocusToHost(previous.change);
  };
  const setExplicitActiveChange = (
    next: ExplicitActiveChange | null,
    options?: { invalidateQueuedNavigation?: boolean },
  ): void => {
    explicitActiveChange = next;
    if (next) explicitActiveCommentId = null;
    explicitActiveChangeRevision += 1;
    trackChangeRevealInvalidation += 1;
    if (options?.invalidateQueuedNavigation !== false) {
      queuedTrackChangeNavigationInvalidation += 1;
    }
  };

  const listeners = new Set<(state: SuperDocUIState) => void>();
  let state!: SuperDocUIState;
  let disposed = false;
  let controllerRef: SuperDocUI | null = null;

  let frameRecompute: { cancel: () => void } | null = null;
  const cancelFrameRecompute = (): void => {
    frameRecompute?.cancel();
    frameRecompute = null;
  };
  const requestFrameRecompute = (reason: string): void => {
    if (disposed || frameRecompute) return;
    const requestFrame = globalThis.requestAnimationFrame;
    const cancelFrame = globalThis.cancelAnimationFrame;
    let frame: number | null = null;
    const run = (): void => {
      if (frameRecompute !== scheduled) return;
      recompute(reason);
    };
    const fallback = setTimeout(run, FRAME_RECOMPUTE_FALLBACK_MS);
    const scheduled = {
      cancel: () => {
        clearTimeout(fallback);
        if (frame !== null && typeof cancelFrame === 'function') cancelFrame(frame);
      },
    };
    frameRecompute = scheduled;
    if (typeof requestFrame === 'function') frame = requestFrame(run);
  };
  let postFrameRecompute: { cancel: () => void } | null = null;
  const cancelPostFrameRecompute = (): void => {
    postFrameRecompute?.cancel();
    postFrameRecompute = null;
  };
  const requestPostFrameRecompute = (reason: string): void => {
    if (disposed || postFrameRecompute) return;
    const scheduled = schedulePostFrame(() => {
      if (postFrameRecompute !== scheduled || disposed) return;
      recompute(reason);
    });
    postFrameRecompute = scheduled;
  };
  let microtaskRecomputeQueued = false;
  const requestMicrotaskRecompute = (reason: string): void => {
    if (disposed || microtaskRecomputeQueued) return;
    microtaskRecomputeQueued = true;
    const run = (): void => {
      if (!microtaskRecomputeQueued || disposed) return;
      recompute(reason);
    };
    if (typeof queueMicrotask === 'function') queueMicrotask(run);
    else void Promise.resolve().then(run);
  };

  const asyncReadCache = createAsyncReadCache({
    isDisposed: () => disposed,
    recomputeAfterSettle: () => requestMicrotaskRecompute('async-read-settled'),
    recomputeWhenRetryDue: () => recompute(),
  });
  const asyncReads = asyncReadCache.entries;
  const coldAsyncReadDeferrals = new Map<string, 'armed' | 'released'>();
  let lastEffectiveInlineReadKey: string | null = null;
  let pendingEffectiveInlineRead: {
    key: string;
    ready: boolean;
    timer: ReturnType<typeof setTimeout> | null;
  } | null = null;
  let foregroundAsyncRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingSelectionSeedValidationToken: string | null = null;
  let typedCaretValidationHeld = false;
  let typingContentInvalidationTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleAsyncRefresh = asyncReadCache.scheduleRefresh;
  const scheduleAsyncReadFailureRetry = asyncReadCache.scheduleFailureRetry;

  const editorIdentityIds = new WeakMap<object, number>();
  let editorIdentityCounter = 0;
  const editorIdentityId = (editor: LooseRecord | null): string => {
    if (!editor) return 'none';
    let id = editorIdentityIds.get(editor);
    if (id == null) {
      id = editorIdentityCounter += 1;
      editorIdentityIds.set(editor, id);
    }
    return `e${id}`;
  };
  let documentMutationRevision = 0;
  let remoteCommentsRevision = 0;
  let contentControlReviewRevision = 0;
  const uiTrackedChangesCatalogHost = options.superdoc as object;
  const uiTrackedChangesCatalogState = acquireSharedUiTrackedChangesCatalog(uiTrackedChangesCatalogHost);

  const supersedeUiTrackedChangesCatalogRead = (reason: string): void => {
    uiTrackedChangesCatalogState.generation += 1;
    for (const read of uiTrackedChangesCatalogState.inFlightByWorker.values()) {
      read.abortController.abort(reason);
    }
  };

  const retireObsoleteUiTrackedChangesCatalogRead = (source: object | null, worker: object | null): void => {
    const { generation, inFlightByWorker } = uiTrackedChangesCatalogState;
    for (const [owner, read] of inFlightByWorker) {
      if (read.generation === generation && (read.source !== source || owner !== worker)) {
        supersedeUiTrackedChangesCatalogRead('tracked-change-source-replaced');
        return;
      }
    }
  };

  const noteUiTrackedChangesCatalogCommit = (event: object): void => {
    if (uiTrackedChangesCatalogState.countedCommitEvents.has(event)) return;
    uiTrackedChangesCatalogState.countedCommitEvents.add(event);
    supersedeUiTrackedChangesCatalogRead('document-committed');
  };

  const beginUiReviewMutation = (token: unknown): void => {
    const activeTokens = uiTrackedChangesCatalogState.activeMutationTokens;
    if (typeof token !== 'string' || token.length === 0 || activeTokens.has(token)) return;
    const firstToken = activeTokens.size === 0;
    activeTokens.add(token);
    if (firstToken) supersedeUiTrackedChangesCatalogRead('review-mutation-started');
  };

  const settleUiReviewMutation = (token: unknown): void => {
    const activeTokens = uiTrackedChangesCatalogState.activeMutationTokens;
    if (typeof token === 'string') activeTokens.delete(token);
  };

  const readUiTrackedChangesCatalogSource = () => {
    const adapter = getV2TrackedChanges();
    // SD-8851: File replacement rebuilds the adapter while its host still owns the queued worker page.
    return { adapter, worker: getHost() ?? adapter };
  };

  const runUiTrackedChangesCatalogRead = (fallback: () => unknown): unknown => {
    const { adapter: reviewAdapter, worker } = readUiTrackedChangesCatalogSource();
    const listTrackedChanges = reviewAdapter?.listTrackedChanges;
    if (!reviewAdapter || !worker || typeof listTrackedChanges !== 'function') {
      if (getEditor()?.editorVersion === 2) {
        return Promise.reject(new Error('v2-tracked-changes-bridge-pending'));
      }
      return fallback();
    }
    if (uiTrackedChangesCatalogState.activeMutationTokens.size > 0) {
      return Promise.reject(new Error('ui-review-catalog-superseded'));
    }
    retireObsoleteUiTrackedChangesCatalogRead(reviewAdapter, worker);
    const { generation, inFlightByWorker } = uiTrackedChangesCatalogState;
    const existing = inFlightByWorker.get(worker);
    if (existing?.generation === generation) return existing.promise;
    const isCurrent = () => {
      if (generation !== uiTrackedChangesCatalogState.generation) return false;
      const current = readUiTrackedChangesCatalogSource();
      return current.adapter === reviewAdapter && current.worker === worker;
    };
    if (existing) {
      const afterDrain = () => {
        if (disposed || !isCurrent()) {
          throw new Error('ui-review-catalog-superseded');
        }
        return runUiTrackedChangesCatalogRead(fallback);
      };
      return existing.promise.then(afterDrain, afterDrain);
    }
    const abortController = new AbortController();
    const { signal } = abortController;
    const validateResult = (result: unknown): unknown => {
      const record = isPlainObject(result) ? result : undefined;
      if (signal.aborted || !isCurrent() || record?.reason === 'review-hydration-superseded') {
        throw new Error('ui-review-catalog-superseded');
      }
      if (record?.ok === false) {
        throw new Error(typeof record.reason === 'string' ? record.reason : 'ui-review-catalog-read-failed');
      }
      return result;
    };
    type CatalogRead = (input: {
      blocking: boolean;
      signal: AbortSignal;
      presentationGroups: true;
    }) => LooseRecord | PromiseLike<LooseRecord | undefined> | undefined;
    let rawResult: ReturnType<CatalogRead>;
    try {
      rawResult = (listTrackedChanges as CatalogRead).call(reviewAdapter, {
        blocking: false,
        signal,
        presentationGroups: true,
      });
    } catch (error) {
      return Promise.reject(error);
    }
    if (!isPromiseLike(rawResult)) {
      try {
        return validateResult(rawResult);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    const promise = Promise.resolve(rawResult).then(validateResult);
    registerUiTrackedChangesCatalogRead(uiTrackedChangesCatalogHost, uiTrackedChangesCatalogState, worker, {
      generation,
      source: reviewAdapter,
      abortController,
      promise,
    });
    return promise;
  };
  let postDecisionTrackChangesToken: string | null = null;
  let postDecisionTrackChangeIds = new Set<string>();
  let allTrackedChangesResolvedToken: string | null = null;
  let selectionEpoch = 0;
  let lastCoordinatorEditor: LooseRecord | null = null;
  const dirtyHosts = new WeakSet<object>();
  const hostSeededMutationRevision = new WeakMap<object, number>();
  const seedLocalDocumentMutation = (host: LooseRecord): void => {
    if (hostSeededMutationRevision.has(host)) return;
    const getLocalMutationRevision = hostMethod(host, 'getLocalMutationRevision');
    const revision = getLocalMutationRevision ? safeCall<unknown>(() => getLocalMutationRevision(), null) : null;
    const seeded = typeof revision === 'number' ? revision : 0;
    hostSeededMutationRevision.set(host, seeded);
    if (seeded > 0) dirtyHosts.add(host);
    else if (revision === 0) dirtyHosts.delete(host);
  };
  const savedPoint = () => {
    const host = getHost();
    return {
      host,
      isDirty: hostMethod(host, 'isDirty'),
      getDocumentVersion: hostMethod(host, 'getDocumentVersion'),
      markSaved: hostMethod(host, 'markSaved'),
    };
  };
  const hasLocalDocumentMutation = (): boolean => {
    const { host, isDirty } = savedPoint();
    if (!host) return false;
    if (isDirty) return Boolean(safeCall<unknown>(() => isDirty(), false));
    seedLocalDocumentMutation(host);
    return dirtyHosts.has(host);
  };

  const contentToken = (): string => `${editorIdentityId(getEditor())}|m${documentMutationRevision}`;
  const commentsDirectoryToken = (): string => `${contentToken()}|r${remoteCommentsRevision}`;
  const contentControlsReadToken = (): string => `${contentToken()}|${contentControlReviewRevision}`;

  const clearPostDecisionTrackChanges = (): void => {
    postDecisionTrackChangesToken = null;
    postDecisionTrackChangeIds = new Set();
  };

  const applyPostDecisionTrackChangesToCache = (ids: ReadonlySet<string>): void => {
    for (const key of ['trackChanges', 'trackChanges:all']) {
      const entry = asyncReads.get(key);
      if (!entry?.hasSettled || !Array.isArray(entry.value)) continue;
      const nextValue = entry.value.filter((item) => {
        const id = readEntityId(item);
        return !id || !ids.has(id);
      });
      if (nextValue.length === entry.value.length) continue;
      asyncReads.set(key, { ...entry, value: nextValue });
    }
  };

  const notifyPostDecisionTrackChanges = (receipt?: unknown): void => {
    const notify = (): void => {
      if (disposed) return;
      for (const listener of [...listeners]) listener(state);
    };
    const record = isPlainObject(receipt) ? receipt : null;
    const readiness = getEditor()?.documentMutationReadiness as LooseRecord | undefined;
    const waitForPostPaintTask = (): Promise<void> => {
      const requestFrame = globalThis.requestAnimationFrame;
      if (typeof requestFrame !== 'function') return Promise.resolve();
      return new Promise((resolve) => {
        let settled = false;
        const finish = (): void => {
          if (settled) return;
          settled = true;
          clearTimeout(fallback);
          resolve();
        };
        const fallback = setTimeout(finish, 250);
        requestFrame(() => requestFrame(() => setTimeout(finish, 0)));
      });
    };
    if (
      record?.success === true &&
      typeof record.txId === 'string' &&
      record.txId.length > 0 &&
      typeof readiness?.whenPainted === 'function'
    ) {
      try {
        void Promise.resolve(readiness.whenPainted.call(readiness, record))
          .then(waitForPostPaintTask, () => undefined)
          .then(notify, notify);
        return;
      } catch {}
    }
    notify();
  };

  const publishPostDecisionTrackChanges = (ids: ReadonlySet<string>, receipt?: unknown): void => {
    const previous = state.trackChanges;
    const items = previous.items.filter((item) => {
      const id = readEntityId(item);
      return !id || !ids.has(id);
    });
    if (items.length === previous.items.length) return;
    if (explicitActiveChange && ids.has(explicitActiveChange.id)) {
      setExplicitActiveChange(null);
    }
    const authors = new Set<string>();
    for (const item of items) {
      const change = trackChangesItemPayload(item);
      const author = change.author ?? change.authorEmail ?? item.author ?? item.authorEmail;
      if (typeof author === 'string') authors.add(author);
    }
    const removedCount = previous.items.length - items.length;
    state = {
      ...state,
      trackChanges: {
        ...previous,
        items,
        total: Math.max(items.length, previous.total - removedCount),
        activeId: previous.activeId && ids.has(previous.activeId) ? null : previous.activeId,
        authors: [...authors],
      },
    };
    notifyPostDecisionTrackChanges(receipt);
  };

  const publishAllTrackedChangesResolved = (receipt?: unknown): void => {
    const previous = state.trackChanges;
    const changed =
      previous.items.length > 0 || previous.total !== 0 || previous.activeId !== null || previous.authors.length > 0;
    allTrackedChangesResolvedToken = contentToken();
    if (explicitActiveChange !== null) setExplicitActiveChange(null);
    state = {
      ...state,
      trackChanges: {
        ...previous,
        items: [],
        total: 0,
        activeId: null,
        authors: [],
      },
    };
    if (changed) notifyPostDecisionTrackChanges(receipt);
  };

  const markPostDecisionTrackChanges = (ids: Set<string>, receipt?: unknown): void => {
    if (ids.size === 0) return;
    const token = contentToken();
    const alreadyRemoved = postDecisionTrackChangesToken === token ? postDecisionTrackChangeIds : new Set<string>();
    const newlyRemoved = new Set([...ids].filter((id) => !alreadyRemoved.has(id)));
    if (newlyRemoved.size === 0) return;
    postDecisionTrackChangesToken = token;
    postDecisionTrackChangeIds = new Set([...alreadyRemoved, ...newlyRemoved]);
    applyPostDecisionTrackChangesToCache(postDecisionTrackChangeIds);
    publishPostDecisionTrackChanges(newlyRemoved, receipt);
  };

  const postDecisionTrackChangeIdsForToken = (token: string): ReadonlySet<string> | null =>
    postDecisionTrackChangesToken === token && postDecisionTrackChangeIds.size > 0 ? postDecisionTrackChangeIds : null;

  const replaceTrackedChangeItemsInCache = (items: readonly unknown[]): void => {
    const token = contentToken();
    const suppressedIds = postDecisionTrackChangeIdsForToken(token);
    const projected = items.map(projectTrackChangesItem).filter((item): item is TrackChangesItem => {
      if (item == null) return false;
      const id = readEntityId(item);
      return id != null && !suppressedIds?.has(id);
    });
    for (const key of ['trackChanges', 'trackChanges:all']) {
      asyncReads.set(key, {
        token,
        value: [...projected],
        hasSettled: true,
        inflightToken: null,
      });
    }
  };

  const selectionReadToken = (): string => `${contentToken()}|m${readDocumentMode()}|s${selectionEpoch}`;

  const selectionSignature = (selection: SelectionSlice): string =>
    JSON.stringify({ t: selection.target ?? null, s: selection.selectionTarget ?? null });

  const SELECTION_SCOPED_ASYNC_READ_PREFIXES = ['contentControls:inRange:', 'query:', 'effInline:'] as const;
  const FOREGROUND_ASYNC_RETRY_MS = 120;
  const COLD_ASYNC_READ_START_DELAY_MS = 180;

  let activeContentControlObservers = 0;
  const activeContentControlsObserved = (): boolean =>
    directoryLeaseCounts.contentControls > 0 || activeContentControlObservers > 0;

  const heavyReadGate = createHeavyReadGate({
    isDisposed: () => disposed,
    currentHost: getHost,
    contentToken,
    readAsyncEntry: (key) => asyncReads.get(key),
    replaceAsyncEntry: (key, entry) => {
      asyncReads.set(key, entry);
    },
    scheduleAsyncRefresh,
    shouldRefreshActiveContentControls: activeContentControlsObserved,
    recompute: () => recompute(),
    foregroundMutationActive: () => foregroundMutationActive(),
    scheduleForegroundAsyncRetry: (delayMs) => scheduleForegroundAsyncRetry(delayMs),
  });
  const {
    directoryLeaseCounts,
    incompleteTrackChangesDirectoryReadTokens,
    holdsHeavyRead,
    hostSourceLoadPhase,
    typingIsRecent,
    demandHeavyDocRead,
    acquireDirectoryLease,
    ensureTrackChangesCatalog,
  } = heavyReadGate;

  const foregroundMutationState = (): { active: number; pending: number } | null => {
    const host = getEditor()?.host as LooseRecord | undefined;
    const read = host?.getForegroundMutationState;
    if (typeof read !== 'function') return null;
    const state = safeCall<LooseRecord | null>(() => read.call(host) as LooseRecord, null);
    const active = typeof state?.active === 'number' ? state.active : 0;
    const pending = typeof state?.pending === 'number' ? state.pending : 0;
    return { active, pending };
  };

  const foregroundMutationActive = (): boolean => {
    const state = foregroundMutationState();
    return Boolean(state && (state.active > 0 || state.pending > 0));
  };

  const scheduleForegroundAsyncRetry = (delayMs = FOREGROUND_ASYNC_RETRY_MS): void => {
    if (disposed || foregroundAsyncRetryTimer) return;
    foregroundAsyncRetryTimer = setTimeout(() => {
      foregroundAsyncRetryTimer = null;
      if (disposed) return;
      if (foregroundMutationActive()) {
        scheduleForegroundAsyncRetry();
        return;
      }
      if (typedCaretValidationHeld && typingIsRecent()) {
        const token = selectionReadToken();
        if (asyncReads.get('selection')?.token !== token) {
          refreshSelectionFromHost(undefined, true);
          if (asyncReads.get('selection')?.token === token) recompute();
        }
        scheduleForegroundAsyncRetry(HEAVY_READ_IDLE_POLL_MS);
        return;
      }
      typedCaretValidationHeld = false;
      const validationToken = pendingSelectionSeedValidationToken;
      pendingSelectionSeedValidationToken = null;
      if (validationToken === selectionReadToken()) {
        issueAsyncRead('selection', validationToken, selectionCurrentRun, normalizeSelectionInfo);
      }
      releaseColdAsyncReads();
      recompute();
    }, delayMs);
  };

  const shouldDeferColdAsyncRead = (key: string, token: string): boolean => {
    if (!foregroundMutationState()) return false;
    const deferralKey = `${key}\u0000${token}`;
    if (coldAsyncReadDeferrals.get(deferralKey) === 'released') return false;
    coldAsyncReadDeferrals.set(deferralKey, 'armed');
    scheduleForegroundAsyncRetry(COLD_ASYNC_READ_START_DELAY_MS);
    return true;
  };
  const releaseColdAsyncReads = (): void => {
    for (const key of coldAsyncReadDeferrals.keys()) coldAsyncReadDeferrals.set(key, 'released');
  };

  const shouldDeferEffectiveInlineRead = (key: string): boolean => {
    if (lastEffectiveInlineReadKey == null || key === lastEffectiveInlineReadKey) {
      if (pendingEffectiveInlineRead?.timer) clearTimeout(pendingEffectiveInlineRead.timer);
      pendingEffectiveInlineRead = null;
      lastEffectiveInlineReadKey = key;
      return false;
    }
    if (pendingEffectiveInlineRead?.key === key) {
      if (!pendingEffectiveInlineRead.ready) return true;
      pendingEffectiveInlineRead = null;
      lastEffectiveInlineReadKey = key;
      return false;
    }
    if (pendingEffectiveInlineRead?.timer) clearTimeout(pendingEffectiveInlineRead.timer);
    const pending = {
      key,
      ready: false,
      timer: null as ReturnType<typeof setTimeout> | null,
    };
    pending.timer = setTimeout(() => {
      if (disposed || pendingEffectiveInlineRead !== pending) return;
      pending.timer = null;
      pending.ready = true;
      recompute();
    }, COLD_ASYNC_READ_START_DELAY_MS);
    pendingEffectiveInlineRead = pending;
    return true;
  };

  const isEditableTextMutationEvent = (event: LooseRecord): boolean => {
    return isV2EditableTextMutationEvent(event);
  };

  const invalidateDocumentContentAndRecompute = (remoteTextBlockId?: string): void => {
    invalidateDocumentContent(remoteTextBlockId);
    recompute();
  };

  let pendingPostPaintContentRefresh: {
    editor: LooseRecord;
    whenPainted: (...args: unknown[]) => unknown;
    afterEpoch: number | null;
    remoteTextBlockId: string | undefined;
  } | null = null;
  let pendingPostPaintSelectionRefresh: {
    editor: LooseRecord;
    whenPainted: (...args: unknown[]) => unknown;
    afterEpoch: number | null;
  } | null = null;
  let postPaintContentRefreshRunning = false;
  let postPaintContentRefreshDrainToken = 0;
  let postPaintSelectionRefreshRunning = false;
  let postPaintSelectionRefreshDrainToken = 0;

  const resetPostPaintContentRefresh = (): void => {
    pendingPostPaintContentRefresh = null;
    postPaintContentRefreshRunning = false;
    postPaintContentRefreshDrainToken += 1;
  };

  const resetPostPaintSelectionRefresh = (): void => {
    pendingPostPaintSelectionRefresh = null;
    postPaintSelectionRefreshRunning = false;
    postPaintSelectionRefreshDrainToken += 1;
  };

  const schedulePostPaintContentRefresh = (remoteTextBlockId?: string): void => {
    const editor = getEditor();
    const readiness = editor?.documentMutationReadiness;
    const whenPainted = hostMethod(readiness, 'whenPainted');
    if (!editor || !whenPainted) return;
    const getRenderEpoch = hostMethod(readiness, 'getRenderEpoch');
    const epoch = getRenderEpoch ? safeCall<unknown>(() => getRenderEpoch(), null) : null;
    const afterEpoch = typeof epoch === 'number' ? epoch : null;
    if (pendingPostPaintContentRefresh && pendingPostPaintContentRefresh.remoteTextBlockId !== remoteTextBlockId) {
      remoteTextBlockId = undefined;
    }
    pendingPostPaintContentRefresh = { editor, whenPainted, afterEpoch, remoteTextBlockId };
    if (postPaintContentRefreshRunning) return;
    postPaintContentRefreshRunning = true;
    const drainToken = postPaintContentRefreshDrainToken;

    const drain = async (): Promise<void> => {
      while (!disposed && drainToken === postPaintContentRefreshDrainToken) {
        const request = pendingPostPaintContentRefresh;
        pendingPostPaintContentRefresh = null;
        if (!request) {
          postPaintContentRefreshRunning = false;
          return;
        }
        let paintCompleted = false;
        try {
          await request.whenPainted(
            typeof request.afterEpoch === 'number' ? { afterEpoch: request.afterEpoch } : undefined,
          );
          paintCompleted = true;
        } catch {}
        if (disposed || drainToken !== postPaintContentRefreshDrainToken) return;
        if (getEditor() !== request.editor) {
          resetPostPaintContentRefresh();
          return;
        }
        if (paintCompleted) invalidateDocumentContentAndRecompute(request.remoteTextBlockId);
      }
    };

    void drain();
  };

  const schedulePostPaintSelectionRefresh = (): boolean => {
    const editor = getEditor();
    const readiness = editor?.documentMutationReadiness;
    const whenPainted = hostMethod(readiness, 'whenPainted');
    if (!editor || !whenPainted) return false;
    const getRenderEpoch = hostMethod(readiness, 'getRenderEpoch');
    const epoch = getRenderEpoch ? safeCall<unknown>(() => getRenderEpoch(), null) : null;
    const afterEpoch = typeof epoch === 'number' ? epoch : null;
    pendingPostPaintSelectionRefresh = { editor, whenPainted, afterEpoch };
    if (postPaintSelectionRefreshRunning) return true;
    postPaintSelectionRefreshRunning = true;
    const drainToken = postPaintSelectionRefreshDrainToken;

    const drain = async (): Promise<void> => {
      while (!disposed && drainToken === postPaintSelectionRefreshDrainToken) {
        const request = pendingPostPaintSelectionRefresh;
        pendingPostPaintSelectionRefresh = null;
        if (!request) {
          postPaintSelectionRefreshRunning = false;
          return;
        }
        let paintCompleted = false;
        try {
          await request.whenPainted(
            typeof request.afterEpoch === 'number' ? { afterEpoch: request.afterEpoch } : undefined,
          );
          paintCompleted = true;
        } catch {}
        if (disposed || drainToken !== postPaintSelectionRefreshDrainToken) return;
        if (getEditor() !== request.editor) {
          resetPostPaintSelectionRefresh();
          return;
        }
        if (pendingPostPaintSelectionRefresh) continue;
        selectionEpoch += 1;
        refreshSelectionFromHost(undefined, true);
        recompute(paintCompleted ? 'post-paint-selection' : 'post-paint-selection-failed');
      }
    };

    void drain();
    return true;
  };

  const scheduleTypingDocumentContentInvalidation = (): void => {
    if (typingContentInvalidationTimer) clearTimeout(typingContentInvalidationTimer);
    typingContentInvalidationTimer = setTimeout(() => {
      typingContentInvalidationTimer = null;
      if (!disposed) {
        invalidateDocumentContent();
        if (typedCaretValidationHeld && !foregroundMutationActive()) refreshSelectionFromHost(undefined, true);
        recompute();
      }
    }, 500);
  };

  const issueAsyncRead = asyncReadCache.issue;

  const holdsTypedCaretSelection = (key: string): boolean =>
    key === 'selection' && typedCaretValidationHeld && typingIsRecent();

  const waitingForFailureRetry = (
    entry: AsyncReadEntry | undefined,
    token: string,
  ): entry is AsyncReadEntry & { retryAtMs: number } =>
    entry?.failedToken === token && entry.inflightToken == null && (entry.retryAtMs ?? 0) > Date.now();

  const readAsync = <T>(
    key: string,
    token: string,
    run: () => unknown,
    normalize: (raw: unknown) => T | null,
    immediate = false,
    gateToken = token,
    allowHeavyRead = false,
  ): { value: T | null; status: SliceStatus } => {
    const serve = (
      entry: AsyncReadEntry | null | undefined,
      status: SliceStatus,
    ): { value: T | null; status: SliceStatus } =>
      entry?.hasSettled ? { value: entry.value as T | null, status } : { value: null, status: 'pending' };
    if (!getEditor()) return serve(null, 'pending');
    const entry = asyncReads.get(key);
    if (entry && entry.token === token && entry.hasSettled) return serve(entry, 'ready');
    if (holdsTypedCaretSelection(key)) {
      scheduleForegroundAsyncRetry(HEAVY_READ_IDLE_POLL_MS);
      return serve(entry, 'stale');
    }
    if (!immediate && !allowHeavyRead && holdsHeavyRead(key, gateToken)) return serve(entry, 'stale');
    if (!immediate && foregroundMutationActive()) {
      scheduleForegroundAsyncRetry();
      return serve(entry, 'stale');
    }
    if (waitingForFailureRetry(entry, token)) {
      scheduleAsyncReadFailureRetry(entry.retryAtMs);
      return serve(entry, 'stale');
    }
    if (!entry && key.startsWith('effInline:') && shouldDeferEffectiveInlineRead(key)) return serve(entry, 'pending');
    if (!immediate && !allowHeavyRead && !entry && shouldDeferColdAsyncRead(key, gateToken))
      return serve(entry, 'pending');
    if (!entry || entry.inflightToken !== token) {
      const completed = issueAsyncRead(key, token, run, normalize);
      if (completed) return serve(completed, 'ready');
    }
    return serve(asyncReads.get(key), 'stale');
  };

  const clearAsyncReadKeys = asyncReadCache.clearKeys;
  const seedAsyncRead = asyncReadCache.seed;

  const selectionValidationSnapshot = (): { held: boolean; pendingToken: string | null } => ({
    held: typedCaretValidationHeld,
    pendingToken: pendingSelectionSeedValidationToken,
  });

  const setSelectionValidation = (next: { held: boolean; pendingToken: string | null }): void => {
    typedCaretValidationHeld = next.held;
    pendingSelectionSeedValidationToken = next.pendingToken;
  };

  const selectionScopedAsyncReadKeys = (selection: SelectionSlice): ReadonlySet<string> => {
    const signature = selectionSignature(selection);
    const effectiveUniformityKey = effectiveInlineUniformityCacheKey(selection);
    return new Set([
      `contentControls:inRange:${signature}`,
      `query:${signature}`,
      ...(effectiveUniformityKey ? [effectiveUniformityKey] : []),
    ]);
  };

  const pruneSelectionScopedAsyncReads = (selection: SelectionSlice): void => {
    const retained = selectionScopedAsyncReadKeys(selection);
    clearAsyncReadKeys(
      (key) => SELECTION_SCOPED_ASYNC_READ_PREFIXES.some((prefix) => key.startsWith(prefix)) && !retained.has(key),
    );
    for (const key of [...coldAsyncReadDeferrals.keys()]) {
      const readKey = key.split('\u0000', 1)[0]!;
      if (SELECTION_SCOPED_ASYNC_READ_PREFIXES.some((prefix) => readKey.startsWith(prefix)) && !retained.has(readKey)) {
        coldAsyncReadDeferrals.delete(key);
      }
    }
  };

  const syncCoordinatorEditor = (): void => {
    const editor = getEditor();
    if (editor === lastCoordinatorEditor) return;
    const { adapter, worker } = readUiTrackedChangesCatalogSource();
    retireObsoleteUiTrackedChangesCatalogRead(adapter, worker);
    resetPostPaintContentRefresh();
    resetPostPaintSelectionRefresh();
    lastCoordinatorEditor = editor;
    // SD-8851: A previous activation can still settle after returning to this editor.
    if (editor) editorIdentityIds.delete(editor);
    asyncReads.clear();
    asyncReadCache.cancelFailureRetry();
    if (pendingEffectiveInlineRead?.timer) clearTimeout(pendingEffectiveInlineRead.timer);
    pendingEffectiveInlineRead = null;
    lastEffectiveInlineReadKey = null;
    heldSettledInlineValues = null;
    optimisticParagraphAlignment = null;
    pendingSelectionSeedValidationToken = null;
    typedCaretValidationHeld = false;
    coldAsyncReadDeferrals.clear();
    heavyReadGate.resetForEditor();
    clearPostDecisionTrackChanges();
    allTrackedChangesResolvedToken = null;
  };

  const indentMutationObservers = new Set<(remoteTextBlockId?: string) => void>();

  const invalidateDocumentContent = (remoteTextBlockId?: string): void => {
    documentMutationRevision += 1;
    for (const observe of indentMutationObservers) observe(remoteTextBlockId);
    heavyReadGate.invalidateSourceCoverage();
    clearPostDecisionTrackChanges();
  };

  const invalidateAfterCommandSettlement = (): void => {
    const carryAllResolvedCatalog = allTrackedChangesResolvedToken === contentToken();
    invalidateDocumentContent();
    if (carryAllResolvedCatalog) {
      replaceTrackedChangeItemsInCache([]);
      allTrackedChangesResolvedToken = contentToken();
    }
    recompute();
  };

  const insertText = (text: string): WorkflowReceipt => {
    if (typeof text !== 'string' || text.length === 0) {
      return failedReceipt('insertText requires a non-empty string.', 'INVALID_INPUT');
    }
    if (documentIsReadOnly()) {
      return failedReceipt('The document is read-only.', 'DOCUMENT_READONLY');
    }
    const doc = getDoc();
    const op = doc?.insert as AnyFn | undefined;
    if (!doc || typeof op !== 'function') return failedReceipt('insert is unavailable.');
    const currentSelection = (doc.selection as LooseRecord | undefined)?.current;
    if (typeof currentSelection !== 'function') {
      return failedReceipt('selection.current is unavailable.');
    }
    const insertAtLiveSelection = (selection: unknown): WorkflowReceipt => {
      const record = readRecord(selection) ?? null;
      const target = record?.selectionTarget ?? record?.target ?? null;
      if (!target || typeof target !== 'object') {
        return failedReceipt('insertText requires a live selection target.', 'PRECONDITION_FAILED');
      }
      return safeCall<WorkflowReceipt>(
        () =>
          settleWorkflowReceipt(op.call(doc, { type: 'text', value: text, target }), failedReceipt('insert failed.')),
        failedReceipt('insert failed.'),
      );
    };
    let selection: unknown;
    try {
      selection = currentSelection.call(doc.selection);
    } catch {
      return failedReceipt('insertText could not resolve the live selection.', 'PRECONDITION_FAILED');
    }
    if (isPromiseLike(selection)) {
      return Promise.resolve(selection).then(insertAtLiveSelection, () =>
        failedReceipt('insertText could not resolve the live selection.', 'PRECONDITION_FAILED'),
      );
    }
    return insertAtLiveSelection(selection);
  };

  const buildCustomCommandContext = (payload: unknown, context?: ViewportContext): CustomCommandContext => ({
    payload,
    state,
    editor: getEditor() as unknown as CustomCommandContext['editor'],
    superdoc: superdoc as unknown as CustomCommandContext['superdoc'],
    context,
    ui: controllerRef as SuperDocUI,
    execute: (commandId: string, commandPayload?: unknown) => executeCommand(commandId, commandPayload),
    executeAsync: (commandId: string, commandPayload?: unknown) => executeCommandAsync(commandId, commandPayload),
    doc: getDoc() as unknown as CustomCommandContext['doc'],
    selection: state.selection,
    documentMode: readDocumentMode(),
    insertText,
  });

  const {
    readDocumentMode,
    documentIsReadOnly,
    commentMutationsAreReadOnly,
    resolveIsForbidden,
    trackedChangeDecisionDisabledReason,
    trackedChangeDecisionsAreDisabled,
  } = createDocumentPolicy({ superdoc, getEditor });

  const normalizeSelectionInfo = (raw: unknown): SelectionInfo | null =>
    raw && typeof raw === 'object' ? (raw as SelectionInfo) : null;

  const selectionContentLocks = new WeakMap<SelectionSlice, { any: boolean; inline: boolean }>();
  const selectionParagraphTextLengths = new WeakMap<SelectionSlice, LooseRecord>();
  const selectionPainterInline = new WeakMap<SelectionSlice, LooseRecord>();
  const readSelectionParagraphTextLengths = (info: SelectionInfo | null) => {
    const lengths = readRecord(readRecord(info)?.paragraphTextLengths);
    if (lengths) return lengths;
    const presentation = normalizeSelectionInfo(readSelectionPresentation()?.selection);
    return info && presentation && selectionKey(info) === selectionKey(presentation)
      ? readRecord(readRecord(presentation)?.paragraphTextLengths)
      : null;
  };

  const selectionSliceFromInfo = (info: SelectionInfo | null, status: SliceStatus): SelectionSlice => {
    if (!info) return { ...EMPTY_SELECTION, status, selectedImage: selectedImageSnapshot() };
    const slice = buildSelectionSlice(info, status);
    const painterInline = readRecord(readRecord(info)?.formatPainterInline);
    if (painterInline) selectionPainterInline.set(slice, painterInline);
    const paragraphTextLengths = readSelectionParagraphTextLengths(info);
    if (paragraphTextLengths) selectionParagraphTextLengths.set(slice, paragraphTextLengths);
    if (isPlainObject(info) && typeof info.contentControlLocked === 'boolean') {
      selectionContentLocks.set(slice, {
        any: info.contentControlLocked,
        inline:
          typeof info.contentControlFormattingLocked === 'boolean'
            ? info.contentControlFormattingLocked
            : info.contentControlLocked,
      });
    }
    if (selectionInfoReviewWarming(info) && !slice.empty && slice.activeChangeIds.length === 0) {
      reviewWarmingSelections.add(slice);
    }
    const hostSelection = selectionHostSnapshots.get(info);
    if (hostSelection) selectionHostSnapshots.set(slice, hostSelection);
    return slice;
  };

  const buildSelectionSlice = (info: SelectionInfo, status: SliceStatus): SelectionSlice => {
    const target = (info.target ?? null) as SelectionSlice['target'];
    const quotedText = typeof info.text === 'string' ? info.text : '';
    return {
      status,
      selectedImage: selectedImageSnapshot(),
      empty: info.empty === true,
      target,
      trackedTarget: info.trackedTarget ?? null,
      trackedChangeRangeDecisionSupported: info.trackedChangeRangeDecisionSupported,
      trackedChangesWhollySelected: info.trackedChangesWhollySelected,
      selectionTarget: (info.selectionTarget ?? null) as SelectionSlice['selectionTarget'],
      tableSelection: info.tableSelection ?? null,
      activeMarks: Array.isArray(info.activeMarks) ? (info.activeMarks as string[]) : [],
      activeCommentIds: Array.isArray(info.activeCommentIds) ? (info.activeCommentIds as string[]) : [],
      activeChangeIds: Array.isArray(info.activeChangeIds) ? (info.activeChangeIds as string[]) : [],
      quotedText,
    };
  };

  const readSelectionInfoLive = (): { value: SelectionInfo | null; status: SliceStatus } =>
    readAsync<SelectionInfo>('selection', selectionReadToken(), selectionCurrentRun, normalizeSelectionInfo);

  const computeSelection = (): SelectionSlice => {
    const { value: info, status } = readSelectionInfoLive();
    return selectionSliceFromInfo(info, status);
  };

  function selectionCurrentRun(): unknown {
    const current = hostMethod(getDoc()?.selection, 'current');
    if (!current) return undefined;
    const hostSelection = readHostSelectionSnapshot();
    const tag = (info: unknown): unknown => {
      if (hostSelection && info && typeof info === 'object') selectionHostSnapshots.set(info, hostSelection);
      return info;
    };
    const result = current({
      includeText: true,
      ...(getEditor()?.editorVersion === 2 ? { offsetSpace: 'selection' } : {}),
    });
    return isPromiseLike(result) ? Promise.resolve(result).then(tag) : tag(result);
  }

  const isCollapsedCaretSnapshot = (info: SelectionInfo): boolean => {
    if (info.empty !== true) return false;
    const start = info.selectionTarget?.start;
    const end = info.selectionTarget?.end;
    return (
      start?.kind === 'text' &&
      end?.kind === 'text' &&
      typeof start.blockId === 'string' &&
      start.blockId === end.blockId &&
      typeof start.offset === 'number' &&
      start.offset === end.offset
    );
  };

  function captureWholeTableParagraphSeed(
    host: LooseRecord | null,
    seed: SelectionInfo,
    nativeSelection: object | null,
  ): boolean {
    const editor = getEditor();
    const rawLifetime = safeCall<unknown>(() => hostMethod(host, 'getForegroundInteractionLifetime')?.() ?? null, null);
    const lifetime = hasAbortedFlag(rawLifetime) ? rawLifetime : null;
    const mount = safeCall<unknown>(() => hostMethod(host, 'getMountedHandle')?.() ?? null, null);
    const mode = readDocumentMode();
    if (
      !host ||
      !editor ||
      !mount ||
      !lifetime ||
      lifetime.aborted ||
      mode === null ||
      seed.empty ||
      seed.tableSelection?.kind !== 'tableCells' ||
      seed.tableSelection.type !== 'table' ||
      seed.target?.kind !== 'text' ||
      !seed.target.segments.length
    )
      return false;
    if (nativeSelection) {
      const presentation = readSelectionPresentation();
      const applied = normalizeSelectionInfo(isPlainObject(presentation) ? presentation.selection : null);
      if (
        readHostSelectionSnapshot() !== nativeSelection ||
        !isNonCollapsedHostSelection(nativeSelection) ||
        !applied ||
        selectionSignature(selectionSliceFromInfo(applied, 'ready')) !==
          selectionSignature(selectionSliceFromInfo(seed, 'ready')) ||
        JSON.stringify(applied.tableSelection) !== JSON.stringify(seed.tableSelection)
      )
        return false;
      const snapshot = nativeSelection as LooseRecord;
      const first = seed.target.segments[0]?.blockId,
        last = seed.target.segments.at(-1)?.blockId;
      const matches = (point: unknown, blockId: string | undefined): boolean =>
        !!blockId &&
        isPlainObject(point) &&
        point.blockId === blockId &&
        storyLocatorSignature(point.story ?? snapshot.story) === storyLocatorSignature(seed.target?.story);
      if (
        !(
          (matches(snapshot.anchor, first) && matches(snapshot.focus, last)) ||
          (matches(snapshot.focus, first) && matches(snapshot.anchor, last))
        )
      )
        return false;
    }
    wholeTableParagraphSeed = {
      editor,
      host,
      doc: editor.doc,
      mount,
      lifetime,
      sourceToken: contentToken(),
      mode,
      info: seed,
      nativeSelection,
    };
    return true;
  }

  const refreshSelectionFromHost = (
    hostSelectionSnapshot?: unknown,
    afterTypingPaint = false,
    wholeTableSelectionChanged = false,
    initialTableSelection: object | null = null,
  ): void => {
    const host = getHost();
    const foreground = foregroundMutationState();
    const currentSelection =
      hostSelectionSnapshot ?? (wholeTableSelectionChanged ? undefined : readHostSelectionSnapshot());
    if (isNonCollapsedHostSelection(currentSelection) && readHostSelectionSnapshot() === currentSelection) {
      const presentation = safeCall<unknown>(() => selectionPresentationReader()?.({ tableOnly: true }), null);
      const applied = normalizeSelectionInfo(isPlainObject(presentation) ? presentation.selection : null);
      if (applied?.tableSelection?.kind === 'tableCells' && applied.tableSelection.type === 'table') {
        const seed = normalizeSelectionInfo(
          safeCall(() => hostMethod(host, 'readLiveSelectionSyncSnapshot')?.(), null),
        );
        if (
          seed &&
          !seed.selectionTarget &&
          captureWholeTableParagraphSeed(host, seed, isPlainObject(currentSelection) ? currentSelection : null)
        ) {
          seedAsyncRead('selection', asyncReads.get('selection')?.token ?? null, seed);
        }
      }
    }
    if (isNonCollapsedHostSelection(currentSelection)) {
      if (!(foreground && foreground.active > 0)) {
        setSelectionValidation({ held: false, pendingToken: null });
        issueAsyncRead('selection', selectionReadToken(), selectionCurrentRun, normalizeSelectionInfo);
      }
      return;
    }
    const read = host?.readLiveSelectionSyncSnapshot;
    if (typeof read !== 'function') return;
    const seed = normalizeSelectionInfo(safeCall(() => (read as AnyFn).call(host), null));
    if (!seed) return;
    if (wholeTableSelectionChanged) {
      setSelectionValidation({ held: false, pendingToken: null });
      wholeTableParagraphSeed = null;
      captureWholeTableParagraphSeed(host, seed, initialTableSelection);
      const token = selectionReadToken();
      seedAsyncRead('selection', token, seed);
      issueAsyncRead('selection', token, selectionCurrentRun, normalizeSelectionInfo);
      return;
    }
    if (!isCollapsedCaretSnapshot(seed)) return;
    const previousCaret = collapsedTextAddressFromSelection(state.selection);
    const nextCaret =
      collapsedTextAddressFromTarget(seed.selectionTarget) ?? collapsedTextAddressFromTarget(seed.target);
    const previousRange = previousCaret?.range as LooseRecord | undefined;
    const nextRange = nextCaret?.range as LooseRecord | undefined;
    const sameSeedCaret = Boolean(
      previousCaret &&
      nextCaret &&
      previousCaret.blockId === nextCaret.blockId &&
      storyLocatorSignature(previousCaret.story) === storyLocatorSignature(nextCaret.story) &&
      previousRange?.start === nextRange?.start,
    );
    const validation = selectionValidationSnapshot();
    const held =
      Boolean(foreground && foreground.active > 0) || (validation.held && (afterTypingPaint || sameSeedCaret));
    setSelectionValidation({ held, pendingToken: validation.pendingToken });
    const token = selectionReadToken();
    const deferAuthoritativeRead =
      Boolean(foreground && (foreground.active > 0 || foreground.pending > 0)) || (held && typingIsRecent());
    if (!deferAuthoritativeRead) {
      setSelectionValidation({ held, pendingToken: null });
      const completed = issueAsyncRead('selection', token, selectionCurrentRun, normalizeSelectionInfo);
      if (completed) return;
    } else {
      setSelectionValidation({ held, pendingToken: token });
      scheduleForegroundAsyncRetry();
    }
    const prev = asyncReads.get('selection');
    const sameActiveTypingCaret = Boolean(
      foreground &&
      foreground.active > 0 &&
      previousCaret &&
      nextCaret &&
      previousCaret.blockId === nextCaret.blockId &&
      storyLocatorSignature(previousCaret.story) === storyLocatorSignature(nextCaret.story) &&
      typeof previousRange?.start === 'number' &&
      typeof nextRange?.start === 'number' &&
      Math.abs(nextRange.start - previousRange.start) <= 2,
    );
    const seedMarks =
      Array.isArray(seed.activeMarks) && seed.activeMarks.length > 0
        ? seed.activeMarks
        : (sameSeedCaret || sameActiveTypingCaret) && Array.isArray(state.selection.activeMarks)
          ? state.selection.activeMarks
          : [];
    const seedCommentIds = Array.isArray(seed.activeCommentIds) ? seed.activeCommentIds : [];
    const paintedTrackChangeId = readCollapsedHostTrackChangeId(hostSelectionSnapshot);
    const mayCarryTrackedChange = paintedTrackChangeId != null || sameActiveTypingCaret;
    const carriedChangeIds = mayCarryTrackedChange
      ? state.selection.activeChangeIds.filter(
          (id) =>
            paintedTrackChangeId == null ||
            buildTrackedChangeIdContext(state.trackChanges.items).aliasesFor(id).includes(paintedTrackChangeId),
        )
      : [];
    const seedChangeIds =
      Array.isArray(seed.activeChangeIds) && seed.activeChangeIds.length > 0 ? seed.activeChangeIds : carriedChangeIds;
    seedAsyncRead(
      'selection',
      token,
      {
        ...seed,
        activeMarks: seedMarks,
        activeCommentIds: seedCommentIds,
        activeChangeIds: seedChangeIds,
      },
      deferAuthoritativeRead ? null : (prev?.inflightToken ?? null),
    );
  };

  const selectionInfoMatchesHost = (
    info: SelectionInfo | null,
    nativeSnapshot: object | null = readHostSelectionSnapshot(),
  ): boolean => {
    const snapshot = isPlainObject(nativeSnapshot) ? nativeSnapshot : null;
    const target = info?.selectionTarget as LooseRecord | undefined;
    if (!snapshot || target?.kind !== 'selection') return false;
    const matches = (rawPoint: unknown, rawEndpoint: unknown): boolean => {
      const point = isPlainObject(rawPoint) ? rawPoint : undefined;
      const endpoint = isPlainObject(rawEndpoint) ? rawEndpoint : undefined;
      const offset = target.coordinateSpace === 'tracked' ? endpoint?.trackedBlockOffset : endpoint?.blockOffset;
      return (
        point?.kind === 'text' &&
        typeof point.blockId === 'string' &&
        point.blockId === endpoint?.blockId &&
        typeof point.offset === 'number' &&
        point.offset === offset &&
        storyLocatorSignature(point.story ?? target.story) === storyLocatorSignature(endpoint?.story ?? snapshot.story)
      );
    };
    return (
      (matches(target.start, snapshot.anchor) && matches(target.end, snapshot.focus)) ||
      (matches(target.start, snapshot.focus) && matches(target.end, snapshot.anchor))
    );
  };

  const readSelectionInfoFresh = async (attempt = 0): Promise<SelectionSlice> => {
    const doc = getDoc();
    const selectionApi = doc?.selection as LooseRecord | undefined;
    const current = selectionApi?.current;
    const token = selectionReadToken();
    const sourceToken = contentToken();
    const mode = readDocumentMode();

    if (typeof current !== 'function') {
      seedAsyncRead('selection', token, null);
      recompute();
      return selectionSliceFromInfo(null, 'pending');
    }

    let raw: unknown;
    try {
      raw = current.call(selectionApi, {
        includeText: true,
        ...(getEditor()?.editorVersion === 2 ? { offsetSpace: 'selection' } : {}),
      });
      if (isPromiseLike(raw)) raw = await Promise.resolve(raw);
    } catch {
      raw = null;
    }

    if (disposed) return selectionSliceFromInfo(null, 'pending');
    const info = normalizeSelectionInfo(raw);
    if (
      selectionReadToken() !== token &&
      !(
        getDoc() === doc &&
        contentToken() === sourceToken &&
        readDocumentMode() === mode &&
        selectionInfoMatchesHost(info)
      )
    ) {
      return attempt < 1 ? readSelectionInfoFresh(attempt + 1) : selectionSliceFromInfo(null, 'pending');
    }

    seedAsyncRead('selection', selectionReadToken(), info);
    const selection = selectionSliceFromInfo(info, info ? 'ready' : 'pending');
    recompute();
    return selection;
  };

  const realComments = (items: readonly unknown[]): CommentInfo[] =>
    items.filter((item) => !isSyntheticTrackedChangeCommentLaneItem(item)) as CommentInfo[];
  let lastWindowComments: { source: readonly unknown[]; rows: readonly unknown[]; real: CommentInfo[] } | null = null;
  const realCommentsOfWindow = (window: LooseRecord | null): CommentInfo[] | null => {
    const items: unknown = window?.commentItems;
    if (!Array.isArray(items)) return null;
    const last = lastWindowComments;
    if (last?.source === items && shallowEqual(last.rows, items)) return last.real;
    lastWindowComments = { source: items, rows: [...items], real: realComments(items) };
    return lastWindowComments.real;
  };

  const readCommentsDirectory = (immediate = false) => {
    const doc = getDoc();
    const listComments = hostMethod(doc?.comments, 'list');
    return readAsync<CommentInfo[]>(
      'comments',
      commentsDirectoryToken(),
      () => (listComments ? listComments() : undefined),
      (raw) => {
        const items: unknown = isPlainObject(raw) ? raw.items : undefined;
        return Array.isArray(items) ? realComments(items) : [];
      },
      immediate,
      contentToken(),
    );
  };

  const readTrackChangesDirectory = (key = 'trackChanges') => {
    const token = contentToken();
    const doc = getDoc();
    const listTrackChanges = hostMethod(doc?.trackChanges, 'list');
    const v2TrackedChanges = getV2TrackedChanges();
    const listTrackedChanges = hostMethod(v2TrackedChanges, 'listTrackedChanges');
    const read = readAsync<LooseRecord[]>(
      key,
      token,
      () => {
        if (listTrackedChanges) return runUiTrackedChangesCatalogRead(() => listTrackChanges?.({ in: 'all' }));
        return listTrackChanges ? listTrackChanges({ in: 'all' }) : undefined;
      },
      (raw) => {
        const result = readNullableRecord(raw);
        heavyReadGate.noteTrackChangesDirectoryRead(
          key,
          token,
          result?.complete === false || result?.sourceCoverageComplete === false ? 'partial' : 'complete',
        );
        return result && Array.isArray(result.items) ? (result.items as LooseRecord[]) : [];
      },
    );
    return incompleteTrackChangesDirectoryReadTokens.get(key) === token && read.status === 'ready'
      ? { ...read, status: 'stale' as const }
      : read;
  };

  const computeComments = (selection: SelectionSlice): CommentsSlice => {
    const reviewWindow = getV2ReviewWindowSnapshot();
    const hasWindowFeed = hasV2ReviewWindowFeed();
    const catalog = !hasWindowFeed ? readCommentsDirectory() : null;
    const windowItems = hasWindowFeed ? realCommentsOfWindow(reviewWindow) : null;
    const value = hasWindowFeed ? windowItems : catalog!.value;
    const listStatus = hasWindowFeed ? reviewWindowSliceStatus(reviewWindow) : catalog!.status;
    const items = value ?? [];
    const activeIds = selection.activeCommentIds;
    const directory = asyncReads.get('comments');
    const directoryItems =
      directory?.token === commentsDirectoryToken() && directory.hasSettled && Array.isArray(directory.value)
        ? directory.value
        : null;
    const activeValidationItems = directoryLeaseCounts.comments > 0 ? directoryItems : items;
    if (
      explicitActiveCommentId &&
      activeValidationItems &&
      (activeValidationItems !== items || listStatus === 'ready')
    ) {
      explicitActiveCommentId = resolveActiveCommentId(activeValidationItems, explicitActiveCommentId);
    }
    const activeId = explicitActiveCommentId ?? activeIds[0] ?? null;
    return {
      layout: options.superdoc.getCommentsLayout?.() ?? DEFAULT_COMMENTS_LAYOUT_STATE,
      status: combineStatus(listStatus, selection.status),
      listStatus,
      items,
      total: items.length,
      activeIds,
      activeId,
    };
  };

  const projectedTrackChangesCache = new WeakMap<object, readonly TrackChangesItem[]>();
  const projectTrackChangesItems = (source: readonly unknown[]): readonly TrackChangesItem[] => {
    const cached = projectedTrackChangesCache.get(source as object);
    if (cached) return cached;
    const projected = source.map(projectTrackChangesItem).filter((item): item is TrackChangesItem => item != null);
    projectedTrackChangesCache.set(source as object, projected);
    return projected;
  };
  const filteredTrackChangesCache = new WeakMap<
    object,
    { suppressedIds: ReadonlySet<string> | null; value: readonly TrackChangesItem[] }
  >();
  const filterPostDecisionTrackChanges = (
    source: readonly TrackChangesItem[],
    suppressedIds: ReadonlySet<string> | null,
  ): readonly TrackChangesItem[] => {
    const cached = filteredTrackChangesCache.get(source as object);
    if (cached?.suppressedIds === suppressedIds) return cached.value;
    const filtered = suppressedIds
      ? source.filter((item) => {
          const id = readEntityId(item);
          return !id || !suppressedIds.has(id);
        })
      : source;
    filteredTrackChangesCache.set(source as object, { suppressedIds, value: filtered });
    return filtered;
  };

  let mountedReviewGroups: {
    token: string;
    groups: ReadonlyMap<string, { target: LooseRecord; permissionIds: readonly string[] }>;
  } | null = null;
  const presentMountedReviewDirectory = (source: readonly TrackChangesItem[], status: SliceStatus) => {
    if (status !== 'ready') return source;
    const items = groupMountedControlReviewItems(groupMountedMixedParagraphReviewItems(source));
    const groups = new Map<string, { target: LooseRecord; permissionIds: readonly string[] }>();
    for (const item of items) {
      const action = mountedMixedParagraphDecision(item);
      if (action) groups.set(item.id, action);
      else if (item.presentationGroup) {
        const ids = item.presentationGroup.memberIds;
        groups.set(item.id, { target: { kind: 'ids', ids }, permissionIds: ids });
      }
    }
    if (groups.size || mountedReviewGroups?.groups.size) mountedReviewGroups = { token: contentToken(), groups };
    return items;
  };

  const trackChangeAuthorsCache = new WeakMap<object, readonly string[]>();
  const trackChangeAuthors = (items: readonly TrackChangesItem[]): readonly string[] => {
    const cached = trackChangeAuthorsCache.get(items as object);
    if (cached) return cached;
    const authors = new Set<string>();
    for (const item of items) {
      const change = trackChangesItemPayload(item);
      const author = change.author ?? change.authorEmail ?? item.author ?? item.authorEmail;
      if (typeof author === 'string') authors.add(author);
    }
    const value = [...authors];
    trackChangeAuthorsCache.set(items as object, value);
    return value;
  };

  const readAllStoryTrackChanges = (): readonly TrackChangesItem[] | null => {
    const token = contentToken();
    if (hasV2ReviewWindowFeed()) {
      const directory = asyncReads.get('trackChanges');
      const source =
        directory?.token === token && directory.hasSettled && Array.isArray(directory.value)
          ? directory.value
          : getV2ReviewWindowSnapshot()?.trackedChangeItems;
      if (!Array.isArray(source)) return null;
      return projectTrackChangesItems(source);
    }
    const { value, status } = readTrackChangesDirectory('trackChanges:all');
    return status === 'ready' ? projectTrackChangesItems(value ?? []) : null;
  };

  const computeTrackChanges = (selection: SelectionSlice): TrackChangesSlice => {
    const token = contentToken();
    const postDecisionIds = postDecisionTrackChangeIdsForToken(token);
    const reviewWindow = getV2ReviewWindowSnapshot();
    const hasWindowFeed = hasV2ReviewWindowFeed();
    const catalog = !hasWindowFeed ? readTrackChangesDirectory() : null;
    const windowItems =
      hasWindowFeed && Array.isArray(reviewWindow?.trackedChangeItems)
        ? (reviewWindow.trackedChangeItems as LooseRecord[])
        : null;
    const value = hasWindowFeed ? windowItems : catalog!.value;
    const listStatus = hasWindowFeed ? reviewWindowSliceStatus(reviewWindow) : catalog!.status;
    const items = filterPostDecisionTrackChanges(projectTrackChangesItems(value ?? []), postDecisionIds);
    const allStoryItems = readAllStoryTrackChanges();
    const active = explicitActiveChange;
    if (active && !pendingTrackChangeRevealFocuses.has(active)) {
      const directory = asyncReads.get('trackChanges');
      const directoryItems =
        directory?.token === token &&
        directory.hasSettled &&
        Array.isArray(directory.value) &&
        incompleteTrackChangesDirectoryReadTokens.get('trackChanges') !== token
          ? filterPostDecisionTrackChanges(projectTrackChangesItems(directory.value), postDecisionIds)
          : null;
      const activeValidationItems =
        directoryItems ?? (directoryLeaseCounts.trackChanges > 0 ? null : active.story ? allStoryItems : items);
      if (
        activeValidationItems &&
        !activeValidationItems.some((row) => entityRowMatchesRequest(row, active.id, active.story))
      ) {
        setExplicitActiveChange(null);
      }
    }
    const publicIdItems = allStoryItems ?? items;
    const selectionActiveChangeIds =
      allTrackedChangesResolvedToken === token
        ? []
        : postDecisionIds
          ? selection.activeChangeIds.filter((id) => !postDecisionIds.has(id))
          : selection.activeChangeIds;
    let selectionPublicChangeIds: string[] = [];
    if (selectionActiveChangeIds.length > 0) {
      const selectionIdContext = buildStoryScopedTrackedChangeIdContext(publicIdItems, selectionStory(selection));
      selectionPublicChangeIds = selectionActiveChangeIds.map((id) => selectionIdContext.toPublicId(id) ?? id);
    }
    let explicitActiveId: string | null = null;
    if (explicitActiveChange) {
      const explicitActiveIdContext = explicitActiveChange.story
        ? buildStoryScopedTrackedChangeIdContext(publicIdItems, explicitActiveChange.story)
        : buildTrackedChangeIdContext(publicIdItems);
      explicitActiveId = explicitActiveIdContext.toPublicId(explicitActiveChange.id) ?? explicitActiveChange.id;
    }
    const selectionActiveId = resolveSelectionActiveChangeId({
      selectionIds: selectionActiveChangeIds,
      publicIds: selectionPublicChangeIds,
      selection,
      bodyItems: items,
      allStoryItems,
    });
    const activeId = explicitActiveId ?? selectionActiveId;
    return {
      status: combineStatus(listStatus, selection.status),
      listStatus,
      analysis: reviewWindowAnalysis(getV2ReviewWindowSnapshot()),
      items,
      total: items.length,
      activeId,
      authors: trackChangeAuthors(items),
    };
  };

  const computeCommentsDirectorySnapshot = (
    selection: SelectionSlice,
    windowSnapshot: CommentsSlice,
  ): CommentsSlice => {
    if (!hasV2ReviewWindowFeed()) return windowSnapshot;
    demandHeavyDocRead('comments');
    const directory = readCommentsDirectory();
    const items = directory.value ?? windowSnapshot.items;
    return {
      layout: windowSnapshot.layout,
      status: combineStatus(directory.status, selection.status),
      listStatus: directory.status,
      items,
      total: items.length,
      activeIds: selection.activeCommentIds,
      activeId: explicitActiveCommentId ?? selection.activeCommentIds[0] ?? null,
    };
  };

  const computeTrackChangesDirectorySnapshot = (
    selection: SelectionSlice,
    windowSnapshot: TrackChangesSlice,
  ): TrackChangesSlice => {
    if (!hasV2ReviewWindowFeed()) return windowSnapshot;
    demandHeavyDocRead('trackChanges');
    const directory = readTrackChangesDirectory();
    const postDecisionIds = postDecisionTrackChangeIdsForToken(contentToken());
    const items = presentMountedReviewDirectory(
      filterPostDecisionTrackChanges(
        projectTrackChangesItems(directory.value ?? windowSnapshot.items),
        postDecisionIds,
      ),
      directory.status,
    );
    let activeId = windowSnapshot.activeId;
    if (explicitActiveChange) {
      const explicitIdContext = explicitActiveChange.story
        ? buildStoryScopedTrackedChangeIdContext(items, explicitActiveChange.story)
        : buildTrackedChangeIdContext(items);
      activeId = explicitIdContext.toPublicId(explicitActiveChange.id) ?? explicitActiveChange.id;
    }
    return {
      status: combineStatus(directory.status, selection.status),
      listStatus: directory.status,
      items,
      total: items.length,
      activeId,
      authors: trackChangeAuthors(items),
    };
  };

  let settledActiveContentControlsToken: string | null = null;
  let settledActiveContentControls: ContentControlInfo[] = [];

  const retainSettledActiveContentControls = (
    items: ContentControlInfo[],
    status: SliceStatus,
  ): { items: ContentControlInfo[]; status: SliceStatus } => {
    const token = contentControlsReadToken();
    if (status === 'ready') {
      settledActiveContentControlsToken = token;
      settledActiveContentControls = items;
      return { items, status };
    }
    if (status === 'pending' && settledActiveContentControlsToken === token) {
      return { items: settledActiveContentControls, status: 'stale' };
    }
    return { items, status };
  };

  const computeContentControls = (selection: SelectionSlice): ContentControlsSlice => {
    const doc = getDoc();
    const ccApi = doc?.contentControls as LooseRecord | undefined;
    const listContentControls = hostMethod(ccApi, 'list');
    const { value, status: listStatus } = readAsync<ContentControlsSlice['items']>(
      'contentControls',
      contentControlsReadToken(),
      () => (listContentControls ? listContentControls() : undefined),
      (raw) =>
        raw && Array.isArray((raw as LooseRecord).items)
          ? ((raw as LooseRecord).items as ContentControlsSlice['items'])
          : [],
      false,
      contentToken(),
    );
    const catalogItems = value ?? [];
    const { items: activeItems, status: rangeStatus } = computeActiveContentControls(ccApi, selection);
    const activeById = new Map(activeItems.map((item) => [item.id, item]));
    const catalogIds = new Set(catalogItems.map((item) => item.id));
    const items = [
      ...catalogItems.map((item) => activeById.get(item.id) ?? item),
      ...activeItems.filter((item) => !catalogIds.has(item.id)),
    ];
    const activeIds = activeItems.map((item) => item.id);
    return {
      status: combineStatus(listStatus, rangeStatus, selection.status),
      items,
      total: items.length,
      activeId: activeIds[0] ?? null,
      activeIds,
    };
  };

  const computeActiveContentControlLockModes = (
    ccApi: LooseRecord | undefined,
    selection: SelectionSlice,
  ): { lockModesById: ReadonlyMap<string, string>; rows: readonly ContentControlInfo[]; status: SliceStatus } => {
    const listInRange = hostMethod(ccApi, 'listInRange');
    if (!listInRange) {
      return { lockModesById: new Map(), rows: [], status: 'ready' };
    }
    const range = selectionBlockRange(selection);
    if (!range) return { lockModesById: new Map(), rows: [], status: 'ready' };
    const { value, status } = readAsync<ContentControlInfo[]>(
      `contentControls:inRange:${selectionSignature(selection)}`,
      contentControlsReadToken(),
      () => listInRange(range),
      (raw) =>
        raw && Array.isArray((raw as LooseRecord).items) ? ((raw as LooseRecord).items as ContentControlInfo[]) : [],
      false,
      contentToken(),
      activeContentControlsObserved() && hostSourceLoadPhase() !== 'loading',
    );
    const rows = value ?? [];
    const lockModesById = new Map<string, string>();
    for (const row of rows) {
      if (typeof row?.id === 'string')
        lockModesById.set(row.id, typeof row.lockMode === 'string' ? row.lockMode : 'unlocked');
    }
    return { lockModesById, rows, status };
  };

  const computeSelectionContentControlLockModes = (
    ccApi: LooseRecord | undefined,
    selection: SelectionSlice,
    inline = false,
  ): { lockModesById: ReadonlyMap<string, string> } => {
    const locks = selectionContentLocks.get(selection);
    const locked = inline ? locks?.inline : locks?.any;
    return locked === undefined
      ? computeActiveContentControlLockModes(ccApi, selection)
      : { lockModesById: new Map(locked ? [['selection', 'contentLocked']] : []) };
  };

  const computeActiveContentControls = (
    ccApi: LooseRecord | undefined,
    selection: SelectionSlice,
  ): { items: ContentControlInfo[]; status: SliceStatus } => {
    const { rows, status } = computeActiveContentControlLockModes(ccApi, selection);
    const explicitTarget = selection.selectionTarget;
    const selectionTarget = selection.target;
    let selectionAnchor: { blockId: string; offset: number; story?: unknown };
    if (explicitTarget) {
      const explicitStart = isPlainObject(explicitTarget.start) ? explicitTarget.start : undefined;
      if (
        explicitTarget.kind !== 'selection' ||
        explicitStart?.kind !== 'text' ||
        typeof explicitStart.blockId !== 'string' ||
        typeof explicitStart.offset !== 'number'
      ) {
        return retainSettledActiveContentControls([], status);
      }
      selectionAnchor = { blockId: explicitStart.blockId, offset: explicitStart.offset, story: explicitStart.story };
    } else {
      const firstSegment = selectionTarget?.kind === 'text' ? textTargetSegments(selectionTarget)[0] : undefined;
      const firstRange = firstSegment?.range;
      if (typeof firstSegment?.blockId !== 'string' || typeof firstRange?.start !== 'number') {
        return retainSettledActiveContentControls([], status);
      }
      selectionAnchor = { blockId: firstSegment.blockId, offset: firstRange.start, story: selectionTarget?.story };
    }
    const visibleSegments = selectionTarget?.coordinateSpace !== 'tracked' ? textTargetSegments(selectionTarget) : [];
    const visibleSegment = visibleSegments.find((segment) => segment.blockId === selectionAnchor.blockId);
    const visibleRange = visibleSegment?.range;
    const visibleStart =
      visibleSegment && typeof visibleSegment.blockId === 'string' && typeof visibleRange?.start === 'number'
        ? {
            blockId: visibleSegment.blockId,
            offset: visibleRange.start,
            story: selectionTarget?.story ?? selectionAnchor.story,
          }
        : null;
    const targetCoordinateSpace =
      (explicitTarget ? explicitTarget.coordinateSpace : selectionTarget?.coordinateSpace) === 'tracked'
        ? 'tracked'
        : 'visible';
    const selectionStart = targetCoordinateSpace === 'tracked' ? visibleStart : selectionAnchor;
    const selectedBlockIds = selectionBlockIds(selection);
    const selectionStartIndex = selectedBlockIds.indexOf((selectionStart ?? selectionAnchor).blockId);

    const activeItems = rows
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => {
        const itemTarget = item.selectionTarget as LooseRecord | null | undefined;
        const itemCoordinateSpace = itemTarget?.coordinateSpace === 'tracked' ? 'tracked' : 'visible';
        if (itemCoordinateSpace === 'tracked' && targetCoordinateSpace !== 'tracked') return false;
        const start = itemCoordinateSpace === 'tracked' ? selectionAnchor : selectionStart;
        if (!start) return false;
        const itemStart = itemTarget?.start as LooseRecord | undefined;
        const itemEnd = itemTarget?.end as LooseRecord | undefined;
        if (
          itemTarget?.kind !== 'selection' ||
          itemStart?.kind !== 'text' ||
          itemEnd?.kind !== 'text' ||
          typeof itemStart.blockId !== 'string' ||
          typeof itemEnd.blockId !== 'string' ||
          typeof itemStart.offset !== 'number' ||
          typeof itemEnd.offset !== 'number'
        ) {
          return false;
        }
        if (
          storyLocatorSignature(itemTarget.story ?? itemStart.story ?? itemEnd.story) !==
          storyLocatorSignature(explicitTarget?.story ?? start.story)
        ) {
          return false;
        }
        if (itemStart.blockId === itemEnd.blockId) {
          if (start.blockId !== itemStart.blockId) return false;
          const low = Math.min(itemStart.offset, itemEnd.offset);
          const high = Math.max(itemStart.offset, itemEnd.offset);
          return low === high ? start.offset === low : start.offset >= low && start.offset < high;
        }
        if (start.blockId === itemStart.blockId) return start.offset >= itemStart.offset;
        if (start.blockId === itemEnd.blockId) return start.offset < itemEnd.offset;
        if (selectionStartIndex === -1) return false;
        const itemStartIndex = selectedBlockIds.indexOf(itemStart.blockId);
        const itemEndIndex = selectedBlockIds.indexOf(itemEnd.blockId);
        if (itemStartIndex !== -1 && itemEndIndex !== -1) {
          const low = Math.min(itemStartIndex, itemEndIndex);
          const high = Math.max(itemStartIndex, itemEndIndex);
          return selectionStartIndex > low && selectionStartIndex < high;
        }
        if (itemStartIndex !== -1) return selectionStartIndex > itemStartIndex;
        if (itemEndIndex !== -1) return selectionStartIndex < itemEndIndex;
        return true;
      })
      .sort((left, right) => {
        const leftTarget = left.item.selectionTarget!;
        const rightTarget = right.item.selectionTarget!;
        const leftSameBlock =
          leftTarget.start.kind === 'text' &&
          leftTarget.end.kind === 'text' &&
          leftTarget.start.blockId === leftTarget.end.blockId;
        const rightSameBlock =
          rightTarget.start.kind === 'text' &&
          rightTarget.end.kind === 'text' &&
          rightTarget.start.blockId === rightTarget.end.blockId;
        if (leftSameBlock !== rightSameBlock) return leftSameBlock ? -1 : 1;
        if (left.item.kind !== right.item.kind) return left.item.kind === 'inline' ? -1 : 1;
        if (
          leftSameBlock &&
          rightSameBlock &&
          leftTarget.start.kind === 'text' &&
          leftTarget.end.kind === 'text' &&
          rightTarget.start.kind === 'text' &&
          rightTarget.end.kind === 'text'
        ) {
          const leftSpan = Math.abs(leftTarget.end.offset - leftTarget.start.offset);
          const rightSpan = Math.abs(rightTarget.end.offset - rightTarget.start.offset);
          if (leftSpan !== rightSpan) return leftSpan - rightSpan;
        }
        return right.index - left.index;
      })
      .map(({ item }) => item);
    return retainSettledActiveContentControls(activeItems, status);
  };

  const computeFonts = (): FontsSlice => {
    const getDocumentFontOptions = hostMethod(superdoc?.fonts, 'getDocumentFontOptions');
    const getFontFamilyOptions = hostMethod(superdoc?.fonts, 'getFontFamilyOptions');
    const documentOptions = normalizeDocumentFontOptions(
      safeCall<unknown>(getDocumentFontOptions ? () => getDocumentFontOptions() : undefined, []),
    );
    const pickerOptions = normalizePickerFontOptions(
      safeCall<unknown>(getFontFamilyOptions ? () => getFontFamilyOptions() : undefined, []),
    );
    return {
      options: composeFontFamilyOptions(documentOptions, pickerOptions),
      sizeOptions: DEFAULT_FONT_SIZE_OPTIONS,
    };
  };

  const EMPTY_HISTORY: HistorySlice = { canUndo: false, canRedo: false, undoDepth: 0, redoDepth: 0 };
  let historySlice = EMPTY_HISTORY;
  let historySource: LooseRecord | null = null;
  const computeHistory = (): HistorySlice => {
    const source = getEditCommands();
    if (source !== historySource) {
      historySource = source;
      historySlice = EMPTY_HISTORY;
    }
    const snapshot = readEditCommandSnapshot();
    const read = isPlainObject(snapshot) && isPlainObject(snapshot.history) ? snapshot.history : null;
    const { undoDepth, redoDepth } = read ?? {};
    if (typeof undoDepth !== 'number' || typeof redoDepth !== 'number') return historySlice;
    const next = { canUndo: undoDepth > 0, canRedo: redoDepth > 0, undoDepth, redoDepth };
    if (!shallowEqual(next, historySlice)) historySlice = next;
    return historySlice;
  };

  let zoomFitWidth: ZoomSlice['fitWidth'] | undefined;
  const computeZoom = (): ZoomSlice => {
    const getZoomState = hostMethod(superdoc, 'getZoomState');
    const rawState = safeCall<unknown>(getZoomState ? () => getZoomState() : undefined, null);
    const state = isPlainObject(rawState) ? rawState : null;
    const value = typeof state?.value === 'number' ? state.value : 100;
    const rawMode = state?.mode;
    const mode = rawMode === 'manual' || rawMode === 'fit-width' ? rawMode : rawMode === 'fixed' ? 'manual' : null;
    const fit = isPlainObject(state?.fitWidth) ? state.fitWidth : undefined;
    const min = typeof fit?.min === 'number' ? fit.min : typeof state?.min === 'number' ? state.min : 10;
    const max = typeof fit?.max === 'number' ? fit.max : typeof state?.max === 'number' ? state.max : 100;
    if (!zoomFitWidth || zoomFitWidth.min !== min || zoomFitWidth.max !== max) zoomFitWidth = { min, max };
    return { mode, value, fitWidth: zoomFitWidth, min, max };
  };

  const readMeasurementUnit = (): 'in' | 'cm' => {
    const getMeasurementUnit = hostMethod(superdoc, 'getMeasurementUnit');
    const unit = safeCall<unknown>(getMeasurementUnit ? () => getMeasurementUnit() : undefined, 'in');
    return unit === 'cm' ? 'cm' : 'in';
  };

  const computeDocument = (): DocumentSlice => {
    const editor = getEditor();
    const editorDirty = editor ? (editor as LooseRecord).isDirty : undefined;
    return {
      ready: editor != null,
      mode: readDocumentMode(),
      dirty: editor ? (editorDirty === undefined ? hasLocalDocumentMutation() : Boolean(editorDirty)) : false,
    };
  };

  const selectionTextQueryRequest = (selection: SelectionSlice): LooseRecord | null => {
    const pattern = selection.quotedText;
    if (typeof pattern !== 'string' || pattern.length === 0) return null;
    const segments = selectionTextSegments(selection);
    if (segments.length === 0 || !canProbeEverySelectedBlock(segments.map((segment) => segment.blockId))) return null;
    const within = segments.length === 1 ? paragraphTarget(segments[0].blockId, selection.target?.story) : undefined;
    return {
      select: { type: 'text', pattern, mode: 'contains', caseSensitive: true },
      ...(within ? { within } : {}),
      require: 'any',
    };
  };

  const resolveSelectionTextQueryItem = (selection: SelectionSlice): LooseRecord | null => {
    const match = hostMethod(getDoc()?.query, 'match');
    if (!match) return null;
    const request = selectionTextQueryRequest(selection);
    if (!request) return null;
    const { value } = readAsync<LooseRecord>(
      `query:${selectionSignature(selection)}`,
      contentToken(),
      () => match(request),
      readNullableRecord,
    );
    return pickSelectionTextQueryItem(value, selection);
  };

  const selectionPresentationReader = () => hostMethod(getDoc()?.selection, 'readPresentation');

  const readSelectionPresentation = (): LooseRecord | null => {
    const read = selectionPresentationReader();
    if (!read) return null;
    const raw = safeCall<unknown>(read, null);
    return isPlainObject(raw) ? raw : null;
  };

  const appliedSelectionPresentation = (selection: SelectionSlice): LooseRecord | null => {
    const value = readSelectionPresentation();
    const info = normalizeSelectionInfo(value?.selection);
    if (!value || !info) return null;
    const applied = selectionSliceFromInfo(info, 'ready');
    if (selectionSignature(applied) === selectionSignature(selection)) return value;
    if (
      !selection.empty ||
      !applied.empty ||
      selection.tableSelection ||
      applied.tableSelection ||
      !collapsedTextAddressFromSelection(selection) ||
      !collapsedTextAddressFromSelection(applied)
    ) {
      return null;
    }
    const matchesPresentationTarget = (liveTarget: unknown, appliedTarget: unknown): boolean => {
      if (!isPlainObject(liveTarget) || !isPlainObject(appliedTarget)) return liveTarget === appliedTarget;
      const { captureState: liveCapture, ...liveAddress } = liveTarget;
      const { captureState: appliedCapture, ...appliedAddress } = appliedTarget;
      if (liveCapture !== undefined && appliedCapture !== undefined) {
        return JSON.stringify(liveTarget) === JSON.stringify(appliedTarget);
      }
      return JSON.stringify(liveAddress) === JSON.stringify(appliedAddress);
    };
    return matchesPresentationTarget(selection.target, applied.target) &&
      matchesPresentationTarget(selection.selectionTarget, applied.selectionTarget)
      ? value
      : null;
  };

  const resolveEffectiveInlineValuesFromLayout = (selection: SelectionSlice): ProjectedInlineSelectionValues => {
    const applied = appliedSelectionPresentation(selection);
    if (applied) return applied.inlineStyle ?? {};
    const host = getHost();
    const blockIds = new Set(selectionBlockIds(selection));
    if (blockIds.size === 0) return {};
    const readByIds = host?.readMountedProjectionBlocksByIds;
    const readAll = host?.readMountedProjectionBlocks;
    if (typeof readByIds !== 'function' && typeof readAll !== 'function') return {};
    const blocks = safeCall<unknown>(() => {
      if (typeof readByIds !== 'function') return (readAll as AnyFn).call(host);
      const story = selectionStoryLocator(selection);
      return story ? readByIds.call(host, [...blockIds], story) : readByIds.call(host, [...blockIds]);
    }, null);
    if (!Array.isArray(blocks)) return {};
    const flatBlocks = collectProjectionTextBlocks(blocks);
    const runFontValues = (run: LooseRecord): ProjectedInlineSelectionValues => {
      const out: ProjectedInlineSelectionValues = {};
      const family = normalizeLayoutFontFamily(run.fontFamily);
      if (family) out.fontFamily = family;
      const size = normalizeLayoutFontSizePt(run.fontSize as number);
      if (size) out.fontSize = size;
      if (typeof run.color === 'string' && run.color.trim() !== '') out.color = run.color.trim().toUpperCase();
      if (typeof run.highlight === 'string' && run.highlight.trim() !== '')
        out.highlight = run.highlight.trim().toUpperCase();
      return out;
    };

    const caret = collapsedTextAddressFromSelection(selection);
    const caretOffset =
      caret && typeof (caret.range as LooseRecord)?.start === 'number'
        ? ((caret.range as LooseRecord).start as number)
        : null;
    if (caret && caretOffset !== null && blockIds.has(caret.blockId as string)) {
      const block = flatBlocks.find((b) => projectionBlockMatchesId(b, caret.blockId as string));
      const runs = block && Array.isArray(block.runs) ? (block.runs as LooseRecord[]) : null;
      if (runs && runs.length > 0 && runs.every((r) => r?.kind === 'text' || r?.kind === 'tab')) {
        // SD-3706: Word takes caret formatting from the preceding character; we take the following run.
        let acc = 0;
        let chosen: LooseRecord | null = null;
        for (const run of runs) {
          const len = projectionRunSelectionLength(run);
          if (caretOffset >= acc && caretOffset < acc + len) {
            chosen = run;
            break;
          }
          acc += len;
        }
        if (!chosen) {
          for (let i = runs.length - 1; i >= 0 && !chosen; i -= 1) {
            if (runs[i]?.kind === 'text') chosen = runs[i]!;
          }
          chosen ??= runs[runs.length - 1] ?? null;
        }
        if (!chosen) return {};
        return runFontValues(chosen);
      }
    }

    const segments = selectionTextSegments(selection);
    if (segments.length > 0) {
      const rangeFamilies = new Set<string>();
      const rangeSizes = new Set<string>();
      let rangeSawRun = false;
      let offsetSafe = true;
      for (const seg of segments) {
        const block = flatBlocks.find((b) => projectionBlockMatchesId(b, seg.blockId));
        if (!block) return {};
        const runs = Array.isArray(block.runs) ? (block.runs as LooseRecord[]) : [];
        if (runs.length === 0) continue;
        if (!runs.every((r) => r?.kind === 'text' || r?.kind === 'tab')) {
          offsetSafe = false;
          break;
        }
        let acc = 0;
        for (const run of runs) {
          const len = projectionRunSelectionLength(run);
          const runStart = acc;
          const runEnd = acc + len;
          if (runStart < seg.end && runEnd > seg.start) {
            rangeSawRun = true;
            const values = runFontValues(run);
            if (values.fontFamily) rangeFamilies.add(values.fontFamily);
            if (values.fontSize) rangeSizes.add(values.fontSize);
          }
          acc = runEnd;
        }
      }
      if (offsetSafe && rangeSawRun) {
        const projection: ProjectedInlineSelectionValues = {};
        if (rangeFamilies.size === 1) projection.fontFamily = [...rangeFamilies][0];
        if (rangeSizes.size === 1) projection.fontSize = [...rangeSizes][0];
        return projection;
      }
    }

    const families = new Set<string>();
    const sizes = new Set<string>();
    let sawRun = false;
    for (const block of flatBlocks) {
      const matchesSelection = [...blockIds].some((id) => projectionBlockMatchesId(block, id));
      if (!matchesSelection) continue;
      const runs = Array.isArray(block.runs) ? (block.runs as LooseRecord[]) : [];
      for (const run of runs) {
        if (run?.kind !== 'text') continue;
        sawRun = true;
        const values = runFontValues(run);
        if (values.fontFamily) families.add(values.fontFamily);
        if (values.fontSize) sizes.add(values.fontSize);
      }
    }
    if (!sawRun) return {};
    const projection: ProjectedInlineSelectionValues = {};
    if (families.size === 1) projection.fontFamily = [...families][0];
    if (sizes.size === 1) projection.fontSize = [...sizes][0];
    return projection;
  };

  const resolveEffectiveMarkValuesFromLayout = (selection: SelectionSlice): EffectiveMarkValues => {
    const applied = appliedSelectionPresentation(selection);
    if (applied) return applied.inlineStyle ?? {};
    const host = getHost();
    const blockIds = new Set(selectionBlockIds(selection));
    if (blockIds.size === 0) return {};
    const readByIds = host?.readMountedProjectionBlocksByIds;
    const readAll = host?.readMountedProjectionBlocks;
    if (typeof readByIds !== 'function' && typeof readAll !== 'function') return {};
    const blocks = safeCall<unknown>(() => {
      if (typeof readByIds !== 'function') return (readAll as AnyFn).call(host);
      const story = selectionStoryLocator(selection);
      return story ? readByIds.call(host, [...blockIds], story) : readByIds.call(host, [...blockIds]);
    }, null);
    if (!Array.isArray(blocks)) return {};
    const flatBlocks = collectProjectionTextBlocks(blocks);
    const runMarkValues = (run: LooseRecord): EffectiveMarkValues => ({
      bold: run.bold === true,
      italic: run.italic === true,
      underline: run.underline != null,
      strikethrough: run.strike === true,
    });
    const collapseMarkSets = (sets: Record<EffectiveMarkKey, Set<boolean>>): EffectiveMarkValues => {
      const out: EffectiveMarkValues = {};
      for (const key of EFFECTIVE_MARK_KEYS) {
        const set = sets[key];
        if (set.size === 1) out[key] = [...set][0];
      }
      return out;
    };

    const caret = collapsedTextAddressFromSelection(selection);
    const caretOffset =
      caret && typeof (caret.range as LooseRecord)?.start === 'number'
        ? ((caret.range as LooseRecord).start as number)
        : null;
    if (caret && caretOffset !== null && blockIds.has(caret.blockId as string)) {
      const block = flatBlocks.find((b) => projectionBlockMatchesId(b, caret.blockId as string));
      const runs = block && Array.isArray(block.runs) ? (block.runs as LooseRecord[]) : null;
      if (runs && runs.length > 0 && runs.every((r) => r?.kind === 'text' || r?.kind === 'tab')) {
        let acc = 0;
        let chosen: LooseRecord | null = null;
        for (const run of runs) {
          const len = projectionRunSelectionLength(run);
          if (caretOffset >= acc && caretOffset < acc + len) {
            chosen = run;
            break;
          }
          acc += len;
        }
        if (!chosen) {
          for (let i = runs.length - 1; i >= 0 && !chosen; i -= 1) {
            if (runs[i]?.kind === 'text') chosen = runs[i]!;
          }
          chosen ??= runs[runs.length - 1] ?? null;
        }
        if (!chosen) return {};
        return runMarkValues(chosen);
      }
    }

    const segments = selectionTextSegments(selection);
    if (segments.length > 0) {
      const rangeSets: Record<EffectiveMarkKey, Set<boolean>> = {
        bold: new Set(),
        italic: new Set(),
        underline: new Set(),
        strikethrough: new Set(),
      };
      let rangeSawRun = false;
      let offsetSafe = true;
      for (const seg of segments) {
        const block = flatBlocks.find((b) => projectionBlockMatchesId(b, seg.blockId));
        if (!block) return {};
        const runs = Array.isArray(block.runs) ? (block.runs as LooseRecord[]) : [];
        if (runs.length === 0) continue;
        if (!runs.every((r) => r?.kind === 'text' || r?.kind === 'tab')) {
          offsetSafe = false;
          break;
        }
        let acc = 0;
        for (const run of runs) {
          const len = projectionRunSelectionLength(run);
          const runStart = acc;
          const runEnd = acc + len;
          if (runStart < seg.end && runEnd > seg.start) {
            rangeSawRun = true;
            const values = runMarkValues(run);
            for (const key of EFFECTIVE_MARK_KEYS) rangeSets[key].add(values[key]!);
          }
          acc = runEnd;
        }
      }
      if (offsetSafe && rangeSawRun) return collapseMarkSets(rangeSets);
    }

    const wholeSets: Record<EffectiveMarkKey, Set<boolean>> = {
      bold: new Set(),
      italic: new Set(),
      underline: new Set(),
      strikethrough: new Set(),
    };
    let sawWholeRun = false;
    for (const block of flatBlocks) {
      const matchesSelection = [...blockIds].some((id) => projectionBlockMatchesId(block, id));
      if (!matchesSelection) continue;
      const runs = Array.isArray(block.runs) ? (block.runs as LooseRecord[]) : [];
      for (const run of runs) {
        if (run?.kind !== 'text') continue;
        sawWholeRun = true;
        const values = runMarkValues(run);
        for (const key of EFFECTIVE_MARK_KEYS) wholeSets[key].add(values[key]!);
      }
    }
    if (!sawWholeRun) return {};
    return collapseMarkSets(wholeSets);
  };

  type ProjectedInlineValuesRead = {
    values: ProjectedInlineSelectionValues;
    effectiveUniformityStatus: SliceStatus;
  };

  const completeProjectedInlineValues = (
    selection: SelectionSlice,
    direct: ProjectedInlineSelectionValues,
    effectiveInput = effectiveInlineUniformityInput(selection),
  ): ProjectedInlineValuesRead => {
    if (
      direct.fontFamily !== undefined &&
      direct.fontSize !== undefined &&
      direct.color !== undefined &&
      direct.highlight !== undefined
    ) {
      return { values: direct, effectiveUniformityStatus: 'ready' };
    }
    const resolved = resolveEffectiveInlineValuesFromLayout(selection);
    const combined: ProjectedInlineSelectionValues = {
      ...(resolved.fontFamily !== undefined ? { fontFamily: resolved.fontFamily } : {}),
      ...(resolved.fontSize !== undefined ? { fontSize: resolved.fontSize } : {}),
      ...(resolved.color !== undefined ? { color: resolved.color } : {}),
      ...(resolved.highlight !== undefined ? { highlight: resolved.highlight } : {}),
      ...direct,
    };
    if (!selection.empty && (combined.fontFamily === undefined || combined.fontSize === undefined)) {
      const uniformity = resolveEffectiveInlineUniformityValues(selection, effectiveInput);
      if (uniformity.values) {
        if (combined.fontFamily === undefined && uniformity.values.fontFamily !== undefined) {
          combined.fontFamily = uniformity.values.fontFamily;
        }
        if (combined.fontSize === undefined && uniformity.values.fontSize !== undefined) {
          combined.fontSize = uniformity.values.fontSize;
        }
      }
      return { values: combined, effectiveUniformityStatus: uniformity.status };
    }
    if (selection.empty && selectionPresentationReader() && !appliedSelectionPresentation(selection)) {
      return { values: combined, effectiveUniformityStatus: 'pending' };
    }
    return { values: combined, effectiveUniformityStatus: 'ready' };
  };

  const EFFECTIVE_INLINE_UNIFORMITY_KEYS = [
    'fontFamily',
    'fontSize',
    'bold',
    'italic',
    'underline',
    'strikethrough',
  ] as const;

  function effectiveInlineUniformityInput(selection: SelectionSlice): LooseRecord | null {
    const cellTarget = currentCellSelectionTarget();
    const paintedTarget = cellTarget ? null : currentUnrepresentableSelectionTarget(selection);
    const target = cellTarget ?? paintedTarget ?? selection.selectionTarget;
    if (!target) return null;
    const tableCellSelection = cellTarget ? tableCellSelectionForTarget(cellTarget) : null;
    return {
      target,
      offsetSpace: cellTarget || paintedTarget ? 'selection' : 'kernel',
      ...(tableCellSelection ? { tableCellSelection } : {}),
    };
  }

  function effectiveInlineUniformityCacheKey(
    selection: SelectionSlice,
    input = effectiveInlineUniformityInput(selection),
  ): string | null {
    if (!input) return null;
    const signature = input.tableCellSelection
      ? `${selectionKey({ selectionTarget: input.target })}|cells:${JSON.stringify(input.tableCellSelection)}`
      : (selectionEffectiveUniformitySignature(selection) ?? selectionSignature(selection));
    return `effInline:${signature}`;
  }

  const readEffectiveInlineUniformityCached = (
    selection: SelectionSlice,
    input = effectiveInlineUniformityInput(selection),
  ): { value: Record<string, EffectiveInlineUniformityState> | null; status: SliceStatus } => {
    const key = effectiveInlineUniformityCacheKey(selection, input);
    if (!input || key === null) return { value: null, status: 'ready' };
    const doc = getDoc();
    const op = resolveDocOperation(doc, 'format.readEffectiveInlineUniformity');
    if (!op) return { value: null, status: 'ready' };
    return readAsync(
      key,
      contentToken(),
      () => op({ ...input, keys: EFFECTIVE_INLINE_UNIFORMITY_KEYS }),
      readEffectiveInlineUniformityStates,
    );
  };

  const resolveEffectiveInlineUniformityValues = (
    selection: SelectionSlice,
    input = effectiveInlineUniformityInput(selection),
  ): {
    values: Pick<ProjectedInlineSelectionValues, 'fontFamily' | 'fontSize'> | null;
    status: SliceStatus;
  } => {
    const { value: states, status } = readEffectiveInlineUniformityCached(selection, input);
    if (!states) return { values: null, status };
    const uniform = (key: 'fontFamily' | 'fontSize'): string | undefined => {
      const entry = states[key];
      if (entry?.state !== 'uniform') return undefined;
      return key === 'fontFamily' ? normalizeLayoutFontFamily(entry.value) : entry.value;
    };
    return {
      values: { fontFamily: uniform('fontFamily'), fontSize: uniform('fontSize') },
      status,
    };
  };

  const resolveEffectiveMarkUniformityValues = (
    selection: SelectionSlice,
  ): { values: EffectiveMarkValues | null; status: SliceStatus } => {
    const { value: states, status } = readEffectiveInlineUniformityCached(selection);
    if (!states) return { values: null, status };
    const values: EffectiveMarkValues = {};
    for (const key of EFFECTIVE_MARK_KEYS) {
      const entry = states[key];
      if (entry?.state === 'uniform' && (entry.value === 'true' || entry.value === 'false')) {
        values[key] = entry.value === 'true';
      }
    }
    return { values, status };
  };

  const effectiveMarkActiveState = (descriptor: CommandDescriptor, selection: SelectionSlice): boolean | null => {
    const mark = descriptor.activeMark;
    if (!mark || !(EFFECTIVE_MARK_KEYS as readonly string[]).includes(mark)) return null;
    const key = mark as EffectiveMarkKey;
    const fromLayout = resolveEffectiveMarkValuesFromLayout(selection)[key];
    if (fromLayout !== undefined) return fromLayout;
    const { values } = resolveEffectiveMarkUniformityValues(selection);
    const fromWorker = values?.[key];
    return fromWorker !== undefined ? fromWorker : null;
  };

  const inlineToggleStateIsCurrent = (commandId: string, selection: SelectionSlice): boolean => {
    const descriptor = getCommandDescriptor(commandId);
    const mark = descriptor?.activeMark;
    if (!mark || !(EFFECTIVE_MARK_KEYS as readonly string[]).includes(mark)) return true;
    if (resolveEffectiveMarkValuesFromLayout(selection)[mark as EffectiveMarkKey] !== undefined) return true;
    if (!resolveDocOperation(getDoc(), 'format.readEffectiveInlineUniformity')) return true;
    const { status } = readEffectiveInlineUniformityCached(selection);
    const key = effectiveInlineUniformityCacheKey(selection);
    return status === 'ready' || (key != null && asyncReads.get(key)?.failedToken === contentToken());
  };

  const readEffectiveInlineUniformityNow = async (
    input: LooseRecord | null,
  ): Promise<Record<string, EffectiveInlineUniformityState> | null> => {
    if (!input) return null;
    const op = resolveDocOperation(getDoc(), 'format.readEffectiveInlineUniformity');
    if (!op) return null;
    try {
      return readEffectiveInlineUniformityStates(await Promise.resolve(op(input)));
    } catch {
      return null;
    }
  };

  const readFormatPainterSourceSelection = async (selection: SelectionSlice): Promise<LooseRecord | null> => {
    const captured = selectionPainterInline.get(selection);
    if (captured) return captured;
    if (!selection.selectionTarget) return null;
    const op = resolveDocOperation(getDoc(), 'format.readSelection');
    if (!op) return null;
    try {
      const result = op({
        target: selection.selectionTarget,
        keys: FORMAT_PAINTER_SELECTION_READ_KEYS,
        view: 'effective',
      });
      return readRecord(readRecord(await Promise.resolve(result))?.properties) ?? null;
    } catch {
      return null;
    }
  };

  const applyEffectiveInlineUniformity = (
    projected: ProjectedInlineSelectionValues,
    direct: ProjectedInlineSelectionValues,
    states: Record<string, EffectiveInlineUniformityState>,
  ): void => {
    for (const key of ['fontFamily', 'fontSize'] as const) {
      if (direct[key] !== undefined) continue;
      const entry = states[key];
      if (entry?.state === 'uniform') {
        projected[key] = key === 'fontFamily' ? normalizeLayoutFontFamily(entry.value) : entry.value;
      } else {
        delete projected[key];
      }
    }
  };

  const projectSelectionInlineValuesWithStatus = (
    selection: SelectionSlice,
    effectiveInput = effectiveInlineUniformityInput(selection),
  ): ProjectedInlineValuesRead => {
    if (!selection.empty && selectionPresentationReader()) {
      if (!appliedSelectionPresentation(selection)) return { values: {}, effectiveUniformityStatus: 'pending' };
      return completeProjectedInlineValues(selection, {}, effectiveInput);
    }
    return completeProjectedInlineValues(
      selection,
      projectInlineValuesFromQueryItem(resolveSelectionTextQueryItem(selection), selection),
      effectiveInput,
    );
  };

  const projectSelectionInlineValues = (
    selection: SelectionSlice,
    effectiveInput = effectiveInlineUniformityInput(selection),
  ): ProjectedInlineSelectionValues => projectSelectionInlineValuesWithStatus(selection, effectiveInput).values;

  const readFormatPainterInlineValues = async (selection: SelectionSlice): Promise<ProjectedInlineSelectionValues> => {
    const effectiveInput = effectiveInlineUniformityInput(selection);
    const doc = getDoc();
    const queryMatch = hostMethod(doc?.query, 'match');
    const request = selectionTextQueryRequest(selection);
    if (!queryMatch || !request) {
      return projectSelectionInlineValues(selection, effectiveInput);
    }

    try {
      const raw = await Promise.resolve(queryMatch(request));
      const result = readNullableRecord(raw);
      const direct = projectInlineValuesFromQueryItem(pickSelectionTextQueryItem(result, selection), selection);
      const completed = completeProjectedInlineValues(selection, direct, effectiveInput);
      if (
        completed.effectiveUniformityStatus !== 'ready' &&
        (direct.fontFamily === undefined || direct.fontSize === undefined)
      ) {
        const effective = await readEffectiveInlineUniformityNow(effectiveInput);
        if (effective) applyEffectiveInlineUniformity(completed.values, direct, effective);
      }
      return completed.values;
    } catch {
      return projectSelectionInlineValues(selection, effectiveInput);
    }
  };

  const readBlockNode = async (address: LooseRecord): Promise<LooseRecord | undefined> => {
    const doc = getDoc();
    if (!doc) return undefined;
    const getNode = hostMethod(doc, 'getNode');
    const getNodeById = hostMethod(doc, 'getNodeById');
    const raw = await Promise.resolve(
      getNode
        ? getNode(address)
        : getNodeById?.({
            nodeId: address['nodeId'],
            nodeType: address['nodeType'],
            story: address['story'] ?? { kind: 'story', storyType: 'body' },
          }),
    );
    return isPlainObject(raw) ? raw : undefined;
  };

  const selectionQueryStatus = (selection: SelectionSlice): SliceStatus => {
    if (!selection.empty && selectionPresentationReader())
      return appliedSelectionPresentation(selection) ? 'ready' : 'pending';
    const doc = getDoc();
    const queryMatch = hostMethod(doc?.query, 'match');
    if (!queryMatch) return 'ready';
    const request = selectionTextQueryRequest(selection);
    if (!request) return 'ready';
    const { status } = readAsync<LooseRecord>(
      `query:${selectionSignature(selection)}`,
      contentToken(),
      () => queryMatch(request),
      readNullableRecord,
    );
    return status;
  };

  const projectInlineValuesWithSettledHold = (selection: SelectionSlice): ProjectedInlineValuesRead => {
    const projection = projectSelectionInlineValuesWithStatus(selection);
    const projected = projection.values;
    const signature = selectionInlineValueSignature(selection);
    if (!signature) return projection;
    if (heldSettledInlineValues?.key !== signature) heldSettledInlineValues = null;
    if (
      selection.status === 'ready' &&
      selectionQueryStatus(selection) === 'ready' &&
      projection.effectiveUniformityStatus === 'ready'
    ) {
      heldSettledInlineValues = { key: signature, values: projected };
      return projection;
    }
    if (heldSettledInlineValues && heldSettledInlineValues.key === signature) {
      return { ...projection, values: { ...heldSettledInlineValues.values, ...projected } };
    }
    return projection;
  };

  const computeCommandStates = (selection: SelectionSlice): Record<string, CommandState> => {
    const doc = getDoc();
    const projectedInlineRead = projectInlineValuesWithSettledHold(selection);
    const projectedInlineValues = projectedInlineRead.values;
    if (
      selection.status === 'ready' &&
      !selection.empty &&
      selectionQueryStatus(selection) === 'ready' &&
      projectedInlineRead.effectiveUniformityStatus === 'ready'
    ) {
      frozenProjectedValues = projectedInlineValues;
      frozenProjectedValuesKey = `${selectionKey(selection)}:${contentToken()}`;
    }
    const ccApi = doc?.contentControls as LooseRecord | undefined;
    const { lockModesById } = computeSelectionContentControlLockModes(ccApi, selection, true);
    const locksForWholeFormat = selectionContentLocks.has(selection)
      ? computeSelectionContentControlLockModes(ccApi, selection).lockModesById
      : lockModesById;
    const states: Record<string, CommandState> = {};
    const previous = state?.toolbar.commands;
    for (const id of allCommandIds()) {
      const computed = computeCommandState(
        id,
        doc,
        selection,
        projectedInlineValues,
        lockModesById,
        locksForWholeFormat,
      );
      const prior = previous?.[id];
      const value = computed.value;
      if (
        prior?.source === 'builtin' &&
        computed.source === 'builtin' &&
        value &&
        typeof value === 'object' &&
        Object.getPrototypeOf(value) === Object.prototype &&
        Object.values(value).every((field) => field === null || typeof field !== 'object') &&
        shallowEqual(prior.value, value)
      )
        computed.value = prior.value;
      states[id] = prior && shallowEqual(prior, computed) ? prior : computed;
    }
    return previous && shallowEqual(previous, states) ? (previous as Record<string, CommandState>) : states;
  };

  const unavailableRouteReason = (doc: LooseRecord | null): SuperDocUIReason => {
    if (doc) return SUPERDOC_UI_REASONS.operationUnavailable;
    return getEditor() ? SUPERDOC_UI_REASONS.documentApiUnavailable : SUPERDOC_UI_REASONS.notReady;
  };

  // SD-3274: Word forbids formatting content inside contentLocked and sdtContentLocked controls.
  const blocksContentStyling = (lockMode: string | undefined): boolean =>
    lockMode === 'contentLocked' || lockMode === 'sdtContentLocked';

  const contentControlLockReason = (lockModesById: ReadonlyMap<string, string>): SuperDocUIReason | undefined => {
    for (const lockMode of lockModesById.values()) {
      if (blocksContentStyling(lockMode)) return SUPERDOC_UI_REASONS.contentControlLocked;
    }
    return undefined;
  };

  const trackDecisionReason = (
    command: { kind: 'accept' | 'reject'; scope: 'id' | 'all' },
    supported: boolean,
    disabledReason: SuperDocUIReason | undefined,
    selection: SelectionSlice,
    doc: LooseRecord | null,
  ): SuperDocUIReason | undefined => {
    if (!supported) {
      return command.scope === 'all' ? SUPERDOC_UI_REASONS.bulkDecisionsDisabled : unavailableRouteReason(doc);
    }
    if (disabledReason) return disabledReason;
    if (command.scope !== 'all' && selection.activeChangeIds.length === 0) {
      if (reviewWarmingSelections.has(selection)) return undefined;
      return SUPERDOC_UI_REASONS.selectionRequired;
    }
    if (command.scope !== 'all') {
      const plan = planSelectionTrackDecision(selection, true);
      if (plan?.kind === 'blocked') return plan.reason;
    }
    return undefined;
  };

  const firstRowsById = <T>(rows: readonly T[] | null | undefined): Map<unknown, T> => {
    const byId = new Map<unknown, T>();
    for (const row of rows ?? []) {
      const id = readEntityId(row);
      if (!byId.has(id)) byId.set(id, row);
    }
    return byId;
  };
  const permissionCurrentRowsById = new WeakMap<readonly TrackChangesItem[], Map<unknown, TrackChangesItem>>();
  const permissionDirectoryRowsById = new WeakMap<readonly unknown[], Map<unknown, unknown>>();
  const rowsByIdForRevision = <T>(
    cache: WeakMap<readonly T[], Map<unknown, T>>,
    rows: readonly T[] | null | undefined,
  ): Map<unknown, T> => {
    if (!rows) return new Map();
    const cached = cache.get(rows);
    if (cached) return cached;
    const byId = firstRowsById(rows);
    cache.set(rows, byId);
    return byId;
  };

  const trackChangePermissionLookup = (): ((id: string) => TrackChangeInfo | null) => {
    syncCoordinatorEditor();
    let current: Map<unknown, TrackChangesItem> | null = null;
    let items: readonly unknown[] | null;
    if (hasV2ReviewWindowFeed()) {
      current = rowsByIdForRevision(permissionCurrentRowsById, readAllStoryTrackChanges());
      const directory = asyncReads.get('trackChanges');
      items = directory?.hasSettled && Array.isArray(directory.value) ? directory.value : null;
    } else {
      items = readTrackChangesDirectory('trackChanges:all').value;
    }
    let rows: Map<unknown, unknown> | null = null;
    return (id) => {
      const found = current?.get(id);
      if (found) return trackChangesItemPayload(found);
      rows ??= rowsByIdForRevision(permissionDirectoryRowsById, items);
      const projected = projectTrackChangesItem(rows.get(id));
      return projected ? trackChangesItemPayload(projected) : null;
    };
  };

  const trackedChangeDecisionPermissionReason = (
    kind: 'accept' | 'reject',
    ids: readonly string[],
  ): SuperDocUIReason | undefined => {
    const canPerform = superdoc.canPerformPermission;
    if (typeof canPerform !== 'function' || ids.length === 0) return undefined;
    const currentUser =
      superdoc.config && typeof superdoc.config === 'object'
        ? ((superdoc.config as LooseRecord).user as LooseRecord | null)
        : null;
    const builtInPolicy = readBuiltInTrackedChangePermissionPolicy(superdoc, canPerform);
    const builtInDecisions = builtInPolicy
      ? {
          ownAllowed: builtInPolicy(kind === 'accept' ? 'RESOLVE_OWN' : 'REJECT_OWN'),
          otherAllowed: builtInPolicy(kind === 'accept' ? 'RESOLVE_OTHER' : 'REJECT_OTHER'),
        }
      : null;
    if (builtInDecisions && builtInDecisions.ownAllowed === builtInDecisions.otherAllowed) {
      return builtInDecisions.ownAllowed ? undefined : SUPERDOC_UI_REASONS.permissionDenied;
    }
    const findTrackChangeForPermission = trackChangePermissionLookup();
    if (builtInDecisions) {
      const { ownAllowed, otherAllowed } = builtInDecisions;
      for (const id of ids) {
        const trackedChange = findTrackChangeForPermission(id);
        if (!trackedChange) return SUPERDOC_UI_REASONS.permissionDenied;
        const allowed = trackedChangeOwnedByCurrentUser(trackedChange, currentUser) ? ownAllowed : otherAllowed;
        if (!allowed) return SUPERDOC_UI_REASONS.permissionDenied;
      }
      return undefined;
    }
    for (const id of ids) {
      const trackedChange = findTrackChangeForPermission(id);
      const isOwn = trackedChange ? trackedChangeOwnedByCurrentUser(trackedChange, currentUser) : false;
      const permission =
        kind === 'accept' ? (isOwn ? 'RESOLVE_OWN' : 'RESOLVE_OTHER') : isOwn ? 'REJECT_OWN' : 'REJECT_OTHER';
      const permissions = trackedChange
        ? [permission]
        : kind === 'accept'
          ? ['RESOLVE_OWN', 'RESOLVE_OTHER']
          : ['REJECT_OWN', 'REJECT_OTHER'];
      for (const candidate of permissions) {
        let allowed: unknown;
        try {
          const permissionChange = trackedChange ?? { id };
          allowed = canPerform.call(superdoc, {
            permission: candidate,
            trackedChange: permissionChange,
            comment: null,
          });
        } catch {
          return trackedChange ? undefined : SUPERDOC_UI_REASONS.permissionDenied;
        }
        if (allowed === false || (!trackedChange && allowed !== true)) return SUPERDOC_UI_REASONS.permissionDenied;
      }
    }
    return undefined;
  };

  const hostCommandSupport = (command: string): LooseRecord | null => {
    const getCapabilities = hostMethod(getHost(), 'getCapabilities');
    const capabilities = safeCall<unknown>(getCapabilities ?? undefined, null);
    const editableSubset = isPlainObject(capabilities) ? capabilities.editableSubset : undefined;
    const commands = isPlainObject(editableSubset) ? editableSubset.commands : undefined;
    if (Array.isArray(commands)) {
      return (commands as LooseRecord[]).find((entry) => entry?.command === command || entry?.id === command) ?? null;
    }
    if (commands && typeof commands === 'object') {
      const record = (commands as LooseRecord)[command];
      return readRecord(record) ?? null;
    }
    return null;
  };

  const bulkTrackDecisionBlockedReason = (
    command: { kind: 'accept' | 'reject'; scope: 'id' | 'all' },
    tcApi?: LooseRecord,
  ): SuperDocUIReason | undefined => {
    if (command.scope !== 'all') return undefined;
    if (typeof tcApi?.[`${command.kind}All`] === 'function') return undefined;
    const support = hostCommandSupport(`trackedChanges.${command.kind}All`);
    if (support && (support.status === 'supported' || support.enabled === true)) return undefined;
    return SUPERDOC_UI_REASONS.bulkDecisionsDisabled;
  };

  const canStorePendingInlineFormat = (selection: SelectionSlice): boolean =>
    selection.empty &&
    collapsedTextAddressFromSelection(selection) != null &&
    typeof getHost()?.setPendingInlineFormat === 'function';

  type PendingListRequest = {
    editor: ReturnType<typeof getEditor>;
    doc: unknown;
    mode: ReturnType<typeof readDocumentMode>;
    kind: 'bullet' | 'ordered';
    optionsKey: string;
    scope: string | null;
    scopePromise: Promise<string | null>;
    decisionSettled: Promise<void>;
    repeatIntent: {
      acceptsRepeats: boolean;
      committed: boolean;
      landedAfter: number;
      commandId: string;
      views: Set<string>;
      sourceResult: (() => Promise<CommandExecutionResult>) | null;
      state: Promise<unknown> | null;
    };
    result: Promise<CommandExecutionResult>;
    cancelled: boolean;
    cancel: (reason?: unknown) => void;
  };
  const pendingListRequests = new Set<PendingListRequest>();
  const listCommandSourceSettlements = new WeakMap<SelectionSlice, Promise<CommandExecutionResult>>();
  const capturedListApplications = new WeakMap<SelectionSlice, (input: unknown) => unknown>();
  let nextListRequest = 0;
  const listTableSelection = (
    selection: SelectionSlice,
  ): { tableId: string; story: { kind: 'story'; storyType: 'body' }; cellIds: string[] } | null => {
    const table = selection.tableSelection;
    if (
      table?.kind !== 'tableCells' ||
      table.selectionMode !== 'cells' ||
      !table.tableId ||
      !Array.isArray(table.cells) ||
      table.cells.length === 0 ||
      table.cells.some((cell) => !cell || typeof cell.nodeId !== 'string' || !cell.nodeId)
    )
      return null;
    const story = table.story ?? selectionStory(selection);
    if (story.kind !== 'story' || story.storyType !== 'body') return null;
    const cellIds = table.cells.map((cell) => cell.nodeId).sort();
    return new Set(cellIds).size === cellIds.length
      ? { tableId: table.tableId, story: { kind: 'story', storyType: 'body' }, cellIds }
      : null;
  };
  const notePublishedListViews = (): void => {
    if (!pendingListRequests.size) return;
    const scope = safeCall(() => listSelectionScope(state.selection), null);
    for (const { repeatIntent } of pendingListRequests)
      repeatIntent.views.add(`${state.toolbar.commands[repeatIntent.commandId]?.active === true}${scope}`);
  };

  const listSelectionScope = (selection: SelectionSlice): string | null => {
    if (selection.tableSelection?.selectionMode === 'cells') {
      const table = listTableSelection(selection);
      return table
        ? JSON.stringify([storyLocatorSignature(table.story), { tableId: table.tableId, cellIds: table.cellIds }])
        : null;
    }
    const blocks = selectionBlockIds(selection);
    return blocks.length ? JSON.stringify([storyLocatorSignature(selectionStory(selection)), blocks]) : null;
  };
  const listCommandIsPending = (kind: 'bullet' | 'ordered', selection: SelectionSlice): boolean => {
    const scope = listSelectionScope(selection);
    return [...pendingListRequests].some(
      (request) =>
        !request.cancelled &&
        request.editor === getEditor() &&
        request.doc === getEditor()?.doc &&
        request.mode === readDocumentMode() &&
        request.kind === kind &&
        (request.scope == null || scope == null || request.scope === scope),
    );
  };

  const inlineFormattingRefused = (descriptor: CommandDescriptor, selection: SelectionSlice): boolean => {
    return descriptor.inline?.kind === 'clear' && selectionTouchesDeletedText(selection);
  };

  const computeCommandState = (
    id: string,
    doc: LooseRecord | null,
    selection: SelectionSlice,
    projectedInlineValues: ProjectedInlineSelectionValues,
    lockModesById: ReadonlyMap<string, string> = new Map(),
    locksForWholeFormat = lockModesById,
  ): CommandState => {
    if (customCommands.has(id)) {
      const partial = safeCall<Partial<CommandState>>(
        customCommands.get(id)!.getState
          ? () => customCommands.get(id)!.getState!(buildCustomCommandContext(undefined))
          : undefined,
        {},
      );
      return normalizeCommandState({ supported: true, enabled: true, ...partial }, 'custom');
    }
    const readonly = documentIsReadOnly();
    const listKind = listToggleKind(id);
    if (listKind) {
      const editCommands = getEditCommands();
      const lists = editCommands?.lists as LooseRecord | undefined;
      const apply = lists?.apply;
      if (typeof apply === 'function') {
        const entry = readListApplyStateEntry();
        const shippedStatus = typeof entry?.shippedStatus === 'string' ? entry.shippedStatus : null;
        const supported = shippedStatus !== 'not-shipped' && shippedStatus !== 'disabled';
        const missingTarget = hostMethod(doc?.selection, 'current') != null && listSelectionScope(selection) == null;
        const enabled = supported && !missingTarget && (typeof entry?.enabled === 'boolean' ? entry.enabled : true);
        const activeSeed = supported ? readListActiveSeed(entry) : null;
        if (readonly) {
          return normalizeCommandState(
            {
              enabled: false,
              active: activeSeed === listKind,
              supported,
              value: entry?.value,
              reason: SUPERDOC_UI_REASONS.documentReadonly,
            },
            'builtin',
          );
        }
        return normalizeCommandState(
          {
            enabled,
            active: activeSeed === listKind,
            supported,
            value: entry?.value,
            pending: listCommandIsPending(listKind, selection),
            reason: supported && missingTarget ? SUPERDOC_UI_REASONS.selectionRequired : undefined,
          },
          'builtin',
        );
      }
    }
    const trackCommand = trackDecisionCommand(id);
    if (trackCommand) {
      const tcApi = doc?.trackChanges as LooseRecord | undefined;
      const supportsSingle = typeof tcApi?.decide === 'function' || typeof tcApi?.[trackCommand.kind] === 'function';
      const supportsAll =
        typeof tcApi?.decide === 'function' || typeof tcApi?.[`${trackCommand.kind}All`] === 'function';
      const supported = trackCommand.scope === 'all' ? supportsAll : supportsSingle;
      const reason =
        bulkTrackDecisionBlockedReason(trackCommand, tcApi) ??
        trackDecisionReason(trackCommand, supported, trackedChangeDecisionDisabledReason(), selection, doc) ??
        (trackCommand.scope === 'all'
          ? undefined
          : trackedChangeDecisionPermissionReason(trackCommand.kind, selection.activeChangeIds));
      return normalizeCommandState({ enabled: reason == null, active: false, supported, reason }, 'builtin');
    }
    if (id === 'apply-format') {
      return normalizeCommandState(
        {
          supported: true,
          enabled: !readonly && !!getEditor() && painter.mode !== 'idle',
          active: false,
          ...(readonly ? { reason: SUPERDOC_UI_REASONS.documentReadonly } : {}),
        },
        'builtin',
      );
    }
    if (id === 'copy-format') {
      if (readonly) {
        return normalizeCommandState({ supported: true, enabled: false, active: false }, 'builtin');
      }
      if (!getEditor()) {
        return normalizeCommandState(
          { supported: true, enabled: false, active: false, reason: SUPERDOC_UI_REASONS.notReady },
          'builtin',
        );
      }
      return normalizeCommandState({ supported: true, enabled: true, active: painter.mode !== 'idle' }, 'builtin');
    }
    const descriptor = getCommandDescriptor(id);
    if (!descriptor) {
      return normalizeCommandState(
        { enabled: false, active: false, supported: false, reason: SUPERDOC_UI_REASONS.commandUnsupported },
        'unsupported',
      );
    }
    if (descriptor.disposition !== 'routed') {
      return normalizeCommandState(
        {
          enabled: false,
          active: false,
          supported: false,
          reason: descriptor.reason ?? SUPERDOC_UI_REASONS.commandUnsupported,
        },
        descriptor.disposition === 'unsupported' ? 'unsupported' : 'builtin',
      );
    }
    if (inlineFormattingRefused(descriptor, selection)) {
      return normalizeCommandState(
        {
          enabled: false,
          active: false,
          supported: true,
          reason: readonly
            ? SUPERDOC_UI_REASONS.documentReadonly
            : SUPERDOC_UI_REASONS.deletedTextFormattingUnsupported,
        },
        'builtin',
      );
    }
    if (descriptor.instanceRoute) {
      return computeInstanceCommandState(descriptor);
    }
    if (descriptor.table) {
      return computeTableCommandState(descriptor, doc, readonly);
    }
    if (descriptor.inline?.kind === 'clear') {
      if (descriptor.mutates && readonly) {
        return normalizeCommandState(
          { enabled: false, active: false, supported: true, reason: SUPERDOC_UI_REASONS.documentReadonly },
          'builtin',
        );
      }
      const lockReason = contentControlLockReason(locksForWholeFormat);
      if (lockReason) {
        return normalizeCommandState({ enabled: false, active: false, supported: true, reason: lockReason }, 'builtin');
      }
      const enabled = selectionBlockIds(selection).length > 0 || resolveInlineCommandTarget(selection) != null;
      return normalizeCommandState(
        {
          enabled,
          active: false,
          supported: true,
          reason: enabled ? undefined : SUPERDOC_UI_REASONS.selectionRequired,
        },
        'builtin',
      );
    }
    const route = descriptor.docRoute;
    if (!route) {
      return normalizeCommandState(
        { enabled: false, active: false, supported: false, reason: SUPERDOC_UI_REASONS.commandUnsupported },
        'unsupported',
      );
    }
    const op = resolveDocOperation(doc, route);
    if (op == null) {
      return normalizeCommandState(
        { enabled: false, active: false, supported: false, reason: unavailableRouteReason(doc) },
        'builtin',
      );
    }
    const mirroredEditCommandState = readMirroredEditCommandStateEntry(id);
    if (mirroredEditCommandState) {
      const shippedStatus = mirroredEditCommandState.shippedStatus;
      const supported = shippedStatus !== 'not-shipped' && shippedStatus !== 'disabled';
      const mirroredEnabled =
        typeof mirroredEditCommandState.enabled === 'boolean' ? mirroredEditCommandState.enabled : true;
      const isHistoryCommand = id === 'undo' || id === 'redo';
      const historyUnread = isHistoryCommand && mirroredEditCommandState.historyResolved === false;
      const isEmptyHistoryStack =
        isHistoryCommand &&
        supported &&
        mirroredEnabled === false &&
        mirroredEditCommandState.reason === null &&
        !historyUnread;
      const reason =
        mirroredEditCommandState.reason === undefined
          ? undefined
          : isEmptyHistoryStack
            ? SUPERDOC_UI_REASONS.historyEmpty
            : historyUnread
              ? SUPERDOC_UI_REASONS.notReady
              : coerceSuperDocUIReason(mirroredEditCommandState.reason, SUPERDOC_UI_REASONS.commandUnsupported);
      if (descriptor.mutates && readonly) {
        return normalizeCommandState(
          { enabled: false, active: false, supported, reason: SUPERDOC_UI_REASONS.documentReadonly },
          'builtin',
        );
      }
      return normalizeCommandState(
        {
          enabled: supported && mirroredEnabled,
          active: false,
          supported,
          reason,
        },
        'builtin',
      );
    }
    const active = commandActiveState(descriptor, doc, selection);
    const value = routedCommandValue(descriptor, doc, selection, projectedInlineValues);
    if (descriptor.list?.mode === 'indent' || descriptor.list?.mode === 'outdent') {
      return computeHybridIndentCommandState(descriptor, doc, readonly, selection, active, value);
    }
    if (descriptor.list?.mode === 'toggle-seed') {
      return computeListToggleCommandState(descriptor, doc, readonly, selection, active, value);
    }
    if (descriptor.mutates && readonly) {
      return normalizeCommandState(
        { enabled: false, active, supported: true, value, reason: SUPERDOC_UI_REASONS.documentReadonly },
        'builtin',
      );
    }
    if (descriptor.fontStep && value !== undefined && stepFontSize(Number(value), descriptor.fontStep) === null) {
      return normalizeCommandState(
        { enabled: false, active, supported: true, value, reason: SUPERDOC_UI_REASONS.operationUnavailable },
        'builtin',
      );
    }
    if (descriptor.inline && !resolveInlineCommandTarget(selection)) {
      const lockReason = contentControlLockReason(lockModesById);
      if (lockReason) {
        return normalizeCommandState({ enabled: false, active, supported: true, value, reason: lockReason }, 'builtin');
      }
      return normalizeCommandState(
        canStorePendingInlineFormat(selection)
          ? { enabled: true, active, supported: true, value }
          : { enabled: false, active, supported: true, value, reason: SUPERDOC_UI_REASONS.rangeSelectionRequired },
        'builtin',
      );
    }
    const cellParagraphScope = descriptor.blockParagraph ? selectionCellParagraphScope(selection) : null;
    if (
      (descriptor.blockParagraph || descriptor.list) &&
      selectionBlockIds(selection).length === 0 &&
      !cellParagraphScope
    ) {
      return normalizeCommandState(
        { enabled: false, active, supported: true, value, reason: SUPERDOC_UI_REASONS.selectionRequired },
        'builtin',
      );
    }
    if (cellParagraphScope && typeof doc?.find !== 'function') {
      return normalizeCommandState(
        { enabled: false, active, supported: false, value, reason: unavailableRouteReason(doc) },
        'builtin',
      );
    }
    if (descriptor.field && !isHeaderFooterCaret(selection)) {
      return normalizeCommandState(
        { enabled: false, active, supported: true, reason: SUPERDOC_UI_REASONS.contextUnavailable },
        'builtin',
      );
    }
    if (descriptor.pageNumbers && readDocumentMode() === 'suggesting') {
      return normalizeCommandState(
        { enabled: false, active, supported: true, reason: SUPERDOC_UI_REASONS.operationUnavailable },
        'builtin',
      );
    }
    if (
      descriptor.link &&
      !active &&
      selectionTextAddresses(selection).length === 0 &&
      !collapsedTextAddressFromSelection(selection)
    ) {
      return normalizeCommandState(
        { enabled: false, active, supported: true, reason: SUPERDOC_UI_REASONS.rangeSelectionRequired },
        'builtin',
      );
    }
    if (descriptor.inline) {
      const lockReason = contentControlLockReason(lockModesById);
      if (lockReason) {
        return normalizeCommandState({ enabled: false, active, supported: true, value, reason: lockReason }, 'builtin');
      }
    }
    return normalizeCommandState({ enabled: true, active, supported: true, value }, 'builtin');
  };

  function hyperlinkOverlapsSelection(link: LooseRecord, selection: SelectionSlice): boolean {
    if (storyLocatorSignature(readEntityStory(link)) !== storyLocatorSignature(selectionStoryLocator(selection))) {
      return false;
    }
    const anchor = (link.address as LooseRecord | undefined)?.anchor as LooseRecord | undefined;
    const start = anchor?.start as LooseRecord | undefined;
    const end = anchor?.end as LooseRecord | undefined;
    const linkBlockId = typeof start?.blockId === 'string' ? start.blockId : null;
    const linkEndBlockId = typeof end?.blockId === 'string' ? end.blockId : null;
    if (!linkBlockId || !linkEndBlockId) return false;
    const linkStart = typeof start?.offset === 'number' ? start.offset : null;
    const linkEnd = typeof end?.offset === 'number' ? end.offset : null;
    if (linkStart == null || linkEnd == null) return false;

    for (const segment of textTargetSegments(selection.target)) {
      const segmentBlockId = typeof segment?.blockId === 'string' ? segment.blockId : null;
      if (!segmentBlockId) continue;
      const range = segment.range;
      const rangeStart = typeof range?.start === 'number' ? range.start : null;
      const rangeEnd = typeof range?.end === 'number' ? range.end : null;
      if (rangeStart == null || rangeEnd == null) continue;
      if (linkBlockId !== linkEndBlockId) {
        if (segmentBlockId === linkBlockId && rangeEnd > linkStart) return true;
        if (segmentBlockId === linkEndBlockId && rangeStart < linkEnd) return true;
        continue;
      }
      if (segmentBlockId !== linkBlockId) continue;
      if (rangeStart === rangeEnd) {
        if (rangeStart >= linkStart && rangeStart <= linkEnd) return true;
        continue;
      }
      if (Math.max(rangeStart, linkStart) < Math.min(rangeEnd, linkEnd)) return true;
    }
    return false;
  }

  const resolveCurrentHyperlink = (doc: LooseRecord | null, selection: SelectionSlice): LooseRecord | null => {
    const listLinks = hostMethod(doc?.hyperlinks, 'list');
    if (!listLinks) return null;
    const blockIds = selectionBlockIds(selection);
    if (!canProbeEverySelectedBlock(blockIds)) return null;
    const story = selectionStoryLocator(selection);
    for (const blockId of blockIds) {
      const within = paragraphTarget(blockId, story);
      const { value: result } = readAsync<LooseRecord>(
        story ? `hyperlinks:${storyLocatorSignature(story)}:${blockId}` : `hyperlinks:${blockId}`,
        contentToken(),
        () => listLinks({ within }),
        readNullableRecord,
      );
      const items = result && Array.isArray(result.items) ? (result.items as LooseRecord[]) : [];
      const hit = items.find((item) => hyperlinkOverlapsSelection(item, selection));
      if (hit) return hit;
    }
    return null;
  };

  const commandActiveState = (
    descriptor: CommandDescriptor,
    doc: LooseRecord | null,
    selection: SelectionSlice,
  ): boolean => {
    if (descriptor.link) return resolveCurrentHyperlink(doc, selection) != null;
    if (descriptor.list?.mode === 'toggle-seed' && descriptor.list.seed) {
      return readListSeed(doc, selection) === descriptor.list.seed;
    }
    const pending = pendingInlineActive(descriptor);
    if (pending !== null) return pending;
    const optimistic = optimisticInlineToggles.get(descriptor.id);
    if (optimistic && optimistic.selectionSignature === selectionInlineValueSignature(selection)) {
      return optimistic.active;
    }
    const effective = effectiveMarkActiveState(descriptor, selection);
    if (effective !== null) return effective;
    return commandIsActive(descriptor, selection);
  };

  const openingInlineValue = (
    descriptor: CommandDescriptor,
    doc: LooseRecord | null,
    selection: SelectionSlice,
  ): string | undefined => {
    const key = descriptor.inline?.key;
    if ((key !== 'fontFamily' && key !== 'fontSize') || descriptor.fontStep || doc !== getDoc()) return undefined;
    if (selection.target || selection.selectionTarget || selection.tableSelection) return undefined;
    const presentation = readSelectionPresentation();
    if (!presentation || normalizeSelectionInfo(presentation.selection)?.target) return undefined;
    const value = isPlainObject(presentation.openingInlineStyle) ? presentation.openingInlineStyle[key] : undefined;
    if (typeof value !== 'string' || !value) return undefined;
    return key === 'fontFamily' ? normalizeLayoutFontFamily(value) : value;
  };

  const routedCommandValue = (
    descriptor: CommandDescriptor,
    doc: LooseRecord | null,
    selection: SelectionSlice,
    projectedInlineValues: ProjectedInlineSelectionValues,
  ): unknown => {
    if (descriptor.inline && isProjectedInlineSelectionValueKey(descriptor.inline.key)) {
      const pending = pendingInlineValueFor(descriptor);
      if (pending !== undefined) return pending;
      const projected = projectedInlineValues[descriptor.inline.key];
      if (projected !== undefined) return projected;
      const cached = optimisticInlineValues.get(descriptor.inline.key);
      if (cached && cached.selectionSignature === selectionInlineValueSignature(selection)) return cached.value;
      const opening = openingInlineValue(descriptor, doc, selection);
      if (opening !== undefined) return opening;
    }
    if (descriptor.id === 'linked-style') {
      const { style: active } = styleReads.activeParagraphStyle(selection);
      if (!active.styleId || active.mixed) return undefined;
      return { styleId: active.styleId, styleName: active.styleName };
    }
    if (descriptor.id === 'text-align') return readToolbarParagraphAlignment(doc, selection);
    if (descriptor.id === 'link') return readActiveLinkHref(doc, selection) ?? undefined;
    return undefined;
  };

  const readListStateSnapshotForBlock = (
    doc: LooseRecord | null,
    blockId: string,
    story: LooseRecord,
    selection: SelectionSlice,
  ): { value: LooseRecord | null; status: SliceStatus } => {
    const applied = doc === getDoc() ? appliedSelectionPresentation(selection)?.listState : null;
    const appliedValue = isPlainObject(applied) ? applied.value : undefined;
    if (
      isPlainObject(applied) &&
      applied.blockId === blockId &&
      isPlainObject(applied.story) &&
      storyLocatorSignature(applied.story) === storyLocatorSignature(story) &&
      isPlainObject(appliedValue) &&
      appliedValue.success === true
    ) {
      return { value: appliedValue, status: 'ready' };
    }
    const getStateInStory = hostMethod(doc?.lists, 'getStateInStory');
    const getState = hostMethod(doc?.lists, 'getState');
    if (!getStateInStory && !getState) return { value: null, status: 'ready' };
    const isBodyStory = story.storyType === 'body';
    const readState = getStateInStory
      ? () => getStateInStory({ target: listsBlockTarget(blockId), story })
      : isBodyStory && getState
        ? () => getState({ target: listsBlockTarget(blockId) })
        : null;
    if (!readState) return { value: null, status: 'ready' };
    const { value: result, status } = readAsync<LooseRecord>(
      `lists:${storyLocatorSignature(story)}:${blockId}`,
      contentToken(),
      readState,
      readNullableRecord,
    );
    return { value: result?.success === true ? result : null, status };
  };

  const readListStateForBlock = (
    doc: LooseRecord | null,
    blockId: string,
    story: LooseRecord,
    selection: SelectionSlice,
  ): LooseRecord | null => {
    return readListStateSnapshotForBlock(doc, blockId, story, selection).value;
  };

  const readListSeedForBlock = (
    doc: LooseRecord | null,
    blockId: string,
    story: LooseRecord,
    selection: SelectionSlice,
  ): 'bullet' | 'ordered' | null => {
    const result = readListStateForBlock(doc, blockId, story, selection);
    if (!result || result.isListItem !== true) return null;
    return result.seed === 'bullet' || result.seed === 'ordered' ? result.seed : null;
  };

  const readListMembershipSnapshotForBlock = (
    doc: LooseRecord | null,
    blockId: string,
    story: LooseRecord,
    selection: SelectionSlice,
  ): { value: boolean | null; status: SliceStatus } => {
    const snapshot = readListStateSnapshotForBlock(doc, blockId, story, selection);
    const result = snapshot.value;
    return {
      value: result && typeof result.isListItem === 'boolean' ? result.isListItem : null,
      status: snapshot.status,
    };
  };

  const readListSeed = (doc: LooseRecord | null, selection: SelectionSlice): 'bullet' | 'ordered' | null => {
    const blockIds = selectionBlockIds(selection);
    if (blockIds.length === 0 || !canProbeEverySelectedBlock(blockIds)) return null;
    const story = selectionStory(selection);
    const firstSeed = readListSeedForBlock(doc, blockIds[0], story, selection);
    if (firstSeed !== 'bullet' && firstSeed !== 'ordered') return null;
    for (const blockId of blockIds.slice(1)) {
      if (readListSeedForBlock(doc, blockId, story, selection) !== firstSeed) return null;
    }
    return firstSeed;
  };

  const readNodeById = (
    doc: LooseRecord | null,
    blockId: string,
    story: LooseRecord,
  ): { value: LooseRecord | null; status: SliceStatus; refreshing: boolean } => {
    if (!doc) return { value: null, status: 'ready', refreshing: false };
    const storySignature = storyLocatorSignature(story);
    const isBodyStory = storySignature === 'story:body';
    if (isBodyStory && typeof doc.getNodeById !== 'function') {
      return { value: null, status: 'ready', refreshing: false };
    }
    if (!isBodyStory && typeof doc.getNode !== 'function') {
      return { value: null, status: 'ready', refreshing: false };
    }
    const key = `node:${storySignature}:${blockId}`;
    const token = contentToken();
    const read = readAsync<LooseRecord>(
      key,
      token,
      () =>
        isBodyStory
          ? (doc.getNodeById as AnyFn)({ nodeId: blockId, nodeType: 'paragraph', story })
          : (doc.getNode as AnyFn)(paragraphTarget(blockId, story)),
      readNullableRecord,
    );
    const entry = asyncReads.get(key);
    return {
      ...read,
      refreshing: read.status === 'stale' && entry?.inflightToken === token && entry.failedToken !== token,
    };
  };

  type ParagraphAlignment = 'left' | 'center' | 'right' | 'justify';

  type ParagraphAlignmentResolution =
    | { status: 'uniform'; value: ParagraphAlignment }
    | { status: 'mixed' | 'pending' | 'unavailable' };

  const normalizeParagraphAlignment = (value: unknown): ParagraphAlignment | undefined => {
    return value === 'left' || value === 'center' || value === 'right' || value === 'justify' ? value : undefined;
  };

  const isProjectionResolvedParagraphAlignment = (value: unknown): boolean => {
    return (
      value === 'start' ||
      value === 'end' ||
      value === 'distributed' ||
      value === 'numTab' ||
      value === 'lowKashida' ||
      value === 'mediumKashida' ||
      value === 'highKashida' ||
      value === 'thaiDistribute'
    );
  };

  const readEffectiveParagraphAlignments = (
    selection: SelectionSlice,
    blockIds: readonly string[],
  ): Map<string, ParagraphAlignment> | null => {
    const applied = appliedSelectionPresentation(selection);
    if (applied)
      return new Map(
        blockIds.flatMap((id) => {
          const alignments = applied.paragraphAlignments;
          const alignment = normalizeParagraphAlignment(isPlainObject(alignments) ? alignments[id] : undefined);
          return alignment ? [[id, alignment] as const] : [];
        }),
      );
    const host = getHost();
    const readByIds = host?.readMountedProjectionBlocksByIds;
    if (typeof readByIds !== 'function') return null;
    const story = selectionStoryLocator(selection);
    const blocks = safeCall<unknown>(
      () => (story ? readByIds.call(host, [...blockIds], story) : readByIds.call(host, [...blockIds])),
      null,
    );
    if (!Array.isArray(blocks)) return new Map();
    const projectionBlocks = collectProjectionTextBlocks(blocks);
    const alignments = new Map<string, ParagraphAlignment>();
    for (const blockId of blockIds) {
      const block = projectionBlocks.find((candidate) => projectionBlockMatchesId(candidate, blockId));
      if (!block) continue;
      const attrs = block.attrs as LooseRecord | undefined;
      const alignment = normalizeParagraphAlignment(attrs?.alignment);
      const inlineDirection = getParagraphInlineDirection(attrs);
      alignments.set(blockId, alignment ?? (inlineDirection === 'rtl' ? 'right' : 'left'));
    }
    return alignments;
  };

  const readParagraphAlignment = (
    doc: LooseRecord | null,
    blockId: string,
    story: LooseRecord,
    effectiveAlignments: Map<string, ParagraphAlignment> | null,
  ): ParagraphAlignmentResolution => {
    const { value: result, status, refreshing } = readNodeById(doc, blockId, story);
    const effective = effectiveAlignments?.get(blockId);
    if (status === 'pending') {
      return effective ? { status: 'uniform', value: effective } : { status: 'pending' };
    }
    if (status === 'stale' && !refreshing) return { status: 'pending' };
    if (status === 'stale' && effective) {
      return { status: 'uniform', value: effective };
    }
    if (status === 'stale' && effectiveAlignments && !effective) return { status: 'unavailable' };
    if (!result) return { status: 'unavailable' };
    const node = result.node as LooseRecord | undefined;
    if (!node) return { status: 'unavailable' };
    const kind = node.kind;
    if (kind !== 'paragraph' && kind !== 'heading') return { status: 'unavailable' };
    const payload = node[kind] as LooseRecord | undefined;
    if (!payload || typeof payload !== 'object') return { status: 'unavailable' };
    const directAlignment = (payload.props as LooseRecord | undefined)?.alignment;
    if (directAlignment == null) {
      return effective ? { status: 'uniform', value: effective } : { status: 'unavailable' };
    }
    const alignment = normalizeParagraphAlignment(directAlignment);
    if (alignment) {
      return { status: 'uniform', value: alignment };
    }
    if (isProjectionResolvedParagraphAlignment(directAlignment) && effective) {
      return { status: 'uniform', value: effective };
    }
    return { status: 'unavailable' };
  };

  const readUniformParagraphAlignment = (
    doc: LooseRecord | null,
    selection: SelectionSlice,
  ): ParagraphAlignmentResolution => {
    const blockIds = selectionBlockIds(selection);
    if (blockIds.length === 0 || !canProbeEverySelectedBlock(blockIds)) return { status: 'unavailable' };
    const story = selectionStory(selection);
    const effectiveAlignments = readEffectiveParagraphAlignments(selection, blockIds);
    const first = readParagraphAlignment(doc, blockIds[0], story, effectiveAlignments);
    if (first.status !== 'uniform') return first;
    for (const blockId of blockIds.slice(1)) {
      const next = readParagraphAlignment(doc, blockId, story, effectiveAlignments);
      if (next.status !== 'uniform') return next;
      if (next.value !== first.value) return { status: 'mixed' };
    }
    return first;
  };

  const paragraphAlignmentSelectionSignature = (selection: SelectionSlice): string | null => {
    const blockIds = selectionBlockIds(selection);
    if (blockIds.length === 0) return null;
    return `${storyLocatorSignature(selectionStory(selection))}:${blockIds.join(',')}`;
  };

  const readToolbarParagraphAlignment = (
    doc: LooseRecord | null,
    selection: SelectionSlice,
  ): ParagraphAlignment | undefined => {
    const resolution = readUniformParagraphAlignment(doc, selection);
    const resolved = resolution.status === 'uniform' ? resolution.value : undefined;
    const optimistic = optimisticParagraphAlignment;
    if (!optimistic) return resolved;
    const selectionSignature = paragraphAlignmentSelectionSignature(selection);
    if (selectionSignature && selectionSignature !== optimistic.selectionSignature) {
      optimisticParagraphAlignment = null;
      return resolved;
    }
    if (!selectionSignature) return optimistic.value;
    if (!optimistic.settled) return optimistic.value;
    if (resolution.status !== 'pending') {
      optimisticParagraphAlignment = null;
      return resolved;
    }
    return optimistic.value;
  };

  const armOptimisticParagraphAlignment = (selection: SelectionSlice, payload: unknown): number | null => {
    const alignment = normalizeParagraphAlignment(payload);
    const selectionSignature = paragraphAlignmentSelectionSignature(selection);
    const blockIds = selectionBlockIds(selection);
    if (!alignment || !selectionSignature || blockIds.length === 0) return null;
    const generation = ++optimisticParagraphAlignmentGeneration;
    optimisticParagraphAlignment = {
      selectionSignature,
      value: alignment,
      generation,
      settled: false,
      canReconcile: canProbeEverySelectedBlock(blockIds),
    };
    recompute();
    return generation;
  };

  const settleOptimisticParagraphAlignment = (generation: number | null, result: CommandExecutionResult): void => {
    if (generation == null) return;
    const optimistic = optimisticParagraphAlignment;
    if (!optimistic || optimistic.generation !== generation) return;
    if (!commandResultSucceeded(result)) {
      optimisticParagraphAlignment = null;
      return;
    }
    if (!optimistic.canReconcile) {
      optimisticParagraphAlignment = null;
      return;
    }
    optimistic.settled = true;
  };

  const resolveListStateForBlock = (
    doc: LooseRecord | null,
    blockId: string,
    story: LooseRecord,
  ): ResolvedBlockListState | Promise<ResolvedBlockListState> => {
    const unavailable: ResolvedBlockListState = { isListItem: null, seed: null };

    const normalize = (raw: unknown): ResolvedBlockListState => {
      const result = readRecord(raw);
      if (!result || result.success !== true || typeof result.isListItem !== 'boolean') return unavailable;
      const seed =
        result.isListItem === true && (result.seed === 'bullet' || result.seed === 'ordered') ? result.seed : null;
      return { isListItem: result.isListItem, seed };
    };

    try {
      const getStateInStory = hostMethod(doc?.lists, 'getStateInStory');
      const target = listsBlockTarget(blockId);
      const raw = getStateInStory
        ? getStateInStory({ target, story })
        : story.storyType === 'body'
          ? hostMethod(doc?.lists, 'getState')?.({ target })
          : null;
      return isPromiseLike(raw) ? Promise.resolve(raw).then(normalize, () => unavailable) : normalize(raw);
    } catch {
      return unavailable;
    }
  };

  const computeHybridIndentCommandState = (
    descriptor: CommandDescriptor,
    doc: LooseRecord | null,
    readonly: boolean,
    selection: SelectionSlice,
    active: boolean,
    value: unknown,
  ): CommandState => {
    if (descriptor.mutates && readonly) {
      return normalizeCommandState(
        { enabled: false, active, supported: true, value, reason: SUPERDOC_UI_REASONS.documentReadonly },
        'builtin',
      );
    }

    const blockIds = selectionBlockIds(selection);
    const cellScope = selectionCellParagraphScope(selection);
    if (blockIds.length === 0 && !cellScope) {
      return normalizeCommandState(
        { enabled: false, active, supported: true, value, reason: SUPERDOC_UI_REASONS.selectionRequired },
        'builtin',
      );
    }

    const listOp = descriptor.docRoute ? resolveDocOperation(doc, descriptor.docRoute) : null;
    const paragraphSetIndent = resolveDocOperation(doc, 'format.paragraph.setIndentation');
    const mode = descriptor.list?.mode;
    const paragraphOpAvailable = paragraphSetIndent != null;
    if (blockIds.length === 0 && cellScope) {
      let enabled = typeof doc?.find === 'function' && (listOp != null || paragraphOpAvailable);
      if (enabled && cellScope.story.storyType !== 'body') {
        const suggesting = readDocumentMode() === 'suggesting';
        const snapshot = readAsync<boolean>(
          `cellIndent:${mode}`,
          `${selectionReadToken()}|${JSON.stringify(cellScope)}`,
          async () => {
            const { canIndentCellParagraphs } = await loadParagraphCommandReads();
            return canIndentCellParagraphs(doc, cellScope, mode, suggesting, paragraphOpAvailable);
          },
          (raw) => (typeof raw === 'boolean' ? raw : null),
        );
        enabled = snapshot.status === 'ready' && snapshot.value === true;
      }
      return normalizeCommandState(
        { enabled, active, supported: enabled, value, ...(!enabled ? { reason: unavailableRouteReason(doc) } : {}) },
        'builtin',
      );
    }
    const story = selectionStory(selection);
    let listMembership: Array<boolean | null> | null = null;
    if (story.storyType !== 'body') {
      listMembership = [];
      for (const blockId of blockIds) {
        const { value: isListItem, status } = readListMembershipSnapshotForBlock(doc, blockId, story, selection);
        if (isListItem === null) {
          if (status !== 'ready' && (listOp != null || paragraphOpAvailable)) {
            return normalizeCommandState({ enabled: true, active, supported: true, value }, 'builtin');
          }
          return normalizeCommandState(
            { enabled: false, active, supported: false, value, reason: unavailableRouteReason(doc) },
            'builtin',
          );
        }
        listMembership.push(isListItem);
      }
    }

    if (listMembership?.some((isListItem) => isListItem === true)) {
      const rangeRoute = mode === 'indent' ? 'lists.indentRange' : 'lists.outdentRange';
      const canUseRange =
        readDocumentMode() !== 'suggesting' &&
        listMembership.every((isListItem) => isListItem === true) &&
        resolveDocOperation(doc, rangeRoute) != null;
      const canUseStoryOutdent = mode === 'outdent' && resolveDocOperation(doc, 'lists.outdentInStory') != null;
      if (!canUseRange && !canUseStoryOutdent) {
        return normalizeCommandState(
          { enabled: false, active, supported: false, value, reason: unavailableRouteReason(doc) },
          'builtin',
        );
      }
    }

    for (const [index, blockId] of blockIds.entries()) {
      const membership = listMembership
        ? { value: listMembership[index] ?? null, status: 'ready' as const }
        : readListMembershipSnapshotForBlock(doc, blockId, story, selection);
      const isListItem = membership.value;
      if (isListItem === true) {
        if (listOp != null) {
          return normalizeCommandState({ enabled: true, active, supported: true, value }, 'builtin');
        }
        continue;
      }
      if (isListItem === false && paragraphOpAvailable) {
        if (
          story.storyType !== 'body' &&
          typeof doc?.getNode !== 'function' &&
          !(
            (story.storyType === 'headerFooterPart' || story.storyType === 'headerFooterSlot') &&
            typeof doc?.find === 'function'
          )
        )
          continue;
        return normalizeCommandState({ enabled: true, active, supported: true, value }, 'builtin');
      }
      if (isListItem === null) {
        if (membership.status !== 'ready' && (listOp != null || paragraphOpAvailable)) {
          return normalizeCommandState({ enabled: true, active, supported: true, value }, 'builtin');
        }
        return normalizeCommandState(
          { enabled: false, active, supported: false, value, reason: unavailableRouteReason(doc) },
          'builtin',
        );
      }
    }

    return normalizeCommandState(
      { enabled: false, active, supported: false, value, reason: unavailableRouteReason(doc) },
      'builtin',
    );
  };

  const computeListToggleCommandState = (
    descriptor: CommandDescriptor,
    doc: LooseRecord | null,
    readonly: boolean,
    selection: SelectionSlice,
    active: boolean,
    value: unknown,
  ): CommandState => {
    if (descriptor.mutates && readonly) {
      return normalizeCommandState(
        { enabled: false, active, supported: true, value, reason: SUPERDOC_UI_REASONS.documentReadonly },
        'builtin',
      );
    }

    const blockIds = selectionBlockIds(selection);
    if (blockIds.length === 0) {
      return normalizeCommandState(
        { enabled: false, active, supported: true, value, reason: SUPERDOC_UI_REASONS.selectionRequired },
        'builtin',
      );
    }

    const story = selectionStory(selection);
    const listsApi = doc?.lists as LooseRecord | undefined;
    const canReadState =
      typeof listsApi?.getStateInStory === 'function' ||
      (story.storyType === 'body' && typeof listsApi?.getState === 'function');
    if (!canReadState) {
      return normalizeCommandState(
        { enabled: false, active, supported: false, value, reason: SUPERDOC_UI_REASONS.operationUnavailable },
        'builtin',
      );
    }

    if (!canProbeEverySelectedBlock(blockIds)) {
      const everyOutcomeSupported = story.storyType === 'body' && resolveDocOperation(doc, 'lists.remove') != null;
      return normalizeCommandState(
        everyOutcomeSupported
          ? { enabled: true, active, supported: true, value }
          : { enabled: false, active, supported: false, value, reason: SUPERDOC_UI_REASONS.operationUnavailable },
        'builtin',
      );
    }

    const snapshots = blockIds.map((blockId) => readListStateSnapshotForBlock(doc, blockId, story, selection));
    if (snapshots.some(({ status }) => status !== 'ready')) {
      return normalizeCommandState({ enabled: true, active, supported: true, value }, 'builtin');
    }

    if (snapshots.some(({ value: state }) => state === null)) {
      return normalizeCommandState(
        { enabled: false, active, supported: false, value, reason: SUPERDOC_UI_REASONS.operationUnavailable },
        'builtin',
      );
    }

    const seed = descriptor.list?.seed;
    const shouldRemove = snapshots.every(({ value: state }) => state?.isListItem === true && state.seed === seed);
    if (story.storyType === 'body') {
      const routeAvailable = !shouldRemove || resolveDocOperation(doc, 'lists.remove') != null;
      return normalizeCommandState(
        routeAvailable
          ? { enabled: true, active, supported: true, value }
          : { enabled: false, active, supported: false, value, reason: SUPERDOC_UI_REASONS.operationUnavailable },
        'builtin',
      );
    }

    const removeInStory = resolveDocOperation(doc, 'lists.removeInStory');
    if (shouldRemove && removeInStory) {
      return normalizeCommandState({ enabled: true, active, supported: true, value }, 'builtin');
    }

    return normalizeCommandState(
      { enabled: false, active, supported: false, value, reason: SUPERDOC_UI_REASONS.operationUnavailable },
      'builtin',
    );
  };

  const readActiveLinkHref = (doc: LooseRecord | null, selection: SelectionSlice): string | null => {
    const link = resolveCurrentHyperlink(doc, selection);
    const href = (link?.properties as LooseRecord | undefined)?.href;
    return typeof href === 'string' ? href : null;
  };

  const computeInstanceCommandState = (descriptor: CommandDescriptor): CommandState => {
    if (!getEditor()) {
      return normalizeCommandState(
        { enabled: false, active: false, supported: false, reason: SUPERDOC_UI_REASONS.notReady },
        'builtin',
      );
    }
    const method = descriptor.instanceRoute as string;
    const available = typeof (superdoc as LooseRecord)?.[method] === 'function';
    if (!available) {
      return normalizeCommandState(
        { enabled: false, active: false, supported: false, reason: SUPERDOC_UI_REASONS.operationUnavailable },
        'builtin',
      );
    }
    return normalizeCommandState(
      { enabled: true, active: chromeActiveState(descriptor), supported: true, value: descriptorValue(descriptor) },
      'builtin',
    );
  };

  const chromeActiveState = (descriptor: CommandDescriptor): boolean => {
    const config = (superdoc?.config as LooseRecord | undefined) ?? undefined;
    if (descriptor.valueFrom === 'ruler') return Boolean(config?.rulers);
    if (descriptor.valueFrom === 'formattingMarks') {
      return Boolean((config?.layoutEngineOptions as LooseRecord | undefined)?.showFormattingMarks);
    }
    return false;
  };

  const computeTableCommandState = (
    descriptor: CommandDescriptor,
    doc: LooseRecord | null,
    readonly: boolean,
  ): CommandState => {
    if (readonly) {
      return normalizeCommandState(
        { enabled: false, active: false, supported: true, reason: SUPERDOC_UI_REASONS.documentReadonly },
        'builtin',
      );
    }
    const context = resolveTableContext();
    if (!context || !descriptor.table || !buildTableCommandInput(descriptor.table, context)) {
      return normalizeCommandState(
        { enabled: false, active: false, supported: true, reason: SUPERDOC_UI_REASONS.tableContextUnavailable },
        'builtin',
      );
    }
    const op = descriptor.docRoute ? resolveDocOperation(doc, descriptor.docRoute) : null;
    if (op == null) {
      return normalizeCommandState(
        { enabled: false, active: false, supported: false, reason: unavailableRouteReason(doc) },
        'builtin',
      );
    }
    return normalizeCommandState({ enabled: true, active: false, supported: true }, 'builtin');
  };

  const descriptorValue = (descriptor: CommandDescriptor): unknown => {
    if (descriptor.valueFrom === 'zoom') return computeZoom().value;
    if (descriptor.valueFrom === 'documentMode') return readDocumentMode();
    if (descriptor.valueFrom === 'measurementUnit') return readMeasurementUnit();
    if (descriptor.valueFrom === 'ruler' || descriptor.valueFrom === 'formattingMarks') {
      return chromeActiveState(descriptor);
    }
    return undefined;
  };

  const instanceCommandPayloadIsValid = (descriptor: CommandDescriptor, payload: unknown): boolean => {
    if (descriptor.id === 'zoom') return isFiniteNumber(payload) && payload > 0;
    if (descriptor.id === 'document-mode') {
      return payload === 'editing' || payload === 'suggesting' || payload === 'viewing';
    }
    if (descriptor.id === 'measurement-unit') return payload === 'in' || payload === 'cm';
    return true;
  };

  const allCommandIds = (): string[] => {
    return [...new Set([...ALL_BUILT_IN_COMMAND_IDS, ...customCommands.keys()])];
  };

  const styleReads = createStyleReads({
    hasEditor: () => getEditor() !== null,
    getDoc,
    contentToken,
    readAsync,
    readNodeById,
    readAsyncEntry: (key) => asyncReads.get(key),
  });

  const computeStateSnapshot = (reason: string): SuperDocUIState => {
    const { sink } = readUiBenchRuntime();
    const startedAtMs = sink ? uiBenchNowMs() : 0;
    const phaseMs: Record<string, number> = {};
    const measure = <T>(phase: string, run: () => T): T => {
      if (!sink) return run();
      const phaseStartedAtMs = uiBenchNowMs();
      try {
        return run();
      } finally {
        phaseMs[phase] = uiBenchNowMs() - phaseStartedAtMs;
      }
    };
    const documentMode = measure('documentMode', readDocumentMode);
    const selection = measure('selection', computeSelection);
    if (selection.status === 'ready') {
      pruneSelectionScopedAsyncReads(selection);
    }
    reconcilePendingInlineFormat(selection);
    const selectionSignature = selectionInlineValueSignature(selection);
    for (const [commandId, optimistic] of optimisticInlineToggles) {
      if (
        !selectionSignature ||
        optimistic.selectionSignature !== selectionSignature ||
        optimistic.editorSource !== getEditor() ||
        optimistic.documentSource !== getEditor()?.doc ||
        optimistic.documentMode !== documentMode
      ) {
        optimisticInlineToggles.delete(commandId);
      } else if (
        optimistic.settled &&
        selection.status === 'ready' &&
        inlineToggleStateIsCurrent(commandId, selection)
      ) {
        optimisticInlineToggles.delete(commandId);
      }
    }
    const nextState: SuperDocUIState = {
      ready: getEditor() != null,
      documentMode,
      document: measure('document', computeDocument),
      selection,
      toolbar: {
        context: documentMode,
        commands: measure('toolbarCommands', () => computeCommandStates(selection)),
        copyFormatActive: painter.mode !== 'idle',
      },
      comments: measure('comments', () => computeComments(selection)),
      trackChanges: measure('trackChanges', () => computeTrackChanges(selection)),
      contentControls: measure('contentControls', () => computeContentControls(selection)),
      zoom: measure('zoom', computeZoom),
      history: measure('history', computeHistory),
      fonts: measure('fonts', computeFonts),
      styles: measure('styles', () => styleReads.computeSlice(selection)),
    };
    if (sink) {
      const completedAtMs = uiBenchNowMs();
      emitUiBenchTiming({
        stage: 'superdoc-ui-compute-state',
        atMs: completedAtMs,
        reason,
        startedAtMs,
        completedAtMs,
        durationMs: completedAtMs - startedAtMs,
        phaseMs,
        asyncReadSettlements: asyncReadCache.drainSettlements(),
      });
    }
    return nextState;
  };

  const computeState = (reason = 'direct'): SuperDocUIState => {
    const previous = editCommandReadScope;
    editCommandReadScope = { source: null, snapshot: null, read: false };
    try {
      return computeStateSnapshot(reason);
    } finally {
      editCommandReadScope = previous;
    }
  };

  const syncOptimisticInlineSelection = (selection: SelectionSlice): void => {
    const nextSignature = selectionInlineValueSignature(selection);
    if (
      nextSignature &&
      lastOptimisticInlineSelectionSignature &&
      nextSignature !== lastOptimisticInlineSelectionSignature
    ) {
      optimisticInlineValues.clear();
      optimisticInlineToggles.clear();
    }
    if (nextSignature) lastOptimisticInlineSelectionSignature = nextSignature;
  };

  let currentHostSelectionSource: LooseRecord | null = null;
  let detachHostSelection: (() => void) | null = null;

  let currentEditCommandsSource: LooseRecord | null = null;
  let detachEditCommands: (() => void) | null = null;
  let currentV2ReviewWindowSource: LooseRecord | null = null;
  let detachV2ReviewWindow: (() => void) | null = null;

  const requestEditCommandsRecompute = (): void => requestPostFrameRecompute('edit-commands');

  const syncEditCommandsSubscription = (): void => {
    const next = getEditCommands();
    if (next === currentEditCommandsSource) return;
    if (detachEditCommands) {
      detachEditCommands();
      detachEditCommands = null;
    }
    currentEditCommandsSource = next;
    if (!next || typeof next.subscribe !== 'function') return;
    try {
      const unsubscribe = (next.subscribe as (listener: () => void) => unknown)(() => requestEditCommandsRecompute());
      if (typeof unsubscribe === 'function') detachEditCommands = unsubscribe as () => void;
    } catch {
      currentEditCommandsSource = null;
    }
  };

  const syncV2ReviewWindowSubscription = (): void => {
    const next = getV2ReviewWindowSource();
    if (next === currentV2ReviewWindowSource) return;
    if (detachV2ReviewWindow) {
      detachV2ReviewWindow();
      detachV2ReviewWindow = null;
    }
    currentV2ReviewWindowSource = next;
    if (!next || typeof next.subscribe !== 'function') return;
    try {
      const unsubscribe = next.subscribe(() => requestFrameRecompute('review-window'));
      if (typeof unsubscribe === 'function') detachV2ReviewWindow = unsubscribe;
    } catch {
      currentV2ReviewWindowSource = null;
    }
  };
  let currentHostReviewSource: LooseRecord | null = null;
  let detachHostReview: (() => void) | null = null;
  let currentHostEventsSource: LooseRecord | null = null;
  let detachHostEvents: (() => void) | null = null;
  let currentDocumentSelectionSource: Document | null = null;
  let detachDocumentSelection: (() => void) | null = null;

  const readHostSelectionSource = (): LooseRecord | null => {
    const readHandles = hostMethod(getEditor()?.host, 'getHandles');
    const handles = safeCall<unknown>(readHandles ?? undefined, null);
    const editing = isPlainObject(handles) ? handles.editing : undefined;
    const selection = isPlainObject(editing) ? editing.selection : undefined;
    return isPlainObject(selection) && typeof selection.subscribe === 'function' ? selection : null;
  };

  const caretSelectionNeedsProjectionPaint = (): boolean => {
    const host = getHost();
    const read = host?.readLiveSelectionSyncSnapshot;
    if (typeof read !== 'function') return false;
    const info = normalizeSelectionInfo(safeCall(() => (read as AnyFn).call(host), null));
    if (!info || !isCollapsedCaretSnapshot(info)) return false;
    const nextSelection = selectionSliceFromInfo(info, 'ready');
    const previousCaret = collapsedTextAddressFromSelection(state.selection);
    const nextCaret = collapsedTextAddressFromSelection(nextSelection);
    if (
      previousCaret &&
      nextCaret &&
      previousCaret.blockId === nextCaret.blockId &&
      storyLocatorSignature(previousCaret.story) === storyLocatorSignature(nextCaret.story)
    ) {
      return false;
    }
    const projected = resolveEffectiveInlineValuesFromLayout(nextSelection);
    const familyValue = state.toolbar.commands['font-family']?.value;
    const sizeValue = state.toolbar.commands['font-size']?.value;
    const hadFamily = typeof familyValue === 'string' && familyValue.length > 0;
    const hadSize = (typeof sizeValue === 'string' && sizeValue.length > 0) || isFiniteNumber(sizeValue);
    return (hadFamily && projected.fontFamily === undefined) || (hadSize && projected.fontSize === undefined);
  };

  const syncHostSelectionSubscription = (): void => {
    const next = readHostSelectionSource();
    if (next === currentHostSelectionSource) return;
    if (detachHostSelection) {
      detachHostSelection();
      detachHostSelection = null;
    }
    currentHostSelectionSource = next;
    if (!next) return;
    try {
      const unsubscribeCallbacks: Array<() => void> = [];
      detachHostSelection = () => {
        for (const detach of unsubscribeCallbacks) detach();
      };
      const unsubscribe = hostMethod(
        next,
        'subscribe',
      )?.((snapshot: unknown) => {
        if (foregroundMutationActive() && caretSelectionNeedsProjectionPaint() && schedulePostPaintSelectionRefresh()) {
          return;
        }
        selectionEpoch += 1;
        refreshSelectionFromHost(snapshot);
        recompute('host-selection');
      });
      if (typeof unsubscribe === 'function') unsubscribeCallbacks.push(() => unsubscribe());
      const readHandles = hostMethod(getHost(), 'getHandles');
      const handles = safeCall<unknown>(readHandles ?? undefined, null);
      const tableSelection = isPlainObject(handles) ? handles.selection : undefined;
      const subscribeWholeTable = hostMethod(tableSelection, 'subscribeWholeTable');
      if (subscribeWholeTable) {
        const refreshWholeTable = (initial = false): void => {
          const native = initial ? readHostSelectionSnapshot() : null;
          selectionEpoch += 1;
          refreshSelectionFromHost(undefined, false, true, native);
          recompute('host-selection');
        };
        const detach = subscribeWholeTable(() => refreshWholeTable());
        if (typeof detach === 'function') unsubscribeCallbacks.push(() => detach());
        const nodeId = hostMethod(tableSelection, 'getWholeTableNodeId')?.();
        if (nodeId) refreshWholeTable(true);
      }
    } catch {
      currentHostSelectionSource = null;
    }
  };

  const readHostReviewSource = (): LooseRecord | null => {
    const readHandles = hostMethod(getEditor()?.host, 'getHandles');
    const handles = safeCall<unknown>(readHandles ?? undefined, null);
    const review = isPlainObject(handles) ? handles.review : undefined;
    return isPlainObject(review) && typeof review.subscribe === 'function' ? review : null;
  };

  const readHostActiveReviewTarget = (review: LooseRecord | null): unknown => {
    const getActiveReviewTarget = hostMethod(review, 'getActiveReviewTarget');
    if (getActiveReviewTarget) return safeCall(() => getActiveReviewTarget(), null);
    const getSnapshot = hostMethod(review, 'getSnapshot');
    if (!getSnapshot) return null;
    const snapshot = safeCall<unknown>(() => getSnapshot(), null);
    return isPlainObject(snapshot) ? (snapshot.activeReviewTarget ?? null) : null;
  };

  let trackedChangeNavigationInFlight = 0;
  let lastPublishedHostReviewTarget:
    | {
        raw: unknown;
        focus: ExplicitActiveChange | null;
        origin: unknown;
      }
    | undefined;
  const isRepublishedHostReviewTarget = (left: unknown, right: unknown): boolean =>
    left === right ||
    (isPlainObject(left) &&
      isPlainObject(right) &&
      left.layoutEpoch !== right.layoutEpoch &&
      left.origin === right.origin &&
      left.entityType === right.entityType &&
      left.entityId === right.entityId &&
      left.paintedEntityId === right.paintedEntityId &&
      storyLocatorSignature(left.story) === storyLocatorSignature(right.story));

  const syncTrackedChangeFocusFromHostReviewTarget = (rawTarget: unknown, rawSnapshot?: unknown): boolean => {
    const snapshot = readRecord(rawSnapshot) ?? null;
    const rejection = snapshot?.lastInteractionRejection;
    const paintInvalidation =
      rawTarget == null &&
      rejection &&
      typeof rejection === 'object' &&
      (rejection as LooseRecord).code === 'review-target-invalidated' &&
      (rejection as LooseRecord).detail === 'not-painted';
    if (paintInvalidation && (explicitActiveChange || explicitActiveCommentId)) return false;
    const target = readRecord(rawTarget) ?? null;
    if (target?.entityType === 'comment' && typeof target.entityId === 'string' && target.entityId.length > 0) {
      const commentId = resolveActiveCommentId(state?.comments.items ?? [], target.entityId) ?? target.entityId;
      const republished = isRepublishedHostReviewTarget(rawTarget, lastPublishedHostReviewTarget?.raw);
      lastPublishedHostReviewTarget = { raw: rawTarget, focus: null, origin: target.origin };
      if (republished || (explicitActiveCommentId === commentId && !explicitActiveChange)) return false;
      setExplicitActiveChange(null);
      explicitActiveCommentId = commentId;
      return true;
    }
    const previousTarget = lastPublishedHostReviewTarget?.raw;
    if (!target && isPlainObject(previousTarget) && previousTarget.entityType === 'comment') {
      lastPublishedHostReviewTarget = { raw: rawTarget, focus: null, origin: undefined };
      if (!explicitActiveCommentId) return false;
      explicitActiveCommentId = null;
      return true;
    }
    let next: ExplicitActiveChange | null = null;
    if (target?.entityType === 'trackedChange' && typeof target.entityId === 'string' && target.entityId.length > 0) {
      const targetStory = target.story && typeof target.story === 'object' ? target.story : undefined;
      const story =
        targetStory && storyLocatorSignature(targetStory) !== storyLocatorSignature(null) ? targetStory : undefined;
      const rawPaintedEntityId =
        typeof target.paintedEntityId === 'string' && target.paintedEntityId.length > 0 ? target.paintedEntityId : null;
      const lookupEntityId = rawPaintedEntityId ?? target.entityId;
      const publicId = (() => {
        if (story) {
          const allStoryItems = readAllStoryTrackChanges();
          const storyContext = allStoryItems ? buildStoryScopedTrackedChangeIdContext(allStoryItems, story) : null;
          return (
            storyContext?.toPublicId(lookupEntityId) ?? storyContext?.toPublicId(target.entityId) ?? target.entityId
          );
        }
        const bodyItems = Array.isArray(state?.trackChanges.items) ? state.trackChanges.items : [];
        const bodyContext = buildTrackedChangeIdContext(bodyItems);
        return bodyContext.toPublicId(lookupEntityId) ?? bodyContext.toPublicId(target.entityId) ?? target.entityId;
      })();
      const paintedEntityId = rawPaintedEntityId ?? (lookupEntityId !== publicId ? lookupEntityId : null);
      next = {
        id: publicId,
        ...(story ? { story } : {}),
        ...(paintedEntityId && paintedEntityId !== publicId ? { paintedEntityId } : {}),
      };
    }
    if (
      rawTarget == null &&
      next == null &&
      explicitActiveChange != null &&
      hasPendingTrackChangeRevealFocus(explicitActiveChange)
    ) {
      return false;
    }
    const previousPublication = lastPublishedHostReviewTarget;
    if (
      previousPublication &&
      (isRepublishedHostReviewTarget(rawTarget, previousPublication.raw) ||
        (isRequestedReviewFocusOrigin(target?.origin) &&
          isRequestedReviewFocusOrigin(previousPublication.origin) &&
          next &&
          previousPublication.focus &&
          explicitActiveChangesEqual(previousPublication.focus, next)))
    )
      return false;
    lastPublishedHostReviewTarget = { raw: rawTarget, focus: next, origin: target?.origin };
    if (explicitActiveChangesEqual(explicitActiveChange, next)) return false;
    if (
      isRequestedReviewFocusOrigin(target?.origin) &&
      explicitActiveChange &&
      next &&
      explicitActiveChange.id === next.id &&
      storyLocatorSignature(explicitActiveChange.story) === storyLocatorSignature(next.story) &&
      !explicitActiveChange.paintedEntityId &&
      next.paintedEntityId
    ) {
      explicitActiveChange.paintedEntityId = next.paintedEntityId;
      return false;
    }
    setExplicitActiveChange(next);
    return true;
  };

  const syncHostReviewSubscription = (): void => {
    const next = readHostReviewSource();
    if (next === currentHostReviewSource) return;
    if (detachHostReview) {
      detachHostReview();
      detachHostReview = null;
    }
    currentHostReviewSource = next;
    lastPublishedHostReviewTarget = undefined;
    if (!next) {
      syncTrackedChangeFocusFromHostReviewTarget(null);
      return;
    }
    let attaching = true;
    try {
      const unsubscribe = hostMethod(
        next,
        'subscribe',
      )?.((snapshot: unknown) => {
        const snapshotRecord = readRecord(snapshot) ?? null;
        const target =
          snapshotRecord && Object.prototype.hasOwnProperty.call(snapshotRecord, 'activeReviewTarget')
            ? snapshotRecord.activeReviewTarget
            : readHostActiveReviewTarget(next);
        if (!syncTrackedChangeFocusFromHostReviewTarget(target, snapshot) || attaching) return;
        recompute();
      });
      if (typeof unsubscribe === 'function') detachHostReview = () => unsubscribe();
      syncTrackedChangeFocusFromHostReviewTarget(readHostActiveReviewTarget(next));
    } catch {
      currentHostReviewSource = null;
    } finally {
      attaching = false;
    }
  };

  const readDocumentSelectionFallbackSource = (): Document | null => {
    if (currentHostSelectionSource || readDocumentMode() !== 'viewing') return null;
    const editor = getEditor();
    const container = (editor?.mount as LooseRecord | undefined)?.container;
    const ownerDocument =
      container && typeof container === 'object' && 'ownerDocument' in container
        ? ((container as { ownerDocument?: Document }).ownerDocument ?? null)
        : null;
    const doc = ownerDocument ?? (globalThis as { document?: Document }).document ?? null;
    return doc && typeof doc.addEventListener === 'function' ? doc : null;
  };

  const syncDocumentSelectionFallbackSubscription = (): void => {
    const next = readDocumentSelectionFallbackSource();
    if (next === currentDocumentSelectionSource) return;
    if (detachDocumentSelection) {
      detachDocumentSelection();
      detachDocumentSelection = null;
    }
    currentDocumentSelectionSource = next;
    if (!next) return;
    const handler = (): void => {
      selectionEpoch += 1;
      recompute();
    };
    next.addEventListener('selectionchange', handler);
    next.addEventListener('pointerup', handler, true);
    next.addEventListener('mouseup', handler, true);
    detachDocumentSelection = () => {
      next.removeEventListener('selectionchange', handler);
      next.removeEventListener('pointerup', handler, true);
      next.removeEventListener('mouseup', handler, true);
    };
  };

  syncCoordinatorEditor();
  syncTrackedChangeFocusFromHostReviewTarget(readHostActiveReviewTarget(readHostReviewSource()));
  state = computeState('initial');
  lastOptimisticInlineSelectionSignature = selectionInlineValueSignature(state.selection);

  let scheduleActiveSearchRefresh = (): void => {};
  const documentChangeListeners = new Set<(change: SuperDocDocumentChange) => void>();
  type DocumentChangeCounter = { epoch: string; seq: number; replacement: unknown };
  const documentChangeCounters = new WeakMap<object, DocumentChangeCounter>();
  let documentEpochCount = 0;
  const readDocumentReplacement = (host: object): unknown =>
    safeCall<unknown>(() => hostMethod(host as LooseRecord, 'getDocumentReplacementVersion')?.(), null);
  const startDocumentChangeEpoch = (host: object): DocumentChangeCounter => {
    documentEpochCount += 1;
    const counter = { epoch: `document-${documentEpochCount}`, seq: 0, replacement: readDocumentReplacement(host) };
    documentChangeCounters.set(host, counter);
    return counter;
  };
  const currentDocumentChangeCounter = (host: object): DocumentChangeCounter => {
    const counter = documentChangeCounters.get(host);
    return counter && counter.replacement === readDocumentReplacement(host) ? counter : startDocumentChangeEpoch(host);
  };
  const pendingRemoteChangeRecords = new WeakMap<object, ChangeRecord[]>();
  const emitDocumentChange = (host: object, facts: DocumentChangeFacts): void => {
    if (documentChangeListeners.size === 0) return;
    const counter = currentDocumentChangeCounter(host);
    counter.seq += 1;
    const change: SuperDocDocumentChange = { documentEpoch: counter.epoch, seq: counter.seq, ...facts };
    for (const listener of Array.from(documentChangeListeners)) safeCall(() => listener(change), undefined);
  };
  const takePendingRemoteChangeRecords = (host: object): ChangeRecord[] => {
    const records = pendingRemoteChangeRecords.get(host) ?? [];
    pendingRemoteChangeRecords.delete(host);
    return records;
  };
  const flushPendingRemoteChangeRecords = (host: object): void => {
    const records = takePendingRemoteChangeRecords(host);
    if (records.length > 0) emitDocumentChange(host, remoteDocumentChange(records));
  };
  const holdRemoteChangeRecords = (host: object, records: ChangeRecord[]): void => {
    const pending = pendingRemoteChangeRecords.get(host);
    if (pending) {
      pending.push(...records);
      return;
    }
    pendingRemoteChangeRecords.set(host, records);
    const flush = () => flushPendingRemoteChangeRecords(host);
    if (typeof queueMicrotask === 'function') queueMicrotask(flush);
    else void Promise.resolve().then(flush);
  };
  const publishDocumentChange = (host: object, event: LooseRecord): void => {
    if (event.type === 'collaboration:document-replaced' || event.documentReplaced === true) {
      pendingRemoteChangeRecords.delete(host);
      startDocumentChangeEpoch(host);
      return;
    }
    if (documentChangeListeners.size === 0) {
      pendingRemoteChangeRecords.delete(host);
      return;
    }
    if (event.type === 'changes:recorded') {
      if (event.displayOnly === true) return;
      const records = remoteChangeRecordsOf(event);
      if (records.length > 0) holdRemoteChangeRecords(host, records);
      return;
    }
    if (event.type === 'collaboration:remote-changed') {
      if (event.displayOnly === true) {
        pendingRemoteChangeRecords.delete(host);
        return;
      }
      const records = takePendingRemoteChangeRecords(host);
      const ids = new Set(records.map((record) => record.id));
      records.push(...remoteChangeRecordsOf(event).filter((record) => !ids.has(record.id)));
      records.sort((a, b) => a.seq - b.seq);
      emitDocumentChange(host, remoteDocumentChange(records));
      return;
    }
    const facts = documentChangeFromHostEvent(event);
    if (facts) emitDocumentChange(host, facts);
  };
  const syncHostEventsSubscription = (): void => {
    const editor = getEditor();
    const host = editor?.host as LooseRecord | undefined;
    const events = host?.events;
    const next = isPlainObject(events) && typeof events.subscribe === 'function' ? events : null;
    if (next === currentHostEventsSource) return;
    if (detachHostEvents) {
      detachHostEvents();
      detachHostEvents = null;
    }
    currentHostEventsSource = next;
    if (!next) return;
    if (host) {
      hostSeededMutationRevision.delete(host);
      seedLocalDocumentMutation(host);
    }
    try {
      const off = hostMethod(
        next,
        'subscribe',
      )?.((event: LooseRecord) => {
        const type = event?.type;
        if (type === 'collaboration:remote-comments-changed') {
          remoteCommentsRevision += 1;
          if (asyncReads.has('comments')) demandHeavyDocRead('comments');
          recompute('remote-comments');
          return;
        }
        if (host) publishDocumentChange(host, event);
        const isStandaloneDocumentMutation = type === 'document:mutated' && event.hasCommitEvent !== true;
        if (
          (type === 'document:mutated' && (isStandaloneDocumentMutation || event.remoteOnly !== true)) ||
          type === 'mutation:committed' ||
          type === 'collaboration:document-replaced'
        ) {
          // SD-7235: Local typing can defer the cache invalidation below.
          for (const observe of indentMutationObservers) observe();
        }
        if (
          type === 'collaboration:document-replaced' ||
          isStandaloneDocumentMutation ||
          (type === 'mutation:committed' && mutationCommittedEventChangedVisibleContent(event)) ||
          type === 'collaboration:remote-changed'
        ) {
          noteUiTrackedChangesCatalogCommit(event);
          for (const [commandId, optimistic] of optimisticInlineToggles) {
            if (optimistic.settled || type === 'collaboration:document-replaced') {
              optimisticInlineToggles.delete(commandId);
            }
          }
        }
        if (
          isStandaloneDocumentMutation ||
          (type === 'mutation:committed' && mutationCommittedEventChangedVisibleContent(event)) ||
          (type === 'collaboration:remote-changed' &&
            Array.isArray(event.changedStoryIds) &&
            event.changedStoryIds.length > 0)
        ) {
          scheduleActiveSearchRefresh();
        }
        const documentEdited =
          type === 'document:mutated' ||
          (type === 'mutation:committed' && mutationCommittedEventChangedDocument(event));
        if (documentEdited && host && hostMethod(host, 'isDirty')) {
          if (state.document.dirty) requestPostFrameRecompute('document-dirty');
          else recompute('document-dirty');
        } else if (documentEdited && host && !dirtyHosts.has(host)) {
          dirtyHosts.add(host);
          recompute('document-dirty');
        }
        if (type === 'document:saved-point-changed') recompute('document-dirty');
        if (type === 'collaboration:document-replaced' && host) {
          dirtyHosts.delete(host);
          hostSeededMutationRevision.delete(host);
          seedLocalDocumentMutation(host);
          recompute('document-dirty');
        }
        if (type === 'review-mutation:started') {
          beginUiReviewMutation((event.reviewMutation as LooseRecord | undefined)?.token);
          return;
        }
        if (type === 'review-mutation:aborted') {
          settleUiReviewMutation((event.reviewMutation as LooseRecord | undefined)?.token);
          scheduleAsyncRefresh();
          return;
        }
        if (type === 'mutation:rejected' && event.reviewMutation) {
          settleUiReviewMutation((event.reviewMutation as LooseRecord).token);
          scheduleAsyncRefresh();
        }
        if (type === 'mutation:committed' && event.reviewMutation) {
          settleUiReviewMutation((event.reviewMutation as LooseRecord).token);
        }
        if (type === 'source:complete' || type === 'source:signals-complete') {
          heavyReadGate.noteSourceComplete();
          return;
        }
        if (isStandaloneDocumentMutation || type === 'mutation:committed' || type === 'collaboration:remote-changed') {
          heavyReadGate.noteEditableActivity();
        }
        if (
          isStandaloneDocumentMutation ||
          type === 'mutation:committed' ||
          type === 'save:completed' ||
          type === 'collaboration:remote-changed'
        ) {
          const impact = type === 'mutation:committed' ? getV2TrackedChangeMutationImpact(event) : null;
          if (impact?.allResolved) {
            replaceTrackedChangeItemsInCache([]);
            publishAllTrackedChangesResolved(event.receipt);
            contentControlReviewRevision += 1;
            scheduleAsyncRefresh();
            if (event.cause === 'preview') invalidateDocumentContent();
            return;
          }
          if (impact?.removedIds.size) {
            markPostDecisionTrackChanges(new Set(impact.removedIds), event.receipt);
          }
          const isTypingBurst =
            (type === 'mutation:committed' && isEditableTextMutationEvent(event)) ||
            (type === 'collaboration:remote-changed' &&
              Array.isArray(event.changedStoryIds) &&
              event.changedStoryIds.length > 0);
          if (isTypingBurst) {
            heavyReadGate.noteTypingBurst();
          }
          if (type === 'mutation:committed' && isTypingBurst) {
            scheduleTypingDocumentContentInvalidation();
            return;
          }
          if (impact?.removedIds.size && impact.upsertIds.size === 0) {
            contentControlReviewRevision += 1;
            scheduleAsyncRefresh();
            if (event.cause === 'preview') invalidateDocumentContent();
            return;
          }
          const remoteTextBlockId =
            type === 'collaboration:remote-changed' && typeof event.remoteTextBlockId === 'string'
              ? event.remoteTextBlockId
              : undefined;
          if (
            isStandaloneDocumentMutation ||
            type === 'collaboration:remote-changed' ||
            (type === 'mutation:committed' && !isTypingBurst)
          ) {
            schedulePostPaintContentRefresh(remoteTextBlockId);
          }
          const remoteCommentsPartChanged =
            type === 'collaboration:remote-changed' &&
            Array.isArray(event.changedPartUris) &&
            event.changedPartUris.some(
              (partUri) => typeof partUri === 'string' && COMMENTS_CATALOG_PART_URIS.has(partUri),
            );
          const loadedCommentAnchorsMayHaveChanged =
            type === 'collaboration:remote-changed' &&
            Array.isArray(event.changedStoryIds) &&
            event.changedStoryIds.length > 0 &&
            heavyReadGate.commentsCatalogMayHaveRows();
          if (remoteCommentsPartChanged && !isTypingBurst) {
            heavyReadGate.holdHeavyReadsUntilIdle();
          }
          invalidateDocumentContent(remoteTextBlockId);
          if (remoteCommentsPartChanged && !isTypingBurst) {
            demandHeavyDocRead('comments');
          } else if (loadedCommentAnchorsMayHaveChanged) {
            heavyReadGate.holdHeavyReadsUntilIdle();
            heavyReadGate.scheduleHeavyReadCompletionRecompute();
          }
          recompute();
        }
      });
      if (typeof off === 'function') detachHostEvents = () => off();
    } catch {
      currentHostEventsSource = null;
    }
  };

  const recompute = (reason = 'unspecified'): void => {
    cancelFrameRecompute();
    cancelPostFrameRecompute();
    microtaskRecomputeQueued = false;
    if (disposed) return;
    for (const request of pendingListRequests) {
      if (request.editor !== getEditor() || request.doc !== getEditor()?.doc) request.cancel('owner-changed');
      else if (!request.cancelled && request.mode !== readDocumentMode()) request.cancel();
    }
    const { sink } = readUiBenchRuntime();
    const startedAtMs = sink ? uiBenchNowMs() : 0;
    syncCoordinatorEditor();
    syncImageSelectionSource();
    syncHostSelectionSubscription();
    syncEditCommandsSubscription();
    syncV2ReviewWindowSubscription();
    syncHostReviewSubscription();
    syncDocumentSelectionFallbackSubscription();
    syncHostEventsSubscription();
    const nextState = computeState(reason);
    syncOptimisticInlineSelection(nextState.selection);
    state = nextState;
    notePublishedListViews();
    let listenerTotalMs = 0;
    let listenerMaxMs = 0;
    for (const listener of [...listeners]) {
      if (!sink) {
        listener(state);
        continue;
      }
      const listenerStartedAtMs = uiBenchNowMs();
      listener(state);
      const listenerMs = uiBenchNowMs() - listenerStartedAtMs;
      listenerTotalMs += listenerMs;
      listenerMaxMs = Math.max(listenerMaxMs, listenerMs);
    }
    if (sink) {
      const completedAtMs = uiBenchNowMs();
      emitUiBenchTiming({
        stage: 'superdoc-ui-recompute',
        atMs: completedAtMs,
        reason,
        startedAtMs,
        completedAtMs,
        durationMs: completedAtMs - startedAtMs,
        listenerCount: listeners.size,
        listenerTotalMs,
        listenerMaxMs,
      });
    }
  };

  const activeEditorResetHooks: Array<() => void> = [];
  const documentResetHooks: Array<() => void> = [];
  const documentModeChangeHooks: Array<() => void> = [];

  const runHooks = (hooks: Array<() => void>): void => {
    for (const reset of hooks) {
      try {
        reset();
      } catch {}
    }
  };
  const runActiveEditorResetHooks = (): void => runHooks(activeEditorResetHooks);
  const runDocumentResetHooks = (): void => runHooks(documentResetHooks);
  const runDocumentModeChangeHooks = (): void => runHooks(documentModeChangeHooks);

  const detachers: Array<() => void> = [];
  const attach = (source: LooseRecord | null, events: readonly string[]): void => {
    if (!source || typeof source.on !== 'function') return;
    for (const event of events) {
      const handler =
        event === 'active-editor-change'
          ? () => {
              runActiveEditorResetHooks();
              runDocumentResetHooks();
              recompute();
            }
          : event === 'document-replaced'
            ? (payload?: unknown) => {
                const detail = readRecord(payload) ?? null;
                const replacedEditor = detail?.['editor'];
                const replacedHost = detail?.['host'];
                const matchesEditor = Boolean(replacedEditor) && replacedEditor === getEditor();
                const host = getHost();
                const matchesHost = Boolean(replacedHost) && replacedHost === host;
                if (!matchesEditor && !matchesHost) return;
                if (host) {
                  dirtyHosts.delete(host);
                  hostSeededMutationRevision.delete(host);
                }

                runDocumentResetHooks();
                optimisticInlineToggles.clear();
                asyncReads.clear();
                invalidateDocumentContent();
                recompute();
              }
            : event === 'document-mode-change'
              ? () => {
                  recompute();
                  runDocumentModeChangeHooks();
                }
              : event === 'viewport-change'
                ? () => requestFrameRecompute('viewport-change')
                : () => recompute();
      try {
        source.on(event, handler);
        detachers.push(() => {
          try {
            if (typeof source.off === 'function') source.off(event, handler);
          } catch {}
        });
      } catch {}
    }
  };
  attach(superdoc, HOST_EVENTS);
  attach(superdoc, ['collaboration-connection-change']);
  syncHostSelectionSubscription();
  syncEditCommandsSubscription();
  syncV2ReviewWindowSubscription();
  syncHostReviewSubscription();
  syncDocumentSelectionFallbackSubscription();
  syncHostEventsSubscription();

  const select = <TSlice>(
    selector: SelectorFn<SuperDocUIState, TSlice>,
    equality: EqualityFn<TSlice> = shallowEqual as EqualityFn<TSlice>,
  ): Subscribable<TSlice> => {
    return {
      get: () => selector(state),
      subscribe: (cb: (value: TSlice) => void) => {
        let last = selector(state);
        const listener = (next: SuperDocUIState) => {
          const value = selector(next);
          if (!equality(last, value)) {
            last = value;
            cb(value);
          }
        };
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  };

  const sliceHandle = <TSlice>(selector: SelectorFn<SuperDocUIState, TSlice>): Subscribable<TSlice> => select(selector);

  const snapshotHandle = <TSlice>(sub: Subscribable<TSlice>): SnapshotSubscribable<TSlice> => {
    const observe = (listener: (snapshot: TSlice) => void): (() => void) => {
      const safe = (snapshot: TSlice): void => {
        try {
          listener(snapshot);
        } catch {}
      };
      const unsubscribe = sub.subscribe(safe);
      safe(sub.get());
      return unsubscribe;
    };
    return {
      get: () => sub.get(),
      getSnapshot: () => sub.get(),
      observe,
      subscribe: (listener) => observe((snapshot) => listener({ snapshot })),
    };
  };

  const directorySnapshotHandle = <TSlice>(
    passiveSub: Subscribable<TSlice>,
    directorySub: Subscribable<TSlice>,
    family: DirectoryFamily,
  ): SnapshotSubscribable<TSlice> => {
    const passive = snapshotHandle(passiveSub);
    const directory = snapshotHandle(directorySub);
    const observe = (listener: (snapshot: TSlice) => void): (() => void) => {
      const release = acquireDirectoryLease(family);
      recompute();
      const unsubscribe = directory.observe(listener);
      return () => {
        unsubscribe();
        release();
      };
    };
    return {
      get: passive.get,
      getSnapshot: passive.getSnapshot,
      observe,
      subscribe: (listener) => observe((snapshot) => listener({ snapshot })),
    };
  };

  function readTrackDecisionTargetId(target: unknown): string | null {
    return target && typeof target === 'object' && typeof (target as LooseRecord).id === 'string'
      ? String((target as LooseRecord).id)
      : null;
  }

  function nonBodySelectionStoryLocator(selection: SelectionSlice): unknown | undefined {
    const story = selectionStoryLocator(selection);
    return story && storyLocatorSignature(story) !== storyLocatorSignature(null) ? story : undefined;
  }

  function trackDecisionIdTarget(changeId: string, story?: unknown): LooseRecord {
    return { kind: 'id', id: changeId, ...(story ? { story } : {}) };
  }

  function trackDecisionRangeFromSelection(selection: SelectionSlice): LooseRecord | null {
    if (selection.empty) return null;
    if (!selection.selectionTarget && selection.trackedTarget) {
      return { kind: 'range', coordinateSpace: 'tracked', range: selection.trackedTarget };
    }
    const explicit = selection.selectionTarget;
    const start = explicit?.start;
    const end = explicit?.end;
    if (start?.kind === 'text' && end?.kind === 'text' && start.blockId !== end.blockId) {
      const range = selection.trackedTarget;
      return range ? { kind: 'range', coordinateSpace: 'tracked', range } : null;
    }
    if (
      explicit?.kind !== 'selection' ||
      start?.kind !== 'text' ||
      end?.kind !== 'text' ||
      typeof start.blockId !== 'string' ||
      start.blockId !== end.blockId ||
      !Number.isInteger(start.offset) ||
      !Number.isInteger(end.offset) ||
      start.offset < 0 ||
      end.offset < 0 ||
      start.offset === end.offset
    ) {
      return null;
    }
    const rangeStart = Math.min(start.offset, end.offset);
    const rangeEnd = Math.max(start.offset, end.offset);
    const story = selectionStoryLocator(selection);
    return {
      kind: 'range',
      coordinateSpace: explicit.coordinateSpace === 'tracked' ? 'tracked' : 'visible',
      range: {
        kind: 'text',
        ...(story ? { story } : {}),
        segments: [{ blockId: start.blockId, range: { start: rangeStart, end: rangeEnd } }],
      },
    };
  }

  function readBodyTrackChangeForDecision(activeId: string, story: unknown): TrackChangesItem | undefined {
    if (storyLocatorSignature(story) !== storyLocatorSignature(null)) return undefined;
    if (getEditor()?.editorVersion === 2) return undefined;
    const trackChanges = getDoc()?.trackChanges as LooseRecord | undefined;
    const list = trackChanges?.list;
    if (typeof list !== 'function') return undefined;
    const raw = safeCall(() => list.call(trackChanges), null);
    if (isPromiseLike(raw) || !raw || typeof raw !== 'object') return undefined;
    const items = (raw as LooseRecord).items;
    if (!Array.isArray(items)) return undefined;
    return items
      .map(projectTrackChangesItem)
      .find((item): item is TrackChangesItem => item != null && entityRowMatchesRequest(item, activeId, story));
  }

  function selectedTextCoversTrackChangeText(selection: SelectionSlice, item: TrackChangesItem): boolean {
    const selected = normalizeTrackDecisionText(selection.quotedText);
    if (!selected) return false;
    const payload = trackChangesItemPayload(item);
    return [payload.insertedText, payload.deletedText, payload.excerpt].some(
      (value) => normalizeTrackDecisionText(value) === selected,
    );
  }

  function normalizeTrackDecisionText(value: unknown): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  }

  function activeChangePartialDecisionRoute(
    selection: SelectionSlice = state.selection,
  ): 'range' | 'id' | 'unavailable' {
    const activeId = selection.activeChangeIds[0];
    if (!activeId) return 'unavailable';
    const story = selectionStoryLocator(selection);
    const trackChanges = state?.trackChanges;
    const bodyItem =
      trackChanges?.status === 'ready'
        ? trackChanges.items.find((candidate) => entityRowMatchesRequest(candidate, activeId, story))
        : undefined;
    const item =
      bodyItem ??
      readBodyTrackChangeForDecision(activeId, story) ??
      readAllStoryTrackChanges()?.find((candidate) => entityRowMatchesRequest(candidate, activeId, story));
    if (!item) return 'unavailable';
    const change = trackChangesItemPayload(item);
    const type = change.type;
    const grouping = change.grouping;
    if (type === 'formatting' && change.subtype === 'run-formatting') return 'range';
    if (selectedTextCoversTrackChangeText(selection, item)) return 'id';
    if (type === 'replacement' && grouping === 'replacement-pair') return 'range';
    return (type === 'insertion' || type === 'deletion' || type === 'insert' || type === 'delete') &&
      grouping === 'standalone'
      ? 'range'
      : 'id';
  }

  function explicitTrackDecisionTarget(
    payload: unknown,
  ): { target: LooseRecord; changeId: string | null; story?: unknown } | null {
    if (typeof payload === 'string' && payload.length > 0) {
      return { target: { kind: 'id', id: payload }, changeId: payload };
    }
    if (payload && typeof payload === 'object') {
      const record = payload as LooseRecord;
      if (record.target && typeof record.target === 'object') {
        const target = record.target as LooseRecord;
        return { target, changeId: readTrackDecisionTargetId(target), story: target.story };
      }
      const id = typeof record.changeId === 'string' ? record.changeId : record.id;
      if (typeof id === 'string' && id.length > 0) {
        return { target: trackDecisionIdTarget(id, record.story), changeId: id, story: record.story };
      }
    }
    return null;
  }

  function resolveTrackDecisionTarget(
    command: { kind: 'accept' | 'reject'; scope: 'id' | 'all' },
    payload: unknown,
  ): { target: LooseRecord; changeId: string | null; story?: unknown } | null {
    if (command.scope === 'all') return { target: { kind: 'all' }, changeId: null };
    const explicit = explicitTrackDecisionTarget(payload);
    if (explicit) return explicit;
    const selectedId = state.selection.activeChangeIds[0];
    const story = nonBodySelectionStoryLocator(state.selection);
    return selectedId ? { target: trackDecisionIdTarget(selectedId, story), changeId: selectedId, story } : null;
  }

  function planSelectionTrackDecision(selection: SelectionSlice, gateOnly = false): SelectionTrackDecisionPlan | null {
    if (
      selection.tableSelection?.kind === 'tableCells' &&
      (selection.tableSelection.type === 'cells' || selection.tableSelection.type === 'table')
    ) {
      return { kind: 'blocked', reason: SUPERDOC_UI_REASONS.operationUnavailable };
    }
    const ids = selection.activeChangeIds;
    if (ids.length > 1) {
      if (selection.empty || selection.trackedChangesWhollySelected === true) return { kind: 'ids', ids };
      if (selection.trackedChangeRangeDecisionSupported === false) {
        return { kind: 'blocked', reason: SUPERDOC_UI_REASONS.operationUnavailable };
      }
      const target = trackDecisionRangeFromSelection(selection);
      return target
        ? { kind: 'range', target, changeId: null, permissionIds: ids }
        : { kind: 'blocked', reason: SUPERDOC_UI_REASONS.targetUnresolved };
    }
    if (ids.length !== 1 || selection.empty) return null;
    const activeId = ids[0]!;
    let routeValue: 'range' | 'id' | 'unavailable' | undefined;
    const route = () =>
      (routeValue ??=
        selection.trackedChangesWhollySelected === true ? 'id' : activeChangePartialDecisionRoute(selection));
    if (selection.trackedChangeRangeDecisionSupported === false && route() !== 'id') {
      return { kind: 'blocked', reason: SUPERDOC_UI_REASONS.operationUnavailable };
    }
    if (!selection.selectionTarget && !selection.trackedTarget && selection.target?.kind !== 'text') return null;
    const target = trackDecisionRangeFromSelection(selection);
    if (!target && route() !== 'id') {
      return { kind: 'blocked', reason: SUPERDOC_UI_REASONS.targetUnresolved };
    }
    if (gateOnly) return null;
    if (route() === 'id') {
      const selectedStory = selectionStoryLocator(selection);
      const story =
        selectedStory && storyLocatorSignature(selectedStory) !== storyLocatorSignature(null)
          ? selectedStory
          : undefined;
      return { kind: 'id', id: activeId, story };
    }
    if (route() === 'unavailable' && !selection.trackedTarget) return { kind: 'unavailable' };
    return target
      ? { kind: 'range', target, changeId: activeId, story: nonBodySelectionStoryLocator(selection) }
      : { kind: 'blocked', reason: SUPERDOC_UI_REASONS.targetUnresolved };
  }

  function executeTrackDecisionCommand(
    command: { kind: 'accept' | 'reject'; scope: 'id' | 'all' },
    payload: unknown,
  ): CommandExecutionResult {
    if (command.scope === 'id' && payload == null && reviewWarmingSelections.has(state.selection)) {
      return settleCommandExecution(decideSelectionAfterReviewWarmup(command));
    }
    if (command.scope === 'id' && payload == null) {
      const plan = planSelectionTrackDecision(state.selection);
      switch (plan?.kind) {
        case 'blocked':
        case 'unavailable':
          return false;
        case 'ids':
          return executeTrackDecisionTarget(command.kind, { kind: 'ids', ids: plan.ids }, null, undefined, plan.ids);
        case 'range':
          return executeTrackDecisionTarget(command.kind, plan.target, plan.changeId, plan.story, plan.permissionIds);
        case 'id':
          return executeTrackDecision(command.kind, plan.story ? { id: plan.id, story: plan.story } : plan.id);
      }
    }
    const resolved = resolveTrackDecisionTarget(command, payload);
    if (!resolved) return false;
    return executeTrackDecisionTarget(command.kind, resolved.target, resolved.changeId, resolved.story);
  }

  async function decideSelectionAfterReviewWarmup(command: {
    kind: 'accept' | 'reject';
    scope: 'id' | 'all';
  }): Promise<CommandExecutionResult> {
    const list = hostMethod(getDoc()?.trackChanges, 'list');
    if (list) await list({ in: 'all', limit: 1, offset: 0 });
    const current = hostMethod(getDoc()?.selection, 'current');
    if (!current) return false;
    const info = normalizeSelectionInfo(
      await current({
        includeText: true,
        ...(getEditor()?.editorVersion === 2 ? { offsetSpace: 'selection' } : {}),
      }),
    );
    if (!info || selectionInfoReviewWarming(info)) return false;
    const plan = planSelectionTrackDecision(buildSelectionSlice(info, 'ready'));
    const settledResult = (result: CommandExecutionResult): Promise<CommandExecutionResult> =>
      result === false ? Promise.resolve(false) : lastCommandSettlement;
    switch (plan?.kind) {
      case undefined:
      case 'blocked':
      case 'unavailable':
        return false;
      case 'ids':
        return settledResult(
          executeTrackDecisionTarget(command.kind, { kind: 'ids', ids: plan.ids }, null, undefined, plan.ids),
        );
      case 'range':
        return settledResult(
          executeTrackDecisionTarget(command.kind, plan.target, plan.changeId, plan.story, plan.permissionIds),
        );
      case 'id':
        return settledResult(
          executeTrackDecision(command.kind, plan.story ? { id: plan.id, story: plan.story } : plan.id),
        );
    }
  }

  const hasInactiveTextSelection = (): boolean => {
    const host = getHost();
    const read = host?.readLiveSelectionSyncSnapshot;
    if (typeof read !== 'function') return false;
    const info = safeCall<LooseRecord | null>(() => read.call(host), null);
    return !info || (info.empty === true && !info.target && !info.selectionTarget);
  };

  function executeListToggleCommand(
    kind: 'bullet' | 'ordered',
    payload: unknown,
    preparedSelection?: SelectionSlice,
  ): CommandExecutionResult {
    if (hasInactiveTextSelection()) return false;
    const editCommands = getEditCommands();
    const apply = hostMethod(editCommands?.lists, 'apply');
    const host = getHost();
    const requiresRegisteredMutation = firstPartyCommandDoc !== undefined && getEditor()?.editorVersion === 2;
    const firstPartyMutation =
      requiresRegisteredMutation && host ? firstPartyCommandMutations.get(superdoc)?.get(host) : null;
    if (requiresRegisteredMutation && !firstPartyMutation) return false;
    if (!firstPartyMutation && !apply) return false;
    const overrides: LooseRecord =
      typeof payload === 'string'
        ? presetFromToolbarStyleKey(payload)
        : payload && typeof payload === 'object'
          ? (payload as LooseRecord)
          : {};
    const { behavior, preset, continuity } = overrides;
    const input: LooseRecord = { kind, behavior: behavior ?? 'toggle' };
    if (preset !== undefined) input.preset = preset;
    if (continuity !== undefined) input.continuity = continuity;
    if (preparedSelection && getEditor()?.editorVersion === 2) {
      if (preparedSelection.tableSelection?.selectionMode === 'cells') {
        const table = listTableSelection(preparedSelection);
        if (!table) return false;
        input.tableSelection = table;
      } else {
        const target = preparedSelection.selectionTarget ?? selectionTargetFromTextTarget(preparedSelection.target);
        if (!target) return false;
        input.target = target;
      }
    }
    const candidateReadiness = getEditor()?.documentMutationReadiness;
    const readiness = isPlainObject(candidateReadiness) ? candidateReadiness : undefined;
    try {
      const capturedApply = preparedSelection ? capturedListApplications.get(preparedSelection) : undefined;
      const operation = capturedApply
        ? capturedApply(input)
        : firstPartyMutation
          ? firstPartyMutation.runListApply(input)
          : apply?.(input);
      if (!preparedSelection) return settleCommandExecution(operation);
      const source = Promise.resolve(operation).then((raw) => {
        const mapped = commandResultFromOperationResult(raw);
        if (!commandResultSucceeded(mapped)) return { result: mapped, receipt: undefined };
        const nestedResult = commandResultFromOperationResult(isPlainObject(raw) ? raw.receipt : undefined);
        const receipt = isSuccessfulReceipt(nestedResult)
          ? nestedResult
          : isSuccessfulReceipt(mapped)
            ? mapped
            : undefined;
        return { result: firstPartyMutation ? true : mapped, receipt };
      });
      listCommandSourceSettlements.set(
        preparedSelection,
        source.then(
          ({ result }) => result,
          () => false,
        ),
      );
      return settleCommandExecution(
        source.then(async ({ result, receipt }) => {
          if (!commandResultSucceeded(result)) return result;
          const whenPainted = readiness?.whenPainted;
          if (typeof whenPainted === 'function') {
            try {
              await whenPainted.call(readiness, receipt);
            } catch {}
          }
          return result;
        }),
      );
    } catch {
      return false;
    }
  }

  let lastCommandSettlement: Promise<CommandExecutionResult> = Promise.resolve(false);
  let pendingCommandSettlement: Promise<CommandExecutionResult> | null = null;
  let pendingFieldInsertion: Promise<CommandExecutionResult> | null = null;
  let pendingPageNumbering: Promise<CommandExecutionResult> | null = null;
  let lastInlineToggleCommandSettlement: Promise<CommandExecutionResult> = Promise.resolve(false);

  const awaitMutationReadiness = async (result: CommandExecutionResult): Promise<CommandExecutionResult> => {
    if (!isSuccessfulReceipt(result)) return result;
    const readiness = getEditor()?.documentMutationReadiness as LooseRecord | undefined;
    const whenPainted = readiness?.whenPainted;
    if (typeof whenPainted !== 'function') return result;
    const txId = typeof result.txId === 'string' ? result.txId : undefined;
    try {
      await whenPainted.call(readiness, txId ? { txId } : undefined);
    } catch {}
    return result;
  };

  const settleOperationResult = (
    result: unknown,
  ): {
    immediate: CommandExecutionResult;
    committed: Promise<CommandExecutionResult>;
    settled: Promise<CommandExecutionResult>;
  } => {
    if (isPromiseLike(result)) {
      const operation = Promise.resolve(result);
      const committed = operation.then(
        (resolved) => commandResultFromOperationResult(resolved),
        () => false,
      );
      return {
        immediate: true,
        committed,
        settled: operation.then(
          (resolved) => awaitMutationReadiness(commandResultFromOperationResult(resolved)),
          () => false,
        ),
      };
    }
    const immediate = commandResultFromOperationResult(result);
    return { immediate, committed: Promise.resolve(immediate), settled: awaitMutationReadiness(immediate) };
  };

  const releaseInlineToggleMutation = (): void => {
    const next = pendingInlineToggleMutations.shift();
    if (!next) {
      inlineToggleMutationActive = false;
      resolveInlineToggleMutationIdle?.();
      resolveInlineToggleMutationIdle = null;
      return;
    }
    try {
      next.resolve(disposed ? false : next.mutate());
    } catch {
      next.resolve(false);
    }
  };

  const releaseInlineToggleMutationOnce = (): (() => void) => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      releaseInlineToggleMutation();
    };
  };

  const scheduleInlineToggleMutation = (
    key: string,
    mutate: () => unknown,
  ): { result: unknown; release: () => void } => {
    if (!inlineToggleMutationActive) {
      inlineToggleMutationActive = true;
      inlineToggleMutationIdle = new Promise<void>((resolve) => {
        resolveInlineToggleMutationIdle = resolve;
      });
      try {
        return { result: mutate(), release: releaseInlineToggleMutationOnce() };
      } catch (error) {
        inlineToggleMutationActive = false;
        resolveInlineToggleMutationIdle?.();
        resolveInlineToggleMutationIdle = null;
        throw error;
      }
    }

    const pending = pendingInlineToggleMutations.find((mutation) => mutation.key === key);
    if (pending) {
      pending.mutate = mutate;
      return { result: pending.result, release: () => undefined };
    }

    let resolve!: PendingInlineToggleMutation['resolve'];
    const result = new Promise<unknown>((settle) => {
      resolve = settle;
    });
    pendingInlineToggleMutations.push({ key, mutate, result, resolve });
    return { result, release: releaseInlineToggleMutationOnce() };
  };

  const UNSUPPORTED_TRACKED_UI_MUTATION_ROUTES = new Set([
    'create.tableOfContents',
    'headerFooters.pageNumbers.set',
    'headerFooters.pageNumbers.remove',
  ]);

  const unsupportedTrackedMutationReceipt = (route: string): SuperDocUIFailureReceipt =>
    failedReceipt(`Tracked authoring is not supported for ${route}.`);

  const editorMutationOptionsForRoute = (
    route: string,
  ): { changeMode: 'tracked'; success?: never } | SuperDocUIFailureReceipt | undefined => {
    if (readDocumentMode() !== 'suggesting') return undefined;
    if (UNSUPPORTED_TRACKED_UI_MUTATION_ROUTES.has(route)) return unsupportedTrackedMutationReceipt(route);
    return { changeMode: 'tracked' };
  };

  const clearInlinePatchForMode = (): Readonly<Record<string, null>> =>
    readDocumentMode() === 'suggesting' ? TRACKED_CLEAR_INLINE_PATCH : CLEAR_INLINE_PATCH;

  const callEditorMutation = (route: string, op: AnyFn, input: unknown, expectedRevision?: string): unknown => {
    if (
      (route.startsWith('format.paragraph.') || route.startsWith('lists.') || route.startsWith('styles.paragraph.')) &&
      hasInactiveTextSelection()
    )
      return false;
    const options = editorMutationOptionsForRoute(route);
    if (options && options.success === false) return options;
    if (expectedRevision !== undefined) return op(input, { ...options, expectedRevision });
    return options ? op(input, options) : op(input);
  };

  const captureOptimisticInlineValueResult = (
    descriptor: CommandDescriptor,
    selection: SelectionSlice,
    input: LooseRecord,
    result: unknown,
  ): void => {
    const inline = descriptor.inline;
    if (!inline) return;
    const commandResult = commandResultFromOperationResult(result);
    if (commandResult === false) return;
    if (typeof commandResult === 'object' && commandResult && (commandResult as LooseRecord).success === false) return;
    if (inline.kind === 'clear') {
      optimisticInlineValues.clear();
      return;
    }
    if (inline.kind === 'toggle' || !isProjectedInlineSelectionValueKey(inline.key)) return;
    const selectionSignature = selectionInlineValueSignature(selection);
    if (!selectionSignature) return;
    const value = normalizeOptimisticInlineSelectionValue(inline.key, input.value);
    if (value == null) {
      optimisticInlineValues.delete(inline.key);
      return;
    }
    optimisticInlineValues.set(inline.key, { selectionSignature, value });
  };

  const decorateInlineCommandResult = (
    descriptor: CommandDescriptor,
    selection: SelectionSlice,
    input: LooseRecord,
    result: unknown,
  ): unknown => {
    if (!descriptor.inline || descriptor.inline.kind === 'toggle') return result;
    if (isPromiseLike(result)) {
      return Promise.resolve(result).then((resolved) => {
        captureOptimisticInlineValueResult(descriptor, selection, input, resolved);
        return resolved;
      });
    }
    return result;
  };

  const captureOptimisticInlineToggle = (
    descriptor: CommandDescriptor,
    selection: SelectionSlice,
    input: LooseRecord,
    result: unknown,
  ): number | null => {
    if (descriptor.inline?.kind !== 'toggle') return null;
    const commandResult = commandResultFromOperationResult(result);
    if (!commandResultSucceeded(commandResult)) return null;
    if (typeof input.value !== 'boolean' && input.value !== null) return null;
    const selectionSignature = selectionInlineValueSignature(selection);
    if (!selectionSignature) return null;
    const generation = ++optimisticInlineToggleGeneration;
    optimisticInlineToggles.set(descriptor.id, {
      selectionSignature,
      active: input.value === true,
      generation,
      settled: false,
      editorSource: getEditor(),
      documentSource: getEditor()?.doc,
      documentMode: readDocumentMode(),
    });
    recompute();
    return generation;
  };

  const settleOptimisticInlineToggle = (
    descriptor: CommandDescriptor,
    generation: number | null,
    result: CommandExecutionResult,
  ): void => {
    if (generation == null) return;
    const optimistic = optimisticInlineToggles.get(descriptor.id);
    if (!optimistic || optimistic.generation !== generation) return;
    if (!commandResultSucceeded(result)) {
      optimisticInlineToggles.delete(descriptor.id);
      return;
    }
    optimistic.settled = true;
  };

  const finalizeCommandSettlement = (
    promise: Promise<CommandExecutionResult>,
    onSettled?: (result: CommandExecutionResult) => void,
  ): Promise<CommandExecutionResult> =>
    promise.then(
      (settled) => {
        onSettled?.(settled);
        invalidateAfterCommandSettlement();
        return settled;
      },
      () => {
        onSettled?.(false);
        invalidateAfterCommandSettlement();
        return false;
      },
    );

  const settleCommandExecution = (
    result: unknown,
    onSettled?: (result: CommandExecutionResult) => void,
  ): CommandExecutionResult => {
    const pending = pendingCommandSettlement;
    pendingCommandSettlement = null;
    if (pending) {
      lastCommandSettlement = finalizeCommandSettlement(pending, onSettled);
      return commandResultFromOperationResult(result);
    }
    if (isPromiseLike(result)) {
      lastCommandSettlement = finalizeCommandSettlement(settleOperationResult(result).settled, onSettled);
      return true;
    }
    const settled = commandResultFromOperationResult(result);
    if (isSuccessfulReceipt(settled)) {
      const readiness = getEditor()?.documentMutationReadiness as LooseRecord | undefined;
      if (typeof readiness?.whenPainted === 'function') {
        lastCommandSettlement = finalizeCommandSettlement(awaitMutationReadiness(settled), onSettled);
        return settled;
      }
    }
    onSettled?.(settled);
    lastCommandSettlement = Promise.resolve(settled);
    invalidateAfterCommandSettlement();
    return settled;
  };

  const normalizeWorkflowReceipt = (value: unknown, fallback: SuperDocUIReceipt): SuperDocUIReceipt => {
    if (!value || typeof value !== 'object') return fallback;
    return value as Receipt;
  };

  const settleWorkflowReceipt = (
    receipt: unknown,
    fallback = failedReceipt('Document API operation failed.'),
    refreshComments = false,
  ): WorkflowReceipt => {
    if (isPromiseLike(receipt)) {
      return Promise.resolve(receipt).then(
        (resolved) => settleWorkflowReceipt(resolved, fallback, refreshComments),
        () => fallback,
      );
    }
    const normalizedReceipt = normalizeWorkflowReceipt(receipt, fallback);
    invalidateDocumentContent();
    if (isSuccessfulReceipt(normalizedReceipt)) {
      if (refreshComments) {
        const catalog = asyncReads.get('comments');
        if (catalog?.hasSettled || catalog?.inflightToken != null) demandHeavyDocRead('comments');
      }
      const readiness = getEditor()?.documentMutationReadiness as LooseRecord | undefined;
      if (typeof readiness?.whenPainted === 'function') {
        void finalizeCommandSettlement(awaitMutationReadiness(normalizedReceipt));
        recompute();
        return normalizedReceipt;
      }
    }
    recompute();
    return normalizedReceipt;
  };

  const applyPerAddress = <Address>(
    route: string,
    op: AnyFn,
    addresses: readonly Address[],
    buildInput: (address: Address) => LooseRecord | null,
    mutate = callEditorMutation,
  ) => {
    const writes = [];
    for (const address of addresses) {
      const input = buildInput(address);
      if (!input) continue;
      try {
        writes.push(settleOperationResult(mutate(route, op, input)));
      } catch {
        writes.push(settleOperationResult(false));
      }
    }
    return {
      immediate: combineCommandResults(writes.map(({ immediate }) => immediate)),
      committed: Promise.all(writes.map(({ committed }) => committed)),
      settled: Promise.all(writes.map(({ settled }) => settled)).then(combineCommandResults),
    };
  };

  const finishAddressWrites = (attempt: ReturnType<typeof applyPerAddress>): CommandExecutionResult => {
    pendingCommandSettlement = attempt.settled;
    return attempt.immediate;
  };

  const paragraphBatchAvailability = (doc: LooseRecord | null): boolean | Promise<boolean> => {
    const getCapabilities = resolveDocOperation(doc, 'capabilities.get');
    if (!getCapabilities) return false;
    const read = (capabilities: unknown) =>
      readRecord(readRecord(readRecord(capabilities)?.operations)?.['format.paragraph.applyBatch'])?.available === true;
    try {
      const capabilities: unknown = getCapabilities();
      return isPromiseLike(capabilities) ? Promise.resolve(capabilities).then(read, () => false) : read(capabilities);
    } catch {
      return false;
    }
  };

  const nestedCommandSettlement = (
    run: () => CommandExecutionResult,
  ): CommandExecutionResult | Promise<CommandExecutionResult> => {
    const previous = pendingCommandSettlement;
    pendingCommandSettlement = null;
    try {
      const immediate = run();
      return pendingCommandSettlement ?? immediate;
    } finally {
      pendingCommandSettlement = previous;
    }
  };

  const applyBlockParagraphCommand = (
    route: string,
    op: AnyFn,
    blockIds: readonly string[],
    buildInput: (blockId: string) => LooseRecord | null,
    context: Partial<CellParagraphCommandContext> & { firstParty: boolean; selection: SelectionSlice },
  ): CommandExecutionResult => {
    const { mutate = callEditorMutation, doc = getDoc(), isCurrent, ownerIsCurrent, firstParty, selection } = context;
    const perBlock = () => applyPerAddress(route, op, blockIds, buildInput, mutate);
    const writePerBlock = () => finishAddressWrites(perBlock());
    if (blockIds.length < 2 || !route.startsWith('format.paragraph.')) return writePerBlock();
    const firstBlockId = blockIds[0];
    if (firstBlockId === undefined || !buildInput(firstBlockId)?.target) return false;
    const commandIsCurrent = isCurrent ?? captureCommandOwner().isCurrent;
    const generation = selectionRequestGeneration();
    const available = paragraphBatchAvailability(doc);
    if (available === false) return commandIsCurrent() ? writePerBlock() : false;
    pendingCommandSettlement = import('./paragraph-command-reads.js').then(
      async ({ executeParagraphBatchCommand, paragraphSelectionRecovery }) => {
        const supported = await available;
        return executeParagraphBatchCommand({
          route,
          doc,
          blockIds,
          buildInput,
          batchTargetLimit: PARAGRAPH_BATCH_MAX_TARGETS,
          supported,
          firstParty,
          isCurrent: commandIsCurrent,
          canRecover: paragraphSelectionRecovery(
            selection,
            readSelectionInfoFresh,
            () =>
              (ownerIsCurrent ?? commandIsCurrent)() &&
              !hasInactiveTextSelection() &&
              selectionRequestGate() === 'open' &&
              selectionRequestGeneration() === generation,
          ),
          perBlock,
          mutate,
          settle: settleOperationResult,
        });
      },
      () => false,
    );
    return true;
  };

  const applyPerTextAddress = (
    route: string,
    op: AnyFn,
    targets: readonly LooseRecord[],
    buildInput: (target: LooseRecord) => LooseRecord | null,
  ): CommandExecutionResult => finishAddressWrites(applyPerAddress(route, op, targets, buildInput));

  function currentCellSelectionTarget(): TextSelectionTarget | null {
    return captureInputSelectionTarget(true);
  }

  function captureInputSelectionTarget(requireTableCells = false): TextSelectionTarget | null {
    const handles = safeCall<unknown>(() => hostMethod(getHost(), 'getHandles')?.(), null);
    const selection = isPlainObject(handles) ? handles.selection : undefined;
    const held = hostMethod(selection, 'getSnapshot')?.();
    if (requireTableCells && (!isPlainObject(held) || !held.tableCells)) return null;
    const resolved = hostMethod(selection, 'toSelectionTarget')?.();
    return isPlainObject(resolved) && resolved.kind === 'ok' && resolved.mode === 'range'
      ? capturedTableCellTarget(resolved.target)
      : null;
  }

  function currentUnrepresentableSelectionTarget(selection: SelectionSlice): TextSelectionTarget | null {
    if (selection.empty || selection.selectionTarget || selection.target?.kind !== 'text') return null;
    return heldPaintedTextSelectionTarget();
  }

  function heldPaintedTextSelectionTarget(): TextSelectionTarget | null {
    const target = captureInputSelectionTarget();
    if (target) paintedInlineTargets.add(target);
    return target;
  }

  function resolveInlineCommandTarget(selection: SelectionSlice): SelectionTarget | null {
    const cells = currentCellSelectionTarget();
    if (cells) return cells;
    if (!selection.empty && !selection.selectionTarget && selection.target?.kind === 'text') {
      const snapshot = readHostSelectionSnapshot();
      const painted = currentUnrepresentableSelectionTarget(selection);
      if (painted)
        return snapshot && appliedSelectionPresentation(selection) && readHostSelectionSnapshot() === snapshot
          ? painted
          : null;
    }
    return resolveInlineSelectionTarget(selection);
  }

  function tableCellSelectionForTarget(
    target: unknown,
  ): Readonly<{ anchorBlockId: string; focusBlockId: string }> | null {
    const cellTarget = currentCellSelectionTarget();
    const start = isPlainObject(target) && isPlainObject(target.start) ? target.start : undefined;
    const end = isPlainObject(target) && isPlainObject(target.end) ? target.end : undefined;
    if (
      !cellTarget ||
      start?.blockId !== cellTarget.start.blockId ||
      end?.blockId !== cellTarget.end.blockId ||
      start?.offset !== cellTarget.start.offset ||
      end?.offset !== cellTarget.end.offset
    )
      return null;
    return { anchorBlockId: cellTarget.start.blockId, focusBlockId: cellTarget.end.blockId };
  }

  const callInlineFormatMutation = (
    route: string,
    op: AnyFn,
    input: unknown,
    selection: Pick<SelectionSlice, 'selectionTarget'> | SelectionInfo = state.selection,
    tableCellSelection = tableCellSelectionForTarget((input as LooseRecord)?.target),
  ): unknown => {
    const requested = editorMutationOptionsForRoute(route);
    if (requested?.success === false) return requested;
    const options = requested && { ...requested, respectDocumentFormattingTracking: true };
    if (tableCellSelection)
      return op(input, {
        ...options,
        offsetSpace: 'selection',
        tableCellSelection,
      });
    const paintedTarget = (input as LooseRecord)?.target;
    if (
      paintedTarget !== null &&
      typeof paintedTarget === 'object' &&
      (paintedInlineTargets.has(paintedTarget) || (paintedTarget as LooseRecord).coordinateSpace === 'tracked')
    )
      return op(input, { ...options, offsetSpace: 'selection' });
    if (!(selection as LooseRecord).selectionTarget) return options ? op(input, options) : op(input);
    return op(input, { ...options, offsetSpace: 'kernel' });
  };

  const executeFontStep = async (
    descriptor: CommandDescriptor,
    op: AnyFn,
    selection: SelectionSlice,
  ): Promise<unknown> => {
    const direction = descriptor.fontStep;
    if (!direction || documentIsReadOnly()) return false;
    const doc = getDoc(),
      editor = getEditor(),
      sourceDoc = editor?.doc;
    const token = contentToken(),
      mode = readDocumentMode(),
      key = selectionKey(selection);
    const current = () =>
      !disposed &&
      getEditor() === editor &&
      editor?.doc === sourceDoc &&
      contentToken() === token &&
      readDocumentMode() === mode &&
      selectionKey(state.selection) === key;
    const selectionIsCurrent = async () => {
      const read = resolveDocOperation(doc, 'selection.current');
      const fresh = read
        ? normalizeSelectionInfo(
            await read({ includeText: true, ...(editor?.editorVersion === 2 ? { offsetSpace: 'selection' } : {}) }),
          )
        : null;
      return current() && fresh !== null && selectionKey(fresh) === key;
    };
    const locked = () => {
      const controls = doc?.contentControls;
      return contentControlLockReason(
        computeActiveContentControlLockModes(isPlainObject(controls) ? controls : undefined, selection).lockModesById,
      );
    };
    if (locked()) return false;
    const target = resolveInlineCommandTarget(selection);
    if (!target) {
      if (!canStorePendingInlineFormat(selection)) return false;
      const pending = pendingInlineValueFor(descriptor);
      const values = pending === undefined ? await readFormatPainterInlineValues(selection) : null;
      const next = stepFontSize(Number(pending ?? values?.fontSize), direction);
      return (await selectionIsCurrent()) && pendingInlineValueFor(descriptor) === pending && !locked() && next !== null
        ? storePendingInlineFormat(descriptor, next, selection)
        : false;
    }
    const info = resolveDocOperation(doc, 'info');
    const documentInfo: unknown = info ? await info() : null;
    const revision =
      isPlainObject(documentInfo) && typeof documentInfo.revision === 'string' ? documentInfo.revision : undefined;
    const uniformity = await readEffectiveInlineUniformityNow({
      ...effectiveInlineUniformityInput(selection),
      keys: ['fontSize'],
    });
    const size = uniformity?.fontSize;
    if (size?.state === 'uniform') {
      const next = stepFontSize(Number(size.value), direction);
      if (next === null || !(await selectionIsCurrent()) || locked()) return false;
      return callInlineFormatMutation(
        'format.fontSize',
        (input: unknown, options?: unknown) =>
          op(input, {
            ...(isPlainObject(options) ? options : {}),
            ...(revision !== undefined ? { expectedRevision: revision } : {}),
          }),
        { target, value: next },
        selection,
      );
    }
    if (size && size.state !== 'mixed') return false;
    const query = resolveDocOperation(doc, 'query.match');
    const execute = resolveDocOperation(doc, 'plan.execute');
    const segments = selectionTextSegments(selection).filter((segment) => segment.end > segment.start);
    if (
      !query ||
      !execute ||
      segments.length === 0 ||
      tableCellSelectionForTarget(target) ||
      (isPlainObject(target) && target.coordinateSpace === 'tracked')
    )
      return false;
    const options = editorMutationOptionsForRoute('format.fontSize');
    if (options?.success === false) return false;
    const story = selectionStoryLocator(selection);
    const entries: Array<{ operationId: string; input: LooseRecord; options: LooseRecord }> = [];
    for (const segment of segments) {
      const result: unknown = await query({
        select: { type: 'text', pattern: '[\\s\\S]+', mode: 'regex' },
        ...(story ? { in: story } : {}),
        within: paragraphTarget(segment.blockId, story),
        require: 'any',
      });
      if (
        !isPlainObject(result) ||
        !isPlainObject(result.meta) ||
        result.meta.effectiveResolved !== true ||
        !Array.isArray(result.items)
      )
        return false;
      let covered = segment.start;
      for (const item of result.items) {
        if (!isPlainObject(item) || !Array.isArray(item.blocks)) return false;
        for (const block of item.blocks) {
          if (!isPlainObject(block) || block.blockId !== segment.blockId || !Array.isArray(block.runs)) return false;
          for (const run of block.runs) {
            if (
              !isPlainObject(run) ||
              !isPlainObject(run.range) ||
              typeof run.range.start !== 'number' ||
              typeof run.range.end !== 'number'
            )
              return false;
            const start = Math.max(segment.start, run.range.start),
              end = Math.min(segment.end, run.range.end);
            if (end <= start) continue;
            if (
              start !== covered ||
              !isPlainObject(run.styles) ||
              !isPlainObject(run.styles.effective) ||
              typeof run.styles.effective.fontSizePt !== 'number'
            )
              return false;
            const value = stepFontSize(run.styles.effective.fontSizePt, direction);
            if (value !== null)
              entries.push({
                operationId: 'format.apply',
                input: {
                  target: {
                    kind: 'selection',
                    ...(story ? { story } : {}),
                    start: { kind: 'text', blockId: segment.blockId, offset: start },
                    end: { kind: 'text', blockId: segment.blockId, offset: end },
                  },
                  inline: { fontSize: value, fontSizeCs: value },
                },
                options: {
                  ...options,
                  ...(options && { respectDocumentFormattingTracking: true }),
                  offsetSpace: 'kernel',
                },
              });
            else if (run.styles.effective.fontSizePt !== (direction === 'grow' ? 1638 : 1)) return false;
            covered = end;
          }
        }
      }
      if (covered !== segment.end || entries.length > PARAGRAPH_BATCH_MAX_EXPANDED_WRITES) return false;
    }
    if (entries.length === 0 || !(await selectionIsCurrent()) || locked()) return false;
    if (revision !== undefined) entries[0].options.expectedRevision = revision;
    const result: unknown = await execute({ atomic: true, entries });
    return isPlainObject(result) && !result.failure && result.success !== false ? true : false;
  };

  const buildBlockParagraphInput = (
    spec: NonNullable<CommandDescriptor['blockParagraph']>,
    blockId: string,
    payload: unknown,
    story?: unknown,
  ): LooseRecord | null => {
    const target = paragraphTarget(blockId, story);
    switch (spec.kind) {
      case 'alignment': {
        const alignment = payload;
        if (alignment !== 'left' && alignment !== 'center' && alignment !== 'right' && alignment !== 'justify') {
          return null;
        }
        return { target, alignment };
      }
      case 'spacing-line': {
        const line = typeof payload === 'number' ? payload : Number(payload);
        if (!Number.isFinite(line) || line <= 0) return null;
        return { target, line, lineRule: 'auto' };
      }
      case 'style': {
        if (payload && typeof payload === 'object') {
          const role = (payload as LooseRecord).role;
          if (role && typeof role === 'object') return { target, role };
        }
        if (typeof payload !== 'string' || payload.trim() === '') return null;
        return { target, styleId: payload };
      }
      case 'direction': {
        const direction = spec.fixedValue;
        if (direction !== 'ltr' && direction !== 'rtl') return null;
        return { target, direction };
      }
      default:
        return null;
    }
  };

  const storePendingInlineFormat = (
    descriptor: CommandDescriptor,
    payload: unknown,
    selection = state.selection,
  ): CommandExecutionResult => {
    const spec = descriptor.inline;
    const method = inlineFormatMethod(descriptor);
    const host = getHost();
    if (!spec || typeof host?.setPendingInlineFormat !== 'function') return false;

    if (spec.kind === 'clear') {
      clearPendingInlineFormatOnHost();
      return true;
    }
    if (!method) return false;

    let value: boolean | string | number | null;
    if (spec.kind === 'toggle') {
      value = !commandActiveState(descriptor, getDoc(), selection);
    } else {
      const raw =
        payload && typeof payload === 'object' && 'value' in (payload as LooseRecord)
          ? (payload as LooseRecord).value
          : payload;
      if (spec.kind === 'value-number') {
        const n = typeof raw === 'number' ? raw : Number(raw);
        value = Number.isFinite(n) && n > 0 ? n : null;
      } else {
        value = typeof raw === 'string' && raw.trim() !== '' ? raw : null;
      }
      if (value === null) {
        setPendingInlineFormatOnHost(method, null);
        return true;
      }
    }
    setPendingInlineFormatOnHost(method, value);
    return true;
  };

  const acceptUnchangedReset = (result: CommandExecutionResult): CommandExecutionResult =>
    isPlainObject(result) &&
    result.success === false &&
    isPlainObject(result.failure) &&
    result.failure.code === 'NO_OP'
      ? true
      : result;

  const applyClearFormattingCommand = (doc: LooseRecord | null): CommandExecutionResult => {
    const immediateResults: CommandExecutionResult[] = [];
    const settledResults: Array<Promise<CommandExecutionResult>> = [];

    const record = (result: unknown, unchangedResetIsSuccess = false): void => {
      const settled = settleOperationResult(result);
      immediateResults.push(unchangedResetIsSuccess ? acceptUnchangedReset(settled.immediate) : settled.immediate);
      settledResults.push(unchangedResetIsSuccess ? settled.settled.then(acceptUnchangedReset) : settled.settled);
    };

    const run = (op: AnyFn, input: LooseRecord, unchangedResetIsSuccess = false) => {
      try {
        record(op(input), unchangedResetIsSuccess);
      } catch {
        immediateResults.push(false);
        settledResults.push(Promise.resolve(false));
      }
    };

    const defaultStyleId = documentDefaultParagraphStyleId(styleReads.catalog().cache);

    const selectedTarget = resolveInlineCommandTarget(state.selection);
    const rangeTarget =
      selectedTarget?.coordinateSpace === 'tracked' &&
      !currentCellSelectionTarget() &&
      !selectionTouchesDeletedText(state.selection)
        ? (selectionTargetFromTextTarget(state.selection.target) ?? selectedTarget)
        : selectedTarget;
    if (rangeTarget) {
      const inlineOp = resolveDocOperation(doc, 'format.apply');
      if (inlineOp) {
        try {
          record(
            callInlineFormatMutation('format.apply', inlineOp, {
              target: rangeTarget,
              inline: { ...clearInlinePatchForMode() },
            }),
          );
        } catch {
          immediateResults.push(false);
          settledResults.push(Promise.resolve(false));
        }
      }
    }

    const resetOp = resolveDocOperation(doc, 'format.paragraph.resetDirectFormatting');
    const setStyleRefOp = resolveDocOperation(doc, 'styles.paragraph.setStyleRef');
    const story = selectionStoryLocator(state.selection);
    const isBodyStory = !story || (story as LooseRecord).storyType === 'body';
    const listsRemoveOp = resolveDocOperation(doc, isBodyStory ? 'lists.remove' : 'lists.removeInStory');

    for (const blockId of selectionBlockIds(state.selection)) {
      const target = paragraphTarget(blockId, story);
      if (resetOp) run(resetOp, { target }, true);
      if (listsRemoveOp) {
        try {
          const listTarget = listsBlockTarget(blockId);
          const input = isBodyStory ? { target: listTarget } : { target: listTarget, story };
          const r = settleOperationResult(listsRemoveOp(input));
          settledResults.push(r.settled.then((s) => (commandResultSucceeded(s) ? s : true)));
        } catch {}
      }
      if (setStyleRefOp) run(setStyleRefOp, { target, styleId: defaultStyleId });
    }

    if (!rangeTarget && readDocumentMode() !== 'suggesting') {
      const setMarkRunPropsOp = resolveDocOperation(doc, 'format.paragraph.setMarkRunProps');
      if (setMarkRunPropsOp) {
        for (const blockId of selectionBlockIds(state.selection)) {
          run(setMarkRunPropsOp, {
            target: paragraphTarget(blockId, story),
            markRunProps: {
              bold: false,
              italic: false,
              strikethrough: false,
              doubleStrikethrough: false,
              smallCaps: false,
              caps: false,
              verticalAlign: 'baseline',
            },
          });
        }
      }
    }

    pendingCommandSettlement = settledResults.length
      ? Promise.all(settledResults).then((results) => combineCommandResults(results))
      : null;
    return combineCommandResults(immediateResults.length ? immediateResults : [false]);
  };

  const executeClearFormattingCommand = (): CommandExecutionResult => {
    const doc = getDoc();
    const { lockModesById } = computeSelectionContentControlLockModes(
      doc?.contentControls as LooseRecord | undefined,
      state.selection,
    );
    if (contentControlLockReason(lockModesById)) return false;

    const editor = getEditor();
    const sourceDoc = editor?.doc;
    const reset = resolveDocOperation(doc, 'format.paragraph.resetDirectFormatting');
    const blockIds = selectionBlockIds(state.selection);
    if (editor?.editorVersion !== 2 || !reset || blockIds.length === 0) return applyClearFormattingCommand(doc);
    const sourceToken = contentToken(),
      mode = readDocumentMode(),
      selectionToken = selectionKey(state.selection);
    const story = selectionStoryLocator(state.selection);
    const normalize = (result: unknown) => acceptUnchangedReset(commandResultFromOperationResult(result));
    const checks = blockIds.map((blockId): CommandExecutionResult | Promise<CommandExecutionResult> => {
      try {
        const result: unknown = reset({ target: paragraphTarget(blockId, story) }, { dryRun: true });
        return isPromiseLike(result) ? Promise.resolve(result).then(normalize, () => false) : normalize(result);
      } catch {
        return false;
      }
    });
    const isCurrent = () =>
      !disposed &&
      getEditor() === editor &&
      editor?.doc === sourceDoc &&
      contentToken() === sourceToken &&
      readDocumentMode() === mode &&
      selectionKey(state.selection) === selectionToken;
    if (!checks.some(isPromiseLike)) {
      const result = combineCommandResults(checks.map(commandResultFromOperationResult));
      if (!commandResultSucceeded(result)) return result;
      return isCurrent() ? applyClearFormattingCommand(doc) : false;
    }
    pendingCommandSettlement = Promise.all(checks).then((results) => {
      const result = combineCommandResults(results);
      if (!commandResultSucceeded(result)) return result;
      if (!isCurrent()) return false;
      return nestedCommandSettlement(() => applyClearFormattingCommand(doc));
    });
    return true;
  };

  const loadParagraphCommandReads = async () => {
    const { createParagraphCommandReads } = await import('./paragraph-command-reads.js');
    return createParagraphCommandReads(resolveListStateForBlock);
  };

  type CellParagraphCommandContext = {
    doc: LooseRecord | null;
    selection: SelectionSlice;
    isCurrent: () => boolean;
    ownerIsCurrent?: () => boolean;
    firstParty?: boolean;
    mutate: typeof callEditorMutation;
  };

  function captureCommandOwner(checkMountedHandle = false) {
    const editor = getEditor(),
      sourceDoc = editor?.doc,
      host = editor?.host;
    const mode = readDocumentMode();
    const mount = checkMountedHandle
      ? safeCall<unknown>(() => hostMethod(host, 'getMountedHandle')?.(), undefined)
      : undefined;
    const rawLifetime = safeCall<unknown>(() => hostMethod(host, 'getForegroundInteractionLifetime')?.(), undefined);
    const lifetime = hasAbortedFlag(rawLifetime) ? rawLifetime : undefined;
    const isCurrent = () =>
      !disposed &&
      !lifetime?.aborted &&
      getEditor() === editor &&
      editor?.doc === sourceDoc &&
      editor?.host === host &&
      readDocumentMode() === mode &&
      (!checkMountedHandle || safeCall<unknown>(() => hostMethod(host, 'getMountedHandle')?.(), undefined) === mount);
    return { host, lifetime: rawLifetime, isCurrent };
  }

  const executeCellParagraphCommand = (
    descriptor: CommandDescriptor,
    op: AnyFn,
    payload: unknown,
    selection: SelectionSlice,
    firstParty: boolean,
  ): CommandExecutionResult => {
    const scope = selectionCellParagraphScope(selection);
    if (!scope) return false;
    const doc = getDoc();
    const { isCurrent: ownerIsCurrent } = captureCommandOwner(true);
    const sourceToken = contentToken(),
      epoch = selectionEpoch;
    const generation = selectionRequestGeneration();
    const scopeKey = JSON.stringify(scope);
    const options = editorMutationOptionsForRoute(descriptor.docRoute ?? '');
    if (options?.success === false) return false;
    const isCurrent = () =>
      ownerIsCurrent() &&
      contentToken() === sourceToken &&
      selectionEpoch === epoch &&
      selectionRequestGeneration() === generation &&
      selectionRequestGate() === 'open' &&
      JSON.stringify(selectionCellParagraphScope(state.selection)) === scopeKey;
    const mutate: typeof callEditorMutation = (_route, operation, input) =>
      options ? operation(input, options) : operation(input);
    pendingCommandSettlement = (async () => {
      const { resolveCellParagraphIds } = await loadParagraphCommandReads();
      const blockIds = await resolveCellParagraphIds(doc, scope);
      if (!blockIds?.length || !isCurrent() || hasInactiveTextSelection()) return false;
      return nestedCommandSettlement(() => {
        const spec = descriptor.blockParagraph,
          route = descriptor.docRoute;
        if (descriptor.list)
          executeHybridIndentCommand(descriptor, op, blockIds, { doc, selection, isCurrent, mutate });
        else if (spec && route)
          applyBlockParagraphCommand(
            route,
            op,
            blockIds,
            (blockId) => buildBlockParagraphInput(spec, blockId, payload, scope.story),
            {
              mutate,
              doc,
              selection,
              ownerIsCurrent,
              firstParty,
              isCurrent: () => isCurrent() && !hasInactiveTextSelection(),
            },
          );
        return false;
      });
    })().catch(() => false);
    return true;
  };

  const executeBlockParagraph = (
    descriptor: CommandDescriptor,
    op: AnyFn,
    payload: unknown,
    selection: SelectionSlice,
    firstParty: boolean,
  ): CommandExecutionResult => {
    const blockIds = selectionBlockIds(selection);
    if (blockIds.length === 0 && selectionCellParagraphScope(selection)) {
      return executeCellParagraphCommand(descriptor, op, payload, selection, firstParty);
    }
    if (blockIds.length === 0) return false;
    const story = selectionStoryLocator(selection);
    return applyBlockParagraphCommand(
      descriptor.docRoute!,
      op,
      blockIds,
      (blockId) => buildBlockParagraphInput(descriptor.blockParagraph!, blockId, payload, story),
      { selection, firstParty },
    );
  };

  const executeHybridIndentCommand = (
    descriptor: CommandDescriptor,
    listOp: AnyFn,
    blockIds: readonly string[],
    context?: CellParagraphCommandContext,
  ): CommandExecutionResult => {
    const doc = context?.doc ?? getDoc();
    const selection = context?.selection ?? state.selection;
    const mutate = context?.mutate ?? callEditorMutation;
    const mode = descriptor.list?.mode;
    const listRoute = descriptor.docRoute ?? '';
    const targetStory = context ? selectionCellParagraphScope(selection)?.story : selectionStoryLocator(selection);
    const story = readRecord(targetStory) ?? selectionStory(selection);

    const { host, lifetime, isCurrent: ownerIsCurrent } = captureCommandOwner();
    const selectionAddressKey = () => {
      const target: unknown = state.selection?.selectionTarget ?? state.selection?.target;
      if (!isPlainObject(target)) return selectionKey(state.selection);
      const { captureState: _captureState, ...address } = target;
      return selectionKey({ selectionTarget: address });
    };
    const currentSelectionToken = () => selectionKey(state.selection);
    const selectionAddress = selectionAddressKey();
    const selectionGeneration = selectionRequestGeneration();
    const ownerAndSelectionAreCurrent = () =>
      ownerIsCurrent() &&
      selectionRequestGeneration() === selectionGeneration &&
      (context
        ? context.isCurrent()
        : shallowEqual(selectionBlockIds(state.selection), blockIds) &&
          storyLocatorSignature(selectionStory(state.selection)) === storyLocatorSignature(story));
    pendingCommandSettlement = (async (): Promise<CommandExecutionResult> => {
      const scopedTarget =
        !context && selectionGeneration !== undefined && blockIds.length === 1 && story.storyType === 'body'
          ? blockIds[0]
          : undefined;
      let sawScopedMutation = false;
      let relevantMutation = false;
      const observeMutation = (remoteTextBlockId?: string) => {
        if (remoteTextBlockId && remoteTextBlockId !== scopedTarget) sawScopedMutation = true;
        else relevantMutation = true;
      };
      if (scopedTarget) indentMutationObservers.add(observeMutation);
      const readAttempt = () => {
        sawScopedMutation = false;
        relevantMutation = false;
        const sourceToken = contentToken();
        const selectionToken = currentSelectionToken();
        const listStates = Promise.all(blockIds.map((blockId) => resolveListStateForBlock(doc, blockId, story)));
        return { sourceToken, selectionToken, listStates };
      };
      const stopObserving = () => {
        indentMutationObservers.delete(observeMutation);
      };
      const settleMutation = (route: string, operation: AnyFn, input: LooseRecord) =>
        settleOperationResult(mutate(route, operation, input)).settled;
      try {
        const firstAttempt = readAttempt();
        const states = await firstAttempt.listStates;
        if (
          !context &&
          listRoute &&
          story.storyType === 'body' &&
          states.every(({ isListItem }) => isListItem === true) &&
          ownerAndSelectionAreCurrent() &&
          contentToken() === firstAttempt.sourceToken &&
          selectionAddressKey() === selectionAddress &&
          currentSelectionToken() === firstAttempt.selectionToken
        ) {
          const preserveFirstItemLevel = blockIds.length === 1;
          const rangeRoute = mode === 'indent' ? 'lists.indentRange' : 'lists.outdentRange';
          const rangeOp = resolveDocOperation(doc, rangeRoute);
          if (rangeOp && (preserveFirstItemLevel || readDocumentMode() !== 'suggesting')) {
            stopObserving();
            try {
              return await settleMutation(rangeRoute, rangeOp, {
                paraIds: blockIds,
                story,
                ...(preserveFirstItemLevel ? { preserveFirstItemLevel: true } : {}),
              });
            } catch {
              return false;
            }
          }
        }
        const reader = await loadParagraphCommandReads();
        return await reader.executeHybridIndent({
          doc,
          mode,
          listRoute,
          listOp,
          targetStory,
          story,
          blockIds,
          cell: context != null,
          settleMutation,
          groupMutations: async (write) => {
            const runForeground = hostMethod(host, 'runForegroundInteraction');
            if (!runForeground) return write();
            let result: CommandExecutionResult = false;
            await runForeground(async () => {
              result = await write();
            }, lifetime);
            return result;
          },
          firstAttempt,
          readAttempt,
          contentToken,
          currentSelectionToken,
          selectionAddress,
          selectionAddressKey,
          selectionGeneration,
          ownerAndSelectionAreCurrent,
          onlyUnrelatedTextChanged: () => sawScopedMutation && !relevantMutation,
          stopObserving,
          hasInactiveTextSelection,
          readDocumentMode,
        });
      } finally {
        stopObserving();
      }
    })();

    return true;
  };

  const executeListCommand = (
    descriptor: CommandDescriptor,
    op: AnyFn,
    selection: SelectionSlice,
    firstParty: boolean,
  ): CommandExecutionResult => {
    const spec = descriptor.list!;
    const doc = getDoc();
    const blockIds = selectionBlockIds(selection);
    if (
      blockIds.length === 0 &&
      (spec.mode === 'indent' || spec.mode === 'outdent') &&
      selectionCellParagraphScope(selection)
    ) {
      return executeCellParagraphCommand(descriptor, op, undefined, selection, firstParty);
    }
    if (blockIds.length === 0) return false;
    const story = selectionStory(state.selection);
    const isBodyStory = story.storyType === 'body';
    if (spec.mode === 'indent' || spec.mode === 'outdent') {
      return executeHybridIndentCommand(descriptor, op, blockIds);
    }
    const seed = spec.seed!;
    const executeResolved = (
      states: readonly ResolvedBlockListState[],
    ): { immediate: CommandExecutionResult; settled: Promise<CommandExecutionResult> | null } => {
      if (states.some((listState) => listState.isListItem === null)) return { immediate: false, settled: null };
      const shouldRemove = states.every((listState) => listState.seed === seed);
      if (!shouldRemove && !isBodyStory) return { immediate: false, settled: null };

      const route = shouldRemove ? (isBodyStory ? 'lists.remove' : 'lists.removeInStory') : descriptor.docRoute!;
      const operation = shouldRemove ? resolveDocOperation(doc, route) : op;
      if (!operation) return { immediate: false, settled: null };

      const immediateResults: CommandExecutionResult[] = [];
      const settledResults: Array<Promise<CommandExecutionResult>> = [];
      blockIds.forEach((blockId, index) => {
        if (!shouldRemove && states[index]?.seed === seed) return;
        const input = shouldRemove
          ? { target: listsBlockTarget(blockId), ...(!isBodyStory ? { story } : {}) }
          : { target: listsBlockTarget(blockId), seed };
        try {
          const result = settleOperationResult(callEditorMutation(route, operation, input));
          immediateResults.push(result.immediate);
          settledResults.push(result.settled);
        } catch {
          immediateResults.push(false);
          settledResults.push(Promise.resolve(false));
        }
      });
      return {
        immediate: combineCommandResults(immediateResults),
        settled: settledResults.length
          ? Promise.all(settledResults).then((results) => combineCommandResults(results))
          : null,
      };
    };

    const stateReads = blockIds.map((blockId) => resolveListStateForBlock(doc, blockId, story));
    if (stateReads.every((listState) => 'isListItem' in listState)) {
      const result = executeResolved(stateReads);
      pendingCommandSettlement = result.settled;
      return result.immediate;
    }
    pendingCommandSettlement = Promise.all(stateReads).then(async (states) => {
      const result = executeResolved(states);
      return result.settled ? await result.settled : result.immediate;
    });
    return true;
  };

  function readLinkPayloadRecord(payload: unknown): LooseRecord {
    return readRecord(payload) ?? {};
  }

  function readLinkPayloadHref(payload: unknown): unknown {
    if (typeof payload === 'string') return payload;
    const record = readLinkPayloadRecord(payload);
    if (Object.prototype.hasOwnProperty.call(record, 'href')) return record.href;
    if (Object.prototype.hasOwnProperty.call(record, 'value')) return record.value;
    return undefined;
  }

  function readLinkPayloadText(payload: unknown, href: string): string {
    const record = readLinkPayloadRecord(payload);
    const text = record.text;
    return typeof text === 'string' && text.trim() !== '' ? text : href;
  }

  function readLinkPayloadTarget(payload: unknown): unknown | null {
    const record = readLinkPayloadRecord(payload);
    const capture = record.capture && typeof record.capture === 'object' ? (record.capture as LooseRecord) : null;
    return (
      record.target ??
      capture?.target ??
      capture?.selectionTarget ??
      record.selectionTarget ??
      record.textTarget ??
      null
    );
  }

  const executeLinkCommand = (payload: unknown): unknown => {
    const doc = getDoc();
    const linksApi = doc?.hyperlinks as LooseRecord | undefined;
    if (!linksApi) return false;
    const hyperlinkHandles = hostMethod(getHost(), 'getHandles')?.();
    const hyperlinkEditing = isPlainObject(hyperlinkHandles) ? hyperlinkHandles.editing : undefined;
    const trustedHyperlinks = isPlainObject(hyperlinkEditing) ? hyperlinkEditing.hyperlinks : undefined;
    const trustedLinksApi = firstPartyCommandDoc
      ? isPlainObject(trustedHyperlinks)
        ? trustedHyperlinks
        : undefined
      : linksApi;
    const record = readLinkPayloadRecord(payload);
    const href = readLinkPayloadHref(payload);
    const payloadTarget = readLinkPayloadTarget(payload);
    const text = typeof record.text === 'string' ? record.text : undefined;
    const currentText = typeof record.currentText === 'string' ? record.currentText : undefined;
    const requestedHyperlinkTarget = isPlainObject(record.hyperlinkTarget)
      ? (record.hyperlinkTarget as LooseRecord)
      : null;
    const requestedTextTarget = isPlainObject(record.textTarget) ? (record.textTarget as LooseRecord) : null;
    const hasRequestedHyperlinkTarget =
      typeof requestedHyperlinkTarget?.storyId === 'string' &&
      typeof requestedHyperlinkTarget?.hyperlinkNodeId === 'string';
    const textTargets = textAddressesFromTarget(payloadTarget);
    const caretTarget = collapsedTextAddressFromTarget(payloadTarget);
    if (payloadTarget !== null && !textTargets.length && !caretTarget && !hasRequestedHyperlinkTarget) return false;
    const addresses = textTargets.length ? textTargets : caretTarget ? [caretTarget] : [];
    const linkSelection: SelectionSlice =
      payloadTarget !== null
        ? {
            ...EMPTY_SELECTION,
            empty: textTargets.length === 0,
            target: {
              kind: 'text',
              segments: addresses.map((address) => ({ blockId: address.blockId, range: address.range })),
              ...(addresses[0]?.story ? { story: addresses[0].story } : {}),
            } as SelectionSlice['target'],
          }
        : state.selection;
    const executeMutation = (existing: LooseRecord | null): unknown => {
      if (hasRequestedHyperlinkTarget && href === null) {
        const remove = linksApi.remove as AnyFn | undefined;
        if (typeof remove !== 'function') return false;
        try {
          return callEditorMutation('hyperlinks.remove', remove, {
            storyId: requestedHyperlinkTarget.storyId,
            hyperlinkNodeId: requestedHyperlinkTarget.hyperlinkNodeId,
            keepText: true,
          });
        } catch {
          return false;
        }
      }
      if (existing && href === null) {
        const remove = trustedLinksApi?.remove as AnyFn | undefined;
        if (typeof remove !== 'function') return false;
        try {
          return callEditorMutation('hyperlinks.remove', remove, { target: existing.address, mode: 'unwrap' });
        } catch {
          return false;
        }
      }
      if ((existing || requestedHyperlinkTarget) && typeof href === 'string' && href.trim() !== '') {
        const patch = trustedLinksApi?.patch as AnyFn | undefined;
        const updateTarget = linksApi.updateTarget as AnyFn | undefined;
        const canPatchExisting = !hasRequestedHyperlinkTarget && existing && typeof patch === 'function';
        const canUpdateRequested = hasRequestedHyperlinkTarget && typeof updateTarget === 'function';
        if (!canPatchExisting && !canUpdateRequested) return false;
        const shouldReplaceText =
          typeof text === 'string' &&
          text !== (hasRequestedHyperlinkTarget ? currentText : (existing?.text ?? currentText));
        const replace = (doc?.text as LooseRecord | undefined)?.replace as AnyFn | undefined;
        const target = shouldReplaceText
          ? hasRequestedHyperlinkTarget
            ? requestedTextTarget
            : hyperlinkAddressToSelectionTarget(existing?.address as LooseRecord | undefined)
          : null;
        const canReplaceText = shouldReplaceText && Boolean(target) && typeof replace === 'function';
        if (shouldReplaceText && !canReplaceText) return false;
        const results: CommandExecutionResult[] = [];
        const settledResults: Array<Promise<CommandExecutionResult>> = [];
        let hyperlinkResult: CommandExecutionResult | null = null;
        let committedHyperlinkResult: Promise<CommandExecutionResult> | null = null;
        let settledHyperlinkResult: Promise<CommandExecutionResult> | null = null;
        let hyperlinkWasDeferred = false;
        try {
          if (hasRequestedHyperlinkTarget) {
            if (typeof updateTarget !== 'function') return false;
            const operationResult = callEditorMutation('hyperlinks.updateTarget', updateTarget, {
              storyId: requestedHyperlinkTarget.storyId,
              hyperlinkNodeId: requestedHyperlinkTarget.hyperlinkNodeId,
              newTarget: hyperlinkTargetFromHref(href),
            });
            hyperlinkWasDeferred = isPromiseLike(operationResult);
            const result = settleOperationResult(operationResult);
            if (!commandResultSucceeded(result.immediate)) return false;
            results.push(result.immediate);
            settledResults.push(result.settled);
            hyperlinkResult = result.immediate;
            committedHyperlinkResult = result.committed;
            settledHyperlinkResult = result.settled;
          } else if (existing) {
            if (typeof patch !== 'function') return false;
            const operationResult = callEditorMutation('hyperlinks.patch', patch, {
              target: existing.address,
              patch: { href },
            });
            hyperlinkWasDeferred = isPromiseLike(operationResult);
            const result = settleOperationResult(operationResult);
            if (!commandResultSucceeded(result.immediate)) return false;
            results.push(result.immediate);
            settledResults.push(result.settled);
            hyperlinkResult = result.immediate;
            committedHyperlinkResult = result.committed;
            settledHyperlinkResult = result.settled;
          }
        } catch {
          return false;
        }
        if (canReplaceText) {
          const combineSettledLinkEdit = (
            finalHyperlinkResult: CommandExecutionResult,
            finalTextResult: CommandExecutionResult,
          ): CommandExecutionResult => {
            if (!commandResultSucceeded(finalTextResult)) {
              return commandResultSucceeded(finalHyperlinkResult)
                ? partialLinkEditFailure(finalHyperlinkResult, finalTextResult)
                : finalTextResult;
            }
            return combineCommandResults([finalHyperlinkResult, finalTextResult]);
          };
          const replaceTextAfterHyperlinkCommit = (
            finalHyperlinkResult: CommandExecutionResult,
          ): Promise<CommandExecutionResult> | CommandExecutionResult => {
            if (!commandResultSucceeded(finalHyperlinkResult)) return finalHyperlinkResult;
            try {
              const result = settleOperationResult(callEditorMutation('text.replace', replace, { target, text }));
              if (!commandResultSucceeded(result.immediate)) {
                return partialLinkEditFailure(finalHyperlinkResult, result.immediate);
              }
              return Promise.all([
                settledHyperlinkResult ?? Promise.resolve(finalHyperlinkResult),
                result.settled,
              ]).then(([settledHyperlink, finalTextResult]) =>
                combineSettledLinkEdit(settledHyperlink, finalTextResult),
              );
            } catch {
              return partialLinkEditFailure(finalHyperlinkResult, false);
            }
          };
          if (hyperlinkWasDeferred) {
            pendingCommandSettlement = (committedHyperlinkResult ?? Promise.resolve(hyperlinkResult ?? false)).then(
              replaceTextAfterHyperlinkCommit,
            );
            return combineCommandResults(results);
          }
          try {
            const result = settleOperationResult(callEditorMutation('text.replace', replace, { target, text }));
            if (!commandResultSucceeded(result.immediate)) {
              return hyperlinkResult ? partialLinkEditFailure(hyperlinkResult, result.immediate) : result.immediate;
            }
            results.push(result.immediate);
            settledResults.push(result.settled);
            pendingCommandSettlement = Promise.all([
              settledHyperlinkResult ?? Promise.resolve(hyperlinkResult ?? false),
              result.settled,
            ]).then(([finalHyperlinkResult, finalTextResult]) => {
              return combineSettledLinkEdit(finalHyperlinkResult, finalTextResult);
            });
          } catch {
            return hyperlinkResult ? partialLinkEditFailure(hyperlinkResult, false) : false;
          }
        }
        if (!canReplaceText && settledResults.length > 0) {
          pendingCommandSettlement = Promise.all(settledResults).then((settled) => combineCommandResults(settled));
        }
        return combineCommandResults(results);
      }
      if (typeof href === 'string' && href.trim() !== '') {
        const normalizedHref = href.trim();
        const wrap = trustedLinksApi?.wrap as AnyFn | undefined;
        const wrapTargets = payloadTarget !== null ? textTargets : selectionTextAddresses(state.selection);
        if (wrapTargets.length > 0) {
          if (typeof wrap !== 'function') return false;
          try {
            return applyPerTextAddress('hyperlinks.wrap', wrap, wrapTargets, (target) => ({
              target,
              link: { destination: { href: normalizedHref } },
            }));
          } catch {
            return false;
          }
        }
        if (requestedTextTarget && !collapsedTextAddressFromTarget(requestedTextTarget)) return false;
        const insert = trustedLinksApi?.insert as AnyFn | undefined;
        const text = readLinkPayloadText(payload, normalizedHref);
        if (typeof insert !== 'function' || text.trim() === '') return false;
        const target = payloadTarget !== null ? caretTarget : collapsedTextAddressFromSelection(state.selection);
        if (!target) return false;
        try {
          return callEditorMutation('hyperlinks.insert', insert, {
            target,
            text,
            link: { destination: { href: normalizedHref } },
          });
        } catch {
          return false;
        }
      }
      return false;
    };
    const executeResolved = (
      existing: LooseRecord | null,
    ): {
      immediate: unknown;
      settled: Promise<CommandExecutionResult> | null;
    } => {
      const previousSettlement = pendingCommandSettlement;
      pendingCommandSettlement = null;
      try {
        const immediate = executeMutation(existing);
        return { immediate, settled: pendingCommandSettlement };
      } finally {
        pendingCommandSettlement = previousSettlement;
      }
    };
    const finish = (existing: LooseRecord | null) => {
      const result = executeResolved(existing);
      pendingCommandSettlement = result.settled;
      return result.immediate;
    };
    if (requestedHyperlinkTarget) return finish(null);
    if (payloadTarget === null) return finish(resolveCurrentHyperlink(doc, linkSelection));
    const blockIds = selectionBlockIds(linkSelection);
    const listLinks = hostMethod(linksApi, 'list');
    if (!canProbeEverySelectedBlock(blockIds) || !listLinks) return false;
    const commandEditor = getEditor(),
      commandDocSource = commandEditor?.doc;
    const commandMode = readDocumentMode(),
      commandContent = contentToken();
    const story = selectionStoryLocator(linkSelection);
    try {
      const reads = blockIds.map((blockId) => listLinks({ within: paragraphTarget(blockId, story) }));
      const validReports = (reports: unknown[]) =>
        reports.every((report) => isPlainObject(report) && Array.isArray(report.items));
      const existingFrom = (reports: unknown[]): LooseRecord | null => {
        for (const report of reports) {
          const items = isPlainObject(report) && Array.isArray(report.items) ? (report.items as LooseRecord[]) : [];
          const hit = items.find((item) => hyperlinkOverlapsSelection(item, linkSelection));
          if (hit) return hit;
        }
        return null;
      };
      if (!reads.some(isPromiseLike)) return validReports(reads) ? finish(existingFrom(reads)) : false;
      return Promise.all(reads).then(
        async (reports) => {
          if (
            disposed ||
            getEditor() !== commandEditor ||
            commandEditor?.doc !== commandDocSource ||
            readDocumentMode() !== commandMode ||
            contentToken() !== commandContent ||
            !validReports(reports)
          )
            return false;
          const result = executeResolved(existingFrom(reports));
          return result.settled ? await result.settled : result.immediate;
        },
        () => false,
      );
    } catch {
      return false;
    }
  };

  const executeCreateCommand = (descriptor: CommandDescriptor, op: AnyFn, payload: unknown): unknown => {
    const kind = descriptor.create!.kind;
    const record = readRecord(payload) ?? {};
    if (kind === 'table') {
      const rows = Number(record.rows ?? (record as LooseRecord).rowCount);
      const columns = Number(record.columns ?? record.cols ?? (record as LooseRecord).colCount);
      if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(columns) || columns < 1) return false;
      const caret = collapsedTextAddressFromSelection(state.selection);
      const at =
        caret && typeof caret.blockId === 'string'
          ? {
              kind: 'inParagraph',
              target: paragraphTarget(caret.blockId),
              offset: (caret.range as LooseRecord | undefined)?.start ?? 0,
            }
          : createLocationAt(state.selection, 'nodeId');
      try {
        return callEditorMutation(descriptor.docRoute!, op, { rows, columns, at });
      } catch {
        return false;
      }
    }
    if (kind === 'image') {
      const src = record.src ?? record.value;
      const blob = typeof Blob !== 'undefined' && src instanceof Blob ? src : null;
      if (blob ? blob.size === 0 || !isSupportedImageFile(blob) : typeof src !== 'string' || src.trim() === '')
        return false;
      const caret = collapsedTextAddressFromSelection(state.selection);
      const story = selectionStory(state.selection);
      const nonBodyStory = story.storyType === 'body' ? null : story;
      let at: LooseRecord;
      if (caret && typeof caret.blockId === 'string') {
        at = {
          kind: 'inParagraph',
          target: paragraphTarget(caret.blockId, nonBodyStory),
          offset: (caret.range as LooseRecord | undefined)?.start ?? 0,
        };
      } else {
        at = createLocationAt(state.selection, 'target');
        if (nonBodyStory && at.kind === 'after') {
          at = { ...at, target: { ...(isPlainObject(at.target) ? at.target : {}), story: nonBodyStory } };
        }
      }
      const input: LooseRecord = { src, at };
      if (nonBodyStory) {
        input.in =
          at.kind === 'inParagraph' ? (resolveActiveHeaderFooterSlot(nonBodyStory) ?? nonBodyStory) : nonBodyStory;
      }
      if (typeof record.alt === 'string') input.alt = record.alt;
      if (typeof record.title === 'string') input.title = record.title;
      if (record.size && typeof record.size === 'object') input.size = record.size;
      const imageHost = getHost();
      const imageHandles = typeof imageHost?.getHandles === 'function' ? imageHost.getHandles() : null;
      const trustedImageCommands = firstPartyCommandDoc
        ? ((imageHandles?.editing as LooseRecord | undefined)?.images as LooseRecord | undefined)
        : null;
      const create = firstPartyCommandDoc ? trustedImageCommands?.create : op;
      if (typeof create !== 'function') return false;
      if (blob) {
        const editor = getEditor(),
          sourceDoc = editor?.doc,
          token = contentToken();
        const mode = readDocumentMode(),
          key = selectionKey(state.selection);
        const info = resolveDocOperation(getDoc(), 'info');
        const readSelection = resolveDocOperation(getDoc(), 'selection.current');
        const current = () =>
          !disposed &&
          getEditor() === editor &&
          editor?.doc === sourceDoc &&
          contentToken() === token &&
          readDocumentMode() === mode &&
          !documentIsReadOnly() &&
          selectionKey(state.selection) === key;
        return (async () => {
          if (!info || !readSelection) return false;
          const before: unknown = await info();
          if (!isPlainObject(before) || typeof before.revision !== 'string' || !current()) return false;
          const beforeSelection = normalizeSelectionInfo(
            await readSelection({
              includeText: true,
              ...(editor?.editorVersion === 2 ? { offsetSpace: 'selection' } : {}),
            }),
          );
          if (!beforeSelection || selectionKey(beforeSelection) !== key || !current()) return false;
          const dataUri = await fileToDataUri(blob);
          const after: unknown = await info();
          const afterSelection = normalizeSelectionInfo(
            await readSelection({
              includeText: true,
              ...(editor?.editorVersion === 2 ? { offsetSpace: 'selection' } : {}),
            }),
          );
          if (
            !current() ||
            !afterSelection ||
            selectionKey(afterSelection) !== key ||
            !isPlainObject(after) ||
            after.revision !== before.revision
          )
            return false;
          const options = editorMutationOptionsForRoute('create.image');
          if (options?.success === false) return false;
          return create({ ...input, src: dataUri }, { ...options, expectedRevision: before.revision });
        })().catch(() => false);
      }
      try {
        return callEditorMutation(descriptor.docRoute!, create as AnyFn, input);
      } catch {
        return false;
      }
    }
    const input: LooseRecord = { at: createLocationAt(state.selection, 'target') };
    if (typeof record.instruction === 'string') input.instruction = record.instruction;
    if (record.config && typeof record.config === 'object') input.config = record.config;
    try {
      return callEditorMutation(descriptor.docRoute!, op, input);
    } catch {
      return false;
    }
  };

  const hostEditingCommands = (
    group: 'fields' | 'pageNumbers' | 'tables',
    codeMethod: 'getCodeFieldEditingCommands' | 'getCodePageNumberEditingCommands' | 'getCodeTableEditingCommands',
  ): LooseRecord | null => {
    if (firstPartyCommandDoc === null) return null;
    const host = getHost();
    if (!host) return null;
    let commands: unknown;
    if (firstPartyCommandDoc !== undefined) {
      const handles = hostMethod(host, 'getHandles')?.();
      const editing = isPlainObject(handles) ? handles.editing : undefined;
      commands = isPlainObject(editing) ? editing[group] : undefined;
    } else {
      commands = hostMethod(host, codeMethod)?.();
    }
    return isPlainObject(commands) ? commands : null;
  };

  const executeFieldCommand = (descriptor: CommandDescriptor): unknown => {
    if (state.selection.status === 'ready' && !isHeaderFooterCaret(state.selection)) return false;
    const options = editorMutationOptionsForRoute(descriptor.docRoute!);
    if (options && options.success === false) return options;
    const input = { instruction: descriptor.field!.instruction };
    try {
      const fieldCommands = hostEditingCommands('fields', 'getCodeFieldEditingCommands');
      if (typeof fieldCommands?.insertAtSelection !== 'function') return false;
      return options ? fieldCommands.insertAtSelection(input, options) : fieldCommands.insertAtSelection(input);
    } catch {
      return false;
    }
  };

  const executePageNumbersCommand = (descriptor: CommandDescriptor, input: unknown): unknown => {
    if (!input) return false;
    const options = editorMutationOptionsForRoute(descriptor.docRoute!);
    if (options && options.success === false) return options;
    const method = descriptor.pageNumbers!;
    try {
      const commands = hostEditingCommands('pageNumbers', 'getCodePageNumberEditingCommands');
      if (typeof commands?.[method] !== 'function') return false;
      const run = commands[method] as (input: unknown, options?: unknown) => unknown;
      return options ? run(input, options) : run(input);
    } catch {
      return false;
    }
  };

  const readPageNumbers = async (): Promise<unknown> => {
    try {
      const commands = hostEditingCommands('pageNumbers', 'getCodePageNumberEditingCommands');
      if (typeof commands?.get !== 'function') return null;
      return (await (commands.get as () => unknown)()) ?? null;
    } catch {
      return null;
    }
  };

  const executeTableCommand = (
    action: Parameters<typeof buildTableCommandInput>[0],
    route: UiDocRoute,
    op: AnyFn,
  ): unknown => {
    const context = resolveTableContext();
    if (!context) return false;
    const input = buildTableCommandInput(action, context);
    if (!input) return false;
    try {
      if (route === 'tables.insertRow' || route === 'tables.insertColumn') {
        const commands = hostEditingCommands('tables', 'getCodeTableEditingCommands');
        const isRow = route === 'tables.insertRow';
        const insert = isRow ? commands?.insertRow : commands?.insertColumn;
        if (typeof insert !== 'function') return false;
        const options = editorMutationOptionsForRoute(route);
        if (options?.success === false) return options;
        const args = isRow ? [input] : [input, context.rowIndex];
        if (options) args.push(options);
        return Reflect.apply(insert, commands, args);
      }
      if (action === 'split-cell' && context.splitCellRows === 2) {
        const token = selectionReadToken();
        return Promise.resolve(resolveDocOperation(getDoc(), 'info')?.())
          .then((snapshot: unknown) => {
            const revision = readRecord(snapshot)?.revision;
            if (typeof revision !== 'string' || disposed || documentIsReadOnly() || token !== selectionReadToken())
              return false;
            return callEditorMutation(route, op, input, revision);
          })
          .catch(() => false);
      }
      return callEditorMutation(route, op, input);
    } catch {
      return false;
    }
  };

  const descriptorNeedsFreshSelection = (descriptor: CommandDescriptor | null): boolean => {
    if (!descriptor || descriptor.disposition !== 'routed') return false;
    return Boolean(
      descriptor.inline || descriptor.blockParagraph || descriptor.list || descriptor.link || descriptor.create,
    );
  };

  const linkPayloadHasExplicitTarget = (payload: unknown): boolean => {
    const record = readLinkPayloadRecord(payload);
    return Boolean(
      readLinkPayloadTarget(payload) || isPlainObject(record.hyperlinkTarget) || isPlainObject(record.textTarget),
    );
  };

  const currentWholeTableParagraphOwner = () => {
    const owner = wholeTableParagraphSeed,
      host = getHost();
    if (
      !owner ||
      disposed ||
      owner.lifetime.aborted ||
      owner.host !== host ||
      owner.editor !== getEditor() ||
      owner.editor.doc !== owner.doc ||
      owner.sourceToken !== contentToken() ||
      owner.mode !== readDocumentMode() ||
      safeCall<unknown>(() => hostMethod(host, 'getMountedHandle')?.(), null) !== owner.mount
    )
      return null;
    const tableId = owner.info.tableSelection?.tableId;
    const activeTable = safeCall<unknown>(() => {
      const handles = hostMethod(host, 'getHandles')?.();
      return hostMethod(isPlainObject(handles) ? handles.selection : undefined, 'getWholeTableNodeId')?.();
    }, null);
    if (
      !tableId ||
      activeTable !== tableId ||
      state.selection.tableSelection?.type !== 'table' ||
      state.selection.tableSelection.tableId !== tableId ||
      selectionSignature(state.selection) !== selectionSignature(selectionSliceFromInfo(owner.info, 'ready'))
    )
      return null;
    const applied = appliedSelectionPresentation(state.selection);
    const info = normalizeSelectionInfo(applied?.selection);
    return info && JSON.stringify(info.tableSelection) === JSON.stringify(owner.info.tableSelection)
      ? { owner, info }
      : null;
  };

  const currentWholeTableParagraphSelection = (): boolean => {
    const current = currentWholeTableParagraphOwner();
    if (!current) return false;
    return current.owner.info.selectionTarget
      ? selectionInfoMatchesHost(current.info)
      : current.owner.nativeSelection !== null && readHostSelectionSnapshot() === current.owner.nativeSelection;
  };

  const commandSelectionIsReady = (id: string, descriptor: CommandDescriptor | null, payload: unknown): boolean => {
    if (descriptorNeedsFreshSelection(descriptor) && selectionRequestGate() !== 'open') return false;
    const foreground = foregroundMutationState();
    if (foreground && (foreground.active > 0 || foreground.pending > 0)) return false;
    if (descriptor?.blockParagraph && currentWholeTableParagraphSelection()) return true;
    if (
      descriptor?.blockParagraph &&
      state.selection.tableSelection?.type === 'table' &&
      !state.selection.selectionTarget
    )
      return false;
    if (state.selection.status !== 'ready') return false;
    const trackCommand = trackDecisionCommand(id);
    if (trackCommand?.scope === 'id') return true;
    if (!descriptor || descriptor.disposition !== 'routed') return true;
    if (descriptor.inline?.kind === 'clear') {
      return selectionBlockIds(state.selection).length > 0 || resolveInlineCommandTarget(state.selection) != null;
    }
    if (descriptor.inline) {
      return resolveInlineCommandTarget(state.selection) != null || canStorePendingInlineFormat(state.selection);
    }
    if (descriptor.blockParagraph || descriptor.list) {
      return (
        selectionBlockIds(state.selection).length > 0 ||
        (!!selectionCellParagraphScope(state.selection) &&
          (!!descriptor.blockParagraph || descriptor.list?.mode === 'indent' || descriptor.list?.mode === 'outdent'))
      );
    }
    if (descriptor.link) {
      return (
        linkPayloadHasExplicitTarget(payload) ||
        selectionTextAddresses(state.selection).length > 0 ||
        collapsedTextAddressFromSelection(state.selection) != null ||
        commandActiveState(descriptor, getDoc(), state.selection)
      );
    }
    return true;
  };

  const commandNeedsFreshSelection = (id: string, payload: unknown): boolean => {
    const trackCommand = trackDecisionCommand(id);
    const descriptor = getCommandDescriptor(id);
    if ((id === 'apply-format' && !customCommands.has(id)) || descriptor?.fontStep) return true;
    if (
      descriptor?.create?.kind === 'image' &&
      isPlainObject(payload) &&
      typeof Blob !== 'undefined' &&
      (payload.src ?? payload.value) instanceof Blob
    )
      return true;
    if (trackCommand?.scope === 'id' && explicitTrackDecisionTarget(payload)) return false;
    if (descriptor?.link && linkPayloadHasExplicitTarget(payload)) return false;
    if (trackCommand?.scope !== 'id' && !descriptorNeedsFreshSelection(descriptor)) return false;
    return !commandSelectionIsReady(id, descriptor, payload);
  };

  const executeCommandInternal = (
    id: string,
    payload: unknown,
    context: ViewportContext | undefined,
    preparedSelection: SelectionSlice | undefined,
    firstParty: boolean,
  ): CommandExecutionResult => {
    pendingCommandSettlement = null;
    lastCommandSettlement = Promise.resolve(false);
    if (disposed) return false;
    const custom = customCommands.get(id);
    if (custom) {
      try {
        const result = custom.execute(buildCustomCommandContext(payload, context));
        return settleCommandExecution(result);
      } catch {
        return false;
      }
    }
    const listKind = listToggleKind(id);
    if (listKind) {
      if (documentIsReadOnly()) return false;
      const editCommands = getEditCommands();
      const apply = (editCommands?.lists as LooseRecord | undefined)?.apply;
      if (typeof apply === 'function') return executeListToggleCommand(listKind, payload, preparedSelection);
    }
    const trackCommand = trackDecisionCommand(id);
    if (trackCommand) return executeTrackDecisionCommand(trackCommand, payload);
    if (id === 'copy-format') return documentIsReadOnly() ? false : settleCommandExecution(executeCopyFormat());
    if (id === 'apply-format') return documentIsReadOnly() ? false : settleCommandExecution(startPainterApplication());
    const descriptor = getCommandDescriptor(id);
    if (!descriptor || descriptor.disposition !== 'routed') return false;
    if (inlineFormattingRefused(descriptor, preparedSelection ?? state.selection)) return false;
    const normalized = descriptor.normalizePayload ? descriptor.normalizePayload(payload) : payload;
    if (descriptor.instanceRoute) {
      if (!getEditor()) return false;
      if (!instanceCommandPayloadIsValid(descriptor, normalized)) return false;
      const method = (superdoc as LooseRecord)?.[descriptor.instanceRoute];
      if (typeof method !== 'function') return false;
      try {
        const arg = descriptor.fixedArg !== undefined ? descriptor.fixedArg : normalized;
        const result = method.call(superdoc, arg);
        return settleCommandExecution(result);
      } catch {
        return false;
      }
    }
    if (descriptor.inline?.kind === 'clear') {
      if (descriptor.mutates && documentIsReadOnly()) return false;
      return settleCommandExecution(executeClearFormattingCommand());
    }
    const route = descriptor.docRoute;
    if (!route) return false;
    if (descriptor.mutates && documentIsReadOnly()) return false;
    const doc = getDoc();
    const op = resolveDocOperation(doc, route);
    if (!op) return false;
    if (descriptor.fontStep) {
      return settleCommandExecution(executeFontStep(descriptor, op, preparedSelection ?? state.selection));
    }
    if (descriptor.inline) {
      const selection = preparedSelection ?? state.selection;
      const { lockModesById } = computeSelectionContentControlLockModes(
        doc?.contentControls as LooseRecord | undefined,
        selection,
        true,
      );
      if (contentControlLockReason(lockModesById)) return false;
      const target = resolveInlineCommandTarget(selection);
      if (!target) {
        if (!canStorePendingInlineFormat(selection)) return settleCommandExecution(false);
        return settleCommandExecution(storePendingInlineFormat(descriptor, normalized, selection));
      }
      const active = commandActiveState(descriptor, doc, selection);
      const input = buildInlineFormatInput(descriptor.inline, target, normalized, active);
      if (!input) return false;
      const commandSelection = selection;
      const tableCellSelection = tableCellSelectionForTarget(target);
      let releaseScheduledMutation: (() => void) | null = null;
      try {
        const commandEditor = getEditor();
        const commandDocSource = commandEditor?.doc;
        const commandMode = readDocumentMode();
        const mutate = () => {
          if (
            getEditor() !== commandEditor ||
            commandEditor?.doc !== commandDocSource ||
            readDocumentMode() !== commandMode
          )
            return false;
          return callInlineFormatMutation(route, op, input, commandSelection, tableCellSelection);
        };
        const selectionSignature = selectionInlineValueSignature(selection) ?? selectionKey(selection);
        const scheduledMutation =
          descriptor.inline.kind === 'toggle'
            ? scheduleInlineToggleMutation(`${descriptor.id}:${selectionSignature}`, mutate)
            : null;
        releaseScheduledMutation = scheduledMutation?.release ?? null;
        const mutationResult = scheduledMutation ? scheduledMutation.result : mutate();
        const optimisticGeneration = captureOptimisticInlineToggle(descriptor, selection, input, mutationResult);
        const result = decorateInlineCommandResult(descriptor, selection, input, mutationResult);
        const immediate = settleCommandExecution(result, (settled) => {
          settleOptimisticInlineToggle(descriptor, optimisticGeneration, settled);
          releaseScheduledMutation?.();
          releaseScheduledMutation = null;
        });
        if (descriptor.inline.kind === 'toggle') {
          lastInlineToggleCommandSettlement = lastCommandSettlement;
        }
        return immediate;
      } catch {
        releaseScheduledMutation?.();
        return false;
      }
    }
    if ((descriptor.blockParagraph || descriptor.list) && hasInactiveTextSelection()) return false;
    if (descriptor.blockParagraph) {
      const result = executeBlockParagraph(
        descriptor,
        op,
        normalized,
        preparedSelection ?? state.selection,
        firstParty,
      );
      const optimisticAlignmentGeneration =
        descriptor.blockParagraph.kind === 'alignment' && commandResultSucceeded(result)
          ? armOptimisticParagraphAlignment(state.selection, normalized)
          : null;
      return settleCommandExecution(result, (settled) => {
        settleOptimisticParagraphAlignment(optimisticAlignmentGeneration, settled);
      });
    }
    if (descriptor.list) {
      const result = executeListCommand(descriptor, op, preparedSelection ?? state.selection, firstParty);
      return settleCommandExecution(result);
    }
    if (descriptor.link) {
      const result = executeLinkCommand(normalized);
      return settleCommandExecution(result);
    }
    if (descriptor.create) {
      const result = executeCreateCommand(descriptor, op, normalized);
      return settleCommandExecution(result);
    }
    if (descriptor.field) {
      if (pendingFieldInsertion) return false;
      const immediate = settleCommandExecution(executeFieldCommand(descriptor));
      const settlement = lastCommandSettlement;
      pendingFieldInsertion = settlement;
      void settlement.finally(() => {
        if (pendingFieldInsertion === settlement) pendingFieldInsertion = null;
      });
      return immediate;
    }
    if (descriptor.pageNumbers) {
      if (pendingPageNumbering) return false;
      const immediate = settleCommandExecution(executePageNumbersCommand(descriptor, normalized));
      const settlement = lastCommandSettlement;
      pendingPageNumbering = settlement;
      void settlement.finally(() => {
        if (pendingPageNumbering === settlement) pendingPageNumbering = null;
      });
      return immediate;
    }
    if (descriptor.table) {
      const result = executeTableCommand(descriptor.table, route, op);
      return settleCommandExecution(result);
    }
    try {
      return settleCommandExecution(descriptor.mutates ? callEditorMutation(route, op, normalized) : op(normalized));
    } catch {
      return false;
    }
  };

  const runCommand = (
    id: string,
    payload: unknown,
    context: ViewportContext | undefined,
    firstParty: boolean,
    preparedSelection?: SelectionSlice,
  ): CommandExecutionResult => {
    if (commandNeedsFreshSelection(id, payload) && selectionRequestGate() !== 'open') return false;
    const actionId = beginInteraction(superdoc, 'command:started', () => ({
      commandId: id,
      selection: preparedSelection ?? state.selection,
    }));
    let result: CommandExecutionResult;
    const previousCommandDoc = firstPartyCommandDoc;
    firstPartyCommandDoc = firstParty && !customCommands.has(id) ? createFirstPartyCommandDoc() : undefined;
    try {
      result = executeCommandInternal(id, payload, context, preparedSelection, firstParty);
    } catch (error) {
      recordInteraction(superdoc, 'command:settled', () => ({ actionId, commandId: id, outcome: 'threw' }));
      throw error;
    } finally {
      firstPartyCommandDoc = previousCommandDoc;
    }
    const settled = (value: CommandExecutionResult) =>
      recordInteraction(superdoc, 'command:settled', () => ({
        actionId,
        commandId: id,
        outcome: commandResultSucceeded(value) ? 'succeeded' : 'rejected',
        result: value,
      }));
    if (result === false) settled(result);
    else {
      try {
        void lastCommandSettlement.then(settled, () => settled(false));
      } catch {}
    }
    return result;
  };

  const executeCommand = (id: string, payload?: unknown, context?: ViewportContext): CommandExecutionResult =>
    runCommand(id, payload, context, false);

  const exitFormatPainter = (): void => {
    painterCaptureEpoch += 1;
    painterSingleApplication = null;
    painterCommandDoc = null;
    painter = {
      mode: 'idle',
      snapshot: null,
      sourceSelectionKey: null,
      lastClickAt: painter.lastClickAt,
      pointerSelecting: false,
      keyboardSelecting: false,
    };
    for (const cb of painterModeListeners) cb('idle');
    recompute();
  };

  const executeCopyFormat = async (): Promise<boolean> => {
    const commandDoc = firstPartyCommandDoc ?? null;
    const { isCurrent } = captureCommandOwner();
    const visibleActiveMarksAtClick = ['bold', 'italic', 'underline', 'strikethrough'].filter(
      (id) => state.toolbar.commands[id]?.active === true,
    );
    const inlineToggleSettlement = await lastInlineToggleCommandSettlement;
    await inlineToggleMutationIdle;
    if (!isCurrent()) return false;
    const visibleActiveMarks = commandResultSucceeded(inlineToggleSettlement) ? visibleActiveMarksAtClick : [];
    const DOUBLE_CLICK_MS = 500;
    const now = Date.now();
    if (painter.mode !== 'idle') {
      if (painter.mode === 'armed' && now - painter.lastClickAt < DOUBLE_CLICK_MS) {
        painter = { ...painter, mode: 'persistent', lastClickAt: now };
        for (const cb of painterModeListeners) cb('persistent');
        recompute();
        return true;
      }
      exitFormatPainter();
      return false;
    }
    const persistent = now - painter.lastClickAt < DOUBLE_CLICK_MS;
    const captureEpoch = ++painterCaptureEpoch;
    painter = { ...painter, lastClickAt: now };

    const captureSlice = await readSelectionInfoFresh();
    const sourceKey = `${selectionKey(captureSlice)}:${contentToken()}`;
    const captureProjected = sourceKey && sourceKey === frozenProjectedValuesKey ? frozenProjectedValues : undefined;
    const painterSnapshot = await captureFormatPainter(captureSlice, captureProjected, visibleActiveMarks);
    if (!isCurrent()) return false;
    if (captureEpoch !== painterCaptureEpoch) return true;

    painter = {
      ...painter,
      mode: persistent ? 'persistent' : 'armed',
      snapshot: painterSnapshot,
      sourceSelectionKey: selectionKey(captureSlice),
      lastClickAt: now,
    };
    painterCommandDoc = commandDoc;

    for (const cb of painterModeListeners) cb(painter.mode);
    recompute();
    return true;
  };

  let painterParagraphModule: typeof import('./format-painter-paragraph.js') | undefined;

  const captureFormatPainter = async (
    selection: SelectionSlice,
    projected: ProjectedInlineSelectionValues | undefined,
    visibleActiveMarks: readonly string[],
  ): Promise<FormatPainterSnapshot | null> => {
    const target = selection.target;
    const doc = getDoc();
    if (!doc || target?.kind !== 'text' || !Array.isArray(target.segments) || target.segments.length === 0) return null;
    const effectiveInput = effectiveInlineUniformityInput(selection);
    const usesVisibleTextOffsets = getEditor()?.editorVersion === 2;
    const paragraphTextLengths = selectionParagraphTextLengths.get(selection);
    const sourceSelectionRead = effectiveInput?.tableCellSelection
      ? Promise.resolve(null)
      : readFormatPainterSourceSelection(selection);
    const { captureFormatPainterSnapshot } = (painterParagraphModule ??= await import('./format-painter-paragraph.js'));
    return captureFormatPainterSnapshot({
      doc,
      segments: target.segments,
      sourceStory: target.story,
      sourceActiveMarks: selection.activeMarks,
      visibleActiveMarks,
      effectiveInput,
      effectiveInlineKeys: EFFECTIVE_INLINE_UNIFORMITY_KEYS,
      usesVisibleTextOffsets,
      paragraphTextLengths,
      readBlockNode,
      projected,
      readProjectedInlineValues: () => readFormatPainterInlineValues(selection),
      readEffectiveInlineUniformityNow,
      sourceSelectionRead,
    });
  };

  const maybeApply = async (): Promise<boolean> => {
    if (painter.mode === 'idle' || painter.pointerSelecting || painter.keyboardSelecting) return false;
    const snapshot = painter.snapshot;
    const sourceSelectionKey = painter.sourceSelectionKey;
    const epoch = painterCaptureEpoch;
    const editor = getEditor();
    const doc = getDoc();
    const mode = readDocumentMode();
    const nativeSelection = readHostSelectionSnapshot();
    const nativeHasPoints = isPlainObject(nativeSelection) && nativeSelection.anchor && nativeSelection.focus;
    const generation = selectionRequestGeneration();
    const cellTarget = currentCellSelectionTarget();
    const tableCellSelection = tableCellSelectionForTarget(cellTarget);
    const paintedTarget = heldPaintedTextSelectionTarget();
    const ownerIsCurrent = () =>
      !disposed &&
      painterCaptureEpoch === epoch &&
      painter.snapshot === snapshot &&
      getEditor() === editor &&
      getDoc() === doc &&
      readDocumentMode() === mode;
    const requestIsCurrent = () => ownerIsCurrent() && selectionRequestGeneration() === generation;
    const selectionIsCurrent = (selection: SelectionInfo | null) =>
      requestIsCurrent() &&
      (!nativeHasPoints ||
        readHostSelectionSnapshot() === nativeSelection ||
        (selection !== null &&
          selectionInfoMatchesHost(selection, nativeSelection) &&
          selectionInfoMatchesHost(selection)));
    if (selectionRequestGate() !== 'open') {
      if ((await whenSelectionRequestSettled()) !== 'open' || !requestIsCurrent()) return false;
    }
    const confirmed = normalizeSelectionInfo(readSelectionPresentation()?.selection);
    if (confirmed && !selectionIsCurrent(confirmed)) return false;
    const readCurrent = hostMethod(doc?.selection, 'current');
    const readSelection = async () => {
      if (!requestIsCurrent()) return null;
      const raw = confirmed ?? (readCurrent ? readCurrent({ includeText: true }) : readSelectionInfoLive().value);
      const asynchronous = isPromiseLike(raw);
      const selection = normalizeSelectionInfo(await raw);
      if (!ownerIsCurrent() || (asynchronous && !cellTarget && !selectionIsCurrent(selection))) return null;
      if (
        cellTarget &&
        (selection?.target?.segments[0]?.blockId !== cellTarget.start.blockId ||
          selection?.target?.segments.at(-1)?.blockId !== cellTarget.end.blockId)
      )
        return null;
      if (
        selection &&
        !selection.empty &&
        !selection.selectionTarget &&
        !cellTarget &&
        paintedTarget &&
        (!nativeSelection ||
          !appliedSelectionPresentation(selectionSliceFromInfo(selection, 'ready')) ||
          !selectionIsCurrent(selection))
      )
        return null;
      return selection;
    };
    const MAX_SELECTION_ATTEMPTS = 8;
    let selection = await readSelection();
    for (
      let attempt = 1;
      !confirmed &&
      selectionIsCurrent(selection) &&
      attempt < MAX_SELECTION_ATTEMPTS &&
      (!selection || selection.empty || selectionKey(selection) === sourceSelectionKey);
      attempt += 1
    ) {
      await new Promise<void>((resolve) => setTimeout(resolve, 16));
      selection = await readSelection();
    }
    if (
      !ownerIsCurrent() ||
      !selection ||
      selectionKey(selection) === sourceSelectionKey ||
      (selection.empty && !snapshot?.paragraph)
    )
      return false;
    const previousMutation = painterMutation;
    let releaseMutation = () => {};
    painterMutation = new Promise<void>((resolve) => {
      releaseMutation = resolve;
    });
    try {
      await previousMutation;
      if (!ownerIsCurrent()) return false;
      return await applyFormatPainter(
        selection,
        cellTarget,
        tableCellSelection,
        selection.selectionTarget ? null : paintedTarget,
        snapshot,
        releaseMutation,
      );
    } finally {
      releaseMutation();
    }
  };

  const startPainterApplication = (): Promise<boolean> => {
    if (disposed || painter.mode === 'idle' || (painter.mode === 'armed' && painterSingleApplication))
      return Promise.resolve(false);
    const single = painter.mode === 'armed' ? {} : null;
    if (single) painterSingleApplication = single;
    const operation = maybeApply()
      .catch(() => false)
      .finally(() => {
        if (painterSingleApplication === single) painterSingleApplication = null;
      });
    painterSettlement = Promise.all([painterSettlement, operation]).then(([, applied]) => applied);
    return operation;
  };

  const applyFormatPainter = async (
    selection: SelectionInfo,
    cellTarget: TextSelectionTarget | null,
    tableCellSelection: ReturnType<typeof tableCellSelectionForTarget>,
    paintedTarget: TextSelectionTarget | null,
    snap: FormatPainterSnapshot | null,
    writesSettled: () => void = () => {},
  ): Promise<boolean> => {
    if (!snap) {
      if (painter.mode === 'armed') exitFormatPainter();
      return false;
    }

    const doc = painterCommandDoc ?? getDoc();
    if (!doc) return false;
    const ownerEditor = getEditor();
    const ownerDoc = ownerEditor?.doc;
    const ownerMode = readDocumentMode();
    const ownerToken = contentToken();
    const ownerSelection = selectionKey(state.selection);

    const targetSelection = selectionSliceFromInfo(selection, 'ready');
    const { lockModesById } = computeSelectionContentControlLockModes(
      doc.contentControls as LooseRecord | undefined,
      targetSelection,
    );
    if (contentControlLockReason(lockModesById)) {
      recompute();
      return false;
    }

    const ownerIsCurrent = () =>
      !disposed &&
      painter.snapshot === snap &&
      getEditor() === ownerEditor &&
      ownerEditor?.doc === ownerDoc &&
      readDocumentMode() === ownerMode &&
      contentToken() === ownerToken &&
      selectionKey(state.selection) === ownerSelection;
    const paragraphTextLengths = readSelectionParagraphTextLengths(selection);
    const { buildFormatPainterEntries, commitFormatPainterEntries } = (painterParagraphModule ??=
      await import('./format-painter-paragraph.js'));
    if (!ownerIsCurrent()) return false;
    const entries = await buildFormatPainterEntries({
      selection,
      cellTarget,
      tableCellSelection,
      paintedTarget,
      snap,
      doc,
      editorVersion: ownerEditor?.editorVersion,
      ownerMode,
      ownerIsCurrent,
      paragraphTextLengths,
      readBlockNode,
      getMutationOptions: () => editorMutationOptionsForRoute('format.apply'),
      recompute,
    });
    if (!entries || !ownerIsCurrent() || ownerMode === 'viewing') return false;
    const currentLocks = computeSelectionContentControlLockModes(
      doc.contentControls as LooseRecord | undefined,
      targetSelection,
    );
    if (contentControlLockReason(currentLocks.lockModesById)) return false;
    return commitFormatPainterEntries(doc, entries, ownerEditor?.editorVersion, recompute, async (receipt) => {
      writesSettled();
      if (
        disposed ||
        painter.snapshot !== snap ||
        getEditor() !== ownerEditor ||
        ownerEditor?.doc !== ownerDoc ||
        readDocumentMode() !== ownerMode
      )
        return true;

      await awaitMutationReadiness(receipt);
      if (disposed || getEditor() !== ownerEditor || ownerEditor?.doc !== ownerDoc) return true;
      if (painter.mode === 'armed' && painter.snapshot === snap) exitFormatPainter();
      recompute();
      return true;
    });
  };

  const runListCommandAsync = (
    id: string,
    kind: 'bullet' | 'ordered',
    payload: unknown,
    context: ViewportContext | undefined,
    firstParty: boolean,
    requireEnabled: boolean,
    invocation: {
      editor: ReturnType<typeof getEditor>;
      doc: ReturnType<typeof getDoc>;
      mode: ReturnType<typeof readDocumentMode>;
      host: LooseRecord | undefined;
    },
  ): Promise<CommandExecutionResult> => {
    const { editor, doc, mode, host } = invocation;
    const observedScope = listSelectionScope(state.selection);
    const observedActive = state.toolbar.commands[id]?.active === true;
    const lifetime = safeCall<unknown>(() => hostMethod(host, 'getForegroundInteractionLifetime')?.(), undefined);
    const capture = hostMethod(host, 'captureListCommand');
    const captured = safeCall<unknown>(() => capture?.(lifetime), null);
    const admission = isPlainObject(captured) ? captured : undefined;
    const readCaptured = hostMethod(admission, 'read');
    const submit = hostMethod(admission, 'run');
    const release = hostMethod(admission, 'release');
    const sourceResult = hostMethod(admission, 'sourceResult');
    const repeatState = hostMethod(admission, 'repeatState');
    const canRepeat = hostMethod(admission, 'canRepeat');
    if (capture && (!admission || !readCaptured || !submit || !release)) {
      release?.();
      return Promise.resolve(false);
    }
    const releaseAdmission = () => safeCall(() => release?.(), undefined);
    const selectionPromise = (async () => {
      try {
        if (admission) await admission.ready;
        const api = doc?.selection;
        const current = isPlainObject(api) ? api.current : undefined;
        if (typeof current !== 'function') return selectionSliceFromInfo(null, 'pending');
        const input = {
          includeText: false,
          ...(editor?.editorVersion === 2 ? { offsetSpace: 'selection' } : {}),
        };
        const read = () => current.call(api, input);
        const raw = await (readCaptured ? readCaptured(input, read) : read());
        const info = normalizeSelectionInfo(raw);
        return selectionSliceFromInfo(info, info ? 'ready' : 'pending');
      } catch {
        return selectionSliceFromInfo(null, 'pending');
      }
    })();
    const overrides: LooseRecord =
      typeof payload === 'string' ? presetFromToolbarStyleKey(payload) : isPlainObject(payload) ? payload : {};
    const optionsKey =
      safeCall(
        () =>
          JSON.stringify({
            behavior: overrides.behavior ?? 'toggle',
            preset: overrides.preset,
            continuity: overrides.continuity,
          }),
        null,
      ) ?? `invalid:${++nextListRequest}`;
    const earlier = [...pendingListRequests];
    const committedBeforeInvocation = earlier.filter(
      ({ repeatIntent }) => repeatIntent.committed || documentMutationRevision > repeatIntent.landedAfter,
    );
    let settleDecision!: () => void;
    const decisionSettled = new Promise<void>((settle) => {
      settleDecision = settle;
    });
    let resolve!: (result: CommandExecutionResult) => void;
    const result = new Promise<CommandExecutionResult>((settle) => {
      resolve = settle;
    });
    let cancelSettlement!: () => void;
    const cancelled = new Promise<false>((settle) => {
      cancelSettlement = () => settle(false);
    });
    let detachRetirement = () => {};
    let cancelledWithSourceResult = false;
    const request: PendingListRequest = {
      editor,
      doc,
      mode,
      kind,
      optionsKey,
      scope: null,
      scopePromise: Promise.resolve(null),
      decisionSettled,
      repeatIntent: {
        acceptsRepeats: true,
        committed: false,
        landedAfter: Infinity,
        commandId: id,
        views: new Set([`${observedActive}${observedScope}`]),
        sourceResult: sourceResult
          ? () =>
              Promise.resolve(safeCall(() => sourceResult(), false)).then(commandResultFromOperationResult, () => false)
          : null,
        state: repeatState ? Promise.resolve(safeCall(() => repeatState(), null)).catch(() => null) : null,
      },
      result,
      cancelled: false,
      cancel: (reason) => {
        if (request.cancelled && reason !== 'ui-destroy' && reason !== 'owner-changed') return;
        cancelledWithSourceResult =
          reason !== 'ui-destroy' &&
          !disposed &&
          (sourceResult != null || (getEditor() === editor && getEditor()?.doc === doc && readDocumentMode() !== mode));
        request.cancelled = true;
        detachRetirement();
        releaseAdmission();
        settleDecision();
        cancelSettlement();
        if (!cancelledWithSourceResult) {
          pendingListRequests.delete(request);
          resolve(false);
        } else {
          void (request.repeatIntent.sourceResult?.() ?? Promise.resolve(false)).then((value) => {
            pendingListRequests.delete(request);
            if (!disposed) recompute();
            resolve(disposed || getEditor() !== editor || getEditor()?.doc !== doc ? false : value);
          });
        }
      },
    };
    const lifetimeRecord = isPlainObject(lifetime) ? lifetime : undefined;
    const removeRetirement = hostMethod(lifetimeRecord, 'removeEventListener');
    detachRetirement = () => safeCall(() => removeRetirement?.('abort', request.cancel), undefined);
    safeCall(
      () => hostMethod(lifetimeRecord, 'addEventListener')?.('abort', request.cancel, { once: true }),
      undefined,
    );
    if (lifetimeRecord?.aborted === true) request.cancel();
    request.scopePromise = selectionPromise.then((selection) => {
      request.scope = listSelectionScope(selection);
      if (!disposed && !request.cancelled) recompute();
      return request.scope;
    });
    if (!request.cancelled) pendingListRequests.add(request);
    recompute();
    const stale = () =>
      disposed ||
      request.cancelled ||
      getEditor() !== editor ||
      getEditor()?.doc !== doc ||
      readDocumentMode() !== mode;
    void selectionPromise
      .then(async (selection) => {
        try {
          if (stale()) return false;
          const scope = await request.scopePromise;
          if (!scope) return false;
          for (const previous of earlier.reverse()) {
            if (
              previous.cancelled ||
              previous.editor !== editor ||
              previous.doc !== doc ||
              previous.mode !== mode ||
              (await previous.scopePromise) !== scope
            )
              continue;
            await previous.decisionSettled;
            if (stale()) return false;
            if (previous.cancelled) continue;
            const blockIds = selectionBlockIds(selection);
            if (
              committedBeforeInvocation.includes(previous) &&
              observedScope === scope &&
              (previous.repeatIntent.views.has(`${!observedActive}${scope}`) ||
                (observedActive && blockIds.length === 1 && selection.tableSelection?.selectionMode !== 'cells'))
            ) {
              const applied = await resolveListStateForBlock(doc, blockIds[0], selectionStory(selection));
              if (applied.isListItem != null && (applied.seed === kind) === observedActive) {
                previous.repeatIntent.acceptsRepeats = false;
                break;
              }
            }
            let repeat =
              previous.repeatIntent.acceptsRepeats && previous.kind === kind && previous.optionsKey === optionsKey;
            if (repeat && previous.repeatIntent.state) {
              const state = await previous.repeatIntent.state;
              if (state) {
                const verified = canRepeat ? await canRepeat(state) : null;
                if (verified == null) return false;
                repeat = verified === true;
              } else {
                const outcome = previous.repeatIntent.sourceResult ? await previous.repeatIntent.sourceResult() : null;
                if (outcome == null || commandResultSucceeded(outcome)) return false;
                repeat = false;
              }
            }
            if (stale()) return false;
            if (previous.cancelled) continue;
            if (repeat && previous.repeatIntent.acceptsRepeats) {
              request.repeatIntent = previous.repeatIntent;
              releaseAdmission();
              return previous.result;
            }
            previous.repeatIntent.acceptsRepeats = false;
            break;
          }
          const execute = (signal?: AbortSignal) => {
            if (stale() || signal?.aborted) return false;
            if (requireEnabled) {
              const command = computeCommandState(id, doc, selection, projectSelectionInlineValues(selection));
              if (!command.supported || !command.enabled) return false;
            }
            const capturedApply = hostMethod(admission, 'apply');
            if (capturedApply) capturedListApplications.set(selection, (input) => capturedApply(input, firstParty));
            const dispatch = () => runCommand(id, payload, context, firstParty, selection);
            try {
              if (submit) submit(dispatch);
              else dispatch();
            } finally {
              capturedListApplications.delete(selection);
            }
            const source = listCommandSourceSettlements.get(selection) ?? Promise.resolve(false);
            const intent = request.repeatIntent;
            // SD-8779: list edits land synchronously in dispatch, so a later document change follows this edit.
            intent.landedAfter = documentMutationRevision;
            void (intent.sourceResult ??= () => source)().then((value) => {
              intent.committed = commandResultSucceeded(value);
            });
            signal?.addEventListener('abort', request.cancel, { once: true });
            return Promise.race([lastCommandSettlement, cancelled]).finally(() =>
              signal?.removeEventListener('abort', request.cancel),
            );
          };
          const runForeground = admission?.ownsHistory === true ? null : hostMethod(host, 'runForegroundInteraction');
          return runForeground ? runForeground(execute, lifetime) : execute();
        } finally {
          settleDecision();
        }
      })
      .then(
        (value) => commandResultFromOperationResult(value),
        () => {
          settleDecision();
          return false;
        },
      )
      .then(async (value) => {
        releaseAdmission();
        if (
          sourceResult &&
          commandResultSucceeded(value) &&
          !commandResultSucceeded(await (request.repeatIntent.sourceResult?.() ?? Promise.resolve(false)))
        )
          value = false;
        if (cancelledWithSourceResult) {
          value = await (request.repeatIntent.sourceResult?.() ?? Promise.resolve(false));
          if (disposed || getEditor() !== editor || getEditor()?.doc !== doc) value = false;
        }
        if (!commandResultSucceeded(value)) request.repeatIntent.acceptsRepeats = false;
        detachRetirement();
        pendingListRequests.delete(request);
        if (!disposed) recompute();
        resolve(value);
      });
    return result;
  };

  const runCommandAsync = (
    id: string,
    payload: unknown,
    context: ViewportContext | undefined,
    firstParty: boolean,
    requireEnabled = false,
  ): Promise<CommandExecutionResult> => {
    const listKind = !customCommands.has(id) ? listToggleKind(id) : null;
    const editor = getEditor();
    const listDoc = listKind ? getDoc() : null;
    const doc = listKind ? listDoc : editor?.doc;
    const mode = readDocumentMode();
    const host = editor?.host as LooseRecord | undefined;
    if (listKind)
      return runListCommandAsync(id, listKind, payload, context, firstParty, requireEnabled, {
        editor,
        doc: listDoc,
        mode,
        host,
      });
    const reader =
      firstParty && getCommandDescriptor(id)?.inline?.kind === 'toggle' && !customCommands.has(id) && host
        ? firstPartyCommandMutations.get(superdoc)?.get(host)?.selectionReader?.capture()
        : null;
    let rawSelection: unknown;
    const needsSelection = !!reader || commandNeedsFreshSelection(id, payload);
    const listMode = customCommands.has(id) ? undefined : getCommandDescriptor(id)?.list?.mode;
    // SD-10611: indent reads the paragraph before it edits, so the host must count it as active from the click.
    const readsBeforeEditing = listMode === 'indent' || listMode === 'outdent';
    const needsForeground =
      needsSelection ||
      readsBeforeEditing ||
      ((id === 'copy-format' || id === 'apply-format') && !customCommands.has(id));
    const selectionGeneration = needsSelection ? selectionRequestGeneration() : undefined;
    const selectionConfirmation =
      needsSelection && selectionRequestGate() !== 'open' ? whenSelectionRequestSettled() : null;
    const execute = async () => {
      if (selectionConfirmation && (await selectionConfirmation) !== 'open') return false;
      if (needsSelection && selectionGeneration !== selectionRequestGeneration()) return false;
      const prepared = reader
        ? reader.read().then(
            (raw) => {
              rawSelection = raw;
              const info = reader.isCurrent(raw) ? normalizeSelectionInfo(raw) : null;
              return selectionSliceFromInfo(info, info ? 'ready' : 'pending');
            },
            () => selectionSliceFromInfo(null, 'pending'),
          )
        : needsSelection
          ? readSelectionInfoFresh()
          : null;
      return prepared
        ? prepared.then((selection) => {
            if (
              disposed ||
              getEditor() !== editor ||
              editor?.doc !== doc ||
              readDocumentMode() !== mode ||
              selection.status !== 'ready' ||
              (reader && !reader.isCurrent(rawSelection))
            )
              return false;
            if (requireEnabled) {
              const command = computeCommandState(id, getDoc(), selection, projectSelectionInlineValues(selection));
              if (!command.supported || !command.enabled) return false;
            }
            if (needsSelection && selectionGeneration !== selectionRequestGeneration()) return false;
            const result = runCommand(id, payload, context, firstParty, selection);
            return result === false ? false : lastCommandSettlement;
          })
        : (() => {
            if (requireEnabled) {
              const command = computeCommandState(
                id,
                getDoc(),
                state.selection,
                projectSelectionInlineValues(state.selection),
              );
              if (!command.supported || !command.enabled) return false;
            }
            const result = runCommand(id, payload, context, firstParty);
            return result === false ? false : lastCommandSettlement;
          })();
    };
    const runForeground = hostMethod(host, 'runForegroundInteraction');
    const lifetime = safeCall<unknown>(() => hostMethod(host, 'getForegroundInteractionLifetime')?.(), undefined);
    const settlement =
      needsForeground && runForeground
        ? (Promise.resolve(
            runForeground(
              execute,
              lifetime,
              readsBeforeEditing ? 'independent' : undefined,
              readsBeforeEditing && !needsSelection ? 'current-selection' : undefined,
            ),
          ) as Promise<CommandExecutionResult>)
        : Promise.resolve(execute());
    if (getCommandDescriptor(id)?.inline?.kind === 'toggle') {
      lastInlineToggleCommandSettlement = settlement;
    }
    return settlement;
  };
  const executeCommandAsync = (
    id: string,
    payload?: unknown,
    context?: ViewportContext,
  ): Promise<CommandExecutionResult> => runCommandAsync(id, payload, context, false);
  const executeFirstPartyCommandAsync = (
    id: string,
    payload?: unknown,
    requireEnabled = false,
  ): Promise<CommandExecutionResult> => runCommandAsync(id, payload, undefined, true, requireEnabled);

  const makeCommandHandle = <Id extends string>(id: Id): CommandHandle<Id> => ({
    id,
    getState: () =>
      state.toolbar.commands[id] ??
      computeCommandState(id, getDoc(), state.selection, projectSelectionInlineValues(state.selection)),
    observe: (listener) => {
      const inner = select(
        (s) =>
          s.toolbar.commands[id] ?? {
            enabled: false,
            active: false,
            supported: false,
            source: 'unsupported' as const,
            reason: SUPERDOC_UI_REASONS.commandUnsupported,
          },
      );
      return inner.subscribe(listener);
    },
    execute: (payload) => executeCommand(id, payload),
    executeAsync: (payload) => executeCommandAsync(id, payload),
  });

  const registerCommand = <TPayload = unknown, TValue = unknown>(
    registration: CustomCommandRegistration<TPayload, TValue>,
  ): CustomCommandRegistrationResult<TPayload, TValue> => {
    customCommands.set(registration.id, registration as CustomCommandRegistration);
    recompute();
    const unregister = () => {
      customCommands.delete(registration.id);
      recompute();
    };
    return Object.assign(unregister, {
      handle: makeCommandHandle(registration.id) as unknown as CustomCommandHandle<TPayload, TValue>,
      unregister,
    });
  };

  const selectionSub = sliceHandle((s) => s.selection);
  const selectionSnap = snapshotHandle(selectionSub);
  const getSelectionApplyHelper = (): { helper: Record<string, unknown> } | { reason: SuperDocUIReason } => {
    const readHandles = hostMethod(getHost(), 'getHandles');
    if (!readHandles) {
      return { reason: SUPERDOC_UI_REASONS.hostCapabilityUnavailable };
    }
    let handles: unknown = null;
    try {
      handles = readHandles();
    } catch (error) {
      const lifecycle = (error as { reason?: unknown } | null)?.reason;
      const notReady =
        lifecycle === 'host-not-ready' || lifecycle === 'host-disposed' || lifecycle === 'editing-mount-required';
      return { reason: notReady ? SUPERDOC_UI_REASONS.notReady : SUPERDOC_UI_REASONS.hostCapabilityUnavailable };
    }
    const editing = isPlainObject(handles) ? handles.editing : undefined;
    const editingHelper = isPlainObject(editing) ? editing.selectionTargets : undefined;
    if (isPlainObject(editingHelper) && typeof editingHelper.apply === 'function') {
      return { helper: editingHelper };
    }
    const reviewHelper = isPlainObject(handles) ? handles.selection : undefined;
    if (isPlainObject(reviewHelper) && typeof reviewHelper.apply === 'function') {
      return { helper: reviewHelper };
    }
    return { reason: SUPERDOC_UI_REASONS.hostCapabilityUnavailable };
  };
  const selectionRequestGate = (): 'open' | 'pending' | 'blocked' => {
    const resolved = getSelectionApplyHelper();
    if (!('helper' in resolved)) return 'open';
    const gate = hostMethod(resolved.helper, 'selectionRequestGate');
    const state = safeCall<unknown>(() => gate?.(), 'open');
    return state === 'pending' || state === 'blocked' ? state : 'open';
  };
  const selectionRequestGeneration = (): unknown => {
    const resolved = getSelectionApplyHelper();
    return 'helper' in resolved ? hostMethod(resolved.helper, 'selectionRequestGeneration')?.() : undefined;
  };
  const whenSelectionRequestSettled = async (): Promise<'open' | 'blocked'> => {
    const resolved = getSelectionApplyHelper();
    if (!('helper' in resolved)) return 'open';
    const wait = hostMethod(resolved.helper, 'whenSelectionRequestSettled');
    if (!wait) return 'open';
    try {
      return (await wait()) === 'open' ? 'open' : 'blocked';
    } catch {
      return 'blocked';
    }
  };
  const refreshSelectionAfterRequest = (): void => {
    void whenSelectionRequestSettled().then(recompute);
  };

  const readHostSelectionTarget = (): SelectionTarget | null => {
    const readHandles = hostMethod(getHost(), 'getHandles');
    if (!readHandles) return null;
    let handles: unknown = null;
    try {
      handles = readHandles();
    } catch {
      return null;
    }
    const editing = isPlainObject(handles) ? handles.editing : undefined;
    const rendered =
      hostMethod(isPlainObject(editing) ? editing.selection : undefined, 'toSelectionTarget')?.() ??
      hostMethod(isPlainObject(handles) ? handles.selection : undefined, 'toSelectionTarget')?.();
    if (!isPlainObject(rendered) || rendered.kind !== 'ok') return null;
    return isPlainObject(rendered.target) ? (rendered.target as SelectionTarget) : null;
  };
  const activateContentControlChrome = (id: string): void => {
    const host = getHost();
    if (typeof host?.getHandles !== 'function') return;
    try {
      const handles = host.getHandles();
      const contentControls = (handles?.editing as LooseRecord | undefined)?.contentControls as LooseRecord | undefined;
      if (typeof contentControls?.activate === 'function') {
        contentControls.activate({ id });
      }
    } catch {}
  };
  const selection: SelectionHandle = {
    registerExternalToolbar: (element) => {
      if (disposed || imageSelectionEnded) return () => {};
      syncImageSelectionSource();
      const lease = { element, release: bindExternalToolbar(element) };
      externalToolbarLeases.add(lease);
      return () => {
        if (!externalToolbarLeases.delete(lease)) return;
        lease.release?.();
        lease.release = null;
      };
    },
    get: selectionSnap.get,
    getSnapshot: selectionSnap.getSnapshot,
    subscribe: selectionSnap.subscribe,
    observe: selectionSnap.observe,
    current: () => readSelectionInfoLive().value,
    capture: (): SelectionCapture | null => {
      const snapshot = selectionSub.get();
      if (snapshot.empty) return null;
      const cells = currentCellSelectionTarget();
      const painted = cells ? null : currentUnrepresentableSelectionTarget(snapshot);
      const hostSelection = selectionHostSnapshots.get(snapshot);
      if (
        (cells || painted || (hostSelection && !snapshot.selectionTarget)) &&
        (!hostSelection || readHostSelectionSnapshot() !== hostSelection)
      )
        return null;
      if (!snapshot.target && !snapshot.selectionTarget && !cells) return null;
      const capture: SelectionCapture = {
        ...snapshot,
        capturedAt: Date.now(),
        ...(cells ? { _tableCellSelectionTarget: cells } : {}),
        ...(painted ? { _paintedSelectionTarget: painted } : {}),
      };
      if (hostSelection) selectionHostSnapshots.set(capture, hostSelection);
      return capture;
    },
    restore: (capture: SelectionCapture): SelectionRestoreResult => {
      const done = (result: WorkflowActionResult): SelectionRestoreResult => {
        recompute();
        return { ...result, success: result.ok };
      };
      if (!capture || typeof capture !== 'object') {
        return done({ ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved });
      }
      if (!getEditor()) return done({ ok: false, reason: SUPERDOC_UI_REASONS.notReady });
      const hasCellTarget = '_tableCellSelectionTarget' in capture;
      const cellTarget = hasCellTarget
        ? capturedTableCellTarget((capture as CellSelectionCapture)._tableCellSelectionTarget)
        : null;
      if (hasCellTarget && !cellTarget) return done({ ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved });
      const hasPaintedTarget = '_paintedSelectionTarget' in capture;
      const paintedTarget = hasPaintedTarget
        ? capturedTableCellTarget((capture as CellSelectionCapture)._paintedSelectionTarget)
        : null;
      if (hasPaintedTarget && !paintedTarget) return done({ ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved });
      const target = cellTarget ?? paintedTarget ?? selectionTargetForRestore(capture);
      if (!target) return done({ ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved });
      const heldHostSelection = selectionHostSnapshots.get(capture);
      if (
        !hasCellTarget &&
        target.coordinateSpace === 'tracked' &&
        selectionRequestGate() === 'open' &&
        heldHostSelection !== undefined &&
        readHostSelectionSnapshot() === heldHostSelection
      ) {
        return done({ ok: true });
      }
      const resolved = getSelectionApplyHelper();
      if (!('helper' in resolved)) return done({ ok: false, reason: resolved.reason });
      try {
        const applied = done(
          normalizeHostSelectionApplyResult(
            hostMethod(resolved.helper, 'apply')?.(
              target,
              ...(cellTarget ? [{ tableCells: true }] : paintedTarget ? [{ offsetSpace: 'selection' }] : []),
            ),
          ),
        );
        if (applied.ok) {
          clearImageSelection();
          refreshSelectionAfterRequest();
        }
        return applied;
      } catch {
        return done({ ok: false, reason: SUPERDOC_UI_REASONS.hostCapabilityUnavailable });
      }
    },
    apply: (target: SelectionTarget): WorkflowActionResult => {
      if (!getEditor()) return { ok: false, reason: SUPERDOC_UI_REASONS.notReady };
      const resolved = getSelectionApplyHelper();
      if (!('helper' in resolved)) return { ok: false, reason: resolved.reason };
      try {
        const apply = hostMethod(resolved.helper, 'requestApply') ?? hostMethod(resolved.helper, 'apply');
        const result = apply?.(target);
        recompute();
        const applied = normalizeHostSelectionApplyResult(result);
        if (applied.ok) {
          clearImageSelection();
          refreshSelectionAfterRequest();
        }
        return applied;
      } catch {
        return { ok: false, reason: SUPERDOC_UI_REASONS.hostCapabilityUnavailable };
      }
    },
    applyAndWait: async (target: SelectionTarget): Promise<WorkflowActionResult> => {
      if (!getEditor()) return { ok: false, reason: SUPERDOC_UI_REASONS.notReady };
      const resolved = getSelectionApplyHelper();
      if (!('helper' in resolved)) return { ok: false, reason: resolved.reason };
      const apply = hostMethod(resolved.helper, 'applyAndWait');
      if (!apply) return { ok: false, reason: SUPERDOC_UI_REASONS.hostCapabilityUnavailable };
      try {
        const result = await apply(target);
        const applied = normalizeHostSelectionApplyResult(result);
        if (applied.ok) clearImageSelection();
        recompute();
        return applied;
      } catch {
        return { ok: false, reason: SUPERDOC_UI_REASONS.hostCapabilityUnavailable };
      }
    },
    placeAroundContentControl: async (input) => {
      if (!getEditor()) return { ok: false, reason: SUPERDOC_UI_REASONS.notReady };
      const resolved = getSelectionApplyHelper();
      if (!('helper' in resolved)) return { ok: false, reason: resolved.reason };
      const placeAroundContentControl = hostMethod(resolved.helper, 'placeAroundContentControl');
      if (!placeAroundContentControl) {
        return { ok: false, reason: SUPERDOC_UI_REASONS.hostCapabilityUnavailable };
      }
      try {
        const result = await placeAroundContentControl(input);
        const applied = normalizeHostSelectionApplyResult(result);
        if (applied.ok) clearImageSelection();
        recompute();
        return applied;
      } catch {
        return { ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved };
      }
    },
    getAnchorRect: (input?: { placement?: 'start' | 'end' | 'center' }): ViewportRect | null => {
      const getSelectionAnchorRect = hostMethod(getHost(), 'getSelectionAnchorRect');
      if (getSelectionAnchorRect) {
        const fromHost = safeCall<unknown>(() => getSelectionAnchorRect(input), null);
        if (isPlainObject(fromHost) && (Number(fromHost.width) > 0 || Number(fromHost.height) > 0)) {
          return fromHost as unknown as ViewportRect;
        }
        return null;
      }
      return null;
    },
    getRects: (input?: { relativeTo?: HTMLElement }): readonly ViewportRect[] => {
      const snapshot = selectionSub.get();
      const target = snapshot.selectionTarget ?? snapshot.target;
      if (snapshot.status !== 'ready' || snapshot.empty || !target) return [];
      const result = viewport.getRect({
        target: target as ViewportGetRectInput['target'],
        relativeTo: input?.relativeTo,
      });
      return result.found ? result.rects : [];
    },
  };

  const commands: CommandsHandle = {
    get ids() {
      return allCommandIds();
    },
    has: (id) => getCommandDescriptor(id) != null || customCommands.has(id),
    get: (id) => makeCommandHandle(id),
    execute: executeCommand,
    executeAsync: executeCommandAsync,
    register: registerCommand,
    getContextMenuItems: (context: ViewportContext): readonly ContextMenuItem[] => {
      const items: ContextMenuItem[] = [];
      for (const registration of customCommands.values()) {
        const contribution = registration.contextMenu;
        if (!contribution) continue;
        const visible = safeCall<boolean>(contribution.when ? () => contribution.when!(context) : undefined, true);
        if (!visible) continue;
        items.push({
          id: registration.id,
          label: contribution.label,
          group: contribution.group,
          order: contribution.order,
          invoke: () => executeCommand(registration.id, undefined, context),
        });
      }
      return items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.label.localeCompare(b.label));
    },
  };

  const toolbarSub = sliceHandle((s) => s.toolbar);
  const toolbarSnap = snapshotHandle(toolbarSub);
  const toolbar: ToolbarHandle = {
    get: toolbarSnap.get,
    getSnapshot: () => state.toolbar,
    subscribe: toolbarSnap.subscribe,
    observe: toolbarSnap.observe,
    execute: executeCommand,
    executeAsync: executeCommandAsync,
  };

  const scrollFailure = (reason: SuperDocUIReason): WorkflowScrollResult => ({ success: false, ok: false, reason });
  const scrollTargetIntoView = async (
    target: unknown,
    options?: {
      block?: ScrollIntoViewInput['block'];
      behavior?: ScrollIntoViewInput['behavior'];
      shouldContinue?: () => boolean;
    },
    onTerminal?: () => void,
  ): Promise<WorkflowScrollResult> => {
    if (!getEditor()) return scrollFailure(SUPERDOC_UI_REASONS.notReady);
    if (!target) return scrollFailure(SUPERDOC_UI_REASONS.targetUnresolved);
    const host = getHost();
    const scroll = host?.scrollTargetIntoView;
    if (typeof scroll !== 'function') return scrollFailure(SUPERDOC_UI_REASONS.hostCapabilityUnavailable);
    try {
      const input = {
        target,
        block: options?.block ?? 'center',
        behavior: options?.behavior ?? 'smooth',
      };
      const result = await (options?.shouldContinue
        ? scroll.call(host, input, options.shouldContinue)
        : scroll.call(host, input));
      const reason = result && typeof result === 'object' && 'reason' in result ? result.reason : undefined;
      if (
        options?.shouldContinue?.() === false ||
        reason === 'superseded' ||
        reason === 'interrupted' ||
        reason === 'scroll-expired'
      ) {
        onTerminal?.();
        return scrollFailure(SUPERDOC_UI_REASONS.targetNotVisible);
      }
      if (result && typeof result === 'object' && 'success' in result && result.success === false) {
        return scrollFailure(coerceSuperDocUIReason(reason, SUPERDOC_UI_REASONS.targetUnresolved));
      }
      return { success: true, ok: true };
    } catch {
      const superseded = options?.shouldContinue?.() === false;
      if (superseded) onTerminal?.();
      return scrollFailure(
        superseded ? SUPERDOC_UI_REASONS.targetNotVisible : SUPERDOC_UI_REASONS.hostCapabilityUnavailable,
      );
    }
  };

  let bookmarkNavigationGeneration = 0;
  documentResetHooks.push(() => {
    bookmarkNavigationGeneration += 1;
  });
  const bookmarks: BookmarksHandle = {
    navigateTo: async (input, options) => {
      const generation = ++bookmarkNavigationGeneration;
      const unresolved = (): WorkflowScrollResult => ({
        success: false,
        ok: false,
        reason: SUPERDOC_UI_REASONS.targetUnresolved,
      });
      const address: BookmarkAddress =
        typeof input === 'string' ? { kind: 'entity', entityType: 'bookmark', name: input } : input;
      if (
        !address ||
        address.kind !== 'entity' ||
        address.entityType !== 'bookmark' ||
        typeof address.name !== 'string' ||
        address.name.length === 0 ||
        (address.story !== undefined &&
          (!address.story || address.story.kind !== 'story' || address.story.storyType !== 'body'))
      )
        return unresolved();
      const editor = getEditor();
      if (!editor || disposed) return { success: false, ok: false, reason: SUPERDOC_UI_REASONS.notReady };
      const doc = getDoc();
      const listBookmarks = hostMethod(doc?.bookmarks, 'list');
      const getBookmark = hostMethod(doc?.bookmarks, 'get');
      if (!listBookmarks || !getBookmark) {
        return { success: false, ok: false, reason: SUPERDOC_UI_REASONS.operationUnavailable };
      }
      const helper = getSelectionApplyHelper();
      if (!('helper' in helper)) return { success: false, ok: false, reason: helper.reason };
      const host = getHost();
      if (typeof host?.scrollTargetIntoView !== 'function') {
        return { success: false, ok: false, reason: SUPERDOC_UI_REASONS.hostCapabilityUnavailable };
      }
      const token = localContentToken();
      let active = true;
      const current = (): boolean =>
        active &&
        !disposed &&
        generation === bookmarkNavigationGeneration &&
        getEditor() === editor &&
        getDoc() === doc &&
        getHost() === host &&
        localContentToken() === token;
      const run = async (): Promise<WorkflowScrollResult> => {
        try {
          const directory = await listBookmarks(address.story ? { in: address.story } : {});
          if (!current()) return unresolved();
          const items: unknown[] = isPlainObject(directory) && Array.isArray(directory.items) ? directory.items : [];
          if (items.filter((item) => isPlainObject(item) && item.name === address.name).length !== 1) {
            return unresolved();
          }
          const info = await getBookmark({ target: address });
          if (!current() || !isPlainObject(info)) return unresolved();
          const range = isPlainObject(info.range) ? info.range : undefined;
          const infoAddress = isPlainObject(info.address) ? info.address : undefined;
          const infoStory: unknown = infoAddress?.story;
          const storyOutsideBody = Boolean(infoStory) && !(isPlainObject(infoStory) && infoStory.storyType === 'body');
          const textPoint = (point: unknown): { blockId: string; offset: number } | null =>
            isPlainObject(point) &&
            typeof point.blockId === 'string' &&
            point.blockId.length > 0 &&
            typeof point.offset === 'number' &&
            Number.isInteger(point.offset) &&
            point.offset >= 0
              ? { blockId: point.blockId, offset: point.offset }
              : null;
          const from = textPoint(range?.from);
          const to = textPoint(range?.to);
          if (
            info.name !== address.name ||
            storyOutsideBody ||
            info.tableColumn ||
            !from ||
            !to ||
            (from.blockId === to.blockId && from.offset > to.offset)
          )
            return unresolved();
          const result = await scrollTargetIntoView(
            { kind: 'text', segments: [{ blockId: from.blockId, range: { start: from.offset, end: from.offset } }] },
            { block: options?.block ?? 'center', behavior: options?.behavior ?? 'instant', shouldContinue: current },
          );
          if (!current()) return unresolved();
          if (!result.ok) return result;
          const applied = selection.apply({
            kind: 'selection',
            start: { kind: 'text', blockId: from.blockId, offset: from.offset },
            end: { kind: 'text', blockId: to.blockId, offset: to.offset },
          });
          return { ...applied, success: applied.ok };
        } catch {
          return unresolved();
        }
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<WorkflowScrollResult>((resolve) => {
        timer = setTimeout(() => {
          active = false;
          resolve(unresolved());
        }, 15_000);
      });
      try {
        return await Promise.race([run(), timeout]);
      } finally {
        active = false;
        clearTimeout(timer);
      }
    },
  };

  const deriveTrackedChangeImportedId = (row: unknown): string | null => {
    if (!row || typeof row !== 'object') return null;
    const record = row as LooseRecord;
    const wordRevisionIds =
      record.wordRevisionIds && typeof record.wordRevisionIds === 'object'
        ? (record.wordRevisionIds as LooseRecord)
        : null;
    const sourceIds =
      record.sourceIds && typeof record.sourceIds === 'object' ? (record.sourceIds as LooseRecord) : null;
    const wordIdOther = Array.isArray(sourceIds?.wordIdOther) ? sourceIds.wordIdOther : undefined;
    const candidate =
      wordRevisionIds?.insert ??
      wordRevisionIds?.delete ??
      wordRevisionIds?.format ??
      sourceIds?.wordIdInsert ??
      sourceIds?.wordIdDelete ??
      wordIdOther?.[0];
    return typeof candidate === 'string' && candidate.length > 0 ? candidate : null;
  };

  const scrollTrackChangeIntoView = async (
    changeId: string,
    target: unknown,
    story: unknown,
    importedId: string | null,
    options?: {
      block?: ScrollIntoViewInput['block'];
      behavior?: ScrollIntoViewInput['behavior'];
      shouldContinue?: () => boolean;
    },
  ): Promise<WorkflowScrollResult> => {
    let skipFallback = false;
    const primary = await scrollTargetIntoView(target, options, () => {
      skipFallback = true;
    });
    if (skipFallback || primary.ok) return primary;
    const trackedChanges = getV2TrackedChanges();
    const focusTrackedChange = trackedChanges?.focusTrackedChange;
    if (typeof focusTrackedChange !== 'function') return primary;
    const fallbackInput =
      story || importedId
        ? {
            commentId: changeId,
            ...(story ? { trackedChangeStory: story } : {}),
            ...(importedId ? { importedId } : {}),
          }
        : changeId;
    try {
      const fallbackResult = await focusTrackedChange.call(trackedChanges, fallbackInput);
      if (fallbackResult && typeof fallbackResult === 'object' && (fallbackResult as LooseRecord).ok === true) {
        return { success: true, ok: true };
      }
    } catch {}
    return primary;
  };

  const resolveEntityTarget = async (
    namespace: 'comments' | 'trackChanges',
    id: string,
    loaded: readonly unknown[],
    request?: { story?: unknown; matchStory?: unknown },
  ): Promise<unknown | null> => {
    const requestedStory = namespace === 'trackChanges' ? request?.story : undefined;
    const rowStory = namespace === 'trackChanges' ? (request?.matchStory ?? requestedStory) : undefined;
    const withRequestedStory = (target: unknown): unknown => {
      if (!requestedStory || !target || typeof target !== 'object') return target;
      const record = target as LooseRecord;
      const address = record.address && typeof record.address === 'object' ? (record.address as LooseRecord) : null;
      if (record.story || address?.story) return target;
      return { ...record, story: requestedStory };
    };
    const readTarget = namespace === 'trackChanges' ? readTrackedChangeNavigationTarget : readEntityTarget;
    const loadedRow = loaded.find((row) => entityRowMatchesRequest(row, id, rowStory));
    const loadedRecord = readRecord(loadedRow) ?? null;
    const moveSide = namespace === 'trackChanges' ? readTrackedChangeMoveSide(loadedRecord) : null;
    const trackedChangeLookupId = moveSide?.canonicalId ?? id;
    const readResolvedTarget = (row: unknown): unknown | null => {
      if (!moveSide) {
        return namespace === 'trackChanges'
          ? readTrackedChangeNavigationTarget(row, { preferStableBlock: true })
          : readTarget(row);
      }
      return readMoveSideTarget(readEntityTarget(row), moveSide.side);
    };
    const fromList = readTarget(loadedRow);
    const listTargetIsAuthoritative =
      namespace !== 'trackChanges' || (!moveSide && isHostGeometryTarget(readEntityTarget(loadedRow)));
    if (fromList && listTargetIsAuthoritative) return withRequestedStory(fromList);
    const doc = getDoc();
    const api = doc?.[namespace] as LooseRecord | undefined;
    const input =
      namespace === 'comments'
        ? { commentId: id }
        : { id: trackedChangeLookupId, ...(requestedStory ? { story: requestedStory } : {}) };
    const get = api?.get;
    if (typeof get !== 'function') return withRequestedStory(fromList);
    try {
      const info = await Promise.resolve(get.call(api, input));
      return withRequestedStory(readResolvedTarget(info) ?? fromList);
    } catch {
      return withRequestedStory(fromList);
    }
  };

  function patchCommentStatus(commentId: string, status: string): WorkflowReceipt {
    if (commentMutationsAreReadOnly()) return failedReceipt('Comments are read-only.', 'DOCUMENT_READONLY');
    if (resolveIsForbidden()) {
      return failedReceipt('Resolving comments is disabled.', 'DOCUMENT_READONLY');
    }
    const doc = getDoc();
    const commentsApi = doc?.comments as LooseRecord | undefined;
    const op = commentsApi?.patch;
    if (typeof op !== 'function') return failedReceipt('comments.patch is unavailable.');
    const fallback = failedReceipt('comments.patch failed.');
    return safeCall<WorkflowReceipt>(
      () => settleWorkflowReceipt(op.call(commentsApi, { commentId, status }), fallback, true),
      fallback,
    );
  }

  const commentWriteRefusal = (): WorkflowReceipt | null =>
    commentMutationsAreReadOnly() ? failedReceipt('Comments are read-only.', 'DOCUMENT_READONLY') : null;

  const filterCommentsSnapshot = (items: readonly CommentInfo[], query?: unknown): readonly CommentInfo[] => {
    const record = isPlainObject(query) ? query : null;
    let filtered = Array.from(items);
    if (record?.includeResolved === false) {
      filtered = filtered.filter((item) => item.status !== 'resolved');
    }
    const rawOffset = Number(record?.offset);
    const offset = Number.isInteger(rawOffset) && rawOffset > 0 ? rawOffset : 0;
    const rawLimit = Number(record?.limit);
    const end = Number.isInteger(rawLimit) && rawLimit >= 0 ? offset + rawLimit : undefined;
    return filtered.slice(offset, end);
  };

  const commentsSub = sliceHandle((s) => s.comments);
  const commentsDirectorySub = select((s) => computeCommentsDirectorySnapshot(s.selection, s.comments));
  const commentsSnap = directorySnapshotHandle(commentsSub, commentsDirectorySub, 'comments');
  documentResetHooks.push(() => {
    setExplicitActiveChange(null);
    explicitActiveCommentId = null;
  });
  const comments: CommentsHandle = {
    setLayout: (layout) => options.superdoc.setCommentsLayout?.(layout),
    get: commentsSnap.get,
    getSnapshot: commentsSnap.getSnapshot,
    subscribe: commentsSnap.subscribe,
    observe: commentsSnap.observe,
    list: (query?: unknown): readonly CommentInfo[] => {
      const commentsApi = getDoc()?.comments;
      const readRecords = hostMethod(commentsApi, 'readCommittedItems');
      const records: unknown = readRecords ? safeCall<unknown>(readRecords, undefined) : undefined;
      const committed = Array.isArray(records) ? realComments(records) : null;
      const directory = committed === null ? readCommentsDirectory(true) : null;
      const cached = asyncReads.get('comments')?.value;
      const derivedItems = directory?.value ?? (Array.isArray(cached) ? realComments(cached) : commentsSub.get().items);
      const derived = new Map(derivedItems.map((item) => [readEntityId(item), item]));
      return filterCommentsSnapshot(
        committed?.map((item) => ({ ...derived.get(readEntityId(item)), ...item })) ??
          directory?.value ??
          commentsSub.get().items,
        query,
      );
    },
    getById: (commentId: string): CommentInfo | null => {
      const fromSnapshot = commentsSub.get().items.find((item) => readEntityId(item) === commentId) ?? null;
      if (fromSnapshot) return fromSnapshot;
      const doc = getDoc();
      const getComment = hostMethod(doc?.comments, 'get');
      const result = safeCall<CommentInfo | null>(
        getComment ? () => getComment({ commentId }) as CommentInfo | null : undefined,
        null,
      );
      if (isPromiseLike(result)) {
        Promise.resolve(result).then(undefined, () => undefined);
        return null;
      }
      return result;
    },
    createFromCapture: (capture, input): WorkflowReceipt => {
      const refusal = commentWriteRefusal();
      if (refusal) return refusal;
      const doc = getDoc();
      const commentsApi = doc?.comments as LooseRecord | undefined;
      const op = commentsApi?.create;
      if (typeof op !== 'function') return failedReceipt('comments.create is unavailable.');
      const fallback = failedReceipt('comments.create failed.');
      return safeCall<WorkflowReceipt>(() => {
        const target = capture && typeof capture === 'object' ? (capture.target ?? capture.selectionTarget) : null;
        if (target == null) {
          return failedReceipt('A range selection is required to comment.', 'NO_SELECTION');
        }
        return settleWorkflowReceipt(op.call(commentsApi, { target, text: input.text }), fallback);
      }, fallback);
    },
    createFromSelection: (input): WorkflowReceipt => {
      const refusal = commentWriteRefusal();
      if (refusal) return refusal;
      const doc = getDoc();
      const commentsApi = doc?.comments as LooseRecord | undefined;
      const op = commentsApi?.create;
      if (typeof op !== 'function') return failedReceipt('comments.create is unavailable.');
      if (selectionRequestGate() !== 'open') {
        return (async () => {
          const resolved = getSelectionApplyHelper();
          const confirm = 'helper' in resolved ? hostMethod(resolved.helper, 'confirmedSelectionTarget') : null;
          if (!confirm) return failedReceipt('Selection is not confirmed.', 'NO_SELECTION');
          try {
            const selected = await confirm();
            if (
              !isPlainObject(selected) ||
              selected.ok !== true ||
              selected.mode !== 'range' ||
              !isPlainObject(selected.target)
            ) {
              return failedReceipt('Selection is not confirmed.', 'NO_SELECTION');
            }
            return await settleWorkflowReceipt(
              op.call(commentsApi, { target: selected.target, text: input.text }),
              failedReceipt('comments.create failed.'),
            );
          } catch {
            return failedReceipt('Selection is not confirmed.', 'NO_SELECTION');
          }
        })();
      }
      const snapshot = selectionSub.get();
      let target = snapshot.target ?? snapshot.selectionTarget;
      if (!snapshot.empty && target && 'captureState' in target) {
        const generation = selectionRequestGeneration();
        const fallback = failedReceipt('comments.create failed.');
        const createFromCurrent = (raw: unknown): WorkflowReceipt => {
          const current = normalizeSelectionInfo(raw);
          const range = current?.target ?? current?.selectionTarget;
          if (
            disposed ||
            getDoc() !== doc ||
            selectionRequestGeneration() !== generation ||
            selectionRequestGate() !== 'open' ||
            !range ||
            current?.empty
          ) {
            return failedReceipt('A range selection is required to comment.', 'NO_SELECTION');
          }
          if (!('captureState' in range)) {
            return failedReceipt('The current selection cannot be verified.', 'PRECONDITION_FAILED');
          }
          return (
            commentWriteRefusal() ??
            settleWorkflowReceipt(op.call(commentsApi, { target: range, text: input.text }), fallback)
          );
        };
        return safeCall<WorkflowReceipt>(() => {
          const current = selectionCurrentRun();
          return isPromiseLike(current)
            ? Promise.resolve(current)
                .then(createFromCurrent)
                .catch(() => fallback)
            : createFromCurrent(current);
        }, fallback);
      }
      if (snapshot.empty || !target) {
        const hostTarget = readHostSelectionTarget();
        if (hostTarget) target = hostTarget;
      }
      if (!target) {
        return failedReceipt('A range selection is required to comment.', 'NO_SELECTION');
      }
      const fallback = failedReceipt('comments.create failed.');
      return safeCall<WorkflowReceipt>(
        () => settleWorkflowReceipt(op.call(commentsApi, { target, text: input.text }), fallback),
        fallback,
      );
    },
    openComposer: async (): Promise<WorkflowActionResult> => {
      if (disposed || !getEditor()) return { ok: false, reason: SUPERDOC_UI_REASONS.notReady };
      if (commentMutationsAreReadOnly()) return { ok: false, reason: SUPERDOC_UI_REASONS.documentReadonly };
      const composer = getCommentComposerBridge(superdoc);
      if (!composer) return { ok: false, reason: SUPERDOC_UI_REASONS.operationUnavailable };
      try {
        return normalizeCommentComposerResult(await composer.open());
      } catch {
        return { ok: false, reason: SUPERDOC_UI_REASONS.operationUnavailable };
      }
    },
    closeComposer: (): void => {
      if (!disposed) getCommentComposerBridge(superdoc)?.close();
    },
    reply: (commentId, input): WorkflowReceipt => {
      const refusal = commentWriteRefusal();
      if (refusal) return refusal;
      const doc = getDoc();
      const commentsApi = doc?.comments as LooseRecord | undefined;
      const op = commentsApi?.reply ?? commentsApi?.create;
      if (typeof op !== 'function') return failedReceipt('comments.reply is unavailable.');
      const fallback = failedReceipt('comments.reply failed.');
      return safeCall<WorkflowReceipt>(
        () =>
          settleWorkflowReceipt(
            op === commentsApi?.reply
              ? op.call(commentsApi, { parentCommentId: commentId, text: input.text })
              : op.call(commentsApi, { parentCommentId: commentId, text: input.text }),
            fallback,
          ),
        fallback,
      );
    },
    edit: (commentId, input): WorkflowReceipt => {
      const refusal = commentWriteRefusal();
      if (refusal) return refusal;
      const doc = getDoc();
      const commentsApi = doc?.comments as LooseRecord | undefined;
      const op = commentsApi?.patch;
      if (typeof op !== 'function') return failedReceipt('comments.patch is unavailable.');
      const fallback = failedReceipt('comments.patch failed.');
      return safeCall<WorkflowReceipt>(
        () => settleWorkflowReceipt(op.call(commentsApi, { commentId, text: input.text }), fallback),
        fallback,
      );
    },
    resolve: (commentId): WorkflowReceipt => patchCommentStatus(commentId, 'resolved'),
    reopen: (commentId): WorkflowReceipt => patchCommentStatus(commentId, 'active'),
    delete: (commentId): WorkflowReceipt => {
      const refusal = commentWriteRefusal();
      if (refusal) return refusal;
      const doc = getDoc();
      const commentsApi = doc?.comments as LooseRecord | undefined;
      const op = commentsApi?.delete ?? commentsApi?.remove;
      if (typeof op !== 'function') return failedReceipt('comments.delete is unavailable.');
      const fallback = failedReceipt('comments.delete failed.');
      return safeCall<WorkflowReceipt>(
        () => settleWorkflowReceipt(op.call(commentsApi, { commentId }), fallback),
        fallback,
      );
    },
    setActive: (commentId): boolean => {
      if (commentId == null) {
        explicitActiveCommentId = null;
        mirrorReviewFocusToHost('comment', null);
        recompute();
        return true;
      }
      if (!getEditor()) return false;
      const snapshot = commentsSub.get();
      const directory = asyncReads.get('comments');
      const directoryItems =
        directory?.token === commentsDirectoryToken() && directory.hasSettled && Array.isArray(directory.value)
          ? (directory.value as CommentInfo[])
          : null;
      const items = directoryItems ?? snapshot.items;
      if (!directoryItems && snapshot.listStatus !== 'ready') return false;
      const resolvedId = resolveActiveCommentId(items, commentId);
      if (!resolvedId) return false;
      const accepted = items.some((entry) => readEntityId(entry) === resolvedId);
      if (!accepted) return false;
      setExplicitActiveChange(null);
      explicitActiveCommentId = resolvedId;
      mirrorReviewFocusToHost('comment', { id: resolvedId });
      recompute();
      return true;
    },
    scrollTo: async (commentId): Promise<WorkflowScrollResult> => {
      const doc = getDoc();
      if (!doc) {
        return {
          success: false,
          ok: false,
          reason: getEditor() ? SUPERDOC_UI_REASONS.documentApiUnavailable : SUPERDOC_UI_REASONS.notReady,
        };
      }
      const target = await resolveEntityTarget('comments', commentId, commentsSub.get().items);
      if (!target) return { success: false, ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved };
      return scrollTargetIntoView(target);
    },
  };

  const trackChangesSub = sliceHandle((s) => s.trackChanges);
  const navigateTrackChange = (step: 1 | -1, options?: { invalidateQueuedNavigation?: boolean }): string | null => {
    ensureTrackChangesCatalog();
    const directory = readTrackChangesDirectory();
    const allRows = presentMountedReviewDirectory(
      filterPostDecisionTrackChanges(
        projectTrackChangesItems(directory.value ?? trackChangesSub.get().items),
        postDecisionTrackChangeIdsForToken(contentToken()),
      ),
      directory.status,
    ).filter((item): item is TrackChangesItem => item != null && readEntityId(item) !== null);
    if (allRows.length === 0) return null;
    const currentId = state.trackChanges.activeId;
    const currentStory = explicitActiveChange?.id === currentId ? explicitActiveChange.story : undefined;
    const bodyRows = allRows.filter((row) => readEntityRequestStory(row) == null);
    const rows = currentStory || bodyRows.length === 0 ? allRows : bodyRows;
    let currentIdx = currentId ? rows.findIndex((row) => entityRowMatchesRequest(row, currentId, currentStory)) : -1;
    if (currentIdx === -1 && currentId && currentStory) {
      currentIdx = rows.findIndex((row) => entityRowMatchesRequest(row, currentId));
    }
    const nextIdx =
      currentIdx === -1 ? (step > 0 ? 0 : rows.length - 1) : (currentIdx + step + rows.length) % rows.length;
    const nextRow = rows[nextIdx];
    const activeId = readEntityId(nextRow) as string;
    const story = readEntityRequestStory(nextRow);
    setExplicitActiveChange(story ? { id: activeId, story } : { id: activeId }, options);
    recompute();
    return activeId;
  };

  const restampVisibleTrackedChangeCarrierAliases = async (publicId: string): Promise<void> => {
    const v2TrackedChanges = getV2TrackedChanges() as LooseRecord | null;
    const listTrackedChanges = v2TrackedChanges?.listTrackedChanges;
    if (typeof listTrackedChanges !== 'function') return;
    try {
      await Promise.resolve(
        (listTrackedChanges as AnyFn).call(v2TrackedChanges, {
          mode: 'visible-window',
          targetIds: [publicId],
          refreshReason: 'ui-track-change-reveal-restamp',
          blocking: true,
        }),
      );
    } catch {}
  };

  let trackChangeNavigationTail: Promise<void> = Promise.resolve();
  const navigateAndScrollNow = (step: 1 | -1): Promise<ScrollIntoViewOutput> => {
    const requestedAtInvalidation = queuedTrackChangeNavigationInvalidation;
    return trackChangeNavigationTail
      .catch(() => undefined)
      .then(() => navigateAndScrollCurrentRequest(step, requestedAtInvalidation));
  };
  const waitForTrackChangeNavigationDirectory = async (requestedAtInvalidation: number): Promise<boolean> => {
    const editor = getEditor(),
      deadline = Date.now() + 15_000;
    if (!editor) return false;
    while (
      !disposed &&
      getEditor() === editor &&
      queuedTrackChangeNavigationInvalidation === requestedAtInvalidation &&
      Date.now() < deadline
    ) {
      if (readTrackChangesDirectory().status === 'ready') return true;
      if (asyncReads.get('trackChanges')?.failedToken === contentToken()) return false;
      await new Promise<void>((resolve) => setTimeout(resolve, Math.min(16, deadline - Date.now())));
    }
    return false;
  };
  const navigateAndScrollCurrentRequest = async (
    step: 1 | -1,
    requestedAtInvalidation: number,
  ): Promise<ScrollIntoViewOutput> => {
    if (queuedTrackChangeNavigationInvalidation !== requestedAtInvalidation) return { success: false };
    const release = acquireDirectoryLease('trackChanges');
    try {
      if (!(await waitForTrackChangeNavigationDirectory(requestedAtInvalidation))) return { success: false };
      return await navigateAndScrollReadyRequest(step, requestedAtInvalidation);
    } finally {
      release();
    }
  };
  const navigateAndScrollReadyRequest = async (
    step: 1 | -1,
    requestedAtInvalidation: number,
  ): Promise<ScrollIntoViewOutput> => {
    if (queuedTrackChangeNavigationInvalidation !== requestedAtInvalidation) return { success: false };
    const previousFocus = readReviewFocus();
    const activeId = navigateTrackChange(step, { invalidateQueuedNavigation: false });
    if (activeId == null) return { success: false };
    const optimisticActiveChange = explicitActiveChange;
    const optimisticRevision = explicitActiveChangeRevision;
    const isCurrent = (): boolean =>
      queuedTrackChangeNavigationInvalidation === requestedAtInvalidation &&
      explicitActiveChange === optimisticActiveChange &&
      explicitActiveChangeRevision === optimisticRevision;
    const rollback = (): void => {
      if (!isCurrent()) return;
      restoreReviewFocus(previousFocus);
      recompute();
    };
    if (optimisticActiveChange) pendingTrackChangeRevealFocuses.add(optimisticActiveChange);
    try {
      const target = await resolveEntityTarget(
        'trackChanges',
        activeId,
        trackChangesSub.get().items,
        optimisticActiveChange?.story ? { story: optimisticActiveChange.story } : undefined,
      );
      if (!isCurrent()) return { success: false };
      if (!target) {
        rollback();
        return { success: false };
      }
      const activeRow =
        trackChangesSub
          .get()
          .items.find((item) => entityRowMatchesRequest(item, activeId, optimisticActiveChange?.story)) ??
        trackChangesSub.get().items.find((item) => readEntityId(item) === activeId);
      const importedId = deriveTrackedChangeImportedId(activeRow);
      trackedChangeNavigationInFlight += 1;
      try {
        const result = await scrollTrackChangeIntoView(activeId, target, optimisticActiveChange?.story, importedId, {
          behavior: 'auto',
          shouldContinue: isCurrent,
        });
        if (!isCurrent()) return { success: false };
        if (!result.ok && result.reason !== SUPERDOC_UI_REASONS.targetNotVisible) {
          rollback();
        } else {
          if (result.ok) await restampVisibleTrackedChangeCarrierAliases(activeId);
          if (!isCurrent()) return { success: false };
          mirrorTrackedChangeFocusToHost(optimisticActiveChange);
        }
        return { success: result.ok };
      } finally {
        trackedChangeNavigationInFlight = Math.max(0, trackedChangeNavigationInFlight - 1);
        if (trackedChangeNavigationInFlight === 0) {
          if (!isCurrent()) {
            mirrorTrackedChangeFocusToHost(explicitActiveChange);
          } else if (currentHostReviewSource) {
            syncTrackedChangeFocusFromHostReviewTarget(readHostActiveReviewTarget(currentHostReviewSource));
          }
        }
      }
    } finally {
      if (optimisticActiveChange) pendingTrackChangeRevealFocuses.delete(optimisticActiveChange);
    }
  };
  const navigateAndScroll = (step: 1 | -1): Promise<ScrollIntoViewOutput> => {
    const run = navigateAndScrollNow(step);
    trackChangeNavigationTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const trackChangesDirectorySub = select((s) => computeTrackChangesDirectorySnapshot(s.selection, s.trackChanges));
  const trackChangesSnap = directorySnapshotHandle(trackChangesSub, trackChangesDirectorySub, 'trackChanges');
  const trackChanges: TrackChangesHandle = {
    get: trackChangesSnap.get,
    getSnapshot: trackChangesSnap.getSnapshot,
    subscribe: trackChangesSnap.subscribe,
    observe: trackChangesSnap.observe,
    list: () => {
      ensureTrackChangesCatalog();
      const directory = readTrackChangesDirectory();
      const source = directory.value ?? trackChangesSub.get().items;
      return presentMountedReviewDirectory(
        filterPostDecisionTrackChanges(
          projectTrackChangesItems(source),
          postDecisionTrackChangeIdsForToken(contentToken()),
        ),
        directory.status,
      );
    },
    accept: (changeId) => executeTrackDecision('accept', changeId),
    acceptAsync: (changeId) => settleTrackDecision(() => executeTrackDecision('accept', changeId)),
    reject: (changeId) => executeTrackDecision('reject', changeId),
    rejectAsync: (changeId) => settleTrackDecision(() => executeTrackDecision('reject', changeId)),
    acceptAll: () => executeTrackDecisionTarget('accept', { kind: 'all' }, null),
    acceptAllAsync: () => settleTrackDecision(() => executeTrackDecisionTarget('accept', { kind: 'all' }, null)),
    rejectAll: () => executeTrackDecisionTarget('reject', { kind: 'all' }, null),
    rejectAllAsync: () => settleTrackDecision(() => executeTrackDecisionTarget('reject', { kind: 'all' }, null)),
    next: (): string | null => navigateTrackChange(1),
    previous: (): string | null => navigateTrackChange(-1),
    navigateNext: (): Promise<ScrollIntoViewOutput> => navigateAndScroll(1),
    navigatePrevious: (): Promise<ScrollIntoViewOutput> => navigateAndScroll(-1),
    getAt: (input): TrackChangePointHit | null => {
      if (!input || typeof input !== 'object' || typeof input.x !== 'number' || typeof input.y !== 'number') {
        return null;
      }
      const hits = entityAt(input);
      if (hits.length === 0) return null;
      const items = trackChangesSub.get().items;
      let allStoryItems: readonly TrackChangesItem[] | null | undefined;
      for (const hit of hits) {
        if (hit.type !== 'trackedChange') continue;
        let candidates: readonly TrackChangesItem[];
        if (hit.story) {
          if (allStoryItems === undefined) allStoryItems = readAllStoryTrackChanges();
          if (!allStoryItems) continue;
          candidates = allStoryItems;
        } else {
          candidates = items;
        }
        const item = candidates.find((candidate) => entityRowMatchesRequest(candidate, hit.id, hit.story));
        if (item) return hit.story ? { id: item.id, item, story: hit.story } : { id: item.id, item };
      }
      return null;
    },
    setActive: (input): boolean => {
      if (input == null) {
        setExplicitActiveChange(null);
        mirrorTrackedChangeFocusToHost(null);
        recompute();
        return true;
      }
      if (!getEditor()) return false;
      const requested: ExplicitActiveChange =
        typeof input === 'string' ? { id: input } : { id: input.id, story: input.story };
      if (typeof requested.id !== 'string' || requested.id.length === 0) return false;
      const paintedEntityId = requested.id;
      if (requested.story) {
        const allStoryItems = readAllStoryTrackChanges();
        if (!allStoryItems) return false;
        const publicId =
          buildStoryScopedTrackedChangeIdContext(allStoryItems, requested.story).toPublicId(requested.id) ??
          requested.id;
        if (!allStoryItems.some((row) => entityRowMatchesRequest(row, publicId, requested.story))) return false;
        requested.id = publicId;
      } else {
        const items = readAllStoryTrackChanges() ?? trackChangesSub.get().items;
        const publicId = buildTrackedChangeIdContext(items).toPublicId(requested.id) ?? requested.id;
        const item = items.find((candidate) => readEntityId(candidate) === publicId);
        if (!item) return false;
        requested.id = publicId;
        requested.story = readEntityRequestStory(item);
      }
      if (paintedEntityId !== requested.id) requested.paintedEntityId = paintedEntityId;
      setExplicitActiveChange(requested);
      mirrorTrackedChangeFocusToHost(requested);
      recompute();
      return true;
    },
    scrollTo: async (input): Promise<WorkflowScrollResult> => {
      const doc = getDoc();
      if (!doc) {
        return {
          success: false,
          ok: false,
          reason: getEditor() ? SUPERDOC_UI_REASONS.documentApiUnavailable : SUPERDOC_UI_REASONS.notReady,
        };
      }
      const changeId = typeof input === 'string' ? input : input.id;
      const matchStory =
        typeof input === 'string' || !input.story || typeof input.story !== 'object' ? undefined : input.story;
      const requestedStory = matchStory ? readEntityRequestStory({ address: { story: matchStory } }) : undefined;
      if (typeof changeId !== 'string' || changeId.length === 0) {
        return { success: false, ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved };
      }
      queuedTrackChangeNavigationInvalidation += 1;
      trackChangeRevealInvalidation += 1;
      const requestedAtInvalidation = trackChangeRevealInvalidation;
      const loadedItems = matchStory
        ? (readAllStoryTrackChanges() ?? trackChangesSub.get().items)
        : trackChangesSub.get().items;
      const publicId = matchStory
        ? (buildStoryScopedTrackedChangeIdContext(loadedItems, matchStory).toPublicId(changeId) ?? changeId)
        : (buildTrackedChangeIdContext(loadedItems).toPublicId(changeId) ?? changeId);
      const matchingRow = matchStory
        ? loadedItems.find((item) => entityRowMatchesRequest(item, publicId, matchStory))
        : loadedItems.find((item) => readEntityId(item) === publicId);
      const story = matchStory ? requestedStory : readEntityRequestStory(matchingRow);
      const importedId = deriveTrackedChangeImportedId(matchingRow);
      const previousFocus = readReviewFocus();
      const requestedActiveChange: ExplicitActiveChange = {
        id: publicId,
        ...(story ? { story } : {}),
        ...(publicId !== changeId ? { paintedEntityId: changeId } : {}),
      };
      pendingTrackChangeRevealFocuses.add(requestedActiveChange);
      try {
        const target = await resolveEntityTarget(
          'trackChanges',
          publicId,
          loadedItems,
          story || matchStory ? { story, matchStory } : undefined,
        );
        if (trackChangeRevealInvalidation !== requestedAtInvalidation) {
          return { success: false, ok: false };
        }
        if (!target) return { success: false, ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved };
        setExplicitActiveChange(requestedActiveChange);
        const revealInvalidation = trackChangeRevealInvalidation;
        const optimisticActiveChange = explicitActiveChange;
        const optimisticRevision = explicitActiveChangeRevision;
        const isCurrent = (): boolean =>
          trackChangeRevealInvalidation === revealInvalidation &&
          explicitActiveChange === optimisticActiveChange &&
          explicitActiveChangeRevision === optimisticRevision;
        const rollback = (): void => {
          if (!isCurrent()) return;
          restoreReviewFocus(previousFocus);
          recompute();
        };
        recompute();
        trackedChangeNavigationInFlight += 1;
        try {
          const result = await scrollTrackChangeIntoView(publicId, target, story, importedId, {
            behavior: 'auto',
            shouldContinue: isCurrent,
          });
          if (!isCurrent()) return { success: false, ok: false };
          if (!result.ok && result.reason !== SUPERDOC_UI_REASONS.targetNotVisible) {
            rollback();
          } else {
            if (result.ok) await restampVisibleTrackedChangeCarrierAliases(publicId);
            if (!isCurrent()) return { success: false, ok: false };
            mirrorTrackedChangeFocusToHost(requestedActiveChange);
          }
          return result;
        } finally {
          trackedChangeNavigationInFlight = Math.max(0, trackedChangeNavigationInFlight - 1);
          if (trackedChangeNavigationInFlight === 0) {
            if (!isCurrent()) {
              mirrorTrackedChangeFocusToHost(explicitActiveChange);
            } else if (currentHostReviewSource) {
              syncTrackedChangeFocusFromHostReviewTarget(readHostActiveReviewTarget(currentHostReviewSource));
            }
          }
        }
      } finally {
        pendingTrackChangeRevealFocuses.delete(requestedActiveChange);
      }
    },
  };

  const executeTrackDecision = (
    kind: 'accept' | 'reject',
    input: string | { id: string; story?: unknown },
  ): CommandExecutionResult => {
    const { id, story } = typeof input === 'string' ? { id: input, story: undefined } : input;
    if (typeof id !== 'string' || id.length === 0) return false;
    const group = mountedReviewGroups?.groups.get(id);
    if (group)
      return mountedReviewGroups?.token === contentToken()
        ? executeTrackDecisionTarget(kind, group.target, id, story, group.permissionIds)
        : false;
    const target: LooseRecord = { kind: 'id', id, ...(story ? { story } : {}) };
    return executeTrackDecisionTarget(kind, target, id, story);
  };

  const settleTrackDecision = (run: () => CommandExecutionResult): Promise<CommandExecutionResult> => {
    pendingCommandSettlement = null;
    lastCommandSettlement = Promise.resolve(false);
    if (disposed) return Promise.resolve(false);
    const immediate = run();
    if (immediate === false) return Promise.resolve(false);
    return lastCommandSettlement;
  };

  const executeTrackDecisionTarget = (
    kind: 'accept' | 'reject',
    target: LooseRecord,
    changeId: string | null,
    story?: unknown,
    selectionChangeIds?: readonly string[],
  ): CommandExecutionResult => {
    try {
      return settleCommandExecution(callTrackDecisionTarget(kind, target, changeId, story, selectionChangeIds));
    } catch {
      return false;
    }
  };

  const callTrackDecisionTarget = (
    kind: 'accept' | 'reject',
    target: LooseRecord,
    changeId: string | null,
    story?: unknown,
    selectionChangeIds?: readonly string[],
  ): unknown => {
    if (trackedChangeDecisionsAreDisabled()) return false;
    const doc = getDoc();
    const tcApi = doc?.trackChanges as LooseRecord | undefined;
    const isAllTarget = target.kind === 'all' || target.scope === 'all';
    const isRangeTarget = target.kind === 'range';
    const isMultiIdTarget = target.kind === 'ids';
    const permissionIds = isAllTarget
      ? []
      : (selectionChangeIds ??
        (isMultiIdTarget && Array.isArray(target.ids)
          ? target.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
          : changeId
            ? [changeId]
            : []));
    if (permissionIds.length > 0 && trackedChangeDecisionPermissionReason(kind, permissionIds)) return false;
    const bulkBlocked = bulkTrackDecisionBlockedReason({ kind, scope: isAllTarget ? 'all' : 'id' }, tcApi);
    if (bulkBlocked) return false;
    if (firstPartyCommandDoc) {
      const readHandles = hostMethod(getHost(), 'getHandles');
      const handles = safeCall<unknown>(readHandles ?? undefined, null);
      const decide = hostMethod(isPlainObject(handles) ? handles.trackChanges : undefined, 'decide');
      return decide ? decide({ decision: kind, target }) : false;
    }
    const legacyName = isAllTarget ? `${kind}All` : kind;
    const op =
      !isRangeTarget && !isMultiIdTarget && !target.side && !story && tcApi && typeof tcApi[legacyName] === 'function'
        ? (tcApi[legacyName] as AnyFn)
        : null;
    const decide = tcApi && typeof tcApi.decide === 'function' ? (tcApi.decide as AnyFn) : null;
    if (!op && !decide) return false;
    return op
      ? op.call(tcApi, changeId ?? {})
      : decide!.call(tcApi, {
          decision: kind,
          target,
        });
  };

  const {
    handle: contentControls,
    clearHighlight: clearContentControlHighlight,
    clearClickListeners: clearContentControlClickListeners,
  } = createContentControlsHandle({
    superdoc,
    select: sliceHandle,
    snapshotHandle,
    leasedDirectorySnapshot: (passive, directory) => directorySnapshotHandle(passive, directory, 'contentControls'),
    directoryLeaseHeld: () => directoryLeaseCounts.contentControls > 0,
    acquireActivePath: () => {
      activeContentControlObservers += 1;
      scheduleAsyncRefresh();
      return () => {
        activeContentControlObservers -= 1;
      };
    },
    demandCatalog: () => demandHeavyDocRead('contentControls'),
    isDisposed: () => disposed,
    currentEditor: getEditor,
    currentHost: getHost,
    documentContentControls: () => getDoc()?.contentControls,
    rectOf: (target) => viewport.getRect({ target }),
    scrollIntoView: scrollTargetIntoView,
    applySelection: (target) => selection.apply(target),
    activateChrome: activateContentControlChrome,
    onDocumentReset: (hook) => documentResetHooks.push(hook),
    onDestroy: (detach) => detachers.push(detach),
  });

  const fontsSub = sliceHandle((s) => s.fonts);
  const fontsSnap = snapshotHandle(fontsSub);
  const fonts: FontsHandle = {
    get: fontsSnap.get,
    getSnapshot: fontsSnap.getSnapshot,
    subscribe: fontsSnap.subscribe,
    observe: fontsSnap.observe,
    getFamilyOptions: () => state.fonts.options,
    getSizeOptions: () => state.fonts.sizeOptions,
  };

  const history: HistoryHandle = snapshotHandle(sliceHandle((s) => s.history));

  const zoomSub = sliceHandle((s) => s.zoom);
  const zoomSnap = snapshotHandle(zoomSub);
  const zoom: ZoomHandle = {
    get: zoomSnap.get,
    getSnapshot: zoomSnap.getSnapshot,
    subscribe: zoomSnap.subscribe,
    observe: zoomSnap.observe,
    set: (value) => {
      if (typeof superdoc?.setZoom === 'function') {
        try {
          superdoc.setZoom(value);
          recompute();
        } catch {}
      }
    },
    setMode: (mode) => {
      if (typeof superdoc?.setZoomMode === 'function') {
        try {
          superdoc.setZoomMode(mode);
          recompute();
        } catch {}
      }
    },
  };

  const documentSub = sliceHandle((s) => s.document);
  const documentSnap = snapshotHandle(documentSub);
  const documentHandle: DocumentHandle = {
    get: documentSnap.get,
    getSnapshot: documentSnap.getSnapshot,
    subscribe: documentSnap.subscribe,
    observe: documentSnap.observe,
    setMode: (mode) => {
      if (typeof superdoc?.setDocumentMode === 'function') {
        try {
          superdoc.setDocumentMode(mode);
          recompute();
        } catch {}
      }
    },
    export: (input) => {
      if (typeof superdoc?.export === 'function') {
        try {
          return Promise.resolve(superdoc.export(input));
        } catch {
          return undefined;
        }
      }
      return undefined;
    },
    getText: () => {
      const doc = getDoc();
      const getText = hostMethod(doc, 'getText');
      const result = safeCall<unknown>(getText ? () => getText({}) : undefined, null);
      if (typeof result === 'string') return result;
      if (isPlainObject(result) && typeof result.text === 'string') {
        return result.text;
      }
      return null;
    },
    replaceDocument: async (file) => {
      const host = options.superdoc;
      if (typeof host.replaceDocument !== 'function') {
        return { ok: false, reason: SUPERDOC_UI_REASONS.operationUnavailable };
      }
      return host.replaceDocument(file);
    },
    replaceFile: (file: File | Blob | ArrayBuffer | Uint8Array) => {
      const op = superdoc?.replaceFile ?? superdoc?.loadDocument ?? superdoc?.reload;
      if (typeof op === 'function') {
        try {
          return Promise.resolve(op.call(superdoc, file));
        } catch {
          return undefined;
        }
      }
      return undefined;
    },
    onChange: (listener) => {
      if (disposed) return () => {};
      documentChangeListeners.add(listener);
      return () => documentChangeListeners.delete(listener);
    },
    getVersion: () => {
      const { getDocumentVersion } = savedPoint();
      const version = getDocumentVersion ? safeCall<unknown>(() => getDocumentVersion(), null) : null;
      return typeof version === 'string' ? (version as DocumentVersion) : null;
    },
    markClean: (version) => {
      const { markSaved } = savedPoint();
      if (!markSaved) return { ok: false, reason: 'unavailable' };
      const result = safeCall<unknown>(() => markSaved(version), null);
      return isPlainObject(result) && result.ok === true
        ? { ok: true }
        : {
            ok: false,
            reason: isPlainObject(result) && result.reason === 'document-changed' ? 'document-changed' : 'unavailable',
          };
    },
  };

  interface GeometryObserver {
    schedule: () => void;
    detach: (() => void) | null;
    boundHost: LooseRecord | null;
  }

  const geometryObservers = new Set<GeometryObserver>();
  let geometryReleaseScheduled = false;

  const bindGeometryObserver = (entry: GeometryObserver): void => {
    const host = getHost();
    if (typeof host?.observeGeometry !== 'function') return;
    const ownerDocument = resolveVisibleHost()?.ownerDocument;
    const onScroll = ({ target }: Event): void => {
      if (target instanceof Node && target.contains(resolveVisibleHost())) entry.schedule();
    };
    safeCall(() => {
      const off = hostMethod(host, 'observeGeometry')?.(entry.schedule);
      ownerDocument?.addEventListener('scroll', onScroll, true);
      entry.boundHost = host;
      entry.detach = () => {
        ownerDocument?.removeEventListener('scroll', onScroll, true);
        if (typeof off === 'function') off();
      };
    }, null);
  };

  const detachGeometryObserver = (entry: GeometryObserver): void => {
    if (entry.detach) {
      try {
        entry.detach();
      } catch {}
      entry.detach = null;
    }
    entry.boundHost = null;
  };

  const releaseGeometryObserversIfStillHostless = (): void => {
    geometryReleaseScheduled = false;
    if (disposed || getHost()) return;
    for (const entry of geometryObservers) detachGeometryObserver(entry);
  };

  const scheduleGeometryRelease = (): void => {
    if (geometryReleaseScheduled) return;
    geometryReleaseScheduled = true;
    void Promise.resolve().then(releaseGeometryObserversIfStillHostless);
  };

  const rebindGeometryObservers = (): void => {
    const host = getHost();
    if (!host) {
      scheduleGeometryRelease();
      return;
    }
    for (const entry of geometryObservers) {
      if (entry.boundHost === host) continue;
      detachGeometryObserver(entry);
      bindGeometryObserver(entry);
      entry.schedule();
    }
  };

  activeEditorResetHooks.push(rebindGeometryObservers);

  const knownTrackedChangeMoveSide = (id: string): TrackedChangeMoveSide | null => {
    const directory = asyncReads.get('trackChanges');
    const directoryRows = directory?.hasSettled && Array.isArray(directory.value) ? directory.value : null;
    return (
      (directoryRows && trackedChangeMoveSidesById(directoryRows).get(id)) ??
      trackedChangeMoveSidesById(state.trackChanges.items).get(id) ??
      null
    );
  };

  const resolveEntityGeometryTarget = (address: LooseRecord): { target: unknown } | { reason: string } => {
    const comment = address.entityType === 'comment';
    const get = hostMethod(comment ? getDoc()?.comments : getDoc()?.trackChanges, 'get');
    if (!get) return { reason: 'unavailable' };
    const id = address.entityId as string;
    const story = comment ? undefined : readEntityRequestStory({ address });
    const moveSide = comment ? null : knownTrackedChangeMoveSide(id);
    const input = comment ? { commentId: id } : { id: moveSide?.canonicalId ?? id, ...(story ? { story } : {}) };
    const { value, status } = readAsync<unknown>(
      `${address.entityType}:geometry:${id}:${storyLocatorSignature(story ?? null)}`,
      localContentToken(),
      () =>
        Promise.resolve()
          .then(() => get(input))
          .catch(() => null),
      (info) => {
        const target = (
          moveSide ? readMoveSideTarget(readEntityTarget(info), moveSide.side) : readEntityTarget(info)
        ) as LooseRecord | null;
        if (!target || !Array.isArray(target.segments) || target.segments.length === 0) return null;
        const navigationAnchorOnly =
          !comment &&
          (target.segments as Array<{ range?: { start?: unknown; end?: unknown } }>).every(
            (segment) => segment.range?.start === segment.range?.end,
          );
        if (navigationAnchorOnly) return null;
        return story && !target.story ? { ...target, story } : target;
      },
    );
    if (status !== 'ready') return { reason: 'not-ready' };
    return value ? { target: value } : { reason: 'unresolved' };
  };

  type HostVisuals = {
    highlight(id: string, options?: unknown): ReturnType<DecorationsHandle['highlight']>;
    generation(): number;
  };
  type DecorationOwnership = { visuals: HostVisuals; generation: number };
  const liveDecorations = new Map<ReturnType<DecorationsHandle['highlight']>, DecorationOwnership>();
  const decorationOwnerForProvider = (providerId: string): { id: string; data?: unknown } | null => {
    const owner = (currentHostVisuals() as { providerOwner?: (id: string) => unknown } | null)?.providerOwner?.(
      providerId,
    );
    return isPlainObject(owner) && typeof owner.id === 'string' ? (owner as { id: string; data?: unknown }) : null;
  };
  const currentHostVisuals = (): HostVisuals | null => (getEditor()?.visuals as HostVisuals | null | undefined) ?? null;
  const decorationListeners = new Set<(event: DecorationPointerEvent) => void>();
  let detachDecorationPointer: (() => void) | null = null;
  let hoveredDecorations: ReadonlyArray<{ id: string; data?: DecorationPointerEvent['data'] }> = [];
  let lastPointer = { clientX: 0, clientY: 0 };
  const decorationIdsAt = (x: number, y: number): string[] => {
    const point = pointHitElements(x, y);
    if (!point) return [];
    const ids = new Set<string>();
    for (const element of point.elements) {
      for (const provider of collectDecorationProvidersFromChain(element, point.container)) {
        const owner = decorationOwnerForProvider(provider);
        if (owner) ids.add(owner.id);
      }
    }
    return [...ids];
  };
  const decorationData = (id: string): DecorationPointerEvent['data'] | undefined => {
    const owner = (
      currentHostVisuals() as { ownerById?: (id: string) => { data?: unknown } | null } | null
    )?.ownerById?.(id);
    return isPlainObject(owner?.data) ? (owner!.data as DecorationPointerEvent['data']) : undefined;
  };
  const emitDecorationEvent = (
    type: DecorationPointerEvent['type'],
    decoration: { id: string; data?: DecorationPointerEvent['data'] },
    point: { clientX: number; clientY: number },
  ): void => {
    const payload: DecorationPointerEvent = {
      type,
      id: decoration.id,
      ...(decoration.data ? { data: decoration.data } : {}),
      clientX: point.clientX,
      clientY: point.clientY,
    };
    for (const listener of Array.from(decorationListeners)) safeCall(() => listener(payload), undefined);
  };
  const leaveHoveredDecorations = (onlyId?: string): void => {
    const leaving = hoveredDecorations.filter((decoration) => onlyId === undefined || decoration.id === onlyId);
    hoveredDecorations = hoveredDecorations.filter((decoration) => !leaving.includes(decoration));
    for (const decoration of leaving) emitDecorationEvent('hover-leave', decoration, lastPointer);
  };
  const attachDecorationPointer = (): void => {
    if (detachDecorationPointer || decorationListeners.size === 0) return;
    const host = resolveVisibleHost();
    if (!host) return;
    const onClick = (event: MouseEvent): void => {
      for (const id of decorationIdsAt(event.clientX, event.clientY)) {
        emitDecorationEvent('click', { id, data: decorationData(id) }, event);
      }
    };
    const onMove = (event: MouseEvent): void => {
      lastPointer = { clientX: event.clientX, clientY: event.clientY };
      const nextIds = decorationIdsAt(event.clientX, event.clientY);
      const leaving = hoveredDecorations.filter((decoration) => !nextIds.includes(decoration.id));
      const kept = hoveredDecorations.filter((decoration) => nextIds.includes(decoration.id));
      const entering = nextIds
        .filter((id) => !kept.some((decoration) => decoration.id === id))
        .map((id) => ({ id, data: decorationData(id) }));
      hoveredDecorations = [...kept, ...entering];
      for (const decoration of leaving) emitDecorationEvent('hover-leave', decoration, event);
      for (const decoration of entering) emitDecorationEvent('hover-enter', decoration, event);
    };
    const onLeave = (event: MouseEvent): void => {
      lastPointer = { clientX: event.clientX, clientY: event.clientY };
      leaveHoveredDecorations();
    };
    host.addEventListener('click', onClick);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);
    detachDecorationPointer = () => {
      host.removeEventListener('click', onClick);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      leaveHoveredDecorations();
      detachDecorationPointer = null;
    };
  };
  const subscribeDecorationPointer = (listener: (event: DecorationPointerEvent) => void): (() => void) => {
    if (disposed) throw new Error('ui.decorations.subscribe called on a destroyed UI controller.');
    decorationListeners.add(listener);
    attachDecorationPointer();
    return () => {
      decorationListeners.delete(listener);
      if (decorationListeners.size === 0) detachDecorationPointer?.();
    };
  };
  documentResetHooks.push(() => {
    leaveHoveredDecorations();
    const current = currentHostVisuals();
    for (const [handle, owner] of Array.from(liveDecorations)) {
      if (owner.visuals !== current || owner.generation !== current.generation()) handle.dispose();
    }
  });
  activeEditorResetHooks.push(() => {
    detachDecorationPointer?.();
    attachDecorationPointer();
  });

  const createDecorationsHandle = (track?: (handle: { dispose(): void }) => void): DecorationsHandle => ({
    subscribe: (listener) => {
      const unsubscribe = subscribeDecorationPointer(listener);
      track?.({ dispose: unsubscribe });
      return unsubscribe;
    },
    highlight: (id, options) => {
      if (disposed) throw new Error('ui.decorations.highlight called on a destroyed UI controller.');
      const visuals = currentHostVisuals();
      if (!visuals) throw new Error('ui.decorations.highlight requires a ready document.');
      const inner = visuals.highlight(id, options);
      let handleDisposed = false;
      const handle: ReturnType<DecorationsHandle['highlight']> = {
        id: inner.id,
        replace: (targets) => inner.replace(targets),
        add: (targets) => inner.add(targets),
        clear: () => {
          if (handleDisposed) return;
          inner.clear();
          leaveHoveredDecorations(inner.id);
        },
        invalidate: () => inner.invalidate(),
        dispose: () => {
          if (handleDisposed) return;
          handleDisposed = true;
          liveDecorations.delete(handle);
          inner.dispose();
          leaveHoveredDecorations(inner.id);
        },
      };
      liveDecorations.set(handle, { visuals, generation: visuals.generation() });
      track?.(handle);
      return handle;
    },
  });
  const decorations = createDecorationsHandle();

  const viewport: ViewportHandle = {
    getRects: async (input) => {
      const initialHost = getHost();
      let geometryRevision = 0;
      let unsubscribe: unknown;
      let observationFailed = false;
      try {
        unsubscribe =
          typeof initialHost?.observeGeometry === 'function'
            ? initialHost.observeGeometry(() => {
                geometryRevision++;
              })
            : undefined;
      } catch {
        observationFailed = true;
      }
      const generation = (): string | null => {
        if (observationFailed) return null;
        const host = getHost();
        const metrics = typeof host?.getPageMetricsSnapshot === 'function' ? host.getPageMetricsSnapshot() : null;
        const localRevision =
          typeof host?.getLocalMutationRevision === 'function' ? host.getLocalMutationRevision() : null;
        const relative = input.relativeTo?.getBoundingClientRect();
        return JSON.stringify([
          contentToken(),
          host === initialHost,
          localRevision,
          metrics?.documentId,
          metrics?.renderEpoch,
          metrics?.layoutGeneration,
          geometryRevision,
          relative?.left,
          relative?.top,
          relative?.width,
          relative?.height,
        ]);
      };
      try {
        return await readViewportBatch(
          input,
          (target) => viewport.getRect({ target, relativeTo: input.relativeTo }),
          generation,
          () => disposed,
        );
      } finally {
        if (typeof unsubscribe === 'function') safeCall(() => unsubscribe(), undefined);
      }
    },
    getRect: (input: ViewportGetRectInput): ViewportRectResult => {
      const requested = input.target as LooseRecord | undefined;
      if (
        requested?.kind === 'entity' &&
        (requested.entityType === 'trackedChange' || requested.entityType === 'comment') &&
        typeof requested.entityId === 'string'
      ) {
        const resolved = resolveEntityGeometryTarget(requested);
        if ('reason' in resolved) return rectFailure(resolved.reason);
        return viewport.getRect({
          target: resolved.target as ViewportGetRectInput['target'],
          relativeTo: input.relativeTo,
        });
      }
      const host = getHost();
      const getTargetRects = host?.getTargetRects;
      if (typeof getTargetRects === 'function') {
        const res = safeCall<LooseRecord | null>(() => getTargetRects.call(host, { target: input.target }), null);
        if (res && typeof res === 'object') {
          if (res.success === true && Array.isArray(res.rects)) {
            const rects = (res.rects as unknown[]).filter((r): r is ViewportRect => r != null && typeof r === 'object');
            return relativizeRects(rectResult(rects), input.relativeTo);
          }
          return rectFailure(typeof res.reason === 'string' ? res.reason : 'unresolved');
        }
        return rectFailure('unresolved');
      }
      return rectFailure('unavailable');
    },
    observe: (listener: () => void): (() => void) => {
      if (disposed) return () => {};
      let frame = 0;
      const schedule = (): void => {
        if (disposed || frame) return;
        if (typeof requestAnimationFrame !== 'function') {
          listener();
          return;
        }
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!disposed) listener();
        });
      };
      const sub = select((s) => ({ ready: s.ready, selection: s.selection, zoom: s.zoom }));
      const unsubscribe = sub.subscribe(schedule);
      const entry: GeometryObserver = { schedule, detach: null, boundHost: null };
      bindGeometryObserver(entry);
      geometryObservers.add(entry);
      return () => {
        geometryObservers.delete(entry);
        detachGeometryObserver(entry);
        if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
        safeCall(unsubscribe, null);
      };
    },
    getHost: (): HTMLElement | null => resolveVisibleHost(),
    entityAt,
    contextAt,
    positionAt,
    scrollIntoView: async (input: ScrollIntoViewInput): Promise<ScrollIntoViewOutput> => {
      const rawTarget = input?.target;
      if (!rawTarget) return { success: false };

      let target: unknown | null = null;
      if (rawTarget.kind === 'entity' && rawTarget.entityType === 'footnote') {
        target = rawTarget;
      } else if (rawTarget.kind === 'entity') {
        const namespace = rawTarget.entityType === 'comment' ? 'comments' : 'trackChanges';
        const items = namespace === 'comments' ? commentsSub.get().items : trackChangesSub.get().items;
        const request =
          rawTarget.entityType === 'trackedChange' && rawTarget.story ? { story: rawTarget.story } : undefined;
        target = await resolveEntityTarget(namespace, rawTarget.entityId, items, request);
      } else {
        const asTarget = rawTarget as TextTarget;
        const asAddress = rawTarget as TextAddress;
        const segments =
          Array.isArray(asTarget.segments) && asTarget.segments.length > 0
            ? asTarget.segments
            : asAddress.blockId && asAddress.range
              ? [{ blockId: asAddress.blockId, range: asAddress.range }]
              : null;
        if (segments) {
          const story = (rawTarget as TextTarget | TextAddress).story;
          target = {
            kind: 'text',
            segments,
            ...(asTarget.coordinateSpace ? { coordinateSpace: asTarget.coordinateSpace } : {}),
            story: story ?? { kind: 'story', storyType: 'body' },
          };
        }
      }

      if (!target) return { success: false };
      const result = await scrollTargetIntoView(target, {
        block: input.block ?? 'center',
        behavior: input.behavior ?? 'smooth',
      });
      return { success: result.ok };
    },
  };

  const readMetadataResolvedTarget = (resolved: unknown): unknown | null => {
    const record = readRecord(resolved) ?? null;
    const target = record?.target;
    return readNullableRecord(target);
  };

  const metadataResolveKey = (id: string): string => `metadata:resolve:${id}`;

  const localContentToken = (): string => {
    const host = getHost();
    const localRevision = safeCall<unknown>(() => hostMethod(host, 'getLocalMutationRevision')?.(), null);
    return `${contentToken()}|local:${typeof localRevision === 'number' ? localRevision : 'unknown'}`;
  };

  const resolveMetadataTarget = (id: string): unknown | null => {
    const doc = getDoc();
    const resolveMetadata = hostMethod(doc?.metadata, 'resolve');
    if (!resolveMetadata) return null;
    const { value, status } = readAsync<unknown>(
      metadataResolveKey(id),
      localContentToken(),
      () => resolveMetadata({ id }),
      readMetadataResolvedTarget,
    );
    return status === 'ready' ? value : null;
  };

  const resolveMetadataTargetAsync = async (id: string): Promise<unknown | null> => {
    const doc = getDoc();
    const resolveMetadata = hostMethod(doc?.metadata, 'resolve');
    if (!resolveMetadata) return null;
    try {
      const token = localContentToken();
      const resolved = await Promise.resolve(resolveMetadata({ id }));
      if (token !== localContentToken()) return null;
      const target = readMetadataResolvedTarget(resolved);
      seedAsyncRead(metadataResolveKey(id), token, target);
      return target;
    } catch {
      return null;
    }
  };

  const metadata: MetadataHandle = {
    getRect: (input): ViewportRectResult & { success: boolean; rect?: ViewportRect } => {
      const doc = getDoc();
      if (!hostMethod(doc?.metadata, 'resolve')) {
        return rectFailure('unavailable') as ViewportRectResult & { success: boolean; rect?: ViewportRect };
      }
      const target = resolveMetadataTarget(input.id);
      if (!target) {
        return rectFailure('unresolved') as ViewportRectResult & { success: boolean; rect?: ViewportRect };
      }
      return viewport.getRect({ target: target as ViewportGetRectInput['target'] }) as ViewportRectResult & {
        success: boolean;
        rect?: ViewportRect;
      };
    },
    scrollIntoView: async (input): Promise<ScrollIntoViewOutput> => {
      const target = await resolveMetadataTargetAsync(input.id);
      if (!target) return { success: false };
      const result = await scrollTargetIntoView(target, { block: input.block, behavior: input.behavior });
      return { success: result.ok };
    },
  };

  const EMPTY_TABLE_CONTEXT: TableContextInfo = {
    inTable: false,
    tableNodeId: null,
    rowIndex: null,
    columnIndex: null,
    cellNodeId: null,
    rows: null,
    columns: null,
    status: 'ready',
    cellRange: null,
    tableSelection: null,
  };
  const publicTableContext = (snapshot: LooseRecord | null): TableContextInfo => {
    const status: SliceStatus =
      snapshot?.status === 'pending' || snapshot?.status === 'stale' ? snapshot.status : 'ready';
    if (!snapshot || snapshot.inTable !== true || status !== 'ready') return { ...EMPTY_TABLE_CONTEXT, status };
    const table = snapshot.table as LooseRecord | undefined;
    const row = snapshot.row as LooseRecord | undefined;
    const column = snapshot.column as LooseRecord | undefined;
    const cell = snapshot.cell as LooseRecord | undefined;
    if (typeof table?.nodeId !== 'string') return { ...EMPTY_TABLE_CONTEXT, status };
    return {
      inTable: true,
      status,
      tableNodeId: table.nodeId,
      rowIndex: typeof row?.index === 'number' ? row.index : null,
      columnIndex: typeof column?.index === 'number' ? column.index : null,
      cellNodeId: typeof cell?.nodeId === 'string' ? cell.nodeId : null,
      rows: typeof table.rows === 'number' ? table.rows : null,
      columns: typeof table.columns === 'number' ? table.columns : null,
      cellRange: readMergeRange(snapshot.cellRange as LooseRecord | undefined),
      tableSelection: (snapshot.tableSelection as SelectionInfo['tableSelection']) ?? null,
    };
  };
  const tables: TablesHandle = {
    getContext: () => publicTableContext(readHostTableContext()),
    getContextAsync: async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const token = selectionReadToken();
        const editor = getEditor(),
          doc = editor?.doc,
          content = contentToken(),
          mode = readDocumentMode();
        const host = getHost();
        const read = host?.getTableContextAsync;
        if (typeof read !== 'function') return publicTableContext(readHostTableContext());
        let snapshot: LooseRecord | null = null;
        try {
          snapshot = await read.call(host);
        } catch {
          return { ...EMPTY_TABLE_CONTEXT, status: 'pending' };
        }
        if (disposed) return { ...EMPTY_TABLE_CONTEXT, status: 'pending' };
        if (
          host !== getHost() ||
          editor !== getEditor() ||
          doc !== getEditor()?.doc ||
          content !== contentToken() ||
          mode !== readDocumentMode()
        )
          continue;
        const context = publicTableContext(snapshot);
        if (context.status === 'stale') continue;
        if (token !== selectionReadToken()) {
          const appliedSnapshot = readHostTableContext();
          if (appliedSnapshot?.status !== 'ready') continue;
          const applied = publicTableContext(appliedSnapshot);
          if (
            context.status !== 'ready' ||
            applied.status !== 'ready' ||
            JSON.stringify(context) !== JSON.stringify(applied)
          )
            continue;
        }
        return context;
      }
      return { ...EMPTY_TABLE_CONTEXT, status: 'stale' };
    },
    isInTable: (): boolean => resolveTableContext() != null,
  };

  const {
    handle: search,
    scheduleRefresh: scheduleSearchRefresh,
    stopRefresh: stopSearchRefresh,
    clearListeners: clearSearchListeners,
    invalidateInFlightRequests: invalidateInFlightSearchRequests,
  } = createSearchHandle({
    editCommandSearch: () => getEditCommands()?.search,
    editCommandState: readEditCommandStateEntry,
    snapshotHandle,
    isDisposed: () => disposed,
    onDocumentReset: (hook) => documentResetHooks.push(hook),
    onDocumentModeChange: (hook) => documentModeChangeHooks.push(hook),
  });
  scheduleActiveSearchRefresh = scheduleSearchRefresh;

  const styles = createStylesHandle({
    reads: styleReads,
    select: sliceHandle,
    snapshotHandle,
    currentSelection: () => state.selection,
    isDisposed: () => disposed,
    getDoc,
    contentToken,
    demandHeavyDocRead: (key) => {
      coldAsyncReadDeferrals.set(`${key}\u0000${contentToken()}`, 'released');
      demandHeavyDocRead(key);
    },
    readAsyncEntry: (key) => asyncReads.get(key),
    readDocumentMode,
    readHostSelectionSnapshot,
    readSelectionInfoFresh: () => readSelectionInfoFresh(),
    settleWorkflowReceipt,
  });

  const openWatermarkSurface = internalSurfaceOpenerOf(superdoc) ?? hostMethod(superdoc, 'openSurface');
  const watermark = createWatermarkController({
    getEditor: getEditor as Parameters<typeof createWatermarkController>[0]['getEditor'],
    getMode: readDocumentMode,
    getFonts: () => fonts.getFamilyOptions(),
    getContainer: () => (superdoc.element ?? null) as HTMLElement | null,
    getStrings: () => superDocI18nOf(superdoc),
    openSurface: openWatermarkSurface ? (request) => openWatermarkSurface(request) as SurfaceHandle : null,
    createSurfaceRuntime: internalWatermarkSurfaceOf(superdoc) ?? null,
  });
  documentResetHooks.push(watermark.close);
  documentModeChangeHooks.push(watermark.close);

  const createScope = (): SuperDocUIScope => {
    const scopeUnsubs: Array<() => void> = [];
    return {
      decorations: createDecorationsHandle((handle) => scopeUnsubs.push(() => handle.dispose())),
      document: {
        onChange: (listener) => {
          const unsub = documentHandle.onChange(listener);
          scopeUnsubs.push(unsub);
          return unsub;
        },
      },
      select: (selector, equality) => {
        const sub = select(selector, equality);
        return {
          get: sub.get,
          subscribe: (cb) => {
            const unsub = sub.subscribe(cb);
            scopeUnsubs.push(unsub);
            return unsub;
          },
        };
      },
      dispose: () => {
        for (const unsub of scopeUnsubs.splice(0)) unsub();
      },
    };
  };

  const destroy = (): void => {
    for (const request of pendingListRequests) request.cancel('ui-destroy');
    if (disposed || imageSelectionEnded) return;
    imageSelectionEnded = true;
    recompute('image-selection-destroy');
    detachImageSelection?.();
    detachImageSelection = null;
    for (const lease of externalToolbarLeases) lease.release?.();
    externalToolbarLeases.clear();
    watermark.destroy();
    clearContentControlHighlight();
    for (const handle of Array.from(liveDecorations.keys())) handle.dispose();
    detachDecorationPointer?.();
    decorationListeners.clear();
    disposed = true;
    cancelFrameRecompute();
    cancelPostFrameRecompute();
    stopSearchRefresh();
    releaseSharedUiTrackedChangesCatalog(uiTrackedChangesCatalogHost, uiTrackedChangesCatalogState);
    if (controllerRef) releaseControllerRegistries(controllerRef);
    if (foregroundAsyncRetryTimer) {
      clearTimeout(foregroundAsyncRetryTimer);
      foregroundAsyncRetryTimer = null;
    }
    asyncReadCache.cancelFailureRetry();
    if (pendingEffectiveInlineRead?.timer) {
      clearTimeout(pendingEffectiveInlineRead.timer);
      pendingEffectiveInlineRead.timer = null;
    }
    pendingEffectiveInlineRead = null;
    if (typingContentInvalidationTimer) {
      clearTimeout(typingContentInvalidationTimer);
      typingContentInvalidationTimer = null;
    }
    heavyReadGate.dispose();
    coldAsyncReadDeferrals.clear();
    for (const detach of detachers.splice(0)) detach();
    if (detachHostSelection) detachHostSelection();
    detachHostSelection = null;
    currentHostSelectionSource = null;
    if (detachEditCommands) detachEditCommands();
    detachEditCommands = null;
    currentEditCommandsSource = null;
    if (detachV2ReviewWindow) detachV2ReviewWindow();
    detachV2ReviewWindow = null;
    currentV2ReviewWindowSource = null;
    if (detachHostReview) detachHostReview();
    detachHostReview = null;
    currentHostReviewSource = null;
    if (detachHostEvents) detachHostEvents();
    detachHostEvents = null;
    currentHostEventsSource = null;
    if (detachDocumentSelection) detachDocumentSelection();
    detachDocumentSelection = null;
    currentDocumentSelectionSource = null;
    for (const entry of geometryObservers) detachGeometryObserver(entry);
    geometryObservers.clear();
    listeners.clear();
    clearSearchListeners();
    painterCaptureEpoch += 1;
    painterSingleApplication = null;
    painterCommandDoc = null;
    painterModeListeners.clear();
    documentChangeListeners.clear();
    clearContentControlClickListeners();
    invalidateInFlightSearchRequests();
    customCommands.clear();
  };

  const controller: SuperDocUI = {
    select,
    get state() {
      return state;
    },
    selection,
    commands,
    toolbar,
    comments,
    trackChanges,
    contentControls,
    bookmarks,
    fonts,
    zoom,
    history,
    document: documentHandle,
    viewport,
    decorations,
    metadata,
    tables,
    search,
    contextMenu,
    watermark,
    styles,
    formatPainter: {
      setPointerSelecting(flag: boolean) {
        if (disposed) return;
        painter = { ...painter, pointerSelecting: flag };
      },
      notifyPointerUp() {
        if (disposed) return Promise.resolve(false);
        painter = { ...painter, pointerSelecting: false };
        return startPainterApplication();
      },
      setKeyboardSelecting(flag: boolean) {
        if (disposed) return;
        painter = { ...painter, keyboardSelecting: flag };
      },
      notifyKeyUp() {
        if (disposed) return Promise.resolve(false);
        painter = { ...painter, keyboardSelecting: false };
        return startPainterApplication();
      },
      whenSettled: () => painterSettlement,
      cancel() {
        if (disposed) return;
        exitFormatPainter();
      },
      onModeChange(cb: (mode: FormatPainterMode) => void) {
        if (disposed) return () => {};
        painterModeListeners.add(cb);
        return () => painterModeListeners.delete(cb);
      },
    } satisfies FormatPainterHandle,
    createScope,
    destroy,
  };
  controllerRef = controller;
  firstPartyCommandExecutors.set(controller, executeFirstPartyCommandAsync);
  firstPartyPageNumberReaders.set(controller, readPageNumbers);
  syncImageSelectionSource();
  if (imageSelectionSource) recompute('image-selection-initial');
  return controller;
}
