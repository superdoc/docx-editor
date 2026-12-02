import type { FloatingObjectManager } from './floating-objects';
import type { PageState } from './paginator';
import { coupledFootnoteBodyBottom, footnoteQueueDemand, type FootnotePageFlow } from './footnote-page-flow';
import type {
  PageMargins,
  ParagraphBlock,
  ParagraphMeasure,
  Line,
  ParaFragment,
  ImageBlock,
  ImageMeasure,
  ImageFragment,
  ImageFragmentMetadata,
  DrawingBlock,
  DrawingMeasure,
  DrawingFragment,
  Fragment,
  ParagraphBorders,
  TableAnchor,
  TableWrap,
  TableBlock,
  TableMeasure,
  ParagraphLineRegion,
  ColumnLayoutForAnchor,
} from '@superdoc/contracts';
import {
  computeFragmentPmRange,
  findLineIndexForRunOrdinal,
  normalizeLines,
  extractBlockPmRange,
  isEmptyTextParagraph,
  shouldSuppressOwnSpacing,
  collapseSpacingBefore,
  rewindPreviousParagraphTrailing,
  computeParagraphLayoutStartY,
} from './layout-utils.js';
import { resolveTextboxContentMeasures } from './layout-textbox.js';
import {
  resolveAnchoredGraphicY,
  resolveAnchoredGraphicX,
  getFragmentZIndex,
  isPositionedParagraphFrame,
} from '@superdoc/contracts';
import { createAnchoredTableFragment, isAnchoredTableFullWidth } from './layout-table.js';
import { clampPageRelativeFloatingTableY } from './floating-table-anchor.js';
import { paragraphContinuation } from './paragraph-continuation.js';
import type { AnchoredTable } from './anchors.js';

const PX_PER_PT = 96 / 72;

const REMEASURE_WIDTH_EPSILON_PX = 0.5;

const spacingDebugEnabled = false;

function isLineScopedTblpY(firstLineHeight: number, offsetV: number): boolean {
  if (firstLineHeight <= 0) return offsetV <= 1;
  return offsetV <= firstLineHeight * 1.5;
}

function anchorForLineScopedFormField(
  anchor: TableAnchor | undefined,
  tableHeight: number,
  firstLineHeight: number,
  layoutOffsetV?: number,
  lineScopedOnAnchor = false,
  wrapType: TableWrap['type'] | undefined = 'None',
): TableAnchor | undefined {
  if (!anchor) return anchor;
  if ((anchor.vRelativeFrom ?? 'paragraph') !== 'paragraph') return anchor;
  if (wrapType !== 'None') return anchor;
  if (!lineScopedOnAnchor) return anchor;
  const offsetV = layoutOffsetV ?? anchor.offsetV ?? 0;
  if (anchor.alignV || firstLineHeight <= 0 || tableHeight <= firstLineHeight) return anchor;
  if (!isLineScopedTblpY(firstLineHeight, offsetV)) return anchor;
  return { ...anchor, vRelativeFrom: 'paragraph', alignV: 'center', offsetV: 0 };
}

type GraphicPlacementAnchorY = Parameters<typeof resolveAnchoredGraphicY>[0]['anchor'];

function graphicAnchorY(anchor: TableAnchor | undefined): GraphicPlacementAnchorY {
  if (!anchor) return undefined;
  const alignV = anchor.alignV;
  const mappedAlignV =
    alignV === 'top' || alignV === 'center' || alignV === 'bottom' || alignV === 'inside' || alignV === 'outside'
      ? alignV
      : undefined;
  return { vRelativeFrom: anchor.vRelativeFrom, alignV: mappedAlignV, offsetV: anchor.offsetV };
}

function graphicAnchorH(anchor: TableAnchor): Parameters<typeof resolveAnchoredGraphicX>[0] {
  const alignH = anchor.alignH;
  const mappedAlignH =
    alignH === 'left' || alignH === 'center' || alignH === 'right' || alignH === 'inside' || alignH === 'outside'
      ? alignH
      : undefined;
  return {
    hRelativeFrom: anchor.hRelativeFrom,
    alignH: mappedAlignH,
    offsetH: anchor.offsetH,
  };
}

/**
 * SD-2656: ordered footnote anchor entry. The body slicer reads the candidate
 * anchors for a given PM range and pushes them onto `PageState.footnoteAnchorsThisPage`
 * after committing the slice; the demand formula consumes the resulting list.
 */
export type FootnoteAnchorRef = {
  pmPos: number;
  /** Exact run in this paragraph; absent for legacy or containing-table anchors. */
  runOrdinal?: number;
  refId: string;
  fullHeight: number;
  firstLineHeight: number;
  rowIndex?: number;
};

type WordLayoutAttrs = {
  textStartMode?: 'paragraph';
  marker?: {
    markerBoxWidthPx?: number;
  };
  firstLineIndentMode?: boolean;
  textStartPx?: number;
};

type ParagraphSpacingAttrs = {
  before?: number;
  after?: number;
  lineSpaceBefore?: number;
  lineSpaceAfter?: number;
};

type ParagraphBlockAttrs = {
  spacing?: ParagraphSpacingAttrs;
  spacingExplicit?: {
    before?: boolean;
    after?: boolean;
    line?: boolean;
  };
  styleId?: string;
  contextualSpacing?: boolean | string | number;
  wordLayout?: WordLayoutAttrs;
  frame?: {
    wrap?: string;
    x?: number;
    y?: number;
    xAlign?: 'left' | 'right' | 'center';
  };
  floatAlignment?: unknown;
  keepLines?: boolean;
  widowControl?: boolean;
  borders?: ParagraphBorders;
};

const spacingDebugLog = (..._args: unknown[]): void => {
  if (!spacingDebugEnabled) return;
};

const getParagraphAttrs = (block: ParagraphBlock): ParagraphBlockAttrs | undefined => {
  if (!block.attrs || typeof block.attrs !== 'object') {
    return undefined;
  }
  return block.attrs as ParagraphBlockAttrs;
};

const asString = (value: unknown): string | undefined => {
  return typeof value === 'string' ? value : undefined;
};

const asBoolean = (value: unknown): boolean => {
  if (value === true || value === 1) return true;
  if (typeof value === 'string') {
    const normalized = value.toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'on';
  }
  return false;
};

const asSafeNumber = (value: unknown): number => {
  if (typeof value !== 'number') {
    return 0;
  }
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
};

const hashBorders = (borders?: ParagraphBorders): string | undefined => {
  if (!borders) return undefined;
  const side = (b?: { style?: string; width?: number; color?: string; space?: number }) =>
    b ? `${b.style ?? ''},${b.width ?? 0},${b.color ?? ''},${b.space ?? 0}` : '';
  return `${side(borders.top)}|${side(borders.right)}|${side(borders.bottom)}|${side(borders.left)}|${side(borders.between)}`;
};

const computeBorderVerticalExpansion = (borders?: ParagraphBorders): { top: number; bottom: number } => {
  if (!borders) return { top: 0, bottom: 0 };

  const topSpace = (borders.top?.space ?? 0) * PX_PER_PT;
  const topWidth = borders.top?.width ?? 0;
  const top = topSpace + topWidth;

  const bottomSpace = (borders.bottom?.space ?? 0) * PX_PER_PT;
  const bottomWidth = borders.bottom?.width ?? 0;
  const bottom = bottomSpace + bottomWidth;

  return { top, bottom };
};

function calculateFirstLineIndent(block: ParagraphBlock, measure: ParagraphMeasure): number {
  const wordLayout = block.attrs?.wordLayout as WordLayoutAttrs | undefined;

  if (!wordLayout?.firstLineIndentMode || wordLayout.textStartMode === 'paragraph') {
    return 0;
  }

  if (!wordLayout.marker || !measure.marker) {
    return 0;
  }

  const markerWidthRaw = measure.marker.markerWidth ?? wordLayout.marker.markerBoxWidthPx ?? 0;
  const markerWidth = Number.isFinite(markerWidthRaw) && markerWidthRaw >= 0 ? markerWidthRaw : 0;

  const gutterWidthRaw = measure.marker.gutterWidth ?? 0;
  const gutterWidth = Number.isFinite(gutterWidthRaw) && gutterWidthRaw >= 0 ? gutterWidthRaw : 0;

  return markerWidth + gutterWidth;
}

