import type { WorkingTableGridInput, WorkingTableRowInput } from './autofit-normalize.js';
import { computeFixedTableColumnWidths, type FixedLayoutResult } from './fixed-table-columns.js';

export type AutoFitLayoutMode = 'fixed' | 'autofit';

export type AutoFitSkippedColumnInput = {
  preferredWidth?: number;
  minContentWidth?: number;
  maxContentWidth?: number;
};

export type AutoFitCellInput = {
  span?: number;
  minContentWidth?: number;
  maxContentWidth?: number;
  preferredWidth?: number;
};

export type AutoFitRowInput = {
  skippedBefore?: AutoFitSkippedColumnInput[];
  cells?: AutoFitCellInput[];
  skippedAfter?: AutoFitSkippedColumnInput[];
};

export type AutoFitContentMetricsCell = {
  cellIndex: number;
  span: number;
  preferredWidth?: number;
  minContentWidth: number;
  maxContentWidth: number;
};

export type AutoFitContentMetricsRow = {
  rowIndex: number;
  cells: AutoFitContentMetricsCell[];
};

export type AutoFitContentMetricsInput = {
  rowMetrics: AutoFitContentMetricsRow[];
};

export type ExplicitAutoFitInput = {
  workingInput: WorkingTableGridInput;
  fixedLayout: FixedLayoutResult;
  contentMetrics: AutoFitContentMetricsInput;
  minColumnWidth?: number;
};

export type LegacyAutoFitInput = {
  tableLayout?: string | null;
  maxTableWidth: number;
  preferredTableWidth?: number;
  preferredColumnWidths?: number[];
  rows?: AutoFitRowInput[];
  minColumnWidth?: number;
};

export type AutoFitInput = ExplicitAutoFitInput | LegacyAutoFitInput;

export type AutoFitResult = {
  layoutMode: AutoFitLayoutMode;
  columnWidths: number[];
  totalWidth: number;
  gridColumnCount: number;
};

type NormalizedSkippedColumn = {
  columnIndex: number;
  preferredWidth?: number;
  minContentWidth: number;
  maxContentWidth: number;
};

type NormalizedCell = {
  rowIndex: number;
  cellIndex: number;
  startColumn: number;
  span: number;
  preferredWidth?: number;
  minContentWidth: number;
  maxContentWidth: number;
};

type NormalizedRow = {
  cells: NormalizedCell[];
  skippedColumns: NormalizedSkippedColumn[];
  logicalColumnCount: number;
};

type AutoFitContext = {
  workingInput: WorkingTableGridInput;
  fixedLayout: FixedLayoutResult;
  rowMetrics: AutoFitContentMetricsRow[];
  minColumnWidth: number;
};

const DEFAULT_MIN_COLUMN_WIDTH = 8;

