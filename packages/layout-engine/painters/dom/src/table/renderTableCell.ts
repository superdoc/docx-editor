import {
  PAGE_BREAK_REVIEW_SELECTOR,
  copyReviewMarkerSourceAttrs,
  isVisiblePageBreakReviewMarker,
} from '../review-markers.js';
import { completeRenderWork, type RenderWork } from '../render-work.js';
import type {
  CellBorders,
  DrawingBlock,
  ImageDrawing,
  DrawingMeasure,
  Fragment,
  ImageBlock,
  ImageHyperlink,
  ImageMeasure,
  Line,
  ParagraphBlock,
  ParagraphMeasure,
  PartialRowInfo,
  SdtMetadata,
  TableBlock,
  TableCell,
  TableFragment,
  TableMeasure,
  WrapExclusion,
  WrapTextMode,
} from '@superdoc/contracts';
import {
  effectiveTableCellSpacing,
  isTableCellVectorOverlay,
  rescaleColumnWidths,
  normalizeZIndex,
  resolveFloatingZIndex,
  getCellSpacingPx,
  buildLayoutSourceIdentity,
  resolveAnchoredGraphicY,
  tableCellAlignmentOffset,
  PARTIAL_ROW_RENDERS_TO_CELL_END,
} from '@superdoc/contracts';
import type { ResolvePhysicalFamily } from '@superdoc/font-system';
import type { MinimalWordLayout } from '@superdoc/common/list-marker-utils';
import { DOM_CLASS_NAMES } from '@superdoc/dom-contract';
import type { FragmentRenderContext, RenderedLineInfo } from '../renderer.js';
import { applyLayoutIdentityDataset } from '../utils/layout-identity.js';
import { applySourceAnchorDataset } from '../utils/source-anchor.js';
import { applySquareWrapExclusionsToLines } from '../utils/anchor-helpers';
import { createBlockImageContent } from '../images/image-block.js';
import { buildImageHyperlinkAnchor } from '../images/hyperlink.js';
import {
  getSdtContainerKeyForBlock,
  getSdtSiblingBoundaries,
  type SdtAncestorOptions,
  type SdtBoundaryOptions,
} from '../sdt/container.js';
import { applyCellBorders } from './border-utils.js';
import { renderTableFragmentWork as renderTableFragmentElement } from './renderTableFragment.js';
import { renderParagraphContentWork } from '../paragraph/renderParagraphContent.js';

type TableRowMeasure = TableMeasure['rows'][number];
type TableCellMeasure = TableRowMeasure['cells'][number];
type TableCellBlock = NonNullable<TableCell['blocks']>[number];
type TableCellBlockMeasure = NonNullable<TableCellMeasure['blocks']>[number];

type ResolveCellAnchoredTopParams = {
  anchor: ImageBlock['anchor'] | DrawingBlock['anchor'];
  anchorParagraphId?: string;
  cellBlocks: TableCellBlock[];
  blockMeasures: TableCellBlockMeasure[];
  globalFromLine: number;
  globalToLine: number;
  paddingTop: number;
  objectHeight: number;
};

export function getCellSegmentCount(cell: TableCellMeasure): number {
  if (cell.blocks && cell.blocks.length > 0) {
    let total = 0;
    for (const block of cell.blocks) {
      if (block.kind === 'paragraph') {
        total += (block as ParagraphMeasure).lines?.length || 0;
      } else if (block.kind === 'table') {
        const tableMeasure = block as TableMeasure;
        for (const row of tableMeasure.rows) {
          total += getEmbeddedRowSegmentCount(row);
        }
      } else {
        const blockHeight = 'height' in block ? (block as { height: number }).height : 0;
        if (blockHeight > 0) total += 1;
      }
    }
    return total;
  }
  if (cell.paragraph) {
    return (cell.paragraph as ParagraphMeasure).lines?.length || 0;
  }
  return 0;
}

function getEmbeddedRowSegmentCount(row: TableRowMeasure): number {
  const hasNestedTable = row.cells.some((cell: TableCellMeasure) => cell.blocks?.some((b) => b.kind === 'table'));
  if (!hasNestedTable) return 1;

  let maxSegments = 0;
  for (const cell of row.cells) {
    maxSegments = Math.max(maxSegments, getCellSegmentCount(cell));
  }
  return maxSegments > 0 ? maxSegments : 1;
}

function getEmbeddedTableSegmentCount(tableMeasure: TableMeasure): number {
  let total = 0;
  for (const row of tableMeasure.rows) {
    total += getEmbeddedRowSegmentCount(row);
  }
  return total;
}

function computeVisibleHeight(
  rows: TableMeasure['rows'],
  fromRow: number,
  toRow: number,
  partialRow?: PartialRowInfo,
): number {
  let height = 0;
  for (let r = fromRow; r < toRow; r++) {
    if (partialRow && partialRow.rowIndex === r) {
      height += partialRow.partialHeight;
    } else {
      height += rows[r]?.height || 0;
    }
  }
  return height;
}

function computeCellVisibleHeight(cell: TableCellMeasure, cellFrom: number, cellTo: number): number {
  let cellVisHeight = 0;
  if (cell.blocks && cell.blocks.length > 0) {
    let segIdx = 0;
    for (const blk of cell.blocks) {
      if (blk.kind === 'paragraph') {
        const lines = (blk as ParagraphMeasure).lines || [];
        for (const line of lines) {
          if (segIdx >= cellFrom && segIdx < cellTo) {
            cellVisHeight += line.lineHeight || 0;
          }
          segIdx++;
        }
      } else if (blk.kind === 'table') {
        const nestedTable = blk as TableMeasure;
        for (const nestedRow of nestedTable.rows) {
          const nestedRowSegs = getEmbeddedRowSegmentCount(nestedRow);
          for (let s = 0; s < nestedRowSegs; s++) {
            if (segIdx >= cellFrom && segIdx < cellTo) {
              cellVisHeight += (nestedRow.height || 0) / nestedRowSegs;
            }
            segIdx++;
          }
        }
      } else {
        const blkHeight = 'height' in blk ? (blk as { height: number }).height : 0;
        if (blkHeight > 0) {
          if (segIdx >= cellFrom && segIdx < cellTo) {
            cellVisHeight += blkHeight;
          }
          segIdx++;
        }
      }
    }
  } else if (cell.paragraph) {
    const lines = (cell.paragraph as ParagraphMeasure).lines || [];
    for (let i = 0; i < lines.length; i++) {
      if (i >= cellFrom && i < cellTo) {
        cellVisHeight += lines[i].lineHeight || 0;
      }
    }
  }
  return cellVisHeight;
}

