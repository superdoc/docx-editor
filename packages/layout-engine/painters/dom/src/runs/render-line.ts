import { paintedOrphanVariationSelectorRuns } from '@superdoc/common/helpers/orphan-variation-selectors';
import { PAGE_BREAK_DELETION_ANCHOR_ATTR } from '@superdoc/contracts';
import { completeRenderWork, type RenderWork } from '../render-work.js';
import type { ImageRun, Line, LineSegment, ParagraphAttrs, ParagraphBlock, Run, TextRun } from '@superdoc/contracts';
import { resolvePhysicalFamily, type ResolvePhysicalFamily } from '@superdoc/font-system';
import {
  calculateJustifySpacing,
  calculateInterCharacterJustifySpacing,
  computeLinePmRange,
  expandRunsForInlineNewlines,
  isEmptyInlineSdtPlaceholderRun,
  isEmptySdtPlaceholderRun,
  hasZeroWidthMarkerSpan,
  normalizeBaselineShift,
  resolveBaseFontSizeForVerticalText,
  shouldApplyJustify,
  sliceRunsForLine,
  SPACE_CHARS,
  usesPositionedTextGeometry,
} from '@superdoc/contracts';
import {
  isMinimalWordLayout as isMinimalWordLayoutShared,
  type MinimalWordLayout,
} from '@superdoc/common/list-marker-utils';
import { CLASS_NAMES, lineStyles } from '../styles.js';
import { applyRtlStyles } from '../features/inline-direction/index.js';
import { applyTooltipAccessibility } from './links.js';
import {
  appendFormattingLineBreakMark,
  appendFormattingParagraphMark,
  setTextContentWithFormattingSpaceMarks,
} from './formatting-marks.js';
import { textRunMergeSignature } from './hash.js';
import { inlineBoxAdvanceBeforeOffset, markInlineBoxRun, paintInlineBoxes, splitInlineBoxRuns } from './inline-box.js';
import { isBreakRun, isFieldAnnotationRun, isImageRun, isLineBreakRun, isMathRun, renderRun } from './render-run.js';
import { applyRunTypographyStyles } from './text-run.js';
import {
  canPaintUnderlineOverlay,
  renderInlineTabRun,
  renderPositionedTabRun,
  underlineBorderForRun,
  underlineOffsetFromLineTop,
} from './tab-run.js';
import type { RenderLineParams } from './types.js';
import { groupTrackedDeletionBands } from './tracked-changes.js';

function isMinimalWordLayout(value: unknown): value is MinimalWordLayout {
  return isMinimalWordLayoutShared(value);
}

const applyStyles = (el: HTMLElement, styles: Partial<CSSStyleDeclaration>): void => {
  Object.entries(styles).forEach(([key, value]) => {
    if (value != null && value !== '' && key in el.style) {
      (el.style as unknown as Record<string, string>)[key] = String(value);
    }
  });
};

const countSpaces = (text: string): number => {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (SPACE_CHARS.has(text[i])) count += 1;
  }
  return count;
};

const isWhitespaceOnly = (text: string): boolean => {
  if (text.length === 0) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (!SPACE_CHARS.has(text[i])) return false;
  }
  return true;
};

const hasTabBoundaryGeometry = (segment: LineSegment): boolean =>
  segment.x !== undefined || segment.precedingTabEndX !== undefined;

const isVanishedTextRun = (run: Run | undefined): run is TextRun =>
  Boolean(run && (run.kind === 'text' || run.kind === undefined) && run.vanish === true);

const isParagraphMarkDeletionAnchorRun = (run: Run | undefined): run is TextRun =>
  isVanishedTextRun(run) && run.dataAttrs?.['data-paragraph-mark-deletion-anchor'] === 'true';

const isTransparentVanishedSegment = (run: Run | undefined, segment: LineSegment): boolean =>
  isVanishedTextRun(run) && segment.width === 0 && !hasTabBoundaryGeometry(segment);

const alignNormalTextBesideLineExpandingImage = (
  element: HTMLElement,
  run: Run,
  lineContainsLineExpandingImage: boolean,
  useTextBaselineBoxes: boolean,
): void => {
  if (!lineContainsLineExpandingImage) return;
  if ((run.kind !== 'text' && run.kind !== undefined) || !('text' in run)) return;

  const textRun = run;
  if (textRun.vanish && element.textContent === '') return;
  if (
    normalizeBaselineShift(textRun.baselineShift) != null ||
    (textRun.vertAlign != null && (textRun.vertAlign !== 'baseline' || !useTextBaselineBoxes))
  )
    return;

  element.style.lineHeight = 'normal';
  element.style.verticalAlign = 'bottom';
};

const wrapShiftedTextWithBaseBaseline = (
  element: HTMLElement,
  run: Run,
  runContext: RenderLineParams['runContext'],
): HTMLElement => {
  if (!isTextRun(run) || (run.vanish && element.textContent === '')) return element;
  if (
    normalizeBaselineShift(run.baselineShift) == null &&
    run.vertAlign !== 'subscript' &&
    run.vertAlign !== 'superscript'
  )
    return element;

  const wrapper = runContext.doc.createElement('span');
  wrapper.classList.add('superdoc-inline-script-baseline');
  applyRunTypographyStyles(
    wrapper,
    {
      kind: 'text',
      text: '',
      fontFamily: run.fontFamily,
      fontSize: resolveBaseFontSizeForVerticalText(run.fontSize, run),
      bold: run.bold,
      italic: run.italic,
    },
    runContext.resolvePhysical,
  );
  // SD-5628: a relatively shifted glyph cannot grow the inline box its base-font strut sizes.
  wrapper.style.display = 'inline';
  wrapper.style.lineHeight = 'normal';
  wrapper.style.verticalAlign = 'bottom';
  const shift = element.style.verticalAlign;
  element.style.verticalAlign = 'baseline';
  element.style.position = 'relative';
  element.style.top = `calc(-1 * ${shift})`;
  wrapper.appendChild(element);
  return wrapper;
};

const LINE_EXPANDING_IMAGE_TOLERANCE_PX = 0.5;

const resolveLineInlineImageRuns = (block: ParagraphBlock, line: Line): ParagraphBlock => {
  const alignments = line.inlineImageAlignments;
  if (!alignments || alignments.length === 0) return block;
  let runs: Run[] | null = null;
  for (const { runIndex, verticalAlign } of alignments) {
    const run = block.runs[runIndex];
    if (!run || !isImageRun(run)) continue;
    if ((run as ImageRun).verticalAlign != null) continue;
    if (!runs) runs = [...block.runs];
    runs[runIndex] = { ...(run as ImageRun), verticalAlign };
  }
  return runs ? { ...block, runs } : block;
};

const isLineExpandingImageRun = (run: Run, line: Line): boolean => {
  if (!isImageRun(run)) return false;
  const va = (run as ImageRun).verticalAlign;
  if (va != null && va !== 'top') return false;
  const imageOuterHeight =
    (run as ImageRun).height + ((run as ImageRun).distTop ?? 0) + ((run as ImageRun).distBottom ?? 0);
  if (imageOuterHeight <= 0) return false;
  return imageOuterHeight >= line.lineHeight - LINE_EXPANDING_IMAGE_TOLERANCE_PX;
};

const baselineImageTopFromLine = (line: Line, imageHeight: number): number => {
  const halfLeading = Math.max(0, (line.lineHeight - line.ascent - line.descent) / 2);
  return Math.max(0, halfLeading + line.ascent - imageHeight);
};

const cloneTextRun = (run: TextRun): TextRun => ({
  ...run,
  comments: run.comments ? [...run.comments] : undefined,
  dataAttrs: run.dataAttrs ? { ...run.dataAttrs } : undefined,
  underline: run.underline ? { ...run.underline } : undefined,
  pageRefMetadata: run.pageRefMetadata ? { ...run.pageRefMetadata } : undefined,
});

