import type { TableBlock, TableRowProperties, TableWidthAttr } from '@superdoc/contracts';
import { OOXML_PCT_DIVISOR, resolveTableWidthAttr } from '@superdoc/contracts';
import type {
  AutoFitCellInput,
  AutoFitLayoutMode,
  AutoFitRowInput,
  AutoFitSkippedColumnInput,
} from './autofit-columns.js';

const TWIPS_PER_PX = 15;
const PLACEHOLDER_COLUMN_MAX_WIDTH = 1;
const PLACEHOLDER_REPAIR_TOLERANCE = 0.5;

type OoxmlMeasurement = {
  value?: number;
  type?: string;
};

type NormalizationTableCellProperties = {
  cellWidth?: OoxmlMeasurement;
};

export type AutoFitNormalizationConstraints = {
  maxWidth: number;
};

export type AutoFitTableWidthSemantics = 'omitted' | 'explicit-auto' | 'explicit-width';

export type WorkingTableGridInput = {
  layoutMode: AutoFitLayoutMode;
  tableWidthSemantics?: AutoFitTableWidthSemantics;
  maxTableWidth: number;
  preserveAuthoredGrid?: boolean;
  preserveAutoGrid?: boolean;
  stableAutoGrid?: boolean;
  preserveExplicitAutoGrid?: boolean;
  autoGridWidthBudget?: number;
  preferredTableWidth?: number;
  preferredColumnWidths: number[];
  gridColumnCount: number;
  rows: WorkingTableRowInput[];
};

export type WorkingTableSkippedColumnInput = AutoFitSkippedColumnInput & {
  columnIndex: number;
};

export type WorkingTableCellInput = AutoFitCellInput & {
  cellId?: string;
  startColumn: number;
};

export type WorkingTableRowInput = Omit<AutoFitRowInput, 'cells'> & {
  skippedColumns: WorkingTableSkippedColumnInput[];
  cells: WorkingTableCellInput[];
  logicalColumnCount: number;
};

export function buildAutoFitWorkingGridInput(
  block: TableBlock,
  constraints: AutoFitNormalizationConstraints,
): WorkingTableGridInput {
  const maxTableWidth = sanitizePositiveNumber(constraints.maxWidth);
  const layoutMode = resolveLayoutMode(block.attrs?.tableLayout);
  const tableWidth = block.attrs?.tableWidth as TableWidthAttr | undefined;
  const tableWidthSemantics = resolveTableWidthSemantics(tableWidth);
  const preferredTableWidth = resolvePreferredTableWidth(tableWidth, maxTableWidth);
  const rawPreferredColumnWidths = normalizePreferredColumnWidths(block.columnWidths);
  const logicalColumnLimit = resolveTrailingPlaceholderColumnLimit(rawPreferredColumnWidths);
  let activeRowSpans: number[] = [];
  const rows = block.rows.map((row) => {
    const normalized = normalizeRow(row, preferredTableWidth ?? maxTableWidth, activeRowSpans, logicalColumnLimit);
    activeRowSpans = normalized.nextActiveRowSpans;
    return normalized.row;
  });
  const occupiedGridColumnCount = determineGridColumnCount(0, rows);
  const authoredColumnWidths = trimTrailingUnoccupiedPlaceholderColumns(
    rawPreferredColumnWidths,
    occupiedGridColumnCount,
  );
  const repairedColumnWidths = derivePlaceholderGridCellWidths({
    block,
    rows,
    authoredColumnWidths,
    layoutMode,
    tableWidthSemantics,
  });
  const preferredColumnWidths = repairedColumnWidths ?? authoredColumnWidths;
  const gridColumnCount = determineGridColumnCount(preferredColumnWidths.length, rows);
  const preserveAuthoredGrid = shouldPreserveAuthoredGrid({
    layoutMode,
    preferredColumnWidths,
    preferredTableWidth,
    gridColumnCount,
  });
  const stableAutoGrid = shouldUseStableAutoGrid({
    layoutMode,
    tableWidth,
    preferredColumnWidths,
    preferredTableWidth,
    gridColumnCount,
    maxTableWidth,
    rows,
  });
  const preserveStableAutoGrid =
    stableAutoGrid &&
    (repairedColumnWidths != null || rowsMatchAuthoredGrid(rows, preferredColumnWidths, gridColumnCount));
  const preserveAutoGrid =
    preserveStableAutoGrid ||
    shouldPreserveAutoGrid({
      layoutMode,
      tableWidthSemantics,
      preferredColumnWidths,
      preferredTableWidth,
      gridColumnCount,
      maxTableWidth,
      rows,
    });
  const preserveExplicitAutoGrid = shouldPreserveExplicitAutoGrid({
    layoutMode,
    preferredColumnWidths,
    preferredTableWidth,
    gridColumnCount,
    rows,
  });
  const autoGridWidthBudget = resolveAutoGridWidthBudget({
    layoutMode,
    tableWidthSemantics,
    preferredColumnWidths,
    preferredTableWidth,
    gridColumnCount,
    maxTableWidth,
    rows,
  });

  return {
    layoutMode,
    tableWidthSemantics,
    maxTableWidth,
    ...(preserveAuthoredGrid ? { preserveAuthoredGrid } : {}),
    ...(preserveAutoGrid ? { preserveAutoGrid } : {}),
    ...(stableAutoGrid ? { stableAutoGrid } : {}),
    ...(preserveExplicitAutoGrid ? { preserveExplicitAutoGrid } : {}),
    ...(autoGridWidthBudget != null ? { autoGridWidthBudget } : {}),
    preferredTableWidth,
    preferredColumnWidths,
    gridColumnCount,
    rows,
  };
}

