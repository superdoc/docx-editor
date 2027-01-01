import { resolveTableRowTrackedChanges } from '@superdoc/contracts';
import { completeRenderWork, type RenderWork } from '../render-work.js';
import type {
  CellBorders,
  BorderSpec,
  DrawingBlock,
  DrawingMeasure,
  Line,
  ParagraphBlock,
  PartialRowInfo,
  SdtMetadata,
  TableBlock,
  TableBorders,
  TableMeasure,
  TableFragment,
} from '@superdoc/contracts';
import type { ResolvePhysicalFamily } from '@superdoc/font-system';
import { renderTableCellWork } from './renderTableCell.js';
import {
  resolveTableCellBorders,
  borderValueToSpec,
  resolveTableBorderValue,
  resolveBorderConflict,
  hasExplicitCellBorders,
  isPresentBorder,
  isExplicitNoneBorder,
  swapCellBordersLR,
  createThinDoubleBorderOverlay,
  createCellBorderOverlay,
} from './border-utils.js';
import { getTableCellGridBounds, type TableCellGridPosition } from './grid-geometry.js';
import {
  resolveTrackedChangesConfig,
  applyRowTrackedChangeToCell,
  applyCellTrackedChangeToCell,
} from '../runs/tracked-changes.js';
import type { TrackedChangesRenderConfig } from '../runs/types.js';
import type { FragmentRenderContext } from '../renderer.js';
import type { SdtAncestorOptions } from '../sdt/container.js';
import { TABLE_ROW_ROLE_ATTRIBUTE, type TableRowRole } from './row-role.js';

type TableRowMeasure = TableMeasure['rows'][number];
type TableRow = TableBlock['rows'][number];

type CellBorderResolutionArgs = {
  cellBorders?: CellBorders;
  hasBordersAttribute: boolean;
  tableBorders?: TableBorders;
  cellPosition: TableCellGridPosition;
  cellSpacingPx: number;
  continuesFromPrev: boolean;
  continuesOnNext: boolean;
  aboveCellBorders?: CellBorders;
  leftCellBorders?: CellBorders;
  rightCellBorders?: CellBorders;
  doubleRingOwnsBottom?: boolean;
  aboveDoubleRingOwnsBottom?: boolean;
  nextRowLeavesRightGap?: boolean;
  deferTopToAboveCell?: boolean;
  nextRowSuppressesSharedTop?: boolean;
};

const hasAnyResolvedBorder = (borders: CellBorders): boolean =>
  Boolean(borders.top || borders.right || borders.bottom || borders.left);

const borderSpecsMatch = (left?: BorderSpec, right?: BorderSpec): boolean =>
  left?.style === right?.style && left?.width === right?.width && left?.color === right?.color;

const uniformDoubleRing = (borders?: CellBorders): BorderSpec | undefined => {
  const first = borders?.top;
  if (!first || first.style !== 'double') return undefined;
  return [borders?.right, borders?.bottom, borders?.left].every((border) => borderSpecsMatch(first, border))
    ? first
    : undefined;
};