const applyInterCharacterSpacingToRuns = (runs: Run[], spacing: number, boundaries: readonly number[]): Run[] => {
  if (spacing === 0 || boundaries.length === 0) return runs;
  let lineOffset = 0;

  return runs.flatMap((run) => {
    if (!isTextRun(run) || run.text.length === 0) return [run];
    const runStart = lineOffset;
    const runEnd = runStart + run.text.length;
    lineOffset = runEnd;
    let lastBoundary: number | undefined;
    for (let index = boundaries.length - 1; index >= 0; index -= 1) {
      const boundary = boundaries[index]!;
      if (boundary > runStart && boundary <= runEnd) {
        lastBoundary = boundary;
        break;
      }
    }
    if (lastBoundary == null) return [run];

    const splitAt = lastBoundary - runStart;
    if (splitAt === run.text.length) return [{ ...run, letterSpacing: spacing }];

    const splitPm =
      run.pmStart != null
        ? run.pmStart + splitAt
        : run.pmEnd != null
          ? run.pmEnd - (run.text.length - splitAt)
          : undefined;
    return [
      { ...run, text: run.text.slice(0, splitAt), pmEnd: splitPm, letterSpacing: spacing },
      { ...run, text: run.text.slice(splitAt), pmStart: splitPm, letterSpacing: run.letterSpacing },
    ];
  });
};

const unmeasuredAlignmentSpaces = (block: ParagraphBlock, line: Line, runs: Run[]): Map<Run, number> | undefined => {
  if (block.attrs?.alignment !== 'right' && block.attrs?.alignment !== 'center') return undefined;
  const lastSegment = line.segments?.at(-1);
  if (!lastSegment || lastSegment.runIndex < line.fromRun || lastSegment.runIndex > line.toRun) return undefined;
  if (!runs.some((run) => isTextRun(run) && /[^ ]/u.test(run.text))) return undefined;

  let omittedSpaces = 0;
  for (let index = lastSegment.runIndex; index <= line.toRun; index += 1) {
    const run = block.runs[index];
    if (!run || !isTextRun(run)) return undefined;
    const start = index === lastSegment.runIndex ? lastSegment.toChar : 0;
    const end = index === line.toRun ? line.toChar : run.text.length;
    const suffix = run.text.slice(start, end);
    if (/[^ ]/u.test(suffix)) return undefined;
    omittedSpaces += suffix.length;
  }

  if (omittedSpaces === 0) return undefined;
  const omittedByRun = new Map<Run, number>();
  for (let index = runs.length - 1; omittedSpaces > 0 && index >= 0; index -= 1) {
    const run = runs[index]!;
    if (!isTextRun(run)) return undefined;
    const count = Math.min(omittedSpaces, run.text.length);
    if (/[^ ]/u.test(run.text.slice(run.text.length - count))) return undefined;
    if (count > 0) omittedByRun.set(run, count);
    omittedSpaces -= count;
  }
  return omittedSpaces === 0 ? omittedByRun : undefined;
};

const preserveUnmeasuredAlignmentSpaces = (
  element: HTMLElement,
  run: TextRun,
  count: number,
  showFormattingMarks: boolean,
): void => {
  if (element.textContent !== run.text) return;
  const doc = element.ownerDocument;
  setTextContentWithFormattingSpaceMarks(element, run.text.slice(0, -count), doc, showFormattingMarks);
  const wrapper = doc.createElement('span');
  wrapper.classList.add('superdoc-unmeasured-wrap-space');
  wrapper.style.display = 'inline-block';
  wrapper.style.width = '0px';
  wrapper.style.overflow = 'visible';
  wrapper.style.textAlign = 'left';
  setTextContentWithFormattingSpaceMarks(wrapper, run.text.slice(-count), doc, showFormattingMarks);
  element.appendChild(wrapper);
};

const normalizeJustifiedRuns = (runsForLine: Run[]): Run[] => {
  const normalized: Run[] = runsForLine.map((run) => {
    if ((run.kind !== 'text' && run.kind !== undefined) || !('text' in run)) return run;
    return cloneTextRun(run);
  });

  const merged: Run[] = [];
  for (let i = 0; i < normalized.length; i += 1) {
    const run = normalized[i]!;
    if ((run.kind !== 'text' && run.kind !== undefined) || !('text' in run)) {
      merged.push(run);
      continue;
    }

    const textRun = run;
    if (!isWhitespaceOnly(textRun.text ?? '')) {
      merged.push(textRun);
      continue;
    }

    const prev = merged[merged.length - 1];
    if (prev && (prev.kind === 'text' || prev.kind === undefined) && 'text' in prev) {
      const prevTextRun = prev;
      if (textRunMergeSignature(prevTextRun) === textRunMergeSignature(textRun)) {
        const extra = textRun.text ?? '';
        prevTextRun.text = (prevTextRun.text ?? '') + extra;
        if (prevTextRun.pmStart != null) {
          prevTextRun.pmEnd = prevTextRun.pmStart + prevTextRun.text.length;
        } else if (prevTextRun.pmEnd != null) {
          prevTextRun.pmEnd = prevTextRun.pmEnd + extra.length;
        }
        continue;
      }
    }

    const next = normalized[i + 1];
    if (next && (next.kind === 'text' || next.kind === undefined) && 'text' in next) {
      const nextTextRun = next;
      if (textRunMergeSignature(nextTextRun) === textRunMergeSignature(textRun)) {
        const extra = textRun.text ?? '';
        nextTextRun.text = extra + (nextTextRun.text ?? '');
        if (textRun.pmStart != null) {
          nextTextRun.pmStart = textRun.pmStart;
        } else if (nextTextRun.pmStart != null) {
          nextTextRun.pmStart = nextTextRun.pmStart - extra.length;
        }
        if (nextTextRun.pmStart != null && nextTextRun.pmEnd == null) {
          nextTextRun.pmEnd = nextTextRun.pmStart + nextTextRun.text.length;
        }
        continue;
      }
    }

    merged.push(textRun);
  }

  const hasNonSpaceText = merged.some(
    (run) => (run.kind === 'text' || run.kind === undefined) && 'text' in run && (run.text ?? '').trim().length > 0,
  );
  if (hasNonSpaceText) {
    for (let i = merged.length - 1; i >= 0; i -= 1) {
      const run = merged[i];
      if ((run.kind !== 'text' && run.kind !== undefined) || !('text' in run)) break;
      const text = run.text ?? '';
      let trimCount = 0;
      for (let j = text.length - 1; j >= 0 && text[j] === ' '; j -= 1) {
        trimCount += 1;
      }
      if (trimCount === 0) break;

      const nextText = text.slice(0, Math.max(0, text.length - trimCount));
      if (nextText.length === 0) {
        merged.splice(i, 1);
        continue;
      }
      run.text = nextText;
      if (run.pmEnd != null) {
        run.pmEnd = run.pmEnd - trimCount;
      }
      break;
    }
  }

  return merged;
};

type UnderlineOverlaySpan = {
  from: number;
  to: number;
  border: string;
};

const isTextRun = (run: Run): run is TextRun => (run.kind === 'text' || run.kind === undefined) && 'text' in run;

const isOverlaySafeRunKind = (run: Run): boolean => {
  const kind = run.kind ?? 'text';
  return kind === 'text' || kind === 'tab' || kind === 'lineBreak' || kind === 'break';
};

const shouldUseLineUnderlineOverlay = (runsForLine: Run[]): boolean =>
  runsForLine.every(isOverlaySafeRunKind) &&
  runsForLine.some((run) => run.kind === 'tab' && canPaintUnderlineOverlay(run));

