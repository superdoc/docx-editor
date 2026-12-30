import { paintedOrphanVariationSelectorRuns } from '@superdoc/common/helpers/orphan-variation-selectors';
import {
  isPageBreakDeletionAnchorRun,
  Engines,
  getTableCellTextDirection,
  isFinalDeletedTableRow,
  type FlowBlock,
  type ParagraphBlock,
  type ParagraphSpacing,
  type ParagraphIndent,
  type ImageBlock,
  type ListBlock,
  type Measure,
  type Line,
  type LineSegment,
  type InlineBoxSpan,
  type LineInlineBox,
  type LineInlineImageAlignment,
  type ParagraphMeasure,
  type ImageMeasure,
  type TableBlock,
  type TableMeasure,
  type TableRowMeasure,
  type TableCellMeasure,
  type TableCell,
  type ListMeasure,
  type Run,
  type TextRun,
  type TabRun,
  type ImageRun,
  type LineBreakRun,
  type FieldAnnotationRun,
  type TabStop,
  type DrawingBlock,
  type DrawingMeasure,
  type DrawingGeometry,
  type TextboxContentMeasure,
  type TextboxContentBlock,
  type ShapeTextLayout,
  type DropCapDescriptor,
  type DropCapRun,
  type CellBorders,
  type BorderSpec,
  type TableBorders,
  type TableBorderValue,
  EMPTY_SDT_PLACEHOLDER_TEXT,
  effectiveTableCellSpacing,
  isTableCellVectorOverlay,
  expandRunsForInlineNewlines,
  isEmptySdtPlaceholderRun,
  isShapeTextBaselineWarp,
  isShapeTextSingleBandEnvelopeWarp,
  LeaderDecoration,
  resolveAnchoredGraphicY,
  resolveBaseFontSizeForVerticalText,
  resolveShapeTextContentMeasureWidth,
  getParagraphInlineDirection,
  sliceRunsForLine,
} from '@superdoc/contracts';
import type { WordParagraphLayoutOutput } from '@superdoc/word-layout';
import {
  LIST_MARKER_GAP,
  MIN_MARKER_GUTTER,
  DEFAULT_LIST_INDENT_BASE_PX as DEFAULT_LIST_INDENT_BASE,
  DEFAULT_LIST_INDENT_STEP_PX as DEFAULT_LIST_INDENT_STEP,
  DEFAULT_LIST_HANGING_PX as DEFAULT_LIST_HANGING,
} from '@superdoc/common/layout-constants';
import { resolveListTextStartPx, type MinimalMarker } from '@superdoc/common/list-marker-utils';
import { normalizeSymbolFontText } from '@superdoc/common/list-numbering';
import { calculateRotatedBounds, normalizeRotation } from '@superdoc/geometry-utils';
import { toCssFontFamily } from '@superdoc/font-utils';
import {
  DEFAULT_FONT_MEASURE_CONTEXT,
  type FaceKey,
  type FontMeasureCapabilities,
  type FontMeasureContext,
  type FontMeasureFace,
} from '@superdoc/font-system';
export { installNodeCanvasPolyfill } from './setup.js';
import {
  clearMeasurementCache,
  getMeasuredTextWidth,
  setCacheSize,
  type TextWidthCacheStats,
} from './measurementCache.js';
import {
  firstBreakUnit,
  hasCjkBreakOpportunity,
  KINSOKU_FORBIDDEN_LINE_START,
  nextCodePointBoundary,
  resolveKinsokuBoundary,
} from './cjk-line-break.js';
import { collectCjkJustificationBoundaries } from './cjk-justification.js';
import {
  getCalibratedBodyEmptyLine,
  getFontMetrics,
  clearFontMetricsCache,
  type FontInfo,
  type FontMetricsResult,
} from './fontMetricsCache.js';
import {
  composedNaturalLineHeight,
  extendFontLineMetricEnvelope,
  type FontLineMetricEnvelope,
} from './line-metric-composition.js';
import {
  bindSurfaceMeasurementPass,
  clearSurfaceMeasurementGeneration,
  createSurfaceMeasurementRuntimeState,
  createMeasurementCanvasContext,
  disposeSurfaceMeasurementRuntime,
  ensureSurfaceMeasurementCanvas,
  beginProvisionalMetricWatch,
  getSurfaceMeasurementRuntime,
  getSurfaceMeasurementRuntimeForCanvas,
  surfaceMeasurementCheckpointIfDue,
  unbindSurfaceMeasurementPass,
  type SurfaceMeasurementExecutionControl,
} from './measurement-runtime-context.js';
import { DomMeasurementInfrastructureError } from './measurement-infrastructure-error.js';
import { createTabularDigitProbe, type TabularDigitProbe } from './tabular-digits.js';
import {
  clearTableCellBlockMeasureCache,
  measureTableCellBlocks,
  type TableCellBlockMeasureCacheOutcome,
} from './table-cell-block-measure-cache.js';
import {
  createTableMeasurementOwner,
  clearRetainedTableMeasurements,
  createTableRowMeasurementOwner,
  certifyTableMeasurementCell,
  prepareTableMeasurementCell,
  finishTableRowMeasurementOwner,
  readRetainedTableMeasurement,
  prepareRetainedTableRows,
  prepareBoundedTableRows,
  readRetainedTableRow,
  recordTableRowGeometry,
  recordTableMeasurementOwner,
  recordTableMeasurementClosure,
  type RetainedTableMeasurement,
} from './retained-table-measurement.js';
import { computeAutoFitColumnWidths } from './autofit-columns.js';
import { buildAutoFitWorkingGridInput, type WorkingTableGridInput } from './autofit-normalize.js';
import { computeFixedTableColumnWidths } from './fixed-table-columns.js';
import type { FixedLayoutResult } from './fixed-table-columns.js';
import {
  type AutoFitMeasureBlock,
  buildAutoFitTableResultCacheKey,
  clearTableAutoFitMeasurementCaches,
  getCachedAutoFitTableResult,
  type TableAutoFitContentMetricsResult,
  measureTableAutoFitContentMetrics,
  setCachedAutoFitTableResult,
} from './table-autofit-metrics.js';

export { clearFontMetricsCache };
export { getCalibratedNaturalSingleLine } from './fontMetricsCache.js';
export { clearTableAutoFitMeasurementCaches };
export {
  alignToCodePointBoundary,
  codePointAt,
  firstBreakUnit,
  hasCjkBreakOpportunity,
  isCjkBreakOpportunityChar,
  KINSOKU_FORBIDDEN_LINE_END,
  KINSOKU_FORBIDDEN_LINE_START,
  nextCodePointBoundary,
  resolveKinsokuBoundary,
} from './cjk-line-break.js';
export { collectCjkJustificationBoundaries } from './cjk-justification.js';

export function clearTextMeasurementCaches(): void {
  clearMeasurementCache();
  clearFontMetricsCache();
  clearTableAutoFitMeasurementCaches();
  clearTableCellBlockMeasureCache();
  clearRetainedTableMeasurements();
  canvasContext = null;
}

const { computeTabStops } = Engines;

type MeasurementMode = 'browser' | 'deterministic';

type MeasurementConfig = {
  mode: MeasurementMode;
  fonts: {
    deterministicFamily: string;
    fallbackStack: string[];
  };
  cacheSize: number;
};

const measurementConfig: MeasurementConfig = {
  mode: 'browser',
  fonts: {
    deterministicFamily: 'Noto Sans',
    fallbackStack: ['Noto Sans', 'Arial', 'sans-serif'],
  },
  cacheSize: 5000,
};

export function configureMeasurement(options: Partial<MeasurementConfig>): void {
  if (options.mode) {
    measurementConfig.mode = options.mode;
  }
  if (options.fonts) {
    measurementConfig.fonts = {
      ...measurementConfig.fonts,
      ...options.fonts,
    };
  }
  if (typeof options.cacheSize === 'number' && Number.isFinite(options.cacheSize) && options.cacheSize > 0) {
    measurementConfig.cacheSize = options.cacheSize;
    setCacheSize(options.cacheSize);
  }
}

export { clearMeasurementCache };

const WORD_GLYPH_ADVANCE_SCALE_BY_FAMILY = new Map<string, number>([
  ['aptos', 1.0016],
  ['aptos display', 1.0016],
]);