const resolveRenderedCellBorders = ({
  cellBorders,
  hasBordersAttribute,
  tableBorders,
  cellPosition,
  cellSpacingPx,
  continuesFromPrev,
  continuesOnNext,
  aboveCellBorders,
  leftCellBorders,
  rightCellBorders,
  doubleRingOwnsBottom,
  aboveDoubleRingOwnsBottom,
  nextRowLeavesRightGap,
  deferTopToAboveCell,
  nextRowSuppressesSharedTop,
}: CellBorderResolutionArgs): CellBorders | undefined => {
  const hasDiagonalBorders = cellBorders?.tl2br !== undefined || cellBorders?.tr2bl !== undefined;
  const hasExplicitBorders = hasExplicitCellBorders(cellBorders);

  const cellBounds = getTableCellGridBounds(cellPosition);
  const touchesTopBoundary = cellBounds.touchesTopEdge || continuesFromPrev;
  const touchesBottomBoundary = cellBounds.touchesBottomEdge || continuesOnNext || nextRowLeavesRightGap === true;

  const hasInteriorNeighborBorder =
    (!touchesTopBoundary && !deferTopToAboveCell && isPresentBorder(aboveCellBorders?.bottom)) ||
    (!cellBounds.touchesLeftEdge && isPresentBorder(leftCellBorders?.right));

  if (cellSpacingPx === 0 && (hasExplicitBorders || hasInteriorNeighborBorder)) {
    const cb = (cellBorders ?? {}) as CellBorders;
    const cellDoubleRing = uniformDoubleRing(cb);
    const aboveDoubleRing = uniformDoubleRing(aboveCellBorders);
    const leftDoubleRing = uniformDoubleRing(leftCellBorders);
    return {
      top: touchesTopBoundary
        ? resolveTableBorderValue(cb.top, tableBorders?.top)
        : deferTopToAboveCell
          ? undefined
          : aboveDoubleRing &&
              aboveDoubleRingOwnsBottom &&
              resolveBorderConflict(aboveCellBorders?.bottom, cb.top) === aboveCellBorders?.bottom
            ? undefined
            : (resolveBorderConflict(cb.top, aboveCellBorders?.bottom) ??
              (isExplicitNoneBorder(cb.top) && isExplicitNoneBorder(aboveCellBorders?.bottom)
                ? undefined
                : borderValueToSpec(tableBorders?.insideH))),
      left: cellBounds.touchesLeftEdge
        ? resolveTableBorderValue(cb.left, tableBorders?.left)
        : leftDoubleRing && resolveBorderConflict(leftCellBorders?.right, cb.left) === leftCellBorders?.right
          ? undefined
          : isPresentBorder(cb.left)
            ? (resolveBorderConflict(cb.left, leftCellBorders?.right) ?? borderValueToSpec(tableBorders?.insideV))
            : isPresentBorder(leftCellBorders?.right)
              ? undefined
              : isExplicitNoneBorder(cb.left) && isExplicitNoneBorder(leftCellBorders?.right)
                ? undefined
                : borderValueToSpec(tableBorders?.insideV),
      right: cellBounds.touchesRightEdge
        ? resolveTableBorderValue(cb.right, tableBorders?.right)
        : cellDoubleRing
          ? resolveBorderConflict(cb.right, rightCellBorders?.left) === cb.right
            ? cb.right
            : undefined
          : isPresentBorder(cb.right) && !isPresentBorder(rightCellBorders?.left)
            ? cb.right
            : undefined,
      bottom: touchesBottomBoundary
        ? resolveTableBorderValue(cb.bottom, tableBorders?.bottom)
        : cellDoubleRing
          ? doubleRingOwnsBottom
            ? cb.bottom
            : undefined
          : undefined,
    };
  }

  if (hasBordersAttribute && !hasExplicitBorders && !hasDiagonalBorders) {
    return undefined;
  }

  if (!tableBorders) {
    return hasExplicitBorders
      ? {
          top: cellBorders.top,
          right: cellBorders.right,
          bottom: cellBorders.bottom,
          left: cellBorders.left,
        }
      : undefined;
  }

  if (hasExplicitBorders) {
    return {
      top: resolveTableBorderValue(cellBorders.top, touchesTopBoundary ? tableBorders.top : tableBorders.insideH),
      right: resolveTableBorderValue(cellBorders.right, cellBounds.touchesRightEdge ? tableBorders.right : undefined),
      bottom: resolveTableBorderValue(cellBorders.bottom, touchesBottomBoundary ? tableBorders.bottom : undefined),
      left: resolveTableBorderValue(
        cellBorders.left,
        cellBounds.touchesLeftEdge ? tableBorders.left : tableBorders.insideV,
      ),
    };
  }

  if (cellSpacingPx > 0) {
    const interiorBorders: CellBorders = {
      top: touchesTopBoundary ? undefined : borderValueToSpec(tableBorders.insideH),
      right: cellBounds.touchesRightEdge ? undefined : borderValueToSpec(tableBorders.insideV),
      bottom: touchesBottomBoundary ? undefined : borderValueToSpec(tableBorders.insideH),
      left: cellBounds.touchesLeftEdge ? undefined : borderValueToSpec(tableBorders.insideV),
    };

    return hasAnyResolvedBorder(interiorBorders) ? interiorBorders : undefined;
  }

  const baseBorders = resolveTableCellBorders(tableBorders, cellPosition);

  const insideHSpec = borderValueToSpec(tableBorders.insideH);
  const interiorBottom = nextRowSuppressesSharedTop && isPresentBorder(insideHSpec) ? insideHSpec : baseBorders.bottom;

  return {
    top: touchesTopBoundary ? borderValueToSpec(tableBorders.top) : baseBorders.top,
    right: baseBorders.right,
    bottom: touchesBottomBoundary ? borderValueToSpec(tableBorders.bottom) : interiorBottom,
    left: baseBorders.left,
  };
};