const cloneRunWithoutUnderline = <T extends Run>(run: T): T => ({ ...run, underline: undefined }) as T;

const appendUnderlineOverlaySpan = (
  spans: UnderlineOverlaySpan[],
  from: number,
  to: number,
  border: string | undefined,
): void => {
  if (!border || to <= from) return;
  const last = spans[spans.length - 1];
  if (last && last.border === border && Math.abs(last.to - from) < 0.5) {
    last.to = to;
    return;
  }
  spans.push({ from, to, border });
};

const runInlinePaintWidth = (
  run: Run,
  runIndex: number,
  segmentsByRun: Map<number, LineSegment[]>,
  spacingPerSpace: number,
  tabWidths?: Record<number, number>,
): number => {
  if (run.kind === 'tab') {
    return tabWidths?.[runIndex] ?? run.width ?? 48;
  }

  const segments = segmentsByRun.get(runIndex);
  if (segments?.length) {
    return segments.reduce((sum, segment) => {
      const text = isTextRun(run) ? (run.text ?? '').slice(segment.fromChar, segment.toChar) : '';
      return sum + segment.width + spacingPerSpace * countSpaces(text);
    }, 0);
  }

  if ('width' in run && typeof run.width === 'number') {
    return run.width;
  }

  return 0;
};

const measuredInlineTextAdvance = (
  run: TextRun,
  block: ParagraphBlock,
  line: Line,
  segmentsByRun: Map<number, LineSegment[]>,
  spacingPerSpace: number,
): number | null => {
  const runStart = run.pmStart;
  const runEnd = run.pmEnd;
  if (runStart != null && runEnd != null) {
    let width = 0;
    let matched = false;
    for (const [runIndex, segments] of segmentsByRun) {
      const sourceRun = block.runs[runIndex];
      if (!sourceRun || !isTextRun(sourceRun) || sourceRun.pmStart == null) continue;
      for (const segment of segments) {
        const segmentStart = sourceRun.pmStart + segment.fromChar;
        const segmentEnd = sourceRun.pmStart + segment.toChar;
        const overlapStart = Math.max(runStart, segmentStart);
        const overlapEnd = Math.min(runEnd, segmentEnd);
        if (overlapEnd <= overlapStart) continue;

        matched = true;
        const segmentLength = Math.max(1, segmentEnd - segmentStart);
        const overlapLength = overlapEnd - overlapStart;
        const sourceFrom = segment.fromChar + (overlapStart - segmentStart);
        const sourceTo = sourceFrom + overlapLength;
        const overlapText = sourceRun.text.slice(sourceFrom, sourceTo);
        width += (segment.width * overlapLength) / segmentLength + spacingPerSpace * countSpaces(overlapText);
      }
    }
    if (matched) return width;
  }

  for (let runIndex = line.fromRun; runIndex <= line.toRun; runIndex += 1) {
    const sourceRun = block.runs[runIndex];
    if (!sourceRun || !isTextRun(sourceRun)) continue;
    const fromChar = runIndex === line.fromRun ? line.fromChar : 0;
    const toChar = runIndex === line.toRun ? line.toChar : sourceRun.text.length;
    if (sourceRun.text.slice(fromChar, toChar) !== run.text) continue;
    if (textRunMergeSignature(sourceRun) !== textRunMergeSignature(run)) continue;
    return runInlinePaintWidth(sourceRun, runIndex, segmentsByRun, spacingPerSpace, line.tabWidths);
  }

  return null;
};

const wrapScaledRtlRunWithMeasuredAdvance = (
  element: HTMLElement,
  measuredAdvance: number,
  doc: Document,
): HTMLElement => {
  const wrapper = doc.createElement('span');
  wrapper.classList.add('superdoc-scaled-inline-advance');
  wrapper.style.display = 'inline-block';
  wrapper.style.width = `${Math.max(0, measuredAdvance)}px`;
  wrapper.style.textAlign = 'right';
  if (element.classList.contains('superdoc-inline-script-baseline')) {
    wrapper.style.setProperty('--sd-inline-script-strut-line-height', '0');
  }
  if (element.style.verticalAlign) {
    if (element.style.verticalAlign === 'bottom') wrapper.style.lineHeight = 'normal';
    wrapper.style.verticalAlign = element.style.verticalAlign;
    element.style.verticalAlign = 'baseline';
  }
  wrapper.appendChild(element);
  return wrapper;
};

const buildInlineUnderlineSpans = (
  block: ParagraphBlock,
  line: import('@superdoc/contracts').Line,
  spacingPerSpace: number,
  lineTextStartOffsetPx: number,
): UnderlineOverlaySpan[] => {
  const segmentsByRun = new Map<number, LineSegment[]>();
  line.segments?.forEach((segment) => {
    const segments = segmentsByRun.get(segment.runIndex);
    if (segments) {
      segments.push(segment);
    } else {
      segmentsByRun.set(segment.runIndex, [segment]);
    }
  });

  const spans: UnderlineOverlaySpan[] = [];
  let currentX = lineTextStartOffsetPx;

  for (let runIndex = line.fromRun; runIndex <= line.toRun; runIndex += 1) {
    const run = block.runs[runIndex];
    if (!run) continue;

    const width = runInlinePaintWidth(run, runIndex, segmentsByRun, spacingPerSpace, line.tabWidths);
    if (canPaintUnderlineOverlay(run)) {
      appendUnderlineOverlaySpan(spans, currentX, currentX + width, underlineBorderForRun(run));
    }
    currentX += width;
  }

  return spans;
};

const renderUnderlineSpans = (spans: UnderlineOverlaySpan[], top: number, el: HTMLElement, doc: Document): void => {
  spans.forEach((span) => {
    const overlay = doc.createElement('div');
    overlay.classList.add('superdoc-underline-overlay');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.position = 'absolute';
    overlay.style.left = `${span.from}px`;
    overlay.style.top = `${top}px`;
    overlay.style.width = `${Math.max(0, span.to - span.from)}px`;
    overlay.style.height = '0px';
    overlay.style.borderTop = span.border;
    overlay.style.pointerEvents = 'none';
    overlay.style.zIndex = '2';
    el.appendChild(overlay);
  });
};