export function computeAutoFitColumnWidths(input: AutoFitInput): AutoFitResult {
  const context = resolveAutoFitContext(input);
  const { workingInput, fixedLayout, rowMetrics, minColumnWidth } = context;

  if (workingInput.layoutMode === 'fixed') {
    return finalizeResult(workingInput.layoutMode, fixedLayout.columnWidths, minColumnWidth);
  }
  if (workingInput.stableAutoGrid === true) {
    const widthBudget = sanitizeOptionalWidth(workingInput.autoGridWidthBudget);
    const stableWidths =
      widthBudget != null && sumWidths(fixedLayout.columnWidths) > widthBudget
        ? scaleToTargetWidth(fixedLayout.columnWidths, widthBudget)
        : fixedLayout.columnWidths;
    return finalizeResult(workingInput.layoutMode, stableWidths, minColumnWidth);
  }

  const gridColumnCount = fixedLayout.gridColumnCount;
  if (gridColumnCount === 0) {
    return buildFallbackResult(workingInput.layoutMode, minColumnWidth);
  }

  const normalizedRows = buildNormalizedRows(workingInput, rowMetrics);
  const currentWidths = fixedLayout.columnWidths.slice(0, gridColumnCount);
  const minBounds = new Array<number>(gridColumnCount).fill(0);
  const maxBounds = new Array<number>(gridColumnCount).fill(0);
  const preferredOverrides = new Array<number | undefined>(gridColumnCount).fill(undefined);
  const multiSpanCells: NormalizedCell[] = [];

  accumulateBounds({
    rows: normalizedRows,
    minBounds,
    maxBounds,
    preferredOverrides,
    multiSpanCells,
  });

  applyMultiSpanMinimums(minBounds, multiSpanCells);
  applySingleSpanPreferredOverrides(maxBounds, minBounds, preferredOverrides);
  applyMultiSpanMaximums(maxBounds, minBounds, multiSpanCells, currentWidths);

  const triggerCells = collectTriggerCells(currentWidths, multiSpanCells, normalizedRows);
  const postTriggerGrowableColumns =
    triggerCells.length > 0 ? collectNonProtectedColumns(triggerCells, gridColumnCount) : undefined;
  let resolvedWidths = currentWidths.slice();
  const preferredTableWidth = sanitizeOptionalWidth(workingInput.preferredTableWidth);
  const autoGridWidthBudget = sanitizeOptionalWidth(workingInput.autoGridWidthBudget);
  const implicitPreferredTableWidth =
    preferredTableWidth == null && autoGridWidthBudget == null
      ? deriveImplicitPreferredTableWidthFromRows(workingInput)
      : undefined;
  let targetTableWidth =
    preferredTableWidth ??
    (autoGridWidthBudget != null
      ? Math.min(fixedLayout.totalWidth, autoGridWidthBudget)
      : (implicitPreferredTableWidth ?? fixedLayout.totalWidth));
  const canOverflowAvailableWidth =
    preferredTableWidth != null || (workingInput.tableWidthSemantics === 'omitted' && autoGridWidthBudget != null);
  const maxResolvedTableWidth = canOverflowAvailableWidth
    ? Math.max(workingInput.maxTableWidth, targetTableWidth)
    : workingInput.maxTableWidth;
  const shouldPreservePreferredGrid =
    workingInput.preserveAutoGrid === true || workingInput.preserveExplicitAutoGrid === true;

  if (triggerCells.length > 0) {
    resolvedWidths = raiseToMinimums(resolvedWidths, minBounds);
    resolvedWidths = expandTriggersWithinCurrentTable(resolvedWidths, triggerCells, minBounds, maxBounds);
    resolvedWidths = expandTriggersByGrowingTable(resolvedWidths, triggerCells, maxBounds, maxResolvedTableWidth);
    targetTableWidth = Math.max(targetTableWidth, sumWidths(resolvedWidths));
    targetTableWidth = Math.min(targetTableWidth, maxResolvedTableWidth);
  } else {
    targetTableWidth = Math.min(targetTableWidth, maxResolvedTableWidth);
    if (!shouldPreservePreferredGrid && sumWidths(resolvedWidths) <= targetTableWidth) {
      resolvedWidths = redistributeTowardMaximumsWithinCurrentTable(resolvedWidths, minBounds, maxBounds);
      resolvedWidths = redistributeTowardContentWeightedShape(resolvedWidths, minBounds, maxBounds);
    }
  }

  resolvedWidths = shrinkToTargetWidth(resolvedWidths, targetTableWidth, minBounds);
  resolvedWidths = growToTargetWidth(resolvedWidths, targetTableWidth, maxBounds, postTriggerGrowableColumns);

  if (sumWidths(resolvedWidths) < targetTableWidth) {
    resolvedWidths = distributeRemainingSlack(resolvedWidths, targetTableWidth, postTriggerGrowableColumns);
  }

  if (triggerCells.length > 0) {
    resolvedWidths = clampTriggeredSpansToTargets(resolvedWidths, triggerCells, minBounds, maxBounds, currentWidths);
  }

  if (sumWidths(resolvedWidths) > maxResolvedTableWidth) {
    resolvedWidths = shrinkToTargetWidth(resolvedWidths, maxResolvedTableWidth, minBounds);
  }

  return finalizeResult(workingInput.layoutMode, resolvedWidths, minColumnWidth);
}

function hasCompleteAuthoredGrid(workingInput: WorkingTableGridInput): boolean {
  const authoredColumnCount = workingInput.preferredColumnWidths.length;
  if (authoredColumnCount === 0) {
    return false;
  }

  return workingInput.rows.some((row) => row.logicalColumnCount >= authoredColumnCount);
}

function deriveImplicitPreferredTableWidthFromRows(workingInput: WorkingTableGridInput): number | undefined {
  if (hasCompleteAuthoredGrid(workingInput)) {
    return undefined;
  }

  for (const row of workingInput.rows) {
    const rowWidth = resolveFullySpecifiedRowPreferredWidth(row);
    if (rowWidth != null) {
      return rowWidth;
    }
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
      preferredWidth: sanitizeOptionalWidth(column.preferredWidth),
    })),
    ...(row.cells ?? []).map((cell) => {
      const placedCell = cell as { startColumn: number; span?: number; preferredWidth?: number };
      return {
        startColumn: placedCell.startColumn,
        span: Math.max(1, placedCell.span ?? 1),
        preferredWidth: sanitizeOptionalWidth(placedCell.preferredWidth),
      };
    }),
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