export type ParagraphLayoutContext = {
  incomingFootnoteDemand?: FootnotePageFlow['incomingDemand'];
  legacyIncomingFootnoteDemand?: (pageIndex: number) => { height: number; refs: number } | undefined;
  block: ParagraphBlock;
  measure: ParagraphMeasure;
  columnWidth: number;
  columnWidthForState?: (state: PageState) => number;
  ensurePage: () => PageState;
  advanceColumn: (state: PageState) => PageState;
  columnX: (state: PageState, columnIndex?: number) => number;
  floatManager: FloatingObjectManager;
  remeasureParagraph?: (
    block: ParagraphBlock,
    maxWidth: number,
    firstLineIndent?: number,
    lineRegions?: readonly (readonly ParagraphLineRegion[])[],
  ) => ParagraphMeasure;
  /**
   * Override the paragraph's spacing-after value. Used when contextual spacing
   * should suppress spacing between this paragraph and the next (same-style) paragraph.
   * When undefined, uses the value from block.attrs.spacing.after.
   */
  overrideSpacingAfter?: number;
  /** A keep-next preflight moved this paragraph to a fresh page. */
  suppressSpacingBefore?: boolean;
  /**
   * SD-3049 / SD-2656: footnote demand under the ordered-cluster rule.
   *
   *   demand = sum(fullHeight of cluster[0..N-1]) + firstLineHeight(cluster[N-1])
   *
   * where `cluster` is the ordered list of footnote anchors on the page. The
   * caller passes the already-committed anchors (from PageState) plus the
   * candidate range; this returns the demand assuming the candidate range is
   * appended to the page's cluster.
   *
   * With no committed list, the in-range anchors are treated as the full
   * cluster. With no range, returns the whole-block demand.
   */
  getFootnoteDemandForBlockId?: (
    blockId: string,
    pmStart?: number,
    pmEnd?: number,
    committed?: ReadonlyArray<FootnoteAnchorRef>,
  ) => number;

  /**
   * SD-2656: returns the ordered anchor entries in `[pmStart, pmEnd]` so the
   * slicer can push them onto PageState after accepting a candidate line.
   */
  getFootnoteAnchorsForBlockId?: (
    blockId: string,
    pmStart?: number,
    pmEnd?: number,
  ) => ReadonlyArray<FootnoteAnchorRef>;

  /**
   * SD-2656: companion to getFootnoteDemandForBlockId — returns the number
   * of footnote refs anchored in a given PM range of this block. Used to
   * compute band overhead (separator + per-extra-ref gap + safety margin)
   * for the candidate slice.
   */
  getFootnoteRefCountForBlockId?: (blockId: string, pmStart?: number, pmEnd?: number) => number;

  /**
   * SD-2656: per-page footnote-band overhead in pixels for a given number of
   * anchored refs. The slicer's `effectiveBottom` budget must match the
   * planner's, otherwise body packs onto a page whose band cannot fit the
   * refs. Source of truth lives in the planner (incrementalLayout.ts) and
   * derives from `topPadding + dividerHeight + separatorSpacingBefore +
   * (refs-1)*gap`. When not provided, the slicer falls back to a default
   * formula that matches the planner's default values.
   */
  getFootnoteBandOverhead?: (refsTotal: number) => number;
  /**
   * True when this paragraph exists only as a split line-break carrier for an
   * anchored sibling from the same source paragraph. The paragraph must remain
   * anchorable, but it must not emit its own visible fragment or consume
   * vertical layout height.
   */
  layoutOnlyAnchorCarrier?: boolean;
  /**
   * Keep positioned objects on the page that owns this zero-height carrier.
   * A carrier immediately before a forcing sectPr belongs to the preceding
   * section; moving its object for page-fit would insert an extra page before
   * the section break and detach it from its authored paragraph anchor.
   */
  preserveAnchorCarrierPage?: boolean;
  /**
   * True when a split line-break carrier carries paragraph spacing that should
   * remain in the flow. The carrier reserves one line plus spacing instead of
   * using the standalone line-break measure, which would double-count the soft
   * break after the paragraph was split around the anchored sibling.
   */
  collapseSplitLineBreakCarrier?: boolean;
  /** Whether a wrap=around positioned frame advances the surrounding story flow. */
  positionedFrameAffectsFlow?: boolean;
};

export type AnchoredDrawingEntry = {
  block: ImageBlock | DrawingBlock;
  measure: ImageMeasure | DrawingMeasure;
};

export type ParagraphAnchorsContext = {
  anchoredDrawings?: AnchoredDrawingEntry[];
  anchoredTables?: AnchoredTable[];
  resolveCurrentTable?: (id: string, measure: TableMeasure) => TableBlock;
  columnWidth: number;
  pageWidth: number;
  pageMargins: PageMargins;
  pagePositionedTableFitHeight?: number;
  columns: ColumnLayoutForAnchor;
  placedAnchoredIds: Set<string>;
};

const ANCHORED_DRAWING_PAGE_FIT_EPSILON_PX = 0.01;

function shouldAdvanceForParagraphRelativeDrawing(
  entries: AnchoredDrawingEntry[] | undefined,
  state: PageState,
  explicitParagraphAnchorY: number,
  legacyParagraphAnchorY: number,
  firstLineHeight: number,
  pageBottomMargin: number,
): boolean {
  if (!entries?.length || state.cursorY <= state.topMargin) return false;

  const contentHeight = Math.max(0, state.contentBottom - state.topMargin);
  return entries.some((entry) => {
    const anchor = entry.block.anchor;
    const objectHeight = entry.measure.height ?? 0;
    const wrapType = entry.block.wrap?.type ?? 'Inline';
    const block = entry.block;
    const isOverlay =
      block.kind === 'image' ||
      (block.kind === 'drawing' &&
        ((block.drawingKind === 'vectorShape' && block.textContent == null && block.textWarp == null) ||
          (block.drawingKind === 'textboxShape' &&
            block.shapeKind === 'rect' &&
            (block.textWarp == null || block.textWarp.preset === 'textNoShape'))));
    if (
      isOverlay &&
      anchor?.isAnchored === true &&
      anchor.vRelativeFrom === 'paragraph' &&
      wrapType === 'None' &&
      anchor.behindDoc === false &&
      entry.block.wrap?.behindDoc !== true
    ) {
      return false;
    }
    if (
      (anchor?.vRelativeFrom != null && anchor.vRelativeFrom !== 'paragraph') ||
      wrapType === 'Inline' ||
      objectHeight <= 0 ||
      objectHeight > contentHeight + ANCHORED_DRAWING_PAGE_FIT_EPSILON_PX
    ) {
      return false;
    }

    const anchorY = resolveAnchoredGraphicY({
      anchor,
      objectHeight,
      contentTop: state.topMargin,
      contentBottom: state.contentBottom,
      pageBottomMargin,
      anchorParagraphY: anchor?.vRelativeFrom == null ? legacyParagraphAnchorY : explicitParagraphAnchorY,
      firstLineHeight,
      pageNumber: state.page.number,
    });
    return anchorY + objectHeight > state.contentBottom + ANCHORED_DRAWING_PAGE_FIT_EPSILON_PX;
  });
}

const collapseSplitLineBreakCarrierLines = (lines: Line[], collapse: boolean | undefined): Line[] => {
  return collapse && lines.length > 1 ? lines.slice(0, 1) : lines;
};

