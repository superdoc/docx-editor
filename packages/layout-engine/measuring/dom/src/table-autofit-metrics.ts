import type {
  BorderSpec,
  ColumnBreakBlock,
  DrawingBlock,
  FieldAnnotationRun,
  FlowBlock,
  ImageBlock,
  MathRun,
  Measure,
  ParagraphBlock,
  ParagraphMeasure,
  PageBreakBlock,
  Run,
  SectionBreakBlock,
  TableBlock,
  TableCell,
} from '@superdoc/contracts';
import { getRenderedTableBorderWidthPx } from '@superdoc/contracts';
import { DEFAULT_FONT_MEASURE_CONTEXT, type FontMeasureContext } from '@superdoc/font-system';
import type { AutoFitRowInput } from './autofit-columns.js';
import type { WorkingTableCellInput, WorkingTableGridInput } from './autofit-normalize.js';
import {
  codePointAt,
  hasCjkBreakOpportunity,
  isCjkBreakOpportunityChar,
  nextCodePointBoundary,
  resolveKinsokuBoundary,
} from './cjk-line-break.js';
import type { FixedLayoutResult } from './fixed-table-columns.js';
import { getMeasuredTextWidth } from './measurementCache.js';
import {
  ensureSurfaceMeasurementCanvas,
  createMeasurementCanvasContext,
  getSurfaceMeasurementRuntime,
  getSurfaceMeasurementRuntimeForCanvas,
  surfaceMeasurementCheckpointIfDue,
} from './measurement-runtime-context.js';
import { memoizedMeasurementInputKey, serializeMeasurementInput } from './measurement-input-key.js';
import { beginProvisionalMetricWatch } from './measurement-runtime-context.js';

const DEFAULT_CELL_PADDING = { top: 0, right: 4, bottom: 0, left: 4 };
const DEFAULT_FIELD_ANNOTATION_FONT_SIZE = 16;
const FIELD_ANNOTATION_PILL_PADDING = 8;
const TABLE_CELL_METRICS_CACHE_SIZE = 2000;
const TABLE_AUTOFIT_RESULT_CACHE_SIZE = 500;
const NO_WRAP_MAX_WIDTH = Number.MAX_SAFE_INTEGER;
const TOKEN_BOUNDARY_PATTERN =
  /[ \t\f\v\-\u00ad\u2010\u2012\u2013\u2014\u200b\u2028\u2029]+|\r\n|\r|\n|\u2028|\u2029/gu;

export type AutoFitMeasureConstraints = {
  maxWidth: number;
  maxHeight?: number;
};

export type AutoFitMeasureBlock = (block: FlowBlock, constraints: AutoFitMeasureConstraints) => Promise<Measure>;

export type TableCellContentMetrics = {
  minWidthPx: number;
  maxWidthPx: number;
};

export type TableCellContentMetricsOptions = {
  maxWidth: number;
  measureBlock: AutoFitMeasureBlock;
  fontContext?: FontMeasureContext;
  layoutEpoch?: number | string;
  identityNeutralCache?: boolean;
};

type NormalizedTableCellContentMetricsOptions = TableCellContentMetricsOptions & {
  fontContext: FontMeasureContext;
};

type TableCellContentBlock =
  | ParagraphBlock
  | ImageBlock
  | DrawingBlock
  | TableBlock
  | SectionBreakBlock
  | PageBreakBlock
  | ColumnBreakBlock;

export type AutoFitTableResultCacheEntry = {
  columnWidths: number[];
  totalWidth: number;
};

export type AutoFitTableResultKeyOptions = {
  maxWidth: number;
  cellMetricKeys: string[];
  fontSignature: string;
  layoutEpoch?: number | string;
  workingInput: WorkingTableGridInput;
  fixedLayout: FixedLayoutResult;
  identityNeutralCache?: boolean;
};

export type TableAutoFitCellMetrics = {
  cellIndex: number;
  span: number;
  preferredWidth?: number;
  minContentWidth: number;
  maxContentWidth: number;
};