function resolveAutoFitContext(input: AutoFitInput): AutoFitContext {
  const minColumnWidth = sanitizeWidth(input.minColumnWidth, DEFAULT_MIN_COLUMN_WIDTH);

  if (isExplicitInput(input)) {
    return {
      workingInput: input.workingInput,
      fixedLayout: input.fixedLayout,
      rowMetrics: input.contentMetrics.rowMetrics,
      minColumnWidth,
    };
  }

  const layoutMode = resolveLayoutMode(input.tableLayout);
  const normalizedRows = normalizeLegacyRows(input.rows ?? []);
  const gridColumnCount = determineGridColumnCount(input.preferredColumnWidths ?? [], normalizedRows);
  const workingInput: WorkingTableGridInput = {
    layoutMode,
    maxTableWidth: Math.max(minColumnWidth, sanitizeWidth(input.maxTableWidth, minColumnWidth)),
    preferredTableWidth: sanitizeOptionalWidth(input.preferredTableWidth),
    preferredColumnWidths: (input.preferredColumnWidths ?? []).map((width) => Math.max(0, width)),
    gridColumnCount,
    rows: normalizedRows.map((row) => ({
      skippedBefore: row.skippedColumns.filter((column) => column.columnIndex < firstCellStart(row)),
      skippedAfter: row.skippedColumns.filter((column) => column.columnIndex >= lastCellEnd(row)),
      skippedColumns: row.skippedColumns,
      cells: row.cells.map((cell) => ({
        cellId: undefined,
        startColumn: cell.startColumn,
        span: cell.span,
        preferredWidth: cell.preferredWidth,
      })),
      logicalColumnCount: row.logicalColumnCount,
    })),
  };

  const fixedLayout = computeFixedTableColumnWidths(workingInput);
  const rowMetrics: AutoFitContentMetricsRow[] = normalizedRows.map((row, rowIndex) => ({
    rowIndex,
    cells: row.cells.map((cell) => ({
      cellIndex: cell.cellIndex,
      span: cell.span,
      preferredWidth: cell.preferredWidth,
      minContentWidth: cell.minContentWidth,
      maxContentWidth: cell.maxContentWidth,
    })),
  }));

  return {
    workingInput,
    fixedLayout,
    rowMetrics,
    minColumnWidth,
  };
}

function isExplicitInput(input: AutoFitInput): input is ExplicitAutoFitInput {
  return 'workingInput' in input && 'fixedLayout' in input && 'contentMetrics' in input;
}

function resolveLayoutMode(tableLayout: string | null | undefined): AutoFitLayoutMode {
  return tableLayout === 'fixed' ? 'fixed' : 'autofit';
}

function normalizeLegacyRows(rows: AutoFitRowInput[]): NormalizedRow[] {
  return rows.map((row, rowIndex) => {
    let columnIndex = 0;
    const skippedColumns: NormalizedSkippedColumn[] = [];
    const cells: NormalizedCell[] = [];

    for (const skipped of row.skippedBefore ?? []) {
      skippedColumns.push(normalizeSkippedColumn(skipped, columnIndex));
      columnIndex += 1;
    }

    for (let cellIndex = 0; cellIndex < (row.cells ?? []).length; cellIndex++) {
      const cell = row.cells?.[cellIndex];
      if (!cell) continue;
      const span = Math.max(1, Math.floor(cell.span ?? 1));
      cells.push({
        rowIndex,
        cellIndex,
        startColumn: columnIndex,
        span,
        preferredWidth: sanitizeOptionalWidth(cell.preferredWidth),
        minContentWidth: Math.max(0, cell.minContentWidth ?? 0),
        maxContentWidth: Math.max(0, cell.maxContentWidth ?? cell.minContentWidth ?? 0),
      });
      columnIndex += span;
    }

    for (const skipped of row.skippedAfter ?? []) {
      skippedColumns.push(normalizeSkippedColumn(skipped, columnIndex));
      columnIndex += 1;
    }

    return {
      cells,
      skippedColumns,
      logicalColumnCount: columnIndex,
    };
  });
}

function normalizeSkippedColumn(skipped: AutoFitSkippedColumnInput, columnIndex: number): NormalizedSkippedColumn {
  return {
    columnIndex,
    preferredWidth: sanitizeOptionalWidth(skipped.preferredWidth),
    minContentWidth: Math.max(0, skipped.minContentWidth ?? 0),
    maxContentWidth: Math.max(0, skipped.maxContentWidth ?? skipped.minContentWidth ?? 0),
  };
}