export function* renderLineWork({
  block,
  line,
  context,
  availableWidthOverride,
  lineIndex,
  skipJustify,
  preExpandedRuns,
  resolvedListTextStartPx,
  indentOffsetOverride,
  paragraphMarkLeftOffsetOverride,
  runContext,
}: RenderLineParams): RenderWork<HTMLElement> {
  const resolvedBlock = resolveLineInlineImageRuns(block as ParagraphBlock, line);
  const hasResolvedImageAlignments = resolvedBlock !== block;
  const expandedBlock = {
    ...resolvedBlock,
    runs: paintedOrphanVariationSelectorRuns(
      hasResolvedImageAlignments
        ? expandRunsForInlineNewlines(resolvedBlock.runs)
        : (preExpandedRuns ?? expandRunsForInlineNewlines(block.runs)),
    ),
  };
  const lineRange = computeLinePmRange(expandedBlock, line);
  let runsForLine = sliceRunsForLine(expandedBlock, line);
  runsForLine = splitInlineBoxRuns(expandedBlock as ParagraphBlock, line) ?? runsForLine;

  const el = runContext.doc.createElement('div');
  el.classList.add(CLASS_NAMES.line);
  applyStyles(el, lineStyles(line.lineHeight));
  el.dataset.layoutEpoch = String(runContext.layoutEpoch);
  const endRun = expandedBlock.runs[line.toRun];
  const followingRun = expandedBlock.runs[line.toRun + 1];
  const isDeletedBreak = (run: Run | undefined): boolean =>
    run?.kind === 'lineBreak' && run.trackedChange?.kind === 'delete';
  const endsRun = endRun && (!('text' in endRun) || line.toChar >= (endRun.text?.length ?? 0));
  if (endsRun && isDeletedBreak(followingRun)) el.dataset.v2DeletedLineBreakAfter = 'true';
  if (line.fromRun === line.toRun && isDeletedBreak(endRun)) {
    el.dataset.v2DeletedLineBreak = 'true';
  }
  const paragraphAttrs = (block.attrs as ParagraphAttrs | undefined) ?? {};
  const styleId = paragraphAttrs.styleId;
  if (styleId) {
    el.setAttribute('styleid', styleId);
  }
  const pAttrs = block.attrs as ParagraphAttrs | undefined;
  const isRtl = applyRtlStyles(el, pAttrs);

  if (lineRange.pmStart != null) {
    el.dataset.pmStart = String(lineRange.pmStart);
  }
  if (lineRange.pmEnd != null) {
    el.dataset.pmEnd = String(lineRange.pmEnd);
  }
  const trackedConfig = runContext.resolveTrackedChangesConfig(block);

  if (runsForLine.length === 0) {
    const span = runContext.doc.createElement('span');
    span.classList.add('superdoc-empty-run');
    if (lineRange.pmStart != null) {
      span.dataset.pmStart = String(lineRange.pmStart);
    }
    if (lineRange.pmEnd != null) {
      span.dataset.pmEnd = String(lineRange.pmEnd);
    }
    const insertionRun = expandedBlock.runs[line.fromRun];
    if (insertionRun && isTextRun(insertionRun) && insertionRun.text.length === 0) {
      applyRunTypographyStyles(span, insertionRun, runContext.resolvePhysical);
    } else {
      span.style.fontSize = `${line.lineHeight}px`;
    }
    span.innerHTML = '&nbsp;';
    el.appendChild(span);
  }

  if (line.leaders && line.leaders.length > 0) {
    line.leaders.forEach((ld) => {
      const leaderEl = runContext.doc.createElement('div');
      leaderEl.classList.add('superdoc-leader');
      leaderEl.setAttribute('data-style', ld.style);
      leaderEl.style.position = 'absolute';
      leaderEl.style.left = `${ld.from}px`;
      leaderEl.style.width = `${Math.max(0, ld.to - ld.from)}px`;
      const baselineOffset = Math.max(1, Math.round(Math.max(1, line.descent * 0.5)));
      leaderEl.style.bottom = `${baselineOffset}px`;
      leaderEl.style.height = ld.style === 'heavy' ? '2px' : '1px';
      leaderEl.style.pointerEvents = 'none';
      leaderEl.style.zIndex = '0';

      if (ld.style === 'dot' || ld.style === 'middleDot') {
        leaderEl.style.borderBottom = '1px dotted currentColor';
      } else if (ld.style === 'hyphen') {
        leaderEl.style.borderBottom = '1px dashed currentColor';
      } else if (ld.style === 'underscore') {
        leaderEl.style.borderBottom = '1px solid currentColor';
      } else if (ld.style === 'heavy') {
        leaderEl.style.borderBottom = '2px solid currentColor';
      }

      el.appendChild(leaderEl);
    });
  }

  if (line.bars && line.bars.length > 0) {
    line.bars.forEach((bar) => {
      const barEl = runContext.doc.createElement('div');
      barEl.classList.add('superdoc-tab-bar');
      barEl.style.position = 'absolute';
      barEl.style.left = `${bar.x}px`;
      barEl.style.top = '0px';
      barEl.style.bottom = '0px';
      barEl.style.width = '1px';
      barEl.style.background = 'currentColor';
      barEl.style.opacity = '0.6';
      barEl.style.pointerEvents = 'none';
      el.appendChild(barEl);
    });
  }

  const hasExplicitPositioning = line.segments?.some((seg) => seg.x !== undefined);
  const explicitPositionedSegmentCount = line.segments?.filter((seg) => seg.x !== undefined).length ?? 0;
  const hasMultipleExplicitPositionedSegments = explicitPositionedSegmentCount > 1;
  const availableWidth = availableWidthOverride ?? line.maxWidth ?? line.width;

  const justifyShouldApply = shouldApplyJustify({
    alignment: (block as ParagraphBlock).attrs?.alignment,
    hasExplicitPositioning: hasExplicitPositioning ?? false,
    hasExplicitTabStops: line.hasExplicitTabStops === true,
    justifyAfterHangingTab: line.justifyAfterHangingTab === true,
    isLastLineOfParagraph: false,
    paragraphEndsWithLineBreak: false,
    skipJustifyOverride: skipJustify || hasMultipleExplicitPositionedSegments,
  });

  if (justifyShouldApply) {
    runsForLine = normalizeJustifiedRuns(runsForLine);
  }

  const spaceCount =
    line.spaceCount ??
    runsForLine.reduce((sum, run) => {
      if ((run.kind !== 'text' && run.kind !== undefined) || !('text' in run) || run.text == null) return sum;
      return sum + countSpaces(run.text);
    }, 0);
  const lineWidth = line.naturalWidth ?? line.width;
  const spacingPerSpace = calculateJustifySpacing({
    lineWidth,
    availableWidth,
    spaceCount,
    shouldJustify: justifyShouldApply,
  });
  const interCharacterSpacing = calculateInterCharacterJustifySpacing({
    lineWidth,
    availableWidth,
    boundaryCount: spaceCount === 0 ? (line.justificationPlan?.boundaries.length ?? 0) : 0,
    shouldJustify: justifyShouldApply,
  });
  runsForLine = applyInterCharacterSpacingToRuns(
    runsForLine,
    interCharacterSpacing,
    line.justificationPlan?.boundaries ?? [],
  );
  const lineContainsLineExpandingImage = runsForLine.some((run) => isLineExpandingImageRun(run, line));
  const useTextBaselineBoxes =
    lineContainsLineExpandingImage &&
    !line.inlineBoxes?.length &&
    !runsForLine.some((run) => isTextRun(run) && run.textEffects?.reflection) &&
    hasUniformTextGroupBaseTypography(
      runsForLine,
      runContext.showFormattingMarks === true && trackedConfig?.enabled === true && trackedConfig.mode !== 'off',
      runContext.resolvePhysical,
    );
  const isBaselineImageOnlyLine =
    runsForLine.length > 0 &&
    runsForLine.every((run) => isImageRun(run) && (run as ImageRun).verticalAlign === 'baseline');
  const useSegmentPositioning =
    usesPositionedTextGeometry(line, runsForLine, isRtl) || (!isRtl && isBaselineImageOnlyLine);
  const overlayAlignment = (block.attrs as ParagraphAttrs | undefined)?.alignment;
  const overlayIndent = (block.attrs as ParagraphAttrs | undefined)?.indent;
  const inlineOverlayOriginMatchesContent =
    overlayAlignment !== 'center' &&
    overlayAlignment !== 'right' &&
    (overlayIndent?.hanging ?? 0) === 0 &&
    (overlayIndent?.left ?? 0) >= 0;
  const useLineUnderlineOverlay =
    Boolean(line.segments) &&
    !isRtl &&
    shouldUseLineUnderlineOverlay(runsForLine) &&
    (useSegmentPositioning || inlineOverlayOriginMatchesContent);
  const resolveLineIndentOffset = (): number => {
    if (indentOffsetOverride != null) {
      return indentOffsetOverride;
    }

    const paraIndent = (block.attrs as ParagraphAttrs | undefined)?.indent;
    const indentLeft = paraIndent?.left ?? 0;
    const firstLine = paraIndent?.firstLine ?? 0;
    const hanging = paraIndent?.hanging ?? 0;
    const isFirstLineOfPara = lineIndex === 0 || lineIndex === undefined;
    const firstLineOffsetForCumX = isFirstLineOfPara ? firstLine - hanging : 0;
    const wordLayoutValue = (block.attrs as ParagraphAttrs | undefined)?.wordLayout;
    const wordLayout = isMinimalWordLayout(wordLayoutValue) ? wordLayoutValue : undefined;
    const isListParagraph = Boolean(wordLayout?.marker);
    const fallbackListTextStartPx =
      typeof wordLayout?.marker?.textStartX === 'number' && Number.isFinite(wordLayout.marker.textStartX)
        ? wordLayout.marker.textStartX
        : typeof wordLayout?.textStartPx === 'number' && Number.isFinite(wordLayout.textStartPx)
          ? wordLayout.textStartPx
          : undefined;
    const listIndentOffset = isFirstLineOfPara
      ? (resolvedListTextStartPx ?? fallbackListTextStartPx ?? indentLeft)
      : indentLeft;

    return isListParagraph ? listIndentOffset : indentLeft + firstLineOffsetForCumX;
  };
  const lineTextStartOffsetPx =
    (paragraphMarkLeftOffsetOverride != null ? paragraphMarkLeftOffsetOverride : resolveLineIndentOffset()) +
    (isBaselineImageOnlyLine && runsForLine.some((run) => isImageRun(run) && run.inlineDrawingId != null)
      ? paragraphAttrs.alignment === 'center'
        ? Math.max(0, (availableWidth - line.width) / 2)
        : paragraphAttrs.alignment === 'right'
          ? Math.max(0, availableWidth - line.width)
          : 0
      : 0);
  const paragraphMarkLeftOffsetPx = lineTextStartOffsetPx;

  if (spacingPerSpace !== 0) {
    el.style.wordSpacing = `${spacingPerSpace}px`;
  }

  const underlineSpans: UnderlineOverlaySpan[] = [];

  if (useSegmentPositioning) {
    yield* renderExplicitlyPositionedRuns({
      block: resolvedBlock,
      line,
      context,
      el,
      lineTextStartOffsetPx,
      spacingPerSpace,
      styleId,
      runContext,
      trackedConfig,
      lineContainsLineExpandingImage,
      useTextBaselineBoxes,
      useLineUnderlineOverlay,
      underlineSpanCollector: useLineUnderlineOverlay ? underlineSpans : undefined,
    });
    paintInlineBoxes(line.inlineBoxes, el);
  } else {
    yield* renderInlineRuns({
      block: expandedBlock as ParagraphBlock,
      runsForLine,
      line,
      tabWidthByRun: buildTabWidthByRun(expandedBlock as ParagraphBlock, line),
      context,
      el,
      styleId,
      runContext,
      trackedConfig,
      lineContainsLineExpandingImage,
      useTextBaselineBoxes,
      useLineUnderlineOverlay,
      isRtl,
      spacingPerSpace,
    });
    paintInlineBoxes(line.inlineBoxes, el);
    if (useLineUnderlineOverlay) {
      underlineSpans.push(
        ...buildInlineUnderlineSpans(expandedBlock as ParagraphBlock, line, spacingPerSpace, lineTextStartOffsetPx),
      );
    }
  }

  if (useLineUnderlineOverlay && underlineSpans.length > 0) {
    const fallbackFontSize =
      Math.max(
        0,
        ...runsForLine.map((run) => ('fontSize' in run && typeof run.fontSize === 'number' ? run.fontSize : 0)),
      ) || 16;
    renderUnderlineSpans(underlineSpans, underlineOffsetFromLineTop(line, fallbackFontSize), el, runContext.doc);
  }

  appendFormattingLineBreakMark(
    el,
    line,
    expandedBlock.runs,
    lineIndex ?? 0,
    paragraphMarkLeftOffsetPx,
    availableWidth,
    hasExplicitPositioning ?? false,
    runContext.doc,
    runContext.showFormattingMarks,
  );
  appendFormattingParagraphMark(
    el,
    line,
    expandedBlock.runs,
    paragraphMarkLeftOffsetPx,
    availableWidth,
    hasExplicitPositioning ?? false,
    runContext.doc,
    runContext.showFormattingMarks,
  );

  const anchors = el.querySelectorAll('a[href]');
  anchors.forEach((anchor) => {
    const pendingTooltip = runContext.pendingTooltips.get(anchor as HTMLElement);
    if (pendingTooltip) {
      applyTooltipAccessibility(anchor as HTMLAnchorElement, pendingTooltip, runContext);
      runContext.pendingTooltips.delete(anchor as HTMLElement);
    }
  });

  if (!useSegmentPositioning && !line.inlineBoxes?.length && !lineContainsLineExpandingImage) {
    groupTrackedDeletionBands(el);
  }

  return el;
}