export type TableAutoFitRowMetrics = {
  rowIndex: number;
  cells: TableAutoFitCellMetrics[];
};

export type TableAutoFitContentMetricsResult = {
  rowMetrics: TableAutoFitRowMetrics[];
  rows: AutoFitRowInput[];
  cellMetricKeys: string[];
};

type LruEntry<T> = {
  value: T;
};

type TokenFragment = {
  text: string;
  font: string;
  letterSpacing: number;
  horizontalScale: number;
};

class LruCache<T> {
  private readonly cache = new Map<string, LruEntry<T>>();
  private readonly maxSize: number;

  constructor(maxSize: number) {
    this.maxSize = maxSize;
  }

  get(key: string): T | undefined {
    const hit = this.cache.get(key);
    if (!hit) return undefined;
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit.value;
  }

  set(key: string, value: T): void {
    this.cache.set(key, { value });
    this.evictIfNeeded();
  }

  clear(): void {
    this.cache.clear();
  }

  private evictIfNeeded(): void {
    while (this.cache.size > this.maxSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
    }
  }
}

const tableCellMetricsCache = new LruCache<TableCellContentMetrics>(TABLE_CELL_METRICS_CACHE_SIZE);
const autoFitTableResultCache = new LruCache<AutoFitTableResultCacheEntry>(TABLE_AUTOFIT_RESULT_CACHE_SIZE);

let canvasContext: CanvasRenderingContext2D | null = null;

export function clearTableAutoFitMeasurementCaches(): void {
  tableCellMetricsCache.clear();
  autoFitTableResultCache.clear();
}

export function buildTableCellContentMetricsCacheKey(
  cell: TableCell,
  options: Omit<TableCellContentMetricsOptions, 'measureBlock'>,
): string {
  const fontContext = options.fontContext ?? DEFAULT_FONT_MEASURE_CONTEXT;
  const maxWidth = Math.max(1, Math.round(options.maxWidth));
  const fontSignature = fontContext.fontSignature ?? '';
  const layoutEpoch = options.layoutEpoch ?? null;
  const omitObjectIds = options.identityNeutralCache === true;
  return memoizedMeasurementInputKey(
    cell,
    `${maxWidth}\u0000${fontSignature}\u0000${String(layoutEpoch)}\u0000${omitObjectIds ? 1 : 0}`,
    () =>
      serializeMeasurementInput(
        {
          maxWidth,
          fontSignature,
          layoutEpoch,
          attrs: cell.attrs ?? null,
          paragraph: cell.paragraph ?? null,
          blocks: cell.blocks ?? null,
        },
        { omitObjectIds },
      ),
  );
}

export function buildAutoFitTableResultCacheKey(table: TableBlock, options: AutoFitTableResultKeyOptions): string {
  return stableSerialize({
    ...(options.identityNeutralCache === true ? {} : { id: table.id }),
    attrs: table.attrs ?? null,
    columnWidths: table.columnWidths ?? null,
    rowCount: table.rows.length,
    maxWidth: Math.max(1, Math.round(options.maxWidth)),
    fontSignature: options.fontSignature ?? '',
    layoutEpoch: options.layoutEpoch ?? null,
    cellMetricKeys: options.cellMetricKeys,
    workingGrid: {
      layoutMode: options.workingInput.layoutMode,
      gridColumnCount: options.workingInput.gridColumnCount,
      preserveAuthoredGrid: options.workingInput.preserveAuthoredGrid === true,
      preserveAutoGrid: options.workingInput.preserveAutoGrid === true,
      stableAutoGrid: options.workingInput.stableAutoGrid === true,
      preserveExplicitAutoGrid: options.workingInput.preserveExplicitAutoGrid === true,
      autoGridWidthBudget: options.workingInput.autoGridWidthBudget ?? null,
      preferredTableWidth: options.workingInput.preferredTableWidth ?? null,
      preferredColumnWidths: options.workingInput.preferredColumnWidths,
      rows: options.workingInput.rows.map((row) => ({
        logicalColumnCount: row.logicalColumnCount,
        skippedColumns: (row.skippedColumns ?? []).map((column) => ({
          columnIndex: column.columnIndex,
          preferredWidth: column.preferredWidth ?? null,
        })),
        cells: (row.cells as WorkingTableCellInput[]).map((cell) => ({
          startColumn: cell.startColumn,
          span: cell.span ?? 1,
          preferredWidth: cell.preferredWidth ?? null,
        })),
      })),
    },
    fixedLayout: {
      columnWidths: options.fixedLayout.columnWidths,
      totalWidth: options.fixedLayout.totalWidth,
      gridColumnCount: options.fixedLayout.gridColumnCount,
      preferredTableWidth: options.fixedLayout.preferredTableWidth ?? null,
    },
  });
}

