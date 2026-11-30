import {
  createLayoutMeasurementContext,
  invalidateLayoutMeasurementFonts,
  type LayoutMeasurementContext,
} from './measurement-environment.js';
import type {
  ParagraphBlock,
  ParagraphMeasure,
  ParagraphSpacing,
  Line,
  LineInlineImageAlignment,
  LineSegment,
  Run,
  ImageRun,
  FieldAnnotationRun,
  TextRun,
  TabRun,
  TabStop,
  ParagraphIndent,
  LeaderDecoration,
  ParagraphLineRegion,
} from '@superdoc/contracts';
import {
  EMPTY_SDT_PLACEHOLDER_TEXT,
  Engines,
  getParagraphInlineDirection,
  isEmptySdtPlaceholderRun,
  sliceRunsForLine,
} from '@superdoc/contracts';
import type { WordParagraphLayoutOutput } from '@superdoc/word-layout';
import { countSpaces } from './line-justify-adjustment.js';
import {
  LIST_MARKER_GAP as _LIST_MARKER_GAP,
  SPACE_SUFFIX_GAP_PX as _SPACE_SUFFIX_GAP_PX,
  DEFAULT_TAB_INTERVAL_PX as _DEFAULT_TAB_INTERVAL_PX,
} from '@superdoc/common/layout-constants';
import { resolveListTextStartPx, resolveListMarkerGeometry } from '@superdoc/common/list-marker-utils';
import { DEFAULT_FONT_MEASURE_CONTEXT, type FaceKey, type FontMeasureContext } from '@superdoc/font-system';
import {
  getCalibratedNaturalSingleLine,
  measureInlineDrawingTextMetrics,
  collectCjkJustificationBoundaries,
  isCjkBreakOpportunityChar,
  nextCodePointBoundary,
  resolveKinsokuBoundary,
} from '@superdoc/measuring-dom';

type ParagraphBlockAttrs = {
  alignment?: 'left' | 'center' | 'right' | 'justify';
  indent?: { left?: number; right?: number; firstLine?: number; hanging?: number };
  tabs?: TabStop[];
  tabIntervalTwips?: number;
  decimalSeparator?: string;
  spacing?: ParagraphSpacing;
  wordLayout?: WordParagraphLayoutOutput;
  numberingProperties?: unknown;
  // SD-2415: Word ignores the first-line indent of justified paragraphs.
  suppressFirstLineIndent?: boolean;
};

let ctx: LayoutMeasurementContext | null = null;

function getCtx(): LayoutMeasurementContext | null {
  const context = (ctx ??= createLayoutMeasurementContext());
  if (context) context.fontKerning = 'none';
  return context;
}

const MAX_GLYPH_FONT_ENTRIES = 64;
const MAX_GLYPH_ADVANCES_PER_FONT = 2048;
const MAX_SLICE_CACHE_ENTRIES = 4096;

const glyphAdvancesByFont = new Map<string, Map<string, number>>();
const sliceWidthCache = new Map<string, number>();

/** Drop cached text widths and the canvas context. Call when registered font faces may have changed. */
export function clearRemeasureTextCaches(): void {
  glyphAdvancesByFont.clear();
  sliceWidthCache.clear();
  ctx = null;
  invalidateLayoutMeasurementFonts();
}

function measureGlyphAdvance(context: LayoutMeasurementContext, font: string, char: string): number {
  let advances = glyphAdvancesByFont.get(font);
  if (!advances) {
    if (glyphAdvancesByFont.size >= MAX_GLYPH_FONT_ENTRIES) glyphAdvancesByFont.clear();
    advances = new Map();
    glyphAdvancesByFont.set(font, advances);
  }
  const cached = advances.get(char);
  if (cached !== undefined) return cached;
  context.font = font;
  const width = context.measureText(char).width;
  if (advances.size >= MAX_GLYPH_ADVANCES_PER_FONT) advances.clear();
  advances.set(char, width);
  return width;
}

function measureSliceBaseWidth(context: LayoutMeasurementContext, font: string, text: string): number {
  const key = font + '\u0000' + text;
  const cached = sliceWidthCache.get(key);
  if (cached !== undefined) return cached;
  context.font = font;
  const width = context.measureText(text).width;
  if (sliceWidthCache.size >= MAX_SLICE_CACHE_ENTRIES) sliceWidthCache.clear();
  sliceWidthCache.set(key, width);
  return width;
}

function isTextRun(run: Run): run is TextRun {
  if (run.kind === 'tab' || run.kind === 'lineBreak' || run.kind === 'break' || run.kind === 'fieldAnnotation') {
    return false;
  }
  if ('src' in run) {
    return false;
  }
  return true;
}

const isVanishedRun = (run: Run | undefined): boolean => (run as { vanish?: boolean } | undefined)?.vanish === true;

function visibleTextFontSize(run: Run | undefined): number | undefined {
  if (!run || isVanishedRun(run) || !isTextRun(run)) return undefined;
  return typeof run.fontSize === 'number' ? run.fontSize : undefined;
}

function visibleLineHeightFontSize(run: Run | undefined): number | undefined {
  if (!run || isVanishedRun(run)) return undefined;
  if (!isTextRun(run) && run.kind !== 'tab') return undefined;
  const fontSize = run.fontSize;
  return typeof fontSize === 'number' ? fontSize : undefined;
}

function fontString(run: Run): string {
  const textRun = isTextRun(run) ? run : null;
  const size = textRun?.fontSize ?? 16;
  const family = textRun?.fontFamily ?? 'Arial';
  const italic = textRun?.italic ? 'italic ' : '';
  const bold = textRun?.bold ? 'bold ' : '';
  const variant = textRun?.smallCaps ? 'small-caps ' : '';
  return `${italic}${bold}${variant}${size}px ${family}`.trim();
}

function runText(run: Run): string {
  if (isEmptySdtPlaceholderRun(run)) {
    const sdt = run.sdt;
    if (sdt?.type === 'structuredContent' && sdt.checkbox && sdt.appearance !== 'hidden') {
      const checkbox = sdt.checkbox;
      const value = checkbox.checked ? checkbox.checkedSymbol.char : checkbox.uncheckedSymbol.char;
      if (/^[0-9a-f]{1,6}$/i.test(value)) {
        const codePoint = Number.parseInt(value, 16);
        if (codePoint <= 0x10ffff) return String.fromCodePoint(codePoint);
      }
    }
    if (run.visualPlaceholder === 'emptyInlineSdt') return '';
    return run.sdt?.type === 'structuredContent' && run.sdt.appearance === 'hidden' ? '' : EMPTY_SDT_PLACEHOLDER_TEXT;
  }

  return 'src' in run ||
    run.kind === 'lineBreak' ||
    run.kind === 'break' ||
    run.kind === 'fieldAnnotation' ||
    run.kind === 'math'
    ? ''
    : (run.text ?? '');
}

const runAddressableLength = (run: Run): number => {
  const textLength = runText(run).length;
  return textLength > 0 ? textLength : run.kind === 'tab' ? 1 : 0;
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

const applyTextTransform = (
  text: string,
  transform: 'uppercase' | 'lowercase' | 'capitalize' | 'none' | undefined,
  fullText?: string,
  startOffset?: number,
): string => {
  if (!text || !transform || transform === 'none') return text;
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform === 'capitalize') return capitalizeText(text, fullText, startOffset);
  return text;
};

const transformChar = (
  text: string,
  index: number,
  transform: 'uppercase' | 'lowercase' | 'capitalize' | 'none' | undefined,
  end?: number,
): string => {
  const char = typeof end === 'number' ? text.slice(index, end) : text[index];
  if (!transform || transform === 'none') return char;
  if (transform === 'uppercase') return char.toUpperCase();
  if (transform === 'lowercase') return char.toLowerCase();
  const prevChar = index > 0 ? text[index - 1] : '';
  return isWordChar(char) && !isWordChar(prevChar) ? char.toUpperCase() : char;
};

const DEFAULT_TAB_INTERVAL_TWIPS = 720;
const TWIPS_PER_INCH = 1440;
const PX_PER_INCH = 96;
const TWIPS_PER_PX = TWIPS_PER_INCH / PX_PER_INCH;
const TAB_EPSILON = 0.1;

const WIDTH_FUDGE_PX = 0.5;
const twipsToPx = (twips: number): number => twips / TWIPS_PER_PX;
const pxToTwips = (px: number): number => Math.round(px * TWIPS_PER_PX);

const sanitizeIndent = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
const sanitizeRawIndent = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

const sanitizeDecimalSeparator = (value: unknown): string => (value === ',' ? ',' : '.');

const getRunWidth = (run: Run): number => {
  const width = (run as { width?: number }).width;
  return typeof width === 'number' ? width : 0;
};

const isLineBreakRun = (run: Run): boolean =>
  run.kind === 'lineBreak' || (run.kind === 'break' && (run as { breakType?: string }).breakType === 'line');

const isImageRun = (run: Run): run is ImageRun => run.kind === 'image';

const INLINE_IMAGE_BASELINE_TOLERANCE_PX = 0.5;

type RemeasureImageCandidate = {
  baselineDrawing?: boolean;
  runIndex: number;
  imageWidth: number;
  imageHeight: number;
  hasExplicitVerticalAlign: boolean;
  hasVerticalMargins: boolean;
};

const makeRemeasureImageCandidate = (
  runIndex: number,
  run: ImageRun,
  imageWidth: number,
  imageHeight: number,
): RemeasureImageCandidate => ({
  baselineDrawing: run.inlineDrawingId != null && run.verticalAlign === 'baseline',
  runIndex,
  imageWidth,
  imageHeight,
  hasExplicitVerticalAlign: run.verticalAlign != null,
  hasVerticalMargins: (run.distTop ?? 0) !== 0 || (run.distBottom ?? 0) !== 0,
});

const resolveRemeasureImageAlignments = (
  candidates: RemeasureImageCandidate[],
  hasVisibleText: boolean,
  textLineHeight: number,
): LineInlineImageAlignment[] | undefined => {
  if (candidates.length === 0) return undefined;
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
};

type TabStopPx = {
  pos: number;
  val: TabStop['val'];
  leader?: TabStop['leader'];
  source?: TabStop['source'];
};

type PendingTabAlignStart = {
  layoutX: number;
  paintX: number;
  precedingTabEndX?: number;
};

type MarkerRun = {
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
};

const markerFontString = (run?: MarkerRun): string => {
  const size = run?.fontSize ?? 16;
  const family = run?.fontFamily ?? 'Arial';
  const italic = run?.italic ? 'italic ' : '';
  const bold = run?.bold ? 'bold ' : '';
  return `${italic}${bold}${size}px ${family}`.trim();
};