function buildNormalizedRows(
  workingInput: WorkingTableGridInput,
  rowMetrics: AutoFitContentMetricsRow[],
): NormalizedRow[] {
  return workingInput.rows.map((workingRow, rowIndex) => {
    const metricsRow = rowMetrics[rowIndex];
    return {
      cells: (workingRow.cells ?? []).map((cell, cellIndex) => {
        const metrics = metricsRow?.cells[cellIndex];
        const placedCell = cell as { startColumn: number; span?: number; preferredWidth?: number };
        return {
          rowIndex,
          cellIndex: metrics?.cellIndex ?? cellIndex,
          startColumn: placedCell.startColumn,
          span: Math.max(1, placedCell.span ?? metrics?.span ?? 1),
          preferredWidth: sanitizeOptionalWidth(metrics?.preferredWidth ?? placedCell.preferredWidth),
          minContentWidth: Math.max(0, metrics?.minContentWidth ?? 0),
          maxContentWidth: Math.max(0, metrics?.maxContentWidth ?? metrics?.minContentWidth ?? 0),
        };
      }),
      skippedColumns: (workingRow.skippedColumns ?? []).map((skipped) => ({
        columnIndex: skipped.columnIndex,
        preferredWidth: sanitizeOptionalWidth(skipped.preferredWidth),
        minContentWidth: Math.max(0, skipped.minContentWidth ?? 0),
        maxContentWidth: Math.max(0, skipped.maxContentWidth ?? skipped.minContentWidth ?? 0),
      })),
      logicalColumnCount: workingRow.logicalColumnCount,
    };
  });
}

function accumulateBounds(args: {
  rows: NormalizedRow[];
  minBounds: number[];
  maxBounds: number[];
  preferredOverrides: Array<number | undefined>;
  multiSpanCells: NormalizedCell[];
}): void {
  const { rows, minBounds, maxBounds, preferredOverrides, multiSpanCells } = args;

  for (const row of rows) {
    for (const skipped of row.skippedColumns) {
      minBounds[skipped.columnIndex] = Math.max(minBounds[skipped.columnIndex], skipped.minContentWidth);
      maxBounds[skipped.columnIndex] = Math.max(maxBounds[skipped.columnIndex], skipped.maxContentWidth);
      if (preferredOverrides[skipped.columnIndex] == null && skipped.preferredWidth != null) {
        preferredOverrides[skipped.columnIndex] = skipped.preferredWidth;
      }
    }

    for (const cell of row.cells) {
      if (cell.span === 1) {
        minBounds[cell.startColumn] = Math.max(minBounds[cell.startColumn], cell.minContentWidth);
        maxBounds[cell.startColumn] = Math.max(maxBounds[cell.startColumn], cell.maxContentWidth);
        if (preferredOverrides[cell.startColumn] == null && cell.preferredWidth != null) {
          preferredOverrides[cell.startColumn] = cell.preferredWidth;
        }
      } else {
        multiSpanCells.push(cell);
      }
    }
  }
}

function applyMultiSpanMinimums(minBounds: number[], cells: NormalizedCell[]): void {
  for (const cell of cells) {
    growSpanTotal(minBounds, cell.startColumn, cell.span, cell.minContentWidth);
  }
}

function applySingleSpanPreferredOverrides(
  maxBounds: number[],
  minBounds: number[],
  preferredOverrides: Array<number | undefined>,
): void {
  for (let index = 0; index < maxBounds.length; index++) {
    const currentMax = Math.max(maxBounds[index], minBounds[index]);
    maxBounds[index] = preferredOverrides[index] ?? currentMax;
    maxBounds[index] = Math.max(maxBounds[index], minBounds[index]);
  }
}

function applyMultiSpanMaximums(
  maxBounds: number[],
  minBounds: number[],
  cells: NormalizedCell[],
  fixedWidths: number[],
): void {
  for (const cell of cells) {
    const targetTotal =
      cell.preferredWidth != null
        ? Math.max(cell.preferredWidth, sumSpan(minBounds, cell.startColumn, cell.span))
        : Math.max(cell.maxContentWidth, sumSpan(minBounds, cell.startColumn, cell.span));

    setSpanTotal(maxBounds, minBounds, fixedWidths, cell.startColumn, cell.span, targetTotal);
  }
}

function collectTriggerCells(
  currentWidths: number[],
  multiSpanCells: NormalizedCell[],
  rows: NormalizedRow[],
): NormalizedCell[] {
  const triggers: NormalizedCell[] = [];

  for (const row of rows) {
    for (const cell of row.cells) {
      if (sumSpan(currentWidths, cell.startColumn, cell.span) < cell.minContentWidth) {
        triggers.push(cell);
      }
    }
  }

  for (const cell of multiSpanCells) {
    if (sumSpan(currentWidths, cell.startColumn, cell.span) < cell.minContentWidth) {
      triggers.push(cell);
    }
  }

  return coalesceEquivalentTriggerCells(dedupeCells(triggers));
}