export function getCachedAutoFitTableResult(cacheKey: string): AutoFitTableResultCacheEntry | undefined {
  return autoFitTableResultCache.get(cacheKey);
}

export function setCachedAutoFitTableResult(cacheKey: string, result: AutoFitTableResultCacheEntry): void {
  autoFitTableResultCache.set(cacheKey, result);
}

export async function measureTableCellContentMetrics(
  cell: TableCell,
  options: TableCellContentMetricsOptions,
): Promise<TableCellContentMetrics> {
  const fontContext = options.fontContext ?? DEFAULT_FONT_MEASURE_CONTEXT;
  const normalizedOptions: NormalizedTableCellContentMetricsOptions = { ...options, fontContext };
  const cacheKey = buildTableCellContentMetricsCacheKey(cell, normalizedOptions);
  return measureTableCellContentMetricsWithKey(cell, normalizedOptions, cacheKey);
}

async function measureTableCellContentMetricsWithKey(
  cell: TableCell,
  options: NormalizedTableCellContentMetricsOptions,
  cacheKey: string,
  observeCacheOutcome?: (outcome: 'hit' | 'miss') => void,
): Promise<TableCellContentMetrics> {
  const cached = tableCellMetricsCache.get(cacheKey);
  if (cached) {
    observeCacheOutcome?.('hit');
    return cached;
  }
  observeCacheOutcome?.('miss');

  const horizontalInsets = getHorizontalCellInsets(cell);
  const contentBlocks = cell.blocks ?? (cell.paragraph ? [cell.paragraph] : []);

  if (contentBlocks.length === 0) {
    const emptyMetrics = {
      minWidthPx: horizontalInsets,
      maxWidthPx: horizontalInsets,
    };
    tableCellMetricsCache.set(cacheKey, emptyMetrics);
    return emptyMetrics;
  }

  let minContentWidthPx = 0;
  let maxContentWidthPx = 0;

  const consumedProvisionalMetrics = beginProvisionalMetricWatch(options.fontContext);
  for (const block of contentBlocks) {
    const metrics = await measureIntrinsicBlockWidthMetrics(block, options);
    minContentWidthPx = Math.max(minContentWidthPx, metrics.minWidthPx);
    maxContentWidthPx = Math.max(maxContentWidthPx, metrics.maxWidthPx);
  }

  const result = {
    minWidthPx: minContentWidthPx + horizontalInsets,
    maxWidthPx: maxContentWidthPx + horizontalInsets,
  };

  if (!consumedProvisionalMetrics()) tableCellMetricsCache.set(cacheKey, result);
  return result;
}

