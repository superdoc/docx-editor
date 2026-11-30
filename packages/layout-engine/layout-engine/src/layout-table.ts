import type {
  TableBlock,
  TableMeasure,
  TableFragment,
  TableColumnBoundary,
  TableRowBoundary,
  TableFragmentMetadata,
  TableRowMeasure,
  TableRow,
  PartialRowInfo,
  ParagraphMeasure,
} from '@superdoc/contracts';
import {
  OOXML_PCT_DIVISOR,
  rescaleColumnWidths,
  resolveTableWidthAttr,
  getTableVisualDirection,
} from '@superdoc/contracts';
import { breakParagraphAdjacency, type PageState } from './paginator.js';
import {
  describeCellRenderBlocks,
  createCellSliceCursor,
  computeFullCellContentHeight,
  computeCellSliceContentHeight,
} from './table-cell-slice.js';
import { isAnchoredTableFullWidth } from './floating-table-anchor.js';
import { applyTableFragmentPmRange } from './table-pm-range.js';

export { ANCHORED_TABLE_FULL_WIDTH_RATIO, isAnchoredTableFullWidth } from './floating-table-anchor.js';

export type TableLayoutContext = {
  block: TableBlock;
  measure: TableMeasure;
  columnWidth: number;
  pagePositionedTableFitHeight?: number;
  ensurePage: () => PageState;
  advanceColumn: (state: PageState) => PageState;
  columnX: (state: PageState, columnIndex?: number) => number;
  resumeCursor?: TableLayoutCursor;
  onFragmentStart?: (state: PageState, cursor: TableLayoutCursor) => void;
  footnoteRowBottom?: (rowIndex: number, startRow: number, state: PageState) => number;
  onFragmentPlaced?: (state: PageState, fragment: TableFragment) => void;
};

export type TableLayoutCursor = {
  currentRow: number;
  isTableContinuation: boolean;
  pendingPartialRow: PartialRowInfo | null;
  samePagePartialContinuation: boolean;
  retryWithoutHeaders: boolean;
  mergedCellProgress?: Record<string, number>;
  rowHeightOverrides?: Record<number, number>;
};

export type TableLayoutStep = {
  index: number;
  total: number;
};

const clonePartialRow = (partialRow: PartialRowInfo | null): PartialRowInfo | null =>
  partialRow
    ? {
        ...partialRow,
        fromLineByCell: partialRow.fromLineByCell.slice(),
        toLineByCell: partialRow.toLineByCell.slice(),
      }
    : null;

const cloneTableLayoutCursor = (cursor: TableLayoutCursor): TableLayoutCursor => ({
  ...cursor,
  pendingPartialRow: clonePartialRow(cursor.pendingPartialRow),
  mergedCellProgress: { ...cursor.mergedCellProgress },
  rowHeightOverrides: { ...cursor.rowHeightOverrides },
});

function getTableIndentWidth(attrs: TableBlock['attrs']): number {
  if (!attrs) {
    return 0;
  }

  const tableIndent = attrs.tableIndent;
  if (!tableIndent || typeof tableIndent !== 'object') {
    return 0;
  }

  const width = (tableIndent as Record<string, unknown>).width;
  if (width === undefined || width === null) {
    return 0;
  }

  if (typeof width !== 'number') {
    return 0;
  }

  if (!Number.isFinite(width)) {
    return 0;
  }

  return width;
}

function applyTableIndent(x: number, width: number, indent: number, columnWidth: number): { x: number; width: number } {
  const shiftedX = x + indent;

  if (indent <= 0) {
    return {
      x: shiftedX,
      width: Math.max(0, width - indent),
    };
  }

  if (width > columnWidth) {
    return {
      x: shiftedX,
      width,
    };
  }

  const maxWidthWithinColumn = Math.max(0, columnWidth - indent);
  return {
    x: shiftedX,
    width: Math.min(width, maxWidthWithinColumn),
  };
}

export function resolveRenderedTableWidth(
  columnWidth: number,
  measuredWidth: number,
  attrs: TableBlock['attrs'],
): number {
  const safeMeasuredWidth =
    Number.isFinite(measuredWidth) && measuredWidth > 0 ? measuredWidth : Math.max(0, columnWidth);
  const configuredWidth = resolveTableWidthAttr(attrs?.tableWidth);
  if (!configuredWidth) {
    return safeMeasuredWidth;
  }

  if (configuredWidth.type === 'pct') {
    return Math.max(0, Math.round(columnWidth * (configuredWidth.width / OOXML_PCT_DIVISOR)));
  }

  return safeMeasuredWidth;
}

/**
 * Resolve the table fragment frame within a column based on justification.
 *
 * When justification is center or right/end, the table is aligned within the
 * column width and tableIndent is ignored. Otherwise, tableIndent offsets the
 * table from the left margin and clamps width only when needed to avoid overflow.
 *
 * @param baseX - Left edge of the column in pixels
 * @param columnWidth - Available column width in pixels
 * @param tableWidth - Measured table width in pixels
 * @param attrs - Table attributes
 * @returns Resolved x and width for the table fragment
 */
export function resolveTableFrame(
  baseX: number,
  columnWidth: number,
  tableWidth: number,
  attrs: TableBlock['attrs'],
): { x: number; width: number } {
  const width = resolveRenderedTableWidth(columnWidth, tableWidth, attrs);
  const explicitJustification = typeof attrs?.justification === 'string' ? attrs.justification : undefined;
  const isRtlTable = getTableVisualDirection(attrs) === 'rtl';
  const effectiveJustification = explicitJustification ?? (isRtlTable ? 'end' : undefined);
  const tableIndent = getTableIndentWidth(attrs);

  if (effectiveJustification === 'center') {
    return { x: baseX + (columnWidth - width) / 2, width };
  }
  if (effectiveJustification === 'right' || effectiveJustification === 'end') {
    const rightAlignedX = baseX + (columnWidth - width);
    if (explicitJustification == null && isRtlTable && tableIndent !== 0) {
      return { x: rightAlignedX - tableIndent, width };
    }
    return { x: rightAlignedX, width };
  }

  return applyTableIndent(baseX, width, tableIndent, columnWidth);
}

const COLUMN_MIN_WIDTH_PX = 25;
const COLUMN_MAX_WIDTH_PX = 200;
const ROW_MIN_HEIGHT_PX = 10;

function calculateColumnMinWidth(measuredWidth: number): number {
  if (!Number.isFinite(measuredWidth) || measuredWidth <= 0) {
    return COLUMN_MIN_WIDTH_PX;
  }
  return Math.max(COLUMN_MIN_WIDTH_PX, Math.min(COLUMN_MAX_WIDTH_PX, measuredWidth));
}