function setSpanTotal(
  widths: number[],
  minBounds: number[],
  fixedWidths: number[],
  startColumn: number,
  span: number,
  targetTotal: number,
): void {
  const currentTotal = sumSpan(widths, startColumn, span);
  const minTotal = sumSpan(minBounds, startColumn, span);
  const boundedTarget = Math.max(targetTotal, minTotal);

  if (currentTotal < boundedTarget) {
    growSpanTotal(widths, startColumn, span, boundedTarget, fixedWidths);
    return;
  }

  if (currentTotal === boundedTarget) {
    return;
  }

  const reducibleRanges = collectSpanRanges(widths, minBounds, startColumn, span);
  const totalReducible = reducibleRanges.reduce((sum, range) => sum + range.amount, 0);
  if (totalReducible <= 0) {
    return;
  }

  const reduction = currentTotal - boundedTarget;
  let applied = 0;
  for (let rangeIndex = 0; rangeIndex < reducibleRanges.length; rangeIndex++) {
    const range = reducibleRanges[rangeIndex];
    const portion =
      rangeIndex === reducibleRanges.length - 1 ? reduction - applied : reduction * (range.amount / totalReducible);
    widths[range.index] = Math.max(minBounds[range.index], widths[range.index] - portion);
    applied += portion;
  }
}

function growSpanTotal(
  widths: number[],
  startColumn: number,
  span: number,
  targetTotal: number,
  fixedWidths?: number[],
): void {
  const currentTotal = sumSpan(widths, startColumn, span);
  const deficit = targetTotal - currentTotal;
  if (deficit <= 0) return;

  const weights = Array.from({ length: span }, (_, offset) => {
    const index = startColumn + offset;
    return Math.max(fixedWidths?.[index] ?? 0, widths[index] ?? 0, 1);
  });
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);

  let applied = 0;
  for (let offset = 0; offset < span; offset++) {
    const index = startColumn + offset;
    const increment = offset === span - 1 ? deficit - applied : deficit * (weights[offset] / totalWeight);
    widths[index] = Math.max(0, (widths[index] ?? 0) + increment);
    applied += increment;
  }
}

function shrinkToTargetWidth(widths: number[], targetWidth: number, minBounds: number[]): number[] {
  const currentTotal = sumWidths(widths);
  if (currentTotal <= targetWidth) {
    return widths;
  }

  const minTotal = sumWidths(minBounds);
  if (targetWidth <= 0) {
    return widths;
  }

  if (targetWidth < minTotal) {
    return scaleToTargetWidth(widths, targetWidth);
  }

  const capacities = widths.map((width, index) => Math.max(0, width - minBounds[index]));
  const totalCapacity = capacities.reduce((sum, capacity) => sum + capacity, 0);
  if (totalCapacity <= 0) {
    return widths;
  }

  const excess = currentTotal - targetWidth;
  return widths.map((width, index) => {
    const shrink = excess * (capacities[index] / totalCapacity);
    return Math.max(minBounds[index], width - shrink);
  });
}

function growToTargetWidth(
  widths: number[],
  targetWidth: number,
  maxBounds: number[],
  growableColumns?: Set<number>,
): number[] {
  const currentTotal = sumWidths(widths);
  if (currentTotal >= targetWidth) {
    return widths;
  }

  const ranges = widths.map((width, index) =>
    growableColumns == null || growableColumns.has(index) ? Math.max(0, maxBounds[index] - width) : 0,
  );
  const totalRange = ranges.reduce((sum, range) => sum + range, 0);
  if (totalRange <= 0) {
    return widths;
  }

  const slack = targetWidth - currentTotal;
  return widths.map((width, index) => width + slack * (ranges[index] / totalRange));
}

function distributeRemainingSlack(widths: number[], targetWidth: number, growableColumns?: Set<number>): number[] {
  const currentTotal = sumWidths(widths);
  if (currentTotal >= targetWidth) {
    return widths;
  }

  const basis = widths.reduce((sum, width, index) => {
    if (growableColumns != null && !growableColumns.has(index)) {
      return sum;
    }
    return sum + Math.max(width, 1);
  }, 0);
  const slack = targetWidth - currentTotal;
  if (basis <= 0) {
    if (growableColumns == null) {
      return widths;
    }

    const growableIndexes = widths.map((_, index) => index).filter((index) => growableColumns.has(index));
    if (growableIndexes.length === 0) {
      return widths;
    }

    const share = slack / growableIndexes.length;
    return widths.map((width, index) => (growableColumns.has(index) ? width + share : width));
  }

  return widths.map((width, index) => {
    if (growableColumns != null && !growableColumns.has(index)) {
      return width;
    }
    return width + slack * (Math.max(width, 1) / basis);
  });
}

function raiseToMinimums(widths: number[], minBounds: number[]): number[] {
  const next = widths.slice();
  const deficits = next.map((width, index) => Math.max(0, minBounds[index] - width));
  const totalDeficit = deficits.reduce((sum, deficit) => sum + deficit, 0);
  if (totalDeficit <= 0) {
    return next;
  }

  const capacities = next.map((width, index) => Math.max(0, width - minBounds[index]));
  const totalCapacity = capacities.reduce((sum, capacity) => sum + capacity, 0);
  const borrowAmount = Math.min(totalDeficit, totalCapacity);

  if (borrowAmount > 0 && totalCapacity > 0) {
    let borrowed = 0;
    for (let index = 0; index < next.length; index++) {
      const reduction =
        index === next.length - 1 ? borrowAmount - borrowed : borrowAmount * (capacities[index] / totalCapacity);
      next[index] = Math.max(minBounds[index], next[index] - reduction);
      borrowed += reduction;
    }
  }

  for (let index = 0; index < next.length; index++) {
    next[index] = Math.max(next[index], Math.min(minBounds[index], widths[index] + deficits[index]));
  }

  return next;
}