export async function measureTableAutoFitContentMetrics(
  table: TableBlock,
  workingInput: WorkingTableGridInput,
  fixedLayout: FixedLayoutResult,
  measureBlock: AutoFitMeasureBlock,
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
  observeCellMetricCacheOutcome?: (outcome: 'hit' | 'miss') => void,
  identityNeutralCache = false,
): Promise<TableAutoFitContentMetricsResult> {
  const tableMeasurementBasis = Math.max(1, fixedLayout.totalWidth);
  const cellMetricKeys: string[] = [];

  const rowMetrics = await Promise.all(
    table.rows.map(async (row, rowIndex) => {
      const normalizedRow = workingInput.rows[rowIndex] ?? {};
      const cells = await Promise.all(
        row.cells.map(async (cell, cellIndex) => {
          const normalizedCell = normalizedRow.cells?.[cellIndex];
          const span = normalizedCell?.span ?? cell.colSpan ?? 1;
          const measurementMaxWidth = resolveAutoFitCellMeasurementMaxWidth(
            cell,
            normalizedCell,
            span,
            fixedLayout,
            tableMeasurementBasis,
            workingInput.gridColumnCount,
          );

          const cellMetricKey = buildTableCellContentMetricsCacheKey(cell, {
            maxWidth: measurementMaxWidth,
            fontContext,
            identityNeutralCache,
          });
          cellMetricKeys.push(cellMetricKey);

          const metrics = await measureTableCellContentMetricsWithKey(
            cell,
            {
              maxWidth: measurementMaxWidth,
              measureBlock,
              fontContext,
              identityNeutralCache,
            },
            cellMetricKey,
            observeCellMetricCacheOutcome,
          );

          return {
            cellIndex,
            span,
            preferredWidth: normalizedCell?.preferredWidth,
            minContentWidth: metrics.minWidthPx,
            maxContentWidth: metrics.maxWidthPx,
          };
        }),
      );

      return {
        rowIndex,
        cells,
      };
    }),
  );

  return {
    rowMetrics,
    rows: rowMetrics.map((rowMetrics, rowIndex) => {
      const normalizedRow = workingInput.rows[rowIndex] ?? {};
      return {
        skippedBefore: normalizedRow.skippedBefore ?? [],
        cells: rowMetrics.cells.map((cellMetrics) => ({
          span: cellMetrics.span,
          preferredWidth: cellMetrics.preferredWidth,
          minContentWidth: cellMetrics.minContentWidth,
          maxContentWidth: cellMetrics.maxContentWidth,
        })),
        skippedAfter: normalizedRow.skippedAfter ?? [],
      };
    }),
    cellMetricKeys,
  };
}

async function measureIntrinsicBlockWidthMetrics(
  block: TableCellContentBlock,
  options: NormalizedTableCellContentMetricsOptions,
): Promise<TableCellContentMetrics> {
  if (block.kind === 'paragraph') {
    return measureParagraphIntrinsicWidthMetrics(block, options.measureBlock, options.fontContext);
  }

  if (block.kind === 'table') {
    return measureNestedTableIntrinsicWidthMetrics(block, options);
  }

  if (isControlBlock(block)) {
    return {
      minWidthPx: 0,
      maxWidthPx: 0,
    };
  }

  const intrinsicWidth = getIntrinsicAtomicBlockWidth(block);
  return {
    minWidthPx: intrinsicWidth,
    maxWidthPx: intrinsicWidth,
  };
}

function isControlBlock(
  block: TableCellContentBlock,
): block is Extract<TableCellContentBlock, { kind: 'sectionBreak' | 'pageBreak' | 'columnBreak' }> {
  return block.kind === 'sectionBreak' || block.kind === 'pageBreak' || block.kind === 'columnBreak';
}

async function measureParagraphIntrinsicWidthMetrics(
  paragraph: ParagraphBlock,
  measureBlock: AutoFitMeasureBlock,
  fontContext: FontMeasureContext,
): Promise<TableCellContentMetrics> {
  const maxMeasure = (await measureBlock(paragraph, {
    maxWidth: NO_WRAP_MAX_WIDTH,
    maxHeight: Infinity,
  })) as ParagraphMeasure;

  const maxLineWidth = maxMeasure.lines.reduce((widest, line) => Math.max(widest, line.width), 0);
  const minTokenWidth = await measureParagraphMinTokenWidth(paragraph, fontContext);

  return {
    minWidthPx: minTokenWidth,
    maxWidthPx: maxLineWidth,
  };
}