type RunRenderBranchParams = {
  line: import('@superdoc/contracts').Line;
  context: import('../renderer.js').FragmentRenderContext;
  el: HTMLElement;
  styleId?: string;
  runContext: RenderLineParams['runContext'];
  trackedConfig: ReturnType<RenderLineParams['runContext']['resolveTrackedChangesConfig']>;
  lineContainsLineExpandingImage: boolean;
  useTextBaselineBoxes: boolean;
};

function* renderExplicitlyPositionedRuns({
  block,
  line,
  context,
  el,
  lineTextStartOffsetPx,
  spacingPerSpace,
  styleId,
  runContext,
  trackedConfig,
  lineContainsLineExpandingImage,
  useTextBaselineBoxes,
  useLineUnderlineOverlay,
  underlineSpanCollector,
}: RunRenderBranchParams & {
  block: ParagraphBlock;
  lineTextStartOffsetPx: number;
  spacingPerSpace: number;
  useLineUnderlineOverlay: boolean;
  underlineSpanCollector?: UnderlineOverlaySpan[];
}): RenderWork<void> {
  const indentOffset = lineTextStartOffsetPx;
  let cumulativeX = 0;
  const visibleRunStarts: number[] = [];
  let visibleOffset = 0;
  for (const run of block.runs) {
    visibleRunStarts.push(visibleOffset);
    visibleOffset += isTextRun(run) ? run.text.length : 1;
  }
  const lineVisibleStart = (visibleRunStarts[line.fromRun] ?? 0) + line.fromChar;

  const segments = line.segments!;
  const segmentsByRun = new Map<number, LineSegment[]>();
  segments.forEach((segment) => {
    const list = segmentsByRun.get(segment.runIndex);
    if (list) {
      list.push(segment);
    } else {
      segmentsByRun.set(segment.runIndex, [segment]);
    }
  });

  const findImmediateNextSegment = (fromRunIndex: number): LineSegment | undefined => {
    for (let nextRunIdx = fromRunIndex + 1; nextRunIdx <= line.toRun; nextRunIdx += 1) {
      const nextRun = block.runs[nextRunIdx];
      if (!nextRun) return undefined;
      const nextSegments = segmentsByRun.get(nextRunIdx);
      if (nextSegments && nextSegments.length > 0) {
        const firstSegment = nextSegments[0];
        if (hasTabBoundaryGeometry(firstSegment)) return firstSegment;
        if (nextSegments.every((segment) => isTransparentVanishedSegment(nextRun, segment))) continue;
        return undefined;
      }
      if (isVanishedTextRun(nextRun)) continue;
      return undefined;
    }
    return undefined;
  };

  let geoSdtWrapper: HTMLElement | null = null;
  let geoSdtId: string | null = null;
  let geoSdtWrapperLeft = 0;
  let geoSdtMaxRight = 0;

  const closeGeoSdtWrapper = () => {
    if (geoSdtWrapper) {
      geoSdtWrapper.style.width = `${geoSdtMaxRight - geoSdtWrapperLeft}px`;
      el.appendChild(geoSdtWrapper);
      geoSdtWrapper = null;
      geoSdtId = null;
    }
  };

  const appendToLineGeo = (elem: HTMLElement, runForSdt: Run, elemLeftPx: number, elemWidthPx: number) => {
    const resolved = runContext.resolveRunSdtId(runForSdt);
    const thisRunSdtId = resolved?.sdtId ?? null;

    if (thisRunSdtId !== geoSdtId) {
      closeGeoSdtWrapper();
    }

    if (resolved) {
      if (!geoSdtWrapper) {
        geoSdtWrapper = runContext.createInlineSdtWrapper(resolved.sdt);
        if (isEmptyInlineSdtPlaceholderRun(runForSdt)) {
          geoSdtWrapper.dataset.empty = 'true';
        }
        geoSdtId = thisRunSdtId;
        geoSdtWrapperLeft = elemLeftPx;
        geoSdtMaxRight = elemLeftPx;
        geoSdtWrapper.style.position = 'absolute';
        geoSdtWrapper.style.left = `${elemLeftPx}px`;
        geoSdtWrapper.style.top = '0px';
        geoSdtWrapper.style.height = `${line.lineHeight}px`;
        geoSdtWrapper.style.padding = '0px';
        geoSdtWrapper.style.borderWidth = '0px';
        geoSdtWrapper.style.lineHeight = `${line.lineHeight}px`;
      }
      if (isImageRun(runForSdt)) {
        geoSdtWrapper.dataset.containsInlineImage = 'true';
      }
      runContext.syncInlineSdtWrapperTypography(geoSdtWrapper, runForSdt);
      geoSdtWrapper.style.lineHeight = `${line.lineHeight}px`;
      elem.style.left = `${elemLeftPx - geoSdtWrapperLeft}px`;
      if (!elem.style.bottom) elem.style.top = '0px';
      geoSdtMaxRight = Math.max(geoSdtMaxRight, elemLeftPx + elemWidthPx);
      runContext.expandSdtWrapperPmRange(geoSdtWrapper, runForSdt.pmStart, runForSdt.pmEnd);
      geoSdtWrapper.appendChild(elem);
    } else {
      el.appendChild(elem);
    }
  };

  for (let runIndex = line.fromRun; runIndex <= line.toRun; runIndex += 1) {
    yield;
    const baseRun = block.runs[runIndex];
    if (!baseRun) continue;

    if (baseRun.kind === 'tab') {
      const immediateNextSegment = findImmediateNextSegment(runIndex);
      const tabSegment = segmentsByRun.get(runIndex)?.[0];
      const tabStartX = tabSegment?.x ?? cumulativeX;
      const coveredByOverlay = useLineUnderlineOverlay && canPaintUnderlineOverlay(baseRun);
      const {
        element: tabEl,
        tabEndX,
        actualTabWidth,
      } = renderPositionedTabRun(
        baseRun,
        line,
        runContext.doc,
        runContext.layoutEpoch,
        tabStartX,
        indentOffset,
        tabSegment ? undefined : immediateNextSegment,
        styleId,
        !coveredByOverlay,
        tabSegment?.width ?? line.tabWidths?.[runIndex],
      );
      runContext.applyTrackedChangeDecorations(tabEl, baseRun, trackedConfig);
      appendToLineGeo(tabEl, baseRun, tabStartX + indentOffset, actualTabWidth);
      if (coveredByOverlay && underlineSpanCollector) {
        appendUnderlineOverlaySpan(
          underlineSpanCollector,
          tabStartX + indentOffset,
          tabStartX + indentOffset + actualTabWidth,
          underlineBorderForRun(baseRun),
        );
      }

      cumulativeX = tabEndX;
      continue;
    }

    if (isImageRun(baseRun)) {
      const elem = renderRun(baseRun, context, runContext, trackedConfig);
      if (elem) {
        if (styleId) {
          elem.setAttribute('styleid', styleId);
        }
        const runSegments = segmentsByRun.get(runIndex);
        const baseSegX = runSegments && runSegments[0]?.x !== undefined ? runSegments[0].x : cumulativeX;
        const segX = baseSegX + indentOffset;
        const segWidth = runSegments?.[0]?.width ?? 0;
        elem.style.position = 'absolute';
        elem.style.left = `${segX}px`;
        if ((baseRun as ImageRun).verticalAlign === 'baseline') {
          const baselineTop = baselineImageTopFromLine(line, (baseRun as ImageRun).height);
          elem.style.top = `${baselineTop}px`;
        }
        appendToLineGeo(elem, baseRun, segX, segWidth);
        cumulativeX = baseSegX + segWidth;
      }
      continue;
    }

    if (isLineBreakRun(baseRun)) {
      continue;
    }

    if (isBreakRun(baseRun)) {
      continue;
    }

    if (isFieldAnnotationRun(baseRun)) {
      const elem = renderRun(baseRun, context, runContext, trackedConfig);
      if (elem) {
        if (styleId) {
          elem.setAttribute('styleid', styleId);
        }
        const runSegments = segmentsByRun.get(runIndex);
        const baseSegX = runSegments && runSegments[0]?.x !== undefined ? runSegments[0].x : cumulativeX;
        const segX = baseSegX + indentOffset;
        const segWidth = (runSegments && runSegments[0]?.width !== undefined ? runSegments[0].width : 0) ?? 0;
        elem.style.position = 'absolute';
        elem.style.left = `${segX}px`;
        appendToLineGeo(elem, baseRun, segX, segWidth);
        cumulativeX = baseSegX + segWidth;
      }
      continue;
    }

    if (isMathRun(baseRun)) {
      const elem = renderRun(baseRun, context, runContext, trackedConfig);
      if (elem) {
        if (styleId) {
          elem.setAttribute('styleid', styleId);
        }
        const runSegments = segmentsByRun.get(runIndex);
        const baseSegX = runSegments && runSegments[0]?.x !== undefined ? runSegments[0].x : cumulativeX;
        const segX = baseSegX + indentOffset;
        const segWidth =
          (runSegments && runSegments[0]?.width !== undefined ? runSegments[0].width : baseRun.width) ?? 0;
        elem.style.position = 'absolute';
        elem.style.left = `${segX}px`;
        appendToLineGeo(elem, baseRun, segX, segWidth);
        cumulativeX = baseSegX + segWidth;
      }
      continue;
    }

    const runSegments = segmentsByRun.get(runIndex);
    if (!runSegments || runSegments.length === 0) {
      if (
        isParagraphMarkDeletionAnchorRun(baseRun) &&
        runContext.showFormattingMarks === true &&
        trackedConfig?.enabled === true &&
        trackedConfig.mode !== 'off'
      ) {
        const elem = renderRun(baseRun, context, runContext, trackedConfig);
        if (elem) {
          if (styleId) {
            elem.setAttribute('styleid', styleId);
          }
          const xPos = cumulativeX + indentOffset;
          elem.style.position = 'absolute';
          elem.style.left = `${xPos}px`;
          appendToLineGeo(elem, baseRun, xPos, 0);
        }
      }
      continue;
    }

    if (isEmptySdtPlaceholderRun(baseRun)) {
      const elem = renderRun(baseRun, context, runContext, trackedConfig);
      if (elem) {
        if (styleId) {
          elem.setAttribute('styleid', styleId);
        }
        const segment = runSegments[0]!;
        const baseX = segment.x !== undefined ? segment.x : cumulativeX;
        const segmentOffset = (visibleRunStarts[segment.runIndex] ?? 0) + segment.fromChar - lineVisibleStart;
        const positionedX = baseX + inlineBoxAdvanceBeforeOffset(line.inlineBoxes, segmentOffset);
        const xPos = positionedX + indentOffset;
        elem.style.position = 'absolute';
        elem.style.left = `${xPos}px`;
        appendToLineGeo(elem, baseRun, xPos, segment.width);
        cumulativeX = baseX + segment.width;
      }
      continue;
    }

    if (!('text' in baseRun)) {
      continue;
    }

    const baseText = baseRun.text ?? '';
    const runPmStart = baseRun.pmStart ?? null;
    const fallbackPmEnd =
      runPmStart != null && baseRun.pmEnd == null ? runPmStart + baseText.length : (baseRun.pmEnd ?? null);
    const coveredByOverlay = useLineUnderlineOverlay && canPaintUnderlineOverlay(baseRun);

    for (const segment of runSegments) {
      yield;
      const segmentText = baseText.slice(segment.fromChar, segment.toChar);
      if (!segmentText) continue;

      const [pmSliceStart, pmSliceEnd] =
        hasZeroWidthMarkerSpan(baseRun) || typeof baseRun.dataAttrs?.['data-v2-ime-preedit'] === 'string'
          ? [baseRun.pmStart, baseRun.pmEnd]
          : [
              runPmStart != null ? runPmStart + segment.fromChar : undefined,
              runPmStart != null ? runPmStart + segment.toChar : (fallbackPmEnd ?? undefined),
            ];
      const segmentOffset = (visibleRunStarts[segment.runIndex] ?? 0) + segment.fromChar - lineVisibleStart;
      const segmentRun = markInlineBoxRun(
        {
          ...baseRun,
          text: segmentText,
          pmStart: pmSliceStart,
          pmEnd: pmSliceEnd,
          ...(coveredByOverlay ? { underline: undefined } : {}),
        },
        segmentOffset,
        segmentOffset + (segment.toChar - segment.fromChar),
      );

      const literalTab = segmentText === '\t' && segment.x !== undefined;
      const elem = literalTab
        ? renderPositionedTabRun(
            { ...segmentRun, kind: 'tab', text: '\t' },
            line,
            runContext.doc,
            runContext.layoutEpoch,
            segment.x!,
            indentOffset,
            undefined,
            styleId,
            !coveredByOverlay,
            segment.width,
          ).element
        : renderRun(segmentRun, context, runContext, trackedConfig);
      if (elem) {
        if (literalTab) runContext.applyTrackedChangeDecorations(elem, segmentRun, trackedConfig);
        if (
          spacingPerSpace !== 0 &&
          typeof segmentRun.horizontalScale === 'number' &&
          Number.isFinite(segmentRun.horizontalScale) &&
          segmentRun.horizontalScale > 0 &&
          segmentRun.horizontalScale !== 1
        ) {
          elem.style.wordSpacing = `${spacingPerSpace / segmentRun.horizontalScale}px`;
        }
        if (coveredByOverlay) {
          elem.style.textDecorationLine = segmentRun.strike ? 'line-through' : 'none';
        }
        if (styleId) {
          elem.setAttribute('styleid', styleId);
        }
        alignNormalTextBesideLineExpandingImage(elem, segmentRun, lineContainsLineExpandingImage, useTextBaselineBoxes);
        const positionedElement = useTextBaselineBoxes
          ? wrapShiftedTextWithBaseBaseline(elem, segmentRun, runContext)
          : elem;
        const baseX = segment.x !== undefined ? segment.x : cumulativeX;
        const positionedX = baseX + inlineBoxAdvanceBeforeOffset(line.inlineBoxes, segmentOffset);
        const xPos = positionedX + indentOffset;

        positionedElement.style.position = 'absolute';
        positionedElement.style.left = `${xPos}px`;
        if (positionedElement !== elem) {
          positionedElement.style.setProperty('--sd-inline-script-strut-line-height', '0');
        }
        if (useTextBaselineBoxes && positionedElement.style.verticalAlign === 'bottom') {
          positionedElement.style.bottom = '0px';
          positionedElement.style.top = 'auto';
        }
        appendToLineGeo(positionedElement, segmentRun, xPos, segment.width);

        const width = segment.width;
        const justifyExtraWidth =
          spacingPerSpace !== 0 && !isVanishedTextRun(baseRun) ? spacingPerSpace * countSpaces(segmentText) : 0;
        const visualWidth = width + justifyExtraWidth;
        if (coveredByOverlay && underlineSpanCollector) {
          appendUnderlineOverlaySpan(underlineSpanCollector, xPos, xPos + visualWidth, underlineBorderForRun(baseRun));
        }
        cumulativeX = baseX + visualWidth;
        if (geoSdtWrapper) {
          geoSdtMaxRight = Math.max(geoSdtMaxRight, xPos + visualWidth);
        }
      }
    }
  }
  closeGeoSdtWrapper();
}

