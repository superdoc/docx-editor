import {
  computeFragmentPmRange as computeFragmentPmRangeUnified,
  computeLinePmRange as computeLinePmRangeUnified,
} from '@superdoc/contracts';
import type { FlowBlock, Line, ParagraphBlock, ParagraphMeasure, LinePmRange, Run, TextRun } from '@superdoc/contracts';

export type SpacingExplicit = {
  before?: boolean;
  after?: boolean;
  line?: boolean;
};

const isTextRun = (run: Run): run is TextRun => {
  const runWithKind = run as { kind?: string };
  return !runWithKind.kind || runWithKind.kind === 'text';
};

export const isEmptyTextParagraph = (block: ParagraphBlock): boolean => {
  const runs = block.runs;
  if (!runs || runs.length === 0) return true;
  if (runs.length !== 1) return false;
  const run = runs[0];
  if (!isTextRun(run)) return false;
  return typeof run.text === 'string' && run.text.length === 0;
};

export const shouldSuppressSpacingForEmpty = (block: ParagraphBlock, side: 'before' | 'after'): boolean => {
  if (!isEmptyTextParagraph(block)) return false;
  const attrs = block.attrs as { spacingExplicit?: SpacingExplicit } | undefined;
  const spacingExplicit = attrs?.spacingExplicit;
  if (!spacingExplicit) return false;
  if (side === 'before') {
    return !spacingExplicit.before;
  }
  return !spacingExplicit.after;
};

export function normalizeLines(measure: ParagraphMeasure): ParagraphMeasure['lines'] {
  if (measure.lines.length > 0) {
    return measure.lines;
  }
  return [
    {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 0,
      width: 0,
      ascent: 0,
      descent: 0,
      lineHeight: measure.totalHeight || 0,
    },
  ];
}

export type { LinePmRange };

export const findLineIndexForRunOrdinal = (lines: readonly Line[] | undefined, runOrdinal: number): number | null => {
  if (!lines) return null;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (runOrdinal >= line.fromRun && runOrdinal <= line.toRun) return lineIndex;
  }
  return null;
};

export const computeFragmentPmRange = (
  block: ParagraphBlock,
  lines: ParagraphMeasure['lines'],
  fromLine: number,
  toLine: number,
): LinePmRange => computeFragmentPmRangeUnified(block, lines, fromLine, toLine);

export const computeLinePmRange = (block: ParagraphBlock, line: Line): LinePmRange =>
  computeLinePmRangeUnified(block, line);

export function shouldSuppressOwnSpacing(
  ownStyleId: string | undefined,
  ownContextualSpacing: boolean,
  adjacentStyleId: string | undefined,
): boolean {
  return ownContextualSpacing && !!ownStyleId && !!adjacentStyleId && ownStyleId === adjacentStyleId;
}

export function collapseSpacingBefore(spacingBefore: number, trailingSpacing: number | undefined): number {
  const prevTrailing = trailingSpacing ?? 0;
  return Math.max(spacingBefore - prevTrailing, 0);
}

export function rewindPreviousParagraphTrailing(cursorY: number, trailingSpacing: number | undefined): number {
  const prevTrailing = trailingSpacing ?? 0;
  return prevTrailing > 0 ? cursorY - prevTrailing : cursorY;
}

export function computeParagraphContentStartY(
  cursorY: number,
  spacingBefore: number,
  appliedSpacingBefore: boolean,
  trailingSpacing: number | undefined,
): number {
  if (appliedSpacingBefore || spacingBefore <= 0) {
    return cursorY;
  }
  return cursorY + collapseSpacingBefore(spacingBefore, trailingSpacing);
}

export function computeParagraphLayoutStartY(input: {
  cursorY: number;
  spacingBefore: number;
  trailingSpacing?: number;
  suppressSpacingBefore?: boolean;
  rewindTrailingFromPrevious?: boolean;
}): number {
  let y = input.cursorY;
  let trailingForCollapse = input.trailingSpacing;
  if (input.rewindTrailingFromPrevious) {
    y = rewindPreviousParagraphTrailing(y, input.trailingSpacing);
    if ((input.trailingSpacing ?? 0) > 0) {
      trailingForCollapse = 0;
    }
  }
  const effectiveSpacingBefore = input.suppressSpacingBefore ? 0 : input.spacingBefore;
  return computeParagraphContentStartY(y, effectiveSpacingBefore, effectiveSpacingBefore === 0, trailingForCollapse);
}

export const extractBlockPmRange = (block: { attrs?: Record<string, unknown> } | null | undefined): LinePmRange => {
  if (!block || !block.attrs) {
    return {};
  }
  const attrs = block.attrs as Record<string, unknown>;
  const start = typeof attrs.pmStart === 'number' ? attrs.pmStart : undefined;
  const end = typeof attrs.pmEnd === 'number' ? attrs.pmEnd : undefined;
  return {
    pmStart: start,
    pmEnd: end ?? (start != null ? start + 1 : undefined),
  };
};

export function isOutOfFlowDrawing(block: FlowBlock): boolean {
  return (
    ((block.kind === 'image' || block.kind === 'drawing') && block.anchor?.isAnchored === true) ||
    (block.kind === 'drawing' && block.attrs?.inlineParagraphRunIndex != null)
  );
}

export function findKeepNextChainStart(blocks: readonly FlowBlock[], index: number): number {
  let start = index;
  let predecessorIndex = index - 1;
  while (predecessorIndex >= 0) {
    const predecessor = blocks[predecessorIndex];
    if (isOutOfFlowDrawing(predecessor)) {
      predecessorIndex -= 1;
      continue;
    }
    if (predecessor.kind !== 'paragraph' || predecessor.attrs?.keepNext !== true) break;
    start = predecessorIndex;
    predecessorIndex -= 1;
  }
  return start;
}