function generateColumnBoundaries(measure: TableMeasure, effectiveWidths?: number[]): TableColumnBoundary[] {
  const boundaries: TableColumnBoundary[] = [];
  const cellSpacingPx = measure.cellSpacingPx ?? 0;
  let xPosition = cellSpacingPx;
  const widths = effectiveWidths ?? measure.columnWidths;

  for (let i = 0; i < widths.length; i++) {
    const width = widths[i];
    const minWidth = calculateColumnMinWidth(width);

    const boundary = {
      index: i,
      x: xPosition,
      width,
      minWidth,
      resizable: true,
    };

    boundaries.push(boundary);

    xPosition += width + cellSpacingPx;
  }

  return boundaries;
}

function generateRowBoundaries(
  measure: TableMeasure,
  block: TableBlock,
  fromRow: number,
  toRow: number,
  repeatHeaderCount: number,
  cellSpacingPx: number,
  blockedBoundaries: Uint8Array,
  partialRow?: PartialRowInfo | null,
): TableRowBoundary[] {
  const boundaries: TableRowBoundary[] = [];

  const renderedRows: Array<{ rowIndex: number; isRepeatedHeader: boolean }> = [];
  if (repeatHeaderCount > 0) {
    for (let r = 0; r < repeatHeaderCount && r < measure.rows.length; r++) {
      renderedRows.push({ rowIndex: r, isRepeatedHeader: fromRow > 0 });
    }
  }
  for (let r = fromRow; r < toRow && r < measure.rows.length; r++) {
    renderedRows.push({ rowIndex: r, isRepeatedHeader: false });
  }

  let yPosition = cellSpacingPx;
  for (let ri = 0; ri < renderedRows.length; ri++) {
    const { rowIndex, isRepeatedHeader } = renderedRows[ri];
    const rowMeasure = measure.rows[rowIndex];
    if (!rowMeasure) continue;

    const isPartial = partialRow?.rowIndex === rowIndex;
    const height = isPartial ? partialRow.partialHeight : rowMeasure.height;
    const contentHeight = getRowContentHeight(block.rows[rowIndex], rowMeasure);
    const minHeight = isPartial ? Math.max(1, height) : Math.max(ROW_MIN_HEIGHT_PX, contentHeight);

    const resizable = !isRepeatedHeader && !isPartial && blockedBoundaries[rowIndex] !== 1;

    boundaries.push({
      index: rowIndex,
      y: yPosition,
      height,
      minHeight,
      resizable,
    });

    yPosition += height + cellSpacingPx;
  }

  return boundaries;
}

function countHeaderRows(block: TableBlock): number {
  let count = 0;
  for (let i = 0; i < block.rows.length; i++) {
    const row = block.rows[i];
    const repeatHeader = row.attrs?.tableRowProperties?.repeatHeader;
    if (repeatHeader === true) {
      count++;
    } else {
      break;
    }
  }
  return count;
}

function computeEffectiveHeaderCount(block: TableBlock, measure: TableMeasure, headerCount: number): number {
  let count = headerCount;
  for (let r = 0; r < count; r += 1) {
    for (const cell of measure.rows[r]?.cells ?? []) {
      const rowSpan = cell.rowSpan ?? 1;
      count = Math.max(count, r + rowSpan);
    }
  }
  return Math.min(count, block.rows.length);
}

function computeSelfContainedHeaderPrefix(measure: TableMeasure, maxCount: number): number {
  const cappedMaxCount = Math.max(0, Math.min(maxCount, measure.rows.length));

  for (let candidate = cappedMaxCount; candidate > 0; candidate -= 1) {
    let crossesBoundary = false;

    for (let r = 0; r < candidate && !crossesBoundary; r += 1) {
      for (const cell of measure.rows[r]?.cells ?? []) {
        const rowSpan = cell.rowSpan ?? 1;
        if (r + rowSpan > candidate) {
          crossesBoundary = true;
          break;
        }
      }
    }

    if (!crossesBoundary) {
      return candidate;
    }
  }

  return 0;
}

function sumRowHeights(rows: TableRowMeasure[], fromRow: number, toRow: number): number {
  let total = 0;
  for (let i = fromRow; i < toRow && i < rows.length; i++) {
    total += rows[i].height;
  }
  return total;
}

function computeFragmentHeight(
  measure: TableMeasure,
  fromRow: number,
  toRow: number,
  repeatHeaderCount: number,
  borderCollapse?: 'collapse' | 'separate',
  partialRow?: PartialRowInfo | null,
): number {
  let height = 0;
  let rowCount = 0;

  if (repeatHeaderCount > 0) {
    height += sumRowHeights(measure.rows, 0, repeatHeaderCount);
    rowCount += repeatHeaderCount;
  }

  for (let i = fromRow; i < toRow && i < measure.rows.length; i++) {
    if (partialRow && partialRow.rowIndex === i) {
      height += partialRow.partialHeight;
    } else {
      height += measure.rows[i].height;
    }
    rowCount++;
  }

  const cellSpacingPx = measure.cellSpacingPx ?? 0;
  if (rowCount > 0 && cellSpacingPx > 0) {
    height += (rowCount + 1) * cellSpacingPx;
  }

  if (rowCount > 0 && measure.tableBorderWidths && borderCollapse === 'separate') {
    height += measure.tableBorderWidths.top + measure.tableBorderWidths.bottom;
  }

  return height;
}

// SD-4125: Word counts the table bottom border when deciding if the last row fits a page.
function computeFragmentFitHeight(
  measure: TableMeasure,
  fromRow: number,
  toRow: number,
  repeatHeaderCount: number,
  borderCollapse?: 'collapse' | 'separate',
  partialRow?: PartialRowInfo | null,
): number {
  const fragmentHeight = computeFragmentHeight(measure, fromRow, toRow, repeatHeaderCount, borderCollapse, partialRow);
  if (borderCollapse !== 'collapse' || toRow < measure.rows.length) {
    return fragmentHeight;
  }
  return fragmentHeight + (measure.tableBorderWidths?.bottom ?? 0);
}

type SplitPointResult = {
  endRow: number;
  partialRow: PartialRowInfo | null;
};

const MIN_PARTIAL_ROW_HEIGHT = 20;

/**
 * Get the line segments for a single embedded table row.
 *
 * If any cell in the row contains nested tables, recursively expand using
 * the tallest cell's segments. This enables the layout engine to split at
 * sub-row boundaries even for deeply nested tables (table-in-table-in-table).
 * Otherwise, return the row as a single segment with its measured height.
 */