const buildTabWidthByRun = (block: ParagraphBlock, line: import('@superdoc/contracts').Line): Map<Run, number> => {
  const map = new Map<Run, number>();
  const { tabWidths } = line;
  if (!tabWidths) return map;
  for (let i = line.fromRun; i <= line.toRun; i++) {
    const run = block.runs[i];
    const width = tabWidths[i];
    if (run?.kind === 'tab' && width != null) {
      map.set(run, width);
    }
  }
  return map;
};

const TEXT_GROUP_BIDI_GUARD_RE =
  /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}\p{Bidi_Control}]/u;

const separatorRunMarks = (run: TextRun): string => {
  const { text: _text, pmStart: _start, pmEnd: _end, ...marks } = run;
  return JSON.stringify(
    Object.fromEntries(Object.entries({ ...marks, kind: run.kind ?? 'text' }).sort(([a], [b]) => a.localeCompare(b))),
  );
};

const mergeLeadingWhitespaceRuns = (runs: Run[]): Run[] => {
  const merged: Run[] = [];
  let changed = false;
  for (let index = runs.length - 1; index >= 0; index -= 1) {
    const run = runs[index]!;
    const next = merged.at(-1);
    if (
      isTextRun(run) &&
      isWhitespaceOnly(run.text) &&
      next &&
      isTextRun(next) &&
      !run.sdt &&
      !next.sdt &&
      !run.token &&
      !next.token &&
      !run.crossReferenceMetadata &&
      !next.crossReferenceMetadata &&
      !run.seqMetadata &&
      !next.seqMetadata &&
      !run.visualPlaceholder &&
      !next.visualPlaceholder &&
      !run.textEffects &&
      !next.textEffects
    ) {
      const unmapped = run.pmStart == null && run.pmEnd == null && next.pmStart == null && next.pmEnd == null;
      const contiguous =
        run.pmStart != null &&
        run.pmEnd != null &&
        next.pmStart != null &&
        next.pmEnd != null &&
        run.pmEnd === next.pmStart &&
        run.pmEnd - run.pmStart === run.text.length &&
        next.pmEnd - next.pmStart === next.text.length;
      if ((unmapped || contiguous) && separatorRunMarks(run) === separatorRunMarks(next)) {
        merged[merged.length - 1] = { ...next, text: run.text + next.text, pmStart: run.pmStart };
        changed = true;
        continue;
      }
    }
    merged.push(run);
  }
  return changed ? merged.reverse() : runs;
};