async function measureNestedTableIntrinsicWidthMetrics(
  table: TableBlock,
  options: NormalizedTableCellContentMetricsOptions,
): Promise<TableCellContentMetrics> {
  const nestedMeasure = await options.measureBlock(table, {
    maxWidth: Math.max(1, options.maxWidth),
    maxHeight: Infinity,
  });

  if (nestedMeasure.kind !== 'table') {
    return { minWidthPx: 0, maxWidthPx: 0 };
  }

  return {
    minWidthPx: nestedMeasure.totalWidth,
    maxWidthPx: nestedMeasure.totalWidth,
  };
}

async function measureParagraphMinTokenWidth(
  paragraph: ParagraphBlock,
  fontContext: FontMeasureContext,
): Promise<number> {
  let widestToken = 0;
  let currentTokenFragments: TokenFragment[] = [];
  let currentTokenStart: number | undefined;
  let currentTokenEnd: number | undefined;
  let paragraphOffset = 0;

  const flushToken = async (): Promise<void> => {
    const checkpoint = surfaceMeasurementCheckpointIfDue(fontContext);
    if (checkpoint) await checkpoint;
    const inlineAdvance =
      currentTokenStart === undefined || currentTokenEnd === undefined
        ? 0
        : inlineBoxAdvanceForRange(paragraph, currentTokenStart, currentTokenEnd);
    widestToken = Math.max(
      widestToken,
      (await measureTokenFragments(currentTokenFragments, fontContext)) + inlineAdvance,
    );
    currentTokenFragments = [];
    currentTokenStart = undefined;
    currentTokenEnd = undefined;
  };

  for (const run of paragraph.runs) {
    if (isExplicitLineBreakRun(run)) {
      await flushToken();
      paragraphOffset += 1;
      continue;
    }

    if (isTextLikeRun(run)) {
      if ('vanish' in run && run.vanish === true) {
        paragraphOffset += run.text.length;
        continue;
      }

      await accumulateTextRunMinTokenWidth(
        run,
        (fragment, from, to) => {
          currentTokenFragments.push(fragment);
          currentTokenStart ??= paragraphOffset + from;
          currentTokenEnd = paragraphOffset + to;
        },
        flushToken,
        fontContext,
      );
      paragraphOffset += run.text.length;
      continue;
    }

    await flushToken();

    const inlineAdvance = inlineBoxAdvanceForRange(paragraph, paragraphOffset, paragraphOffset + 1);
    if (run.kind === 'image') {
      widestToken = Math.max(widestToken, (run.width ?? 0) + inlineAdvance);
      paragraphOffset += 1;
      continue;
    }

    if (run.kind === 'fieldAnnotation') {
      widestToken = Math.max(widestToken, measureFieldAnnotationWidth(run, fontContext) + inlineAdvance);
      paragraphOffset += 1;
      continue;
    }

    if (run.kind === 'math') {
      widestToken = Math.max(widestToken, ((run as MathRun).width ?? 0) + inlineAdvance);
    }
    paragraphOffset += 1;
  }

  await flushToken();
  return widestToken;
}

const inlineBoxAdvanceForRange = (paragraph: ParagraphBlock, from: number, to: number): number =>
  (paragraph.inlineBoxes ?? []).reduce((advance, box) => {
    if (box.from >= to || box.to <= from) return advance;
    return (
      advance +
      box.layout.paddingInlineStart +
      box.layout.paddingInlineEnd +
      box.layout.borderWidth * 2 +
      (box.from >= from ? box.layout.gapBefore : 0) +
      (box.to <= to ? box.layout.gapAfter : 0)
    );
  }, 0);