function derivePlaceholderGridCellWidths(args: {
  block: TableBlock;
  rows: WorkingTableRowInput[];
  authoredColumnWidths: number[];
  layoutMode: AutoFitLayoutMode;
  tableWidthSemantics: AutoFitTableWidthSemantics;
}): number[] | undefined {
  const { block, rows, authoredColumnWidths, layoutMode, tableWidthSemantics } = args;
  const columnCount = authoredColumnWidths.length;
  if (layoutMode !== 'autofit' || tableWidthSemantics !== 'explicit-auto' || columnCount === 0) return undefined;
  if (authoredColumnWidths.some((width) => width <= 0 || width > 8)) return undefined;
  if (authoredColumnWidths.some((width) => Math.abs(width - authoredColumnWidths[0]) > PLACEHOLDER_REPAIR_TOLERANCE)) {
    return undefined;
  }
  if (rows.length === 0 || rows.length !== block.rows.length) return undefined;

  let cellWidths: number[] | undefined;
  let activeRowSpans = Array<number>(columnCount).fill(0);
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    const sourceRow = block.rows[rowIndex];
    if (
      row.logicalColumnCount !== columnCount ||
      row.skippedColumns.length > 0 ||
      row.cells.length === 0 ||
      row.cells.length !== sourceRow.cells.length
    )
      return undefined;

    const occupiedColumns = activeRowSpans.map((remainingRows) => remainingRows > 0);
    const nextActiveRowSpans = advanceRowSpans(activeRowSpans);
    let cursor = 0;
    for (let cellIndex = 0; cellIndex < row.cells.length; cellIndex++) {
      const cell = row.cells[cellIndex];
      const sourceCell = sourceRow.cells[cellIndex];
      const width = (sourceCell.attrs?.tableCellProperties as NormalizationTableCellProperties | undefined)?.cellWidth;
      const span = cell.span ?? 1;
      const rowSpan = sourceCell.rowSpan ?? 1;
      while (occupiedColumns[cursor]) cursor++;
      if (
        cell.startColumn !== cursor ||
        !Number.isInteger(rowSpan) ||
        rowSpan < 1 ||
        rowIndex + rowSpan > rows.length ||
        !width ||
        (width.type ?? 'dxa').toLowerCase() !== 'dxa' ||
        !Number.isFinite(width.value) ||
        (width.value ?? 0) <= 0 ||
        cell.preferredWidth == null ||
        cell.preferredWidth <= 0
      )
        return undefined;
      if (cursor + span > columnCount) return undefined;
      for (let column = cursor; column < cursor + span; column++) {
        if (occupiedColumns[column]) return undefined;
        occupiedColumns[column] = true;
      }
      if (rowSpan > 1) markRowSpanOccupancy(nextActiveRowSpans, cursor, span, rowSpan - 1);
      cursor += span;
    }
    if (occupiedColumns.some((occupied) => !occupied)) return undefined;
    activeRowSpans = nextActiveRowSpans;

    if (row.cells.length === columnCount && row.cells.every((cell) => cell.span === 1)) {
      const rowWidths = row.cells.map((cell) => cell.preferredWidth!);
      if (cellWidths == null) cellWidths = rowWidths;
      else if (rowWidths.some((width, index) => Math.abs(width - cellWidths![index]) > PLACEHOLDER_REPAIR_TOLERANCE)) {
        return undefined;
      }
    }
  }
  if (cellWidths == null) return undefined;
  const cellOffsets = buildWidthOffsets(cellWidths);
  for (const row of rows) {
    for (const cell of row.cells) {
      const spanWidth = cellOffsets[cell.startColumn + (cell.span ?? 1)] - cellOffsets[cell.startColumn];
      if (Math.abs(cell.preferredWidth! - spanWidth) > PLACEHOLDER_REPAIR_TOLERANCE) return undefined;
    }
  }

  const cellTotal = sumWidths(cellWidths);
  if (cellTotal <= sumWidths(authoredColumnWidths) + PLACEHOLDER_REPAIR_TOLERANCE) return undefined;
  return cellWidths;
}