const hasUniformTextGroupBaseTypography = (
  runs: Run[],
  showTrackedParagraphMarks: boolean,
  resolvePhysical: ResolvePhysicalFamily = resolvePhysicalFamily,
): boolean => {
  let commonSize: number | undefined;
  let commonFamily: string | undefined;
  let commonFace: string | undefined;
  for (const run of runs) {
    if (!isTextRun(run) || !run.text || run.fontSize <= 0) continue;
    if (
      run.vanish &&
      !(
        showTrackedParagraphMarks &&
        isParagraphMarkDeletionAnchorRun(run) &&
        (run.trackedChange || run.trackedChanges?.length)
      )
    ) {
      continue;
    }
    const size = resolveBaseFontSizeForVerticalText(run.fontSize, run);
    if (!Number.isFinite(size)) return false;
    commonSize ??= size;
    if (Math.abs(size - commonSize) > 0.001) return false;
    const weight = run.bold ? '700' : '400';
    const style = run.italic ? 'italic' : 'normal';
    const family = resolvePhysical(run.fontFamily, { weight, style }).toLowerCase();
    commonFamily ??= family;
    if (family !== commonFamily) return false;
    const face = `${weight}/${style}`;
    commonFace ??= face;
    if (face !== commonFace) return false;
  }
  return true;
};