async function accumulateTextRunMinTokenWidth(
  run: Extract<Run, { text: string }>,
  appendTokenPiece: (fragment: TokenFragment, from: number, to: number) => void,
  flushToken: () => Promise<void>,
  fontContext: FontMeasureContext,
): Promise<void> {
  const font = buildFontString(run, fontContext);
  let cursor = 0;

  for (const boundary of run.text.matchAll(TOKEN_BOUNDARY_PATTERN)) {
    const boundaryStart = boundary.index ?? cursor;
    if (boundaryStart > cursor) {
      appendTokenPiece(buildTextRunTokenFragment(run, cursor, boundaryStart, font), cursor, boundaryStart);
    }
    await flushToken();
    cursor = boundaryStart + boundary[0].length;
  }

  if (cursor < run.text.length) {
    appendTokenPiece(buildTextRunTokenFragment(run, cursor, run.text.length, font), cursor, run.text.length);
  }
}

function buildTextRunTokenFragment(
  run: Extract<Run, { text: string }>,
  start: number,
  end: number,
  font: string,
): TokenFragment {
  const token = run.text.slice(start, end);
  return {
    text: applyTextTransform(token, run, start),
    font,
    letterSpacing: getLetterSpacing(run),
    horizontalScale: getHorizontalScale(run),
  };
}

async function measureTokenFragments(fragments: TokenFragment[], fontContext: FontMeasureContext): Promise<number> {
  if (fragments.length === 0) {
    return 0;
  }

  const mergedFragments: TokenFragment[] = [];

  for (const fragment of fragments) {
    const previous = mergedFragments[mergedFragments.length - 1];
    if (
      previous &&
      previous.font === fragment.font &&
      previous.letterSpacing === fragment.letterSpacing &&
      previous.horizontalScale === fragment.horizontalScale
    ) {
      previous.text += fragment.text;
      continue;
    }

    mergedFragments.push({ ...fragment });
  }

  const ctx = getCanvasContext(fontContext);
  const containsCjk = mergedFragments.some(
    (fragment) => hasCjkBreakOpportunity(fragment.text) || isCjkBreakOpportunityChar(fragment.text),
  );
  if (!containsCjk) {
    let width = 0;
    for (const fragment of mergedFragments) {
      width +=
        measureCachedTextWidth(fragment.text, fragment.font, fragment.letterSpacing, ctx) * fragment.horizontalScale;
    }
    return width;
  }

  const text = mergedFragments.map((fragment) => fragment.text).join('');
  let widestBreakUnit = 0;
  let rangeStart = 0;
  let fragmentIndex = 0;
  let fragmentStart = 0;

  while (rangeStart < text.length) {
    const checkpoint = surfaceMeasurementCheckpointIfDue(fontContext);
    if (checkpoint) await checkpoint;
    let greedyEnd = nextCodePointBoundary(text, rangeStart);
    if (!isCjkBreakOpportunityChar(codePointAt(text, rangeStart))) {
      while (greedyEnd < text.length && !isCjkBreakOpportunityChar(codePointAt(text, greedyEnd))) {
        greedyEnd = nextCodePointBoundary(text, greedyEnd);
      }
    }

    const rangeEnd = resolveKinsokuBoundary(text, rangeStart, greedyEnd);
    while (
      fragmentIndex < mergedFragments.length &&
      fragmentStart + mergedFragments[fragmentIndex].text.length <= rangeStart
    ) {
      fragmentStart += mergedFragments[fragmentIndex].text.length;
      fragmentIndex += 1;
    }
    widestBreakUnit = Math.max(
      widestBreakUnit,
      measureTokenFragmentRange(mergedFragments, rangeStart, rangeEnd, ctx, fragmentIndex, fragmentStart),
    );
    rangeStart = rangeEnd;
  }

  return widestBreakUnit;
}

function measureTokenFragmentRange(
  fragments: TokenFragment[],
  rangeStart: number,
  rangeEnd: number,
  ctx: CanvasRenderingContext2D,
  initialFragmentIndex = 0,
  initialFragmentStart = 0,
): number {
  let width = 0;
  let fragmentIndex = initialFragmentIndex;
  let fragmentStart = initialFragmentStart;

  while (fragmentIndex < fragments.length && fragmentStart < rangeEnd) {
    const fragment = fragments[fragmentIndex];
    const fragmentEnd = fragmentStart + fragment.text.length;
    const overlapStart = Math.max(rangeStart, fragmentStart);
    const overlapEnd = Math.min(rangeEnd, fragmentEnd);
    if (overlapEnd > overlapStart) {
      const text = fragment.text.slice(overlapStart - fragmentStart, overlapEnd - fragmentStart);
      width += measureCachedTextWidth(text, fragment.font, fragment.letterSpacing, ctx) * fragment.horizontalScale;
    }
    fragmentStart = fragmentEnd;
    fragmentIndex += 1;
  }

  return width;
}