function resolveWordGlyphAdvanceScale(fontFamily: string | undefined, text: string): number {
  if (!fontFamily || !/\S/u.test(text)) return 1;
  const primaryFamily = fontFamily
    .split(',')[0]
    ?.trim()
    .replace(/^['"]|['"]$/g, '')
    .toLowerCase();
  return WORD_GLYPH_ADVANCE_SCALE_BY_FAMILY.get(primaryFamily) ?? 1;
}

export type DomMeasurementExecutionControl = SurfaceMeasurementExecutionControl;

export interface DomMeasurementPass {
  readonly fontCapabilities: FontMeasureCapabilities;
  measureBlock(block: FlowBlock, constraints: number | MeasureConstraints): Promise<Measure>;
  snapshotStats(): TextWidthCacheStats;
  finish(): TextWidthCacheStats;
}

export interface DomMeasurementRuntime {
  beginPass(fontContext: FontMeasureContext, execution?: DomMeasurementExecutionControl): DomMeasurementPass;
  clearForFontGeneration(fontSignature: string): void;
  snapshotStats(): TextWidthCacheStats;
  dispose(): void;
}

export interface DomMeasurementRuntimeOptions {
  createCanvasContext?: () => CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  flushTextMetrics?: () => Promise<void> | null;
  canMeasureSynchronously?: (font: string) => boolean;
  provisionalTextMetrics?: () => number;
  maxTextEntries?: number;
  maxEstimatedTextBytes?: number;
}

const createCanvasContext = createMeasurementCanvasContext;

function statsDelta(current: TextWidthCacheStats, baseline: TextWidthCacheStats): TextWidthCacheStats {
  return {
    requests: current.requests - baseline.requests,
    hits: current.hits - baseline.hits,
    misses: current.misses - baseline.misses,
    evictions: current.evictions - baseline.evictions,
    intrinsicMeasureCalls: current.intrinsicMeasureCalls - baseline.intrinsicMeasureCalls,
    intrinsicMeasureMs: current.intrinsicMeasureMs - baseline.intrinsicMeasureMs,
    lookupMs: current.lookupMs - baseline.lookupMs,
    keyCharacters: current.keyCharacters - baseline.keyCharacters,
    residentEntries: current.residentEntries,
    estimatedResidentBytes: current.estimatedResidentBytes,
  };
}

const measurementCheckpointIfDue = surfaceMeasurementCheckpointIfDue;
const WORD_BOUNDARIES_PER_MEASUREMENT_CHECKPOINT = 8;

export function createDomMeasurementRuntime(options: DomMeasurementRuntimeOptions = {}): DomMeasurementRuntime {
  const nativeFontNamespace = options.flushTextMetrics ? `|native-surface:${++nativeMetricRuntime}` : '';
  const state = createSurfaceMeasurementRuntimeState({
    createCanvasContext: options.createCanvasContext,
    maxTextEntries: options.maxTextEntries ?? 50_000,
    maxEstimatedTextBytes: options.maxEstimatedTextBytes ?? 16 * 1024 * 1024,
    provisionalMetrics: options.provisionalTextMetrics,
    requiresMetricSettlement: options.flushTextMetrics !== undefined,
  });

  return {
    beginPass(fontContext, execution) {
      if (state.disposed) throw new DomMeasurementInfrastructureError('DomMeasurementRuntime has been disposed');
      if (state.activePass) {
        throw new DomMeasurementInfrastructureError('DomMeasurementRuntime already has an active pass');
      }
      if (state.fontSignature !== fontContext.fontSignature) {
        clearSurfaceMeasurementGeneration(state, fontContext.fontSignature);
      }
      let passFontContext: FontMeasureContext = Object.freeze({
        fontSignature:
          options.flushTextMetrics && !options.provisionalTextMetrics
            ? `${fontContext.fontSignature}${nativeFontNamespace}|native:${++nativeMetricAttempt}`
            : `${fontContext.fontSignature}${nativeFontNamespace}`,
        resolvePhysical: fontContext.resolvePhysical,
        ...(fontContext.resolveNaturalLineMultiplier
          ? { resolveNaturalLineMultiplier: fontContext.resolveNaturalLineMultiplier }
          : {}),
      });
      bindSurfaceMeasurementPass(state, passFontContext, execution);
      const baseline = state.textWidths.snapshotStats();
      let finished = false;
      let digitProbe: TabularDigitProbe | undefined;
      const fontCapabilities: FontMeasureCapabilities = Object.freeze({
        hasTabularDigits: (face: FontMeasureFace) => {
          digitProbe ??= createTabularDigitProbe(ensureSurfaceMeasurementCanvas(state));
          const { font } = buildFontString(
            {
              fontFamily: face.family,
              fontSize: face.sizePx,
              bold: face.weight === '700',
              italic: face.style === 'italic',
            },
            passFontContext,
          );
          if (options.canMeasureSynchronously?.(font) === false) return false;
          return digitProbe.hasTabularDigits(font);
        },
      });
      const snapshot = (): TextWidthCacheStats => statsDelta(state.textWidths.snapshotStats(), baseline);
      const measure = async (block: FlowBlock, constraints: number | MeasureConstraints): Promise<Measure> => {
        for (let attempt = 0; attempt < 64; attempt += 1) {
          if (finished) throw new DomMeasurementInfrastructureError('DomMeasurementPass has finished');
          state.execution?.throwIfAborted?.();
          const authority = { settled: false };
          state.measurementAttempt = authority;
          try {
            const result = await measureBlock(block, constraints, passFontContext);
            const pending = options.flushTextMetrics?.();
            if (!pending) {
              state.execution?.throwIfAborted?.();
              authority.settled = true;
              return result;
            }
            await pending;
            state.execution?.throwIfAborted?.();
          } finally {
            if (state.measurementAttempt === authority) state.measurementAttempt = null;
          }
          if (state.provisionalMetrics) state.textWidths.clearProvisional();
          else state.textWidths.clear(false);
          if (!options.provisionalTextMetrics) {
            unbindSurfaceMeasurementPass(state, passFontContext);
            passFontContext = Object.freeze({
              ...fontContext,
              fontSignature: `${fontContext.fontSignature}${nativeFontNamespace}|native:${++nativeMetricAttempt}`,
            });
            bindSurfaceMeasurementPass(state, passFontContext, execution);
          }
          state.fontMetrics.clear();
          digitProbe = undefined;
        }
        throw new DomMeasurementInfrastructureError('Native text metrics did not converge');
      };
      let tail: Promise<unknown> = Promise.resolve();
      return {
        fontCapabilities,
        measureBlock: (block, constraints) => {
          if (!options.flushTextMetrics) return measure(block, constraints);
          const result = tail.then(() => measure(block, constraints));
          tail = result.catch(() => {});
          return result;
        },
        snapshotStats: snapshot,
        finish: () => {
          if (finished) return snapshot();
          finished = true;
          unbindSurfaceMeasurementPass(state, passFontContext);
          return snapshot();
        },
      };
    },
    clearForFontGeneration(fontSignature) {
      if (state.disposed) throw new DomMeasurementInfrastructureError('DomMeasurementRuntime has been disposed');
      if (state.activePass) {
        throw new DomMeasurementInfrastructureError('Cannot change font generation during an active measurement pass');
      }
      if (state.fontSignature !== fontSignature) clearSurfaceMeasurementGeneration(state, fontSignature);
    },
    snapshotStats: () => state.textWidths.snapshotStats(),
    dispose() {
      disposeSurfaceMeasurementRuntime(state);
    },
  };
}

let nativeMetricRuntime = 0;
let nativeMetricAttempt = 0;

let canvasContext: CanvasRenderingContext2D | null = null;

export const TABLE_MEASUREMENT_PHASES = [
  'grid-normalization',
  'fixed-column-resolution',
  'autofit-content-metrics',
  'autofit-column-solve',
  'cell-block-measurement',
  'row-measure-assembly',
  'row-height-resolution',
  'other',
] as const;

export type TableMeasurementPhase = (typeof TABLE_MEASUREMENT_PHASES)[number];
export type TableMeasurementMode = 'fixed' | 'stable-auto-grid' | 'full-autofit';

export interface TableMeasurementObservation {
  depth: number;
  cacheIdentity: 'strict' | 'content';
  mode: TableMeasurementMode;
  totalWallMs: number;
  reconciliationDeltaMs: number;
  phases: Record<TableMeasurementPhase, number>;
  rowCount: number;
  measuredRowCount: number;
  reusedGrid: boolean;
  cellCount: number;
  nestedBlockCount: number;
  cellBlockCache: Record<TableCellBlockMeasureCacheOutcome, number>;
  autoFitCellMetricCache: { hits: number; misses: number };
  autoFitTableResultCache: { hits: number; misses: number };
}

export interface TableMeasurementTraceContext {
  depth: number;
  cacheIdentity: 'strict' | 'content';
  observer: (observation: TableMeasurementObservation) => void;
}

export type MeasureConstraints = {
  maxWidth: number;
  maxHeight?: number;
  retainedTable?: RetainedTableMeasurement;
  tableMeasurementTrace?: TableMeasurementTraceContext;
  emptyParagraphLineMetrics?: 'body' | 'headerFooter';
};

const DEFAULT_TAB_INTERVAL_TWIPS = 720;
const TWIPS_PER_INCH = 1440;
const PX_PER_INCH = 96;
const TWIPS_PER_PX = TWIPS_PER_INCH / PX_PER_INCH;
const _PX_PER_PT = 96 / 72;
const twipsToPx = (twips: number): number => twips / TWIPS_PER_PX;
const pxToTwips = (px: number): number => Math.round(px * TWIPS_PER_PX);

export { getCellSpacingPx } from '@superdoc/contracts';
import { getCellSpacingPx, getRenderedTableBorderWidthPx } from '@superdoc/contracts';

function getTableBorderWidthPx(value: TableBorderValue | null | undefined): number {
  if (value == null) return 0;
  if (typeof value === 'object' && 'none' in value && value.none) return 0;
  const raw = value as { style?: BorderSpec['style']; width?: number; size?: number };
  const w = typeof raw.width === 'number' ? raw.width : typeof raw.size === 'number' ? raw.size : 1;
  return getRenderedTableBorderWidthPx({ style: raw.style, width: w }, 1);
}

function getTableBorderWidths(borders: TableBorders | null | undefined): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  const top = getTableBorderWidthPx(borders?.top);
  const right = getTableBorderWidthPx(borders?.right);
  const bottom = getTableBorderWidthPx(borders?.bottom);
  const left = getTableBorderWidthPx(borders?.left);
  return { top, right, bottom, left };
}

type TableCellBorderInsets = { top: number; right: number; bottom: number; left: number };

const borderSpecsMatch = (left?: BorderSpec, right?: BorderSpec): boolean =>
  left?.style === right?.style && left?.width === right?.width && left?.color === right?.color;

const uniformDoubleRing = (borders: CellBorders | undefined): BorderSpec | undefined => {
  const first = borders?.top;
  if (!first || first.style !== 'double') return undefined;
  return [borders?.right, borders?.bottom, borders?.left].every((border) => borderSpecsMatch(first, border))
    ? first
    : undefined;
};

const cellBorderWidthPx = (border: BorderSpec | undefined): number =>
  border ? getRenderedTableBorderWidthPx(border, 1) : 0;

const hasExplicitCellBorders = (borders: CellBorders | undefined): borders is CellBorders =>
  Boolean(
    borders &&
    (borders.top !== undefined ||
      borders.right !== undefined ||
      borders.bottom !== undefined ||
      borders.left !== undefined),
  );

const inheritedBorderWidthPx = (border: BorderSpec | undefined, fallback: TableBorderValue | undefined): number =>
  border !== undefined ? cellBorderWidthPx(border) : getTableBorderWidthPx(fallback);

export function getTableCellBorderInsets(params: {
  cellBorders?: CellBorders;
  aboveCellBorders?: CellBorders;
  leftCellBorders?: CellBorders;
  tableBorders?: TableBorders;
  rowIndex: number;
  rowSpan: number;
  rowCount: number;
  gridColumnStart: number;
  colSpan: number;
  gridColumnCount: number;
  cellSpacingPx: number;
}): TableCellBorderInsets {
  const {
    cellBorders,
    aboveCellBorders,
    leftCellBorders,
    tableBorders,
    rowIndex,
    rowSpan,
    rowCount,
    gridColumnStart,
    colSpan,
    gridColumnCount,
    cellSpacingPx,
  } = params;
  const touchesTop = rowIndex === 0;
  const touchesBottom = rowIndex + rowSpan >= rowCount;
  const touchesLeft = gridColumnStart === 0;
  const touchesRight = gridColumnStart + colSpan >= gridColumnCount;
  const ring = uniformDoubleRing(cellBorders);
  const hasBordersAttribute = cellBorders !== undefined;
  const hasExplicitBorders = hasExplicitCellBorders(cellBorders);

  if (cellSpacingPx > 0) {
    if (hasBordersAttribute && !hasExplicitBorders) {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }

    if (!tableBorders) {
      return {
        top: cellBorderWidthPx(cellBorders?.top),
        right: cellBorderWidthPx(cellBorders?.right),
        bottom: cellBorderWidthPx(cellBorders?.bottom),
        left: cellBorderWidthPx(cellBorders?.left),
      };
    }

    if (!hasExplicitBorders) {
      return {
        top: touchesTop ? 0 : getTableBorderWidthPx(tableBorders.insideH),
        right: touchesRight ? 0 : getTableBorderWidthPx(tableBorders.insideV),
        bottom: touchesBottom ? 0 : getTableBorderWidthPx(tableBorders.insideH),
        left: touchesLeft ? 0 : getTableBorderWidthPx(tableBorders.insideV),
      };
    }

    return {
      top: inheritedBorderWidthPx(cellBorders?.top, touchesTop ? tableBorders?.top : tableBorders?.insideH),
      right: inheritedBorderWidthPx(cellBorders?.right, touchesRight ? tableBorders?.right : undefined),
      bottom: inheritedBorderWidthPx(cellBorders?.bottom, touchesBottom ? tableBorders?.bottom : undefined),
      left: inheritedBorderWidthPx(cellBorders?.left, touchesLeft ? tableBorders?.left : tableBorders?.insideV),
    };
  }

  const aboveRing = uniformDoubleRing(aboveCellBorders);
  const leftRing = uniformDoubleRing(leftCellBorders);
  const top = touchesTop
    ? inheritedBorderWidthPx(cellBorders?.top, tableBorders?.top)
    : aboveRing && borderSpecsMatch(cellBorders?.top, aboveCellBorders?.bottom)
      ? 0
      : Math.max(
          cellBorderWidthPx(cellBorders?.top),
          cellBorderWidthPx(aboveCellBorders?.bottom),
          cellBorders?.top === undefined && aboveCellBorders?.bottom === undefined
            ? getTableBorderWidthPx(tableBorders?.insideH)
            : 0,
        );
  const left = touchesLeft
    ? inheritedBorderWidthPx(cellBorders?.left, tableBorders?.left)
    : leftRing && borderSpecsMatch(cellBorders?.left, leftCellBorders?.right)
      ? 0
      : Math.max(
          cellBorderWidthPx(cellBorders?.left),
          cellBorderWidthPx(leftCellBorders?.right),
          cellBorders?.left === undefined && leftCellBorders?.right === undefined
            ? getTableBorderWidthPx(tableBorders?.insideV)
            : 0,
        );

  return {
    top,
    left,
    bottom: ring
      ? cellBorderWidthPx(cellBorders?.bottom)
      : touchesBottom
        ? inheritedBorderWidthPx(cellBorders?.bottom, tableBorders?.bottom)
        : 0,
    right: ring
      ? cellBorderWidthPx(cellBorders?.right)
      : touchesRight
        ? inheritedBorderWidthPx(cellBorders?.right, tableBorders?.right)
        : cellBorderWidthPx(cellBorders?.right),
  };
}

const DEFAULT_TAB_INTERVAL_PX = twipsToPx(DEFAULT_TAB_INTERVAL_TWIPS);
const TAB_EPSILON = 0.1;
const DEFAULT_CELL_PADDING = { top: 0, left: 4, right: 4, bottom: 0 };
const DEFAULT_DECIMAL_SEPARATOR = '.';
const ALLOWED_TAB_VALS = new Set<TabStop['val']>(['start', 'center', 'end', 'decimal', 'bar', 'clear']);

const FIELD_ANNOTATION_PILL_PADDING = 8;
const FIELD_ANNOTATION_LINE_HEIGHT_MULTIPLIER = 1.2;
const FIELD_ANNOTATION_VERTICAL_PADDING = 6;
const DEFAULT_FIELD_ANNOTATION_FONT_SIZE = 16;
const DEFAULT_PARAGRAPH_FONT_SIZE = 12;
const DEFAULT_PARAGRAPH_FONT_FAMILY = 'Arial';
const isValidFontSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const normalizeFontSize = (value: unknown, fallback = DEFAULT_PARAGRAPH_FONT_SIZE): number => {
  if (isValidFontSize(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    if (isValidFontSize(parsed)) return parsed;
  }
  return fallback;
};

const normalizeFontFamily = (value: unknown, fallback = DEFAULT_PARAGRAPH_FONT_FAMILY): string =>
  typeof value === 'string' && value.trim().length > 0 ? value : fallback;

const resolveMarkerFontFamily = (markerFontFamily: string | null | undefined): string =>
  toCssFontFamily(markerFontFamily) ?? toCssFontFamily(DEFAULT_PARAGRAPH_FONT_FAMILY) ?? DEFAULT_PARAGRAPH_FONT_FAMILY;

type TabStopPx = {
  pos: number;
  val: TabStop['val'];
  leader?: TabStop['leader'];
  source?: TabStop['source'];
};

const roundValue = (value: number): number =>
  measurementConfig.mode === 'deterministic' ? Math.round(value * 10) / 10 : value;

function getCanvasContext(fontContext?: FontMeasureContext): CanvasRenderingContext2D {
  const runtime = getSurfaceMeasurementRuntime(fontContext);
  if (runtime) {
    return ensureSurfaceMeasurementCanvas(runtime);
  }
  canvasContext ??= createCanvasContext();
  return canvasContext;
}

function measuredTextWidth(text: string, font: string, letterSpacing: number, ctx: CanvasRenderingContext2D): number {
  ctx.fontKerning = 'none';
  const runtime = getSurfaceMeasurementRuntimeForCanvas(ctx);
  return runtime
    ? runtime.textWidths.measure(text, font, letterSpacing, ctx)
    : getMeasuredTextWidth(text, font, letterSpacing, ctx);
}

function measuredFontMetrics(ctx: CanvasRenderingContext2D, fontInfo: FontInfo): FontMetricsResult {
  const runtime = getSurfaceMeasurementRuntimeForCanvas(ctx);
  return runtime
    ? runtime.fontMetrics.get(
        ctx,
        fontInfo,
        measurementConfig.mode,
        measurementConfig.fonts,
        runtime.fontSignature ?? '',
      )
    : getFontMetrics(ctx, fontInfo, measurementConfig.mode, measurementConfig.fonts);
}

function faceOf(run: { bold?: boolean; italic?: boolean }): FaceKey {
  return { weight: run.bold ? '700' : '400', style: run.italic ? 'italic' : 'normal' };
}

function buildFontString(
  run: { fontFamily: string; fontSize: number; bold?: boolean; italic?: boolean; smallCaps?: boolean },
  fontContext: FontMeasureContext,
  resolvedPhysicalFamily?: string,
): {
  font: string;
  fontFamily: string;
} {
  const parts: string[] = [];

  if (run.italic) parts.push('italic');
  if (run.bold) parts.push('bold');
  if (run.smallCaps) parts.push('small-caps');
  parts.push(`${run.fontSize}px`);

  const physicalFamily = resolvedPhysicalFamily ?? fontContext.resolvePhysical(run.fontFamily, faceOf(run));

  if (measurementConfig.mode === 'deterministic') {
    parts.push(
      measurementConfig.fonts.fallbackStack.length > 0
        ? measurementConfig.fonts.fallbackStack.join(', ')
        : measurementConfig.fonts.deterministicFamily,
    );
  } else {
    parts.push(physicalFamily);
  }

  return {
    font: parts.join(' '),
    fontFamily: physicalFamily,
  };
}

function measureText(
  text: string,
  font: string,
  ctx: CanvasRenderingContext2D,
  _fontFamily?: string,
  _letterSpacing?: number,
): number {
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const advanceWidth = metrics.width;
  const paintedWidth = (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || 0);
  return Math.max(advanceWidth, paintedWidth);
}

const V1_DEFAULT_PARAGRAPH_LINE_HEIGHT_MULTIPLIER = 1.15;

const MAX_JUSTIFIED_SPACE_COMPRESSION_RATIO = 0.275;
const MAX_JUSTIFIED_SPACE_COMPRESSION_RATIO_BY_FAMILY = new Map<string, number>([['helvetica', 0.25]]);
const MINOR_JUSTIFIED_SPACE_COMPRESSION_RATIO = 0.14;
const MAX_MINOR_CANDIDATE_OVERFLOW_RATIO = 0.6;
const MAX_JUSTIFIED_CANDIDATE_OVERFLOW_RATIO = 0.44;
const MAX_BORDERLINE_CANDIDATE_OVERFLOW_RATIO = 0.46;
const MAX_BORDERLINE_OVERFLOW_SPACE_EQUIVALENTS = 3.65;
const MAX_HELVETICA_MINOR_CANDIDATE_OVERFLOW_RATIO = 0.4;
const MAX_HELVETICA_CANDIDATE_OVERFLOW_RATIO = 0.3;

function fitsWordJustificationCompression(
  overflow: number,
  candidateWidth: number,
  spaceCount: number,
  baseSpaceWidth: number,
  fontFamily?: string,
  useTightHelveticaCandidateFit = false,
): boolean {
  if (overflow <= 0 || candidateWidth <= 0 || spaceCount <= 0 || baseSpaceWidth <= 0) return false;
  const perSpaceCompressionRatio = overflow / spaceCount / baseSpaceWidth;
  const candidateOverflowRatio = overflow / candidateWidth;
  const primaryFamily = fontFamily
    ?.split(',')[0]
    ?.trim()
    .replace(/^['"]|['"]$/g, '')
    .toLowerCase();
  const maxMinorCandidateOverflowRatio =
    primaryFamily === 'helvetica' && useTightHelveticaCandidateFit
      ? MAX_HELVETICA_MINOR_CANDIDATE_OVERFLOW_RATIO
      : MAX_MINOR_CANDIDATE_OVERFLOW_RATIO;
  if (
    perSpaceCompressionRatio <= MINOR_JUSTIFIED_SPACE_COMPRESSION_RATIO &&
    candidateOverflowRatio <= maxMinorCandidateOverflowRatio
  ) {
    return true;
  }
  const maxSpaceCompressionRatio = primaryFamily
    ? (MAX_JUSTIFIED_SPACE_COMPRESSION_RATIO_BY_FAMILY.get(primaryFamily) ?? MAX_JUSTIFIED_SPACE_COMPRESSION_RATIO)
    : MAX_JUSTIFIED_SPACE_COMPRESSION_RATIO;
  if (perSpaceCompressionRatio > maxSpaceCompressionRatio) return false;
  if (primaryFamily === 'helvetica' && useTightHelveticaCandidateFit) {
    return candidateOverflowRatio <= MAX_HELVETICA_CANDIDATE_OVERFLOW_RATIO;
  }
  return (
    candidateOverflowRatio <= MAX_JUSTIFIED_CANDIDATE_OVERFLOW_RATIO ||
    (candidateOverflowRatio <= MAX_BORDERLINE_CANDIDATE_OVERFLOW_RATIO &&
      overflow / baseSpaceWidth <= MAX_BORDERLINE_OVERFLOW_SPACE_EQUIVALENTS)
  );
}

function countNbspOccurrences(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\u00A0') count += 1;
  }
  return count;
}

function calculateTypographyMetrics(
  fontSize: number,
  spacing?: ParagraphSpacing,
  fontInfo?: FontInfo,
  fontContext?: FontMeasureContext,
): {
  ascent: number;
  descent: number;
  lineHeight: number;
} {
  const resolvedFontSize = normalizeFontSize(fontSize);
  let ascent: number;
  let descent: number;
  let naturalSingleLine: number | undefined;

  if (
    fontInfo &&
    isValidFontSize(fontInfo.fontSize) &&
    typeof fontInfo.fontFamily === 'string' &&
    fontInfo.fontFamily.trim().length > 0
  ) {
    const ctx = getCanvasContext(fontContext);
    const metrics = measuredFontMetrics(ctx, fontInfo);
    ascent = roundValue(metrics.ascent);
    descent = roundValue(metrics.descent);
    naturalSingleLine = metrics.naturalSingleLine;
  } else {
    ascent = roundValue(resolvedFontSize * 0.8);
    descent = roundValue(resolvedFontSize * 0.2);
  }

  const lineHeight = resolveLineHeight(spacing, fontSize, naturalSingleLine ?? ascent + descent);

  return {
    ascent,
    descent,
    lineHeight,
  };
}

function finalizeLineMetrics(
  line: {
    maxFontSize: number;
    maxFontInfo?: FontInfo;
    fontMetricEnvelope?: FontLineMetricEnvelope;
    maxImageHeight?: number;
    imageRunCandidates?: InlineImageCandidate[];
    structuralFallbackFontSize?: number;
    structuralFallbackFontInfo?: FontInfo;
  },
  spacing?: ParagraphSpacing,
  fontContext?: FontMeasureContext,
  emptyParagraphLineMetrics?: MeasureConstraints['emptyParagraphLineMetrics'],
): { ascent: number; descent: number; lineHeight: number; textLineHeight: number } {
  const metricFontSize =
    line.maxFontSize > 0 ? line.maxFontSize : (line.structuralFallbackFontSize ?? line.maxFontSize);
  const metricFontInfo =
    line.maxFontSize > 0 ? line.maxFontInfo : (line.structuralFallbackFontInfo ?? line.maxFontInfo);
  const metrics =
    line.maxFontSize > 0
      ? calculateTypographyMetrics(metricFontSize, spacing, metricFontInfo, fontContext)
      : calculateEmptyParagraphMetrics(metricFontSize, spacing, metricFontInfo, fontContext, emptyParagraphLineMetrics);
  if (line.maxFontSize > 0 && line.fontMetricEnvelope) {
    metrics.ascent = Math.max(metrics.ascent, line.fontMetricEnvelope.glyphAscent);
    metrics.descent = Math.max(metrics.descent, line.fontMetricEnvelope.glyphDescent);
    metrics.lineHeight = resolveLineHeight(spacing, metricFontSize, composedNaturalLineHeight(line.fontMetricEnvelope));
  }
  const textLineHeight = metrics.lineHeight;
  const imageH = line.maxImageHeight ?? 0;
  if (imageH > metrics.lineHeight) {
    metrics.lineHeight = imageH;
  }
  const drawingAscent = Math.max(
    0,
    ...(line.imageRunCandidates ?? [])
      .filter((candidate) => candidate.baselineDrawing)
      .map((candidate) => candidate.imageHeight),
  );
  if (drawingAscent > 0) {
    metrics.ascent = Math.max(metrics.ascent, drawingAscent);
    metrics.lineHeight = Math.max(metrics.lineHeight, metrics.ascent + metrics.descent);
  }
  return { ...metrics, textLineHeight };
}

const INLINE_IMAGE_BASELINE_TOLERANCE_PX = 0.5;

type InlineImageCandidate = {
  baselineDrawing?: boolean;
  runIndex: number;
  imageWidth: number;
  imageHeight: number;
  hasExplicitVerticalAlign: boolean;
  hasVerticalMargins: boolean;
};

function resolveInlineImageVisualSize(run: ImageRun): { width: number; height: number } {
  return calculateRotatedBounds({
    width: run.width,
    height: run.height,
    rotation: run.rotation,
    flipH: run.flipH,
    flipV: run.flipV,
  });
}

function makeInlineImageCandidate(
  runIndex: number,
  run: ImageRun,
  imageWidth: number,
  imageHeight: number,
): InlineImageCandidate {
  return {
    baselineDrawing: run.inlineDrawingId != null && run.verticalAlign === 'baseline',
    runIndex,
    imageWidth,
    imageHeight,
    hasExplicitVerticalAlign: run.verticalAlign != null,
    hasVerticalMargins: (run.distTop ?? 0) !== 0 || (run.distBottom ?? 0) !== 0,
  };
}

function resolveInlineImageAlignments(
  candidates: InlineImageCandidate[] | undefined,
  hasVisibleText: boolean,
  textLineHeight: number,
): LineInlineImageAlignment[] | undefined {
  if (!candidates || candidates.length === 0) return undefined;
  const alignments: LineInlineImageAlignment[] = [];
  for (const candidate of candidates) {
    if (candidate.hasExplicitVerticalAlign) continue;
    if (candidate.imageWidth <= 0) continue;
    if (candidate.imageHeight <= 0) continue;
    if (!hasVisibleText) continue;
    if (candidate.hasVerticalMargins) continue;
    if (candidate.imageHeight > textLineHeight + INLINE_IMAGE_BASELINE_TOLERANCE_PX) continue;
    alignments.push({ runIndex: candidate.runIndex, verticalAlign: 'baseline' });
  }
  return alignments.length > 0 ? alignments : undefined;
}

function calculateEmptyParagraphMetrics(
  fontSize: number,
  spacing?: ParagraphSpacing,
  fontInfo?: FontInfo,
  fontContext?: FontMeasureContext,
  emptyParagraphLineMetrics?: MeasureConstraints['emptyParagraphLineMetrics'],
): {
  ascent: number;
  descent: number;
  lineHeight: number;
} {
  const resolvedFontSize = normalizeFontSize(fontSize);
  let ascent: number;
  let descent: number;
  let naturalSingleLine: number | undefined;

  if (
    fontInfo &&
    isValidFontSize(fontInfo.fontSize) &&
    typeof fontInfo.fontFamily === 'string' &&
    fontInfo.fontFamily.trim().length > 0
  ) {
    const ctx = getCanvasContext(fontContext);
    const runMetrics = measuredFontMetrics(ctx, fontInfo);
    const metrics =
      runMetrics.naturalLineFamily === 'times new roman'
        ? runMetrics
        : measuredFontMetrics(ctx, {
            ...fontInfo,
            wordLineMetricFamily: undefined,
            naturalLineMultiplier: undefined,
          });
    ascent = roundValue(metrics.ascent);
    descent = roundValue(metrics.descent);
    naturalSingleLine = metrics.naturalSingleLine;
  } else {
    ascent = roundValue(resolvedFontSize * 0.8);
    descent = roundValue(resolvedFontSize * 0.2);
  }

  const bodyNaturalLine =
    emptyParagraphLineMetrics === 'body' && fontInfo
      ? getCalibratedBodyEmptyLine(fontInfo.fontFamily, fontInfo.fontSize)
      : undefined;
  const maxLineHeight = Math.max(resolvedFontSize, bodyNaturalLine ?? naturalSingleLine ?? ascent + descent);
  const lineHeight =
    !spacing || spacing.line == null
      ? roundValue(maxLineHeight)
      : roundValue(resolveLineHeight(spacing, resolvedFontSize, maxLineHeight));

  return {
    ascent,
    descent,
    lineHeight,
  };
}

function lineHeightFontSize(run: TextRun): number {
  return resolveBaseFontSizeForVerticalText(run.fontSize, run);
}

function getFontInfoFromRun(run: TextRun, fontContext: FontMeasureContext, resolvedPhysicalFamily?: string): FontInfo {
  const face = faceOf(run);
  return {
    fontFamily: normalizeFontFamily(resolvedPhysicalFamily ?? fontContext.resolvePhysical(run.fontFamily, face)),
    wordLineMetricFamily: run.fontFamily,
    naturalLineMultiplier: fontContext.resolveNaturalLineMultiplier?.(
      run.fontFamily,
      face,
      typeof run.text === 'string' ? run.text : '',
    ),
    fontSize: normalizeFontSize(lineHeightFontSize(run)),
    bold: run.bold,
    italic: run.italic,
  };
}

export function measureInlineDrawingTextMetrics(
  runs: Run[],
  fromRun: number,
  toRun: number,
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
): { ascent: number; descent: number } {
  let ascent = 0;
  let descent = 0;
  const ctx = getCanvasContext(fontContext);
  for (let index = fromRun; index <= toRun; index++) {
    const run = runs[index];
    if (!run || !isTextRun(run) || run.vanish) continue;
    const metrics = measuredFontMetrics(ctx, getFontInfoFromRun(run, fontContext));
    ascent = Math.max(ascent, metrics.ascent);
    descent = Math.max(descent, metrics.descent);
  }
  return { ascent, descent };
}

type MutableLineFontMetricState = {
  maxFontSize: number;
  maxFontInfo?: FontInfo;
  fontMetricEnvelope?: FontLineMetricEnvelope;
};

function addFontInfoToLineMetricEnvelope(
  line: MutableLineFontMetricState,
  fontInfo: FontInfo,
  fontContext: FontMeasureContext,
): void {
  const metrics = measuredFontMetrics(getCanvasContext(fontContext), fontInfo);
  const glyphHeight = metrics.ascent + metrics.descent;
  const naturalLineHeight = Math.max(
    metrics.naturalSingleLine ?? glyphHeight,
    V1_DEFAULT_PARAGRAPH_LINE_HEIGHT_MULTIPLIER * fontInfo.fontSize,
  );
  line.fontMetricEnvelope = extendFontLineMetricEnvelope(line.fontMetricEnvelope, {
    ascent: metrics.ascent,
    descent: metrics.descent,
    naturalLineHeight,
    naturalLineFamily: metrics.naturalLineFamily,
  });
}

function updateLineFontMetrics(
  line: MutableLineFontMetricState,
  newRun: TextRun,
  fontContext: FontMeasureContext,
  resolvedFontInfo?: FontInfo,
): void {
  if (!line.fontMetricEnvelope && line.maxFontInfo) {
    addFontInfoToLineMetricEnvelope(line, line.maxFontInfo, fontContext);
  }
  const newFontInfo = resolvedFontInfo ?? getFontInfoFromRun(newRun, fontContext);
  addFontInfoToLineMetricEnvelope(line, newFontInfo, fontContext);
  const newFontSize = lineHeightFontSize(newRun);
  if (newFontSize > line.maxFontSize || !line.maxFontInfo) {
    line.maxFontInfo = newFontInfo;
  }
  line.maxFontSize = Math.max(line.maxFontSize, newFontSize);
}

function isTextRun(run: Run): run is TextRun {
  return run.kind === 'text' || run.kind === undefined;
}

const inlineBoxInlineStart = (box: InlineBoxSpan, startsRange: boolean): number =>
  box.layout.paddingInlineStart + box.layout.borderWidth + (startsRange ? box.layout.gapBefore : 0);

const inlineBoxInlineEnd = (box: InlineBoxSpan, endsRange: boolean): number =>
  box.layout.paddingInlineEnd + box.layout.borderWidth + (endsRange ? box.layout.gapAfter : 0);

const paragraphRunVisibleStarts = (block: ParagraphBlock): number[] => {
  const starts: number[] = [];
  let offset = 0;
  for (const run of block.runs) {
    starts.push(offset);
    offset += isTextRun(run) ? run.text.length : 1;
  }
  return starts;
};

const inlineBoxLineBudgets = (block: ParagraphBlock, lines: Line[], boxes: InlineBoxSpan[]): number[] => {
  const runStarts = paragraphRunVisibleStarts(block);
  return lines.map((line) => {
    const lineStart = (runStarts[line.fromRun] ?? 0) + line.fromChar;
    const lineEnd = (runStarts[line.toRun] ?? 0) + line.toChar;
    return boxes.reduce((budget, box) => {
      if (box.from >= lineEnd || box.to <= lineStart) return budget;
      return budget + inlineBoxInlineStart(box, box.from >= lineStart) + inlineBoxInlineEnd(box, box.to <= lineEnd);
    }, 0);
  });
};

const sameLineRanges = (first: Line[], second: Line[]): boolean =>
  first.length === second.length &&
  first.every(
    (line, index) =>
      line.fromRun === second[index]?.fromRun &&
      line.fromChar === second[index]?.fromChar &&
      line.toRun === second[index]?.toRun &&
      line.toChar === second[index]?.toChar,
  );

const visibleLineRange = (block: ParagraphBlock, line: Line): { from: number; to: number } => {
  const runStarts = paragraphRunVisibleStarts(block);
  return {
    from: (runStarts[line.fromRun] ?? 0) + line.fromChar,
    to: (runStarts[line.toRun] ?? 0) + line.toChar,
  };
};

const lineIndexAtVisibleOffset = (block: ParagraphBlock, lines: Line[], offset: number): number => {
  for (let index = 0; index < lines.length; index += 1) {
    const range = visibleLineRange(block, lines[index]!);
    if (offset >= range.from && offset < range.to) return index;
  }
  return Math.max(0, lines.length - 1);
};

const measuredWidthToVisibleOffset = (line: Line, runStarts: number[], visibleOffset: number): number => {
  let width = 0;
  for (const segment of line.segments ?? []) {
    const segmentX = segment.x ?? width;
    const segmentStart = (runStarts[segment.runIndex] ?? 0) + segment.fromChar;
    const segmentEnd = (runStarts[segment.runIndex] ?? 0) + segment.toChar;
    if (visibleOffset >= segmentEnd) {
      width = segmentX + segment.width;
      continue;
    }
    if (visibleOffset > segmentStart && segmentEnd > segmentStart) {
      width = segmentX + segment.width * ((visibleOffset - segmentStart) / (segmentEnd - segmentStart));
    } else if (visibleOffset === segmentStart) {
      width = segmentX;
    }
    break;
  }
  return width;
};

const splitSegmentsAtInlineBoxEdges = (
  block: ParagraphBlock,
  line: Line,
  runStarts: number[],
  boxes: InlineBoxSpan[],
  ctx: CanvasRenderingContext2D,
  fontContext: FontMeasureContext,
): void => {
  if (!line.segments?.length) return;
  const splitSegments: NonNullable<Line['segments']> = [];
  for (const segment of line.segments) {
    const runStart = runStarts[segment.runIndex] ?? 0;
    const segmentStart = runStart + segment.fromChar;
    const segmentEnd = runStart + segment.toChar;
    const boundaryBefore = boxes.some((box) => box.from === segmentStart || box.to === segmentStart);
    const boundaries = boxes
      .flatMap((box) => [box.from, box.to])
      .filter((boundary) => boundary > segmentStart && boundary < segmentEnd)
      .sort((a, b) => a - b);
    if (boundaries.length === 0) {
      appendSegment(
        splitSegments,
        segment.runIndex,
        segment.fromChar,
        segment.toChar,
        segment.width,
        segment.x,
        segment.precedingTabEndX,
        boundaryBefore,
      );
      continue;
    }

    const offsets = [segmentStart, ...new Set(boundaries), segmentEnd];
    const segmentLength = segmentEnd - segmentStart;
    const run = block.runs[segment.runIndex];
    offsets.slice(0, -1).forEach((from, index) => {
      const to = offsets[index + 1]!;
      const runFrom = from - runStart;
      const runTo = to - runStart;
      const width =
        run && isTextRun(run)
          ? measureRunWidth(run.text.slice(runFrom, runTo), buildFontString(run, fontContext).font, ctx, run, runFrom)
          : segmentLength > 0
            ? segment.width * ((to - from) / segmentLength)
            : 0;
      appendSegment(
        splitSegments,
        segment.runIndex,
        runFrom,
        runTo,
        width,
        index === 0 ? segment.x : undefined,
        index === 0 ? segment.precedingTabEndX : undefined,
        boundaryBefore || index > 0,
      );
    });
  }
  line.segments = splitSegments;
};

const applyInlineBoxes = (
  block: ParagraphBlock,
  measure: ParagraphMeasure,
  boxes: InlineBoxSpan[],
  measuredAtMaxWidth: number,
  fontContext: FontMeasureContext,
): ParagraphMeasure => {
  const runStarts = paragraphRunVisibleStarts(block);
  const ctx = getCanvasContext(fontContext);

  for (const line of measure.lines) {
    const lineStart = (runStarts[line.fromRun] ?? 0) + line.fromChar;
    const lineEnd = (runStarts[line.toRun] ?? 0) + line.toChar;
    const slices = boxes.filter((box) => box.from < lineEnd && box.to > lineStart).sort((a, b) => a.from - b.from);
    if (slices.length === 0) {
      line.maxWidth = measuredAtMaxWidth;
      continue;
    }

    splitSegmentsAtInlineBoxEdges(block, line, runStarts, slices, ctx, fontContext);
    let precedingInlineAdvance = 0;
    let blockExpansion = 0;
    const inlineBoxes: LineInlineBox[] = [];
    for (const box of slices) {
      const sliceStart = Math.max(box.from, lineStart);
      const sliceEnd = Math.min(box.to, lineEnd);
      const startsRange = sliceStart === box.from;
      const endsRange = sliceEnd === box.to;
      const leadingAdvance = inlineBoxInlineStart(box, startsRange);
      const trailingAdvance = inlineBoxInlineEnd(box, endsRange);
      const leadingGap = startsRange ? box.layout.gapBefore : 0;
      const textStartX = measuredWidthToVisibleOffset(line, runStarts, sliceStart);
      const textEndX = measuredWidthToVisibleOffset(line, runStarts, sliceEnd);
      const boxWidth =
        box.layout.paddingInlineStart +
        box.layout.borderWidth +
        (textEndX - textStartX) +
        box.layout.paddingInlineEnd +
        box.layout.borderWidth;
      const verticalExpansion = box.layout.paddingBlockStart + box.layout.paddingBlockEnd + box.layout.borderWidth * 2;
      blockExpansion = Math.max(blockExpansion, verticalExpansion);
      inlineBoxes.push({
        id: box.id,
        from: sliceStart - lineStart,
        to: sliceEnd - lineStart,
        x: textStartX + precedingInlineAdvance + leadingGap,
        width: boxWidth,
        top: 0,
        height: line.lineHeight + verticalExpansion,
        startsRange,
        endsRange,
        style: { ...box.layout, ...box.appearance },
        ...(box.className ? { className: box.className } : {}),
        ...(box.data ? { data: { ...box.data } } : {}),
        ...(box.cursor ? { cursor: box.cursor } : {}),
      });
      precedingInlineAdvance += leadingAdvance + trailingAdvance;
    }
    line.inlineBoxes = inlineBoxes;
    line.width += precedingInlineAdvance;
    line.lineHeight += blockExpansion;
    line.maxWidth = measuredAtMaxWidth;
  }

  measure.totalHeight = measure.lines.reduce((sum, line) => sum + line.lineHeight, 0);
  measure.measuredAtMaxWidth = measuredAtMaxWidth;
  return measure;
};

function isTabRun(run: Run): run is TabRun {
  return run.kind === 'tab';
}

function isVanishedRun(run: Run): boolean {
  return 'vanish' in run && run.vanish === true;
}

function isImageRun(run: Run): run is ImageRun {
  return run.kind === 'image';
}

function isLineBreakRun(run: Run): run is LineBreakRun {
  return run.kind === 'lineBreak';
}

const isEmptyTextRun = (run: Run): run is TextRun => {
  if (run.kind && run.kind !== 'text') return false;
  return typeof run.text === 'string' && run.text.length === 0;
};

const isBookmarkMarkerRun = (run: Run): run is TextRun & { dataAttrs: Record<string, string> } => {
  if (run.kind && run.kind !== 'text') return false;
  return typeof run.dataAttrs?.['data-bookmark-marker'] === 'string';
};

const checkboxPlaceholderText = (run: TextRun): string | null => {
  const sdt = run.sdt;
  if (sdt?.type !== 'structuredContent' || !sdt.checkbox || sdt.appearance === 'hidden') return null;
  const checkbox = sdt.checkbox;
  const value = checkbox.checked ? checkbox.checkedSymbol.char : checkbox.uncheckedSymbol.char;
  if (!/^[0-9a-f]{1,6}$/i.test(value)) return null;
  const codePoint = Number.parseInt(value, 16);
  return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : null;
};

function isFieldAnnotationRun(run: Run): run is FieldAnnotationRun {
  return run.kind === 'fieldAnnotation';
}

const normalizeRunsForMeasurement = (runs: Run[], fallbackFontSize: number, fallbackFontFamily: string): Run[] =>
  runs.map((run) => {
    if (isTabRun(run) && !Object.isExtensible(run)) return { ...run };
    if (run.kind && run.kind !== 'text') return run;
    if (!('text' in run)) return run;
    const textRun = run;
    const fontSize = normalizeFontSize(textRun.fontSize, fallbackFontSize);
    const fontFamily = normalizeFontFamily(textRun.fontFamily, fallbackFontFamily);
    if (fontSize === textRun.fontSize && fontFamily === textRun.fontFamily) return run;
    return { ...textRun, fontSize, fontFamily };
  });

type TabAlignmentGroupRun = {
  runIndex: number;
  width: number;
  text?: string;
  beforeDecimalWidth?: number;
};

type TabAlignmentGroupMeasure = {
  totalWidth: number;
  runs: TabAlignmentGroupRun[];
  endRunIndex: number;
  beforeDecimalWidth?: number;
};

function measureTabAlignmentGroup(
  startRunIndex: number,
  runs: Run[],
  ctx: CanvasRenderingContext2D,
  decimalSeparator: string = '.',
  fontContext: FontMeasureContext,
): TabAlignmentGroupMeasure {
  const result: TabAlignmentGroupMeasure = {
    totalWidth: 0,
    runs: [],
    endRunIndex: runs.length,
  };

  let foundDecimal = false;

  for (let i = startRunIndex; i < runs.length; i++) {
    const run = runs[i];

    if (isTabRun(run)) {
      if (isVanishedRun(run)) {
        continue;
      }
      result.endRunIndex = i;
      break;
    }

    if (isLineBreakRun(run) || (run.kind === 'break' && (run as { breakType?: string }).breakType === 'line')) {
      result.endRunIndex = i;
      break;
    }

    if (run.kind === 'text' || run.kind === undefined) {
      const textRun = run;
      if (textRun.vanish === true) {
        continue;
      }
      const text = textRun.text || '';

      if (text.length > 0) {
        const { font } = buildFontString(textRun, fontContext);
        const width = measureRunWidth(text, font, ctx, textRun, 0);

        let beforeDecimalWidth: number | undefined;
        if (!foundDecimal) {
          const decimalIdx = text.indexOf(decimalSeparator);
          if (decimalIdx >= 0) {
            foundDecimal = true;
            const beforeText = text.slice(0, decimalIdx);
            beforeDecimalWidth = beforeText.length > 0 ? measureRunWidth(beforeText, font, ctx, textRun, 0) : 0;
            result.beforeDecimalWidth = result.totalWidth + beforeDecimalWidth;
          }
        }

        result.runs.push({
          runIndex: i,
          width,
          text,
          beforeDecimalWidth,
        });
        result.totalWidth += width;
      } else {
        result.runs.push({ runIndex: i, width: 0, text: '' });
      }
      continue;
    }

    if (isImageRun(run)) {
      const visualSize = resolveInlineImageVisualSize(run);
      const leftSpace = run.distLeft ?? 0;
      const rightSpace = run.distRight ?? 0;
      const imageWidth = visualSize.width + leftSpace + rightSpace;

      result.runs.push({ runIndex: i, width: imageWidth });
      result.totalWidth += imageWidth;
      continue;
    }

    if (run.kind === 'math') {
      const mathWidth = (run as { width: number }).width ?? 20;
      result.runs.push({ runIndex: i, width: mathWidth });
      result.totalWidth += mathWidth;
      continue;
    }

    if (isFieldAnnotationRun(run)) {
      const fontSize = (run as { fontSize?: number }).fontSize ?? DEFAULT_FIELD_ANNOTATION_FONT_SIZE;
      const { font } = buildFontString(
        {
          fontFamily: (run as { fontFamily?: string }).fontFamily ?? 'Arial',
          fontSize,
          bold: (run as { bold?: boolean }).bold,
          italic: (run as { italic?: boolean }).italic,
        },
        fontContext,
      );
      const textWidth = run.displayLabel ? measureRunWidth(run.displayLabel, font, ctx, run, 0) : 0;
      const pillWidth = textWidth + FIELD_ANNOTATION_PILL_PADDING;

      result.runs.push({ runIndex: i, width: pillWidth });
      result.totalWidth += pillWidth;
      continue;
    }

    result.runs.push({ runIndex: i, width: 0 });
  }

  return result;
}

const V2_RENDER_DIAGNOSTIC_MEASUREMENT_OWNER = Symbol.for('superdoc.v2.render-diagnostic.measurement-owner');
const offeredMeasurementFailures = new WeakSet<object>();

export async function measureBlock(
  block: FlowBlock,
  constraints: number | MeasureConstraints,
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
): Promise<Measure> {
  const entryCheckpoint = measurementCheckpointIfDue(fontContext);
  if (entryCheckpoint) await entryCheckpoint;
  const normalized = normalizeConstraints(constraints);
  const renderDiagnosticOwner =
    typeof constraints === 'object' && constraints != null
      ? (constraints as Record<PropertyKey, unknown>)[V2_RENDER_DIAGNOSTIC_MEASUREMENT_OWNER]
      : undefined;
  try {
    if (block.kind === 'drawing') {
      const measure = await measureDrawingBlock(block as DrawingBlock, normalized, fontContext, renderDiagnosticOwner);
      return block.attrs?.inlineParagraphRunIndex != null ? { ...measure, inlineDrawing: true } : measure;
    }

    if (block.kind === 'image') {
      return await measureImageBlock(block, normalized);
    }

    if (block.kind === 'list') {
      return await measureListBlock(block, normalized, fontContext);
    }

    if (block.kind === 'table') {
      return await measureTableBlock(block, normalized, fontContext, renderDiagnosticOwner);
    }

    if (block.kind === 'sectionBreak') {
      return { kind: 'sectionBreak' };
    }
    if (block.kind === 'pageBreak') {
      return { kind: 'pageBreak' };
    }
    if (block.kind === 'columnBreak') {
      return { kind: 'columnBreak' };
    }

    return await measureParagraphBlock(
      block as ParagraphBlock,
      normalized.maxWidth,
      fontContext,
      undefined,
      normalized.emptyParagraphLineMetrics,
    );
  } catch (error) {
    if (typeof error === 'object' && error != null && offeredMeasurementFailures.has(error)) throw error;
    if (typeof renderDiagnosticOwner === 'function') {
      const owned = (renderDiagnosticOwner as (blockId: string, error: unknown) => unknown)(block.id, error);
      if (owned !== undefined) {
        if (owned !== error && typeof owned === 'object' && owned != null) {
          offeredMeasurementFailures.add(owned);
        }
        throw owned;
      }
    }
    throw error;
  }
}

async function measureParagraphBlock(
  block: ParagraphBlock,
  maxWidth: number,
  fontContext: FontMeasureContext,
  inlineLineBudgets?: readonly number[],
  emptyParagraphLineMetrics?: MeasureConstraints['emptyParagraphLineMetrics'],
): Promise<ParagraphMeasure> {
  const visibleTextLength = block.runs.reduce((length, run) => length + (isTextRun(run) ? run.text.length : 1), 0);
  const inlineBoxes = block.inlineBoxes?.filter(
    (box) =>
      Number.isFinite(box.from) &&
      Number.isFinite(box.to) &&
      box.from >= 0 &&
      box.to > box.from &&
      box.to <= visibleTextLength,
  );
  if (inlineBoxes?.length && inlineLineBudgets === undefined) {
    const unboxedBlock = { ...block, inlineBoxes: undefined };
    let baseMeasure = await measureParagraphBlock(unboxedBlock, maxWidth, fontContext, [], emptyParagraphLineMetrics);
    let reservedBudgets: number[] = [];

    for (let pass = 0; pass < 8; pass += 1) {
      const candidateBudgets = inlineBoxLineBudgets(block, baseMeasure.lines, inlineBoxes);
      reservedBudgets = candidateBudgets.map((budget, index) => Math.max(budget, reservedBudgets[index] ?? 0));
      const nextMeasure = await measureParagraphBlock(
        unboxedBlock,
        maxWidth,
        fontContext,
        reservedBudgets,
        emptyParagraphLineMetrics,
      );
      if (sameLineRanges(baseMeasure.lines, nextMeasure.lines)) {
        baseMeasure = nextMeasure;
        break;
      }
      baseMeasure = nextMeasure;
    }

    const finalEdgeBudgets = inlineBoxLineBudgets(block, baseMeasure.lines, inlineBoxes);
    const boundaryGuards: number[] = [];
    const targetLineIndices = inlineBoxes.map((box) => lineIndexAtVisibleOffset(block, baseMeasure.lines, box.from));
    const fitsInlineBoxBudgets = (measure: ParagraphMeasure, appliedBudgets: readonly number[]): boolean => {
      const edgeBudgets = inlineBoxLineBudgets(block, measure.lines, inlineBoxes);
      return measure.lines.every(
        (line, index) =>
          line.width + (edgeBudgets[index] ?? 0) <= (line.maxWidth ?? maxWidth) + (appliedBudgets[index] ?? 0),
      );
    };
    const convergeCandidate = async (
      initialMeasure: ParagraphMeasure,
      guards: readonly number[],
    ): Promise<ParagraphMeasure | undefined> => {
      let candidate = initialMeasure;
      const seenLineRanges: Line[][] = [];

      for (let pass = 0; pass < 8; pass += 1) {
        if (seenLineRanges.some((lines) => sameLineRanges(lines, candidate.lines))) return undefined;
        seenLineRanges.push(candidate.lines);

        const edgeBudgets = inlineBoxLineBudgets(block, candidate.lines, inlineBoxes);
        const candidateBudgets = edgeBudgets.map((budget, index) => budget + (guards[index] ?? 0));
        const nextMeasure = await measureParagraphBlock(
          unboxedBlock,
          maxWidth,
          fontContext,
          candidateBudgets,
          emptyParagraphLineMetrics,
        );
        if (sameLineRanges(candidate.lines, nextMeasure.lines))
          return fitsInlineBoxBudgets(nextMeasure, candidateBudgets) ? nextMeasure : undefined;
        candidate = nextMeasure;
      }

      return undefined;
    };
    const preservesTargetLines = (measure: ParagraphMeasure): boolean =>
      inlineBoxes.every(
        (box, index) => lineIndexAtVisibleOffset(block, measure.lines, box.from) >= targetLineIndices[index]!,
      );
    let cleanedMeasure = await measureParagraphBlock(
      unboxedBlock,
      maxWidth,
      fontContext,
      finalEdgeBudgets,
      emptyParagraphLineMetrics,
    );

    for (const [boxIndex, box] of inlineBoxes.entries()) {
      const targetLineIndex = targetLineIndices[boxIndex]!;
      if (lineIndexAtVisibleOffset(block, cleanedMeasure.lines, box.from) >= targetLineIndex) continue;

      const guardLineIndex = Math.max(0, targetLineIndex - 1);
      let lowerGuard = boundaryGuards[guardLineIndex] ?? 0;
      let upperGuard = Math.max(
        lowerGuard,
        (reservedBudgets[guardLineIndex] ?? 0) - (finalEdgeBudgets[guardLineIndex] ?? 0),
      );
      let guardedMeasure = baseMeasure;

      for (let pass = 0; pass < 12; pass += 1) {
        const candidateGuard = (lowerGuard + upperGuard) / 2;
        const candidateBudgets = finalEdgeBudgets.map(
          (budget, index) => budget + (index === guardLineIndex ? candidateGuard : (boundaryGuards[index] ?? 0)),
        );
        const candidateMeasure = await measureParagraphBlock(
          unboxedBlock,
          maxWidth,
          fontContext,
          candidateBudgets,
          emptyParagraphLineMetrics,
        );
        const candidateGuards = [...boundaryGuards];
        candidateGuards[guardLineIndex] = candidateGuard;
        const convergedCandidate = await convergeCandidate(candidateMeasure, candidateGuards);
        if (convergedCandidate && preservesTargetLines(convergedCandidate)) {
          upperGuard = candidateGuard;
          guardedMeasure = convergedCandidate;
        } else {
          lowerGuard = candidateGuard;
        }
      }

      boundaryGuards[guardLineIndex] = upperGuard;
      cleanedMeasure = guardedMeasure;
    }

    const convergedCleanedMeasure = await convergeCandidate(cleanedMeasure, boundaryGuards);
    if (convergedCleanedMeasure && preservesTargetLines(convergedCleanedMeasure)) {
      cleanedMeasure = convergedCleanedMeasure;
    } else {
      const cleanedEdgeBudgets = inlineBoxLineBudgets(block, cleanedMeasure.lines, inlineBoxes);
      const maximumInlineBoxBudget = inlineBoxes.reduce(
        (budget, box) => budget + inlineBoxInlineStart(box, true) + inlineBoxInlineEnd(box, true),
        0,
      );
      let safeBudget = Math.max(maximumInlineBoxBudget, ...reservedBudgets, ...finalEdgeBudgets, ...cleanedEdgeBudgets);
      let fallbackMeasure = cleanedMeasure;
      let fallbackFits = false;
      const seenFallbackRanges: Line[][] = [];

      for (let pass = 0; pass < 8; pass += 1) {
        if (seenFallbackRanges.some((lines) => sameLineRanges(lines, fallbackMeasure.lines))) break;
        seenFallbackRanges.push(fallbackMeasure.lines);

        const observedEdgeBudgets = inlineBoxLineBudgets(block, fallbackMeasure.lines, inlineBoxes);
        safeBudget = Math.max(safeBudget, ...observedEdgeBudgets);
        const fallbackBudgets = observedEdgeBudgets.map((budget) => (budget > 0 ? safeBudget : 0));
        for (const box of inlineBoxes) {
          const boxLineIndex = lineIndexAtVisibleOffset(block, fallbackMeasure.lines, box.from);
          fallbackBudgets[Math.max(0, boxLineIndex - 1)] = safeBudget;
        }

        const nextMeasure = await measureParagraphBlock(
          unboxedBlock,
          maxWidth,
          fontContext,
          fallbackBudgets,
          emptyParagraphLineMetrics,
        );
        fallbackMeasure = nextMeasure;
        fallbackFits = fitsInlineBoxBudgets(nextMeasure, fallbackBudgets);
        if (fallbackFits) break;
      }

      if (!fallbackFits) {
        fallbackMeasure = await measureParagraphBlock(
          unboxedBlock,
          maxWidth,
          fontContext,
          Array.from({ length: visibleTextLength + 1 }, () => safeBudget),
          emptyParagraphLineMetrics,
        );
      }

      cleanedMeasure = fallbackMeasure;
    }

    baseMeasure = cleanedMeasure;
    return applyInlineBoxes(block, baseMeasure, inlineBoxes, maxWidth, fontContext);
  }

  const wordLayout: WordParagraphLayoutOutput | undefined = block.attrs?.wordLayout as
    | WordParagraphLayoutOutput
    | undefined;

  const firstTextRunWithSize = block.runs.find((run): run is TextRun => {
    if (!isTextRun(run) || isBookmarkMarkerRun(run) || isVanishedRun(run)) return false;
    return typeof run.fontSize === 'number';
  });
  const firstRunWithSize =
    firstTextRunWithSize ??
    block.runs.find(
      (run): run is Run & { fontSize: number } =>
        !isVanishedRun(run) &&
        typeof (run as { fontSize?: unknown }).fontSize === 'number' &&
        (run as { fontSize: number }).fontSize > 0,
    );
  const fallbackFontSize = normalizeFontSize(firstRunWithSize?.fontSize, DEFAULT_PARAGRAPH_FONT_SIZE);
  const firstTextRunWithFont = block.runs.find((run): run is TextRun => {
    if (!isTextRun(run) || isBookmarkMarkerRun(run) || isVanishedRun(run)) return false;
    return typeof run.fontFamily === 'string' && run.fontFamily.trim().length > 0;
  });
  const firstRunWithFont =
    firstTextRunWithFont ??
    block.runs.find(
      (run): run is Run & { fontFamily: string } =>
        !isVanishedRun(run) &&
        typeof (run as { fontFamily?: unknown }).fontFamily === 'string' &&
        (run as { fontFamily: string }).fontFamily.trim().length > 0,
    );
  const fallbackFontFamily = firstRunWithFont?.fontFamily ?? DEFAULT_PARAGRAPH_FONT_FAMILY;
  const normalizedRuns = paintedOrphanVariationSelectorRuns(
    normalizeRunsForMeasurement(block.runs as Run[], fallbackFontSize, fallbackFontFamily),
  );
  const hasRenderableParagraphContent = normalizedRuns.some((run) => {
    if (isBookmarkMarkerRun(run)) return false;
    if (isVanishedRun(run)) return false;
    if (isTextRun(run)) return run.text.length > 0;
    return (
      isTabRun(run) ||
      isImageRun(run) ||
      isLineBreakRun(run) ||
      run.kind === 'break' ||
      (run as { kind?: string }).kind === 'placeholder'
    );
  });

  const pageBreakReviewMarkers = normalizedRuns.flatMap((run, runIndex) =>
    isPageBreakDeletionAnchorRun(run) ? [{ run, runIndex }] : [],
  );
  const emptyContentRuns =
    pageBreakReviewMarkers.length === 0
      ? normalizedRuns
      : normalizedRuns.filter((run) => !isPageBreakDeletionAnchorRun(run));
  const includePageBreakReviewMarkers = (line: Line): Line => {
    if (pageBreakReviewMarkers.length === 0) return line;
    const last = normalizedRuns[normalizedRuns.length - 1];
    return {
      ...line,
      fromRun: 0,
      fromChar: 0,
      toRun: normalizedRuns.length - 1,
      toChar: last && isTextRun(last) ? last.text.length : 0,
      segments: [
        ...(line.segments ?? []),
        ...pageBreakReviewMarkers.map(({ run, runIndex }) => ({
          runIndex,
          fromChar: 0,
          toChar: run.text.length,
          width: 0,
        })),
      ],
    };
  };

  const [soleEmptyContentRun] = emptyContentRuns;
  const simpleEmptyParagraphRun =
    emptyContentRuns.length === 1 &&
    soleEmptyContentRun &&
    isEmptyTextRun(soleEmptyContentRun) &&
    !isEmptySdtPlaceholderRun(soleEmptyContentRun)
      ? soleEmptyContentRun
      : null;
  const canUseSimpleEmptyPath =
    inlineLineBudgets === undefined &&
    !block.inlineBoxes?.length &&
    !wordLayout?.marker &&
    !block.attrs?.tabs?.length &&
    !block.attrs?.dropCap &&
    !block.attrs?.dropCapDescriptor &&
    (simpleEmptyParagraphRun != null || emptyContentRuns.length === 0);
  if (canUseSimpleEmptyPath) {
    const spacing = block.attrs?.spacing;
    const fontSize = simpleEmptyParagraphRun?.fontSize ?? DEFAULT_PARAGRAPH_FONT_SIZE;
    const metrics = calculateEmptyParagraphMetrics(
      fontSize,
      spacing,
      simpleEmptyParagraphRun ? getFontInfoFromRun(simpleEmptyParagraphRun, fontContext) : undefined,
      fontContext,
      emptyParagraphLineMetrics,
    );
    return {
      kind: 'paragraph',
      lines: [
        includePageBreakReviewMarkers({
          fromRun: 0,
          fromChar: 0,
          toRun: 0,
          toChar: 0,
          width: 0,
          ...metrics,
        }),
      ],
      totalHeight: metrics.lineHeight,
      measuredAtMaxWidth: maxWidth,
    };
  }

  const ctx = getCanvasContext(fontContext);
  const physicalFamilies = new Map<string, string>();
  const paragraphFontStrings = new Map<string, { font: string; fontFamily: string }>();
  const paragraphFontInfos = new Map<string, FontInfo>();
  const resolveParagraphPhysicalFamily = (run: { fontFamily: string; bold?: boolean; italic?: boolean }): string => {
    const face = faceOf(run);
    const key = `${run.fontFamily}\u0000${face.weight}\u0000${face.style}`;
    const cached = physicalFamilies.get(key);
    if (cached !== undefined) return cached;
    const resolved = fontContext.resolvePhysical(run.fontFamily, face);
    physicalFamilies.set(key, resolved);
    return resolved;
  };
  const resolveParagraphFontString = (run: {
    fontFamily: string;
    fontSize: number;
    bold?: boolean;
    italic?: boolean;
    smallCaps?: boolean;
  }): { font: string; fontFamily: string } => {
    const physicalFamily = resolveParagraphPhysicalFamily(run);
    const key = `${physicalFamily}\u0000${run.fontSize}\u0000${run.bold ? 1 : 0}\u0000${run.italic ? 1 : 0}\u0000${run.smallCaps ? 1 : 0}`;
    const cached = paragraphFontStrings.get(key);
    if (cached) return cached;
    const resolved = buildFontString(run, fontContext, physicalFamily);
    paragraphFontStrings.set(key, resolved);
    return resolved;
  };
  const resolveParagraphFontInfo = (run: TextRun): FontInfo => {
    const physicalFamily = resolveParagraphPhysicalFamily(run);
    const boldKey = run.bold === undefined ? 'u' : run.bold ? '1' : '0';
    const italicKey = run.italic === undefined ? 'u' : run.italic ? '1' : '0';
    const key = `${run.fontFamily}\u0000${physicalFamily}\u0000${lineHeightFontSize(run)}\u0000${boldKey}\u0000${italicKey}`;
    const cached = paragraphFontInfos.get(key);
    if (cached) return cached;
    const resolved = getFontInfoFromRun(run, fontContext, physicalFamily);
    paragraphFontInfos.set(key, resolved);
    return resolved;
  };
  const paragraphWidths = new WeakMap<Run, Map<string, Map<string, number>>>();
  const resolveParagraphRunWidth = (
    text: string,
    font: string,
    _ctx: CanvasRenderingContext2D,
    run: Run,
    startOffset?: number,
  ): number => {
    const displayText = applyTextTransform(text, run, startOffset);
    let widthsByFont = paragraphWidths.get(run);
    if (!widthsByFont) {
      widthsByFont = new Map();
      paragraphWidths.set(run, widthsByFont);
    }
    let widths = widthsByFont.get(font);
    if (!widths) {
      widths = new Map();
      widthsByFont.set(font, widths);
    }
    const cached = widths.get(displayText);
    if (cached !== undefined) return cached;
    const letterSpacing = run.kind === 'text' || run.kind === undefined ? run.letterSpacing || 0 : 0;
    const wordGlyphAdvanceScale =
      run.kind === 'text' || run.kind === undefined ? resolveWordGlyphAdvanceScale(run.fontFamily, displayText) : 1;
    const width = roundValue(
      measuredTextWidth(displayText, font, letterSpacing, ctx) * wordGlyphAdvanceScale * getRunHorizontalScale(run),
    );
    widths.set(displayText, width);
    return width;
  };

  let markerLineFontInfo: FontInfo | undefined;
  const markerInfo: ParagraphMeasure['marker'] | undefined = wordLayout?.marker
    ? (() => {
        const markerText = wordLayout.marker.markerText ?? '';
        const markerRun: TextRun = {
          kind: 'text',
          text: markerText,
          fontFamily: resolveMarkerFontFamily(wordLayout.marker.run.fontFamily),
          fontSize: wordLayout.marker.run.fontSize ?? fallbackFontSize,
          bold: wordLayout.marker.run.bold,
          italic: wordLayout.marker.run.italic,
        };
        const { font: markerFont } = resolveParagraphFontString(markerRun);
        if (markerText.length > 0) markerLineFontInfo = resolveParagraphFontInfo(markerRun);
        const glyphWidth = markerText ? measureText(markerText, markerFont, ctx) : 0;
        const gutter =
          typeof wordLayout.marker.gutterWidthPx === 'number' &&
          isFinite(wordLayout.marker.gutterWidthPx) &&
          wordLayout.marker.gutterWidthPx >= 0
            ? wordLayout.marker.gutterWidthPx
            : LIST_MARKER_GAP;

        const markerBoxWidth = Math.max(0, glyphWidth + LIST_MARKER_GAP);

        return {
          markerWidth: markerBoxWidth,
          markerTextWidth: glyphWidth,
          indentLeft:
            wordLayout.textStartMode === 'paragraph'
              ? (block.attrs?.indent?.left ?? 0)
              : (wordLayout.indentLeftPx ?? 0),
          gutterWidth: gutter,
        } as ParagraphMeasure['marker'];
      })()
    : undefined;

  const WIDTH_FUDGE_PX = 0.5;
  const lines: Line[] = [];
  const indent = block.attrs?.indent;
  const spacing = block.attrs?.spacing;
  const indentLeft = sanitizeIndent(indent?.left);
  const indentRight = sanitizeIndent(indent?.right);
  const firstLine = indent?.firstLine ?? 0;
  const hanging = indent?.hanging ?? 0;
  const isWordLayoutList = Boolean(wordLayout?.marker) && wordLayout?.textStartMode !== 'paragraph';
  const suppressFirstLine = (block.attrs as Record<string, unknown>)?.suppressFirstLineIndent === true;
  const rawFirstLineOffset = suppressFirstLine ? 0 : firstLine - hanging;
  const firstLineTabIndent = indentLeft + (isWordLayoutList && rawFirstLineOffset < 0 ? 0 : rawFirstLineOffset);
  const clampedFirstLineOffset = Math.max(0, rawFirstLineOffset);
  const hasNegativeLeftIndent = indentLeft < 0;
  const allowNegativeFirstLineOffset = !isWordLayoutList && !hasNegativeLeftIndent && rawFirstLineOffset < 0;
  const firstLineOffset = isWordLayoutList
    ? 0
    : allowNegativeFirstLineOffset
      ? rawFirstLineOffset
      : clampedFirstLineOffset;
  const contentWidth = Math.max(1, maxWidth - indentLeft - indentRight);
  const bodyContentWidth = contentWidth;

  let initialAvailableWidth: number;
  const rawTextStartPx = (wordLayout as { textStartPx?: unknown } | undefined)?.textStartPx;
  const textStartPx =
    typeof rawTextStartPx === 'number' && Number.isFinite(rawTextStartPx) ? rawTextStartPx : undefined;
  const resolvedTextStartPx = resolveListTextStartPx(
    wordLayout,
    indentLeft,
    firstLine,
    hanging,
    (markerText: string, marker: MinimalMarker) => {
      const markerRun = {
        fontFamily: resolveMarkerFontFamily(marker.run?.fontFamily),
        fontSize: marker.run?.fontSize ?? fallbackFontSize,
        bold: marker.run?.bold ?? false,
        italic: marker.run?.italic ?? false,
      };
      const { font: markerFont } = resolveParagraphFontString(markerRun);
      return measureText(markerText, markerFont, ctx);
    },
  );
  const effectiveTextStartPx = resolvedTextStartPx ?? textStartPx;
  const hasResolvedTextStartPx = typeof resolvedTextStartPx === 'number' && Number.isFinite(resolvedTextStartPx);
  const shouldUseListTextStartWidth =
    typeof effectiveTextStartPx === 'number' &&
    (hasResolvedTextStartPx ? effectiveTextStartPx !== indentLeft : effectiveTextStartPx > indentLeft);

  if (shouldUseListTextStartWidth) {
    initialAvailableWidth = Math.max(1, maxWidth - effectiveTextStartPx - indentRight);
  } else {
    initialAvailableWidth = Math.max(1, contentWidth - firstLineOffset);
  }

  const tabStops = buildTabStopsPx(
    indent,
    block.attrs?.tabs as TabStop[],
    block.attrs?.tabIntervalTwips as number | undefined,
  );
  const alignmentTabStopsPx = tabStops
    .map((stop, index) => ({ stop, index }))
    .filter(({ stop }) => stop.val === 'end' || stop.val === 'center' || stop.val === 'decimal');
  const useRightAlignedCustomTabs =
    block.attrs?.alignment === 'right' &&
    getParagraphInlineDirection(block.attrs) !== 'rtl' &&
    !isWordLayoutList &&
    !block.runs.some((run) => run.kind === 'tab' && run.positionedTab) &&
    tabStops.some((stop) => stop.source === 'explicit' && stop.val !== 'bar' && stop.val !== 'clear');
  const decimalSeparator = sanitizeDecimalSeparator(block.attrs?.decimalSeparator);

  const barTabStops = tabStops.filter((stop) => stop.val === 'bar');

  const addBarTabsToLine = (line: Line): void => {
    if (barTabStops.length > 0) {
      line.bars = barTabStops.map((stop) => ({ x: stop.pos }));
    }
  };

  const dropCapDescriptor = block.attrs?.dropCapDescriptor;
  let dropCapMeasure: {
    width: number;
    height: number;
    lines: number;
    mode: 'drop' | 'margin';
  } | null = null;

  if (dropCapDescriptor) {
    if (!dropCapDescriptor.run || !dropCapDescriptor.run.text || !dropCapDescriptor.lines) {
      console.warn('Invalid drop cap descriptor - missing required fields:', dropCapDescriptor);
    } else {
      const dropCapMeasured = measureDropCap(ctx, dropCapDescriptor, spacing, fontContext);
      dropCapMeasure = dropCapMeasured;

      (dropCapDescriptor as DropCapDescriptor).measuredWidth = dropCapMeasured.width;
      (dropCapDescriptor as DropCapDescriptor).measuredHeight = dropCapMeasured.height;
    }
  }

  const emptyParagraphRun =
    emptyContentRuns.length === 1 &&
    soleEmptyContentRun &&
    isEmptyTextRun(soleEmptyContentRun) &&
    !isEmptySdtPlaceholderRun(soleEmptyContentRun)
      ? soleEmptyContentRun
      : null;
  if (emptyParagraphRun) {
    const fontSize = emptyParagraphRun.fontSize ?? DEFAULT_PARAGRAPH_FONT_SIZE;
    const metrics = calculateEmptyParagraphMetrics(
      fontSize,
      spacing,
      resolveParagraphFontInfo(emptyParagraphRun),
      fontContext,
      emptyParagraphLineMetrics,
    );
    const emptyLine: Line = {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 0,
      width: 0,
      ...metrics,
    };
    addBarTabsToLine(emptyLine);
    lines.push(includePageBreakReviewMarkers(emptyLine));

    return {
      kind: 'paragraph',
      lines,
      totalHeight: metrics.lineHeight,
      measuredAtMaxWidth: maxWidth,
      ...(markerInfo ? { marker: markerInfo } : {}),
    };
  }

  if (emptyContentRuns.length === 0) {
    const metrics = calculateEmptyParagraphMetrics(
      DEFAULT_PARAGRAPH_FONT_SIZE,
      spacing,
      undefined,
      fontContext,
      emptyParagraphLineMetrics,
    );
    const emptyLine: Line = {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 0,
      width: 0,
      ...metrics,
    };
    addBarTabsToLine(emptyLine);
    lines.push(includePageBreakReviewMarkers(emptyLine));

    return {
      kind: 'paragraph',
      lines,
      totalHeight: metrics.lineHeight,
      measuredAtMaxWidth: maxWidth,
      ...(markerInfo ? { marker: markerInfo } : {}),
    };
  }

  const fallbackFontInfo = firstTextRunWithSize ? resolveParagraphFontInfo(firstTextRunWithSize) : undefined;

  let currentLine: {
    fromRun: number;
    fromChar: number;
    toRun: number;
    toChar: number;
    width: number;
    naturalWidth?: number;
    maxFontSize: number;
    maxFontInfo?: FontInfo;
    fontMetricEnvelope?: FontLineMetricEnvelope;
    maxImageHeight?: number;
    structuralFallbackFontSize?: number;
    structuralFallbackFontInfo?: FontInfo;
    maxWidth: number;
    hasExplicitTabStops?: boolean;
    justifyAfterHangingTab?: boolean;
    segments: NonNullable<Line['segments']>;
    leaders?: Line['leaders'];
    leadingTabSegments?: LineSegment[];
    spaceCount: number;
    tabWidths?: Record<number, number>;
    isLineBreakPlaceholder?: boolean;
    collapsedWrapSpaces?: true;
    imageRunCandidates?: InlineImageCandidate[];
  } | null = null;

  const closeLineWithMetrics = (lineState: NonNullable<typeof currentLine>): Line => {
    if (lines.length === 0 && markerLineFontInfo) {
      if (!lineState.fontMetricEnvelope && lineState.maxFontInfo) {
        addFontInfoToLineMetricEnvelope(lineState, lineState.maxFontInfo, fontContext);
      }
      addFontInfoToLineMetricEnvelope(lineState, markerLineFontInfo, fontContext);
      if (markerLineFontInfo.fontSize > lineState.maxFontSize || !lineState.maxFontInfo) {
        lineState.maxFontInfo = markerLineFontInfo;
      }
      lineState.maxFontSize = Math.max(lineState.maxFontSize, markerLineFontInfo.fontSize);
    }
    const metrics = finalizeLineMetrics(lineState, spacing, fontContext, emptyParagraphLineMetrics);
    const { textLineHeight, ...lineMetrics } = metrics;
    const {
      imageRunCandidates,
      leadingTabSegments,
      fontMetricEnvelope: _fontMetricEnvelope,
      collapsedWrapSpaces: _collapsedWrapSpaces,
      ...rest
    } = lineState;
    const completedLine: Line = { ...rest, ...lineMetrics };
    const alignments = resolveInlineImageAlignments(
      imageRunCandidates,
      lineState.maxFontSize > 0 || (lineState.structuralFallbackFontSize ?? 0) > 0,
      textLineHeight,
    );
    if (alignments) {
      completedLine.inlineImageAlignments = alignments;
    }
    if (useRightAlignedCustomTabs && completedLine.tabWidths) {
      const segmentStarts = new Map<LineSegment, number>();
      let cursorX = 0;
      let extent = completedLine.width;
      for (const segment of completedLine.segments ?? []) {
        const startX = segment.x ?? cursorX;
        segmentStarts.set(segment, startX);
        cursorX = startX + segment.width;
        extent = Math.max(extent, cursorX);
      }
      const translatedSegments = leadingTabSegments?.length
        ? [...completedLine.segments!, ...leadingTabSegments].sort(
            (left, right) => left.runIndex - right.runIndex || left.fromChar - right.fromChar,
          )
        : completedLine.segments!;
      for (const tab of leadingTabSegments ?? []) {
        const next = translatedSegments
          .slice(translatedSegments.indexOf(tab) + 1)
          .find(
            (segment) =>
              !(
                isVanishedRun(runsToProcess[segment.runIndex]) &&
                segment.width === 0 &&
                segment.x === undefined &&
                segment.precedingTabEndX === undefined
              ),
          );
        tab.width =
          (next?.precedingTabEndX ?? next?.x ?? (next ? segmentStarts.get(next) : undefined) ?? tab.x! + tab.width) -
          tab.x!;
        extent = Math.max(extent, tab.x! + tab.width);
      }
      const shift = Math.max(0, lineState.maxWidth - extent);
      if (shift > TAB_EPSILON) {
        completedLine.segments = translatedSegments;
        for (const segment of translatedSegments) {
          const startX = segment.x ?? segmentStarts.get(segment)!;
          segment.x = roundValue(startX + shift);
          if (segment.precedingTabEndX !== undefined) segment.precedingTabEndX += shift;
        }
        completedLine.leaders?.forEach((leader) => {
          leader.from += shift;
          leader.to += shift;
        });
        completedLine.width = roundValue(extent + shift);
        if (completedLine.naturalWidth != null) completedLine.naturalWidth += shift;
      }
    }
    addBarTabsToLine(completedLine);
    return completedLine;
  };

  const getEffectiveWidth = (baseWidth: number, lineIndex = lines.length): number => {
    const boxAdjustedWidth = Math.max(1, baseWidth - (inlineLineBudgets?.[lineIndex] ?? 0));
    if (dropCapMeasure && lineIndex < dropCapMeasure.lines && dropCapMeasure.mode === 'drop') {
      return Math.max(1, boxAdjustedWidth - dropCapMeasure.width);
    }
    return boxAdjustedWidth;
  };

  let lastFontSize = fallbackFontSize;
  let hasSeenTextRun = false;
  let tabStopCursor = 0;
  let pendingTabAlignment: { target: number; val: TabStop['val']; compensateNegativeLeft?: boolean } | null = null;
  let pendingSegmentPrecedingTabEndX: number | undefined;
  let pendingLeader: LeaderDecoration | null = null;
  let pendingRunSpacing = 0;
  let lastAppliedTabAlign: { target: number; val: TabStop['val'] } | null = null;
  const warnedTabVals = new Set<string>();

  let activeTabGroup: {
    measure: TabAlignmentGroupMeasure;
    startX: number;
    currentX: number;
    target: number;
    val: TabStop['val'];
  } | null = null;

  const validateTabStopVal = (stop: TabStopPx): boolean => {
    if (!ALLOWED_TAB_VALS.has(stop.val) && !warnedTabVals.has(stop.val)) {
      warnedTabVals.add(stop.val);
      return false;
    }
    return true;
  };

  const resolveBoundarySpacing = (lineWidth: number, isRunStart: boolean, run: TextRun): number => {
    if (lineWidth <= 0) return 0;
    return isRunStart ? pendingRunSpacing : getScaledLetterSpacing(run);
  };

  const alignPendingTabForWidth = (segmentWidth: number, beforeDecimalWidth?: number): number | undefined => {
    if (!pendingTabAlignment || !currentLine) return undefined;

    if (segmentWidth < 0) {
      segmentWidth = 0;
    }

    const { target, val, compensateNegativeLeft } = pendingTabAlignment;
    let startX = currentLine.width;

    if (val === 'decimal') {
      const beforeWidth = beforeDecimalWidth ?? 0;
      startX = Math.max(0, target - beforeWidth);
    } else if (val === 'end') {
      startX = Math.max(0, target - segmentWidth);
    } else if (val === 'center') {
      startX = Math.max(0, target - segmentWidth / 2);
    } else {
      startX = Math.max(0, target);
    }

    const effectiveIndent = lines.length === 0 ? firstLineTabIndent : indentLeft;

    if (pendingLeader) {
      pendingLeader.to = startX + effectiveIndent;
    }

    currentLine.width = roundValue(startX);
    lastAppliedTabAlign = { target, val };
    pendingTabAlignment = null;
    pendingLeader = null;

    const shouldCompensateNegativeLeft = compensateNegativeLeft === true;
    pendingSegmentPrecedingTabEndX = shouldCompensateNegativeLeft ? startX : undefined;

    return shouldCompensateNegativeLeft ? startX - Math.min(effectiveIndent, 0) : startX;
  };

  const consumePendingPrecedingTabEndX = (): number | undefined => {
    const value = pendingSegmentPrecedingTabEndX;
    pendingSegmentPrecedingTabEndX = undefined;
    return value;
  };
  const clearPendingPrecedingTabEndX = (): void => {
    pendingSegmentPrecedingTabEndX = undefined;
  };

  const alignSegmentAtTab = (
    segmentText: string,
    font: string,
    runContext: Run,
    segmentStartChar: number,
  ): number | undefined => {
    if (!pendingTabAlignment || !currentLine) return undefined;
    const { val } = pendingTabAlignment;

    let segmentWidth = 0;
    let beforeDecimalWidth: number | undefined;

    if (val === 'decimal') {
      const idx = segmentText.indexOf(decimalSeparator);
      if (idx >= 0) {
        const beforeText = segmentText.slice(0, idx);
        beforeDecimalWidth =
          beforeText.length > 0 ? resolveParagraphRunWidth(beforeText, font, ctx, runContext, segmentStartChar) : 0;
      }
      segmentWidth =
        segmentText.length > 0 ? resolveParagraphRunWidth(segmentText, font, ctx, runContext, segmentStartChar) : 0;
    } else if (val === 'end' || val === 'center') {
      segmentWidth =
        segmentText.length > 0 ? resolveParagraphRunWidth(segmentText, font, ctx, runContext, segmentStartChar) : 0;
    }

    return alignPendingTabForWidth(segmentWidth, beforeDecimalWidth);
  };

  const newlineExpandedRuns = expandRunsForInlineNewlines(normalizedRuns as Run[]);
  let runsToProcess: Run[] = newlineExpandedRuns;
  let runIndexMap = runsToProcess.map((_, index) => index);
  let runCharOffsetMap = runsToProcess.map(() => 0);
  if (runsToProcess.some((run) => isTextRun(run) && typeof run.text === 'string' && run.text.includes('\t'))) {
    const expandedRuns: Run[] = [];
    const expandedRunIndexMap: number[] = [];
    const expandedRunCharOffsetMap: number[] = [];
    for (let runIndex = 0; runIndex < runsToProcess.length; runIndex += 1) {
      const run = runsToProcess[runIndex];
      const originalRunIndex = runIndexMap[runIndex] ?? runIndex;
      const originalRunCharOffset = runCharOffsetMap[runIndex] ?? 0;
      if (!isTextRun(run) || typeof run.text !== 'string' || !run.text.includes('\t')) {
        expandedRuns.push(run);
        expandedRunIndexMap.push(originalRunIndex);
        expandedRunCharOffsetMap.push(originalRunCharOffset);
        continue;
      }
      const textRun = run;
      let buffer = '';
      let cursor = textRun.pmStart ?? 0;
      const text = textRun.text;
      for (let i = 0; i < text.length; i += 1) {
        const char = text[i];
        if (char === '\t') {
          if (buffer.length > 0) {
            expandedRuns.push({
              ...textRun,
              text: buffer,
              pmStart: cursor - buffer.length,
              pmEnd: cursor,
            });
            expandedRunIndexMap.push(originalRunIndex);
            expandedRunCharOffsetMap.push(originalRunCharOffset + i - buffer.length);
            buffer = '';
          }
          const tabRun: TabRun = {
            kind: 'tab',
            text: '\t',
            fontFamily: textRun.fontFamily,
            fontSize: textRun.fontSize,
            pmStart: cursor,
            pmEnd: cursor + 1,
            vanish: textRun.vanish,
            tabStops: block.attrs?.tabs as TabStop[] | undefined,
            indent,
            leader: (textRun as unknown as TabRun)?.leader ?? null,
            sdt: textRun.sdt,
          };
          if (textRun.bold !== undefined) tabRun.bold = textRun.bold;
          if (textRun.italic !== undefined) tabRun.italic = textRun.italic;
          expandedRuns.push(tabRun);
          expandedRunIndexMap.push(originalRunIndex);
          expandedRunCharOffsetMap.push(originalRunCharOffset + i);
          cursor += 1;
          continue;
        }
        buffer += char;
        cursor += 1;
      }
      if (buffer.length > 0) {
        expandedRuns.push({
          ...textRun,
          text: buffer,
          pmStart: cursor - buffer.length,
          pmEnd: cursor,
        });
        expandedRunIndexMap.push(originalRunIndex);
        expandedRunCharOffsetMap.push(originalRunCharOffset + text.length - buffer.length);
      }
    }
    runsToProcess = expandedRuns;
    runIndexMap = expandedRunIndexMap;
    runCharOffsetMap = expandedRunCharOffsetMap;
  }
  if (hasRenderableParagraphContent) {
    const filteredRuns: Run[] = [];
    const filteredRunIndexMap: number[] = [];
    const filteredRunCharOffsetMap: number[] = [];
    for (let runIndex = 0; runIndex < runsToProcess.length; runIndex += 1) {
      const run = runsToProcess[runIndex];
      if (isBookmarkMarkerRun(run)) continue;
      filteredRuns.push(run);
      filteredRunIndexMap.push(runIndexMap[runIndex] ?? runIndex);
      filteredRunCharOffsetMap.push(runCharOffsetMap[runIndex] ?? 0);
    }
    if (filteredRuns.length > 0) {
      runsToProcess = filteredRuns;
      runIndexMap = filteredRunIndexMap;
      runCharOffsetMap = filteredRunCharOffsetMap;
    }
  }
  const totalTabRuns = runsToProcess.reduce(
    (count, run) => (isTabRun(run) && !isVanishedRun(run) ? count + 1 : count),
    0,
  );
  const paragraphEndsWithTerminalTabBreak =
    runsToProcess.length >= 2 &&
    isLineBreakRun(runsToProcess[runsToProcess.length - 1]) &&
    isTabRun(runsToProcess[runsToProcess.length - 2]);
  const endsAtLineBoundary = (runIndex: number): boolean => {
    for (let nextRunIndex = runIndex + 1; nextRunIndex < runsToProcess.length; nextRunIndex += 1) {
      const nextRun = runsToProcess[nextRunIndex];
      if (isVanishedRun(nextRun)) continue;
      if (isTextRun(nextRun) && /^[ ]*$/.test(nextRun.text)) continue;
      return isLineBreakRun(nextRun) || nextRun.kind === 'break';
    }
    return true;
  };

  const trimTrailingWrapSpaces = (
    lineToTrim: NonNullable<typeof currentLine>,
    preserveSegmentSourceRanges = false,
  ): void => {
    const lastRun = runsToProcess[lineToTrim.toRun];
    if (!lastRun || !('text' in lastRun) || typeof lastRun.text !== 'string') return;

    const sliceStart = lineToTrim.toRun === lineToTrim.fromRun ? lineToTrim.fromChar : 0;
    const sliceEnd = lineToTrim.toChar;
    if (sliceEnd <= sliceStart) return;

    const sliceText = lastRun.text.slice(sliceStart, sliceEnd);
    let trimCount = 0;
    for (let i = sliceText.length - 1; i >= 0 && sliceText[i] === ' '; i -= 1) {
      trimCount += 1;
    }
    if (trimCount === 0) return;

    if (lineToTrim.fromRun === lineToTrim.toRun && sliceText.trim().length === 0) {
      return;
    }

    const keptText = sliceText.slice(0, Math.max(0, sliceText.length - trimCount));
    const { font } = resolveParagraphFontString(
      lastRun as { fontFamily: string; fontSize: number; bold?: boolean; italic?: boolean },
    );
    const fullWidth = resolveParagraphRunWidth(sliceText, font, ctx, lastRun, sliceStart);
    const keptWidth = keptText.length > 0 ? resolveParagraphRunWidth(keptText, font, ctx, lastRun, sliceStart) : 0;
    const delta = Math.max(0, fullWidth - keptWidth);

    const paintEnd = sliceEnd - trimCount;
    for (const segment of preserveSegmentSourceRanges ? [] : lineToTrim.segments) {
      if (segment.runIndex !== lineToTrim.toRun || segment.toChar <= paintEnd) continue;
      segment.toChar = Math.max(segment.fromChar, paintEnd);
      segment.width = resolveParagraphRunWidth(
        lastRun.text.slice(segment.fromChar, segment.toChar),
        font,
        ctx,
        lastRun,
        segment.fromChar,
      );
    }
    lineToTrim.width = roundValue(Math.max(0, lineToTrim.width - delta));
    lineToTrim.spaceCount = Math.max(0, lineToTrim.spaceCount - trimCount);

    if (lineToTrim.naturalWidth != null) {
      lineToTrim.naturalWidth = roundValue(Math.max(0, lineToTrim.naturalWidth - delta));
    }
  };

  const collapseTerminalWrapSpaces = (
    lineToExtend: NonNullable<typeof currentLine>,
    runIndex: number,
    fromChar: number,
    toChar: number,
  ): void => {
    if (!lineToExtend.collapsedWrapSpaces) {
      trimTrailingWrapSpaces(lineToExtend, true);
      lineToExtend.collapsedWrapSpaces = true;
    }
    lineToExtend.toRun = runIndex;
    lineToExtend.toChar = toChar;
    appendSegment(lineToExtend.segments, runIndex, fromChar, toChar, 0);
  };

  const tabSegmentInfo = new Map<number, { localOrdinal: number; segmentTotal: number }>();
  {
    let segmentTabRunIndices: number[] = [];
    const closeSegment = () => {
      const total = segmentTabRunIndices.length;
      segmentTabRunIndices.forEach((runIdx, ord) => {
        tabSegmentInfo.set(runIdx, { localOrdinal: ord, segmentTotal: total });
      });
      segmentTabRunIndices = [];
    };
    for (let i = 0; i < runsToProcess.length; i++) {
      const r = runsToProcess[i];
      if (isLineBreakRun(r) || (r.kind === 'break' && (r as { breakType?: string }).breakType === 'line')) {
        closeSegment();
      } else if (isTabRun(r) && !isVanishedRun(r)) {
        segmentTabRunIndices.push(i);
      }
    }
    closeSegment();
  }

  const getAlignmentStopForOrdinal = (ordinal: number, runIdx?: number): { stop: TabStopPx; index: number } | null => {
    if (alignmentTabStopsPx.length === 0 || totalTabRuns === 0 || !Number.isFinite(ordinal)) {
      return null;
    }
    let scopeOrdinal = ordinal;
    let scopeTotal = totalTabRuns;
    if (runIdx !== undefined) {
      const info = tabSegmentInfo.get(runIdx);
      if (info) {
        scopeOrdinal = info.localOrdinal;
        scopeTotal = info.segmentTotal;
      }
    }
    if (scopeOrdinal < 0 || scopeOrdinal >= scopeTotal) return null;
    const remainingTabs = scopeTotal - scopeOrdinal - 1;
    const targetIndex = alignmentTabStopsPx.length - 1 - remainingTabs;
    if (targetIndex < 0 || targetIndex >= alignmentTabStopsPx.length) return null;
    return alignmentTabStopsPx[targetIndex];
  };

  const tocPageTabIndex = block.attrs?.isTocEntry
    ? runsToProcess.reduce((last, run, index) => (isTabRun(run) && !isVanishedRun(run) ? index : last), -1)
    : -1;
  const tocPageTab = tocPageTabIndex >= 0 ? getAlignmentStopForOrdinal(totalTabRuns - 1, tocPageTabIndex)?.stop : null;
  const tocPageNumberWidth =
    tocPageTab?.val === 'end'
      ? measureTabAlignmentGroup(tocPageTabIndex + 1, runsToProcess, ctx, decimalSeparator, fontContext).totalWidth
      : 0;
  const textWrapWidth = (width: number, runIndex: number, lineIndex = lines.length): number => {
    if (!tocPageTab || tocPageNumberWidth <= 0 || runIndex >= tocPageTabIndex) return width;
    const lineIndent = lineIndex === 0 ? firstLineTabIndent : indentLeft;
    return Math.max(1, Math.min(width, tocPageTab.pos - lineIndent) - tocPageNumberWidth);
  };

  let sequentialTabIndex = 0;
  let wordBoundariesUntilCheckpoint = WORD_BOUNDARIES_PER_MEASUREMENT_CHECKPOINT;
  for (let runIndex = 0; runIndex < runsToProcess.length; runIndex++) {
    const runCheckpoint = measurementCheckpointIfDue(fontContext);
    if (runCheckpoint) await runCheckpoint;
    const run = runsToProcess[runIndex];

    if ((run as Run).kind === 'break') {
      const hasOnlyPageBreakReviewMarkers =
        currentLine &&
        currentLine.maxFontSize === 0 &&
        currentLine.segments.length > 0 &&
        currentLine.segments.every((segment) => isPageBreakDeletionAnchorRun(runsToProcess[segment.runIndex]));
      if (currentLine && !hasOnlyPageBreakReviewMarkers) {
        const completedLine: Line = closeLineWithMetrics(currentLine);
        lines.push(completedLine);
        currentLine = null;
      } else {
        const metrics = calculateTypographyMetrics(fallbackFontSize, spacing, fallbackFontInfo, fontContext);
        const emptyLine: Line = {
          fromRun: currentLine?.fromRun ?? runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: 0,
          width: 0,
          segments: currentLine?.segments ?? [],
          ...metrics,
        };
        addBarTabsToLine(emptyLine);
        lines.push(emptyLine);
        currentLine = null;
      }
      tabStopCursor = 0;
      pendingTabAlignment = null;
      pendingLeader = null;
      lastAppliedTabAlign = null;
      pendingRunSpacing = 0;
      continue;
    }

    if (isLineBreakRun(run)) {
      const lineBreakFontInfo = hasSeenTextRun ? undefined : fallbackFontInfo;
      if (currentLine) {
        const completedLine: Line = closeLineWithMetrics(currentLine);
        lines.push(completedLine);
      } else {
        const metrics = calculateTypographyMetrics(lastFontSize, spacing, lineBreakFontInfo, fontContext);
        const emptyLine: Line = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: 0,
          width: 0,
          maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
          segments: [],
          ...metrics,
        };
        addBarTabsToLine(emptyLine);
        lines.push(emptyLine);
      }

      const hadPreviousLine = lines.length > 0;
      const nextLineMaxWidth: number = hadPreviousLine
        ? getEffectiveWidth(bodyContentWidth)
        : getEffectiveWidth(initialAvailableWidth);
      currentLine = {
        fromRun: runIndex,
        fromChar: 0,
        toRun: runIndex,
        toChar: 0,
        width: 0,
        maxFontSize: lastFontSize,
        maxFontInfo: lineBreakFontInfo,
        maxWidth: nextLineMaxWidth,
        segments: [],
        spaceCount: 0,
        isLineBreakPlaceholder: true,
      };
      tabStopCursor = 0;
      pendingTabAlignment = null;
      pendingLeader = null;
      lastAppliedTabAlign = null;
      pendingRunSpacing = 0;
      continue;
    }

    if (currentLine?.isLineBreakPlaceholder) {
      currentLine.fromRun = runIndex;
      currentLine.toRun = runIndex;
      currentLine.isLineBreakPlaceholder = false;
    }

    if (isTabRun(run) && isVanishedRun(run)) {
      const hiddenLength = run.text.length;
      if (!currentLine) {
        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: hiddenLength,
          width: 0,
          maxFontSize: 0,
          maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
          segments: [{ runIndex, fromChar: 0, toChar: hiddenLength, width: 0 }],
          spaceCount: 0,
          structuralFallbackFontSize: lineHeightFontSize(run as unknown as TextRun),
          structuralFallbackFontInfo: resolveParagraphFontInfo(run as unknown as TextRun),
        };
      } else {
        currentLine.toRun = runIndex;
        currentLine.toChar = hiddenLength;
        appendSegment(currentLine.segments, runIndex, 0, hiddenLength, 0);
        if (currentLine.maxFontSize <= 0) {
          currentLine.structuralFallbackFontSize ??= lineHeightFontSize(run as unknown as TextRun);
          currentLine.structuralFallbackFontInfo ??= resolveParagraphFontInfo(run as unknown as TextRun);
        }
      }

      run.width = 0;
      const blockRunIndex = runIndexMap[runIndex] ?? runIndex;
      if (!currentLine.tabWidths) currentLine.tabWidths = {};
      currentLine.tabWidths[blockRunIndex] = 0;
      pendingRunSpacing = 0;
      continue;
    }

    if (isTabRun(run)) {
      activeTabGroup = null;
      pendingLeader = null;
      const positioned = (run as TabRun).positionedTab;
      if (positioned && currentLine?.segments?.length) {
        const lineIndent = lines.length === 0 ? firstLineTabIndent : indentLeft;
        const boundary = positioned.relativeTo === 'margin' ? maxWidth : currentLine.maxWidth + lineIndent;
        const target =
          positioned.alignment === 'start'
            ? lineIndent
            : positioned.alignment === 'center'
              ? positioned.relativeTo === 'margin'
                ? boundary / 2
                : lineIndent + (boundary - lineIndent) / 2
              : boundary;
        if (target < currentLine.width + lineIndent - TAB_EPSILON) {
          trimTrailingWrapSpaces(currentLine);
          lines.push(closeLineWithMetrics(currentLine));
          currentLine = null;
          tabStopCursor = 0;
          pendingTabAlignment = null;
          lastAppliedTabAlign = null;
        }
      }

      if (!currentLine) {
        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: 1,
          width: 0,
          maxFontSize: lastFontSize,
          maxFontInfo: hasSeenTextRun
            ? undefined
            : (fallbackFontInfo ?? resolveParagraphFontInfo(run as unknown as TextRun)),
          maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
          segments: [],
          spaceCount: 0,
        };
      }

      const originX = currentLine.width;
      const effectiveIndent = lines.length === 0 ? firstLineTabIndent : indentLeft;
      const absCurrentX: number = currentLine.width + effectiveIndent;
      let stop: TabStopPx | undefined;
      let target: number;
      const resolvedTabIndex =
        typeof (run as TabRun).tabIndex === 'number' && Number.isFinite((run as TabRun).tabIndex)
          ? (run as TabRun).tabIndex!
          : sequentialTabIndex;
      sequentialTabIndex = Math.max(sequentialTabIndex, resolvedTabIndex + 1);
      if (positioned) {
        const boundary = positioned.relativeTo === 'margin' ? maxWidth : currentLine.maxWidth + effectiveIndent;
        target =
          positioned.alignment === 'start'
            ? effectiveIndent
            : positioned.alignment === 'center'
              ? positioned.relativeTo === 'margin'
                ? boundary / 2
                : effectiveIndent + (boundary - effectiveIndent) / 2
              : boundary;
        stop = {
          pos: target,
          val: positioned.alignment,
          leader: (run as TabRun).leader ?? undefined,
          source: 'explicit',
        };
      } else {
        const greedy = getNextTabStopPx(absCurrentX, tabStops, tabStopCursor);
        const greedyOnDefault = greedy.stop?.source === 'default';
        const nextCustomIndex: number = useRightAlignedCustomTabs
          ? tabStops.findIndex(
              (candidate, index) =>
                index >= tabStopCursor &&
                candidate.source === 'explicit' &&
                candidate.val !== 'bar' &&
                candidate.val !== 'clear' &&
                candidate.pos > absCurrentX + TAB_EPSILON,
            )
          : -1;
        const forcedAlignment: { stop: TabStopPx; index: number } | null =
          nextCustomIndex >= 0
            ? { stop: tabStops[nextCustomIndex], index: nextCustomIndex }
            : !useRightAlignedCustomTabs && greedyOnDefault
              ? getAlignmentStopForOrdinal(resolvedTabIndex, runIndex)
              : null;
        if (forcedAlignment && forcedAlignment.stop.pos > absCurrentX + TAB_EPSILON) {
          stop = forcedAlignment.stop;
          target = forcedAlignment.stop.pos;
          tabStopCursor = forcedAlignment.index + 1;
        } else {
          target = greedy.target;
          tabStopCursor = greedy.nextIndex;
          stop = greedy.stop;
        }
      }
      const maxAbsWidth: number = currentLine.maxWidth + effectiveIndent;
      const clampedTarget: number = positioned ? target : Math.min(target, maxAbsWidth);
      const tabAdvance = Math.max(0, clampedTarget - absCurrentX);
      currentLine.width = roundValue(currentLine.width + tabAdvance);
      if (stop?.source === 'explicit') {
        currentLine.hasExplicitTabStops = true;
        currentLine.justifyAfterHangingTab =
          lines.length === 0 &&
          totalTabRuns === 1 &&
          !isWordLayoutList &&
          !positioned &&
          rawFirstLineOffset < 0 &&
          stop.val === 'start' &&
          (!stop.leader || stop.leader === 'none') &&
          Math.abs(clampedTarget - indentLeft) < TAB_EPSILON &&
          runsToProcess.slice(0, runIndex).every((prefix) => !isTextRun(prefix) || !/[ \u00a0]/.test(prefix.text));
      }
      (run as TabRun & { width?: number }).width = tabAdvance;
      const blockRunIndex = runIndexMap[runIndex] ?? runIndex;
      if (!currentLine.tabWidths) currentLine.tabWidths = {};
      currentLine.tabWidths[blockRunIndex] = tabAdvance;
      if (useRightAlignedCustomTabs && currentLine.segments.every((segment) => segment.width === 0)) {
        (currentLine.leadingTabSegments ??= []).push({
          runIndex,
          fromChar: 0,
          toChar: 1,
          x: originX,
          width: tabAdvance,
        });
      }

      if (currentLine.maxFontSize <= 0) {
        currentLine.maxFontInfo = resolveParagraphFontInfo(run as unknown as TextRun);
      }
      currentLine.maxFontSize = Math.max(currentLine.maxFontSize, lastFontSize);
      currentLine.toRun = runIndex;
      currentLine.toChar = 1;
      let currentLeader: LeaderDecoration | null = null;

      if (stop && stop.leader && stop.leader !== 'none') {
        const leaderStyle: 'heavy' | 'dot' | 'hyphen' | 'underscore' | 'middleDot' = stop.leader;
        const from = Math.min(originX + effectiveIndent, clampedTarget);
        const to = Math.max(originX + effectiveIndent, clampedTarget);
        if (!currentLine.leaders) currentLine.leaders = [];
        currentLeader = { from, to, style: leaderStyle };
        currentLine.leaders.push(currentLeader);
      }

      if (stop) {
        validateTabStopVal(stop);

        if (stop.val === 'end' || stop.val === 'center' || stop.val === 'decimal') {
          const groupMeasure = measureTabAlignmentGroup(
            runIndex + 1,
            runsToProcess,
            ctx,
            decimalSeparator,
            fontContext,
          );

          if (groupMeasure.totalWidth > 0) {
            const relativeTarget: number = clampedTarget - effectiveIndent;
            let groupStartX: number;
            if (stop.val === 'end') {
              groupStartX = Math.max(0, relativeTarget - groupMeasure.totalWidth);
            } else if (stop.val === 'center') {
              groupStartX = Math.max(0, relativeTarget - groupMeasure.totalWidth / 2);
            } else {
              const beforeDecimal = groupMeasure.beforeDecimalWidth ?? groupMeasure.totalWidth;
              groupStartX = Math.max(0, relativeTarget - beforeDecimal);
            }

            if (currentLeader) {
              currentLeader.to = groupStartX + effectiveIndent;
            }

            activeTabGroup = {
              measure: groupMeasure,
              startX: groupStartX,
              currentX: groupStartX,
              target: relativeTarget,
              val: stop.val,
            };

            currentLine.width = roundValue(groupStartX);
          }

          pendingTabAlignment = null;
          pendingLeader = null;
        } else {
          const relativeTarget = clampedTarget - effectiveIndent;
          pendingTabAlignment = {
            target: relativeTarget,
            val: stop.val,
            compensateNegativeLeft:
              stop.val === 'start' && indentLeft < 0 && effectiveIndent === indentLeft && stop.source !== 'explicit',
          };
        }
      } else {
        pendingTabAlignment = null;
        pendingLeader = null;
      }
      pendingRunSpacing = 0;
      continue;
    }

    if (isImageRun(run)) {
      const visualSize = resolveInlineImageVisualSize(run);
      const imageRunFontSize = isValidFontSize(run.fontSize) ? run.fontSize : undefined;
      const leftSpace = run.distLeft ?? 0;
      const rightSpace = run.distRight ?? 0;
      const imageWidth = visualSize.width + leftSpace + rightSpace;

      const topSpace = run.distTop ?? 0;
      const bottomSpace = run.distBottom ?? 0;
      const imageHeight = visualSize.height + topSpace + bottomSpace;

      let imageStartX: number | undefined;
      if (activeTabGroup && currentLine) {
        imageStartX = activeTabGroup.currentX;
        activeTabGroup.currentX = roundValue(activeTabGroup.currentX + imageWidth);
      } else if (pendingTabAlignment && currentLine) {
        imageStartX = alignPendingTabForWidth(imageWidth);
      }
      const imagePrecedingTabEndX = imageStartX !== undefined ? consumePendingPrecedingTabEndX() : undefined;

      if (!currentLine) {
        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: 1,
          width: imageWidth,
          maxFontSize: 0,
          maxImageHeight: imageHeight,
          maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
          spaceCount: 0,
          ...(imageRunFontSize != null
            ? {
                structuralFallbackFontSize: imageRunFontSize,
                structuralFallbackFontInfo: resolveParagraphFontInfo(run as unknown as TextRun),
              }
            : {}),
          imageRunCandidates: [makeInlineImageCandidate(runIndex, run, imageWidth, imageHeight)],
          segments: [
            {
              runIndex,
              fromChar: 0,
              toChar: 1,
              width: imageWidth,
              ...(imageStartX !== undefined ? { x: imageStartX } : {}),
              ...(imagePrecedingTabEndX !== undefined ? { precedingTabEndX: imagePrecedingTabEndX } : {}),
            },
          ],
        };
        pendingRunSpacing = 0;
        if (activeTabGroup && runIndex + 1 >= activeTabGroup.measure.endRunIndex) {
          activeTabGroup = null;
        }
        continue;
      }

      const appliedTabAlign: { target: number; val: TabStop['val'] } | null = lastAppliedTabAlign;

      const skipFitCheck = activeTabGroup !== null;
      if (!skipFitCheck && currentLine.width + imageWidth > currentLine.maxWidth && currentLine.width > 0) {
        trimTrailingWrapSpaces(currentLine);
        const completedLine: Line = closeLineWithMetrics(currentLine);
        lines.push(completedLine);
        tabStopCursor = 0;
        pendingTabAlignment = null;
        pendingLeader = null;
        lastAppliedTabAlign = null;
        activeTabGroup = null;

        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: 1,
          width: imageWidth,
          maxFontSize: 0,
          maxImageHeight: imageHeight,
          maxWidth: getEffectiveWidth(bodyContentWidth),
          spaceCount: 0,
          imageRunCandidates: [makeInlineImageCandidate(runIndex, run, imageWidth, imageHeight)],
          segments: [
            {
              runIndex,
              fromChar: 0,
              toChar: 1,
              width: imageWidth,
            },
          ],
        };
      } else {
        currentLine.toRun = runIndex;
        currentLine.toChar = 1;
        currentLine.width = roundValue(currentLine.width + imageWidth);
        currentLine.maxImageHeight = Math.max(currentLine.maxImageHeight ?? 0, imageHeight);
        (currentLine.imageRunCandidates ??= []).push(makeInlineImageCandidate(runIndex, run, imageWidth, imageHeight));
        if (!currentLine.segments) currentLine.segments = [];
        currentLine.segments.push({
          runIndex,
          fromChar: 0,
          toChar: 1,
          width: imageWidth,
          ...(imageStartX !== undefined ? { x: imageStartX } : {}),
          ...(imagePrecedingTabEndX !== undefined ? { precedingTabEndX: imagePrecedingTabEndX } : {}),
        });
      }

      if (activeTabGroup && runIndex + 1 >= activeTabGroup.measure.endRunIndex) {
        activeTabGroup = null;
      }

      const tabAlign = appliedTabAlign as { target: number; val: TabStop['val'] } | null;
      if (tabAlign && currentLine && tabAlign.val === 'end') {
        currentLine.width = roundValue(tabAlign.target);
      }
      lastAppliedTabAlign = null;
      pendingRunSpacing = 0;

      continue;
    }

    if (run.kind === 'math') {
      const mathRun = run as { width: number; height: number };
      const mathWidth = mathRun.width ?? 20;
      const mathHeight = mathRun.height ?? 24;

      if (!currentLine) {
        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: 1,
          width: mathWidth,
          maxFontSize: lastFontSize,
          maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
          segments: [{ runIndex, fromChar: 0, toChar: 1, width: mathWidth }],
          spaceCount: 0,
          maxImageHeight: mathHeight,
        };
      } else {
        currentLine.toRun = runIndex;
        currentLine.toChar = 1;
        currentLine.width = roundValue(currentLine.width + mathWidth);
        currentLine.maxImageHeight = Math.max(currentLine.maxImageHeight ?? 0, mathHeight);
        if (!currentLine.segments) currentLine.segments = [];
        currentLine.segments.push({ runIndex, fromChar: 0, toChar: 1, width: mathWidth });
      }
      pendingRunSpacing = 0;
      continue;
    }

    if (isFieldAnnotationRun(run)) {
      const rawDisplayText = run.displayLabel || '';
      const displayText = applyTextTransform(rawDisplayText, run);

      const annotationFontSize =
        typeof run.fontSize === 'number'
          ? run.fontSize
          : typeof run.fontSize === 'string'
            ? parseFloat(run.fontSize) || DEFAULT_FIELD_ANNOTATION_FONT_SIZE
            : DEFAULT_FIELD_ANNOTATION_FONT_SIZE;
      const annotationFontFamily = fontContext.resolvePhysical(run.fontFamily || 'Arial, sans-serif', faceOf(run));

      const fontWeight = run.bold ? 'bold' : 'normal';
      const fontStyle = run.italic ? 'italic' : 'normal';
      const annotationFont = `${fontStyle} ${fontWeight} ${annotationFontSize}px ${annotationFontFamily}`;
      ctx.font = annotationFont;

      const textWidth = displayText ? measuredTextWidth(displayText, annotationFont, 0, ctx) : 0;

      const annotationHorizontalPadding = run.highlighted === false ? 0 : FIELD_ANNOTATION_PILL_PADDING;
      const annotationVerticalPadding = run.highlighted === false ? 0 : FIELD_ANNOTATION_VERTICAL_PADDING;

      const annotationWidth = textWidth + annotationHorizontalPadding;

      let annotationHeight = annotationFontSize * FIELD_ANNOTATION_LINE_HEIGHT_MULTIPLIER + annotationVerticalPadding;

      if (run.variant === 'signature' && run.imageSrc) {
        const signatureHeight = 28 + annotationVerticalPadding;
        annotationHeight = Math.max(annotationHeight, signatureHeight);
      }

      if (run.variant === 'image' && run.imageSrc && run.size?.height) {
        const imageHeight = run.size.height + annotationVerticalPadding;
        annotationHeight = Math.max(annotationHeight, imageHeight);
      }

      if (run.variant === 'html' && run.size?.height) {
        annotationHeight = Math.max(annotationHeight, run.size.height);
      }

      let annotationStartX: number | undefined;
      if (pendingTabAlignment && currentLine) {
        annotationStartX = alignPendingTabForWidth(annotationWidth);
      }
      const annotationPrecedingTabEndX = annotationStartX !== undefined ? consumePendingPrecedingTabEndX() : undefined;

      if (!currentLine) {
        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: 1,
          width: annotationWidth,
          maxFontSize: annotationHeight,
          maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
          spaceCount: 0,
          segments: [
            {
              runIndex,
              fromChar: 0,
              toChar: 1,
              width: annotationWidth,
              ...(annotationStartX !== undefined ? { x: annotationStartX } : {}),
              ...(annotationPrecedingTabEndX !== undefined ? { precedingTabEndX: annotationPrecedingTabEndX } : {}),
            },
          ],
        };
        pendingRunSpacing = 0;
        continue;
      }

      if (currentLine.width + annotationWidth > currentLine.maxWidth && currentLine.width > 0) {
        trimTrailingWrapSpaces(currentLine);
        const completedLine: Line = closeLineWithMetrics(currentLine);
        lines.push(completedLine);
        tabStopCursor = 0;
        pendingTabAlignment = null;
        pendingLeader = null;
        lastAppliedTabAlign = null;

        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: 1,
          width: annotationWidth,
          maxFontSize: annotationHeight,
          maxWidth: getEffectiveWidth(bodyContentWidth),
          spaceCount: 0,
          segments: [
            {
              runIndex,
              fromChar: 0,
              toChar: 1,
              width: annotationWidth,
            },
          ],
        };
      } else {
        currentLine.toRun = runIndex;
        currentLine.toChar = 1;
        currentLine.width = roundValue(currentLine.width + annotationWidth);
        currentLine.maxFontSize = Math.max(currentLine.maxFontSize, annotationHeight);
        if (!currentLine.segments) currentLine.segments = [];
        currentLine.segments.push({
          runIndex,
          fromChar: 0,
          toChar: 1,
          width: annotationWidth,
          ...(annotationStartX !== undefined ? { x: annotationStartX } : {}),
          ...(annotationPrecedingTabEndX !== undefined ? { precedingTabEndX: annotationPrecedingTabEndX } : {}),
        });
      }

      const tabAlign = lastAppliedTabAlign as { target: number; val: TabStop['val'] } | null;
      if (tabAlign && currentLine && tabAlign.val === 'end') {
        currentLine.width = roundValue(tabAlign.target);
      }
      lastAppliedTabAlign = null;
      pendingRunSpacing = 0;

      continue;
    }

    if (!('text' in run) || !('fontSize' in run)) {
      pendingRunSpacing = 0;
      continue;
    }
    const textRun: TextRun = run;

    if (isEmptySdtPlaceholderRun(textRun)) {
      const placeholderFont = resolveParagraphFontString(textRun).font;
      const checkboxText = checkboxPlaceholderText(textRun);
      const placeholderText = applyTextTransform(checkboxText ?? EMPTY_SDT_PLACEHOLDER_TEXT, textRun);
      const measuredPlaceholderWidth =
        measuredTextWidth(placeholderText, placeholderFont, textRun.letterSpacing ?? 0, ctx) *
        getRunHorizontalScale(textRun);
      const fallbackPlaceholderWidth =
        placeholderText.length * textRun.fontSize * 0.45 * getRunHorizontalScale(textRun);
      const placeholderWidth =
        (textRun.visualPlaceholder === 'emptyInlineSdt' && checkboxText == null) ||
        (textRun.sdt?.type === 'structuredContent' && textRun.sdt.appearance === 'hidden')
          ? 0
          : measuredPlaceholderWidth > 0
            ? measuredPlaceholderWidth
            : fallbackPlaceholderWidth;

      if (!currentLine) {
        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: 0,
          width: placeholderWidth,
          maxFontSize: lineHeightFontSize(textRun),
          maxFontInfo: resolveParagraphFontInfo(textRun),
          maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
          segments: [{ runIndex, fromChar: 0, toChar: 0, width: placeholderWidth }],
          spaceCount: 0,
        };
      } else {
        const boundarySpacing = resolveBoundarySpacing(currentLine.width, true, textRun);
        if (
          currentLine.width + boundarySpacing + placeholderWidth > currentLine.maxWidth - WIDTH_FUDGE_PX &&
          currentLine.width > 0
        ) {
          trimTrailingWrapSpaces(currentLine);
          const completedLine: Line = closeLineWithMetrics(currentLine);
          lines.push(completedLine);
          tabStopCursor = 0;
          pendingTabAlignment = null;
          pendingLeader = null;
          lastAppliedTabAlign = null;
          activeTabGroup = null;

          currentLine = {
            fromRun: runIndex,
            fromChar: 0,
            toRun: runIndex,
            toChar: 0,
            width: placeholderWidth,
            maxFontSize: lineHeightFontSize(textRun),
            maxFontInfo: resolveParagraphFontInfo(textRun),
            maxWidth: getEffectiveWidth(bodyContentWidth),
            segments: [{ runIndex, fromChar: 0, toChar: 0, width: placeholderWidth }],
            spaceCount: 0,
          };
        } else {
          currentLine.toRun = runIndex;
          currentLine.toChar = 0;
          currentLine.width = roundValue(currentLine.width + boundarySpacing + placeholderWidth);
          updateLineFontMetrics(currentLine, textRun, fontContext, resolveParagraphFontInfo(textRun));
          appendSegment(currentLine.segments, runIndex, 0, 0, placeholderWidth);
        }
      }

      lastFontSize = textRun.fontSize;
      hasSeenTextRun = true;
      pendingRunSpacing = 0;
      continue;
    }

    if (isBookmarkMarkerRun(textRun)) {
      if (hasRenderableParagraphContent) {
        continue;
      }

      const markerLength = textRun.text.length;
      const markerFallbackFontSize = fallbackFontSize;
      const markerFallbackFontInfo = fallbackFontInfo;

      if (!currentLine) {
        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: markerLength,
          width: 0,
          maxFontSize: 0,
          maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
          segments: [{ runIndex, fromChar: 0, toChar: markerLength, width: 0 }],
          spaceCount: 0,
          structuralFallbackFontSize: markerFallbackFontSize,
          ...(markerFallbackFontInfo ? { structuralFallbackFontInfo: markerFallbackFontInfo } : {}),
        };
      } else {
        currentLine.toRun = runIndex;
        currentLine.toChar = markerLength;
        appendSegment(currentLine.segments, runIndex, 0, markerLength, 0);
        if (currentLine.maxFontSize <= 0) {
          currentLine.structuralFallbackFontSize ??= markerFallbackFontSize;
          if (markerFallbackFontInfo) currentLine.structuralFallbackFontInfo ??= markerFallbackFontInfo;
        }
      }

      pendingRunSpacing = 0;
      continue;
    }

    if (textRun.text === '') {
      pendingRunSpacing = 0;
      continue;
    }

    if (textRun.vanish === true) {
      const hiddenLength = textRun.text.length;
      if (!currentLine) {
        currentLine = {
          fromRun: runIndex,
          fromChar: 0,
          toRun: runIndex,
          toChar: hiddenLength,
          width: 0,
          maxFontSize: 0,
          maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
          segments: [{ runIndex, fromChar: 0, toChar: hiddenLength, width: 0 }],
          spaceCount: 0,
          structuralFallbackFontSize: lineHeightFontSize(textRun),
          structuralFallbackFontInfo: resolveParagraphFontInfo(textRun),
        };
      } else {
        currentLine.toRun = runIndex;
        currentLine.toChar = hiddenLength;
        appendSegment(currentLine.segments, runIndex, 0, hiddenLength, 0);
        if (currentLine.maxFontSize <= 0) {
          currentLine.structuralFallbackFontSize ??= lineHeightFontSize(textRun);
          currentLine.structuralFallbackFontInfo ??= resolveParagraphFontInfo(textRun);
        }
      }

      pendingRunSpacing = 0;
      continue;
    }

    lastFontSize = textRun.fontSize;
    hasSeenTextRun = true;

    const { font } = resolveParagraphFontString(textRun);
    const tabSegments = textRun.text.split('\t');

    let charPosInRun = 0;

    for (let segmentIndex = 0; segmentIndex < tabSegments.length; segmentIndex++) {
      const segment = tabSegments[segmentIndex];
      const isLastSegment = segmentIndex === tabSegments.length - 1;
      if (/^[ ]+$/.test(segment)) {
        const isRunStart = charPosInRun === 0 && segmentIndex === 0;
        const isTerminalWrapSpace = isLastSegment && endsAtLineBoundary(runIndex);
        const spacesLength = segment.length;
        const spacesStartChar = charPosInRun;
        const spacesEndChar = charPosInRun + spacesLength;
        const spacesWidth = resolveParagraphRunWidth(segment, font, ctx, run, spacesStartChar);

        if (!currentLine) {
          currentLine = {
            fromRun: runIndex,
            fromChar: spacesStartChar,
            toRun: runIndex,
            toChar: spacesEndChar,
            width: spacesWidth,
            maxFontSize: lineHeightFontSize(run),
            maxFontInfo: resolveParagraphFontInfo(run),
            maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
            segments: [{ runIndex, fromChar: spacesStartChar, toChar: spacesEndChar, width: spacesWidth }],
            spaceCount: spacesLength,
          };
        } else {
          const boundarySpacing = resolveBoundarySpacing(currentLine.width, isRunStart, run);
          const spaceOverflows =
            currentLine.width + boundarySpacing + spacesWidth > currentLine.maxWidth - WIDTH_FUDGE_PX &&
            currentLine.width > 0;
          if (isTerminalWrapSpace && (spaceOverflows || currentLine.collapsedWrapSpaces)) {
            collapseTerminalWrapSpaces(currentLine, runIndex, spacesStartChar, spacesEndChar);
            charPosInRun = spacesEndChar;
            continue;
          }
          if (spaceOverflows) {
            trimTrailingWrapSpaces(currentLine);
            const completedLine: Line = closeLineWithMetrics(currentLine);
            lines.push(completedLine);
            tabStopCursor = 0;
            pendingTabAlignment = null;
            pendingLeader = null;
            lastAppliedTabAlign = null;
            if (useRightAlignedCustomTabs) {
              activeTabGroup = null;
              clearPendingPrecedingTabEndX();
            }

            currentLine = {
              fromRun: runIndex,
              fromChar: spacesStartChar,
              toRun: runIndex,
              toChar: spacesEndChar,
              width: spacesWidth,
              maxFontSize: lineHeightFontSize(run),
              maxFontInfo: resolveParagraphFontInfo(run),
              maxWidth: getEffectiveWidth(bodyContentWidth),
              segments: [{ runIndex, fromChar: spacesStartChar, toChar: spacesEndChar, width: spacesWidth }],
              spaceCount: spacesLength,
            };
          } else {
            currentLine.toRun = runIndex;
            currentLine.toChar = spacesEndChar;
            currentLine.width = roundValue(currentLine.width + boundarySpacing + spacesWidth);
            updateLineFontMetrics(currentLine, run, fontContext, resolveParagraphFontInfo(run));
            appendSegment(currentLine.segments, runIndex, spacesStartChar, spacesEndChar, spacesWidth);
            currentLine.spaceCount += spacesLength;
          }
        }

        charPosInRun = spacesEndChar;
        continue;
      }

      const words = segment.split(' ');
      let lastNonEmptyWordIndex = -1;
      for (let i = words.length - 1; i >= 0; i -= 1) {
        if (words[i] !== '') {
          lastNonEmptyWordIndex = i;
          break;
        }
      }

      let segmentStartX: number | undefined;
      let inActiveTabGroup = false;
      if (activeTabGroup && currentLine) {
        segmentStartX = activeTabGroup.currentX;
        inActiveTabGroup = true;
      } else if (currentLine && pendingTabAlignment) {
        segmentStartX = alignSegmentAtTab(segment, font, run, charPosInRun);
        if (segmentStartX == null) {
          segmentStartX = currentLine.width;
        }
      }
      let hasPendingSegmentTabGeometry = segmentStartX !== undefined;
      const consumeSegmentPrecedingTabEndX = (): number | undefined => {
        if (!hasPendingSegmentTabGeometry) return undefined;
        hasPendingSegmentTabGeometry = false;
        return consumePendingPrecedingTabEndX();
      };
      const clearWrapState = (): void => {
        segmentStartX = undefined;
        hasPendingSegmentTabGeometry = false;
        clearPendingPrecedingTabEndX();
        if (useRightAlignedCustomTabs) {
          activeTabGroup = null;
          inActiveTabGroup = false;
          pendingTabAlignment = null;
          pendingLeader = null;
          lastAppliedTabAlign = null;
          tabStopCursor = 0;
        }
      };

      for (let wordIndex = 0; wordIndex < words.length; wordIndex++) {
        wordBoundariesUntilCheckpoint -= 1;
        if (wordBoundariesUntilCheckpoint === 0) {
          wordBoundariesUntilCheckpoint = WORD_BOUNDARIES_PER_MEASUREMENT_CHECKPOINT;
          const wordCheckpoint = measurementCheckpointIfDue(fontContext);
          if (wordCheckpoint) await wordCheckpoint;
        }
        const word = words[wordIndex];
        if (word === '') {
          const spaceStartChar = charPosInRun;
          const spaceEndChar = charPosInRun + 1;
          const singleSpaceWidth = resolveParagraphRunWidth(' ', font, ctx, run, spaceStartChar);
          const isRunStart = charPosInRun === 0 && segmentIndex === 0 && wordIndex === 0;
          const isTerminalWrapSpace =
            isLastSegment && wordIndex > lastNonEmptyWordIndex && endsAtLineBoundary(runIndex);

          if (!currentLine) {
            currentLine = {
              fromRun: runIndex,
              fromChar: spaceStartChar,
              toRun: runIndex,
              toChar: spaceEndChar,
              width: singleSpaceWidth,
              maxFontSize: lineHeightFontSize(run),
              maxFontInfo: resolveParagraphFontInfo(run),
              maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
              segments: [{ runIndex, fromChar: spaceStartChar, toChar: spaceEndChar, width: singleSpaceWidth }],
              spaceCount: 1,
            };
          } else {
            const boundarySpacing = resolveBoundarySpacing(currentLine.width, isRunStart, run);
            const spaceOverflows =
              currentLine.width + boundarySpacing + singleSpaceWidth > currentLine.maxWidth - WIDTH_FUDGE_PX &&
              currentLine.width > 0;
            if (isTerminalWrapSpace && (spaceOverflows || currentLine.collapsedWrapSpaces)) {
              collapseTerminalWrapSpaces(currentLine, runIndex, spaceStartChar, spaceEndChar);
              charPosInRun = spaceEndChar;
              continue;
            }
            if (spaceOverflows) {
              trimTrailingWrapSpaces(currentLine);
              const completedLine: Line = closeLineWithMetrics(currentLine);
              lines.push(completedLine);
              tabStopCursor = 0;
              pendingTabAlignment = null;
              pendingLeader = null;
              lastAppliedTabAlign = null;
              activeTabGroup = null;
              clearWrapState();

              currentLine = {
                fromRun: runIndex,
                fromChar: spaceStartChar,
                toRun: runIndex,
                toChar: spaceEndChar,
                width: singleSpaceWidth,
                maxFontSize: lineHeightFontSize(run),
                maxFontInfo: resolveParagraphFontInfo(run),
                maxWidth: getEffectiveWidth(bodyContentWidth),
                segments: [{ runIndex, fromChar: spaceStartChar, toChar: spaceEndChar, width: singleSpaceWidth }],
                spaceCount: 1,
              };
            } else {
              currentLine.toRun = runIndex;
              currentLine.toChar = spaceEndChar;
              currentLine.width = roundValue(currentLine.width + boundarySpacing + singleSpaceWidth);
              updateLineFontMetrics(currentLine, run, fontContext, resolveParagraphFontInfo(run));
              let spaceExplicitX: number | undefined;
              let spacePrecedingTabEndX: number | undefined;
              if (inActiveTabGroup && activeTabGroup) {
                spaceExplicitX = activeTabGroup.currentX;
                activeTabGroup.currentX = roundValue(activeTabGroup.currentX + singleSpaceWidth);
              } else if (wordIndex === 0 && segmentStartX !== undefined) {
                spaceExplicitX = segmentStartX;
                spacePrecedingTabEndX = consumeSegmentPrecedingTabEndX();
              }
              appendSegment(
                currentLine.segments,
                runIndex,
                spaceStartChar,
                spaceEndChar,
                singleSpaceWidth,
                spaceExplicitX,
                spacePrecedingTabEndX,
              );
              currentLine.spaceCount += 1;
            }
          }

          charPosInRun = spaceEndChar;
          continue;
        }
        const wordStartChar = charPosInRun;
        const wordOnlyWidth = resolveParagraphRunWidth(word, font, ctx, run, wordStartChar);
        const wordNbspCount = countNbspOccurrences(word);
        const shouldIncludeDelimiterSpace = wordIndex < lastNonEmptyWordIndex;
        const wordEndNoSpace = charPosInRun + word.length;
        const spaceWidth = shouldIncludeDelimiterSpace
          ? resolveParagraphRunWidth(' ', font, ctx, run, wordEndNoSpace)
          : 0;
        const wordCommitWidth = wordOnlyWidth + spaceWidth;
        const wordEndWithSpace = wordEndNoSpace + (shouldIncludeDelimiterSpace ? 1 : 0);

        const isRunStart = charPosInRun === 0 && segmentIndex === 0 && wordIndex === 0;
        const boundarySpacing = currentLine ? resolveBoundarySpacing(currentLine.width, isRunStart, run) : 0;
        const justifyAlignment = block.attrs?.alignment === 'justify';
        let totalWidthWithWord = wordOnlyWidth;
        let availableWidth = 0;
        let shouldBreak = false;
        let compressedWidth: number | null = null;
        if (currentLine) {
          totalWidthWithWord = currentLine.width + boundarySpacing + wordOnlyWidth;
          const firstLineRunIndex = currentLine.segments[0]?.runIndex;
          const spansRunBoundary =
            firstLineRunIndex != null &&
            currentLine.segments.some((lineSegment) => lineSegment.runIndex !== firstLineRunIndex);
          const acceptsSubpixelOverflow = !justifyAlignment && (spansRunBoundary || currentLine.hasExplicitTabStops);
          availableWidth =
            textWrapWidth(currentLine.maxWidth, runIndex) +
            (acceptsSubpixelOverflow ? WIDTH_FUDGE_PX : -WIDTH_FUDGE_PX);
          shouldBreak =
            (!inActiveTabGroup || useRightAlignedCustomTabs) &&
            totalWidthWithWord > availableWidth &&
            currentLine.width > 0;

          if (shouldBreak && justifyAlignment) {
            const candidateSpaces = currentLine.spaceCount ?? 0;
            if (candidateSpaces > 0) {
              const overflow = totalWidthWithWord - availableWidth;
              if (overflow > 0) {
                const baseSpaceWidth =
                  spaceWidth ||
                  resolveParagraphRunWidth(' ', font, ctx, run, wordEndNoSpace) ||
                  Math.max(1, boundarySpacing);
                if (
                  fitsWordJustificationCompression(
                    overflow,
                    wordOnlyWidth,
                    candidateSpaces,
                    baseSpaceWidth,
                    run.fontFamily,
                    (isWordLayoutList && wordLayout?.indentLeftPx === 0 && (wordLayout.tabsPx?.length ?? 0) > 0) ||
                      paragraphEndsWithTerminalTabBreak,
                  )
                ) {
                  shouldBreak = false;
                  compressedWidth = availableWidth;
                }
              }
            }
          }
        }

        let cjkLineFillWidth = 0;
        let useCjkLineFill = false;
        if (
          currentLine &&
          currentLine.width > 0 &&
          (!inActiveTabGroup || useRightAlignedCustomTabs) &&
          !(dropCapMeasure && dropCapMeasure.mode === 'drop') &&
          (hasCjkBreakOpportunity(word) || KINSOKU_FORBIDDEN_LINE_START.has(word)) &&
          currentLine.width + boundarySpacing + wordOnlyWidth >
            textWrapWidth(currentLine.maxWidth, runIndex) - WIDTH_FUDGE_PX
        ) {
          const remainingWidth =
            textWrapWidth(currentLine.maxWidth, runIndex) - WIDTH_FUDGE_PX - currentLine.width - boundarySpacing;
          const leadUnit = firstBreakUnit(word);
          if (
            remainingWidth >= resolveParagraphRunWidth(leadUnit, font, ctx, run, wordStartChar) ||
            KINSOKU_FORBIDDEN_LINE_START.has(leadUnit)
          ) {
            useCjkLineFill = true;
            cjkLineFillWidth = remainingWidth;
          }
        }

        const tabOnlyRemainingWidth =
          currentLine != null && currentLine.segments.length === 0 && currentLine.width > 0
            ? Math.max(1, textWrapWidth(currentLine.maxWidth, runIndex) - currentLine.width)
            : null;
        const effectiveMaxWidth =
          currentLine && shouldBreak
            ? textWrapWidth(getEffectiveWidth(bodyContentWidth, lines.length + 1), runIndex, lines.length + 1)
            : textWrapWidth(
                currentLine?.maxWidth ?? getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : contentWidth),
                runIndex,
              );

        if (!useCjkLineFill && wordOnlyWidth > effectiveMaxWidth + WIDTH_FUDGE_PX && word.length > 1) {
          if (currentLine && currentLine.width > 0 && currentLine.segments && currentLine.segments.length > 0) {
            trimTrailingWrapSpaces(currentLine);
            const completedLine: Line = closeLineWithMetrics(currentLine);
            lines.push(completedLine);
            tabStopCursor = 0;
            pendingTabAlignment = null;
            pendingLeader = null;
            currentLine = null;
            clearWrapState();
          }

          const firstChunkWidth = textWrapWidth(
            getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : contentWidth),
            runIndex,
          );
          const lineMaxWidth =
            tocPageNumberWidth > 0 && runIndex < tocPageTabIndex
              ? textWrapWidth(getEffectiveWidth(bodyContentWidth, lines.length + 1), runIndex, lines.length + 1)
              : firstChunkWidth;

          const chunks = await breakWordIntoChunks(
            word,
            lineMaxWidth,
            font,
            ctx,
            run,
            wordStartChar,
            {
              ...(tabOnlyRemainingWidth != null
                ? { firstChunkWidth: tabOnlyRemainingWidth }
                : firstChunkWidth !== lineMaxWidth
                  ? { firstChunkWidth }
                  : {}),
              applyKinsoku: hasCjkBreakOpportunity(word),
            },
            fontContext,
            resolveParagraphRunWidth,
          );

          let chunkCharOffset = wordStartChar;
          for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
            const chunk = chunks[chunkIndex];
            const chunkStartChar = chunkCharOffset;
            const chunkEndChar = chunkCharOffset + chunk.text.length;
            const isLastChunk = chunkIndex === chunks.length - 1;
            const isFirstChunk = chunkIndex === 0;

            if (isFirstChunk && tabOnlyRemainingWidth != null && currentLine && currentLine.segments) {
              currentLine.toRun = runIndex;
              currentLine.toChar = chunkEndChar;
              currentLine.width = roundValue(currentLine.width + chunk.width);
              currentLine.maxFontSize = Math.max(currentLine.maxFontSize, lineHeightFontSize(run));
              currentLine.maxFontInfo = resolveParagraphFontInfo(run);
              currentLine.segments.push({
                runIndex,
                fromChar: chunkStartChar,
                toChar: chunkEndChar,
                width: chunk.width,
                ...(useRightAlignedCustomTabs && segmentStartX !== undefined ? { x: segmentStartX } : {}),
              });
              currentLine.spaceCount += countNbspOccurrences(chunk.text);

              if (isLastChunk) {
                const ls = getScaledLetterSpacing(run);
                if (
                  shouldIncludeDelimiterSpace &&
                  currentLine.width + spaceWidth <= currentLine.maxWidth - WIDTH_FUDGE_PX
                ) {
                  currentLine.toChar = wordEndWithSpace;
                  currentLine.width = roundValue(currentLine.width + spaceWidth + ls);
                  charPosInRun = wordEndWithSpace;
                  currentLine.spaceCount += 1;
                } else {
                  charPosInRun = wordEndWithSpace;
                }
              } else {
                trimTrailingWrapSpaces(currentLine);
                const completedLine: Line = closeLineWithMetrics(currentLine);
                lines.push(completedLine);
                tabStopCursor = 0;
                pendingTabAlignment = null;
                pendingLeader = null;
                currentLine = null;
                clearWrapState();
              }
            } else if (isLastChunk) {
              currentLine = {
                fromRun: runIndex,
                fromChar: chunkStartChar,
                toRun: runIndex,
                toChar: chunkEndChar,
                width: chunk.width,
                maxFontSize: lineHeightFontSize(run),
                maxFontInfo: resolveParagraphFontInfo(run),
                maxWidth: getEffectiveWidth(contentWidth),
                segments: [{ runIndex, fromChar: chunkStartChar, toChar: chunkEndChar, width: chunk.width }],
                spaceCount: countNbspOccurrences(chunk.text),
              };
              const ls = getScaledLetterSpacing(run);
              if (
                shouldIncludeDelimiterSpace &&
                currentLine.width + spaceWidth <= currentLine.maxWidth - WIDTH_FUDGE_PX
              ) {
                currentLine.toChar = wordEndWithSpace;
                currentLine.width = roundValue(currentLine.width + spaceWidth + ls);
                charPosInRun = wordEndWithSpace;
                currentLine.spaceCount += 1;
              } else {
                charPosInRun = wordEndWithSpace;
              }
            } else {
              const chunkLineMaxWidth = getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : contentWidth);
              const metrics = calculateTypographyMetrics(
                textRun.fontSize,
                spacing,
                resolveParagraphFontInfo(textRun),
                fontContext,
              );
              const chunkLine: Line = {
                fromRun: runIndex,
                fromChar: chunkStartChar,
                toRun: runIndex,
                toChar: chunkEndChar,
                width: chunk.width,
                maxWidth: chunkLineMaxWidth,
                segments: [{ runIndex, fromChar: chunkStartChar, toChar: chunkEndChar, width: chunk.width }],
                ...metrics,
              };
              addBarTabsToLine(chunkLine);
              lines.push(chunkLine);
              clearWrapState();
            }
            chunkCharOffset = chunkEndChar;
          }
          continue;
        }

        if (!currentLine) {
          currentLine = {
            fromRun: runIndex,
            fromChar: wordStartChar,
            toRun: runIndex,
            toChar: wordEndNoSpace,
            width: wordOnlyWidth,
            maxFontSize: lineHeightFontSize(run),
            maxFontInfo: resolveParagraphFontInfo(run),
            maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
            segments: [{ runIndex, fromChar: wordStartChar, toChar: wordEndNoSpace, width: wordOnlyWidth }],
            spaceCount: wordNbspCount,
          };
          const ls = getScaledLetterSpacing(run);
          if (shouldIncludeDelimiterSpace && currentLine.width + spaceWidth <= currentLine.maxWidth - WIDTH_FUDGE_PX) {
            currentLine.toChar = wordEndWithSpace;
            currentLine.width = roundValue(currentLine.width + spaceWidth + ls);
            charPosInRun = wordEndWithSpace;
            currentLine.spaceCount += 1;
            if (currentLine.segments?.[0]) {
              currentLine.segments[0].toChar = wordEndWithSpace;
              currentLine.segments[0].width += spaceWidth;
            }
          } else {
            charPosInRun = wordEndWithSpace;
          }
          continue;
        }

        if (shouldBreak && useCjkLineFill) {
          const chunks = await breakWordIntoChunks(
            word,
            textWrapWidth(getEffectiveWidth(bodyContentWidth), runIndex, lines.length + 1),
            font,
            ctx,
            run,
            wordStartChar,
            { firstChunkWidth: cjkLineFillWidth, applyKinsoku: true },
            fontContext,
            resolveParagraphRunWidth,
          );

          let activeLine: NonNullable<typeof currentLine> = currentLine;
          let chunkCharOffset = wordStartChar;

          for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
            const chunk = chunks[chunkIndex];
            const chunkStartChar = chunkCharOffset;
            const chunkEndChar = chunkCharOffset + chunk.text.length;
            const isLastChunk = chunkIndex === chunks.length - 1;

            if (chunkIndex === 0) {
              activeLine.toRun = runIndex;
              activeLine.toChar = chunkEndChar;
              activeLine.width = roundValue(activeLine.width + boundarySpacing + chunk.width);
              updateLineFontMetrics(activeLine, run, fontContext, resolveParagraphFontInfo(run));
              appendSegment(
                activeLine.segments,
                runIndex,
                chunkStartChar,
                chunkEndChar,
                chunk.width,
                wordIndex === 0 ? segmentStartX : undefined,
                wordIndex === 0 ? consumeSegmentPrecedingTabEndX() : undefined,
              );
              activeLine.spaceCount += countNbspOccurrences(chunk.text);
            } else {
              activeLine = {
                fromRun: runIndex,
                fromChar: chunkStartChar,
                toRun: runIndex,
                toChar: chunkEndChar,
                width: chunk.width,
                maxFontSize: lineHeightFontSize(run),
                maxFontInfo: resolveParagraphFontInfo(run),
                maxWidth: getEffectiveWidth(bodyContentWidth),
                segments: [{ runIndex, fromChar: chunkStartChar, toChar: chunkEndChar, width: chunk.width }],
                spaceCount: countNbspOccurrences(chunk.text),
              };
            }

            if (!isLastChunk) {
              trimTrailingWrapSpaces(activeLine);
              lines.push(closeLineWithMetrics(activeLine));
              tabStopCursor = 0;
              pendingTabAlignment = null;
              pendingLeader = null;
              clearWrapState();
            }

            chunkCharOffset = chunkEndChar;
          }

          currentLine = activeLine;
          if (shouldIncludeDelimiterSpace && currentLine.width + spaceWidth <= currentLine.maxWidth - WIDTH_FUDGE_PX) {
            currentLine.toChar = wordEndWithSpace;
            currentLine.width = roundValue(currentLine.width + spaceWidth + getScaledLetterSpacing(run));
            currentLine.spaceCount += 1;
            const lastSegment = currentLine.segments?.[currentLine.segments.length - 1];
            if (lastSegment) {
              lastSegment.toChar = wordEndWithSpace;
              lastSegment.width += spaceWidth;
            }
          }
          charPosInRun = wordEndWithSpace;
          continue;
        }

        if (shouldBreak) {
          let breakableHyphenEnd = -1;
          let breakableHyphenWidth = 0;
          for (
            let hyphenIndex = word.indexOf('-');
            hyphenIndex >= 0;
            hyphenIndex = word.indexOf('-', hyphenIndex + 1)
          ) {
            const prefixEnd = hyphenIndex + 1;
            if (prefixEnd >= word.length) continue;
            const prefixWidth = resolveParagraphRunWidth(word.slice(0, prefixEnd), font, ctx, run, wordStartChar);
            const prefixTotalWidth = currentLine.width + boundarySpacing + prefixWidth;
            let prefixFits = prefixTotalWidth <= availableWidth;
            if (!prefixFits && justifyAlignment && currentLine.spaceCount > 0) {
              const prefixOverflow = prefixTotalWidth - availableWidth;
              const baseSpaceWidth =
                spaceWidth ||
                resolveParagraphRunWidth(' ', font, ctx, run, wordStartChar) ||
                Math.max(1, boundarySpacing);
              prefixFits = fitsWordJustificationCompression(
                prefixOverflow,
                prefixWidth,
                currentLine.spaceCount,
                baseSpaceWidth,
                run.fontFamily,
                (isWordLayoutList && wordLayout?.indentLeftPx === 0 && (wordLayout.tabsPx?.length ?? 0) > 0) ||
                  paragraphEndsWithTerminalTabBreak,
              );
            }
            if (prefixFits) {
              breakableHyphenEnd = prefixEnd;
              breakableHyphenWidth = prefixWidth;
            }
          }

          if (breakableHyphenEnd > 0) {
            const prefixEndChar = wordStartChar + breakableHyphenEnd;
            currentLine.toRun = runIndex;
            currentLine.toChar = prefixEndChar;
            const naturalWidth = roundValue(currentLine.width + boundarySpacing + breakableHyphenWidth);
            if (naturalWidth > availableWidth) {
              currentLine.naturalWidth = naturalWidth;
              currentLine.width = availableWidth;
            } else {
              currentLine.width = naturalWidth;
            }
            updateLineFontMetrics(currentLine, run, fontContext, resolveParagraphFontInfo(run));
            appendSegment(
              currentLine.segments,
              runIndex,
              wordStartChar,
              prefixEndChar,
              breakableHyphenWidth,
              wordIndex === 0 ? segmentStartX : undefined,
              wordIndex === 0 ? consumeSegmentPrecedingTabEndX() : undefined,
            );
            currentLine.spaceCount += countNbspOccurrences(word.slice(0, breakableHyphenEnd));
            trimTrailingWrapSpaces(currentLine);
            lines.push(closeLineWithMetrics(currentLine));
            tabStopCursor = 0;
            pendingTabAlignment = null;
            pendingLeader = null;
            currentLine = null;
            clearWrapState();

            words[wordIndex] = word.slice(breakableHyphenEnd);
            charPosInRun = prefixEndChar;
            wordIndex -= 1;
            continue;
          }
        }

        if (shouldBreak) {
          if (wordIndex === 0 && hasPendingSegmentTabGeometry) {
            clearWrapState();
          }
          trimTrailingWrapSpaces(currentLine);
          const completedLine: Line = closeLineWithMetrics(currentLine);
          lines.push(completedLine);
          if (useRightAlignedCustomTabs) clearWrapState();
          tabStopCursor = 0;
          pendingTabAlignment = null;
          pendingLeader = null;

          currentLine = {
            fromRun: runIndex,
            fromChar: wordStartChar,
            toRun: runIndex,
            toChar: wordEndNoSpace,
            width: wordOnlyWidth,
            maxFontSize: lineHeightFontSize(run),
            maxFontInfo: resolveParagraphFontInfo(run),
            maxWidth: getEffectiveWidth(bodyContentWidth),
            segments: [{ runIndex, fromChar: wordStartChar, toChar: wordEndNoSpace, width: wordOnlyWidth }],
            spaceCount: wordNbspCount,
          };
          if (shouldIncludeDelimiterSpace && currentLine.width + spaceWidth <= currentLine.maxWidth - WIDTH_FUDGE_PX) {
            currentLine.toChar = wordEndWithSpace;
            currentLine.width = roundValue(currentLine.width + spaceWidth + getScaledLetterSpacing(run));
            charPosInRun = wordEndWithSpace;
            currentLine.spaceCount += 1;
            if (currentLine.segments?.[0]) {
              currentLine.segments[0].toChar = wordEndWithSpace;
              currentLine.segments[0].width += spaceWidth;
            }
          } else {
            charPosInRun = wordEndWithSpace;
          }
        } else {
          currentLine.toRun = runIndex;
          if (
            shouldIncludeDelimiterSpace &&
            currentLine.width + boundarySpacing + wordOnlyWidth + spaceWidth > currentLine.maxWidth - WIDTH_FUDGE_PX
          ) {
            currentLine.toChar = wordEndNoSpace;
            currentLine.width = roundValue(currentLine.width + boundarySpacing + wordOnlyWidth);
            updateLineFontMetrics(currentLine, run, fontContext, resolveParagraphFontInfo(run));
            let explicitXHere: number | undefined;
            if (inActiveTabGroup && activeTabGroup) {
              explicitXHere = activeTabGroup.currentX;
              activeTabGroup.currentX = roundValue(activeTabGroup.currentX + wordOnlyWidth);
            } else if (wordIndex === 0 && segmentStartX !== undefined) {
              explicitXHere = segmentStartX;
            }
            appendSegment(
              currentLine.segments,
              runIndex,
              wordStartChar,
              wordEndNoSpace,
              wordOnlyWidth,
              explicitXHere,
              wordIndex === 0 ? consumeSegmentPrecedingTabEndX() : undefined,
            );
            currentLine.spaceCount += wordNbspCount;
            trimTrailingWrapSpaces(currentLine);
            const completedLine: Line = closeLineWithMetrics(currentLine);
            lines.push(completedLine);
            tabStopCursor = 0;
            pendingTabAlignment = null;
            pendingLeader = null;
            currentLine = null;
            if (useRightAlignedCustomTabs) clearWrapState();
            charPosInRun = wordEndNoSpace + 1;
            continue;
          }
          const newToChar = shouldIncludeDelimiterSpace ? wordEndWithSpace : wordEndNoSpace;
          currentLine.toChar = newToChar;
          let explicitX: number | undefined;
          if (inActiveTabGroup && activeTabGroup) {
            explicitX = activeTabGroup.currentX;
            activeTabGroup.currentX = roundValue(activeTabGroup.currentX + wordCommitWidth);
          } else if (wordIndex === 0 && segmentStartX !== undefined) {
            explicitX = segmentStartX;
          }
          const targetWidth =
            compressedWidth != null
              ? compressedWidth
              : currentLine.width +
                boundarySpacing +
                wordCommitWidth +
                (shouldIncludeDelimiterSpace ? getScaledLetterSpacing(run) : 0);
          if (compressedWidth != null) {
            currentLine.naturalWidth = roundValue(totalWidthWithWord);
          }
          currentLine.width = roundValue(targetWidth);
          updateLineFontMetrics(currentLine, run, fontContext, resolveParagraphFontInfo(run));
          appendSegment(
            currentLine.segments,
            runIndex,
            wordStartChar,
            newToChar,
            wordCommitWidth,
            explicitX,
            wordIndex === 0 ? consumeSegmentPrecedingTabEndX() : undefined,
          );
          currentLine.spaceCount += wordNbspCount + (shouldIncludeDelimiterSpace ? 1 : 0);
        }

        charPosInRun = shouldIncludeDelimiterSpace ? wordEndWithSpace : wordEndNoSpace;
      }

      if (lastAppliedTabAlign && currentLine) {
        const appliedTab = lastAppliedTabAlign as { target: number; val: TabStop['val'] };
        if (appliedTab.val === 'end') {
          currentLine.width = roundValue(appliedTab.target);
        }
      }
      lastAppliedTabAlign = null;

      if (activeTabGroup && runIndex + 1 >= activeTabGroup.measure.endRunIndex) {
        if (currentLine && activeTabGroup.val === 'end') {
          currentLine.width = roundValue(activeTabGroup.target);
        }
        activeTabGroup = null;
      }

      if (!isLastSegment) {
        pendingTabAlignment = null;
        pendingLeader = null;

        if (!currentLine) {
          currentLine = {
            fromRun: runIndex,
            fromChar: charPosInRun,
            toRun: runIndex,
            toChar: charPosInRun,
            width: 0,
            maxFontSize: lineHeightFontSize(run),
            maxFontInfo: resolveParagraphFontInfo(run),
            maxWidth: getEffectiveWidth(lines.length === 0 ? initialAvailableWidth : bodyContentWidth),
            segments: [],
            spaceCount: 0,
          };
        }
        const originX = currentLine.width;
        const effectiveIndent = lines.length === 0 ? firstLineTabIndent : indentLeft;
        const absCurrentX = currentLine.width + effectiveIndent;
        const { target, nextIndex, stop } = getNextTabStopPx(absCurrentX, tabStops, tabStopCursor);
        tabStopCursor = nextIndex;
        const maxAbsWidth = currentLine.maxWidth + effectiveIndent;
        const clampedTarget = Math.min(target, maxAbsWidth);
        const tabAdvance = Math.max(0, clampedTarget - absCurrentX);
        currentLine.width = roundValue(currentLine.width + tabAdvance);
        if (stop?.source === 'explicit') {
          currentLine.hasExplicitTabStops = true;
        }

        updateLineFontMetrics(currentLine, run, fontContext, resolveParagraphFontInfo(run));
        currentLine.toRun = runIndex;
        currentLine.toChar = charPosInRun;
        charPosInRun += 1;
        if (stop) {
          validateTabStopVal(stop);
          const relativeTarget = clampedTarget - effectiveIndent;
          pendingTabAlignment = {
            target: relativeTarget,
            val: stop.val,
            compensateNegativeLeft:
              stop.val === 'start' && indentLeft < 0 && effectiveIndent === indentLeft && stop.source !== 'explicit',
          };
        } else {
          pendingTabAlignment = null;
          pendingLeader = null;
        }

        if (stop && stop.leader && stop.leader !== 'none' && stop.leader !== 'middleDot') {
          const leaderStyle: 'heavy' | 'dot' | 'hyphen' | 'underscore' = stop.leader;
          const from = Math.min(originX + effectiveIndent, clampedTarget);
          const to = Math.max(originX + effectiveIndent, clampedTarget);
          if (!currentLine.leaders) currentLine.leaders = [];
          const leader: LeaderDecoration = { from, to, style: leaderStyle };
          currentLine.leaders.push(leader);
          pendingLeader = leader;
        }
      }
    }

    pendingRunSpacing = getScaledLetterSpacing(run);
  }

  if (!currentLine && lines.length === 0) {
    const uiDisplayFallbackFontSize =
      (normalizedRuns[0]?.kind === 'text' ? normalizedRuns[0].fontSize : undefined) ?? DEFAULT_PARAGRAPH_FONT_SIZE;
    const metrics = calculateTypographyMetrics(uiDisplayFallbackFontSize, spacing, undefined, fontContext);
    const fallbackLine: Line = {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 0,
      width: 0,
      segments: [],
      ...metrics,
    };
    addBarTabsToLine(fallbackLine);
    lines.push(fallbackLine);
  }

  if (currentLine) {
    const finalLine: Line = closeLineWithMetrics(currentLine);
    lines.push(finalLine);
  }

  if (runIndexMap.some((value, index) => value !== index)) {
    for (const line of lines) {
      const measuredFromRun = line.fromRun;
      const measuredToRun = line.toRun;
      line.fromRun = runIndexMap[measuredFromRun] ?? measuredFromRun;
      line.fromChar += runCharOffsetMap[measuredFromRun] ?? 0;
      line.toRun = runIndexMap[measuredToRun] ?? measuredToRun;
      line.toChar += runCharOffsetMap[measuredToRun] ?? 0;
      if (line.segments) {
        line.segments = line.segments.map((segment) => {
          const measuredRunIndex = segment.runIndex;
          const charOffset = runCharOffsetMap[measuredRunIndex] ?? 0;
          return {
            ...segment,
            runIndex: runIndexMap[measuredRunIndex] ?? measuredRunIndex,
            fromChar: segment.fromChar + charOffset,
            toChar: segment.toChar + charOffset,
          };
        });
      }
      if (line.inlineImageAlignments) {
        line.inlineImageAlignments = line.inlineImageAlignments.map((alignment) => ({
          ...alignment,
          runIndex: runIndexMap[alignment.runIndex] ?? alignment.runIndex,
        }));
      }
    }
  }

  if (block.attrs?.alignment === 'justify' && getParagraphInlineDirection(block.attrs) !== 'rtl') {
    const newlineExpandedBlock = { ...block, runs: newlineExpandedRuns };
    for (const line of lines) {
      if ((line.spaceCount ?? 0) !== 0 || line.segments?.some((segment) => segment.x !== undefined)) continue;
      const boundaries = collectCjkJustificationBoundaries(sliceRunsForLine(newlineExpandedBlock, line));
      if (boundaries) line.justificationPlan = { type: 'inter-character', boundaries };
    }
  }

  const totalHeight = lines.reduce((sum, line) => sum + line.lineHeight, 0);

  return {
    kind: 'paragraph',
    lines,
    totalHeight,
    measuredAtMaxWidth: maxWidth,
    ...(markerInfo ? { marker: markerInfo } : {}),
    ...(dropCapMeasure ? { dropCap: dropCapMeasure } : {}),
  };
}