export function getEmbeddedRowLines(row: TableRowMeasure): Array<{ lineHeight: number }> {
  const hasNestedTable = row.cells.some((cell) => cell.blocks?.some((b) => b.kind === 'table'));

  if (!hasNestedTable) {
    return [{ lineHeight: row.height || 0 }];
  }

  let tallestLines: Array<{ lineHeight: number }> = [];
  for (const cell of row.cells) {
    const cellLines = getCellLines(cell);
    if (cellLines.length > tallestLines.length) {
      tallestLines = cellLines;
    }
  }

  return tallestLines.length > 0 ? tallestLines : [{ lineHeight: row.height || 0 }];
}

export function getCellLines(cell: TableRowMeasure['cells'][number]): Array<{ lineHeight: number }> {
  if (cell.blocks && cell.blocks.length > 0) {
    const allLines: Array<{ lineHeight: number }> = [];
    for (const block of cell.blocks) {
      if (block.kind === 'paragraph') {
        if ('lines' in block) {
          const paraBlock = block as ParagraphMeasure;
          if (paraBlock.lines) {
            allLines.push(...paraBlock.lines);
          }
        }
      } else if (block.kind === 'table') {
        const tableBlock = block as TableMeasure;
        for (const row of tableBlock.rows) {
          allLines.push(...getEmbeddedRowLines(row));
        }
      } else {
        const blockHeight = 'height' in block ? (block as { height: number }).height : 0;
        if (blockHeight > 0) {
          allLines.push({ lineHeight: blockHeight });
        }
      }
    }
    return allLines;
  }

  if (cell.paragraph?.lines) {
    return cell.paragraph.lines;
  }

  return [];
}

type CellPadding = { top: number; bottom: number; left: number; right: number };

function getCellPadding(cellIdx: number, blockRow?: TableRow): CellPadding {
  const padding = blockRow?.cells?.[cellIdx]?.attrs?.padding ?? {};
  return {
    top: padding.top ?? 0,
    bottom: padding.bottom ?? 0,
    left: padding.left ?? 4,
    right: padding.right ?? 4,
  };
}

function getCellTotalLines(cell: TableRowMeasure['cells'][number]): number {
  return getCellLines(cell).length;
}

const ROW_HEIGHT_EPSILON = 0.1;

function getRowContentHeight(blockRow: TableRow | undefined, rowMeasure: TableRowMeasure): number {
  let contentHeight = 0;
  for (let cellIdx = 0; cellIdx < rowMeasure.cells.length; cellIdx++) {
    const cell = rowMeasure.cells[cellIdx];
    const cellPadding = getCellPadding(cellIdx, blockRow);
    const paddingTotal = cellPadding.top + cellPadding.bottom;
    const cellBlock = blockRow?.cells?.[cellIdx];
    const sliceHeight = computeFullCellContentHeight(cell, cellBlock, cellPadding);
    contentHeight = Math.max(contentHeight, sliceHeight + paddingTotal);
  }
  return contentHeight;
}

function hasExplicitRowHeightSlack(blockRow: TableRow | undefined, rowMeasure: TableRowMeasure): boolean {
  const rowHeightSpec = blockRow?.attrs?.rowHeight;
  if (!rowHeightSpec || rowHeightSpec.value == null || !Number.isFinite(rowHeightSpec.value)) {
    return false;
  }

  const contentHeight = getRowContentHeight(blockRow, rowMeasure);
  return rowMeasure.height > contentHeight + ROW_HEIGHT_EPSILON;
}

function computePartialRow(
  rowIndex: number,
  blockRow: TableRow | undefined,
  measure: TableMeasure,
  availableHeight: number,
  fromLineByCell?: number[],
  fullPageHeight?: number,
): PartialRowInfo {
  const row = measure.rows[rowIndex];
  if (!row) {
    throw new Error(`Invalid rowIndex ${rowIndex}: measure.rows has ${measure.rows.length} rows`);
  }
  const cellCount = row.cells.length;

  const startLines = fromLineByCell || new Array(cellCount).fill(0);

  const toLineByCell: number[] = [];
  const heightByCell: number[] = [];

  const cellPaddings = row.cells.map((_, idx: number) => getCellPadding(idx, blockRow));

  for (let cellIdx = 0; cellIdx < cellCount; cellIdx++) {
    const cell = row.cells[cellIdx];
    const startLine = startLines[cellIdx] || 0;

    const cellPadding = cellPaddings[cellIdx];
    const availableForLines = Math.max(0, availableHeight - (cellPadding.top + cellPadding.bottom));

    const cellBlock = blockRow?.cells?.[cellIdx];
    const blocks = describeCellRenderBlocks(cell, cellBlock, cellPadding);
    const cursor = createCellSliceCursor(blocks, startLine);

    const lines = getCellLines(cell);
    let cumulativeHeight = 0;
    let cutLine = startLine;

    for (let i = startLine; i < lines.length; i++) {
      const lineCost = cursor.advanceLine(i);
      if (cumulativeHeight + lineCost > availableForLines) {
        if (
          cumulativeHeight === 0 &&
          i === startLine &&
          availableForLines > 0 &&
          fullPageHeight != null &&
          cursor.minSegmentCost(i) > fullPageHeight
        ) {
          cumulativeHeight += Math.min(lineCost, availableForLines);
          cutLine = i + 1;
        }
        break;
      }
      cumulativeHeight += lineCost;
      cutLine = i + 1;
    }

    toLineByCell.push(cutLine);
    heightByCell.push(cumulativeHeight);
  }

  let actualPartialHeight = 0;
  let maxPaddingTotal = 0;
  for (let cellIdx = 0; cellIdx < cellCount; cellIdx++) {
    const cellPadding = cellPaddings[cellIdx];
    const paddingTotal = cellPadding.top + cellPadding.bottom;
    maxPaddingTotal = Math.max(maxPaddingTotal, paddingTotal);
    actualPartialHeight = Math.max(actualPartialHeight, heightByCell[cellIdx] + paddingTotal);
  }

  const madeProgress = toLineByCell.some((cutLine, idx: number) => cutLine > (startLines[idx] || 0));

  const isFirstPart = startLines.every((l) => l === 0);

  const allCellsExhausted = toLineByCell.every((cutLine, idx: number) => {
    const totalLines = getCellTotalLines(row.cells[idx]);
    return cutLine >= totalLines;
  });
  const isLastPart = allCellsExhausted || !madeProgress;

  if (actualPartialHeight === 0 && isFirstPart) {
    actualPartialHeight = maxPaddingTotal;
  }

  return {
    rowIndex,
    fromLineByCell: startLines,
    toLineByCell,
    isFirstPart,
    isLastPart,
    partialHeight: actualPartialHeight,
  };
}