function redistributeTowardMaximumsWithinCurrentTable(
  widths: number[],
  minBounds: number[],
  maxBounds: number[],
): number[] {
  const next = widths.slice();

  for (let iteration = 0; iteration < 8; iteration++) {
    const receiverHeadrooms = next.map((width, index) => Math.max(0, maxBounds[index] - width));
    const totalReceiverHeadroom = receiverHeadrooms.reduce((sum, headroom) => sum + headroom, 0);
    if (totalReceiverHeadroom <= 0.001) {
      break;
    }

    const donorCapacities = next.map((width, index) =>
      receiverHeadrooms[index] > 0.001 ? 0 : Math.max(0, width - minBounds[index]),
    );
    let totalDonorCapacity = donorCapacities.reduce((sum, capacity) => sum + capacity, 0);

    if (totalDonorCapacity <= 0.001) {
      for (let index = 0; index < next.length; index++) {
        donorCapacities[index] = Math.max(0, next[index] - minBounds[index]);
      }
      totalDonorCapacity = donorCapacities.reduce((sum, capacity) => sum + capacity, 0);
    }

    if (totalDonorCapacity <= 0.001) {
      break;
    }

    const redistribution = Math.min(totalReceiverHeadroom, totalDonorCapacity);
    shrinkColumnsByCapacity(next, donorCapacities, minBounds, redistribution);
    growColumnsByHeadroom(next, receiverHeadrooms, redistribution);
  }

  return next;
}

function redistributeTowardContentWeightedShape(widths: number[], minBounds: number[], maxBounds: number[]): number[] {
  const currentTotal = sumWidths(widths);
  const minTotal = sumWidths(minBounds);
  const distributableWidth = currentTotal - minTotal;

  if (distributableWidth <= 0.001 || widths.length === 0) {
    return widths;
  }

  const demandValues = widths.map((width, index) => Math.max(maxBounds[index], width, minBounds[index], 1));
  if (areWidthsEffectivelyUniform(demandValues, 0.001)) {
    return widths;
  }

  const demandWeights = demandValues.map((demand) => {
    return demand * demand;
  });
  const totalDemandWeight = demandWeights.reduce((sum, weight) => sum + weight, 0);

  if (totalDemandWeight <= 0.001) {
    return widths;
  }

  return widths.map((_, index) => minBounds[index] + distributableWidth * (demandWeights[index] / totalDemandWeight));
}

function expandTriggersWithinCurrentTable(
  widths: number[],
  triggerCells: NormalizedCell[],
  minBounds: number[],
  maxBounds: number[],
): number[] {
  const next = widths.slice();
  const protectedColumns = collectProtectedColumns(triggerCells);

  for (let iteration = 0; iteration < 8; iteration++) {
    const headrooms = collectTriggerHeadrooms(next, triggerCells, maxBounds);
    const totalHeadroom = headrooms.reduce((sum, headroom) => sum + headroom, 0);
    if (totalHeadroom <= 0.001) {
      break;
    }

    const donorCapacities = next.map((width, index) =>
      protectedColumns.has(index) ? 0 : Math.max(0, width - minBounds[index]),
    );
    const totalDonorCapacity = donorCapacities.reduce((sum, capacity) => sum + capacity, 0);
    if (totalDonorCapacity <= 0.001) {
      break;
    }

    const borrowedWidth = Math.min(totalHeadroom, totalDonorCapacity);
    shrinkColumnsByCapacity(next, donorCapacities, minBounds, borrowedWidth);
    applyTriggerGrowth(next, triggerCells, maxBounds, borrowedWidth);
  }

  return next;
}

function expandTriggersByGrowingTable(
  widths: number[],
  triggerCells: NormalizedCell[],
  maxBounds: number[],
  maxTableWidth: number,
): number[] {
  const next = widths.slice();

  for (let iteration = 0; iteration < 8; iteration++) {
    const headrooms = collectTriggerHeadrooms(next, triggerCells, maxBounds);
    const totalHeadroom = headrooms.reduce((sum, headroom) => sum + headroom, 0);
    if (totalHeadroom <= 0.001) {
      break;
    }

    const remainingTableGrowth = Math.max(0, maxTableWidth - sumWidths(next));
    if (remainingTableGrowth <= 0.001) {
      break;
    }

    const growth = Math.min(totalHeadroom, remainingTableGrowth);
    applyTriggerGrowth(next, triggerCells, maxBounds, growth);
  }

  return next;
}