const getCellBlockSegmentCount = (blockMeasure: TableCellBlockMeasure): number => {
  if (blockMeasure.kind === 'paragraph') {
    return (blockMeasure as ParagraphMeasure).lines?.length || 0;
  }
  if (blockMeasure.kind === 'table') {
    return getEmbeddedTableSegmentCount(blockMeasure as TableMeasure);
  }
  if (blockMeasure.kind === 'image' || blockMeasure.kind === 'drawing') {
    return blockMeasure.height > 0 ? 1 : 0;
  }

  return 0;
};

const computeRenderedParagraphFlowHeight = (
  block: ParagraphBlock,
  measure: ParagraphMeasure,
  localStartLine: number,
  localEndLine: number,
  isFirstBlock: boolean,
  isLastBlock: boolean,
  paddingTop: number,
): number => {
  const lines = measure.lines ?? [];
  const renderedLocalEndLine = Math.min(localEndLine, lines.length);
  let renderedHeight = 0;

  for (let lineIdx = localStartLine; lineIdx < renderedLocalEndLine; lineIdx += 1) {
    renderedHeight += lines[lineIdx]?.lineHeight ?? 0;
  }

  const renderedEntireBlock = localStartLine === 0 && renderedLocalEndLine >= lines.length;
  if (renderedEntireBlock && measure.totalHeight && measure.totalHeight > renderedHeight) {
    renderedHeight = measure.totalHeight;
  }

  const beforeHeight =
    localStartLine === 0 ? effectiveTableCellSpacing(block.attrs?.spacing?.before, isFirstBlock, paddingTop) : 0;
  const spacingAfter = block.attrs?.spacing?.after;
  const afterHeight =
    renderedEntireBlock && !isLastBlock && typeof spacingAfter === 'number' && spacingAfter > 0 ? spacingAfter : 0;

  return beforeHeight + renderedHeight + afterHeight;
};

const computeRenderedBlockFlowHeight = (
  block: TableCellBlock,
  blockMeasure: TableCellBlockMeasure,
  blockIndex: number,
  blockStartGlobal: number,
  blockEndGlobal: number,
  globalFromLine: number,
  globalToLine: number,
  blockCount: number,
  paddingTop: number,
): number => {
  if (blockEndGlobal <= globalFromLine || blockStartGlobal >= globalToLine) {
    return 0;
  }

  if (blockMeasure.kind === 'paragraph' && block.kind === 'paragraph') {
    const blockLineCount = (blockMeasure as ParagraphMeasure).lines?.length || 0;
    const localStartLine = Math.max(0, globalFromLine - blockStartGlobal);
    const localEndLine = Math.min(blockLineCount, globalToLine - blockStartGlobal);

    return computeRenderedParagraphFlowHeight(
      block,
      blockMeasure as ParagraphMeasure,
      localStartLine,
      localEndLine,
      blockIndex === 0,
      blockIndex === blockCount - 1,
      paddingTop,
    );
  }

  if (blockMeasure.kind === 'table') {
    return computeCellVisibleHeight(
      { blocks: [blockMeasure], width: 0, height: 0 },
      Math.max(0, globalFromLine - blockStartGlobal),
      Math.min(blockEndGlobal - blockStartGlobal, globalToLine - blockStartGlobal),
    );
  }

  if (blockMeasure.kind === 'image' || blockMeasure.kind === 'drawing') {
    if ((block.kind === 'image' || block.kind === 'drawing') && block.anchor?.isAnchored) {
      return 0;
    }

    return blockMeasure.height;
  }

  return 0;
};

type CellAnchoredTop = {
  top: number;
  paragraphResolved: boolean;
};

export const resolveCellAnchoredTop = (params: ResolveCellAnchoredTopParams): CellAnchoredTop | null => {
  const offsetV = params.anchor?.offsetV ?? 0;
  const vRelativeFrom = params.anchor?.vRelativeFrom;
  if (vRelativeFrom !== undefined && vRelativeFrom !== 'paragraph') {
    return { top: offsetV, paragraphResolved: false };
  }

  if (!params.anchorParagraphId) {
    return { top: offsetV, paragraphResolved: false };
  }

  let flowY = 0;
  let cumulativeLineCount = 0;
  const blockCount = Math.min(params.blockMeasures.length, params.cellBlocks.length);

  for (let i = 0; i < blockCount; i += 1) {
    const blockMeasure = params.blockMeasures[i]!;
    const block = params.cellBlocks[i]!;
    const blockSegmentCount = getCellBlockSegmentCount(blockMeasure);
    const blockStartGlobal = cumulativeLineCount;
    const blockEndGlobal = cumulativeLineCount + blockSegmentCount;

    if (block.kind === 'paragraph' && block.id === params.anchorParagraphId) {
      if (blockStartGlobal < params.globalFromLine || blockStartGlobal >= params.globalToLine) {
        return null;
      }

      const firstLineHeight = (blockMeasure as ParagraphMeasure).lines?.[0]?.lineHeight ?? 0;
      return {
        top: resolveAnchoredGraphicY({
          anchor: { vRelativeFrom, alignV: params.anchor?.alignV, offsetV },
          objectHeight: params.objectHeight,
          contentTop: 0,
          contentBottom: 0,
          anchorParagraphY: flowY,
          firstLineHeight,
        }),
        paragraphResolved: true,
      };
    }

    flowY += computeRenderedBlockFlowHeight(
      block,
      blockMeasure,
      i,
      blockStartGlobal,
      blockEndGlobal,
      params.globalFromLine,
      params.globalToLine,
      blockCount,
      params.paddingTop,
    );
    cumulativeLineCount = blockEndGlobal;
  }

  return { top: offsetV, paragraphResolved: false };
};

const applyInlineStyles = (el: HTMLElement, styles: Partial<CSSStyleDeclaration>): void => {
  Object.entries(styles).forEach(([key, value]) => {
    if (value != null && value !== '' && key in el.style) {
      (el.style as unknown as Record<string, string>)[key] = String(value);
    }
  });
};