function findSplitPoint(
  block: TableBlock,
  measure: TableMeasure,
  startRow: number,
  availableHeight: number,
  fullPageHeight?: number,
  _pendingPartialRow?: PartialRowInfo | null,
  includeMergedTails?: (partial: PartialRowInfo, startRow: number, budget: number, fullPageHeight?: number) => boolean,
  availableForRow?: (rowIndex: number) => number,
): SplitPointResult {
  let lastFitRow = startRow;
  const borderCollapse = block.attrs?.borderCollapse ?? (block.attrs?.cellSpacing != null ? 'separate' : 'collapse');

  for (let i = startRow; i < block.rows.length; i++) {
    const row = block.rows[i];
    const rowMeasure = measure.rows[i];
    const rowHeight = rowMeasure?.height || 0;

    if (rowMeasure?.cells.some((cell) => cell.verticalText)) {
      let spanEnd = i + 1;
      for (let spanRow = i; spanRow < spanEnd && spanRow < measure.rows.length; spanRow++) {
        for (const cell of measure.rows[spanRow].cells) spanEnd = Math.max(spanEnd, spanRow + (cell.rowSpan ?? 1));
      }
      spanEnd = Math.min(spanEnd, block.rows.length);
      const withSpan = computeFragmentFitHeight(measure, startRow, spanEnd, 0, borderCollapse);
      if (withSpan <= (availableForRow?.(i) ?? availableHeight)) {
        lastFitRow = spanEnd;
        i = spanEnd - 1;
        continue;
      }
      const spanHeight = computeFragmentFitHeight(measure, i, spanEnd, 0, borderCollapse);
      if (lastFitRow === startRow && fullPageHeight && spanHeight > fullPageHeight)
        return { endRow: spanEnd, partialRow: null };
      return { endRow: lastFitRow, partialRow: null };
    }
    let cantSplit = row.attrs?.tableRowProperties?.cantSplit === true;
    if (rowMeasure && hasExplicitRowHeightSlack(row, rowMeasure) && (!fullPageHeight || rowHeight <= fullPageHeight)) {
      cantSplit = true;
    }

    const fragmentHeightWithRow = computeFragmentFitHeight(measure, startRow, i + 1, 0, borderCollapse);
    const rowAvailableHeight = availableForRow?.(i) ?? availableHeight;
    if (fragmentHeightWithRow <= rowAvailableHeight) {
      lastFitRow = i + 1;
    } else {
      let remainingHeight =
        rowAvailableHeight - computeFragmentHeight(measure, startRow, lastFitRow, 0, borderCollapse);
      if (lastFitRow === startRow) {
        const cellSpacingPx = measure.cellSpacingPx ?? 0;
        const topBorderPx =
          borderCollapse === 'separate' && measure.tableBorderWidths ? measure.tableBorderWidths.top : 0;
        remainingHeight = rowAvailableHeight - cellSpacingPx - topBorderPx;
      }

      if (fullPageHeight && rowHeight > fullPageHeight) {
        const partialRow = computePartialRow(i, block.rows[i], measure, remainingHeight, undefined, fullPageHeight);
        includeMergedTails?.(partialRow, startRow, remainingHeight, fullPageHeight);
        return { endRow: i + 1, partialRow };
      }

      if (cantSplit) {
        if (lastFitRow === startRow) {
          return { endRow: startRow, partialRow: null };
        }
        return { endRow: lastFitRow, partialRow: null };
      }

      if (remainingHeight >= MIN_PARTIAL_ROW_HEIGHT) {
        const partialRow = computePartialRow(i, block.rows[i], measure, remainingHeight, undefined, fullPageHeight);

        const mergedProgress = includeMergedTails?.(partialRow, startRow, remainingHeight, fullPageHeight) ?? false;
        const hasContent =
          mergedProgress ||
          partialRow.toLineByCell.some(
            (cutLine: number, idx: number) => cutLine > (partialRow.fromLineByCell[idx] || 0),
          );

        if (hasContent) {
          return { endRow: i + 1, partialRow };
        }
      }

      return { endRow: lastFitRow, partialRow: null };
    }
  }

  return { endRow: block.rows.length, partialRow: null };
}

function createFragmentMetadataGenerator(measure: TableMeasure, block: TableBlock) {
  const blockedBoundaries = new Uint8Array(measure.rows.length);
  let spanEnd = 0;
  for (let rowIndex = 0; rowIndex < measure.rows.length; rowIndex += 1) {
    for (const cell of measure.rows[rowIndex]?.cells ?? []) {
      const rowSpan = cell.rowSpan ?? 1;
      if (rowSpan > 1) spanEnd = Math.max(spanEnd, rowIndex + rowSpan - 1);
    }
    if (rowIndex < spanEnd) blockedBoundaries[rowIndex] = 1;
  }

  return (
    fromRow: number,
    toRow: number,
    repeatHeaderCount: number,
    effectiveWidths?: number[],
    partialRow?: PartialRowInfo | null,
  ): TableFragmentMetadata => ({
    columnBoundaries: generateColumnBoundaries(measure, effectiveWidths),
    rowBoundaries: generateRowBoundaries(
      measure,
      block,
      fromRow,
      toRow,
      repeatHeaderCount,
      measure.cellSpacingPx ?? 0,
      blockedBoundaries,
      partialRow,
    ),
    coordinateSystem: 'fragment',
  });
}

/**
 * Generate fragment metadata for a table fragment.
 *
 * Includes column boundaries and row boundaries for interactive resizing.
 *
 * @param measure - Table measurements
 * @param block - Table block (used for rowSpan and content height inspection)
 * @param fromRow - Starting body row index (inclusive)
 * @param toRow - Ending body row index (exclusive)
 * @param repeatHeaderCount - Number of repeated header rows on this fragment
 * @param effectiveWidths - Optional rescaled column widths
 * @returns Table fragment metadata
 */
export function generateFragmentMetadata(
  measure: TableMeasure,
  block: TableBlock,
  fromRow: number,
  toRow: number,
  repeatHeaderCount: number,
  effectiveWidths?: number[],
  partialRow?: PartialRowInfo | null,
): TableFragmentMetadata {
  return createFragmentMetadataGenerator(measure, block)(
    fromRow,
    toRow,
    repeatHeaderCount,
    effectiveWidths,
    partialRow,
  );
}