function* renderInlineRuns({
  block,
  runsForLine,
  line,
  context,
  el,
  styleId,
  runContext,
  trackedConfig,
  lineContainsLineExpandingImage,
  useTextBaselineBoxes,
  useLineUnderlineOverlay,
  tabWidthByRun,
  isRtl,
  spacingPerSpace,
}: RunRenderBranchParams & {
  block: ParagraphBlock;
  runsForLine: Run[];
  useLineUnderlineOverlay: boolean;
  tabWidthByRun: Map<Run, number>;
  isRtl: boolean;
  spacingPerSpace: number;
}): RenderWork<void> {
  if (
    !isRtl &&
    !runsForLine.some((run) => isTextRun(run) && (run.bidi?.rtl || TEXT_GROUP_BIDI_GUARD_RE.test(run.text)))
  ) {
    runsForLine = mergeLeadingWhitespaceRuns(runsForLine);
  }
  const omittedAlignmentSpaces = unmeasuredAlignmentSpaces(block, line, runsForLine);
  let currentInlineSdtWrapper: HTMLElement | null = null;
  let currentInlineSdtId: string | null = null;
  let currentTextGroup: HTMLElement | null = null;
  const useNativeTextGroups =
    useTextBaselineBoxes &&
    !isRtl &&
    !runsForLine.some((run) => isTextRun(run) && (run.bidi?.rtl || TEXT_GROUP_BIDI_GUARD_RE.test(run.text)));
  const segmentsByRun = new Map<number, LineSegment[]>();
  line.segments?.forEach((segment) => {
    const segments = segmentsByRun.get(segment.runIndex);
    if (segments) segments.push(segment);
    else segmentsByRun.set(segment.runIndex, [segment]);
  });

  const closeCurrentWrapper = () => {
    currentTextGroup = null;
    if (currentInlineSdtWrapper) {
      el.appendChild(currentInlineSdtWrapper);
      currentInlineSdtWrapper = null;
      currentInlineSdtId = null;
    }
  };

  for (const run of runsForLine) {
    yield;
    if (!isTextRun(run)) currentTextGroup = null;
    const resolved = runContext.resolveRunSdtId(run);
    const runSdtId = resolved?.sdtId ?? null;

    if (runSdtId !== currentInlineSdtId) {
      closeCurrentWrapper();
    }

    const suppressUnderline = useLineUnderlineOverlay && canPaintUnderlineOverlay(run);
    const runForRender = suppressUnderline ? cloneRunWithoutUnderline(run) : run;

    const elem =
      run.kind === 'tab'
        ? renderInlineTabRun(
            runForRender as Extract<Run, { kind: 'tab' }>,
            line,
            runContext.doc,
            runContext.layoutEpoch,
            styleId,
            !suppressUnderline,
            tabWidthByRun.get(run as Extract<Run, { kind: 'tab' }>),
          )
        : renderRun(runForRender, context, runContext, trackedConfig);

    if (elem) {
      const omittedSpaces = omittedAlignmentSpaces?.get(run);
      if (omittedSpaces && isTextRun(run)) {
        preserveUnmeasuredAlignmentSpaces(elem, run, omittedSpaces, runContext.showFormattingMarks);
      }
      if (run.kind === 'tab') runContext.applyTrackedChangeDecorations(elem, run, trackedConfig);
      if (suppressUnderline && run.kind !== 'tab') {
        elem.style.textDecorationLine = 'strike' in runForRender && runForRender.strike ? 'line-through' : 'none';
      }
      if (styleId) {
        elem.setAttribute('styleid', styleId);
      }
      if (!useNativeTextGroups) {
        alignNormalTextBesideLineExpandingImage(
          elem,
          runForRender,
          lineContainsLineExpandingImage,
          useTextBaselineBoxes,
        );
      }
      const alignedElement =
        !useNativeTextGroups && useTextBaselineBoxes
          ? wrapShiftedTextWithBaseBaseline(elem, runForRender, runContext)
          : elem;
      const measuredAdvance =
        isRtl &&
        isTextRun(run) &&
        typeof run.horizontalScale === 'number' &&
        Number.isFinite(run.horizontalScale) &&
        run.horizontalScale >= 0 &&
        run.horizontalScale !== 1
          ? measuredInlineTextAdvance(run, block, line, segmentsByRun, spacingPerSpace)
          : null;
      if (measuredAdvance != null) {
        elem.style.transformOrigin = 'right center';
      }
      const inlineElement =
        measuredAdvance == null
          ? alignedElement
          : wrapScaledRtlRunWithMeasuredAdvance(alignedElement, measuredAdvance, runContext.doc);

      if (resolved) {
        if (!currentInlineSdtWrapper) {
          currentInlineSdtWrapper = runContext.createInlineSdtWrapper(resolved.sdt);
          if (isEmptyInlineSdtPlaceholderRun(run)) {
            currentInlineSdtWrapper.dataset.empty = 'true';
          }
          runContext.syncInlineSdtWrapperTypography(currentInlineSdtWrapper, run);
          currentInlineSdtId = runSdtId;
        }
        if (isImageRun(run)) {
          currentInlineSdtWrapper.dataset.containsInlineImage = 'true';
        }
        runContext.expandSdtWrapperPmRange(currentInlineSdtWrapper, run.pmStart, run.pmEnd);
      }
      const parent = currentInlineSdtWrapper ?? el;
      if (useNativeTextGroups && isTextRun(run) && !elem.hasAttribute(PAGE_BREAK_DELETION_ANCHOR_ATTR)) {
        if (!currentTextGroup) {
          currentTextGroup = runContext.doc.createElement('span');
          currentTextGroup.classList.add('superdoc-inline-text-group');
          currentTextGroup.style.display = 'inline-block';
          currentTextGroup.style.verticalAlign = 'bottom';
          currentTextGroup.style.fontSize = '0px';
          currentTextGroup.style.lineHeight = 'normal';
          parent.appendChild(currentTextGroup);
        }
        if (!currentTextGroup.style.getPropertyValue('--sd-inline-text-base-size') && elem.style.fontSize !== '0px') {
          currentTextGroup.style.setProperty(
            '--sd-inline-text-base-size',
            `${resolveBaseFontSizeForVerticalText(run.fontSize, run)}px`,
          );
          currentTextGroup.style.fontFamily = elem.style.fontFamily;
          currentTextGroup.style.fontWeight = elem.style.fontWeight || 'normal';
          currentTextGroup.style.fontStyle = elem.style.fontStyle || 'normal';
        }
        elem.style.lineHeight = '0';
        const shift = /^(-?\d+(?:\.\d+)?)(px|pt)$/.exec(elem.style.verticalAlign);
        if (shift) {
          elem.style.position = 'relative';
          elem.style.top = `${-Number(shift[1])}${shift[2]}`;
          elem.style.verticalAlign = 'baseline';
        }
        currentTextGroup.appendChild(inlineElement);
      } else {
        parent.appendChild(inlineElement);
      }
    }
  }

  closeCurrentWrapper();
}

export const renderLine = (params: RenderLineParams): HTMLElement => completeRenderWork(renderLineWork(params));