export function* layoutParagraphBlockSteps(
  ctx: ParagraphLayoutContext,
  anchors?: ParagraphAnchorsContext,
): Generator<{ index: number; total: number }, void, void> {
  const { block, measure, ensurePage, advanceColumn, columnX, floatManager } = ctx;
  let columnWidth = ctx.columnWidth;
  const remeasureParagraph = ctx.remeasureParagraph;
  let reportedInlineBoxRemeasureDrop = false;
  const blockForRemeasure = (source = block): ParagraphBlock => {
    if (!source.inlineBoxes?.length) return source;
    if (!reportedInlineBoxRemeasureDrop) {
      reportedInlineBoxRemeasureDrop = true;
      console.warn(
        `layout.inline-box-remeasure-unsupported: dropped ${source.inlineBoxes.length} inline box(es) from paragraph ${block.id}`,
      );
    }
    return { ...source, inlineBoxes: undefined };
  };

  const blockAttrs = getParagraphAttrs(block);
  const frame = blockAttrs?.frame;
  const positionedFrameYOffset =
    (frame?.wrap === 'none' || frame?.wrap === 'around') && typeof frame.y === 'number' && Number.isFinite(frame.y)
      ? frame.y
      : 0;

  let lines = collapseSplitLineBreakCarrierLines(normalizeLines(measure), ctx.collapseSplitLineBreakCarrier);

  const measurementWidth = lines[0]?.maxWidth;
  const paraIndent = (block.attrs as { indent?: { left?: number; right?: number } } | undefined)?.indent;
  const indentLeft = typeof paraIndent?.left === 'number' && Number.isFinite(paraIndent.left) ? paraIndent.left : 0;
  const indentRight = typeof paraIndent?.right === 'number' && Number.isFinite(paraIndent.right) ? paraIndent.right : 0;
  const negativeLeftIndent = indentLeft < 0 ? indentLeft : 0;
  const negativeRightIndent = indentRight < 0 ? indentRight : 0;
  const remeasureWidth = Math.max(1, columnWidth - indentLeft - indentRight);
  const measuredAtMaxWidth = measure.measuredAtMaxWidth;
  const needsRemeasureForColumnWidth =
    typeof measuredAtMaxWidth === 'number' && Number.isFinite(measuredAtMaxWidth)
      ? Math.abs(measuredAtMaxWidth - columnWidth) > REMEASURE_WIDTH_EPSILON_PX
      : typeof measurementWidth === 'number' && measurementWidth > remeasureWidth;
  let didRemeasureForColumnWidth = false;
  let remeasuredMarkerInfo: ParagraphMeasure['marker'] | undefined;
  if (typeof remeasureParagraph === 'function' && needsRemeasureForColumnWidth) {
    const firstLineIndent = calculateFirstLineIndent(block, measure);
    const newMeasure = remeasureParagraph(blockForRemeasure(), columnWidth, firstLineIndent);
    const newLines = collapseSplitLineBreakCarrierLines(normalizeLines(newMeasure), ctx.collapseSplitLineBreakCarrier);
    lines = newLines;
    didRemeasureForColumnWidth = true;
    if (newMeasure.marker) {
      remeasuredMarkerInfo = newMeasure.marker;
    }
  }

  let fromLine = 0;
  const attrs = getParagraphAttrs(block);
  const widowControl = attrs?.widowControl !== false;
  const spacing = attrs?.spacing ?? {};
  const spacingExplicit = attrs?.spacingExplicit;
  const styleId = asString(attrs?.styleId);
  const contextualSpacing = asBoolean(attrs?.contextualSpacing);
  let spacingBefore = Math.max(0, Number(spacing.before ?? spacing.lineSpaceBefore ?? 0));
  let spacingAfter = ctx.overrideSpacingAfter ?? Math.max(0, Number(spacing.after ?? spacing.lineSpaceAfter ?? 0));
  const emptyTextParagraph = isEmptyTextParagraph(block);
  if (emptyTextParagraph && spacingExplicit) {
    if (!spacingExplicit.before) spacingBefore = 0;
    if (!spacingExplicit.after) spacingAfter = 0;
  }
  const baseSpacingBefore = spacingBefore;
  if (ctx.suppressSpacingBefore) spacingBefore = 0;
  let appliedSpacingBefore = spacingBefore === 0;
  let lastState: PageState | null = null;
  if (spacingDebugEnabled) {
    spacingDebugLog('paragraph spacing attrs', {
      blockId: block.id,
      spacingAttrs: spacing,
      spacingBefore,
      spacingAfter,
    });
  }

  let previewState = ensurePage();

  const rawBorderExpansion = computeBorderVerticalExpansion(attrs?.borders);
  const currentBorderHash = hashBorders(attrs?.borders);
  let inBorderGroup = currentBorderHash != null && currentBorderHash === previewState.lastParagraphBorderHash;
  let borderExpansion = {
    top: inBorderGroup ? 0 : rawBorderExpansion.top,
    bottom: rawBorderExpansion.bottom,
  };
  let borderVertical = borderExpansion.top + borderExpansion.bottom;

  const resolveParagraphOrigins = () => {
    const suppressSpacingBefore = shouldSuppressOwnSpacing(
      styleId,
      contextualSpacing,
      previewState.lastParagraphStyleId,
    );
    const rewindTrailingFromPrevious = shouldSuppressOwnSpacing(
      previewState.lastParagraphStyleId,
      previewState.lastParagraphContextualSpacing,
      styleId,
    );
    const floatScanStartY = computeParagraphLayoutStartY({
      cursorY: previewState.cursorY,
      spacingBefore,
      trailingSpacing: previewState.trailingSpacing,
      suppressSpacingBefore,
      rewindTrailingFromPrevious,
    });
    const preSpacingOrigin = Math.max(
      previewState.topMargin,
      floatScanStartY - (suppressSpacingBefore ? 0 : spacingBefore),
    );
    const paragraphRelativeDrawingOrigin = Math.max(
      previewState.topMargin,
      computeParagraphLayoutStartY({
        cursorY: previewState.cursorY,
        spacingBefore: 0,
        trailingSpacing: previewState.trailingSpacing,
        rewindTrailingFromPrevious,
      }),
    );
    return {
      paragraphAnchorBaseY: floatScanStartY + borderExpansion.top - (inBorderGroup ? rawBorderExpansion.bottom : 0),
      paragraphRelativeDrawingAnchorBaseY:
        paragraphRelativeDrawingOrigin + borderExpansion.top - (inBorderGroup ? rawBorderExpansion.bottom : 0),
      paragraphDrawingAnchorBaseY:
        preSpacingOrigin + borderExpansion.top - (inBorderGroup ? rawBorderExpansion.bottom : 0),
      paragraphTableAnchorBaseY:
        preSpacingOrigin +
        borderExpansion.top -
        (inBorderGroup ? rawBorderExpansion.bottom : 0) +
        positionedFrameYOffset,
    };
  };

  let paragraphOrigins = resolveParagraphOrigins();
  if (
    !ctx.preserveAnchorCarrierPage &&
    shouldAdvanceForParagraphRelativeDrawing(
      anchors?.anchoredDrawings,
      previewState,
      paragraphOrigins.paragraphRelativeDrawingAnchorBaseY,
      paragraphOrigins.paragraphAnchorBaseY,
      measure.lines?.[0]?.lineHeight || measure.totalHeight || 0,
      anchors?.pageMargins.bottom ?? 0,
    )
  ) {
    const previousPageNumber = previewState.page.number;
    previewState = advanceColumn(previewState);
    if (
      previewState.page.number !== previousPageNumber &&
      Math.abs(previewState.cursorY - previewState.topMargin) < 1e-6
    ) {
      // SD-5282: Word drops spaceBefore when a drawing carrier paragraph moves to a fresh page.
      spacingBefore = 0;
      appliedSpacingBefore = true;
    }
    inBorderGroup = currentBorderHash != null && currentBorderHash === previewState.lastParagraphBorderHash;
    borderExpansion = {
      top: inBorderGroup ? 0 : rawBorderExpansion.top,
      bottom: rawBorderExpansion.bottom,
    };
    borderVertical = borderExpansion.top + borderExpansion.bottom;
    paragraphOrigins = resolveParagraphOrigins();
  }

  const paragraphAnchorBaseY = paragraphOrigins.paragraphAnchorBaseY;
  const paragraphDrawingAnchorBaseY = paragraphOrigins.paragraphDrawingAnchorBaseY;
  const paragraphRelativeDrawingAnchorBaseY = paragraphOrigins.paragraphRelativeDrawingAnchorBaseY;
  const paragraphTableAnchorBaseY = paragraphOrigins.paragraphTableAnchorBaseY;

  const registerAnchoredDrawings = () => {
    if (!anchors?.anchoredDrawings?.length) return;
    for (const entry of anchors.anchoredDrawings) {
      if (anchors.placedAnchoredIds.has(entry.block.id)) continue;
      const state = ensurePage();

      const contentTop = state.topMargin;
      const contentBottom = state.contentBottom;
      // SD-4125: Word resolves VML paragraph offsets after spaceBefore and DrawingML ones before it.
      const anchorParagraphY =
        entry.block.anchor?.vRelativeFrom === 'paragraph'
          ? paragraphRelativeDrawingAnchorBaseY
          : entry.block.anchor?.vRelativeFrom == null
            ? paragraphAnchorBaseY
            : paragraphDrawingAnchorBaseY;
      const anchorY = resolveAnchoredGraphicY({
        anchor: entry.block.anchor,
        objectHeight: entry.measure.height,
        contentTop,
        contentBottom,
        pageBottomMargin: anchors.pageMargins.bottom ?? 0,
        anchorParagraphY,
        firstLineHeight: measure.lines?.[0]?.lineHeight || measure.totalHeight || 0,
        pageNumber: state.page.number,
      });

      floatManager.registerDrawing(entry.block, entry.measure, anchorY, state.columnIndex, state.page.number);

      const anchorX = entry.block.anchor
        ? resolveAnchoredGraphicX(
            entry.block.anchor,
            state.columnIndex,
            anchors.columns,
            entry.measure.width,
            { left: anchors.pageMargins.left, right: anchors.pageMargins.right },
            anchors.pageWidth,
            { pageNumber: state.page.number },
          )
        : columnX(state);

      const pmRange = extractBlockPmRange(entry.block);
      if (entry.block.kind === 'image' && entry.measure.kind === 'image') {
        const pageContentHeight = Math.max(0, state.contentBottom - state.topMargin);
        const relativeFrom = entry.block.anchor?.hRelativeFrom ?? 'column';
        const marginLeft = anchors.pageMargins.left ?? 0;
        const marginRight = anchors.pageMargins.right ?? 0;
        let maxWidth: number;
        if (relativeFrom === 'page') {
          maxWidth = anchors.columns.count === 1 ? anchors.pageWidth - marginLeft - marginRight : anchors.pageWidth;
        } else if (relativeFrom === 'margin') {
          maxWidth = anchors.pageWidth - marginLeft - marginRight;
        } else {
          maxWidth = anchors.columns.width;
        }

        const aspectRatio =
          entry.measure.width > 0 && entry.measure.height > 0 ? entry.measure.width / entry.measure.height : 1.0;
        const minWidth = 20;
        const minHeight = minWidth / aspectRatio;

        const metadata: ImageFragmentMetadata = {
          originalWidth: entry.measure.width,
          originalHeight: entry.measure.height,
          maxWidth,
          maxHeight: pageContentHeight,
          aspectRatio,
          minWidth,
          minHeight,
        };

        const fragment: ImageFragment = {
          kind: 'image',
          blockId: entry.block.id,
          x: anchorX,
          y: anchorY,
          width: entry.measure.width,
          height: entry.measure.height,
          isAnchored: true,
          behindDoc: entry.block.anchor?.behindDoc === true,
          zIndex: getFragmentZIndex(entry.block),
          metadata,
          sourceAnchor: entry.block.sourceAnchor,
        };
        if (pmRange.pmStart != null) fragment.pmStart = pmRange.pmStart;
        if (pmRange.pmEnd != null) fragment.pmEnd = pmRange.pmEnd;
        state.page.fragments.push(fragment);
      } else if (entry.block.kind === 'drawing' && entry.measure.kind === 'drawing') {
        const contentMeasures =
          entry.block.drawingKind === 'textboxShape'
            ? resolveTextboxContentMeasures(entry.block, entry.measure, remeasureParagraph)
            : undefined;
        const fragment: DrawingFragment = {
          kind: 'drawing',
          blockId: entry.block.id,
          drawingKind: entry.block.drawingKind,
          x: anchorX,
          y: anchorY,
          width: entry.measure.width,
          height: entry.measure.height,
          geometry: entry.measure.geometry,
          scale: entry.measure.scale,
          isAnchored: true,
          behindDoc: entry.block.anchor?.behindDoc === true,
          zIndex: getFragmentZIndex(entry.block),
          drawingContentId: entry.block.drawingContentId,
          sourceAnchor: entry.block.sourceAnchor,
        };
        if (contentMeasures) {
          fragment.contentMeasures = contentMeasures;
          const textboxId = entry.block.attrs?.textboxId;
          if (typeof textboxId === 'string' && textboxId.length > 0) fragment.textboxId = textboxId;
        }
        if (entry.block.drawingKind === 'shapeGroup' && entry.measure.groupChildContentMeasures) {
          fragment.groupChildContentMeasures = entry.measure.groupChildContentMeasures;
        }
        if (pmRange.pmStart != null) fragment.pmStart = pmRange.pmStart;
        if (pmRange.pmEnd != null) fragment.pmEnd = pmRange.pmEnd;
        state.page.fragments.push(fragment);
      }

      anchors.placedAnchoredIds.add(entry.block.id);
    }
  };

  registerAnchoredDrawings();

  if (ctx.layoutOnlyAnchorCarrier) {
    return;
  }

  const registeredAnchoredTablePlacements = new Map<
    string,
    {
      page: PageState['page'];
      fragment: ReturnType<typeof createAnchoredTableFragment>;
      columnIndex: number;
      paragraphBaseY: number;
    }
  >();

  const registerAnchoredTablesAt = (paragraphContentStartY: number, entries: AnchoredTable[]) => {
    if (!entries.length) return;
    const columnWidthForTable = anchors!.columnWidth;
    let nextStackY = Number.NEGATIVE_INFINITY;
    for (const entry of entries) {
      if (anchors!.placedAnchoredIds.has(entry.block.id)) continue;
      const state = ensurePage();
      const contentTop = state.topMargin;
      const contentBottom = state.contentBottom;
      const totalWidth = entry.measure.totalWidth ?? 0;
      if (
        isAnchoredTableFullWidth(
          entry.block,
          entry.measure,
          columnWidthForTable,
          anchors!.pagePositionedTableFitHeight ??
            contentBottom + (state.page.margins?.bottom ?? anchors!.pageMargins.bottom ?? 0),
        )
      ) {
        continue;
      }

      if (anchors!.resolveCurrentTable) entry.block = anchors!.resolveCurrentTable(entry.block.id, entry.measure);

      const layoutOffsetV = entry.layoutOffsetV;
      const firstLineHeight = measure.lines?.[0]?.lineHeight || measure.totalHeight || 0;
      const wrapType = entry.block.wrap?.type ?? 'None';
      const anchorForY = anchorForLineScopedFormField(
        layoutOffsetV != null && entry.block.anchor
          ? { ...entry.block.anchor, offsetV: layoutOffsetV }
          : entry.block.anchor,
        entry.measure.totalHeight ?? 0,
        firstLineHeight,
        layoutOffsetV,
        entry.lineScopedOnAnchor === true,
        wrapType,
      );
      const resolvedAnchorY = resolveAnchoredGraphicY({
        anchor: graphicAnchorY(anchorForY),
        objectHeight: entry.measure.totalHeight ?? 0,
        contentTop,
        contentBottom,
        pageBottomMargin: state.page.margins?.bottom ?? anchors!.pageMargins.bottom ?? 0,
        anchorParagraphY: paragraphContentStartY,
        firstLineHeight,
        pageNumber: state.page.number,
      });
      const stackedAnchorY = wrapType === 'None' ? resolvedAnchorY : Math.max(resolvedAnchorY, nextStackY);
      const anchorY = clampPageRelativeFloatingTableY(entry.block, stackedAnchorY);

      floatManager.registerTable(entry.block, entry.measure, anchorY, state.columnIndex, state.page.number);

      const anchorX = entry.block.anchor
        ? resolveAnchoredGraphicX(
            graphicAnchorH(entry.block.anchor),
            state.columnIndex,
            anchors!.columns,
            totalWidth,
            { left: anchors!.pageMargins.left, right: anchors!.pageMargins.right },
            anchors!.pageWidth,
            { pageNumber: state.page.number },
          )
        : columnX(state);

      const fragment = createAnchoredTableFragment(entry.block, entry.measure, anchorX, anchorY);
      state.page.fragments.push(fragment);
      registeredAnchoredTablePlacements.set(entry.block.id, {
        page: state.page,
        fragment,
        columnIndex: state.columnIndex,
        paragraphBaseY: paragraphContentStartY,
      });
      anchors!.placedAnchoredIds.add(entry.block.id);

      if (wrapType !== 'None') {
        const bottom = anchorY + (entry.measure.totalHeight ?? 0);
        const distBottom = entry.block.wrap?.distBottom ?? 0;
        nextStackY = Math.max(nextStackY, bottom + distBottom);
      }
    }
  };

  const anchoredTablesForPara = anchors?.anchoredTables ?? [];
  registerAnchoredTablesAt(paragraphTableAnchorBaseY, anchoredTablesForPara);

  const pageHasNonTableAnchorContent = (state: PageState): boolean => {
    const registeredFragments = new Set<Fragment>(
      [...registeredAnchoredTablePlacements.values()]
        .filter((placement) => placement.page === state.page)
        .map((placement) => placement.fragment),
    );
    return state.page.fragments.some((fragment) => !registeredFragments.has(fragment));
  };

  const relocateAnchoredTablesToFirstSlice = (state: PageState): void => {
    if (registeredAnchoredTablePlacements.size === 0) return;
    // SD-3546: Word measures paragraph-relative tblpY from before the paragraph spaceBefore.
    const paragraphBaseY =
      Math.max(state.topMargin, state.cursorY - spacingBefore) + borderExpansion.top + positionedFrameYOffset;
    const alreadyCurrent = [...registeredAnchoredTablePlacements.values()].every(
      (placement) =>
        placement.page === state.page &&
        placement.columnIndex === state.columnIndex &&
        Math.abs(placement.paragraphBaseY - paragraphBaseY) < 0.01,
    );
    if (alreadyCurrent) return;

    for (const [blockId, placement] of registeredAnchoredTablePlacements) {
      const fragmentIndex = placement.page.fragments.indexOf(placement.fragment);
      if (fragmentIndex >= 0) placement.page.fragments.splice(fragmentIndex, 1);
      anchors!.placedAnchoredIds.delete(blockId);
    }
    registeredAnchoredTablePlacements.clear();
    registerAnchoredTablesAt(paragraphBaseY, anchoredTablesForPara);
  };

  const isOverlayFrame = frame?.wrap === 'none';
  const isFlowPositionedFrame = frame?.wrap === 'around';
  const positionedFrameAffectsFlow = isFlowPositionedFrame && ctx.positionedFrameAffectsFlow !== false;
  const positionedFrameAdvancesAtBoundary =
    (isOverlayFrame || isFlowPositionedFrame) && ctx.positionedFrameAffectsFlow !== false;
  if (isPositionedParagraphFrame(frame)) {
    let state = ensurePage();
    let positionedFrameAdvanced = false;
    if (positionedFrameAdvancesAtBoundary && state.cursorY >= state.contentBottom) {
      state = advanceColumn(state);
      positionedFrameAdvanced = true;
    }

    const computePositionedFrameBaseY = (pageState: PageState): number => {
      const suppressSpacingBefore = shouldSuppressOwnSpacing(
        styleId,
        contextualSpacing,
        pageState.lastParagraphStyleId,
      );
      const rewindTrailingFromPrevious = shouldSuppressOwnSpacing(
        pageState.lastParagraphStyleId,
        pageState.lastParagraphContextualSpacing,
        styleId,
      );
      const inFrameBorderGroup = currentBorderHash != null && currentBorderHash === pageState.lastParagraphBorderHash;
      return (
        computeParagraphLayoutStartY({
          cursorY: pageState.cursorY,
          spacingBefore,
          trailingSpacing: pageState.trailingSpacing,
          suppressSpacingBefore,
          rewindTrailingFromPrevious,
        }) +
        borderExpansion.top -
        (inFrameBorderGroup ? rawBorderExpansion.bottom : 0)
      );
    };

    let flowBaseY = computePositionedFrameBaseY(state);
    const maxLineWidth = lines.reduce((max, line) => Math.max(max, line.width ?? 0), 0);
    const alignmentWidth = maxLineWidth;
    const fragmentWidth = isFlowPositionedFrame ? columnWidth : maxLineWidth || columnWidth;
    const fragmentHeight = lines.reduce((sum, line) => sum + (line.lineHeight ?? 0), 0);

    if (
      positionedFrameAffectsFlow &&
      flowBaseY + fragmentHeight + borderExpansion.bottom > state.contentBottom &&
      pageHasNonTableAnchorContent(state)
    ) {
      state = advanceColumn(state);
      positionedFrameAdvanced = true;
      flowBaseY = computePositionedFrameBaseY(state);
    }

    if (positionedFrameAdvanced) {
      relocateAnchoredTablesToFirstSlice(state);
    }

    let x = columnX(state);
    if (frame.xAlign === 'right') {
      x += columnWidth - alignmentWidth;
    } else if (frame.xAlign === 'center') {
      x += (columnWidth - alignmentWidth) / 2;
    }
    if (typeof frame.x === 'number' && Number.isFinite(frame.x)) {
      x += frame.x;
    }

    const fragment: ParaFragment = {
      kind: 'para',
      blockId: block.id,
      columnIndex: state.columnIndex,
      fromLine: 0,
      toLine: lines.length,
      x,
      y: (isFlowPositionedFrame ? flowBaseY : state.cursorY) + positionedFrameYOffset,
      width: fragmentWidth,
      sourceAnchor: block.sourceAnchor,
      ...computeFragmentPmRange(block, lines, 0, lines.length),
    };

    if (measure.marker || remeasuredMarkerInfo) {
      const effectiveMarkerInfo = remeasuredMarkerInfo ?? measure.marker;
      fragment.markerWidth = effectiveMarkerInfo?.markerWidth ?? measure.marker?.markerWidth ?? 0;
      const markerTextWidth = remeasuredMarkerInfo?.markerTextWidth ?? measure.marker?.markerTextWidth;
      if (markerTextWidth != null) {
        fragment.markerTextWidth = markerTextWidth;
      }
    }

    state.page.fragments.push(fragment);
    if (isFlowPositionedFrame && !positionedFrameAffectsFlow) {
      return;
    }
    if (isFlowPositionedFrame) {
      state.cursorY = flowBaseY + fragmentHeight + borderExpansion.bottom;
      state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
      if (spacingAfter > 0) {
        if (state.cursorY + spacingAfter > state.contentBottom) {
          state = advanceColumn(state);
          state.trailingSpacing = 0;
        } else {
          state.cursorY += spacingAfter;
          state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
          state.trailingSpacing = spacingAfter;
        }
      } else {
        state.trailingSpacing = 0;
      }
    } else {
      state.trailingSpacing = 0;
    }

    state.lastParagraphStyleId = styleId;
    state.lastParagraphContextualSpacing = contextualSpacing;
    state.lastParagraphBorderHash = currentBorderHash;
    return;
  }

  const clearAllBreaks = block.runs.flatMap((run, index) =>
    run.kind === 'lineBreak' &&
    run.attrs?.clear === 'all' &&
    (run.attrs.lineBreakType == null || run.attrs.lineBreakType === 'textWrapping')
      ? [index]
      : [],
  );
  const isBreakOnlyLine = (line: Line, runIndex: number): boolean =>
    line.fromRun === runIndex && line.toRun === runIndex && line.fromChar === 0 && line.toChar === 0;
  const clearsBeforeLine = (candidateLines: Line[], index: number): boolean => {
    if (index === 0 || clearAllBreaks.length === 0) return false;
    const previous = candidateLines[index - 1];
    const current = candidateLines[index];
    return clearAllBreaks.some(
      (runIndex) =>
        !(index > 1 && isBreakOnlyLine(previous, runIndex)) &&
        runIndex >= previous.toRun &&
        (runIndex < current.fromRun || isBreakOnlyLine(current, runIndex)),
    );
  };
  const paragraphContentLeft = indentLeft;
  const paragraphContentRight = () => columnWidth - indentRight;
  const minimumFloatLineWidths = new Map<string, number>();
  const lineStartKey = (line: Line): string => `${line.fromRun}:${line.fromChar}`;
  const intersectParagraphRegions = (regions: ParagraphLineRegion[]): ParagraphLineRegion[] =>
    regions
      .map((region) => {
        const left = Math.max(paragraphContentLeft, region.offsetX);
        const right = Math.min(paragraphContentRight(), region.offsetX + region.width);
        return { offsetX: left - paragraphContentLeft, width: right - left };
      })
      .filter((region) => region.width > 0);

  const lineClearance = (lineY: number, line: Line, state: PageState, clearAll: boolean): number => {
    const lineHeight = line.lineHeight ?? 0;
    const minimumWidth = minimumFloatLineWidths.get(lineStartKey(line)) ?? 0;
    let resolvedY = lineY;
    while (true) {
      const exclusions = floatManager.getExclusionsForLine(resolvedY, lineHeight, state.columnIndex, state.page.number);
      let nextY = resolvedY;
      if (exclusions.some((zone) => zone.wrapMode !== 'none' && zone.wrapMode !== 'topBottom')) {
        const regions = floatManager.computeAvailableRegions(
          resolvedY,
          lineHeight,
          columnWidth,
          state.columnIndex,
          state.page.number,
        );
        const hasUsableRegion = intersectParagraphRegions(regions).some(
          (region) => region.width > 1 && region.width + REMEASURE_WIDTH_EPSILON_PX >= minimumWidth,
        );
        let nextWrapY = Number.POSITIVE_INFINITY;
        for (const zone of exclusions) {
          if (zone.wrapMode === 'topBottom') {
            nextY = Math.max(nextY, zone.bounds.y + zone.bounds.height + zone.distances.bottom);
          } else if (!hasUsableRegion && zone.wrapMode !== 'none') {
            nextWrapY = Math.min(nextWrapY, zone.bounds.y + zone.bounds.height + zone.distances.bottom);
          }
        }
        if (Number.isFinite(nextWrapY)) nextY = Math.max(nextY, nextWrapY);
      } else {
        nextY =
          floatManager.computeVerticalClearance(resolvedY, lineHeight, state.columnIndex, state.page.number) ??
          resolvedY;
      }
      if (clearAll) {
        const left = columnX(state) + Math.min(0, indentLeft);
        const right = columnX(state) + columnWidth - Math.min(0, indentRight);
        for (const zone of exclusions) {
          if (
            zone.wrapMode !== 'none' &&
            zone.bounds.x - zone.distances.left < right &&
            zone.bounds.x + zone.bounds.width + zone.distances.right > left
          ) {
            nextY = Math.max(nextY, zone.bounds.y + zone.bounds.height + zone.distances.bottom);
          }
        }
      }
      if (nextY <= resolvedY) return resolvedY;
      resolvedY = nextY;
    }
  };

  let didRemeasureForFloats = false;

  const remeasureFloatRegions = (
    candidateBlock: ParagraphBlock,
    candidateLines: Line[],
    state: PageState,
    startY: number,
    firstLineIndent: number,
    mapLine: (line: Line) => Line = (line) => line,
  ): { lines: Line[]; constrained: boolean; marker?: ParagraphMeasure['marker'] } => {
    if (!remeasureParagraph) return { lines: candidateLines, constrained: false };
    const paragraphContentWidth = Math.max(1, paragraphContentRight() - paragraphContentLeft);

    const scanFloatConstraints = (candidateLines: Line[]): ParagraphLineRegion[][] => {
      const tempState = state;
      let tempY = startY;
      const constraints: ParagraphLineRegion[][] = [];

      for (let i = 0; i < candidateLines.length; i++) {
        const lineHeight = candidateLines[i]?.lineHeight || 0;
        const lineY = lineClearance(tempY, candidateLines[i]!, tempState, clearsBeforeLine(candidateLines, i));
        constraints.push(
          intersectParagraphRegions(
            floatManager.computeAvailableRegions(
              lineY,
              lineHeight,
              columnWidth,
              tempState.columnIndex,
              tempState.page.number,
            ),
          ),
        );

        tempY = lineY + lineHeight;
      }

      return constraints;
    };

    const isConstrained = (regions: readonly (readonly ParagraphLineRegion[])[]): boolean =>
      regions.some(
        (lineRegions) =>
          lineRegions.length !== 1 ||
          Math.abs((lineRegions[0]?.offsetX ?? 0) - 0) > REMEASURE_WIDTH_EPSILON_PX ||
          Math.abs((lineRegions[0]?.width ?? 0) - paragraphContentWidth) > REMEASURE_WIDTH_EPSILON_PX,
      );
    const sameConstraints = (
      left: readonly (readonly ParagraphLineRegion[])[],
      right: readonly (readonly ParagraphLineRegion[])[],
    ): boolean =>
      left.length === right.length &&
      left.every(
        (regions, index) =>
          regions.length === right[index]?.length &&
          regions.every(
            (region, regionIndex) =>
              Math.abs(region.offsetX - (right[index]?.[regionIndex]?.offsetX ?? Number.NaN)) <=
                REMEASURE_WIDTH_EPSILON_PX &&
              Math.abs(region.width - (right[index]?.[regionIndex]?.width ?? Number.NaN)) <= REMEASURE_WIDTH_EPSILON_PX,
          ),
      );

    const preFloatLines = candidateLines;
    let resultLines = candidateLines;
    let marker: ParagraphMeasure['marker'];
    let constrained = false;
    let lineRegions = scanFloatConstraints(candidateLines);
    if (isConstrained(lineRegions)) {
      for (let pass = 0; pass < 8; pass += 1) {
        const newMeasure = remeasureParagraph(
          blockForRemeasure(candidateBlock),
          columnWidth,
          firstLineIndent,
          lineRegions,
        );
        const newLines = collapseSplitLineBreakCarrierLines(
          normalizeLines(newMeasure),
          ctx.collapseSplitLineBreakCarrier,
        ).map(mapLine);
        for (const line of newLines) {
          const run = block.runs[line.fromRun];
          const text = run && 'text' in run ? run.text : undefined;
          const singleGlyph =
            line.fromRun === line.toRun &&
            typeof text === 'string' &&
            Array.from(text.slice(line.fromChar, line.toChar)).length === 1 &&
            text.slice(line.fromChar, line.toChar).trim().length > 0;
          if (singleGlyph && line.maxWidth != null && line.width > line.maxWidth + REMEASURE_WIDTH_EPSILON_PX) {
            const key = lineStartKey(line);
            const glyphWidth = line.segments?.[0]?.width ?? line.width;
            minimumFloatLineWidths.set(key, Math.max(minimumFloatLineWidths.get(key) ?? 0, glyphWidth));
          }
        }
        const nextRegions = scanFloatConstraints(newLines);
        if (!isConstrained(nextRegions)) {
          resultLines = preFloatLines;
          constrained = false;
          break;
        }
        resultLines = newLines;
        constrained = true;
        marker = newMeasure.marker;
        if (sameConstraints(lineRegions, nextRegions)) break;
        lineRegions = nextRegions;
      }
    }
    return { lines: resultLines, constrained, marker };
  };

  if (typeof remeasureParagraph === 'function') {
    const result = remeasureFloatRegions(
      block,
      lines,
      ensurePage(),
      paragraphAnchorBaseY,
      calculateFirstLineIndent(block, measure),
    );
    lines = result.lines;
    didRemeasureForFloats = result.constrained;
    if (result.marker) remeasuredMarkerInfo = result.marker;
  }

  const paragraphAnchors = ctx.getFootnoteAnchorsForBlockId?.(block.id) ?? [];
  const anchorLines = new Map<FootnoteAnchorRef, number>();
  const refreshAnchorLines = () => {
    anchorLines.clear();
    for (const anchor of paragraphAnchors) {
      if (anchor.runOrdinal != null) {
        const lineIndex = findLineIndexForRunOrdinal(lines, anchor.runOrdinal);
        if (lineIndex != null) anchorLines.set(anchor, lineIndex);
        continue;
      }
      for (let index = 0; index < lines.length; index += 1) {
        const range = computeFragmentPmRange(block, lines, index, index + 1);
        if (
          range.pmStart != null &&
          range.pmEnd != null &&
          anchor.pmPos >= range.pmStart &&
          (anchor.pmPos < range.pmEnd || (index === lines.length - 1 && anchor.pmPos <= range.pmEnd))
        ) {
          anchorLines.set(anchor, index);
          break;
        }
      }
      if (!anchorLines.has(anchor) && lines.length > 0) anchorLines.set(anchor, lines.length - 1);
    }
  };
  refreshAnchorLines();
  const getSliceAnchors = (startLine: number, endLine: number): ReadonlyArray<FootnoteAnchorRef> => {
    if (paragraphAnchors.length === 0) return paragraphAnchors;
    const range = computeFragmentPmRange(block, lines, startLine, endLine);
    return paragraphAnchors.filter((anchor) => {
      const lineIndex = anchorLines.get(anchor);
      if (lineIndex != null) return lineIndex >= startLine && lineIndex < endLine;
      return (
        range.pmStart == null || range.pmEnd == null || (anchor.pmPos >= range.pmStart && anchor.pmPos <= range.pmEnd)
      );
    });
  };
  const getSliceRefCount = (anchors: ReadonlyArray<FootnoteAnchorRef>, startLine: number, endLine: number): number => {
    if (ctx.getFootnoteAnchorsForBlockId) return anchors.length;
    const range = computeFragmentPmRange(block, lines, startLine, endLine);
    return ctx.getFootnoteRefCountForBlockId?.(block.id, range.pmStart, range.pmEnd) ?? 0;
  };

  let measuredPageNumber = ensurePage().page.number;
  let measuredColumnIndex = ensurePage().columnIndex;
  const needsColumnMeasure = (state: PageState): boolean =>
    Math.abs((ctx.columnWidthForState?.(state) ?? columnWidth) - columnWidth) > REMEASURE_WIDTH_EPSILON_PX ||
    ((state.page.number !== measuredPageNumber || state.columnIndex !== measuredColumnIndex) &&
      (didRemeasureForFloats || floatManager.getAllFloatsForPage(state.page.number).length > 0));
  const refreshColumnMeasure = (state: PageState, deferFloatRefresh = false) => {
    if (
      deferFloatRefresh &&
      Math.abs((ctx.columnWidthForState?.(state) ?? columnWidth) - columnWidth) <= REMEASURE_WIDTH_EPSILON_PX
    )
      return;
    const needsRefresh = needsColumnMeasure(state);
    measuredPageNumber = state.page.number;
    measuredColumnIndex = state.columnIndex;
    if (!needsRefresh) return;
    columnWidth = ctx.columnWidthForState?.(state) ?? columnWidth;
    if (!remeasureParagraph || !lines[fromLine]) return;
    const continuation = fromLine > 0 ? paragraphContinuation(blockForRemeasure(), lines[fromLine]) : undefined;
    const candidate = continuation?.block ?? blockForRemeasure();
    const mapLine = continuation?.mapLine ?? ((line: Line) => line);
    const firstLineIndent = continuation ? 0 : calculateFirstLineIndent(block, measure);
    const remaining = normalizeLines(remeasureParagraph(candidate, columnWidth, firstLineIndent)).map(mapLine);
    const result = remeasureFloatRegions(
      candidate,
      remaining,
      state,
      state.cursorY + borderExpansion.top,
      firstLineIndent,
      mapLine,
    );
    lines = [...lines.slice(0, fromLine), ...result.lines];
    didRemeasureForColumnWidth = true;
    didRemeasureForFloats = result.constrained;
    if (!continuation && result.marker) remeasuredMarkerInfo = result.marker;
    refreshAnchorLines();
  };

  let reclaimedBorderSpacing = false;
  while (fromLine < lines.length) {
    yield { index: fromLine, total: lines.length };
    let state = ensurePage();
    refreshColumnMeasure(state, true);
    if (state.trailingSpacing == null) state.trailingSpacing = 0;

    if (inBorderGroup && fromLine === 0 && !reclaimedBorderSpacing) {
      state.cursorY -= rawBorderExpansion.bottom;
      reclaimedBorderSpacing = true;
    }

    if (shouldSuppressOwnSpacing(styleId, contextualSpacing, state.lastParagraphStyleId)) {
      spacingBefore = 0;
    }
    if (shouldSuppressOwnSpacing(state.lastParagraphStyleId, state.lastParagraphContextualSpacing, styleId)) {
      const prevTrailing = asSafeNumber(state.trailingSpacing);
      if (prevTrailing > 0) {
        state.cursorY = rewindPreviousParagraphTrailing(state.cursorY, prevTrailing);
        state.trailingSpacing = 0;
      }
    }

    const keepLines = attrs?.keepLines === true;
    if (keepLines && fromLine === 0) {
      const neededSpacingBefore = collapseSpacingBefore(spacingBefore, state.trailingSpacing);
      const hasFootnoteFlow = ctx.incomingFootnoteDemand || ctx.legacyIncomingFootnoteDemand;
      const keptAnchors = hasFootnoteFlow ? getSliceAnchors(0, lines.length) : [];
      const terminalLine = lines.length - 1;
      const priorAnchors = keptAnchors.filter((anchor) => (anchorLines.get(anchor) ?? -1) < terminalLine);
      const currentAnchors = keptAnchors.filter((anchor) => (anchorLines.get(anchor) ?? -1) === terminalLine);
      const keptDemand = footnoteQueueDemand(0, state.footnoteAnchorsThisPage ?? [], priorAnchors, currentAnchors);
      const blankDemand = footnoteQueueDemand(0, [], priorAnchors, currentAnchors);
      const overhead = ctx.getFootnoteBandOverhead ?? ((refs: number) => (refs > 0 ? 22 + (refs - 1) * 2 : 0));
      const keptBottom = hasFootnoteFlow
        ? coupledFootnoteBodyBottom(
            state,
            keptDemand,
            state.footnoteRefsThisPage + keptAnchors.length,
            ctx.incomingFootnoteDemand?.(state.page.number - 1) ??
              ctx.legacyIncomingFootnoteDemand?.(state.page.number - 1) ?? { height: 0, refs: 0 },
            overhead,
          )
        : state.contentBottom;
      const blankBottom = hasFootnoteFlow
        ? coupledFootnoteBodyBottom(state, blankDemand, keptAnchors.length, { height: 0, refs: 0 }, overhead)
        : state.contentBottom;
      const pageContentHeight = blankBottom - state.topMargin;
      const linesHeight = lines.reduce((sum, line) => sum + (line.lineHeight || 0), 0);
      const fullHeight = linesHeight + borderExpansion.top + borderExpansion.bottom;
      const fitsOnBlankPage = fullHeight + baseSpacingBefore <= pageContentHeight;
      const remainingHeightAfterSpacing = keptBottom - (state.cursorY + neededSpacingBefore);
      if (fitsOnBlankPage && pageHasNonTableAnchorContent(state) && fullHeight > remainingHeightAfterSpacing) {
        state = advanceColumn(state);
        spacingBefore = baseSpacingBefore;
        appliedSpacingBefore = spacingBefore === 0;
        continue;
      }
    }

    if (!appliedSpacingBefore && spacingBefore > 0) {
      while (!appliedSpacingBefore) {
        const prevTrailing = state.trailingSpacing ?? 0;
        const neededSpacingBefore = collapseSpacingBefore(spacingBefore, state.trailingSpacing);
        if (spacingDebugEnabled) {
          spacingDebugLog('spacingBefore pending', {
            blockId: block.id,
            cursorY: state.cursorY,
            contentBottom: state.contentBottom,
            spacingBefore,
            prevTrailing,
            neededSpacingBefore,
            column: state.columnIndex,
            page: state.page.number,
          });
        }
        if (state.cursorY + neededSpacingBefore > state.contentBottom) {
          if (state.cursorY <= state.topMargin) {
            if (spacingDebugEnabled) {
              spacingDebugLog('spacingBefore exceeds page capacity, skipping', {
                blockId: block.id,
                requestedSpacing: neededSpacingBefore,
                pageContentHeight: state.contentBottom - state.topMargin,
                column: state.columnIndex,
                page: state.page.number,
              });
            }
            state.trailingSpacing = 0;
            appliedSpacingBefore = true;
            break;
          }
          if (spacingDebugEnabled) {
            spacingDebugLog('spacingBefore triggers column advance', {
              blockId: block.id,
              cursorY: state.cursorY,
              spacingBefore,
              neededSpacingBefore,
              prevTrailing,
              column: state.columnIndex,
              page: state.page.number,
            });
          }
          state = advanceColumn(state);
          if (state.trailingSpacing == null) state.trailingSpacing = 0;
          continue;
        }

        if (neededSpacingBefore > 0) {
          state.cursorY += neededSpacingBefore;
          state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
          if (spacingDebugEnabled) {
            spacingDebugLog('spacingBefore applied', {
              blockId: block.id,
              added: neededSpacingBefore,
              prevTrailing,
              newCursorY: state.cursorY,
              column: state.columnIndex,
              page: state.page.number,
            });
          }
        } else if (spacingDebugEnabled && prevTrailing > 0) {
          spacingDebugLog('spacingBefore collapsed by trailing spacing', {
            blockId: block.id,
            prevTrailing,
            spacingBefore,
            column: state.columnIndex,
            page: state.page.number,
          });
        }
        state.trailingSpacing = 0;
        appliedSpacingBefore = true;
      }
    } else {
      state.trailingSpacing = 0;
    }

    refreshColumnMeasure(state);

    const lineTop = state.cursorY + borderExpansion.top;
    const verticalClearance = lineClearance(lineTop, lines[fromLine]!, state, clearsBeforeLine(lines, fromLine));
    if (verticalClearance != null && verticalClearance > lineTop) {
      state.cursorY += verticalClearance - lineTop;
      state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
      if (state.cursorY + borderExpansion.top + (lines[fromLine]?.lineHeight ?? 0) > state.contentBottom) {
        advanceColumn(state);
        continue;
      }
    }

    const FN_SAFETY_MARGIN_PX = 1;
    const fallbackBandOverhead = (refsTotal: number): number =>
      refsTotal > 0 ? 22 + Math.max(0, refsTotal - 1) * 2 : 0;
    const bandOverhead = (refsTotal: number): number => {
      if (refsTotal <= 0) return 0;
      const fromCtx = ctx.getFootnoteBandOverhead?.(refsTotal);
      const base =
        typeof fromCtx === 'number' && Number.isFinite(fromCtx) && fromCtx >= 0
          ? fromCtx
          : fallbackBandOverhead(refsTotal);
      return base + FN_SAFETY_MARGIN_PX;
    };

    const rawContentBottom = state.contentBottom + state.pageFootnoteReserve;
    const computeEffectiveBottom = (extraDemand: number, extraRefs: number): number => {
      if (ctx.incomingFootnoteDemand) {
        return coupledFootnoteBodyBottom(
          state,
          extraDemand,
          state.footnoteRefsThisPage + extraRefs,
          ctx.incomingFootnoteDemand(state.page.number - 1),
          ctx.getFootnoteBandOverhead ?? fallbackBandOverhead,
        );
      }
      const incoming = ctx.legacyIncomingFootnoteDemand?.(state.page.number - 1);
      const totalDemand = extraDemand + (incoming?.height ?? 0);
      const totalRefs = state.footnoteRefsThisPage + extraRefs + (incoming?.refs ?? 0);
      const demandWithOverhead = totalDemand > 0 ? totalDemand + bandOverhead(totalRefs) : 0;
      const reservedSpace = incoming ? demandWithOverhead : Math.max(state.pageFootnoteReserve, demandWithOverhead);
      const minBodyLineHeight = lines[fromLine]?.lineHeight ?? 0;
      const maxAdditional = Math.max(0, rawContentBottom - state.topMargin - (incoming ? 1 : minBodyLineHeight));
      return rawContentBottom - Math.min(reservedSpace, maxAdditional);
    };

    const computeFootnoteClusterDemand = (
      candidate: ReadonlyArray<FootnoteAnchorRef>,
      terminalLine: number,
    ): number => {
      const committed = state.footnoteAnchorsThisPage ?? [];
      if (candidate.length === 0 && committed.length === 0) return 0;
      const currentLine = candidate.filter((anchor) => anchorLines.get(anchor) === terminalLine);
      const prior = candidate.filter((anchor) => anchorLines.get(anchor) !== terminalLine);
      return footnoteQueueDemand(0, committed, prior, currentLine);
    };

    const previewAnchors = getSliceAnchors(fromLine, fromLine + 1);
    const previewRefs = getSliceRefCount(previewAnchors, fromLine, fromLine + 1);
    const computePreviewBottom = () => {
      const demand = computeFootnoteClusterDemand(previewAnchors, fromLine);
      return computeEffectiveBottom(demand, previewRefs);
    };
    let effectiveBottom = computePreviewBottom();

    if (state.cursorY >= effectiveBottom) {
      state = advanceColumn(state);
      if (needsColumnMeasure(state)) continue;
      effectiveBottom = computePreviewBottom();
    }

    const availableHeight = effectiveBottom - state.cursorY;
    if (availableHeight <= 0) {
      state = advanceColumn(state);
      if (needsColumnMeasure(state)) continue;
      effectiveBottom = computePreviewBottom();
    }

    const nextLineHeight = lines[fromLine].lineHeight || 0;
    const remainingHeight = effectiveBottom - state.cursorY;
    if (
      (ctx.incomingFootnoteDemand?.(state.page.number - 1).refs ||
        ctx.legacyIncomingFootnoteDemand?.(state.page.number - 1)?.refs) &&
      state.page.fragments.length === 0 &&
      remainingHeight < nextLineHeight
    ) {
      advanceColumn(state);
      continue;
    }
    if (pageHasNonTableAnchorContent(state) && remainingHeight < nextLineHeight) {
      state = advanceColumn(state);
      if (needsColumnMeasure(state)) continue;
      effectiveBottom = computePreviewBottom();
    }

    if (fromLine === 0) relocateAnchoredTablesToFirstSlice(state);

    const effectiveColumnWidth = columnWidth;
    const offsetX = 0;

    let toLine = fromLine;
    let height = 0;
    let sliceDemand = 0;
    let sliceRefs = 0;
    let splitsWithinColumn = false;
    while (toLine < lines.length) {
      const lineHeight = lines[toLine].lineHeight || 0;
      const candidateLineTop = state.cursorY + borderExpansion.top + height;
      const candidateVerticalClearance = lineClearance(
        candidateLineTop,
        lines[toLine]!,
        state,
        clearsBeforeLine(lines, toLine),
      );
      if (toLine > fromLine && candidateVerticalClearance != null && candidateVerticalClearance > candidateLineTop) {
        const candidateAnchors = getSliceAnchors(fromLine, toLine + 1);
        splitsWithinColumn =
          candidateVerticalClearance + lineHeight + borderExpansion.bottom <=
          computeEffectiveBottom(
            computeFootnoteClusterDemand(candidateAnchors, toLine),
            getSliceRefCount(candidateAnchors, fromLine, toLine + 1),
          );
        break;
      }
      const candidateAnchors = getSliceAnchors(fromLine, toLine + 1);
      const orderedDemand = computeFootnoteClusterDemand(candidateAnchors, toLine);
      const nextRefs = getSliceRefCount(candidateAnchors, fromLine, toLine + 1);

      if (toLine === fromLine) {
        height = lineHeight;
        sliceDemand = orderedDemand;
        sliceRefs = nextRefs;
        toLine = fromLine + 1;
        continue;
      }

      const candidateBottom = state.cursorY + height + lineHeight + borderVertical;
      const effBot = computeEffectiveBottom(orderedDemand, nextRefs);
      if (candidateBottom > effBot) break;
      height += lineHeight;
      sliceDemand = orderedDemand;
      sliceRefs = nextRefs;
      toLine += 1;
    }

    const sliceLineCount = toLine - fromLine;
    const remainingLineCount = lines.length - toLine;
    let advanceForWidow = false;

    if (
      widowControl &&
      !splitsWithinColumn &&
      fromLine === 0 &&
      pageHasNonTableAnchorContent(state) &&
      remainingLineCount > 0 &&
      (sliceLineCount === 1 || (remainingLineCount === 1 && sliceLineCount <= 2))
    ) {
      state = advanceColumn(state);
      spacingBefore = baseSpacingBefore;
      appliedSpacingBefore = spacingBefore === 0;
      continue;
    }

    if (widowControl && !splitsWithinColumn && remainingLineCount === 1 && sliceLineCount > 2) {
      toLine -= 1;
      height -= lines[toLine].lineHeight || 0;
      advanceForWidow = true;
      const adjustedAnchors = getSliceAnchors(fromLine, toLine);
      sliceDemand = computeFootnoteClusterDemand(adjustedAnchors, toLine - 1);
      sliceRefs = getSliceRefCount(adjustedAnchors, fromLine, toLine);
    }

    const slice = { toLine, height };
    const fragmentHeight = slice.height;

    if (sliceDemand > 0 || sliceRefs > 0) {
      state.footnoteDemandThisPage = sliceDemand;
      state.footnoteRefsThisPage = (state.footnoteRefsThisPage ?? 0) + sliceRefs;
    }
    if (ctx.getFootnoteAnchorsForBlockId) {
      const newAnchors = getSliceAnchors(fromLine, toLine);
      if (newAnchors.length > 0) {
        if (!state.footnoteAnchorsThisPage) state.footnoteAnchorsThisPage = [];
        const seen = new Set(state.footnoteAnchorsThisPage.map((a) => a.refId));
        for (const a of newAnchors) {
          if (!seen.has(a.refId)) state.footnoteAnchorsThisPage.push(a);
        }
        const latestLine = Math.max(...newAnchors.map((anchor) => anchorLines.get(anchor) ?? fromLine));
        state.footnoteRequiredStartRefId = newAnchors.find(
          (anchor) => (anchorLines.get(anchor) ?? fromLine) === latestLine,
        )?.refId;
      }
    }
    void effectiveBottom;

    const floatAdjustedX = columnX(state) + offsetX;
    const adjustedX = didRemeasureForFloats
      ? floatAdjustedX + Math.max(negativeLeftIndent, 0)
      : floatAdjustedX + negativeLeftIndent;
    const columnRight = columnX(state) + columnWidth;
    const adjustedWidth = didRemeasureForFloats
      ? Math.min(effectiveColumnWidth, Math.max(1, columnRight - adjustedX))
      : effectiveColumnWidth - negativeLeftIndent - negativeRightIndent;
    const fragment: ParaFragment = {
      kind: 'para',
      blockId: block.id,
      columnIndex: state.columnIndex,
      fromLine,
      toLine: slice.toLine,
      x: adjustedX,
      y: state.cursorY + borderExpansion.top,
      width: adjustedWidth,
      sourceAnchor: block.sourceAnchor,
      ...computeFragmentPmRange(block, lines, fromLine, slice.toLine),
    };
    if (didRemeasureForColumnWidth || didRemeasureForFloats) {
      fragment.lines = lines.slice(fromLine, slice.toLine);
    }

    if ((measure.marker || remeasuredMarkerInfo) && fromLine === 0) {
      const effectiveMarkerInfo = remeasuredMarkerInfo ?? measure.marker;
      fragment.markerWidth = effectiveMarkerInfo?.markerWidth ?? measure.marker?.markerWidth ?? 0;
      const markerTextWidth = remeasuredMarkerInfo?.markerTextWidth ?? measure.marker?.markerTextWidth;
      if (markerTextWidth != null) {
        fragment.markerTextWidth = markerTextWidth;
      }
      const gutterWidth = remeasuredMarkerInfo?.gutterWidth ?? measure.marker?.gutterWidth;
      if (gutterWidth != null) {
        fragment.markerGutter = gutterWidth;
      }
    }

    if (fromLine > 0) fragment.continuesFromPrev = true;
    if (slice.toLine < lines.length) fragment.continuesOnNext = true;

    const floatAlignment = block.attrs?.floatAlignment;
    if (floatAlignment && (floatAlignment === 'right' || floatAlignment === 'center')) {
      let maxLineWidth = 0;
      for (let i = fromLine; i < slice.toLine; i++) {
        if (lines[i].width > maxLineWidth) {
          maxLineWidth = lines[i].width;
        }
      }

      if (floatAlignment === 'right') {
        fragment.x = columnX(state) + offsetX + (effectiveColumnWidth - maxLineWidth);
      } else if (floatAlignment === 'center') {
        fragment.x = columnX(state) + offsetX + (effectiveColumnWidth - maxLineWidth) / 2;
      }
    }
    state.page.fragments.push(fragment);

    state.cursorY += borderExpansion.top + fragmentHeight + borderExpansion.bottom;
    if (ctx.incomingFootnoteDemand) {
      state.committedBodyBottom = Math.max(state.committedBodyBottom ?? state.topMargin, state.cursorY);
    }
    state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
    lastState = state;
    fromLine = slice.toLine;
    yield { index: fromLine, total: lines.length };
    if (advanceForWidow && fromLine < lines.length) {
      advanceColumn(state);
    }
  }

  if (lastState) {
    const terminalRun = block.runs.length - 1;
    const hasTrailingBreakLine = lines.length > 1 && isBreakOnlyLine(lines[lines.length - 1], terminalRun);
    if (clearAllBreaks.includes(terminalRun) && !hasTrailingBreakLine) {
      lastState.cursorY = lineClearance(lastState.cursorY, lines.at(-1)!, lastState, true);
      lastState.maxCursorY = Math.max(lastState.maxCursorY, lastState.cursorY);
    }
    if (spacingAfter > 0) {
      let targetState = lastState;
      let appliedSpacingAfter = spacingAfter;
      if (targetState.cursorY + spacingAfter > targetState.contentBottom) {
        if (spacingDebugEnabled) {
          spacingDebugLog('spacingAfter triggers column advance', {
            blockId: block.id,
            cursorY: targetState.cursorY,
            spacingAfter,
            column: targetState.columnIndex,
            page: targetState.page.number,
          });
        }
        targetState = advanceColumn(targetState);
        appliedSpacingAfter = 0;
      } else {
        targetState.cursorY += spacingAfter;
        targetState.maxCursorY = Math.max(targetState.maxCursorY, targetState.cursorY);
      }
      targetState.trailingSpacing = appliedSpacingAfter;
      if (spacingDebugEnabled) {
        spacingDebugLog('spacingAfter applied', {
          blockId: block.id,
          appliedSpacingAfter,
          newCursorY: targetState.cursorY,
          column: targetState.columnIndex,
          page: targetState.page.number,
        });
      }
    } else {
      lastState.trailingSpacing = 0;
    }
    lastState.lastParagraphStyleId = styleId;
    lastState.lastParagraphContextualSpacing = contextualSpacing;
    lastState.lastParagraphBorderHash = currentBorderHash;
  }
}

export function layoutParagraphBlock(ctx: ParagraphLayoutContext, anchors?: ParagraphAnchorsContext): void {
  const steps = layoutParagraphBlockSteps(ctx, anchors);
  while (!steps.next().done) {}
}