function collectTriggerHeadrooms(widths: number[], triggerCells: NormalizedCell[], maxBounds: number[]): number[] {
  return triggerCells.map((cell) => {
    const currentTotal = sumSpan(widths, cell.startColumn, cell.span);
    const targetTotal = resolveTriggerTargetTotal(cell, maxBounds);
    return Math.max(0, targetTotal - currentTotal);
  });
}

function resolveTriggerTargetTotal(cell: NormalizedCell, maxBounds: number[]): number {
  if (cell.span === 1) {
    return maxBounds[cell.startColumn] ?? cell.maxContentWidth;
  }

  return cell.preferredWidth != null
    ? Math.max(cell.preferredWidth, cell.minContentWidth)
    : Math.max(cell.maxContentWidth, cell.minContentWidth);
}

function collectProtectedColumns(cells: NormalizedCell[]): Set<number> {
  const protectedColumns = new Set<number>();
  for (const cell of cells) {
    for (let offset = 0; offset < cell.span; offset++) {
      protectedColumns.add(cell.startColumn + offset);
    }
  }
  return protectedColumns;
}

function collectNonProtectedColumns(cells: NormalizedCell[], columnCount: number): Set<number> {
  const protectedColumns = collectProtectedColumns(cells);
  const growableColumns = new Set<number>();
  for (let index = 0; index < columnCount; index++) {
    if (!protectedColumns.has(index)) {
      growableColumns.add(index);
    }
  }
  return growableColumns;
}

function shrinkColumnsByCapacity(
  widths: number[],
  capacities: number[],
  minBounds: number[],
  shrinkAmount: number,
): void {
  const totalCapacity = capacities.reduce((sum, capacity) => sum + capacity, 0);
  if (totalCapacity <= 0 || shrinkAmount <= 0) {
    return;
  }

  let applied = 0;
  for (let index = 0; index < widths.length; index++) {
    const reduction =
      index === widths.length - 1 ? shrinkAmount - applied : shrinkAmount * (capacities[index] / totalCapacity);
    widths[index] = Math.max(minBounds[index], widths[index] - reduction);
    applied += reduction;
  }
}

function growColumnsByHeadroom(widths: number[], headrooms: number[], growthAmount: number): void {
  const totalHeadroom = headrooms.reduce((sum, headroom) => sum + headroom, 0);
  if (totalHeadroom <= 0 || growthAmount <= 0) {
    return;
  }

  let applied = 0;
  const activeIndexes = headrooms
    .map((headroom, index) => ({ headroom, index }))
    .filter((entry) => entry.headroom > 0.001);

  for (let activeIndex = 0; activeIndex < activeIndexes.length; activeIndex++) {
    const { index, headroom } = activeIndexes[activeIndex];
    const growth =
      activeIndex === activeIndexes.length - 1 ? growthAmount - applied : growthAmount * (headroom / totalHeadroom);
    widths[index] += Math.min(headroom, growth);
    applied += Math.min(headroom, growth);
  }
}

function applyTriggerGrowth(
  widths: number[],
  triggerCells: NormalizedCell[],
  maxBounds: number[],
  growthAmount: number,
): void {
  let remainingGrowth = growthAmount;
  for (let iteration = 0; iteration < 16 && remainingGrowth > 0.001; iteration++) {
    const headrooms = collectTriggerHeadrooms(widths, triggerCells, maxBounds);
    const totalHeadroom = headrooms.reduce((sum, headroom) => sum + headroom, 0);
    if (totalHeadroom <= 0.001) {
      break;
    }

    const stepGrowth = Math.min(remainingGrowth, totalHeadroom);
    const activeIndexes = headrooms
      .map((headroom, index) => ({ headroom, index }))
      .filter((entry) => entry.headroom > 0.001);

    let appliedThisRound = 0;
    for (let activeIndex = 0; activeIndex < activeIndexes.length; activeIndex++) {
      const { index, headroom } = activeIndexes[activeIndex];
      const cell = triggerCells[index];
      const proportionalGrowth =
        activeIndex === activeIndexes.length - 1
          ? stepGrowth - appliedThisRound
          : stepGrowth * (headroom / totalHeadroom);
      const boundedGrowth = Math.min(headroom, proportionalGrowth);
      if (boundedGrowth <= 0) {
        continue;
      }

      growSpanTotal(widths, cell.startColumn, cell.span, sumSpan(widths, cell.startColumn, cell.span) + boundedGrowth);
      appliedThisRound += boundedGrowth;
    }

    if (appliedThisRound <= 0.001) {
      break;
    }

    remainingGrowth -= appliedThisRound;
  }
}