interface MutableTableMeasurementObservation {
  phases: Record<TableMeasurementPhase, number>;
  cellBlockCache: Record<TableCellBlockMeasureCacheOutcome, number>;
  autoFitCellMetricCache: { hits: number; misses: number };
  autoFitTableResultCache: { hits: number; misses: number };
}

const tableMeasurementNow = (): number => globalThis.performance?.now?.() ?? Date.now();

function createMutableTableMeasurementObservation(): MutableTableMeasurementObservation {
  return {
    phases: Object.fromEntries(TABLE_MEASUREMENT_PHASES.map((phase) => [phase, 0])) as Record<
      TableMeasurementPhase,
      number
    >,
    cellBlockCache: { 'exact-hit': 0, 'adopted-hit': 0, 'retained-hit': 0, miss: 0 },
    autoFitCellMetricCache: { hits: 0, misses: 0 },
    autoFitTableResultCache: { hits: 0, misses: 0 },
  };
}

function recordTableMeasurementPhase<T>(
  observation: MutableTableMeasurementObservation,
  phase: TableMeasurementPhase,
  work: () => T,
): T {
  const startedAt = tableMeasurementNow();
  try {
    return work();
  } finally {
    observation.phases[phase] += tableMeasurementNow() - startedAt;
  }
}