function getIntrinsicAtomicBlockWidth(block: ImageBlock | DrawingBlock): number {
  if (block.kind === 'image') {
    return block.width ?? 0;
  }

  if (block.drawingKind === 'image') {
    return block.width ?? 0;
  }

  if (block.drawingKind === 'shapeGroup') {
    return block.size?.width ?? block.geometry.width;
  }

  return block.geometry.width;
}

function resolveAutoFitCellMeasurementMaxWidth(
  cell: TableCell,
  normalizedCell:
    | {
        startColumn?: number;
        span?: number;
        preferredWidth?: number;
      }
    | undefined,
  span: number,
  fixedLayout: FixedLayoutResult,
  tableWidthBasis: number,
  gridColumnCount: number,
): number {
  const fixedPassOuterWidth = resolveFixedPassCellOuterWidth(normalizedCell, span, fixedLayout);
  const outerWidth =
    fixedPassOuterWidth ??
    normalizedCell?.preferredWidth ??
    Math.max(1, tableWidthBasis * (Math.max(1, span) / Math.max(1, gridColumnCount || span || 1)));
  const padding = cell.attrs?.padding ?? DEFAULT_CELL_PADDING;
  const leftPadding = padding.left ?? DEFAULT_CELL_PADDING.left;
  const rightPadding = padding.right ?? DEFAULT_CELL_PADDING.right;
  const leftBorder = getCellBorderWidthPx(cell.attrs?.borders?.left);
  const rightBorder = getCellBorderWidthPx(cell.attrs?.borders?.right);
  return Math.max(1, outerWidth - leftPadding - rightPadding - leftBorder - rightBorder);
}

function resolveFixedPassCellOuterWidth(
  normalizedCell:
    | {
        startColumn?: number;
        span?: number;
      }
    | undefined,
  fallbackSpan: number,
  fixedLayout: FixedLayoutResult,
): number | undefined {
  if (normalizedCell?.startColumn == null) {
    return undefined;
  }

  const span = Math.max(1, normalizedCell.span ?? fallbackSpan);
  let width = 0;
  for (let offset = 0; offset < span; offset++) {
    width += fixedLayout.columnWidths[normalizedCell.startColumn + offset] ?? 0;
  }

  return width > 0 ? width : undefined;
}

function getHorizontalCellInsets(cell: TableCell): number {
  const padding = cell.attrs?.padding ?? DEFAULT_CELL_PADDING;
  const leftPadding = padding.left ?? DEFAULT_CELL_PADDING.left;
  const rightPadding = padding.right ?? DEFAULT_CELL_PADDING.right;
  const leftBorder = getCellBorderWidthPx(cell.attrs?.borders?.left);
  const rightBorder = getCellBorderWidthPx(cell.attrs?.borders?.right);

  return leftPadding + rightPadding + leftBorder + rightBorder;
}

function getCellBorderWidthPx(border: BorderSpec | undefined): number {
  if (!border || border.style === 'none') {
    return 0;
  }

  return getRenderedTableBorderWidthPx(border);
}

function getCanvasContext(fontContext?: FontMeasureContext): CanvasRenderingContext2D {
  const runtime = getSurfaceMeasurementRuntime(fontContext);
  if (runtime) return ensureSurfaceMeasurementCanvas(runtime);
  canvasContext ??= createMeasurementCanvasContext();

  return canvasContext;
}

