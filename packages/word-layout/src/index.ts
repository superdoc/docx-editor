import type { WordParagraphLayoutInput, WordParagraphLayoutOutput, WordListSuffix } from './types.js';
import { DEFAULT_LIST_HANGING_PX, LIST_MARKER_GAP } from './marker-utils.js';
import { twipsToPixels } from './unit-conversions.js';

export * from './types.js';

export {
  TWIPS_PER_PIXEL,
  PIXELS_PER_TWIP,
  TWIPS_PER_POINT,
  POINTS_PER_TWIP,
  pixelsToTwips,
  twipsToPixels,
  pointsToTwips,
  twipsToPoints,
  halfPointsToPoints,
  pointsToHalfPoints,
} from './unit-conversions.js';

export { LIST_MARKER_GAP, DEFAULT_LIST_HANGING_PX } from './marker-utils.js';
export type { NumberingFormat } from './marker-utils.js';
export { createNumberingManager } from './numbering-manager.js';
export type { NumberingManager, NumberingManagerSnapshot, NumberingCursor } from './numbering-manager.js';
export { computeWordListMarker } from './list-marker.js';
export { isCountedNumberFormat } from '@superdoc/common/list-numbering';
export type {
  ComputeWordListMarkerInput,
  ComputeWordListMarkerResult,
  WordListMarkerDefinition,
} from './list-marker.js';
export {
  createReviewAwareWordNumberingSequence,
  reviewAwareWordNumberingCounterScope,
} from './review-aware-numbering.js';
export type {
  ReviewAwareNumberingMembership,
  ReviewAwareNumberingStateMode,
  ReviewAwareWordMarkerFact,
  ReviewAwareWordNumberingDefinition,
  ReviewAwareWordNumberingResult,
  ReviewAwareWordNumberingSequence,
  ReviewAwareWordNumberingSnapshot,
} from './review-aware-numbering.js';

export function computeWordParagraphLayout(input: WordParagraphLayoutInput): WordParagraphLayoutOutput {
  const { paragraph, markerRun, listRenderingAttrs } = input;
  const numberingTabPositions = new Set<number>();
  for (const tab of paragraph.tabs ?? []) {
    if (tab.numbering && Number.isFinite(tab.pos)) {
      numberingTabPositions.add(tab.pos);
    } else {
      numberingTabPositions.delete(tab.pos);
    }
  }
  const numberingTabsPx = Array.from(numberingTabPositions, twipsToPixels).sort((a, b) => a - b);

  const layout: WordParagraphLayoutOutput = {
    indentLeftPx: paragraph.indent?.left ?? 0,
    hangingPx: paragraph.indent?.hanging ?? 0,
    firstLinePx: paragraph.indent?.firstLine,
    tabsPx:
      paragraph.tabs
        ?.filter((tab) => tab.val !== 'clear' && tab.val !== 'bar')
        .map((tab) => twipsToPixels(tab.pos))
        .sort((a, b) => a - b) ?? [],
    ...(numberingTabsPx.length ? { numberingTabsPx } : {}),
    textStartPx: paragraph.indent?.left ?? 0,
    marker: undefined,
    defaultTabIntervalPx: paragraph.tabIntervalTwips,
  };

  if (listRenderingAttrs.omitMarker && !listRenderingAttrs.markerText) return layout;

  const hasFirstLineIndent =
    paragraph.indent?.firstLine != null &&
    Number.isFinite(paragraph.indent.firstLine) &&
    paragraph.indent.firstLine > 0 &&
    !paragraph.indent.hanging;

  let markerBoxWidthPx: number;
  let markerX: number;
  if (hasFirstLineIndent) {
    markerBoxWidthPx = DEFAULT_LIST_HANGING_PX;
    markerX = layout.indentLeftPx + (layout.firstLinePx ?? 0);
    layout.textStartPx = markerX + markerBoxWidthPx;
    layout.hangingPx = 0;
    layout.firstLineIndentMode = true;
  } else {
    if (layout.hangingPx === 0) {
      markerBoxWidthPx = DEFAULT_LIST_HANGING_PX;
    } else {
      markerBoxWidthPx = layout.hangingPx;
    }
    markerX = layout.indentLeftPx - markerBoxWidthPx;
    layout.hangingPx = markerBoxWidthPx;
  }

  layout.marker = {
    markerText: listRenderingAttrs.markerText,
    markerBoxWidthPx,
    markerX,
    textStartX: layout.textStartPx,
    gutterWidthPx: LIST_MARKER_GAP,
    justification: listRenderingAttrs.justification ?? 'left',
    suffix: normalizeSuffix(listRenderingAttrs.suffix),
    run: markerRun,
  };

  return layout;
}

const normalizeSuffix = (suffix?: string | null): WordListSuffix => {
  if (suffix === 'tab' || suffix === 'space' || suffix === 'nothing') {
    return suffix;
  }
  return 'tab';
};