const applyTableImageInteractionDataset = (element: HTMLElement, block: ImageBlock): void => {
  element.classList.add(DOM_CLASS_NAMES.IMAGE_FRAGMENT);
  if (block.id) element.dataset.sdBlockId = block.id;
  if (block.imageId) element.dataset.sdImageId = String(block.imageId);
  if (block.imageMutationId) element.dataset.sdImageMutationId = block.imageMutationId;
};

type EmbeddedTableRenderParams = {
  doc: Document;
  table: TableBlock;
  measure: TableMeasure;
  availableWidth: number;
  context: FragmentRenderContext;
  renderLine: (
    block: ParagraphBlock,
    line: Line,
    context: FragmentRenderContext,
    lineIndex: number,
    isLastLine: boolean,
    resolvedListTextStartPx?: number,
  ) => HTMLElement | RenderWork<HTMLElement>;
  captureLineSnapshot?: (
    lineEl: HTMLElement,
    context: FragmentRenderContext,
    options?: { inTableParagraph?: boolean; wrapperEl?: HTMLElement },
  ) => void;
  renderDrawingContent?: (block: DrawingBlock, interactionHost: HTMLElement, measure: DrawingMeasure) => HTMLElement;
  applySdtDataset: (el: HTMLElement | null, metadata?: SdtMetadata | null) => void;
  chrome?: 'default' | 'none';
  fromRow?: number;
  toRow?: number;
  partialRow?: PartialRowInfo;
  sdtBoundary?: SdtBoundaryOptions;
  ancestorContainerKey?: string | null;
  ancestorContainerSdt?: SdtMetadata | null;
  ancestorContainerKeys?: SdtAncestorOptions['ancestorContainerKeys'];
  ancestorContainerSdts?: SdtAncestorOptions['ancestorContainerSdts'];
  onSdtContainerChrome?: () => void;
};

function* renderEmbeddedTable(
  params: EmbeddedTableRenderParams,
): RenderWork<{ element: HTMLElement; hasSdtContainerChrome: boolean }> {
  const {
    doc,
    table,
    measure,
    availableWidth,
    context,
    renderLine,
    captureLineSnapshot,
    renderDrawingContent,
    applySdtDataset,
    chrome,
    fromRow: paramFromRow,
    toRow: paramToRow,
    partialRow: paramPartialRow,
    sdtBoundary,
    ancestorContainerKey,
    ancestorContainerSdt,
    ancestorContainerKeys,
    ancestorContainerSdts,
    onSdtContainerChrome,
  } = params;

  const effectiveFromRow = paramFromRow ?? 0;
  const effectiveToRow = paramToRow ?? table.rows.length;

  const visibleHeight = computeVisibleHeight(measure.rows, effectiveFromRow, effectiveToRow, paramPartialRow);

  const columnWidths = rescaleColumnWidths(measure.columnWidths, measure.totalWidth, availableWidth);
  const fragmentWidth = columnWidths ? availableWidth : measure.totalWidth;

  const fragment: TableFragment = {
    kind: 'table',
    blockId: table.id,
    fromRow: effectiveFromRow,
    toRow: effectiveToRow,
    x: 0,
    y: 0,
    width: fragmentWidth,
    height: visibleHeight,
    columnWidths,
    partialRow: paramPartialRow,
  };
  const effectiveColumnWidths = columnWidths ?? measure.columnWidths;
  const embeddedCellSpacingPx = measure.cellSpacingPx ?? getCellSpacingPx(table.attrs?.cellSpacing);

  const applyFragmentFrame = (el: HTMLElement, frag: Fragment): void => {
    el.style.left = `${frag.x}px`;
    el.style.top = `${frag.y}px`;
    el.style.width = `${frag.width}px`;
    el.dataset.blockId = frag.blockId;
  };

  let hasSdtContainerChrome = false;
  const tableEl = yield* renderTableFragmentElement({
    doc,
    fragment,
    context,
    block: table,
    measure,
    cellSpacingPx: embeddedCellSpacingPx,
    effectiveColumnWidths,
    renderLine,
    captureLineSnapshot,
    renderDrawingContent,
    applyFragmentFrame,
    applySdtDataset,
    chrome,
    applyStyles: applyInlineStyles,
    sdtBoundary,
    ancestorContainerKey,
    ancestorContainerSdt,
    ancestorContainerKeys,
    ancestorContainerSdts,
    onSdtContainerChrome: () => {
      hasSdtContainerChrome = true;
      onSdtContainerChrome?.();
    },
  });

  return { element: tableEl, hasSdtContainerChrome };
}

