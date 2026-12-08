import type {
  WorkingTableCellInput,
  WorkingTableGridInput,
  WorkingTableRowInput,
  WorkingTableSkippedColumnInput,
} from './autofit-normalize.js';

export type FixedLayoutResult = {
  columnWidths: number[];
  totalWidth: number;
  gridColumnCount: number;
  preferredTableWidth?: number;
};

export function computeFixedTableColumnWidths(input: WorkingTableGridInput): FixedLayoutResult {
  const gridColumnCount = Math.max(
    0,
    sanitizeColumnCount(input.gridColumnCount),
    Array.isArray(input.preferredColumnWidths) ? input.preferredColumnWidths.length : 0,
  );
  const preferredTableWidth = sanitizeOptionalWidth(input.preferredTableWidth);
  const defaultAddedColumnWidth = resolveDefaultAddedColumnWidth(input.preferredColumnWidths, preferredTableWidth);
  const columnWidths = buildInitialGrid(input.preferredColumnWidths, gridColumnCount, defaultAddedColumnWidth);

  if (input.preserveAuthoredGrid === true || input.preserveAutoGrid === true) {
    return {
      columnWidths,
      totalWidth: sumWidths(columnWidths),
      gridColumnCount: columnWidths.length,
      preferredTableWidth,
    };
  }

  if (input.rows.length === 0) {
    if (preferredTableWidth != null) {
      shrinkToPreferredTableWidth(columnWidths, preferredTableWidth);
    }

    return {
      columnWidths,
      totalWidth: sumWidths(columnWidths),
      gridColumnCount: columnWidths.length,
      preferredTableWidth,
    };
  }

  applyFirstRowRequests(columnWidths, input.rows[0], defaultAddedColumnWidth);

  if (preferredTableWidth != null) {
    shrinkToPreferredTableWidth(columnWidths, preferredTableWidth);
  }

  for (const row of input.rows.slice(1)) {
    applySubsequentRowRequests(columnWidths, row, defaultAddedColumnWidth, preferredTableWidth);

    if (preferredTableWidth != null) {
      shrinkToPreferredTableWidth(columnWidths, preferredTableWidth);
    }
  }

  return {
    columnWidths,
    totalWidth: sumWidths(columnWidths),
    gridColumnCount: columnWidths.length,
    preferredTableWidth,
  };
}

function buildInitialGrid(
  preferredColumnWidths: number[],
  gridColumnCount: number,
  defaultAddedColumnWidth: number,
): number[] {
  const next = preferredColumnWidths.slice(0, gridColumnCount).map((width) => sanitizeNonNegativeWidth(width) ?? 0);

  while (next.length < gridColumnCount) {
    next.push(defaultAddedColumnWidth);
  }

  return next;
}

function applyFirstRowRequests(
  columnWidths: number[],
  row: WorkingTableRowInput,
  defaultAddedColumnWidth: number,
): void {
  ensureGridWidth(columnWidths, row.logicalColumnCount, defaultAddedColumnWidth);

  for (const skippedColumn of row.skippedColumns) {
    setSkippedColumnWidth(columnWidths, skippedColumn, defaultAddedColumnWidth);
  }

  for (const cell of row.cells) {
    setCellSpanWidth(columnWidths, cell, defaultAddedColumnWidth);
  }
}

function applySubsequentRowRequests(
  columnWidths: number[],
  row: WorkingTableRowInput,
  defaultAddedColumnWidth: number,
  preferredTableWidth: number | undefined,
): void {
  ensureGridWidth(columnWidths, row.logicalColumnCount, defaultAddedColumnWidth);

  for (const skippedColumn of row.skippedColumns) {
    growSkippedColumnWidth(columnWidths, skippedColumn, defaultAddedColumnWidth, preferredTableWidth);
  }

  for (const cell of row.cells) {
    growCellSpanWidth(columnWidths, cell, defaultAddedColumnWidth, preferredTableWidth);
  }
}

function setSkippedColumnWidth(
  columnWidths: number[],
  skippedColumn: WorkingTableSkippedColumnInput,
  defaultAddedColumnWidth: number,
): void {
  const preferredWidth = sanitizeOptionalWidth(skippedColumn.preferredWidth);
  if (preferredWidth == null) return;

  ensureGridWidth(columnWidths, skippedColumn.columnIndex + 1, defaultAddedColumnWidth);
  columnWidths[skippedColumn.columnIndex] = preferredWidth;
}

function growSkippedColumnWidth(
  columnWidths: number[],
  skippedColumn: WorkingTableSkippedColumnInput,
  defaultAddedColumnWidth: number,
  preferredTableWidth: number | undefined,
): void {
  const preferredWidth = sanitizeOptionalWidth(skippedColumn.preferredWidth);
  if (preferredWidth == null) return;

  ensureGridWidth(columnWidths, skippedColumn.columnIndex + 1, defaultAddedColumnWidth);
  const effectivePreferredWidth = capRestatedTableWidthRequest(
    preferredWidth,
    columnWidths,
    skippedColumn.columnIndex,
    1,
    preferredTableWidth,
  );
  columnWidths[skippedColumn.columnIndex] = Math.max(
    columnWidths[skippedColumn.columnIndex] ?? 0,
    effectivePreferredWidth,
  );
}