function resolveLayoutMode(tableLayout: unknown): AutoFitLayoutMode {
  return tableLayout === 'fixed' ? 'fixed' : 'autofit';
}

function resolveTableWidthSemantics(tableWidth: TableWidthAttr | undefined): AutoFitTableWidthSemantics {
  if (tableWidth == null) return 'omitted';
  return hasAutoTableWidthSemantics(tableWidth) ? 'explicit-auto' : 'explicit-width';
}

function shouldPreserveAuthoredGrid(args: {
  layoutMode: AutoFitLayoutMode;
  preferredColumnWidths: number[];
  preferredTableWidth: number | undefined;
  gridColumnCount: number;
}): boolean {
  const { layoutMode, preferredColumnWidths, preferredTableWidth, gridColumnCount } = args;
  if (layoutMode !== 'fixed') return false;
  if (preferredTableWidth == null || preferredTableWidth <= 0) return false;
  if (preferredColumnWidths.length === 0 || preferredColumnWidths.length !== gridColumnCount) return false;

  const totalPreferredColumnWidth = sumWidths(preferredColumnWidths);
  return (
    approximatelyEqual(totalPreferredColumnWidth, preferredTableWidth) ||
    isSlightlyUnderPreferredTableWidth(totalPreferredColumnWidth, preferredTableWidth)
  );
}

function shouldPreserveAutoGrid(args: {
  layoutMode: AutoFitLayoutMode;
  tableWidthSemantics: AutoFitTableWidthSemantics;
  preferredColumnWidths: number[];
  preferredTableWidth: number | undefined;
  gridColumnCount: number;
  maxTableWidth: number;
  rows: WorkingTableRowInput[];
}): boolean {
  const {
    layoutMode,
    tableWidthSemantics,
    preferredColumnWidths,
    preferredTableWidth,
    gridColumnCount,
    maxTableWidth,
    rows,
  } = args;
  if (layoutMode !== 'autofit') return false;
  if (preferredTableWidth != null) return false;
  if (preferredColumnWidths.length === 0 || preferredColumnWidths.length !== gridColumnCount) return false;
  if (sumWidths(preferredColumnWidths) > maxTableWidth + 0.5) {
    if (tableWidthSemantics !== 'omitted' || !hasCompleteAuthoredGridCoverage(rows, gridColumnCount)) return false;
  }
  if (!hasNonUniformGrid(preferredColumnWidths)) return false;
  return true;
}

function hasCompleteAuthoredGridCoverage(rows: WorkingTableRowInput[], gridColumnCount: number): boolean {
  return rows.some((row) => row.logicalColumnCount >= gridColumnCount);
}