async function recordAsyncTableMeasurementPhase<T>(
  observation: MutableTableMeasurementObservation,
  phase: TableMeasurementPhase,
  work: () => Promise<T>,
): Promise<T> {
  const startedAt = tableMeasurementNow();
  try {
    return await work();
  } finally {
    observation.phases[phase] += tableMeasurementNow() - startedAt;
  }
}

export { readTableMeasurementClosure } from './retained-table-measurement.js';

const tableWorkingInputs = new WeakMap<TableMeasure, WorkingTableGridInput>();

async function measureTableBlock(
  block: TableBlock,
  constraints: MeasureConstraints,
  fontContext: FontMeasureContext,
  renderDiagnosticOwner?: unknown,
  horizontalFallbackCells: ReadonlySet<TableCell> = new Set(),
): Promise<TableMeasure> {
  const measurementStartedAt = tableMeasurementNow();
  const tableObservation = createMutableTableMeasurementObservation();
  const maxWidth = typeof constraints === 'number' ? constraints : constraints.maxWidth;
  const consumedProvisionalMetrics = beginProvisionalMetricWatch(fontContext);
  const measurementConfiguration = {
    mode: measurementConfig.mode,
    deterministicFamily: measurementConfig.fonts.deterministicFamily,
    fallbackStack: measurementConfig.fonts.fallbackStack,
  };
  const measurementRuntimeSignature = JSON.stringify({
    ...measurementConfiguration,
    fontSignature: fontContext.fontSignature,
  });
  const measurementOwner = createTableMeasurementOwner(block, fontContext, JSON.stringify(measurementConfiguration));
  const retainedTable = readRetainedTableMeasurement(constraints.retainedTable, measurementOwner);
  const retainedWorkingInput = retainedTable && tableWorkingInputs.get(retainedTable.measure);
  const boundedRows = retainedWorkingInput
    ? prepareBoundedTableRows(retainedTable, measurementOwner, maxWidth)
    : undefined;
  const workingInput = boundedRows
    ? retainedWorkingInput!
    : recordTableMeasurementPhase(tableObservation, 'grid-normalization', () =>
        buildAutoFitWorkingGridInput(block, { maxWidth }),
      );
  const { columnWidths, mode } = boundedRows
    ? { columnWidths: retainedTable!.measure.columnWidths, mode: 'fixed' as const }
    : await resolveRuntimeTableColumnWidths(
        block,
        workingInput,
        fontContext,
        tableObservation,
        constraints.tableMeasurementTrace,
      );
  const retainedRows = boundedRows
    ? retainedTable
    : prepareRetainedTableRows(retainedTable, measurementOwner, maxWidth, columnWidths);

  const gridColumnCount = columnWidths.length;
  const cellSpacingPx = getCellSpacingPx(block.attrs?.cellSpacing);
  const borderCollapse = block.attrs?.borderCollapse ?? (block.attrs?.cellSpacing != null ? 'separate' : 'collapse');
  const tableBorders = block.attrs?.borders;

  const calculateCellWidth = (startCol: number, colspan: number): number => {
    let width = 0;
    for (let i = 0; i < colspan && startCol + i < columnWidths.length; i++) {
      width += columnWidths[startCol + i];
    }
    return Math.max(1, width);
  };

  const rowspanTracker: number[] = new Array(gridColumnCount).fill(0);

  const rows: TableRowMeasure[] = boundedRows ? retainedTable!.measure.rows.slice() : [];
  const rowBaseHeights: number[] = new Array(block.rows.length).fill(0);
  const rowAuthoredHeightPadding: number[] = Array.from({ length: block.rows.length }, () => 0);
  const rowAuthoredHeightChrome: number[] = Array.from({ length: block.rows.length }, () => 0);
  const spanConstraints: Array<{ startRow: number; rowSpan: number; requiredHeight: number }> = [];
  const verticalCells: Array<{
    rowIndex: number;
    cellIndex: number;
    paragraph: ParagraphBlock;
    direction: 'btLr' | 'tbRl';
    inlineInsets: number;
    blockSize: number;
  }> = [];
  const rowAssemblyStartedAt = tableMeasurementNow();
  const cellMeasurementBeforeRows = tableObservation.phases['cell-block-measurement'];
  let cellsSinceCheckpoint = 0;
  const rowIndices = boundedRows ?? Array.from({ length: block.rows.length }, (_, index) => index);
  let measuredRowCount = 0;
  for (const rowIndex of rowIndices) {
    const row = block.rows[rowIndex];
    const retainedRow = readRetainedTableRow(retainedRows, measurementOwner, rowIndex);
    if (retainedRow) {
      cellsSinceCheckpoint += row.cells.length;
      if (cellsSinceCheckpoint >= 32) {
        cellsSinceCheckpoint = 0;
        const checkpoint = measurementCheckpointIfDue(fontContext);
        if (checkpoint) await checkpoint;
      }
      rows[rowIndex] = retainedRow.measure;
      rowBaseHeights[rowIndex] = retainedRow.geometry.baseHeight;
      rowAuthoredHeightPadding[rowIndex] = retainedRow.geometry.authoredPadding;
      rowAuthoredHeightChrome[rowIndex] = retainedRow.geometry.authoredChrome;
      continue;
    }
    measuredRowCount++;
    const rowMeasurementOwner = createTableRowMeasurementOwner(measurementOwner, rowIndex);
    const rowConsumedProvisionalMetrics = beginProvisionalMetricWatch(fontContext);
    const normalizedRow = workingInput.rows[rowIndex];
    const cellMeasures: TableCellMeasure[] = [];
    let gridColIndex = 0;
    const hiddenDeletedRow = isFinalDeletedTableRow(row);

    for (let cellIndex = 0; cellIndex < row.cells.length; cellIndex++) {
      if (++cellsSinceCheckpoint >= 32) {
        cellsSinceCheckpoint = 0;
        const checkpoint = measurementCheckpointIfDue(fontContext);
        if (checkpoint) await checkpoint;
      }
      const cell = row.cells[cellIndex];
      prepareTableMeasurementCell(rowMeasurementOwner, cellIndex);
      const colspan = cell.colSpan ?? 1;
      const rowspan = cell.rowSpan ?? 1;
      const normalizedCell = normalizedRow?.cells?.[cellIndex];
      const preferredStartColumn = normalizedCell?.startColumn ?? gridColIndex;

      while (gridColIndex < gridColumnCount && gridColIndex < preferredStartColumn) {
        if (rowspanTracker[gridColIndex] > 0) {
          rowspanTracker[gridColIndex]--;
        }
        gridColIndex++;
      }

      while (gridColIndex < gridColumnCount && rowspanTracker[gridColIndex] > 0) {
        rowspanTracker[gridColIndex]--;
        gridColIndex++;
      }

      if (gridColIndex >= gridColumnCount) {
        break;
      }

      const cellWidth = calculateCellWidth(gridColIndex, colspan);
      const previousRowMeasure = rows[rowIndex - 1];
      const aboveCellIndex = previousRowMeasure?.cells.findIndex((candidate) => {
        const start = candidate.gridColumnStart ?? 0;
        return start <= gridColIndex && gridColIndex < start + (candidate.colSpan ?? 1);
      });
      const leftCellIndex = cellMeasures.findIndex(
        (candidate) => (candidate.gridColumnStart ?? 0) + (candidate.colSpan ?? 1) === gridColIndex,
      );
      const borderInsets = getTableCellBorderInsets({
        cellBorders: cell.attrs?.borders,
        aboveCellBorders:
          aboveCellIndex !== undefined && aboveCellIndex >= 0
            ? block.rows[rowIndex - 1]?.cells[aboveCellIndex]?.attrs?.borders
            : undefined,
        leftCellBorders: leftCellIndex >= 0 ? row.cells[leftCellIndex]?.attrs?.borders : undefined,
        tableBorders,
        rowIndex,
        rowSpan: rowspan,
        rowCount: block.rows.length,
        gridColumnStart: gridColIndex,
        colSpan: colspan,
        gridColumnCount,
        cellSpacingPx,
      });
      rowAuthoredHeightChrome[rowIndex] = Math.max(
        rowAuthoredHeightChrome[rowIndex],
        borderCollapse === 'collapse' ? borderInsets.top : borderInsets.top + borderInsets.bottom,
      );

      if (rowspan > 1) {
        for (let c = 0; c < colspan && gridColIndex + c < gridColumnCount; c++) {
          rowspanTracker[gridColIndex + c] = rowspan - 1;
        }
      }

      const cellPadding = cell.attrs?.padding ?? DEFAULT_CELL_PADDING;
      const paddingTop = cellPadding.top ?? 0;
      const paddingBottom = cellPadding.bottom ?? 0;
      const paddingLeft = cellPadding.left ?? 4;
      const paddingRight = cellPadding.right ?? 4;
      if (rowspan === 1) {
        rowAuthoredHeightPadding[rowIndex] = Math.max(rowAuthoredHeightPadding[rowIndex], paddingTop + paddingBottom);
      }

      const contentWidth = Math.max(1, cellWidth - paddingLeft - paddingRight - borderInsets.left - borderInsets.right);

      let contentHeight = 0;
      const paragraphFlowTops = new Map<string, { top: number; firstLineHeight: number }>();
      const layoutInCellAnchors: Array<{
        block: ImageBlock | DrawingBlock;
        height: number;
      }> = [];

      const cellBlocks = (
        hiddenDeletedRow ? [] : (cell.blocks ?? (cell.paragraph ? [cell.paragraph] : []))
      ) as FlowBlock[];
      const cellDirection = getTableCellTextDirection(cell.attrs);
      const verticalParagraph =
        cellBlocks.length === 1 && cellBlocks[0].kind === 'paragraph' ? cellBlocks[0] : undefined;
      const authoredHeight = row.attrs?.rowHeight;
      const hasAuthoredHeight =
        authoredHeight &&
        Number.isFinite(authoredHeight.value) &&
        authoredHeight.value > 0 &&
        (authoredHeight.rule === 'exact' || authoredHeight.rule === 'atLeast');
      const isVerticalText =
        !horizontalFallbackCells.has(cell) &&
        cellDirection &&
        verticalParagraph &&
        (rowspan > 1 || hasAuthoredHeight) &&
        !verticalParagraph.attrs?.frame &&
        !verticalParagraph.attrs?.dropCap &&
        !verticalParagraph.attrs?.pageBreakBefore &&
        verticalParagraph.attrs?.textDirection == null &&
        verticalParagraph.runs.every((run) => run.kind == null || run.kind === 'text');

      const previousCell = retainedTable?.block.rows[rowIndex]?.cells[cellIndex];
      const previousCellMeasure = retainedTable?.measure.rows[rowIndex]?.cells[cellIndex];
      const previousBlocks = previousCell?.blocks ?? (previousCell?.paragraph ? [previousCell.paragraph] : []);
      const previousMeasures =
        previousCellMeasure?.blocks ?? (previousCellMeasure?.paragraph ? [previousCellMeasure.paragraph] : []);
      const nestedTrace = constraints.tableMeasurementTrace
        ? { ...constraints.tableMeasurementTrace, depth: constraints.tableMeasurementTrace.depth + 1 }
        : undefined;
      const blockMeasures: Measure[] = isVerticalText
        ? []
        : await recordAsyncTableMeasurementPhase(tableObservation, 'cell-block-measurement', () =>
            measureTableCellBlocks(
              cellBlocks,
              contentWidth,
              fontContext,
              measurementRuntimeSignature,
              (nestedBlock, nestedConstraints, blockIndex) => {
                const recursiveConstraints = nestedTrace
                  ? { ...nestedConstraints, tableMeasurementTrace: nestedTrace }
                  : { ...nestedConstraints };
                const previousBlock = previousBlocks[blockIndex];
                const previousMeasure = previousMeasures[blockIndex];
                if (
                  nestedBlock.kind === 'table' &&
                  previousBlock?.kind === 'table' &&
                  previousMeasure?.kind === 'table'
                ) {
                  (recursiveConstraints as MeasureConstraints).retainedTable = {
                    block: previousBlock,
                    measure: previousMeasure,
                  };
                }
                if (typeof renderDiagnosticOwner === 'function') {
                  Object.defineProperty(recursiveConstraints, V2_RENDER_DIAGNOSTIC_MEASUREMENT_OWNER, {
                    configurable: true,
                    enumerable: false,
                    value: renderDiagnosticOwner,
                  });
                }
                return measureBlock(nestedBlock, recursiveConstraints, fontContext);
              },
              (outcome) => {
                tableObservation.cellBlockCache[outcome] += 1;
              },
              nestedTrace?.cacheIdentity === 'content',
              retainedTable
                ? (nestedBlock, blockIndex) => {
                    const previousMeasure = previousMeasures[blockIndex];
                    return nestedBlock.kind === 'paragraph' &&
                      previousBlocks[blockIndex] === nestedBlock &&
                      previousMeasure?.kind === 'paragraph' &&
                      previousMeasure.measuredAtMaxWidth === contentWidth
                      ? previousMeasure
                      : undefined;
                  }
                : undefined,
            ),
          );
      certifyTableMeasurementCell(rowMeasurementOwner);

      for (let blockIndex = 0; !isVerticalText && blockIndex < cellBlocks.length; blockIndex++) {
        const block = cellBlocks[blockIndex];
        const measure = blockMeasures[blockIndex]!;
        const blockHeight = 'totalHeight' in measure ? measure.totalHeight : 'height' in measure ? measure.height : 0;
        const isAnchoredOutOfFlow =
          (block.kind === 'image' || block.kind === 'drawing') &&
          (block as ImageBlock | DrawingBlock).anchor?.isAnchored === true &&
          ((block as ImageBlock | DrawingBlock).wrap?.type ?? 'Inline') !== 'Inline';

        if (block.kind === 'paragraph') {
          paragraphFlowTops.set(block.id, {
            top: contentHeight,
            firstLineHeight: measure.kind === 'paragraph' ? (measure.lines[0]?.lineHeight ?? 0) : 0,
          });
        }

        if (isAnchoredOutOfFlow) {
          const anchoredBlock = block as ImageBlock | DrawingBlock;
          if (anchoredBlock.anchor?.layoutInCell === true && !isTableCellVectorOverlay(anchoredBlock)) {
            layoutInCellAnchors.push({ block: anchoredBlock, height: blockHeight });
          }
          continue;
        }

        contentHeight += blockHeight;

        const isFirstBlock = blockIndex === 0;
        const isLastBlock = blockIndex === cellBlocks.length - 1;
        if (block.kind === 'paragraph') {
          const spacingBefore = (block as ParagraphBlock).attrs?.spacing?.before;
          contentHeight += effectiveTableCellSpacing(spacingBefore, isFirstBlock, paddingTop);
          const spacingAfter = (block as ParagraphBlock).attrs?.spacing?.after;
          contentHeight += effectiveTableCellSpacing(spacingAfter, isLastBlock, paddingBottom);
        }
      }

      for (const entry of layoutInCellAnchors) {
        const anchor = entry.block.anchor;
        if (!anchor || (anchor.vRelativeFrom != null && anchor.vRelativeFrom !== 'paragraph')) continue;
        const anchorParagraphId =
          typeof entry.block.attrs?.anchorParagraphId === 'string' ? entry.block.attrs.anchorParagraphId : undefined;
        const paragraph = anchorParagraphId ? paragraphFlowTops.get(anchorParagraphId) : undefined;
        const top = paragraph
          ? resolveAnchoredGraphicY({
              anchor,
              objectHeight: entry.height,
              contentTop: 0,
              contentBottom: 0,
              anchorParagraphY: paragraph.top,
              firstLineHeight: paragraph.firstLineHeight,
            })
          : (anchor.offsetV ?? 0);
        const wrapDistance = (entry.block.wrap?.distTop ?? 0) + (entry.block.wrap?.distBottom ?? 0);
        contentHeight = Math.max(contentHeight, Math.max(0, top + entry.height + wrapDistance));
      }

      const totalCellHeight = contentHeight + paddingTop + paddingBottom + borderInsets.top + borderInsets.bottom;

      cellMeasures.push({
        blocks: blockMeasures,
        paragraph: blockMeasures[0]?.kind === 'paragraph' ? (blockMeasures[0] as ParagraphMeasure) : undefined,
        width: cellWidth,
        height: totalCellHeight,
        gridColumnStart: gridColIndex,
        colSpan: colspan,
        rowSpan: rowspan,
      });

      if (isVerticalText) {
        verticalCells.push({
          rowIndex,
          cellIndex,
          paragraph: verticalParagraph!,
          direction: cellDirection!,
          inlineInsets: paddingTop + paddingBottom + borderInsets.top + borderInsets.bottom,
          blockSize: contentWidth,
        });
      }
      if (rowspan === 1) {
        rowBaseHeights[rowIndex] = Math.max(rowBaseHeights[rowIndex], totalCellHeight);
      } else {
        spanConstraints.push({ startRow: rowIndex, rowSpan: rowspan, requiredHeight: totalCellHeight });
      }

      gridColIndex += colspan;
    }

    for (let col = gridColIndex; col < gridColumnCount; col++) {
      if (rowspanTracker[col] > 0) {
        rowspanTracker[col]--;
      }
    }

    finishTableRowMeasurementOwner(measurementOwner, rowMeasurementOwner);
    const rowMeasure = { cells: cellMeasures, height: 0 };
    if (!rowConsumedProvisionalMetrics() || measurementOwner?.attempt) {
      recordTableRowGeometry(
        rowMeasurementOwner,
        rowMeasure,
        rowBaseHeights[rowIndex],
        rowAuthoredHeightPadding[rowIndex],
        rowAuthoredHeightChrome[rowIndex],
      );
    }
    rows[rowIndex] = rowMeasure;
  }
  const rowAssemblyWallMs = tableMeasurementNow() - rowAssemblyStartedAt;
  const cellMeasurementInsideRows = tableObservation.phases['cell-block-measurement'] - cellMeasurementBeforeRows;
  tableObservation.phases['row-measure-assembly'] += Math.max(0, rowAssemblyWallMs - cellMeasurementInsideRows);

  const rowHeights = recordTableMeasurementPhase(tableObservation, 'row-height-resolution', () => {
    const resolvedRowHeights = [...rowBaseHeights];
    for (const constraint of spanConstraints) {
      const { startRow, rowSpan, requiredHeight } = constraint;
      if (rowSpan <= 0) continue;

      let currentHeight = 0;
      for (let i = 0; i < rowSpan && startRow + i < resolvedRowHeights.length; i++) {
        currentHeight += resolvedRowHeights[startRow + i];
      }

      if (currentHeight < requiredHeight) {
        const spanLength = Math.min(rowSpan, resolvedRowHeights.length - startRow);
        const increment = spanLength > 0 ? (requiredHeight - currentHeight) / spanLength : 0;
        for (let i = 0; i < spanLength; i++) {
          resolvedRowHeights[startRow + i] += increment;
        }
      }
    }

    rowIndices.forEach((index) => {
      const row = block.rows[index]!;
      const spec = row.attrs?.rowHeight as { value?: number; rule?: string } | undefined;
      if (spec?.value != null && Number.isFinite(spec.value)) {
        const rule = spec.rule ?? 'atLeast';
        if (rule === 'exact') {
          resolvedRowHeights[index] = spec.value;
        } else if (rule === 'atLeast') {
          resolvedRowHeights[index] = Math.max(
            resolvedRowHeights[index],
            spec.value + rowAuthoredHeightPadding[index] + rowAuthoredHeightChrome[index],
          );
        }
      }
    });

    return resolvedRowHeights;
  });

  for (const i of rowIndices) {
    const height = Math.max(0, rowHeights[i]);
    if (rows[i] === retainedRows?.measure.rows[i]) {
      if (rows[i].height !== height) rows[i] = { ...rows[i], height };
    } else rows[i].height = height;
  }

  const cellsWithoutCapacity = verticalCells.filter((entry) => {
    const cell = rows[entry.rowIndex].cells[entry.cellIndex];
    const span = Math.min(cell.rowSpan ?? 1, rows.length - entry.rowIndex);
    const height =
      rows.slice(entry.rowIndex, entry.rowIndex + span).reduce((sum, row) => sum + row.height, 0) +
      Math.max(0, span - 1) * cellSpacingPx;
    return height - entry.inlineInsets < 1;
  });
  if (cellsWithoutCapacity.length > 0) {
    const fallbackCells = new Set(horizontalFallbackCells);
    for (const entry of cellsWithoutCapacity) {
      fallbackCells.add(block.rows[entry.rowIndex].cells[entry.cellIndex]);
    }
    return measureTableBlock(block, constraints, fontContext, renderDiagnosticOwner, fallbackCells);
  }

  for (const entry of verticalCells) {
    const cell = rows[entry.rowIndex].cells[entry.cellIndex];
    const span = Math.min(cell.rowSpan ?? 1, rows.length - entry.rowIndex);
    const height =
      rows.slice(entry.rowIndex, entry.rowIndex + span).reduce((sum, row) => sum + row.height, 0) +
      Math.max(0, span - 1) * cellSpacingPx;
    const inlineSize = Math.max(1, height - entry.inlineInsets);
    const paragraphConstraints: MeasureConstraints = { maxWidth: inlineSize };
    if (typeof renderDiagnosticOwner === 'function') {
      Object.defineProperty(paragraphConstraints, V2_RENDER_DIAGNOSTIC_MEASUREMENT_OWNER, {
        value: renderDiagnosticOwner,
      });
    }
    const paragraphMeasure = await recordAsyncTableMeasurementPhase(tableObservation, 'cell-block-measurement', () =>
      measureBlock(entry.paragraph, paragraphConstraints, fontContext),
    );
    if (paragraphMeasure.kind !== 'paragraph') throw new Error('Vertical cell paragraph measure kind mismatch');
    rows[entry.rowIndex].cells[entry.cellIndex] = {
      ...cell,
      height,
      blocks: [paragraphMeasure],
      paragraph: paragraphMeasure,
      verticalText: { direction: entry.direction, inlineSize, blockSize: entry.blockSize },
    };
  }

  const contentHeight = boundedRows
    ? rows.reduce((sum, row) => sum + row.height, 0)
    : rowHeights.reduce((sum, h) => sum + h, 0);
  const contentWidth = columnWidths.reduce((a, b) => a + b, 0);

  const numRows = block.rows.length;
  const horizontalGaps = gridColumnCount > 0 ? (gridColumnCount + 1) * cellSpacingPx : 0;
  const verticalGaps = numRows > 0 ? (numRows + 1) * cellSpacingPx : 0;

  const tableBorderWidths = getTableBorderWidths(tableBorders);
  const borderWidthH = tableBorderWidths.left + tableBorderWidths.right;
  const borderWidthV = tableBorderWidths.top + tableBorderWidths.bottom;
  const includeOuterBordersInTotal = borderCollapse === 'separate';
  const totalWidth = contentWidth + horizontalGaps + (includeOuterBordersInTotal ? borderWidthH : 0);
  const totalHeight = contentHeight + verticalGaps + (includeOuterBordersInTotal ? borderWidthV : 0);

  const measure: TableMeasure = {
    kind: 'table',
    rows,
    columnWidths,
    totalWidth,
    totalHeight,
    cellSpacingPx: cellSpacingPx > 0 ? cellSpacingPx : undefined,
    tableBorderWidths: borderWidthH > 0 || borderWidthV > 0 ? tableBorderWidths : undefined,
  };
  const totalWallMs = tableMeasurementNow() - measurementStartedAt;
  const attributedBeforeOther = TABLE_MEASUREMENT_PHASES.filter((phase) => phase !== 'other').reduce(
    (sum, phase) => sum + tableObservation.phases[phase],
    0,
  );
  tableObservation.phases.other += Math.max(0, totalWallMs - attributedBeforeOther);
  const attributedWallMs = TABLE_MEASUREMENT_PHASES.reduce((sum, phase) => sum + tableObservation.phases[phase], 0);
  constraints.tableMeasurementTrace?.observer({
    depth: constraints.tableMeasurementTrace.depth,
    cacheIdentity: constraints.tableMeasurementTrace.cacheIdentity,
    mode,
    totalWallMs,
    reconciliationDeltaMs: Math.abs(totalWallMs - attributedWallMs),
    phases: tableObservation.phases,
    rowCount: block.rows.length,
    measuredRowCount,
    reusedGrid: boundedRows != null,
    cellCount: block.rows.reduce((sum, row) => sum + row.cells.length, 0),
    nestedBlockCount: block.rows.reduce(
      (rowSum, row) =>
        rowSum + row.cells.reduce((cellSum, cell) => cellSum + (cell.blocks?.length ?? (cell.paragraph ? 1 : 0)), 0),
      0,
    ),
    cellBlockCache: tableObservation.cellBlockCache,
    autoFitCellMetricCache: tableObservation.autoFitCellMetricCache,
    autoFitTableResultCache: tableObservation.autoFitTableResultCache,
  });
  if (!consumedProvisionalMetrics() || measurementOwner?.attempt) {
    recordTableMeasurementOwner(measure, measurementOwner, maxWidth);
    tableWorkingInputs.set(measure, workingInput);
    if (boundedRows) recordTableMeasurementClosure(measure, retainedTable!, boundedRows);
  }
  return measure;
}

