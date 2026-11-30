import { placeInlineDrawings } from './place-inline-drawings.js';
import {
  areValidPageCheckpointDependencyClasses,
  cloneColumnLayout,
  collectSectionBoundaryFillerBlockIds,
  columnRenderLayoutsEqual,
  doesFlowBlockProduceLayoutFragment,
  formatSectionPageNumberText,
  getColumnGeometry,
  getColumnWidth,
  getColumnX,
  isValidNonFlowingPageRelativeAnchorDependencyProof,
  isPageRelativeAnchor,
  normalizeColumnLayout,
  rescaleColumnWidths,
  resolveColumnCount,
} from '@superdoc/contracts';
import {
  prepareCanonicalPaginationSource,
  createPreparedPaginationSuffix,
  readCanonicalPaginationTextSource,
  canonicalPaginationSourceContainsCrossReferences,
} from '@superdoc/layout-engine/internal-source-preparation';
import type {
  NonFlowingPageRelativeAnchorDependencyProof,
  PageCheckpointDependencyClass,
  FlowBlock,
  FootnotePageLedger,
  Fragment,
  Layout,
  LayoutBlockResumeCheckpoint,
  Measure,
  Page,
  HeaderFooterLayout,
  SectionMetadata,
  ParagraphBlock,
  ParagraphMeasure,
  TableMeasure,
  ColumnLayout,
  SectionBreakBlock,
  NormalizedColumnLayout,
  PageNumberChapterSeparator,
  PageNumberFormat,
  ParagraphLineRegion,
  DrawingBlock,
  ListBlock,
  TableBlock,
} from '@superdoc/contracts';
import {
  DEFAULT_FONT_MEASURE_CONTEXT,
  type FontMeasureCapabilities,
  type FontMeasureContext,
} from '@superdoc/font-system';
import {
  layoutDocument,
  layoutDocumentCooperatively,
  createLayoutDocumentContinuation,
  type LayoutContinuationBatch,
  type LayoutContinuationResume,
  findLineIndexForRunOrdinal,
  findKeepNextChainStart,
  isOutOfFlowDrawing,
  type LayoutOptions,
  type HeaderFooterConstraints,
  computeDisplayPageNumber,
  resolvePageNumberTokens,
  resolvePageNumberTokensCooperatively,
  checkpointLayoutExecution,
  throwIfLayoutExecutionAborted,
  type LayoutExecutionCheckpoint,
  type LayoutExecutionControl,
  type NumberingContext,
  buildChapterContextByPage,
  buildChapterContextByPageCooperatively,
  type ChapterPageInfo,
  computeDisplayPageNumberCooperatively,
  normalizeChapterMarkerText,
  SEMANTIC_PAGE_HEIGHT_PX,
  SINGLE_COLUMN_DEFAULT,
  maxFootnoteBand,
  resolveTableFrame,
  generateFragmentMetadata,
  readTableLayoutResumeCheckpoints,
  writeTableLayoutResume,
  writeTableLayoutResumeCheckpoints,
  type TableLayoutResumeCheckpoint,
} from '@superdoc/layout-engine';
import { clearRemeasureTextCaches, remeasureParagraph } from './remeasure';
import { computeDirtyRegions } from './diff';
import {
  analyzeTableLayoutLocality,
  tableFragmentIsStableSuffix,
  tableFragmentTouchesAffectedRows,
  type TableLayoutLocality,
} from './table-layout-locality';
import { MeasureCache, hashMeasureContent } from './cache';
import { retainUnchangedFootnoteBand } from './retained-footnote-band';
import {
  layoutHeaderFooterWithCache,
  HeaderFooterLayoutCache,
  type HeaderFooterBatch,
  type HeaderFooterLayoutExecution,
  type PageResolver,
} from './layoutHeaderFooter';
import type { ResolveHeaderFooterTokensOptions } from './resolveHeaderFooterTokens';
import {
  buildSectionAwareHeaderFooterLayoutKey,
  buildSectionAwareHeaderFooterMeasurementGroups,
} from './sectionAwareHeaderFooter';
import { FeatureFlags } from './featureFlags';
import { PageTokenLogger, HeaderFooterCacheLogger, globalMetrics } from './instrumentation';
import { HeaderFooterCacheState, invalidateHeaderFooterCache } from './cacheInvalidation';
import {
  buildFootnoteRanges,
  getParagraphSpacingAfter,
  getRangeRenderHeight,
  resolveSeparatorSpacingBefore,
  type FootnoteRange,
  type FootnoteSlice,
} from './footnote-content';
import { planFootnotePage, type FootnotePageLedgerDraft } from './footnote-page-planner';
import {
  createCoupledFootnotePagination,
  CoupledFootnotePaginationError,
  validateCoupledFootnoteReferenceConservation,
  type CoupledFootnotePagination,
} from './coupled-footnote-pagination';
import {
  getCoupledFootnotePaginationUnsupportedReason,
  getCoupledFootnoteParagraphUpdatesUnsupportedReason,
} from './coupled-footnote-profile';
import {
  createFootnoteCertificateOwner,
  issueFootnotePageCertificate,
  readFootnotePageCertificate,
  rebaseFootnotePageCertificate,
  transferFootnotePageCertificate,
  pendingFootnoteQueuesEqual,
  type FootnoteCertificateOwner,
  type FootnoteCertificatePreparedOptions,
} from './footnote-page-certificate';
import {
  buildPageStyleReferenceResolver,
  cloneLiveCrossReferenceFieldBlocks,
  flowBlocksContainCrossReferenceMetadata,
  resolveLiveCrossReferences,
} from './resolveLiveCrossReferences';
import {
  canPreferredReserveTargetImproveCandidate,
  getPreferredReserveCandidates,
  getPreferredReserveTrialTargets,
  scoreFootnoteWindow,
  shouldRunPreferredReserveTrials,
  shouldAbsorbOneLineFootnoteWidow,
} from './footnote-scorer';

export type HeaderFooterMeasureFn = (
  block: FlowBlock,
  constraints: { maxWidth: number; maxHeight: number },
) => Promise<Measure>;

const footnoteWarningKeysByOwner = new WeakMap<object, Set<string>>();

export type HeaderFooterLayoutResult = {
  kind: 'header' | 'footer';
  type: keyof HeaderFooterBatch;
  layout: HeaderFooterLayout;
  blocks: FlowBlock[];
  measures: Measure[];
  /** Effective layout width when table grid widths exceed section content width (SD-1837). */
  effectiveWidth?: number;
};

/**
 * SD-3432: the footnote reserve fixed point of a completed layout run, used to
 * warm-start the next run's convergence loop. The seed is ONLY a starting
 * vector — every run re-validates it through the full convergence machinery
 * (pass-1 relayout + plan stability + grow/tighten + widow + trials), so a
 * stale or wrong seed costs extra passes, never correctness. Captured only
 * when the run ended on an EXACT fixed point (plan === applied reserves), so
 * an unchanged document warm-validates in a single relayout.
 *
 * Guards carried with the vector (fontSignature / measurement constraints)
 * exist purely to discard pathological starting vectors after zoom or font
 * changes; they carry no document identity (no footnote ids, no content
 * hashes — see the SD-3418 post-mortem for why identity keys are forbidden).
 */
export type FootnoteReserveSeed = {
  /** Identifies canonical forward output; not, by itself, a reuse certificate. */
  paginationPolicy?: 'coupled-v1';
  /** Opaque bridge-issued note/profile state; numeric reserve vectors never authorize page reuse. */
  coupled?: CoupledFootnoteRetainedState;
  reserves: number[];
  /** Sparse page indexes that held a reserve, ledger, or injected note slice. */
  notePageIndexes?: number[];
  separatorSpacingBefore: number | undefined;
  fontSignature: string;
  measurementWidth: number;
  measurementHeight: number;
  /** Exact note measurement width retained with unchanged section geometry. */
  footnoteMeasurementWidth?: number;
  /** Section-column inputs used to derive the retained note measurement width. */
  sectionColumnsByIndex?: Map<number, ColumnLayout>;
  /** Exact note block objects retained by the host's authoritative note-bundle proof. */
  noteBlocksByBlockId?: Map<string, FlowBlock>;
  /** Measures paired with `noteBlocksByBlockId`; object identity is revalidated before reuse. */
  noteMeasuresByBlockId?: Map<string, Measure>;
  noteBodyHeightById?: Map<string, number>;
  noteFirstLineHeightById?: Map<string, number>;
  /**
   * Bridge-issued proof that every reference was assigned on the completed
   * layout for one host-issued reference-topology revision. A warm local pass
   * may reuse it only when the exact topology revision is unchanged and every
   * reference page is outside the relaid interval.
   */
  footnoteAssignment?: {
    referenceTopologyRevision: string;
    referenceCount: number;
    noteIdCount: number;
    assignedNoteIdCount: number;
    referencePageIndexes: number[];
  };
};

type CoupledFootnoteRetainedState = {
  readonly owner: FootnoteCertificateOwner;
  /** Current note inventory; may extend the certificate owner's page input during exact Undo. */
  readonly prepared: FootnoteCertificatePreparedOptions;
  readonly headerFooterGeometryFingerprint: string;
  readonly reserves: readonly number[];
  readonly notePageIndexes: readonly number[];
  readonly refs: readonly FootnoteReference[];
  readonly referencePlaneIdentity: FootnotesLayoutInput['refs'];
  readonly noteBlocksPlaneIdentity: FootnotesLayoutInput['blocksById'];
  readonly referenceTopologyRevision: string | undefined;
  readonly refIndexesByBlock: ReadonlyMap<string, readonly number[]>;
  readonly refIndexById: ReadonlyMap<string, number>;
  readonly blocksById: Map<string, FlowBlock>;
  /** Current text measures; certificate geometry may predate a layout-equivalent renumber. */
  readonly measuresById: Map<string, Measure>;
  readonly extraBlocks: FlowBlock[];
  readonly extraMeasures: Measure[];
  readonly extraIndexById: ReadonlyMap<string, number>;
};
const issuedCoupledFootnoteStates = new WeakSet<CoupledFootnoteRetainedState>();
const issueCoupledFootnoteState = (state: CoupledFootnoteRetainedState): CoupledFootnoteRetainedState => {
  issuedCoupledFootnoteStates.add(state);
  return Object.freeze(state);
};

function readExactCoupledNotePlane(
  retained: CoupledFootnoteRetainedState | null | undefined,
  blocksByNoteId: FootnotesLayoutInput['blocksById'],
): {
  blocksByBlockId: Map<string, FlowBlock>;
  measuresByBlockId: Map<string, Measure>;
  totalMap: Map<string, number>;
  firstLineMap: Map<string, number>;
} | null {
  if (
    !retained ||
    !issuedCoupledFootnoteStates.has(retained) ||
    retained.noteBlocksPlaneIdentity !== blocksByNoteId ||
    !(retained.measuresById instanceof Map) ||
    !(retained.prepared.fullHeightById instanceof Map) ||
    !(retained.prepared.firstLineHeightById instanceof Map) ||
    retained.blocksById.size === 0 ||
    retained.blocksById.size !== retained.measuresById.size ||
    retained.refIndexById.size !== retained.prepared.fullHeightById.size ||
    retained.refIndexById.size !== retained.prepared.firstLineHeightById.size
  )
    return null;
  return {
    blocksByBlockId: retained.blocksById,
    measuresByBlockId: retained.measuresById,
    totalMap: retained.prepared.fullHeightById,
    firstLineMap: retained.prepared.firstLineHeightById,
  };
}
type PreparedCoupledFootnoteLayout = {
  retained: CoupledFootnoteRetainedState;
  footnotes: FootnotesLayoutInput;
  freshDocumentStart?: true;
  measuredCurrentNotePlaneRetainsOwner?: true;
};
type CoupledFootnoteLayoutPass = {
  owner: FootnoteCertificateOwner;
  plan: CoupledFootnotePagination['plan'];
  startPageIndex: number;
};

function readCoupledCarrierReferences(
  retained: CoupledFootnoteRetainedState,
  footnotes: FootnotesLayoutInput,
  blockId: string,
): FootnoteReference[] | null {
  const refs: FootnoteReference[] = [];
  for (const index of retained.refIndexesByBlock.get(blockId) ?? []) {
    const previous = retained.refs[index];
    const current = footnotes.refs[index];
    if (!previous || !current || current.id !== previous.id || current.blockId !== blockId) return null;
    refs.push(current);
  }
  return refs;
}

function mergeRestoredCoupledPrepared(input: {
  current: FootnoteCertificatePreparedOptions;
  source: FootnoteCertificatePreparedOptions;
  restoredNoteIds: ReadonlySet<string>;
  currentBlocksByNoteId: ReadonlyMap<string, readonly FlowBlock[]>;
}): FootnoteCertificatePreparedOptions | null {
  const { current, source } = input;
  if (
    current.pageSize.w !== source.pageSize.w ||
    current.pageSize.h !== source.pageSize.h ||
    current.separatorSpacingBefore !== source.separatorSpacingBefore ||
    current.dividerHeight !== source.dividerHeight ||
    current.continuationDividerHeight !== source.continuationDividerHeight ||
    current.topPadding !== source.topPadding ||
    current.gap !== source.gap
  )
    return null;
  const rangesByFootnoteId = new Map(current.rangesByFootnoteId);
  const measuresById = new Map(current.measuresById);
  const fullHeightById = new Map(current.fullHeightById);
  const firstLineHeightById = new Map(current.firstLineHeightById);
  for (const noteId of input.restoredNoteIds) {
    const ranges = source.rangesByFootnoteId.get(noteId);
    const fullHeight = source.fullHeightById.get(noteId);
    const firstLineHeight = source.firstLineHeightById.get(noteId);
    const blocks = input.currentBlocksByNoteId.get(noteId);
    if (!ranges || fullHeight == null || firstLineHeight == null || !blocks?.length) return null;
    rangesByFootnoteId.set(noteId, ranges);
    fullHeightById.set(noteId, fullHeight);
    firstLineHeightById.set(noteId, firstLineHeight);
    for (const block of blocks) {
      const measure = source.measuresById.get(block.id);
      if (!measure) return null;
      measuresById.set(block.id, measure);
    }
  }
  return Object.freeze({
    ...current,
    rangesByFootnoteId,
    measuresById,
    fullHeightById,
    firstLineHeightById,
  });
}

function rebaseCoupledFootnoteReferences(input: {
  retained: CoupledFootnoteRetainedState;
  footnotes: FootnotesLayoutInput;
  blocks: readonly FlowBlock[];
  dirty: ReturnType<typeof computeDirtyRegions>;
  reuse: IncrementalLayoutReuseOptions;
  currentNoteBlocksById: Map<string, FlowBlock>;
  currentNoteMeasuresById: ReadonlyMap<string, Measure>;
  restoration?: {
    source: CoupledFootnoteRetainedState;
    restoredNoteIds: ReadonlySet<string>;
  };
}): CoupledFootnoteRetainedState | null {
  const { retained, footnotes, blocks, dirty, reuse, currentNoteBlocksById, currentNoteMeasuresById, restoration } =
    input;
  const previousToCurrent = reuse.blockIdRewrites?.previousToCurrent ?? new Map<string, string>();
  const currentToPrevious = reuse.blockIdRewrites?.currentToPrevious ?? new Map<string, string>();
  const retainedCarrierDeleted = dirty.deletedBlockIds.some((id) => retained.refIndexesByBlock.has(id));
  const topologyRevisionChanged =
    retained.referenceTopologyRevision !== footnotes.referenceTopologyRevision ||
    !retained.referenceTopologyRevision ||
    !footnotes.referenceTopologyRevision;
  const requiresRebase =
    retainedCarrierDeleted ||
    dirty.insertedBlockIds.length > 0 ||
    previousToCurrent.size > 0 ||
    footnotes.refs.length !== retained.refs.length ||
    (footnotes.refs !== retained.referencePlaneIdentity && topologyRevisionChanged);
  if (!requiresRebase) return retained;
  if (!reuse.previousBlockIndexById || !reuse.currentBlockIndexById) return null;

  const changedCurrent = new Set(dirty.changedBlockIds);
  const insertedCurrent = new Set(dirty.insertedBlockIds);
  const deletedPrevious = new Set(dirty.deletedBlockIds);
  const affectedCurrent = new Set([...changedCurrent, ...insertedCurrent]);
  const affectedPrevious = new Set(deletedPrevious);
  for (const currentId of changedCurrent) affectedPrevious.add(currentToPrevious.get(currentId) ?? currentId);

  const currentIds = new Set<string>();
  for (const current of footnotes.refs) {
    const blockId = current.blockId;
    const blockIndex = blockId ? reuse.currentBlockIndexById.get(blockId) : undefined;
    if (
      !current.id ||
      currentIds.has(current.id) ||
      !blockId ||
      blockIndex == null ||
      blocks[blockIndex]?.id !== blockId ||
      blocks[blockIndex]?.kind !== 'paragraph' ||
      !footnotes.blocksById.has(current.id)
    )
      return null;
    currentIds.add(current.id);
  }

  const refs: FootnoteReference[] = [];
  const refIndexesByBlock = new Map<string, number[]>();
  const refIndexById = new Map<string, number>();
  const appendCurrent = (current: FootnoteReference): void => {
    const frozen = Object.freeze({ ...current });
    const nextIndex = refs.length;
    refs.push(frozen);
    const indexes = refIndexesByBlock.get(current.blockId!) ?? [];
    indexes.push(nextIndex);
    refIndexesByBlock.set(current.blockId!, indexes);
    refIndexById.set(current.id, nextIndex);
  };
  if (restoration) {
    if (
      !issuedCoupledFootnoteStates.has(restoration.source) ||
      restoration.restoredNoteIds.size === 0 ||
      [...restoration.restoredNoteIds].some((id) => retained.refIndexById.has(id)) ||
      footnotes.refs.length !== restoration.source.refs.length ||
      footnotes.refs.some((reference, index) => restoration.source.refs[index]?.id !== reference.id)
    )
      return null;
    let retainedIndex = 0;
    const restoredObserved = new Set<string>();
    for (const current of footnotes.refs) {
      const previous = retained.refs[retainedIndex];
      if (previous?.id === current.id) {
        if (!previous.blockId || !current.blockId) return null;
        const mappedOwner = previousToCurrent.get(previous.blockId) ?? previous.blockId;
        if (
          current.blockId !== mappedOwner &&
          !(affectedPrevious.has(previous.blockId) && affectedCurrent.has(current.blockId))
        )
          return null;
        retainedIndex += 1;
      } else {
        const sourceIndex = restoration.source.refIndexById.get(current.id);
        const sourceReference = sourceIndex == null ? null : restoration.source.refs[sourceIndex];
        if (
          !restoration.restoredNoteIds.has(current.id) ||
          restoredObserved.has(current.id) ||
          !sourceReference ||
          !sourceReference.blockId ||
          !current.blockId ||
          !affectedCurrent.has(current.blockId) ||
          (sourceReference.blockId !== current.blockId && !affectedCurrent.has(sourceReference.blockId))
        )
          return null;
        restoredObserved.add(current.id);
      }
      appendCurrent(current);
    }
    if (
      retainedIndex !== retained.refs.length ||
      restoredObserved.size !== restoration.restoredNoteIds.size ||
      [...restoration.restoredNoteIds].some((id) => !restoredObserved.has(id))
    )
      return null;
  } else {
    let currentIndex = 0;
    for (const previous of retained.refs) {
      const current = footnotes.refs[currentIndex];
      if (current?.id !== previous.id) {
        if (currentIds.has(previous.id) || !previous.blockId || !affectedPrevious.has(previous.blockId)) return null;
        continue;
      }
      if (!previous.blockId || !current.blockId) return null;
      const mappedOwner = previousToCurrent.get(previous.blockId) ?? previous.blockId;
      if (
        current.blockId !== mappedOwner &&
        !(affectedPrevious.has(previous.blockId) && affectedCurrent.has(current.blockId))
      )
        return null;
      appendCurrent(current);
      currentIndex += 1;
    }
    if (currentIndex !== footnotes.refs.length) return null;
  }

  const prepared = restoration
    ? mergeRestoredCoupledPrepared({
        current: retained.prepared,
        source: restoration.source.prepared,
        restoredNoteIds: restoration.restoredNoteIds,
        currentBlocksByNoteId: footnotes.blocksById,
      })
    : retained.prepared;
  if (!prepared) return null;

  let extraBlocks = retained.extraBlocks;
  let extraMeasures = retained.extraMeasures;
  let extraIndexById = retained.extraIndexById;
  if (restoration) {
    for (const noteId of restoration.restoredNoteIds) {
      const blocks = footnotes.blocksById.get(noteId);
      if (!blocks?.length) return null;
      for (const block of blocks) {
        const measure = currentNoteMeasuresById.get(block.id);
        if (!measure) return null;
        const retainedIndex = extraIndexById.get(block.id);
        if (retainedIndex != null && extraBlocks[retainedIndex] === block && extraMeasures[retainedIndex] === measure)
          continue;
        if (extraBlocks === retained.extraBlocks) {
          extraBlocks = extraBlocks.slice();
          extraMeasures = extraMeasures.slice();
          extraIndexById = new Map(extraIndexById);
        }
        const targetIndex = retainedIndex ?? extraBlocks.length;
        extraBlocks[targetIndex] = block;
        extraMeasures[targetIndex] = measure;
        (extraIndexById as Map<string, number>).set(block.id, targetIndex);
      }
    }
  } else {
    const notePlaneChanged =
      currentNoteBlocksById.size !== retained.blocksById.size ||
      [...currentNoteBlocksById].some(
        ([blockId, block]) =>
          retained.blocksById.get(blockId) !== block ||
          currentNoteMeasuresById.get(blockId) !== retained.measuresById.get(blockId),
      );
    if (notePlaneChanged) {
      const retainedNoteBlockIds = new Set(retained.blocksById.keys());
      const observedCurrentNoteBlockIds = new Set<string>();
      extraBlocks = [];
      extraMeasures = [];
      extraIndexById = new Map<string, number>();
      retained.extraBlocks.forEach((block, index) => {
        const isRetainedNoteBlock = retainedNoteBlockIds.has(block.id);
        const currentNoteBlock = currentNoteBlocksById.get(block.id);
        if (isRetainedNoteBlock && !currentNoteBlock) return;
        const currentMeasure = currentNoteBlock ? currentNoteMeasuresById.get(block.id) : retained.extraMeasures[index];
        if (!currentMeasure) return;
        const targetIndex = extraBlocks.length;
        extraBlocks.push(currentNoteBlock ?? block);
        extraMeasures.push(currentMeasure);
        (extraIndexById as Map<string, number>).set(block.id, targetIndex);
        if (currentNoteBlock) observedCurrentNoteBlockIds.add(block.id);
      });
      if (
        observedCurrentNoteBlockIds.size !== currentNoteBlocksById.size ||
        [...currentNoteBlocksById.keys()].some((blockId) => !observedCurrentNoteBlockIds.has(blockId))
      ) {
        return null;
      }
    }
  }

  return issueCoupledFootnoteState({
    ...retained,
    prepared,
    refs: Object.freeze(refs),
    referencePlaneIdentity: footnotes.refs,
    noteBlocksPlaneIdentity: footnotes.blocksById,
    referenceTopologyRevision: footnotes.referenceTopologyRevision,
    refIndexesByBlock,
    refIndexById,
    blocksById: currentNoteBlocksById,
    measuresById: new Map(currentNoteMeasuresById),
    extraBlocks,
    extraMeasures,
    extraIndexById,
  });
}

export type IncrementalLayoutResult = {
  layout: Layout;
  /** Pass-owned block plane after derived layout annotations are attached. */
  blocks: FlowBlock[];
  measures: Measure[];
  dirty: ReturnType<typeof computeDirtyRegions>;
  headers?: HeaderFooterLayoutResult[];
  footers?: HeaderFooterLayoutResult[];
  /**
   * Extra blocks/measures that should be added to the painter's lookup table.
   * Used for rendering non-body fragments injected into the layout (e.g., footnotes).
   */
  extraBlocks?: FlowBlock[];
  extraMeasures?: Measure[];
  /**
   * SD-3432: next-run warm-start seed for the footnote convergence loop.
   * Null when this run did not end on an exact footnote fixed point (or laid
   * out no footnotes) — the next run then starts cold.
   */
  footnoteReserveSeed?: FootnoteReserveSeed | null;
  /** Canonical pre-layout furniture heights that can affect body margins. */
  headerFooterGeometryFingerprint: string;
  /** Immutable input-owned warm seed; consumers must revalidate every key before reuse. */
  headerFooterGeometrySeed: HeaderFooterGeometrySeed | null;
  layoutReuse?: IncrementalLayoutReuseSummary;
  measureReuse?: {
    mode: 'full-scan' | 'proved-dirty-only' | 'body-stable';
    blocksMeasured: number;
    measuresAdopted: number;
    reason: string;
  };
  /**
   * Per-call bridge-owned timing. This is returned with the canonical layout
   * result so callers do not need to read the process-global metrics collector.
   * Substage fields are non-overlapping for the top-level reconciliation:
   * `measureTotalMs` includes cache lookup and actual measurement details,
   * and `pageTokenTotalMs` includes token remeasure/relayout details.
   */
  bridgeTiming: IncrementalLayoutBridgeTiming;
  progressive?: {
    status: 'pending';
    completedPageRange: { startPageIndex: number; endPageIndexExclusive: number };
    completedRanges: readonly { startOrdinal: number; endOrdinalExclusive: number }[];
    resume: LayoutContinuationResume;
    continuation: IncrementalLayoutContinuation;
    pageCountFieldsExact: false;
  };
  progressiveFallbackReason?: string;
};

export type IncrementalLayoutContinuation = {
  advance(execution?: IncrementalLayoutExecutionControl): Promise<IncrementalLayoutResult>;
  dispose(): void;
};

type ProgressiveBodyBatch = {
  layout: Layout;
  pageRange: LayoutContinuationBatch['pageRange'];
  resume: LayoutContinuationResume;
  prefixPageCount: number;
};

class ProgressiveBridgeSession {
  private waiter: { resolve(value: IncrementalLayoutResult): void; reject(reason: unknown): void } | null = null;
  private release: (() => void) | null = null;
  private outcome: IncrementalLayoutResult | null = null;
  private failure: unknown;
  private failed = false;
  private awaiting = false;
  private detachInitialSignal: (() => void) | null = null;
  readonly controller = new AbortController();
  pageCount: number;
  nextExecution: IncrementalLayoutExecutionControl | undefined;
  restartBeforePageIndex: number | undefined;
  restartBeforeBlockIndex: number | undefined;
  fallbackReason: string | undefined;
  publishBody: ((batch: ProgressiveBodyBatch) => Promise<void>) | null = null;
  readonly continuation: IncrementalLayoutContinuation;

  constructor(pageCount: number, signal?: AbortSignal) {
    this.pageCount = pageCount;
    this.continuation = {
      advance: async (execution) => {
        if (this.awaiting) throw new Error('Incremental layout advance is already active');
        if (execution?.signal?.aborted) throw execution.signal.reason;
        this.nextExecution = execution;
        if (execution?.progressive?.firstBatchPageCount != null)
          this.pageCount = execution.progressive.firstBatchPageCount;
        const next = this.next();
        const release = this.release;
        this.release = null;
        release?.();
        return await next;
      },
      dispose: () => {
        this.controller.abort(new Error('Incremental layout continuation disposed'));
        this.fail(this.controller.signal.reason);
      },
    };
    if (signal) {
      const abort = () => {
        this.controller.abort(signal.reason);
        this.fail(signal.reason);
      };
      if (signal.aborted) abort();
      else {
        signal.addEventListener('abort', abort, { once: true });
        this.detachInitialSignal = () => signal.removeEventListener('abort', abort);
      }
    }
  }

  next(): Promise<IncrementalLayoutResult> {
    if (this.awaiting) return Promise.reject(new Error('Incremental layout advance is already active'));
    if (this.failed) return Promise.reject(this.failure);
    if (this.outcome) return Promise.resolve(this.outcome);
    this.awaiting = true;
    return new Promise((resolve, reject) => {
      this.waiter = { resolve, reject };
    });
  }

  async publish(result: IncrementalLayoutResult): Promise<void> {
    if (this.failed) throw this.failure;
    if (this.nextExecution?.signal?.aborted) await this.pauseAbortedAdvance(this.nextExecution.signal.reason);
    const resumed = new Promise<void>((resolve) => {
      this.release = resolve;
    });
    const waiter = this.waiter;
    this.waiter = null;
    this.awaiting = false;
    waiter?.resolve(result);
    await resumed;
    if (this.failed) throw this.failure;
  }

  async pauseAbortedAdvance(reason: unknown): Promise<void> {
    if (this.failed) throw this.failure;
    const resumed = new Promise<void>((resolve) => {
      this.release = resolve;
    });
    this.awaiting = false;
    this.waiter?.reject(reason);
    this.waiter = null;
    await resumed;
    if (this.failed) throw this.failure;
  }

  finish(result: IncrementalLayoutResult): void {
    this.detachInitialSignal?.();
    this.detachInitialSignal = null;
    if (this.fallbackReason) result.progressiveFallbackReason = this.fallbackReason;
    this.outcome = result;
    this.awaiting = false;
    if (this.nextExecution?.signal?.aborted) this.waiter?.reject(this.nextExecution.signal.reason);
    else this.waiter?.resolve(result);
    this.waiter = null;
  }

  fail(reason: unknown): void {
    this.detachInitialSignal?.();
    this.detachInitialSignal = null;
    this.failed = true;
    this.failure = reason;
    this.awaiting = false;
    this.waiter?.reject(reason);
    this.waiter = null;
    this.release?.();
    this.release = null;
  }
}

const progressiveSessions = new WeakMap<IncrementalLayoutExecutionControl, ProgressiveBridgeSession>();
const pendingLayoutOwners = new WeakMap<Layout['pages'], { blocks: FlowBlock[]; resume: LayoutContinuationResume }>();

export type IncrementalLayoutBridgeTiming = {
  paginationPreparationRejection?: string;
  /** Content-free reason a document used the conservative note fallback. */
  footnoteCoupledRejection?: string;
  totalMs: number;
  inputPreparationMs: number;
  measureTotalMs: number;
  /** Union wall time spent inside caller-owned measure callbacks across body and furniture. */
  measureCallbackWallMs: number;
  measureCacheLookupMs: number;
  /** Body-measure cache insertion wall time, including content-key composition. */
  measureCacheWriteMs: number;
  /** Previous-measure content-adoption lookup/build wall time. */
  measureContentAdoptionMs: number;
  measureActualMs: number;
  headerFooterPreLayoutMs: number;
  headerPreLayoutMs: number;
  footerPreLayoutMs: number;
  warmStartPreparationMs: number;
  /** Wall time inside the initial body `layoutDocument` invocation only. */
  layoutDocumentMs: number;
  /** Initial body-layout wrapper work outside `layoutDocument` (proof, slice, convergence, splice). */
  layoutReuseOrchestrationMs: number;
  /** Initial pagination invocation including bridge reuse orchestration. */
  paginationInitialMs: number;
  /** Body page-token convergence pagination only. */
  paginationPageTokenMs: number;
  /** Footnote convergence pagination only; overlaps `footnoteMs`. */
  paginationFootnoteMs: number;
  /** All initial, page-token, and footnote pagination invocation wall time. */
  paginationTotalMs: number;
  paginationMs: number;
  pageTokenSetupMs: number;
  pageTokenTotalMs: number;
  pageTokenRemeasureMs: number;
  pageTokenRelayoutMs: number;
  footnoteMs: number;
  numberingMs: number;
  finalHeaderFooterMs: number;
  layoutExposureMs: number;
  unattributedMs: number;
  counters: {
    blocksRead: number;
    blocksByKind?: Record<FlowBlock['kind'], number>;
    bodyBlocksMeasuredByKind: Record<FlowBlock['kind'], number>;
    cacheHits: number;
    cacheMisses: number;
    bodyMeasureCacheReads: number;
    bodyMeasureCacheWrites: number;
    bodyMeasureCacheKeyComputations: number;
    measureContentSignatureComputations: number;
    fontSignaturePresent: number;
    fontSignatureChanged: number;
    measuresAdopted: number;
    pagesPaginated: number | null;
    pagesSplicedByReuse: number;
    paginationPasses: number;
    paginationPreparationReuses?: number;
    pageTokenRelayouts: number;
    headerFooterPreLayoutReuses: number;
    headerFooterPreLayoutBodyBlocksEnumerated: number;
    headerFooterPreLayoutSectionsEnumerated: number;
    footnoteRelayouts: number;
    footnoteIncomingDemandUnconverged: number;
    footnoteReserveRelayouts: number;
    footnoteGrowRelayouts: number;
    footnoteTightenRelayouts: number;
    footnotePreferredRelayouts: number;
    footnoteWidowRelayouts: number;
    footnoteRevertRelayouts: number;
    footnoteOtherRelayouts: number;
    footnoteCoupledRelayouts?: number;
    footnoteCoupledPages?: number;
    footnoteCoupledFallbacks?: number;
    footnoteAssignmentReferencesRead: number;
    footnoteAssignmentReferencesReused: number;
    footnoteAssignmentPagesIndexed: number;
    footnoteAssignmentFragmentsIndexed: number;
    footnoteRevertSnapshotsRestored: number;
    footnotePreferredDuplicateTargetsSkipped: number;
    footnoteReservePassReuseAttempts: number;
    footnoteReservePassReuseHits: number;
    footnotePreferredTrialsDeferred: number;
    footnotePreferredUnimprovableTargetsSkipped: number;
  };
};

function progressiveTimingSnapshot(): IncrementalLayoutBridgeTiming {
  return {
    totalMs: 0,
    inputPreparationMs: 0,
    measureTotalMs: 0,
    measureCallbackWallMs: 0,
    measureCacheLookupMs: 0,
    measureCacheWriteMs: 0,
    measureContentAdoptionMs: 0,
    measureActualMs: 0,
    headerFooterPreLayoutMs: 0,
    headerPreLayoutMs: 0,
    footerPreLayoutMs: 0,
    warmStartPreparationMs: 0,
    layoutDocumentMs: 0,
    layoutReuseOrchestrationMs: 0,
    paginationInitialMs: 0,
    paginationPageTokenMs: 0,
    paginationFootnoteMs: 0,
    paginationTotalMs: 0,
    paginationMs: 0,
    pageTokenSetupMs: 0,
    pageTokenTotalMs: 0,
    pageTokenRemeasureMs: 0,
    pageTokenRelayoutMs: 0,
    footnoteMs: 0,
    numberingMs: 0,
    finalHeaderFooterMs: 0,
    layoutExposureMs: 0,
    unattributedMs: 0,
    counters: {
      bodyBlocksMeasuredByKind: createFlowBlockKindCounters(),
      blocksRead: 0,
      cacheHits: 0,
      cacheMisses: 0,
      bodyMeasureCacheReads: 0,
      bodyMeasureCacheWrites: 0,
      bodyMeasureCacheKeyComputations: 0,
      measureContentSignatureComputations: 0,
      fontSignaturePresent: 0,
      fontSignatureChanged: 0,
      measuresAdopted: 0,
      pagesPaginated: null,
      pagesSplicedByReuse: 0,
      paginationPasses: 0,
      pageTokenRelayouts: 0,
      headerFooterPreLayoutReuses: 0,
      headerFooterPreLayoutBodyBlocksEnumerated: 0,
      headerFooterPreLayoutSectionsEnumerated: 0,
      footnoteRelayouts: 0,
      footnoteIncomingDemandUnconverged: 0,
      footnoteReserveRelayouts: 0,
      footnoteGrowRelayouts: 0,
      footnoteTightenRelayouts: 0,
      footnotePreferredRelayouts: 0,
      footnoteWidowRelayouts: 0,
      footnoteRevertRelayouts: 0,
      footnoteOtherRelayouts: 0,
      footnoteAssignmentReferencesRead: 0,
      footnoteAssignmentReferencesReused: 0,
      footnoteAssignmentPagesIndexed: 0,
      footnoteAssignmentFragmentsIndexed: 0,
      footnoteRevertSnapshotsRestored: 0,
      footnotePreferredDuplicateTargetsSkipped: 0,
      footnoteReservePassReuseAttempts: 0,
      footnoteReservePassReuseHits: 0,
      footnotePreferredTrialsDeferred: 0,
      footnotePreferredUnimprovableTargetsSkipped: 0,
    },
  };
}

type HeaderFooterGeometryPlane = {
  headerContentHeights?: Partial<Record<'default' | 'first' | 'even' | 'odd', number>>;
  footerContentHeights?: Partial<Record<'default' | 'first' | 'even' | 'odd', number>>;
  headerContentHeightsByRId?: ReadonlyMap<string, number>;
  headerContentHeightsBySectionRef?: ReadonlyMap<string, number>;
  footerContentHeightsByRId?: ReadonlyMap<string, number>;
  footerContentHeightsBySectionRef?: ReadonlyMap<string, number>;
};

export type HeaderFooterGeometrySeed = {
  readonly version: 2;
  readonly ownerFingerprint: string;
  readonly fontSignature: string;
  readonly pageCountFieldsExact: boolean;
  readonly constraintsFingerprint: string;
  readonly sectionMetadataFingerprint: string;
  readonly sectionMetadataHasChapterNumbering: false;
  readonly geometryFingerprint: string;
  readonly requiredHeaderVariants: readonly ('default' | 'first' | 'even' | 'odd')[];
  readonly requiredFooterVariants: readonly ('default' | 'first' | 'even' | 'odd')[];
  readonly requiredHeaderRelationshipIds: readonly string[];
  readonly requiredFooterRelationshipIds: readonly string[];
  readonly geometry: HeaderFooterGeometryPlane;
};

const issuedHeaderFooterGeometrySeeds = new WeakSet<object>();

const createFlowBlockKindCounters = (): Record<FlowBlock['kind'], number> => ({
  paragraph: 0,
  image: 0,
  drawing: 0,
  list: 0,
  table: 0,
  sectionBreak: 0,
  pageBreak: 0,
  columnBreak: 0,
});

/**
 * Structural discriminator for what happened to the document tail (SD-3772
 * D5). Consumers branch on THIS, never on the diagnostic `reason` string:
 * - `none`: no retained tail exists (full recompute).
 * - `adopted-source-tail`: a convergence page was proved and the source tail
 *   was adopted; `tailAdoption` is non-null and range-valid.
 * - `relaid-to-document-end`: the bounded slice reached the exact end of the
 *   document and every terminal page was freshly paginated; `tailAdoption`
 *   is null. Every other combination fails closed before publication.
 */
export type IncrementalLayoutTailDisposition = 'none' | 'adopted-source-tail' | 'relaid-to-document-end';

export type IncrementalLayoutReuseSummary = {
  mode: 'full' | 'prefix-resume' | 'tail-splice';
  /** Diagnostic label only; never drives product behavior (SD-3772 D5). */
  reason: string;
  tailDisposition: IncrementalLayoutTailDisposition;
  checkpointPageIndex: number | null;
  /** Last prior page that can be affected by the dirty content/dependencies. */
  affectedFrontierPageIndex: number | null;
  /** Last source-generation page covered by the dirty content. */
  sourceAffectedFrontierPageIndex: number | null;
  convergencePageIndex: number | null;
  /** Source-generation page adopted at convergence (may differ after page-count shifts). */
  sourceConvergencePageIndex: number | null;
  pagesPaginated: number | null;
  pagesSplicedByReuse: number;
  /** Shifted adopted pages carry exact note queues reissued by the retained coupled owner. */
  coupledFootnoteTailCertificateRebased?: true;
  /**
   * Proof for a retained tail. Pages in this interval remain byte-for-byte
   * retained; consumers apply the position transforms only when a page enters
   * the active paint window.
   */
  tailAdoption: IncrementalLayoutTailAdoption | null;
};

/**
 * Exact dirty-measure proof that is useful even when pagination reuse is
 * independently vetoed. Keeping it separate prevents a global layout
 * dependency from forcing an O(document) measurement-preparation scan.
 */
export type IncrementalMeasureReuseProof = Pick<
  IncrementalLayoutReuseOptions,
  | 'provedDirtyRegion'
  | 'dependencyProof'
  | 'previousBlockIndexById'
  | 'currentBlockIndexById'
  | 'provedDirtyMeasureConstraints'
>;

export type LayoutPositionTransform = {
  atChar: number;
  delta: number;
};

export type IncrementalSectionPageNumberTransform = {
  /** Section whose retained pages need rebasing before its next boundary. */
  sectionIndex: number;
  /** Difference between target and source section-relative page positions. */
  delta: number;
};

export type IncrementalDisplayPageNumberTransform = {
  /** First section whose retained display-page values inherit the local page delta. */
  startSectionIndex: number;
  /** First later section with an explicit numbering restart. */
  endSectionIndexExclusive: number;
  delta: number;
};

export type IncrementalLayoutTailAdoption = {
  startPageIndex: number;
  endPageIndexExclusive: number;
  sourcePageStartIndex: number;
  sourcePageEndIndexExclusive: number;
  pageIndexDelta: number;
  sectionPageNumberTransform: IncrementalSectionPageNumberTransform | null;
  displayPageNumberTransform?: IncrementalDisplayPageNumberTransform | null;
  /** Exact proof that PAGEREF page/numbering locations are unchanged in the adopted tail. */
  pageReferenceLocationsStable: boolean;
  sourceLayoutEpoch: number | null;
  positionTransforms: readonly LayoutPositionTransform[];
  /** Lazy old->current block-id rekeys for an ordinal-changing structural splice. */
  blockIdRewrites?: ReadonlyMap<string, string> | null;
};

const shiftedCoupledFootnoteTailOwners = new WeakMap<IncrementalLayoutTailAdoption, FootnoteCertificateOwner>();

function roundTimingMs(value: number): number {
  return Math.round(Math.max(0, value) * 1000) / 1000;
}

function buildHeaderFooterGeometryFingerprint(input: {
  headerContentHeights?: Partial<Record<'default' | 'first' | 'even' | 'odd', number>>;
  footerContentHeights?: Partial<Record<'default' | 'first' | 'even' | 'odd', number>>;
  headerContentHeightsByRId?: ReadonlyMap<string, number>;
  headerContentHeightsBySectionRef?: ReadonlyMap<string, number>;
  footerContentHeightsByRId?: ReadonlyMap<string, number>;
  footerContentHeightsBySectionRef?: ReadonlyMap<string, number>;
}): string {
  const variants = (values: Partial<Record<'default' | 'first' | 'even' | 'odd', number>> | undefined) =>
    (['default', 'first', 'even', 'odd'] as const).map((key) => [key, values?.[key] ?? null]);
  const entries = (values: ReadonlyMap<string, number> | undefined) =>
    values ? [...values].sort(([left], [right]) => left.localeCompare(right)) : null;
  return JSON.stringify({
    headers: variants(input.headerContentHeights),
    footers: variants(input.footerContentHeights),
    headersByRId: entries(input.headerContentHeightsByRId),
    headersBySectionRef: entries(input.headerContentHeightsBySectionRef),
    footersByRId: entries(input.footerContentHeightsByRId),
    footersBySectionRef: entries(input.footerContentHeightsBySectionRef),
  });
}

function headerFooterInputFingerprint(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item instanceof Map ? [...item].sort(([left], [right]) => String(left).localeCompare(String(right))) : item,
  );
}

function cloneFiniteGeometryMap(value: unknown): ReadonlyMap<string, number> | undefined | null {
  if (value === undefined) return undefined;
  if (!(value instanceof Map)) return null;
  const copy = new Map<string, number>();
  for (const [key, height] of value) {
    if (
      typeof key !== 'string' ||
      key.length === 0 ||
      typeof height !== 'number' ||
      !Number.isFinite(height) ||
      height < 0
    ) {
      return null;
    }
    copy.set(key, height);
  }
  return new Proxy(copy, {
    get(target, property) {
      if (property === 'set' || property === 'delete' || property === 'clear') {
        return () => {
          throw new Error('header/footer geometry maps are immutable');
        };
      }
      const member = Reflect.get(target, property, target);
      return typeof member === 'function' ? member.bind(target) : member;
    },
  });
}

function cloneFiniteGeometryVariants(
  value: unknown,
): Partial<Record<'default' | 'first' | 'even' | 'odd', number>> | undefined | null {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const copy: Partial<Record<'default' | 'first' | 'even' | 'odd', number>> = {};
  for (const key of ['default', 'first', 'even', 'odd'] as const) {
    const height = record[key];
    if (height === undefined) continue;
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 0) return null;
    copy[key] = height;
  }
  return Object.freeze(copy);
}

function cloneValidatedHeaderFooterGeometry(value: unknown): HeaderFooterGeometryPlane | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const geometry = value as Record<string, unknown>;
  const headerContentHeights = cloneFiniteGeometryVariants(geometry.headerContentHeights);
  const footerContentHeights = cloneFiniteGeometryVariants(geometry.footerContentHeights);
  const headerContentHeightsByRId = cloneFiniteGeometryMap(geometry.headerContentHeightsByRId);
  const headerContentHeightsBySectionRef = cloneFiniteGeometryMap(geometry.headerContentHeightsBySectionRef);
  const footerContentHeightsByRId = cloneFiniteGeometryMap(geometry.footerContentHeightsByRId);
  const footerContentHeightsBySectionRef = cloneFiniteGeometryMap(geometry.footerContentHeightsBySectionRef);
  if (
    headerContentHeights === null ||
    footerContentHeights === null ||
    headerContentHeightsByRId === null ||
    headerContentHeightsBySectionRef === null ||
    footerContentHeightsByRId === null ||
    footerContentHeightsBySectionRef === null
  )
    return null;
  return Object.freeze({
    ...(headerContentHeights === undefined ? {} : { headerContentHeights }),
    ...(footerContentHeights === undefined ? {} : { footerContentHeights }),
    ...(headerContentHeightsByRId === undefined ? {} : { headerContentHeightsByRId }),
    ...(headerContentHeightsBySectionRef === undefined ? {} : { headerContentHeightsBySectionRef }),
    ...(footerContentHeightsByRId === undefined ? {} : { footerContentHeightsByRId }),
    ...(footerContentHeightsBySectionRef === undefined ? {} : { footerContentHeightsBySectionRef }),
  });
}

function hasRequiredHeaderFooterGeometry(seed: HeaderFooterGeometrySeed, geometry: HeaderFooterGeometryPlane): boolean {
  const validVariants = new Set(['default', 'first', 'even', 'odd']);
  const readKeys = (value: unknown, allowed?: ReadonlySet<string>): readonly string[] | null => {
    if (!Array.isArray(value)) return null;
    const keys = value.filter((key): key is string => typeof key === 'string' && key.length > 0);
    if (keys.length !== value.length || new Set(keys).size !== keys.length) return null;
    if (allowed && keys.some((key) => !allowed.has(key))) return null;
    return keys;
  };
  const headerVariants = readKeys(seed.requiredHeaderVariants, validVariants);
  const footerVariants = readKeys(seed.requiredFooterVariants, validVariants);
  const headerRelationshipIds = readKeys(seed.requiredHeaderRelationshipIds);
  const footerRelationshipIds = readKeys(seed.requiredFooterRelationshipIds);
  if (!headerVariants || !footerVariants || !headerRelationshipIds || !footerRelationshipIds) return false;
  return (
    headerVariants.every(
      (key) => geometry.headerContentHeights?.[key as 'default' | 'first' | 'even' | 'odd'] != null,
    ) &&
    footerVariants.every(
      (key) => geometry.footerContentHeights?.[key as 'default' | 'first' | 'even' | 'odd'] != null,
    ) &&
    headerRelationshipIds.every((relationshipId) => geometry.headerContentHeightsByRId?.has(relationshipId)) &&
    footerRelationshipIds.every((relationshipId) => geometry.footerContentHeightsByRId?.has(relationshipId))
  );
}

function readReusableHeaderFooterGeometry(input: {
  retainedSeed: HeaderFooterGeometrySeed | null | undefined;
  ownerFingerprint: string | null | undefined;
  fontSignature: string;
  pageCountFieldsExact: boolean;
  constraints: HeaderFooterConstraints | null;
  sectionMetadata: readonly SectionMetadata[];
}): HeaderFooterGeometryPlane | null {
  const seed = input.retainedSeed;
  if (
    !seed ||
    seed.version !== 2 ||
    typeof input.ownerFingerprint !== 'string' ||
    input.ownerFingerprint.length === 0 ||
    seed.ownerFingerprint !== input.ownerFingerprint ||
    seed.fontSignature !== input.fontSignature ||
    seed.pageCountFieldsExact !== input.pageCountFieldsExact ||
    !input.constraints ||
    seed.sectionMetadataHasChapterNumbering !== false ||
    seed.constraintsFingerprint !== headerFooterInputFingerprint(input.constraints) ||
    typeof seed.sectionMetadataFingerprint !== 'string' ||
    seed.sectionMetadataFingerprint.length === 0
  )
    return null;
  if (issuedHeaderFooterGeometrySeeds.has(seed)) return seed.geometry;
  const geometry = cloneValidatedHeaderFooterGeometry(seed.geometry);
  return geometry &&
    hasRequiredHeaderFooterGeometry(seed, geometry) &&
    buildHeaderFooterGeometryFingerprint(geometry) === seed.geometryFingerprint
    ? geometry
    : null;
}

function createHeaderFooterGeometrySeed(input: {
  ownerFingerprint: string | null | undefined;
  fontSignature: string;
  pageCountFieldsExact: boolean;
  constraints: HeaderFooterConstraints | null;
  sectionMetadata: readonly SectionMetadata[];
  requiredHeaderVariants: readonly ('default' | 'first' | 'even' | 'odd')[];
  requiredFooterVariants: readonly ('default' | 'first' | 'even' | 'odd')[];
  requiredHeaderRelationshipIds: readonly string[];
  requiredFooterRelationshipIds: readonly string[];
  geometryFingerprint: string;
  geometry: HeaderFooterGeometryPlane;
}): HeaderFooterGeometrySeed | null {
  if (
    typeof input.ownerFingerprint !== 'string' ||
    input.ownerFingerprint.length === 0 ||
    !input.constraints ||
    sectionsHaveChapterNumbering(input.sectionMetadata as SectionMetadata[])
  )
    return null;
  const geometry = cloneValidatedHeaderFooterGeometry(input.geometry);
  if (!geometry) return null;
  const seed: HeaderFooterGeometrySeed = Object.freeze({
    version: 2,
    ownerFingerprint: input.ownerFingerprint,
    fontSignature: input.fontSignature,
    pageCountFieldsExact: input.pageCountFieldsExact,
    constraintsFingerprint: headerFooterInputFingerprint(input.constraints),
    sectionMetadataFingerprint: headerFooterInputFingerprint(input.sectionMetadata),
    sectionMetadataHasChapterNumbering: false,
    geometryFingerprint: input.geometryFingerprint,
    requiredHeaderVariants: Object.freeze([...input.requiredHeaderVariants].sort()),
    requiredFooterVariants: Object.freeze([...input.requiredFooterVariants].sort()),
    requiredHeaderRelationshipIds: Object.freeze([...input.requiredHeaderRelationshipIds].sort()),
    requiredFooterRelationshipIds: Object.freeze([...input.requiredFooterRelationshipIds].sort()),
    geometry,
  });
  if (
    !hasRequiredHeaderFooterGeometry(seed, geometry) ||
    buildHeaderFooterGeometryFingerprint(geometry) !== input.geometryFingerprint
  )
    return null;
  issuedHeaderFooterGeometrySeeds.add(seed);
  return seed;
}

function computeTimingUnionMs(intervals: readonly { start: number; end: number }[]): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((left, right) => left.start - right.start || left.end - right.end);
  let start = sorted[0]!.start;
  let end = sorted[0]!.end;
  let total = 0;
  for (let index = 1; index < sorted.length; index += 1) {
    const interval = sorted[index]!;
    if (interval.start <= end) {
      end = Math.max(end, interval.end);
      continue;
    }
    total += Math.max(0, end - start);
    start = interval.start;
    end = interval.end;
  }
  return total + Math.max(0, end - start);
}

type IncrementalPaginationProofBase = {
  blockIdsUnchanged: true;
  blockIdsUnique: true;
  renderInputsUnchanged: true;
  /** The retained dependency scan proved that no body or furniture PAGE_REF token exists. */
  pageReferencesAbsent: boolean;
  /** The retained dependency scan proved that no live REF/NOTEREF/STYLEREF field exists. */
  crossReferencesAbsent?: boolean;
  pageReferenceDependencyClosure?: {
    referenceBlockIds: readonly string[];
    targetBookmarkIds: readonly string[];
  };
};

export type IncrementalPaginationProof = IncrementalPaginationProofBase &
  (
    | {
        profile: 'single-section-local-text';
        globalDependenciesAbsent: true;
        globalDependenciesFencedByDocumentStart?: never;
      }
    | {
        /** Stable dependency-rich documents must replay from a page-zero checkpoint. */
        profile: 'document-start-local-text';
        globalDependenciesAbsent: false;
        globalDependenciesFencedByDocumentStart: true;
        multiColumnSectionsProvedNonBalanceable: boolean;
        /** Last balanceable section end; convergence is fenced after its retained page. */
        balanceableSectionsBoundaryBlockId?: string;
        /** First page-bearing owner in a balanced section; permits same-page-index convergence strictly before it. */
        balanceableSectionsStartBlockId?: string;
        vAlignSectionsBoundaryBlockId?: string;
        vAlignSectionsReplayThroughBoundary?: true;
        pageRelativeAnchorsScopedBoundary?: {
          blockId: string;
          side: 'anchors-before-dirty' | 'anchors-after-dirty';
        };
      }
    | {
        /** Stable dependency-rich documents may replay from an engine-seeded page checkpoint. */
        profile: 'page-checkpoint-local-text';
        globalDependenciesAbsent: false;
        globalDependenciesFencedByPageCheckpoint: true;
        admittedDependencyClasses: readonly PageCheckpointDependencyClass[];
        nonFlowingPageRelativeAnchorDependency?: NonFlowingPageRelativeAnchorDependencyProof;
        localKeepDependencyClosure?: {
          checkpointPageIndex: number;
          checkpointBlockId: string | null;
          predecessorBlockId: string | null;
        };
        /**
         * SD-3772 D1: true means the host proved that no
         * potentially balanceable multi-column section exists anywhere in the
         * retained document. Balancing is a post-pagination finalizer that a
         * mid-section checkpoint cannot seed. False is admissible only
         * together with `balanceableSectionsBoundaryBlockId`, the last
         * page-bearing block at or before the final balanceable section end.
         * The bridge replays from document start unless the separately proved
         * unchanged balanced prefix precedes a complete single-column seed
         * strictly after the boundary. Convergence remains fenced after it.
         */
        multiColumnSectionsProvedNonBalanceable: boolean;
        balanceableSectionsBoundaryBlockId?: string;
        /** First page-bearing owner in a balanced section; permits same-page-index convergence strictly before it. */
        balanceableSectionsStartBlockId?: string;
        /** The unchanged balanced sections precede every dirty owner; the bridge re-verifies the seeded checkpoint. */
        balanceableSectionsRetainedPrefix?: true;
        /** Last vertically aligned section page; validated before reuse. */
        vAlignSectionsBoundaryBlockId?: string;
        /** Replay page zero through the aligned boundary before convergence. */
        vAlignSectionsReplayThroughBoundary?: true;
        /**
         * Page-relative body anchors exist WITHOUT the validated non-flowing
         * inventory proof (`admittedDependencyClasses` must then not contain
         * `non-flowing-page-relative-body-anchors`). The host proved every
         * dirty ordinal strictly on `side` of every such anchor and names the
         * page-extremal anchor block; the bridge itself verifies the page
         * separation against the retained layout and requires the
         * document-start checkpoint, so the anchor pages stay either in the
         * replayed-from-start window (re-laid with cold-run preflight inputs)
         * or in the start-key-proved adopted tail. Anything else fails
         * validation and takes the canonical full layout.
         */
        pageRelativeAnchorsScopedBoundary?: {
          blockId: string;
          side: 'anchors-before-dirty' | 'anchors-after-dirty';
        };
      }
  );

export type IncrementalLayoutReuseOptions = {
  previousLayout: Layout | null;
  /** Epoch that produced every retained page/index/key in this reuse packet. */
  retainedMetadataSourceLayoutEpoch?: number | null;
  previousPageStartKeys: readonly string[] | null;
  previousBlockPageIndex: Map<string, { firstPage: number; lastPage: number }> | null;
  maxRelaidPages?: number;
  requireDocumentStartCheckpoint?: boolean;
  allowBlockIdChurn?: boolean;
  pmShift?: LayoutPositionTransform | null;
  /** Exact dirty identities from the commit envelope when already available. */
  dirtyBlockIds?: readonly string[];
  /** Exact retained block index, required to align a structural ±1 measure plane. */
  previousBlockIndexById?: ReadonlyMap<string, number> | null;
  /** Optional retained ordinal index, avoiding a whole-array checkpoint lookup. */
  currentBlockIndexById?: ReadonlyMap<string, number> | null;
  /** Inverse identity proof for ordinal-scoped ids shifted by a structural edit. */
  blockIdRewrites?: {
    previousToCurrent: ReadonlyMap<string, string>;
    currentToPrevious: ReadonlyMap<string, string>;
  } | null;
  /** Retained dependency proof; avoids rescanning every block on a warm edit. */
  dependencyProof?: IncrementalPaginationProof | null;
  /** Exact retained dirty analysis; bypasses computeDirtyRegions on a proved warm edit. */
  provedDirtyRegion?: ReturnType<typeof computeDirtyRegions> | null;
  /** Cold-observed exact section constraints for each dirty block. */
  provedDirtyMeasureConstraints?: ReadonlyMap<string, { maxWidth: number; maxHeight: number }> | null;
  /** Retained key index used for O(1) convergence candidate lookup. */
  previousPageStartKeyIndex?: ReadonlyMap<string, readonly number[]> | null;
  /**
   * Host-proved note-only refresh. Body ids are unchanged reference anchors;
   * only the named note projections may differ from the retained note plane.
   */
  provedNoteOnlyRefresh?: {
    noteIds: readonly string[];
    bodyReferenceBlockIds: readonly string[];
  };
  /** History-only inverse of a compiler-proved footnote removal. */
  provedNoteReferenceRestoration?: {
    sourceTxId: string;
    restoredNoteIds: readonly string[];
  };
  /**
   * Host-proved header/footer-only refresh. The bridge still compares the
   * current pre-layout height fingerprint before retaining body pagination.
   */
  provedHeaderFooterOnlyRefresh?: {
    bodyProjectionRetainedExact: true;
    bodyLayoutInputsUnchanged: true;
    previousGeometryFingerprint: string;
  };
};

export const measureCache = new MeasureCache<Measure>();

function retainedProofExcludesLiveCrossReferences(proof: IncrementalPaginationProof | null | undefined): boolean {
  if (!proof) return false;
  if (proof.crossReferencesAbsent != null) return proof.crossReferencesAbsent;
  if (proof.globalDependenciesAbsent === true) return true;
  return (
    proof.profile === 'page-checkpoint-local-text' &&
    Array.isArray(proof.admittedDependencyClasses) &&
    !(proof.admittedDependencyClasses as readonly string[]).includes('cross-references')
  );
}

function collectChangedLiveCrossReferenceBlockIds(
  previousBlocks: readonly FlowBlock[],
  currentBlocks: readonly FlowBlock[],
  currentToPrevious: ReadonlyMap<string, string> | null | undefined,
): string[] {
  const previousById = new Map(previousBlocks.map((block) => [block.id, block] as const));
  const changed: string[] = [];
  for (const block of currentBlocks) {
    const currentSignature = liveCrossReferenceResultSignature(block);
    if (currentSignature == null) continue;
    const previousId = currentToPrevious?.get(block.id) ?? block.id;
    const previousSignature = liveCrossReferenceResultSignature(previousById.get(previousId));
    if (currentSignature !== previousSignature) changed.push(block.id);
  }
  return changed;
}

function liveCrossReferenceResultSignature(block: FlowBlock | undefined): string | null {
  if (!block) return null;
  const entries: Array<readonly [string, string, string, boolean, string]> = [];
  const visit = (candidate: FlowBlock): void => {
    if (candidate.kind === 'paragraph') {
      for (const run of (candidate as ParagraphBlock).runs) {
        if (!('crossReferenceMetadata' in run)) continue;
        const metadata = run.crossReferenceMetadata;
        if (!metadata) continue;
        entries.push([
          metadata.kind,
          metadata.instruction,
          metadata.target,
          metadata.preferFollowing === true,
          run.text,
        ]);
      }
      return;
    }
    if (candidate.kind === 'list') {
      for (const item of (candidate as ListBlock).items ?? []) visit(item.paragraph);
      return;
    }
    if (candidate.kind === 'table') {
      for (const row of (candidate as TableBlock).rows ?? []) {
        for (const cell of row.cells ?? []) {
          for (const child of cell.blocks ?? (cell.paragraph ? [cell.paragraph] : [])) visit(child);
        }
      }
      return;
    }
    if (candidate.kind === 'drawing') {
      const drawing = candidate as DrawingBlock;
      if (drawing.drawingKind === 'textboxShape') {
        for (const child of drawing.contentBlocks ?? []) visit(child);
      }
    }
  };
  visit(block);
  return entries.length > 0 ? JSON.stringify(entries) : null;
}

function collectTableOwnedFootnoteIds(
  blocks: readonly FlowBlock[],
  references: readonly { id: string; blockId?: string }[],
): Set<string> {
  const noteIdsByBlockId = new Map<string, string[]>();
  for (const reference of references) {
    if (!reference.blockId) continue;
    const noteIds = noteIdsByBlockId.get(reference.blockId) ?? [];
    noteIds.push(reference.id);
    noteIdsByBlockId.set(reference.blockId, noteIds);
  }
  const unresolvedBlockIds = new Set(noteIdsByBlockId.keys());
  const tableOwnedFootnoteIds = new Set<string>();
  const visit = (block: FlowBlock, insideTable: boolean): void => {
    if (unresolvedBlockIds.has(block.id)) {
      if (insideTable || block.kind === 'table') {
        for (const noteId of noteIdsByBlockId.get(block.id) ?? []) tableOwnedFootnoteIds.add(noteId);
      }
      unresolvedBlockIds.delete(block.id);
    }
    if (block.kind === 'list') {
      for (const item of (block as ListBlock).items ?? []) visit(item.paragraph, insideTable);
      return;
    }
    if (block.kind === 'table') {
      for (const row of (block as TableBlock).rows ?? []) {
        for (const cell of row.cells ?? []) {
          for (const child of cell.blocks ?? (cell.paragraph ? [cell.paragraph] : [])) visit(child, true);
        }
      }
      return;
    }
    if (block.kind === 'drawing') {
      const drawing = block as DrawingBlock;
      if (drawing.drawingKind === 'textboxShape') {
        for (const child of drawing.contentBlocks ?? []) visit(child, insideTable);
      }
    }
  };
  for (const block of blocks) {
    visit(block, false);
    if (unresolvedBlockIds.size === 0) break;
  }
  return tableOwnedFootnoteIds;
}

function mergeLiveCrossReferenceDirtyRegion(
  proved: ReturnType<typeof computeDirtyRegions>,
  liveChangedBlockIds: readonly string[],
  currentBlockIndexById: ReadonlyMap<string, number> | null | undefined,
): ReturnType<typeof computeDirtyRegions> {
  const changedBlockIds = [...new Set([...proved.changedBlockIds, ...liveChangedBlockIds])];
  let firstDirtyIndex = proved.firstDirtyIndex;
  for (const blockId of liveChangedBlockIds) {
    const index = currentBlockIndexById?.get(blockId);
    firstDirtyIndex = Number.isInteger(index) ? Math.min(firstDirtyIndex, index!) : 0;
  }
  const liveChanged = new Set(liveChangedBlockIds);
  return {
    ...proved,
    firstDirtyIndex,
    lastStableIndex: Math.min(proved.lastStableIndex, firstDirtyIndex - 1),
    changedBlockIds,
    stableBlockIds: new Set([...proved.stableBlockIds].filter((blockId) => !liveChanged.has(blockId))),
  };
}

function retainedDirtyBlockIds(
  dirty: ReturnType<typeof computeDirtyRegions>,
  currentToPrevious: ReadonlyMap<string, string> | null | undefined,
): string[] {
  const inserted = new Set(dirty.insertedBlockIds);
  return [
    ...new Set([
      ...dirty.changedBlockIds
        .filter((blockId) => !inserted.has(blockId))
        .map((blockId) => currentToPrevious?.get(blockId) ?? blockId),
      ...dirty.deletedBlockIds,
    ]),
  ];
}

function isPrivateV2SourceToLayoutFailure(error: unknown): error is Error {
  return error instanceof Error && error.name === 'V2SourceToLayoutFailure';
}

const V2_RENDER_DIAGNOSTIC_POST_BODY_LAYOUT_FAILURE = Symbol.for(
  'superdoc.v2.render-diagnostic.post-body-layout-failure',
);
const V2_RENDER_DIAGNOSTIC_POST_BODY_LAYOUT_MEASUREMENT = Symbol.for(
  'superdoc.v2.render-diagnostic.post-body-layout-measurement',
);
const V2_RENDER_DIAGNOSTIC_BOUNDED_RETRY = Symbol.for('superdoc.v2.render-diagnostic.bounded-layout-retry');
const V2_RENDER_DIAGNOSTIC_PAGINATION_PREFIX = Symbol.for('superdoc.v2.render-diagnostic.pagination-prefix');

function readRenderDiagnosticPaginationPrefix(layout: Layout): { blockId: string; pageIndex: number } | null {
  const value = (layout as Layout & Record<PropertyKey, unknown>)[V2_RENDER_DIAGNOSTIC_PAGINATION_PREFIX];
  if (!value || typeof value !== 'object') return null;
  const { blockId, pageIndex } = value as { blockId?: unknown; pageIndex?: unknown };
  return typeof blockId === 'string' && Number.isSafeInteger(pageIndex) && (pageIndex as number) >= 0
    ? { blockId, pageIndex: pageIndex as number }
    : null;
}

function markPostBodyLayoutFailure<T>(error: T): T {
  if ((typeof error === 'object' && error !== null) || typeof error === 'function') {
    Object.defineProperty(error, V2_RENDER_DIAGNOSTIC_POST_BODY_LAYOUT_FAILURE, {
      configurable: true,
      enumerable: false,
      value: true,
    });
  }
  return error;
}
const headerMeasureCache = new HeaderFooterLayoutCache();
const headerFooterCacheState = new HeaderFooterCacheState();

/**
 * Reset every module-global cache this bridge holds (measure cache,
 * header/footer measure cache, header/footer invalidation state). A clean
 * cold-recompute oracle must start from exactly the state a fresh worker
 * would have; clearing only the measure cache leaves warm header/footer
 * state that can legally shift page geometry.
 */
export function clearIncrementalModuleState(): void {
  measureCache.clear();
  headerMeasureCache.clear();
  headerFooterCacheState.reset();
}

const layoutDebugEnabled =
  typeof process !== 'undefined' && typeof process.env !== 'undefined' && Boolean(process.env.SD_DEBUG_LAYOUT);

const perfLog = (...args: unknown[]): void => {
  if (!layoutDebugEnabled) return;

  console.log(...args);
};

type FootnoteReference = {
  id: string;
  /**
   * Legacy v1 PM-position anchor. Resolved via fragment `pmStart` / `pmEnd`
   * range matching. Required for v1 producers; v2 producers may set this
   * to a synthetic value (e.g. block ordinal) and supply a `blockId`
   * anchor for resolution.
   */
  pos: number;
  /**
   * v2 source anchor identifying the rendered body
   * reference marker. When set, `assignFootnotesToColumns` resolves
   * the reference's page/column by matching against
   * `layout.pages[].fragments[].blockId` instead of falling back to
   * positional fragment lookup. Editor-neutral by design.
   */
  blockId?: string;
  /**
   * Optional paragraph-run anchor used by v2 refs.
   *
   * A long paragraph can span multiple page fragments. When `blockId` alone
   * is used, the bridge can only resolve the FIRST fragment carrying that
   * block, which places later-line footnotes too early and cascades reserve
   * drift across the document. When `runOrdinal` is present and a paragraph
   * measure is available, the bridge resolves the fragment whose line range
   * actually contains the referenced run.
   */
  runOrdinal?: number | null;
};
type FootnotesLayoutInput = {
  refs: FootnoteReference[];
  blocksById: Map<string, FlowBlock[]>;
  /** Host-issued identity for the body reference topology. */
  referenceTopologyRevision?: string;
  gap?: number;
  topPadding?: number;
  dividerHeight?: number;
  separatorSpacingBefore?: number;
};

type FootnoteGrowConvergenceState = {
  appliedReserves: readonly number[];
  plannedReserves: readonly number[];
  pageCount: number;
};

type FootnoteGrowConvergenceInput = {
  maxPasses: number;
  maxAcceptedPageCount?: number;
  readState: () => FootnoteGrowConvergenceState;
  applyReserves: (target: number[], label: string) => Promise<void>;
};

async function growFootnoteReserves({
  maxPasses,
  maxAcceptedPageCount,
  readState,
  applyReserves,
}: FootnoteGrowConvergenceInput): Promise<boolean> {
  const vectorsEqual = (a: readonly number[], b: readonly number[]): boolean => {
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
      if ((a[index] ?? 0) !== (b[index] ?? 0)) return false;
    }
    return true;
  };
  const seen: number[][] = [readState().appliedReserves.slice()];
  for (let pass = 0; pass < maxPasses; pass += 1) {
    const state = readState();
    const target = state.appliedReserves.slice();
    let grew = false;
    for (let index = 0; index < Math.max(target.length, state.plannedReserves.length); index += 1) {
      if ((state.plannedReserves[index] ?? 0) > (target[index] ?? 0)) {
        target[index] = state.plannedReserves[index];
        grew = true;
      }
    }
    if (!grew) return true;
    let next = target;
    if (seen.some((previous) => vectorsEqual(previous, target))) {
      const last = seen[seen.length - 1];
      next = target.map((value, index) => Math.max(value, last[index] ?? 0));
      if (vectorsEqual(next, state.appliedReserves)) return true;
    }
    await applyReserves(next, `grow-pass-${pass + 1}`);
    if (maxAcceptedPageCount != null && readState().pageCount > maxAcceptedPageCount) return false;
    seen.push(next);
  }
  return false;
}

export const __test_only_growFootnoteReserves = growFootnoteReserves;

type ProvedNoteOnlyLayoutFinalization = {
  extraBlocks: FlowBlock[];
  extraMeasures: Measure[];
  footnoteReserveSeed: FootnoteReserveSeed;
};

type PreparedNoteOnlyLayoutReuse = {
  previousBlocks: readonly FlowBlock[];
  footnotes: FootnotesLayoutInput;
  currentNoteMeasures: ReadonlyMap<string, Measure>;
  warmSeed: FootnoteReserveSeed;
};

type PreparedHeaderFooterOnlyLayoutReuse = {
  currentGeometryFingerprint: string;
  bodyMeasuresRetainedExact: true;
  footnotes: FootnotesLayoutInput | null;
  warmSeed: FootnoteReserveSeed | null;
  noteMeasurePlaneRetainedExact: boolean;
  retainedFootnoteExtras: { blocks: FlowBlock[]; measures: Measure[] } | null;
};

const isFootnotesLayoutInput = (value: unknown): value is FootnotesLayoutInput => {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.refs)) return false;
  if (!(v.blocksById instanceof Map)) return false;
  return true;
};

const findPageIndexForPos = (layout: Layout, pos: number): number | null => {
  if (!Number.isFinite(pos)) return null;
  const fallbackRanges: Array<{ pageIndex: number; minStart: number; maxEnd: number } | null> = [];
  for (let pageIndex = 0; pageIndex < layout.pages.length; pageIndex++) {
    const page = layout.pages[pageIndex];
    let minStart: number | null = null;
    let maxEnd: number | null = null;
    for (const fragment of page.fragments) {
      const pmStart = (fragment as { pmStart?: number }).pmStart;
      const pmEnd = (fragment as { pmEnd?: number }).pmEnd;
      if (pmStart == null || pmEnd == null) continue;
      if (minStart == null || pmStart < minStart) minStart = pmStart;
      if (maxEnd == null || pmEnd > maxEnd) maxEnd = pmEnd;
      if (pos >= pmStart && pos <= pmEnd) {
        return pageIndex;
      }
    }
    fallbackRanges[pageIndex] = minStart != null && maxEnd != null ? { pageIndex, minStart, maxEnd } : null;
  }

  let best: { pageIndex: number; distance: number } | null = null;
  for (const entry of fallbackRanges) {
    if (!entry) continue;
    const distance = pos < entry.minStart ? entry.minStart - pos : pos > entry.maxEnd ? pos - entry.maxEnd : 0;
    if (!best || distance < best.distance) {
      best = { pageIndex: entry.pageIndex, distance };
    }
  }
  if (best) return best.pageIndex;
  if (layout.pages.length > 0) return layout.pages.length - 1;
  return null;
};

const footnoteColumnKey = (pageIndex: number, columnIndex: number): string => `${pageIndex}:${columnIndex}`;

const COLUMN_EPSILON = 0.01;

type NormalizedColumns = NormalizedColumnLayout;
type PageColumns = NormalizedColumns & { left: number; contentWidth: number };

const resolveMaxColumnWidth = (contentWidth: number, columns?: ColumnLayout): number => {
  if (!columns || columns.count <= 1) return contentWidth;
  const normalized = normalizeColumnsForFootnotes(columns, contentWidth);
  return normalized.width;
};

const measurementWidthForColumn = (
  contentWidth: number,
  columns: ColumnLayout | undefined,
  columnIndex: number,
): number => {
  if (!columns || resolveColumnCount(columns) <= 1) return contentWidth;
  return getColumnWidth(getColumnGeometry(normalizeColumnsForFootnotes(columns, contentWidth)), columnIndex);
};

const advanceMeasurementColumnIndex = (columns: ColumnLayout | undefined, currentColumnIndex: number): number => {
  const columnCount = resolveColumnCount(columns);
  return currentColumnIndex < columnCount - 1 ? currentColumnIndex + 1 : 0;
};

const normalizeMeasurementColumnIndex = (columns: ColumnLayout | undefined, value: unknown): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const columnCount = resolveColumnCount(columns);
  return Math.max(0, Math.min(Math.floor(value), columnCount - 1));
};

const normalizeColumnsForFootnotes = (input: ColumnLayout | undefined, contentWidth: number): NormalizedColumns => {
  return normalizeColumnLayout(input, contentWidth, COLUMN_EPSILON);
};

const ooXmlSectionColumns = (columns?: ColumnLayout): ColumnLayout => cloneColumnLayout(columns);

const resolveSectionColumnsByIndex = (options: LayoutOptions, blocks?: FlowBlock[]): Map<number, ColumnLayout> => {
  const result = new Map<number, ColumnLayout>();
  let activeColumns: ColumnLayout = cloneColumnLayout(options.columns);

  if (blocks && blocks.length > 0) {
    for (const block of blocks) {
      if (block.kind !== 'sectionBreak') continue;
      const sectionIndexRaw = (block.attrs as { sectionIndex?: number } | undefined)?.sectionIndex;
      const sectionIndex =
        typeof sectionIndexRaw === 'number' && Number.isFinite(sectionIndexRaw) ? sectionIndexRaw : result.size;
      activeColumns = ooXmlSectionColumns(block.columns);
      result.set(sectionIndex, cloneColumnLayout(activeColumns));
    }
  }

  if (result.size === 0) {
    result.set(0, cloneColumnLayout(activeColumns));
  }

  return result;
};

const resolvePageColumns = (
  layout: Layout,
  options: LayoutOptions,
  blocks?: FlowBlock[],
  retainedSectionColumns?: ReadonlyMap<number, ColumnLayout>,
  pageIndexes?: Iterable<number>,
): Map<number, PageColumns> => {
  const sectionColumns = retainedSectionColumns ?? resolveSectionColumnsByIndex(options, blocks);
  const result = new Map<number, PageColumns>();

  for (const pageIndex of pageIndexes ?? layout.pages.keys()) {
    const page = layout.pages[pageIndex];
    const pageSize = page.size ?? layout.pageSize ?? DEFAULT_PAGE_SIZE;
    const marginLeft = normalizeMargin(
      page.margins?.left,
      normalizeMargin(options.margins?.left, DEFAULT_MARGINS.left),
    );
    const marginRight = normalizeMargin(
      page.margins?.right,
      normalizeMargin(options.margins?.right, DEFAULT_MARGINS.right),
    );
    const contentWidth = pageSize.w - (marginLeft + marginRight);
    const sectionIndex = page.sectionIndex ?? 0;
    const columnsConfig = sectionColumns.get(sectionIndex) ?? options.columns ?? SINGLE_COLUMN_DEFAULT;
    const normalized = normalizeColumnsForFootnotes(columnsConfig, contentWidth);
    result.set(pageIndex, { ...normalized, left: marginLeft, contentWidth });
  }

  return result;
};

const findFragmentForPos = (
  page: Layout['pages'][number],
  pos: number,
): Layout['pages'][number]['fragments'][number] | null => {
  for (const fragment of page.fragments) {
    const pmStart = (fragment as { pmStart?: number }).pmStart;
    const pmEnd = (fragment as { pmEnd?: number }).pmEnd;
    if (pmStart == null || pmEnd == null) continue;
    if (pos >= pmStart && pos <= pmEnd) {
      return fragment;
    }
  }
  return null;
};

const assignFootnotesToColumns = (
  layout: Layout,
  refs: FootnoteReference[],
  pageColumns: Map<number, PageColumns>,
  paragraphMeasuresByBlockId: Map<string, ParagraphMeasure>,
  lineIndexByReference?: ReadonlyMap<FootnoteReference, number | null>,
  work?: { pagesIndexed: number; fragmentsIndexed: number },
): Map<number, Map<number, string[]>> => {
  const result = new Map<number, Map<number, string[]>>();
  const seenByColumn = new Map<string, Set<string>>();
  const fragmentsByBlockId = new Map<
    string,
    Array<{
      pageIndex: number;
      fragment: Layout['pages'][number]['fragments'][number];
    }>
  >();

  if (refs.some((ref) => Boolean(ref.blockId))) {
    for (let pageIndex = 0; pageIndex < layout.pages.length; pageIndex += 1) {
      const page = layout.pages[pageIndex];
      if (!page) continue;
      if (work) work.pagesIndexed += 1;
      for (const fragment of page.fragments) {
        if (work) work.fragmentsIndexed += 1;
        const blockId = (fragment as { blockId?: string }).blockId;
        if (!blockId) continue;
        const matches = fragmentsByBlockId.get(blockId) ?? [];
        matches.push({ pageIndex, fragment });
        fragmentsByBlockId.set(blockId, matches);
      }
    }
  }

  for (const ref of refs) {
    let pageIndex: number | null = null;
    let fragment: Layout['pages'][number]['fragments'][number] | null = null;
    if (ref.blockId) {
      const candidates = fragmentsByBlockId.get(ref.blockId) ?? [];
      if (typeof ref.runOrdinal === 'number' && Number.isFinite(ref.runOrdinal) && ref.runOrdinal >= 0) {
        const paragraphMeasure = paragraphMeasuresByBlockId.get(ref.blockId);
        const lineIndex = lineIndexByReference?.has(ref)
          ? (lineIndexByReference.get(ref) ?? null)
          : findLineIndexForRunOrdinal(paragraphMeasure?.lines, ref.runOrdinal);
        if (lineIndex != null) {
          for (const candidate of candidates) {
            const candidateFragment = candidate.fragment;
            if (candidateFragment.kind !== 'para' && candidateFragment.kind !== 'list-item') continue;
            if (lineIndex < candidateFragment.fromLine || lineIndex >= candidateFragment.toLine) continue;
            pageIndex = candidate.pageIndex;
            fragment = candidateFragment;
            break;
          }
        }
      }
      if (pageIndex == null && candidates.length > 0) {
        pageIndex = candidates[0]!.pageIndex;
        fragment = candidates[0]!.fragment;
      }
    }
    if (pageIndex == null) {
      pageIndex = findPageIndexForPos(layout, ref.pos);
      if (pageIndex != null) {
        fragment = findFragmentForPos(layout.pages[pageIndex], ref.pos);
      }
    }
    if (pageIndex == null) continue;
    const columns = pageColumns.get(pageIndex);
    const page = layout.pages[pageIndex];
    let columnIndex = 0;

    if (columns && columns.count > 1 && page) {
      if (fragment?.kind === 'table' && typeof fragment.columnIndex === 'number') {
        columnIndex = Math.max(0, Math.min(columns.count - 1, fragment.columnIndex));
      } else if (fragment && typeof fragment.x === 'number') {
        const geometry = getColumnGeometry(columns);
        const mirrored = geometry.length > 1 && geometry[1].x < geometry[0].x;
        columnIndex = Math.max(0, geometry.length - 1);
        for (const col of geometry) {
          const boundary = mirrored
            ? columns.left + col.x - col.gapAfter / 2
            : columns.left + col.x + col.width + col.gapAfter / 2;
          if (mirrored ? fragment.x >= boundary : fragment.x < boundary) {
            columnIndex = col.index;
            break;
          }
        }
      }
    }

    const key = footnoteColumnKey(pageIndex, columnIndex);
    let seen = seenByColumn.get(key);
    if (!seen) {
      seen = new Set();
      seenByColumn.set(key, seen);
    }
    if (seen.has(ref.id)) continue;
    seen.add(ref.id);

    const pageMap = result.get(pageIndex) ?? new Map<number, string[]>();
    const list = pageMap.get(columnIndex) ?? [];
    list.push(ref.id);
    pageMap.set(columnIndex, list);
    result.set(pageIndex, pageMap);
  }

  return result;
};

const resolveFootnoteMeasurementWidth = (options: LayoutOptions, blocks?: FlowBlock[]): number => {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const margins = {
    right: normalizeMargin(options.margins?.right, DEFAULT_MARGINS.right),
    left: normalizeMargin(options.margins?.left, DEFAULT_MARGINS.left),
  };
  let width = pageSize.w - (margins.left + margins.right);
  let activeColumns: ColumnLayout = cloneColumnLayout(options.columns);
  let activePageSize = pageSize;
  let activeMargins = { ...margins };

  const resolveColumnWidth = (): number => {
    const contentWidth = activePageSize.w - (activeMargins.left + activeMargins.right);
    const normalized = normalizeColumnsForFootnotes(activeColumns, contentWidth);
    return normalized.width;
  };

  width = resolveColumnWidth();

  if (blocks && blocks.length > 0) {
    for (const block of blocks) {
      if (block.kind !== 'sectionBreak') continue;
      activePageSize = block.pageSize ?? activePageSize;
      activeMargins = {
        right: normalizeMargin(block.margins?.right, activeMargins.right),
        left: normalizeMargin(block.margins?.left, activeMargins.left),
      };
      activeColumns = ooXmlSectionColumns(block.columns);
      const w = resolveColumnWidth();
      if (w > 0 && w < width) width = w;
    }
  }

  if (!Number.isFinite(width) || width <= 0) return 0;
  return width;
};

const DEFAULT_FOOTNOTE_SEPARATOR_SPACING_BEFORE = 12;
const MAX_FOOTNOTE_LAYOUT_PASSES = 4;

const computeMaxFootnoteReserve = (layoutForPages: Layout, pageIndex: number, baseReserve = 0): number => {
  const page = layoutForPages.pages?.[pageIndex];
  if (!page) return 0;
  const pageSize = page.size ?? layoutForPages.pageSize ?? DEFAULT_PAGE_SIZE;
  const topMargin = normalizeMargin(page.margins?.top, DEFAULT_MARGINS.top);
  const bottomWithReserve = normalizeMargin(page.margins?.bottom, DEFAULT_MARGINS.bottom);
  const appliedReserve = page.footnoteReserved ?? baseReserve;
  const baseReserveSafe = Number.isFinite(appliedReserve) ? Math.max(0, appliedReserve) : 0;
  const bottomMargin = Math.max(0, bottomWithReserve - baseReserveSafe);
  // SD-2656: Word continues a footnote on the next page when it cannot fit below the body.
  const bodyMaxY = (page as { bodyMaxY?: number }).bodyMaxY;
  const maximumBand = maxFootnoteBand(pageSize.h - topMargin - bottomMargin);
  if (typeof bodyMaxY === 'number' && Number.isFinite(bodyMaxY) && bodyMaxY > topMargin) {
    return Math.min(maximumBand, Math.max(0, pageSize.h - bottomMargin - bodyMaxY));
  }
  return maximumBand;
};

type FootnoteLayoutPlan = {
  slicesByPage: Map<number, FootnoteSlice[]>;
  reserves: number[];
  hasContinuationByColumn: Map<string, boolean>;
  separatorSpacingBefore: number;
  ledgersByPage: Map<number, FootnotePageLedgerDraft>;
  overflowByPage?: Map<number, number>;
  truncatedIds?: string[];
  pendingAfterLastPageHeight?: number;
};

async function measureNoteBlocks(
  ids: Set<string>,
  blocksById: Map<string, FlowBlock[]>,
  constraints: { maxWidth: number; maxHeight: number },
  measureBlock: (block: FlowBlock, constraints: { maxWidth: number; maxHeight: number }) => Promise<Measure>,
  fontSignature: string,
  fontCapabilities: FontMeasureCapabilities | undefined,
  invocationMeasures: Map<string, Measure>,
  retainedSeed: FootnoteReserveSeed | null,
): Promise<{ blocks: FlowBlock[]; measuresById: Map<string, Measure> }> {
  const needed = new Map<string, FlowBlock>();
  ids.forEach((id) => {
    const blocks = blocksById.get(id) ?? [];
    blocks.forEach((block) => {
      if (block?.id && !needed.has(block.id)) {
        needed.set(block.id, block);
      }
    });
  });

  const blocks = Array.from(needed.values());
  const measuresById = new Map<string, Measure>();
  const canRetainMeasurements =
    retainedSeed?.fontSignature === fontSignature &&
    retainedSeed.footnoteMeasurementWidth === constraints.maxWidth &&
    retainedSeed.measurementHeight === constraints.maxHeight;
  await Promise.all(
    blocks.map(async (block) => {
      const retained =
        invocationMeasures.get(block.id) ??
        (canRetainMeasurements && retainedSeed.noteBlocksByBlockId?.get(block.id) === block
          ? retainedSeed.noteMeasuresByBlockId?.get(block.id)
          : undefined);
      if (retained) {
        hydrateTabRunWidthsFromMeasure(block, retained);
        invocationMeasures.set(block.id, retained);
        measuresById.set(block.id, retained);
        return;
      }
      const cached = measureCache.get(
        block,
        constraints.maxWidth,
        constraints.maxHeight,
        fontSignature,
        fontCapabilities,
      );
      if (cached) {
        hydrateTabRunWidthsFromMeasure(block, cached);
        invocationMeasures.set(block.id, cached);
        measuresById.set(block.id, cached);
        return;
      }
      const measurement = await measureBlock(block, constraints);
      measureCache.set(
        block,
        constraints.maxWidth,
        constraints.maxHeight,
        measurement,
        fontSignature,
        fontCapabilities,
      );
      invocationMeasures.set(block.id, measurement);
      measuresById.set(block.id, measurement);
    }),
  );
  return {
    blocks,
    measuresById: measuresById.size === invocationMeasures.size ? invocationMeasures : measuresById,
  };
}

function validateRetainedNoteMeasurePlane(
  blocksByNoteId: ReadonlyMap<string, readonly FlowBlock[]>,
  seed: FootnoteReserveSeed | null,
): Map<string, Measure> | null {
  const retainedBlocks = seed?.noteBlocksByBlockId;
  const retainedMeasures = seed?.noteMeasuresByBlockId;
  if (!retainedBlocks || !retainedMeasures || retainedBlocks.size !== retainedMeasures.size) return null;
  let observed = 0;
  for (const blocks of blocksByNoteId.values()) {
    for (const block of blocks) {
      if (
        !block?.id ||
        !retainedBlocks.has(block.id) ||
        retainedBlocks.get(block.id) !== block ||
        !retainedMeasures.has(block.id)
      )
        return null;
      observed += 1;
    }
  }
  return observed === retainedBlocks.size ? retainedMeasures : null;
}

function readRetainedNoteMeasureSubset(
  blocksByNoteId: ReadonlyMap<string, readonly FlowBlock[]>,
  seed: FootnoteReserveSeed | null,
): { blocksByBlockId: Map<string, FlowBlock>; measuresByBlockId: Map<string, Measure> } | null {
  const retainedBlocks = seed?.noteBlocksByBlockId;
  const retainedMeasures = seed?.noteMeasuresByBlockId;
  if (!retainedBlocks || !retainedMeasures || retainedBlocks.size !== retainedMeasures.size) return null;
  const blocksByBlockId = new Map<string, FlowBlock>();
  const measuresByBlockId = new Map<string, Measure>();
  for (const blocks of blocksByNoteId.values()) {
    for (const block of blocks) {
      const measure = block?.id ? retainedMeasures.get(block.id) : undefined;
      if (
        !block?.id ||
        blocksByBlockId.has(block.id) ||
        retainedBlocks.get(block.id) !== block ||
        measure === undefined
      )
        return null;
      blocksByBlockId.set(block.id, block);
      measuresByBlockId.set(block.id, measure);
    }
  }
  return blocksByBlockId.size > 0 ? { blocksByBlockId, measuresByBlockId } : null;
}

function hydrateTabRunWidthsFromMeasure(block: FlowBlock, measure: Measure): void {
  if (!measure || !block) return;
  if (block.kind === 'paragraph' && measure.kind === 'paragraph') {
    hydrateParagraphTabRunWidths(block as ParagraphBlock, measure as ParagraphMeasure);
    return;
  }
  if (block.kind === 'table' && measure.kind === 'table') {
    const blockRows = (block as { rows?: unknown[] }).rows;
    const measureRows = (measure as TableMeasure).rows;
    if (!Array.isArray(blockRows) || !Array.isArray(measureRows)) return;
    for (let rowIndex = 0; rowIndex < blockRows.length; rowIndex += 1) {
      const blockCells = (blockRows[rowIndex] as { cells?: unknown[] } | undefined)?.cells;
      const measureCells = measureRows[rowIndex]?.cells;
      if (!Array.isArray(blockCells) || !Array.isArray(measureCells)) continue;
      for (let cellIndex = 0; cellIndex < blockCells.length; cellIndex += 1) {
        const blockCell = blockCells[cellIndex] as { blocks?: FlowBlock[]; paragraph?: FlowBlock } | undefined;
        const measureCell = measureCells[cellIndex];
        if (!blockCell || !measureCell) continue;
        if (Array.isArray(blockCell.blocks) && Array.isArray(measureCell.blocks)) {
          for (let blockIndex = 0; blockIndex < blockCell.blocks.length; blockIndex += 1) {
            const nestedMeasure = measureCell.blocks[blockIndex];
            if (nestedMeasure) hydrateTabRunWidthsFromMeasure(blockCell.blocks[blockIndex]!, nestedMeasure);
          }
        }
        if (blockCell.paragraph && measureCell.paragraph) {
          hydrateTabRunWidthsFromMeasure(blockCell.paragraph, measureCell.paragraph);
        }
      }
    }
  }
}

function hydrateParagraphTabRunWidths(block: ParagraphBlock, measure: ParagraphMeasure): void {
  const runs = block.runs;
  if (!Array.isArray(runs)) return;
  const lines = measure.lines;
  if (!Array.isArray(lines)) return;
  for (const line of lines) {
    const tabWidths = (line as { tabWidths?: Record<number, number> }).tabWidths;
    if (!tabWidths) continue;
    for (const key of Object.keys(tabWidths)) {
      const run = runs[Number(key)];
      if (run && run.kind === 'tab' && Object.isExtensible(run)) {
        (run as { width?: number }).width = tabWidths[Number(key)]!;
      }
    }
  }
}

function computeNoteBodyHeights(
  footnotesInput: FootnotesLayoutInput,
  measures: Map<string, Measure>,
): { totalMap: Map<string, number>; firstLineMap: Map<string, number> } {
  const totalMap = new Map<string, number>();
  const firstLineMap = new Map<string, number>();
  footnotesInput.blocksById.forEach((blocks, footnoteId) => {
    let total = 0;
    let firstLine = 0;
    for (const block of blocks) {
      const measure = measures.get(block.id);
      if (!measure) continue;
      if (measure.kind === 'paragraph') {
        const measureH = (measure as { totalHeight?: number }).totalHeight;
        if (typeof measureH === 'number' && Number.isFinite(measureH)) total += measureH;
        const spacing = (block as { attrs?: { spacing?: { after?: number; lineSpaceAfter?: number } } }).attrs?.spacing;
        const after = spacing?.after ?? spacing?.lineSpaceAfter;
        if (typeof after === 'number' && Number.isFinite(after) && after > 0) total += after;
        if (firstLine === 0) {
          const lines = (measure as { lines?: Array<{ lineHeight?: number }> }).lines;
          const lh = lines && lines.length > 0 ? lines[0].lineHeight : undefined;
          if (typeof lh === 'number' && Number.isFinite(lh) && lh > 0) firstLine = lh;
        }
      } else if (measure.kind === 'image' || measure.kind === 'drawing') {
        const measureH = (measure as { height?: number }).height;
        if (typeof measureH === 'number' && Number.isFinite(measureH)) total += measureH;
        if (firstLine === 0 && typeof measureH === 'number' && Number.isFinite(measureH)) firstLine = measureH;
      } else if (measure.kind === 'table') {
        const measureH = (measure as { totalHeight?: number }).totalHeight;
        if (typeof measureH === 'number' && Number.isFinite(measureH)) total += measureH;
        if (firstLine === 0 && typeof measureH === 'number' && Number.isFinite(measureH)) firstLine = measureH;
      } else if (measure.kind === 'list' && block.kind === 'list') {
        for (const item of block.items) {
          const itemMeasure = measure.items.find((entry) => entry.itemId === item.id);
          if (!itemMeasure?.paragraph?.lines) continue;
          for (const line of itemMeasure.paragraph.lines) total += line.lineHeight ?? 0;
          total += getParagraphSpacingAfter(item.paragraph);
        }
        if (firstLine === 0) {
          const firstItem = measure.items[0];
          const lh = firstItem?.paragraph?.lines?.[0]?.lineHeight;
          if (typeof lh === 'number' && Number.isFinite(lh) && lh > 0) firstLine = lh;
        }
      }
    }
    if (total > 0) totalMap.set(footnoteId, total);
    if (firstLine > 0) firstLineMap.set(footnoteId, firstLine);
  });
  return { totalMap, firstLineMap };
}

function prepareFreshDocumentCoupledFootnotes(input: {
  footnotes: FootnotesLayoutInput;
  measuresByBlockId: Map<string, Measure>;
  bodyHeightByNoteId: Map<string, number>;
  firstLineHeightByNoteId: Map<string, number>;
  options: LayoutOptions;
  headerFooterGeometryFingerprint: string;
}): PreparedCoupledFootnoteLayout | null {
  const noteIds = [...new Set(input.footnotes.refs.map((reference) => reference.id))];
  if (noteIds.length === 0 || noteIds.length !== input.footnotes.blocksById.size) return null;

  const blocksById = new Map<string, FlowBlock>();
  const rangesByFootnoteId = new Map<string, FootnoteRange[]>();
  for (const noteId of noteIds) {
    const blocks = input.footnotes.blocksById.get(noteId);
    if (!blocks?.length || !input.bodyHeightByNoteId.has(noteId) || !input.firstLineHeightByNoteId.has(noteId))
      return null;
    for (const block of blocks) {
      if (!block.id || blocksById.has(block.id) || !input.measuresByBlockId.has(block.id)) return null;
      blocksById.set(block.id, block);
    }
    rangesByFootnoteId.set(noteId, buildFootnoteRanges(blocks, input.measuresByBlockId));
  }
  if (blocksById.size !== input.measuresByBlockId.size) return null;

  const gap =
    typeof input.footnotes.gap === 'number' && Number.isFinite(input.footnotes.gap)
      ? Math.max(0, input.footnotes.gap)
      : 2;
  const topPadding =
    typeof input.footnotes.topPadding === 'number' && Number.isFinite(input.footnotes.topPadding)
      ? Math.max(0, input.footnotes.topPadding)
      : 6;
  const dividerHeight =
    typeof input.footnotes.dividerHeight === 'number' && Number.isFinite(input.footnotes.dividerHeight)
      ? Math.max(0, input.footnotes.dividerHeight)
      : 6;
  const separatorSpacingBefore = resolveSeparatorSpacingBefore(
    rangesByFootnoteId,
    input.measuresByBlockId,
    input.footnotes.separatorSpacingBefore,
    DEFAULT_FOOTNOTE_SEPARATOR_SPACING_BEFORE,
  );
  const prepared = Object.freeze({
    pageSize: input.options.pageSize ?? DEFAULT_PAGE_SIZE,
    rangesByFootnoteId,
    measuresById: new Map(input.measuresByBlockId),
    fullHeightById: new Map(input.bodyHeightByNoteId),
    firstLineHeightById: new Map(input.firstLineHeightByNoteId),
    separatorSpacingBefore,
    dividerHeight,
    continuationDividerHeight: dividerHeight,
    topPadding,
    gap,
  });
  const owner = createFootnoteCertificateOwner(prepared);
  const refs = Object.freeze(input.footnotes.refs.map((reference) => Object.freeze({ ...reference })));
  const refIndexesByBlock = new Map<string, number[]>();
  const refIndexById = new Map<string, number>();
  for (const [index, reference] of input.footnotes.refs.entries()) {
    if (!reference.blockId || refIndexById.has(reference.id)) return null;
    const indexes = refIndexesByBlock.get(reference.blockId) ?? [];
    indexes.push(index);
    refIndexesByBlock.set(reference.blockId, indexes);
    refIndexById.set(reference.id, index);
  }
  const extraBlocks = [...blocksById.values()];
  const extraMeasures = extraBlocks.map((block) => input.measuresByBlockId.get(block.id)!);

  return {
    retained: issueCoupledFootnoteState({
      owner,
      prepared,
      headerFooterGeometryFingerprint: input.headerFooterGeometryFingerprint,
      reserves: Object.freeze([]),
      notePageIndexes: Object.freeze([]),
      refs,
      referencePlaneIdentity: input.footnotes.refs,
      noteBlocksPlaneIdentity: input.footnotes.blocksById,
      referenceTopologyRevision: input.footnotes.referenceTopologyRevision,
      refIndexesByBlock,
      refIndexById,
      blocksById,
      measuresById: prepared.measuresById,
      extraBlocks,
      extraMeasures,
      extraIndexById: new Map(extraBlocks.map((block, index) => [block.id, index])),
    }),
    footnotes: input.footnotes,
    freshDocumentStart: true,
  };
}

function readMeasuredLayoutEquivalentCoupledNotePlane(input: {
  retained: CoupledFootnoteRetainedState | null | undefined;
  footnotes: FootnotesLayoutInput;
  measuresByBlockId: ReadonlyMap<string, Measure>;
  bodyHeightByNoteId: ReadonlyMap<string, number>;
  firstLineHeightByNoteId: ReadonlyMap<string, number>;
}): { blocksByBlockId: Map<string, FlowBlock>; measuresByBlockId: ReadonlyMap<string, Measure> } | null {
  const { retained, footnotes, measuresByBlockId, bodyHeightByNoteId, firstLineHeightByNoteId } = input;
  if (!retained || !issuedCoupledFootnoteStates.has(retained)) return null;
  const noteIds = footnotes.refs.map((reference) => reference.id);
  const uniqueNoteIds = new Set(noteIds);
  if (
    noteIds.length === 0 ||
    uniqueNoteIds.size !== noteIds.length ||
    uniqueNoteIds.size !== footnotes.blocksById.size ||
    [...footnotes.blocksById.keys()].some((noteId) => !uniqueNoteIds.has(noteId))
  ) {
    return null;
  }

  const blocksByBlockId = new Map<string, FlowBlock>();
  const rangesByNoteId = new Map<string, FootnoteRange[]>();
  for (const noteId of noteIds) {
    const blocks = footnotes.blocksById.get(noteId);
    const retainedRanges = retained.prepared.rangesByFootnoteId.get(noteId);
    if (!blocks?.length || !retainedRanges || !retained.refIndexById.has(noteId)) return null;
    for (const block of blocks) {
      const retainedBlock = retained.blocksById.get(block.id);
      const retainedMeasure = retained.prepared.measuresById.get(block.id);
      const currentMeasure = measuresByBlockId.get(block.id);
      if (!block.id || blocksByBlockId.has(block.id) || !retainedBlock || !retainedMeasure || !currentMeasure) {
        return null;
      }
      if (
        (block !== retainedBlock || currentMeasure !== retainedMeasure) &&
        !areChangedFootnoteBlockFramesEquivalent(retainedBlock, block, retainedMeasure, currentMeasure)
      ) {
        return null;
      }
      if (
        currentMeasure !== retainedMeasure &&
        (retainedMeasure.kind !== 'paragraph' ||
          currentMeasure.kind !== 'paragraph' ||
          retainedMeasure.lines.length !== currentMeasure.lines.length ||
          retainedMeasure.lines.some((line, index) => line.lineHeight !== currentMeasure.lines[index].lineHeight))
      ) {
        return null;
      }
      blocksByBlockId.set(block.id, block);
    }
    const currentRanges = buildFootnoteRanges(blocks, measuresByBlockId);
    if (!areFootnoteRangesLayoutEquivalent(retainedRanges, currentRanges)) return null;
    if (
      bodyHeightByNoteId.get(noteId) !== retained.prepared.fullHeightById.get(noteId) ||
      firstLineHeightByNoteId.get(noteId) !== retained.prepared.firstLineHeightById.get(noteId)
    ) {
      return null;
    }
    rangesByNoteId.set(noteId, currentRanges);
  }
  if (blocksByBlockId.size !== measuresByBlockId.size) return null;
  if (
    resolveSeparatorSpacingBefore(
      rangesByNoteId,
      measuresByBlockId,
      footnotes.separatorSpacingBefore,
      DEFAULT_FOOTNOTE_SEPARATOR_SPACING_BEFORE,
    ) !== retained.prepared.separatorSpacingBefore
  ) {
    return null;
  }
  return { blocksByBlockId, measuresByBlockId };
}

export interface IncrementalLayoutExecutionControl {
  signal?: AbortSignal;
  /** Budget-aware host-task yield; may resolve immediately. */
  yieldToHost?: (checkpoint?: LayoutExecutionCheckpoint) => Promise<void>;
  /** Measurement checkpoints default to 32 blocks; nested layout checkpoints default to 16. */
  yieldEveryBlocks?: number;
  /** Time-aware mounted probe. Null is the allocation-free under-budget path. */
  checkpointIfDue?: (checkpoint?: LayoutExecutionCheckpoint) => Promise<void> | null;
  progressive?: { firstBatchPageCount?: number; restartBeforeBlockIndex?: number; restartBeforePageIndex?: number };
}

export function incrementalLayout(
  ...args: Parameters<typeof incrementalLayoutComplete>
): Promise<IncrementalLayoutResult> {
  const execution = args[11];
  if (!execution?.progressive) return incrementalLayoutComplete(...args);
  const session = new ProgressiveBridgeSession(execution.progressive.firstBatchPageCount ?? 1, execution.signal);
  session.restartBeforePageIndex = execution.progressive.restartBeforePageIndex;
  session.restartBeforeBlockIndex = execution.progressive.restartBeforeBlockIndex;
  const ownedExecution = { ...execution, signal: session.controller.signal };
  args[11] = ownedExecution;
  progressiveSessions.set(ownedExecution, session);
  const first = session.next();
  void incrementalLayoutComplete(...args).then(
    (result) => session.finish(result),
    (reason) => session.fail(reason),
  );
  return first;
}

async function incrementalLayoutComplete(
  previousBlocks: FlowBlock[],
  _previousLayout: Layout | null,
  nextBlocks: FlowBlock[],
  options: LayoutOptions,
  measureBlock: (block: FlowBlock, constraints: { maxWidth: number; maxHeight: number }) => Promise<Measure>,
  headerFooter?: {
    headerBlocks?: HeaderFooterBatch;
    footerBlocks?: HeaderFooterBatch;
    headerBlocksByRId?: Map<string, FlowBlock[]>;
    footerBlocksByRId?: Map<string, FlowBlock[]>;
    constraints: HeaderFooterConstraints;
    measure?: HeaderFooterMeasureFn;
    /**
     * When `false`, header/footer NUMPAGES/SECTIONPAGES fields keep their
     * source-cached DOCX text (em dash when absent) instead of resolving to
     * the current — possibly partial — page total. Defaults to exact.
     */
    pageCountFieldsExact?: boolean;
    /**
     * @deprecated Compatibility-only. Measurement identity is derived from
     * content, constraints, font signature, and page-count field mode; render
     * generation must not invalidate unchanged header/footer measurements.
     */
    cacheGeneration?: number;
  },
  previousMeasures?: Measure[] | null,
  fontRuntime?: {
    fontContext?: FontMeasureContext;
    previousFontSignature?: string;
    fontCapabilities?: FontMeasureCapabilities;
  },
  warmStart?: {
    footnoteReserveSeed?: FootnoteReserveSeed | null;
    /** Per-open-document diagnostic lifetime, including cold relayouts. */
    footnoteWarningOwner?: object;
    /** Host proved the authoritative note projection bundle was retained exactly. */
    noteMeasurePlaneRetainedExact?: true;
    /** Host proved this seed is an exact, geometry-equivalent subset of the current note plane. */
    noteMeasurePlaneRetainedSubset?: true;
    /** Extra note/decorative planes paired with the retained note bundle. */
    retainedFootnoteExtras?: { blocks: FlowBlock[]; measures: Measure[] };
    /** Bridge-issued pre-removal owner selected by the exact history source tx. */
    historyFootnoteRestoration?: {
      sourceTxId: string;
      restoredNoteIds: readonly string[];
      sourceSeed: FootnoteReserveSeed;
    };
    /** Current immutable host owner and the prior bridge-issued geometry seed. */
    headerFooterGeometry?: {
      ownerFingerprint: string;
      retainedSeed: HeaderFooterGeometrySeed | null;
    };
  },
  layoutReuse?: IncrementalLayoutReuseOptions,
  measureReuseProof?: IncrementalMeasureReuseProof,
  execution?: IncrementalLayoutExecutionControl,
): Promise<IncrementalLayoutResult> {
  const bridgeStartedAt = performance.now();
  const warningOwner = warmStart?.footnoteWarningOwner ?? _previousLayout;
  const emittedFootnoteWarningKeys =
    (warningOwner && footnoteWarningKeysByOwner.get(warningOwner)) ?? new Set<string>();
  if (warningOwner) footnoteWarningKeysByOwner.set(warningOwner, emittedFootnoteWarningKeys);
  const useCooperativeLayout = Boolean(execution?.signal || (execution?.yieldToHost && !execution.checkpointIfDue));
  const layoutExecution: LayoutExecutionControl | undefined =
    useCooperativeLayout && execution
      ? {
          ...(execution.signal ? { signal: execution.signal } : {}),
          ...(execution.checkpointIfDue
            ? {
                yieldToHost: async (checkpoint: LayoutExecutionCheckpoint) => {
                  const pending = execution.checkpointIfDue?.(checkpoint);
                  if (pending) await pending;
                },
              }
            : execution.yieldToHost
              ? { yieldToHost: (checkpoint: LayoutExecutionCheckpoint) => execution.yieldToHost!(checkpoint) }
              : {}),
          checkpointEveryBlocks: Math.max(1, Math.floor(execution.yieldEveryBlocks ?? 16)),
        }
      : undefined;
  const headerFooterExecution: HeaderFooterLayoutExecution | undefined = execution
    ? {
        ...layoutExecution,
        ...(execution.checkpointIfDue ? { checkpointIfDue: execution.checkpointIfDue } : {}),
      }
    : undefined;
  if (layoutExecution) {
    await checkpointLayoutExecution(layoutExecution, { phase: 'measure:block', index: 0, total: nextBlocks.length });
  }
  const observeMeasureConstraints = (
    measureBlock as typeof measureBlock & {
      observeConstraints?: (block: FlowBlock, constraints: { maxWidth: number; maxHeight: number }) => void;
    }
  ).observeConstraints;
  const sourcePreparationOwner = (measureBlock as typeof measureBlock & { paginationSourceOwner?: object })
    .paginationSourceOwner;
  const measureCallbackIntervals: Array<{ start: number; end: number }> = [];
  const timeMeasureCallback =
    (callback: HeaderFooterMeasureFn): HeaderFooterMeasureFn =>
    async (block, constraints) => {
      const start = performance.now();
      try {
        return await callback(block, constraints);
      } finally {
        measureCallbackIntervals.push({ start, end: performance.now() });
      }
    };
  measureBlock = timeMeasureCallback(measureBlock);
  if (headerFooter?.measure) {
    headerFooter = { ...headerFooter, measure: timeMeasureCallback(headerFooter.measure) };
  }
  const fontContext = fontRuntime?.fontContext ?? DEFAULT_FONT_MEASURE_CONTEXT;
  const fontSignature = fontContext.fontSignature;
  const previousFontSignature = fontRuntime?.previousFontSignature ?? '';
  const fontCapabilities = fontRuntime?.fontCapabilities;
  const hfTokenOptions: ResolveHeaderFooterTokensOptions | undefined =
    headerFooter?.pageCountFieldsExact === false ? { pageCountFieldsExact: false } : undefined;
  const headerFooterCacheSignature = fontSignature;
  if (previousFontSignature !== '' && previousFontSignature !== fontSignature) {
    clearRemeasureTextCaches();
  }
  const isSemanticFlow = options.flowMode === 'semantic';

  if (isSemanticFlow) {
    headerFooter = undefined;
    nextBlocks = rewriteSectionBreaksForSemanticFlow(nextBlocks, options);
  }

  const suppliedMeasureReuseProof = measureReuseProof ?? layoutReuse;
  const excludesLiveCrossReferences =
    retainedProofExcludesLiveCrossReferences(suppliedMeasureReuseProof?.dependencyProof) ||
    (sourcePreparationOwner != null &&
      canonicalPaginationSourceContainsCrossReferences(sourcePreparationOwner, nextBlocks) === false);
  let fieldTextSource =
    !excludesLiveCrossReferences && sourcePreparationOwner
      ? (readCanonicalPaginationTextSource(sourcePreparationOwner, nextBlocks) ?? nextBlocks)
      : nextBlocks;
  const hasLiveBodyCrossReferences =
    !excludesLiveCrossReferences && flowBlocksContainCrossReferenceMetadata(fieldTextSource);
  if (hasLiveBodyCrossReferences) {
    let resolved = cloneLiveCrossReferenceFieldBlocks(fieldTextSource);
    if (resolveLiveCrossReferences(resolved)) {
      if (fieldTextSource !== nextBlocks) {
        resolved = cloneLiveCrossReferenceFieldBlocks(nextBlocks);
        resolveLiveCrossReferences(resolved);
      }
      nextBlocks = resolved;
      fieldTextSource = nextBlocks;
    }
  }

  const liveCrossReferenceChangedBlockIds = hasLiveBodyCrossReferences
    ? collectChangedLiveCrossReferenceBlockIds(
        sourcePreparationOwner
          ? (readCanonicalPaginationTextSource(sourcePreparationOwner, previousBlocks) ?? previousBlocks)
          : previousBlocks,
        fieldTextSource,
        layoutReuse?.blockIdRewrites?.currentToPrevious,
      )
    : [];
  const liveCrossReferenceDirty =
    liveCrossReferenceChangedBlockIds.length > 0 && suppliedMeasureReuseProof?.provedDirtyRegion
      ? mergeLiveCrossReferenceDirtyRegion(
          suppliedMeasureReuseProof.provedDirtyRegion,
          liveCrossReferenceChangedBlockIds,
          layoutReuse?.currentBlockIndexById,
        )
      : null;
  if (liveCrossReferenceDirty && layoutReuse?.dependencyProof?.crossReferencesAbsent === false) {
    layoutReuse = {
      ...layoutReuse,
      dirtyBlockIds: [...new Set([...(layoutReuse.dirtyBlockIds ?? []), ...liveCrossReferenceChangedBlockIds])],
      provedDirtyRegion: liveCrossReferenceDirty,
    };
  }
  const effectiveDirtyRegionProof = liveCrossReferenceDirty ?? suppliedMeasureReuseProof?.provedDirtyRegion;
  const effectiveMeasureReuseProof = (() => {
    if (!suppliedMeasureReuseProof || !liveCrossReferenceDirty) return suppliedMeasureReuseProof;
    const constraints = new Map(suppliedMeasureReuseProof.provedDirtyMeasureConstraints ?? []);
    const perSectionConstraints = computePerSectionConstraints(options, nextBlocks);
    for (const blockId of liveCrossReferenceChangedBlockIds) {
      if (constraints.has(blockId)) continue;
      const index = suppliedMeasureReuseProof.currentBlockIndexById?.get(blockId);
      const resolved = index == null ? undefined : perSectionConstraints[index];
      if (resolved) constraints.set(blockId, resolved);
    }
    return {
      ...suppliedMeasureReuseProof,
      provedDirtyRegion: liveCrossReferenceDirty,
      provedDirtyMeasureConstraints: constraints,
    };
  })();

  let blocksByKind: Record<FlowBlock['kind'], number> | undefined;
  const bodyBlocksMeasuredByKind = createFlowBlockKindCounters();

  const headerFooterOnlyProof = layoutReuse?.provedHeaderFooterOnlyRefresh;
  const headerFooterBodyReferencesRetained =
    !isSemanticFlow &&
    headerFooterOnlyProof?.bodyProjectionRetainedExact === true &&
    headerFooterOnlyProof.bodyLayoutInputsUnchanged === true &&
    previousBlocks.length === nextBlocks.length &&
    previousBlocks.every((block, index) => nextBlocks[index] === block) &&
    new Set(nextBlocks.map((block) => block.id)).size === nextBlocks.length;
  const dirty = headerFooterBodyReferencesRetained
    ? {
        firstDirtyIndex: nextBlocks.length,
        lastStableIndex: nextBlocks.length - 1,
        insertedBlockIds: [],
        deletedBlockIds: [],
        changedBlockIds: [],
        stableBlockIds: new Set(nextBlocks.map((block) => block.id)),
      }
    : (effectiveDirtyRegionProof ?? computeDirtyRegions(previousBlocks, nextBlocks));
  const CONTENT_ADOPTION_MISS_THRESHOLD = 4;

  const provedDirtyMeasurePacket =
    (effectiveMeasureReuseProof?.dependencyProof?.profile === 'single-section-local-text' ||
      effectiveMeasureReuseProof?.dependencyProof?.profile === 'document-start-local-text' ||
      effectiveMeasureReuseProof?.dependencyProof?.profile === 'page-checkpoint-local-text') &&
    effectiveMeasureReuseProof.dependencyProof.blockIdsUnchanged === true &&
    effectiveMeasureReuseProof.dependencyProof.blockIdsUnique === true &&
    validateIncrementalPaginationProof(effectiveMeasureReuseProof.dependencyProof) == null &&
    effectiveMeasureReuseProof.dependencyProof.renderInputsUnchanged === true &&
    effectiveMeasureReuseProof.provedDirtyRegion === dirty &&
    effectiveMeasureReuseProof.currentBlockIndexById != null &&
    Array.isArray(previousMeasures) &&
    previousMeasures.length === previousBlocks.length
      ? validateProvedDirtyMeasurePacket({
          blocks: nextBlocks,
          previousBlocks,
          previousMeasures: previousMeasures!,
          dirty,
          previousBlockIndexById: effectiveMeasureReuseProof.previousBlockIndexById ?? null,
          currentBlockIndexById: effectiveMeasureReuseProof.currentBlockIndexById,
          currentToPreviousBlockId: layoutReuse?.blockIdRewrites?.currentToPrevious ?? null,
          dirtyMeasureConstraints: effectiveMeasureReuseProof.provedDirtyMeasureConstraints ?? null,
          requiresExactConstraints: effectiveMeasureReuseProof.dependencyProof.profile !== 'single-section-local-text',
        })
      : null;
  const provedDirtyMeasureCandidate = provedDirtyMeasurePacket != null;

  let perSectionConstraints =
    provedDirtyMeasureCandidate || headerFooterBodyReferencesRetained
      ? null
      : computePerSectionConstraints(options, nextBlocks);

  const { measurementWidth, measurementHeight } = resolveMeasurementConstraints(
    options,
    provedDirtyMeasureCandidate ? undefined : nextBlocks,
  );

  if (measurementWidth <= 0 || measurementHeight <= 0) {
    throw new Error('incrementalLayout: invalid measurement constraints resolved from options');
  }

  const hasPreviousMeasures = Array.isArray(previousMeasures) && previousMeasures.length === previousBlocks.length;
  const previousConstraints =
    hasPreviousMeasures && !isSemanticFlow && !headerFooterBodyReferencesRetained
      ? resolveMeasurementConstraints(options, provedDirtyMeasureCandidate ? undefined : previousBlocks)
      : null;
  const canReusePreviousMeasures =
    hasPreviousMeasures &&
    fontSignature === previousFontSignature &&
    (headerFooterBodyReferencesRetained ||
      (previousConstraints?.measurementWidth === measurementWidth &&
        previousConstraints?.measurementHeight === measurementHeight));
  if (!canReusePreviousMeasures && perSectionConstraints == null) {
    perSectionConstraints = computePerSectionConstraints(options, nextBlocks);
  }
  const previousPerSectionConstraints =
    canReusePreviousMeasures && !provedDirtyMeasureCandidate
      ? computePerSectionConstraints(options, previousBlocks)
      : null;
  const previousMeasuresById =
    canReusePreviousMeasures && !provedDirtyMeasureCandidate
      ? new Map(previousBlocks.map((block, index) => [block.id, previousMeasures![index]]))
      : null;
  const previousConstraintsById =
    canReusePreviousMeasures && !provedDirtyMeasureCandidate
      ? new Map(previousBlocks.map((block, index) => [block.id, previousPerSectionConstraints![index]]))
      : null;

  const provedDirtyMeasure = provedDirtyMeasureCandidate && canReusePreviousMeasures ? provedDirtyMeasurePacket : null;
  const measurementEquivalentChangedBlockIds = new Set<string>();
  const indexedBlocksAreUnique = effectiveMeasureReuseProof?.dependencyProof?.blockIdsUnique === true;
  const hasUniqueBlockIndexes =
    indexedBlocksAreUnique &&
    effectiveMeasureReuseProof?.previousBlockIndexById &&
    effectiveMeasureReuseProof?.currentBlockIndexById;
  if (
    fontCapabilities &&
    dirty.changedBlockIds.length > 0 &&
    (hasUniqueBlockIndexes || dirty.changedBlockIds.length === 1)
  ) {
    const readChangedBlock = (
      blocks: readonly FlowBlock[],
      indexById: ReadonlyMap<string, number> | null | undefined,
      blockId: string,
    ): FlowBlock | null => {
      if (indexedBlocksAreUnique && indexById) {
        const index = indexById.get(blockId);
        const block = index == null ? undefined : blocks[index];
        return block?.id === blockId ? block : null;
      }
      let match: FlowBlock | null = null;
      for (const block of blocks) {
        if (block.id !== blockId) continue;
        if (match) return null;
        match = block;
      }
      return match;
    };
    for (const blockId of dirty.changedBlockIds) {
      const previousBlock = readChangedBlock(
        previousBlocks,
        effectiveMeasureReuseProof?.previousBlockIndexById,
        blockId,
      );
      const nextBlock = readChangedBlock(nextBlocks, effectiveMeasureReuseProof?.currentBlockIndexById, blockId);
      if (provedDirtyMeasure && previousBlock?.kind === 'table' && nextBlock?.kind === 'table') continue;
      if (
        previousBlock &&
        nextBlock &&
        hashMeasureContent(previousBlock, fontCapabilities) === hashMeasureContent(nextBlock, fontCapabilities)
      ) {
        measurementEquivalentChangedBlockIds.add(blockId);
      }
    }
  }
  const invalidatedMeasureBlockIds = [
    ...new Set([
      ...dirty.changedBlockIds.filter((blockId) => !measurementEquivalentChangedBlockIds.has(blockId)),
      ...dirty.deletedBlockIds,
    ]),
  ];
  if (invalidatedMeasureBlockIds.length > 0) {
    measureCache.invalidate(invalidatedMeasureBlockIds);
  }

  const measureStart = performance.now();
  const inputPreparationMs = measureStart - bridgeStartedAt;
  let measures: Measure[] = [];
  let completeMeasureRoot: PersistentMeasureNode | null = null;
  const appendMeasure = (measure: Measure): void => {
    completeMeasureRoot = insertPersistentMeasureSeed(completeMeasureRoot, measures.length, measure);
    measures.push(measure);
  };
  let cacheHits = 0;
  let cacheMisses = 0;
  let reusedMeasures = 0;
  let cacheLookupTime = 0;
  let cacheWriteTime = 0;
  let contentAdoptionTime = 0;
  let actualMeasureTime = 0;
  let bodyMeasureCacheReads = 0;
  let bodyMeasureCacheWrites = 0;
  let bodyMeasureCacheKeyComputations = 0;
  let measureContentSignatureComputations = 0;

  let previousMeasuresByContent: Map<string, Measure> | null | undefined;
  const adoptPreviousMeasureByContent = (
    block: FlowBlock,
    maxWidth: number,
    maxHeight: number,
  ): Measure | undefined => {
    if (!canReusePreviousMeasures) return undefined;
    if (previousMeasuresByContent === undefined) {
      previousMeasuresByContent = new Map();
      for (let index = 0; index < previousBlocks.length; index++) {
        const previousBlock = previousBlocks[index];
        if (previousBlock.kind === 'sectionBreak') continue;
        const constraints = previousPerSectionConstraints![index];
        measureContentSignatureComputations += 1;
        const key = `${hashMeasureContent(previousBlock, fontCapabilities)}@${constraints.maxWidth}x${constraints.maxHeight}`;
        if (!previousMeasuresByContent.has(key)) previousMeasuresByContent.set(key, previousMeasures![index]);
      }
    }
    measureContentSignatureComputations += 1;
    return (
      previousMeasuresByContent?.get(`${hashMeasureContent(block, fontCapabilities)}@${maxWidth}x${maxHeight}`) ??
      undefined
    );
  };

  const yieldEveryBlocks = Math.max(1, Math.floor(execution?.yieldEveryBlocks ?? 32));
  const checkpointMeasurement = (blockIndex: number, totalBlocks: number): Promise<void> | null => {
    throwIfLayoutExecutionAborted(layoutExecution);
    const pending = execution?.checkpointIfDue?.({
      phase: 'measure:block',
      index: blockIndex,
      total: totalBlocks,
    });
    if (pending) return pending;
    if (!execution?.checkpointIfDue && blockIndex > 0 && blockIndex % yieldEveryBlocks === 0) {
      return layoutExecution
        ? checkpointLayoutExecution(layoutExecution, {
            phase: 'measure:block',
            index: blockIndex,
            total: totalBlocks,
          })
        : null;
    }
    return null;
  };
  const checkpointPhaseIfDue = async (): Promise<void> => {
    throwIfLayoutExecutionAborted(layoutExecution);
    const pending = execution?.checkpointIfDue?.();
    if (pending) await pending;
    throwIfLayoutExecutionAborted(layoutExecution);
  };

  if (headerFooterBodyReferencesRetained && canReusePreviousMeasures) {
    measures = previousMeasures!;
    reusedMeasures = nextBlocks.length;
  } else if (provedDirtyMeasure) {
    const overrides = new Map<number, Measure>();
    let dirtyMeasureIndex = 0;
    for (const blockId of provedDirtyMeasure.dirtyBlockIds) {
      const checkpoint = checkpointMeasurement(dirtyMeasureIndex, provedDirtyMeasure.dirtyBlockIds.length);
      if (checkpoint) {
        await checkpoint;
        throwIfLayoutExecutionAborted(layoutExecution);
      }
      dirtyMeasureIndex += 1;
      const blockIndex = provedDirtyMeasure.currentBlockIndexById.get(blockId)!;
      const block = nextBlocks[blockIndex]!;
      const constraints = provedDirtyMeasure.dirtyMeasureConstraints?.get(blockId) ?? {
        maxWidth: measurementWidth,
        maxHeight: measurementHeight,
      };
      observeMeasureConstraints?.(block, constraints);
      const measureBlockStart = performance.now();
      const previousBlockIndex = effectiveMeasureReuseProof?.previousBlockIndexById?.get(blockId) ?? blockIndex;
      const previousBlock = previousBlocks[previousBlockIndex];
      const previousMeasure = previousMeasures![previousBlockIndex];
      const measurementConstraints =
        block.kind === 'table' &&
        previousBlock?.kind === 'table' &&
        previousBlock.id === block.id &&
        previousMeasure?.kind === 'table'
          ? { ...constraints, retainedTable: { block: previousBlock, measure: previousMeasure } }
          : constraints;
      const measurement = await measureBlock(block, measurementConstraints);
      actualMeasureTime += performance.now() - measureBlockStart;
      bodyBlocksMeasuredByKind[block.kind] += 1;
      if (block.kind !== 'table') {
        const cacheWriteStart = performance.now();
        measureCache.set(
          block,
          constraints.maxWidth,
          constraints.maxHeight,
          measurement,
          fontSignature,
          fontCapabilities,
        );
        cacheWriteTime += performance.now() - cacheWriteStart;
        bodyMeasureCacheWrites += 1;
        bodyMeasureCacheKeyComputations += 1;
      }
      overrides.set(blockIndex, measurement);
      cacheMisses += 1;
    }
    if (provedDirtyMeasure.measureSplice) {
      measures = previousMeasures!.slice();
      const { atIndex, deleteCount, insertCount } = provedDirtyMeasure.measureSplice;
      const anchorMeasure = measures[Math.max(0, atIndex - 1)] ?? measures[atIndex];
      if (insertCount > 0 && !anchorMeasure) {
        throw new Error('incrementalLayout: structural measure splice anchor missing');
      }
      measures.splice(atIndex, deleteCount, ...Array.from({ length: insertCount }, () => anchorMeasure!));
      for (const [index, measurement] of overrides) measures[index] = measurement;
      if (measures.length !== nextBlocks.length) {
        throw new Error('incrementalLayout: structural measure splice cardinality mismatch');
      }
      measures = trackMeasureArray(measures);
    } else {
      measures = createMeasureOverlay(previousMeasures!, overrides);
    }
    reusedMeasures = nextBlocks.length - overrides.size;
  } else {
    blocksByKind = createFlowBlockKindCounters();
    for (let blockIndex = 0; blockIndex < nextBlocks.length; blockIndex++) {
      const checkpoint = checkpointMeasurement(blockIndex, nextBlocks.length);
      if (checkpoint) {
        await checkpoint;
        throwIfLayoutExecutionAborted(layoutExecution);
      }
      const block = nextBlocks[blockIndex];
      blocksByKind[block.kind] += 1;
      if (block.kind === 'sectionBreak') {
        appendMeasure({ kind: 'sectionBreak' });
        continue;
      }

      const sectionConstraints = perSectionConstraints![blockIndex];
      const blockMeasureWidth = sectionConstraints.maxWidth;
      const blockMeasureHeight = sectionConstraints.maxHeight;
      observeMeasureConstraints?.(block, sectionConstraints);

      if (canReusePreviousMeasures && dirty.stableBlockIds.has(block.id)) {
        const previousMeasure = previousMeasuresById?.get(block.id);
        const previousBlockConstraints = previousConstraintsById?.get(block.id);
        if (
          previousMeasure &&
          previousBlockConstraints?.maxWidth === blockMeasureWidth &&
          previousBlockConstraints?.maxHeight === blockMeasureHeight
        ) {
          hydrateTabRunWidthsFromMeasure(block, previousMeasure);
          appendMeasure(previousMeasure);
          reusedMeasures++;
          continue;
        }
      }

      const lookupStart = performance.now();
      const measureCacheKey = measureCache.prepareKey(
        block,
        blockMeasureWidth,
        blockMeasureHeight,
        fontSignature,
        fontCapabilities,
      );
      const cached = measureCache.getPrepared(measureCacheKey);
      cacheLookupTime += performance.now() - lookupStart;
      bodyMeasureCacheReads += 1;
      bodyMeasureCacheKeyComputations += 1;

      if (cached) {
        hydrateTabRunWidthsFromMeasure(block, cached);
        appendMeasure(cached);
        cacheHits++;
        continue;
      }

      if (
        previousMeasuresById != null &&
        (!previousMeasuresById.has(block.id) || cacheMisses >= CONTENT_ADOPTION_MISS_THRESHOLD)
      ) {
        const adoptionStart = performance.now();
        const adopted = adoptPreviousMeasureByContent(block, blockMeasureWidth, blockMeasureHeight);
        contentAdoptionTime += performance.now() - adoptionStart;
        if (adopted) {
          hydrateTabRunWidthsFromMeasure(block, adopted);
          const cacheWriteStart = performance.now();
          measureCache.setPrepared(measureCacheKey, block.id, adopted);
          cacheWriteTime += performance.now() - cacheWriteStart;
          bodyMeasureCacheWrites += 1;
          appendMeasure(adopted);
          reusedMeasures++;
          continue;
        }
      }

      const measureBlockStart = performance.now();
      const measurement = await measureBlock(block, sectionConstraints);
      actualMeasureTime += performance.now() - measureBlockStart;
      bodyBlocksMeasuredByKind[block.kind] += 1;

      const cacheWriteStart = performance.now();
      measureCache.setPrepared(measureCacheKey, block.id, measurement);
      cacheWriteTime += performance.now() - cacheWriteStart;
      bodyMeasureCacheWrites += 1;
      appendMeasure(measurement);
      cacheMisses++;
    }
    measures = trackMeasureArray(measures, completeMeasureRoot);
  }
  const measureEnd = performance.now();
  const totalMeasureTime = measureEnd - measureStart;
  await checkpointPhaseIfDue();

  perfLog(
    `[Perf] 4.1 Measure all blocks: ${totalMeasureTime.toFixed(2)}ms (${cacheMisses} measured, ${cacheHits} cached, ${reusedMeasures} reused; ${cacheLookupTime.toFixed(2)}ms cache lookup, ${actualMeasureTime.toFixed(2)}ms DOM measure)`,
  );

  let headerContentHeights: Partial<Record<'default' | 'first' | 'even' | 'odd', number>> | undefined;

  let headerContentHeightsByRId: Map<string, number> | undefined;
  let headerContentHeightsBySectionRef: Map<string, number> | undefined;
  let headerPreLayoutTime = 0;

  const hasHeaderBlocks = headerFooter?.headerBlocks && Object.keys(headerFooter.headerBlocks).length > 0;
  const hasHeaderBlocksByRId = headerFooter?.headerBlocksByRId && headerFooter.headerBlocksByRId.size > 0;
  const sectionMetadata = options.sectionMetadata ?? [];
  const pageCountFieldsExact = headerFooter?.pageCountFieldsExact !== false;
  const retainedHeaderFooterGeometry = readReusableHeaderFooterGeometry({
    retainedSeed: warmStart?.headerFooterGeometry?.retainedSeed,
    ownerFingerprint: warmStart?.headerFooterGeometry?.ownerFingerprint,
    fontSignature,
    pageCountFieldsExact,
    constraints: headerFooter?.constraints ?? null,
    sectionMetadata,
  });
  const headerFooterGeometryReused = retainedHeaderFooterGeometry != null;
  let headerFooterPrelayoutComplete = true;
  let prelayoutPageResolver: PageResolver | undefined;
  let prelayoutPageResolverBuilt = false;
  let headerFooterPreLayoutBodyBlocksEnumerated = 0;
  let headerFooterPreLayoutSectionsEnumerated = 0;
  const getPrelayoutPageResolver = async (): Promise<PageResolver | undefined> => {
    if (prelayoutPageResolverBuilt) return prelayoutPageResolver;
    headerFooterPreLayoutBodyBlocksEnumerated = nextBlocks.length;
    headerFooterPreLayoutSectionsEnumerated = sectionMetadata.length;
    prelayoutPageResolver = layoutExecution
      ? await buildConservativePrelayoutPageResolverCooperatively(nextBlocks, sectionMetadata, layoutExecution)
      : buildConservativePrelayoutPageResolver(nextBlocks, sectionMetadata);
    prelayoutPageResolverBuilt = true;
    return prelayoutPageResolver;
  };
  if (retainedHeaderFooterGeometry) {
    headerContentHeights = retainedHeaderFooterGeometry.headerContentHeights
      ? { ...retainedHeaderFooterGeometry.headerContentHeights }
      : undefined;
    headerContentHeightsByRId = retainedHeaderFooterGeometry.headerContentHeightsByRId
      ? (retainedHeaderFooterGeometry.headerContentHeightsByRId as Map<string, number>)
      : undefined;
    headerContentHeightsBySectionRef = retainedHeaderFooterGeometry.headerContentHeightsBySectionRef
      ? (retainedHeaderFooterGeometry.headerContentHeightsBySectionRef as Map<string, number>)
      : undefined;
  }

  const measureHeightsByReference = async (
    kind: 'header' | 'footer',
    blocksByRId: Map<string, FlowBlock[]> | undefined,
    constraints: HeaderFooterConstraints,
    measureFn: HeaderFooterMeasureFn,
    pageResolver?: PageResolver,
  ): Promise<{
    heightsByRId?: Map<string, number>;
    heightsBySectionRef?: Map<string, number>;
  }> => {
    if (!blocksByRId || blocksByRId.size === 0) {
      return {};
    }

    const heightsByRId = new Map<string, number>();
    const heightsBySectionRef = new Map<string, number>();
    const sectionAwareGroups = buildSectionAwareHeaderFooterMeasurementGroups(
      kind,
      blocksByRId,
      sectionMetadata,
      constraints,
    );

    if (sectionAwareGroups.length > 0) {
      for (const group of sectionAwareGroups) {
        const blocks = blocksByRId.get(group.rId);
        if (!blocks || blocks.length === 0) continue;

        const layouts = await layoutHeaderFooterWithCache(
          { default: blocks },
          group.sectionConstraints,
          measureFn,
          headerMeasureCache,
          1,
          pageResolver,
          kind,
          headerFooterCacheSignature,
          (block, maxWidth, firstLineIndent, lineRegions) =>
            remeasureParagraph(block as ParagraphBlock, maxWidth, firstLineIndent, lineRegions, fontContext),
          hfTokenOptions,
          headerFooterExecution,
        );
        const layout = layouts.default?.layout;
        if (!layout || !(layout.height > 0)) continue;

        const nextHeight = Math.max(0, layout.height);
        const currentHeight = heightsByRId.get(group.rId) ?? 0;
        if (nextHeight > currentHeight) {
          heightsByRId.set(group.rId, nextHeight);
        }

        for (const sectionIndex of group.sectionIndices) {
          heightsBySectionRef.set(buildSectionAwareHeaderFooterLayoutKey(group.rId, sectionIndex), nextHeight);
        }
      }

      return {
        heightsByRId: heightsByRId.size > 0 ? heightsByRId : undefined,
        heightsBySectionRef: heightsBySectionRef.size > 0 ? heightsBySectionRef : undefined,
      };
    }

    for (const [rId, blocks] of blocksByRId) {
      if (!blocks || blocks.length === 0) continue;

      const layouts = await layoutHeaderFooterWithCache(
        { default: blocks },
        constraints,
        measureFn,
        headerMeasureCache,
        1,
        pageResolver,
        kind,
        headerFooterCacheSignature,
        (block, maxWidth, firstLineIndent, lineRegions) =>
          remeasureParagraph(block as ParagraphBlock, maxWidth, firstLineIndent, lineRegions, fontContext),
        hfTokenOptions,
        headerFooterExecution,
      );
      const layout = layouts.default?.layout;
      if (layout && layout.height > 0) {
        heightsByRId.set(rId, layout.height);
      }
    }

    return {
      heightsByRId: heightsByRId.size > 0 ? heightsByRId : undefined,
    };
  };

  if (!headerFooterGeometryReused && headerFooter?.constraints && (hasHeaderBlocks || hasHeaderBlocksByRId)) {
    const hfPreStart = performance.now();
    const measureFn = headerFooter.measure ?? measureBlock;

    invalidateHeaderFooterCache(
      headerMeasureCache,
      headerFooterCacheState,
      headerFooter.headerBlocks,
      headerFooter.footerBlocks,
      headerFooter.constraints,
      options.sectionMetadata,
    );

    const HEADER_PRELAYOUT_PLACEHOLDER_PAGE_COUNT = 1;
    const prelayoutPageResolver = await getPrelayoutPageResolver();

    type HeaderVariantType = 'default' | 'first' | 'even' | 'odd';
    const isValidHeaderType = (key: string): key is HeaderVariantType => {
      return ['default', 'first', 'even', 'odd'].includes(key);
    };

    headerContentHeights = {};

    if (hasHeaderBlocks && headerFooter.headerBlocks) {
      const preHeaderLayouts = await layoutHeaderFooterWithCache(
        headerFooter.headerBlocks,
        headerFooter.constraints,
        measureFn,
        headerMeasureCache,
        HEADER_PRELAYOUT_PLACEHOLDER_PAGE_COUNT,
        prelayoutPageResolver,
        'header',
        headerFooterCacheSignature,
        (block, maxWidth, firstLineIndent, lineRegions) =>
          remeasureParagraph(block as ParagraphBlock, maxWidth, firstLineIndent, lineRegions, fontContext),
        hfTokenOptions,
        headerFooterExecution,
      );

      for (const [type, value] of Object.entries(preHeaderLayouts)) {
        if (!isValidHeaderType(type)) continue;
        if (value?.layout && typeof value.layout.height === 'number') {
          const height = value.layout.height;
          if (Number.isFinite(height) && height >= 0) {
            headerContentHeights[type] = height;
          }
        }
      }
    }

    if (hasHeaderBlocksByRId && headerFooter.headerBlocksByRId) {
      const measuredHeights = await measureHeightsByReference(
        'header',
        headerFooter.headerBlocksByRId,
        headerFooter.constraints,
        measureFn,
        prelayoutPageResolver,
      );
      headerContentHeightsByRId = measuredHeights.heightsByRId;
      headerContentHeightsBySectionRef = measuredHeights.heightsBySectionRef;
    }

    const hfPreEnd = performance.now();
    headerPreLayoutTime = hfPreEnd - hfPreStart;
    perfLog(`[Perf] 4.1.5 Pre-layout headers for height: ${headerPreLayoutTime.toFixed(2)}ms`);
  }

  let footerContentHeights: Partial<Record<'default' | 'first' | 'even' | 'odd', number>> | undefined =
    retainedHeaderFooterGeometry?.footerContentHeights
      ? { ...retainedHeaderFooterGeometry.footerContentHeights }
      : undefined;

  let footerContentHeightsByRId: Map<string, number> | undefined =
    retainedHeaderFooterGeometry?.footerContentHeightsByRId
      ? (retainedHeaderFooterGeometry.footerContentHeightsByRId as Map<string, number>)
      : undefined;
  let footerContentHeightsBySectionRef: Map<string, number> | undefined =
    retainedHeaderFooterGeometry?.footerContentHeightsBySectionRef
      ? (retainedHeaderFooterGeometry.footerContentHeightsBySectionRef as Map<string, number>)
      : undefined;
  let footerPreLayoutTime = 0;

  const hasFooterBlocks = headerFooter?.footerBlocks && Object.keys(headerFooter.footerBlocks).length > 0;
  const hasFooterBlocksByRId = headerFooter?.footerBlocksByRId && headerFooter.footerBlocksByRId.size > 0;

  if (!headerFooterGeometryReused && headerFooter?.constraints && (hasFooterBlocks || hasFooterBlocksByRId)) {
    const footerPreStart = performance.now();
    const measureFn = headerFooter.measure ?? measureBlock;

    if (!hasHeaderBlocks && !hasHeaderBlocksByRId) {
      invalidateHeaderFooterCache(
        headerMeasureCache,
        headerFooterCacheState,
        headerFooter.headerBlocks,
        headerFooter.footerBlocks,
        headerFooter.constraints,
        options.sectionMetadata,
      );
    }

    const FOOTER_PRELAYOUT_PLACEHOLDER_PAGE_COUNT = 1;
    const prelayoutPageResolver = await getPrelayoutPageResolver();

    type FooterVariantType = 'default' | 'first' | 'even' | 'odd';
    const isValidFooterType = (key: string): key is FooterVariantType => {
      return ['default', 'first', 'even', 'odd'].includes(key);
    };

    footerContentHeights = {};

    try {
      if (hasFooterBlocks && headerFooter.footerBlocks) {
        const preFooterLayouts = await layoutHeaderFooterWithCache(
          headerFooter.footerBlocks,
          headerFooter.constraints,
          measureFn,
          headerMeasureCache,
          FOOTER_PRELAYOUT_PLACEHOLDER_PAGE_COUNT,
          prelayoutPageResolver,
          'footer',
          headerFooterCacheSignature,
          (block, maxWidth, firstLineIndent, lineRegions) =>
            remeasureParagraph(block as ParagraphBlock, maxWidth, firstLineIndent, lineRegions, fontContext),
          hfTokenOptions,
          headerFooterExecution,
        );

        for (const [type, value] of Object.entries(preFooterLayouts)) {
          if (!isValidFooterType(type)) continue;
          if (value?.layout && typeof value.layout.height === 'number') {
            const height = value.layout.height;
            if (Number.isFinite(height) && height >= 0) {
              footerContentHeights[type] = height;
            }
          }
        }
      }

      if (hasFooterBlocksByRId && headerFooter.footerBlocksByRId) {
        const measuredHeights = await measureHeightsByReference(
          'footer',
          headerFooter.footerBlocksByRId,
          headerFooter.constraints,
          measureFn,
          prelayoutPageResolver,
        );
        footerContentHeightsByRId = measuredHeights.heightsByRId;
        footerContentHeightsBySectionRef = measuredHeights.heightsBySectionRef;
      }
    } catch (error) {
      throwIfLayoutExecutionAborted(layoutExecution);
      if (isPrivateV2SourceToLayoutFailure(error)) throw error;
      console.error('[Layout] Footer pre-layout failed:', error);
      footerContentHeights = undefined;
      headerFooterPrelayoutComplete = false;
    }

    const footerPreEnd = performance.now();
    footerPreLayoutTime = footerPreEnd - footerPreStart;
    perfLog(`[Perf] 4.1.6 Pre-layout footers for height: ${footerPreLayoutTime.toFixed(2)}ms`);
  }

  const headerFooterGeometryFingerprint = headerFooterGeometryReused
    ? warmStart!.headerFooterGeometry!.retainedSeed!.geometryFingerprint
    : buildHeaderFooterGeometryFingerprint({
        headerContentHeights,
        footerContentHeights,
        headerContentHeightsByRId,
        headerContentHeightsBySectionRef,
        footerContentHeightsByRId,
        footerContentHeightsBySectionRef,
      });
  const hasHeaderFooterContent = Boolean(
    hasHeaderBlocks || hasHeaderBlocksByRId || hasFooterBlocks || hasFooterBlocksByRId,
  );
  const nextHeaderFooterGeometrySeed = headerFooterGeometryReused
    ? (warmStart?.headerFooterGeometry?.retainedSeed ?? null)
    : headerFooterPrelayoutComplete && hasHeaderFooterContent
      ? createHeaderFooterGeometrySeed({
          ownerFingerprint: warmStart?.headerFooterGeometry?.ownerFingerprint,
          fontSignature,
          pageCountFieldsExact,
          constraints: headerFooter?.constraints ?? null,
          sectionMetadata,
          requiredHeaderVariants: Object.keys(headerFooter?.headerBlocks ?? {}).filter(
            (key): key is 'default' | 'first' | 'even' | 'odd' =>
              key === 'default' || key === 'first' || key === 'even' || key === 'odd',
          ),
          requiredFooterVariants: Object.keys(headerFooter?.footerBlocks ?? {}).filter(
            (key): key is 'default' | 'first' | 'even' | 'odd' =>
              key === 'default' || key === 'first' || key === 'even' || key === 'odd',
          ),
          requiredHeaderRelationshipIds: [...(headerFooter?.headerBlocksByRId?.keys() ?? [])],
          requiredFooterRelationshipIds: [...(headerFooter?.footerBlocksByRId?.keys() ?? [])],
          geometryFingerprint: headerFooterGeometryFingerprint,
          geometry: {
            headerContentHeights,
            footerContentHeights,
            headerContentHeightsByRId,
            headerContentHeightsBySectionRef,
            footerContentHeightsByRId,
            footerContentHeightsBySectionRef,
          },
        })
      : null;

  const warmStartPreparationStart = performance.now();
  const earlyFootnotesInput = isFootnotesLayoutInput(options.footnotes) ? options.footnotes : null;
  const warmSeed = warmStart?.footnoteReserveSeed ?? null;
  const warmSeedBaseUsable =
    !isSemanticFlow &&
    warmSeed !== null &&
    warmSeed.reserves.some((h) => h > 0) &&
    warmSeed.fontSignature === fontSignature &&
    warmSeed.measurementWidth === measurementWidth &&
    earlyFootnotesInput !== null &&
    earlyFootnotesInput.refs.length > 0 &&
    earlyFootnotesInput.blocksById.size > 0;
  const retainedFootnoteAssignment = (() => {
    const assignment = warmSeed?.footnoteAssignment;
    const referenceTopologyRevision = earlyFootnotesInput?.referenceTopologyRevision;
    if (
      !warmSeedBaseUsable ||
      !assignment ||
      typeof referenceTopologyRevision !== 'string' ||
      referenceTopologyRevision.length === 0 ||
      assignment.referenceTopologyRevision !== referenceTopologyRevision ||
      !Number.isSafeInteger(assignment.referenceCount) ||
      assignment.referenceCount !== earlyFootnotesInput!.refs.length ||
      !Number.isSafeInteger(assignment.noteIdCount) ||
      assignment.noteIdCount < 1 ||
      !Number.isSafeInteger(assignment.assignedNoteIdCount) ||
      assignment.assignedNoteIdCount < 0 ||
      assignment.assignedNoteIdCount > assignment.noteIdCount ||
      !Array.isArray(assignment.referencePageIndexes) ||
      assignment.referencePageIndexes.length === 0 ||
      new Set(assignment.referencePageIndexes).size !== assignment.referencePageIndexes.length ||
      assignment.referencePageIndexes.some(
        (pageIndex) =>
          !Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= (_previousLayout?.pages.length ?? 0),
      )
    ) {
      return null;
    }
    return assignment;
  })();
  const retainedCoupledNotePlane =
    warmSeedBaseUsable && warmStart?.noteMeasurePlaneRetainedExact === true
      ? readExactCoupledNotePlane(warmSeed?.coupled, earlyFootnotesInput!.blocksById)
      : null;
  const retainedNoteMeasures =
    retainedCoupledNotePlane?.measuresByBlockId ??
    (warmSeedBaseUsable ? validateRetainedNoteMeasurePlane(earlyFootnotesInput!.blocksById, warmSeed!) : null);
  const retainedCurrentNotePlane =
    retainedCoupledNotePlane ??
    (warmSeedBaseUsable ? readRetainedNoteMeasureSubset(earlyFootnotesInput!.blocksById, warmSeed!) : null);
  const invocationNoteMeasures = retainedNoteMeasures ?? new Map<string, Measure>();
  const retainedNoteMeasurePlaneExact =
    warmStart?.noteMeasurePlaneRetainedExact === true && retainedNoteMeasures !== null;
  const warmSeedUsable =
    warmSeedBaseUsable &&
    (warmSeed!.measurementHeight === measurementHeight ||
      (provedDirtyMeasureCandidate && retainedNoteMeasurePlaneExact));
  const retainedNoteHeights = retainedCoupledNotePlane
    ? {
        totalMap: retainedCoupledNotePlane.totalMap,
        firstLineMap: retainedCoupledNotePlane.firstLineMap,
      }
    : retainedNoteMeasurePlaneExact &&
        warmSeed?.noteBodyHeightById instanceof Map &&
        warmSeed.noteFirstLineHeightById instanceof Map &&
        new Set(earlyFootnotesInput?.refs.map((reference) => reference.id) ?? []).size ===
          warmSeed.noteBodyHeightById.size &&
        [...new Set(earlyFootnotesInput?.refs.map((reference) => reference.id) ?? [])].every(
          (id) => warmSeed.noteBodyHeightById!.has(id) && warmSeed.noteFirstLineHeightById!.has(id),
        )
      ? {
          totalMap: warmSeed.noteBodyHeightById,
          firstLineMap: warmSeed.noteFirstLineHeightById,
        }
      : null;
  const retainedFootnoteGeometry =
    provedDirtyMeasureCandidate &&
    retainedNoteMeasures !== null &&
    retainedNoteHeights !== null &&
    warmStart?.noteMeasurePlaneRetainedExact === true &&
    typeof warmSeed?.footnoteMeasurementWidth === 'number' &&
    Number.isFinite(warmSeed.footnoteMeasurementWidth) &&
    warmSeed.footnoteMeasurementWidth > 0 &&
    warmSeed.sectionColumnsByIndex instanceof Map &&
    warmSeed.sectionColumnsByIndex.size > 0
      ? {
          measurementWidth: warmSeed.footnoteMeasurementWidth,
          sectionColumnsByIndex: warmSeed.sectionColumnsByIndex,
        }
      : null;
  const prepareRetainedCoupled = (
    currentNotePlane: {
      blocksByBlockId: Map<string, FlowBlock>;
      measuresByBlockId: ReadonlyMap<string, Measure>;
    } | null,
  ): PreparedCoupledFootnoteLayout | null => {
    let retained = warmSeed?.coupled;
    const proof = layoutReuse?.dependencyProof;
    const restorationProof = layoutReuse?.provedNoteReferenceRestoration;
    const restorationHistory = warmStart?.historyFootnoteRestoration;
    const restoration =
      restorationProof || restorationHistory
        ? (() => {
            const source = restorationHistory?.sourceSeed.coupled;
            if (
              !restorationProof ||
              !restorationHistory ||
              restorationProof.sourceTxId !== restorationHistory.sourceTxId ||
              restorationProof.restoredNoteIds.length === 0 ||
              restorationProof.restoredNoteIds.length !== restorationHistory.restoredNoteIds.length ||
              new Set(restorationProof.restoredNoteIds).size !== restorationProof.restoredNoteIds.length ||
              restorationProof.restoredNoteIds.some((id) => !restorationHistory.restoredNoteIds.includes(id)) ||
              !source ||
              !issuedCoupledFootnoteStates.has(source)
            )
              return null;
            return {
              source,
              restoredNoteIds: new Set(restorationProof.restoredNoteIds),
            };
          })()
        : undefined;
    if (
      !retained ||
      !issuedCoupledFootnoteStates.has(retained) ||
      !warmSeedUsable ||
      !currentNotePlane ||
      !earlyFootnotesInput ||
      !layoutReuse?.currentBlockIndexById ||
      !layoutReuse.provedDirtyRegion ||
      proof?.renderInputsUnchanged !== true ||
      retained.headerFooterGeometryFingerprint !== headerFooterGeometryFingerprint ||
      !_previousLayout?.pages.length ||
      !readFootnotePageCertificate(_previousLayout.pages[0], retained.owner)
    )
      return null;
    if ((restorationProof || restorationHistory) && !restoration) return null;
    const prepared = retained.prepared;
    if (
      (earlyFootnotesInput.gap ?? 2) !== prepared.gap ||
      (earlyFootnotesInput.topPadding ?? 6) !== prepared.topPadding ||
      (earlyFootnotesInput.dividerHeight ?? 6) !== prepared.dividerHeight ||
      (earlyFootnotesInput.separatorSpacingBefore !== undefined &&
        earlyFootnotesInput.separatorSpacingBefore !== prepared.separatorSpacingBefore)
    )
      return null;
    const rebasedRetained = rebaseCoupledFootnoteReferences({
      retained,
      footnotes: earlyFootnotesInput,
      blocks: nextBlocks,
      dirty,
      reuse: layoutReuse,
      currentNoteBlocksById: currentNotePlane.blocksByBlockId,
      currentNoteMeasuresById: currentNotePlane.measuresByBlockId,
      ...(restoration ? { restoration } : {}),
    });
    if (!rebasedRetained) return null;
    retained = rebasedRetained;
    const indexes = new Set<number>();
    for (const id of [...dirty.changedBlockIds, ...dirty.insertedBlockIds]) {
      const index = layoutReuse.currentBlockIndexById.get(id);
      if (index == null || nextBlocks[index]?.id !== id || nextBlocks[index]?.kind !== 'paragraph') return null;
      for (
        let candidate = Math.max(0, index - 1);
        candidate <= Math.min(nextBlocks.length - 1, index + 1);
        candidate++
      ) {
        if (nextBlocks[candidate]?.kind === 'paragraph') indexes.add(candidate);
      }
    }
    const updates = [];
    for (const index of indexes) {
      const block = nextBlocks[index];
      const refs = readCoupledCarrierReferences(retained, earlyFootnotesInput, block.id);
      if (!refs || !measures[index]) return null;
      updates.push({
        block,
        measure: measures[index],
        refs,
        previousRefs: (retained.refIndexesByBlock.get(block.id) ?? []).map((position) => retained.refs[position]),
        predecessor: nextBlocks[index - 1] ?? null,
        successor: nextBlocks[index + 1] ?? null,
      });
    }
    if (
      getCoupledFootnoteParagraphUpdatesUnsupportedReason(updates, {
        baselineProfileExact: true,
        referenceTopologyExact: true,
      }) !== null
    )
      return null;
    return { retained, footnotes: earlyFootnotesInput };
  };
  const preparedWarmCoupled =
    warmStart?.noteMeasurePlaneRetainedExact === true ? prepareRetainedCoupled(retainedCurrentNotePlane) : null;
  let preparedCoupled = preparedWarmCoupled;
  let preparedWarmNoteMeasures: ReadonlyMap<string, Measure> | null = null;
  let seededInitialLayout = false;
  let seededInitialOptions: Record<string, unknown> = {};
  if (preparedCoupled) {
    const prepared = preparedCoupled.retained.prepared;
    seededInitialOptions = {
      footnoteReservedByPageIndex: undefined,
      footnotes: {
        ...earlyFootnotesInput,
        bodyHeightById: prepared.fullHeightById,
        firstLineHeightById: prepared.firstLineHeightById,
        separatorSpacingBefore: prepared.separatorSpacingBefore,
      },
    };
    preparedWarmNoteMeasures = preparedCoupled.retained.measuresById;
  } else if (warmSeedUsable) {
    const earlyFootnoteWidth =
      retainedFootnoteGeometry?.measurementWidth ?? resolveFootnoteMeasurementWidth(options, nextBlocks);
    if (earlyFootnoteWidth > 0) {
      const allIds = new Set(earlyFootnotesInput.refs.map((ref) => ref.id));
      const measuresById =
        retainedNoteMeasures ??
        (
          await measureNoteBlocks(
            allIds,
            earlyFootnotesInput.blocksById,
            { maxWidth: earlyFootnoteWidth, maxHeight: measurementHeight },
            measureBlock,
            fontSignature,
            fontCapabilities,
            invocationNoteMeasures,
            warmSeed,
          )
        ).measuresById;
      preparedWarmNoteMeasures = measuresById;
      const { totalMap, firstLineMap } =
        retainedNoteHeights ?? computeNoteBodyHeights(earlyFootnotesInput, measuresById);
      if (
        warmStart?.noteMeasurePlaneRetainedSubset === true &&
        warmSeed.paginationPolicy === 'coupled-v1' &&
        getCoupledFootnotePaginationUnsupportedReason(nextBlocks, measures, options, earlyFootnotesInput.refs) == null
      ) {
        const layoutEquivalentPlane = readMeasuredLayoutEquivalentCoupledNotePlane({
          retained: warmSeed.coupled,
          footnotes: earlyFootnotesInput,
          measuresByBlockId: measuresById,
          bodyHeightByNoteId: totalMap,
          firstLineHeightByNoteId: firstLineMap,
        });
        const measuredRetainedCoupled = prepareRetainedCoupled(layoutEquivalentPlane);
        preparedCoupled = measuredRetainedCoupled
          ? { ...measuredRetainedCoupled, measuredCurrentNotePlaneRetainsOwner: true }
          : prepareFreshDocumentCoupledFootnotes({
              footnotes: earlyFootnotesInput,
              measuresByBlockId: measuresById,
              bodyHeightByNoteId: totalMap,
              firstLineHeightByNoteId: firstLineMap,
              options,
              headerFooterGeometryFingerprint,
            });
      }
      if (preparedCoupled) {
        const prepared = preparedCoupled.retained.prepared;
        seededInitialOptions = {
          footnoteReservedByPageIndex: undefined,
          footnotes: {
            ...earlyFootnotesInput,
            bodyHeightById: prepared.fullHeightById,
            firstLineHeightById: prepared.firstLineHeightById,
            separatorSpacingBefore: prepared.separatorSpacingBefore,
          },
        };
      } else {
        seededInitialOptions = {
          footnoteReservedByPageIndex: warmSeed.reserves,
          footnotes: {
            ...earlyFootnotesInput,
            bodyHeightById: totalMap,
            firstLineHeightById: firstLineMap,
            ...(typeof warmSeed.separatorSpacingBefore === 'number' && Number.isFinite(warmSeed.separatorSpacingBefore)
              ? { separatorSpacingBefore: warmSeed.separatorSpacingBefore }
              : {}),
          },
        };
        seededInitialLayout = true;
      }
    }
  }
  const warmStartPreparationTime = performance.now() - warmStartPreparationStart;

  const layoutStart = performance.now();
  const initialLayoutInvocationTiming = {
    layoutDocumentMs: 0,
    layoutDocumentCalls: 0,
    coupledPages: 0,
    coupledPasses: 0,
    coupledFallbacks: 0,
    preparationReuses: 0,
    preparationRejection: undefined as string | undefined,
  };
  const initialBodyLayoutOptions: LayoutOptions = {
    ...options,
    ...seededInitialOptions,
    headerContentHeights,
    footerContentHeights,
    headerContentHeightsBySectionRef,
    headerContentHeightsByRId,
    footerContentHeightsBySectionRef,
    footerContentHeightsByRId,
    remeasureParagraph: (
      block: FlowBlock,
      maxWidth: number,
      firstLineIndent?: number,
      lineRegions?: readonly (readonly ParagraphLineRegion[])[],
    ) => remeasureParagraph(block as ParagraphBlock, maxWidth, firstLineIndent, lineRegions, fontContext),
  };
  const progressiveSession = execution ? progressiveSessions.get(execution) : undefined;
  const containsBodyFields = (block: FlowBlock | undefined): boolean => {
    if (block?.kind === 'paragraph') return block.runs.some((run) => 'token' in run && run.token != null);
    return block?.kind === 'table'
      ? block.rows.some((row) => row.cells.some((cell) => (cell.blocks ?? []).some(containsBodyFields)))
      : false;
  };
  const furnitureHasPageReferences = (blocks: readonly FlowBlock[]): boolean =>
    blocks.some((block) => {
      if (block.kind === 'paragraph') return block.runs.some((run) => 'token' in run && run.token === 'pageReference');
      return (
        block.kind === 'table' &&
        block.rows.some((row) => row.cells.some((cell) => furnitureHasPageReferences(cell.blocks ?? [])))
      );
    });
  const retainedBodyFieldProof =
    progressiveSession &&
    layoutReuse?.dependencyProof &&
    validateIncrementalPaginationProof(layoutReuse.dependencyProof) == null &&
    layoutReuse.currentBlockIndexById;
  const progressiveBodyFields =
    Boolean(progressiveSession) &&
    (retainedBodyFieldProof
      ? [...dirty.changedBlockIds, ...dirty.insertedBlockIds].some((id) =>
          containsBodyFields(nextBlocks[layoutReuse!.currentBlockIndexById!.get(id) ?? -1]),
        )
      : nextBlocks.some(containsBodyFields));
  const furnitureStyleReferences =
    progressiveSession &&
    headerFooter &&
    ([headerFooter.headerBlocks, headerFooter.footerBlocks].some(
      (batch) =>
        batch &&
        Object.values(batch).some(
          (blocks) => blocks && (flowBlocksContainCrossReferenceMetadata(blocks) || furnitureHasPageReferences(blocks)),
        ),
    ) ||
      [headerFooter.headerBlocksByRId, headerFooter.footerBlocksByRId].some(
        (batch) =>
          batch &&
          Array.from(batch.values()).some(
            (blocks) => flowBlocksContainCrossReferenceMetadata(blocks) || furnitureHasPageReferences(blocks),
          ),
      ));
  const progressiveFootnotesPresent =
    earlyFootnotesInput != null && (earlyFootnotesInput.refs.length > 0 || earlyFootnotesInput.blocksById.size > 0);
  const progressiveEligible =
    progressiveSession &&
    !progressiveFootnotesPresent &&
    !hasLiveBodyCrossReferences &&
    !progressiveBodyFields &&
    !furnitureStyleReferences &&
    layoutReuse?.dependencyProof?.pageReferencesAbsent !== false &&
    supportsLocalizedSectionNumbering(options);
  if (progressiveSession && !progressiveEligible) {
    progressiveSession.fallbackReason = progressiveFootnotesPresent
      ? 'footnote-conservation'
      : hasLiveBodyCrossReferences || furnitureStyleReferences
        ? 'cross-reference-resolution'
        : progressiveBodyFields
          ? 'body-page-fields'
          : layoutReuse?.dependencyProof?.pageReferencesAbsent === false
            ? 'page-reference-resolution'
            : 'section-numbering';
  }
  if (progressiveEligible) {
    let completedThroughOrdinal: number | null = null;
    progressiveSession.publishBody = async (batch) => {
      pendingLayoutOwners.set(batch.layout.pages, { blocks: nextBlocks, resume: batch.resume });
      const sectionsByIndex = new Map(
        (options.sectionMetadata ?? []).map((section) => [section.sectionIndex, section]),
      );
      const pages = batch.layout.pages;
      for (let index = batch.pageRange.startPageIndex; index < batch.pageRange.endPageIndexExclusive; index += 1) {
        const page = pages[index];
        if (!page) continue;
        const pageFormat = sectionsByIndex.get(page.sectionIndex ?? 0)?.numbering?.format ?? 'decimal';
        page.pageNumberFormat = pageFormat;
        page.numberText = formatSectionPageNumberText({ displayNumber: page.displayNumber ?? page.number, pageFormat });
        page.pageNumberChapterText = undefined;
        page.pageNumberChapterSeparator = undefined;
      }
      const pageNumbers = Array.from(
        { length: batch.pageRange.endPageIndexExclusive - batch.pageRange.startPageIndex },
        (_, index) => batch.pageRange.startPageIndex + index + 1,
      );
      const pageResolver: PageResolver = (pageNumber) => {
        const page = pages[pageNumber - 1];
        return {
          displayText: page?.numberText ?? String(pageNumber),
          displayNumber: page?.displayNumber ?? pageNumber,
          totalPages: pages.length,
          sectionPageCount: pages.length,
          pageFormat: page?.pageNumberFormat,
        };
      };
      const furnitureExecution = { ...headerFooterExecution, pageNumbers };
      const tokens = { ...hfTokenOptions, pageCountFieldsExact: false };
      const measureFurniture = headerFooter?.measure ?? measureBlock;
      const furniture = async (kind: 'header' | 'footer'): Promise<HeaderFooterLayoutResult[] | undefined> => {
        const content = kind === 'header' ? headerFooter?.headerBlocks : headerFooter?.footerBlocks;
        if (!content || !headerFooter) return undefined;
        const result = await layoutHeaderFooterWithCache(
          content,
          headerFooter.constraints,
          measureFurniture,
          headerMeasureCache,
          undefined,
          pageResolver,
          kind,
          headerFooterCacheSignature,
          (block, width, indent, regions) =>
            remeasureParagraph(block as ParagraphBlock, width, indent, regions, fontContext),
          tokens,
          furnitureExecution,
        );
        return serializeHeaderFooterResults(kind, result);
      };
      const headers = await furniture('header');
      const footers = await furniture('footer');
      const firstOrdinal =
        completedThroughOrdinal ??
        layoutReuse?.currentBlockIndexById?.get(pages[batch.pageRange.startPageIndex]?.fragments[0]?.blockId ?? '') ??
        0;
      const completedRanges =
        batch.resume.nextBlockIndex > firstOrdinal
          ? [{ startOrdinal: firstOrdinal, endOrdinalExclusive: batch.resume.nextBlockIndex }]
          : [];
      completedThroughOrdinal = batch.resume.nextBlockIndex;
      const bridgeTiming = progressiveTimingSnapshot();
      bridgeTiming.totalMs = performance.now() - bridgeStartedAt;
      bridgeTiming.measureTotalMs = totalMeasureTime;
      bridgeTiming.headerPreLayoutMs = headerPreLayoutTime;
      bridgeTiming.footerPreLayoutMs = footerPreLayoutTime;
      bridgeTiming.layoutDocumentMs = performance.now() - layoutStart;
      bridgeTiming.counters.pagesPaginated = batch.pageRange.endPageIndexExclusive - batch.pageRange.startPageIndex;
      bridgeTiming.counters.pagesSplicedByReuse = batch.prefixPageCount;
      bridgeTiming.counters.paginationPasses = 1;
      bridgeTiming.counters.paginationPreparationReuses = initialLayoutInvocationTiming.preparationReuses;
      bridgeTiming.paginationPreparationRejection = initialLayoutInvocationTiming.preparationRejection;
      bridgeTiming.counters.blocksRead = nextBlocks.length;
      bridgeTiming.counters.cacheMisses = cacheMisses;
      bridgeTiming.counters.cacheHits = cacheHits;
      await progressiveSession.publish({
        layout: batch.layout,
        blocks: nextBlocks,
        measures,
        dirty,
        headers,
        footers,
        headerFooterGeometryFingerprint,
        headerFooterGeometrySeed: nextHeaderFooterGeometrySeed,
        bridgeTiming,
        layoutReuse: {
          mode: batch.prefixPageCount > 0 ? 'prefix-resume' : 'full',
          reason: 'progressive-sealed-prefix',
          tailDisposition: 'none',
          checkpointPageIndex: batch.prefixPageCount > 0 ? batch.prefixPageCount : null,
          affectedFrontierPageIndex: null,
          sourceAffectedFrontierPageIndex: null,
          convergencePageIndex: null,
          sourceConvergencePageIndex: null,
          pagesPaginated: batch.pageRange.endPageIndexExclusive - batch.pageRange.startPageIndex,
          pagesSplicedByReuse: batch.prefixPageCount,
          tailAdoption: null,
        },
        progressive: {
          status: 'pending',
          completedPageRange: batch.pageRange,
          completedRanges,
          resume: batch.resume,
          continuation: progressiveSession.continuation,
          pageCountFieldsExact: false,
        },
      });
    };
  }
  const initialLayoutResult = await layoutWithOptionalReuse({
    previousBlocks,
    blocks: nextBlocks,
    measures,
    previousMeasures,
    options: initialBodyLayoutOptions,
    dirty,
    stableBlockIds: dirty.stableBlockIds,
    reuse: layoutReuse,
    sourcePreparationOwner,
    provedDirtyMeasureBlockIds: provedDirtyMeasure?.dirtyBlockIds,
    ...(preparedCoupled ? { preparedCoupled } : {}),
    relayoutProvedPrefixToDocumentEndOnBoundedConvergenceFailure:
      earlyFootnotesInput != null &&
      layoutReuse?.dependencyProof != null &&
      (layoutReuse.dependencyProof.profile === 'document-start-local-text' ||
        (layoutReuse.dependencyProof.profile === 'page-checkpoint-local-text' &&
          layoutReuse.dependencyProof.admittedDependencyClasses.includes('footnotes'))),
    ...(warmSeedUsable && warmSeed && earlyFootnotesInput && preparedWarmNoteMeasures
      ? {
          preparedNoteOnly: {
            previousBlocks,
            footnotes: earlyFootnotesInput,
            currentNoteMeasures: preparedWarmNoteMeasures,
            warmSeed,
          } satisfies PreparedNoteOnlyLayoutReuse,
        }
      : {}),
    ...(headerFooterBodyReferencesRetained && canReusePreviousMeasures
      ? {
          preparedHeaderFooterOnly: {
            currentGeometryFingerprint: headerFooterGeometryFingerprint,
            bodyMeasuresRetainedExact: true,
            footnotes: earlyFootnotesInput,
            warmSeed,
            noteMeasurePlaneRetainedExact: retainedNoteMeasurePlaneExact,
            retainedFootnoteExtras: warmStart?.retainedFootnoteExtras ?? null,
          } satisfies PreparedHeaderFooterOnlyLayoutReuse,
        }
      : {}),
    timing: initialLayoutInvocationTiming,
    execution: layoutExecution,
    ...(progressiveEligible ? { progressive: progressiveSession } : {}),
  });
  let layout = initialLayoutResult.layout;
  let layoutReuseSummary = initialLayoutResult.reuse;
  const provedNoteOnlyFinalization = initialLayoutResult.provedNoteOnlyFinalization ?? null;
  let adoptedPagesGuardedForFinalizers = false;
  if (
    layoutReuseSummary.tailAdoption &&
    supportsLocalizedSectionNumbering(options) &&
    (layoutReuseSummary.tailAdoption.pageIndexDelta === 0 ||
      layoutReuseSummary.tailAdoption.displayPageNumberTransform != null)
  ) {
    layout = guardAdoptedLayoutPages(layout, layoutReuseSummary.tailAdoption);
    adoptedPagesGuardedForFinalizers = true;
  }
  const layoutEnd = performance.now();
  const layoutTime = layoutEnd - layoutStart;
  const layoutDocumentTime = initialLayoutInvocationTiming.layoutDocumentMs;
  const layoutReuseOrchestrationTime = Math.max(0, layoutTime - layoutDocumentTime);
  perfLog(`[Perf] 4.2 Layout document (pagination): ${layoutTime.toFixed(2)}ms`);
  await checkpointPhaseIfDue();

  const maxIterations = 3;
  let currentBlocks = nextBlocks;
  let currentMeasures = measures;
  let iteration = 0;
  const shouldResolveBodyPageTokens =
    !isSemanticFlow && FeatureFlags.BODY_PAGE_TOKENS && layoutReuseSummary.mode === 'full';
  const chapterBlockById =
    !shouldResolveBodyPageTokens || layoutReuse?.dependencyProof?.globalDependenciesAbsent === true
      ? new Map<string, FlowBlock>()
      : layoutExecution
        ? await buildBlockByIdCooperatively(currentBlocks, layoutExecution)
        : buildBlockById(currentBlocks);
  const chapterContextCache: ChapterContextCache = {};

  const pageTokenSetupTime = performance.now() - layoutEnd;
  const pageTokenStart = performance.now();
  let totalAffectedBlocks = 0;
  let totalRemeasureTime = 0;
  let totalRelayoutTime = 0;
  let converged = true;

  if (shouldResolveBodyPageTokens) {
    while (iteration < maxIterations) {
      const sections = options.sectionMetadata ?? [];
      const numberingCtx = layoutExecution
        ? await buildNumberingContextCooperatively(
            layout,
            sections,
            chapterBlockById,
            chapterContextCache,
            layoutExecution,
          )
        : buildNumberingContext(layout, sections, chapterBlockById, chapterContextCache);

      PageTokenLogger.logIterationStart(iteration, layout.pages.length);

      const pageTokenOptions = { pageCountFieldsExact: headerFooter?.pageCountFieldsExact !== false };
      const tokenResult = layoutExecution
        ? await resolvePageNumberTokensCooperatively(
            layout,
            currentBlocks,
            currentMeasures,
            numberingCtx,
            pageTokenOptions,
            layoutExecution,
          )
        : resolvePageNumberTokens(layout, currentBlocks, currentMeasures, numberingCtx, pageTokenOptions);

      if (tokenResult.affectedBlockIds.size === 0) {
        perfLog(`[Perf] 4.3 Page token resolution converged after ${iteration} iterations`);
        break;
      }

      perfLog(`[Perf] 4.3.${iteration + 1} Page tokens resolved: ${tokenResult.affectedBlockIds.size} blocks affected`);

      const blockSamples = Array.from(tokenResult.affectedBlockIds).slice(0, 5) as string[];
      PageTokenLogger.logAffectedBlocks(iteration, tokenResult.affectedBlockIds, blockSamples);

      totalAffectedBlocks += tokenResult.affectedBlockIds.size;

      currentBlocks = currentBlocks.map((block) => tokenResult.updatedBlocks.get(block.id) ?? block);

      measureCache.invalidate(Array.from(tokenResult.affectedBlockIds));

      const remeasureStart = performance.now();
      const currentPerSectionConstraints = computePerSectionConstraints(options, currentBlocks);
      currentMeasures = await remeasureAffectedBlocks(
        currentBlocks,
        currentMeasures,
        tokenResult.affectedBlockIds,
        currentPerSectionConstraints,
        measureBlock,
        fontSignature,
        measureCache,
        layoutExecution,
      );
      const remeasureEnd = performance.now();
      const remeasureTime = remeasureEnd - remeasureStart;
      totalRemeasureTime += remeasureTime;
      perfLog(`[Perf] 4.3.${iteration + 1}.1 Re-measure: ${remeasureTime.toFixed(2)}ms`);
      PageTokenLogger.logRemeasure(tokenResult.affectedBlockIds.size, remeasureTime);

      const relayoutStart = performance.now();
      const pageTokenLayoutOptions: LayoutOptions = {
        ...options,
        ...seededInitialOptions,
        headerContentHeights,
        footerContentHeights,
        headerContentHeightsBySectionRef,
        headerContentHeightsByRId,
        footerContentHeightsBySectionRef,
        footerContentHeightsByRId,
        remeasureParagraph: (
          block: FlowBlock,
          maxWidth: number,
          firstLineIndent?: number,
          lineRegions?: readonly (readonly ParagraphLineRegion[])[],
        ) => remeasureParagraph(block as ParagraphBlock, maxWidth, firstLineIndent, lineRegions, fontContext),
      };
      layout = layoutExecution
        ? await layoutDocumentCooperatively(currentBlocks, currentMeasures, pageTokenLayoutOptions, layoutExecution)
        : layoutDocument(currentBlocks, currentMeasures, pageTokenLayoutOptions);
      const relayoutEnd = performance.now();
      const relayoutTime = relayoutEnd - relayoutStart;
      totalRelayoutTime += relayoutTime;
      perfLog(`[Perf] 4.3.${iteration + 1}.2 Re-layout: ${relayoutTime.toFixed(2)}ms`);

      iteration++;
    }

    if (iteration >= maxIterations) {
      converged = false;
      console.warn(
        `[incrementalLayout] Page token resolution did not converge after ${maxIterations} iterations - stopping`,
      );
    }
  }

  const pageTokenEnd = performance.now();
  const totalTokenTime = pageTokenEnd - pageTokenStart;
  await checkpointPhaseIfDue();

  if (iteration > 0) {
    perfLog(`[Perf] 4.3 Total page token resolution time: ${totalTokenTime.toFixed(2)}ms`);

    PageTokenLogger.logConvergence(iteration, converged, totalTokenTime);

    globalMetrics.recordPageTokenMetrics({
      totalTimeMs: totalTokenTime,
      iterations: iteration,
      affectedBlocks: totalAffectedBlocks,
      remeasureTimeMs: totalRemeasureTime,
      relayoutTimeMs: totalRelayoutTime,
      converged,
    });
  }

  let extraBlocks: FlowBlock[] | undefined;
  let extraMeasures: Measure[] | undefined;
  let nextFootnoteReserveSeed: FootnoteReserveSeed | null = null;
  const footnotesInput = isFootnotesLayoutInput(options.footnotes) ? options.footnotes : null;
  const footnoteStart = performance.now();
  let footnoteFullRelayoutPerformed = false;
  let footnoteRelayouts = 0;
  let footnoteIncomingDemandUnconverged = 0;
  let footnoteCoupledRelayouts = initialLayoutInvocationTiming.coupledPasses;
  let footnoteCoupledPages = initialLayoutInvocationTiming.coupledPages;
  let footnoteCoupledFallbacks = initialLayoutInvocationTiming.coupledFallbacks;
  let footnoteCoupledRejection: string | null = null;
  let footnoteAssignmentReferencesRead = 0;
  let footnoteAssignmentReferencesReused = 0;
  const footnoteAssignmentIndexWork = { pagesIndexed: 0, fragmentsIndexed: 0 };
  let footnoteRevertSnapshotsRestored = 0;
  let footnotePreferredDuplicateTargetsSkipped = 0;
  let footnoteReservePassReuseAttempts = 0;
  let footnoteReservePassReuseHits = 0;
  let footnotePreferredTrialsDeferred = 0;
  let footnotePreferredUnimprovableTargetsSkipped = 0;
  const normalizeSeparatorSpacingBefore = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
  const initialFootnoteLayoutInput = isFootnotesLayoutInput(initialBodyLayoutOptions.footnotes)
    ? initialBodyLayoutOptions.footnotes
    : null;
  let currentFootnoteSeparatorSpacingBefore = normalizeSeparatorSpacingBefore(
    initialFootnoteLayoutInput?.separatorSpacingBefore,
  );
  let sameInvocationReserveCheckpointEligible: boolean | null = null;
  let sameInvocationBodyIndex: Map<string, number> | null = null;
  let sameInvocationStableBlockIds: Set<string> | null = null;
  const canCheckpointSameInvocationReservePass = (): boolean => {
    if (sameInvocationReserveCheckpointEligible == null) {
      sameInvocationReserveCheckpointEligible = !currentBlocks.some(
        (block) => 'anchor' in block && block.anchor?.isAnchored === true && isPageRelativeAnchor(block),
      );
    }
    return sameInvocationReserveCheckpointEligible;
  };
  const getSameInvocationBodyIndex = (): {
    blockIndexById: Map<string, number>;
    stableBlockIds: Set<string>;
  } => {
    if (!sameInvocationBodyIndex || !sameInvocationStableBlockIds) {
      sameInvocationBodyIndex = new Map(currentBlocks.map((block, index) => [block.id, index] as const));
      sameInvocationStableBlockIds = new Set(sameInvocationBodyIndex.keys());
    }
    return {
      blockIndexById: sameInvocationBodyIndex,
      stableBlockIds: sameInvocationStableBlockIds,
    };
  };
  let currentFootnoteLayoutReserves = Array.isArray(initialBodyLayoutOptions.footnoteReservedByPageIndex)
    ? initialBodyLayoutOptions.footnoteReservedByPageIndex.slice()
    : seededInitialLayout && warmSeedUsable && warmSeed
      ? warmSeed.reserves.slice()
      : [];
  let footnotePaginationTime = 0;
  const footnoteRelayoutBreakdown = {
    reserve: 0,
    grow: 0,
    tighten: 0,
    preferred: 0,
    widow: 0,
    revert: 0,
    other: 0,
  };
  if (provedNoteOnlyFinalization) {
    extraBlocks = provedNoteOnlyFinalization.extraBlocks;
    extraMeasures = provedNoteOnlyFinalization.extraMeasures;
    nextFootnoteReserveSeed = provedNoteOnlyFinalization.footnoteReserveSeed;
  } else if (
    !isSemanticFlow &&
    footnotesInput &&
    footnotesInput.refs.length > 0 &&
    footnotesInput.blocksById.size > 0
  ) {
    const gap = typeof footnotesInput.gap === 'number' && Number.isFinite(footnotesInput.gap) ? footnotesInput.gap : 2;
    const topPadding =
      typeof footnotesInput.topPadding === 'number' && Number.isFinite(footnotesInput.topPadding)
        ? footnotesInput.topPadding
        : 6;
    const dividerHeight =
      typeof footnotesInput.dividerHeight === 'number' && Number.isFinite(footnotesInput.dividerHeight)
        ? footnotesInput.dividerHeight
        : 6;
    const safeGap = Math.max(0, gap);
    const safeTopPadding = Math.max(0, topPadding);
    const safeDividerHeight = Math.max(0, dividerHeight);
    const continuationDividerHeight = safeDividerHeight;
    const SEPARATOR_DEFAULT_WIDTH_PX = 2 * 96;

    const footnoteWidth =
      retainedFootnoteGeometry?.measurementWidth ?? resolveFootnoteMeasurementWidth(options, currentBlocks);
    if (footnoteWidth > 0) {
      const footnoteSectionColumnsByIndex =
        retainedFootnoteGeometry?.sectionColumnsByIndex ?? resolveSectionColumnsByIndex(options, currentBlocks);
      const footnoteConstraints = { maxWidth: footnoteWidth, maxHeight: measurementHeight };
      Object.defineProperty(footnoteConstraints, V2_RENDER_DIAGNOSTIC_POST_BODY_LAYOUT_MEASUREMENT, {
        configurable: true,
        enumerable: true,
        value: true,
      });
      const collectFootnoteIdsByColumn = (idsByColumn: Map<number, Map<number, string[]>>): Set<string> => {
        const ids = new Set<string>();
        idsByColumn.forEach((columns) => {
          columns.forEach((list) => {
            list.forEach((id) => ids.add(id));
          });
        });
        return ids;
      };

      let tableOwnedFootnoteIds: ReadonlySet<string> = new Set();

      const measureFootnoteBlocks = async (ids: Set<string>) => {
        try {
          return await measureNoteBlocks(
            ids,
            footnotesInput.blocksById,
            footnoteConstraints,
            measureBlock,
            fontSignature,
            fontCapabilities,
            invocationNoteMeasures,
            warmSeed,
          );
        } catch (error) {
          throw markPostBodyLayoutFailure(error);
        }
      };

      let legacyIncomingByPageIndex: Array<{ height: number; refs: number } | undefined> = [];
      let legacyIncomingAppliedToLayout: Array<{ height: number; refs: number } | undefined> = [];
      const firstChangedIncomingPage = (pageCount: number): number | null => {
        for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
          const applied = legacyIncomingAppliedToLayout[pageIndex];
          const planned = legacyIncomingByPageIndex[pageIndex];
          if ((applied?.height ?? 0) !== (planned?.height ?? 0) || (applied?.refs ?? 0) !== (planned?.refs ?? 0))
            return pageIndex;
        }
        return null;
      };
      const incomingDemandMatchesLayout = (pageCount: number): boolean => firstChangedIncomingPage(pageCount) === null;
      let trailingNotePageCount = 0;

      const computeFootnoteLayoutPlan = (
        layoutForPages: Layout,
        idsByColumn: Map<number, Map<number, string[]>>,
        measuresById: Map<string, Measure>,
        baseReserves: number[] = [],
        pageColumns: Map<number, PageColumns>,
      ): FootnoteLayoutPlan => {
        const pageCount = layoutForPages.pages.length;
        const slicesByPage = new Map<number, FootnoteSlice[]>();
        const reserves: number[] = new Array(pageCount).fill(0);
        const hasContinuationByColumn = new Map<string, boolean>();
        const rangesByFootnoteId = new Map<string, FootnoteRange[]>();
        const overflowByPage = new Map<number, number>();
        const ledgersByPage = new Map<number, FootnotePageLedgerDraft>();

        const allIds = collectFootnoteIdsByColumn(idsByColumn);
        allIds.forEach((id) => {
          const blocks = footnotesInput.blocksById.get(id) ?? [];
          rangesByFootnoteId.set(id, buildFootnoteRanges(blocks, measuresById));
        });
        const fullRangeHeightById = new Map(
          [...rangesByFootnoteId].map(([id, ranges]) => [
            id,
            ranges.reduce((sum, range) => sum + getRangeRenderHeight(range), 0),
          ]),
        );

        const separatorSpacingBefore = resolveSeparatorSpacingBefore(
          rangesByFootnoteId,
          measuresById,
          footnotesInput.separatorSpacingBefore,
          DEFAULT_FOOTNOTE_SEPARATOR_SPACING_BEFORE,
        );
        const safeSeparatorSpacingBefore = Math.max(0, separatorSpacingBefore);

        let pendingByColumn = new Map<number, Array<{ id: string; ranges: FootnoteRange[] }>>();

        for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
          const baseReserve = Number.isFinite(baseReserves?.[pageIndex]) ? Math.max(0, baseReserves[pageIndex]) : 0;
          const maxReserve = computeMaxFootnoteReserve(layoutForPages, pageIndex, baseReserve);
          const pageForNotes = layoutForPages.pages[pageIndex];
          const pageTop = normalizeMargin(pageForNotes?.margins?.top, DEFAULT_MARGINS.top);
          const bodyMaxY = pageForNotes && 'bodyMaxY' in pageForNotes ? pageForNotes.bodyMaxY : undefined;
          const noteOnlyPage = typeof bodyMaxY === 'number' && bodyMaxY <= pageTop + 1;
          const columns = pageColumns.get(pageIndex);
          const columnCount = Math.max(1, Math.floor(columns?.count ?? 1));

          const fullHeightOf = (id: string): number => {
            const ranges = rangesByFootnoteId.get(id) ?? [];
            let total = 0;
            ranges.forEach((range) => {
              const spacingAfter = 'spacingAfter' in range ? (range.spacingAfter ?? 0) : 0;
              total += range.height + spacingAfter;
            });
            return total;
          };
          const firstLineOf = (id: string): number => {
            const measured = firstLineHeightById.get(id);
            if (typeof measured === 'number' && Number.isFinite(measured) && measured > 0) {
              return measured;
            }
            const ranges = rangesByFootnoteId.get(id) ?? [];
            return ranges.length > 0 ? ranges[0].height : 0;
          };

          const pagePlan = planFootnotePage({
            pageIndex,
            columnCount,
            availableHeight: maxReserve,
            idsByColumn: idsByColumn.get(pageIndex) ?? new Map(),
            rangesByFootnoteId,
            measuresById,
            fullHeightById: fullRangeHeightById,
            firstLineHeightById,
            pendingByColumn,
            deferStartIds: tableOwnedFootnoteIds,
            noteOnlyPage,
            separatorSpacingBefore,
            dividerHeight: safeDividerHeight,
            continuationDividerHeight,
            topPadding: safeTopPadding,
            gap: safeGap,
          });
          pendingByColumn = pagePlan.pendingByColumn;
          if (pagePlan.slices.length > 0) slicesByPage.set(pageIndex, pagePlan.slices);
          if (pagePlan.overflowHeightPx > 0) overflowByPage.set(pageIndex, pagePlan.overflowHeightPx);
          reserves[pageIndex] = Math.max(reserves[pageIndex] ?? 0, pagePlan.reserve);
          for (const [columnIndex, continuing] of pagePlan.hasContinuationByColumn) {
            if (continuing) hasContinuationByColumn.set(pageIndex + ':' + columnIndex, true);
          }
          ledgersByPage.set(pageIndex, pagePlan.ledger);

          const clusterDemandFor = (
            targetPageIndex: number,
            lastEntryFirstLineOnly: boolean,
            excludeTableOwnedAnchors = false,
          ): number => {
            let demand = 0;
            for (let cIdx = 0; cIdx < columnCount; cIdx += 1) {
              const ids = (idsByColumn.get(targetPageIndex)?.get(cIdx) ?? []).filter(
                (id) => !excludeTableOwnedAnchors || !tableOwnedFootnoteIds.has(id),
              );
              if (ids.length === 0) continue;
              let columnCluster = 0;
              for (let i = 0; i < ids.length; i += 1) {
                const isLast = i === ids.length - 1;
                columnCluster += lastEntryFirstLineOnly && isLast ? firstLineOf(ids[i]) : fullHeightOf(ids[i]);
                if (i > 0) columnCluster += safeGap;
              }
              if (columnCluster > demand) demand = columnCluster;
            }
            return demand;
          };

          const maxBandFor = (targetPageIndex: number): number => {
            const page = layoutForPages.pages?.[targetPageIndex];
            const size = page?.size ?? layoutForPages.pageSize ?? DEFAULT_PAGE_SIZE;
            const top = normalizeMargin(page?.margins?.top, DEFAULT_MARGINS.top);
            const bottom = normalizeMargin(page?.margins?.bottom, DEFAULT_MARGINS.bottom);
            const applied = page?.footnoteReserved ?? baseReserves[targetPageIndex] ?? 0;
            const physicalBottom = Math.max(0, bottom - applied);
            return maxFootnoteBand(size.h - top - physicalBottom);
          };

          const bandOverhead = safeSeparatorSpacingBefore + continuationDividerHeight + safeTopPadding;

          if (pageIndex + 1 < pageCount) {
            let continuationDemand = 0;
            pendingByColumn.forEach((entries) => {
              entries.forEach((entry) => {
                entry.ranges.forEach((range) => {
                  const spacingAfter = 'spacingAfter' in range ? (range.spacingAfter ?? 0) : 0;
                  continuationDemand += range.height + spacingAfter;
                });
              });
            });
            let tailDemand = continuationDemand;
            let tailCapacity = Math.max(
              0,
              computeMaxFootnoteReserve(
                layoutForPages,
                pageIndex + 1,
                Number.isFinite(baseReserves?.[pageIndex + 1]) ? Math.max(0, baseReserves[pageIndex + 1]) : 0,
              ) - bandOverhead,
            );
            for (let targetPageIndex = pageIndex + 1; targetPageIndex < pageCount; targetPageIndex += 1) {
              tailDemand += clusterDemandFor(targetPageIndex, false);
              if (targetPageIndex > pageIndex + 1) {
                tailCapacity += Math.max(0, maxBandFor(targetPageIndex) - bandOverhead);
              }
            }
            const tailCanDrainTableAnchors = tailDemand <= tailCapacity;
            const nextClusterDemand = clusterDemandFor(pageIndex + 1, true, tailCanDrainTableAnchors);
            if (continuationDemand > 0 || nextClusterDemand > 0) {
              const nextPageMaxBand = maxBandFor(pageIndex + 1);
              const overheadForBand = nextClusterDemand > 0 || continuationDemand > 0 ? bandOverhead : 0;
              const clusterRoomPx =
                nextClusterDemand > 0 ? Math.min(nextClusterDemand, Math.max(0, nextPageMaxBand - overheadForBand)) : 0;
              const continuationRoomPx = Math.max(0, nextPageMaxBand - overheadForBand - clusterRoomPx);
              const continuationToReservePx = Math.min(continuationDemand, continuationRoomPx);
              const finalReserve = Math.min(clusterRoomPx + continuationToReservePx + overheadForBand, nextPageMaxBand);
              reserves[pageIndex + 1] = Math.max(reserves[pageIndex + 1] ?? 0, Math.ceil(finalReserve));
            }
          } else {
            // SD-3400: Word keeps a footnote on its anchor page even when that page is the last one.
            const clusterDemand = clusterDemandFor(pageIndex, false);
            if (clusterDemand > 0 && (reserves[pageIndex] ?? 0) < clusterDemand) {
              const finalReserve = Math.min(clusterDemand + bandOverhead, maxBandFor(pageIndex));
              reserves[pageIndex] = Math.max(reserves[pageIndex] ?? 0, Math.ceil(finalReserve));
            }
          }
        }

        const pendingIds = new Set<string>();
        pendingByColumn.forEach((entries) => entries.forEach((entry) => pendingIds.add(entry.id)));

        legacyIncomingByPageIndex = Array.from({ length: pageCount }, (_, pageIndex) => {
          const entries = ledgersByPage.get(pageIndex)?.continuationIn ?? [];
          return { height: entries.reduce((sum, entry) => sum + entry.remainingHeightPx, 0), refs: entries.length };
        });
        return {
          slicesByPage,
          reserves,
          hasContinuationByColumn,
          separatorSpacingBefore: safeSeparatorSpacingBefore,
          ledgersByPage,
          overflowByPage,
          truncatedIds: [...pendingIds].sort(),
          pendingAfterLastPageHeight: [...pendingByColumn.values()].reduce(
            (columnTotal, entries) =>
              columnTotal +
              entries.reduce(
                (entryTotal, entry) =>
                  entryTotal + entry.ranges.reduce((rangeTotal, range) => rangeTotal + getRangeRenderHeight(range), 0),
                0,
              ),
            0,
          ),
        };
      };

      const emitFinalFootnoteWarnings = (plan: FootnoteLayoutPlan) => {
        if (plan.overflowByPage?.size) {
          const pages = [...plan.overflowByPage.keys()].sort((left, right) => left - right);
          const key = `reserve-capped:${pages.join(',')}`;
          if (!emittedFootnoteWarningKeys.has(key)) {
            emittedFootnoteWarningKeys.add(key);
            console.warn('[layout] Footnote reserve capped to preserve body area', {
              pages,
              overflowPxByPage: Object.fromEntries(plan.overflowByPage),
            });
          }
        }
        if (plan.truncatedIds?.length) {
          const ids = plan.truncatedIds;
          const key = `content-truncated:${ids.join(',')}`;
          if (!emittedFootnoteWarningKeys.has(key)) {
            emittedFootnoteWarningKeys.add(key);
            console.warn('[layout] Footnote content truncated: extends beyond document pages', { ids });
          }
        }
      };

      const injectFragments = (
        layoutForPages: Layout,
        plan: FootnoteLayoutPlan,
        measuresById: Map<string, Measure>,
        reservesByPageIndex: number[],
        blockById: Map<string, FlowBlock>,
        pageColumns: Map<number, PageColumns>,
        pageIndexesToFinalize: ReadonlySet<number> | null,
      ) => {
        const decorativeBlocks: FlowBlock[] = [];
        const decorativeMeasures: Measure[] = [];

        const pageIndexes =
          pageIndexesToFinalize == null
            ? layoutForPages.pages.keys()
            : [...pageIndexesToFinalize]
                .filter(
                  (pageIndex) =>
                    Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < layoutForPages.pages.length,
                )
                .sort((left, right) => left - right);
        for (const pageIndex of pageIndexes) {
          const page = layoutForPages.pages[pageIndex];
          const nextFootnoteReserved = Math.max(
            0,
            page.footnoteReserved ?? reservesByPageIndex[pageIndex] ?? plan.reserves[pageIndex] ?? 0,
          );
          if (page.footnoteReserved !== nextFootnoteReserved) page.footnoteReserved = nextFootnoteReserved;
          const draft = plan.ledgersByPage.get(pageIndex);
          if (draft) {
            page.footnoteLedger = {
              pageIndex,
              anchorIds: draft.anchorIds,
              mandatorySliceIds: draft.mandatorySliceIds,
              continuationSliceIds: draft.continuationSliceIds,
              extendedSliceIds: draft.extendedSliceIds,
              continuationIn: draft.continuationIn,
              continuationOut: draft.continuationOut,
              mandatoryReservePx: draft.mandatoryReservePx,
              preferredReservePx: draft.preferredReservePx,
              actualBandHeightPx: draft.actualBandHeightPx,
              appliedBodyReservePx: page.footnoteReserved ?? 0,
              deadReservePx: Math.max(0, (page.footnoteReserved ?? 0) - draft.actualBandHeightPx),
              lastAnchorRenderedLines: draft.lastAnchorRenderedLines,
            };
          }
          const slices = plan.slicesByPage.get(pageIndex) ?? [];
          if (slices.length === 0) continue;
          if (!page.margins) continue;

          const pageSize = page.size ?? layoutForPages.pageSize;
          const marginLeft = normalizeMargin(
            page.margins.left,
            normalizeMargin(options.margins?.left, DEFAULT_MARGINS.left),
          );
          const marginRight = normalizeMargin(
            page.margins.right,
            normalizeMargin(options.margins?.right, DEFAULT_MARGINS.right),
          );
          const pageContentWidth = pageSize.w - (marginLeft + marginRight);
          const fallbackColumns = normalizeColumnsForFootnotes(
            options.columns ?? SINGLE_COLUMN_DEFAULT,
            pageContentWidth,
          );
          const columns = pageColumns.get(pageIndex) ?? {
            ...fallbackColumns,
            left: marginLeft,
            contentWidth: pageContentWidth,
          };
          // SD-2656: Word anchors the footnote band to the bottom margin, leaving slack above the band.
          const physicalBottomMargin = Math.max(0, (page.margins.bottom ?? 0) - (page.footnoteReserved ?? 0));
          const pageBottomLimit = pageSize.h - physicalBottomMargin;
          const bodyMaxYValue = (page as { bodyMaxY?: number }).bodyMaxY;
          const bodyMaxY =
            typeof bodyMaxYValue === 'number' && Number.isFinite(bodyMaxYValue)
              ? bodyMaxYValue
              : pageSize.h - (page.margins.bottom ?? 0);

          const slicesByColumn = new Map<number, FootnoteSlice[]>();
          slices.forEach((slice) => {
            const columnIndex = Number.isFinite(slice.columnIndex) ? slice.columnIndex : 0;
            const list = slicesByColumn.get(columnIndex) ?? [];
            list.push(slice);
            slicesByColumn.set(columnIndex, list);
          });

          slicesByColumn.forEach((columnSlices, rawColumnIndex) => {
            if (columnSlices.length === 0) return;
            const columnIndex = Math.max(0, Math.min(columns.count - 1, rawColumnIndex));
            const columnX = getColumnX(getColumnGeometry(columns), columnIndex, columns.left);
            const contentWidth = Math.min(columns.width, footnoteWidth);
            if (!Number.isFinite(contentWidth) || contentWidth <= 0) return;

            const columnKey = footnoteColumnKey(pageIndex, columnIndex);
            const isContinuation = plan.hasContinuationByColumn.get(columnKey) ?? false;

            const colSeparatorHeight = isContinuation ? continuationDividerHeight : safeDividerHeight;
            let colTotalBandHeight = Math.max(0, plan.separatorSpacingBefore) + colSeparatorHeight + safeTopPadding;
            for (let s = 0; s < columnSlices.length; s += 1) {
              colTotalBandHeight += columnSlices[s].totalHeight;
              if (s > 0) colTotalBandHeight += safeGap;
            }
            const bandTopY = Math.max(bodyMaxY, pageBottomLimit - colTotalBandHeight);

            let cursorY = bandTopY + Math.max(0, plan.separatorSpacingBefore);
            const separatorHeight = isContinuation ? continuationDividerHeight : safeDividerHeight;
            const separatorWidth = isContinuation ? contentWidth : Math.min(contentWidth, SEPARATOR_DEFAULT_WIDTH_PX);
            if (separatorHeight > 0 && separatorWidth > 0) {
              const separatorId = isContinuation
                ? `footnote-continuation-separator-page-${page.number}-col-${columnIndex}`
                : `footnote-separator-page-${page.number}-col-${columnIndex}`;
              decorativeBlocks.push({
                kind: 'drawing',
                id: separatorId,
                drawingKind: 'vectorShape',
                geometry: { width: separatorWidth, height: separatorHeight },
                shapeKind: 'rect',
                fillColor: '#000000',
                strokeColor: null,
                strokeWidth: 0,
              });
              decorativeMeasures.push({
                kind: 'drawing',
                drawingKind: 'vectorShape',
                width: separatorWidth,
                height: separatorHeight,
                scale: 1,
                naturalWidth: separatorWidth,
                naturalHeight: separatorHeight,
                geometry: { width: separatorWidth, height: separatorHeight },
              });
              page.fragments.push({
                kind: 'drawing',
                blockId: separatorId,
                drawingKind: 'vectorShape',
                x: columnX,
                y: cursorY,
                width: separatorWidth,
                height: separatorHeight,
                geometry: { width: separatorWidth, height: separatorHeight },
                scale: 1,
              });
              cursorY += separatorHeight;
            }
            cursorY += safeTopPadding;

            columnSlices.forEach((slice, sliceIndex) => {
              slice.ranges.forEach((range) => {
                if (range.kind === 'paragraph') {
                  const measure = measuresById.get(range.blockId);
                  if (!measure || measure.kind !== 'paragraph') return;
                  const marker = measure.marker;
                  page.fragments.push({
                    kind: 'para',
                    blockId: range.blockId,
                    columnIndex,
                    fromLine: range.fromLine,
                    toLine: range.toLine,
                    x: columnX,
                    y: cursorY,
                    width: contentWidth,
                    continuesFromPrev: range.fromLine > 0,
                    continuesOnNext: range.toLine < range.totalLines,
                    ...(marker?.markerWidth != null ? { markerWidth: marker.markerWidth } : {}),
                    ...(marker?.markerTextWidth != null ? { markerTextWidth: marker.markerTextWidth } : {}),
                    ...(marker?.gutterWidth != null ? { markerGutter: marker.gutterWidth } : {}),
                  });
                  cursorY += getRangeRenderHeight(range);
                  return;
                }

                if (range.kind === 'list-item') {
                  const measure = measuresById.get(range.blockId);
                  const block = blockById.get(range.blockId);
                  if (!measure || measure.kind !== 'list') return;
                  if (!block || block.kind !== 'list') return;
                  const itemMeasure = measure.items.find((entry) => entry.itemId === range.itemId);
                  if (!itemMeasure) return;
                  const indentLeft = Number.isFinite(itemMeasure.indentLeft) ? itemMeasure.indentLeft : 0;
                  const markerWidth = Number.isFinite(itemMeasure.markerWidth) ? itemMeasure.markerWidth : 0;
                  const itemWidth = Math.max(0, contentWidth - indentLeft - markerWidth);
                  page.fragments.push({
                    kind: 'list-item',
                    blockId: range.blockId,
                    itemId: range.itemId,
                    columnIndex,
                    fromLine: range.fromLine,
                    toLine: range.toLine,
                    x: columnX + indentLeft + markerWidth,
                    y: cursorY,
                    width: itemWidth,
                    markerWidth,
                    continuesFromPrev: range.fromLine > 0,
                    continuesOnNext: range.toLine < range.totalLines,
                  });
                  cursorY += getRangeRenderHeight(range);
                  return;
                }

                if (range.kind === 'table') {
                  const measure = measuresById.get(range.blockId);
                  const block = blockById.get(range.blockId);
                  if (!measure || measure.kind !== 'table') return;
                  if (!block || block.kind !== 'table') return;
                  const tableWidthRaw = Math.max(0, measure.totalWidth ?? contentWidth);
                  const { x: tableX, width: tableWidth } = resolveTableFrame(
                    columnX,
                    contentWidth,
                    tableWidthRaw,
                    block.attrs,
                  );
                  const fragmentColumnWidths = rescaleColumnWidths(
                    measure.columnWidths,
                    measure.totalWidth,
                    tableWidth,
                  );

                  page.fragments.push({
                    kind: 'table',
                    blockId: range.blockId,
                    columnIndex,
                    fromRow: 0,
                    toRow: block.rows.length,
                    x: tableX,
                    y: cursorY,
                    width: tableWidth,
                    height: Math.max(0, measure.totalHeight ?? 0),
                    columnWidths: fragmentColumnWidths,
                    metadata: generateFragmentMetadata(measure, block, 0, block.rows.length, 0, fragmentColumnWidths),
                  });
                  cursorY += getRangeRenderHeight(range);
                  return;
                }

                if (range.kind === 'image') {
                  const measure = measuresById.get(range.blockId);
                  if (!measure || measure.kind !== 'image') return;
                  page.fragments.push({
                    kind: 'image',
                    blockId: range.blockId,
                    x: columnX,
                    y: cursorY,
                    width: Math.min(contentWidth, Math.max(0, measure.width ?? 0)),
                    height: Math.max(0, measure.height ?? 0),
                  });
                  cursorY += getRangeRenderHeight(range);
                  return;
                }

                if (range.kind === 'drawing') {
                  const measure = measuresById.get(range.blockId);
                  const block = blockById.get(range.blockId);
                  if (!measure || measure.kind !== 'drawing') return;
                  if (!block || block.kind !== 'drawing') return;
                  page.fragments.push({
                    kind: 'drawing',
                    blockId: range.blockId,
                    drawingKind: block.drawingKind,
                    x: columnX,
                    y: cursorY,
                    width: Math.min(contentWidth, Math.max(0, measure.width ?? 0)),
                    height: Math.max(0, measure.height ?? 0),
                    geometry: measure.geometry,
                    scale: measure.scale,
                  });
                  cursorY += getRangeRenderHeight(range);
                }
              });

              if (sliceIndex < columnSlices.length - 1) {
                cursorY += safeGap;
              }
            });
          });
        }

        return { decorativeBlocks, decorativeMeasures };
      };

      let cachedFootnoteParagraphMeasures: Map<string, ParagraphMeasure> | null = null;
      let cachedFootnoteLineIndexes: Map<FootnoteReference, number | null> | null = null;
      const resolveFootnoteAssignments = (layoutForPages: Layout) => {
        const columns = resolvePageColumns(layoutForPages, options, undefined, footnoteSectionColumnsByIndex);
        if (!cachedFootnoteParagraphMeasures) {
          cachedFootnoteParagraphMeasures = new Map<string, ParagraphMeasure>();
          const currentBlockIndexById = effectiveMeasureReuseProof?.currentBlockIndexById;
          if (provedDirtyMeasureCandidate && currentBlockIndexById) {
            const referenceBlockIds = new Set(
              footnotesInput.refs.flatMap((reference) =>
                typeof reference.blockId === 'string' ? [reference.blockId] : [],
              ),
            );
            for (const blockId of referenceBlockIds) {
              const index = currentBlockIndexById.get(blockId);
              if (index == null) continue;
              const block = currentBlocks[index];
              const measure = currentMeasures[index];
              if (block?.kind === 'paragraph' && measure?.kind === 'paragraph') {
                cachedFootnoteParagraphMeasures.set(block.id, measure);
              }
            }
          } else {
            const pairedLength = Math.min(currentBlocks.length, currentMeasures.length);
            for (let index = 0; index < pairedLength; index += 1) {
              const block = currentBlocks[index];
              const measure = currentMeasures[index];
              if (block?.kind !== 'paragraph' || measure?.kind !== 'paragraph') continue;
              cachedFootnoteParagraphMeasures.set(block.id, measure);
            }
          }
          cachedFootnoteLineIndexes = new Map();
          for (const reference of footnotesInput.refs) {
            if (
              !reference.blockId ||
              typeof reference.runOrdinal !== 'number' ||
              !Number.isFinite(reference.runOrdinal) ||
              reference.runOrdinal < 0
            ) {
              continue;
            }
            cachedFootnoteLineIndexes.set(
              reference,
              findLineIndexForRunOrdinal(
                cachedFootnoteParagraphMeasures.get(reference.blockId)?.lines,
                reference.runOrdinal,
              ),
            );
          }
        }
        footnoteAssignmentReferencesRead += footnotesInput.refs.length;
        const idsByColumn = assignFootnotesToColumns(
          layoutForPages,
          footnotesInput.refs,
          columns,
          cachedFootnoteParagraphMeasures,
          cachedFootnoteLineIndexes ?? undefined,
          footnoteAssignmentIndexWork,
        );
        return { columns, idsByColumn };
      };

      let bodyHeightById = retainedNoteHeights?.totalMap ?? new Map<string, number>();
      let firstLineHeightById = retainedNoteHeights?.firstLineMap ?? new Map<string, number>();
      const refreshBodyHeights = (measures: Map<string, Measure>) => {
        if (retainedNoteHeights && measures === retainedNoteMeasures) return;
        const { totalMap, firstLineMap } = computeNoteBodyHeights(footnotesInput, measures);
        bodyHeightById = totalMap;
        firstLineHeightById = firstLineMap;
      };

      const summarizeReserveTail = (values: number[]): string[] =>
        values
          .flatMap((value, index) => {
            const normalized = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
            return normalized > 0 ? [`${index + 1}:${normalized}`] : [];
          })
          .slice(-8);

      const logFootnoteLayoutPhase = (
        label: string,
        layoutForPages: Layout,
        appliedReserves: number[],
        plannedReserves?: number[],
        extra?: Record<string, unknown>,
      ): void => {
        if (!layoutDebugEnabled) return;
        console.log('[incrementalLayout] Footnote layout phase', {
          label,
          pageCount: layoutForPages.pages.length,
          appliedReservePages: appliedReserves.filter((value) => (value ?? 0) > 0).length,
          appliedReserveTail: summarizeReserveTail(appliedReserves),
          ...(plannedReserves
            ? {
                plannedReservePages: plannedReserves.filter((value) => (value ?? 0) > 0).length,
                plannedReserveTail: summarizeReserveTail(plannedReserves),
              }
            : {}),
          ...extra,
        });
      };

      const timeFootnotePagination = async <Result>(paginate: () => Result | Promise<Result>): Promise<Result> => {
        const startedAt = performance.now();
        try {
          return await paginate();
        } finally {
          footnotePaginationTime += performance.now() - startedAt;
        }
      };
      const relayout = async (
        footnoteReservedByPageIndex: number[],
        plannerSeparatorSpacingBefore?: number,
        label = 'footnote-relayout',
      ): Promise<Layout> => {
        const incomingDiffPageIndex = firstChangedIncomingPage(layout.pages.length);
        legacyIncomingAppliedToLayout = legacyIncomingByPageIndex.map((entry) => entry && { ...entry });
        footnoteRelayouts += 1;
        if (label.includes('revert')) footnoteRelayoutBreakdown.revert += 1;
        else if (label.startsWith('reserve-loop')) footnoteRelayoutBreakdown.reserve += 1;
        else if (label.startsWith('grow-pass')) footnoteRelayoutBreakdown.grow += 1;
        else if (label.startsWith('tighten-pass')) footnoteRelayoutBreakdown.tighten += 1;
        else if (label.startsWith('preferred-trial')) footnoteRelayoutBreakdown.preferred += 1;
        else if (label.startsWith('widow-orphan')) footnoteRelayoutBreakdown.widow += 1;
        else footnoteRelayoutBreakdown.other += 1;
        if (layoutExecution) await checkpointLayoutExecution(layoutExecution, { phase: 'footnote:phase' });
        const footnoteLayoutOptions: LayoutOptions = {
          ...options,
          footnoteReservedByPageIndex,
          footnoteIncomingByPageIndex: legacyIncomingByPageIndex,
          trailingNotePageCount,
          footnotes: {
            ...footnotesInput,
            bodyHeightById,
            firstLineHeightById,
            ...(typeof plannerSeparatorSpacingBefore === 'number' && Number.isFinite(plannerSeparatorSpacingBefore)
              ? { separatorSpacingBefore: plannerSeparatorSpacingBefore }
              : {}),
          },
          headerContentHeights,
          footerContentHeights,
          headerContentHeightsBySectionRef,
          headerContentHeightsByRId,
          footerContentHeightsBySectionRef,
          footerContentHeightsByRId,
          remeasureParagraph: (
            block: FlowBlock,
            maxWidth: number,
            firstLineIndent?: number,
            lineRegions?: readonly (readonly ParagraphLineRegion[])[],
          ) => remeasureParagraph(block as ParagraphBlock, maxWidth, firstLineIndent, lineRegions, fontContext),
        };
        const nextFootnoteLayoutInput = isFootnotesLayoutInput(footnoteLayoutOptions.footnotes)
          ? footnoteLayoutOptions.footnotes
          : null;
        const nextFootnoteSeparatorSpacingBefore = normalizeSeparatorSpacingBefore(
          nextFootnoteLayoutInput?.separatorSpacingBefore,
        );
        const reserveDiffPageIndex = (() => {
          const length = Math.max(currentFootnoteLayoutReserves.length, footnoteReservedByPageIndex.length);
          for (let pageIndex = 0; pageIndex < length; pageIndex += 1) {
            if ((currentFootnoteLayoutReserves[pageIndex] ?? 0) !== (footnoteReservedByPageIndex[pageIndex] ?? 0)) {
              return pageIndex;
            }
          }
          return null;
        })();
        const reservesMatchLayout = (candidate: Layout): boolean =>
          candidate.pages.every((page, pageIndex) => {
            const requested = footnoteReservedByPageIndex[pageIndex] ?? 0;
            const applied = page.footnoteReserved ?? 0;
            const pageSize = page.size ?? candidate.pageSize ?? DEFAULT_PAGE_SIZE;
            const top = normalizeMargin(page.margins?.top, DEFAULT_MARGINS.top);
            const bottomWithReserve = normalizeMargin(page.margins?.bottom, DEFAULT_MARGINS.bottom);
            const physicalBottom = Math.max(0, bottomWithReserve - applied);
            const expected = Math.min(requested, maxFootnoteBand(pageSize.h - top - physicalBottom));
            return Math.abs(applied - expected) < 0.01;
          });
        const tryInternalReservePassReuse = async (): Promise<Layout | null> => {
          if (
            (incomingDiffPageIndex != null &&
              (reserveDiffPageIndex == null || incomingDiffPageIndex < reserveDiffPageIndex)) ||
            reserveDiffPageIndex == null ||
            reserveDiffPageIndex <= 0 ||
            layout.pages.length === 0 ||
            reserveDiffPageIndex >= layout.pages.length ||
            !canCheckpointSameInvocationReservePass() ||
            nextFootnoteSeparatorSpacingBefore !== currentFootnoteSeparatorSpacingBefore
          ) {
            return null;
          }

          const { blockIndexById: currentBlockIndexById, stableBlockIds } = getSameInvocationBodyIndex();
          if (currentBlockIndexById.size !== currentBlocks.length) return null;
          let dirtyBlockId: string | null = null;
          for (
            let pageIndex = reserveDiffPageIndex;
            pageIndex < layout.pages.length && dirtyBlockId == null;
            pageIndex += 1
          ) {
            for (const fragment of layout.pages[pageIndex]?.fragments ?? []) {
              if (!currentBlockIndexById.has(fragment.blockId)) continue;
              dirtyBlockId = fragment.blockId;
              break;
            }
          }
          if (!dirtyBlockId) return null;
          const dirtyBlockIndex = currentBlockIndexById.get(dirtyBlockId);
          if (dirtyBlockIndex == null) return null;

          const previousBlockPageIndex = new Map<string, { firstPage: number; lastPage: number }>();
          for (let pageIndex = 0; pageIndex < layout.pages.length; pageIndex += 1) {
            for (const fragment of layout.pages[pageIndex]?.fragments ?? []) {
              if (!currentBlockIndexById.has(fragment.blockId)) continue;
              const range = previousBlockPageIndex.get(fragment.blockId);
              if (range) range.lastPage = pageIndex;
              else previousBlockPageIndex.set(fragment.blockId, { firstPage: pageIndex, lastPage: pageIndex });
            }
          }
          const previousPageStartKeys = layout.pages.map(() => '');
          const provedDirtyRegion: ReturnType<typeof computeDirtyRegions> = {
            firstDirtyIndex: dirtyBlockIndex,
            lastStableIndex: dirtyBlockIndex - 1,
            insertedBlockIds: [],
            deletedBlockIds: [],
            changedBlockIds: [dirtyBlockId],
            stableBlockIds,
          };
          const sourceEpoch = Number.isFinite(layout.layoutEpoch) ? layout.layoutEpoch! : 0;
          const previousLayout = { ...layout, layoutEpoch: sourceEpoch };
          const sameInvocationReserveRelayout = issueSameInvocationReserveRelayoutProof({
            previousLayout,
            blocks: currentBlocks,
            measures: currentMeasures,
            previousReserves: currentFootnoteLayoutReserves,
            firstChangedPageIndex: reserveDiffPageIndex,
            pageRelativeAnchorsAbsent: true,
          });
          const internalReuse: IncrementalLayoutReuseOptions = {
            previousLayout,
            retainedMetadataSourceLayoutEpoch: sourceEpoch,
            previousPageStartKeys,
            previousPageStartKeyIndex: new Map(),
            previousBlockPageIndex,
            previousBlockIndexById: currentBlockIndexById,
            currentBlockIndexById,
            dependencyProof: layoutReuse?.dependencyProof,
            provedDirtyRegion,
            dirtyBlockIds: [dirtyBlockId],
            maxRelaidPages: layoutReuse?.maxRelaidPages,
            requireDocumentStartCheckpoint: layoutReuse?.requireDocumentStartCheckpoint,
          };
          footnoteReservePassReuseAttempts += 1;
          const internalTiming = { layoutDocumentMs: 0, layoutDocumentCalls: 0 };
          const localized = await timeFootnotePagination(() =>
            layoutWithOptionalReuse({
              previousBlocks: currentBlocks,
              blocks: currentBlocks,
              measures: currentMeasures,
              previousMeasures: currentMeasures,
              options: footnoteLayoutOptions,
              dirty: provedDirtyRegion,
              stableBlockIds,
              reuse: internalReuse,
              sameInvocationReserveRelayout,
              relayoutProvedPrefixToDocumentEndOnBoundedConvergenceFailure: true,
              timing: internalTiming,
              execution: layoutExecution,
            }),
          );
          if (!reservesMatchLayout(localized.layout)) return null;
          if (localized.reuse.mode === 'full') {
            layoutReuseSummary = localized.reuse;
            footnoteFullRelayoutPerformed = true;
          } else {
            footnoteReservePassReuseHits += 1;
            if (layoutReuseSummary.mode !== 'full') {
              const checkpointPageIndex = Math.min(
                layoutReuseSummary.checkpointPageIndex ?? 0,
                localized.reuse.checkpointPageIndex ?? 0,
              );
              layoutReuseSummary = {
                mode: 'tail-splice',
                reason: layoutReuseSummary.reason.startsWith('m4-footnote-reserve-localized;')
                  ? layoutReuseSummary.reason
                  : `m4-footnote-reserve-localized;${layoutReuseSummary.reason}`,
                tailDisposition: 'relaid-to-document-end',
                checkpointPageIndex,
                affectedFrontierPageIndex: localized.layout.pages.length - 1,
                sourceAffectedFrontierPageIndex: (layoutReuse?.previousLayout?.pages.length ?? 0) - 1,
                convergencePageIndex: null,
                sourceConvergencePageIndex: null,
                pagesPaginated: (layoutReuseSummary.pagesPaginated ?? 0) + (localized.reuse.pagesPaginated ?? 0),
                pagesSplicedByReuse: checkpointPageIndex,
                tailAdoption: null,
              };
            }
          }
          return localized.layout;
        };
        const internalReserveLayout = await tryInternalReservePassReuse();
        if (internalReserveLayout) {
          currentFootnoteLayoutReserves = footnoteReservedByPageIndex.slice();
          currentFootnoteSeparatorSpacingBefore = nextFootnoteSeparatorSpacingBefore;
          return internalReserveLayout;
        }
        if (layoutReuse && layoutReuseSummary.mode !== 'full') {
          const localizedReuse = { ...layoutReuse };
          delete localizedReuse.provedNoteOnlyRefresh;
          delete localizedReuse.provedHeaderFooterOnlyRefresh;
          const localizedTiming = { layoutDocumentMs: 0, layoutDocumentCalls: 0 };
          const localized = await timeFootnotePagination(() =>
            layoutWithOptionalReuse({
              previousBlocks,
              blocks: currentBlocks,
              measures: currentMeasures,
              previousMeasures,
              options: footnoteLayoutOptions,
              dirty,
              stableBlockIds: dirty.stableBlockIds,
              reuse: localizedReuse,
              relayoutProvedPrefixToDocumentEndOnBoundedConvergenceFailure: true,
              timing: localizedTiming,
              execution: layoutExecution,
            }),
          );
          if (!reservesMatchLayout(localized.layout)) {
            layoutReuseSummary = {
              ...localized.reuse,
              mode: 'full',
              reason: 'footnote-reserve-reuse-mismatch',
              tailDisposition: 'relaid-to-document-end',
              checkpointPageIndex: null,
              convergencePageIndex: null,
              sourceConvergencePageIndex: null,
              pagesSplicedByReuse: 0,
              tailAdoption: null,
            };
          } else if (localized.reuse.mode !== 'full') {
            layoutReuseSummary = {
              ...localized.reuse,
              reason: `m4-footnote-reserve-localized;${localized.reuse.reason}`,
            };
            let localizedLayout = localized.layout;
            if (
              localized.reuse.tailAdoption &&
              supportsLocalizedSectionNumbering(options) &&
              (localized.reuse.tailAdoption.pageIndexDelta === 0 ||
                localized.reuse.tailAdoption.displayPageNumberTransform != null)
            ) {
              localizedLayout = guardAdoptedLayoutPages(localizedLayout, localized.reuse.tailAdoption);
              adoptedPagesGuardedForFinalizers = true;
            }
            currentFootnoteLayoutReserves = footnoteReservedByPageIndex.slice();
            currentFootnoteSeparatorSpacingBefore = nextFootnoteSeparatorSpacingBefore;
            return localizedLayout;
          } else {
            layoutReuseSummary = localized.reuse;
            footnoteFullRelayoutPerformed = true;
            currentFootnoteLayoutReserves = footnoteReservedByPageIndex.slice();
            currentFootnoteSeparatorSpacingBefore = nextFootnoteSeparatorSpacingBefore;
            return localized.layout;
          }
        }
        footnoteFullRelayoutPerformed = true;
        const fullLayout = await timeFootnotePagination(() =>
          layoutExecution
            ? layoutDocumentCooperatively(currentBlocks, currentMeasures, footnoteLayoutOptions, layoutExecution)
            : layoutDocument(currentBlocks, currentMeasures, footnoteLayoutOptions),
        );
        currentFootnoteLayoutReserves = footnoteReservedByPageIndex.slice();
        currentFootnoteSeparatorSpacingBefore = nextFootnoteSeparatorSpacingBefore;
        return fullLayout;
      };

      const allFootnoteIds = new Set(footnotesInput.refs.map((ref) => ref.id));

      const publishFootnoteLayout = (
        finalPlan: FootnoteLayoutPlan,
        finalMeasuresById: Map<string, Measure>,
        finalBlocks: FlowBlock[],
        reservesAppliedToLayout: number[],
        finalPageColumns: Map<number, PageColumns>,
        finalIdsByColumn: Map<number, Map<number, string[]>>,
        footnotePageIndexesToFinalize: ReadonlySet<number> | null,
        paginationPolicy?: 'coupled-v1',
      ): FootnoteReserveSeed | null => {
        const blockById = new Map<string, FlowBlock>();
        finalBlocks.forEach((block) => {
          blockById.set(block.id, block);
        });
        const injected = injectFragments(
          layout,
          finalPlan,
          finalMeasuresById,
          reservesAppliedToLayout,
          blockById,
          finalPageColumns,
          footnotePageIndexesToFinalize,
        );
        if (footnotePageIndexesToFinalize) {
          layout = {
            ...layout,
            pages: ensureEmptyFootnoteMetadataOutsideFinalizedPages(layout.pages, footnotePageIndexesToFinalize),
          };
        }

        const alignedBlocks: FlowBlock[] = [];
        const alignedMeasures: Measure[] = [];
        finalBlocks.forEach((block) => {
          const measure = finalMeasuresById.get(block.id);
          if (!measure) return;
          alignedBlocks.push(block);
          alignedMeasures.push(measure);
        });
        extraBlocks = injected ? alignedBlocks.concat(injected.decorativeBlocks) : alignedBlocks;
        extraMeasures = injected ? alignedMeasures.concat(injected.decorativeMeasures) : alignedMeasures;

        if (reservesAppliedToLayout.some((h) => h > 0)) {
          const publishedReserves = layout.pages.map((page) => page.footnoteReserved ?? 0);
          nextFootnoteReserveSeed = {
            ...(paginationPolicy ? { paginationPolicy } : {}),
            reserves: publishedReserves,
            notePageIndexes: [...collectFootnoteOutputPageIndexes(finalPlan, publishedReserves)].sort(
              (left, right) => left - right,
            ),
            ...(typeof footnotesInput.referenceTopologyRevision === 'string' &&
            footnotesInput.referenceTopologyRevision.length > 0
              ? {
                  footnoteAssignment: {
                    referenceTopologyRevision: footnotesInput.referenceTopologyRevision,
                    referenceCount: footnotesInput.refs.length,
                    noteIdCount: allFootnoteIds.size,
                    assignedNoteIdCount: collectFootnoteIdsByColumn(finalIdsByColumn).size,
                    referencePageIndexes: [...finalIdsByColumn.keys()].sort((left, right) => left - right),
                  },
                }
              : {}),
            separatorSpacingBefore: finalPlan.separatorSpacingBefore,
            fontSignature,
            measurementWidth,
            measurementHeight,
            footnoteMeasurementWidth: footnoteWidth,
            sectionColumnsByIndex: new Map(
              [...footnoteSectionColumnsByIndex].map(([sectionIndex, columns]) => [
                sectionIndex,
                cloneColumnLayout(columns),
              ]),
            ),
            noteBlocksByBlockId: new Map(finalBlocks.map((block) => [block.id, block])),
            noteMeasuresByBlockId: new Map(finalMeasuresById),
            noteBodyHeightById: new Map(bodyHeightById),
            noteFirstLineHeightById: new Map(firstLineHeightById),
          };
        }
        emitFinalFootnoteWarnings(finalPlan);
        return nextFootnoteReserveSeed;
      };

      footnoteFinalization: {
        const initialCoupled = initialLayoutResult.coupled;
        if (initialCoupled && preparedCoupled) {
          const retained = preparedCoupled.retained;
          const start = initialCoupled.startPageIndex;
          const end = layoutReuseSummary.tailAdoption?.startPageIndex ?? layout.pages.length;
          const indexes = new Set(Array.from({ length: end - start }, (_, offset) => start + offset));
          const prepared = retained.prepared;
          const columns = resolvePageColumns(layout, options, undefined, footnoteSectionColumnsByIndex, indexes);
          const injected = injectFragments(
            layout,
            initialCoupled.plan,
            prepared.measuresById as Map<string, Measure>,
            initialCoupled.plan.reserves,
            retained.blocksById,
            columns,
            indexes,
          );
          const retainedExtraPlane = rebaseRetainedCoupledExtraPlaneForTail(retained, layoutReuseSummary);
          let nextExtras = retainedExtraPlane.blocks;
          let nextExtraMeasures = retainedExtraPlane.measures;
          let nextExtraIndexes = retainedExtraPlane.indexById;
          for (let index = 0; index < injected.decorativeBlocks.length; index++) {
            const block = injected.decorativeBlocks[index];
            const measured = injected.decorativeMeasures[index];
            const retainedIndex = nextExtraIndexes.get(block.id);
            if (
              retainedIndex != null &&
              JSON.stringify(nextExtras[retainedIndex]) === JSON.stringify(block) &&
              JSON.stringify(nextExtraMeasures[retainedIndex]) === JSON.stringify(measured)
            )
              continue;
            if (nextExtras === retained.extraBlocks) {
              nextExtras = nextExtras.slice();
              nextExtraMeasures = nextExtraMeasures.slice();
              nextExtraIndexes = new Map(nextExtraIndexes);
            }
            const targetIndex = retainedIndex ?? nextExtras.length;
            nextExtras[targetIndex] = block;
            nextExtraMeasures[targetIndex] = measured;
            (nextExtraIndexes as Map<string, number>).set(block.id, targetIndex);
          }
          extraBlocks = nextExtras;
          extraMeasures = nextExtraMeasures;
          const exactNotePlane = readExactCoupledNotePlane(retained, footnotesInput.blocksById);
          const currentNoteMeasures = exactNotePlane?.measuresByBlockId ?? new Map<string, Measure>();
          const currentNoteBodyHeights = exactNotePlane?.totalMap ?? new Map<string, number>();
          const currentNoteFirstLineHeights = exactNotePlane?.firstLineMap ?? new Map<string, number>();
          if (!exactNotePlane) {
            for (const blockId of retained.blocksById.keys()) {
              const measure = retained.measuresById.get(blockId);
              if (!measure) {
                throw new CoupledFootnotePaginationError(
                  'missing-anchor',
                  start,
                  `Retained measure is unavailable for current note block ${blockId}`,
                );
              }
              currentNoteMeasures.set(blockId, measure);
            }
            for (const noteId of retained.refIndexById.keys()) {
              const total = prepared.fullHeightById.get(noteId);
              const first = prepared.firstLineHeightById.get(noteId);
              if (total == null || first == null) {
                throw new CoupledFootnotePaginationError(
                  'missing-anchor',
                  start,
                  `Retained geometry is unavailable for current footnote ${noteId}`,
                  noteId,
                );
              }
              currentNoteBodyHeights.set(noteId, total);
              currentNoteFirstLineHeights.set(noteId, first);
            }
          }
          const shiftedAdoption =
            layoutReuseSummary.tailAdoption?.pageIndexDelta !== 0 ? layoutReuseSummary.tailAdoption : null;
          const reserves = shiftedAdoption
            ? Array.from({ length: layout.pages.length }, (_, pageIndex) =>
                pageIndex < start ? (retained.reserves[pageIndex] ?? 0) : 0,
              )
            : retained.reserves.slice(0, layout.pages.length);
          const notePages = shiftedAdoption
            ? new Set(
                retained.notePageIndexes.flatMap((sourcePageIndex) => {
                  if (sourcePageIndex < start) return [sourcePageIndex];
                  if (
                    sourcePageIndex >= shiftedAdoption.sourcePageStartIndex &&
                    sourcePageIndex < shiftedAdoption.sourcePageEndIndexExclusive
                  ) {
                    const targetPageIndex = sourcePageIndex + shiftedAdoption.pageIndexDelta;
                    return targetPageIndex >= 0 && targetPageIndex < layout.pages.length ? [targetPageIndex] : [];
                  }
                  return [];
                }),
              )
            : new Set(retained.notePageIndexes.filter((index) => index < layout.pages.length));
          if (shiftedAdoption) {
            for (
              let sourcePageIndex = shiftedAdoption.sourcePageStartIndex;
              sourcePageIndex < shiftedAdoption.sourcePageEndIndexExclusive;
              sourcePageIndex += 1
            ) {
              const targetPageIndex = sourcePageIndex + shiftedAdoption.pageIndexDelta;
              if (targetPageIndex >= 0 && targetPageIndex < reserves.length) {
                reserves[targetPageIndex] = retained.reserves[sourcePageIndex] ?? 0;
              }
            }
          }
          for (const index of indexes) {
            reserves[index] = layout.pages[index].footnoteReserved ?? 0;
            if (reserves[index] > 0) notePages.add(index);
            else notePages.delete(index);
          }
          const notePageIndexes = [...notePages].sort((left, right) => left - right);
          nextFootnoteReserveSeed = {
            ...warmSeed!,
            reserves,
            notePageIndexes,
            footnoteAssignment: undefined,
            noteBlocksByBlockId: exactNotePlane?.blocksByBlockId ?? new Map(retained.blocksById),
            noteMeasuresByBlockId: currentNoteMeasures,
            noteBodyHeightById: currentNoteBodyHeights,
            noteFirstLineHeightById: currentNoteFirstLineHeights,
            coupled: issueCoupledFootnoteState({
              ...retained,
              referencePlaneIdentity: footnotesInput.refs,
              noteBlocksPlaneIdentity: footnotesInput.blocksById,
              reserves: Object.freeze(reserves.slice()),
              notePageIndexes: Object.freeze(notePageIndexes.slice()),
              extraBlocks: nextExtras,
              extraMeasures: nextExtraMeasures,
              extraIndexById: nextExtraIndexes,
            }),
          };
          footnoteAssignmentReferencesReused = footnotesInput.refs.length;
          break footnoteFinalization;
        }
        const adoption = layoutReuseSummary.tailAdoption;
        const retainedExtras = warmStart?.retainedFootnoteExtras;
        const checkpointPageIndex = layoutReuseSummary.checkpointPageIndex;
        const localPageEnd =
          adoption?.startPageIndex ??
          (layoutReuseSummary.tailDisposition === 'relaid-to-document-end' &&
          layout.pages.length === _previousLayout?.pages.length
            ? layout.pages.length
            : null);
        const previousNotePageIndexes = new Set(warmSeed?.notePageIndexes ?? []);
        warmSeed?.reserves.forEach((reserve, pageIndex) => {
          if (reserve > 0) previousNotePageIndexes.add(pageIndex);
        });
        const retainedFootnotePlaneBaseAdoptable =
          warmSeed?.paginationPolicy !== 'coupled-v1' &&
          localPageEnd != null &&
          (adoption == null || adoption.pageIndexDelta === 0) &&
          Number.isInteger(checkpointPageIndex) &&
          checkpointPageIndex! >= 0 &&
          warmSeedBaseUsable &&
          layoutReuse?.dependencyProof?.renderInputsUnchanged === true &&
          warmStart?.noteMeasurePlaneRetainedExact === true &&
          retainedExtras != null &&
          retainedExtras.blocks.length > 0 &&
          retainedExtras.blocks.length === retainedExtras.measures.length &&
          Array.isArray(warmSeed?.notePageIndexes);
        const adoptRetainedFootnotePlane = (retainedLocalPages?: Map<number, Page>) => {
          extraBlocks = retainedExtras!.blocks;
          extraMeasures = retainedExtras!.measures;
          nextFootnoteReserveSeed = warmSeed;
          const localPageReplacements = retainedLocalPages ?? new Map<number, Page>();
          for (let pageIndex = checkpointPageIndex!; pageIndex < localPageEnd!; pageIndex += 1) {
            if (localPageReplacements.has(pageIndex)) continue;
            const page = layout.pages[pageIndex];
            if (!page) continue;
            localPageReplacements.set(pageIndex, {
              ...page,
              footnoteReserved: 0,
              footnoteLedger: {
                pageIndex,
                anchorIds: [],
                mandatorySliceIds: [],
                continuationSliceIds: [],
                extendedSliceIds: [],
                continuationIn: [],
                continuationOut: [],
                mandatoryReservePx: 0,
                preferredReservePx: 0,
                actualBandHeightPx: 0,
                appliedBodyReservePx: 0,
                deadReservePx: 0,
                lastAnchorRenderedLines: 0,
              },
            });
          }
          layout = {
            ...layout,
            pages: createPageSequenceWithReplacements(layout.pages, localPageReplacements),
          };
        };

        const retainedNotePageUnchanged = (pageIndex: number) =>
          pageIndex < checkpointPageIndex! || (adoption != null && pageIndex >= adoption.sourcePageStartIndex);
        const retainedFootnoteAssignmentAdoptable =
          retainedFootnotePlaneBaseAdoptable &&
          retainedFootnoteAssignment != null &&
          retainedFootnoteAssignment.assignedNoteIdCount === retainedFootnoteAssignment.noteIdCount &&
          retainedFootnoteAssignment.referencePageIndexes.every(retainedNotePageUnchanged) &&
          [...previousNotePageIndexes].every(retainedNotePageUnchanged);
        if (retainedFootnoteAssignmentAdoptable) {
          footnoteAssignmentReferencesReused += retainedFootnoteAssignment.referenceCount;
          adoptRetainedFootnotePlane();
          break footnoteFinalization;
        }

        let { columns: pageColumns, idsByColumn } = resolveFootnoteAssignments(layout);
        const assignedFootnoteIds = collectFootnoteIdsByColumn(idsByColumn);
        const retainedFootnotePlaneAdoptable =
          retainedFootnotePlaneBaseAdoptable &&
          adoption != null &&
          assignedFootnoteIds.size === allFootnoteIds.size &&
          [...idsByColumn.keys()].every(
            (pageIndex) => pageIndex < checkpointPageIndex! || pageIndex >= adoption!.startPageIndex,
          ) &&
          [...previousNotePageIndexes].every(
            (pageIndex) => pageIndex < checkpointPageIndex! || pageIndex >= adoption!.sourcePageStartIndex,
          );
        if (retainedFootnotePlaneAdoptable) {
          adoptRetainedFootnotePlane();
          break footnoteFinalization;
        }
        if (
          retainedFootnotePlaneBaseAdoptable &&
          seededInitialLayout &&
          retainedNoteMeasurePlaneExact &&
          assignedFootnoteIds.size === allFootnoteIds.size &&
          _previousLayout &&
          layout.pages.length === _previousLayout.pages.length &&
          layoutReuse?.previousBlockIndexById &&
          layoutReuse.currentBlockIndexById
        ) {
          const retainedExtraIds = new Set(retainedExtras!.blocks.map((block) => block.id));
          const retainedLocalPages = new Map<number, Page>();
          for (let pageIndex = checkpointPageIndex!; pageIndex < localPageEnd!; pageIndex += 1) {
            const previousPage = _previousLayout.pages[pageIndex];
            const currentPage = layout.pages[pageIndex];
            if (!previousPage || !currentPage) break;
            const page = retainUnchangedFootnoteBand({
              previous: previousPage,
              current: currentPage,
              pageIndex,
              pageSize: layout.pageSize,
              columnCount: pageColumns.get(pageIndex)?.count ?? 0,
              appliedReserve: currentFootnoteLayoutReserves[pageIndex] ?? 0,
              anchorIds: idsByColumn.get(pageIndex)?.get(0) ?? [],
              previousBodyIndex: layoutReuse.previousBlockIndexById,
              currentBodyIndex: layoutReuse.currentBlockIndexById,
              retainedExtraIds,
            });
            if (!page) break;
            retainedLocalPages.set(pageIndex, page);
          }
          if (retainedLocalPages.size === localPageEnd! - checkpointPageIndex!) {
            adoptRetainedFootnotePlane(retainedLocalPages);
            break footnoteFinalization;
          }
        }
        let { measuresById, blocks: measuredFootnoteBlocks } = await measureFootnoteBlocks(allFootnoteIds);
        refreshBodyHeights(measuresById);
        footnoteCoupledRejection =
          warmSeedUsable && warmSeed?.paginationPolicy !== 'coupled-v1' && layoutReuseSummary.mode !== 'full'
            ? 'retained-legacy-policy'
            : getCoupledFootnotePaginationUnsupportedReason(
                currentBlocks,
                currentMeasures,
                options,
                footnotesInput.refs,
              );
        if (footnoteCoupledRejection == null) {
          const rangesByFootnoteId = new Map(
            [...allFootnoteIds].map((id) => [
              id,
              buildFootnoteRanges(footnotesInput.blocksById.get(id) ?? [], measuresById),
            ]),
          );
          const fullHeightById = new Map(
            [...rangesByFootnoteId].map(([id, ranges]) => [
              id,
              ranges.reduce((sum, range) => sum + getRangeRenderHeight(range), 0),
            ]),
          );
          const separatorSpacingBefore = resolveSeparatorSpacingBefore(
            rangesByFootnoteId,
            measuresById,
            footnotesInput.separatorSpacingBefore,
            DEFAULT_FOOTNOTE_SEPARATOR_SPACING_BEFORE,
          );
          const owner = createFootnoteCertificateOwner({
            pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
            rangesByFootnoteId,
            measuresById,
            fullHeightById,
            firstLineHeightById,
            separatorSpacingBefore,
            dividerHeight: safeDividerHeight,
            continuationDividerHeight,
            topPadding: safeTopPadding,
            gap: safeGap,
          });
          const coupled = createCoupledFootnotePagination(owner.prepared);
          const coupledOptions: LayoutOptions = {
            ...initialBodyLayoutOptions,
            startContext: undefined,
            pageBoundary: undefined,
            footnotePageFlow: {
              ...coupled.flow,
              completePage(completion) {
                coupled.flow.completePage(completion);
                issueFootnotePageCertificate(completion.page, owner, {
                  pageIndex: completion.pageIndex,
                  incomingByColumn: coupled.plan.incomingByPage.get(completion.pageIndex)!,
                  outgoingByColumn: coupled.plan.outgoingByPage.get(completion.pageIndex)!,
                });
              },
            },
            footnoteReservedByPageIndex: undefined,
            footnotes: {
              ...footnotesInput,
              bodyHeightById: fullHeightById,
              firstLineHeightById,
              separatorSpacingBefore,
            },
          };
          try {
            const coupledLayout = await timeFootnotePagination(() =>
              layoutExecution
                ? layoutDocumentCooperatively(currentBlocks, currentMeasures, coupledOptions, layoutExecution)
                : layoutDocument(currentBlocks, currentMeasures, coupledOptions),
            );
            validateCoupledFootnoteReferenceConservation(
              coupled.plan,
              footnotesInput.refs.map((ref) => ref.id),
            );
            layout = coupledLayout;
            footnoteFullRelayoutPerformed = true;
            footnoteRelayouts += 1;
            footnoteRelayoutBreakdown.other += 1;
            footnoteCoupledRelayouts += 1;
            footnoteCoupledPages += layout.pages.length;
            bodyHeightById = fullHeightById;
            const finalColumns = resolvePageColumns(layout, options, undefined, footnoteSectionColumnsByIndex);
            const finalIds = new Map(
              [...coupled.plan.ledgersByPage].map(([index, ledger]) => [index, new Map([[0, ledger.anchorIds]])]),
            );
            const publishedSeed = publishFootnoteLayout(
              coupled.plan,
              measuresById,
              measuredFootnoteBlocks,
              coupled.plan.reserves,
              finalColumns,
              finalIds,
              null,
              'coupled-v1',
            );
            if (publishedSeed && extraBlocks && extraMeasures) {
              const refIndexesByBlock = new Map<string, number[]>();
              const refIndexById = new Map<string, number>();
              footnotesInput.refs.forEach((ref, index) => {
                const indexes = refIndexesByBlock.get(ref.blockId!) ?? [];
                indexes.push(index);
                refIndexesByBlock.set(ref.blockId!, indexes);
                refIndexById.set(ref.id, index);
              });
              publishedSeed.coupled = issueCoupledFootnoteState({
                owner,
                prepared: owner.prepared,
                headerFooterGeometryFingerprint,
                reserves: Object.freeze(publishedSeed.reserves.slice()),
                notePageIndexes: Object.freeze(publishedSeed.notePageIndexes!.slice()),
                refs: Object.freeze(footnotesInput.refs.map((ref) => Object.freeze({ ...ref }))),
                referencePlaneIdentity: footnotesInput.refs,
                noteBlocksPlaneIdentity: footnotesInput.blocksById,
                referenceTopologyRevision: footnotesInput.referenceTopologyRevision,
                refIndexesByBlock,
                refIndexById,
                blocksById: new Map(measuredFootnoteBlocks.map((block) => [block.id, block])),
                measuresById: new Map(measuresById),
                extraBlocks,
                extraMeasures,
                extraIndexById: new Map(extraBlocks.map((block, index) => [block.id, index])),
              });
            }
            break footnoteFinalization;
          } catch (error) {
            if (!(error instanceof CoupledFootnotePaginationError)) throw error;
            footnoteCoupledFallbacks += 1;
            footnoteCoupledRejection = error.code;
          }
        }
        tableOwnedFootnoteIds = collectTableOwnedFootnoteIds(currentBlocks, footnotesInput.refs);
        let plan = computeFootnoteLayoutPlan(
          layout,
          idsByColumn,
          measuresById,
          seededInitialLayout && warmSeed ? warmSeed.reserves : [],
          pageColumns,
        );
        let reserves = plan.reserves;
        logFootnoteLayoutPhase('initial-plan', layout, reserves, plan.reserves, {
          assignedFootnoteCount: collectFootnoteIdsByColumn(idsByColumn).size,
        });

        let seededSep: number | undefined;
        let seedApplied = false;
        if (warmSeedUsable && warmSeed && reserves.some((h) => h > 0)) {
          reserves = warmSeed.reserves.slice();
          seededSep = warmSeed.separatorSpacingBefore;
          seedApplied = true;
          if (typeof seededSep === 'number' && Number.isFinite(seededSep)) {
            plan = { ...plan, separatorSpacingBefore: seededSep };
          }
        }

        if (reserves.some((h) => h > 0)) {
          let reservesStabilized = false;
          if (
            seedApplied &&
            seededInitialLayout &&
            plan.reserves.length === reserves.length &&
            plan.reserves.every((h, i) => (reserves[i] ?? 0) === h) &&
            reserves.every((h, i) => (plan.reserves[i] ?? 0) === h) &&
            (seededSep === undefined || plan.separatorSpacingBefore === seededSep)
          ) {
            reservesStabilized = true;
          }
          if (seedApplied && seededInitialLayout && !reservesStabilized) {
            const reserveVectorChanged =
              plan.reserves.length !== reserves.length ||
              plan.reserves.some((height, index) => (reserves[index] ?? 0) !== height) ||
              reserves.some((height, index) => (plan.reserves[index] ?? 0) !== height);
            if (reserveVectorChanged) {
              reserves = plan.reserves;
              seedApplied = false;
            }
          }
          const seenReserveVectors: number[][] = seedApplied ? [] : [reserves.slice()];
          for (let pass = 0; !reservesStabilized && pass < MAX_FOOTNOTE_LAYOUT_PASSES; pass += 1) {
            layout = await relayout(reserves, plan.separatorSpacingBefore, `reserve-loop-pass-${pass + 1}`);
            await checkpointPhaseIfDue();
            ({ columns: pageColumns, idsByColumn } = resolveFootnoteAssignments(layout));
            ({ measuresById } = await measureFootnoteBlocks(allFootnoteIds));
            refreshBodyHeights(measuresById);
            plan = computeFootnoteLayoutPlan(layout, idsByColumn, measuresById, reserves, pageColumns);
            const nextReserves = plan.reserves;
            const sepConsistent =
              !seedApplied || pass > 0 || plan.separatorSpacingBefore === seededSep || seededSep === undefined;
            logFootnoteLayoutPhase(`reserve-loop-pass-${pass + 1}`, layout, reserves, nextReserves, {
              assignedFootnoteCount: collectFootnoteIdsByColumn(idsByColumn).size,
            });
            const reservesStable =
              sepConsistent &&
              nextReserves.length === reserves.length &&
              nextReserves.every((h, i) => (reserves[i] ?? 0) === h) &&
              reserves.every((h, i) => (nextReserves[i] ?? 0) === h);
            if (reservesStable) {
              reserves = nextReserves;
              reservesStabilized = true;
              break;
            }
            if (seenReserveVectors.some((v) => v.join(',') === nextReserves.join(','))) break;
            seenReserveVectors.push(nextReserves.slice());
            if (pass < MAX_FOOTNOTE_LAYOUT_PASSES - 1) {
              reserves = nextReserves;
            }
          }
          if (!reservesStabilized) {
            console.warn(
              `[incrementalLayout] Footnote reserve loop did not converge (max ${MAX_FOOTNOTE_LAYOUT_PASSES} passes); layout may have suboptimal footnote placement.`,
            );
          }

          let { columns: finalPageColumns, idsByColumn: finalIdsByColumn } = resolveFootnoteAssignments(layout);
          let { blocks: finalBlocks, measuresById: finalMeasuresById } = await measureFootnoteBlocks(
            collectFootnoteIdsByColumn(finalIdsByColumn),
          );
          let finalPlan = computeFootnoteLayoutPlan(
            layout,
            finalIdsByColumn,
            finalMeasuresById,
            reserves,
            finalPageColumns,
          );
          let reservesAppliedToLayout = reserves;
          logFootnoteLayoutPhase('post-reserve-loop', layout, reservesAppliedToLayout, finalPlan.reserves, {
            assignedFootnoteCount: collectFootnoteIdsByColumn(finalIdsByColumn).size,
          });

          const applyReserves = async (target: number[], label = 'apply-reserves') => {
            layout = await relayout(target, finalPlan.separatorSpacingBefore, label);
            await checkpointPhaseIfDue();
            reservesAppliedToLayout = target;
            ({ columns: finalPageColumns, idsByColumn: finalIdsByColumn } = resolveFootnoteAssignments(layout));
            ({ blocks: finalBlocks, measuresById: finalMeasuresById } = await measureFootnoteBlocks(allFootnoteIds));
            refreshBodyHeights(finalMeasuresById);
            finalPlan = computeFootnoteLayoutPlan(
              layout,
              finalIdsByColumn,
              finalMeasuresById,
              reservesAppliedToLayout,
              finalPageColumns,
            );
            logFootnoteLayoutPhase(label, layout, reservesAppliedToLayout, finalPlan.reserves, {
              assignedFootnoteCount: collectFootnoteIdsByColumn(finalIdsByColumn).size,
            });
          };
          const buildFootnoteLedgers = (plan: FootnoteLayoutPlan, appliedReserves: number[], pageCount: number) => {
            const ledgers: FootnotePageLedger[] = [];
            for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
              const draft = plan.ledgersByPage.get(pageIndex);
              if (!draft) continue;
              const appliedBodyReservePx = Math.max(
                0,
                layout.pages[pageIndex]?.footnoteReserved ??
                  appliedReserves[pageIndex] ??
                  plan.reserves[pageIndex] ??
                  0,
              );
              ledgers.push({
                pageIndex,
                anchorIds: draft.anchorIds,
                mandatorySliceIds: draft.mandatorySliceIds,
                continuationSliceIds: draft.continuationSliceIds,
                extendedSliceIds: draft.extendedSliceIds,
                continuationIn: draft.continuationIn,
                continuationOut: draft.continuationOut,
                mandatoryReservePx: draft.mandatoryReservePx,
                preferredReservePx: draft.preferredReservePx,
                actualBandHeightPx: draft.actualBandHeightPx,
                appliedBodyReservePx,
                deadReservePx: Math.max(0, appliedBodyReservePx - draft.actualBandHeightPx),
                lastAnchorRenderedLines: draft.lastAnchorRenderedLines,
              });
            }
            return ledgers;
          };
          const capReserveForRelayout = (
            requestedReserve: number,
            pageIndex: number,
            referenceLayout: Layout,
            referenceReserves: number[],
          ): number => {
            const requested = Number.isFinite(requestedReserve) ? Math.max(0, requestedReserve) : 0;
            const page = referenceLayout.pages?.[pageIndex];
            if (!page) return requested;

            const pageSize = page.size ?? referenceLayout.pageSize ?? DEFAULT_PAGE_SIZE;
            const topMargin = normalizeMargin(page.margins?.top, DEFAULT_MARGINS.top);
            const bottomWithReserve = normalizeMargin(page.margins?.bottom, DEFAULT_MARGINS.bottom);
            const appliedReserve = page.footnoteReserved ?? referenceReserves[pageIndex];
            const currentReserve = Number.isFinite(appliedReserve) ? Math.max(0, appliedReserve) : 0;
            const physicalBottomMargin = Math.max(0, bottomWithReserve - currentReserve);
            const physicalContentHeight = pageSize.h - topMargin - physicalBottomMargin;
            if (!Number.isFinite(physicalContentHeight)) return requested;

            return Math.min(requested, maxFootnoteBand(physicalContentHeight));
          };
          const growReserves = (maxPasses: number, maxAcceptedPageCount?: number): Promise<boolean> =>
            growFootnoteReserves({
              maxPasses,
              maxAcceptedPageCount,
              readState: () => ({
                appliedReserves: reservesAppliedToLayout,
                plannedReserves: finalPlan.reserves,
                pageCount: layout.pages.length,
              }),
              applyReserves,
            });

          const GROW_MAX_PASSES = 10;
          const PREFERRED_RESERVE_MAX_CANDIDATES = 12;
          const PREFERRED_RESERVE_MAX_ACCEPTED_CANDIDATES = PREFERRED_RESERVE_MAX_CANDIDATES;
          const PREFERRED_RESERVE_WINDOW_AHEAD = 3;

          const runPreferredReserveTrials = async () => {
            let acceptedPreferredTrials = 0;
            let rejectedPreferredTrials = 0;
            const rejectedPreferredPages = new Set<number>();

            for (let candidatePass = 0; candidatePass < PREFERRED_RESERVE_MAX_CANDIDATES; candidatePass += 1) {
              const beforeLayout = layout;
              const beforePlan = finalPlan;
              const beforeReserves = reservesAppliedToLayout.slice();
              const beforePageColumns = finalPageColumns;
              const beforeIdsByColumn = finalIdsByColumn;
              const beforeBlocks = finalBlocks;
              const beforeMeasuresById = finalMeasuresById;
              const beforeBodyHeightById = bodyHeightById;
              const beforeFirstLineHeightById = firstLineHeightById;
              const beforeReuseSummary = layoutReuseSummary;
              const beforeFullRelayoutPerformed = footnoteFullRelayoutPerformed;
              const beforeAdoptedPagesGuarded = adoptedPagesGuardedForFinalizers;
              const beforeCurrentFootnoteLayoutReserves = currentFootnoteLayoutReserves;
              const beforeCurrentFootnoteSeparatorSpacingBefore = currentFootnoteSeparatorSpacingBefore;
              const beforeLedgers = buildFootnoteLedgers(beforePlan, beforeReserves, beforeLayout.pages.length);
              const candidate = getPreferredReserveCandidates(beforeLedgers).find(
                (entry) => !rejectedPreferredPages.has(entry.pageIndex),
              );
              if (!candidate) break;

              const targetReserves = getPreferredReserveTrialTargets(
                candidate,
                beforeReserves[candidate.pageIndex] ?? 0,
              );
              const candidateAnchorId = candidate.anchorIds[candidate.anchorIds.length - 1];
              const candidateLedger = beforeLedgers.find((ledger) => ledger.pageIndex === candidate.pageIndex);
              const candidateContinuation = candidateLedger?.continuationOut.find(
                (continuation) => continuation.id === candidateAnchorId,
              );
              const triedCappedReserves = new Set<number>();
              let acceptedCandidate = false;

              for (const targetReserve of targetReserves) {
                const trialReserves = beforeReserves.slice();
                const cappedPreferredReserve = capReserveForRelayout(
                  targetReserve,
                  candidate.pageIndex,
                  beforeLayout,
                  beforeReserves,
                );
                if (triedCappedReserves.has(cappedPreferredReserve)) {
                  footnotePreferredDuplicateTargetsSkipped += 1;
                  continue;
                }
                triedCappedReserves.add(cappedPreferredReserve);
                if (
                  !canPreferredReserveTargetImproveCandidate(candidate, candidateContinuation, cappedPreferredReserve)
                ) {
                  footnotePreferredUnimprovableTargetsSkipped += 1;
                  continue;
                }
                trialReserves[candidate.pageIndex] = Math.max(
                  trialReserves[candidate.pageIndex] ?? 0,
                  cappedPreferredReserve,
                );

                await applyReserves(
                  trialReserves,
                  `preferred-trial-page-${candidate.pageIndex + 1}-target-${Math.round(cappedPreferredReserve)}`,
                );
                const trialConverged = await growReserves(GROW_MAX_PASSES);
                const afterLedgers = buildFootnoteLedgers(finalPlan, reservesAppliedToLayout, layout.pages.length);
                const score = scoreFootnoteWindow({
                  beforeLayout,
                  afterLayout: layout,
                  candidatePageIndex: candidate.pageIndex,
                  candidateAnchorId: candidate.anchorIds[candidate.anchorIds.length - 1],
                  beforeLedger: beforeLedgers,
                  afterLedger: afterLedgers,
                  windowAhead: PREFERRED_RESERVE_WINDOW_AHEAD,
                });

                if (trialConverged && score.accept) {
                  if (layoutDebugEnabled) {
                    console.log('[incrementalLayout] Accepted footnote preferred-reserve trial', {
                      pageIndex: candidate.pageIndex,
                      targetReserve,
                      score,
                    });
                  }
                  acceptedPreferredTrials += 1;
                  acceptedCandidate = true;
                  break;
                }

                if (layoutDebugEnabled) {
                  console.log('[incrementalLayout] Rejected footnote preferred-reserve trial', {
                    pageIndex: candidate.pageIndex,
                    targetReserve,
                    trialConverged,
                    score,
                  });
                }

                layout = beforeLayout;
                finalPlan = beforePlan;
                reservesAppliedToLayout = beforeReserves;
                finalPageColumns = beforePageColumns;
                finalIdsByColumn = beforeIdsByColumn;
                finalBlocks = beforeBlocks;
                finalMeasuresById = beforeMeasuresById;
                bodyHeightById = beforeBodyHeightById;
                firstLineHeightById = beforeFirstLineHeightById;
                layoutReuseSummary = beforeReuseSummary;
                footnoteFullRelayoutPerformed = beforeFullRelayoutPerformed;
                adoptedPagesGuardedForFinalizers = beforeAdoptedPagesGuarded;
                currentFootnoteLayoutReserves = beforeCurrentFootnoteLayoutReserves;
                currentFootnoteSeparatorSpacingBefore = beforeCurrentFootnoteSeparatorSpacingBefore;
                footnoteRevertSnapshotsRestored += 1;
              }

              if (acceptedCandidate) {
                if (acceptedPreferredTrials >= PREFERRED_RESERVE_MAX_ACCEPTED_CANDIDATES) break;
                continue;
              }

              rejectedPreferredTrials += 1;
              rejectedPreferredPages.add(candidate.pageIndex);
            }

            if (layoutDebugEnabled && (acceptedPreferredTrials > 0 || rejectedPreferredTrials > 0)) {
              console.log('[incrementalLayout] Footnote preferred-reserve trials', {
                accepted: acceptedPreferredTrials,
                rejected: rejectedPreferredTrials,
              });
            }
          };

          const TIGHTEN_SLACK_PX = 8;
          const needsWork = (() => {
            const plan = finalPlan.reserves;
            const applied = reservesAppliedToLayout;
            const len = Math.max(plan.length, applied.length);
            for (let i = 0; i < len; i += 1) {
              const a = applied[i] ?? 0;
              const p = plan[i] ?? 0;
              if (p > a) return true;
              if (a >= TIGHTEN_SLACK_PX && p === 0) return true;
              if (a >= TIGHTEN_SLACK_PX && a - p > TIGHTEN_SLACK_PX) return true;
            }
            return false;
          })();

          if (needsWork) {
            if (!(await growReserves(GROW_MAX_PASSES))) {
              console.warn(
                '[incrementalLayout] Footnote post-reserve loop did not converge; some pages may have footnotes overflowing the reserved band.',
              );
            }

            const MAX_TIGHTEN_ITERATIONS = 8;
            for (let iteration = 0; iteration < MAX_TIGHTEN_ITERATIONS; iteration += 1) {
              const pagesToTighten: Array<{ i: number; target: number }> = [];
              for (let i = 0; i < reservesAppliedToLayout.length; i += 1) {
                const applied = reservesAppliedToLayout[i] ?? 0;
                const planned = finalPlan.reserves[i] ?? 0;
                if (applied < TIGHTEN_SLACK_PX) continue;
                if (planned === 0) {
                  pagesToTighten.push({ i, target: 0 });
                } else if (applied - planned > TIGHTEN_SLACK_PX) {
                  pagesToTighten.push({ i, target: planned });
                }
              }
              if (pagesToTighten.length === 0) break;
              const safeApplied = reservesAppliedToLayout.slice();
              const safePageCount = layout.pages.length;
              const tightened = reservesAppliedToLayout.slice();
              for (const { i, target } of pagesToTighten) tightened[i] = target;
              await applyReserves(tightened, `tighten-pass-${iteration + 1}`);
              if (!(await growReserves(GROW_MAX_PASSES, safePageCount)) || layout.pages.length > safePageCount) {
                await applyReserves(safeApplied, `tighten-revert-${iteration + 1}`);
                break;
              }
            }
          }

          const lastBodyPage = layout.pages.at(-1);
          const lastBodyPageSize = lastBodyPage?.size ?? layout.pageSize ?? DEFAULT_PAGE_SIZE;
          const lastBodyTop = normalizeMargin(lastBodyPage?.margins?.top, DEFAULT_MARGINS.top);
          const lastBodyBottom = normalizeMargin(lastBodyPage?.margins?.bottom, DEFAULT_MARGINS.bottom);
          const lastBodyReserve = lastBodyPage?.footnoteReserved ?? 0;
          const trailingBand = maxFootnoteBand(lastBodyPageSize.h - lastBodyTop - lastBodyBottom + lastBodyReserve);
          for (
            let extraPage = 0;
            trailingBand > 0 &&
            (finalPlan.pendingAfterLastPageHeight ?? 0) > 0 &&
            (finalPlan.truncatedIds?.length ?? 0) > 0;
            extraPage += 1
          ) {
            const pendingBefore = finalPlan.pendingAfterLastPageHeight ?? 0;
            trailingNotePageCount += 1;
            const target = reservesAppliedToLayout.slice();
            target[layout.pages.length] = trailingBand;
            await applyReserves(target, `trailing-note-page-${extraPage + 1}`);
            await growReserves(GROW_MAX_PASSES);
            if ((finalPlan.pendingAfterLastPageHeight ?? 0) >= pendingBefore) break;
          }

          const ONE_LINE_TAIL_PX = 24;
          const runWidowOrphanAbsorb = async () => {
            const ledgers = buildFootnoteLedgers(finalPlan, reservesAppliedToLayout, layout.pages.length);
            const target = reservesAppliedToLayout.slice();
            let bumped = 0;
            for (const ledger of ledgers) {
              const tailPx = ledger.continuationOut.reduce((s, e) => s + (e.remainingHeightPx || 0), 0);
              if (!shouldAbsorbOneLineFootnoteWidow(ledger, tailPx, ONE_LINE_TAIL_PX)) continue;
              const requested = capReserveForRelayout(
                ledger.preferredReservePx,
                ledger.pageIndex,
                layout,
                reservesAppliedToLayout,
              );
              if (requested > (target[ledger.pageIndex] ?? 0)) {
                target[ledger.pageIndex] = requested;
                bumped += 1;
              }
            }
            if (bumped === 0) return;
            const safeApplied = reservesAppliedToLayout.slice();
            const safePageCount = layout.pages.length;
            await applyReserves(target, 'widow-orphan-absorb');
            if (!(await growReserves(GROW_MAX_PASSES, safePageCount)) || layout.pages.length > safePageCount) {
              await applyReserves(safeApplied, 'widow-orphan-revert');
            }
          };
          const legacyWholeNoteRefinement = false;
          if (legacyWholeNoteRefinement) await runWidowOrphanAbsorb();
          const MAX_WARM_RELAID_PAGES_FOR_PREFERRED_TRIALS = 64;
          const shouldRunPreferredTrials = shouldRunPreferredReserveTrials(
            layoutReuseSummary.mode,
            layoutReuseSummary.pagesPaginated,
            MAX_WARM_RELAID_PAGES_FOR_PREFERRED_TRIALS,
          );
          if (legacyWholeNoteRefinement && shouldRunPreferredTrials) await runPreferredReserveTrials();
          else footnotePreferredTrialsDeferred += 1;

          for (
            let pass = 0;
            !incomingDemandMatchesLayout(layout.pages.length) && pass < MAX_FOOTNOTE_LAYOUT_PASSES;
            pass += 1
          ) {
            await applyReserves(reservesAppliedToLayout.slice(), `incoming-demand-pass-${pass + 1}`);
            if (!(await growReserves(GROW_MAX_PASSES))) break;
          }
          footnoteIncomingDemandUnconverged = Number(!incomingDemandMatchesLayout(layout.pages.length));

          let footnotePageIndexesToFinalize: ReadonlySet<number> | null = null;
          if (!footnoteFullRelayoutPerformed && layoutReuseSummary.mode !== 'full') {
            const currentBodyBlockIndex = layoutReuse?.currentBlockIndexById;
            if (!currentBodyBlockIndex || !warmSeedUsable || !warmSeed) {
              await applyReserves(reservesAppliedToLayout, 'retained-note-band-index-missing-full-relayout');
            } else {
              const currentNotePageIndexes = collectFootnoteOutputPageIndexes(finalPlan, reservesAppliedToLayout);
              const previousNotePageIndexes = new Set(warmSeed.notePageIndexes ?? []);
              warmSeed.reserves.forEach((reserve, pageIndex) => {
                if (reserve > 0) previousNotePageIndexes.add(pageIndex);
              });
              const pageIndexesToFinalize = collectFootnoteReinjectionPageIndexes(
                layout.pages.length,
                currentNotePageIndexes,
                previousNotePageIndexes,
                layoutReuseSummary.tailAdoption,
              );
              const tailAdoption = layoutReuseSummary.tailAdoption;
              const localCheckpoint = layoutReuseSummary.checkpointPageIndex;
              if (tailAdoption && Number.isInteger(localCheckpoint) && localCheckpoint! >= 0) {
                for (let pageIndex = localCheckpoint!; pageIndex < tailAdoption.startPageIndex; pageIndex += 1) {
                  pageIndexesToFinalize.add(pageIndex);
                }
              }
              footnotePageIndexesToFinalize = pageIndexesToFinalize;
              layout = prepareRetainedPagesForFootnoteReinjection(
                layout,
                currentBodyBlockIndex,
                footnotePageIndexesToFinalize,
                layoutReuseSummary.tailAdoption?.blockIdRewrites ?? null,
              );
            }
          }

          publishFootnoteLayout(
            finalPlan,
            finalMeasuresById,
            finalBlocks,
            reservesAppliedToLayout,
            finalPageColumns,
            finalIdsByColumn,
            footnotePageIndexesToFinalize,
          );
          const exactFixedPoint =
            finalPlan.reserves.length <= reservesAppliedToLayout.length &&
            reservesAppliedToLayout.every((h, i) => (finalPlan.reserves[i] ?? 0) === (h ?? 0)) &&
            finalPlan.reserves.every((h, i) => (reservesAppliedToLayout[i] ?? 0) === (h ?? 0));
          if (!exactFixedPoint) {
            perfLog(
              `[Perf] 4.5 footnote warm-start: captured a near-fixed-point (stabilized=${reservesStabilized}); next run settles it`,
            );
          }
        } else {
          emitFinalFootnoteWarnings(plan);
        }
      }
    }
  }
  const footnoteTime = performance.now() - footnoteStart;

  if (footnoteFullRelayoutPerformed && layoutReuseSummary.mode !== 'full') {
    const initialReuseReason = layoutReuseSummary.reason;
    layoutReuseSummary = {
      mode: 'full',
      reason: `m4-layout-reuse-disabled-footnote-finalizer-full-relayout;initial=${initialReuseReason}`,
      tailDisposition: 'none',
      checkpointPageIndex: null,
      affectedFrontierPageIndex: null,
      sourceAffectedFrontierPageIndex: null,
      convergencePageIndex: null,
      sourceConvergencePageIndex: null,
      pagesPaginated: null,
      pagesSplicedByReuse: 0,
      tailAdoption: null,
    };
  }

  let headers: HeaderFooterLayoutResult[] | undefined;
  let footers: HeaderFooterLayoutResult[] | undefined;
  let finalHeaderFooterTime = 0;
  const numberingStart = performance.now();
  const sections = options.sectionMetadata ?? [];
  const localizedSectionNumbering =
    layoutReuseSummary.mode !== 'full' &&
    supportsLocalizedSectionNumbering(options) &&
    (layoutReuseSummary.tailAdoption == null ||
      layoutReuseSummary.tailAdoption.pageIndexDelta === 0 ||
      layoutReuseSummary.tailAdoption.displayPageNumberTransform != null);
  const numberingCtx: NumberingContext = localizedSectionNumbering
    ? { totalPages: layout.pages.length, displayPages: [] }
    : layoutExecution
      ? await buildNumberingContextCooperatively(
          layout,
          sections,
          chapterBlockById,
          chapterContextCache,
          layoutExecution,
        )
      : buildNumberingContext(layout, sections, chapterBlockById, chapterContextCache);
  if (localizedSectionNumbering) {
    if (layoutExecution) {
      await applyLocalizedSectionNumberingCooperatively(layout, layoutReuseSummary, sections, layoutExecution);
    } else {
      applyLocalizedSectionNumbering(layout, layoutReuseSummary, sections);
    }
  } else {
    if (layoutExecution) {
      await applyNumberingContextToLayoutCooperatively(layout, numberingCtx, layoutReuseSummary, layoutExecution);
    } else {
      applyNumberingContextToLayout(layout, numberingCtx, layoutReuseSummary);
    }
  }
  const numberingTime = performance.now() - numberingStart;

  if (headerFooter?.constraints && (headerFooter.headerBlocks || headerFooter.footerBlocks)) {
    const hfStart = performance.now();

    const measureFn = headerFooter.measure ?? measureBlock;
    const furnitureHasStyleReference = [headerFooter.headerBlocks, headerFooter.footerBlocks]
      .filter((batch): batch is NonNullable<typeof batch> => batch != null)
      .some((batch) =>
        Object.values(batch).some(
          (blocks) => blocks != null && flowBlocksContainCrossReferenceMetadata(blocks, 'styleRef'),
        ),
      );
    const resolveStyleReference = furnitureHasStyleReference
      ? buildPageStyleReferenceResolver(currentBlocks, layout)
      : undefined;
    const finalHfTokenOptions: ResolveHeaderFooterTokensOptions = {
      ...hfTokenOptions,
      ...(resolveStyleReference ? { resolveStyleReference } : {}),
    };

    invalidateHeaderFooterCache(
      headerMeasureCache,
      headerFooterCacheState,
      headerFooter.headerBlocks,
      headerFooter.footerBlocks,
      headerFooter.constraints,
      options.sectionMetadata,
    );

    const pageResolver = FeatureFlags.HEADER_FOOTER_PAGE_TOKENS
      ? (
          pageNumber: number,
        ): {
          displayText: string;
          displayNumber: number;
          totalPages: number;
          sectionPageCount: number;
          pageFormat?: PageNumberFormat;
          chapterNumberText?: string;
          chapterSeparator?: PageNumberChapterSeparator;
        } => {
          const pageIndex = pageNumber - 1;
          const displayInfo = numberingCtx.displayPages[pageIndex];
          return {
            displayText: displayInfo?.displayText ?? String(pageNumber),
            displayNumber: displayInfo?.displayNumber ?? pageNumber,
            totalPages: numberingCtx.totalPages,
            sectionPageCount: displayInfo?.sectionPageCount ?? numberingCtx.totalPages ?? 1,
            pageFormat: displayInfo?.pageFormat,
            chapterNumberText: displayInfo?.chapterNumberText,
            chapterSeparator: displayInfo?.chapterSeparator,
          };
        }
      : undefined;

    if (headerFooter.headerBlocks) {
      const headerLayouts = await layoutHeaderFooterWithCache(
        headerFooter.headerBlocks,
        headerFooter.constraints,
        measureFn,
        headerMeasureCache,
        FeatureFlags.HEADER_FOOTER_PAGE_TOKENS ? undefined : numberingCtx.totalPages,
        pageResolver,
        'header',
        headerFooterCacheSignature,
        (block, maxWidth, firstLineIndent, lineRegions) =>
          remeasureParagraph(block as ParagraphBlock, maxWidth, firstLineIndent, lineRegions, fontContext),
        finalHfTokenOptions,
        headerFooterExecution,
      );
      headers = serializeHeaderFooterResults('header', headerLayouts);
    }
    if (headerFooter.footerBlocks) {
      const footerLayouts = await layoutHeaderFooterWithCache(
        headerFooter.footerBlocks,
        headerFooter.constraints,
        measureFn,
        headerMeasureCache,
        FeatureFlags.HEADER_FOOTER_PAGE_TOKENS ? undefined : numberingCtx.totalPages,
        pageResolver,
        'footer',
        headerFooterCacheSignature,
        (block, maxWidth, firstLineIndent, lineRegions) =>
          remeasureParagraph(block as ParagraphBlock, maxWidth, firstLineIndent, lineRegions, fontContext),
        finalHfTokenOptions,
        headerFooterExecution,
      );
      footers = serializeHeaderFooterResults('footer', footerLayouts);
    }

    const hfEnd = performance.now();
    finalHeaderFooterTime = hfEnd - hfStart;
    perfLog(`[Perf] 4.4 Header/footer layout: ${finalHeaderFooterTime.toFixed(2)}ms`);

    const cacheStats = headerMeasureCache.getStats();
    globalMetrics.recordHeaderFooterCacheMetrics(cacheStats);
    HeaderFooterCacheLogger.logStats(cacheStats);
  }
  const layoutExposureStart = performance.now();
  const currentLayout =
    layoutReuseSummary.tailAdoption && !adoptedPagesGuardedForFinalizers
      ? guardAdoptedLayoutPages(
          layout,
          layoutReuseSummary.tailAdoption,
          localizedSectionNumbering ? null : numberingCtx,
        )
      : layout;
  const exposedLayout = placeInlineDrawings(
    currentLayout,
    currentBlocks,
    currentMeasures,
    layoutReuse?.currentBlockIndexById ?? effectiveMeasureReuseProof?.currentBlockIndexById ?? undefined,
    {
      prefixEndPageIndex: layoutReuseSummary.mode === 'full' ? 0 : (layoutReuseSummary.checkpointPageIndex ?? 0),
      tail: layoutReuseSummary.tailAdoption ?? undefined,
    },
  );
  footnoteWarningKeysByOwner.set(exposedLayout, emittedFootnoteWarningKeys);
  const layoutExposureTime = performance.now() - layoutExposureStart;
  const totalBridgeTime = performance.now() - bridgeStartedAt;
  const measureCallbackWallTime = computeTimingUnionMs(measureCallbackIntervals);
  const additiveTopLevelMs =
    inputPreparationMs +
    totalMeasureTime +
    headerPreLayoutTime +
    footerPreLayoutTime +
    warmStartPreparationTime +
    layoutTime +
    pageTokenSetupTime +
    totalTokenTime +
    footnoteTime +
    numberingTime +
    layoutExposureTime +
    finalHeaderFooterTime;
  const bridgeTiming: IncrementalLayoutBridgeTiming = {
    paginationPreparationRejection: initialLayoutInvocationTiming.preparationRejection,
    ...(footnoteCoupledRejection ? { footnoteCoupledRejection } : {}),
    totalMs: roundTimingMs(totalBridgeTime),
    inputPreparationMs: roundTimingMs(inputPreparationMs),
    measureTotalMs: roundTimingMs(totalMeasureTime),
    measureCallbackWallMs: roundTimingMs(measureCallbackWallTime),
    measureCacheLookupMs: roundTimingMs(cacheLookupTime),
    measureCacheWriteMs: roundTimingMs(cacheWriteTime),
    measureContentAdoptionMs: roundTimingMs(contentAdoptionTime),
    measureActualMs: roundTimingMs(actualMeasureTime),
    headerFooterPreLayoutMs: roundTimingMs(headerPreLayoutTime + footerPreLayoutTime),
    headerPreLayoutMs: roundTimingMs(headerPreLayoutTime),
    footerPreLayoutMs: roundTimingMs(footerPreLayoutTime),
    warmStartPreparationMs: roundTimingMs(warmStartPreparationTime),
    layoutDocumentMs: roundTimingMs(layoutDocumentTime),
    layoutReuseOrchestrationMs: roundTimingMs(layoutReuseOrchestrationTime),
    paginationInitialMs: roundTimingMs(layoutTime),
    paginationPageTokenMs: roundTimingMs(totalRelayoutTime),
    paginationFootnoteMs: roundTimingMs(footnotePaginationTime),
    paginationTotalMs: roundTimingMs(layoutTime + totalRelayoutTime + footnotePaginationTime),
    paginationMs: roundTimingMs(layoutDocumentTime),
    pageTokenSetupMs: roundTimingMs(pageTokenSetupTime),
    pageTokenTotalMs: roundTimingMs(totalTokenTime),
    pageTokenRemeasureMs: roundTimingMs(totalRemeasureTime),
    pageTokenRelayoutMs: roundTimingMs(totalRelayoutTime),
    footnoteMs: roundTimingMs(footnoteTime),
    numberingMs: roundTimingMs(numberingTime),
    finalHeaderFooterMs: roundTimingMs(finalHeaderFooterTime),
    layoutExposureMs: roundTimingMs(layoutExposureTime),
    unattributedMs: roundTimingMs(totalBridgeTime - additiveTopLevelMs),
    counters: {
      blocksRead: nextBlocks.length,
      ...(blocksByKind ? { blocksByKind } : {}),
      bodyBlocksMeasuredByKind,
      cacheHits,
      cacheMisses,
      bodyMeasureCacheReads,
      bodyMeasureCacheWrites,
      bodyMeasureCacheKeyComputations,
      measureContentSignatureComputations,
      fontSignaturePresent: Number(fontSignature !== ''),
      fontSignatureChanged: Number(previousFontSignature !== '' && previousFontSignature !== fontSignature),
      measuresAdopted: reusedMeasures,
      pagesPaginated: layoutReuseSummary.pagesPaginated,
      pagesSplicedByReuse: layoutReuseSummary.pagesSplicedByReuse,
      paginationPasses: initialLayoutInvocationTiming.layoutDocumentCalls + iteration + footnoteRelayouts,
      paginationPreparationReuses: initialLayoutInvocationTiming.preparationReuses,
      pageTokenRelayouts: iteration,
      headerFooterPreLayoutReuses: headerFooterGeometryReused ? 1 : 0,
      headerFooterPreLayoutBodyBlocksEnumerated,
      headerFooterPreLayoutSectionsEnumerated,
      footnoteRelayouts,
      footnoteIncomingDemandUnconverged,
      footnoteReserveRelayouts: footnoteRelayoutBreakdown.reserve,
      footnoteGrowRelayouts: footnoteRelayoutBreakdown.grow,
      footnoteTightenRelayouts: footnoteRelayoutBreakdown.tighten,
      footnotePreferredRelayouts: footnoteRelayoutBreakdown.preferred,
      footnoteWidowRelayouts: footnoteRelayoutBreakdown.widow,
      footnoteRevertRelayouts: footnoteRelayoutBreakdown.revert,
      footnoteOtherRelayouts: footnoteRelayoutBreakdown.other,
      footnoteCoupledRelayouts,
      footnoteCoupledPages,
      footnoteCoupledFallbacks,
      footnoteAssignmentReferencesRead,
      footnoteAssignmentReferencesReused,
      footnoteAssignmentPagesIndexed: footnoteAssignmentIndexWork.pagesIndexed,
      footnoteAssignmentFragmentsIndexed: footnoteAssignmentIndexWork.fragmentsIndexed,
      footnoteRevertSnapshotsRestored,
      footnotePreferredDuplicateTargetsSkipped,
      footnoteReservePassReuseAttempts,
      footnoteReservePassReuseHits,
      footnotePreferredTrialsDeferred,
      footnotePreferredUnimprovableTargetsSkipped,
    },
  };

  return {
    layout: exposedLayout,
    blocks: currentBlocks,
    measures: trackMeasureArray(currentMeasures),
    dirty,
    headers,
    footers,
    extraBlocks,
    extraMeasures,
    footnoteReserveSeed: nextFootnoteReserveSeed,
    headerFooterGeometryFingerprint,
    headerFooterGeometrySeed: nextHeaderFooterGeometrySeed,
    layoutReuse: layoutReuseSummary,
    measureReuse: {
      mode:
        headerFooterBodyReferencesRetained && canReusePreviousMeasures
          ? 'body-stable'
          : provedDirtyMeasure
            ? 'proved-dirty-only'
            : 'full-scan',
      blocksMeasured: cacheMisses,
      measuresAdopted: reusedMeasures,
      reason:
        headerFooterBodyReferencesRetained && canReusePreviousMeasures
          ? 'header-footer-only-body-measure-plane-retained'
          : provedDirtyMeasure
            ? 'exact-envelope-dirty-measure-packet'
            : 'proved-dirty-measure-packet-unavailable',
    },
    bridgeTiming,
  };
}

function validateProvedDirtyMeasurePacket(input: {
  blocks: FlowBlock[];
  previousBlocks: FlowBlock[];
  previousMeasures: Measure[];
  dirty: ReturnType<typeof computeDirtyRegions>;
  previousBlockIndexById: ReadonlyMap<string, number> | null;
  currentBlockIndexById: ReadonlyMap<string, number>;
  currentToPreviousBlockId: ReadonlyMap<string, string> | null;
  dirtyMeasureConstraints: ReadonlyMap<string, { maxWidth: number; maxHeight: number }> | null;
  requiresExactConstraints: boolean;
}): {
  dirtyBlockIds: readonly string[];
  currentBlockIndexById: ReadonlyMap<string, number>;
  dirtyMeasureConstraints: ReadonlyMap<string, { maxWidth: number; maxHeight: number }> | null;
  measureSplice: { atIndex: number; deleteCount: number; insertCount: number } | null;
} | null {
  if (input.previousMeasures.length !== input.previousBlocks.length) return null;
  if (input.currentBlockIndexById.size !== input.blocks.length) return null;
  const inserted = input.dirty.insertedBlockIds;
  const deleted = input.dirty.deletedBlockIds;
  let measureSplice: { atIndex: number; deleteCount: number; insertCount: number } | null = null;
  if (inserted.length === 0 && deleted.length === 0) {
    if (input.blocks.length !== input.previousBlocks.length) return null;
  } else if (inserted.length === 1 && deleted.length === 0) {
    if (input.blocks.length !== input.previousBlocks.length + 1 || !input.previousBlockIndexById) return null;
    const insertedIndex = input.currentBlockIndexById.get(inserted[0]!);
    if (!Number.isInteger(insertedIndex) || insertedIndex! <= 0) return null;
    const headId = input.blocks[insertedIndex! - 1]?.id;
    const previousHeadId = headId ? (input.currentToPreviousBlockId?.get(headId) ?? headId) : null;
    if (
      !previousHeadId ||
      input.previousBlockIndexById.get(previousHeadId) !== insertedIndex! - 1 ||
      input.previousBlocks[insertedIndex! - 1]?.id !== previousHeadId
    )
      return null;
    measureSplice = { atIndex: insertedIndex!, deleteCount: 0, insertCount: 1 };
  } else if (inserted.length === 0 && deleted.length === 1) {
    if (input.blocks.length + 1 !== input.previousBlocks.length || !input.previousBlockIndexById) return null;
    const deletedIndex = input.previousBlockIndexById.get(deleted[0]!);
    if (!Number.isInteger(deletedIndex) || deletedIndex! <= 0) return null;
    const headId = input.previousBlocks[deletedIndex! - 1]?.id;
    if (
      !headId ||
      input.currentBlockIndexById.get(headId) !== deletedIndex! - 1 ||
      input.blocks[deletedIndex! - 1]?.id !== headId
    )
      return null;
    measureSplice = { atIndex: deletedIndex!, deleteCount: 1, insertCount: 0 };
  } else if (
    isContiguousParagraphCollapse(
      input.previousBlocks,
      input.blocks,
      input.dirty,
      input,
      input.currentToPreviousBlockId,
    )
  ) {
    measureSplice = {
      atIndex: input.previousBlockIndexById!.get(deleted[0]!)!,
      deleteCount: deleted.length,
      insertCount: 0,
    };
  } else if (
    isContiguousParagraphRestore(input.previousBlocks, input.blocks, input.dirty, input, input.currentToPreviousBlockId)
  ) {
    measureSplice = {
      atIndex: input.currentBlockIndexById.get(inserted[0]!)!,
      deleteCount: 0,
      insertCount: inserted.length,
    };
  } else if (inserted.length === 1 && deleted.length >= 1) {
    if (input.blocks.length !== input.previousBlocks.length - deleted.length + 1 || !input.previousBlockIndexById)
      return null;
    const insertedIndex = input.currentBlockIndexById.get(inserted[0]!);
    const deletedIndexes = deleted.map((blockId) => input.previousBlockIndexById!.get(blockId));
    if (
      !Number.isInteger(insertedIndex) ||
      deletedIndexes.some((index) => !Number.isInteger(index)) ||
      deletedIndexes.some((index, offset) => index !== deletedIndexes[0]! + offset) ||
      insertedIndex !== deletedIndexes[0] ||
      input.blocks[insertedIndex!]?.id !== inserted[0] ||
      deleted.some((blockId, offset) => input.previousBlocks[deletedIndexes[0]! + offset]?.id !== blockId)
    ) {
      return null;
    }
    if (deleted.length > 1) {
      measureSplice = {
        atIndex: insertedIndex!,
        deleteCount: deleted.length,
        insertCount: 1,
      };
    }
  } else {
    return null;
  }
  const changedBlockIds = [...new Set(input.dirty.changedBlockIds)];
  if (changedBlockIds.length !== input.dirty.changedBlockIds.length) return null;
  const dirtyBlockIds = [...new Set([...changedBlockIds, ...input.dirty.insertedBlockIds])];
  if (dirtyBlockIds.length === 0) return null;
  for (const blockId of dirtyBlockIds) {
    const index = input.currentBlockIndexById.get(blockId);
    if (!Number.isInteger(index) || index! < 0 || index! >= input.blocks.length) return null;
    const current = input.blocks[index!]!;
    if (current.id !== blockId || current.kind === 'sectionBreak') return null;
    if (!inserted.includes(blockId)) {
      const previousBlockId = input.currentToPreviousBlockId?.get(blockId) ?? blockId;
      const previousIndex = input.previousBlockIndexById?.get(previousBlockId) ?? index;
      if (!Number.isInteger(previousIndex) || input.previousBlocks[previousIndex!]?.id !== previousBlockId) return null;
    }
    const constraints = input.dirtyMeasureConstraints?.get(blockId);
    if (
      input.requiresExactConstraints &&
      (!constraints ||
        !Number.isFinite(constraints.maxWidth) ||
        constraints.maxWidth <= 0 ||
        !Number.isFinite(constraints.maxHeight) ||
        constraints.maxHeight < 0)
    )
      return null;
  }
  return {
    dirtyBlockIds,
    currentBlockIndexById: input.currentBlockIndexById,
    dirtyMeasureConstraints: input.dirtyMeasureConstraints,
    measureSplice,
  };
}

interface PersistentMeasureNode {
  zero?: PersistentMeasureNode;
  one?: PersistentMeasureNode;
  hasValue?: true;
  value?: Measure;
}

const persistentMeasureOverlays = new WeakMap<object, { root: PersistentMeasureNode | null; valid: boolean }>();
const paginationMeasureOwners = new WeakMap<object, { measures: Measure[]; root: PersistentMeasureNode | null }>();

function measureArrayIndex(property: PropertyKey): number | null {
  if (typeof property !== 'string' || !/^(?:0|[1-9]\d*)$/.test(property)) return null;
  const index = Number(property);
  return index < 0xffffffff ? index : null;
}

function indexMeasureArray(measures: Measure[]): PersistentMeasureNode | null {
  let root: PersistentMeasureNode | null = null;
  for (let index = 0; index < measures.length; index += 1) {
    if (index in measures) root = insertPersistentMeasureSeed(root, index, measures[index]!);
  }
  return root;
}

function trackMeasureArray(measures: Measure[], root?: PersistentMeasureNode | null): Measure[] {
  if (persistentMeasureOverlays.has(measures)) return measures;
  const state = { root: root === undefined ? indexMeasureArray(measures) : root, valid: true };
  const proxy = new Proxy(measures, {
    defineProperty(target, property, descriptor) {
      const previousLength = target.length;
      if (!Reflect.defineProperty(target, property, descriptor)) {
        state.valid = false;
        return false;
      }
      if (!state.valid) return true;
      const index = measureArrayIndex(property);
      if (index !== null) {
        const current = Reflect.getOwnPropertyDescriptor(target, property)!;
        if ('value' in current) state.root = setPersistentMeasureValue(state.root, index, current.value, 31);
        else state.valid = false;
      } else if (property === 'length' && target.length < previousLength) {
        state.root = trimPersistentMeasureValues(state.root, target.length, 31, 0);
      }
      return true;
    },
    deleteProperty(target, property) {
      if (!Reflect.deleteProperty(target, property)) return false;
      const index = measureArrayIndex(property);
      if (state.valid && index !== null) state.root = deletePersistentMeasureValue(state.root, index, 31);
      return true;
    },
  });
  persistentMeasureOverlays.set(proxy, state);
  return proxy;
}

function createMeasureOverlay(previous: Measure[], overrides: ReadonlyMap<number, Measure>): Measure[] {
  const prior = persistentMeasureOverlays.get(previous);
  let root = prior?.valid ? prior.root : indexMeasureArray(previous);
  for (const [index, value] of overrides) root = setPersistentMeasureValue(root, index, value, 31);
  return createImmutableMeasureArray(root, previous.length);
}

function createImmutableMeasureArray(root: PersistentMeasureNode | null, length: number): Measure[] {
  const target = new Array<Measure>(length);
  const proxy = new Proxy(target, {
    get(target, property, receiver) {
      const index = measureArrayIndex(property);
      if (index !== null) {
        const replacement = getPersistentMeasureValue(root, index, 31);
        if (replacement.found) return replacement.value;
      }
      return Reflect.get(target, property, receiver);
    },
    has(target, property) {
      const index = measureArrayIndex(property);
      return (index !== null && getPersistentMeasureValue(root, index, 31).found) || Reflect.has(target, property);
    },
    ownKeys(target) {
      if (!Reflect.isExtensible(target)) return Reflect.ownKeys(target);
      const keys: string[] = [];
      for (let index = 0; index < length; index += 1) {
        if (getPersistentMeasureValue(root, index, 31).found) keys.push(String(index));
      }
      return [...keys, ...Reflect.ownKeys(target).filter((key) => measureArrayIndex(key) === null)];
    },
    getOwnPropertyDescriptor(target, property) {
      const actual = Reflect.getOwnPropertyDescriptor(target, property);
      if (actual) return actual;
      const index = measureArrayIndex(property);
      const current = index === null ? null : getPersistentMeasureValue(root, index, 31);
      return current?.found
        ? { configurable: true, enumerable: true, writable: false, value: current.value }
        : undefined;
    },
    preventExtensions(target) {
      for (let index = 0; index < length; index += 1) {
        const current = getPersistentMeasureValue(root, index, 31);
        if (current.found && !Reflect.getOwnPropertyDescriptor(target, String(index))) {
          Reflect.defineProperty(target, String(index), {
            configurable: true,
            enumerable: true,
            writable: false,
            value: current.value,
          });
        }
      }
      return Reflect.preventExtensions(target);
    },
    defineProperty(target, property, descriptor) {
      const index = measureArrayIndex(property);
      if (index !== null) {
        const current = getPersistentMeasureValue(root, index, 31);
        if (
          !current.found ||
          'get' in descriptor ||
          'set' in descriptor ||
          ('value' in descriptor && descriptor.value !== current.value)
        )
          return false;
        if (!Reflect.getOwnPropertyDescriptor(target, property)) {
          return Reflect.defineProperty(target, property, {
            configurable: true,
            enumerable: true,
            writable: false,
            value: current.value,
            ...descriptor,
          });
        }
      } else if (property === 'length' && 'value' in descriptor && descriptor.value !== length) {
        return false;
      }
      return Reflect.defineProperty(target, property, descriptor);
    },
    set() {
      throw new Error('retained measure overlays are immutable');
    },
    deleteProperty() {
      throw new Error('retained measure overlays are immutable');
    },
  });
  persistentMeasureOverlays.set(proxy, { root, valid: true });
  return proxy;
}

function deletePersistentMeasureValue(
  node: PersistentMeasureNode | null,
  index: number,
  bit: number,
): PersistentMeasureNode | null {
  if (!node || bit < 0) return null;
  const branch = Math.floor(index / 2 ** bit) % 2;
  return branch === 0
    ? { ...node, zero: deletePersistentMeasureValue(node.zero ?? null, index, bit - 1) ?? undefined }
    : { ...node, one: deletePersistentMeasureValue(node.one ?? null, index, bit - 1) ?? undefined };
}

function trimPersistentMeasureValues(
  node: PersistentMeasureNode | null,
  length: number,
  bit: number,
  start: number,
): PersistentMeasureNode | null {
  if (!node || start >= length) return null;
  if (start + 2 ** (bit + 1) <= length) return node;
  return {
    zero: trimPersistentMeasureValues(node.zero ?? null, length, bit - 1, start) ?? undefined,
    one: trimPersistentMeasureValues(node.one ?? null, length, bit - 1, start + 2 ** bit) ?? undefined,
  };
}

function setPersistentMeasureValue(
  node: PersistentMeasureNode | null,
  index: number,
  value: Measure,
  bit: number,
): PersistentMeasureNode {
  if (bit < 0) return { ...node, hasValue: true, value };
  const branch = Math.floor(index / 2 ** bit) % 2;
  return branch === 0
    ? { ...node, zero: setPersistentMeasureValue(node?.zero ?? null, index, value, bit - 1) }
    : { ...node, one: setPersistentMeasureValue(node?.one ?? null, index, value, bit - 1) };
}

function insertPersistentMeasureSeed(
  root: PersistentMeasureNode | null,
  index: number,
  value: Measure,
): PersistentMeasureNode {
  const result = root ?? {};
  let node = result;
  for (let bit = 31; bit >= 0; bit -= 1) {
    const branch = Math.floor(index / 2 ** bit) % 2 === 0 ? 'zero' : 'one';
    node = node[branch] ??= {};
  }
  node.hasValue = true;
  node.value = value;
  return result;
}

function getPersistentMeasureValue(
  root: PersistentMeasureNode | null,
  index: number,
  bit: number,
): { found: boolean; value?: Measure } {
  let node = root;
  for (let currentBit = bit; currentBit >= 0 && node; currentBit -= 1) {
    const branch = Math.floor(index / 2 ** currentBit) % 2;
    node = branch === 0 ? (node.zero ?? null) : (node.one ?? null);
  }
  return node?.hasValue ? { found: true, value: node.value } : { found: false };
}

function tryBuildProvedHeaderFooterOnlyLayoutReuse(input: {
  previousLayout: Layout;
  previousBlocks: readonly FlowBlock[];
  currentBlocks: readonly FlowBlock[];
  reuse: IncrementalLayoutReuseOptions;
  prepared: PreparedHeaderFooterOnlyLayoutReuse | null;
  onReject: (reason: string) => void;
}): {
  layout: Layout;
  reuse: IncrementalLayoutReuseSummary;
  provedNoteOnlyFinalization?: ProvedNoteOnlyLayoutFinalization;
} | null {
  const reject = (reason: string): null => {
    input.onReject(reason);
    perfLog(`[incrementalLayout] Header/footer-only reuse rejected: ${reason}`);
    return null;
  };
  const proof = input.reuse.provedHeaderFooterOnlyRefresh;
  const prepared = input.prepared;
  if (!proof || !prepared) return reject('proof-or-prepared-input-missing');
  if (
    proof.bodyProjectionRetainedExact !== true ||
    proof.bodyLayoutInputsUnchanged !== true ||
    typeof proof.previousGeometryFingerprint !== 'string' ||
    proof.previousGeometryFingerprint.length === 0
  ) {
    return reject('body-stability-proof-invalid');
  }
  if (proof.previousGeometryFingerprint !== prepared.currentGeometryFingerprint) {
    return reject('furniture-geometry-changed');
  }
  if (
    prepared.bodyMeasuresRetainedExact !== true ||
    input.previousBlocks.length !== input.currentBlocks.length ||
    input.previousBlocks.some((block, index) => input.currentBlocks[index] !== block)
  ) {
    return reject('body-plane-not-retained-exact');
  }
  const previousPages = input.previousLayout.pages;
  if (previousPages.length < 2) return reject('stable-tail-unavailable');

  let provedNoteOnlyFinalization: ProvedNoteOnlyLayoutFinalization | undefined;
  const footnotes = prepared.footnotes;
  if (footnotes && (footnotes.refs.length > 0 || footnotes.blocksById.size > 0)) {
    const seed = prepared.warmSeed;
    const extras = prepared.retainedFootnoteExtras;
    if (
      footnotes.refs.length === 0 ||
      footnotes.blocksById.size === 0 ||
      !seed ||
      prepared.noteMeasurePlaneRetainedExact !== true ||
      !extras ||
      extras.blocks.length === 0 ||
      extras.blocks.length !== extras.measures.length ||
      seed.reserves.length !== previousPages.length ||
      !(seed.noteBlocksByBlockId instanceof Map) ||
      !(seed.noteMeasuresByBlockId instanceof Map) ||
      validateRetainedNoteMeasurePlane(footnotes.blocksById, seed) == null
    ) {
      return reject('retained-footnote-plane-incomplete');
    }
    const currentNoteIds = new Set(footnotes.refs.map((reference) => reference.id));
    if (
      currentNoteIds.size !== footnotes.blocksById.size ||
      [...footnotes.blocksById.keys()].some((noteId) => !currentNoteIds.has(noteId))
    ) {
      return reject('retained-footnote-inventory-mismatch');
    }
    provedNoteOnlyFinalization = {
      extraBlocks: extras.blocks,
      extraMeasures: extras.measures,
      footnoteReserveSeed: seed,
    };
  }

  const replacements = new Map<number, Page>([[0, materializeAdoptedLayoutPage(previousPages[0]!, [], 0)]]);
  const pages = createPageSequenceWithReplacements(previousPages, replacements);
  const tailStartPageIndex = 1;
  return {
    layout: { ...input.previousLayout, pages },
    reuse: {
      mode: 'tail-splice',
      reason: 'm4-header-footer-geometry-stable-body-tail-adopted',
      tailDisposition: 'adopted-source-tail',
      checkpointPageIndex: 0,
      affectedFrontierPageIndex: 0,
      sourceAffectedFrontierPageIndex: 0,
      convergencePageIndex: tailStartPageIndex,
      sourceConvergencePageIndex: tailStartPageIndex,
      pagesPaginated: 0,
      pagesSplicedByReuse: previousPages.length - tailStartPageIndex,
      tailAdoption: {
        startPageIndex: tailStartPageIndex,
        endPageIndexExclusive: previousPages.length,
        sourcePageStartIndex: tailStartPageIndex,
        sourcePageEndIndexExclusive: previousPages.length,
        pageIndexDelta: 0,
        sectionPageNumberTransform: null,
        pageReferenceLocationsStable: true,
        sourceLayoutEpoch: input.previousLayout.layoutEpoch ?? null,
        positionTransforms: [],
        blockIdRewrites: null,
      },
    },
    ...(provedNoteOnlyFinalization ? { provedNoteOnlyFinalization } : {}),
  };
}

function tryBuildProvedNoteOnlyLayoutReuse(input: {
  previousLayout: Layout;
  previousBlocks: readonly FlowBlock[];
  currentBlocks: readonly FlowBlock[];
  dirtyBlockIds: readonly string[];
  reuse: IncrementalLayoutReuseOptions;
  prepared: PreparedNoteOnlyLayoutReuse | null;
  onReject: (reason: string) => void;
}): {
  layout: Layout;
  reuse: IncrementalLayoutReuseSummary;
  provedNoteOnlyFinalization: ProvedNoteOnlyLayoutFinalization;
} | null {
  const reject = (reason: string): null => {
    input.onReject(reason);
    perfLog(`[incrementalLayout] Note-only reuse rejected: ${reason}`);
    return null;
  };
  const proof = input.reuse.provedNoteOnlyRefresh;
  const prepared = input.prepared;
  if (!proof || !prepared) return reject('proof-or-prepared-input-missing');
  const dependencyProof = input.reuse.dependencyProof;
  if (
    !dependencyProof ||
    (dependencyProof.profile !== 'document-start-local-text' &&
      (dependencyProof.profile !== 'page-checkpoint-local-text' ||
        !dependencyProof.admittedDependencyClasses.includes('footnotes')))
  ) {
    return reject('dependency-proof-missing-footnotes');
  }
  if (
    proof.noteIds.length === 0 ||
    new Set(proof.noteIds).size !== proof.noteIds.length ||
    proof.bodyReferenceBlockIds.length === 0 ||
    !haveExactUniqueIdSet(proof.bodyReferenceBlockIds, input.dirtyBlockIds)
  ) {
    return reject('note-or-reference-proof-invalid');
  }
  if (
    input.previousBlocks.length !== input.currentBlocks.length ||
    input.previousBlocks.some((block, index) => input.currentBlocks[index] !== block) ||
    prepared.previousBlocks.length !== input.previousBlocks.length ||
    prepared.previousBlocks.some((block, index) => input.previousBlocks[index] !== block)
  ) {
    return reject('body-block-identities-not-retained');
  }

  const refreshedNoteIds = new Set(proof.noteIds);
  const currentRefs = prepared.footnotes.refs;
  const provedReferenceBlockIds = [
    ...new Set(
      currentRefs
        .filter((reference) => refreshedNoteIds.has(reference.id))
        .map((reference) => reference.blockId)
        .filter((blockId): blockId is string => typeof blockId === 'string' && blockId.length > 0),
    ),
  ];
  if (
    !haveExactUniqueIdSet(provedReferenceBlockIds, proof.bodyReferenceBlockIds) ||
    proof.noteIds.some(
      (noteId) =>
        !currentRefs.some(
          (reference) =>
            reference.id === noteId && typeof reference.blockId === 'string' && reference.blockId.length > 0,
        ),
    )
  ) {
    return reject('current-reference-anchor-mismatch');
  }

  const retainedBlocksById = prepared.warmSeed.noteBlocksByBlockId;
  const retainedMeasuresById = prepared.warmSeed.noteMeasuresByBlockId;
  const retainedBodyHeightById = prepared.warmSeed.noteBodyHeightById;
  const retainedFirstLineHeightById = prepared.warmSeed.noteFirstLineHeightById;
  if (
    !(retainedBlocksById instanceof Map) ||
    !(retainedMeasuresById instanceof Map) ||
    !(retainedBodyHeightById instanceof Map) ||
    !(retainedFirstLineHeightById instanceof Map)
  ) {
    return reject('retained-note-seed-incomplete');
  }

  const referencedNoteIdSet = new Set(currentRefs.map((reference) => reference.id));
  const referencedNoteIds = [...referencedNoteIdSet];
  if (
    referencedNoteIds.length !== prepared.footnotes.blocksById.size ||
    [...prepared.footnotes.blocksById.keys()].some((noteId) => !referencedNoteIdSet.has(noteId)) ||
    proof.noteIds.some((noteId) => !prepared.footnotes.blocksById.has(noteId))
  ) {
    return reject('current-note-inventory-mismatch');
  }
  const currentNoteBlocks: FlowBlock[] = [];
  const currentNoteBlockIds = new Set<string>();
  for (const noteId of referencedNoteIds) {
    const blocks = prepared.footnotes.blocksById.get(noteId);
    if (!blocks || blocks.length === 0) return reject(`current-note-empty:${noteId}`);
    for (const block of blocks) {
      if (!block.id || currentNoteBlockIds.has(block.id)) return reject(`current-note-block-id-invalid:${block.id}`);
      currentNoteBlockIds.add(block.id);
      currentNoteBlocks.push(block);
      const retainedBlock = retainedBlocksById.get(block.id);
      const retainedMeasure = retainedMeasuresById.get(block.id);
      const currentMeasure = prepared.currentNoteMeasures.get(block.id);
      if (!retainedBlock || !retainedMeasure || !currentMeasure) {
        return reject(`retained-note-block-or-measure-missing:${block.id}`);
      }
      if (!refreshedNoteIds.has(noteId) && block !== retainedBlock) {
        return reject(`unrelated-note-block-identity-changed:${noteId}:${block.id}`);
      }
      if (
        refreshedNoteIds.has(noteId) &&
        block !== retainedBlock &&
        !areChangedFootnoteBlockFramesEquivalent(retainedBlock, block, retainedMeasure, currentMeasure)
      ) {
        return reject(`refreshed-note-block-frame-changed:${noteId}:${block.id}`);
      }
    }
  }
  if (
    currentNoteBlocks.length !== retainedBlocksById.size ||
    currentNoteBlocks.length !== retainedMeasuresById.size ||
    currentNoteBlocks.length !== prepared.currentNoteMeasures.size
  ) {
    return reject(
      `note-plane-size-mismatch:blocks=${currentNoteBlocks.length}:retainedBlocks=${retainedBlocksById.size}:retainedMeasures=${retainedMeasuresById.size}:currentMeasures=${prepared.currentNoteMeasures.size}`,
    );
  }

  const currentNoteMeasures = new Map(prepared.currentNoteMeasures);
  const currentRangesByNoteId = new Map<string, FootnoteRange[]>();
  for (const noteId of referencedNoteIds) {
    const currentBlocks = prepared.footnotes.blocksById.get(noteId)!;
    const retainedBlocks: FlowBlock[] = [];
    for (const block of currentBlocks) {
      const retainedBlock = retainedBlocksById.get(block.id);
      if (!retainedBlock) return reject(`retained-note-block-missing:${block.id}`);
      retainedBlocks.push(retainedBlock);
    }
    const currentRanges = buildFootnoteRanges(currentBlocks, currentNoteMeasures);
    currentRangesByNoteId.set(noteId, currentRanges);
    if (
      refreshedNoteIds.has(noteId) &&
      !areFootnoteRangesLayoutEquivalent(buildFootnoteRanges(retainedBlocks, retainedMeasuresById), currentRanges)
    ) {
      return reject(`refreshed-note-layout-geometry-changed:${noteId}`);
    }
  }
  const currentHeights = computeNoteBodyHeights(prepared.footnotes, currentNoteMeasures);
  if (
    referencedNoteIds.some(
      (noteId) =>
        currentHeights.totalMap.get(noteId) !== retainedBodyHeightById.get(noteId) ||
        currentHeights.firstLineMap.get(noteId) !== retainedFirstLineHeightById.get(noteId),
    )
  ) {
    return reject('note-height-map-changed');
  }
  const currentSeparatorSpacingBefore = resolveSeparatorSpacingBefore(
    currentRangesByNoteId,
    currentNoteMeasures,
    prepared.footnotes.separatorSpacingBefore,
    DEFAULT_FOOTNOTE_SEPARATOR_SPACING_BEFORE,
  );
  if (currentSeparatorSpacingBefore !== prepared.warmSeed.separatorSpacingBefore) {
    return reject('separator-spacing-changed');
  }

  const notePageIndexes = prepared.warmSeed.notePageIndexes;
  if (
    !Array.isArray(notePageIndexes) ||
    notePageIndexes.length === 0 ||
    new Set(notePageIndexes).size !== notePageIndexes.length ||
    notePageIndexes.some(
      (pageIndex) => !Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= input.previousLayout.pages.length,
    )
  ) {
    return reject('retained-note-page-index-invalid');
  }
  const refreshedBlockIds = new Set(
    proof.noteIds.flatMap((noteId) => (prepared.footnotes.blocksById.get(noteId) ?? []).map((block) => block.id)),
  );
  const affectedPageIndexes = notePageIndexes.filter((pageIndex) => {
    const page = input.previousLayout.pages[pageIndex];
    if (!page) return false;
    if (page.fragments.some((fragment) => refreshedBlockIds.has(fragment.blockId))) return true;
    const ledger = page.footnoteLedger;
    return (
      ledger != null &&
      (ledger.anchorIds.some((noteId) => refreshedNoteIds.has(noteId)) ||
        ledger.continuationIn.some((entry) => refreshedNoteIds.has(entry.id)) ||
        ledger.continuationOut.some((entry) => refreshedNoteIds.has(entry.id)))
    );
  });
  if (affectedPageIndexes.length === 0) return reject('affected-note-page-not-found');
  const firstAffectedPageIndex = Math.min(...affectedPageIndexes);
  const lastAffectedPageIndex = Math.max(...affectedPageIndexes);
  const tailStartPageIndex = lastAffectedPageIndex + 1;
  if (tailStartPageIndex >= input.previousLayout.pages.length) return reject('stable-tail-unavailable');

  const replacements = new Map<number, Page>();
  for (let pageIndex = firstAffectedPageIndex; pageIndex <= lastAffectedPageIndex; pageIndex += 1) {
    const page = input.previousLayout.pages[pageIndex];
    if (!page) return reject(`affected-page-missing:${pageIndex}`);
    replacements.set(pageIndex, materializeAdoptedLayoutPage(page, [], 0));
  }
  const extraPlane = buildProvedNoteOnlyExtraPlane({
    layout: input.previousLayout,
    notePageIndexes,
    currentNoteBlocks,
    currentNoteMeasures: prepared.currentNoteMeasures,
  });
  if (!extraPlane) return reject('current-note-extra-plane-invalid');

  const pages = createPageSequenceWithReplacements(input.previousLayout.pages, replacements);
  return {
    layout: { ...input.previousLayout, pages },
    reuse: {
      mode: 'tail-splice',
      reason: 'm4-note-only-geometry-stable-tail-adopted',
      tailDisposition: 'adopted-source-tail',
      checkpointPageIndex: firstAffectedPageIndex,
      affectedFrontierPageIndex: lastAffectedPageIndex,
      sourceAffectedFrontierPageIndex: lastAffectedPageIndex,
      convergencePageIndex: tailStartPageIndex,
      sourceConvergencePageIndex: tailStartPageIndex,
      pagesPaginated: 0,
      pagesSplicedByReuse: input.previousLayout.pages.length - tailStartPageIndex,
      tailAdoption: {
        startPageIndex: tailStartPageIndex,
        endPageIndexExclusive: input.previousLayout.pages.length,
        sourcePageStartIndex: tailStartPageIndex,
        sourcePageEndIndexExclusive: input.previousLayout.pages.length,
        pageIndexDelta: 0,
        sectionPageNumberTransform: null,
        pageReferenceLocationsStable: true,
        sourceLayoutEpoch: input.previousLayout.layoutEpoch ?? null,
        positionTransforms: [],
        blockIdRewrites: null,
      },
    },
    provedNoteOnlyFinalization: {
      extraBlocks: extraPlane.blocks,
      extraMeasures: extraPlane.measures,
      footnoteReserveSeed: {
        ...prepared.warmSeed,
        coupled: undefined,
        reserves: prepared.warmSeed.reserves.slice(),
        notePageIndexes: notePageIndexes.slice(),
        noteBlocksByBlockId: new Map(currentNoteBlocks.map((block) => [block.id, block])),
        noteMeasuresByBlockId: new Map(prepared.currentNoteMeasures),
        noteBodyHeightById: new Map(currentHeights.totalMap),
        noteFirstLineHeightById: new Map(currentHeights.firstLineMap),
      },
    },
  };
}

function areFootnoteRangesLayoutEquivalent(
  retained: readonly FootnoteRange[],
  current: readonly FootnoteRange[],
): boolean {
  if (retained.length !== current.length) return false;
  return retained.every((left, index) => {
    const right = current[index];
    if (!right || left.kind !== right.kind || left.blockId !== right.blockId || left.height !== right.height) {
      return false;
    }
    if (left.kind === 'paragraph' && right.kind === 'paragraph') {
      return (
        left.fromLine === right.fromLine &&
        left.toLine === right.toLine &&
        left.totalLines === right.totalLines &&
        left.spacingAfter === right.spacingAfter
      );
    }
    if (left.kind === 'list-item' && right.kind === 'list-item') {
      return (
        left.itemId === right.itemId &&
        left.fromLine === right.fromLine &&
        left.toLine === right.toLine &&
        left.totalLines === right.totalLines &&
        left.spacingAfter === right.spacingAfter
      );
    }
    return left.kind !== 'paragraph' && left.kind !== 'list-item';
  });
}

function areChangedFootnoteBlockFramesEquivalent(
  retainedBlock: FlowBlock,
  currentBlock: FlowBlock,
  retainedMeasure: Measure,
  currentMeasure: Measure,
): boolean {
  if (
    retainedBlock.kind !== 'paragraph' ||
    currentBlock.kind !== 'paragraph' ||
    retainedMeasure.kind !== 'paragraph' ||
    currentMeasure.kind !== 'paragraph'
  ) {
    return false;
  }
  const retainedMarker = retainedMeasure.marker;
  const currentMarker = currentMeasure.marker;
  return (
    retainedMarker?.markerWidth === currentMarker?.markerWidth &&
    retainedMarker?.markerTextWidth === currentMarker?.markerTextWidth &&
    retainedMarker?.gutterWidth === currentMarker?.gutterWidth
  );
}

function buildProvedNoteOnlyExtraPlane(input: {
  layout: Layout;
  notePageIndexes: readonly number[];
  currentNoteBlocks: readonly FlowBlock[];
  currentNoteMeasures: ReadonlyMap<string, Measure>;
}): { blocks: FlowBlock[]; measures: Measure[] } | null {
  const blocks = [...input.currentNoteBlocks];
  const measures: Measure[] = [];
  for (const block of blocks) {
    const measure = input.currentNoteMeasures.get(block.id);
    if (!measure) return null;
    measures.push(measure);
  }
  const seenSeparatorIds = new Set<string>();
  for (const pageIndex of input.notePageIndexes) {
    const page = input.layout.pages[pageIndex];
    if (!page) return null;
    for (const fragment of page.fragments) {
      if (
        fragment.kind !== 'drawing' ||
        (!fragment.blockId.startsWith('footnote-separator-page-') &&
          !fragment.blockId.startsWith('footnote-continuation-separator-page-'))
      ) {
        continue;
      }
      if (seenSeparatorIds.has(fragment.blockId)) continue;
      if (
        fragment.drawingKind !== 'vectorShape' ||
        !Number.isFinite(fragment.width) ||
        fragment.width <= 0 ||
        !Number.isFinite(fragment.height) ||
        fragment.height <= 0
      ) {
        return null;
      }
      seenSeparatorIds.add(fragment.blockId);
      blocks.push({
        kind: 'drawing',
        id: fragment.blockId,
        drawingKind: 'vectorShape',
        geometry: { width: fragment.width, height: fragment.height },
        shapeKind: 'rect',
        fillColor: '#000000',
        strokeColor: null,
        strokeWidth: 0,
      });
      measures.push({
        kind: 'drawing',
        drawingKind: 'vectorShape',
        width: fragment.width,
        height: fragment.height,
        scale: 1,
        naturalWidth: fragment.width,
        naturalHeight: fragment.height,
        geometry: { width: fragment.width, height: fragment.height },
      });
    }
  }
  return { blocks, measures };
}

function resolveDirtyTableLocality(input: {
  previousBlocks: readonly FlowBlock[];
  blocks: readonly FlowBlock[];
  measures: readonly Measure[];
  previousMeasures?: readonly Measure[] | null;
  dirtyBlockIds: readonly string[];
  reuse: IncrementalLayoutReuseOptions;
}): TableLayoutLocality | null {
  if (
    input.dirtyBlockIds.length !== 1 ||
    !input.previousMeasures ||
    input.previousMeasures.length !== input.previousBlocks.length
  ) {
    return null;
  }
  const currentBlockId = input.dirtyBlockIds[0]!;
  const previousBlockId = input.reuse.blockIdRewrites?.currentToPrevious.get(currentBlockId) ?? currentBlockId;
  const currentIndex =
    input.reuse.currentBlockIndexById?.get(currentBlockId) ??
    input.blocks.findIndex((block) => block.id === currentBlockId);
  const previousIndex =
    input.reuse.previousBlockIndexById?.get(previousBlockId) ??
    input.previousBlocks.findIndex((block) => block.id === previousBlockId);
  const currentBlock = input.blocks[currentIndex];
  const previousBlock = input.previousBlocks[previousIndex];
  const currentMeasure = input.measures[currentIndex];
  const previousMeasure = input.previousMeasures[previousIndex];
  if (
    currentBlock?.kind !== 'table' ||
    previousBlock?.kind !== 'table' ||
    currentMeasure?.kind !== 'table' ||
    previousMeasure?.kind !== 'table'
  ) {
    return null;
  }
  return analyzeTableLayoutLocality({ previousBlock, currentBlock, previousMeasure, currentMeasure });
}

function tableAffectedPageRange(
  pages: readonly Page[],
  locality: TableLayoutLocality,
  generation: 'previous' | 'current',
): { firstPage: number; lastPage: number } | null {
  let firstPage = Number.POSITIVE_INFINITY;
  let lastPage = -1;
  pages.forEach((page, pageIndex) => {
    if (
      page.fragments.some(
        (fragment) =>
          fragment.kind === 'table' &&
          fragment.blockId === locality.blockId &&
          tableFragmentTouchesAffectedRows(fragment, locality, generation),
      )
    ) {
      firstPage = Math.min(firstPage, pageIndex);
      lastPage = Math.max(lastPage, pageIndex);
    }
  });
  return Number.isFinite(firstPage) && lastPage >= firstPage ? { firstPage, lastPage } : null;
}

function createSplicedPageStartColumns(input: {
  previous: ReadonlyMap<number, ColumnLayout> | undefined;
  local: ReadonlyMap<number, ColumnLayout> | undefined;
  checkpointPageIndex: number;
  relaidPageCount: number;
  sourceTailStartPageIndex: number;
  pageIndexDelta: number;
  partialCheckpoint: boolean;
}): ReadonlyMap<number, ColumnLayout> | undefined {
  if (!input.previous && !input.local) return undefined;
  const columns = new Map<number, ColumnLayout>();
  for (const [pageIndex, value] of input.previous ?? []) {
    if (pageIndex < input.checkpointPageIndex || (input.partialCheckpoint && pageIndex === input.checkpointPageIndex)) {
      columns.set(pageIndex, value);
    } else if (pageIndex >= input.sourceTailStartPageIndex) {
      columns.set(pageIndex + input.pageIndexDelta, value);
    }
  }
  for (const [pageIndex, value] of input.local ?? []) {
    if (pageIndex < 0 || pageIndex >= input.relaidPageCount || (input.partialCheckpoint && pageIndex === 0)) continue;
    columns.set(pageIndex + input.checkpointPageIndex, value);
  }
  return columns;
}

function createSplicedTableResumeCheckpointMap(input: {
  previous: ReadonlyMap<string, readonly TableLayoutResumeCheckpoint[]> | null;
  local: ReadonlyMap<string, readonly TableLayoutResumeCheckpoint[]> | null;
  checkpointPageIndex: number;
  relaidPageCount: number;
  sourceTailStartPageIndex: number;
  pageIndexDelta: number;
  checkpointPagePrefixFragmentCount: number | null;
  previousToCurrentBlockId: ReadonlyMap<string, string> | null;
  positionTransforms: readonly LayoutPositionTransform[];
}): ReadonlyMap<string, readonly TableLayoutResumeCheckpoint[]> | null {
  if (!input.previous || !input.local) return null;
  const combined = new Map<string, TableLayoutResumeCheckpoint[]>();
  const add = (blockId: string, checkpoint: TableLayoutResumeCheckpoint): void => {
    const current = combined.get(blockId);
    if (current) current.push(checkpoint);
    else combined.set(blockId, [checkpoint]);
  };

  for (const [previousBlockId, checkpoints] of input.previous) {
    const currentBlockId = input.previousToCurrentBlockId?.get(previousBlockId) ?? previousBlockId;
    for (const checkpoint of checkpoints) {
      const inPrefix =
        checkpoint.pageIndex < input.checkpointPageIndex ||
        (checkpoint.pageIndex === input.checkpointPageIndex &&
          input.checkpointPagePrefixFragmentCount != null &&
          checkpoint.prefixFragmentCount <= input.checkpointPagePrefixFragmentCount);
      if (inPrefix) {
        add(
          currentBlockId,
          currentBlockId === checkpoint.blockId ? checkpoint : { ...checkpoint, blockId: currentBlockId },
        );
        continue;
      }
      if (checkpoint.pageIndex < input.sourceTailStartPageIndex) continue;
      add(currentBlockId, {
        ...checkpoint,
        blockId: currentBlockId,
        pageIndex: checkpoint.pageIndex + input.pageIndexDelta,
        footnoteAnchorsThisPage: checkpoint.footnoteAnchorsThisPage.map((anchor) => ({
          ...anchor,
          pmPos: applyPositionTransforms(anchor.pmPos, input.positionTransforms),
        })),
      });
    }
  }
  for (const [blockId, checkpoints] of input.local) {
    for (const checkpoint of checkpoints) {
      if (checkpoint.pageIndex < 0 || checkpoint.pageIndex >= input.relaidPageCount) continue;
      add(blockId, { ...checkpoint, pageIndex: checkpoint.pageIndex + input.checkpointPageIndex });
    }
  }
  for (const [blockId, checkpoints] of combined) {
    checkpoints.sort(
      (left, right) => left.pageIndex - right.pageIndex || left.prefixFragmentCount - right.prefixFragmentCount,
    );
    combined.set(
      blockId,
      checkpoints.filter(
        (checkpoint, index) =>
          index === 0 ||
          checkpoint.pageIndex !== checkpoints[index - 1]!.pageIndex ||
          checkpoint.prefixFragmentCount !== checkpoints[index - 1]!.prefixFragmentCount,
      ),
    );
  }
  return combined;
}

type SameInvocationReserveRelayoutProof = Readonly<{
  previousLayout: Layout;
  blocks: readonly FlowBlock[];
  measures: readonly Measure[];
  previousReserves: readonly number[];
  firstChangedPageIndex: number;
  pageRelativeAnchorsAbsent: true;
}>;

const issuedSameInvocationReserveRelayoutProofs = new WeakSet<object>();

function issueSameInvocationReserveRelayoutProof(
  proof: SameInvocationReserveRelayoutProof,
): SameInvocationReserveRelayoutProof {
  const issued = Object.freeze(proof);
  issuedSameInvocationReserveRelayoutProofs.add(issued);
  return issued;
}

function validateSameInvocationReserveRelayoutProof(input: {
  proof: SameInvocationReserveRelayoutProof;
  previousLayout: Layout;
  previousBlocks: readonly FlowBlock[];
  blocks: readonly FlowBlock[];
  previousMeasures: readonly Measure[] | null | undefined;
  measures: readonly Measure[];
  currentReserves: readonly number[] | undefined;
}): string | null {
  const { proof } = input;
  if (!issuedSameInvocationReserveRelayoutProofs.has(proof)) return 'reserve-proof-not-issued';
  if (
    proof.previousLayout !== input.previousLayout ||
    proof.blocks !== input.previousBlocks ||
    proof.blocks !== input.blocks ||
    proof.measures !== input.previousMeasures ||
    proof.measures !== input.measures ||
    proof.pageRelativeAnchorsAbsent !== true
  ) {
    return 'reserve-proof-input-identity-mismatch';
  }
  const firstChangedPageIndex = proof.firstChangedPageIndex;
  if (
    !Number.isInteger(firstChangedPageIndex) ||
    firstChangedPageIndex <= 0 ||
    firstChangedPageIndex >= input.previousLayout.pages.length ||
    !input.currentReserves
  ) {
    return 'reserve-proof-boundary-invalid';
  }
  for (let pageIndex = 0; pageIndex < firstChangedPageIndex; pageIndex += 1) {
    const previousReserve = proof.previousReserves[pageIndex] ?? 0;
    if (previousReserve !== (input.currentReserves[pageIndex] ?? 0)) {
      return 'reserve-proof-prefix-mismatch';
    }
  }
  if ((proof.previousReserves[firstChangedPageIndex] ?? 0) === (input.currentReserves[firstChangedPageIndex] ?? 0)) {
    return 'reserve-proof-change-missing';
  }
  return null;
}

const PREPARED_COUPLED_CONVERGENCE_RETRY_PAGE_HORIZON = 128;

function readMeasuredCoupledInitialPageHorizon(input: {
  requestedPageHorizon: number;
  sourceAffectedFrontierPageIndex: number;
  previousPageCount: number;
}): number {
  const remainingTailPages = Math.max(0, input.previousPageCount - 1 - input.sourceAffectedFrontierPageIndex);
  const retainedTailQuarter = Math.floor(remainingTailPages / 4);
  return Math.min(
    PREPARED_COUPLED_CONVERGENCE_RETRY_PAGE_HORIZON,
    Math.max(input.requestedPageHorizon, retainedTailQuarter),
  );
}

export const __test_only_readMeasuredCoupledInitialPageHorizon = readMeasuredCoupledInitialPageHorizon;

function shouldAttemptPreparedCoupledConvergenceRetry(input: {
  preparedCoupled: boolean;
  provedPrefixToDocumentEnd: boolean;
  sameInvocationReserveRelayout: boolean;
  paginationPrefix: boolean;
  boundedRenderDiagnosticRetry: boolean;
  retryAttempted: boolean;
  terminalAttempted: boolean;
  reachesSourceTail: boolean;
  currentPageHorizon: number;
  sourceAffectedFrontierPageIndex: number;
  checkpointPageIndex: number;
  previousPageCount: number;
}): boolean {
  const retryPageCap = Math.max(
    6,
    input.sourceAffectedFrontierPageIndex -
      input.checkpointPageIndex +
      PREPARED_COUPLED_CONVERGENCE_RETRY_PAGE_HORIZON +
      2,
  );
  const retainedSuffixPageCount = input.previousPageCount - input.checkpointPageIndex;
  return (
    input.preparedCoupled &&
    input.provedPrefixToDocumentEnd &&
    !input.sameInvocationReserveRelayout &&
    !input.paginationPrefix &&
    !input.boundedRenderDiagnosticRetry &&
    !input.retryAttempted &&
    !input.terminalAttempted &&
    !input.reachesSourceTail &&
    input.currentPageHorizon < PREPARED_COUPLED_CONVERGENCE_RETRY_PAGE_HORIZON &&
    retryPageCap * 4 <= retainedSuffixPageCount
  );
}

export const __test_only_shouldAttemptPreparedCoupledConvergenceRetry = shouldAttemptPreparedCoupledConvergenceRetry;

async function layoutWithOptionalReuse(input: {
  previousBlocks: readonly FlowBlock[];
  blocks: FlowBlock[];
  measures: Measure[];
  previousMeasures?: readonly Measure[] | null;
  options: LayoutOptions;
  dirty: ReturnType<typeof computeDirtyRegions>;
  stableBlockIds: ReadonlySet<string>;
  reuse?: IncrementalLayoutReuseOptions;
  preparedNoteOnly?: PreparedNoteOnlyLayoutReuse;
  preparedHeaderFooterOnly?: PreparedHeaderFooterOnlyLayoutReuse;
  preparedCoupled?: PreparedCoupledFootnoteLayout;
  sameInvocationReserveRelayout?: SameInvocationReserveRelayoutProof;
  relayoutProvedPrefixToDocumentEndOnBoundedConvergenceFailure?: boolean;
  timing: {
    layoutDocumentMs: number;
    layoutDocumentCalls: number;
    coupledPages?: number;
    coupledPasses?: number;
    coupledFallbacks?: number;
    preparationReuses?: number;
    preparationRejection?: string;
  };
  execution?: LayoutExecutionControl;
  progressive?: ProgressiveBridgeSession;
  sourcePreparationOwner?: object;
  provedDirtyMeasureBlockIds?: readonly string[];
}): Promise<{
  layout: Layout;
  reuse: IncrementalLayoutReuseSummary;
  provedNoteOnlyFinalization?: ProvedNoteOnlyLayoutFinalization;
  coupled?: CoupledFootnoteLayoutPass;
}> {
  let noteOnlyRejectionReason: string | null = null;
  let headerFooterOnlyRejectionReason: string | null = null;
  let lastCoupledPass: CoupledFootnoteLayoutPass | undefined;
  let coupledDisabled = false;
  const runLayoutDocument = async (
    blocks: FlowBlock[],
    measures: Measure[],
    options: LayoutOptions,
  ): Promise<Layout> => {
    const startedAt = performance.now();
    const currentMeasureOwner = persistentMeasureOverlays.get(input.measures);
    if (input.sourcePreparationOwner && currentMeasureOwner?.valid) {
      paginationMeasureOwners.set(input.blocks, { measures: input.measures, root: currentMeasureOwner.root });
    }
    input.timing.layoutDocumentCalls += 1;
    lastCoupledPass = undefined;
    try {
      const prepared = coupledDisabled ? undefined : input.preparedCoupled;
      let passOptions = options;
      let coupled: CoupledFootnotePagination | undefined;
      let freshDocumentStart = false;
      const startPageIndex = options.startContext?.pageNumberOffset ?? 0;
      if (prepared) {
        input.timing.coupledPasses = (input.timing.coupledPasses ?? 0) + 1;
        const retained = prepared.retained;
        const sourcePage = input.reuse?.previousLayout?.pages[startPageIndex];
        const sourceCertificate = sourcePage ? readFootnotePageCertificate(sourcePage, retained.owner) : null;
        const coversCurrentDocument =
          startPageIndex === 0 &&
          blocks.length > 0 &&
          blocks.length === input.blocks.length &&
          blocks[0] === input.blocks[0] &&
          blocks[blocks.length - 1] === input.blocks[input.blocks.length - 1];
        freshDocumentStart = prepared.freshDocumentStart === true && coversCurrentDocument;
        const resumed = options.startContext != null && !freshDocumentStart;
        if (resumed && (!sourceCertificate || sourceCertificate.pageIndex !== startPageIndex)) {
          throw new CoupledFootnotePaginationError(
            'page-sequence',
            startPageIndex,
            'Exact continuation checkpoint is unavailable',
          );
        }
        const firstBlockIndex = input.reuse?.currentBlockIndexById?.get(blocks[0]?.id);
        const prefixAnchors = new Set(
          options.startContext?.initialPageState?.footnoteAnchorsThisPage.map((anchor) => anchor.refId) ?? [],
        );
        coupled = createCoupledFootnotePagination({
          ...retained.prepared,
          ...(resumed
            ? {
                start: {
                  pageIndex: startPageIndex,
                  pendingByColumn: sourceCertificate!.incomingByColumn,
                  isPreviouslyAnchored(id) {
                    if (prefixAnchors.has(id)) return false;
                    const refIndex = retained.refIndexById.get(id);
                    const ref = refIndex == null ? undefined : prepared.footnotes.refs[refIndex];
                    const ownerIndex = ref?.blockId ? input.reuse?.currentBlockIndexById?.get(ref.blockId) : undefined;
                    return ownerIndex != null && firstBlockIndex != null && ownerIndex < firstBlockIndex;
                  },
                },
              }
            : {}),
        });
        const pageFlow = coupled;
        passOptions = {
          ...options,
          footnoteReservedByPageIndex: undefined,
          footnotePageFlow: {
            ...pageFlow.flow,
            completeDocument: options.pageBoundary == null,
            completePage(completion) {
              pageFlow.flow.completePage(completion);
              input.timing.coupledPages = (input.timing.coupledPages ?? 0) + 1;
              issueFootnotePageCertificate(completion.page, retained.owner, {
                pageIndex: completion.pageIndex,
                incomingByColumn: pageFlow.plan.incomingByPage.get(completion.pageIndex)!,
                outgoingByColumn: pageFlow.plan.outgoingByPage.get(completion.pageIndex)!,
              });
            },
          },
        };
      }
      let result: Layout;
      if (input.progressive?.publishBody) {
        const continuation = createLayoutDocumentContinuation(blocks, measures, passOptions, input.execution);
        const prefixCount = passOptions.startContext?.pageNumberOffset ?? 0;
        const firstBlockIndex = blocks[0]
          ? (input.reuse?.currentBlockIndexById?.get(blocks[0].id) ?? input.blocks.indexOf(blocks[0]))
          : 0;
        const advance = async (): Promise<LayoutContinuationBatch> => {
          while (true) {
            const nextExecution = input.progressive!.nextExecution;
            const signal = nextExecution?.signal
              ? AbortSignal.any([nextExecution.signal, input.progressive!.controller.signal])
              : input.progressive!.controller.signal;
            try {
              return await continuation.advance({
                pageCount: input.progressive!.pageCount,
                execution: {
                  ...input.execution,
                  ...(nextExecution?.checkpointIfDue
                    ? {
                        yieldToHost: async (checkpoint) => {
                          const pending = nextExecution.checkpointIfDue?.(checkpoint);
                          if (pending) await pending;
                        },
                      }
                    : nextExecution?.yieldToHost
                      ? { yieldToHost: nextExecution.yieldToHost }
                      : {}),
                  signal,
                },
              });
            } catch (error) {
              if (input.progressive!.controller.signal.aborted || !nextExecution?.signal?.aborted) throw error;
              await input.progressive!.pauseAbortedAdvance(error);
            }
          }
        };
        try {
          let batch = await advance();
          while (batch.status === 'pending') {
            const layout: Layout =
              prefixCount === 0
                ? batch.layout
                : {
                    ...batch.layout,
                    pages: createSplicedPageSequence({
                      previousPages: input.reuse!.previousLayout!.pages,
                      prefixPageCount: prefixCount,
                      relaidPages: batch.layout.pages,
                      relaidPageCount: batch.layout.pages.length,
                      sourceTailStartPageIndex: input.reuse!.previousLayout!.pages.length,
                    }),
                  };
            if (prefixCount > 0) {
              const checkpoints = new Map(input.reuse!.previousLayout!.blockResumeCheckpoints);
              for (const [id, checkpoint] of checkpoints)
                if (checkpoint.pageIndex >= prefixCount) checkpoints.delete(id);
              for (const [id, checkpoint] of batch.layout.blockResumeCheckpoints ?? []) {
                checkpoints.set(id, {
                  ...checkpoint,
                  pageIndex: checkpoint.pageIndex + prefixCount,
                  ...(checkpoint.preflightPageIndex == null
                    ? {}
                    : { preflightPageIndex: checkpoint.preflightPageIndex + prefixCount }),
                });
              }
              layout.blockResumeCheckpoints = checkpoints;
              const tables = createSplicedTableResumeCheckpointMap({
                previous: readTableLayoutResumeCheckpoints(input.reuse!.previousLayout!),
                local: readTableLayoutResumeCheckpoints(batch.layout),
                checkpointPageIndex: prefixCount,
                relaidPageCount: batch.layout.pages.length,
                sourceTailStartPageIndex: input.reuse!.previousLayout!.pages.length,
                pageIndexDelta: 0,
                checkpointPagePrefixFragmentCount: null,
                previousToCurrentBlockId: input.reuse?.blockIdRewrites?.previousToCurrent ?? null,
                positionTransforms: [],
              });
              if (tables) writeTableLayoutResumeCheckpoints(layout, tables);
            }
            if (input.reuse?.previousLayout && (prefixCount > 0 || options.startContext?.initialPageState)) {
              layout.pageStartColumns = createSplicedPageStartColumns({
                previous: input.reuse.previousLayout.pageStartColumns,
                local: batch.layout.pageStartColumns,
                checkpointPageIndex: prefixCount,
                relaidPageCount: batch.layout.pages.length,
                sourceTailStartPageIndex: input.reuse.previousLayout.pages.length,
                pageIndexDelta: 0,
                partialCheckpoint: options.startContext?.initialPageState != null,
              });
            }
            await input.progressive.publishBody({
              layout,
              pageRange: batch.pageRange,
              prefixPageCount: prefixCount,
              resume: { ...batch.resume, nextBlockIndex: firstBlockIndex + batch.resume.nextBlockIndex },
            });
            batch = await advance();
          }
          result = batch.layout;
          if (batch.completeReason) input.progressive.fallbackReason = batch.completeReason;
        } finally {
          continuation.dispose();
        }
      } else {
        result = input.execution
          ? await layoutDocumentCooperatively(blocks, measures, passOptions, input.execution)
          : layoutDocument(blocks, measures, passOptions);
      }
      if (prepared && coupled) {
        if (options.pageBoundary == null) {
          const firstIndex = input.reuse?.currentBlockIndexById?.get(blocks[0]?.id);
          const prefixAnchors = new Set(
            options.startContext?.initialPageState?.footnoteAnchorsThisPage.map((anchor) => anchor.refId) ?? [],
          );
          const expectedIds = function* (): Iterable<string> {
            for (const ref of prepared.footnotes.refs) {
              if (options.startContext == null || freshDocumentStart) {
                yield ref.id;
                continue;
              }
              const ownerIndex = ref.blockId == null ? undefined : input.reuse?.currentBlockIndexById?.get(ref.blockId);
              if (ownerIndex == null || firstIndex == null) {
                throw new CoupledFootnotePaginationError(
                  'reference-conservation',
                  startPageIndex,
                  'Reference source owner is unresolved',
                  ref.id,
                );
              }
              if (ownerIndex >= firstIndex || prefixAnchors.has(ref.id)) yield ref.id;
            }
          };
          validateCoupledFootnoteReferenceConservation(coupled.plan, expectedIds());
        }
        lastCoupledPass = { owner: prepared.retained.owner, plan: coupled.plan, startPageIndex };
      }
      return result;
    } finally {
      input.timing.layoutDocumentMs += performance.now() - startedAt;
    }
  };
  const withSpecializedRejections = (reason: string): string =>
    [
      reason,
      ...(noteOnlyRejectionReason == null ? [] : [`note-only=${noteOnlyRejectionReason}`]),
      ...(headerFooterOnlyRejectionReason == null ? [] : [`header-footer-only=${headerFooterOnlyRejectionReason}`]),
    ].join(';');
  const isBoundedRenderDiagnosticRetry =
    input.reuse != null &&
    (input.reuse as IncrementalLayoutReuseOptions & Record<PropertyKey, unknown>)[
      V2_RENDER_DIAGNOSTIC_BOUNDED_RETRY
    ] === true;
  const full = async (
    reason: string,
  ): Promise<{ layout: Layout; reuse: IncrementalLayoutReuseSummary; coupled?: CoupledFootnoteLayoutPass }> => {
    if (isBoundedRenderDiagnosticRetry) {
      const error = new Error(`bounded render diagnostic layout retry was not admitted: ${reason}`);
      error.name = 'V2RenderDiagnosticBoundedRetryRejectedError';
      throw error;
    }
    let layout: Layout;
    try {
      layout = await runLayoutDocument(input.blocks, input.measures, input.options);
    } catch (error) {
      if (!(error instanceof CoupledFootnotePaginationError) || !input.preparedCoupled) throw error;
      input.timing.coupledFallbacks = (input.timing.coupledFallbacks ?? 0) + 1;
      coupledDisabled = true;
      reason += `;coupled-full-fallback=${error.code}`;
      layout = await runLayoutDocument(input.blocks, input.measures, input.options);
    }
    return {
      layout,
      ...(lastCoupledPass ? { coupled: lastCoupledPass } : {}),
      reuse: {
        mode: 'full',
        reason: withSpecializedRejections(reason),
        tailDisposition: 'none',
        checkpointPageIndex: null,
        affectedFrontierPageIndex: null,
        sourceAffectedFrontierPageIndex: null,
        convergencePageIndex: null,
        sourceConvergencePageIndex: null,
        pagesPaginated: null,
        pagesSplicedByReuse: 0,
        tailAdoption: null,
      },
    };
  };

  const previousLayout = input.reuse?.previousLayout;
  const previousPages = previousLayout?.pages;
  if (!previousLayout || !Array.isArray(previousPages) || previousPages.length === 0) {
    return full('m5-layout-reuse-unavailable-no-previous-layout');
  }
  const paginationPrefix = readRenderDiagnosticPaginationPrefix(previousLayout);
  const reuse = input.reuse;
  const pendingOwner = pendingLayoutOwners.get(previousPages);
  if (pendingOwner && pendingOwner.blocks !== input.previousBlocks) {
    return full('m4-layout-reuse-disabled-pending-layout-source-owner-mismatch');
  }
  const pendingRestart = pendingOwner && pendingOwner.blocks === input.previousBlocks ? pendingOwner : null;
  if (!reuse?.previousBlockPageIndex || !reuse.previousPageStartKeys) {
    return full('m5-layout-reuse-unavailable-retained-page-metadata-missing');
  }
  if (!Number.isFinite(previousLayout.layoutEpoch)) {
    return full('m4-layout-reuse-disabled-source-layout-epoch-missing');
  }
  if (reuse.retainedMetadataSourceLayoutEpoch !== previousLayout.layoutEpoch) {
    return full('m4-layout-reuse-disabled-retained-metadata-epoch-mismatch');
  }
  if (reuse.previousPageStartKeys.length !== previousPages.length) {
    return full('m4-layout-reuse-invalid-retained-page-key-count');
  }
  const sameInvocationReserveProofFailure = input.sameInvocationReserveRelayout
    ? validateSameInvocationReserveRelayoutProof({
        proof: input.sameInvocationReserveRelayout,
        previousLayout,
        previousBlocks: input.previousBlocks,
        blocks: input.blocks,
        previousMeasures: input.previousMeasures,
        measures: input.measures,
        currentReserves: input.options.footnoteReservedByPageIndex,
      })
    : null;
  if (sameInvocationReserveProofFailure) {
    return full(`m4-layout-reuse-disabled-${sameInvocationReserveProofFailure}`);
  }
  const sameInvocationReserveRelayout = input.sameInvocationReserveRelayout != null;
  const provedHeaderFooterOnlyResult = reuse.provedHeaderFooterOnlyRefresh
    ? tryBuildProvedHeaderFooterOnlyLayoutReuse({
        previousLayout,
        previousBlocks: input.previousBlocks,
        currentBlocks: input.blocks,
        reuse,
        prepared: input.preparedHeaderFooterOnly ?? null,
        onReject: (reason) => {
          headerFooterOnlyRejectionReason = reason;
        },
      })
    : null;
  if (provedHeaderFooterOnlyResult) return provedHeaderFooterOnlyResult;
  const warmProofFailure = sameInvocationReserveRelayout
    ? null
    : validateProvedWarmPaginationInputs(reuse, input.blocks, input.dirty);
  if (warmProofFailure) return full(`m4-layout-reuse-disabled-${warmProofFailure}`);
  const dependencyProof = reuse.dependencyProof;
  if (!sameInvocationReserveRelayout && !dependencyProof) {
    return full('m4-layout-reuse-disabled-dependency-proof-missing');
  }
  const unsupportedDependency = dependencyProof ? validateIncrementalPaginationProof(dependencyProof) : null;
  if (unsupportedDependency) {
    return full(`m4-layout-reuse-disabled-${unsupportedDependency}`);
  }
  const previousPaginationMeasureOwner = paginationMeasureOwners.get(input.previousBlocks);
  const previousMeasureState = input.previousMeasures ? persistentMeasureOverlays.get(input.previousMeasures) : null;
  const preparedSource =
    input.sourcePreparationOwner &&
    input.provedDirtyMeasureBlockIds &&
    input.previousMeasures &&
    previousPaginationMeasureOwner?.measures === input.previousMeasures &&
    previousMeasureState?.valid &&
    previousPaginationMeasureOwner.root === previousMeasureState.root
      ? prepareCanonicalPaginationSource({
          reader: input.sourcePreparationOwner,
          previousBlocks: input.previousBlocks as FlowBlock[],
          blocks: input.blocks,
          previousMeasures: input.previousMeasures as Measure[],
          measures: input.measures,
          dirtyBlockIds: input.provedDirtyMeasureBlockIds,
          currentIndexById: reuse.currentBlockIndexById!,
          previousToCurrentBlockId: reuse.blockIdRewrites?.previousToCurrent,
          onReject: (reason) => {
            input.timing.preparationRejection = reason;
          },
        })
      : false;
  if (!preparedSource && input.timing.preparationRejection == null) {
    input.timing.preparationRejection = !input.sourcePreparationOwner
      ? 'source-owner-missing'
      : !input.provedDirtyMeasureBlockIds
        ? 'dirty-measure-proof-missing'
        : !previousPaginationMeasureOwner
          ? 'previous-measure-owner-missing'
          : previousPaginationMeasureOwner.measures !== input.previousMeasures
            ? 'previous-measure-plane-mismatch'
            : !previousMeasureState?.valid
              ? 'previous-measure-state-invalid'
              : previousPaginationMeasureOwner.root !== previousMeasureState.root
                ? 'previous-measure-root-changed'
                : 'preparation-declined';
  }
  if (preparedSource) input.timing.preparationReuses = (input.timing.preparationReuses ?? 0) + 1;
  const scopedBalanceableBoundaryBlockId =
    dependencyProof != null &&
    dependencyProof.profile !== 'single-section-local-text' &&
    dependencyProof.multiColumnSectionsProvedNonBalanceable !== true
      ? (dependencyProof.balanceableSectionsBoundaryBlockId ?? null)
      : null;
  let scopedBalanceableBoundaryPages: { firstPage: number; lastPage: number } | null = null;
  let scopedBalanceableBoundaryCurrentBlockIndex: number | null = null;
  let scopedBalanceableStartPage: number | null = null;
  let scopedBalanceableStartCurrentBlockIndex: number | null = null;
  const balanceableSectionsRetainedPrefix =
    dependencyProof?.profile === 'page-checkpoint-local-text' &&
    dependencyProof.balanceableSectionsRetainedPrefix === true &&
    reuse.requireDocumentStartCheckpoint !== true;
  if (scopedBalanceableBoundaryBlockId != null) {
    const boundaryPages = reuse.previousBlockPageIndex?.get(scopedBalanceableBoundaryBlockId) ?? null;
    if (
      (reuse.requireDocumentStartCheckpoint !== true && !balanceableSectionsRetainedPrefix) ||
      !boundaryPages ||
      !Number.isInteger(boundaryPages.firstPage) ||
      !Number.isInteger(boundaryPages.lastPage) ||
      boundaryPages.firstPage < 0 ||
      boundaryPages.lastPage < boundaryPages.firstPage ||
      boundaryPages.lastPage >= previousPages.length
    ) {
      return full('m5-layout-reuse-disabled-balanceable-boundary-unresolved');
    }
    const currentBoundaryBlockId =
      reuse.blockIdRewrites?.previousToCurrent.get(scopedBalanceableBoundaryBlockId) ??
      scopedBalanceableBoundaryBlockId;
    const currentBoundaryBlockIndex = reuse.currentBlockIndexById?.get(currentBoundaryBlockId);
    if (
      !Number.isInteger(currentBoundaryBlockIndex) ||
      input.blocks[currentBoundaryBlockIndex!]?.id !== currentBoundaryBlockId
    ) {
      return full('m5-layout-reuse-disabled-balanceable-boundary-current-block-unresolved');
    }
    if (
      balanceableSectionsRetainedPrefix &&
      (!input.stableBlockIds.has(currentBoundaryBlockId) ||
        (reuse.blockIdRewrites?.currentToPrevious.get(currentBoundaryBlockId) ?? currentBoundaryBlockId) !==
          scopedBalanceableBoundaryBlockId)
    ) {
      return full('m5-layout-reuse-disabled-balanceable-prefix-boundary-not-stable');
    }
    scopedBalanceableBoundaryPages = boundaryPages;
    scopedBalanceableBoundaryCurrentBlockIndex = currentBoundaryBlockIndex!;
    const startId =
      dependencyProof?.profile !== 'single-section-local-text'
        ? dependencyProof?.balanceableSectionsStartBlockId
        : undefined;
    const startPages = startId ? reuse.previousBlockPageIndex?.get(startId) : null;
    const startIndex = startId ? reuse.currentBlockIndexById?.get(startId) : undefined;
    if (
      startId &&
      startPages &&
      Number.isInteger(startPages.firstPage) &&
      startPages.firstPage > 0 &&
      startPages.lastPage >= startPages.firstPage &&
      startPages.lastPage < previousPages.length &&
      Number.isInteger(startIndex) &&
      input.blocks[startIndex!]?.id === startId &&
      input.stableBlockIds.has(startId) &&
      !reuse.blockIdRewrites?.previousToCurrent.has(startId) &&
      input.dirty.insertedBlockIds.length === 0 &&
      input.dirty.deletedBlockIds.length === 0
    ) {
      scopedBalanceableStartPage = startPages.firstPage;
      scopedBalanceableStartCurrentBlockIndex = startIndex!;
    }
  }
  const scopedVAlignBoundaryBlockId =
    dependencyProof != null && dependencyProof.profile !== 'single-section-local-text'
      ? (dependencyProof.vAlignSectionsBoundaryBlockId ?? null)
      : null;
  let scopedVAlignBoundaryPages: { firstPage: number; lastPage: number } | null = null;
  let scopedVAlignReplayThroughBoundary = false;
  let scopedVAlignReplayThroughPageIndex: number | null = null;
  if (scopedVAlignBoundaryBlockId != null) {
    const replayThroughBoundary =
      dependencyProof?.profile !== 'single-section-local-text' &&
      dependencyProof?.vAlignSectionsReplayThroughBoundary === true;
    if (replayThroughBoundary && reuse.requireDocumentStartCheckpoint !== true) {
      return full('m5-layout-reuse-disabled-valign-scope-requires-document-start');
    }
    const boundaryPages = reuse.previousBlockPageIndex?.get(scopedVAlignBoundaryBlockId) ?? null;
    if (
      !boundaryPages ||
      !Number.isInteger(boundaryPages.firstPage) ||
      !Number.isInteger(boundaryPages.lastPage) ||
      boundaryPages.firstPage < 0 ||
      boundaryPages.lastPage < boundaryPages.firstPage ||
      boundaryPages.lastPage >= previousPages.length
    ) {
      return full('m5-layout-reuse-disabled-valign-boundary-unresolved');
    }
    const dirtyPreviousBlockIds = retainedDirtyBlockIds(input.dirty, reuse.blockIdRewrites?.currentToPrevious);
    if (dirtyPreviousBlockIds.length === 0) {
      return full('m5-layout-reuse-disabled-valign-boundary-no-dirty-evidence');
    }
    for (const blockId of dirtyPreviousBlockIds) {
      const pages = reuse.previousBlockPageIndex?.get(blockId) ?? null;
      if (!pages) {
        return full('m5-layout-reuse-disabled-valign-dirty-page-unresolved');
      }
      const dirtyCrossesVAlignBoundary = replayThroughBoundary
        ? pages.lastPage > boundaryPages.lastPage
        : pages.firstPage <= boundaryPages.lastPage;
      if (dirtyCrossesVAlignBoundary) {
        return full('m5-layout-reuse-disabled-valign-boundary-page-shared');
      }
    }
    scopedVAlignBoundaryPages = boundaryPages;
    scopedVAlignReplayThroughBoundary = replayThroughBoundary;
    if (replayThroughBoundary) {
      scopedVAlignReplayThroughPageIndex = boundaryPages.lastPage;
    }
  }
  const scopedPageRelativeAnchorBoundary =
    dependencyProof != null && dependencyProof.profile !== 'single-section-local-text'
      ? (dependencyProof.pageRelativeAnchorsScopedBoundary ?? null)
      : null;
  if (scopedPageRelativeAnchorBoundary != null) {
    if (reuse.requireDocumentStartCheckpoint !== true) {
      return full('m5-layout-reuse-disabled-page-relative-anchor-scope-requires-document-start');
    }
    const boundaryPages = reuse.previousBlockPageIndex?.get(scopedPageRelativeAnchorBoundary.blockId) ?? null;
    if (!boundaryPages) {
      return full('m5-layout-reuse-disabled-page-relative-anchor-boundary-unresolved');
    }
    const dirtyPreviousBlockIds = retainedDirtyBlockIds(input.dirty, reuse.blockIdRewrites?.currentToPrevious);
    if (dirtyPreviousBlockIds.length === 0) {
      return full('m5-layout-reuse-disabled-page-relative-anchor-no-dirty-evidence');
    }
    for (const blockId of dirtyPreviousBlockIds) {
      const pages = reuse.previousBlockPageIndex?.get(blockId) ?? null;
      const separated =
        pages != null &&
        (scopedPageRelativeAnchorBoundary.side === 'anchors-before-dirty'
          ? pages.firstPage > boundaryPages.lastPage
          : pages.lastPage < boundaryPages.firstPage);
      if (!separated) {
        return full('m5-layout-reuse-disabled-page-relative-anchor-page-shared');
      }
    }
    for (const blockId of [...input.dirty.changedBlockIds, ...input.dirty.insertedBlockIds]) {
      const blockIndex = reuse.currentBlockIndexById?.get(blockId);
      const block = Number.isInteger(blockIndex) ? input.blocks[blockIndex!] : null;
      const dirtyAnchorBlock = block && 'anchor' in block ? block : null;
      if (dirtyAnchorBlock?.anchor?.isAnchored === true && isPageRelativeAnchor(dirtyAnchorBlock)) {
        return full('m5-layout-reuse-disabled-page-relative-anchor-dirty-anchor');
      }
    }
  }
  const admittedCheckpointDependencies =
    dependencyProof?.profile === 'page-checkpoint-local-text' ? dependencyProof.admittedDependencyClasses : null;
  const footnoteDependencyInput = isFootnotesLayoutInput(input.options.footnotes) ? input.options.footnotes : null;
  if (
    admittedCheckpointDependencies &&
    footnoteDependencyInput &&
    footnoteDependencyInput.refs.length > 0 &&
    footnoteDependencyInput.blocksById.size > 0 &&
    !admittedCheckpointDependencies.includes('footnotes')
  ) {
    return full('m4-layout-reuse-disabled-footnote-dependency-class-missing');
  }
  const footnoteFinalizerFragmentsAreExternal =
    sameInvocationReserveRelayout ||
    (footnoteDependencyInput != null &&
      (dependencyProof?.profile === 'document-start-local-text' ||
        (dependencyProof?.profile === 'page-checkpoint-local-text' &&
          dependencyProof.admittedDependencyClasses.includes('footnotes'))));
  if (dependencyProof?.profile === 'document-start-local-text' && reuse.requireDocumentStartCheckpoint !== true) {
    return full('m4-layout-reuse-disabled-document-start-checkpoint-required');
  }
  const previousPageStartKeys = reuse.previousPageStartKeys;
  const previousPageStartKeyIndex = reuse.previousPageStartKeyIndex ?? buildPageStartKeyIndex(previousPageStartKeys);
  const hasBlockCountChange = input.dirty.insertedBlockIds.length > 0 || input.dirty.deletedBlockIds.length > 0;
  if (hasBlockCountChange) {
    const oneSplit = input.dirty.insertedBlockIds.length === 1 && input.dirty.deletedBlockIds.length === 0;
    const oneMerge = input.dirty.insertedBlockIds.length === 0 && input.dirty.deletedBlockIds.length === 1;
    const rangeCollapse = isContiguousParagraphCollapse(
      input.previousBlocks,
      input.blocks,
      input.dirty,
      reuse,
      reuse.blockIdRewrites?.currentToPrevious ?? null,
    );
    const rangeRestore = isContiguousParagraphRestore(
      input.previousBlocks,
      input.blocks,
      input.dirty,
      reuse,
      reuse.blockIdRewrites?.currentToPrevious ?? null,
    );
    const oneReplacement = input.dirty.insertedBlockIds.length === 1 && input.dirty.deletedBlockIds.length >= 1;
    if (
      reuse.allowBlockIdChurn !== true ||
      (!oneSplit && !oneMerge && !oneReplacement && !rangeCollapse && !rangeRestore) ||
      !reuse.previousBlockIndexById ||
      !reuse.blockIdRewrites
    ) {
      return full('m5-layout-reuse-disabled-block-insert-delete');
    }
  }
  if (input.dirty.firstDirtyIndex >= input.blocks.length) {
    return full('m5-layout-reuse-disabled-no-dirty-block');
  }

  const currentDirtyBlockIds = [...new Set([...input.dirty.changedBlockIds, ...input.dirty.insertedBlockIds])];
  if (reuse.dirtyBlockIds && !haveExactUniqueIdSet(reuse.dirtyBlockIds, currentDirtyBlockIds)) {
    return full('m4-layout-reuse-disabled-dirty-block-set-mismatch');
  }
  const dirtyBlockIds = [...(reuse.dirtyBlockIds ?? currentDirtyBlockIds)];
  if (dirtyBlockIds.length === 0) {
    return full('m4-layout-reuse-disabled-dirty-set-empty');
  }
  let tableLocality: TableLayoutLocality | null = null;
  const pageRelativeAnchorProofFailure = sameInvocationReserveRelayout
    ? null
    : validateNonFlowingPageRelativeAnchorDependency({
        proof: dependencyProof,
        previousLayout,
        blocks: input.blocks,
        currentBlockIndexById: reuse.currentBlockIndexById,
        previousBlockPageIndex: reuse.previousBlockPageIndex,
        blockIdRewrites: reuse.blockIdRewrites,
        dirtyBlockIds,
      });
  if (pageRelativeAnchorProofFailure) {
    return full(`m4-layout-reuse-disabled-${pageRelativeAnchorProofFailure}`);
  }
  if (
    admittedCheckpointDependencies &&
    !admittedCheckpointDependencies.includes('tables') &&
    dirtyBlockIds.some((blockId) => {
      const blockIndex = reuse.currentBlockIndexById?.get(blockId);
      return Number.isInteger(blockIndex) && input.blocks[blockIndex!]?.kind === 'table';
    })
  ) {
    return full('m4-layout-reuse-disabled-table-dependency-class-missing');
  }
  tableLocality = sameInvocationReserveRelayout
    ? null
    : resolveDirtyTableLocality({
        previousBlocks: input.previousBlocks,
        blocks: input.blocks,
        measures: input.measures,
        previousMeasures: input.previousMeasures,
        dirtyBlockIds,
        reuse,
      });
  const provedNoteOnlyResult = reuse.provedNoteOnlyRefresh
    ? tryBuildProvedNoteOnlyLayoutReuse({
        previousLayout,
        previousBlocks: input.previousBlocks,
        currentBlocks: input.blocks,
        dirtyBlockIds,
        reuse,
        prepared: input.preparedNoteOnly ?? null,
        onReject: (reason) => {
          noteOnlyRejectionReason = reason;
        },
      })
    : null;
  if (provedNoteOnlyResult) return provedNoteOnlyResult;
  let earliestDirtyPage = Number.POSITIVE_INFINITY;
  let sourceAffectedFrontierPageIndex = -1;
  if (pendingRestart) {
    const restartPage = Math.min(
      previousPages.length - 1,
      pendingRestart.resume.nextPageIndex,
      input.progressive?.restartBeforePageIndex ?? Number.POSITIVE_INFINITY,
    );
    earliestDirtyPage = restartPage;
    sourceAffectedFrontierPageIndex = previousPages.length - 1;
  } else if (input.progressive?.restartBeforePageIndex != null) {
    earliestDirtyPage = Math.max(0, Math.min(previousPages.length - 1, input.progressive.restartBeforePageIndex));
    sourceAffectedFrontierPageIndex = earliestDirtyPage;
  }
  if (input.progressive?.restartBeforeBlockIndex != null) {
    const block = input.blocks[input.progressive.restartBeforeBlockIndex];
    const previousId = block && (reuse.blockIdRewrites?.currentToPrevious.get(block.id) ?? block.id);
    const blockPage = previousId ? reuse.previousBlockPageIndex?.get(previousId)?.firstPage : undefined;
    if (blockPage != null) {
      earliestDirtyPage = Math.min(earliestDirtyPage, blockPage);
      sourceAffectedFrontierPageIndex = Math.max(sourceAffectedFrontierPageIndex, blockPage);
    }
  }
  const dirtyPageRanges: Array<{ blockId: string; firstPage: number; lastPage: number }> = [];
  const fragmentlessBreakCompanionRange = (deletedBlockId: string): { firstPage: number; lastPage: number } | null => {
    const deletedIndex = reuse.previousBlockIndexById?.get(deletedBlockId);
    if (!Number.isInteger(deletedIndex) || input.previousBlocks[deletedIndex!]?.id !== deletedBlockId) return null;
    const deletedBlock = input.previousBlocks[deletedIndex!];
    const deletedAttrs = (deletedBlock as { attrs?: { lineBreakType?: unknown; source?: unknown } } | undefined)?.attrs;
    const lineBreakType = deletedAttrs?.lineBreakType;
    const isPageBreakBefore = deletedBlock?.kind === 'pageBreak' && deletedAttrs?.source === 'pageBreakBefore';
    const isManualBreak =
      (deletedBlock?.kind === 'pageBreak' && lineBreakType === 'page') ||
      (deletedBlock?.kind === 'columnBreak' && lineBreakType === 'column');
    if (!isPageBreakBefore && !isManualBreak) return null;
    const replacementId = reuse.blockIdRewrites?.previousToCurrent.get(deletedBlockId);
    if (!replacementId) return null;
    const representativeId = reuse.blockIdRewrites?.currentToPrevious.get(replacementId);
    if (!representativeId || !input.dirty.deletedBlockIds.includes(representativeId)) return null;
    const companionRanges: Array<{ firstPage: number; lastPage: number }> = [];
    for (const siblingId of input.dirty.deletedBlockIds) {
      if (reuse.blockIdRewrites?.previousToCurrent.get(siblingId) !== replacementId) return null;
      const sibling = input.previousBlocks[reuse.previousBlockIndexById?.get(siblingId) ?? -1];
      const siblingAttrs = (sibling as { attrs?: { lineBreakType?: unknown; source?: unknown } } | undefined)?.attrs;
      const siblingLineBreakType = siblingAttrs?.lineBreakType;
      const siblingIsFragmentlessBreak =
        (sibling?.kind === 'pageBreak' &&
          (siblingAttrs?.source === 'pageBreakBefore' || siblingLineBreakType === 'page')) ||
        (sibling?.kind === 'columnBreak' && siblingLineBreakType === 'column');
      const range = reuse.previousBlockPageIndex?.get(siblingId);
      const rangeIsExact =
        range != null &&
        Number.isInteger(range.firstPage) &&
        Number.isInteger(range.lastPage) &&
        range.firstPage >= 0 &&
        range.lastPage >= range.firstPage &&
        range.lastPage < previousPages.length &&
        pageContainsBlock(previousPages[range.firstPage], siblingId) &&
        pageContainsBlock(previousPages[range.lastPage], siblingId);
      if (rangeIsExact) companionRanges.push(range);
      else if (!siblingIsFragmentlessBreak) return null;
    }
    if (
      companionRanges.length === 0 ||
      !companionRanges.some((range) => {
        const representativeRange = reuse.previousBlockPageIndex?.get(representativeId);
        return representativeRange === range;
      })
    )
      return null;
    const firstCompanionPage = Math.min(...companionRanges.map((range) => range.firstPage));
    return {
      firstPage: isPageBreakBefore ? Math.max(0, firstCompanionPage - 1) : firstCompanionPage,
      lastPage: Math.max(...companionRanges.map((range) => range.lastPage)),
    };
  };
  for (const blockId of dirtyBlockIds) {
    const previousBlockId = reuse.blockIdRewrites?.currentToPrevious.get(blockId) ?? blockId;
    const pageRange = reuse.previousBlockPageIndex.get(previousBlockId);
    if (!pageRange) {
      if (pendingRestart && (reuse.currentBlockIndexById?.get(blockId) ?? -1) >= pendingRestart.resume.nextBlockIndex)
        continue;
      if (input.dirty.insertedBlockIds.includes(blockId)) continue;
      return full('m4-layout-reuse-unavailable-dirty-page-range-not-found');
    }
    const pageRangeMatchesPaginationPrefix =
      paginationPrefix?.blockId === previousBlockId &&
      pageRange?.firstPage === paginationPrefix.pageIndex &&
      pageRange.lastPage === paginationPrefix.pageIndex;
    if (
      !Number.isInteger(pageRange.firstPage) ||
      !Number.isInteger(pageRange.lastPage) ||
      pageRange.firstPage < 0 ||
      pageRange.lastPage < pageRange.firstPage ||
      pageRange.lastPage >= previousPages.length ||
      (!pageRangeMatchesPaginationPrefix &&
        (!pageContainsBlock(previousPages[pageRange.firstPage], previousBlockId) ||
          !pageContainsBlock(previousPages[pageRange.lastPage], previousBlockId)))
    ) {
      return full('m4-layout-reuse-disabled-stale-dirty-page-range');
    }
    const currentBlockIndex = reuse.currentBlockIndexById?.get(blockId);
    if (
      reuse.currentBlockIndexById &&
      (!Number.isInteger(currentBlockIndex) || input.blocks[currentBlockIndex!]?.id !== blockId)
    ) {
      return full(
        `m4-layout-reuse-disabled-current-block-index-stale:dirty=${blockId}@${String(currentBlockIndex)} saw=${String(input.blocks[currentBlockIndex ?? -1]?.id)} blocks=${input.blocks.length} indexed=${reuse.currentBlockIndexById.size}`,
      );
    }
    const tablePageRange =
      tableLocality?.blockId === blockId ? tableAffectedPageRange(previousPages, tableLocality, 'previous') : null;
    const affectedPageRange = tablePageRange ?? pageRange;
    dirtyPageRanges.push({
      blockId,
      firstPage: affectedPageRange.firstPage,
      lastPage: affectedPageRange.lastPage,
    });
    earliestDirtyPage = Math.min(earliestDirtyPage, affectedPageRange.firstPage);
    sourceAffectedFrontierPageIndex = Math.max(sourceAffectedFrontierPageIndex, affectedPageRange.lastPage);
  }
  for (const deletedBlockId of input.dirty.deletedBlockIds) {
    const retainedPageRange = reuse.previousBlockPageIndex.get(deletedBlockId);
    if (
      pendingRestart &&
      !retainedPageRange &&
      (reuse.previousBlockIndexById?.get(deletedBlockId) ?? -1) >= pendingRestart.resume.nextBlockIndex
    )
      continue;
    const retainedRangeMatchesPaginationPrefix =
      paginationPrefix?.blockId === deletedBlockId &&
      retainedPageRange?.firstPage === paginationPrefix.pageIndex &&
      retainedPageRange.lastPage === paginationPrefix.pageIndex;
    const retainedPageRangeIsExact =
      retainedPageRange != null &&
      Number.isInteger(retainedPageRange.firstPage) &&
      Number.isInteger(retainedPageRange.lastPage) &&
      retainedPageRange.firstPage >= 0 &&
      retainedPageRange.lastPage >= retainedPageRange.firstPage &&
      retainedPageRange.lastPage < previousPages.length &&
      (retainedRangeMatchesPaginationPrefix ||
        (pageContainsBlock(previousPages[retainedPageRange.firstPage], deletedBlockId) &&
          pageContainsBlock(previousPages[retainedPageRange.lastPage], deletedBlockId)));
    const pageRange = retainedPageRangeIsExact ? retainedPageRange : fragmentlessBreakCompanionRange(deletedBlockId);
    if (!pageRange) {
      return full('m4-layout-reuse-unavailable-deleted-page-range-not-found');
    }
    dirtyPageRanges.push({ blockId: deletedBlockId, firstPage: pageRange.firstPage, lastPage: pageRange.lastPage });
    earliestDirtyPage = Math.min(earliestDirtyPage, pageRange.firstPage);
    sourceAffectedFrontierPageIndex = Math.max(sourceAffectedFrontierPageIndex, pageRange.lastPage);
  }
  if (!Number.isFinite(earliestDirtyPage) || sourceAffectedFrontierPageIndex < 0) {
    return full('m4-layout-reuse-unavailable-dirty-page-range-not-found');
  }
  if (scopedVAlignReplayThroughPageIndex != null) {
    sourceAffectedFrontierPageIndex = Math.max(sourceAffectedFrontierPageIndex, scopedVAlignReplayThroughPageIndex);
  }
  let affectedFrontierPageIndex = earliestDirtyPage;
  const dirtyPage = reuse.requireDocumentStartCheckpoint === true ? 0 : earliestDirtyPage;
  if (dirtyPage == null || dirtyPage < 0 || dirtyPage >= previousPages.length) {
    return full('m5-layout-reuse-unavailable-dirty-page-not-found');
  }

  const partialPageCheckpointResult =
    !sameInvocationReserveRelayout &&
    reuse.requireDocumentStartCheckpoint !== true &&
    dirtyBlockIds.length === 1 &&
    input.dirty.insertedBlockIds.length === 0
      ? tableLocality
        ? findSafeTablePartialPageCheckpoint({
            layout: previousLayout,
            pages: previousPages,
            locality: tableLocality,
            currentBlockIndexById: reuse.currentBlockIndexById!,
            blocks: input.blocks,
            expectedPageIndex: earliestDirtyPage,
            stableBlockIds: input.stableBlockIds,
            previousToCurrentBlockId: reuse.blockIdRewrites?.previousToCurrent ?? null,
          })
        : findSafePartialPageCheckpoint({
            layout: previousLayout,
            pages: previousPages,
            previousBlockId: reuse.blockIdRewrites?.currentToPrevious.get(dirtyBlockIds[0]!) ?? dirtyBlockIds[0]!,
            currentBlockId: dirtyBlockIds[0]!,
            currentBlockIndexById: reuse.currentBlockIndexById!,
            blocks: input.blocks,
            expectedPageIndex: earliestDirtyPage,
            stableBlockIds: input.stableBlockIds,
            previousToCurrentBlockId: reuse.blockIdRewrites?.previousToCurrent ?? null,
          })
      : { ok: false as const, reason: 'profile-or-dirty-shape-ineligible' };
  let partialPageCheckpoint = partialPageCheckpointResult.ok ? partialPageCheckpointResult : null;
  if (partialPageCheckpoint) {
    const currentId =
      reuse.blockIdRewrites?.previousToCurrent.get(partialPageCheckpoint.previousBlockId) ??
      partialPageCheckpoint.previousBlockId;
    const index = reuse.currentBlockIndexById?.get(currentId);
    if (index != null) {
      const decisionIndex = findKeepNextChainStart(input.blocks, index);
      if (decisionIndex < index) {
        const decisionCurrentId = input.blocks[decisionIndex]!.id;
        const decisionPreviousId = reuse.blockIdRewrites?.currentToPrevious.get(decisionCurrentId) ?? decisionCurrentId;
        const decisionRange = reuse.previousBlockPageIndex?.get(decisionPreviousId);
        const decisionCheckpoint = previousLayout.blockResumeCheckpoints?.get(decisionPreviousId);
        const decisionPartial =
          decisionRange &&
          decisionCheckpoint?.pageIndex === decisionRange.firstPage &&
          (decisionCheckpoint.preflightPageIndex ?? decisionCheckpoint.pageIndex) === decisionCheckpoint.pageIndex
            ? findSafePartialPageCheckpoint({
                layout: previousLayout,
                pages: previousPages,
                previousBlockId: decisionPreviousId,
                currentBlockId: decisionCurrentId,
                currentBlockIndexById: reuse.currentBlockIndexById!,
                blocks: input.blocks,
                expectedPageIndex: decisionRange.firstPage,
                stableBlockIds: input.stableBlockIds,
                previousToCurrentBlockId: reuse.blockIdRewrites?.previousToCurrent ?? null,
              })
            : { ok: false as const, reason: 'keep-decision-checkpoint-moved-or-missing' };
        partialPageCheckpoint = decisionPartial.ok ? decisionPartial : null;
      }
    }
  }
  const partialPageCheckpointRejection = partialPageCheckpointResult.ok ? null : partialPageCheckpointResult.reason;
  let checkpointPageIndex =
    partialPageCheckpoint?.checkpoint.pageIndex ?? (reuse.requireDocumentStartCheckpoint === true ? 0 : dirtyPage);
  for (const id of [...dirtyBlockIds, ...input.dirty.deletedBlockIds]) {
    const dirtyIndex = reuse.currentBlockIndexById?.get(id);
    const currentIndex = dirtyIndex == null ? undefined : findKeepNextChainStart(input.blocks, dirtyIndex);
    const decisionId = currentIndex == null ? id : input.blocks[currentIndex].id;
    const previousId = reuse.blockIdRewrites?.currentToPrevious.get(decisionId) ?? decisionId;
    const checkpoint = previousLayout.blockResumeCheckpoints?.get(previousId);
    const decisionBlock = currentIndex == null ? null : input.blocks[currentIndex];
    const keptDecision =
      currentIndex != null &&
      dirtyIndex != null &&
      (currentIndex < dirtyIndex || (decisionBlock?.kind === 'paragraph' && decisionBlock.attrs?.keepNext === true));
    const movedBeforeParagraph =
      Number.isInteger(checkpoint?.preflightPageIndex) && checkpoint?.preflightPageIndex !== checkpoint?.pageIndex;
    const dirtyBlock = dirtyIndex == null ? null : input.blocks[dirtyIndex];
    const previousDirtyId = reuse.blockIdRewrites?.currentToPrevious.get(id) ?? id;
    const previousDirtyIndex =
      reuse.previousBlockIndexById?.get(previousDirtyId) ??
      input.previousBlocks.findIndex((block) => block.id === previousDirtyId);
    const previousDirtyBlock = input.previousBlocks[previousDirtyIndex];
    const dirtyMeasure = dirtyIndex == null ? null : input.measures[dirtyIndex];
    const previousDirtyMeasure = input.previousMeasures?.[previousDirtyIndex];
    const changedParagraphGeometry =
      dirtyBlock?.kind === 'paragraph' &&
      (previousDirtyBlock?.kind !== 'paragraph' ||
        dirtyMeasure?.kind !== 'paragraph' ||
        previousDirtyMeasure?.kind !== 'paragraph' ||
        dirtyMeasure.totalHeight !== previousDirtyMeasure.totalHeight ||
        dirtyMeasure.lines.length !== previousDirtyMeasure.lines.length ||
        dirtyMeasure.lines.some((line, index) => line.lineHeight !== previousDirtyMeasure.lines[index].lineHeight) ||
        JSON.stringify(dirtyBlock.attrs) !== JSON.stringify(previousDirtyBlock.attrs));
    if (!input.preparedCoupled && !keptDecision && !movedBeforeParagraph && !changedParagraphGeometry) continue;
    const decisionPage = checkpoint?.preflightPageIndex ?? checkpoint?.pageIndex;
    if (Number.isInteger(decisionPage) && decisionPage! >= 0 && decisionPage! < checkpointPageIndex) {
      partialPageCheckpoint = null;
      checkpointPageIndex = decisionPage!;
    }
  }
  if (!partialPageCheckpoint) {
    while (checkpointPageIndex > 0 && !pageStartsAtCleanBlockBoundary(previousPages[checkpointPageIndex])) {
      checkpointPageIndex -= 1;
    }
  }
  while (checkpointPageIndex > 0) {
    const checkpointStartBlockId =
      partialPageCheckpoint?.previousBlockId ?? readFirstPageBlockId(previousPages[checkpointPageIndex]);
    const decisionCheckpoint = checkpointStartBlockId
      ? previousLayout.blockResumeCheckpoints?.get(checkpointStartBlockId)
      : null;
    const decisionOrigin = decisionCheckpoint?.preflightPageIndex;
    if (
      Number.isInteger(decisionOrigin) &&
      decisionOrigin! >= 0 &&
      decisionOrigin !== decisionCheckpoint?.pageIndex &&
      decisionOrigin! < checkpointPageIndex
    ) {
      partialPageCheckpoint = null;
      checkpointPageIndex = decisionOrigin!;
      while (checkpointPageIndex > 0 && !pageStartsAtCleanBlockBoundary(previousPages[checkpointPageIndex])) {
        checkpointPageIndex -= 1;
      }
      continue;
    }
    const checkpointCurrentBlockId = checkpointStartBlockId
      ? (reuse.blockIdRewrites?.previousToCurrent.get(checkpointStartBlockId) ?? checkpointStartBlockId)
      : null;
    const checkpointStartBlockIndex = checkpointCurrentBlockId
      ? reuse.currentBlockIndexById?.get(checkpointCurrentBlockId)
      : null;
    if (!Number.isInteger(checkpointStartBlockIndex)) {
      return full('m4-layout-reuse-disabled-reserve-checkpoint-block-unresolved');
    }
    if (!partialPageCheckpoint && isOutOfFlowDrawing(input.blocks[checkpointStartBlockIndex!])) {
      return full('m4-layout-reuse-disabled-anchored-checkpoint-owner-unresolved');
    }
    if (checkpointStartBlockIndex! <= 0) break;
    const keepChainStartBlockIndex = findKeepNextChainStart(input.blocks, checkpointStartBlockIndex!);
    if (keepChainStartBlockIndex === checkpointStartBlockIndex) break;
    const keepChainCurrentId = input.blocks[keepChainStartBlockIndex]!.id;
    const keepChainPreviousId = reuse.blockIdRewrites?.currentToPrevious.get(keepChainCurrentId) ?? keepChainCurrentId;
    const keepChainStartPage = reuse.previousBlockPageIndex.get(keepChainPreviousId)?.firstPage;
    if (!Number.isInteger(keepChainStartPage) || keepChainStartPage! < 0) {
      return full('m4-layout-reuse-disabled-reserve-keep-chain-page-unresolved');
    }
    if (keepChainStartPage! >= checkpointPageIndex) break;
    partialPageCheckpoint = null;
    checkpointPageIndex = keepChainStartPage!;
    while (checkpointPageIndex > 0 && !pageStartsAtCleanBlockBoundary(previousPages[checkpointPageIndex])) {
      checkpointPageIndex -= 1;
    }
  }
  if (checkpointPageIndex === 0 && sameInvocationReserveRelayout) {
    return full('m4-layout-reuse-disabled-reserve-checkpoint-has-no-stable-prefix');
  }
  if (
    scopedVAlignBoundaryPages != null &&
    !scopedVAlignReplayThroughBoundary &&
    reuse.requireDocumentStartCheckpoint !== true &&
    checkpointPageIndex <= scopedVAlignBoundaryPages.lastPage
  ) {
    return full('m5-layout-reuse-disabled-valign-checkpoint-not-after-boundary');
  }
  const checkpointPage = previousPages[checkpointPageIndex];
  if (!checkpointPage || (!partialPageCheckpoint && !pageStartsAtCleanBlockBoundary(checkpointPage))) {
    return full('m5-layout-reuse-unavailable-clean-checkpoint-not-found');
  }
  if (!partialPageCheckpoint && (checkpointPage.columnRegions?.length ?? 0) > 0) {
    return full('m4-layout-reuse-disabled-clean-checkpoint-column-regions-unproved');
  }
  if (dirtyPageRanges.some((pageRange) => pageRange.firstPage < checkpointPageIndex)) {
    return full('m4-layout-reuse-disabled-dirty-block-in-retained-prefix');
  }
  if (balanceableSectionsRetainedPrefix) {
    if (
      !scopedBalanceableBoundaryPages ||
      scopedBalanceableBoundaryCurrentBlockIndex == null ||
      checkpointPageIndex <= scopedBalanceableBoundaryPages.lastPage ||
      dirtyPageRanges.some((range) => range.firstPage <= scopedBalanceableBoundaryPages!.lastPage)
    ) {
      return full('m5-layout-reuse-disabled-balanceable-prefix-checkpoint-crosses-boundary');
    }
    const boundaryPage = previousPages[scopedBalanceableBoundaryPages.lastPage];
    const columns = checkpointPage.columns;
    const pageSize = checkpointPage.size ?? previousLayout.pageSize;
    const defaultSizeUnchanged =
      checkpointPage.size != null ||
      (previousLayout.pageSize.w === input.options.pageSize?.w &&
        previousLayout.pageSize.h === input.options.pageSize?.h);
    if (
      !Number.isInteger(checkpointPage.sectionIndex) ||
      !Number.isInteger(boundaryPage?.sectionIndex) ||
      checkpointPage.sectionIndex! <= boundaryPage.sectionIndex! ||
      (columns != null && (columns.count !== 1 || (columns.widths?.length ?? 1) !== 1)) ||
      !defaultSizeUnchanged ||
      !Number.isFinite(pageSize?.w) ||
      pageSize!.w <= 0 ||
      !Number.isFinite(pageSize?.h) ||
      pageSize!.h <= 0
    ) {
      return full('m5-layout-reuse-disabled-balanceable-prefix-active-section-unproved');
    }
    if (
      dirtyBlockIds.some(
        (id) => (reuse.currentBlockIndexById?.get(id) ?? -1) <= scopedBalanceableBoundaryCurrentBlockIndex!,
      )
    ) {
      return full('m5-layout-reuse-disabled-balanceable-prefix-current-dirty-crosses-boundary');
    }
  }
  const suffixStartBlockId =
    partialPageCheckpoint?.previousBlockId ??
    (checkpointPageIndex === 0
      ? (paginationPrefix?.blockId ?? null)
      : (readFirstPageBlockId(checkpointPage) ??
        (paginationPrefix?.pageIndex === checkpointPageIndex ? paginationPrefix.blockId : null)));
  const currentSuffixStartBlockId =
    suffixStartBlockId == null
      ? null
      : (reuse.blockIdRewrites?.previousToCurrent.get(suffixStartBlockId) ?? suffixStartBlockId);
  const suffixStartBlockIndex =
    currentSuffixStartBlockId != null
      ? (reuse.currentBlockIndexById?.get(currentSuffixStartBlockId) ??
        input.blocks.findIndex((block) => block.id === currentSuffixStartBlockId))
      : checkpointPageIndex === 0
        ? 0
        : -1;
  if (suffixStartBlockIndex < 0) {
    return full('m5-layout-reuse-unavailable-checkpoint-block-not-found');
  }
  if (currentSuffixStartBlockId != null && input.blocks[suffixStartBlockIndex]?.id !== currentSuffixStartBlockId) {
    return full(
      `m4-layout-reuse-disabled-current-block-index-stale:suffix=${currentSuffixStartBlockId}@${suffixStartBlockIndex} saw=${String(input.blocks[suffixStartBlockIndex]?.id)} blocks=${input.blocks.length}`,
    );
  }
  if (balanceableSectionsRetainedPrefix && suffixStartBlockIndex <= scopedBalanceableBoundaryCurrentBlockIndex!) {
    return full('m5-layout-reuse-disabled-balanceable-prefix-current-checkpoint-crosses-boundary');
  }
  if (
    partialPageCheckpoint &&
    (partialPageCheckpoint.checkpoint.pageIndex !== checkpointPageIndex ||
      partialPageCheckpoint.checkpoint.blockId !== suffixStartBlockId)
  ) {
    return full('m4-layout-reuse-disabled-partial-checkpoint-origin-mismatch');
  }

  const smallOrdinaryProbe =
    reuse.dependencyProof?.profile === 'page-checkpoint-local-text' &&
    input.relayoutProvedPrefixToDocumentEndOnBoundedConvergenceFailure === true &&
    !input.preparedCoupled &&
    !input.progressive &&
    !sameInvocationReserveRelayout &&
    !paginationPrefix &&
    !pendingRestart &&
    !isBoundedRenderDiagnosticRetry;
  const configuredRelaidPageHorizon = Number.isFinite(reuse.maxRelaidPages)
    ? Math.max(1, Math.floor(reuse.maxRelaidPages!))
    : 3;

  const requestedRelaidPageHorizon = smallOrdinaryProbe ? 1 : configuredRelaidPageHorizon;
  const canConvergeBeforeBalancedSections =
    scopedBalanceableStartPage != null && sourceAffectedFrontierPageIndex < scopedBalanceableStartPage;
  const balanceableFencePageHorizon =
    scopedBalanceableBoundaryPages && !canConvergeBeforeBalancedSections
      ? Math.max(1, scopedBalanceableBoundaryPages.lastPage + 2 - sourceAffectedFrontierPageIndex)
      : 1;
  const initialRelaidPageHorizon = sameInvocationReserveRelayout
    ? previousPages.length
    : input.preparedCoupled?.measuredCurrentNotePlaneRetainsOwner === true
      ? Math.max(
          readMeasuredCoupledInitialPageHorizon({
            requestedPageHorizon: requestedRelaidPageHorizon,
            sourceAffectedFrontierPageIndex,
            previousPageCount: previousPages.length,
          }),
          balanceableFencePageHorizon,
        )
      : Math.max(requestedRelaidPageHorizon, balanceableFencePageHorizon);
  let convergenceProbePageHorizon = initialRelaidPageHorizon;
  let coupledConvergenceRetryAttempted = false;
  let terminalSuffixRelayoutAttempted = false;
  let reuseProbePagesPaginated = 0;
  const scopedAnchorPreflightEndBlockIndexExclusive = scopedPageRelativeAnchorBoundary
    ? findPageRelativeGraphicPreflightEndBlockIndexExclusive(input.blocks)
    : 0;

  while (true) {
    const maxRelaidPages = convergenceProbePageHorizon;
    affectedFrontierPageIndex = Math.max(earliestDirtyPage, scopedVAlignReplayThroughPageIndex ?? earliestDirtyPage);
    const reachesSourceTail = sourceAffectedFrontierPageIndex + maxRelaidPages + 2 >= previousPages.length - 1;
    const boundedLocalEndBlockIndexExclusive =
      reachesSourceTail || input.progressive
        ? input.blocks.length
        : findLocalPaginationEndBlockIndexExclusive({
            blocks: input.blocks,
            previousPages,
            currentBlockIndexById: reuse.currentBlockIndexById!,
            suffixStartBlockIndex,
            sourceAffectedFrontierPageIndex,
            maxRelaidPages,
            previousToCurrentBlockId: reuse.blockIdRewrites?.previousToCurrent ?? null,
            deletedBlockIds: new Set(input.dirty.deletedBlockIds),
            ignoreUnindexedFootnoteFragments: footnoteFinalizerFragmentsAreExternal,
          });
    if (boundedLocalEndBlockIndexExclusive == null) {
      return full('m4-layout-reuse-disabled-local-pagination-boundary-not-found');
    }
    const probeIncludesExactCurrentSuffix = boundedLocalEndBlockIndexExclusive === input.blocks.length;
    const localEndBlockIndexExclusive = Math.max(
      boundedLocalEndBlockIndexExclusive,
      scopedAnchorPreflightEndBlockIndexExclusive,
    );
    const preparedSuffix = preparedSource
      ? createPreparedPaginationSuffix(input.blocks, input.measures, suffixStartBlockIndex, localEndBlockIndexExclusive)
      : null;
    const suffixBlocks =
      preparedSuffix?.blocks ?? input.blocks.slice(suffixStartBlockIndex, localEndBlockIndexExclusive);
    const suffixMeasures =
      preparedSuffix?.measures ?? input.measures.slice(suffixStartBlockIndex, localEndBlockIndexExclusive);
    if (suffixBlocks.length === 0 || suffixBlocks.length !== suffixMeasures.length) {
      return full('m5-layout-reuse-unavailable-suffix-alignment-mismatch');
    }

    const activePageCounter = readFiniteNumber(checkpointPage.displayNumber) ?? checkpointPageIndex + 1;
    const activeSectionIndex = readFiniteNumber(checkpointPage.sectionIndex) ?? 0;
    let activeSectionFirstPageIndex = checkpointPageIndex;
    while (
      activeSectionFirstPageIndex > 0 &&
      (previousPages[activeSectionFirstPageIndex - 1]?.sectionIndex ?? 0) === activeSectionIndex
    ) {
      activeSectionFirstPageIndex -= 1;
    }
    type ActiveGeometrySeed = Pick<
      NonNullable<LayoutOptions['startContext']>,
      | 'activeSectionBaseMargins'
      | 'activeSectionSideMargins'
      | 'activeHeaderFooterDistances'
      | 'activePageSize'
      | 'activeColumns'
    >;
    let activeGeometrySeed: ActiveGeometrySeed = {};
    if (checkpointPageIndex > 0 || partialPageCheckpoint) {
      const checkpointBaseTop = readFiniteNumber(checkpointPage.baseMargins?.top);
      const checkpointBaseBottom = readFiniteNumber(checkpointPage.baseMargins?.bottom);
      if (checkpointBaseTop == null || checkpointBaseBottom == null) {
        return full('m4-layout-reuse-disabled-checkpoint-base-margins-missing');
      }
      const checkpointLeft = readFiniteNumber(checkpointPage.margins?.left);
      const checkpointRight = readFiniteNumber(checkpointPage.margins?.right);
      const checkpointHeaderDistance = readFiniteNumber(checkpointPage.margins?.header);
      const checkpointFooterDistance = readFiniteNumber(checkpointPage.margins?.footer);
      if (
        checkpointLeft == null ||
        checkpointRight == null ||
        checkpointHeaderDistance == null ||
        checkpointFooterDistance == null
      ) {
        return full('m4-layout-reuse-disabled-checkpoint-margin-state-incomplete');
      }
      const checkpointColumns = readResumeCheckpointColumns({
        layout: previousLayout,
        blockId: suffixStartBlockId,
        pageIndex: checkpointPageIndex,
        partialCheckpoint: partialPageCheckpoint?.checkpoint ?? null,
      });
      if (!checkpointColumns) {
        return full('m4-layout-reuse-disabled-checkpoint-column-state-unproved');
      }
      activeGeometrySeed = {
        activeSectionBaseMargins: { top: checkpointBaseTop, bottom: checkpointBaseBottom },
        activeSectionSideMargins: { left: checkpointLeft, right: checkpointRight },
        activeHeaderFooterDistances: { header: checkpointHeaderDistance, footer: checkpointFooterDistance },
        ...(checkpointPage.size ? { activePageSize: checkpointPage.size } : {}),
        activeColumns: checkpointColumns,
      };
    }
    let convergencePageIndex: number | null = null;
    let sourceConvergencePageIndex: number | null = null;
    let convergenceSectionPageNumberTransform: IncrementalSectionPageNumberTransform | null = null;
    let convergenceDisplayPageNumberTransform: IncrementalDisplayPageNumberTransform | null = null;
    let convergenceDisplayPageNumberUnchanged = false;
    let checkpointConvergenceRejection = partialPageCheckpoint
      ? 'partial-page-no-candidate-evaluated'
      : `partial-page-${partialPageCheckpointRejection ?? 'unavailable'}`;
    const usesFullNumberingFinalizer = !supportsLocalizedDecimalNumbering(input.options);
    const suffixFootnoteReserves = Array.isArray(input.options.footnoteReservedByPageIndex)
      ? input.options.footnoteReservedByPageIndex.slice(checkpointPageIndex)
      : undefined;
    const localPaginationPageCap =
      reuse.dependencyProof?.profile === 'page-checkpoint-local-text'
        ? Math.max(
            smallOrdinaryProbe ? 2 : 6,
            sourceAffectedFrontierPageIndex - checkpointPageIndex + maxRelaidPages + 2,
          )
        : Math.max(4, sourceAffectedFrontierPageIndex - checkpointPageIndex + maxRelaidPages + 1);
    const suffixFootnotesInput = isFootnotesLayoutInput(input.options.footnotes)
      ? input.preparedCoupled
        ? (() => {
            const refs: FootnoteReference[] = [];
            for (const block of suffixBlocks) {
              const current = readCoupledCarrierReferences(
                input.preparedCoupled!.retained,
                input.preparedCoupled!.footnotes,
                block.id,
              );
              if (!current) return null;
              refs.push(...current);
            }
            return { ...input.options.footnotes!, refs };
          })()
        : sameInvocationReserveRelayout
          ? input.options.footnotes
          : (() => {
              if (input.options.footnotes!.refs.length === 0) return { ...input.options.footnotes!, refs: [] };
              const suffixBlockIds = new Set(suffixBlocks.map((block) => block.id));
              if (input.options.footnotes!.refs.some((reference) => typeof reference.blockId !== 'string')) return null;
              return {
                ...input.options.footnotes!,
                refs: input.options.footnotes!.refs.filter((reference) => suffixBlockIds.has(reference.blockId!)),
              };
            })()
      : undefined;
    if (isFootnotesLayoutInput(input.options.footnotes) && suffixFootnotesInput == null) {
      return full('m4-layout-reuse-disabled-footnote-reference-block-id-missing');
    }
    const precedingSuffixBlock = input.blocks[suffixStartBlockIndex - 1];
    const suffixLayoutOptions: LayoutOptions = {
      ...input.options,
      ...(suffixFootnoteReserves ? { footnoteReservedByPageIndex: suffixFootnoteReserves } : {}),
      ...(suffixFootnotesInput ? { footnotes: suffixFootnotesInput } : {}),
      startContext: {
        pageNumberOffset: checkpointPageIndex,
        startsAfterPageBreakBefore:
          precedingSuffixBlock?.kind === 'pageBreak' && precedingSuffixBlock.attrs?.source === 'pageBreakBefore',
        activePageCounter,
        activeSectionIndex,
        activeSectionFirstPageNumber: activeSectionFirstPageIndex + 1,
        ...(checkpointPage.sectionRefs ? { activeSectionRefs: checkpointPage.sectionRefs } : {}),
        ...(checkpointPage.orientation ? { activeOrientation: checkpointPage.orientation } : {}),
        ...activeGeometrySeed,
        ...(partialPageCheckpoint
          ? {
              initialPageState: {
                prefixFragments: partialPageCheckpoint.prefixFragments,
                cursorY: partialPageCheckpoint.checkpoint.cursorY,
                maxCursorY: partialPageCheckpoint.checkpoint.maxCursorY,
                committedBodyBottom: partialPageCheckpoint.checkpoint.committedBodyBottom,
                columnIndex: partialPageCheckpoint.checkpoint.columnIndex,
                trailingSpacing: partialPageCheckpoint.checkpoint.trailingSpacing,
                ...(partialPageCheckpoint.checkpoint.lastParagraphStyleId
                  ? { lastParagraphStyleId: partialPageCheckpoint.checkpoint.lastParagraphStyleId }
                  : {}),
                lastParagraphContextualSpacing: partialPageCheckpoint.checkpoint.lastParagraphContextualSpacing,
                ...(partialPageCheckpoint.checkpoint.lastParagraphBorderHash
                  ? { lastParagraphBorderHash: partialPageCheckpoint.checkpoint.lastParagraphBorderHash }
                  : {}),
                constraintBoundaries: partialPageCheckpoint.checkpoint.constraintBoundaries,
                activeConstraintIndex: partialPageCheckpoint.checkpoint.activeConstraintIndex,
                footnoteDemandThisPage: partialPageCheckpoint.checkpoint.footnoteDemandThisPage,
                footnoteRefsThisPage: partialPageCheckpoint.checkpoint.footnoteRefsThisPage,
                footnoteAnchorsThisPage: partialPageCheckpoint.checkpoint.footnoteAnchorsThisPage,
              },
            }
          : {}),
      },
      ...(!probeIncludesExactCurrentSuffix
        ? {
            pageBoundary: {
              shouldStopBeforeNewPage: ({ completedPageIndex }: { completedPageIndex: number }) =>
                completedPageIndex + 1 >= localPaginationPageCap,
            },
          }
        : {}),
    };
    if (partialPageCheckpoint?.kind === 'table') {
      writeTableLayoutResume(suffixLayoutOptions, partialPageCheckpoint.resume);
    }
    if (probeIncludesExactCurrentSuffix) {
      delete suffixLayoutOptions.pageBoundary;
    }
    let suffixLayout: Layout;
    try {
      suffixLayout = await runLayoutDocument(suffixBlocks, suffixMeasures, suffixLayoutOptions);
    } catch (error) {
      if (!(error instanceof CoupledFootnotePaginationError)) throw error;
      return full(`coupled-checkpoint-rejected-${error.code}`);
    }
    reuseProbePagesPaginated += suffixLayout.pages.length;

    for (let completedPageIndex = 0; completedPageIndex < suffixLayout.pages.length; completedPageIndex += 1) {
      const completedPage = suffixLayout.pages[completedPageIndex];
      if (pageContainsAffectedDirtyContent(completedPage, dirtyBlockIds, tableLocality)) {
        affectedFrontierPageIndex = Math.max(affectedFrontierPageIndex, checkpointPageIndex + completedPageIndex);
      }
    }
    for (let completedPageIndex = 0; completedPageIndex < suffixLayout.pages.length; completedPageIndex += 1) {
      if (sameInvocationReserveRelayout) break;
      if (paginationPrefix) {
        checkpointConvergenceRejection = 'same-pass-pagination-prefix-has-no-retained-tail';
        continue;
      }
      if (pendingRestart) {
        checkpointConvergenceRejection = 'pending-pagination-prefix-has-no-retained-tail';
        continue;
      }
      const targetPageIndex = checkpointPageIndex + completedPageIndex;
      const completedPage = suffixLayout.pages[completedPageIndex];
      const withinConvergenceBudget = targetPageIndex - affectedFrontierPageIndex <= maxRelaidPages;
      if (
        targetPageIndex < affectedFrontierPageIndex ||
        (scopedVAlignReplayThroughPageIndex != null && targetPageIndex <= scopedVAlignReplayThroughPageIndex) ||
        !withinConvergenceBudget
      )
        continue;
      if (
        !pageContainsOnlyStableBlocks(
          completedPage,
          input.stableBlockIds,
          null,
          footnoteFinalizerFragmentsAreExternal ? (reuse.currentBlockIndexById ?? null) : null,
          tableLocality,
          'current',
        )
      ) {
        checkpointConvergenceRejection = `target-${targetPageIndex}-contains-unstable-block`;
        continue;
      }

      const candidateKey = buildPageStartKey(completedPage, reuse.blockIdRewrites?.currentToPrevious ?? null);
      let sourceCandidates = previousPageStartKeyIndex.get(candidateKey) ?? [];
      if (sourceCandidates.length === 0) {
        const scanStart = Math.max(0, sourceAffectedFrontierPageIndex);
        const scanEndExclusive = Math.min(previousPages.length, sourceAffectedFrontierPageIndex + maxRelaidPages + 3);
        const fallback: number[] = [];
        for (let sourcePageIndex = scanStart; sourcePageIndex < scanEndExclusive; sourcePageIndex += 1) {
          if (previousPageStartKeys[sourcePageIndex] === candidateKey) fallback.push(sourcePageIndex);
        }
        sourceCandidates = fallback;
      }
      if (sourceCandidates.length === 0) {
        checkpointConvergenceRejection = `target-${targetPageIndex}-page-start-key-missing want=${candidateKey.slice(0, 64)} retainedAtTarget=${String(previousPageStartKeys[targetPageIndex]).slice(0, 64)}`;
        continue;
      }
      const provedCandidates = sourceCandidates.filter((sourcePageIndex) => {
        if (!Number.isInteger(sourcePageIndex) || sourcePageIndex < 0 || sourcePageIndex >= previousPages.length) {
          checkpointConvergenceRejection = `target-${targetPageIndex}-source-index-invalid`;
          return false;
        }
        const beforeBalancedSections =
          canConvergeBeforeBalancedSections &&
          sourcePageIndex === targetPageIndex &&
          sourcePageIndex < scopedBalanceableStartPage! &&
          (() => {
            const id = readFirstPageBlockId(completedPage);
            const index = id == null ? undefined : reuse.currentBlockIndexById?.get(id);
            return Number.isInteger(index) && index! < scopedBalanceableStartCurrentBlockIndex!;
          })();
        if (
          !beforeBalancedSections &&
          scopedBalanceableBoundaryPages != null &&
          sourcePageIndex <= scopedBalanceableBoundaryPages.lastPage
        ) {
          checkpointConvergenceRejection = `target-${targetPageIndex}-before-balanceable-section-fence`;
          return false;
        }
        if (!beforeBalancedSections && scopedBalanceableBoundaryCurrentBlockIndex != null) {
          const candidateFirstBlockId = readFirstPageBlockId(completedPage);
          const candidateFirstBlockIndex =
            candidateFirstBlockId == null ? null : reuse.currentBlockIndexById?.get(candidateFirstBlockId);
          if (
            !Number.isInteger(candidateFirstBlockIndex) ||
            candidateFirstBlockIndex! <= scopedBalanceableBoundaryCurrentBlockIndex
          ) {
            checkpointConvergenceRejection = `target-${targetPageIndex}-did-not-cross-balanceable-section-fence`;
            return false;
          }
        }
        const sourcePage = previousPages[sourcePageIndex];
        const pageIndexDelta = targetPageIndex - sourcePageIndex;
        const numberingRebaseSafe =
          pageIndexDelta === 0 ||
          usesFullNumberingFinalizer ||
          (supportsLocalizedDecimalNumbering(input.options) &&
            canRebaseAdoptedPageNumbering(sourcePage, pageIndexDelta));
        if (sourcePageIndex < sourceAffectedFrontierPageIndex) {
          checkpointConvergenceRejection = `target-${targetPageIndex}-source-before-frontier`;
          return false;
        }
        if (scopedVAlignReplayThroughPageIndex != null && sourcePageIndex <= scopedVAlignReplayThroughPageIndex) {
          checkpointConvergenceRejection = `target-${targetPageIndex}-source-at-or-before-valign-boundary`;
          return false;
        }
        if (previousPageStartKeys[sourcePageIndex] !== candidateKey || buildPageStartKey(sourcePage) !== candidateKey) {
          checkpointConvergenceRejection = `target-${targetPageIndex}-source-start-key-stale`;
          return false;
        }
        if (
          !pageContainsOnlyStableBlocks(
            sourcePage,
            input.stableBlockIds,
            reuse.blockIdRewrites?.previousToCurrent ?? null,
            footnoteFinalizerFragmentsAreExternal ? (reuse.currentBlockIndexById ?? null) : null,
            tableLocality,
            'previous',
          )
        ) {
          checkpointConvergenceRejection = `target-${targetPageIndex}-source-contains-unstable-block`;
          return false;
        }
        if (
          input.preparedCoupled &&
          (() => {
            const owner = input.preparedCoupled.retained.owner;
            const before = readFootnotePageCertificate(sourcePage, owner);
            const after = readFootnotePageCertificate(completedPage, owner);
            return (
              !before ||
              !after ||
              before.pageIndex !== sourcePageIndex ||
              after.pageIndex !== targetPageIndex ||
              !pendingFootnoteQueuesEqual(before.incomingByColumn, after.incomingByColumn)
            );
          })()
        ) {
          checkpointConvergenceRejection = `target-${targetPageIndex}-coupled-continuation-boundary-mismatch`;
          return false;
        }
        if (
          !pagesShareConvergenceBoundary(
            sourcePage,
            completedPage,
            reuse.blockIdRewrites?.currentToPrevious ?? null,
            footnoteFinalizerFragmentsAreExternal,
          )
        ) {
          checkpointConvergenceRejection =
            `target-${targetPageIndex}-finalized-boundary-mismatch-` +
            findPageConvergenceMismatchField(
              sourcePage,
              completedPage,
              reuse.blockIdRewrites?.currentToPrevious ?? null,
              footnoteFinalizerFragmentsAreExternal,
            );
          return false;
        }
        if (!numberingRebaseSafe) {
          checkpointConvergenceRejection = `target-${targetPageIndex}-numbering-rebase-unsafe`;
          return false;
        }
        return true;
      });
      if (provedCandidates.length !== 1) {
        if (provedCandidates.length > 1) {
          checkpointConvergenceRejection = `target-${targetPageIndex}-candidate-ambiguous`;
        }
        continue;
      }
      const sourcePageIndex = provedCandidates[0]!;
      const sourcePage = previousPages[sourcePageIndex]!;
      const sourceSectionIndex = readFiniteNumber(sourcePage.sectionIndex) ?? 0;
      const targetSectionIndex = readFiniteNumber(completedPage.sectionIndex) ?? 0;
      const sourceSectionPageNumber = readFiniteNumber(sourcePage.sectionPageNumber);
      const targetSectionPageNumber = readFiniteNumber(completedPage.sectionPageNumber);
      const sourceDisplayPageNumber = readFiniteNumber(sourcePage.displayNumber);
      const targetDisplayPageNumber = readFiniteNumber(completedPage.displayNumber);
      const pageIndexDelta = targetPageIndex - sourcePageIndex;
      if (
        sourceSectionIndex !== targetSectionIndex ||
        sourceSectionPageNumber == null ||
        targetSectionPageNumber == null ||
        !Number.isInteger(sourceSectionPageNumber) ||
        !Number.isInteger(targetSectionPageNumber) ||
        sourceSectionPageNumber < 1 ||
        targetSectionPageNumber < 1
      ) {
        checkpointConvergenceRejection = `target-${targetPageIndex}-section-page-position-missing-or-invalid`;
        continue;
      }
      const displayPageNumberTransform = buildDisplayPageNumberTransform(
        input.options,
        targetSectionIndex,
        (targetDisplayPageNumber ?? targetSectionPageNumber) - (sourceDisplayPageNumber ?? sourceSectionPageNumber),
      );
      if (pageIndexDelta !== 0 && !usesFullNumberingFinalizer && displayPageNumberTransform == null) {
        checkpointConvergenceRejection = `target-${targetPageIndex}-display-number-transform-unavailable`;
        continue;
      }
      convergencePageIndex = targetPageIndex;
      sourceConvergencePageIndex = sourcePageIndex;
      convergenceSectionPageNumberTransform = {
        sectionIndex: targetSectionIndex,
        delta: targetSectionPageNumber - sourceSectionPageNumber,
      };
      convergenceDisplayPageNumberTransform = displayPageNumberTransform;
      convergenceDisplayPageNumberUnchanged =
        sourceDisplayPageNumber != null &&
        targetDisplayPageNumber != null &&
        sourceDisplayPageNumber === targetDisplayPageNumber;
      break;
    }

    const terminalCoupledTailIsProved =
      probeIncludesExactCurrentSuffix &&
      input.preparedCoupled != null &&
      lastCoupledPass?.owner === input.preparedCoupled.retained.owner &&
      lastCoupledPass.startPageIndex === checkpointPageIndex;
    if (
      (!terminalSuffixRelayoutAttempted || terminalCoupledTailIsProved) &&
      convergencePageIndex != null &&
      sourceConvergencePageIndex != null &&
      convergenceSectionPageNumberTransform != null
    ) {
      const relaidPageCount = Math.max(0, convergencePageIndex - checkpointPageIndex);
      const positionTransforms = normalizePositionTransforms(reuse.pmShift);
      const pages = createSplicedPageSequence({
        previousPages,
        prefixPageCount: checkpointPageIndex,
        relaidPages: suffixLayout.pages,
        relaidPageCount,
        sourceTailStartPageIndex: sourceConvergencePageIndex,
      });
      const pageIndexDelta = convergencePageIndex - sourceConvergencePageIndex;
      const blockResumeCheckpoints = createSplicedBlockResumeCheckpointMap({
        previous: previousLayout.blockResumeCheckpoints,
        local: suffixLayout.blockResumeCheckpoints,
        checkpointPageIndex,
        relaidPageCount,
        sourceTailStartPageIndex: sourceConvergencePageIndex,
        pageIndexDelta,
        previousToCurrentBlockId: reuse.blockIdRewrites?.previousToCurrent ?? null,
        currentToPreviousBlockId: reuse.blockIdRewrites?.currentToPrevious ?? null,
        previousBlockCount: input.previousBlocks.length,
        currentBlockCount: input.blocks.length,
        positionTransforms,
        suffixStartBlockId: input.blocks[suffixStartBlockIndex]?.id ?? null,
        checkpointPagePrefixFragmentCount: partialPageCheckpoint ? partialPageCheckpoint.prefixFragments.length : null,
      });
      const nextLayout: Layout = {
        ...suffixLayout,
        pages,
        columns: previousLayout.columns ?? suffixLayout.columns,
        ...(blockResumeCheckpoints ? { blockResumeCheckpoints } : {}),
        pageStartColumns: createSplicedPageStartColumns({
          previous: previousLayout.pageStartColumns,
          local: suffixLayout.pageStartColumns,
          checkpointPageIndex,
          relaidPageCount,
          sourceTailStartPageIndex: sourceConvergencePageIndex,
          pageIndexDelta,
          partialCheckpoint: partialPageCheckpoint != null,
        }),
      };
      const tableResumeCheckpoints = createSplicedTableResumeCheckpointMap({
        previous: readTableLayoutResumeCheckpoints(previousLayout),
        local: readTableLayoutResumeCheckpoints(suffixLayout),
        checkpointPageIndex,
        relaidPageCount,
        sourceTailStartPageIndex: sourceConvergencePageIndex,
        pageIndexDelta,
        checkpointPagePrefixFragmentCount: partialPageCheckpoint ? partialPageCheckpoint.prefixFragments.length : null,
        previousToCurrentBlockId: reuse.blockIdRewrites?.previousToCurrent ?? null,
        positionTransforms,
      });
      if (tableResumeCheckpoints) writeTableLayoutResumeCheckpoints(nextLayout, tableResumeCheckpoints);
      const tailAdoption: IncrementalLayoutTailAdoption = {
        startPageIndex: convergencePageIndex,
        endPageIndexExclusive: pages.length,
        sourcePageStartIndex: sourceConvergencePageIndex,
        sourcePageEndIndexExclusive: previousPages.length,
        pageIndexDelta,
        sectionPageNumberTransform: convergenceSectionPageNumberTransform,
        displayPageNumberTransform: convergenceDisplayPageNumberTransform,
        pageReferenceLocationsStable:
          pageIndexDelta === 0 &&
          convergenceSectionPageNumberTransform.delta === 0 &&
          convergenceDisplayPageNumberUnchanged &&
          supportsLocalizedSectionNumbering(input.options),
        sourceLayoutEpoch: previousLayout.layoutEpoch ?? null,
        positionTransforms,
        blockIdRewrites: reuse.blockIdRewrites?.previousToCurrent ?? null,
      };
      if (pageIndexDelta !== 0 && input.preparedCoupled) {
        shiftedCoupledFootnoteTailOwners.set(tailAdoption, input.preparedCoupled.retained.owner);
      }
      return {
        layout: nextLayout,
        ...(lastCoupledPass ? { coupled: lastCoupledPass } : {}),
        reuse: {
          mode: 'tail-splice',
          reason: withSpecializedRejections('m4-affected-frontier-converged-tail-adopted'),
          tailDisposition: 'adopted-source-tail',
          checkpointPageIndex,
          affectedFrontierPageIndex,
          sourceAffectedFrontierPageIndex,
          convergencePageIndex,
          sourceConvergencePageIndex,
          pagesPaginated: reuseProbePagesPaginated,
          pagesSplicedByReuse: previousPages.length - sourceConvergencePageIndex,
          ...(pageIndexDelta !== 0 && shiftedCoupledFootnoteTailOwners.has(tailAdoption)
            ? { coupledFootnoteTailCertificateRebased: true as const }
            : {}),
          tailAdoption,
        },
      };
    }

    if (probeIncludesExactCurrentSuffix) {
      const suppressedTerminalBlockIds = collectSectionBoundaryFillerBlockIds(suffixBlocks);
      let finalRenderableBlockId: string | null = null;
      for (let index = suffixBlocks.length - 1; index >= 0; index -= 1) {
        if (!doesFlowBlockProduceLayoutFragment(suffixBlocks, index, suppressedTerminalBlockIds)) continue;
        finalRenderableBlockId = suffixBlocks[index]!.id;
        break;
      }
      const suffixComplete =
        finalRenderableBlockId == null ||
        suffixLayout.pages.some((page) => pageContainsBlock(page, finalRenderableBlockId!));
      if (suffixLayout.pages.length === 0 || !suffixComplete) {
        return full('m4-layout-reuse-disabled-terminal-suffix-incomplete');
      }
      const pages = createSplicedPageSequence({
        previousPages,
        prefixPageCount: checkpointPageIndex,
        relaidPages: suffixLayout.pages,
        relaidPageCount: suffixLayout.pages.length,
        sourceTailStartPageIndex: previousPages.length,
      });
      const blockResumeCheckpoints = createSplicedBlockResumeCheckpointMap({
        previous: previousLayout.blockResumeCheckpoints,
        local: suffixLayout.blockResumeCheckpoints,
        checkpointPageIndex,
        relaidPageCount: suffixLayout.pages.length,
        sourceTailStartPageIndex: previousPages.length,
        pageIndexDelta: 0,
        previousToCurrentBlockId: reuse.blockIdRewrites?.previousToCurrent ?? null,
        currentToPreviousBlockId: reuse.blockIdRewrites?.currentToPrevious ?? null,
        previousBlockCount: input.previousBlocks.length,
        currentBlockCount: input.blocks.length,
        positionTransforms: normalizePositionTransforms(reuse.pmShift),
        suffixStartBlockId: input.blocks[suffixStartBlockIndex]?.id ?? null,
        checkpointPagePrefixFragmentCount: partialPageCheckpoint ? partialPageCheckpoint.prefixFragments.length : null,
      });
      const nextLayout: Layout = {
        ...suffixLayout,
        pages,
        columns: previousLayout.columns ?? suffixLayout.columns,
        ...(blockResumeCheckpoints ? { blockResumeCheckpoints } : {}),
        pageStartColumns: createSplicedPageStartColumns({
          previous: previousLayout.pageStartColumns,
          local: suffixLayout.pageStartColumns,
          checkpointPageIndex,
          relaidPageCount: suffixLayout.pages.length,
          sourceTailStartPageIndex: previousPages.length,
          pageIndexDelta: 0,
          partialCheckpoint: partialPageCheckpoint != null,
        }),
      };
      const tableResumeCheckpoints = createSplicedTableResumeCheckpointMap({
        previous: readTableLayoutResumeCheckpoints(previousLayout),
        local: readTableLayoutResumeCheckpoints(suffixLayout),
        checkpointPageIndex,
        relaidPageCount: suffixLayout.pages.length,
        sourceTailStartPageIndex: previousPages.length,
        pageIndexDelta: 0,
        checkpointPagePrefixFragmentCount: partialPageCheckpoint ? partialPageCheckpoint.prefixFragments.length : null,
        previousToCurrentBlockId: reuse.blockIdRewrites?.previousToCurrent ?? null,
        positionTransforms: normalizePositionTransforms(reuse.pmShift),
      });
      if (tableResumeCheckpoints) writeTableLayoutResumeCheckpoints(nextLayout, tableResumeCheckpoints);
      return {
        layout: nextLayout,
        ...(lastCoupledPass ? { coupled: lastCoupledPass } : {}),
        reuse: {
          mode: 'tail-splice',
          reason: withSpecializedRejections(
            terminalCoupledTailIsProved && checkpointConvergenceRejection
              ? `m4-terminal-suffix-relaid-with-prefix-adoption:${checkpointConvergenceRejection}`
              : 'm4-terminal-suffix-relaid-with-prefix-adoption',
          ),
          tailDisposition: 'relaid-to-document-end',
          checkpointPageIndex,
          affectedFrontierPageIndex,
          sourceAffectedFrontierPageIndex,
          convergencePageIndex: null,
          sourceConvergencePageIndex: null,
          pagesPaginated: reuseProbePagesPaginated,
          pagesSplicedByReuse: checkpointPageIndex,
          tailAdoption: null,
        },
      };
    }

    const ordinaryRetryPageHorizon = convergenceProbePageHorizon < 16 ? 16 : 64;
    const ordinaryRetryPageCost = sourceAffectedFrontierPageIndex - checkpointPageIndex + ordinaryRetryPageHorizon + 2;
    if (
      !input.preparedCoupled &&
      input.relayoutProvedPrefixToDocumentEndOnBoundedConvergenceFailure === true &&
      !sameInvocationReserveRelayout &&
      !paginationPrefix &&
      !pendingRestart &&
      !isBoundedRenderDiagnosticRetry &&
      !terminalSuffixRelayoutAttempted &&
      convergenceProbePageHorizon < 64 &&
      ordinaryRetryPageCost * 4 <= previousPages.length - checkpointPageIndex &&
      (ordinaryRetryPageHorizon === 16 ||
        (reuseProbePagesPaginated + ordinaryRetryPageCost) * 4 <= previousPages.length - checkpointPageIndex)
    ) {
      convergenceProbePageHorizon = ordinaryRetryPageHorizon;
      continue;
    }

    if (
      shouldAttemptPreparedCoupledConvergenceRetry({
        preparedCoupled: input.preparedCoupled != null,
        provedPrefixToDocumentEnd: input.relayoutProvedPrefixToDocumentEndOnBoundedConvergenceFailure === true,
        sameInvocationReserveRelayout,
        paginationPrefix: paginationPrefix != null,
        boundedRenderDiagnosticRetry: isBoundedRenderDiagnosticRetry,
        retryAttempted: coupledConvergenceRetryAttempted,
        terminalAttempted: terminalSuffixRelayoutAttempted,
        reachesSourceTail,
        currentPageHorizon: convergenceProbePageHorizon,
        sourceAffectedFrontierPageIndex,
        checkpointPageIndex,
        previousPageCount: previousPages.length,
      })
    ) {
      coupledConvergenceRetryAttempted = true;
      convergenceProbePageHorizon = PREPARED_COUPLED_CONVERGENCE_RETRY_PAGE_HORIZON;
      if (input.execution) {
        await checkpointLayoutExecution(input.execution, { phase: 'footnote:phase' });
      }
      continue;
    }

    if (
      input.relayoutProvedPrefixToDocumentEndOnBoundedConvergenceFailure === true &&
      !isBoundedRenderDiagnosticRetry &&
      !terminalSuffixRelayoutAttempted &&
      !reachesSourceTail
    ) {
      terminalSuffixRelayoutAttempted = true;
      convergenceProbePageHorizon = previousPages.length;
      continue;
    }

    if (tableLocality && !terminalSuffixRelayoutAttempted && !reachesSourceTail) {
      terminalSuffixRelayoutAttempted = true;
      convergenceProbePageHorizon = previousPages.length;
      continue;
    }

    return full(
      checkpointConvergenceRejection
        ? `m4-layout-reuse-bounded-convergence-not-proved:${checkpointConvergenceRejection}`
        : 'm4-layout-reuse-bounded-convergence-not-proved',
    );
  }
}

function findPageRelativeGraphicPreflightEndBlockIndexExclusive(blocks: readonly FlowBlock[]): number {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (
      (block.kind === 'image' || block.kind === 'drawing') &&
      block.anchor?.isAnchored === true &&
      isPageRelativeAnchor(block)
    ) {
      return index + 1;
    }
  }
  return 0;
}

function findLocalPaginationEndBlockIndexExclusive(input: {
  blocks: readonly FlowBlock[];
  previousPages: readonly Page[];
  currentBlockIndexById: ReadonlyMap<string, number>;
  suffixStartBlockIndex: number;
  sourceAffectedFrontierPageIndex: number;
  maxRelaidPages: number;
  previousToCurrentBlockId: ReadonlyMap<string, string> | null;
  deletedBlockIds: ReadonlySet<string>;
  ignoreUnindexedFootnoteFragments: boolean;
}): number | null {
  const finalCandidatePage = Math.min(
    input.previousPages.length - 1,
    input.sourceAffectedFrontierPageIndex + input.maxRelaidPages + 2,
  );
  let finalBlockIndex = input.suffixStartBlockIndex;
  for (let pageIndex = input.sourceAffectedFrontierPageIndex; pageIndex <= finalCandidatePage; pageIndex += 1) {
    const page = input.previousPages[pageIndex];
    if (!page) return null;
    for (const fragment of page.fragments) {
      if (input.deletedBlockIds.has(fragment.blockId)) continue;
      const currentBlockId = input.previousToCurrentBlockId?.get(fragment.blockId) ?? fragment.blockId;
      const blockIndex = input.currentBlockIndexById.get(currentBlockId);
      if (!Number.isInteger(blockIndex) || input.blocks[blockIndex!]?.id !== currentBlockId) {
        if (input.ignoreUnindexedFootnoteFragments) continue;
        return null;
      }
      finalBlockIndex = Math.max(finalBlockIndex, blockIndex!);
    }
  }
  return Math.min(input.blocks.length, finalBlockIndex + 1);
}

function normalizePositionTransforms(
  transform: LayoutPositionTransform | null | undefined,
): readonly LayoutPositionTransform[] {
  if (!transform || !Number.isFinite(transform.atChar) || !Number.isFinite(transform.delta) || transform.delta === 0) {
    return [];
  }
  return [{ atChar: transform.atChar, delta: transform.delta }];
}

function applyPositionTransforms(position: number, transforms: readonly LayoutPositionTransform[]): number {
  let current = position;
  for (const transform of transforms) {
    if (current >= transform.atChar) current += transform.delta;
  }
  return current;
}

interface CheckpointPositionTransformNode {
  left?: CheckpointPositionTransformNode;
  right?: CheckpointPositionTransformNode;
  atChar?: number;
  delta?: number;
  sumDelta: number;
  maxNormalizedThreshold: number;
  minRawThreshold: number;
}

interface CheckpointPositionTransformLedger {
  root: CheckpointPositionTransformNode;
  count: number;
}

interface BlockResumeCheckpointPiece {
  source: ReadonlyMap<string, LayoutBlockResumeCheckpoint>;
  sourcePageStart: number;
  sourcePageEnd: number;
  pageIndexDelta: number;
  maxPrefixFragmentCount: number | null;
  sourceToCurrentBlockId: ReadonlyMap<string, string> | null;
  currentToSourceBlockId: ReadonlyMap<string, string> | null;
  excludedSourceBlockIds: ReadonlySet<string> | null;
  positionTransforms: CheckpointPositionTransformLedger | null;
}

const MAX_CHECKPOINT_POSITION_TRANSFORMS = 0x7fffffff;
const splicedCheckpointPieces = new WeakMap<object, readonly BlockResumeCheckpointPiece[]>();

function writeCheckpointPositionTransform(
  node: CheckpointPositionTransformNode | null,
  low: number,
  high: number,
  index: number,
  atChar: number,
  delta: number,
  normalizedThreshold: number,
): CheckpointPositionTransformNode {
  if (low === high) {
    return {
      atChar,
      delta,
      sumDelta: delta,
      maxNormalizedThreshold: normalizedThreshold,
      minRawThreshold: atChar,
    };
  }
  const middle = low + Math.floor((high - low) / 2);
  const left =
    index <= middle
      ? writeCheckpointPositionTransform(node?.left ?? null, low, middle, index, atChar, delta, normalizedThreshold)
      : node?.left;
  const right =
    index > middle
      ? writeCheckpointPositionTransform(
          node?.right ?? null,
          middle + 1,
          high,
          index,
          atChar,
          delta,
          normalizedThreshold,
        )
      : node?.right;
  return {
    ...(left ? { left } : {}),
    ...(right ? { right } : {}),
    sumDelta: (left?.sumDelta ?? 0) + (right?.sumDelta ?? 0),
    maxNormalizedThreshold: Math.max(
      left?.maxNormalizedThreshold ?? Number.NEGATIVE_INFINITY,
      right?.maxNormalizedThreshold ?? Number.NEGATIVE_INFINITY,
    ),
    minRawThreshold: Math.min(
      left?.minRawThreshold ?? Number.POSITIVE_INFINITY,
      right?.minRawThreshold ?? Number.POSITIVE_INFINITY,
    ),
  };
}

function appendCheckpointPositionTransforms(
  prior: CheckpointPositionTransformLedger | null,
  transforms: readonly LayoutPositionTransform[],
): CheckpointPositionTransformLedger | null {
  let root = prior?.root ?? null;
  let count = prior?.count ?? 0;
  for (const transform of transforms) {
    if (!Number.isFinite(transform.atChar) || !Number.isFinite(transform.delta) || transform.delta === 0) continue;
    count += 1;
    if (count > MAX_CHECKPOINT_POSITION_TRANSFORMS) {
      throw new Error('retained checkpoint transform ledger exceeded its exact version range');
    }
    const cumulativeBefore = root?.sumDelta ?? 0;
    root = writeCheckpointPositionTransform(
      root,
      1,
      MAX_CHECKPOINT_POSITION_TRANSFORMS,
      count,
      transform.atChar,
      transform.delta,
      transform.atChar - cumulativeBefore,
    );
  }
  return root ? { root, count } : null;
}

function readCheckpointPositionTransform(
  ledger: CheckpointPositionTransformLedger,
  index: number,
): { atChar: number; delta: number } | null {
  let node: CheckpointPositionTransformNode | undefined = ledger.root;
  let low = 1;
  let high = MAX_CHECKPOINT_POSITION_TRANSFORMS;
  while (node && low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (index <= middle) {
      node = node.left;
      high = middle;
    } else {
      node = node.right;
      low = middle + 1;
    }
  }
  return node?.atChar == null || node.delta == null ? null : { atChar: node.atChar, delta: node.delta };
}

function applyCheckpointPositionTransforms(value: number, ledger: CheckpointPositionTransformLedger | null): number {
  if (!ledger) return value;
  if (value >= ledger.root.maxNormalizedThreshold) return value + ledger.root.sumDelta;
  if (value < ledger.root.minRawThreshold) return value;
  let current = value;
  for (let index = 1; index <= ledger.count; index += 1) {
    const transform = readCheckpointPositionTransform(ledger, index);
    if (transform && current >= transform.atChar) current += transform.delta;
  }
  return current;
}

function clipCheckpointPiece(
  piece: BlockResumeCheckpointPiece,
  currentPageStart: number,
  currentPageEnd: number,
  maxPrefixFragmentCount: number | null = piece.maxPrefixFragmentCount,
): BlockResumeCheckpointPiece | null {
  const sourcePageStart = Math.max(piece.sourcePageStart, currentPageStart - piece.pageIndexDelta);
  const sourcePageEnd = Math.min(piece.sourcePageEnd, currentPageEnd - piece.pageIndexDelta);
  if (sourcePageStart >= sourcePageEnd) return null;
  return {
    ...piece,
    sourcePageStart,
    sourcePageEnd,
    maxPrefixFragmentCount:
      piece.maxPrefixFragmentCount == null
        ? maxPrefixFragmentCount
        : maxPrefixFragmentCount == null
          ? piece.maxPrefixFragmentCount
          : Math.min(piece.maxPrefixFragmentCount, maxPrefixFragmentCount),
  };
}

function composeCheckpointPieceBlockIds(
  piece: BlockResumeCheckpointPiece,
  previousToCurrent: ReadonlyMap<string, string> | null,
  currentToPrevious: ReadonlyMap<string, string> | null,
): BlockResumeCheckpointPiece {
  if ((!previousToCurrent || previousToCurrent.size === 0) && (!currentToPrevious || currentToPrevious.size === 0)) {
    return piece;
  }
  const sourceToCurrent = new Map(piece.sourceToCurrentBlockId ?? []);
  const currentToSource = new Map(piece.currentToSourceBlockId ?? []);
  const bind = (previousBlockId: string, currentBlockId: string): void => {
    const sourceBlockId = currentToSource.get(previousBlockId) ?? previousBlockId;
    if (previousBlockId !== sourceBlockId) currentToSource.delete(previousBlockId);
    if (currentBlockId === sourceBlockId) {
      sourceToCurrent.delete(sourceBlockId);
      currentToSource.delete(currentBlockId);
    } else {
      sourceToCurrent.set(sourceBlockId, currentBlockId);
      currentToSource.set(currentBlockId, sourceBlockId);
    }
  };
  for (const [previousBlockId, currentBlockId] of previousToCurrent ?? []) {
    bind(previousBlockId, currentBlockId);
  }
  for (const [currentBlockId, previousBlockId] of currentToPrevious ?? []) {
    bind(previousBlockId, currentBlockId);
  }
  return {
    ...piece,
    sourceToCurrentBlockId: sourceToCurrent.size > 0 ? sourceToCurrent : null,
    currentToSourceBlockId: currentToSource.size > 0 ? currentToSource : null,
  };
}

function checkpointPieceEquivalent(left: BlockResumeCheckpointPiece, right: BlockResumeCheckpointPiece): boolean {
  return (
    left.source === right.source &&
    left.pageIndexDelta === right.pageIndexDelta &&
    left.maxPrefixFragmentCount === right.maxPrefixFragmentCount &&
    left.sourceToCurrentBlockId === right.sourceToCurrentBlockId &&
    left.currentToSourceBlockId === right.currentToSourceBlockId &&
    left.excludedSourceBlockIds === right.excludedSourceBlockIds &&
    left.positionTransforms === right.positionTransforms
  );
}

function coalesceCheckpointPieces(pieces: readonly BlockResumeCheckpointPiece[]): BlockResumeCheckpointPiece[] {
  const result: BlockResumeCheckpointPiece[] = [];
  for (const piece of pieces) {
    const previous = result[result.length - 1];
    if (previous && previous.sourcePageEnd === piece.sourcePageStart && checkpointPieceEquivalent(previous, piece)) {
      result[result.length - 1] = { ...previous, sourcePageEnd: piece.sourcePageEnd };
    } else {
      result.push(piece);
    }
  }
  return result;
}

class SplicedBlockResumeCheckpointMap implements ReadonlyMap<string, LayoutBlockResumeCheckpoint> {
  readonly #pieces: readonly BlockResumeCheckpointPiece[];
  readonly #cache = new Map<string, LayoutBlockResumeCheckpoint>();

  constructor(pieces: readonly BlockResumeCheckpointPiece[]) {
    this.#pieces = pieces;
    splicedCheckpointPieces.set(this, pieces);
  }

  get size(): number {
    let count = 0;
    for (const _entry of this) count += 1;
    return count;
  }

  get(blockId: string): LayoutBlockResumeCheckpoint | undefined {
    const cached = this.#cache.get(blockId);
    if (cached) return cached;
    for (const piece of this.#pieces) {
      const sourceBlockId = piece.currentToSourceBlockId?.get(blockId) ?? blockId;
      if (piece.excludedSourceBlockIds?.has(sourceBlockId)) continue;
      const source = piece.source.get(sourceBlockId);
      if (!source) continue;
      if (source.pageIndex < piece.sourcePageStart || source.pageIndex >= piece.sourcePageEnd) continue;
      if (
        piece.maxPrefixFragmentCount != null &&
        (!Number.isInteger(source.prefixFragmentCount) || source.prefixFragmentCount > piece.maxPrefixFragmentCount)
      )
        continue;
      const currentBlockId = piece.sourceToCurrentBlockId?.get(sourceBlockId) ?? sourceBlockId;
      if (currentBlockId !== blockId) continue;
      const current: LayoutBlockResumeCheckpoint = {
        ...source,
        blockId,
        pageIndex: source.pageIndex + piece.pageIndexDelta,
        ...(source.preflightPageIndex != null
          ? { preflightPageIndex: source.preflightPageIndex + piece.pageIndexDelta }
          : {}),
        footnoteAnchorsThisPage: piece.positionTransforms
          ? source.footnoteAnchorsThisPage.map((anchor) => ({
              ...anchor,
              pmPos: applyCheckpointPositionTransforms(anchor.pmPos, piece.positionTransforms),
            }))
          : source.footnoteAnchorsThisPage,
      };
      this.#cache.set(blockId, current);
      return current;
    }
    return undefined;
  }

  has(blockId: string): boolean {
    return this.get(blockId) != null;
  }

  *entries(): MapIterator<[string, LayoutBlockResumeCheckpoint]> {
    const emitted = new Set<string>();
    for (const piece of this.#pieces) {
      for (const [sourceBlockId] of piece.source) {
        const currentBlockId = piece.sourceToCurrentBlockId?.get(sourceBlockId) ?? sourceBlockId;
        if (emitted.has(currentBlockId)) continue;
        const checkpoint = this.get(currentBlockId);
        if (!checkpoint) continue;
        emitted.add(currentBlockId);
        yield [currentBlockId, checkpoint];
      }
    }
  }

  [Symbol.iterator](): MapIterator<[string, LayoutBlockResumeCheckpoint]> {
    return this.entries();
  }

  *keys(): MapIterator<string> {
    for (const [blockId] of this) yield blockId;
  }

  *values(): MapIterator<LayoutBlockResumeCheckpoint> {
    for (const [, checkpoint] of this) yield checkpoint;
  }

  forEach(
    callbackfn: (
      value: LayoutBlockResumeCheckpoint,
      key: string,
      map: ReadonlyMap<string, LayoutBlockResumeCheckpoint>,
    ) => void,
    thisArg?: unknown,
  ): void {
    for (const [blockId, checkpoint] of this) callbackfn.call(thisArg, checkpoint, blockId, this);
  }
}

function createSplicedBlockResumeCheckpointMap(input: {
  previous: ReadonlyMap<string, LayoutBlockResumeCheckpoint> | undefined;
  local: ReadonlyMap<string, LayoutBlockResumeCheckpoint> | undefined;
  checkpointPageIndex: number;
  relaidPageCount: number;
  sourceTailStartPageIndex: number;
  pageIndexDelta: number;
  previousToCurrentBlockId: ReadonlyMap<string, string> | null;
  currentToPreviousBlockId: ReadonlyMap<string, string> | null;
  previousBlockCount: number;
  currentBlockCount: number;
  positionTransforms: readonly LayoutPositionTransform[];
  suffixStartBlockId: string | null;
  checkpointPagePrefixFragmentCount: number | null;
}): ReadonlyMap<string, LayoutBlockResumeCheckpoint> | undefined {
  if (!input.previous || !input.local) return undefined;
  const qualifiedStructuralPair =
    input.previousToCurrentBlockId != null &&
    input.currentToPreviousBlockId != null &&
    validateStructuralBlockIdRewritePair(
      input.previousToCurrentBlockId,
      input.currentToPreviousBlockId,
      input.previousBlockCount,
      input.currentBlockCount,
    );
  type IdentityPlane = Pick<BlockResumeCheckpointPiece, 'sourceToCurrentBlockId' | 'currentToSourceBlockId'>;
  const composedPlanes = new Map<
    ReadonlyMap<string, string> | null,
    Map<ReadonlyMap<string, string> | null, IdentityPlane>
  >();
  const composeBlockIds = (piece: BlockResumeCheckpointPiece): BlockResumeCheckpointPiece => {
    if (!qualifiedStructuralPair) {
      return composeCheckpointPieceBlockIds(piece, input.previousToCurrentBlockId, input.currentToPreviousBlockId);
    }
    let byReverse = composedPlanes.get(piece.sourceToCurrentBlockId);
    if (!byReverse) {
      byReverse = new Map();
      composedPlanes.set(piece.sourceToCurrentBlockId, byReverse);
    }
    let plane = byReverse.get(piece.currentToSourceBlockId);
    if (!plane) {
      plane = {
        sourceToCurrentBlockId: composeBlockIdRewrites(piece.sourceToCurrentBlockId, input.previousToCurrentBlockId),
        currentToSourceBlockId: composeBlockIdRewrites(input.currentToPreviousBlockId, piece.currentToSourceBlockId),
      };
      byReverse.set(piece.currentToSourceBlockId, plane);
    }
    return { ...piece, ...plane };
  };
  const priorPieces = splicedCheckpointPieces.get(input.previous as object) ?? [
    {
      source: input.previous,
      sourcePageStart: 0,
      sourcePageEnd: Number.POSITIVE_INFINITY,
      pageIndexDelta: 0,
      maxPrefixFragmentCount: null,
      sourceToCurrentBlockId: null,
      currentToSourceBlockId: null,
      excludedSourceBlockIds: null,
      positionTransforms: null,
    } satisfies BlockResumeCheckpointPiece,
  ];
  const previousSuffixStartBlockId =
    input.suffixStartBlockId == null
      ? null
      : (input.currentToPreviousBlockId?.get(input.suffixStartBlockId) ?? input.suffixStartBlockId);
  const previousSuffixStart =
    previousSuffixStartBlockId == null ? null : (input.previous.get(previousSuffixStartBlockId) ?? null);
  const preferPreviousSuffixStart =
    previousSuffixStart != null &&
    (previousSuffixStart.pageIndex < input.checkpointPageIndex ||
      (previousSuffixStart.pageIndex === input.checkpointPageIndex &&
        input.checkpointPagePrefixFragmentCount != null &&
        Number.isInteger(previousSuffixStart.prefixFragmentCount) &&
        previousSuffixStart.prefixFragmentCount <= input.checkpointPagePrefixFragmentCount));
  const localPiece: BlockResumeCheckpointPiece = {
    source: input.local,
    sourcePageStart: 0,
    sourcePageEnd: input.relaidPageCount,
    pageIndexDelta: input.checkpointPageIndex,
    maxPrefixFragmentCount: null,
    sourceToCurrentBlockId: null,
    currentToSourceBlockId: null,
    excludedSourceBlockIds:
      preferPreviousSuffixStart && input.suffixStartBlockId ? new Set([input.suffixStartBlockId]) : null,
    positionTransforms: null,
  };
  const retainedPieces: BlockResumeCheckpointPiece[] = [];
  for (const priorPiece of priorPieces) {
    const prefix = clipCheckpointPiece(priorPiece, Number.NEGATIVE_INFINITY, input.checkpointPageIndex);
    if (prefix) {
      retainedPieces.push(composeBlockIds(prefix));
    }
    if (input.checkpointPagePrefixFragmentCount != null) {
      const checkpointPrefix = clipCheckpointPiece(
        priorPiece,
        input.checkpointPageIndex,
        input.checkpointPageIndex + 1,
        input.checkpointPagePrefixFragmentCount,
      );
      if (checkpointPrefix) {
        retainedPieces.push(composeBlockIds(checkpointPrefix));
      }
    }
    const tail = clipCheckpointPiece(priorPiece, input.sourceTailStartPageIndex, Number.POSITIVE_INFINITY);
    if (tail) {
      retainedPieces.push(
        composeBlockIds({
          ...tail,
          pageIndexDelta: tail.pageIndexDelta + input.pageIndexDelta,
          positionTransforms: appendCheckpointPositionTransforms(tail.positionTransforms, input.positionTransforms),
        }),
      );
    }
  }
  return new SplicedBlockResumeCheckpointMap(coalesceCheckpointPieces([localPiece, ...retainedPieces]));
}

export function __test_only_splicedCheckpointStats(
  map: ReadonlyMap<string, LayoutBlockResumeCheckpoint> | undefined,
): { pieceCount: number; sourceCount: number; maximumTransformTreeDepth: number } | null {
  if (!map) return null;
  const pieces = splicedCheckpointPieces.get(map as object);
  if (!pieces) return null;
  const depth = (node: CheckpointPositionTransformNode | undefined): number =>
    node ? 1 + Math.max(depth(node.left), depth(node.right)) : 0;
  return {
    pieceCount: pieces.length,
    sourceCount: new Set(pieces.map((piece) => piece.source)).size,
    maximumTransformTreeDepth: Math.max(0, ...pieces.map((piece) => depth(piece.positionTransforms?.root))),
  };
}

interface LazyPageSegment {
  targetStart: number;
  length: number;
  sourcePages: Page[];
  sourceStart: number;
  positionDelta: number;
  positionTransforms: CheckpointPositionTransformLedger | null;
  pageIndexDelta: number;
  sectionPageNumberDeltas: ReadonlyMap<number, number> | null;
  displayPageNumberTransforms: readonly IncrementalDisplayPageNumberTransform[] | null;
  blockIdRewrites: ReadonlyMap<string, string> | null;
  coupledFootnoteCertificateOwner: FootnoteCertificateOwner | null;
  ensureEmptyFootnoteMetadata: boolean;
}

interface LazyPageSequence {
  segments: readonly LazyPageSegment[];
  cache: Map<number, Page>;
}

const lazyPageSequences = new WeakMap<Page[], LazyPageSequence>();
const guardedPageSources = new WeakMap<
  Page[],
  {
    sourcePages: Page[];
    cache: ReadonlyMap<number, Page>;
    adoption: IncrementalLayoutTailAdoption;
  }
>();

export type LayoutPageGeometry = Pick<Page, 'size' | 'margins' | 'sectionIndex'>;

function pageSegmentRequiresClone(segment: LazyPageSegment): boolean {
  return (
    segment.positionDelta !== 0 ||
    segment.positionTransforms != null ||
    segment.pageIndexDelta !== 0 ||
    (segment.sectionPageNumberDeltas?.size ?? 0) > 0 ||
    segment.displayPageNumberTransforms != null ||
    hasBlockIdRewrites(segment.blockIdRewrites) ||
    segment.coupledFootnoteCertificateOwner != null ||
    segment.ensureEmptyFootnoteMetadata
  );
}

/** Internal live identity readback; every fragment remains visible to ownership validation. */
export function* readLayoutPageFragmentBlockIds(pages: Page[], pageIndex: number): IterableIterator<string> {
  if (!Number.isSafeInteger(pageIndex) || pageIndex < 0 || pageIndex >= pages.length)
    throw new RangeError(`Layout page index ${pageIndex} is out of range.`);
  const transforms: { rewrites: ReadonlyMap<string, string> | null; pageIndexDelta: number }[] = [];
  let sourcePages = pages;
  let sourceIndex = pageIndex;
  let page: Page | undefined;
  while (!page) {
    const guard = guardedPageSources.get(sourcePages);
    if (guard) {
      page = guard.cache.get(sourceIndex);
      if (!page) {
        if (sourceIndex >= guard.adoption.startPageIndex && sourceIndex < guard.adoption.endPageIndexExclusive)
          transforms.push({
            rewrites: guard.adoption.blockIdRewrites ?? null,
            pageIndexDelta: guard.adoption.pageIndexDelta,
          });
        sourcePages = guard.sourcePages;
      }
      continue;
    }
    const sequence = lazyPageSequences.get(sourcePages);
    if (!sequence) {
      page = sourcePages[sourceIndex];
      break;
    }
    page = sequence.cache.get(sourceIndex);
    if (page) break;
    let low = 0,
      high = sequence.segments.length - 1;
    let segment: LazyPageSegment | undefined;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const candidate = sequence.segments[middle]!;
      if (sourceIndex < candidate.targetStart) high = middle - 1;
      else if (sourceIndex >= candidate.targetStart + candidate.length) low = middle + 1;
      else {
        segment = candidate;
        break;
      }
    }
    if (!segment) throw new RangeError(`Layout page index ${pageIndex} is out of range.`);
    if (pageSegmentRequiresClone(segment))
      transforms.push({ rewrites: segment.blockIdRewrites, pageIndexDelta: segment.pageIndexDelta });
    sourceIndex = segment.sourceStart + sourceIndex - segment.targetStart;
    sourcePages = segment.sourcePages;
  }
  if (!page) throw new RangeError(`Layout page index ${pageIndex} is out of range.`);
  const descriptor = Object.getOwnPropertyDescriptor(page, 'fragments');
  const fragments = descriptor && 'value' in descriptor ? (descriptor.value as Fragment[]) : undefined;
  const prototype = Object.getPrototypeOf(page);
  let simple =
    (prototype === Object.prototype || prototype === null) &&
    descriptor?.enumerable === true &&
    Array.isArray(fragments) &&
    Object.getPrototypeOf(fragments) === Array.prototype &&
    !Object.getOwnPropertyDescriptor(fragments, Symbol.iterator) &&
    fragments[Symbol.iterator] === Array.prototype[Symbol.iterator];
  if (simple)
    for (let index = 0; index < fragments!.length; index++) {
      const fragment = Object.getOwnPropertyDescriptor(fragments, String(index));
      const value = fragment && 'value' in fragment ? fragment.value : null;
      const id = value && Object.getOwnPropertyDescriptor(value, 'blockId');
      if (
        !fragment ||
        !('value' in fragment) ||
        !value ||
        (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) ||
        !id ||
        !('value' in id) ||
        !id.enumerable ||
        typeof id.value !== 'string'
      ) {
        simple = false;
        break;
      }
    }
  if (!simple) {
    const current = pages[pageIndex]!.fragments;
    const length = current.length;
    for (let index = 0; index < length; index++) if (index in current) yield current[index]!.blockId;
    return;
  }
  for (const fragment of fragments!) {
    let id = fragment.blockId;
    for (let index = transforms.length - 1; index >= 0; index--) {
      const transform = transforms[index]!;
      id = rebasePageScopedFootnoteSeparatorId(transform.rewrites?.get(id) ?? id, transform.pageIndexDelta);
    }
    yield id;
  }
}

/** Read canonical page boxes without materializing retained PM or fragment transforms. */
export function readLayoutPageGeometry(pages: Page[], pageIndex: number): LayoutPageGeometry {
  if (!Number.isSafeInteger(pageIndex) || pageIndex < 0 || pageIndex >= pages.length) {
    throw new RangeError(`Layout page index ${pageIndex} is out of range.`);
  }
  let sourcePages = pages;
  let sourceIndex = pageIndex;
  let page: Page | undefined;
  while (!page) {
    const guard = guardedPageSources.get(sourcePages);
    if (guard) {
      page = guard.cache.get(sourceIndex);
      if (!page) sourcePages = guard.sourcePages;
      continue;
    }
    const sequence = lazyPageSequences.get(sourcePages);
    if (!sequence) {
      page = sourcePages[sourceIndex];
      if (!page) throw new RangeError(`Layout page index ${pageIndex} is out of range.`);
      break;
    }
    page = sequence.cache.get(sourceIndex);
    if (page) break;
    let low = 0;
    let high = sequence.segments.length - 1;
    let segment: LazyPageSegment | undefined;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const candidate = sequence.segments[middle]!;
      if (sourceIndex < candidate.targetStart) high = middle - 1;
      else if (sourceIndex >= candidate.targetStart + candidate.length) low = middle + 1;
      else {
        segment = candidate;
        break;
      }
    }
    if (!segment) throw new RangeError(`Layout page index ${pageIndex} is out of range.`);
    sourceIndex = segment.sourceStart + sourceIndex - segment.targetStart;
    sourcePages = segment.sourcePages;
  }
  return {
    size: page.size ? { ...page.size } : undefined,
    margins: page.margins ? { ...page.margins } : undefined,
    sectionIndex: page.sectionIndex,
  };
}

export function __test_only_pageSequenceMaterializationCount(pages: Page[]): number {
  const seen = new Set<Page[]>();
  const pending = [pages];
  let count = 0;
  while (pending.length) {
    const current = pending.pop()!;
    if (seen.has(current)) continue;
    seen.add(current);
    const guard = guardedPageSources.get(current);
    if (guard) {
      count += guard.cache.size;
      pending.push(guard.sourcePages);
    }
    const sequence = lazyPageSequences.get(current);
    if (sequence) {
      count += sequence.cache.size;
      for (const segment of sequence.segments) pending.push(segment.sourcePages);
    }
  }
  return count;
}

function createSplicedPageSequence(input: {
  previousPages: Page[];
  prefixPageCount: number;
  relaidPages: Page[];
  relaidPageCount: number;
  sourceTailStartPageIndex: number;
}): Page[] {
  const segments: LazyPageSegment[] = [];
  appendPageSequenceSlice(segments, input.previousPages, 0, input.prefixPageCount);
  appendPageSequenceSlice(segments, input.relaidPages, 0, input.relaidPageCount);
  appendPageSequenceSlice(segments, input.previousPages, input.sourceTailStartPageIndex, input.previousPages.length);
  return createLazyPageSequence(segments);
}

function appendPageSequenceSlice(
  target: LazyPageSegment[],
  sourcePages: Page[],
  sourceStart: number,
  sourceEnd: number,
): void {
  if (sourceEnd <= sourceStart) return;
  const descriptor = lazyPageSequences.get(sourcePages);
  if (!descriptor) {
    target.push({
      targetStart: pageSegmentLength(target),
      length: sourceEnd - sourceStart,
      sourcePages,
      sourceStart,
      positionDelta: 0,
      positionTransforms: null,
      pageIndexDelta: 0,
      sectionPageNumberDeltas: null,
      displayPageNumberTransforms: null,
      blockIdRewrites: null,
      coupledFootnoteCertificateOwner: null,
      ensureEmptyFootnoteMetadata: false,
    });
    return;
  }
  for (const segment of descriptor.segments) {
    const segmentEnd = segment.targetStart + segment.length;
    const overlapStart = Math.max(sourceStart, segment.targetStart);
    const overlapEnd = Math.min(sourceEnd, segmentEnd);
    if (overlapEnd <= overlapStart) continue;
    target.push({
      ...segment,
      targetStart: pageSegmentLength(target),
      length: overlapEnd - overlapStart,
      sourceStart: segment.sourceStart + overlapStart - segment.targetStart,
    });
  }
}

function pageSegmentLength(segments: readonly LazyPageSegment[]): number {
  const last = segments[segments.length - 1];
  return last ? last.targetStart + last.length : 0;
}

function createLazyPageSequence(segments: readonly LazyPageSegment[]): Page[] {
  const length = pageSegmentLength(segments);
  const target: Page[] = [];
  target.length = length;
  const descriptor: LazyPageSequence = { segments, cache: new Map() };
  const readIndex = (property: string | symbol): number | null => {
    if (typeof property !== 'string' || !/^(0|[1-9]\d*)$/.test(property)) return null;
    const index = Number(property);
    return index < length ? index : null;
  };
  const readPage = (index: number): Page => {
    const cached = descriptor.cache.get(index);
    if (cached) return cached;
    let low = 0;
    let high = segments.length - 1;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const segment = segments[middle]!;
      if (index < segment.targetStart) high = middle - 1;
      else if (index >= segment.targetStart + segment.length) low = middle + 1;
      else {
        const sourcePage = segment.sourcePages[segment.sourceStart + index - segment.targetStart];
        if (!sourcePage) throw new RangeError(`Layout page index ${index} is out of range.`);
        const page = pageSegmentRequiresClone(segment)
          ? materializeAdoptedLayoutPage(
              sourcePage,
              segment.positionTransforms,
              segment.pageIndexDelta,
              segment.blockIdRewrites,
              segment.sectionPageNumberDeltas,
              segment.displayPageNumberTransforms,
              segment.positionDelta,
              segment.coupledFootnoteCertificateOwner,
            )
          : sourcePage;
        if (segment.ensureEmptyFootnoteMetadata) {
          page.footnoteReserved = 0;
          page.footnoteLedger = {
            pageIndex: index,
            anchorIds: [],
            mandatorySliceIds: [],
            continuationSliceIds: [],
            extendedSliceIds: [],
            continuationIn: [],
            continuationOut: [],
            mandatoryReservePx: 0,
            preferredReservePx: 0,
            actualBandHeightPx: 0,
            appliedBodyReservePx: 0,
            deadReservePx: 0,
            lastAnchorRenderedLines: 0,
          };
        }
        descriptor.cache.set(index, page);
        return page;
      }
    }
    throw new RangeError(`Layout page index ${index} is out of range.`);
  };
  const pages = new Proxy(target, {
    get(object, property, receiver): unknown {
      const index = readIndex(property);
      return index == null ? Reflect.get(object, property, receiver) : readPage(index);
    },
    has(object, property): boolean {
      return readIndex(property) != null || Reflect.has(object, property);
    },
    getOwnPropertyDescriptor(object, property): PropertyDescriptor | undefined {
      const index = readIndex(property);
      if (index == null) return Reflect.getOwnPropertyDescriptor(object, property);
      return { configurable: true, enumerable: true, writable: false, value: readPage(index) };
    },
    set(): boolean {
      return false;
    },
    defineProperty(): boolean {
      return false;
    },
    deleteProperty(): boolean {
      return false;
    },
  });
  lazyPageSequences.set(pages, descriptor);
  return pages;
}

export function __test_only_lazyPageTransformStats(
  pages: Page[],
): { segmentCount: number; maximumLedgerCount: number; maximumTreeDepth: number } | null {
  const descriptor = lazyPageSequences.get(pages);
  if (!descriptor) return null;
  const depth = (node: CheckpointPositionTransformNode | undefined): number =>
    node ? 1 + Math.max(depth(node.left), depth(node.right)) : 0;
  return {
    segmentCount: descriptor.segments.length,
    maximumLedgerCount: Math.max(0, ...descriptor.segments.map((segment) => segment.positionTransforms?.count ?? 0)),
    maximumTreeDepth: Math.max(0, ...descriptor.segments.map((segment) => depth(segment.positionTransforms?.root))),
  };
}

const composedBlockIdRewriteMaps = new WeakSet<ReadonlyMap<string, string>>();

class ComposedBlockIdRewriteMap extends Map<string, string> {
  readonly #existing: ReadonlyMap<string, string>;
  readonly #next: ReadonlyMap<string, string>;
  #materialized: Map<string, string> | null = null;

  constructor(existing: ReadonlyMap<string, string>, next: ReadonlyMap<string, string>) {
    super();
    this.#existing = existing;
    this.#next = next;
    composedBlockIdRewriteMaps.add(this);
  }

  override get(sourceId: string): string | undefined {
    const intermediate = this.#existing.get(sourceId) ?? sourceId;
    const current = this.#next.get(intermediate) ?? intermediate;
    return current === sourceId ? undefined : current;
  }

  override has(sourceId: string): boolean {
    return this.get(sourceId) != null;
  }

  #materialize(): Map<string, string> {
    if (this.#materialized) return this.#materialized;
    const result = new Map<string, string>();
    for (const sourceId of this.#existing.keys()) {
      const currentId = this.get(sourceId);
      if (currentId != null) result.set(sourceId, currentId);
    }
    for (const sourceId of this.#next.keys()) {
      if (result.has(sourceId)) continue;
      const currentId = this.get(sourceId);
      if (currentId != null) result.set(sourceId, currentId);
    }
    this.#materialized = result;
    return result;
  }

  override get size(): number {
    return this.#materialize().size;
  }

  override entries(): MapIterator<[string, string]> {
    return this.#materialize().entries();
  }

  override [Symbol.iterator](): MapIterator<[string, string]> {
    return this.entries();
  }

  override keys(): MapIterator<string> {
    return this.#materialize().keys();
  }

  override values(): MapIterator<string> {
    return this.#materialize().values();
  }

  override forEach(
    callbackfn: (value: string, key: string, map: Map<string, string>) => void,
    thisArg?: unknown,
  ): void {
    for (const [key, value] of this.#materialize()) callbackfn.call(thisArg, value, key, this);
  }

  override set(): this {
    throw new Error('composed block-id rewrites are immutable');
  }

  override delete(): boolean {
    throw new Error('composed block-id rewrites are immutable');
  }

  override clear(): void {
    throw new Error('composed block-id rewrites are immutable');
  }
}

function hasBlockIdRewrites(rewrites: ReadonlyMap<string, string> | null): boolean {
  return rewrites != null && (composedBlockIdRewriteMaps.has(rewrites) || rewrites.size > 0);
}

function composeBlockIdRewrites(
  existing: ReadonlyMap<string, string> | null,
  next: ReadonlyMap<string, string> | null,
): ReadonlyMap<string, string> | null {
  if (!hasBlockIdRewrites(existing)) return hasBlockIdRewrites(next) ? next : null;
  if (!hasBlockIdRewrites(next)) return existing;
  const existingRewrites = existing!;
  const nextRewrites = next!;
  if (
    composedBlockIdRewriteMaps.has(existingRewrites) ||
    composedBlockIdRewriteMaps.has(nextRewrites) ||
    readStructuralBlockIdRewriteDescriptor(existingRewrites) != null ||
    readStructuralBlockIdRewriteDescriptor(nextRewrites) != null
  ) {
    return new ComposedBlockIdRewriteMap(existingRewrites, nextRewrites);
  }
  const result = new Map<string, string>();
  for (const [sourceId, currentId] of existingRewrites) {
    const rewritten = nextRewrites.get(currentId) ?? currentId;
    if (rewritten !== sourceId) result.set(sourceId, rewritten);
  }
  for (const [sourceId, currentId] of nextRewrites) {
    if (!result.has(sourceId) && sourceId !== currentId) result.set(sourceId, currentId);
  }
  return result.size > 0 ? result : null;
}

function composeSectionPageNumberDeltas(
  existing: ReadonlyMap<number, number> | null,
  transform: IncrementalSectionPageNumberTransform | null,
): ReadonlyMap<number, number> | null {
  if (!transform || transform.delta === 0) return existing;
  const composed = new Map(existing ?? []);
  const delta = (composed.get(transform.sectionIndex) ?? 0) + transform.delta;
  if (delta === 0) composed.delete(transform.sectionIndex);
  else composed.set(transform.sectionIndex, delta);
  return composed.size > 0 ? composed : null;
}

function composeDisplayPageNumberTransforms(
  existing: readonly IncrementalDisplayPageNumberTransform[] | null,
  transform: IncrementalDisplayPageNumberTransform | null | undefined,
): readonly IncrementalDisplayPageNumberTransform[] | null {
  if (!transform) return existing;
  const composed = new Map<string, IncrementalDisplayPageNumberTransform>();
  for (const current of existing ?? []) {
    composed.set(`${current.startSectionIndex}:${current.endSectionIndexExclusive}`, current);
  }
  const key = `${transform.startSectionIndex}:${transform.endSectionIndexExclusive}`;
  const delta = (composed.get(key)?.delta ?? 0) + transform.delta;
  if (delta === 0) composed.delete(key);
  else composed.set(key, { ...transform, delta });
  return [...composed.values()];
}

function addAdoptionTransform(pages: Page[], adoption: IncrementalLayoutTailAdoption): Page[] {
  const source = lazyPageSequences.get(pages);
  if (!source) return pages;
  const coupledFootnoteCertificateOwner = shiftedCoupledFootnoteTailOwners.get(adoption) ?? null;
  const transformed: LazyPageSegment[] = [];
  const appendRange = (segment: LazyPageSegment, start: number, end: number, adopt: boolean): void => {
    if (end <= start) return;
    transformed.push({
      ...segment,
      targetStart: pageSegmentLength(transformed),
      length: end - start,
      sourceStart: segment.sourceStart + start - segment.targetStart,
      positionDelta: segment.positionDelta,
      positionTransforms: adopt
        ? appendCheckpointPositionTransforms(segment.positionTransforms, adoption.positionTransforms)
        : segment.positionTransforms,
      pageIndexDelta: segment.pageIndexDelta + (adopt ? adoption.pageIndexDelta : 0),
      sectionPageNumberDeltas: adopt
        ? composeSectionPageNumberDeltas(segment.sectionPageNumberDeltas, adoption.sectionPageNumberTransform)
        : segment.sectionPageNumberDeltas,
      displayPageNumberTransforms: adopt
        ? composeDisplayPageNumberTransforms(segment.displayPageNumberTransforms, adoption.displayPageNumberTransform)
        : segment.displayPageNumberTransforms,
      blockIdRewrites: adopt
        ? composeBlockIdRewrites(segment.blockIdRewrites, adoption.blockIdRewrites ?? null)
        : segment.blockIdRewrites,
      coupledFootnoteCertificateOwner:
        adopt && coupledFootnoteCertificateOwner
          ? coupledFootnoteCertificateOwner
          : segment.coupledFootnoteCertificateOwner,
    });
  };
  for (const segment of source.segments) {
    const start = segment.targetStart;
    const end = start + segment.length;
    appendRange(segment, start, Math.min(end, adoption.startPageIndex), false);
    appendRange(segment, Math.max(start, adoption.startPageIndex), Math.min(end, adoption.endPageIndexExclusive), true);
    appendRange(segment, Math.max(start, adoption.endPageIndexExclusive), end, false);
  }
  return createLazyPageSequence(transformed);
}

function ensureEmptyFootnoteMetadataOutsideFinalizedPages(
  pages: Page[],
  finalizedPageIndexes: ReadonlySet<number>,
): Page[] {
  const source = lazyPageSequences.get(pages);
  if (!source) return pages;
  const transformed: LazyPageSegment[] = [];
  const appendRange = (segment: LazyPageSegment, start: number, end: number, ensureEmpty: boolean): void => {
    if (end <= start) return;
    transformed.push({
      ...segment,
      targetStart: pageSegmentLength(transformed),
      length: end - start,
      sourceStart: segment.sourceStart + start - segment.targetStart,
      ensureEmptyFootnoteMetadata: ensureEmpty || segment.ensureEmptyFootnoteMetadata,
    });
  };
  const finalized = [...finalizedPageIndexes]
    .filter((pageIndex) => Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < pages.length)
    .sort((left, right) => left - right);
  for (const segment of source.segments) {
    const segmentStart = segment.targetStart;
    const segmentEnd = segmentStart + segment.length;
    let cursor = segmentStart;
    for (const pageIndex of finalized) {
      if (pageIndex < cursor || pageIndex >= segmentEnd) continue;
      appendRange(segment, cursor, pageIndex, true);
      appendRange(segment, pageIndex, pageIndex + 1, false);
      cursor = pageIndex + 1;
    }
    appendRange(segment, cursor, segmentEnd, true);
  }
  return createLazyPageSequence(transformed);
}

function guardAdoptedLayoutPages(
  layout: Layout,
  adoption: IncrementalLayoutTailAdoption,
  numberingContext: NumberingContext | null = null,
): Layout {
  const transformedSequence = numberingContext == null ? addAdoptionTransform(layout.pages, adoption) : layout.pages;
  if (transformedSequence !== layout.pages) return { ...layout, pages: transformedSequence };
  const sourcePages = layout.pages;
  const materializedPages = new Map<number, Page>();
  const sectionPageNumberDeltas = composeSectionPageNumberDeltas(null, adoption.sectionPageNumberTransform);
  const displayPageNumberTransforms = composeDisplayPageNumberTransforms(null, adoption.displayPageNumberTransform);
  const coupledFootnoteCertificateOwner = shiftedCoupledFootnoteTailOwners.get(adoption) ?? null;
  const readPageIndex = (property: string | symbol): number | null => {
    if (typeof property !== 'string' || !/^(0|[1-9]\d*)$/.test(property)) return null;
    const pageIndex = Number(property);
    return pageIndex < sourcePages.length ? pageIndex : null;
  };
  const materializePage = (pageIndex: number): Page => {
    const sourcePage = sourcePages[pageIndex];
    if (!sourcePage) throw new RangeError(`Layout page index ${pageIndex} is out of range.`);
    if (pageIndex < adoption.startPageIndex || pageIndex >= adoption.endPageIndexExclusive) return sourcePage;
    const cached = materializedPages.get(pageIndex);
    if (cached) return cached;
    const currentPage = materializeAdoptedLayoutPage(
      sourcePage,
      adoption.positionTransforms,
      adoption.pageIndexDelta,
      adoption.blockIdRewrites ?? null,
      sectionPageNumberDeltas,
      displayPageNumberTransforms,
      0,
      coupledFootnoteCertificateOwner,
    );
    const displayInfo = numberingContext?.displayPages[pageIndex];
    if (displayInfo) {
      currentPage.number = pageIndex + 1;
      currentPage.numberText = displayInfo.displayText;
      currentPage.displayNumber = displayInfo.displayNumber;
      currentPage.pageNumberFormat = displayInfo.pageFormat;
      currentPage.pageNumberChapterText = displayInfo.chapterNumberText;
      currentPage.pageNumberChapterSeparator = displayInfo.chapterSeparator;
    }
    materializedPages.set(pageIndex, currentPage);
    return currentPage;
  };
  const pages = new Proxy(sourcePages, {
    get(target, property, receiver): unknown {
      const pageIndex = readPageIndex(property);
      if (pageIndex != null) return materializePage(pageIndex);
      return Reflect.get(target, property, receiver);
    },
    getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
      const pageIndex = readPageIndex(property);
      if (pageIndex == null) return Reflect.getOwnPropertyDescriptor(target, property);
      return {
        configurable: true,
        enumerable: true,
        writable: false,
        value: materializePage(pageIndex),
      };
    },
    set(): boolean {
      return false;
    },
    defineProperty(): boolean {
      return false;
    },
    deleteProperty(): boolean {
      return false;
    },
  }) as Page[];
  guardedPageSources.set(pages, { sourcePages, cache: materializedPages, adoption });
  return { ...layout, pages };
}

function rebasePageScopedFootnoteSeparatorId(value: string, pageIndexDelta: number): string {
  if (pageIndexDelta === 0) return value;
  const match = /^(footnote-(?:continuation-)?separator-page-)(\d+)(-col-\d+)$/.exec(value);
  if (!match) return value;
  const pageNumber = Number(match[2]) + pageIndexDelta;
  return Number.isSafeInteger(pageNumber) && pageNumber >= 1 ? `${match[1]}${pageNumber}${match[3]}` : value;
}

function rebaseRetainedCoupledExtraPlaneForTail(
  retained: CoupledFootnoteRetainedState,
  reuse: IncrementalLayoutReuseSummary,
): { blocks: FlowBlock[]; measures: Measure[]; indexById: ReadonlyMap<string, number> } {
  const adoption = reuse.tailAdoption;
  if (!adoption || adoption.pageIndexDelta === 0) {
    return {
      blocks: retained.extraBlocks,
      measures: retained.extraMeasures,
      indexById: retained.extraIndexById,
    };
  }
  const relaidSourceStart = reuse.checkpointPageIndex ?? adoption.sourcePageStartIndex;
  const blocks: FlowBlock[] = [];
  const measures: Measure[] = [];
  const indexById = new Map<string, number>();
  retained.extraBlocks.forEach((block, sourceIndex) => {
    const separator = /^(?:footnote-(?:continuation-)?separator-page-)(\d+)-col-\d+$/.exec(block.id);
    const sourcePageIndex = separator ? Number(separator[1]) - 1 : null;
    if (
      sourcePageIndex != null &&
      sourcePageIndex >= relaidSourceStart &&
      sourcePageIndex < adoption.sourcePageStartIndex
    ) {
      return;
    }
    const id =
      sourcePageIndex != null &&
      sourcePageIndex >= adoption.sourcePageStartIndex &&
      sourcePageIndex < adoption.sourcePageEndIndexExclusive
        ? rebasePageScopedFootnoteSeparatorId(block.id, adoption.pageIndexDelta)
        : block.id;
    const targetIndex = blocks.length;
    blocks.push(id === block.id ? block : { ...block, id });
    measures.push(retained.extraMeasures[sourceIndex]!);
    indexById.set(id, targetIndex);
  });
  return { blocks, measures, indexById };
}

function materializeAdoptedLayoutPage(
  sourcePage: Page,
  transforms: readonly LayoutPositionTransform[] | CheckpointPositionTransformLedger | null,
  pageIndexDelta: number,
  blockIdRewrites: ReadonlyMap<string, string> | null = null,
  sectionPageNumberDeltas: ReadonlyMap<number, number> | null = null,
  displayPageNumberTransforms: readonly IncrementalDisplayPageNumberTransform[] | null = null,
  positionDelta = 0,
  coupledFootnoteCertificateOwner: FootnoteCertificateOwner | null = null,
): Page {
  const transformPosition = (value: number): number => {
    const shifted = value + positionDelta;
    return transforms == null
      ? shifted
      : Array.isArray(transforms)
        ? applyPositionTransforms(shifted, transforms)
        : applyCheckpointPositionTransforms(shifted, transforms as CheckpointPositionTransformLedger);
  };
  const seen = new WeakMap<object, unknown>();
  const clone = (value: unknown, key?: string, parentKey?: string): unknown => {
    if ((key === 'pmStart' || key === 'pmEnd') && typeof value === 'number') {
      return transformPosition(value);
    }
    if (parentKey === 'pmRange' && (key === 'from' || key === 'to') && typeof value === 'number') {
      return transformPosition(value);
    }
    if (key === 'blockId' && typeof value === 'string') {
      return rebasePageScopedFootnoteSeparatorId(blockIdRewrites?.get(value) ?? value, pageIndexDelta);
    }
    if (key === 'id' && typeof value === 'string') {
      return rebasePageScopedFootnoteSeparatorId(value, pageIndexDelta);
    }
    if (key === 'pageIndex' && typeof value === 'number') return value + pageIndexDelta;
    if (value == null || typeof value !== 'object') return value;
    const existing = seen.get(value);
    if (existing) return existing;
    if (Array.isArray(value)) {
      const array: unknown[] = [];
      seen.set(value, array);
      for (const entry of value) array.push(clone(entry, undefined, key));
      return array;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return value;
    const object: Record<string, unknown> = {};
    seen.set(value, object);
    for (const [entryKey, entryValue] of Object.entries(value as Record<string, unknown>)) {
      object[entryKey] = clone(entryValue, entryKey, key);
    }
    return object;
  };

  const page = clone(sourcePage) as Page;
  page.number += pageIndexDelta;
  if (coupledFootnoteCertificateOwner) {
    rebaseFootnotePageCertificate(sourcePage, page, pageIndexDelta, coupledFootnoteCertificateOwner);
  } else {
    transferFootnotePageCertificate(sourcePage, page, pageIndexDelta);
  }
  const sectionPageNumberDelta = sectionPageNumberDeltas?.get(page.sectionIndex ?? 0) ?? 0;
  if (sectionPageNumberDelta !== 0 && page.sectionPageNumber != null) {
    page.sectionPageNumber += sectionPageNumberDelta;
  }
  const pageSectionIndex = page.sectionIndex ?? 0;
  const displayPageNumberDelta =
    displayPageNumberTransforms == null
      ? pageIndexDelta
      : displayPageNumberTransforms.reduce(
          (delta, transform) =>
            pageSectionIndex >= transform.startSectionIndex && pageSectionIndex < transform.endSectionIndexExclusive
              ? delta + transform.delta
              : delta,
          0,
        );
  if (page.displayNumber != null) page.displayNumber += displayPageNumberDelta;
  if (page.effectivePageNumber != null) page.effectivePageNumber += displayPageNumberDelta;
  if (page.numberText != null && /^\d+$/.test(page.numberText)) {
    page.numberText = String(Number(page.numberText) + displayPageNumberDelta);
  }
  return page;
}

function haveExactUniqueIdSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const leftSet = new Set(left);
  if (leftSet.size !== left.length) return false;
  for (const id of right) {
    if (!leftSet.has(id)) return false;
  }
  return new Set(right).size === right.length;
}

function validateIncrementalPaginationProof(proof: IncrementalPaginationProof): string | null {
  const runtimeProof = proof as IncrementalPaginationProof & {
    globalDependenciesAbsent?: boolean;
    globalDependenciesFencedByDocumentStart?: boolean;
    globalDependenciesFencedByPageCheckpoint?: boolean;
    multiColumnSectionsProvedNonBalanceable?: boolean;
    admittedDependencyClasses?: unknown;
    pageReferencesAbsent?: boolean;
    crossReferencesAbsent?: boolean;
    pageReferenceDependencyClosure?: unknown;
    localKeepDependencyClosure?: unknown;
    nonFlowingPageRelativeAnchorDependency?: unknown;
    pageRelativeAnchorsScopedBoundary?: unknown;
    vAlignSectionsBoundaryBlockId?: unknown;
    vAlignSectionsReplayThroughBoundary?: unknown;
  };
  const balanceableSectionsAdmissible =
    (proof as { multiColumnSectionsProvedNonBalanceable?: boolean }).multiColumnSectionsProvedNonBalanceable === true ||
    (typeof (proof as { balanceableSectionsBoundaryBlockId?: unknown }).balanceableSectionsBoundaryBlockId ===
      'string' &&
      ((proof as { balanceableSectionsBoundaryBlockId?: string }).balanceableSectionsBoundaryBlockId?.length ?? 0) > 0);
  const dependencyProfileValid =
    proof.profile === 'single-section-local-text'
      ? runtimeProof.globalDependenciesAbsent === true && runtimeProof.globalDependenciesFencedByDocumentStart !== true
      : proof.profile === 'document-start-local-text'
        ? runtimeProof.globalDependenciesAbsent === false &&
          runtimeProof.globalDependenciesFencedByDocumentStart === true &&
          balanceableSectionsAdmissible
        : proof.profile === 'page-checkpoint-local-text'
          ? runtimeProof.globalDependenciesAbsent === false &&
            runtimeProof.globalDependenciesFencedByPageCheckpoint === true &&
            areValidPageCheckpointDependencyClasses(runtimeProof.admittedDependencyClasses) &&
            hasValidKeepCheckpointClosure(
              runtimeProof.admittedDependencyClasses,
              runtimeProof.localKeepDependencyClosure,
            ) &&
            balanceableSectionsAdmissible
          : false;
  const crossReferenceDependencyIsMaterialized =
    runtimeProof.crossReferencesAbsent === false &&
    (proof.profile === 'document-start-local-text' ||
      (proof.profile === 'page-checkpoint-local-text' && proof.admittedDependencyClasses.includes('cross-references')));
  if (
    !dependencyProfileValid ||
    proof.blockIdsUnchanged !== true ||
    proof.blockIdsUnique !== true ||
    proof.renderInputsUnchanged !== true ||
    (runtimeProof.crossReferencesAbsent === false && !crossReferenceDependencyIsMaterialized) ||
    !hasValidPageReferenceClosure(
      proof.profile,
      runtimeProof.pageReferencesAbsent,
      runtimeProof.admittedDependencyClasses,
      runtimeProof.pageReferenceDependencyClosure,
    ) ||
    !hasCoherentNonFlowingPageRelativeAnchorProof(
      runtimeProof.admittedDependencyClasses,
      runtimeProof.nonFlowingPageRelativeAnchorDependency,
    ) ||
    !hasCoherentPageRelativeAnchorScopedBoundary(runtimeProof) ||
    !hasCoherentVAlignScopedBoundary(runtimeProof)
  ) {
    return 'dependency-proof-invalid';
  }
  return null;
}

function hasCoherentVAlignScopedBoundary(proof: {
  profile?: unknown;
  vAlignSectionsBoundaryBlockId?: unknown;
  vAlignSectionsReplayThroughBoundary?: unknown;
}): boolean {
  const boundary = proof.vAlignSectionsBoundaryBlockId;
  const replayThroughBoundary = proof.vAlignSectionsReplayThroughBoundary;
  if (boundary == null) return replayThroughBoundary == null;
  return (
    (proof.profile === 'document-start-local-text' || proof.profile === 'page-checkpoint-local-text') &&
    typeof boundary === 'string' &&
    boundary.length > 0 &&
    (replayThroughBoundary == null || replayThroughBoundary === true)
  );
}

function hasCoherentNonFlowingPageRelativeAnchorProof(classes: unknown, proof: unknown): boolean {
  const admitted = Array.isArray(classes) && classes.includes('non-flowing-page-relative-body-anchors');
  if (!admitted) return proof == null;
  return isValidNonFlowingPageRelativeAnchorDependencyProof(proof);
}

function hasCoherentPageRelativeAnchorScopedBoundary(proof: {
  profile?: unknown;
  admittedDependencyClasses?: unknown;
  nonFlowingPageRelativeAnchorDependency?: unknown;
  pageRelativeAnchorsScopedBoundary?: unknown;
}): boolean {
  const boundary = proof.pageRelativeAnchorsScopedBoundary;
  if (boundary == null) return true;
  if (proof.profile !== 'document-start-local-text' && proof.profile !== 'page-checkpoint-local-text') {
    return false;
  }
  const record = boundary as { blockId?: unknown; side?: unknown };
  if (
    typeof record.blockId !== 'string' ||
    record.blockId.length === 0 ||
    (record.side !== 'anchors-before-dirty' && record.side !== 'anchors-after-dirty')
  ) {
    return false;
  }
  if (proof.nonFlowingPageRelativeAnchorDependency != null) return false;
  return !(
    Array.isArray(proof.admittedDependencyClasses) &&
    proof.admittedDependencyClasses.includes('non-flowing-page-relative-body-anchors')
  );
}

function validateNonFlowingPageRelativeAnchorDependency(input: {
  proof: IncrementalPaginationProof | null | undefined;
  previousLayout: Layout;
  blocks: readonly FlowBlock[];
  currentBlockIndexById: ReadonlyMap<string, number> | null | undefined;
  previousBlockPageIndex: ReadonlyMap<string, { firstPage: number; lastPage: number }> | null | undefined;
  blockIdRewrites: IncrementalLayoutReuseOptions['blockIdRewrites'];
  dirtyBlockIds: readonly string[];
}): string | null {
  if (input.proof?.profile !== 'page-checkpoint-local-text') return null;
  const classes = input.proof.admittedDependencyClasses;
  const admitted = classes.includes('non-flowing-page-relative-body-anchors');
  const dependency = input.proof.nonFlowingPageRelativeAnchorDependency;
  if (!admitted) return dependency == null ? null : 'page-relative-anchor-class-missing';
  if (!dependency || dependency.sourceLayoutEpoch !== input.previousLayout.layoutEpoch) {
    return 'page-relative-anchor-epoch-mismatch';
  }
  if (!input.currentBlockIndexById || !input.previousBlockPageIndex) {
    return 'page-relative-anchor-index-missing';
  }
  const dirty = new Set(input.dirtyBlockIds);
  const seen = new Set<string>();
  const previousToCurrent = input.blockIdRewrites?.previousToCurrent;
  const provedAnchorIds = new Set(
    dependency.entries.map((entry) => previousToCurrent?.get(entry.blockId) ?? entry.blockId),
  );
  for (const dirtyBlockId of dirty) {
    const dirtyBlockIndex = input.currentBlockIndexById.get(dirtyBlockId);
    const dirtyBlock = Number.isInteger(dirtyBlockIndex) ? input.blocks[dirtyBlockIndex!] : null;
    const dirtyAnchorBlock = dirtyBlock && 'anchor' in dirtyBlock ? dirtyBlock : null;
    if (
      dirtyAnchorBlock?.anchor?.isAnchored === true &&
      isPageRelativeAnchor(dirtyAnchorBlock) &&
      !provedAnchorIds.has(dirtyBlockId)
    ) {
      return 'page-relative-anchor-inventory-changed';
    }
  }
  for (const entry of dependency.entries) {
    const currentBlockId = previousToCurrent?.get(entry.blockId) ?? entry.blockId;
    const currentCarrierParagraphId = previousToCurrent?.get(entry.carrierParagraphId) ?? entry.carrierParagraphId;
    if (
      typeof entry.blockId !== 'string' ||
      entry.blockId.length === 0 ||
      seen.has(entry.blockId) ||
      dirty.has(currentBlockId) ||
      dirty.has(currentCarrierParagraphId)
    ) {
      return 'page-relative-anchor-inventory-invalid-or-dirty';
    }
    const blockIndex = input.currentBlockIndexById.get(currentBlockId);
    const block = Number.isInteger(blockIndex) ? input.blocks[blockIndex!] : null;
    const anchoredBlock = block?.kind === 'image' || block?.kind === 'drawing' ? block : null;
    const blockKindMatches =
      entry.blockKind === 'image'
        ? anchoredBlock?.kind === 'image'
        : anchoredBlock?.kind === 'drawing' && anchoredBlock.drawingKind === entry.drawingKind;
    if (
      !anchoredBlock ||
      anchoredBlock.id !== currentBlockId ||
      !blockKindMatches ||
      anchoredBlock.anchor?.isAnchored !== true ||
      !isPageRelativeAnchor(anchoredBlock) ||
      anchoredBlock.wrap?.type !== 'None' ||
      (anchoredBlock.attrs as { anchorParagraphId?: unknown } | undefined)?.anchorParagraphId !==
        currentCarrierParagraphId
    ) {
      return 'page-relative-anchor-current-shape-mismatch';
    }
    const pageRange = input.previousBlockPageIndex.get(entry.blockId);
    const sourcePage = input.previousLayout.pages[entry.sourcePageIndex];
    const matchingFragments = sourcePage?.fragments.filter((fragment) => fragment.blockId === entry.blockId) ?? [];
    const sourceFragment = matchingFragments[0];
    const fragmentKindMatches =
      entry.blockKind === 'image'
        ? sourceFragment?.kind === 'image'
        : sourceFragment?.kind === 'drawing' && sourceFragment.drawingKind === entry.drawingKind;
    if (
      !pageRange ||
      pageRange.firstPage !== entry.sourcePageIndex ||
      pageRange.lastPage !== entry.sourcePageIndex ||
      matchingFragments.length !== 1 ||
      !fragmentKindMatches ||
      (sourcePage.sectionIndex ?? 0) !== entry.sectionIndex
    ) {
      return 'page-relative-anchor-source-page-mismatch';
    }
    seen.add(entry.blockId);
  }
  return seen.size === dependency.entries.length ? null : 'page-relative-anchor-inventory-mismatch';
}

function hasValidPageReferenceClosure(profile: unknown, absent: unknown, classes: unknown, closure: unknown): boolean {
  if (absent === true) return closure == null;
  if (absent !== false) return false;
  if (profile === 'page-checkpoint-local-text') {
    if (!Array.isArray(classes) || !classes.includes('page-references')) return false;
  } else if (profile !== 'document-start-local-text') {
    return false;
  }
  if (!closure || typeof closure !== 'object') return false;
  const value = closure as Record<string, unknown>;
  const references = value.referenceBlockIds;
  const targets = value.targetBookmarkIds;
  return (
    Array.isArray(references) &&
    references.length > 0 &&
    references.every((item) => typeof item === 'string' && item.length > 0) &&
    new Set(references).size === references.length &&
    Array.isArray(targets) &&
    targets.length > 0 &&
    targets.every((item) => typeof item === 'string' && item.length > 0) &&
    new Set(targets).size === targets.length
  );
}

function hasValidKeepCheckpointClosure(classes: unknown, closure: unknown): boolean {
  if (!Array.isArray(classes) || !classes.includes('keep-constraints')) return true;
  if (!closure || typeof closure !== 'object') return false;
  const value = closure as Record<string, unknown>;
  return (
    Number.isInteger(value.checkpointPageIndex) &&
    (value.checkpointBlockId === null || typeof value.checkpointBlockId === 'string') &&
    (value.predecessorBlockId === null || typeof value.predecessorBlockId === 'string')
  );
}

function supportsLocalizedSectionNumbering(options: LayoutOptions): boolean {
  const sections = options.sectionMetadata ?? [];
  for (let index = 0; index < sections.length; index += 1) {
    const section = sections[index]!;
    if (section.sectionIndex !== index) return false;
    const numbering = section.numbering;
    if (!numbering) continue;
    if (numbering.start != null && (!Number.isInteger(numbering.start) || numbering.start < 1)) return false;
    if (numbering.chapterStyle != null || numbering.chapterSeparator != null) return false;
  }
  return true;
}

function supportsLocalizedDecimalNumbering(options: LayoutOptions): boolean {
  const sections = options.sectionMetadata ?? [];
  for (let index = 0; index < sections.length; index += 1) {
    const section = sections[index]!;
    if (section.sectionIndex !== index) return false;
    const numbering = section.numbering;
    if (!numbering) continue;
    if (numbering.format != null && numbering.format !== 'decimal') return false;
    if (numbering.start != null && (!Number.isInteger(numbering.start) || numbering.start < 1)) return false;
    if (numbering.chapterStyle != null || numbering.chapterSeparator != null) return false;
  }
  return true;
}

function buildDisplayPageNumberTransform(
  options: LayoutOptions,
  startSectionIndex: number,
  delta: number,
): IncrementalDisplayPageNumberTransform | null {
  if (!supportsLocalizedDecimalNumbering(options) || !Number.isInteger(startSectionIndex) || startSectionIndex < 0) {
    return null;
  }
  const sections = options.sectionMetadata ?? [];
  if (sections.length > 0 && sections[startSectionIndex]?.sectionIndex !== startSectionIndex) return null;
  let endSectionIndexExclusive = Number.MAX_SAFE_INTEGER;
  for (let sectionIndex = startSectionIndex + 1; sectionIndex < sections.length; sectionIndex += 1) {
    if (sections[sectionIndex]?.numbering?.start == null) continue;
    endSectionIndexExclusive = sectionIndex;
    break;
  }
  return { startSectionIndex, endSectionIndexExclusive, delta };
}

function isContiguousParagraphCollapse(
  previousBlocks: readonly FlowBlock[],
  blocks: readonly FlowBlock[],
  dirty: ReturnType<typeof computeDirtyRegions>,
  reuse: {
    previousBlockIndexById?: ReadonlyMap<string, number> | null;
    currentBlockIndexById?: ReadonlyMap<string, number> | null;
  },
  currentToPreviousBlockId: ReadonlyMap<string, string> | null,
): boolean {
  if (
    dirty.insertedBlockIds.length !== 0 ||
    dirty.deletedBlockIds.length < 2 ||
    dirty.changedBlockIds.length !== 1 ||
    previousBlocks.length - dirty.deletedBlockIds.length !== blocks.length ||
    !reuse.previousBlockIndexById ||
    !reuse.currentBlockIndexById ||
    !currentToPreviousBlockId
  )
    return false;
  const headId = dirty.changedBlockIds[0]!;
  const sourceHeadId = currentToPreviousBlockId.get(headId) ?? headId;
  const headIndex = reuse.previousBlockIndexById.get(sourceHeadId);
  if (
    !Number.isInteger(headIndex) ||
    headIndex! < 0 ||
    reuse.currentBlockIndexById.get(headId) !== headIndex ||
    previousBlocks[headIndex!]?.id !== sourceHeadId ||
    previousBlocks[headIndex!]?.kind !== 'paragraph' ||
    blocks[headIndex!]?.id !== headId ||
    blocks[headIndex!]?.kind !== 'paragraph'
  )
    return false;
  return dirty.deletedBlockIds.every((id, offset) => {
    const index = headIndex! + offset + 1;
    return (
      reuse.previousBlockIndexById!.get(id) === index &&
      previousBlocks[index]?.id === id &&
      previousBlocks[index]?.kind === 'paragraph' &&
      !reuse.currentBlockIndexById!.has(id)
    );
  });
}

function isContiguousParagraphRestore(
  previousBlocks: readonly FlowBlock[],
  blocks: readonly FlowBlock[],
  dirty: ReturnType<typeof computeDirtyRegions>,
  reuse: {
    previousBlockIndexById?: ReadonlyMap<string, number> | null;
    currentBlockIndexById?: ReadonlyMap<string, number> | null;
  },
  currentToPreviousBlockId: ReadonlyMap<string, string> | null,
): boolean {
  const inserted = dirty.insertedBlockIds;
  if (
    inserted.length < 2 ||
    dirty.deletedBlockIds.length !== 0 ||
    previousBlocks.length + inserted.length !== blocks.length ||
    !reuse.previousBlockIndexById ||
    !reuse.currentBlockIndexById ||
    !currentToPreviousBlockId
  )
    return false;
  const firstInsertedIndex = reuse.currentBlockIndexById.get(inserted[0]!);
  if (!Number.isInteger(firstInsertedIndex) || firstInsertedIndex! <= 0) return false;
  const headIndex = firstInsertedIndex! - 1;
  const head = blocks[headIndex];
  if (!head || head.kind !== 'paragraph') return false;
  const sourceHeadId = currentToPreviousBlockId.get(head.id) ?? head.id;
  if (
    reuse.previousBlockIndexById.get(sourceHeadId) !== headIndex ||
    previousBlocks[headIndex]?.id !== sourceHeadId ||
    previousBlocks[headIndex]?.kind !== 'paragraph' ||
    !haveExactUniqueIdSet(dirty.changedBlockIds, [head.id, ...inserted])
  )
    return false;
  return inserted.every((id, offset) => {
    const index = firstInsertedIndex! + offset;
    return (
      reuse.currentBlockIndexById!.get(id) === index &&
      blocks[index]?.id === id &&
      blocks[index]?.kind === 'paragraph' &&
      !reuse.previousBlockIndexById!.has(id) &&
      !currentToPreviousBlockId.has(id)
    );
  });
}

function validateProvedWarmPaginationInputs(
  reuse: IncrementalLayoutReuseOptions,
  blocks: readonly FlowBlock[],
  dirty: ReturnType<typeof computeDirtyRegions>,
): string | null {
  if (!reuse.dependencyProof) return 'dependency-proof-missing';
  if (!reuse.provedDirtyRegion || reuse.provedDirtyRegion !== dirty) return 'proved-dirty-region-missing';
  if (!reuse.currentBlockIndexById) return 'current-block-index-missing';
  if (reuse.currentBlockIndexById.size !== blocks.length) return 'duplicate-block-id';
  if (!reuse.previousPageStartKeyIndex) return 'page-start-key-index-missing';
  const hasBlockCountChange = dirty.insertedBlockIds.length > 0 || dirty.deletedBlockIds.length > 0;
  if (hasBlockCountChange) {
    if (!reuse.previousBlockIndexById || !reuse.blockIdRewrites) {
      return 'structural-block-id-rewrite-proof-missing';
    }
    const { previousToCurrent, currentToPrevious } = reuse.blockIdRewrites;
    const insertedReplacementId = dirty.insertedBlockIds.length === 1 ? dirty.insertedBlockIds[0]! : null;
    const deletedReplacementIndexes =
      insertedReplacementId == null || dirty.deletedBlockIds.length === 0
        ? []
        : dirty.deletedBlockIds.map((blockId) => reuse.previousBlockIndexById!.get(blockId));
    const collapsedReplacementStartIndex =
      insertedReplacementId != null &&
      deletedReplacementIndexes.length > 0 &&
      deletedReplacementIndexes.every((index) => Number.isInteger(index)) &&
      deletedReplacementIndexes.every((index, offset) => index === deletedReplacementIndexes[0]! + offset) &&
      reuse.currentBlockIndexById.get(insertedReplacementId) === deletedReplacementIndexes[0]
        ? deletedReplacementIndexes[0]!
        : null;
    const structuralRewriteProof = validateStructuralBlockIdRewritePair(
      previousToCurrent,
      currentToPrevious,
      reuse.previousBlockIndexById.size,
      reuse.currentBlockIndexById.size,
    );
    if (!structuralRewriteProof) {
      const collapsedReplacementRepresentative =
        insertedReplacementId == null ? null : (currentToPrevious.get(insertedReplacementId) ?? null);
      for (const [previousId, currentId] of previousToCurrent) {
        const exactReplacementPair =
          collapsedReplacementStartIndex != null &&
          insertedReplacementId === currentId &&
          dirty.deletedBlockIds.includes(previousId) &&
          collapsedReplacementRepresentative != null &&
          dirty.deletedBlockIds.includes(collapsedReplacementRepresentative) &&
          reuse.previousBlockIndexById.get(previousId) ===
            collapsedReplacementStartIndex + dirty.deletedBlockIds.indexOf(previousId);
        if (
          (!exactReplacementPair && currentToPrevious.get(currentId) !== previousId) ||
          !reuse.previousBlockIndexById.has(previousId) ||
          !reuse.currentBlockIndexById.has(currentId) ||
          (!dirty.stableBlockIds.has(currentId) && !exactReplacementPair)
        ) {
          return 'structural-block-id-rewrite-proof-invalid';
        }
      }
      for (const [currentId, previousId] of currentToPrevious) {
        if (previousToCurrent.get(previousId) !== currentId) {
          return 'structural-block-id-rewrite-proof-invalid';
        }
      }
    }
  }
  return null;
}

const STRUCTURAL_BLOCK_ID_REWRITE_DESCRIPTOR = Symbol.for('superdoc.v2.structural-block-id-rewrite.v1');

interface StructuralBlockIdRewriteDescriptor {
  version: 1;
  token: object;
  direction: 'previous-to-current' | 'current-to-previous';
  sourceStartIndex: number;
  targetStartIndex: number;
  localRewriteCount?: number;
  sourceSize: number;
  targetSize: number;
}

function readStructuralBlockIdRewriteDescriptor(
  value: ReadonlyMap<string, string>,
): StructuralBlockIdRewriteDescriptor | null {
  const descriptor = (
    value as ReadonlyMap<string, string> & {
      [STRUCTURAL_BLOCK_ID_REWRITE_DESCRIPTOR]?: StructuralBlockIdRewriteDescriptor;
    }
  )[STRUCTURAL_BLOCK_ID_REWRITE_DESCRIPTOR];
  return descriptor?.version === 1 ? descriptor : null;
}

function validateStructuralBlockIdRewritePair(
  previousToCurrent: ReadonlyMap<string, string>,
  currentToPrevious: ReadonlyMap<string, string>,
  previousSize: number,
  currentSize: number,
): boolean {
  const forward = readStructuralBlockIdRewriteDescriptor(previousToCurrent);
  const reverse = readStructuralBlockIdRewriteDescriptor(currentToPrevious);
  return (
    forward != null &&
    reverse != null &&
    forward.token === reverse.token &&
    forward.direction === 'previous-to-current' &&
    reverse.direction === 'current-to-previous' &&
    forward.sourceStartIndex === reverse.sourceStartIndex &&
    forward.targetStartIndex === reverse.targetStartIndex &&
    (forward.localRewriteCount ?? 0) === (reverse.localRewriteCount ?? 0) &&
    forward.sourceSize === previousSize &&
    reverse.sourceSize === previousSize &&
    forward.targetSize === currentSize &&
    reverse.targetSize === currentSize &&
    previousToCurrent.size === previousSize - forward.sourceStartIndex + (forward.localRewriteCount ?? 0) &&
    currentToPrevious.size === currentSize - forward.targetStartIndex + (forward.localRewriteCount ?? 0)
  );
}

function buildPageStartKeyIndex(keys: readonly string[]): ReadonlyMap<string, readonly number[]> {
  const index = new Map<string, number[]>();
  keys.forEach((key, pageIndex) => {
    const pages = index.get(key);
    if (pages) pages.push(pageIndex);
    else index.set(key, [pageIndex]);
  });
  return index;
}

function pageContainsAffectedDirtyContent(
  page: Page | undefined,
  blockIds: readonly string[],
  tableLocality: TableLayoutLocality | null,
): boolean {
  if (!page) return false;
  const dirtyIds = new Set(blockIds);
  return page.fragments.some((fragment) => {
    if (!dirtyIds.has(fragment.blockId)) return false;
    if (fragment.kind !== 'table' || fragment.blockId !== tableLocality?.blockId) return true;
    return tableFragmentTouchesAffectedRows(fragment, tableLocality, 'current');
  });
}

function pageContainsBlock(page: Page | undefined, blockId: string): boolean {
  return page?.fragments.some((fragment) => fragment.blockId === blockId) === true;
}

function pagesShareConvergenceBoundary(
  previous: Page | undefined,
  next: Page | undefined,
  nextToPreviousBlockId: ReadonlyMap<string, string> | null = null,
  ignoreFootnoteReserved = false,
): boolean {
  if (!previous || !next) return false;
  return (
    buildPageConvergenceSignature(previous, null, ignoreFootnoteReserved) ===
    buildPageConvergenceSignature(next, nextToPreviousBlockId, ignoreFootnoteReserved)
  );
}

function findPageConvergenceMismatchField(
  previous: Page,
  next: Page,
  nextToPreviousBlockId: ReadonlyMap<string, string> | null,
  ignoreFootnoteReserved = false,
): string {
  const previousValue = JSON.parse(buildPageConvergenceSignature(previous, null, ignoreFootnoteReserved)) as Record<
    string,
    unknown
  >;
  const nextValue = JSON.parse(
    buildPageConvergenceSignature(next, nextToPreviousBlockId, ignoreFootnoteReserved),
  ) as Record<string, unknown>;
  for (const key of Object.keys(previousValue)) {
    if (JSON.stringify(previousValue[key]) !== JSON.stringify(nextValue[key])) return key;
  }
  return 'unknown';
}

function canRebaseAdoptedPageNumbering(page: Page | undefined, pageIndexDelta: number): boolean {
  if (!page) return false;
  if (pageIndexDelta === 0) return true;
  if (page.pageNumberChapterText != null || page.pageNumberChapterSeparator != null) return false;
  if (page.pageNumberFormat != null && page.pageNumberFormat !== 'decimal') return false;
  if (page.numberText != null && !/^\d+$/.test(page.numberText)) return false;
  return true;
}

function buildPageConvergenceSignature(
  page: Page,
  blockIdRewrite: ReadonlyMap<string, string> | null = null,
  ignoreFootnoteReserved = false,
): string {
  const first = page.fragments[0] as (Fragment & Record<string, unknown>) | undefined;
  return JSON.stringify({
    size: page.size ?? null,
    margins: page.margins ?? null,
    baseMargins: page.baseMargins ?? null,
    columns: page.columns ?? null,
    columnRegions: page.columnRegions ?? null,
    sectionIndex: page.sectionIndex ?? 0,
    sectionRefs: page.sectionRefs ?? null,
    orientation: page.orientation ?? null,
    vAlign: page.vAlign ?? null,
    footnoteReserved: ignoreFootnoteReserved ? null : (page.footnoteReserved ?? 0),
    first: first
      ? {
          kind: first.kind,
          blockId: blockIdRewrite?.get(first.blockId) ?? first.blockId,
          x: first.x,
          y: first.y,
          width: first.width,
          height: first.height ?? null,
          fromLine: first.fromLine ?? null,
          toLine: first.toLine ?? null,
          fromRow: first.fromRow ?? null,
          toRow: first.toRow ?? null,
          columnIndex: first.columnIndex ?? null,
          continuesFromPrev: first.continuesFromPrev === true,
          partialRow: first.partialRow ?? null,
        }
      : null,
  });
}

function readFirstPageBlockId(page: { fragments?: Fragment[] } | undefined): string | null {
  const first = page?.fragments?.[0];
  return typeof first?.blockId === 'string' ? first.blockId : null;
}

function pageStartsAtCleanBlockBoundary(page: { fragments?: Fragment[] } | undefined): boolean {
  const first = page?.fragments?.[0];
  if (!first) return true;
  if ('continuesFromPrev' in first && first.continuesFromPrev === true) return false;
  const fromLine = 'fromLine' in first ? first.fromLine : 0;
  const fromRow = 'fromRow' in first ? first.fromRow : 0;
  const partialRow = 'partialRow' in first ? first.partialRow : undefined;
  return (fromLine ?? 0) === 0 && (fromRow ?? 0) === 0 && partialRow == null;
}

function readResumeCheckpointColumns(input: {
  layout: Layout;
  blockId: string | null;
  pageIndex: number;
  partialCheckpoint: LayoutBlockResumeCheckpoint | null;
}): ColumnLayout | null {
  if (input.blockId == null) return null;
  const checkpoint = input.partialCheckpoint;
  if (checkpoint && (checkpoint.blockId !== input.blockId || checkpoint.pageIndex !== input.pageIndex)) return null;
  const columns = checkpoint ? checkpoint.activeColumns : input.layout.pageStartColumns?.get(input.pageIndex);
  if (
    !columns ||
    !Number.isInteger(columns.count) ||
    columns.count < 1 ||
    !Number.isFinite(columns.gap) ||
    (columns.widths != null &&
      (!Array.isArray(columns.widths) || !columns.widths.every((width) => Number.isFinite(width) && width > 0))) ||
    (columns.gaps != null && (!Array.isArray(columns.gaps) || !columns.gaps.every((gap) => Number.isFinite(gap)))) ||
    (columns.equalWidth != null && typeof columns.equalWidth !== 'boolean') ||
    (columns.withSeparator != null && typeof columns.withSeparator !== 'boolean') ||
    (columns.direction != null && columns.direction !== 'ltr' && columns.direction !== 'rtl')
  ) {
    return null;
  }
  return cloneColumnLayout(columns);
}

function findSafeTablePartialPageCheckpoint(input: {
  layout: Layout;
  pages: readonly Page[];
  locality: TableLayoutLocality;
  currentBlockIndexById: ReadonlyMap<string, number>;
  blocks: readonly FlowBlock[];
  expectedPageIndex: number;
  stableBlockIds: ReadonlySet<string>;
  previousToCurrentBlockId: ReadonlyMap<string, string> | null;
}):
  | {
      ok: true;
      kind: 'table';
      checkpoint: TableLayoutResumeCheckpoint;
      previousBlockId: string;
      prefixFragments: readonly Fragment[];
      resume: { blockId: string; cursor: TableLayoutResumeCheckpoint['cursor'] };
    }
  | { ok: false; reason: string } {
  const checkpoints = readTableLayoutResumeCheckpoints(input.layout)?.get(input.locality.previousBlock.id);
  if (!checkpoints || checkpoints.length === 0) return { ok: false, reason: 'table-sidecar-missing' };
  const currentBlockIndex = input.currentBlockIndexById.get(input.locality.currentBlock.id);
  if (!Number.isInteger(currentBlockIndex) || input.blocks[currentBlockIndex!]?.kind !== 'table') {
    return { ok: false, reason: 'current-block-not-table' };
  }

  const candidates = checkpoints
    .filter((checkpoint) => {
      if (checkpoint.pageIndex !== input.expectedPageIndex) return false;
      if (checkpoint.cursor.pendingPartialRow != null) return false;
      const page = input.pages[checkpoint.pageIndex];
      const fragment = page?.fragments[checkpoint.prefixFragmentCount];
      return (
        fragment?.kind === 'table' &&
        fragment.blockId === input.locality.previousBlock.id &&
        fragment.isAnchored !== true &&
        checkpoint.cursor.currentRow <= input.locality.previousFirstAffectedRow &&
        fragment.fromRow <= input.locality.previousFirstAffectedRow &&
        fragment.toRow > input.locality.previousFirstAffectedRow
      );
    })
    .sort(
      (left, right) =>
        right.cursor.currentRow - left.cursor.currentRow ||
        right.pageIndex - left.pageIndex ||
        right.prefixFragmentCount - left.prefixFragmentCount,
    );
  const checkpoint = candidates[0];
  if (!checkpoint) return { ok: false, reason: 'table-fragment-checkpoint-not-found' };
  const page = input.pages[checkpoint.pageIndex];
  if (!page) return { ok: false, reason: 'page-missing' };
  if (
    !Number.isInteger(checkpoint.prefixFragmentCount) ||
    checkpoint.prefixFragmentCount < 0 ||
    checkpoint.prefixFragmentCount >= page.fragments.length
  ) {
    return { ok: false, reason: 'table-fragment-boundary-mismatch' };
  }
  if (
    checkpoint.cursor.currentRow < 0 ||
    checkpoint.cursor.currentRow >= input.locality.currentBlock.rows.length ||
    checkpoint.cursor.pendingPartialRow != null
  ) {
    return { ok: false, reason: 'table-cursor-incompatible' };
  }
  const prefixFragments = page.fragments.slice(0, checkpoint.prefixFragmentCount);
  if (
    prefixFragments.some((fragment) => {
      if (fragment.kind === 'table' && fragment.blockId === input.locality.previousBlock.id) {
        return tableFragmentTouchesAffectedRows(fragment, input.locality, 'previous');
      }
      if (fragment.kind !== 'para' && fragment.kind !== 'list-item' && fragment.kind !== 'table') return true;
      const currentBlockId = input.previousToCurrentBlockId?.get(fragment.blockId) ?? fragment.blockId;
      return !input.stableBlockIds.has(currentBlockId);
    })
  ) {
    return { ok: false, reason: 'table-prefix-fragment-unsupported-or-unstable' };
  }
  if (
    !Number.isInteger(checkpoint.columnIndex) ||
    checkpoint.columnIndex < 0 ||
    !Number.isFinite(checkpoint.cursorY) ||
    !Number.isFinite(checkpoint.maxCursorY) ||
    !Number.isFinite(checkpoint.trailingSpacing) ||
    !Number.isFinite(checkpoint.footnoteDemandThisPage) ||
    !Number.isInteger(checkpoint.footnoteRefsThisPage) ||
    checkpoint.footnoteRefsThisPage < 0
  ) {
    return { ok: false, reason: 'table-paginator-state-invalid' };
  }
  return {
    ok: true,
    kind: 'table',
    checkpoint,
    previousBlockId: input.locality.previousBlock.id,
    prefixFragments,
    resume: {
      blockId: input.locality.currentBlock.id,
      cursor: {
        ...checkpoint.cursor,
        pendingPartialRow: null,
      },
    },
  };
}

function findSafePartialPageCheckpoint(input: {
  layout: Layout;
  pages: readonly Page[];
  previousBlockId: string;
  currentBlockId: string;
  currentBlockIndexById: ReadonlyMap<string, number>;
  blocks: readonly FlowBlock[];
  expectedPageIndex: number;
  stableBlockIds: ReadonlySet<string>;
  previousToCurrentBlockId: ReadonlyMap<string, string> | null;
}):
  | {
      ok: true;
      kind: 'paragraph';
      checkpoint: LayoutBlockResumeCheckpoint;
      previousBlockId: string;
      prefixFragments: readonly Fragment[];
    }
  | { ok: false; reason: string } {
  const checkpoint = input.layout.blockResumeCheckpoints?.get(input.previousBlockId);
  if (!checkpoint || checkpoint.blockId !== input.previousBlockId) return { ok: false, reason: 'sidecar-missing' };
  if (checkpoint.pageIndex !== input.expectedPageIndex || checkpoint.pageIndex < 0) {
    return { ok: false, reason: 'page-index-mismatch' };
  }
  const page = input.pages[checkpoint.pageIndex];
  if (!page) return { ok: false, reason: 'page-missing' };
  const currentBlockIndex = input.currentBlockIndexById.get(input.currentBlockId);
  if (!Number.isInteger(currentBlockIndex) || input.blocks[currentBlockIndex!]?.kind !== 'paragraph') {
    return { ok: false, reason: 'current-block-not-paragraph' };
  }
  if (
    !Number.isInteger(checkpoint.prefixFragmentCount) ||
    checkpoint.prefixFragmentCount <= 0 ||
    checkpoint.prefixFragmentCount >= page.fragments.length ||
    page.fragments[checkpoint.prefixFragmentCount]?.blockId !== input.previousBlockId
  ) {
    return { ok: false, reason: 'fragment-boundary-mismatch' };
  }
  const dirtyFragment = page.fragments[checkpoint.prefixFragmentCount]!;
  if (
    (dirtyFragment.kind !== 'para' && dirtyFragment.kind !== 'list-item') ||
    dirtyFragment.fromLine !== 0 ||
    dirtyFragment.continuesFromPrev === true
  ) {
    return { ok: false, reason: 'dirty-fragment-not-fresh-paragraph' };
  }
  const prefixFragments = page.fragments.slice(0, checkpoint.prefixFragmentCount);
  if (
    prefixFragments.some(
      (fragment) =>
        (fragment.kind !== 'para' && fragment.kind !== 'list-item') ||
        !input.stableBlockIds.has(input.previousToCurrentBlockId?.get(fragment.blockId) ?? fragment.blockId),
    )
  ) {
    return { ok: false, reason: 'prefix-fragment-unsupported-or-unstable' };
  }
  if (
    checkpoint.columnIndex !== 0 ||
    checkpoint.constraintBoundaries.length !== 0 ||
    checkpoint.activeConstraintIndex !== -1 ||
    !Number.isFinite(checkpoint.cursorY) ||
    !Number.isFinite(checkpoint.maxCursorY) ||
    !Number.isFinite(checkpoint.trailingSpacing) ||
    !Number.isFinite(checkpoint.footnoteDemandThisPage) ||
    !Number.isInteger(checkpoint.footnoteRefsThisPage) ||
    checkpoint.footnoteRefsThisPage < 0
  ) {
    return { ok: false, reason: 'paginator-state-invalid-or-multicolumn' };
  }
  return { ok: true, kind: 'paragraph', checkpoint, previousBlockId: input.previousBlockId, prefixFragments };
}

function pageContainsOnlyStableBlocks(
  page: { fragments?: Fragment[] } | undefined,
  stableBlockIds: ReadonlySet<string>,
  blockIdRewrite: ReadonlyMap<string, string> | null = null,
  currentBodyBlockIndex: ReadonlyMap<string, number> | null = null,
  tableLocality: TableLayoutLocality | null = null,
  tableGeneration: 'previous' | 'current' = 'current',
): boolean {
  const fragments = page?.fragments ?? [];
  return fragments.every((fragment) => {
    if (typeof fragment.blockId !== 'string') return false;
    const blockId = blockIdRewrite?.get(fragment.blockId) ?? fragment.blockId;
    if (
      fragment.kind === 'table' &&
      tableLocality != null &&
      blockId === tableLocality.blockId &&
      tableFragmentIsStableSuffix(fragment, tableLocality, tableGeneration)
    ) {
      return true;
    }
    return stableBlockIds.has(blockId) || (currentBodyBlockIndex != null && !currentBodyBlockIndex.has(blockId));
  });
}

function collectFootnoteOutputPageIndexes(
  plan: FootnoteLayoutPlan,
  reservesByPageIndex: readonly number[],
): Set<number> {
  const pageIndexes = new Set<number>(plan.slicesByPage.keys());
  reservesByPageIndex.forEach((reserve, pageIndex) => {
    if (reserve > 0) pageIndexes.add(pageIndex);
  });
  return pageIndexes;
}

function collectFootnoteReinjectionPageIndexes(
  pageCount: number,
  currentNotePageIndexes: ReadonlySet<number>,
  previousNotePageIndexes: ReadonlySet<number>,
  tailAdoption: IncrementalLayoutTailAdoption | null,
): Set<number> {
  const pageIndexes = new Set<number>();
  const add = (pageIndex: number): void => {
    if (Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < pageCount) pageIndexes.add(pageIndex);
  };
  currentNotePageIndexes.forEach(add);
  previousNotePageIndexes.forEach((sourcePageIndex) => {
    add(sourcePageIndex);
    if (
      tailAdoption &&
      sourcePageIndex >= tailAdoption.sourcePageStartIndex &&
      sourcePageIndex < tailAdoption.sourcePageEndIndexExclusive
    ) {
      add(tailAdoption.startPageIndex + sourcePageIndex - tailAdoption.sourcePageStartIndex);
    }
  });
  return pageIndexes;
}

function createPageSequenceWithReplacements(pages: Page[], replacements: ReadonlyMap<number, Page>): Page[] {
  if (replacements.size === 0) return pages;
  const segments: LazyPageSegment[] = [];
  let sourceStart = 0;
  for (const [pageIndex, replacement] of [...replacements].sort((left, right) => left[0] - right[0])) {
    appendPageSequenceSlice(segments, pages, sourceStart, pageIndex);
    appendPageSequenceSlice(segments, [replacement], 0, 1);
    sourceStart = pageIndex + 1;
  }
  appendPageSequenceSlice(segments, pages, sourceStart, pages.length);
  return createLazyPageSequence(segments);
}

function prepareRetainedPagesForFootnoteReinjection(
  layout: Layout,
  currentBodyBlockIndex: ReadonlyMap<string, number>,
  pageIndexesToFinalize: ReadonlySet<number>,
  previousToCurrentBlockId: ReadonlyMap<string, string> | null,
): Layout {
  const replacements = new Map<number, Page>();
  for (const pageIndex of pageIndexesToFinalize) {
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= layout.pages.length) continue;
    const page = layout.pages[pageIndex];
    if (!page) continue;
    const { footnoteLedger: _retainedFootnoteLedger, ...pageWithoutFootnoteLedger } = page;
    replacements.set(pageIndex, {
      ...pageWithoutFootnoteLedger,
      fragments: page.fragments.filter((fragment) => {
        const currentBlockId = previousToCurrentBlockId?.get(fragment.blockId) ?? fragment.blockId;
        return currentBodyBlockIndex.has(currentBlockId);
      }),
    });
  }
  return {
    ...layout,
    pages: createPageSequenceWithReplacements(layout.pages, replacements),
  };
}

function buildPageStartKey(
  page: { fragments?: Fragment[]; sectionIndex?: number } | undefined,
  blockIdRewrite: ReadonlyMap<string, string> | null = null,
): string {
  const fragments = page?.fragments ?? [];
  const first = fragments[0];
  const sectionIndex = readFiniteNumber(page?.sectionIndex) ?? 0;
  if (!first) return `#empty#0#${sectionIndex}#0`;
  const rawBlockId = typeof first.blockId === 'string' ? first.blockId : '#unknown';
  const blockId = blockIdRewrite?.get(rawBlockId) ?? rawBlockId;
  const fromLine = 'fromLine' in first ? readFiniteNumber(first.fromLine) : null;
  const fromRow = 'fromRow' in first ? readFiniteNumber(first.fromRow) : null;
  const carry = 'continuesFromPrev' in first && first.continuesFromPrev === true ? 1 : 0;
  return `${blockId}#${fromLine ?? fromRow ?? 0}#${sectionIndex}#${carry}`;
}

function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

const DEFAULT_PAGE_SIZE = { w: 612, h: 792 };
const DEFAULT_MARGINS = { top: 72, right: 72, bottom: 72, left: 72 };

/**
 * Normalizes a margin value, using a fallback for undefined or non-finite values.
 * Prevents NaN content sizes when margin properties are partially defined.
 *
 * @param value - The margin value to normalize (may be undefined)
 * @param fallback - The default margin value to use if value is invalid
 * @returns The normalized margin value (guaranteed to be finite)
 */
export const normalizeMargin = (value: number | undefined, fallback: number): number =>
  Number.isFinite(value) ? (value as number) : fallback;

const hasExplicitColumnWidths = (columns: ColumnLayout | undefined): boolean =>
  Array.isArray(columns?.widths) && columns.widths.some((width) => Number.isFinite(width) && width > 0);

const shouldPreserveSemanticFlowColumns = (block: SectionBreakBlock): boolean =>
  block.type === 'nextColumn' || hasExplicitColumnWidths(block.columns);

function rewriteSectionBreaksForSemanticFlow(blocks: FlowBlock[], options: LayoutOptions): FlowBlock[] {
  const semanticPageSize = options.pageSize;
  const semanticMargins = options.margins;
  if (!semanticPageSize) return blocks;
  if (!blocks.some((b) => b.kind === 'sectionBreak')) return blocks;

  return blocks.map((block) => {
    if (block.kind !== 'sectionBreak') return block;
    const sb = block as SectionBreakBlock;
    const preserveColumns = shouldPreserveSemanticFlowColumns(sb);
    return {
      ...sb,
      pageSize: { w: semanticPageSize.w, h: semanticPageSize.h },
      margins: {
        ...sb.margins,
        top: semanticMargins?.top,
        right: semanticMargins?.right,
        bottom: semanticMargins?.bottom,
        left: semanticMargins?.left,
      },
      columns: preserveColumns ? cloneColumnLayout(sb.columns) : { count: 1, gap: 0 },
    };
  });
}

function computePerSectionConstraints(
  options: LayoutOptions,
  blocks: FlowBlock[],
): Array<{ maxWidth: number; maxHeight: number }> {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const defaultMargins = {
    top: normalizeMargin(options.margins?.top, DEFAULT_MARGINS.top),
    right: normalizeMargin(options.margins?.right, DEFAULT_MARGINS.right),
    bottom: normalizeMargin(options.margins?.bottom, DEFAULT_MARGINS.bottom),
    left: normalizeMargin(options.margins?.left, DEFAULT_MARGINS.left),
  };
  let currentPageSize = pageSize;
  let currentMargins = defaultMargins;
  let currentColumns: ColumnLayout | undefined = options.columns;
  let currentColumnIndex = 0;
  const contentWidthOf = () => currentPageSize.w - (currentMargins.left + currentMargins.right);
  const contentHeightOf = () => currentPageSize.h - (currentMargins.top + currentMargins.bottom);
  let current = {
    maxWidth: measurementWidthForColumn(contentWidthOf(), currentColumns, currentColumnIndex),
    maxHeight: contentHeightOf(),
  };

  const result: Array<{ maxWidth: number; maxHeight: number }> = [];

  for (const block of blocks) {
    if (block.kind === 'sectionBreak') {
      const sb = block as SectionBreakBlock;
      const previousColumns = currentColumns;
      if (sb.pageSize) currentPageSize = sb.pageSize;
      currentMargins = {
        top: normalizeMargin(sb.margins?.top, currentMargins.top),
        right: normalizeMargin(sb.margins?.right, currentMargins.right),
        bottom: normalizeMargin(sb.margins?.bottom, currentMargins.bottom),
        left: normalizeMargin(sb.margins?.left, currentMargins.left),
      };
      currentColumns = ooXmlSectionColumns(sb.columns);
      const initialColumnIndex = sb.attrs?.isFirstSection
        ? normalizeMeasurementColumnIndex(currentColumns, sb.attrs?.initialColumnIndex)
        : null;
      if (initialColumnIndex !== null) {
        currentColumnIndex = initialColumnIndex;
      } else if (sb.type === 'nextColumn') {
        currentColumnIndex = advanceMeasurementColumnIndex(currentColumns, currentColumnIndex);
      } else if (sb.type === 'nextPage' || sb.type === 'evenPage' || sb.type === 'oddPage') {
        currentColumnIndex = 0;
      } else if (!columnRenderLayoutsEqual(previousColumns, currentColumns)) {
        currentColumnIndex = 0;
      }
      const contentWidth = contentWidthOf();
      const contentHeight = contentHeightOf();
      if (contentWidth > 0 && contentHeight > 0) {
        current = {
          maxWidth: measurementWidthForColumn(contentWidth, currentColumns, currentColumnIndex),
          maxHeight: contentHeight,
        };
      }
      result.push(current);
      continue;
    }

    if (block.kind === 'columnBreak') {
      result.push(current);
      currentColumnIndex = advanceMeasurementColumnIndex(currentColumns, currentColumnIndex);
      current = {
        maxWidth: measurementWidthForColumn(contentWidthOf(), currentColumns, currentColumnIndex),
        maxHeight: current.maxHeight,
      };
      continue;
    }

    if (block.kind === 'pageBreak') {
      result.push(current);
      currentColumnIndex = 0;
      current = {
        maxWidth: measurementWidthForColumn(contentWidthOf(), currentColumns, currentColumnIndex),
        maxHeight: current.maxHeight,
      };
      continue;
    }

    result.push(current);
  }

  return result;
}

/**
 * Resolves the maximum measurement constraints (width and height) needed for measuring blocks
 * across all sections in a document.
 *
 * This function scans the entire document (including all section breaks) to determine the
 * widest column configuration and tallest content area that will be encountered during layout.
 * The result is used for cache invalidation and backward-compatible comparison (see
 * `canReusePreviousMeasures`). Actual per-block measurement uses `computePerSectionConstraints`.
 *
 * Algorithm:
 * 1. Start with base content width/height from options.pageSize and options.margins
 * 2. Calculate base column width from options.columns (if multi-column)
 * 3. Scan all sectionBreak blocks to find maximum column width and content height
 * 4. For each section: compute content area, calculate column width, track maximum
 * 5. Return the widest column width and tallest content height found
 *
 * Column width calculation:
 * - Single column: contentWidth (no gap subtraction)
 * - Multi-column: (contentWidth - totalGap) / columnCount
 * - Total gap = gap * (columnCount - 1)
 *
 * @param options - Layout options containing default page size, margins, and columns
 * @param blocks - Optional array of flow blocks to scan for section breaks
 *   If not provided, only base constraints from options are used
 * @returns Object containing:
 *   - measurementWidth: Maximum column width in pixels (guaranteed positive)
 *   - measurementHeight: Maximum content height in pixels (guaranteed positive)
 *
 * @throws Error if resolved constraints are non-positive (indicates invalid configuration)
 *
 * @example
 * ```typescript
 * // Document with two sections: single column and 2-column
 * const options = {
 *   pageSize: { w: 612, h: 792 }, // Letter size
 *   margins: { top: 72, right: 72, bottom: 72, left: 72 },
 *   columns: { count: 1, gap: 0 }
 * };
 * const blocks = [
 *   // ... content blocks ...
 *   {
 *     kind: 'sectionBreak',
 *     columns: { count: 2, gap: 48 },
 *     // ... other section properties ...
 *   }
 * ];
 * const constraints = resolveMeasurementConstraints(options, blocks);
 * // Returns: { measurementWidth: 468, measurementHeight: 648 }
 * // 468px = (612 - 72 - 72) width, single column (wider than 2-column: 234px)
 * // All blocks measured at 468px will fit in both sections
 * ```
 */
export function resolveMeasurementConstraints(
  options: LayoutOptions,
  blocks?: FlowBlock[],
): {
  measurementWidth: number;
  measurementHeight: number;
} {
  if (options.flowMode === 'semantic') {
    const semanticContentWidth = options.semantic?.contentWidth;
    if (typeof semanticContentWidth === 'number' && Number.isFinite(semanticContentWidth) && semanticContentWidth > 0) {
      const semanticTop = normalizeMargin(
        options.semantic?.marginTop,
        normalizeMargin(options.margins?.top, DEFAULT_MARGINS.top),
      );
      const semanticBottom = normalizeMargin(
        options.semantic?.marginBottom,
        normalizeMargin(options.margins?.bottom, DEFAULT_MARGINS.bottom),
      );
      const measurementHeight = Math.max(1, SEMANTIC_PAGE_HEIGHT_PX - (semanticTop + semanticBottom));
      const measurementWidth = Math.max(1, Math.floor(semanticContentWidth));
      return {
        measurementWidth,
        measurementHeight,
      };
    }
  }

  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const margins = {
    top: normalizeMargin(options.margins?.top, DEFAULT_MARGINS.top),
    right: normalizeMargin(options.margins?.right, DEFAULT_MARGINS.right),
    bottom: normalizeMargin(options.margins?.bottom, DEFAULT_MARGINS.bottom),
    left: normalizeMargin(options.margins?.left, DEFAULT_MARGINS.left),
  };
  const baseContentWidth = pageSize.w - (margins.left + margins.right);
  const baseContentHeight = pageSize.h - (margins.top + margins.bottom);

  let measurementWidth = resolveMaxColumnWidth(baseContentWidth, options.columns);
  let measurementHeight = baseContentHeight;

  if (blocks && blocks.length > 0) {
    for (const block of blocks) {
      if (block.kind !== 'sectionBreak') continue;
      const sectionPageSize = block.pageSize ?? pageSize;
      const sectionMargins = {
        top: normalizeMargin(block.margins?.top, margins.top),
        right: normalizeMargin(block.margins?.right, margins.right),
        bottom: normalizeMargin(block.margins?.bottom, margins.bottom),
        left: normalizeMargin(block.margins?.left, margins.left),
      };
      const contentWidth = sectionPageSize.w - (sectionMargins.left + sectionMargins.right);
      const contentHeight = sectionPageSize.h - (sectionMargins.top + sectionMargins.bottom);
      if (contentWidth <= 0 || contentHeight <= 0) continue;
      const columnWidth = resolveMaxColumnWidth(contentWidth, ooXmlSectionColumns(block.columns));
      if (columnWidth > measurementWidth) {
        measurementWidth = columnWidth;
      }
      if (contentHeight > measurementHeight) {
        measurementHeight = contentHeight;
      }
    }
  }

  return {
    measurementWidth,
    measurementHeight,
  };
}

const serializeHeaderFooterResults = (
  kind: 'header' | 'footer',
  batch: Awaited<ReturnType<typeof layoutHeaderFooterWithCache>>,
): HeaderFooterLayoutResult[] => {
  const results: HeaderFooterLayoutResult[] = [];
  Object.entries(batch).forEach(([type, value]) => {
    if (!value) return;
    results.push({
      kind,
      type: type as keyof HeaderFooterBatch,
      layout: value.layout,
      blocks: value.blocks,
      measures: value.measures,
    });
  });
  return results;
};

type ChapterContextCache = {
  signature?: string;
  context?: Map<number, ChapterPageInfo>;
};

function* buildBlockByIdSteps(
  blocks: FlowBlock[],
  checkpointEveryBlocks: number | null,
): Generator<LayoutExecutionCheckpoint, ReadonlyMap<string, FlowBlock>, void> {
  const blockById = new Map<string, FlowBlock>();
  for (let index = 0; index < blocks.length; index += 1) {
    if (checkpointEveryBlocks != null && index % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:chapter', index, total: blocks.length };
    }
    const block = blocks[index]!;
    blockById.set(block.id, block);
  }
  return blockById;
}

function drainNumberingSteps<T>(steps: Generator<LayoutExecutionCheckpoint, T, void>): T {
  while (true) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

async function drainNumberingStepsCooperatively<T>(
  steps: Generator<LayoutExecutionCheckpoint, T, void>,
  execution: LayoutExecutionControl,
): Promise<T> {
  try {
    while (true) {
      const step = steps.next();
      if (step.done) return step.value;
      await checkpointLayoutExecution(execution, step.value);
    }
  } finally {
    steps.return?.(undefined as never);
  }
}

function buildBlockById(blocks: FlowBlock[]): ReadonlyMap<string, FlowBlock> {
  return drainNumberingSteps(buildBlockByIdSteps(blocks, null));
}

function buildBlockByIdCooperatively(
  blocks: FlowBlock[],
  execution: LayoutExecutionControl,
): Promise<ReadonlyMap<string, FlowBlock>> {
  return drainNumberingStepsCooperatively(
    buildBlockByIdSteps(blocks, Math.max(1, Math.floor(execution.checkpointEveryBlocks ?? 16))),
    execution,
  );
}

function getFragmentBlockId(fragment: unknown): string {
  if (
    typeof fragment === 'object' &&
    fragment !== null &&
    'blockId' in fragment &&
    typeof (fragment as { blockId?: unknown }).blockId === 'string'
  ) {
    return (fragment as { blockId: string }).blockId;
  }
  return '';
}

function* buildChapterContextSignatureSteps(
  layout: Layout,
  checkpointEveryBlocks: number | null,
): Generator<LayoutExecutionCheckpoint, string, void> {
  let signature = '';
  let fragmentOrdinal = 0;
  for (let pageIndex = 0; pageIndex < layout.pages.length; pageIndex += 1) {
    if (checkpointEveryBlocks != null && pageIndex % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:chapter', index: pageIndex, total: layout.pages.length };
    }
    const page = layout.pages[pageIndex]!;
    const fragmentBlockIds: string[] = [];
    for (const fragment of page.fragments) {
      if (checkpointEveryBlocks != null && fragmentOrdinal % checkpointEveryBlocks === 0) {
        yield { phase: 'numbering-context:chapter', index: fragmentOrdinal };
      }
      fragmentOrdinal += 1;
      fragmentBlockIds.push(getFragmentBlockId(fragment));
    }
    const pageSignature = [page.number, page.sectionIndex ?? 0, page.fragments.length, fragmentBlockIds.join(',')].join(
      ':',
    );
    signature += `${pageIndex === 0 ? '' : '|'}${pageSignature}`;
  }
  return signature;
}

function buildChapterContextSignature(layout: Layout): string {
  return drainNumberingSteps(buildChapterContextSignatureSteps(layout, null));
}

function buildChapterContextSignatureCooperatively(layout: Layout, execution: LayoutExecutionControl): Promise<string> {
  return drainNumberingStepsCooperatively(
    buildChapterContextSignatureSteps(layout, Math.max(1, Math.floor(execution.checkpointEveryBlocks ?? 16))),
    execution,
  );
}

function sectionsHaveChapterNumbering(sections: SectionMetadata[]): boolean {
  return sections.some((section) => {
    const chapterStyle = section.numbering?.chapterStyle;
    return typeof chapterStyle === 'number' && Number.isInteger(chapterStyle) && chapterStyle > 0;
  });
}

const PRELAYOUT_CHAPTER_MARKER_SEPARATOR_RE = /[.\-:\u2013\u2014]/;
const PRELAYOUT_MIN_PAGE_COMPONENT = 10;

function getPrelayoutHeadingLevel(block: FlowBlock): number | undefined {
  if (block.kind !== 'paragraph') {
    return undefined;
  }

  const attrs = (block as ParagraphBlock).attrs;
  const headingLevel = attrs?.headingLevel;
  if (typeof headingLevel === 'number' && Number.isInteger(headingLevel) && headingLevel > 0) {
    return headingLevel;
  }

  const styleId = attrs?.styleId;
  if (typeof styleId !== 'string') {
    return undefined;
  }

  const normalizedStyleId = styleId.replace(/[\s_-]+/g, '').toLowerCase();
  const match = /^heading(\d+)$/.exec(normalizedStyleId);
  if (!match) {
    return undefined;
  }

  const level = Number(match[1]);
  return Number.isInteger(level) && level > 0 ? level : undefined;
}

function getPrelayoutChapterMarkerText(block: FlowBlock, chapterStyle: number): string | undefined {
  const headingLevel = getPrelayoutHeadingLevel(block);
  if (!headingLevel || headingLevel > chapterStyle || block.kind !== 'paragraph') {
    return undefined;
  }

  const attrs = (block as ParagraphBlock).attrs;
  const markerText = normalizeChapterMarkerText(attrs?.wordLayout?.marker?.markerText);
  if (!markerText) {
    const listLevelOrdinal = attrs?.listLevelOrdinal;
    return headingLevel === 1 &&
      typeof listLevelOrdinal === 'number' &&
      Number.isInteger(listLevelOrdinal) &&
      listLevelOrdinal > 0
      ? String(listLevelOrdinal)
      : undefined;
  }

  return markerText.split(PRELAYOUT_CHAPTER_MARKER_SEPARATOR_RE).length <= chapterStyle ? markerText : undefined;
}

function* buildConservativePrelayoutPageResolverSteps(
  blocks: FlowBlock[],
  sections: SectionMetadata[],
  checkpointEveryBlocks: number | null,
): Generator<LayoutExecutionCheckpoint, PageResolver | undefined, void> {
  if (sections.length === 0) {
    return undefined;
  }

  type PrelayoutDisplay = {
    displayText: string;
    displayNumber: number;
    totalPages: number;
    sectionPageCount: number;
    pageFormat: PageNumberFormat;
    chapterNumberText?: string;
    chapterSeparator?: PageNumberChapterSeparator;
  };

  let longestDisplay: PrelayoutDisplay | undefined;
  const considerDisplay = (display: PrelayoutDisplay): void => {
    if (!longestDisplay || display.displayText.length > longestDisplay.displayText.length) {
      longestDisplay = display;
    }
  };

  for (let sectionOrdinal = 0; sectionOrdinal < sections.length; sectionOrdinal += 1) {
    if (checkpointEveryBlocks != null && sectionOrdinal % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:chapter', index: sectionOrdinal, total: sections.length };
    }
    const section = sections[sectionOrdinal]!;
    const sectionStart =
      typeof section.numbering?.start === 'number' && Number.isFinite(section.numbering.start)
        ? section.numbering.start
        : 1;
    const displayNumber = Math.max(sectionStart, PRELAYOUT_MIN_PAGE_COMPONENT);
    const pageFormat = section.numbering?.format ?? 'decimal';

    considerDisplay({
      displayText: formatSectionPageNumberText({ displayNumber, pageFormat }),
      displayNumber,
      totalPages: PRELAYOUT_MIN_PAGE_COMPONENT,
      sectionPageCount: PRELAYOUT_MIN_PAGE_COMPONENT,
      pageFormat,
    });

    const chapterStyle = section.numbering?.chapterStyle;
    if (!(typeof chapterStyle === 'number' && Number.isInteger(chapterStyle) && chapterStyle > 0)) {
      continue;
    }

    for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
      if (checkpointEveryBlocks != null && blockIndex % checkpointEveryBlocks === 0) {
        yield { phase: 'numbering-context:chapter', index: blockIndex, total: blocks.length };
      }
      const block = blocks[blockIndex]!;
      const chapterNumberText = getPrelayoutChapterMarkerText(block, chapterStyle);
      if (!chapterNumberText) {
        continue;
      }

      const chapterSeparator = section.numbering?.chapterSeparator ?? 'hyphen';
      considerDisplay({
        displayText: formatSectionPageNumberText({
          displayNumber,
          pageFormat,
          chapterNumberText,
          chapterSeparator,
        }),
        displayNumber,
        totalPages: PRELAYOUT_MIN_PAGE_COMPONENT,
        sectionPageCount: PRELAYOUT_MIN_PAGE_COMPONENT,
        pageFormat,
        chapterNumberText,
        chapterSeparator,
      });
    }
  }

  if (!longestDisplay) {
    return undefined;
  }

  const resolvedDisplay = longestDisplay;
  return () => resolvedDisplay;
}

function buildConservativePrelayoutPageResolver(
  blocks: FlowBlock[],
  sections: SectionMetadata[],
): PageResolver | undefined {
  return drainNumberingSteps(buildConservativePrelayoutPageResolverSteps(blocks, sections, null));
}

function buildConservativePrelayoutPageResolverCooperatively(
  blocks: FlowBlock[],
  sections: SectionMetadata[],
  execution: LayoutExecutionControl,
): Promise<PageResolver | undefined> {
  return drainNumberingStepsCooperatively(
    buildConservativePrelayoutPageResolverSteps(
      blocks,
      sections,
      Math.max(1, Math.floor(execution.checkpointEveryBlocks ?? 16)),
    ),
    execution,
  );
}

function getChapterContextByPage(
  layout: Layout,
  sections: SectionMetadata[],
  blockById: ReadonlyMap<string, FlowBlock>,
  cache: ChapterContextCache,
): Map<number, ChapterPageInfo> | undefined {
  if (!sectionsHaveChapterNumbering(sections)) {
    return undefined;
  }

  const signature = buildChapterContextSignature(layout);
  if (cache.signature === signature && cache.context) {
    return cache.context;
  }

  const context = buildChapterContextByPage(layout, blockById, sections);
  cache.signature = signature;
  cache.context = context;
  return context;
}

async function getChapterContextByPageCooperatively(
  layout: Layout,
  sections: SectionMetadata[],
  blockById: ReadonlyMap<string, FlowBlock>,
  cache: ChapterContextCache,
  execution: LayoutExecutionControl,
): Promise<Map<number, ChapterPageInfo> | undefined> {
  if (!sectionsHaveChapterNumbering(sections)) {
    return undefined;
  }

  const signature = await buildChapterContextSignatureCooperatively(layout, execution);
  if (cache.signature === signature && cache.context) {
    return cache.context;
  }

  const context = await buildChapterContextByPageCooperatively(layout, blockById, sections, execution);
  cache.signature = signature;
  cache.context = context;
  return context;
}

function* applyNumberingContextToLayoutSteps(
  layout: Layout,
  numberingCtx: NumberingContext,
  reuse?: IncrementalLayoutReuseSummary,
  checkpointEveryBlocks: number | null = null,
): Generator<LayoutExecutionCheckpoint, void, void> {
  for (let pageIndex = 0; pageIndex < layout.pages.length; pageIndex += 1) {
    if (checkpointEveryBlocks != null && pageIndex % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:page', index: pageIndex, total: layout.pages.length };
    }
    if (
      (reuse?.checkpointPageIndex != null && pageIndex < reuse.checkpointPageIndex) ||
      (reuse?.tailAdoption != null &&
        pageIndex >= reuse.tailAdoption.startPageIndex &&
        pageIndex < reuse.tailAdoption.endPageIndexExclusive)
    ) {
      continue;
    }
    const page = layout.pages[pageIndex]!;
    const displayInfo = numberingCtx.displayPages[pageIndex];
    if (!displayInfo) {
      continue;
    }
    page.numberText = displayInfo.displayText;
    page.displayNumber = displayInfo.displayNumber;
    page.pageNumberFormat = displayInfo.pageFormat;
    page.pageNumberChapterText = displayInfo.chapterNumberText;
    page.pageNumberChapterSeparator = displayInfo.chapterSeparator;
  }
}

function applyNumberingContextToLayout(
  layout: Layout,
  numberingCtx: NumberingContext,
  reuse?: IncrementalLayoutReuseSummary,
): void {
  drainNumberingSteps(applyNumberingContextToLayoutSteps(layout, numberingCtx, reuse));
}

function applyNumberingContextToLayoutCooperatively(
  layout: Layout,
  numberingCtx: NumberingContext,
  reuse: IncrementalLayoutReuseSummary | undefined,
  execution: LayoutExecutionControl,
): Promise<void> {
  return drainNumberingStepsCooperatively(
    applyNumberingContextToLayoutSteps(
      layout,
      numberingCtx,
      reuse,
      Math.max(1, Math.floor(execution.checkpointEveryBlocks ?? 16)),
    ),
    execution,
  );
}

function* applyLocalizedSectionNumberingSteps(
  layout: Layout,
  reuse: IncrementalLayoutReuseSummary,
  sections: readonly SectionMetadata[],
  checkpointEveryBlocks: number | null,
): Generator<LayoutExecutionCheckpoint, void, void> {
  const startPageIndex = reuse.checkpointPageIndex ?? 0;
  const endPageIndexExclusive = reuse.tailAdoption?.startPageIndex ?? layout.pages.length;
  const sectionByIndex = new Map<number, SectionMetadata>();
  for (let sectionOrdinal = 0; sectionOrdinal < sections.length; sectionOrdinal += 1) {
    if (checkpointEveryBlocks != null && sectionOrdinal % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:page', index: sectionOrdinal, total: sections.length };
    }
    const section = sections[sectionOrdinal]!;
    sectionByIndex.set(section.sectionIndex, section);
  }
  let priorSectionIndex: number | null = null;
  let sectionPageNumber = 0;
  let displayNumber = 0;
  let firstPageIndex = 0;

  const predecessor = startPageIndex > 0 ? layout.pages[startPageIndex - 1] : undefined;
  if (
    predecessor &&
    Number.isInteger(predecessor.sectionPageNumber) &&
    predecessor.sectionPageNumber! > 0 &&
    Number.isInteger(predecessor.displayNumber) &&
    predecessor.displayNumber! > 0
  ) {
    priorSectionIndex = predecessor.sectionIndex ?? 0;
    sectionPageNumber = predecessor.sectionPageNumber!;
    displayNumber = predecessor.displayNumber!;
    firstPageIndex = startPageIndex;
  }
  for (let pageIndex = firstPageIndex; pageIndex < endPageIndexExclusive; pageIndex += 1) {
    if (checkpointEveryBlocks != null && pageIndex % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:page', index: pageIndex, total: endPageIndexExclusive };
    }
    const page = layout.pages[pageIndex];
    if (!page) continue;
    const sectionIndex = page.sectionIndex ?? 0;
    const numbering = sectionByIndex.get(sectionIndex)?.numbering;
    const sectionStart = numbering?.start;
    const pageFormat = numbering?.format ?? 'decimal';
    sectionPageNumber = priorSectionIndex == null || sectionIndex !== priorSectionIndex ? 1 : sectionPageNumber + 1;
    displayNumber =
      priorSectionIndex == null
        ? (sectionStart ?? 1)
        : sectionIndex !== priorSectionIndex && sectionStart != null
          ? sectionStart
          : displayNumber + 1;
    priorSectionIndex = sectionIndex;
    if (pageIndex < startPageIndex) continue;
    page.number = pageIndex + 1;
    page.sectionPageNumber = sectionPageNumber;
    page.numberText = formatSectionPageNumberText({ displayNumber, pageFormat });
    page.displayNumber = displayNumber;
    page.pageNumberFormat = pageFormat;
    page.pageNumberChapterText = undefined;
    page.pageNumberChapterSeparator = undefined;
  }
}

function applyLocalizedSectionNumbering(
  layout: Layout,
  reuse: IncrementalLayoutReuseSummary,
  sections: readonly SectionMetadata[],
): void {
  drainNumberingSteps(applyLocalizedSectionNumberingSteps(layout, reuse, sections, null));
}

function applyLocalizedSectionNumberingCooperatively(
  layout: Layout,
  reuse: IncrementalLayoutReuseSummary,
  sections: readonly SectionMetadata[],
  execution: LayoutExecutionControl,
): Promise<void> {
  return drainNumberingStepsCooperatively(
    applyLocalizedSectionNumberingSteps(
      layout,
      reuse,
      sections,
      Math.max(1, Math.floor(execution.checkpointEveryBlocks ?? 16)),
    ),
    execution,
  );
}

function buildNumberingContext(
  layout: Layout,
  sections: SectionMetadata[],
  blockById: ReadonlyMap<string, FlowBlock>,
  chapterContextCache: ChapterContextCache,
): NumberingContext {
  const totalPages = layout.pages.length;
  const chapterInfoByPage = getChapterContextByPage(layout, sections, blockById, chapterContextCache);
  const sectionByIndex = new Map(sections.map((section) => [section.sectionIndex, section]));
  const displayPages = computeDisplayPageNumber(layout.pages, sections, chapterInfoByPage).map(
    (displayPage, pageIndex) => ({
      ...displayPage,
      physicalPage: pageIndex + 1,
      pageFormat: sectionByIndex.get(displayPage.sectionIndex)?.numbering?.format ?? 'decimal',
    }),
  );

  return {
    totalPages,
    displayPages,
  };
}

async function buildNumberingContextCooperatively(
  layout: Layout,
  sections: SectionMetadata[],
  blockById: ReadonlyMap<string, FlowBlock>,
  chapterContextCache: ChapterContextCache,
  execution: LayoutExecutionControl,
): Promise<NumberingContext> {
  const totalPages = layout.pages.length;
  const chapterInfoByPage = await getChapterContextByPageCooperatively(
    layout,
    sections,
    blockById,
    chapterContextCache,
    execution,
  );
  const checkpointEveryBlocks = Math.max(1, Math.floor(execution.checkpointEveryBlocks ?? 16));
  const sectionByIndex = new Map<number, SectionMetadata>();
  for (let sectionOrdinal = 0; sectionOrdinal < sections.length; sectionOrdinal += 1) {
    if (sectionOrdinal % checkpointEveryBlocks === 0) {
      await checkpointLayoutExecution(execution, {
        phase: 'numbering-context:page',
        index: sectionOrdinal,
        total: sections.length,
      });
    }
    const section = sections[sectionOrdinal]!;
    sectionByIndex.set(section.sectionIndex, section);
  }

  const computedDisplayPages = await computeDisplayPageNumberCooperatively(
    layout.pages,
    sections,
    chapterInfoByPage,
    execution,
  );
  const displayPages: NumberingContext['displayPages'] = [];
  for (let pageIndex = 0; pageIndex < computedDisplayPages.length; pageIndex += 1) {
    if (pageIndex % checkpointEveryBlocks === 0) {
      await checkpointLayoutExecution(execution, {
        phase: 'numbering-context:page',
        index: pageIndex,
        total: computedDisplayPages.length,
      });
    }
    const displayPage = computedDisplayPages[pageIndex]!;
    displayPages.push({
      ...displayPage,
      physicalPage: pageIndex + 1,
      pageFormat: sectionByIndex.get(displayPage.sectionIndex)?.numbering?.format ?? 'decimal',
    });
  }

  return { totalPages, displayPages };
}

async function remeasureAffectedBlocks(
  blocks: FlowBlock[],
  measures: Measure[],
  affectedBlockIds: Set<string>,
  perBlockConstraints: Array<{ maxWidth: number; maxHeight: number }>,
  measureBlock: (block: FlowBlock, constraints: { maxWidth: number; maxHeight: number }) => Promise<Measure>,
  fontSignature: string,
  measureCache?: MeasureCache<Measure>,
  execution?: LayoutExecutionControl,
): Promise<Measure[]> {
  const updatedMeasures: Measure[] = [...measures];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];

    if (!affectedBlockIds.has(block.id)) {
      continue;
    }

    if (execution) {
      await checkpointLayoutExecution(execution, { phase: 'page-token:prepare', index: i, total: blocks.length });
    }

    try {
      const postBodyLayoutConstraints = { ...perBlockConstraints[i] };
      Object.defineProperty(postBodyLayoutConstraints, V2_RENDER_DIAGNOSTIC_POST_BODY_LAYOUT_MEASUREMENT, {
        configurable: true,
        enumerable: true,
        value: true,
      });
      const newMeasure = await measureBlock(block, postBodyLayoutConstraints);

      updatedMeasures[i] = newMeasure;

      const blockConstraints = perBlockConstraints[i];
      measureCache?.set(block, blockConstraints.maxWidth, blockConstraints.maxHeight, newMeasure, fontSignature);
    } catch (error) {
      throwIfLayoutExecutionAborted(execution);
      if (isPrivateV2SourceToLayoutFailure(error)) throw markPostBodyLayoutFailure(error);
      console.warn(`[incrementalLayout] Failed to re-measure block ${block.id} after token resolution:`, error);
    }
  }

  return updatedMeasures;
}