function shouldUseStableAutoGrid(args: {
  layoutMode: AutoFitLayoutMode;
  tableWidth: TableWidthAttr | undefined;
  preferredColumnWidths: number[];
  preferredTableWidth: number | undefined;
  gridColumnCount: number;
  maxTableWidth: number;
  rows: WorkingTableRowInput[];
}): boolean {
  const { layoutMode, tableWidth, preferredColumnWidths, preferredTableWidth, gridColumnCount, maxTableWidth, rows } =
    args;
  if (layoutMode !== 'autofit' || !hasAutoTableWidthSemantics(tableWidth)) return false;
  if (preferredTableWidth != null) return false;
  if (preferredColumnWidths.length === 0 || preferredColumnWidths.length !== gridColumnCount) return false;
  if (hasNonUniformGrid(preferredColumnWidths)) return false;

  const gridWidth = sumWidths(preferredColumnWidths);
  if (gridWidth <= 0 || gridWidth > maxTableWidth + 0.5) return false;
  if (rows.length === 0) return false;

  return rows.every((row) => row.logicalColumnCount === gridColumnCount);
}

function rowsMatchAuthoredGrid(
  rows: WorkingTableRowInput[],
  preferredColumnWidths: number[],
  gridColumnCount: number,
): boolean {
  const gridOffsets = buildWidthOffsets(preferredColumnWidths);
  return rows.every((row) => rowMatchesAuthoredGrid(row, gridColumnCount, gridOffsets));
}

function buildWidthOffsets(widths: number[]): number[] {
  const offsets = new Array<number>(widths.length + 1);
  offsets[0] = 0;
  for (let index = 0; index < widths.length; index++) {
    offsets[index + 1] = offsets[index] + widths[index];
  }
  return offsets;
}

function rowMatchesAuthoredGrid(row: WorkingTableRowInput, gridColumnCount: number, gridOffsets: number[]): boolean {
  if (row.logicalColumnCount !== gridColumnCount || row.skippedColumns.length > 0 || row.cells.length === 0) {
    return false;
  }

  let cursor = 0;
  for (const cell of row.cells) {
    const span = Math.max(1, cell.span ?? 1);
    const endColumn = cell.startColumn + span;
    if (cell.startColumn !== cursor || endColumn > gridColumnCount || cell.preferredWidth == null) {
      return false;
    }

    const authoredWidth = gridOffsets[endColumn] - gridOffsets[cell.startColumn];
    if (!approximatelyEqual(cell.preferredWidth, authoredWidth)) {
      return false;
    }
    cursor = endColumn;
  }

  return cursor === gridColumnCount;
}

function shouldPreserveExplicitAutoGrid(args: {
  layoutMode: AutoFitLayoutMode;
  preferredColumnWidths: number[];
  preferredTableWidth: number | undefined;
  gridColumnCount: number;
  rows: WorkingTableRowInput[];
}): boolean {
  const { layoutMode, preferredColumnWidths, preferredTableWidth, gridColumnCount, rows } = args;
  if (layoutMode !== 'autofit') return false;
  if (preferredTableWidth == null || preferredTableWidth <= 0) return false;
  if (preferredColumnWidths.length === 0 || preferredColumnWidths.length !== gridColumnCount) return false;
  if (!hasNonUniformGrid(preferredColumnWidths) && !hasConcreteCellWidthRequest(rows)) return false;

  return approximatelyEqual(sumWidths(preferredColumnWidths), preferredTableWidth);
}

function resolveAutoGridWidthBudget(args: {
  layoutMode: AutoFitLayoutMode;
  tableWidthSemantics: AutoFitTableWidthSemantics;
  preferredColumnWidths: number[];
  preferredTableWidth: number | undefined;
  gridColumnCount: number;
  maxTableWidth: number;
  rows: WorkingTableRowInput[];
}): number | undefined {
  const {
    layoutMode,
    tableWidthSemantics,
    preferredColumnWidths,
    preferredTableWidth,
    gridColumnCount,
    maxTableWidth,
    rows,
  } = args;
  if (layoutMode !== 'autofit') return undefined;
  if (preferredTableWidth != null) return undefined;
  if (preferredColumnWidths.length === 0 || preferredColumnWidths.length !== gridColumnCount) return undefined;

  const gridWidth = sumWidths(preferredColumnWidths);
  if (gridWidth <= 0) return undefined;
  const gridExceedsAvailableWidth = gridWidth > maxTableWidth + 0.5;
  if (gridExceedsAvailableWidth) {
    return tableWidthSemantics === 'omitted' && hasCompleteAuthoredGridCoverage(rows, gridColumnCount)
      ? gridWidth
      : undefined;
  }
  if (tableWidthSemantics !== 'explicit-auto') return undefined;

  const rowPreferredWidth = deriveFullySpecifiedRowPreferredWidth(rows);
  if (rowPreferredWidth != null && rowPreferredWidth > 0 && rowPreferredWidth + 0.01 < gridWidth) {
    return rowPreferredWidth;
  }

  return gridWidth;
}

