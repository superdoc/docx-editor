import {
  findColumnContaining,
  getColumnAtX,
  getColumnGeometry,
  getColumnX,
  hasGenuinelyUnequalExplicitColumnWidths,
} from '@superdoc/contracts';
import type { BaseDirection } from '@superdoc/contracts';
import { getBalancingHeight, recordedColumnIndex, setRecordedColumnIndex } from './balancing-fragment.js';
import { splitDominantTableAtRowBoundary } from './dominant-table-split.js';
import { breaksIntoNextColumn, splitParagraphIntoNextColumn, splittableLineHeights } from './paragraph-line-split.js';

export interface ColumnBalancingConfig {
  enabled: boolean;
  tolerance: number;
  maxIterations: number;
  minColumnHeight: number;
}

export const DEFAULT_BALANCING_CONFIG: ColumnBalancingConfig = {
  enabled: true,
  tolerance: 5,
  maxIterations: 10,
  minColumnHeight: 20,
};

export interface BalancingContext {
  columnCount: number;
  columnWidth: number;
  columnGap: number;
  availableHeight: number;
  contentBlocks: BalancingBlock[];
}

export interface BalancingBlock {
  blockId: string;
  measuredHeight: number;
  canBreak: boolean;
  keepWithNext: boolean;
  keepTogether: boolean;
  orphanLines?: number;
  widowLines?: number;
  lineHeights?: number[];
}

export interface BalancingResult {
  targetColumnHeight: number;
  columnAssignments: Map<string, number>;
  success: boolean;
  iterations: number;
  blockBreakPoints?: Map<string, BlockBreakPoint>;
}

export interface BlockBreakPoint {
  blockId: string;
  breakAfterLine: number;
  heightBeforeBreak: number;
  heightAfterBreak: number;
}

interface SimulationResult {
  assignments: Map<string, number>;
  columnHeights: number[];
  hasOverflow: boolean;
  breakPoints: Map<string, BlockBreakPoint>;
}