function layoutMonolithicTable(context: TableLayoutContext): void {
  let state = context.ensurePage();
  if (state.cursorY + context.measure.totalHeight > state.contentBottom && state.page.fragments.length > 0) {
    state = context.advanceColumn(state);
  }
  state = context.ensurePage();
  const height = Math.min(context.measure.totalHeight, state.contentBottom - state.cursorY);

  if (height > 0) {
    breakParagraphAdjacency(state);
  }

  const baseX = context.columnX(state);
  const baseWidth = Math.max(0, context.measure.totalWidth || context.columnWidth);
  const { x, width } = resolveTableFrame(baseX, context.columnWidth, baseWidth, context.block.attrs);
  const columnWidths = rescaleColumnWidths(context.measure.columnWidths, context.measure.totalWidth, width);

  const metadata = generateFragmentMetadata(
    context.measure,
    context.block,
    0,
    context.block.rows.length,
    0,
    columnWidths,
  );

  const fragment: TableFragment = {
    kind: 'table',
    blockId: context.block.id,
    columnIndex: state.columnIndex,
    fromRow: 0,
    toRow: context.block.rows.length,
    x,
    y: state.cursorY,
    width,
    height,
    metadata,
    columnWidths,
    sourceAnchor: context.block.sourceAnchor,
  };
  applyTableFragmentPmRange(fragment, context.block, context.measure);
  state.page.fragments.push(fragment);
  context.onFragmentPlaced?.(state, fragment);
  state.cursorY += height;
  state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
}

type MergedCellSource = { rowIndex: number; cellIndex: number; spanEnd: number };

const MERGED_CELL_FIT_EPSILON = 1e-7;

function indexMergedCells(measure: TableMeasure): MergedCellSource[] {
  const cells: MergedCellSource[] = [];
  measure.rows.forEach((row, rowIndex) =>
    row.cells.forEach((cell, cellIndex) => {
      const rowSpan = cell.rowSpan ?? 1;
      if (rowSpan > 1 && !cell.verticalText)
        cells.push({ rowIndex, cellIndex, spanEnd: Math.min(measure.rows.length, rowIndex + rowSpan) });
    }),
  );
  return cells;
}

function sliceMergedCellContent(
  fragment: TableFragment,
  block: TableBlock,
  measure: TableMeasure,
  progress: Record<string, number>,
  mergedCells: MergedCellSource[],
  rowHeightOverrides: Record<number, number>,
  fullPageHeight?: number,
): void {
  if (Object.keys(rowHeightOverrides).length > 0) fragment.rowHeightOverrides = { ...rowHeightOverrides };
  const slices: NonNullable<TableFragment['mergedCellContent']> = [];
  const headerCount = fragment.repeatHeaderCount ?? 0;
  for (const { rowIndex, cellIndex, spanEnd } of mergedCells) {
    if (rowIndex < headerCount || rowIndex >= fragment.toRow || spanEnd <= fragment.fromRow) continue;
    const row = measure.rows[rowIndex];
    const key = `${rowIndex}:${cellIndex}`;
    if (spanEnd <= fragment.toRow && progress[key] === undefined && !fragment.partialRow) continue;
    let height = 0;
    for (let r = Math.max(rowIndex, fragment.fromRow); r < Math.min(spanEnd, fragment.toRow); r++) {
      height += fragment.partialRow?.rowIndex === r ? fragment.partialRow.partialHeight : measure.rows[r].height;
    }
    const fromLine =
      progress[key] ??
      (fragment.partialRow?.rowIndex === rowIndex ? fragment.partialRow.fromLineByCell[cellIndex] : 0) ??
      0;
    let toLine: number;
    if (fragment.partialRow?.rowIndex === rowIndex) {
      toLine = fragment.partialRow.toLineByCell[cellIndex];
    } else {
      const starts = row.cells.map((_, index) => (index === cellIndex ? fromLine : 0));
      const padding = getCellPadding(cellIndex, block.rows[rowIndex]);
      const fullContentPageHeight =
        fullPageHeight == null ? undefined : Math.max(0, fullPageHeight - padding.top - padding.bottom);
      toLine = computePartialRow(
        rowIndex,
        block.rows[rowIndex],
        measure,
        height + MERGED_CELL_FIT_EPSILON,
        starts,
        fullContentPageHeight,
      ).toLineByCell[cellIndex];
    }
    slices.push({ rowIndex, cellIndex, fromLine, toLine });
    progress[key] = toLine;
  }
  if (slices.length > 0) fragment.mergedCellContent = slices;
}

/**
 * Layout a table block with row-boundary and mid-row splitting.
 *
 * Implements MS Word-compatible table splitting:
 * - Breaks tables at row boundaries when exceeding page height
 * - Splits rows mid-content when cantSplit is false (default)
 * - Respects cantSplit attribute (prevents row from splitting)
 * - Repeats header rows on continuation fragments
 * - Handles floating tables (tblpPr) with monolithic layout
 * - Tracks partial row continuations across pages
 *
 * Algorithm:
 * 1. Detect floating tables → delegate to monolithic layout
 * 2. Count header rows
 * 3. Loop through rows, finding split points
 * 4. When a partial row split occurs, track it for continuation
 * 5. Create fragments with proper fromRow/toRow/repeatHeaderCount/partialRow
 * 6. Advance cursor by actual fragment height (not total table height)
 *
 * @param context - Table layout context

 */