function hasAutoTableWidthSemantics(tableWidth: TableWidthAttr | undefined): boolean {
  if (tableWidth == null) return false;
  if (typeof tableWidth !== 'object') return false;
  const type = typeof tableWidth.type === 'string' ? tableWidth.type.toLowerCase() : undefined;
  return type === 'auto';
}

function hasNonUniformGrid(widths: number[]): boolean {
  if (widths.length <= 1) return true;
  const firstWidth = widths[0];
  return widths.some((width) => !approximatelyEqual(width, firstWidth));
}

function hasConcreteCellWidthRequest(rows: WorkingTableRowInput[]): boolean {
  return rows.some((row) => row.cells.some((cell) => cell.preferredWidth != null));
}

function deriveFullySpecifiedRowPreferredWidth(rows: WorkingTableRowInput[]): number | undefined {
  for (const row of rows) {
    const rowWidth = resolveFullySpecifiedRowPreferredWidth(row);
    if (rowWidth != null) return rowWidth;
  }

  return undefined;
}

function resolveFullySpecifiedRowPreferredWidth(row: WorkingTableRowInput): number | undefined {
  if (row.logicalColumnCount <= 0) {
    return undefined;
  }

  const segments = [
    ...(row.skippedColumns ?? []).map((column) => ({
      startColumn: column.columnIndex,
      span: 1,
      preferredWidth: sanitizeNonNegativeNumber(column.preferredWidth),
    })),
    ...(row.cells ?? []).map((cell) => ({
      startColumn: cell.startColumn,
      span: Math.max(1, cell.span ?? 1),
      preferredWidth: sanitizeNonNegativeNumber(cell.preferredWidth),
    })),
  ].sort((left, right) => left.startColumn - right.startColumn);

  if (segments.length === 0) {
    return undefined;
  }

  let cursor = 0;
  let totalWidth = 0;
  for (const segment of segments) {
    if (segment.startColumn !== cursor || segment.preferredWidth == null) {
      return undefined;
    }

    totalWidth += segment.preferredWidth;
    cursor += segment.span;
  }

  return cursor === row.logicalColumnCount ? totalWidth : undefined;
}

function trimTrailingUnoccupiedPlaceholderColumns(widths: number[], occupiedGridColumnCount: number): number[] {
  const occupiedCount = Math.max(0, Math.floor(occupiedGridColumnCount));
  if (occupiedCount <= 0 || widths.length <= occupiedCount) return widths;

  const trailingWidths = widths.slice(occupiedCount);
  if (!trailingWidths.every((width) => width <= PLACEHOLDER_COLUMN_MAX_WIDTH)) {
    return widths;
  }

  return widths.slice(0, occupiedCount);
}

function resolveTrailingPlaceholderColumnLimit(widths: number[]): number | undefined {
  let trailingPlaceholderCount = 0;
  for (let index = widths.length - 1; index >= 0; index--) {
    if (widths[index] > PLACEHOLDER_COLUMN_MAX_WIDTH) break;
    trailingPlaceholderCount += 1;
  }

  if (trailingPlaceholderCount === 0 || trailingPlaceholderCount === widths.length) {
    return undefined;
  }

  return widths.length - trailingPlaceholderCount;
}

function normalizePreferredColumnWidths(columnWidths: number[] | undefined): number[] {
  if (!Array.isArray(columnWidths)) return [];
  return columnWidths
    .map((width) => sanitizeNonNegativeNumber(width))
    .filter((width) => width !== undefined)
    .map((width) => width as number);
}