async function resolveRuntimeTableColumnWidths(
  block: TableBlock,
  workingInput: WorkingTableGridInput,
  fontContext: FontMeasureContext,
  observation: MutableTableMeasurementObservation,
  trace: TableMeasurementTraceContext | undefined,
): Promise<{ columnWidths: number[]; mode: TableMeasurementMode }> {
  const fixedLayout = recordTableMeasurementPhase(observation, 'fixed-column-resolution', () =>
    computeFixedTableColumnWidths(workingInput),
  );
  if (workingInput.layoutMode === 'fixed') {
    return { columnWidths: fixedLayout.columnWidths, mode: 'fixed' };
  }
  if (workingInput.stableAutoGrid === true) {
    const columnWidths = recordTableMeasurementPhase(
      observation,
      'autofit-column-solve',
      () =>
        computeAutoFitColumnWidths({
          workingInput,
          fixedLayout,
          contentMetrics: { rowMetrics: [] },
        }).columnWidths,
    );
    return { columnWidths, mode: 'stable-auto-grid' };
  }

  const consumedProvisionalMetrics = beginProvisionalMetricWatch(fontContext);
  const { contentMetrics, cellMetricKeys } = await recordAsyncTableMeasurementPhase(
    observation,
    'autofit-content-metrics',
    () => buildMeasuredAutoFitContentMetrics(block, workingInput, fixedLayout, fontContext, observation, trace),
  );
  const cacheKey = buildAutoFitTableResultCacheKey(block, {
    maxWidth: workingInput.maxTableWidth,
    cellMetricKeys,
    fontSignature: fontContext.fontSignature,
    workingInput,
    fixedLayout,
    identityNeutralCache: trace?.cacheIdentity === 'content',
  });
  const cached = getCachedAutoFitTableResult(cacheKey);
  if (cached) {
    observation.autoFitTableResultCache.hits += 1;
    return { columnWidths: cached.columnWidths, mode: 'full-autofit' };
  }
  observation.autoFitTableResultCache.misses += 1;

  const result = recordTableMeasurementPhase(observation, 'autofit-column-solve', () =>
    computeAutoFitColumnWidths({
      workingInput,
      fixedLayout,
      contentMetrics: {
        rowMetrics: contentMetrics.rowMetrics,
      },
    }),
  );

  if (!consumedProvisionalMetrics()) {
    setCachedAutoFitTableResult(cacheKey, {
      columnWidths: result.columnWidths,
      totalWidth: result.totalWidth,
    });
  }
  return { columnWidths: result.columnWidths, mode: 'full-autofit' };
}

