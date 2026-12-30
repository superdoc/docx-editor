import type { FlowBlock, Line, ParagraphBlock, ParagraphMeasure } from './index.js';
import { isBodyNoteReferenceRun, isEmptySdtPlaceholderRun, hasZeroWidthMarkerSpan } from './run-helpers.js';

export type LinePmRange = { pmStart?: number; pmEnd?: number };

const isAtomicRunKind = (kind: unknown): kind is 'image' | 'lineBreak' | 'break' | 'tab' | 'fieldAnnotation' =>
  kind === 'image' || kind === 'lineBreak' || kind === 'break' || kind === 'tab' || kind === 'fieldAnnotation';

const isImageLikeRun = (run: unknown): boolean => {
  if (!run || typeof run !== 'object') return false;
  const candidate = (run as { src?: unknown }).src;
  return typeof candidate === 'string';
};

const coerceRunText = (run: unknown): string => {
  if (!run || typeof run !== 'object') return '';
  const candidate = (run as { text?: unknown }).text;
  return typeof candidate === 'string' ? candidate : '';
};

const coercePmStart = (run: unknown): number | undefined => {
  if (!run || typeof run !== 'object') return undefined;
  const candidate = (run as { pmStart?: unknown }).pmStart;
  return typeof candidate === 'number' ? candidate : undefined;
};

const coercePmEnd = (run: unknown): number | undefined => {
  if (!run || typeof run !== 'object') return undefined;
  const candidate = (run as { pmEnd?: unknown }).pmEnd;
  return typeof candidate === 'number' ? candidate : undefined;
};

export function computeLinePmRange(block: FlowBlock, line: Line): LinePmRange {
  if (!line) return {};
  if (block.kind !== 'paragraph') return {};

  let pmStart: number | undefined;
  let pmEnd: number | undefined;

  for (let runIndex = line.fromRun; runIndex <= line.toRun; runIndex += 1) {
    const run = block.runs[runIndex];
    if (!run) continue;

    const runPmStart = coercePmStart(run);
    if (runPmStart == null) continue;

    if (
      isEmptySdtPlaceholderRun(run) ||
      hasZeroWidthMarkerSpan(run) ||
      (run.kind === 'text' && typeof run.dataAttrs?.['data-v2-ime-preedit'] === 'string')
    ) {
      const runPmEnd = coercePmEnd(run) ?? runPmStart;
      if (pmStart == null) {
        pmStart = runPmStart;
      }
      pmEnd = runPmEnd;
      continue;
    }

    if (isBodyNoteReferenceRun(run) || isAtomicRunKind((run as { kind?: unknown }).kind) || isImageLikeRun(run)) {
      const runPmEnd = coercePmEnd(run) ?? runPmStart + 1;
      if (pmStart == null) {
        pmStart = runPmStart;
      }
      pmEnd = runPmEnd;
      continue;
    }

    const text = coerceRunText(run);
    const runLength = text.length;

    const isFirstRun = runIndex === line.fromRun;
    const isLastRun = runIndex === line.toRun;
    const startOffset = isFirstRun ? line.fromChar : 0;
    const endOffset = isLastRun ? line.toChar : runLength;

    const sliceStart = runPmStart + startOffset;
    const sliceEnd = runPmStart + endOffset;

    if (pmStart == null) {
      pmStart = sliceStart;
    }
    pmEnd = sliceEnd;
  }

  return { pmStart, pmEnd };
}

export function computeFragmentPmRange(
  block: ParagraphBlock,
  lines: ParagraphMeasure['lines'],
  fromLine: number,
  toLine: number,
): LinePmRange {
  let pmStart: number | undefined;
  let pmEnd: number | undefined;

  for (let index = fromLine; index < toLine; index += 1) {
    const line = lines[index];
    if (!line) continue;
    const range = computeLinePmRange(block, line);
    if (range.pmStart != null && pmStart == null) {
      pmStart = range.pmStart;
    }
    if (range.pmEnd != null) {
      pmEnd = range.pmEnd;
    }
  }

  return { pmStart, pmEnd };
}