function* renderPartialEmbeddedTable(params: {
  doc: Document;
  block: TableBlock;
  blockMeasure: TableMeasure;
  cumulativeLineCount: number;
  globalFromLine: number;
  globalToLine: number;
  contentWidthPx: number;
  context: FragmentRenderContext;
  renderLine: EmbeddedTableRenderParams['renderLine'];
  captureLineSnapshot?: EmbeddedTableRenderParams['captureLineSnapshot'];
  renderDrawingContent?: EmbeddedTableRenderParams['renderDrawingContent'];
  applySdtDataset: EmbeddedTableRenderParams['applySdtDataset'];
  chrome?: EmbeddedTableRenderParams['chrome'];
  sdtBoundary?: SdtBoundaryOptions;
  ancestorContainerKey?: string | null;
  ancestorContainerSdt?: SdtMetadata | null;
  ancestorContainerKeys?: SdtAncestorOptions['ancestorContainerKeys'];
  ancestorContainerSdts?: SdtAncestorOptions['ancestorContainerSdts'];
  onSdtContainerChrome?: () => void;
}): RenderWork<{
  element: HTMLElement | null;
  height: number;
  nextCumulativeLineCount: number;
  hasSdtContainerChrome: boolean;
}> {
  const {
    doc,
    block,
    blockMeasure: tableMeasure,
    cumulativeLineCount,
    globalFromLine,
    globalToLine,
    contentWidthPx,
    context,
    renderLine,
    captureLineSnapshot,
    renderDrawingContent,
    applySdtDataset,
    chrome,
    sdtBoundary,
    ancestorContainerKey,
    ancestorContainerSdt,
    ancestorContainerKeys,
    ancestorContainerSdts,
    onSdtContainerChrome,
  } = params;

  const rowSegmentCounts = tableMeasure.rows.map((row: TableRowMeasure) => getEmbeddedRowSegmentCount(row));
  const totalTableSegments = rowSegmentCounts.reduce((s: number, c: number) => s + c, 0);

  const tableStartSegment = cumulativeLineCount;
  const nextCumulativeLineCount = cumulativeLineCount + totalTableSegments;
  const tableEndSegment = nextCumulativeLineCount;

  if (tableEndSegment <= globalFromLine || tableStartSegment >= globalToLine) {
    return { element: null, height: 0, nextCumulativeLineCount, hasSdtContainerChrome: false };
  }

  const localFrom = Math.max(0, globalFromLine - tableStartSegment);
  const localTo = Math.min(totalTableSegments, globalToLine - tableStartSegment);

  let segmentOffset = 0;
  let embeddedFromRow = -1;
  let embeddedToRow = -1;
  let partialRowInfo: PartialRowInfo | undefined;

  for (let r = 0; r < tableMeasure.rows.length; r++) {
    const rowSegs = rowSegmentCounts[r];
    const rowStart = segmentOffset;
    const rowEnd = segmentOffset + rowSegs;
    segmentOffset = rowEnd;

    if (rowEnd <= localFrom || rowStart >= localTo) continue;

    if (embeddedFromRow === -1) embeddedFromRow = r;
    embeddedToRow = r + 1;

    if (rowSegs > 1 && (rowStart < localFrom || rowEnd > localTo)) {
      const rowLocalFrom = Math.max(0, localFrom - rowStart);
      const rowLocalTo = Math.min(rowSegs, localTo - rowStart);
      const row = tableMeasure.rows[r];

      const fromLineByCell: number[] = [];
      const toLineByCell: number[] = [];
      let partialHeight = 0;

      for (const cell of row.cells) {
        const cellTotal = getCellSegmentCount(cell);
        const cellFrom = Math.min(rowLocalFrom, cellTotal);
        const cellTo = Math.min(rowLocalTo, cellTotal);
        fromLineByCell.push(cellFrom);
        toLineByCell.push(cellTo);
        partialHeight = Math.max(partialHeight, computeCellVisibleHeight(cell, cellFrom, cellTo));
      }

      partialRowInfo = {
        rowIndex: r,
        fromLineByCell,
        toLineByCell,
        isFirstPart: rowLocalFrom === 0,
        isLastPart: rowLocalTo >= rowSegs,
        partialHeight,
      };
    }
  }

  if (embeddedFromRow === -1) {
    return { element: null, height: 0, nextCumulativeLineCount, hasSdtContainerChrome: false };
  }

  const visibleHeight = computeVisibleHeight(tableMeasure.rows, embeddedFromRow, embeddedToRow, partialRowInfo);
  const effectiveSdtBoundary = sdtBoundary
    ? {
        ...sdtBoundary,
        isStart: (sdtBoundary.isStart ?? true) && localFrom === 0,
        isEnd: (sdtBoundary.isEnd ?? true) && localTo >= totalTableSegments,
        showLabel: sdtBoundary.showLabel === undefined ? undefined : sdtBoundary.showLabel && localFrom === 0,
      }
    : undefined;

  const tableWrapper = doc.createElement('div');
  tableWrapper.style.position = 'relative';
  tableWrapper.style.width = '100%';
  tableWrapper.style.height = `${visibleHeight}px`;
  tableWrapper.style.flexShrink = '0';
  tableWrapper.style.boxSizing = 'border-box';

  const tableResult = yield* renderEmbeddedTable({
    doc,
    table: block,
    measure: tableMeasure,
    availableWidth: contentWidthPx,
    context,
    renderLine,
    captureLineSnapshot,
    renderDrawingContent,
    applySdtDataset,
    chrome,
    fromRow: embeddedFromRow,
    toRow: embeddedToRow,
    partialRow: partialRowInfo,
    sdtBoundary: effectiveSdtBoundary,
    ancestorContainerKey,
    ancestorContainerSdt,
    ancestorContainerKeys,
    ancestorContainerSdts,
    onSdtContainerChrome,
  });
  tableWrapper.appendChild(tableResult.element);

  return {
    element: tableWrapper,
    height: visibleHeight,
    nextCumulativeLineCount,
    hasSdtContainerChrome: tableResult.hasSdtContainerChrome,
  };
}

type TableCellRenderDependencies = {
  doc: Document;
  x: number;
  y: number;
  rowHeight: number;
  cellMeasure: TableRowMeasure['cells'][number];
  cell?: TableBlock['rows'][number]['cells'][number];
  borders?: CellBorders;
  useDefaultBorder?: boolean;
  renderLine: (
    block: ParagraphBlock,
    line: Line,
    context: FragmentRenderContext,
    lineIndex: number,
    isLastLine: boolean,
    resolvedListTextStartPx?: number,
  ) => HTMLElement | RenderWork<HTMLElement>;
  captureLineSnapshot?: (
    lineEl: HTMLElement,
    context: FragmentRenderContext,
    options?: { inTableParagraph?: boolean; wrapperEl?: HTMLElement },
  ) => void;
  renderDrawingContent?: (block: DrawingBlock, interactionHost: HTMLElement, measure: DrawingMeasure) => HTMLElement;
  context: FragmentRenderContext;
  applySdtDataset: (el: HTMLElement | null, metadata?: SdtMetadata | null) => void;
  chrome?: 'default' | 'none';
  ancestorContainerKey?: string | null;
  ancestorContainerSdt?: SdtMetadata | null;
  ancestorContainerKeys?: SdtAncestorOptions['ancestorContainerKeys'];
  ancestorContainerSdts?: SdtAncestorOptions['ancestorContainerSdts'];
  onSdtContainerChrome?: () => void;
  tableIndent?: number;
  isRtl?: boolean;
  cellWidth?: number;
  fromLine?: number;
  toLine?: number;
  resolvePhysical?: ResolvePhysicalFamily;
};

export type TableCellRenderResult = {
  cellElement: HTMLElement;
  reviewMarkers?: HTMLElement[];
};