const buildTabStopsPx = (indent?: ParagraphIndent, tabs?: TabStop[], tabIntervalTwips?: number): TabStopPx[] => {
  const paragraphIndentTwips = {
    left: pxToTwips(sanitizeIndent(indent?.left)),
    right: pxToTwips(sanitizeIndent(indent?.right)),
    firstLine: pxToTwips(sanitizeIndent(indent?.firstLine)),
    hanging: pxToTwips(sanitizeIndent(indent?.hanging)),
  };
  const rawParagraphIndentTwips = {
    left: pxToTwips(sanitizeRawIndent(indent?.left)),
    right: pxToTwips(sanitizeRawIndent(indent?.right)),
    firstLine: pxToTwips(sanitizeRawIndent(indent?.firstLine)),
    hanging: pxToTwips(sanitizeIndent(indent?.hanging)),
  };

  const stops = Engines.computeTabStops({
    explicitStops: tabs ?? [],
    defaultTabInterval: tabIntervalTwips ?? DEFAULT_TAB_INTERVAL_TWIPS,
    paragraphIndent: paragraphIndentTwips,
    rawParagraphIndent: rawParagraphIndentTwips,
  });

  return stops.map((stop: TabStop) => ({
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
  while (startIndex < tabStops.length && tabStops[startIndex].pos <= currentX + TAB_EPSILON) {
    startIndex += 1;
  }
  if (startIndex < tabStops.length) {
    return {
      target: tabStops[startIndex].pos,
      nextIndex: startIndex + 1,
      stop: tabStops[startIndex],
    };
  }
  return { target: currentX + _DEFAULT_TAB_INTERVAL_PX, nextIndex: startIndex };
};

function measureRunSliceWidth(run: Run, fromChar: number, toChar: number): number {
  if (isVanishedRun(run)) return 0;
  const context = getCtx();
  const fullText = runText(run);
  const transform = isTextRun(run) ? run.textTransform : undefined;
  const text = applyTextTransform(fullText.slice(fromChar, toChar), transform, fullText, fromChar);
  const textRun = isTextRun(run) ? run : null;
  const letterSpacing = textRun?.letterSpacing ?? 0;
  const horizontalScale = runHorizontalScale(run);
  if (!context) {
    const size = textRun?.fontSize ?? 16;
    return Math.max(1, text.length * (size * 0.6) + Math.max(0, text.length - 1) * letterSpacing) * horizontalScale;
  }
  const font = fontString(run);
  const letterSpacingTotal = Math.max(0, text.length - 1) * letterSpacing;
  if (text.length === 1) {
    return (measureGlyphAdvance(context, font, text) + letterSpacingTotal) * horizontalScale;
  }
  return (measureSliceBaseWidth(context, font, text) + letterSpacingTotal) * horizontalScale;
}

function measureFieldAnnotationWidth(
  run: FieldAnnotationRun,
  fontContext: FontMeasureContext,
  alignmentGroup = false,
): number {
  const size = typeof run.fontSize === 'number' ? run.fontSize : Number.parseFloat(run.fontSize ?? '') || 16;
  const face: FaceKey = { weight: run.bold ? '700' : '400', style: run.italic ? 'italic' : 'normal' };
  const family = fontContext.resolvePhysical(run.fontFamily || (alignmentGroup ? 'Arial' : 'Arial, sans-serif'), face);
  const font = `${run.italic ? 'italic' : 'normal'} ${run.bold ? 'bold' : 'normal'} ${size}px ${family}`;
  const label = applyTextTransform(
    run.displayLabel || '',
    (run as { textTransform?: TextRun['textTransform'] }).textTransform,
  );
  const context = getCtx();
  const textWidth = label ? (context ? measureSliceBaseWidth(context, font, label) : label.length * size * 0.6) : 0;
  return textWidth + (alignmentGroup || run.highlighted !== false ? 8 : 0);
}

const runHorizontalScale = (run: Run | undefined): number => {
  if (!run || !('horizontalScale' in run)) return 1;
  const value = run.horizontalScale;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 1;
};

const runLetterSpacing = (run: Run | undefined): number =>
  run && isTextRun(run) ? (run.letterSpacing ?? 0) * runHorizontalScale(run) : 0;

type TabAlignmentGroupMeasure = {
  totalWidth: number;
  beforeDecimalWidth?: number;
};

type TabAlignmentGroupScan = {
  totalWidth: number;
  beforeDecimalWidth?: number;
  endRun: number;
  endChar: number;
  resumeRun: number;
  resumeChar: number;
};

const scanTabAlignmentGroup = (
  runs: Run[],
  startRunIndex: number,
  startChar: number,
  decimalSeparator: string,
  atomicWidth: (run: Run) => number = getRunWidth,
): TabAlignmentGroupScan => {
  let totalWidth = 0;
  let beforeDecimalWidth: number | undefined;
  let foundDecimal = false;
  let endRun = startRunIndex;
  let endChar = startChar;

  for (let r = startRunIndex; r < runs.length; r += 1) {
    const run = runs[r];
    if (!run) continue;
    if (isVanishedRun(run)) continue;
    if (run.kind === 'tab') {
      return { totalWidth, beforeDecimalWidth, endRun, endChar, resumeRun: r, resumeChar: 0 };
    }
    if (isLineBreakRun(run)) {
      return { totalWidth, beforeDecimalWidth, endRun, endChar, resumeRun: r, resumeChar: 0 };
    }

    const text = runText(run);
    if (!text) {
      const runWidth = atomicWidth(run);
      if (runWidth > 0) {
        totalWidth += runWidth;
        endRun = r;
        endChar = 1;
      }
      continue;
    }

    const sliceStart = r === startRunIndex ? startChar : 0;
    if (sliceStart >= text.length) continue;
    const tabIndex = text.indexOf('\t', sliceStart);
    const effectiveEnd = tabIndex >= 0 ? tabIndex : text.length;

    if (effectiveEnd > sliceStart) {
      const sliceWidth = measureRunSliceWidth(run, sliceStart, effectiveEnd);
      if (!foundDecimal) {
        const decimalIndex = text.slice(sliceStart, effectiveEnd).indexOf(decimalSeparator);
        if (decimalIndex >= 0) {
          foundDecimal = true;
          const beforeWidth = decimalIndex > 0 ? measureRunSliceWidth(run, sliceStart, sliceStart + decimalIndex) : 0;
          beforeDecimalWidth = totalWidth + beforeWidth;
        }
      }
      totalWidth += sliceWidth;
      endRun = r;
      endChar = effectiveEnd;
    }

    if (tabIndex >= 0) {
      return { totalWidth, beforeDecimalWidth, endRun, endChar, resumeRun: r, resumeChar: tabIndex };
    }
  }

  return { totalWidth, beforeDecimalWidth, endRun, endChar, resumeRun: runs.length, resumeChar: 0 };
};

const measureTabAlignmentGroupInLine = (
  runs: Run[],
  line: Line,
  startRunIndex: number,
  startChar: number,
  decimalSeparator: string,
): TabAlignmentGroupMeasure => {
  let totalWidth = 0;
  let beforeDecimalWidth: number | undefined;
  let foundDecimal = false;

  for (let r = startRunIndex; r <= line.toRun; r += 1) {
    const run = runs[r];
    if (!run) continue;
    if (isVanishedRun(run)) continue;
    if (run.kind === 'tab') break;
    if (isLineBreakRun(run)) break;

    const text = runText(run);
    if (!text) {
      totalWidth += getRunWidth(run);
      continue;
    }

    const sliceStart = r === startRunIndex ? startChar : 0;
    const sliceEnd = r === line.toRun ? line.toChar : text.length;
    if (sliceStart >= sliceEnd) continue;
    const slice = text.slice(sliceStart, sliceEnd);
    const tabIndex = slice.indexOf('\t');
    const effectiveSlice = tabIndex >= 0 ? slice.slice(0, tabIndex) : slice;
    const effectiveSliceEnd = tabIndex >= 0 ? sliceStart + tabIndex : sliceEnd;

    if (effectiveSlice.length > 0) {
      const sliceWidth = measureRunSliceWidth(run, sliceStart, effectiveSliceEnd);
      totalWidth += sliceWidth;
      if (!foundDecimal) {
        const decimalIndex = effectiveSlice.indexOf(decimalSeparator);
        if (decimalIndex >= 0) {
          foundDecimal = true;
          const beforeWidth = decimalIndex > 0 ? measureRunSliceWidth(run, sliceStart, sliceStart + decimalIndex) : 0;
          beforeDecimalWidth = totalWidth - sliceWidth + beforeWidth;
        }
      }
    }

    if (tabIndex >= 0) {
      break;
    }
  }

  return { totalWidth, beforeDecimalWidth };
};

function normalizeFloatWrapSpaces(line: Line, runs: Run[]): void {
  const segments = line.segments;
  if (!segments?.length) return;
  const hasNonWhitespaceAdvance = segments.some((segment) => {
    const run = runs[segment.runIndex];
    const text = runText(run).slice(segment.fromChar, segment.toChar);
    for (const match of text.matchAll(/\S+/g)) {
      const fromChar = segment.fromChar + match.index;
      if (measureRunSliceWidth(run, fromChar, fromChar + match[0].length) > 0) return true;
    }
    return false;
  });
  if (!hasNonWhitespaceAdvance) return;
  let terminalIndex = segments.length - 1;
  let paintEnd = segments[terminalIndex].toChar;
  while (terminalIndex >= 0) {
    const segment = segments[terminalIndex];
    const text = runText(runs[segment.runIndex]);
    paintEnd = segment.toChar;
    while (paintEnd > segment.fromChar && text[paintEnd - 1] === ' ') paintEnd -= 1;
    if (paintEnd > segment.fromChar) break;
    terminalIndex -= 1;
  }
  if (terminalIndex < 0) return;
  const terminal = segments[terminalIndex];
  if (terminalIndex === segments.length - 1 && paintEnd === terminal.toChar) return;
  line.segments = segments.slice(0, terminalIndex + 1);
  if (paintEnd !== terminal.toChar) {
    line.segments[terminalIndex] = {
      ...terminal,
      toChar: paintEnd,
      width: measureRunSliceWidth(runs[terminal.runIndex], terminal.fromChar, paintEnd),
    };
  }
  line.width = line.segments.reduce((width, segment) => width + segment.width, 0);
  if (line.naturalWidth != null) line.naturalWidth = line.width;
  line.spaceCount = line.segments.reduce((count, segment) => {
    const run = runs[segment.runIndex];
    if (isVanishedRun(run)) return count;
    return count + countSpaces(runText(run).slice(segment.fromChar, segment.toChar));
  }, 0);
}

const applyTabLayoutToLines = (
  lines: Line[],
  runs: Run[],
  tabStops: TabStopPx[],
  decimalSeparator: string,
  indentLeft: number,
  firstLineTabOffset: number,
  marginWidth: number,
  isWordLayoutList: boolean,
  useRightAlignedCustomTabs: boolean,
): void => {
  const totalTabRuns = runs.reduce((count, run) => (run.kind === 'tab' && !isVanishedRun(run) ? count + 1 : count), 0);
  const alignmentTabStopsPx = tabStops
    .map((stop, index) => ({ stop, index }))
    .filter(({ stop }) => stop.val === 'end' || stop.val === 'center' || stop.val === 'decimal');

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
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (r.kind === 'lineBreak' || (r.kind === 'break' && (r as { breakType?: string }).breakType === 'line')) {
        closeSegment();
      } else if (r.kind === 'tab' && !isVanishedRun(r)) {
        segmentTabRunIndices.push(i);
      }
    }
    closeSegment();
  }

  // SD-2447: Word binds the last N tabs on a line to the last N end, center or decimal stops.
  const getAlignmentStopForOrdinal = (ordinal: number, runIdx?: number): { stop: TabStopPx; index: number } | null => {
    if (alignmentTabStopsPx.length === 0 || totalTabRuns === 0 || !Number.isFinite(ordinal)) return null;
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
  let sequentialTabIndex = 0;
  const consumeTabOrdinal = (explicitIndex?: number): number => {
    if (typeof explicitIndex === 'number' && Number.isFinite(explicitIndex)) {
      sequentialTabIndex = Math.max(sequentialTabIndex, explicitIndex + 1);
      return explicitIndex;
    }
    const ordinal = sequentialTabIndex;
    sequentialTabIndex += 1;
    return ordinal;
  };

  lines.forEach((line, lineIndex) => {
    let cursorX = 0;
    let lineWidth = 0;
    let tabStopCursor = 0;
    let hasTabLayout = false;
    let pendingTabAlignStartX: PendingTabAlignStart | null = null;
    const segments: NonNullable<Line['segments']> = [];
    const leaders: NonNullable<Line['leaders']> = [];
    const effectiveIndent = lineIndex === 0 ? indentLeft + firstLineTabOffset : indentLeft;
    const maxAbsWidth =
      typeof line.maxWidth === 'number' && Number.isFinite(line.maxWidth)
        ? line.maxWidth + effectiveIndent
        : Number.POSITIVE_INFINITY;

    const applyTab = (
      startRunIndex: number,
      startChar: number,
      run?: Run,
      tabOrdinal?: number,
      tabRunIdx?: number,
    ): void => {
      hasTabLayout = true;
      const originX = cursorX;
      const absCurrentX = cursorX + effectiveIndent;
      let stop: TabStopPx | undefined;
      let target: number;
      const positioned = run?.kind === 'tab' ? (run as TabRun).positionedTab : undefined;
      if (positioned) {
        const boundary = positioned.relativeTo === 'margin' ? marginWidth : maxAbsWidth;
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
        const nextCustomIndex = useRightAlignedCustomTabs
          ? tabStops.findIndex(
              (candidate, index) =>
                index >= tabStopCursor &&
                candidate.source === 'explicit' &&
                candidate.val !== 'bar' &&
                candidate.val !== 'clear' &&
                candidate.pos > absCurrentX + TAB_EPSILON,
            )
          : -1;
        const forcedAlignment =
          nextCustomIndex >= 0
            ? { stop: tabStops[nextCustomIndex], index: nextCustomIndex }
            : !useRightAlignedCustomTabs &&
                greedyOnDefault &&
                typeof tabOrdinal === 'number' &&
                Number.isFinite(tabOrdinal)
              ? getAlignmentStopForOrdinal(tabOrdinal, tabRunIdx)
              : null;
        if (forcedAlignment && forcedAlignment.stop.pos > absCurrentX + TAB_EPSILON) {
          stop = forcedAlignment.stop;
          target = forcedAlignment.stop.pos;
          tabStopCursor = forcedAlignment.index + 1;
        } else {
          stop = greedy.stop;
          target = greedy.target;
          tabStopCursor = greedy.nextIndex;
        }
      }
      const clampedTarget = positioned || !Number.isFinite(maxAbsWidth) ? target : Math.min(target, maxAbsWidth);
      const relativeTarget = clampedTarget - effectiveIndent;
      const stopVal = stop?.val ?? 'start';
      const shouldCompensateNegativeLeft =
        stopVal === 'start' && indentLeft < 0 && effectiveIndent === indentLeft && stop?.source !== 'explicit';
      const paintTarget = shouldCompensateNegativeLeft ? relativeTarget - Math.min(effectiveIndent, 0) : relativeTarget;
      const precedingTabEndX = shouldCompensateNegativeLeft ? relativeTarget : undefined;
      lineWidth = Math.max(lineWidth, relativeTarget);
      if (stop?.source === 'explicit') {
        line.hasExplicitTabStops = true;
        line.justifyAfterHangingTab =
          lineIndex === 0 &&
          totalTabRuns === 1 &&
          !isWordLayoutList &&
          !positioned &&
          firstLineTabOffset < 0 &&
          stop.val === 'start' &&
          (!stop.leader || stop.leader === 'none') &&
          Math.abs(clampedTarget - indentLeft) < TAB_EPSILON &&
          runs
            .slice(0, tabRunIdx ?? startRunIndex)
            .every((prefix) => !('text' in prefix) || !/[ \u00a0]/.test(prefix.text));
      }
      let currentLeader: LeaderDecoration | null = null;

      if (stop?.leader && stop.leader !== 'none') {
        const from = Math.min(originX + effectiveIndent, clampedTarget);
        const to = Math.max(originX + effectiveIndent, clampedTarget);
        currentLeader = { from, to, style: stop.leader };
        leaders.push(currentLeader);
      }

      if (stopVal === 'end' || stopVal === 'center' || stopVal === 'decimal') {
        const groupMeasure = measureTabAlignmentGroupInLine(runs, line, startRunIndex, startChar, decimalSeparator);
        if (groupMeasure.totalWidth > 0) {
          let groupStartX: number;
          if (stopVal === 'end') {
            groupStartX = Math.max(0, relativeTarget - groupMeasure.totalWidth);
          } else if (stopVal === 'center') {
            groupStartX = Math.max(0, relativeTarget - groupMeasure.totalWidth / 2);
          } else {
            const beforeDecimal = groupMeasure.beforeDecimalWidth ?? groupMeasure.totalWidth;
            groupStartX = Math.max(0, relativeTarget - beforeDecimal);
          }

          if (currentLeader) {
            currentLeader.to = groupStartX + effectiveIndent;
          }

          pendingTabAlignStartX = {
            layoutX: groupStartX,
            paintX: groupStartX,
          };
        } else {
          cursorX = Math.max(cursorX, relativeTarget);
        }
      } else {
        cursorX = Math.max(cursorX, relativeTarget);
        pendingTabAlignStartX = {
          layoutX: relativeTarget,
          paintX: paintTarget,
          ...(precedingTabEndX !== undefined ? { precedingTabEndX } : {}),
        };
      }

      if (run?.kind === 'tab' && tabRunIdx != null) {
        (line.tabWidths ??= {})[tabRunIdx] = Math.max(0, relativeTarget - originX);
      }
    };

    const consumePendingTabAlignStart = (): PendingTabAlignStart | null => {
      const pending = pendingTabAlignStartX;
      pendingTabAlignStartX = null;
      return pending;
    };

    for (let runIndex = line.fromRun; runIndex <= line.toRun; runIndex += 1) {
      const run = runs[runIndex];
      if (!run) continue;
      if (run.kind === 'tab') {
        if (isVanishedRun(run)) {
          (line.tabWidths ??= {})[runIndex] = 0;
          continue;
        }
        const tabRun = run as TabRun;
        const ordinal = consumeTabOrdinal(tabRun.tabIndex);
        applyTab(runIndex + 1, 0, run, ordinal, runIndex);
        continue;
      }

      const text = runText(run);
      if (!text) {
        if (isImageRun(run)) {
          const segmentWidth = run.width + (run.distLeft ?? 0) + (run.distRight ?? 0);
          const segment: LineSegment = { runIndex, fromChar: 0, toChar: 1, width: segmentWidth };
          const pendingTabAlign = consumePendingTabAlignStart();
          if (pendingTabAlign != null) {
            segment.x = pendingTabAlign.paintX;
            if (pendingTabAlign.precedingTabEndX !== undefined) {
              segment.precedingTabEndX = pendingTabAlign.precedingTabEndX;
            }
            cursorX = pendingTabAlign.layoutX + segmentWidth;
          } else {
            cursorX += segmentWidth;
          }
          segments.push(segment);
        } else {
          const segmentWidth = getRunWidth(run);
          if (run.kind === 'math') {
            segments.push({ runIndex, fromChar: 0, toChar: 1, width: segmentWidth });
          }
          cursorX += segmentWidth;
        }
        lineWidth = Math.max(lineWidth, cursorX);
        continue;
      }

      const sliceStart = runIndex === line.fromRun ? line.fromChar : 0;
      const sliceEnd = runIndex === line.toRun ? line.toChar : text.length;
      if (sliceStart >= sliceEnd) continue;
      if (isVanishedRun(run)) {
        segments.push({ runIndex, fromChar: sliceStart, toChar: sliceEnd, width: 0 });
        continue;
      }

      let segmentStart = sliceStart;
      for (let i = sliceStart; i < sliceEnd; i += 1) {
        if (text[i] !== '\t') continue;
        if (i > segmentStart) {
          const segmentWidth = measureRunSliceWidth(run, segmentStart, i);
          const segment: LineSegment = {
            runIndex,
            fromChar: segmentStart,
            toChar: i,
            width: segmentWidth,
          };
          const pendingTabAlign = consumePendingTabAlignStart();
          if (pendingTabAlign != null) {
            segment.x = pendingTabAlign.paintX;
            if (pendingTabAlign.precedingTabEndX !== undefined) {
              segment.precedingTabEndX = pendingTabAlign.precedingTabEndX;
            }
            cursorX = pendingTabAlign.layoutX + segmentWidth;
          } else {
            cursorX += segmentWidth;
          }
          lineWidth = Math.max(lineWidth, cursorX);
          segments.push(segment);
        }
        const ordinal = consumeTabOrdinal();
        applyTab(runIndex, i + 1, undefined, ordinal);
        segmentStart = i + 1;
      }

      if (segmentStart < sliceEnd) {
        const segmentWidth = measureRunSliceWidth(run, segmentStart, sliceEnd);
        const segment: LineSegment = {
          runIndex,
          fromChar: segmentStart,
          toChar: sliceEnd,
          width: segmentWidth,
        };
        const pendingTabAlign = consumePendingTabAlignStart();
        if (pendingTabAlign != null) {
          segment.x = pendingTabAlign.paintX;
          if (pendingTabAlign.precedingTabEndX !== undefined) {
            segment.precedingTabEndX = pendingTabAlign.precedingTabEndX;
          }
          cursorX = pendingTabAlign.layoutX + segmentWidth;
        } else {
          cursorX += segmentWidth;
        }
        lineWidth = Math.max(lineWidth, cursorX);
        segments.push(segment);
      }
    }

    if (segments.length > 0) {
      line.segments = segments;
    }
    if (leaders.length > 0) {
      line.leaders = leaders;
    }
    if (lineWidth > 0) {
      line.width = Math.max(line.width, lineWidth);
    }
    if (useRightAlignedCustomTabs && hasTabLayout) {
      const shift = Math.max(0, (line.maxWidth ?? lineWidth) - lineWidth);
      if (shift > TAB_EPSILON) {
        let cursorX = 0;
        for (const segment of line.segments ?? []) {
          const startX = segment.x ?? cursorX;
          segment.x = startX + shift;
          if (segment.precedingTabEndX !== undefined) segment.precedingTabEndX += shift;
          cursorX = startX + segment.width;
        }
        line.leaders?.forEach((leader) => {
          leader.from += shift;
          leader.to += shift;
        });
        line.width = lineWidth + shift;
        if (line.naturalWidth != null) line.naturalWidth += shift;
      }
    }
  });
};

const DEFAULT_AUTO_LINE_HEIGHT_MULTIPLIER = 1.15;

function resolveLineHeight(
  spacing: ParagraphSpacing | undefined,
  fontSize: number,
  fontFamily?: string,
  face?: FaceKey,
  text?: string,
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
): number {
  const calibratedMultiplier = fontFamily ? getCalibratedNaturalSingleLine(fontFamily, 1) : undefined;
  const embeddedMultiplier =
    calibratedMultiplier == null && fontFamily && face
      ? fontContext.resolveNaturalLineMultiplier?.(fontFamily, face, text ?? '')
      : undefined;
  const defaultLineHeight = Math.max(
    fontSize * DEFAULT_AUTO_LINE_HEIGHT_MULTIPLIER,
    fontSize * (calibratedMultiplier ?? embeddedMultiplier ?? 0),
  );
  if (!spacing || spacing.line == null) {
    return defaultLineHeight;
  }

  let computedHeight = spacing.line;
  if (spacing.lineUnit === 'multiplier') {
    computedHeight *= defaultLineHeight;
  }

  const lineRule = spacing.lineRule ?? 'auto';
  if (lineRule === 'exact') {
    return computedHeight;
  }
  if (lineRule === 'atLeast') {
    return Math.max(computedHeight, defaultLineHeight);
  }
  if (spacing.lineUnit === 'multiplier') {
    return computedHeight;
  }
  return Math.max(computedHeight, defaultLineHeight);
}

function lineHeightForRuns(
  runs: Run[],
  fromRun: number,
  toRun: number,
  fallbackFontSize: number = 16,
  spacing?: ParagraphSpacing,
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
): number {
  let maxLineHeight = 0;
  for (let i = fromRun; i <= toRun; i += 1) {
    const run = runs[i];
    const size = visibleLineHeightFontSize(run) ?? 0;
    if (size <= 0) continue;
    const metricRun = run && (isTextRun(run) || run.kind === 'tab') ? run : undefined;
    const family = typeof metricRun?.fontFamily === 'string' ? metricRun.fontFamily : undefined;
    const face: FaceKey | undefined = metricRun
      ? { weight: metricRun.bold ? '700' : '400', style: metricRun.italic ? 'italic' : 'normal' }
      : undefined;
    maxLineHeight = Math.max(
      maxLineHeight,
      resolveLineHeight(spacing, size, family, face, metricRun?.text, fontContext),
    );
  }
  return maxLineHeight > 0 ? maxLineHeight : resolveLineHeight(spacing, fallbackFontSize);
}

type RegionCursor = { runIndex: number; charIndex: number };

type RegionRunMap = {
  sourceRunIndex: number;
  sourceCharOffset: number;
};

const normalizeRegionCursor = (runs: Run[], cursor: RegionCursor): RegionCursor => {
  let { runIndex, charIndex } = cursor;
  while (runIndex < runs.length) {
    const text = runText(runs[runIndex]);
    if (charIndex < text.length) break;
    runIndex += 1;
    charIndex = 0;
  }
  return { runIndex, charIndex };
};

function remeasurePlainTextAcrossRegions(
  block: ParagraphBlock,
  maxWidth: number,
  firstLineIndent: number,
  lineRegions: readonly (readonly ParagraphLineRegion[])[],
  fontContext: FontMeasureContext,
): ParagraphMeasure | null {
  const attrs = block.attrs;
  const internalAttrs = attrs as ParagraphBlockAttrs | undefined;
  const indent = internalAttrs?.indent;
  const hasUnsupportedIndent = [indent?.left, indent?.right, indent?.hanging].some(
    (value) => typeof value === 'number' && Math.abs(value) > 0.01,
  );
  const hasMultipleRegions = lineRegions.some((regions) => regions.length > 1);
  const unsupported =
    !hasMultipleRegions ||
    Math.abs(firstLineIndent) > 0.01 ||
    hasUnsupportedIndent ||
    Boolean(internalAttrs?.wordLayout) ||
    Boolean(internalAttrs?.numberingProperties) ||
    Boolean(internalAttrs?.tabs?.length) ||
    Boolean(block.inlineBoxes?.length) ||
    (attrs?.alignment != null && attrs.alignment !== 'left') ||
    getParagraphInlineDirection(attrs) === 'rtl' ||
    block.runs.some(
      (run) =>
        !isTextRun(run) ||
        isEmptySdtPlaceholderRun(run) ||
        run.bidi != null ||
        run.textTransform === 'capitalize' ||
        (typeof run.text === 'string' && run.text.includes('\t')),
    );
  if (unsupported) return null;

  const makeRemainingBlock = (cursor: RegionCursor): { block: ParagraphBlock; maps: RegionRunMap[] } | null => {
    const slicedRuns: TextRun[] = [];
    const maps: RegionRunMap[] = [];
    for (let sourceRunIndex = cursor.runIndex; sourceRunIndex < block.runs.length; sourceRunIndex += 1) {
      const sourceRun = block.runs[sourceRunIndex];
      if (!isTextRun(sourceRun)) return null;
      const sourceCharOffset = sourceRunIndex === cursor.runIndex ? cursor.charIndex : 0;
      if (sourceCharOffset >= sourceRun.text.length) continue;
      slicedRuns.push({
        ...sourceRun,
        text: sourceRun.text.slice(sourceCharOffset),
        pmStart: sourceRun.pmStart == null ? undefined : sourceRun.pmStart + sourceCharOffset,
      });
      maps.push({ sourceRunIndex, sourceCharOffset });
    }
    if (slicedRuns.length === 0) return null;
    return {
      block: {
        ...block,
        id: `${block.id}:float-regions`,
        runs: slicedRuns,
        attrs: block.attrs ? { ...block.attrs, indent: undefined } : undefined,
        inlineBoxes: undefined,
      },
      maps,
    };
  };

  const lines: Line[] = [];
  let cursor = normalizeRegionCursor(block.runs, { runIndex: 0, charIndex: 0 });
  const runOffsets: number[] = [];
  let plainText = '';
  for (const run of block.runs) {
    runOffsets.push(plainText.length);
    plainText += runText(run);
  }
  const cursorOffset = (value: RegionCursor): number =>
    (runOffsets[value.runIndex] ?? plainText.length) + value.charIndex;
  const totalAddressableChars = block.runs.reduce((sum, run) => sum + runText(run).length, 0);
  const maxPhysicalLines = Math.max(1, totalAddressableChars + 1);

  for (let physicalLineIndex = 0; cursor.runIndex < block.runs.length; physicalLineIndex += 1) {
    if (physicalLineIndex >= maxPhysicalLines) return null;
    const authoredRegions = lineRegions[physicalLineIndex];
    const regions = (authoredRegions?.length ? authoredRegions : [{ offsetX: 0, width: maxWidth }]).filter(
      (region) => Number.isFinite(region.offsetX) && Number.isFinite(region.width) && region.width > 0,
    );
    if (regions.length === 0) return null;

    const lineStart = { ...cursor };
    const segments: LineSegment[] = [];
    let lineWidth = 0;
    let lineHeight = 0;
    let lineAscent = 0;
    let lineDescent = 0;
    let consumedRegion = false;

    const firstLineOffset =
      physicalLineIndex === 0 ? Math.max(0, (indent?.firstLine ?? 0) - (indent?.hanging ?? 0)) : 0;

    for (const [regionIndex, region] of regions.entries()) {
      const remaining = makeRemainingBlock(cursor);
      if (!remaining) break;
      const regionOriginAdjustment = regionIndex === 0 ? 0 : firstLineOffset;
      const regionMeasureWidth = Math.max(1, region.width - (regionIndex === 0 ? firstLineOffset : 0));
      const regionMeasure = remeasureParagraph(remaining.block, regionMeasureWidth, 0, undefined, fontContext);
      const regionLine = regionMeasure.lines[0];
      if (!regionLine) break;

      const fromMap = remaining.maps[regionLine.fromRun];
      const toMap = remaining.maps[regionLine.toRun];
      if (!fromMap || !toMap) return null;
      const regionFirstSegmentIndex = segments.length;

      for (let slicedRunIndex = regionLine.fromRun; slicedRunIndex <= regionLine.toRun; slicedRunIndex += 1) {
        const map = remaining.maps[slicedRunIndex];
        const slicedRun = remaining.block.runs[slicedRunIndex];
        if (!map || !slicedRun) return null;
        const localFrom = slicedRunIndex === regionLine.fromRun ? regionLine.fromChar : 0;
        const localTo = slicedRunIndex === regionLine.toRun ? regionLine.toChar : runText(slicedRun).length;
        if (localTo <= localFrom) continue;
        segments.push({
          runIndex: map.sourceRunIndex,
          fromChar: map.sourceCharOffset + localFrom,
          toChar: map.sourceCharOffset + localTo,
          width: measureRunSliceWidth(slicedRun, localFrom, localTo),
          ...(segments.length === regionFirstSegmentIndex ? { x: region.offsetX - regionOriginAdjustment } : {}),
        });
      }

      const nextCursor = normalizeRegionCursor(block.runs, {
        runIndex: toMap.sourceRunIndex,
        charIndex: toMap.sourceCharOffset + regionLine.toChar,
      });
      if (nextCursor.runIndex === cursor.runIndex && nextCursor.charIndex === cursor.charIndex) return null;

      const startOffset = cursorOffset(cursor);
      const endOffset = cursorOffset(nextCursor);
      const firstTokenStart = plainText.slice(startOffset).search(/\S/);
      const firstTokenEnd =
        firstTokenStart < 0
          ? startOffset
          : (() => {
              const tokenTail = plainText.slice(startOffset + firstTokenStart);
              const whitespaceOffset = tokenTail.search(/\s/);
              return whitespaceOffset < 0 ? plainText.length : startOffset + firstTokenStart + whitespaceOffset;
            })();
      const forceBreaksLeadingToken =
        firstTokenStart >= 0 && endOffset > startOffset + firstTokenStart && endOffset < firstTokenEnd;
      const hasLargerRemainingRegion = regions
        .slice(regionIndex + 1)
        .some((candidate) => candidate.width > region.width + 0.5);
      if (forceBreaksLeadingToken && hasLargerRemainingRegion) {
        segments.splice(regionFirstSegmentIndex);
        continue;
      }

      cursor = nextCursor;
      consumedRegion = true;
      lineWidth = Math.max(lineWidth, region.offsetX - regionOriginAdjustment + regionLine.width);
      lineHeight = Math.max(lineHeight, regionLine.lineHeight);
      lineAscent = Math.max(lineAscent, regionLine.ascent);
      lineDescent = Math.max(lineDescent, regionLine.descent);
      if (cursor.runIndex >= block.runs.length) break;
    }

    if (!consumedRegion || segments.length === 0) return null;
    const lineEnd = segments[segments.length - 1]!;
    lines.push({
      fromRun: lineStart.runIndex,
      fromChar: lineStart.charIndex,
      toRun: lineEnd.runIndex,
      toChar: lineEnd.toChar,
      width: lineWidth,
      ascent: lineAscent,
      descent: lineDescent,
      lineHeight,
      maxWidth: Math.max(...regions.map((region) => region.offsetX + region.width)) - firstLineOffset,
      segments,
    });
  }

  if (lines.length === 0) return null;

  return {
    kind: 'paragraph',
    lines,
    totalHeight: lines.reduce((sum, line) => sum + line.lineHeight, 0),
    measuredAtMaxWidth: maxWidth,
  };
}

/**
 * Re-measure a paragraph block to fit within a specified maximum width.
 *
 * This function performs fast, canvas-based text measurement and line breaking for
 * paragraphs that need to be reflowed due to column width changes (e.g., when a
 * document transitions from single-column to multi-column layout, or when floating
 * images reduce available width). It implements a greedy line-breaking algorithm
 * with support for tab stops, indentation, and word wrapping.
 *
 * Why remeasurement is needed:
 * - Paragraphs are initially measured at document load for the widest column width
 * - When placed in narrower columns, text must reflow to fit the reduced width
 * - Floating images can further reduce available width, requiring dynamic remeasurement
 * - Remeasurement is expensive, so it's only performed when necessary (width changes)
 *
 * Measurement approach:
 * - Uses HTML5 Canvas API for accurate text width measurement (same as initial measurement)
 * - Performs greedy word-based line breaking (breaks at whitespace when text exceeds maxWidth)
 * - Respects paragraph indents (left, right, firstLine, hanging)
 * - Processes tab stops using OOXML tab stop resolution algorithm
 * - Falls back to estimated widths if canvas context is unavailable (server-side rendering)
 *
 * Limitations:
 * - Does NOT perform full typography measurement (ascent, descent, font metrics)
 * - Line height is estimated from paragraph spacing and max font size.
 * - Does NOT handle complex features like drop caps, justified alignment compression, or bidirectional text
 * - Intended as a fast path for width-constrained remeasurement, not full initial measurement
 *
 * @param block - The paragraph block to measure, containing runs of text/tabs/images and formatting attributes.
 *   Must have a valid runs array with text runs that have fontSize and fontFamily properties.
 * @param maxWidth - Maximum available width in pixels for the paragraph content.
 *   This should be the column width minus left and right indents, adjusted for any floating images.
 *   Must be a positive number for meaningful line breaking.
 * @param firstLineIndent - Additional indent to apply to the first line in pixels (default: 0).
 *   Used for in-flow list markers in firstLineIndentMode where the marker consumes horizontal space
 *   on the first line. For standard hanging indent lists, this should be 0 as the marker is positioned
 *   absolutely outside the text flow.
 * @returns A ParagraphMeasure object containing:
 *   - kind: 'paragraph' (discriminator for measure type)
 *   - lines: Array of Line objects with fromRun/toRun/fromChar/toChar boundaries, width, and lineHeight
 *   - totalHeight: Sum of all line heights in pixels
 *   Note: Does NOT include full typography metrics (ascent, descent) - these are computed by the full measurer
 *
 * @throws Does not throw exceptions, but will produce degraded output if:
 *   - maxWidth is zero or negative (lines will be very narrow or degenerate)
 *   - block.runs is empty or invalid (will produce empty or minimal measure)
 *   - Canvas context is unavailable (will use fallback width estimation)
 *
 * @example
 * ```typescript
 * const block: ParagraphBlock = {
 *   kind: 'paragraph',
 *   id: 'p1',
 *   runs: [
 *     { text: 'Hello world', fontFamily: 'Arial', fontSize: 16 }
 *   ],
 *   attrs: {
 *     indent: { left: 20, right: 20, firstLine: 0, hanging: 0 }
 *   }
 * };
 *
 * // Remeasure for a narrower column width
 * const measure = remeasureParagraph(block, 200);
 * // Returns: { kind: 'paragraph', lines: [...], totalHeight: 38.4 }
 * // (text breaks into 2 lines of ~19.2px each)
 *
 * // Remeasure with first line indent for list marker
 * const measureWithIndent = remeasureParagraph(block, 200, 30);
 * // First line has only 170px available (200 - 30), subsequent lines have full 200px
 * ```
 */
export function remeasureParagraph(
  block: ParagraphBlock,
  maxWidth: number,
  firstLineIndent: number = 0,
  lineRegions?: readonly (readonly ParagraphLineRegion[])[],
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
): ParagraphMeasure {
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) {
    throw new Error(`remeasureParagraph: maxWidth must be a positive number, got ${maxWidth}`);
  }

  if (!Number.isFinite(firstLineIndent)) {
    throw new Error(`remeasureParagraph: firstLineIndent must be a finite number, got ${firstLineIndent}`);
  }

  if (!block) {
    throw new Error('remeasureParagraph: block must be defined');
  }

  if (!Array.isArray(block.runs)) {
    throw new Error(`remeasureParagraph: block.runs must be an array, got ${typeof block.runs}`);
  }

  if (lineRegions?.some((regions) => regions.length > 1)) {
    const composedMeasure = remeasurePlainTextAcrossRegions(block, maxWidth, firstLineIndent, lineRegions, fontContext);
    if (composedMeasure) return composedMeasure;
  }

  const resolvedLineRegions = lineRegions?.map((regions) => {
    const valid = regions.filter(
      (region) => Number.isFinite(region.offsetX) && Number.isFinite(region.width) && region.width > 0,
    );
    if (valid.length <= 1) return valid;
    return [valid.reduce((largest, region) => (region.width > largest.width ? region : largest))];
  });

  if (block.inlineBoxes?.length) {
    console.warn(
      `layout.inline-box-remeasure-unsupported: dropped ${block.inlineBoxes.length} inline box(es) from paragraph ${block.id}`,
    );
    block = { ...block, inlineBoxes: undefined };
  }

  const runs = block.runs ?? [];
  const lines: Line[] = [];
  const attrs = block.attrs as ParagraphBlockAttrs | undefined;
  const indent = attrs?.indent;
  const wordLayout = attrs?.wordLayout;
  const isWordLayoutList = Boolean(wordLayout?.marker) && wordLayout?.textStartMode !== 'paragraph';
  const spacing = attrs?.spacing;
  const rawIndentLeft = typeof indent?.left === 'number' && Number.isFinite(indent.left) ? indent.left : 0;
  const rawIndentRight = typeof indent?.right === 'number' && Number.isFinite(indent.right) ? indent.right : 0;
  const indentLeft = rawIndentLeft;
  const indentRight = rawIndentRight;
  const indentFirstLine = Math.max(0, indent?.firstLine ?? 0);
  const indentHanging = Math.max(0, indent?.hanging ?? 0);
  const suppressFirstLine = attrs?.suppressFirstLineIndent === true;
  const baseFirstLineOffset = suppressFirstLine ? 0 : firstLineIndent || indentFirstLine - indentHanging;
  const clampedFirstLineOffset = Math.max(0, baseFirstLineOffset);
  const hasNegativeLeftIndent = rawIndentLeft < 0;
  const allowNegativeFirstLineOffset = !isWordLayoutList && !hasNegativeLeftIndent && baseFirstLineOffset < 0;
  const effectiveFirstLineOffset = isWordLayoutList
    ? 0
    : allowNegativeFirstLineOffset
      ? baseFirstLineOffset
      : clampedFirstLineOffset;
  const contentWidth = Math.max(1, maxWidth - indentLeft - indentRight);
  const textStartPx = wordLayout?.textStartPx;
  let measuredMarkerTextWidth: number | undefined;
  const resolvedTextStartPx = resolveListTextStartPx(
    wordLayout,
    indentLeft,
    indentFirstLine,
    indentHanging,
    (markerText, marker) => {
      const context = getCtx();
      if (!context) return 0;
      context.font = markerFontString(marker.run);
      const width = context.measureText(markerText).width;
      measuredMarkerTextWidth = width;
      return width;
    },
  );
  const effectiveTextStartPx = resolvedTextStartPx ?? textStartPx;
  const hasResolvedTextStartPx = typeof resolvedTextStartPx === 'number' && Number.isFinite(resolvedTextStartPx);
  const shouldUseListTextStartWidth =
    typeof effectiveTextStartPx === 'number' &&
    (hasResolvedTextStartPx ? effectiveTextStartPx !== indentLeft : effectiveTextStartPx > indentLeft);
  const treatAsHanging = !wordLayout?.marker && effectiveTextStartPx && indentLeft === 0 && indentHanging === 0;
  const firstLineWidth =
    shouldUseListTextStartWidth && !treatAsHanging
      ? Math.max(1, maxWidth - effectiveTextStartPx - indentRight)
      : Math.max(1, contentWidth - effectiveFirstLineOffset);
  const tabStops = buildTabStopsPx(indent as ParagraphIndent | undefined, attrs?.tabs, attrs?.tabIntervalTwips);
  const decimalSeparator = sanitizeDecimalSeparator(attrs?.decimalSeparator);
  const firstLineTabOffset = isWordLayoutList && baseFirstLineOffset < 0 ? 0 : baseFirstLineOffset;
  const firstRegions = resolvedLineRegions?.[0];
  const firstRegion = firstRegions?.length === 1 ? firstRegions[0] : undefined;
  const floatingMarkerOffsetX =
    firstRegion &&
    firstRegion.offsetX > 0 &&
    isWordLayoutList &&
    wordLayout?.marker &&
    getParagraphInlineDirection(block.attrs) !== 'rtl' &&
    (wordLayout.marker.justification ?? 'left') === 'left'
      ? Math.max(0, firstRegion.offsetX + indentHanging - indentFirstLine)
      : 0;
  const floatingMarkerGeometry =
    floatingMarkerOffsetX > 0
      ? resolveListMarkerGeometry(
          wordLayout,
          indentLeft,
          indentFirstLine,
          indentHanging,
          () => measuredMarkerTextWidth ?? 0,
          floatingMarkerOffsetX,
        )
      : undefined;
  const floatingTextInset =
    floatingMarkerGeometry && firstRegion
      ? Math.max(0, floatingMarkerGeometry.textStartPx - indentLeft - firstRegion.offsetX)
      : 0;

  const hasTabRun = runs.some((run) => run.kind === 'tab');
  const hasTextTab = runs.some(
    (run) => (run.kind == null || run.kind === 'text') && !isVanishedRun(run) && run.text.includes('\t'),
  );
  const useRightAlignedCustomTabs =
    (hasTabRun || hasTextTab) &&
    attrs?.alignment === 'right' &&
    getParagraphInlineDirection(block.attrs) !== 'rtl' &&
    !isWordLayoutList &&
    !runs.some((run) => run.kind === 'tab' && run.positionedTab) &&
    tabStops.some((stop) => stop.source === 'explicit' && stop.val !== 'bar' && stop.val !== 'clear');
  const alignmentGroupWidth = (run: Run): number => {
    if (run.kind === 'image') return run.width + (run.distLeft ?? 0) + (run.distRight ?? 0);
    if (run.kind === 'math') return run.width ?? 20;
    if (run.kind === 'fieldAnnotation') return measureFieldAnnotationWidth(run, fontContext, true);
    return 0;
  };

  let currentRun = 0;
  let currentChar = 0;
  let firstTextFontSize: number | undefined;
  for (const run of runs) {
    firstTextFontSize = visibleTextFontSize(run);
    if (firstTextFontSize !== undefined) break;
  }
  let firstRunFontSize = firstTextFontSize;
  if (firstRunFontSize === undefined) {
    for (const run of runs) {
      firstRunFontSize = visibleLineHeightFontSize(run);
      if (firstRunFontSize !== undefined) break;
    }
  }
  let lastMeasuredFontSize = firstRunFontSize ?? 16;

  while (currentRun < runs.length) {
    const isFirstLine = lines.length === 0;
    const ordinaryLineWidth = Math.max(1, isFirstLine ? firstLineWidth : contentWidth);
    const regionsForLine = resolvedLineRegions?.[lines.length]?.filter(
      (region) => Number.isFinite(region.offsetX) && Number.isFinite(region.width) && region.width > 0,
    );
    const regionWidth = regionsForLine?.reduce((sum, region) => sum + region.width, 0);
    const effectiveMaxWidth = Math.max(
      1,
      regionWidth != null && regionWidth > 0
        ? Math.min(ordinaryLineWidth, regionWidth - (isFirstLine ? floatingTextInset : 0))
        : ordinaryLineWidth,
    );
    const effectiveIndent = isFirstLine ? indentLeft + firstLineTabOffset : indentLeft;
    const startRun = currentRun;
    const startChar = currentChar;
    let width = 0;
    let widthAtLastBreak = -1;
    let lastBreakRun = -1;
    let lastBreakChar = -1;
    let widthAtLastCjkBreak = -1;
    let lastCjkBreakRun = -1;
    let lastCjkBreakChar = -1;
    let endRun = currentRun;
    let endChar = currentChar;
    let tabStopCursor = 0;
    let hasAuthoredTabStop = false;
    let didBreakInThisLine = false;
    let explicitLineBreakRun = -1;
    let resumeRun = -1;
    let resumeChar = 0;
    let lineMaxTextFontSize = 0;
    let lineMaxImageHeight = 0;
    let previousRunLetterSpacing = 0;
    const lineImageCandidates: RemeasureImageCandidate[] = [];
    const segments: LineSegment[] = [];
    const leadingTabSegments: LineSegment[] = [];
    const leaders: LeaderDecoration[] = [];
    let tabWidths: Record<number, number> = {};
    let hasTabLayout = false;
    let geometryWidthCorrection = 0;
    let activeGroup: { currentX: number; target: number; val: TabStopPx['val']; endRun: number } | undefined;
    let pendingStart: PendingTabAlignStart | undefined;
    let nextLineCursor: { run: number; char: number } | undefined;

    const snapshotGeometry = () => ({
      segmentCount: segments.length,
      leadingTabCount: leadingTabSegments.length,
      lastSegment: segments.length ? { ...segments[segments.length - 1] } : undefined,
      leaders: leaders.map((leader) => ({ ...leader })),
      tabWidths: { ...tabWidths },
      activeGroup: activeGroup ? { ...activeGroup } : undefined,
      pendingStart: pendingStart ? { ...pendingStart } : undefined,
      tabStopCursor,
      hasTabLayout,
      hasAuthoredTabStop,
      geometryWidthCorrection,
    });
    let breakGeometry: ReturnType<typeof snapshotGeometry> | undefined;
    let cjkGeometry: ReturnType<typeof snapshotGeometry> | undefined;
    const restoreGeometry = (snapshot: ReturnType<typeof snapshotGeometry> | undefined): void => {
      if (!snapshot) return;
      segments.length = snapshot.segmentCount;
      leadingTabSegments.length = snapshot.leadingTabCount;
      if (snapshot.lastSegment) segments[segments.length - 1] = { ...snapshot.lastSegment };
      leaders.splice(0, leaders.length, ...snapshot.leaders.map((leader) => ({ ...leader })));
      tabWidths = { ...snapshot.tabWidths };
      activeGroup = snapshot.activeGroup ? { ...snapshot.activeGroup } : undefined;
      pendingStart = snapshot.pendingStart ? { ...snapshot.pendingStart } : undefined;
      tabStopCursor = snapshot.tabStopCursor;
      hasTabLayout = snapshot.hasTabLayout;
      hasAuthoredTabStop = snapshot.hasAuthoredTabStop;
      geometryWidthCorrection = snapshot.geometryWidthCorrection;
    };
    const finalizeTextGeometry = (): void => {
      const segment = segments.at(-1);
      if (!segment) return;
      const run = runs[segment.runIndex];
      if ((run.kind != null && run.kind !== 'text') || isEmptySdtPlaceholderRun(run)) return;
      const shapedWidth = measureRunSliceWidth(run, segment.fromChar, segment.toChar);
      const correction = shapedWidth - segment.width;
      segment.width = shapedWidth;
      geometryWidthCorrection += correction;
      if (activeGroup) activeGroup.currentX += correction;
    };
    const appendGeometry = (
      runIndex: number,
      fromChar: number,
      toChar: number,
      advance: number,
      positioned: boolean,
    ): void => {
      const previous = segments.at(-1);
      const mergePrevious =
        previous &&
        previous.runIndex === runIndex &&
        previous.toChar === fromChar &&
        fromChar !== toChar &&
        !pendingStart;
      if (!mergePrevious) finalizeTextGeometry();
      const pending = positioned ? pendingStart : undefined;
      const x = positioned ? (activeGroup?.currentX ?? pending?.paintX) : undefined;
      if (pending) {
        width = pending.layoutX;
        pendingStart = undefined;
      }
      if (mergePrevious) {
        previous.toChar = toChar;
        previous.width += advance;
      } else {
        segments.push({
          runIndex,
          fromChar,
          toChar,
          width: advance,
          ...(x !== undefined ? { x } : {}),
          ...(pending?.precedingTabEndX !== undefined ? { precedingTabEndX: pending.precedingTabEndX } : {}),
        });
      }
      if (positioned && activeGroup) activeGroup.currentX += advance;
    };
    const finishGroupRun = (runIndex: number): void => {
      finalizeTextGeometry();
      if (activeGroup && runIndex + 1 >= activeGroup.endRun) {
        if (activeGroup.val === 'end') {
          width = activeGroup.target;
          geometryWidthCorrection = 0;
        }
        activeGroup = undefined;
      }
    };
    const applyCustomTab = (runIndex: number, char: number, ordinary: boolean): void => {
      finalizeTextGeometry();
      const origin = width + geometryWidthCorrection;
      const absolute = origin + effectiveIndent;
      const customIndex = tabStops.findIndex(
        (stop, index) =>
          index >= tabStopCursor &&
          stop.source === 'explicit' &&
          stop.val !== 'bar' &&
          stop.val !== 'clear' &&
          stop.pos > absolute + TAB_EPSILON,
      );
      const resolved =
        customIndex >= 0
          ? { stop: tabStops[customIndex], target: tabStops[customIndex].pos, nextIndex: customIndex + 1 }
          : getNextTabStopPx(absolute, tabStops, tabStopCursor);
      const target = Math.min(resolved.target, effectiveMaxWidth + effectiveIndent);
      const relative = target - effectiveIndent;
      tabStopCursor = resolved.nextIndex;
      hasTabLayout = true;
      if (ordinary) tabWidths[runIndex] = Math.max(0, relative - origin);
      if (segments.every((segment) => segment.width === 0)) {
        leadingTabSegments.push({
          runIndex,
          fromChar: ordinary ? 0 : char - 1,
          toChar: ordinary ? 1 : char,
          x: origin,
          width: Math.max(0, relative - origin),
        });
      }
      const stop = resolved.stop;
      if (stop?.source === 'explicit') hasAuthoredTabStop = true;
      let leader: LeaderDecoration | undefined;
      if (stop?.leader && stop.leader !== 'none') {
        leader = { from: Math.min(absolute, target), to: Math.max(absolute, target), style: stop.leader };
        leaders.push(leader);
      }
      activeGroup = undefined;
      pendingStart = undefined;
      width = Math.max(width, relative);
      geometryWidthCorrection = 0;
      if (stop && (stop.val === 'end' || stop.val === 'center' || stop.val === 'decimal')) {
        const group = scanTabAlignmentGroup(
          runs,
          ordinary ? runIndex + 1 : runIndex,
          ordinary ? 0 : char,
          decimalSeparator,
          alignmentGroupWidth,
        );
        if (group.totalWidth > 0) {
          const startX = Math.max(
            0,
            relative -
              (stop.val === 'center'
                ? group.totalWidth / 2
                : stop.val === 'decimal'
                  ? (group.beforeDecimalWidth ?? group.totalWidth)
                  : group.totalWidth),
          );
          activeGroup = { currentX: startX, target: relative, val: stop.val, endRun: group.resumeRun };
          width = startX;
          if (leader) leader.to = startX + effectiveIndent;
        }
      } else if (stop) {
        const compensate = indentLeft < 0 && effectiveIndent === indentLeft && stop.source !== 'explicit';
        pendingStart = {
          layoutX: relative,
          paintX: compensate ? relative - Math.min(effectiveIndent, 0) : relative,
          ...(compensate ? { precedingTabEndX: relative } : {}),
        };
      }
    };

    for (let r = currentRun; r < runs.length; r += 1) {
      const run = runs[r];
      if (isLineBreakRun(run)) {
        explicitLineBreakRun = r;
        if (startRun === r && startChar === 0 && width === 0) {
          endRun = r;
          endChar = 0;
        }
        didBreakInThisLine = true;
        break;
      }
      if (isVanishedRun(run)) {
        if (useRightAlignedCustomTabs) {
          if (run.kind === 'tab') tabWidths[r] = 0;
          appendGeometry(r, r === currentRun ? currentChar : 0, runAddressableLength(run), 0, false);
        }
        endRun = r;
        endChar = runAddressableLength(run);
        previousRunLetterSpacing = 0;
        continue;
      }
      if (run.kind === 'tab') {
        if (useRightAlignedCustomTabs) {
          applyCustomTab(r, 0, true);
          endRun = r;
          endChar = 1;
          lastBreakRun = r;
          lastBreakChar = 1;
          widthAtLastBreak = width;
          breakGeometry = snapshotGeometry();
          previousRunLetterSpacing = 0;
          continue;
        }
        const absCurrentX = width + effectiveIndent;
        const positioned = (run as TabRun).positionedTab;
        const boundary = positioned?.relativeTo === 'margin' ? maxWidth : effectiveMaxWidth + effectiveIndent;
        const positionedTarget =
          positioned?.alignment === 'start'
            ? effectiveIndent
            : positioned?.alignment === 'center'
              ? positioned.relativeTo === 'margin'
                ? boundary / 2
                : effectiveIndent + (boundary - effectiveIndent) / 2
              : boundary;
        if (positioned && positionedTarget < absCurrentX - TAB_EPSILON && width > 0) {
          didBreakInThisLine = true;
          break;
        }
        const resolved = positioned
          ? {
              target: positionedTarget,
              nextIndex: tabStopCursor,
              stop: { pos: positionedTarget, val: positioned.alignment, source: 'explicit' as const },
            }
          : getNextTabStopPx(absCurrentX, tabStops, tabStopCursor);
        const { target, nextIndex, stop } = resolved;
        if (stop?.source === 'explicit') hasAuthoredTabStop = true;
        const maxAbsWidth = effectiveMaxWidth + effectiveIndent;
        const clampedTarget = positioned ? target : Math.min(target, maxAbsWidth);
        const tabAdvance = Math.max(0, clampedTarget - absCurrentX);
        width += tabAdvance;
        tabStopCursor = nextIndex;
        if (stop && (stop.val === 'end' || stop.val === 'center' || stop.val === 'decimal')) {
          const group = scanTabAlignmentGroup(runs, r + 1, 0, decimalSeparator);
          if (group.totalWidth > 0) {
            const relativeTarget = clampedTarget - effectiveIndent;
            let groupStartX: number;
            if (stop.val === 'end') {
              groupStartX = Math.max(0, relativeTarget - group.totalWidth);
            } else if (stop.val === 'center') {
              groupStartX = Math.max(0, relativeTarget - group.totalWidth / 2);
            } else {
              const beforeDecimal = group.beforeDecimalWidth ?? group.totalWidth;
              groupStartX = Math.max(0, relativeTarget - beforeDecimal);
            }
            const rightEdge = stop.val === 'end' ? relativeTarget : groupStartX + group.totalWidth;
            width = Math.max(width, rightEdge);
            endRun = group.endRun;
            endChar = group.endChar;
            lastBreakRun = group.endRun;
            lastBreakChar = group.endChar;
            widthAtLastBreak = width;

            if (group.resumeRun >= runs.length) {
              didBreakInThisLine = true;
              break;
            }
            if (group.resumeRun > r) {
              resumeRun = group.resumeRun;
              resumeChar = group.resumeChar;
              r = resumeRun - 1;
              continue;
            }
          }
        }
        endRun = r;
        endChar = 1;
        lastBreakRun = r;
        lastBreakChar = 1;
        widthAtLastBreak = width;
        previousRunLetterSpacing = 0;
        continue;
      }
      const text = runText(run);
      const start = r === currentRun ? currentChar : r === resumeRun ? resumeChar : 0;
      if (r === resumeRun) {
        resumeRun = -1;
      }
      if (text.length > 0 && isTextRun(run)) {
        lineMaxTextFontSize = Math.max(lineMaxTextFontSize, run.fontSize ?? 16);
      }
      if (isEmptySdtPlaceholderRun(run)) {
        const placeholderWidth = text.length > 0 ? measureRunSliceWidth(run, 0, text.length) : 0;
        if (width > 0 && width + placeholderWidth > effectiveMaxWidth - WIDTH_FUDGE_PX) {
          didBreakInThisLine = true;
          break;
        }
        if (useRightAlignedCustomTabs) appendGeometry(r, 0, 0, placeholderWidth, false);
        width += placeholderWidth;
        endRun = r;
        endChar = useRightAlignedCustomTabs ? 0 : text.length > 0 ? text.length : start + 1;
        previousRunLetterSpacing = runLetterSpacing(run);
        continue;
      }
      if (isImageRun(run)) {
        const imageWidth = run.width + (run.distLeft ?? 0) + (run.distRight ?? 0);
        if (
          (!useRightAlignedCustomTabs || !activeGroup) &&
          width > 0 &&
          width + imageWidth > effectiveMaxWidth - WIDTH_FUDGE_PX
        ) {
          didBreakInThisLine = true;
          break;
        }
        if (useRightAlignedCustomTabs) appendGeometry(r, 0, 1, imageWidth, true);
        width += imageWidth;
        endRun = r;
        endChar = 1;
        const imageHeight = run.height + (run.distTop ?? 0) + (run.distBottom ?? 0);
        lineMaxImageHeight = Math.max(lineMaxImageHeight, imageHeight);
        lineImageCandidates.push(makeRemeasureImageCandidate(r, run, imageWidth, imageHeight));
        if (useRightAlignedCustomTabs) finishGroupRun(r);
        previousRunLetterSpacing = 0;
        continue;
      }
      if (useRightAlignedCustomTabs && (run.kind === 'math' || run.kind === 'fieldAnnotation')) {
        const advance = run.kind === 'math' ? (run.width ?? 20) : measureFieldAnnotationWidth(run, fontContext);
        if (run.kind === 'fieldAnnotation' && width > 0 && width + advance > effectiveMaxWidth - WIDTH_FUDGE_PX) {
          didBreakInThisLine = true;
          break;
        }
        appendGeometry(r, 0, 1, advance, run.kind === 'fieldAnnotation' && !activeGroup);
        width += advance;
        endRun = r;
        endChar = 1;
        previousRunLetterSpacing = 0;
        continue;
      }
      const charMeasureContext = getCtx();
      const runFont = fontString(run);
      const runTransform = isTextRun(run) ? run.textTransform : undefined;
      const runScale = runHorizontalScale(run);
      const runLetterSpacingPx = runLetterSpacing(run);
      const runFallbackCharWidth = Math.max(1, ((isTextRun(run) ? run.fontSize : undefined) ?? 16) * 0.6) * runScale;
      const measureCharRange = (from: number, to: number): number => {
        let total = 0;
        for (let i = from; i < to; i = nextCodePointBoundary(text, i)) {
          const advance = charMeasureContext
            ? measureGlyphAdvance(
                charMeasureContext,
                runFont,
                transformChar(text, i, runTransform, nextCodePointBoundary(text, i)),
              ) * runScale
            : runFallbackCharWidth;
          total += advance + runLetterSpacingPx;
        }
        return total;
      };
      const adjustGeometryBoundary = (from: number, to: number): void => {
        if (!useRightAlignedCustomTabs || from === to) return;
        if (to > from) {
          appendGeometry(r, from, to, measureCharRange(from, to), true);
          return;
        }
        while (segments.at(-1)?.runIndex === r && segments.at(-1)!.fromChar >= to) segments.pop();
        const last = segments.at(-1);
        if (last?.runIndex === r && last.toChar > to) {
          last.width -= measureCharRange(to, last.toChar);
          last.toChar = to;
        }
      };
      for (let c = start, chEnd = nextCodePointBoundary(text, start); c < text.length; c = chEnd) {
        chEnd = nextCodePointBoundary(text, c);
        const ch = text.slice(c, chEnd);
        if (ch === '\t') {
          if (useRightAlignedCustomTabs) {
            applyCustomTab(r, chEnd, false);
            endRun = r;
            endChar = chEnd;
            lastBreakRun = r;
            lastBreakChar = chEnd;
            widthAtLastBreak = width;
            breakGeometry = snapshotGeometry();
            previousRunLetterSpacing = 0;
            continue;
          }
          const absCurrentX = width + effectiveIndent;
          const { target, nextIndex, stop } = getNextTabStopPx(absCurrentX, tabStops, tabStopCursor);
          if (stop?.source === 'explicit') hasAuthoredTabStop = true;
          const maxAbsWidth = effectiveMaxWidth + effectiveIndent;
          const clampedTarget = Math.min(target, maxAbsWidth);
          const tabAdvance = Math.max(0, clampedTarget - absCurrentX);
          width += tabAdvance;
          tabStopCursor = nextIndex;
          if (stop && (stop.val === 'end' || stop.val === 'center' || stop.val === 'decimal')) {
            const group = scanTabAlignmentGroup(runs, r, chEnd, decimalSeparator);
            if (group.totalWidth > 0) {
              const relativeTarget = clampedTarget - effectiveIndent;
              let groupStartX: number;
              if (stop.val === 'end') {
                groupStartX = Math.max(0, relativeTarget - group.totalWidth);
              } else if (stop.val === 'center') {
                groupStartX = Math.max(0, relativeTarget - group.totalWidth / 2);
              } else {
                const beforeDecimal = group.beforeDecimalWidth ?? group.totalWidth;
                groupStartX = Math.max(0, relativeTarget - beforeDecimal);
              }
              const rightEdge = stop.val === 'end' ? relativeTarget : groupStartX + group.totalWidth;
              width = Math.max(width, rightEdge);
              endRun = group.endRun;
              endChar = group.endChar;
              lastBreakRun = group.endRun;
              lastBreakChar = group.endChar;
              widthAtLastBreak = width;

              if (group.resumeRun >= runs.length) {
                didBreakInThisLine = true;
                break;
              }
              if (group.resumeRun > r) {
                resumeRun = group.resumeRun;
                resumeChar = group.resumeChar;
                r = resumeRun - 1;
                break;
              }
              if (group.resumeRun === r) {
                chEnd = group.resumeChar;
                continue;
              }
            }
          }
          endRun = r;
          endChar = chEnd;
          lastBreakRun = r;
          lastBreakChar = chEnd;
          widthAtLastBreak = width;
          previousRunLetterSpacing = 0;
          continue;
        }
        const spacingBeforeChar = width > 0 ? (c === start ? previousRunLetterSpacing : runLetterSpacingPx) : 0;
        const glyphWidth = charMeasureContext
          ? measureGlyphAdvance(charMeasureContext, runFont, transformChar(text, c, runTransform, chEnd)) * runScale
          : runFallbackCharWidth;
        const w = spacingBeforeChar + glyphWidth;
        // SD-4125: Word fits a trailing glyph within subpixel tolerance after an authored tab stop.
        const fitThreshold =
          hasAuthoredTabStop && attrs?.alignment !== 'justify'
            ? effectiveMaxWidth + WIDTH_FUDGE_PX
            : effectiveMaxWidth - WIDTH_FUDGE_PX;
        if (width + w > fitThreshold && width > 0) {
          if (ch === ' ' && useRightAlignedCustomTabs) {
            const terminalSpaces = runs
              .slice(r)
              .every(
                (tail, index) =>
                  isVanishedRun(tail) ||
                  ((tail.kind == null || tail.kind === 'text') &&
                    !isEmptySdtPlaceholderRun(tail) &&
                    /^ *$/.test(tail.text.slice(index === 0 ? c : 0))),
              );
            endRun = terminalSpaces ? runs.length - 1 : r;
            endChar = terminalSpaces ? runAddressableLength(runs[endRun]) : c;
            nextLineCursor = terminalSpaces
              ? { run: runs.length, char: 0 }
              : { run: r, char: chEnd < text.length ? chEnd : c };
            didBreakInThisLine = true;
            break;
          }
          if (ch === ' ') {
            endRun = r;
            endChar = chEnd;
            didBreakInThisLine = true;
            break;
          }
          const canKeepBorderlineUnbreakableText = lastBreakRun < 0 && width + w <= effectiveMaxWidth + WIDTH_FUDGE_PX;
          if (canKeepBorderlineUnbreakableText) {
            if (useRightAlignedCustomTabs) appendGeometry(r, c, chEnd, w, true);
            width += w;
            endRun = r;
            endChar = chEnd;
            continue;
          }
          const cjkBreakIsLaterThanSpace =
            lastCjkBreakRun > lastBreakRun || (lastCjkBreakRun === lastBreakRun && lastCjkBreakChar > lastBreakChar);
          const usableCjkBreak = lastCjkBreakRun === r && cjkBreakIsLaterThanSpace;
          if (isCjkBreakOpportunityChar(ch) || lastBreakRun < 0) {
            const boundary = resolveKinsokuBoundary(text, start, c);
            if (boundary > c) {
              width += measureCharRange(c, boundary);
            } else if (boundary < c) {
              width -= measureCharRange(boundary, c);
            }
            adjustGeometryBoundary(c, boundary);
            endRun = r;
            endChar = boundary;
          } else if (usableCjkBreak) {
            const boundary = resolveKinsokuBoundary(text, start, lastCjkBreakChar);
            width = widthAtLastCjkBreak;
            if (useRightAlignedCustomTabs) restoreGeometry(cjkGeometry);
            if (boundary > lastCjkBreakChar) {
              width += measureCharRange(lastCjkBreakChar, boundary);
            } else if (boundary < lastCjkBreakChar) {
              width -= measureCharRange(boundary, lastCjkBreakChar);
            }
            adjustGeometryBoundary(lastCjkBreakChar, boundary);
            endRun = r;
            endChar = boundary;
          } else {
            endRun = lastBreakRun;
            endChar = lastBreakChar;
            width = widthAtLastBreak >= 0 ? widthAtLastBreak : width;
            if (useRightAlignedCustomTabs) {
              restoreGeometry(breakGeometry);
              nextLineCursor = { run: endRun, char: endChar };
            }
          }
          didBreakInThisLine = true;
          break;
        }
        const beforeSpace = useRightAlignedCustomTabs && ch === ' ' ? snapshotGeometry() : undefined;
        if (useRightAlignedCustomTabs) appendGeometry(r, c, chEnd, w, true);
        width += w;
        endRun = r;
        endChar = chEnd;
        if (ch === ' ') {
          lastBreakRun = r;
          lastBreakChar = chEnd;
          widthAtLastBreak = width - w;
          if (useRightAlignedCustomTabs) breakGeometry = beforeSpace;
        } else if (ch === '\t' || ch === '-') {
          if (useRightAlignedCustomTabs) breakGeometry = snapshotGeometry();
          lastBreakRun = r;
          lastBreakChar = chEnd;
          widthAtLastBreak = width;
        } else if (isCjkBreakOpportunityChar(ch)) {
          lastCjkBreakRun = r;
          lastCjkBreakChar = chEnd;
          widthAtLastCjkBreak = width;
          if (useRightAlignedCustomTabs) cjkGeometry = snapshotGeometry();
        }
      }
      if (didBreakInThisLine) break;
      if (useRightAlignedCustomTabs) finishGroupRun(r);
      if (text.length > start) {
        previousRunLetterSpacing = runLetterSpacing(run);
      }
    }

    if (explicitLineBreakRun < 0 && startRun === endRun && startChar === endChar) {
      endRun = startRun;
      endChar = startChar + 1;
    }

    const textLineHeight = lineHeightForRuns(runs, startRun, endRun, lastMeasuredFontSize, spacing, fontContext);
    const drawingAscent = Math.max(
      0,
      ...lineImageCandidates.filter((candidate) => candidate.baselineDrawing).map((candidate) => candidate.imageHeight),
    );
    const textMetrics =
      drawingAscent > 0
        ? measureInlineDrawingTextMetrics(runs, startRun, endRun, fontContext)
        : { ascent: 0, descent: 0 };
    const ascent = drawingAscent > 0 ? Math.max(drawingAscent, textMetrics.ascent) : 0;
    const lineHeight = Math.max(textLineHeight, lineMaxImageHeight, ascent + textMetrics.descent);
    if (useRightAlignedCustomTabs) finalizeTextGeometry();
    const line: Line = {
      fromRun: startRun,
      fromChar: startChar,
      toRun: endRun,
      toChar: endChar,
      width: width + geometryWidthCorrection,
      ascent,
      descent: textMetrics.descent,
      lineHeight,
      maxWidth: effectiveMaxWidth,
    };
    const inlineImageAlignments = resolveRemeasureImageAlignments(
      lineImageCandidates,
      lineMaxTextFontSize > 0,
      textLineHeight,
    );
    if (inlineImageAlignments) {
      line.inlineImageAlignments = inlineImageAlignments;
    }
    if (useRightAlignedCustomTabs) {
      line.segments = segments;
      if (Object.keys(tabWidths).length) line.tabWidths = tabWidths;
      if (leaders.length) line.leaders = leaders;
      if (hasAuthoredTabStop) line.hasExplicitTabStops = true;
      if (hasTabLayout) {
        const segmentStarts = new Map<LineSegment, number>();
        let cursor = 0;
        let extent = line.width;
        for (const segment of segments) {
          const x = segment.x ?? cursor;
          segmentStarts.set(segment, x);
          cursor = x + segment.width;
          extent = Math.max(extent, cursor);
        }
        const translatedSegments = leadingTabSegments.length
          ? [...segments, ...leadingTabSegments].sort(
              (left, right) => left.runIndex - right.runIndex || left.fromChar - right.fromChar,
            )
          : segments;
        for (const tab of leadingTabSegments) {
          const next = translatedSegments
            .slice(translatedSegments.indexOf(tab) + 1)
            .find(
              (segment) =>
                !(
                  isVanishedRun(runs[segment.runIndex]) &&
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
        line.width = extent;
        const shift = Math.max(0, effectiveMaxWidth - extent);
        if (shift > TAB_EPSILON) {
          line.segments = translatedSegments;
          for (const segment of translatedSegments) {
            const x = segment.x ?? segmentStarts.get(segment)!;
            segment.x = x + shift;
            if (segment.precedingTabEndX !== undefined) segment.precedingTabEndX += shift;
          }
          for (const leader of leaders) {
            leader.from += shift;
            leader.to += shift;
          }
          line.width = extent + shift;
          if (line.naturalWidth != null) line.naturalWidth += shift;
        }
      }
      const bars = tabStops.filter((stop) => stop.val === 'bar').map((stop) => ({ x: stop.pos }));
      if (bars.length) line.bars = bars;
    }
    lines.push(line);
    if (lineMaxTextFontSize > 0) {
      lastMeasuredFontSize = lineMaxTextFontSize;
    }

    if (explicitLineBreakRun >= 0) {
      const emittedBreakBoundary =
        startRun === explicitLineBreakRun && startChar === 0 && endRun === explicitLineBreakRun && endChar === 0;
      if (emittedBreakBoundary) {
        currentRun = explicitLineBreakRun + 1;
      } else {
        let nextNonBreakRun = explicitLineBreakRun + 1;
        while (nextNonBreakRun < runs.length && isLineBreakRun(runs[nextNonBreakRun])) {
          nextNonBreakRun += 1;
        }
        const preserveBoundaryForNextIteration = nextNonBreakRun >= runs.length;
        currentRun = preserveBoundaryForNextIteration ? explicitLineBreakRun : explicitLineBreakRun + 1;
      }
      currentChar = 0;
    } else {
      currentRun = nextLineCursor?.run ?? endRun;
      currentChar = nextLineCursor?.char ?? endChar;
    }
    if (currentRun >= runs.length) {
      break;
    }
    if (!isLineBreakRun(runs[currentRun]) && currentChar >= runText(runs[currentRun]).length) {
      currentRun += 1;
      currentChar = 0;
    }
  }

  const hasLineRegionOffsets = resolvedLineRegions?.some((regions) =>
    regions.some((region) => Number.isFinite(region.offsetX) && Math.abs(region.offsetX) > 0.01),
  );
  if (!useRightAlignedCustomTabs && (hasTabRun || hasTextTab || hasLineRegionOffsets)) {
    applyTabLayoutToLines(
      lines,
      runs,
      tabStops,
      decimalSeparator,
      indentLeft,
      firstLineTabOffset,
      maxWidth,
      isWordLayoutList,
      attrs?.alignment === 'right' &&
        getParagraphInlineDirection(block.attrs) !== 'rtl' &&
        !isWordLayoutList &&
        !runs.some((run) => run.kind === 'tab' && run.positionedTab) &&
        tabStops.some((stop) => stop.source === 'explicit' && stop.val !== 'bar' && stop.val !== 'clear'),
    );
  }

  if (hasLineRegionOffsets) {
    const canNormalizeWrapSpaces =
      attrs?.alignment === 'justify' &&
      getParagraphInlineDirection(block.attrs) !== 'rtl' &&
      !lineRegions?.some((regions) => regions.length > 1) &&
      runs.every(
        (run) =>
          (isVanishedRun(run) && (run.kind == null || run.kind === 'text' || run.kind === 'tab')) ||
          (isTextRun(run) &&
            (run.kind == null || run.kind === 'text') &&
            !isEmptySdtPlaceholderRun(run) &&
            runHorizontalScale(run) > 0 &&
            run.bidi == null &&
            typeof run.text === 'string' &&
            !/[\t\r\n]/.test(run.text)),
      );
    lines.forEach((line, lineIndex) => {
      const regions = resolvedLineRegions?.[lineIndex];
      if (!regions || regions.length !== 1 || !line.segments?.length) return;
      const offsetX = (regions[0]?.offsetX ?? 0) + (lineIndex === 0 ? floatingTextInset : 0);
      if (!Number.isFinite(offsetX) || Math.abs(offsetX) <= 0.01) return;
      if (
        canNormalizeWrapSpaces &&
        normalizeRegionCursor(runs, { runIndex: line.toRun, charIndex: line.toChar }).runIndex < runs.length
      ) {
        normalizeFloatWrapSpaces(line, runs);
      }
      if (lineIndex === 0 && floatingMarkerOffsetX > 0) line.listMarkerOffsetX = floatingMarkerOffsetX;

      const firstSegment = line.segments[0];
      firstSegment.x = (firstSegment.x ?? 0) + offsetX;
      for (let index = 1; index < line.segments.length; index += 1) {
        const segment = line.segments[index];
        if (segment.x != null) segment.x += offsetX;
        if (segment.precedingTabEndX != null) segment.precedingTabEndX += offsetX;
      }
      line.leaders?.forEach((leader) => {
        leader.from += offsetX;
        leader.to += offsetX;
      });
      line.bars?.forEach((bar) => {
        bar.x += offsetX;
      });
    });
  }

  if (attrs?.alignment === 'justify' && getParagraphInlineDirection(block.attrs) !== 'rtl') {
    for (const line of lines) {
      if ((line.spaceCount ?? 0) !== 0 || line.segments?.some((segment) => segment.x !== undefined)) continue;
      const boundaries = collectCjkJustificationBoundaries(sliceRunsForLine(block, line));
      if (boundaries) line.justificationPlan = { type: 'inter-character', boundaries };
    }
  }

  const totalHeight = lines.reduce((s, l) => s + l.lineHeight, 0);

  const marker = wordLayout?.marker;
  const markerTextWidth =
    typeof marker?.glyphWidthPx === 'number' && Number.isFinite(marker.glyphWidthPx) && marker.glyphWidthPx >= 0
      ? marker.glyphWidthPx
      : (measuredMarkerTextWidth ?? 0);
  const markerInfo = marker
    ? {
        markerWidth: Math.max(0, markerTextWidth + _LIST_MARKER_GAP),
        markerTextWidth,
        indentLeft,
        gutterWidth: marker.gutterWidthPx,
      }
    : undefined;

  return { kind: 'paragraph', lines, totalHeight, measuredAtMaxWidth: maxWidth, marker: markerInfo };
}