function normalizeRow(
  row: TableBlock['rows'][number],
  percentageBasis: number,
  activeRowSpans: number[],
  logicalColumnLimit: number | undefined,
): { row: WorkingTableRowInput; nextActiveRowSpans: number[] } {
  const rowProps = (row.attrs?.tableRowProperties ?? {}) as TableRowProperties;
  const skippedBeforeCount = sanitizeCount(rowProps.gridBefore);
  const skippedAfterCount = normalizeSkippedAfterCount(
    rowProps.gridAfter,
    rowProps.wAfter as OoxmlMeasurement | undefined,
    percentageBasis,
  );
  const cells = Array.isArray(row.cells) ? row.cells : [];
  let columnIndex = advancePastOccupiedColumns(activeRowSpans, 0);

  const skippedBeforePlacement = buildSkippedColumns(
    skippedBeforeCount,
    rowProps.wBefore as OoxmlMeasurement | undefined,
    percentageBasis,
    columnIndex,
    activeRowSpans,
  );
  columnIndex = skippedBeforePlacement.nextColumnIndex;

  const normalizedCells = cells.map((cell) => {
    columnIndex = advancePastOccupiedColumns(activeRowSpans, columnIndex);
    const normalizedCell = normalizeCell(cell, percentageBasis, columnIndex, logicalColumnLimit);
    columnIndex += normalizedCell.span ?? 1;
    return normalizedCell;
  });

  const skippedAfterPlacement = buildSkippedColumns(
    skippedAfterCount,
    rowProps.wAfter as OoxmlMeasurement | undefined,
    percentageBasis,
    columnIndex,
    activeRowSpans,
  );
  columnIndex = skippedAfterPlacement.nextColumnIndex;

  const logicalColumnCount = Math.max(columnIndex, resolveOccupiedLogicalColumnCount(activeRowSpans));
  const nextActiveRowSpans = advanceRowSpans(activeRowSpans);
  normalizedCells.forEach((cell, index) => {
    const rowSpan = sanitizeCount(cells[index]?.rowSpan) || 1;
    if (rowSpan > 1) {
      markRowSpanOccupancy(nextActiveRowSpans, cell.startColumn, cell.span ?? 1, rowSpan - 1);
    }
  });

  return {
    row: {
      skippedBefore: skippedBeforePlacement.columns,
      cells: normalizedCells,
      skippedAfter: skippedAfterPlacement.columns,
      skippedColumns: [...skippedBeforePlacement.columns, ...skippedAfterPlacement.columns],
      logicalColumnCount,
    },
    nextActiveRowSpans,
  };
}

function buildSkippedColumns(
  count: number,
  preferredWidthMeasurement: OoxmlMeasurement | undefined,
  percentageBasis: number,
  startColumnIndex: number,
  activeRowSpans: number[],
): { columns: WorkingTableSkippedColumnInput[]; nextColumnIndex: number } {
  if (count <= 0) {
    return { columns: [], nextColumnIndex: startColumnIndex };
  }

  const totalPreferredWidth = resolveMeasurementToPx(preferredWidthMeasurement, percentageBasis);
  const perColumnPreferredWidth =
    totalPreferredWidth != null && count > 0 ? Math.max(0, totalPreferredWidth / count) : undefined;
  const columns: WorkingTableSkippedColumnInput[] = [];
  let columnIndex = startColumnIndex;

  for (let index = 0; index < count; index++) {
    columnIndex = advancePastOccupiedColumns(activeRowSpans, columnIndex);
    columns.push({
      columnIndex,
      preferredWidth: perColumnPreferredWidth,
      minContentWidth: 0,
      maxContentWidth: 0,
    });
    columnIndex += 1;
  }

  return { columns, nextColumnIndex: columnIndex };
}

function normalizeSkippedAfterCount(
  countValue: unknown,
  preferredWidthMeasurement: OoxmlMeasurement | undefined,
  percentageBasis: number,
): number {
  const count = sanitizeCount(countValue);
  if (count <= 0) return 0;

  const totalPreferredWidth = resolveMeasurementToPx(preferredWidthMeasurement, percentageBasis);
  if (totalPreferredWidth != null && totalPreferredWidth <= PLACEHOLDER_COLUMN_MAX_WIDTH * count) {
    return 0;
  }

  return count;
}