type TableRowRenderDependencies = {
  doc: Document;
  container: HTMLElement;
  rowIndex: number;
  rowRole?: TableRowRole;
  y: number;
  rowMeasure: TableRowMeasure;
  row?: TableRow;
  prevRow?: TableRow;
  prevRowMeasure?: TableRowMeasure;
  nextRow?: TableRow;
  nextRowMeasure?: TableRowMeasure;
  rowOccupiedRightCol?: number;
  nextRowOccupiedRightCol?: number;
  totalRows: number;
  tableBorders?: TableBorders;
  columnWidths: number[];
  allRowHeights: number[];
  fragmentEndRow?: number;
  mergedCellContent?: TableFragment['mergedCellContent'];
  tableIndent?: number;
  isRtl?: boolean;
  onlyCellIndices?: ReadonlySet<number>;
  onCellRendered?: (cellIndex: number, elements: Element[]) => void;
  context: FragmentRenderContext;
  renderLine: (
    block: ParagraphBlock,
    line: Line,
    context: FragmentRenderContext,
    lineIndex: number,
    isLastLine: boolean,
  ) => HTMLElement | RenderWork<HTMLElement>;
  captureLineSnapshot?: (
    lineEl: HTMLElement,
    context: FragmentRenderContext,
    options?: { inTableParagraph?: boolean; wrapperEl?: HTMLElement },
  ) => void;
  renderDrawingContent?: (block: DrawingBlock, interactionHost: HTMLElement, measure: DrawingMeasure) => HTMLElement;
  applySdtDataset: (el: HTMLElement | null, metadata?: SdtMetadata | null) => void;
  ancestorContainerKey?: string | null;
  ancestorContainerSdt?: SdtMetadata | null;
  ancestorContainerKeys?: SdtAncestorOptions['ancestorContainerKeys'];
  ancestorContainerSdts?: SdtAncestorOptions['ancestorContainerSdts'];
  onSdtContainerChrome?: () => void;
  continuesFromPrev?: boolean;
  continuesOnNext?: boolean;
  partialRow?: PartialRowInfo;

  cellSpacingPx?: number;
  chrome?: 'default' | 'none';
  resolvePhysical?: ResolvePhysicalFamily;
};