async function buildMeasuredAutoFitContentMetrics(
  block: TableBlock,
  workingInput: WorkingTableGridInput,
  fixedLayout: FixedLayoutResult,
  fontContext: FontMeasureContext,
  observation: MutableTableMeasurementObservation,
  trace: TableMeasurementTraceContext | undefined,
): Promise<{
  contentMetrics: TableAutoFitContentMetricsResult;
  cellMetricKeys: string[];
}> {
  const nestedTrace = trace ? { ...trace, depth: trace.depth + 1 } : undefined;
  const measureBlockWithFontContext: AutoFitMeasureBlock = (childBlock, childConstraints) =>
    measureBlock(
      childBlock,
      nestedTrace ? { ...childConstraints, tableMeasurementTrace: nestedTrace } : childConstraints,
      fontContext,
    );
  const contentMetrics = await measureTableAutoFitContentMetrics(
    block,
    workingInput,
    fixedLayout,
    measureBlockWithFontContext,
    fontContext,
    (outcome) => {
      observation.autoFitCellMetricCache[outcome === 'hit' ? 'hits' : 'misses'] += 1;
    },
    trace?.cacheIdentity === 'content',
  );
  return {
    contentMetrics,
    cellMetricKeys: contentMetrics.cellMetricKeys,
  };
}