function setCellSpanWidth(columnWidths: number[], cell: WorkingTableCellInput, defaultAddedColumnWidth: number): void {
  const span = Math.max(1, sanitizeColumnCount(cell.span));
  const preferredWidth = sanitizeOptionalWidth(cell.preferredWidth);
  const endColumn = cell.startColumn + span;

  ensureGridWidth(columnWidths, endColumn, defaultAddedColumnWidth);

  if (preferredWidth == null) return;

  const currentSpanWidth = sumSpan(columnWidths, cell.startColumn, span);
  const lastColumnIndex = endColumn - 1;
  columnWidths[lastColumnIndex] = Math.max(
    0,
    (columnWidths[lastColumnIndex] ?? 0) + (preferredWidth - currentSpanWidth),
  );
}

function growCellSpanWidth(
  columnWidths: number[],
  cell: WorkingTableCellInput,
  defaultAddedColumnWidth: number,
  preferredTableWidth: number | undefined,
): void {
  const span = Math.max(1, sanitizeColumnCount(cell.span));
  const preferredWidth = sanitizeOptionalWidth(cell.preferredWidth);
  const endColumn = cell.startColumn + span;

  ensureGridWidth(columnWidths, endColumn, defaultAddedColumnWidth);

  if (preferredWidth == null) return;

  const effectivePreferredWidth = capRestatedTableWidthRequest(
    preferredWidth,
    columnWidths,
    cell.startColumn,
    span,
    preferredTableWidth,
  );

  const currentSpanWidth = sumSpan(columnWidths, cell.startColumn, span);
  const deficit = effectivePreferredWidth - currentSpanWidth;
  if (deficit <= 0) return;

  const lastColumnIndex = endColumn - 1;
  columnWidths[lastColumnIndex] = Math.max(0, (columnWidths[lastColumnIndex] ?? 0) + deficit);
}

function capRestatedTableWidthRequest(
  preferredWidth: number,
  columnWidths: number[],
  startColumn: number,
  span: number,
  preferredTableWidth: number | undefined,
): number {
  if (preferredTableWidth == null || preferredWidth < preferredTableWidth) {
    return preferredWidth;
  }

  const widthOutsideSpan = sumWidths(columnWidths) - sumSpan(columnWidths, startColumn, span);
  return Math.min(preferredWidth, Math.max(0, preferredTableWidth - widthOutsideSpan));
}

function shrinkToPreferredTableWidth(columnWidths: number[], preferredTableWidth: number): void {
  const totalWidth = sumWidths(columnWidths);
  if (preferredTableWidth <= 0 || totalWidth <= preferredTableWidth || totalWidth <= 0) {
    return;
  }

  const scale = preferredTableWidth / totalWidth;
  let consumed = 0;

  for (let index = 0; index < columnWidths.length; index++) {
    if (index === columnWidths.length - 1) {
      columnWidths[index] = Math.max(0, preferredTableWidth - consumed);
      continue;
    }

    const scaled = Math.max(0, (columnWidths[index] ?? 0) * scale);
    columnWidths[index] = scaled;
    consumed += scaled;
  }
}

function ensureGridWidth(columnWidths: number[], requiredColumnCount: number, defaultAddedColumnWidth: number): void {
  while (columnWidths.length < requiredColumnCount) {
    columnWidths.push(defaultAddedColumnWidth);
  }
}

function resolveDefaultAddedColumnWidth(
  preferredColumnWidths: number[],
  preferredTableWidth: number | undefined,
): number {
  for (let index = preferredColumnWidths.length - 1; index >= 0; index--) {
    const width = sanitizeNonNegativeWidth(preferredColumnWidths[index]);
    if (width != null && width > 0) {
      return width;
    }
  }

  const positiveAuthoredWidths = preferredColumnWidths
    .map((width) => sanitizeNonNegativeWidth(width))
    .filter((width) => width != null && width > 0) as number[];
  if (positiveAuthoredWidths.length > 0) {
    return sumWidths(positiveAuthoredWidths) / positiveAuthoredWidths.length;
  }

  if (preferredTableWidth != null && preferredTableWidth > 0) {
    return preferredTableWidth;
  }

  return 1;
}

function sumSpan(columnWidths: number[], startColumn: number, span: number): number {
  let total = 0;
  for (let offset = 0; offset < span; offset++) {
    total += columnWidths[startColumn + offset] ?? 0;
  }
  return total;
}

function sumWidths(columnWidths: number[]): number {
  return columnWidths.reduce((sum, width) => sum + Math.max(0, width), 0);
}

function sanitizeColumnCount(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }

  return Math.floor(value);
}

function sanitizeOptionalWidth(value: number | undefined): number | undefined {
  const width = sanitizeNonNegativeWidth(value);
  return width == null ? undefined : width;
}

function sanitizeNonNegativeWidth(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }

  return Math.max(0, value);
}