export function* renderTableRowWork(deps: TableRowRenderDependencies): RenderWork<void> {
  const {
    doc,
    container,
    rowIndex,
    rowRole = 'body',
    y,
    rowMeasure,
    row,
    prevRow,
    prevRowMeasure,
    nextRow,
    nextRowMeasure,
    rowOccupiedRightCol,
    nextRowOccupiedRightCol,
    totalRows,
    tableBorders,
    columnWidths,
    allRowHeights,
    fragmentEndRow = allRowHeights.length,
    mergedCellContent,
    tableIndent,
    isRtl,
    context,
    renderLine,
    captureLineSnapshot,
    renderDrawingContent,
    applySdtDataset,
    ancestorContainerKey,
    ancestorContainerSdt,
    ancestorContainerKeys,
    ancestorContainerSdts,
    onSdtContainerChrome,
    continuesFromPrev,
    continuesOnNext,
    partialRow,
    cellSpacingPx = 0,
    chrome,
    resolvePhysical,
    onlyCellIndices,
    onCellRendered,
  } = deps;

  const totalCols = columnWidths.length;

  const rowTrackedChange = row?.attrs?.trackedChange;
  let rowTrackedChangeConfig: TrackedChangesRenderConfig | undefined;
  if (rowTrackedChange) {
    rowTrackedChangeConfig = resolveTableRowTrackedChanges(row!);
  }

  const rowRightEdgeCol =
    rowOccupiedRightCol != null && rowOccupiedRightCol > 0
      ? Math.min(totalCols, rowOccupiedRightCol)
      : rowMeasure.cells.length
        ? Math.min(totalCols, Math.max(...rowMeasure.cells.map((c) => (c.gridColumnStart ?? 0) + (c.colSpan ?? 1))))
        : totalCols;

  const rowBorderOverride = row?.attrs?.borders;
  const effectiveTableBorders: TableBorders | undefined = rowBorderOverride
    ? { ...tableBorders, ...rowBorderOverride }
    : tableBorders;

  // SD-3028: A present border beats nil (§17.4.66), so draw it when the next row's tblPrEx hides insideH.
  const nextRowBorderOverride = nextRow?.attrs?.borders;
  const nextRowEffectiveInsideH = nextRowBorderOverride
    ? ({ ...tableBorders, ...nextRowBorderOverride } as TableBorders).insideH
    : undefined;
  const nextRowSuppressesSharedTop =
    nextRowBorderOverride !== undefined && !isPresentBorder(borderValueToSpec(nextRowEffectiveInsideH));

  const calculateXPosition = (gridColumnStart: number): number => {
    let x = cellSpacingPx;
    for (let i = 0; i < gridColumnStart && i < columnWidths.length; i++) {
      x += columnWidths[i] + cellSpacingPx;
    }
    return x;
  };

  let tableContentWidth = 0;
  if (isRtl) {
    tableContentWidth = cellSpacingPx;
    for (let i = 0; i < columnWidths.length; i++) {
      tableContentWidth += columnWidths[i] + cellSpacingPx;
    }
  }

  const calculateRowspanHeight = (
    startRowIndex: number,
    rowSpan: number,
    fragmentEnd = allRowHeights.length,
  ): number => {
    let totalHeight = 0;
    const endRow = Math.min(startRowIndex + rowSpan, allRowHeights.length, fragmentEnd);
    for (let row = startRowIndex; row < endRow; row++) {
      totalHeight += allRowHeights[row];
    }
    return totalHeight;
  };

  const calculateColspanWidth = (gridColumnStart: number, colSpan: number): number => {
    let width = 0;
    for (let i = gridColumnStart; i < gridColumnStart + colSpan && i < columnWidths.length; i++) {
      width += columnWidths[i];
    }
    return width;
  };

  const findCellBordersAtColumn = (
    cells: TableRow['cells'] | undefined,
    measureCells: TableRowMeasure['cells'] | undefined,
    gridCol: number,
  ): CellBorders | undefined => {
    if (!cells || !measureCells) return undefined;
    for (let i = 0; i < measureCells.length; i++) {
      const start = measureCells[i].gridColumnStart ?? i;
      const span = measureCells[i].colSpan ?? 1;
      if (gridCol >= start && gridCol < start + span) return cells[i]?.attrs?.borders;
    }
    return undefined;
  };

  const findCellSpanAtColumn = (
    measureCells: TableRowMeasure['cells'] | undefined,
    gridCol: number,
  ): { start: number; end: number } | undefined => {
    if (!measureCells) return undefined;
    for (let i = 0; i < measureCells.length; i++) {
      const start = measureCells[i].gridColumnStart ?? i;
      const span = measureCells[i].colSpan ?? 1;
      if (gridCol >= start && gridCol < start + span) return { start, end: start + span };
    }
    return undefined;
  };

  const doubleRingWinsAcrossSpan = (
    ringBorders: CellBorders | undefined,
    start: number,
    end: number,
    lowerCells: TableRow['cells'] | undefined,
    lowerMeasureCells: TableRowMeasure['cells'] | undefined,
  ): boolean => {
    if (!uniformDoubleRing(ringBorders)) return false;
    if (!lowerCells || !lowerMeasureCells) return true;
    for (let i = 0; i < lowerMeasureCells.length; i++) {
      const lowerStart = lowerMeasureCells[i].gridColumnStart ?? i;
      const lowerEnd = lowerStart + (lowerMeasureCells[i].colSpan ?? 1);
      if (lowerStart >= end || lowerEnd <= start) continue;
      if (resolveBorderConflict(ringBorders?.bottom, lowerCells[i]?.attrs?.borders?.top) !== ringBorders?.bottom) {
        return false;
      }
    }
    return true;
  };

  const nextRowMaxCol =
    nextRowOccupiedRightCol != null && nextRowOccupiedRightCol > 0
      ? nextRowOccupiedRightCol
      : nextRowMeasure?.cells?.length
        ? Math.max(...nextRowMeasure.cells.map((c) => (c.gridColumnStart ?? 0) + (c.colSpan ?? 1)))
        : Infinity;

  for (let cellIndex = 0; cellIndex < rowMeasure.cells.length; cellIndex += 1) {
    yield;
    const cellMeasure = rowMeasure.cells[cellIndex];
    const cell = row?.cells?.[cellIndex];
    const gridColumnStart = cellMeasure.gridColumnStart ?? cellIndex;
    const rowSpan = cellMeasure.rowSpan ?? 1;
    const colSpan = cellMeasure.colSpan ?? 1;

    let x = calculateXPosition(gridColumnStart);

    const cellBordersAttr = cell?.attrs?.borders;
    const hasBordersAttribute = cellBordersAttr !== undefined;

    const cellPosition: TableCellGridPosition = {
      rowIndex,
      rowSpan,
      gridColumnStart,
      colSpan,
      totalRows,
      totalCols: rowRightEdgeCol,
    };

    const aboveCellBorders = findCellBordersAtColumn(prevRow?.cells, prevRowMeasure?.cells, gridColumnStart);
    const leftCellBorders =
      gridColumnStart > 0 ? findCellBordersAtColumn(row?.cells, rowMeasure.cells, gridColumnStart - 1) : undefined;
    const rightCellBorders = findCellBordersAtColumn(row?.cells, rowMeasure.cells, gridColumnStart + colSpan);
    const doubleRingOwnsBottom = doubleRingWinsAcrossSpan(
      cellBordersAttr,
      gridColumnStart,
      gridColumnStart + colSpan,
      nextRow?.cells,
      nextRowMeasure?.cells,
    );
    const nextRowLeavesRightGap = gridColumnStart + colSpan > nextRowMaxCol;
    const aboveCellSpan = findCellSpanAtColumn(prevRowMeasure?.cells, gridColumnStart);
    const deferTopToAboveCell = aboveCellSpan !== undefined && aboveCellSpan.end > rowRightEdgeCol;
    const aboveDoubleRingOwnsBottom = aboveCellSpan
      ? doubleRingWinsAcrossSpan(aboveCellBorders, aboveCellSpan.start, aboveCellSpan.end, row?.cells, rowMeasure.cells)
      : false;

    const resolvedBorders = resolveRenderedCellBorders({
      cellBorders: cellBordersAttr,
      hasBordersAttribute,
      tableBorders: effectiveTableBorders,
      cellPosition,
      cellSpacingPx,
      continuesFromPrev: continuesFromPrev === true,
      continuesOnNext: continuesOnNext === true,
      aboveCellBorders,
      leftCellBorders,
      rightCellBorders,
      doubleRingOwnsBottom,
      aboveDoubleRingOwnsBottom,
      nextRowLeavesRightGap,
      deferTopToAboveCell,
      nextRowSuppressesSharedTop,
    });
    const withDiagonals =
      cellBordersAttr?.tl2br || cellBordersAttr?.tr2bl
        ? { ...resolvedBorders, tl2br: cellBordersAttr.tl2br, tr2bl: cellBordersAttr.tr2bl }
        : resolvedBorders;
    const finalBorders = isRtl && withDiagonals ? swapCellBordersLR(withDiagonals) : withDiagonals;

    const mergedSlice = mergedCellContent?.find(
      (slice) => slice.rowIndex === rowIndex && slice.cellIndex === cellIndex,
    );
    let cellHeight: number;
    if (partialRow) {
      cellHeight = partialRow.partialHeight;
    } else if (rowSpan > 1) {
      const spanHeight = calculateRowspanHeight(rowIndex, rowSpan);
      const fragmentHeight = calculateRowspanHeight(rowIndex, rowSpan, fragmentEndRow);
      cellHeight = mergedSlice ? fragmentHeight : Math.min(spanHeight, Math.max(fragmentHeight, cellMeasure.height));
    } else {
      cellHeight = rowMeasure.height;
    }

    const fromLine = mergedSlice?.fromLine ?? partialRow?.fromLineByCell?.[cellIndex];
    const toLine = mergedSlice?.toLine ?? partialRow?.toLineByCell?.[cellIndex];

    const computedCellWidth = calculateColspanWidth(gridColumnStart, colSpan);

    if (isRtl && computedCellWidth > 0) {
      x = tableContentWidth - x - computedCellWidth;
    }

    if (onlyCellIndices && !onlyCellIndices.has(cellIndex)) continue;

    const { cellElement, reviewMarkers } = yield* renderTableCellWork({
      doc,
      x,
      y,
      rowHeight: cellHeight,
      cellMeasure,
      cell,
      borders: finalBorders,
      useDefaultBorder: false,
      renderLine,
      captureLineSnapshot,
      renderDrawingContent,
      context,
      applySdtDataset,
      ancestorContainerKey,
      ancestorContainerSdt,
      ancestorContainerKeys,
      ancestorContainerSdts,
      onSdtContainerChrome,
      fromLine,
      toLine,
      tableIndent,
      isRtl,
      cellWidth: computedCellWidth > 0 ? computedCellWidth : undefined,
      chrome,
      resolvePhysical,
    });
    cellElement.setAttribute(TABLE_ROW_ROLE_ATTRIBUTE, rowRole);
    if (
      !finalBorders ||
      ![
        finalBorders.top,
        finalBorders.right,
        finalBorders.bottom,
        finalBorders.left,
        finalBorders.tl2br,
        finalBorders.tr2bl,
      ].some(isPresentBorder)
    ) {
      cellElement.dataset.sdBorderlessCell = '';
    }

    if (rowTrackedChange && rowTrackedChangeConfig) {
      applyRowTrackedChangeToCell(cellElement, rowTrackedChange, rowTrackedChangeConfig);
      if (row?.id && cellElement.dataset.trackChangeId === rowTrackedChange.id) {
        cellElement.dataset.trackChangeSourceBlock = row.id;
      }
    }

    const cellTrackedChange = cell?.attrs?.trackedChange;
    if (cellTrackedChange) {
      const representativeCellParagraph =
        cell?.paragraph ?? (cell?.blocks?.find((block) => block.kind === 'paragraph') as ParagraphBlock | undefined);
      const cellTrackedChangeConfig: TrackedChangesRenderConfig = representativeCellParagraph
        ? resolveTrackedChangesConfig(representativeCellParagraph)
        : { mode: 'review', enabled: true };
      applyCellTrackedChangeToCell(cellElement, cellTrackedChange, cellTrackedChangeConfig);
      if (
        cell?.id &&
        !cellElement.dataset.trackChangeSourceBlock &&
        cellElement.dataset.trackChangeId === cellTrackedChange.id
      ) {
        cellElement.dataset.trackChangeSourceBlock = cell.id;
      }
    }

    container.appendChild(cellElement);
    const appended: Element[] = [cellElement];
    for (const marker of reviewMarkers ?? []) {
      container.appendChild(marker);
      appended.push(marker);
    }
    const specialBorderOverlay = createCellBorderOverlay(doc, finalBorders, {
      left: cellElement.style.left,
      top: cellElement.style.top,
      width: computedCellWidth > 0 ? computedCellWidth : cellMeasure.width,
      height: cellHeight,
    });
    if (specialBorderOverlay) {
      container.appendChild(specialBorderOverlay);
      appended.push(specialBorderOverlay);
    }
    const thinDoubleBorderOverlay = createThinDoubleBorderOverlay(doc, cellElement, {
      left: cellElement.style.left,
      top: cellElement.style.top,
      width: cellElement.style.width,
      height: cellElement.style.height,
    });
    if (thinDoubleBorderOverlay) {
      container.appendChild(thinDoubleBorderOverlay);
      appended.push(thinDoubleBorderOverlay);
    }
    onCellRendered?.(cellIndex, appended);
  }
}

export const renderTableRow = (deps: TableRowRenderDependencies): void => completeRenderWork(renderTableRowWork(deps));