async function measureImageBlock(block: ImageBlock, constraints: MeasureConstraints): Promise<ImageMeasure> {
  const intrinsic = getIntrinsicImageSize(block, constraints.maxWidth);

  const isBlockBehindDoc = block.anchor?.behindDoc;
  const isBlockWrapBehindDoc = block.wrap?.type === 'None' && block.wrap?.behindDoc;
  const isAnchoredImage = block.anchor?.isAnchored;
  const bypassWidthConstraint = isBlockBehindDoc || isBlockWrapBehindDoc || isAnchoredImage;
  const isWidthConstraintBypassed = bypassWidthConstraint || constraints.maxWidth <= 0;

  const maxWidth = isWidthConstraintBypassed ? intrinsic.width : constraints.maxWidth;

  const hasNegativeVerticalPosition =
    block.anchor?.isAnchored &&
    ((typeof block.anchor?.offsetV === 'number' && block.anchor.offsetV < 0) ||
      (typeof block.margin?.top === 'number' && block.margin.top < 0));

  const shouldBypassHeightConstraint = hasNegativeVerticalPosition || block.objectFit === 'cover';

  const maxHeight =
    shouldBypassHeightConstraint || !constraints.maxHeight || constraints.maxHeight <= 0
      ? Infinity
      : constraints.maxHeight;

  const widthScale = maxWidth / intrinsic.width;
  const heightScale = maxHeight / intrinsic.height;
  const scale = Math.min(1, widthScale, heightScale);

  const width = Number.isFinite(scale) ? intrinsic.width * scale : intrinsic.width;
  const height = Number.isFinite(scale) ? intrinsic.height * scale : intrinsic.height;

  return {
    kind: 'image',
    width,
    height,
  };
}