export function* layoutTableBlockSteps({
  block,
  measure,
  columnWidth,
  pagePositionedTableFitHeight,
  ensurePage,
  advanceColumn,
  columnX,
  resumeCursor,
  onFragmentStart,
  footnoteRowBottom,
  onFragmentPlaced,
}: TableLayoutContext): Generator<TableLayoutStep, void, void> {
  let treatAsInline = false;
  if (block.anchor?.isAnchored) {
    const state = ensurePage();
    const pageHeight = pagePositionedTableFitHeight ?? state.contentBottom + (state.page.margins?.bottom ?? 0);
    treatAsInline = isAnchoredTableFullWidth(block, measure, columnWidth, pageHeight);
    if (!treatAsInline) {
      return;
    }
  }

  const tableProps = block.attrs?.tableProperties as Record<string, unknown> | undefined;
  const floatingProps = tableProps?.floatingTableProperties as Record<string, unknown> | undefined;
  if (floatingProps && Object.keys(floatingProps).length > 0 && !treatAsInline) {
    layoutMonolithicTable({ block, measure, columnWidth, ensurePage, advanceColumn, columnX });
    return;
  }

  const mergedCells = indexMergedCells(measure);
  const rowHeightOverrides = { ...resumeCursor?.rowHeightOverrides };
  measure = {
    ...measure,
    rows: measure.rows.map((row, index) => ({ ...row, height: rowHeightOverrides[index] ?? row.height })),
  };
  const generateMetadata = createFragmentMetadataGenerator(measure, block);

  const headerCount = computeEffectiveHeaderCount(block, measure, countHeaderRows(block));
  const headerPrefixHeights = [0];
  for (let i = 0; i < headerCount; i += 1) {
    headerPrefixHeights.push(headerPrefixHeights[i] + (measure.rows[i]?.height ?? 0));
  }

  let state = ensurePage();

  breakParagraphAdjacency(state);

  const availableHeight = (footnoteRowBottom?.(0, 0, state) ?? state.contentBottom) - state.cursorY;

  const hasPriorFragments = state.page.fragments.length > 0;
  const hasMeasuredRows = measure.rows.length > 0 && block.rows.length > 0;
  const borderCollapse = block.attrs?.borderCollapse ?? (block.attrs?.cellSpacing != null ? 'separate' : 'collapse');

  if (!resumeCursor && hasMeasuredRows && hasPriorFragments) {
    const firstRowCantSplit = block.rows[0]?.attrs?.tableRowProperties?.cantSplit === true;
    const firstRowHeight = measure.rows[0]?.height ?? measure.totalHeight ?? 0;
    const firstRowSlack = hasExplicitRowHeightSlack(block.rows[0], measure.rows[0]);
    const firstRowFitsPage = firstRowHeight <= state.contentBottom + state.pageFootnoteReserve - state.topMargin;
    const treatFirstRowAsCantSplit = firstRowCantSplit || (firstRowSlack && firstRowFitsPage);
    const headerHeight = computeFragmentFitHeight(measure, 0, headerCount, 0, borderCollapse);
    const fullPageHeight =
      (footnoteRowBottom ? state.contentBottom + state.pageFootnoteReserve : state.contentBottom) -
      (state.topMargin ?? 0);

    if (headerCount > 0 && headerHeight <= fullPageHeight && headerHeight > availableHeight) {
      while (
        headerHeight <= state.contentBottom - (state.topMargin ?? 0) &&
        headerHeight > state.contentBottom - state.cursorY
      ) {
        state = advanceColumn(state);
      }
    } else if (treatFirstRowAsCantSplit) {
      if (firstRowHeight > availableHeight) {
        state = advanceColumn(state);
      }
    } else {
      const partial = computePartialRow(0, block.rows[0], measure, availableHeight);
      const madeProgress = partial.toLineByCell.some(
        (toLine: number, idx: number) => toLine > (partial.fromLineByCell[idx] || 0),
      );
      const hasRenderableHeight = partial.partialHeight > 0;

      if (!madeProgress || !hasRenderableHeight) {
        state = advanceColumn(state);
      }
    }
  } else if (!resumeCursor && hasPriorFragments) {
    let minRequiredHeight = 0;
    if (measure.rows.length > 0) {
      minRequiredHeight = sumRowHeights(measure.rows, 0, 1);
    } else if (measure.totalHeight > 0) {
      minRequiredHeight = measure.totalHeight;
    }

    if (minRequiredHeight > availableHeight) {
      state = advanceColumn(state);
    }
  }

  const mergedCellProgress = { ...resumeCursor?.mergedCellProgress };
  let currentRow = resumeCursor?.currentRow ?? 0;
  let isTableContinuation = resumeCursor?.isTableContinuation ?? false;
  let pendingPartialRow: PartialRowInfo | null = clonePartialRow(resumeCursor?.pendingPartialRow ?? null);

  if (block.rows.length === 0 && measure.totalHeight > 0) {
    const height = Math.min(measure.totalHeight, state.contentBottom - state.cursorY);

    const baseX = columnX(state);
    const baseWidth = Math.max(0, measure.totalWidth || columnWidth);
    const { x, width } = resolveTableFrame(baseX, columnWidth, baseWidth, block.attrs);
    const columnWidths = rescaleColumnWidths(measure.columnWidths, measure.totalWidth, width);

    const metadata = generateMetadata(0, 0, 0, columnWidths);

    const fragment: TableFragment = {
      kind: 'table',
      blockId: block.id,
      columnIndex: state.columnIndex,
      fromRow: 0,
      toRow: 0,
      x,
      y: state.cursorY,
      width,
      height,
      metadata,
      columnWidths,
      sourceAnchor: block.sourceAnchor,
    };
    sliceMergedCellContent(fragment, block, measure, mergedCellProgress, mergedCells, rowHeightOverrides);
    applyTableFragmentPmRange(fragment, block, measure);
    onFragmentStart?.(state, {
      currentRow,
      isTableContinuation,
      pendingPartialRow: null,
      samePagePartialContinuation: false,
      retryWithoutHeaders: false,
    });
    state.page.fragments.push(fragment);
    onFragmentPlaced?.(state, fragment);
    state.cursorY += height;
    state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
    yield { index: 1, total: 1 };
    return;
  }

  const getRepeatedHeaderHeight = (repeatCount: number): number => {
    const clampedCount = Math.max(0, Math.min(repeatCount, headerCount));
    return headerPrefixHeights[clampedCount] ?? 0;
  };

  let samePagePartialContinuation = resumeCursor?.samePagePartialContinuation ?? false;

  let retryWithoutHeaders = resumeCursor?.retryWithoutHeaders ?? false;

  const includeMergedTails = (
    partial: PartialRowInfo,
    startRow: number,
    budget: number,
    fullPageHeight?: number,
  ): boolean => {
    let madeProgress = false;
    for (const { rowIndex, cellIndex, spanEnd } of mergedCells) {
      if (rowIndex >= partial.rowIndex || spanEnd !== partial.rowIndex + 1) continue;
      const fromLine = mergedCellProgress[`${rowIndex}:${cellIndex}`] ?? 0;
      const cell = measure.rows[rowIndex].cells[cellIndex];
      const totalLines = getCellTotalLines(cell);
      if (fromLine >= totalLines) continue;
      const precedingHeight = sumRowHeights(measure.rows, Math.max(rowIndex, startRow), partial.rowIndex);
      const starts = measure.rows[rowIndex].cells.map((_, index) => (index === cellIndex ? fromLine : 0));
      const padding = getCellPadding(cellIndex, block.rows[rowIndex]);
      const fullContentPageHeight =
        fullPageHeight == null ? undefined : Math.max(0, fullPageHeight - padding.top - padding.bottom);
      const fitted = computePartialRow(
        rowIndex,
        block.rows[rowIndex],
        measure,
        precedingHeight + budget + MERGED_CELL_FIT_EPSILON,
        starts,
        fullContentPageHeight,
      );
      const toLine = fitted.toLineByCell[cellIndex];
      if (toLine > fromLine) {
        madeProgress = true;
        const blocks = describeCellRenderBlocks(cell, block.rows[rowIndex].cells[cellIndex], padding);
        const paintedHeight = computeCellSliceContentHeight(blocks, fromLine, toLine) + padding.top + padding.bottom;
        partial.partialHeight = Math.max(
          partial.partialHeight,
          Math.min(paintedHeight, precedingHeight + budget) - precedingHeight,
        );
      }
      if (toLine < totalLines) partial.isLastPart = false;
    }
    return madeProgress;
  };

  while (currentRow < block.rows.length || pendingPartialRow !== null) {
    for (const { rowIndex, cellIndex, spanEnd } of mergedCells) {
      const fromLine = mergedCellProgress[`${rowIndex}:${cellIndex}`];
      if (fromLine === undefined || rowIndex >= currentRow || spanEnd <= currentRow) continue;
      const padding = getCellPadding(cellIndex, block.rows[rowIndex]);
      const cell = measure.rows[rowIndex].cells[cellIndex];
      if (fromLine >= getCellTotalLines(cell)) continue;
      const blocks = describeCellRenderBlocks(cell, block.rows[rowIndex].cells[cellIndex], padding);
      const remaining =
        computeCellSliceContentHeight(blocks, fromLine, getCellTotalLines(cell)) + padding.top + padding.bottom;
      const available = sumRowHeights(measure.rows, currentRow, spanEnd);
      if (remaining > available) {
        const lastRow = spanEnd - 1;
        measure.rows[lastRow].height += remaining - available;
        rowHeightOverrides[lastRow] = measure.rows[lastRow].height;
      }
    }
    state = ensurePage();
    const availableHeight =
      (footnoteRowBottom ? state.contentBottom + state.pageFootnoteReserve : state.contentBottom) - state.cursorY;
    const fragmentCursor = cloneTableLayoutCursor({
      currentRow,
      isTableContinuation,
      pendingPartialRow,
      samePagePartialContinuation,
      retryWithoutHeaders,
      mergedCellProgress,
      rowHeightOverrides,
    });

    let repeatHeaderCount = 0;

    if (retryWithoutHeaders) {
      repeatHeaderCount = 0;
      retryWithoutHeaders = false;
    } else if (currentRow === 0 && !pendingPartialRow) {
      repeatHeaderCount = 0;
    } else if (samePagePartialContinuation) {
      repeatHeaderCount = 0;
    } else {
      const candidateRepeatHeaderCount =
        pendingPartialRow && pendingPartialRow.rowIndex < headerCount
          ? computeSelfContainedHeaderPrefix(measure, pendingPartialRow.rowIndex)
          : headerCount;
      const candidateHeaderHeight = getRepeatedHeaderHeight(candidateRepeatHeaderCount);

      if (candidateRepeatHeaderCount > 0 && candidateHeaderHeight < availableHeight) {
        repeatHeaderCount = candidateRepeatHeaderCount;
      }
    }

    samePagePartialContinuation = false;

    if (repeatHeaderCount > 0 && !pendingPartialRow) {
      const bodyRow = block.rows[currentRow];
      const bodyRowHeight = measure.rows[currentRow]?.height || 0;
      const bodyCantSplit = bodyRow?.attrs?.tableRowProperties?.cantSplit === true;
      const spaceWithHeaders = availableHeight - getRepeatedHeaderHeight(repeatHeaderCount);
      if (bodyCantSplit && bodyRowHeight > spaceWithHeaders && bodyRowHeight <= availableHeight) {
        repeatHeaderCount = 0;
      }
    }

    const repeatedHeaderHeight = getRepeatedHeaderHeight(repeatHeaderCount);

    const availableForBody = availableHeight - repeatedHeaderHeight;

    const fullPageHeight =
      (footnoteRowBottom ? state.contentBottom + state.pageFootnoteReserve : state.contentBottom) -
      (state.topMargin ?? 0);

    const fullPageHeightForBody = fullPageHeight - repeatedHeaderHeight;

    if (pendingPartialRow !== null) {
      const rowIndex = pendingPartialRow.rowIndex;
      const fromLineByCell = pendingPartialRow.toLineByCell;
      const continuationAvailableForBody = footnoteRowBottom
        ? Math.min(
            availableForBody,
            Math.max(0, footnoteRowBottom(rowIndex, rowIndex, state) - state.cursorY - repeatedHeaderHeight),
          )
        : availableForBody;

      const continuationPartialRow = computePartialRow(
        rowIndex,
        block.rows[rowIndex],
        measure,
        continuationAvailableForBody,
        fromLineByCell,
        fullPageHeightForBody,
      );

      const mergedProgress = includeMergedTails(
        continuationPartialRow,
        rowIndex,
        continuationAvailableForBody,
        fullPageHeightForBody,
      );
      const madeProgress =
        mergedProgress ||
        continuationPartialRow.toLineByCell.some((toLine: number, idx: number) => toLine > (fromLineByCell[idx] || 0));

      const hasRemainingLinesAfterContinuation =
        !continuationPartialRow.isLastPart ||
        continuationPartialRow.toLineByCell.some((toLine: number, idx: number) => {
          const totalLines = getCellTotalLines(measure.rows[rowIndex].cells[idx]);
          return toLine < totalLines;
        });

      const hadRemainingLinesBefore =
        !pendingPartialRow.isLastPart ||
        fromLineByCell.some((fromLine: number, idx: number) => {
          const totalLines = getCellTotalLines(measure.rows[rowIndex].cells[idx]);
          return fromLine < totalLines;
        });

      const fragmentHeight = computeFragmentHeight(
        measure,
        rowIndex,
        rowIndex + 1,
        repeatHeaderCount,
        borderCollapse,
        continuationPartialRow,
      );

      if (fragmentHeight > 0 && madeProgress) {
        const baseX = columnX(state);
        const baseWidth = Math.max(0, measure.totalWidth || columnWidth);
        const { x, width } = resolveTableFrame(baseX, columnWidth, baseWidth, block.attrs);
        const scaledWidths = rescaleColumnWidths(measure.columnWidths, measure.totalWidth, width);

        const fragment: TableFragment = {
          kind: 'table',
          blockId: block.id,
          columnIndex: state.columnIndex,
          fromRow: rowIndex,
          toRow: rowIndex + 1,
          x,
          y: state.cursorY,
          width,
          height: fragmentHeight,
          continuesFromPrev: true,
          continuesOnNext: hasRemainingLinesAfterContinuation || rowIndex + 1 < block.rows.length,
          repeatHeaderCount,
          partialRow: continuationPartialRow,
          metadata: generateMetadata(rowIndex, rowIndex + 1, repeatHeaderCount, scaledWidths, continuationPartialRow),
          columnWidths: scaledWidths,
          sourceAnchor: block.sourceAnchor,
        };

        sliceMergedCellContent(
          fragment,
          block,
          measure,
          mergedCellProgress,
          mergedCells,
          rowHeightOverrides,
          fullPageHeightForBody,
        );
        applyTableFragmentPmRange(fragment, block, measure);
        onFragmentStart?.(state, fragmentCursor);
        state.page.fragments.push(fragment);
        onFragmentPlaced?.(state, fragment);
        state.cursorY += fragmentHeight;
        state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
        yield { index: Math.min(block.rows.length, rowIndex + 1), total: block.rows.length };
      }

      const rowComplete = !hasRemainingLinesAfterContinuation;

      if (rowComplete) {
        currentRow = rowIndex + 1;
        pendingPartialRow = null;
        samePagePartialContinuation = true;
      } else if (!madeProgress && hadRemainingLinesBefore) {
        if (repeatHeaderCount > 0) {
          retryWithoutHeaders = true;
        } else {
          state = advanceColumn(state);
        }
      } else {
        pendingPartialRow = continuationPartialRow;
        samePagePartialContinuation = true;
      }

      isTableContinuation = true;
      continue;
    }

    const bodyStartRow = currentRow;
    const { endRow, partialRow } = findSplitPoint(
      block,
      measure,
      bodyStartRow,
      availableForBody,
      fullPageHeightForBody,
      undefined,
      includeMergedTails,
      footnoteRowBottom
        ? (rowIndex) =>
            Math.max(0, footnoteRowBottom(rowIndex, bodyStartRow, state) - state.cursorY - repeatedHeaderHeight)
        : undefined,
    );

    if (endRow === bodyStartRow && partialRow === null && state.page.fragments.length > 0) {
      state = advanceColumn(state);
      continue;
    }

    if (endRow === bodyStartRow && partialRow === null) {
      const forcedPartialRow = computePartialRow(
        bodyStartRow,
        block.rows[bodyStartRow],
        measure,
        availableForBody,
        undefined,
        fullPageHeightForBody,
      );

      const mergedProgress = includeMergedTails(
        forcedPartialRow,
        bodyStartRow,
        availableForBody,
        fullPageHeightForBody,
      );
      const forcedMadeProgress = mergedProgress || forcedPartialRow.toLineByCell.some((cutLine: number) => cutLine > 0);
      if (!forcedMadeProgress) {
        if (repeatHeaderCount > 0) {
          retryWithoutHeaders = true;
        } else {
          state = advanceColumn(state);
        }
        continue;
      }

      const forcedEndRow = bodyStartRow + 1;
      const fragmentHeight = computeFragmentHeight(
        measure,
        bodyStartRow,
        forcedEndRow,
        repeatHeaderCount,
        borderCollapse,
        forcedPartialRow,
      );

      const baseX = columnX(state);
      const baseWidth = Math.max(0, measure.totalWidth || columnWidth);
      const { x, width } = resolveTableFrame(baseX, columnWidth, baseWidth, block.attrs);
      const scaledWidths = rescaleColumnWidths(measure.columnWidths, measure.totalWidth, width);

      const fragment: TableFragment = {
        kind: 'table',
        blockId: block.id,
        columnIndex: state.columnIndex,
        fromRow: bodyStartRow,
        toRow: forcedEndRow,
        x,
        y: state.cursorY,
        width,
        height: fragmentHeight,
        continuesFromPrev: isTableContinuation,
        continuesOnNext: !forcedPartialRow.isLastPart || forcedEndRow < block.rows.length,
        repeatHeaderCount,
        partialRow: forcedPartialRow,
        metadata: generateMetadata(bodyStartRow, forcedEndRow, repeatHeaderCount, scaledWidths, forcedPartialRow),
        columnWidths: scaledWidths,
        sourceAnchor: block.sourceAnchor,
      };

      sliceMergedCellContent(
        fragment,
        block,
        measure,
        mergedCellProgress,
        mergedCells,
        rowHeightOverrides,
        fullPageHeightForBody,
      );
      applyTableFragmentPmRange(fragment, block, measure);
      onFragmentStart?.(state, fragmentCursor);
      state.page.fragments.push(fragment);
      onFragmentPlaced?.(state, fragment);
      state.cursorY += fragmentHeight;
      state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
      yield { index: Math.min(block.rows.length, forcedEndRow), total: block.rows.length };
      pendingPartialRow = forcedPartialRow;
      samePagePartialContinuation = true;
      isTableContinuation = true;
      continue;
    }

    const fragmentHeight = computeFragmentHeight(
      measure,
      bodyStartRow,
      endRow,
      repeatHeaderCount,
      borderCollapse,
      partialRow,
    );

    const baseX = columnX(state);
    const baseWidth = Math.max(0, measure.totalWidth || columnWidth);
    const { x, width } = resolveTableFrame(baseX, columnWidth, baseWidth, block.attrs);
    const scaledWidths = rescaleColumnWidths(measure.columnWidths, measure.totalWidth, width);

    const fragment: TableFragment = {
      kind: 'table',
      blockId: block.id,
      columnIndex: state.columnIndex,
      fromRow: bodyStartRow,
      toRow: endRow,
      x,
      y: state.cursorY,
      width,
      height: fragmentHeight,
      continuesFromPrev: isTableContinuation,
      continuesOnNext: endRow < block.rows.length || (partialRow ? !partialRow.isLastPart : false),
      repeatHeaderCount,
      partialRow: partialRow || undefined,
      metadata: generateMetadata(bodyStartRow, endRow, repeatHeaderCount, scaledWidths, partialRow),
      columnWidths: scaledWidths,
      sourceAnchor: block.sourceAnchor,
    };

    sliceMergedCellContent(
      fragment,
      block,
      measure,
      mergedCellProgress,
      mergedCells,
      rowHeightOverrides,
      fullPageHeightForBody,
    );
    applyTableFragmentPmRange(fragment, block, measure);
    onFragmentStart?.(state, fragmentCursor);
    state.page.fragments.push(fragment);
    onFragmentPlaced?.(state, fragment);
    state.cursorY += fragmentHeight;
    state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
    yield { index: Math.min(block.rows.length, endRow), total: block.rows.length };

    if (partialRow && !partialRow.isLastPart) {
      pendingPartialRow = partialRow;
      currentRow = partialRow.rowIndex;
    } else {
      currentRow = endRow;
      pendingPartialRow = null;
    }

    isTableContinuation = true;

    if (pendingPartialRow) {
      samePagePartialContinuation = true;
    }
  }
}

export function layoutTableBlock(context: TableLayoutContext): void {
  const steps = layoutTableBlockSteps(context);
  let step = steps.next();
  while (!step.done) step = steps.next();
}

/**
 * Create a table fragment for an anchored/floating table at its computed position.
 * Called by the layout engine after the float manager computes the table's position.
 */
export function createAnchoredTableFragment(
  block: TableBlock,
  measure: TableMeasure,
  x: number,
  y: number,
): TableFragment {
  const metadata = generateFragmentMetadata(measure, block, 0, block.rows.length, 0);

  const fragment: TableFragment = {
    kind: 'table',
    blockId: block.id,
    isAnchored: true,
    fromRow: 0,
    toRow: block.rows.length,
    x,
    y,
    width: measure.totalWidth ?? 0,
    height: measure.totalHeight ?? 0,
    metadata,
    sourceAnchor: block.sourceAnchor,
  };
  applyTableFragmentPmRange(fragment, block, measure);
  return fragment;
}