export function calculateBalancedColumnHeight(
  ctx: BalancingContext,
  config: ColumnBalancingConfig = DEFAULT_BALANCING_CONFIG,
): BalancingResult {
  if (ctx.columnCount <= 1) {
    return createSingleColumnResult(ctx);
  }

  if (ctx.contentBlocks.length === 0) {
    return {
      targetColumnHeight: 0,
      columnAssignments: new Map(),
      success: true,
      iterations: 0,
    };
  }

  const totalHeight = ctx.contentBlocks.reduce((sum, b) => sum + b.measuredHeight, 0);
  const maxBlockHeight = ctx.contentBlocks.reduce((m, b) => {
    const indivisible =
      b.canBreak && b.lineHeights && b.lineHeights.length > 1 ? Math.max(...b.lineHeights) : b.measuredHeight;
    return Math.max(m, indivisible);
  }, 0);

  if (totalHeight < config.minColumnHeight * ctx.columnCount) {
    return createSingleColumnResult(ctx);
  }

  // SD-2452: Word packs balanced columns left-heavy, leaving the last column shorter.
  let lo = Math.max(maxBlockHeight, config.minColumnHeight);
  let hi = Math.min(totalHeight, ctx.availableHeight);
  if (lo > hi) lo = hi;

  let bestResult: SimulationResult | null = null;
  let bestH = hi;
  let iterations = 0;

  while (lo <= hi) {
    iterations++;
    const mid = Math.floor((lo + hi) / 2);
    const sim = simulateBalancedLayout(ctx, mid);
    const maxCol = Math.max(...sim.columnHeights);
    const placed = sim.assignments.size === ctx.contentBlocks.length;
    if (placed && maxCol <= mid) {
      bestResult = sim;
      bestH = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
    if (iterations >= config.maxIterations) break;
  }

  if (bestResult) {
    return {
      targetColumnHeight: bestH,
      columnAssignments: bestResult.assignments,
      success: true,
      iterations,
      blockBreakPoints: bestResult.breakPoints.size > 0 ? bestResult.breakPoints : undefined,
    };
  }

  return createSequentialResult(ctx);
}

function simulateBalancedLayout(ctx: BalancingContext, targetHeight: number): SimulationResult {
  const assignments = new Map<string, number>();
  const breakPoints = new Map<string, BlockBreakPoint>();
  const columnHeights: number[] = new Array(ctx.columnCount).fill(0);

  let currentColumn = 0;

  for (let i = 0; i < ctx.contentBlocks.length; i++) {
    const block = ctx.contentBlocks[i];
    const nextBlock = ctx.contentBlocks[i + 1];

    const wouldExceed = columnHeights[currentColumn] + block.measuredHeight > targetHeight;

    if (wouldExceed && currentColumn < ctx.columnCount - 1) {
      if (block.keepWithNext && nextBlock) {
        const combinedHeight = block.measuredHeight + nextBlock.measuredHeight;
        if (columnHeights[currentColumn] + combinedHeight <= targetHeight) {
          assignments.set(block.blockId, currentColumn);
          columnHeights[currentColumn] += block.measuredHeight;
          continue;
        }
      }

      if (block.canBreak && block.lineHeights && block.lineHeights.length > 1) {
        const breakPoint = calculateParagraphBreakPoint(
          block,
          targetHeight - columnHeights[currentColumn],
          block.orphanLines ?? 1,
          block.widowLines ?? 1,
        );

        if (breakPoint.canBreak && breakPoint.breakAfterLine >= 0) {
          const heightBefore = block.lineHeights.slice(0, breakPoint.breakAfterLine + 1).reduce((sum, h) => sum + h, 0);
          const heightAfter = block.measuredHeight - heightBefore;

          breakPoints.set(block.blockId, {
            blockId: block.blockId,
            breakAfterLine: breakPoint.breakAfterLine,
            heightBeforeBreak: heightBefore,
            heightAfterBreak: heightAfter,
          });

          assignments.set(block.blockId, currentColumn);
          columnHeights[currentColumn] += heightBefore;

          currentColumn++;
          columnHeights[currentColumn] += heightAfter;
          continue;
        }
      }

      currentColumn++;
    }

    assignments.set(block.blockId, currentColumn);
    columnHeights[currentColumn] += block.measuredHeight;
  }

  return {
    assignments,
    columnHeights,
    hasOverflow: columnHeights.some((h) => h > ctx.availableHeight),
    breakPoints,
  };
}

function calculateParagraphBreakPoint(
  block: BalancingBlock,
  availableHeight: number,
  orphanLines: number,
  widowLines: number,
): { breakAfterLine: number; canBreak: boolean } {
  if (!block.lineHeights || block.lineHeights.length === 0) {
    return { breakAfterLine: -1, canBreak: false };
  }

  const lines = block.lineHeights;
  let heightSoFar = 0;

  for (let i = 0; i < lines.length; i++) {
    heightSoFar += lines[i];

    if (heightSoFar > availableHeight) {
      const linesBeforeBreak = i;
      const linesAfterBreak = lines.length - i;

      if (linesAfterBreak < widowLines) {
        const adjustedBreak = Math.max(0, i - (widowLines - linesAfterBreak));
        if (adjustedBreak < orphanLines) {
          return { breakAfterLine: -1, canBreak: false };
        }
        return { breakAfterLine: adjustedBreak - 1, canBreak: true };
      }

      if (linesBeforeBreak < orphanLines) {
        return { breakAfterLine: -1, canBreak: false };
      }

      return { breakAfterLine: i - 1, canBreak: true };
    }
  }

  return { breakAfterLine: lines.length - 1, canBreak: true };
}

function createSingleColumnResult(ctx: BalancingContext): BalancingResult {
  const assignments = new Map<string, number>();
  for (const block of ctx.contentBlocks) {
    assignments.set(block.blockId, 0);
  }
  return {
    targetColumnHeight: ctx.availableHeight,
    columnAssignments: assignments,
    success: true,
    iterations: 0,
  };
}

function createSequentialResult(ctx: BalancingContext): BalancingResult {
  const assignments = new Map<string, number>();
  const columnHeights: number[] = new Array(ctx.columnCount).fill(0);
  let currentColumn = 0;

  for (const block of ctx.contentBlocks) {
    if (
      columnHeights[currentColumn] + block.measuredHeight > ctx.availableHeight &&
      currentColumn < ctx.columnCount - 1
    ) {
      currentColumn++;
    }
    assignments.set(block.blockId, currentColumn);
    columnHeights[currentColumn] += block.measuredHeight;
  }

  return {
    targetColumnHeight: Math.max(...columnHeights),
    columnAssignments: assignments,
    success: false,
    iterations: 0,
  };
}

export function shouldBalanceColumns(
  sectionType: 'continuous' | 'nextPage' | 'evenPage' | 'oddPage' | undefined,
  balanceColumns: boolean | undefined,
  isLastSection: boolean,
): boolean {
  if (balanceColumns === true) return true;
  if (balanceColumns === false) return false;

  return sectionType === 'continuous' || isLastSection;
}

export function shouldSkipBalancing(
  ctx: BalancingContext,
  config: ColumnBalancingConfig = DEFAULT_BALANCING_CONFIG,
): boolean {
  if (!config.enabled) return true;

  if (ctx.columnCount <= 1) return true;

  if (ctx.contentBlocks.length === 0) return true;

  if (ctx.contentBlocks.length === 1) {
    const block = ctx.contentBlocks[0];
    if (!block.canBreak) {
      return true;
    }
  }

  const totalHeight = ctx.contentBlocks.reduce((sum, b) => sum + b.measuredHeight, 0);

  if (totalHeight < config.minColumnHeight) return true;

  const targetHeightPerColumn = totalHeight / ctx.columnCount;
  if (targetHeightPerColumn < config.minColumnHeight) return true;

  return false;
}

export interface BalancingFragment {
  x: number;
  y: number;
  width: number;
  kind: string;
  blockId: string;
  fromLine?: number;
  toLine?: number;
  lines?: Array<{ lineHeight: number }>;
  height?: number;
}

export interface MeasureData {
  kind: string;
  lines?: Array<{ lineHeight: number }>;
  height?: number;
  totalHeight?: number;
}

export interface SectionColumnLayout {
  count: number;
  gap: number;
  width?: number;
  widths?: number[];
  gaps?: number[];
  equalWidth?: boolean;
  direction?: BaseDirection;
  contentWidth?: number;
}

export interface BalanceSectionOnPageArgs {
  fragments: BalancingFragment[];
  sectionIndex: number;
  sectionColumns: SectionColumnLayout;
  sectionHasExplicitColumnBreak: boolean;
  blockSectionMap: Map<string, number>;
  margins: { left: number };
  topMargin: number;
  columnWidth: number;
  availableHeight: number;
  measureMap: Map<string, MeasureData>;
  sectPrMarkerBlockIds?: Set<string>;
  keepLinesBlockIds?: Set<string>;
}

const COLUMN_EDGE_EPSILON = 0.01;

function fragmentColumnIndex(
  fragment: BalancingFragment,
  geometry: ReturnType<typeof getColumnGeometry>,
  originX: number,
): number {
  const recorded = recordedColumnIndex(fragment);
  if (typeof recorded === 'number' && Number.isInteger(recorded) && recorded >= 0 && recorded < geometry.length) {
    return recorded;
  }

  const x = fragment.x - originX;
  const width = Number.isFinite(fragment.width) && fragment.width > 0 ? fragment.width : 0;

  for (const column of geometry) {
    if (Math.abs(x - column.x) <= COLUMN_EDGE_EPSILON) return column.index;
  }
  for (const column of geometry) {
    if (Math.abs(x + width - (column.x + column.width)) <= COLUMN_EDGE_EPSILON) return column.index;
  }

  const containing = findColumnContaining(geometry, x);
  if (containing !== null) {
    const column = geometry.find((candidate) => candidate.index === containing);
    if (column && width <= column.width + COLUMN_EDGE_EPSILON) return containing;
  }

  let bestIndex: number | null = null;
  let bestOverlap = 0;
  for (const column of geometry) {
    const overlap = Math.min(x + width, column.x + column.width) - Math.max(x, column.x);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestIndex = column.index;
    }
  }
  return bestIndex ?? getColumnAtX(geometry, fragment.x, originX);
}