function measureCachedTextWidth(
  text: string,
  font: string,
  letterSpacing: number,
  context: CanvasRenderingContext2D,
): number {
  context.fontKerning = 'none';
  const runtime = getSurfaceMeasurementRuntimeForCanvas(context);
  return runtime
    ? runtime.textWidths.measure(text, font, letterSpacing, context)
    : getMeasuredTextWidth(text, font, letterSpacing, context);
}

function buildFontString(
  run: {
    fontFamily?: string;
    fontSize?: number | string;
    bold?: boolean;
    italic?: boolean;
    smallCaps?: boolean;
  },
  fontContext: FontMeasureContext,
): string {
  const parts: string[] = [];
  if (run.italic) parts.push('italic');
  if (run.bold) parts.push('bold');
  if (run.smallCaps) parts.push('small-caps');
  parts.push(`${normalizeFontSize(run.fontSize)}px`);
  const face = {
    weight: run.bold ? ('700' as const) : ('400' as const),
    style: run.italic ? ('italic' as const) : ('normal' as const),
  };
  const physicalFamily = normalizeFontFamily(fontContext.resolvePhysical(normalizeFontFamily(run.fontFamily), face));
  parts.push(physicalFamily);
  return parts.join(' ');
}

function applyTextTransform(text: string, run: { textTransform?: string; text?: string }, startOffset = 0): string {
  const transform = run.textTransform;
  if (!text || !transform || transform === 'none') return text;
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform === 'capitalize') {
    return capitalizeText(text, run.text ?? text, startOffset);
  }
  return text;
}

function capitalizeText(text: string, fullText: string, startOffset: number): string {
  let result = '';
  for (let index = 0; index < text.length; index++) {
    const absoluteIndex = startOffset + index;
    const currentChar = text[index];
    const previousChar = absoluteIndex > 0 ? fullText[absoluteIndex - 1] : '';
    result += isWordCharacter(currentChar) && !isWordCharacter(previousChar) ? currentChar.toUpperCase() : currentChar;
  }
  return result;
}

function measureFieldAnnotationWidth(run: FieldAnnotationRun, fontContext: FontMeasureContext): number {
  const fontSize =
    typeof run.fontSize === 'number'
      ? run.fontSize
      : typeof run.fontSize === 'string'
        ? parseFloat(run.fontSize) || DEFAULT_FIELD_ANNOTATION_FONT_SIZE
        : DEFAULT_FIELD_ANNOTATION_FONT_SIZE;
  const fontFamily = normalizeFontFamily(run.fontFamily ?? 'Arial');
  const font = buildFontString(
    {
      fontFamily,
      fontSize,
      bold: run.bold,
      italic: run.italic,
    },
    fontContext,
  );
  const displayText = applyTextTransform(run.displayLabel || '', {
    text: run.displayLabel || '',
  });
  const context = getCanvasContext(fontContext);
  const textWidth = measureCachedTextWidth(displayText, font, 0, context);
  const horizontalPadding = run.highlighted === false ? 0 : FIELD_ANNOTATION_PILL_PADDING;
  return textWidth + horizontalPadding;
}

function isExplicitLineBreakRun(run: Run): boolean {
  return run.kind === 'lineBreak' || (run.kind === 'break' && run.breakType === 'line');
}

function isTextLikeRun(run: Run): run is Extract<Run, { text: string }> {
  return 'text' in run && typeof run.text === 'string';
}

function getLetterSpacing(run: Extract<Run, { text: string }>): number {
  return 'letterSpacing' in run && typeof run.letterSpacing === 'number' ? run.letterSpacing : 0;
}

function getHorizontalScale(run: Extract<Run, { text: string }>): number {
  if (!('horizontalScale' in run)) return 1;
  const value = run.horizontalScale;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 1;
}

function normalizeFontSize(value: number | string | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return 12;
}

function normalizeFontFamily(value: string | undefined): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : 'Arial';
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`).join(',')}}`;
}

function isWordCharacter(value: string): boolean {
  return /[A-Za-z0-9]/.test(value);
}