async function measureDrawingBlock(
  block: DrawingBlock,
  constraints: MeasureConstraints,
  fontContext: FontMeasureContext,
  renderDiagnosticOwner?: unknown,
): Promise<DrawingMeasure> {
  if (block.drawingKind === 'image') {
    const intrinsic = getIntrinsicSizeFromDims(block.width, block.height, constraints.maxWidth);

    const maxWidth = constraints.maxWidth > 0 ? constraints.maxWidth : intrinsic.width;
    const maxHeight = constraints.maxHeight && constraints.maxHeight > 0 ? constraints.maxHeight : Infinity;

    const widthScale = maxWidth / intrinsic.width;
    const heightScale = maxHeight / intrinsic.height;
    const scale = Math.min(1, widthScale, heightScale);

    const width = Number.isFinite(scale) ? intrinsic.width * scale : intrinsic.width;
    const height = Number.isFinite(scale) ? intrinsic.height * scale : intrinsic.height;

    return {
      kind: 'drawing',
      drawingKind: 'image',
      width,
      height,
      scale: Number.isFinite(scale) ? scale : 1,
      naturalWidth: intrinsic.width,
      naturalHeight: intrinsic.height,
      geometry: {
        width: intrinsic.width,
        height: intrinsic.height,
        rotation: 0,
        flipH: false,
        flipV: false,
      },
    };
  }

  const geometry = ensureDrawingGeometry(block.geometry);
  const attrs = block.attrs as Record<string, unknown> | undefined;
  const indentLeft = typeof attrs?.hrIndentLeft === 'number' ? attrs.hrIndentLeft : 0;
  const indentRight = typeof attrs?.hrIndentRight === 'number' ? attrs.hrIndentRight : 0;
  const hasFullWidth = attrs?.isFullWidth === true && constraints.maxWidth > 0;
  const fullWidthMax = hasFullWidth ? Math.max(1, constraints.maxWidth - indentLeft - indentRight) : undefined;
  if (fullWidthMax != null) {
    geometry.width = fullWidthMax;
  }
  let contentMeasures: TextboxContentMeasure[] | undefined;
  if (block.drawingKind === 'textboxShape' && Array.isArray(block.contentBlocks)) {
    const insets = block.textInsets ?? { top: 0, right: 0, bottom: 0, left: 0 };
    const autoFitBoundaryWidth =
      block.autoFit &&
      block.textLayout?.wrap === 'none' &&
      !isShapeTextBaselineWarp(block.textWarp) &&
      !isShapeTextSingleBandEnvelopeWarp(block.textWarp) &&
      constraints.maxWidth > 0
        ? constraints.maxWidth
        : undefined;
    const contentWidth = resolveShapeTextContentMeasureWidth(
      geometry.width,
      insets,
      block.textLayout,
      autoFitBoundaryWidth,
    );
    contentMeasures = await Promise.all(
      block.contentBlocks.map(async (contentBlock) => {
        const nestedConstraints = { maxWidth: contentWidth };
        if (typeof renderDiagnosticOwner === 'function') {
          Object.defineProperty(nestedConstraints, V2_RENDER_DIAGNOSTIC_MEASUREMENT_OWNER, {
            configurable: true,
            enumerable: false,
            value: renderDiagnosticOwner,
          });
        }
        const contentMeasure = await measureBlock(contentBlock, nestedConstraints, fontContext);
        if (contentMeasure.kind !== 'paragraph' && contentMeasure.kind !== 'table') {
          throw new Error(`Unsupported textbox content measurement: ${contentMeasure.kind}`);
        }
        return contentMeasure;
      }),
    );
    if (block.autoFit) {
      if (block.textLayout?.wrap === 'none' && constraints.maxWidth > 0) {
        if (isShapeTextBaselineWarp(block.textWarp) || isShapeTextSingleBandEnvelopeWarp(block.textWarp)) {
          const naturalContentWidth = contentMeasures.reduce((widest, measure) => {
            if (measure.kind === 'paragraph') {
              return Math.max(widest, ...measure.lines.map((line) => line.naturalWidth ?? line.width));
            }
            return Math.max(widest, measure.totalWidth);
          }, 0);
          geometry.width = Math.min(
            constraints.maxWidth,
            Math.max(1, insets.left + naturalContentWidth + insets.right),
          );
        } else {
          geometry.width = constraints.maxWidth;
        }
      }
      const contentHeight = block.contentBlocks.reduce((height, contentBlock, index) => {
        const contentMeasure = contentMeasures?.[index];
        if (contentBlock.kind === 'table' && contentMeasure?.kind === 'table') {
          return height + contentMeasure.totalHeight;
        }
        if (contentBlock.kind === 'paragraph' && contentMeasure?.kind === 'paragraph') {
          const spacing = contentBlock.attrs?.spacing;
          return (
            height + contentMeasure.totalHeight + Math.max(0, spacing?.before ?? 0) + Math.max(0, spacing?.after ?? 0)
          );
        }
        return height;
      }, 0);
      geometry.height = Math.max(1, insets.top + contentHeight + insets.bottom);
    }
  }
  let groupChildContentMeasures: Record<string, TextboxContentMeasure[]> | undefined;
  if (block.drawingKind === 'shapeGroup') {
    const measuresByTextboxId: Record<string, TextboxContentMeasure[]> = {};
    for (const shape of block.shapes ?? []) {
      if (shape.shapeType !== 'vectorShape') continue;
      const childAttrs = shape.attrs as Record<string, unknown>;
      const textboxId = childAttrs.textboxId;
      const contentBlocks = childAttrs.contentBlocks as TextboxContentBlock[] | undefined;
      if (typeof textboxId !== 'string' || !Array.isArray(contentBlocks) || contentBlocks.length === 0) {
        continue;
      }
      const insets = (childAttrs.textInsets as
        | { top: number; right: number; bottom: number; left: number }
        | undefined) ?? { top: 0, right: 0, bottom: 0, left: 0 };
      const childWidth = typeof childAttrs.width === 'number' ? childAttrs.width : geometry.width;
      const contentWidth = resolveShapeTextContentMeasureWidth(
        childWidth,
        insets,
        childAttrs.textLayout as ShapeTextLayout | undefined,
      );
      const childMeasures = await Promise.all(
        contentBlocks.map(async (contentBlock) => {
          const nestedConstraints = { maxWidth: contentWidth };
          if (typeof renderDiagnosticOwner === 'function') {
            Object.defineProperty(nestedConstraints, V2_RENDER_DIAGNOSTIC_MEASUREMENT_OWNER, {
              configurable: true,
              enumerable: false,
              value: renderDiagnosticOwner,
            });
          }
          const contentMeasure = await measureBlock(contentBlock, nestedConstraints, fontContext);
          if (contentMeasure.kind !== 'paragraph' && contentMeasure.kind !== 'table') {
            throw new Error(`Unsupported group-child textbox content measurement: ${contentMeasure.kind}`);
          }
          return contentMeasure;
        }),
      );
      measuresByTextboxId[textboxId] = childMeasures;
    }
    if (Object.keys(measuresByTextboxId).length > 0) {
      groupChildContentMeasures = measuresByTextboxId;
    }
  }
  const rotatedBounds = calculateRotatedBounds(geometry);
  const naturalWidth = Math.max(1, rotatedBounds.width);
  const naturalHeight = Math.max(1, rotatedBounds.height);

  const isFloating = block.wrap?.type === 'None' || block.anchor?.isAnchored === true;
  const effectExtent =
    block.drawingKind === 'vectorShape' || block.drawingKind === 'textboxShape' ? block.effectExtent : undefined;
  const effectExtentWidth = (effectExtent?.left ?? 0) + (effectExtent?.right ?? 0);
  const effectExtentHeight = (effectExtent?.top ?? 0) + (effectExtent?.bottom ?? 0);
  const maxWidth =
    fullWidthMax ?? (constraints.maxWidth > 0 && !isFloating ? constraints.maxWidth + effectExtentWidth : naturalWidth);

  const maxHeight =
    isFloating || !constraints.maxHeight || constraints.maxHeight <= 0
      ? Infinity
      : constraints.maxHeight + effectExtentHeight;

  const widthScale = maxWidth / naturalWidth;
  const heightScale = maxHeight / naturalHeight;
  const normalizedScale = block.attrs?.inlineParagraphRunIndex != null ? 1 : Math.min(1, widthScale, heightScale);
  const scale = Number.isFinite(normalizedScale) ? normalizedScale : 1;

  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return {
    kind: 'drawing',
    drawingKind: block.drawingKind,
    width,
    height,
    scale,
    naturalWidth,
    naturalHeight,
    geometry: { ...geometry },
    ...(contentMeasures ? { contentMeasures } : {}),
    ...(block.drawingKind === 'shapeGroup' && block.groupTransform
      ? { groupTransform: { ...block.groupTransform } }
      : {}),
    ...(groupChildContentMeasures ? { groupChildContentMeasures } : {}),
  };
}

function getIntrinsicImageSize(block: ImageBlock, fallback: number): { width: number; height: number } {
  const safeFallback = fallback > 0 ? fallback : 1;
  const suggestedWidth = typeof block.width === 'number' && block.width > 0 ? block.width : safeFallback;
  const suggestedHeight = typeof block.height === 'number' && block.height > 0 ? block.height : safeFallback * 0.75;

  return {
    width: suggestedWidth,
    height: suggestedHeight,
  };
}

function getIntrinsicSizeFromDims(width?: number, height?: number, fallback = 1): { width: number; height: number } {
  const safeFallback = fallback > 0 ? fallback : 1;
  const intrinsicWidth = typeof width === 'number' && width > 0 ? width : safeFallback;
  const intrinsicHeight = typeof height === 'number' && height > 0 ? height : safeFallback * 0.75;
  return {
    width: intrinsicWidth,
    height: intrinsicHeight,
  };
}

function ensureDrawingGeometry(geometry?: DrawingGeometry): DrawingGeometry {
  if (geometry) {
    return {
      width: Math.max(1, geometry.width),
      height: Math.max(1, geometry.height),
      rotation: normalizeRotation(geometry.rotation ?? 0),
      flipH: Boolean(geometry.flipH),
      flipV: Boolean(geometry.flipV),
    };
  }
  return {
    width: 1,
    height: 1,
    rotation: 0,
    flipH: false,
    flipV: false,
  };
}

function normalizeConstraints(constraints: number | MeasureConstraints): MeasureConstraints {
  if (typeof constraints === 'number') {
    return { maxWidth: constraints };
  }
  return constraints;
}

async function measureListBlock(
  block: ListBlock,
  constraints: MeasureConstraints,
  fontContext: FontMeasureContext,
): Promise<ListMeasure> {
  const ctx = getCanvasContext(fontContext);
  const items: ListMeasure['items'] = [];
  let totalHeight = 0;

  for (const item of block.items) {
    const wordLayout = item.paragraph.attrs?.wordLayout as
      | { marker?: WordParagraphLayoutOutput['marker']; indentLeftPx?: number }
      | undefined;
    let markerTextWidth: number;
    let markerWidth: number;
    let indentLeft: number;

    if ((wordLayout as WordParagraphLayoutOutput | undefined)?.marker) {
      const marker = (wordLayout as WordParagraphLayoutOutput).marker!;
      const paragraphFallbackFontSize = getPrimaryRun(item.paragraph).fontSize ?? DEFAULT_PARAGRAPH_FONT_SIZE;
      const markerFontRun: TextRun = {
        kind: 'text',
        text: marker.markerText,
        fontFamily: resolveMarkerFontFamily(marker.run.fontFamily),
        fontSize: marker.run.fontSize ?? paragraphFallbackFontSize,
        bold: marker.run.bold,
        italic: marker.run.italic,
        letterSpacing: marker.run.letterSpacing,
      };
      const { font: markerFont } = buildFontString(markerFontRun, fontContext);
      markerTextWidth = marker.markerText ? measureText(marker.markerText, markerFont, ctx) : 0;
      markerWidth = 0;
      indentLeft =
        (wordLayout as WordParagraphLayoutOutput).textStartMode === 'paragraph'
          ? (item.paragraph.attrs?.indent?.left ?? 0)
          : ((wordLayout as WordParagraphLayoutOutput).indentLeftPx ?? 0);
    } else {
      const markerFontRun = getPrimaryRun(item.paragraph);
      const { font: markerFont } = buildFontString(markerFontRun, fontContext);
      const markerText = item.marker.text ?? '';
      markerTextWidth = markerText ? measureText(markerText, markerFont, ctx) : 0;
      indentLeft = resolveIndentLeft(item);
      const indentHanging = resolveIndentHanging(item);
      markerWidth = Math.max(MIN_MARKER_GUTTER, markerTextWidth + LIST_MARKER_GAP, indentHanging);
    }

    const paragraphWidth = Math.max(1, constraints.maxWidth - indentLeft - markerWidth);

    const paragraphMeasure = await measureParagraphBlock(item.paragraph, paragraphWidth, fontContext);
    totalHeight += paragraphMeasure.totalHeight;

    items.push({
      itemId: item.id,
      markerWidth,
      markerTextWidth,
      indentLeft,
      paragraph: paragraphMeasure,
    });
  }

  return {
    kind: 'list',
    items,
    totalHeight,
  };
}

const getPrimaryRun = (paragraph: ParagraphBlock): TextRun => {
  return (
    paragraph.runs.find((run): run is TextRun => run.kind === 'text' && Boolean(run.fontFamily && run.fontSize)) || {
      kind: 'text',
      text: '',
      fontFamily: 'Arial',
      fontSize: 16,
    }
  );
};

const isWordChar = (char: string): boolean => {
  if (!char) return false;
  const code = char.charCodeAt(0);
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || char === "'";
};

const capitalizeText = (text: string, fullText?: string, startOffset?: number): string => {
  if (!text) return text;
  const hasFullText = typeof startOffset === 'number' && fullText != null;
  let result = '';
  for (let i = 0; i < text.length; i += 1) {
    const prevChar = hasFullText
      ? startOffset! + i > 0
        ? fullText![startOffset! + i - 1]
        : ''
      : i > 0
        ? text[i - 1]
        : '';
    const ch = text[i];
    result += isWordChar(ch) && !isWordChar(prevChar) ? ch.toUpperCase() : ch;
  }
  return result;
};

const applyTextTransform = (rawText: string, run: Run | DropCapRun, startOffset?: number): string => {
  const text = 'fontFamily' in run ? normalizeSymbolFontText(rawText, run.fontFamily) : rawText;
  const transform = 'textTransform' in run ? run.textTransform : undefined;
  if (!text || !transform || transform === 'none') return text;
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform === 'capitalize') {
    const fullText = 'text' in run && typeof run.text === 'string' ? run.text : text;
    return capitalizeText(text, fullText, startOffset);
  }
  return text;
};

const measureRunWidth = (
  text: string,
  font: string,
  ctx: CanvasRenderingContext2D,
  run: Run,
  startOffset?: number,
): number => {
  const letterSpacing = run.kind === 'text' || run.kind === undefined ? run.letterSpacing || 0 : 0;
  const displayText = applyTextTransform(text, run, startOffset);
  const width = measuredTextWidth(displayText, font, letterSpacing, ctx);
  return roundValue(width * getRunHorizontalScale(run));
};

const getRunHorizontalScale = (run: Run | undefined): number => {
  if (!run || !('horizontalScale' in run)) return 1;
  const value = run.horizontalScale;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 1;
};

const getScaledLetterSpacing = (run: TextRun): number => (run.letterSpacing ?? 0) * getRunHorizontalScale(run);

const breakWordIntoChunks = async (
  word: string,
  maxWidth: number,
  font: string,
  ctx: CanvasRenderingContext2D,
  run: Run,
  startOffset?: number,
  options?: { firstChunkWidth?: number; applyKinsoku?: boolean },
  fontContext?: FontMeasureContext,
  measureWidth: typeof measureRunWidth = measureRunWidth,
): Promise<Array<{ text: string; width: number }>> => {
  const chunks: Array<{ text: string; width: number }> = [];
  const baseOffset = typeof startOffset === 'number' ? startOffset : 0;
  const applyKinsoku = options?.applyKinsoku === true;
  const firstChunkWidth = options?.firstChunkWidth;
  const budgetForChunk = (chunkIndex: number): number =>
    chunkIndex === 0 && typeof firstChunkWidth === 'number' ? firstChunkWidth : maxWidth;

  if (maxWidth <= 0) {
    for (let i = 0; i < word.length; i = nextCodePointBoundary(word, i)) {
      const end = nextCodePointBoundary(word, i);
      const char = word.slice(i, end);
      const charWidth = measureWidth(char, font, ctx, run, baseOffset + i);
      chunks.push({ text: char, width: charWidth });
    }
    return chunks;
  }

  const pushChunk = (from: number, to: number): void => {
    const text = word.slice(from, to);
    chunks.push({ text, width: measureWidth(text, font, ctx, run, baseOffset + from) });
  };

  let chunkStart = 0;
  let index = 0;
  while (index < word.length) {
    if (fontContext) {
      const checkpoint = measurementCheckpointIfDue(fontContext);
      if (checkpoint) await checkpoint;
    }
    const candidateEnd = nextCodePointBoundary(word, index);
    const candidateWidth = measureWidth(word.slice(chunkStart, candidateEnd), font, ctx, run, baseOffset + chunkStart);

    if (candidateWidth > budgetForChunk(chunks.length) && index > chunkStart) {
      const boundary = applyKinsoku ? resolveKinsokuBoundary(word, chunkStart, index) : index;
      pushChunk(chunkStart, boundary);
      chunkStart = boundary;
      index = boundary;
      continue;
    }

    index = candidateEnd;
  }

  if (chunkStart < word.length) {
    pushChunk(chunkStart, word.length);
  }

  return chunks;
};

const appendSegment = (
  segments: Line['segments'] | undefined,
  runIndex: number,
  fromChar: number,
  toChar: number,
  width: number,
  x?: number,
  precedingTabEndX?: number,
  inlineBoxBoundaryBefore = false,
): void => {
  if (!segments) return;
  const last = segments[segments.length - 1];
  if (
    last &&
    last.runIndex === runIndex &&
    last.toChar === fromChar &&
    last.x === undefined &&
    last.precedingTabEndX === undefined &&
    x === undefined &&
    precedingTabEndX === undefined &&
    !inlineBoxBoundaryBefore
  ) {
    last.toChar = toChar;
    last.width += width;
    return;
  }
  segments.push({
    runIndex,
    fromChar,
    toChar,
    width,
    ...(x !== undefined ? { x } : {}),
    ...(precedingTabEndX !== undefined ? { precedingTabEndX } : {}),
  });
};

const resolveLineHeight = (
  spacing: ParagraphSpacing | undefined,
  fontSize: number,
  naturalSingleLine: number = -1,
): number => {
  const fallbackFloor = V1_DEFAULT_PARAGRAPH_LINE_HEIGHT_MULTIPLIER * fontSize;
  const naturalSingle = naturalSingleLine > 0 ? Math.max(naturalSingleLine, fallbackFloor) : fallbackFloor;

  if (!spacing || spacing.line == null) {
    return naturalSingle;
  }

  const computedHeight = spacing.lineUnit === 'multiplier' ? spacing.line * naturalSingle : spacing.line;

  const lineRule = spacing.lineRule ?? 'auto';
  if (lineRule === 'exact') {
    return computedHeight;
  }
  if (lineRule === 'atLeast') {
    return Math.max(computedHeight, naturalSingle);
  }
  return computedHeight;
};

const sanitizePositive = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;

export const sanitizeIndent = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

const sanitizeDecimalSeparator = (value: unknown): string => {
  if (value === ',') return ',';
  return DEFAULT_DECIMAL_SEPARATOR;
};

const DROP_CAP_PADDING_PX = 4;

const measureDropCap = (
  ctx: CanvasRenderingContext2D,
  descriptor: DropCapDescriptor,
  spacing: ParagraphSpacing | undefined,
  fontContext: FontMeasureContext,
): { width: number; height: number; lines: number; mode: 'drop' | 'margin' } => {
  const { run, lines, mode } = descriptor;

  const { font } = buildFontString(
    {
      fontFamily: run.fontFamily,
      fontSize: run.fontSize,
      bold: run.bold,
      italic: run.italic,
    },
    fontContext,
  );

  ctx.font = font;
  const displayText = applyTextTransform(run.text, run);
  const metrics = ctx.measureText(displayText);
  const advanceWidth = metrics.width;
  const paintedWidth = (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || 0);
  const textWidth = Math.max(advanceWidth, paintedWidth);

  const width = roundValue(textWidth + DROP_CAP_PADDING_PX);

  const lineHeight = resolveLineHeight(spacing, run.fontSize);
  const height = roundValue(lineHeight * lines);

  return {
    width,
    height,
    lines,
    mode,
  };
};

const resolveIndentLeft = (item: ListBlock['items'][number]): number => {
  const indentLeft = sanitizePositive(item.paragraph.attrs?.indent?.left);
  if (indentLeft > 0) {
    return indentLeft;
  }
  return DEFAULT_LIST_INDENT_BASE + item.marker.level * DEFAULT_LIST_INDENT_STEP;
};

const resolveIndentHanging = (item: ListBlock['items'][number]): number => {
  const indentHanging = sanitizePositive(item.paragraph.attrs?.indent?.hanging);
  if (indentHanging > 0) {
    return indentHanging;
  }
  return DEFAULT_LIST_HANGING;
};

const buildTabStopsPx = (indent?: ParagraphIndent, tabs?: TabStop[], tabIntervalTwips?: number): TabStopPx[] => {
  const paragraphIndentTwips = {
    left: pxToTwips(sanitizePositive(indent?.left)),
    right: pxToTwips(sanitizePositive(indent?.right)),
    firstLine: pxToTwips(sanitizePositive(indent?.firstLine)),
    hanging: pxToTwips(sanitizePositive(indent?.hanging)),
  };
  const rawParagraphIndentTwips = {
    left: pxToTwips(sanitizeIndent(indent?.left)),
    right: pxToTwips(sanitizeIndent(indent?.right)),
    firstLine: pxToTwips(sanitizeIndent(indent?.firstLine)),
    hanging: pxToTwips(sanitizePositive(indent?.hanging)),
  };

  const stops = computeTabStops({
    explicitStops: tabs ?? [],
    defaultTabInterval: tabIntervalTwips ?? DEFAULT_TAB_INTERVAL_TWIPS,
    paragraphIndent: paragraphIndentTwips,
    rawParagraphIndent: rawParagraphIndentTwips,
  });

  return stops.map((stop) => ({
    pos: twipsToPx(stop.pos),
    val: stop.val,
    leader: stop.leader,
    source: stop.source,
  }));
};

const getNextTabStopPx = (
  currentX: number,
  tabStops: TabStopPx[],
  startIndex: number,
): { target: number; nextIndex: number; stop?: TabStopPx } => {
  let index = startIndex;
  while (index < tabStops.length && tabStops[index].pos <= currentX + TAB_EPSILON) {
    index++;
  }
  if (index < tabStops.length) {
    return { target: tabStops[index].pos, nextIndex: index + 1, stop: tabStops[index] };
  }
  return { target: currentX + DEFAULT_TAB_INTERVAL_PX, nextIndex: index };
};