function normalizeCell(
  cell: TableBlock['rows'][number]['cells'][number],
  percentageBasis: number,
  startColumn: number,
  logicalColumnLimit: number | undefined,
): WorkingTableCellInput {
  const cellProps = (cell.attrs?.tableCellProperties ?? {}) as NormalizationTableCellProperties;
  const rawSpan = sanitizeCount(cell.colSpan) || 1;
  const span =
    logicalColumnLimit != null && startColumn < logicalColumnLimit && startColumn + rawSpan > logicalColumnLimit
      ? Math.max(1, logicalColumnLimit - startColumn)
      : rawSpan;

  return {
    cellId: cell.id,
    startColumn,
    span,
    preferredWidth: resolveMeasurementToPx(cellProps.cellWidth, percentageBasis),
  };
}

function advancePastOccupiedColumns(activeRowSpans: number[], columnIndex: number): number {
  let nextColumnIndex = columnIndex;
  while ((activeRowSpans[nextColumnIndex] ?? 0) > 0) {
    nextColumnIndex += 1;
  }
  return nextColumnIndex;
}

function resolveOccupiedLogicalColumnCount(activeRowSpans: number[]): number {
  for (let index = activeRowSpans.length - 1; index >= 0; index--) {
    if ((activeRowSpans[index] ?? 0) > 0) {
      return index + 1;
    }
  }
  return 0;
}

function advanceRowSpans(activeRowSpans: number[]): number[] {
  return activeRowSpans.map((remainingRows) => Math.max(0, remainingRows - 1));
}

function markRowSpanOccupancy(
  activeRowSpans: number[],
  startColumn: number,
  span: number,
  remainingRows: number,
): void {
  const boundedSpan = Math.max(1, sanitizeCount(span));
  for (let offset = 0; offset < boundedSpan; offset++) {
    const columnIndex = startColumn + offset;
    activeRowSpans[columnIndex] = Math.max(activeRowSpans[columnIndex] ?? 0, remainingRows);
  }
}

function determineGridColumnCount(preferredColumnCount: number, rows: AutoFitRowInput[]): number {
  return Math.max(
    preferredColumnCount,
    ...rows.map((row) => {
      if ('logicalColumnCount' in row && typeof row.logicalColumnCount === 'number') {
        return row.logicalColumnCount;
      }
      const skippedBefore = row.skippedBefore?.length ?? 0;
      const skippedAfter = row.skippedAfter?.length ?? 0;
      const cellSpanTotal = (row.cells ?? []).reduce((sum, cell) => sum + Math.max(1, cell.span ?? 1), 0);
      return skippedBefore + skippedAfter + cellSpanTotal;
    }),
    0,
  );
}

function resolvePreferredTableWidth(tableWidth: TableWidthAttr | undefined, maxWidth: number): number | undefined {
  if (hasAutoTableWidthSemantics(tableWidth)) return undefined;
  const resolvedWidth = resolveTableWidthAttr(tableWidth);
  if (!resolvedWidth) return undefined;
  if (resolvedWidth.type === 'pct') {
    return Math.round(maxWidth * (resolvedWidth.width / OOXML_PCT_DIVISOR));
  }
  return resolvedWidth.width;
}

function resolveMeasurementToPx(
  measurement: OoxmlMeasurement | undefined,
  percentageBasis: number,
): number | undefined {
  if (!measurement || typeof measurement !== 'object' || !Number.isFinite(measurement.value)) {
    return undefined;
  }

  const value = measurement.value as number;
  switch ((measurement.type ?? 'dxa').toLowerCase()) {
    case 'dxa':
      return value / TWIPS_PER_PX;
    case 'pct':
      return Math.round(percentageBasis * (value / OOXML_PCT_DIVISOR));
    case 'px':
    case 'pixel':
      return value;
    case 'auto':
    case 'nil':
      return undefined;
    default:
      return value;
  }
}

function sanitizeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

function sanitizePositiveNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 1;
  return value;
}

function sanitizeNonNegativeNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return value;
}

function sumWidths(widths: number[]): number {
  return widths.reduce((sum, width) => sum + Math.max(0, width), 0);
}

function approximatelyEqual(left: number, right: number): boolean {
  return Math.abs(left - right) <= 0.01;
}

function isSlightlyUnderPreferredTableWidth(totalColumnWidth: number, preferredTableWidth: number): boolean {
  if (totalColumnWidth <= 0 || totalColumnWidth >= preferredTableWidth) return false;
  return preferredTableWidth - totalColumnWidth <= preferredTableWidth * 0.05;
}