export function* renderTableCellWork(deps: TableCellRenderDependencies): RenderWork<TableCellRenderResult> {
  const {
    doc,
    x,
    y,
    rowHeight,
    cellMeasure,
    cell,
    borders,
    useDefaultBorder,
    renderLine,
    captureLineSnapshot,
    renderDrawingContent,
    context,
    applySdtDataset,
    chrome,
    ancestorContainerKey,
    ancestorContainerSdt,
    ancestorContainerKeys,
    ancestorContainerSdts,
    onSdtContainerChrome,
    isRtl,
    cellWidth,
    fromLine,
    toLine,
    resolvePhysical,
  } = deps;

  const attrs = cell?.attrs;
  const padding = attrs?.padding || { top: 0, left: 4, right: 4, bottom: 0 };
  const buildTableImageHyperlinkAnchor = (
    imageEl: HTMLElement,
    hyperlink: ImageHyperlink | undefined,
    display: 'block' | 'inline-block',
  ): HTMLElement => buildImageHyperlinkAnchor(doc, imageEl, hyperlink, display);

  const paddingLeft = isRtl ? (padding.right ?? 4) : (padding.left ?? 4);
  const paddingTop = padding.top ?? 0;
  const paddingRight = isRtl ? (padding.left ?? 4) : (padding.right ?? 4);
  const paddingBottom = padding.bottom ?? 0;

  const cellEl = doc.createElement('div');
  cellEl.style.position = 'absolute';
  cellEl.style.left = `${x}px`;
  cellEl.style.top = `${y}px`;
  cellEl.style.width = `${cellWidth ?? cellMeasure.width}px`;
  cellEl.style.height = `${rowHeight}px`;
  cellEl.style.boxSizing = 'border-box';
  cellEl.style.overflow = 'hidden';
  cellEl.style.paddingLeft = `${paddingLeft}px`;
  cellEl.style.paddingTop = `${paddingTop}px`;
  cellEl.style.paddingRight = `${paddingRight}px`;
  cellEl.style.paddingBottom = `${paddingBottom}px`;

  if (borders) {
    applyCellBorders(cellEl, borders, true);
  } else if (useDefaultBorder) {
    cellEl.style.border = '1px solid rgba(0,0,0,0.6)';
  }

  if (cell?.attrs?.background) {
    cellEl.style.backgroundColor = cell.attrs.background;
  }

  const cellBlocks = cell?.blocks ?? (cell?.paragraph ? [cell.paragraph] : []);
  const blockMeasures = cellMeasure?.blocks ?? (cellMeasure?.paragraph ? [cellMeasure.paragraph] : []);
  const sdtContainerKeys = cellBlocks.map((block) =>
    block.kind === 'paragraph' || block.kind === 'table' ? getSdtContainerKeyForBlock(block) : null,
  );
  const sdtBoundaries = getSdtSiblingBoundaries(sdtContainerKeys);

  if (cellBlocks.length > 0 && blockMeasures.length > 0) {
    const content = doc.createElement('div');
    content.style.position = 'relative';
    const verticalText = cellMeasure.verticalText;
    content.style.width = verticalText ? `${verticalText.inlineSize}px` : '100%';
    content.style.height = verticalText ? `${verticalText.blockSize}px` : '100%';
    if (verticalText) {
      content.style.transformOrigin = '0 0';
      content.style.transform =
        verticalText.direction === 'btLr'
          ? `translate(0, ${verticalText.inlineSize}px) rotate(-90deg)`
          : `translate(${verticalText.blockSize}px, 0) rotate(90deg)`;
    }
    content.style.display = 'flex';
    content.style.flexDirection = 'column';

    if (cell?.attrs?.verticalAlign === 'center') {
      content.style.justifyContent = 'center';
    } else if (cell?.attrs?.verticalAlign === 'bottom') {
      content.style.justifyContent = 'flex-end';
    } else {
      content.style.justifyContent = 'flex-start';
    }

    cellEl.appendChild(content);

    content.style.zIndex = '0';

    const blockLineCounts: number[] = [];
    for (let i = 0; i < Math.min(blockMeasures.length, cellBlocks.length); i++) {
      yield;
      const bm = blockMeasures[i];
      if (bm.kind === 'paragraph') {
        blockLineCounts.push((bm as ParagraphMeasure).lines?.length || 0);
      } else if (bm.kind === 'table') {
        blockLineCounts.push(getEmbeddedTableSegmentCount(bm as TableMeasure));
      } else {
        const blockHeight = 'height' in bm ? (bm as { height: number }).height : 0;
        blockLineCounts.push(blockHeight > 0 ? 1 : 0);
      }
    }
    const totalLines = blockLineCounts.reduce((a, b) => a + b, 0);

    const globalFromLine = fromLine ?? 0;
    const globalToLine = toLine === PARTIAL_ROW_RENDERS_TO_CELL_END || toLine === undefined ? totalLines : toLine;

    const effectiveCellWidth = cellWidth ?? cellMeasure.width;
    const contentWidthPx = verticalText?.inlineSize ?? Math.max(0, effectiveCellWidth - paddingLeft - paddingRight);
    const contentHeightPx = Math.max(0, rowHeight - paddingTop - paddingBottom);
    let flowCursorY = 0;
    const anchoredBlocks: Array<{ block: ImageBlock | DrawingBlock; measure: ImageMeasure | DrawingMeasure }> = [];
    const renderedLines: RenderedLineInfo[] = [];

    let cumulativeLineCount = 0;
    for (let i = 0; i < Math.min(blockMeasures.length, cellBlocks.length); i++) {
      yield;
      const blockMeasure = blockMeasures[i];
      const block = cellBlocks[i];

      if (blockMeasure.kind === 'table' && block?.kind === 'table') {
        const result = yield* renderPartialEmbeddedTable({
          doc,
          block: block as TableBlock,
          blockMeasure: blockMeasure as TableMeasure,
          cumulativeLineCount,
          globalFromLine,
          globalToLine,
          contentWidthPx,
          context,
          renderLine,
          captureLineSnapshot,
          renderDrawingContent,
          applySdtDataset,
          chrome,
          sdtBoundary: sdtBoundaries[i],
          ancestorContainerKey,
          ancestorContainerSdt,
          ancestorContainerKeys,
          ancestorContainerSdts,
          onSdtContainerChrome,
        });
        cumulativeLineCount = result.nextCumulativeLineCount;
        if (result.element) {
          content.appendChild(result.element);
          flowCursorY += result.height;
        }
        if (result.hasSdtContainerChrome) {
          cellEl.style.overflow = 'visible';
        }
        continue;
      }

      if (blockMeasure.kind === 'image' && block?.kind === 'image') {
        if (block.anchor?.isAnchored) {
          anchoredBlocks.push({ block, measure: blockMeasure as ImageMeasure });
          if (blockMeasure.height > 0) {
            cumulativeLineCount += 1;
          }
          continue;
        }

        const imgSegmentIndex = cumulativeLineCount;
        cumulativeLineCount += 1;

        if (imgSegmentIndex < globalFromLine || imgSegmentIndex >= globalToLine) {
          continue;
        }

        const imageWrapper = doc.createElement('div');
        imageWrapper.style.position = 'relative';
        imageWrapper.style.width = `${blockMeasure.width}px`;
        imageWrapper.style.height = `${blockMeasure.height}px`;
        imageWrapper.style.flexShrink = '0';
        imageWrapper.style.maxWidth = '100%';
        imageWrapper.style.boxSizing = 'border-box';
        applyTableImageInteractionDataset(imageWrapper, block as ImageBlock);
        applySdtDataset(imageWrapper, (block as ImageBlock).attrs?.sdt);

        imageWrapper.appendChild(
          createBlockImageContent({
            doc,
            block,
            className: 'superdoc-table-image',
            clipContainer: imageWrapper,
            imageDisplay: 'block',
            buildImageHyperlinkAnchor: buildTableImageHyperlinkAnchor,
          }),
        );
        content.appendChild(imageWrapper);
        flowCursorY += blockMeasure.height;
        continue;
      }

      if (blockMeasure.kind === 'drawing' && block?.kind === 'drawing') {
        if (block.anchor?.isAnchored) {
          anchoredBlocks.push({ block, measure: blockMeasure as DrawingMeasure });
          if (blockMeasure.height > 0) {
            cumulativeLineCount += 1;
          }
          continue;
        }

        const drawSegmentIndex = cumulativeLineCount;
        cumulativeLineCount += 1;

        if (drawSegmentIndex < globalFromLine || drawSegmentIndex >= globalToLine) {
          continue;
        }

        const drawingWrapper = doc.createElement('div');
        drawingWrapper.style.position = 'relative';
        drawingWrapper.style.width = `${blockMeasure.width}px`;
        drawingWrapper.style.height = `${blockMeasure.height}px`;
        drawingWrapper.style.flexShrink = '0';
        drawingWrapper.style.maxWidth = '100%';
        drawingWrapper.style.boxSizing = 'border-box';
        drawingWrapper.dataset.blockId = (block as DrawingBlock).id;
        applySdtDataset(drawingWrapper, (block as DrawingBlock).attrs as SdtMetadata | undefined);

        const drawingInner = doc.createElement('div');
        drawingInner.classList.add('superdoc-table-drawing');
        drawingInner.style.width = '100%';
        drawingInner.style.height = '100%';
        drawingInner.style.display = 'flex';
        drawingInner.style.alignItems = 'center';
        drawingInner.style.justifyContent = 'center';
        drawingInner.style.overflow = 'hidden';

        if (block.drawingKind === 'image' && 'src' in block && block.src) {
          drawingInner.appendChild(
            createBlockImageContent({
              doc,
              block: block as ImageDrawing,
              className: 'superdoc-drawing-image',
              clipContainer: drawingInner,
              imageDisplay: 'block',
              buildImageHyperlinkAnchor: buildTableImageHyperlinkAnchor,
            }),
          );
        } else if (renderDrawingContent) {
          const drawingContent = renderDrawingContent(
            block as DrawingBlock,
            drawingWrapper,
            blockMeasure as DrawingMeasure,
          );
          drawingContent.style.width = '100%';
          drawingContent.style.height = '100%';
          drawingInner.appendChild(drawingContent);
        } else {
          const placeholder = doc.createElement('div');
          placeholder.classList.add('superdoc-drawing-placeholder');
          placeholder.style.width = '100%';
          placeholder.style.height = '100%';
          const stripePattern =
            'repeating-linear-gradient(45deg, rgba(15,23,42,0.1), rgba(15,23,42,0.1) 6px, rgba(15,23,42,0.2) 6px, rgba(15,23,42,0.2) 12px)';
          placeholder.style.background = stripePattern;
          placeholder.style.backgroundImage = stripePattern;
          placeholder.style.border = '1px dashed rgba(15, 23, 42, 0.3)';
          drawingInner.appendChild(placeholder);
        }

        drawingWrapper.appendChild(drawingInner);
        content.appendChild(drawingWrapper);
        flowCursorY += blockMeasure.height;
        continue;
      }

      if (blockMeasure.kind === 'paragraph' && block?.kind === 'paragraph') {
        const paragraphMeasure = blockMeasure as ParagraphMeasure;
        const lines = paragraphMeasure.lines;
        const blockLineCount = lines?.length || 0;
        const isLastBlockInCell = i === Math.min(blockMeasures.length, cellBlocks.length) - 1;
        const wordLayout = (block.attrs?.wordLayout ?? null) as MinimalWordLayout | null;

        const blockStartGlobal = cumulativeLineCount;
        const blockEndGlobal = cumulativeLineCount + blockLineCount;

        if (blockEndGlobal <= globalFromLine) {
          cumulativeLineCount += blockLineCount;
          continue;
        }
        if (blockStartGlobal >= globalToLine) {
          cumulativeLineCount += blockLineCount;
          continue;
        }

        const localStartLine = Math.max(0, globalFromLine - blockStartGlobal);
        const localEndLine = Math.min(blockLineCount, globalToLine - blockStartGlobal);

        const paraWrapper = doc.createElement('div');
        paraWrapper.style.position = 'relative';
        paraWrapper.style.left = '0';
        paraWrapper.style.width = '100%';
        if (verticalText) paraWrapper.style.flexShrink = '0';
        const baseSdtBoundary = sdtBoundaries[i];
        const sdtBoundary = baseSdtBoundary
          ? {
              ...baseSdtBoundary,
              isStart: (baseSdtBoundary.isStart ?? true) && localStartLine === 0,
              isEnd: (baseSdtBoundary.isEnd ?? true) && localEndLine >= blockLineCount,
              showLabel:
                baseSdtBoundary.showLabel === undefined ? undefined : baseSdtBoundary.showLabel && localStartLine === 0,
            }
          : undefined;

        content.appendChild(paraWrapper);

        if (block.sourceAnchor) {
          applySourceAnchorDataset(paraWrapper, block.sourceAnchor);
          applyLayoutIdentityDataset(
            paraWrapper,
            buildLayoutSourceIdentity({
              blockId: block.id,
              kind: 'para',
              fromLine: localStartLine,
              toLine: localEndLine,
              sourceAnchor: block.sourceAnchor,
              ...(context.story ? { story: context.story } : {}),
            }),
          );
        }

        const result = yield* renderParagraphContentWork({
          doc,
          frameEl: paraWrapper,
          block: block as ParagraphBlock,
          measure: paragraphMeasure,
          containerKind: 'table-cell',
          width: contentWidthPx,
          localStartLine,
          localEndLine,
          wordLayout: wordLayout ?? undefined,
          spacingPolicy: {
            isFirstBlock: i === 0,
            isLastBlock: isLastBlockInCell,
            paddingTop: verticalText ? (verticalText.direction === 'btLr' ? paddingLeft : paddingRight) : paddingTop,
          },
          sdtBoundary,
          ancestorContainerKey,
          ancestorContainerSdt,
          ancestorContainerKeys,
          ancestorContainerSdts,
          onSdtContainerChrome: () => {
            cellEl.style.overflow = 'visible';
            onSdtContainerChrome?.();
          },
          contentControlsChrome: chrome,
          applySdtDataset,
          resolvePhysical,
          renderLine: ({ block, line, lineIndex, isLastLine, resolvedListTextStartPx }) =>
            renderLine(block, line, context, lineIndex, isLastLine, resolvedListTextStartPx),
          convertFinalParagraphMark: isLastBlockInCell,
          lineTopOffset: flowCursorY,
        });
        renderedLines.push(...result.renderedLines);
        flowCursorY += result.totalHeight;

        cumulativeLineCount += blockLineCount;
      }
    }

    const verticalAlign = cell?.attrs?.verticalAlign;
    const measuredContentHeightPx = Math.max(0, cellMeasure.height - paddingTop - paddingBottom);
    const alignmentOffsetY = tableCellAlignmentOffset(
      verticalAlign,
      contentHeightPx,
      flowCursorY,
      measuredContentHeightPx,
    );

    const wrapExclusions: WrapExclusion[] = [];
    const anchoredElements: Array<{ element: HTMLElement; isVectorOverlay: boolean }> = [];
    for (const entry of anchoredBlocks) {
      const anchoredBlock = entry.block;
      const anchoredMeasure = entry.measure;
      const anchor = anchoredBlock.anchor;
      if (!anchor || !anchor.isAnchored) {
        continue;
      }

      const objectWidth = anchoredMeasure.width;
      const objectHeight = anchoredMeasure.height;

      const baseLeft = anchor.offsetH ?? 0;
      // SD-3626: Word offsets cell objects from the cell content box and keeps Square-wrapped ones inside it.
      const clampsToCell = anchoredBlock.wrap?.type === 'Square';
      const clampedLeft =
        clampsToCell && baseLeft + objectWidth > contentWidthPx ? Math.max(0, contentWidthPx - objectWidth) : baseLeft;
      const left = (anchor.hRelativeFrom ?? 'column') === 'column' ? clampedLeft : baseLeft;
      const anchorParagraphId =
        typeof anchoredBlock.attrs?.anchorParagraphId === 'string' ? anchoredBlock.attrs.anchorParagraphId : undefined;
      const resolvedTop = resolveCellAnchoredTop({
        anchor,
        anchorParagraphId,
        cellBlocks,
        blockMeasures,
        globalFromLine,
        globalToLine,
        paddingTop,
        objectHeight,
      });
      if (resolvedTop === null) {
        continue;
      }
      const top = resolvedTop.top + (resolvedTop.paragraphResolved ? alignmentOffsetY : 0);

      const behindDoc =
        anchor.behindDoc === true || (anchoredBlock.wrap?.type === 'None' && anchoredBlock.wrap?.behindDoc);
      const rawZIndex =
        typeof anchoredBlock.zIndex === 'number'
          ? anchoredBlock.zIndex
          : normalizeZIndex(anchoredBlock.attrs?.originalAttributes);
      const zIndex = resolveFloatingZIndex(Boolean(behindDoc), rawZIndex);

      const wrap = anchoredBlock.wrap;
      if (!behindDoc && wrap?.type === 'Square') {
        const wrapText = (wrap.wrapText ?? 'bothSides') as WrapTextMode;
        const distLeft = anchoredBlock.padding?.left ?? 0;
        const distRight = anchoredBlock.padding?.right ?? 0;
        const distTop = anchoredBlock.padding?.top ?? 0;
        const distBottom = anchoredBlock.padding?.bottom ?? 0;
        wrapExclusions.push({
          left: left - distLeft,
          right: left + objectWidth + distRight,
          top: top - distTop,
          bottom: top + objectHeight + distBottom,
          wrapText,
        });
      }

      if (anchoredBlock.kind === 'image') {
        const imageWrapper = doc.createElement('div');
        imageWrapper.style.position = 'absolute';
        imageWrapper.style.left = `${left}px`;
        imageWrapper.style.top = `${top}px`;
        imageWrapper.style.width = `${objectWidth}px`;
        imageWrapper.style.height = `${objectHeight}px`;
        imageWrapper.style.maxWidth = '100%';
        imageWrapper.style.boxSizing = 'border-box';
        imageWrapper.style.zIndex = String(zIndex);
        applyTableImageInteractionDataset(imageWrapper, anchoredBlock);
        applySdtDataset(imageWrapper, anchoredBlock.attrs?.sdt);

        imageWrapper.appendChild(
          createBlockImageContent({
            doc,
            block: anchoredBlock,
            className: 'superdoc-table-image',
            clipContainer: imageWrapper,
            imageDisplay: 'block',
            buildImageHyperlinkAnchor: buildTableImageHyperlinkAnchor,
          }),
        );
        anchoredElements.push({ element: imageWrapper, isVectorOverlay: false });
      } else {
        const isVectorOverlay = !verticalText && isTableCellVectorOverlay(anchoredBlock);
        const drawingWrapper = doc.createElement('div');
        drawingWrapper.style.position = 'absolute';
        drawingWrapper.style.left = `${left}px`;
        drawingWrapper.style.top = `${top}px`;
        drawingWrapper.style.width = `${objectWidth}px`;
        drawingWrapper.style.height = `${objectHeight}px`;
        drawingWrapper.style.maxWidth = '100%';
        drawingWrapper.style.boxSizing = 'border-box';
        drawingWrapper.style.zIndex = String(zIndex);
        drawingWrapper.dataset.blockId = anchoredBlock.id;
        applySdtDataset(drawingWrapper, anchoredBlock.attrs as SdtMetadata | undefined);

        const drawingInner = doc.createElement('div');
        drawingInner.classList.add('superdoc-table-drawing');
        drawingInner.style.width = '100%';
        drawingInner.style.height = '100%';
        drawingInner.style.display = 'flex';
        drawingInner.style.alignItems = 'center';
        drawingInner.style.justifyContent = 'center';
        drawingInner.style.overflow = isVectorOverlay ? 'visible' : 'hidden';

        if (anchoredBlock.drawingKind === 'image' && 'src' in anchoredBlock && anchoredBlock.src) {
          drawingInner.appendChild(
            createBlockImageContent({
              doc,
              block: anchoredBlock as ImageDrawing,
              className: 'superdoc-drawing-image',
              clipContainer: drawingInner,
              imageDisplay: 'block',
              buildImageHyperlinkAnchor: buildTableImageHyperlinkAnchor,
            }),
          );
        } else if (renderDrawingContent) {
          const drawingContent = renderDrawingContent(
            anchoredBlock as DrawingBlock,
            drawingWrapper,
            anchoredMeasure as DrawingMeasure,
          );
          drawingContent.style.width = '100%';
          drawingContent.style.height = '100%';
          if (isVectorOverlay) drawingContent.style.overflow = 'visible';
          drawingInner.appendChild(drawingContent);
        } else {
          const placeholder = doc.createElement('div');
          placeholder.classList.add('superdoc-drawing-placeholder');
          placeholder.style.width = '100%';
          placeholder.style.height = '100%';
          const stripePattern =
            'repeating-linear-gradient(45deg, rgba(15,23,42,0.1), rgba(15,23,42,0.1) 6px, rgba(15,23,42,0.2) 6px, rgba(15,23,42,0.2) 12px)';
          placeholder.style.background = stripePattern;
          placeholder.style.backgroundImage = stripePattern;
          placeholder.style.border = '1px dashed rgba(15, 23, 42, 0.3)';
          drawingInner.appendChild(placeholder);
        }

        drawingWrapper.appendChild(drawingInner);
        anchoredElements.push({ element: drawingWrapper, isVectorOverlay });
      }
    }

    if (anchoredElements.some(({ isVectorOverlay }) => isVectorOverlay)) {
      const flowContent = doc.importNode(content, false);
      flowContent.style.zIndex = '';
      flowContent.style.transform = '';
      flowContent.style.transformOrigin = '';
      flowContent.append(...Array.from(content.childNodes));
      const flowViewport = doc.createElement('div');
      flowViewport.className = 'superdoc-table-cell-flow-viewport';
      flowViewport.style.position = 'absolute';
      flowViewport.style.left = `${-paddingLeft}px`;
      flowViewport.style.top = `${-paddingTop}px`;
      flowViewport.style.width = `calc(100% + ${paddingLeft + paddingRight}px)`;
      flowViewport.style.height = `calc(100% + ${paddingTop + paddingBottom}px)`;
      flowViewport.style.padding = `${paddingTop}px ${paddingRight}px ${paddingBottom}px ${paddingLeft}px`;
      flowViewport.style.boxSizing = 'border-box';
      flowViewport.style.overflow = cellEl.style.overflow;
      flowViewport.appendChild(flowContent);
      content.appendChild(flowViewport);
      for (const { element, isVectorOverlay } of anchoredElements) {
        if (isVectorOverlay) {
          content.appendChild(element);
        } else {
          const anchorViewport = doc.importNode(flowViewport, false);
          anchorViewport.className = 'superdoc-table-cell-anchor-viewport';
          anchorViewport.style.pointerEvents = 'none';
          element.style.pointerEvents ||= 'auto';
          const anchorContent = doc.importNode(flowContent, false);
          anchorContent.appendChild(element);
          anchorViewport.appendChild(anchorContent);
          content.appendChild(anchorViewport);
        }
      }
      cellEl.style.overflow = 'visible';
    } else {
      content.append(...anchoredElements.map(({ element }) => element));
    }

    applySquareWrapExclusionsToLines(renderedLines, wrapExclusions, contentWidthPx, alignmentOffsetY);

    if (captureLineSnapshot && !verticalText) {
      for (const rendered of renderedLines) {
        const candidateLine = rendered.el.classList.contains('superdoc-line')
          ? rendered.el
          : rendered.el.querySelector('.superdoc-line');
        if (!(candidateLine instanceof HTMLElement)) {
          continue;
        }
        const wrapperEl = rendered.el.classList.contains('superdoc-line') ? undefined : rendered.el;
        captureLineSnapshot(candidateLine, context, { inTableParagraph: false, wrapperEl });
      }
    }
  }

  const reviewMarkers = Array.from(cellEl.querySelectorAll<HTMLElement>(PAGE_BREAK_REVIEW_SELECTOR)).filter(
    isVisiblePageBreakReviewMarker,
  );
  for (const marker of reviewMarkers) {
    const source = marker.closest('[data-source-node-id]');
    if (source) copyReviewMarkerSourceAttrs(marker, source);
    marker.style.left = `${x + paddingLeft}px`;
    marker.style.top = `${y}px`;
    marker.style.zIndex = '1';
    marker.remove();
  }
  return { cellElement: cellEl, ...(reviewMarkers.length ? { reviewMarkers } : {}) };
}

export const renderTableCell = (deps: TableCellRenderDependencies): TableCellRenderResult =>
  completeRenderWork(renderTableCellWork(deps));