export function balanceSectionOnPage(args: BalanceSectionOnPageArgs): { maxY: number } | null {
  const { sectionColumns, sectionHasExplicitColumnBreak, sectionIndex, blockSectionMap, fragments } = args;

  if (sectionColumns.count <= 1) return null;
  if (sectionHasExplicitColumnBreak) return null;
  if (hasGenuinelyUnequalExplicitColumnWidths(sectionColumns)) {
    return null;
  }

  const sectionFragments = fragments.filter((f) => blockSectionMap.get(f.blockId) === sectionIndex);
  if (sectionFragments.length === 0) return null;

  const columnCount = sectionColumns.count;
  const columnGap = sectionColumns.gap;
  const columnWidth = sectionColumns.width ?? 0;
  if (columnWidth <= 0) return null;

  let sectionTopY = Number.POSITIVE_INFINITY;
  for (const f of sectionFragments) {
    if (f.y < sectionTopY) sectionTopY = f.y;
  }
  if (!Number.isFinite(sectionTopY)) sectionTopY = args.topMargin;

  const remainingHeight = args.availableHeight - (sectionTopY - args.topMargin);
  if (remainingHeight <= 0) return null;

  const splitResult = splitDominantTableAtRowBoundary({
    sectionFragments,
    fragments,
    columnCount,
    measureMap: args.measureMap,
    balancingHeight: (f) => getBalancingHeight(f, args.measureMap, args.sectPrMarkerBlockIds),
  });

  const balancedGeometry = getColumnGeometry({
    count: columnCount,
    gap: columnGap,
    width: columnWidth,
    ...(Array.isArray(sectionColumns.widths) ? { widths: sectionColumns.widths } : {}),
    ...(Array.isArray(sectionColumns.gaps) ? { gaps: sectionColumns.gaps } : {}),
    ...(sectionColumns.direction !== undefined ? { direction: sectionColumns.direction } : {}),
    ...(sectionColumns.contentWidth !== undefined ? { contentWidth: sectionColumns.contentWidth } : {}),
  });

  const ordered = [...sectionFragments].sort((a, b) => {
    const columnDifference =
      fragmentColumnIndex(a, balancedGeometry, args.margins.left) -
      fragmentColumnIndex(b, balancedGeometry, args.margins.left);
    if (columnDifference !== 0) return columnDifference;
    return a.y - b.y;
  });

  const contentBlocks: BalancingBlock[] = ordered.map((f, i) => {
    const lineHeights = splittableLineHeights(f, args);
    return {
      blockId: `${f.blockId}#${i}`,
      measuredHeight: getBalancingHeight(f, args.measureMap, args.sectPrMarkerBlockIds),
      canBreak: lineHeights !== undefined,
      keepWithNext: false,
      keepTogether: lineHeights === undefined,
      lineHeights,
    };
  });

  if (
    shouldSkipBalancing({
      columnCount,
      columnWidth,
      columnGap,
      availableHeight: remainingHeight,
      contentBlocks,
    })
  ) {
    splitResult?.rollback();
    return null;
  }

  const result = calculateBalancedColumnHeight(
    { columnCount, columnWidth, columnGap, availableHeight: remainingHeight, contentBlocks },
    DEFAULT_BALANCING_CONFIG,
  );

  const columnX = (columnIndex: number): number => getColumnX(balancedGeometry, columnIndex, args.margins.left);

  const colCursors = new Array<number>(columnCount).fill(sectionTopY);
  let maxY = sectionTopY;
  for (let i = 0; i < ordered.length; i++) {
    const f = ordered[i];
    const block = contentBlocks[i];
    const col = result.columnAssignments.get(block.blockId) ?? 0;
    setRecordedColumnIndex(f, col);
    f.x = columnX(col);
    f.y = colCursors[col];
    f.width = columnWidth;
    const breakPoint = result.blockBreakPoints?.get(block.blockId);
    if (breaksIntoNextColumn(breakPoint, col, columnCount)) {
      splitParagraphIntoNextColumn({
        fragment: f,
        fragments,
        breakAfterLine: breakPoint.breakAfterLine,
        measureMap: args.measureMap,
        next: { columnIndex: col + 1, x: columnX(col + 1), y: colCursors[col + 1], width: columnWidth },
      });
      colCursors[col] += breakPoint.heightBeforeBreak;
      colCursors[col + 1] += breakPoint.heightAfterBreak;
      if (colCursors[col] > maxY) maxY = colCursors[col];
      if (colCursors[col + 1] > maxY) maxY = colCursors[col + 1];
      continue;
    }
    colCursors[col] += block.measuredHeight;
    if (colCursors[col] > maxY) maxY = colCursors[col];
  }
  return { maxY };
}