function clampTriggeredSpansToTargets(
  widths: number[],
  triggerCells: NormalizedCell[],
  minBounds: number[],
  maxBounds: number[],
  fixedWidths: number[],
): number[] {
  const next = widths.slice();

  for (let iteration = 0; iteration < 8; iteration++) {
    let changed = false;
    for (const cell of triggerCells) {
      const currentTotal = sumSpan(next, cell.startColumn, cell.span);
      const targetTotal = resolveTriggerTargetTotal(cell, maxBounds);
      if (currentTotal > targetTotal + 0.001) {
        setSpanTotal(next, minBounds, fixedWidths, cell.startColumn, cell.span, targetTotal);
        changed = true;
      }
    }

    if (!changed) {
      break;
    }
  }

  return next;
}

function collectSpanRanges(
  widths: number[],
  minBounds: number[],
  startColumn: number,
  span: number,
): Array<{ index: number; amount: number }> {
  const ranges: Array<{ index: number; amount: number }> = [];
  for (let offset = 0; offset < span; offset++) {
    const index = startColumn + offset;
    const amount = Math.max(0, widths[index] - minBounds[index]);
    if (amount > 0) {
      ranges.push({ index, amount });
    }
  }
  return ranges;
}

function dedupeCells(cells: NormalizedCell[]): NormalizedCell[] {
  const seen = new Set<string>();
  return cells.filter((cell) => {
    const key = `${cell.rowIndex}:${cell.startColumn}:${cell.span}:${cell.cellIndex}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function coalesceEquivalentTriggerCells(cells: NormalizedCell[]): NormalizedCell[] {
  const strongestBySpan = new Map<string, NormalizedCell>();

  for (const cell of cells) {
    const key = `${cell.startColumn}:${cell.span}`;
    const current = strongestBySpan.get(key);
    if (!current || resolveTriggerStrength(cell) > resolveTriggerStrength(current)) {
      strongestBySpan.set(key, cell);
    }
  }

  return [...strongestBySpan.values()];
}

function resolveTriggerStrength(cell: NormalizedCell): number {
  return cell.preferredWidth != null
    ? Math.max(cell.preferredWidth, cell.minContentWidth)
    : Math.max(cell.maxContentWidth, cell.minContentWidth);
}

function determineGridColumnCount(preferredColumnWidths: number[], rows: NormalizedRow[]): number {
  return Math.max(preferredColumnWidths.length, ...rows.map((row) => row.logicalColumnCount), 0);
}

function firstCellStart(row: NormalizedRow): number {
  return row.cells[0]?.startColumn ?? row.logicalColumnCount;
}

function lastCellEnd(row: NormalizedRow): number {
  const lastCell = row.cells[row.cells.length - 1];
  return lastCell ? lastCell.startColumn + lastCell.span : 0;
}

function sumSpan(widths: number[], startColumn: number, span: number): number {
  let total = 0;
  for (let offset = 0; offset < span; offset++) {
    total += widths[startColumn + offset] ?? 0;
  }
  return total;
}

function sumWidths(widths: number[]): number {
  return widths.reduce((sum, width) => sum + Math.max(0, width), 0);
}

function areWidthsEffectivelyUniform(widths: number[], tolerance: number): boolean {
  if (widths.length <= 1) {
    return true;
  }

  const minWidth = Math.min(...widths);
  const maxWidth = Math.max(...widths);
  return maxWidth - minWidth <= tolerance;
}

function scaleToTargetWidth(widths: number[], targetWidth: number): number[] {
  const currentTotal = sumWidths(widths);
  if (currentTotal <= 0 || targetWidth <= 0) {
    return widths;
  }

  const scale = targetWidth / currentTotal;
  return widths.map((width) => Math.max(0, width * scale));
}

function sanitizeWidth(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function sanitizeOptionalWidth(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function buildFallbackResult(layoutMode: AutoFitLayoutMode, minColumnWidth: number): AutoFitResult {
  return {
    layoutMode,
    columnWidths: [minColumnWidth],
    totalWidth: minColumnWidth,
    gridColumnCount: 1,
  };
}

function finalizeResult(layoutMode: AutoFitLayoutMode, widths: number[], minColumnWidth: number): AutoFitResult {
  if (widths.length === 0) {
    return buildFallbackResult(layoutMode, minColumnWidth);
  }

  const finalizedWidths = normalizeNearIntegerWidthVector(widths);

  return {
    layoutMode,
    columnWidths: finalizedWidths,
    totalWidth: sumWidths(finalizedWidths),
    gridColumnCount: finalizedWidths.length,
  };
}

function normalizeNearIntegerWidthVector(widths: number[]): number[] {
  const totalWidth = sumWidths(widths);
  const roundedTotalWidth = Math.round(totalWidth);
  if (Math.abs(totalWidth - roundedTotalWidth) > 1e-9) {
    return widths;
  }

  const next = widths.slice();
  next[next.length - 1] = Math.max(0, next[next.length - 1] + (roundedTotalWidth - totalWidth));
  return next;
}
