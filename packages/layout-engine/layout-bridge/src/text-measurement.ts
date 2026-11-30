import {
  createLayoutMeasurementContext,
  getLayoutMeasurementFontGeneration,
  type LayoutMeasurementContext,
} from './measurement-environment.js';
import type { FlowBlock, Line, Run, TabRun } from '@superdoc/contracts';
import {
  interCharacterJustifyAdvanceBeforeOffset,
  isBodyNoteReferenceRun,
  getParagraphInlineDirection,
  normalizeBaselineShift,
  sliceRunsForLine,
} from '@superdoc/contracts';
import { DEFAULT_FONT_MEASURE_CONTEXT, type FaceKey, type FontMeasureContext } from '@superdoc/font-system';
import { countSpaces, getJustifyAdjustment } from './line-justify-adjustment.js';

let measurementCtx: LayoutMeasurementContext | null = null;
let measurementFontGeneration = -1;

const TAB_CHAR_LENGTH = 1;
const FOOTNOTE_MARKER_DATA_ATTR = 'data-sd-footnote-number';

const getRunDataAttrs = (run: Run | undefined): Record<string, string> | undefined => {
  if (!run || !('dataAttrs' in run)) {
    return undefined;
  }
  return run.dataAttrs;
};

const getRunCharacterLength = (run: Run | undefined): number => {
  if (!run) return 0;
  if (isTabRun(run)) return TAB_CHAR_LENGTH;
  if (run.kind === 'image' || run.kind === 'math') return 1;
  if ('src' in run || run.kind === 'lineBreak' || run.kind === 'break' || run.kind === 'fieldAnnotation') {
    return 0;
  }
  return run.text?.length ?? 0;
};

const sliceCaretRunsForLine = (block: FlowBlock, line: Line): Run[] =>
  sliceRunsForLine(block, line).filter(
    (run) =>
      run.kind !== 'image' ||
      !line.segments ||
      (block.kind === 'paragraph' &&
        line.segments.some((segment) => block.runs[segment.runIndex] === run && segment.toChar > segment.fromChar)),
  );

const caretRunCharacterLength = (block: FlowBlock, line: Line, runIndex: number): number => {
  const run = block.kind === 'paragraph' ? block.runs[runIndex] : undefined;
  if (
    run?.kind === 'image' &&
    line.segments &&
    !line.segments.some((segment) => segment.runIndex === runIndex && segment.toChar > segment.fromChar)
  )
    return 0;
  return getRunCharacterLength(run);
};

const isVisualOnlyRun = (run: Run | undefined): boolean => {
  return getRunDataAttrs(run)?.[FOOTNOTE_MARKER_DATA_ATTR] === 'true';
};

const isVanishedRun = (run: Run | undefined): boolean => {
  return !!run && 'vanish' in run && run.vanish === true;
};

const isTabRun = (run: Run): run is TabRun => run?.kind === 'tab';

const faceOf = (run: { bold?: boolean; italic?: boolean }): FaceKey => ({
  weight: run.bold ? '700' : '400',
  style: run.italic ? 'italic' : 'normal',
});

const isWordChar = (char: string): boolean => {
  if (!char) return false;
  const code = char.charCodeAt(0);
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || char === "'";
};

const capitalizeText = (text: string): string => {
  if (!text) return text;
  let result = '';
  for (let i = 0; i < text.length; i += 1) {
    const prevChar = i > 0 ? text[i - 1] : '';
    const ch = text[i];
    result += isWordChar(ch) && !isWordChar(prevChar) ? ch.toUpperCase() : ch;
  }
  return result;
};

const applyTextTransform = (
  text: string,
  transform: 'uppercase' | 'lowercase' | 'capitalize' | 'none' | undefined,
): string => {
  if (!text || !transform || transform === 'none') return text;
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform === 'capitalize') return capitalizeText(text);
  return text;
};

function getMeasurementContext(): LayoutMeasurementContext | null {
  const generation = getLayoutMeasurementFontGeneration();
  if (generation !== measurementFontGeneration) {
    measurementCtx = null;
    measurementFontGeneration = generation;
  }
  return (measurementCtx ??= createLayoutMeasurementContext());
}

/**
 * Generates a CSS font string from a run's formatting properties.
 *
 * @param run - The text or tab run to generate font string for
 * @returns CSS font string (e.g., "italic bold 16px Arial")
 */
export function getRunFontString(run: Run, fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT): string {
  if (
    run.kind === 'tab' ||
    run.kind === 'lineBreak' ||
    run.kind === 'break' ||
    run.kind === 'fieldAnnotation' ||
    run.kind === 'math' ||
    'src' in run
  ) {
    return 'normal normal 16px Arial';
  }

  const style = run.italic ? 'italic' : 'normal';
  const weight = run.bold ? 'bold' : 'normal';
  const fontSize = run.fontSize ?? 16;
  const fontFamily = fontContext.resolvePhysical(run.fontFamily ?? 'Arial', faceOf(run));
  const variant = run.smallCaps ? ' small-caps' : '';
  return `${style} ${weight}${variant} ${fontSize}px ${fontFamily}`;
}

/** Native caret text box for inline-image paragraphs, including wrapped text lines. */
export function measureInlineImageCaretTextBox(
  block: FlowBlock,
  line: Line,
  charOffset: number,
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
  measurementContext?: LayoutMeasurementContext,
): { ascent: number; height: number; bottomAligned: boolean; bottomInset: number } | null {
  if (block.kind !== 'paragraph' || !block.runs.some((run) => run.kind === 'image')) return null;
  const expandsLine = line.segments?.some((segment) => {
    if (segment.toChar <= segment.fromChar) return false;
    const run = block.runs[segment.runIndex];
    if (run?.kind !== 'image') return false;
    const alignment =
      run.verticalAlign ??
      line.inlineImageAlignments?.find((entry) => entry.runIndex === segment.runIndex)?.verticalAlign;
    return (
      (alignment == null || alignment === 'top') &&
      run.height + (run.distTop ?? 0) + (run.distBottom ?? 0) >= line.lineHeight - 0.5
    );
  });
  const runs = sliceCaretRunsForLine(block, line);
  let cursor = 0;
  let selectedRun: Run | undefined;
  for (const run of runs) {
    const length = getRunCharacterLength(run);
    if (
      'text' in run &&
      (run.kind === 'text' || run.kind === undefined) &&
      charOffset >= cursor &&
      charOffset <= cursor + length
    )
      selectedRun = run;
    cursor += length;
  }
  if (
    !selectedRun ||
    !('text' in selectedRun) ||
    normalizeBaselineShift(selectedRun.baselineShift) != null ||
    selectedRun.vertAlign != null ||
    selectedRun.vanish
  )
    return null;
  const ctx = measurementContext ?? getMeasurementContext();
  if (!ctx) return null;
  ctx.font = getRunFontString(selectedRun, fontContext);
  const metrics = ctx.measureText('M');
  const native = metrics as TextMetrics &
    Partial<{
      normalLineHeight: number;
      normalLineBaseline: number;
      nativeTextBoxAscent: number;
      nativeTextBoxDescent: number;
    }>;
  const hasNativeBox = [
    native.normalLineHeight,
    native.normalLineBaseline,
    native.nativeTextBoxAscent,
    native.nativeTextBoxDescent,
  ].every((value) => Number.isFinite(value));
  const ascent = hasNativeBox ? native.nativeTextBoxAscent! : metrics.fontBoundingBoxAscent;
  const height = hasNativeBox
    ? native.nativeTextBoxAscent! + native.nativeTextBoxDescent!
    : metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
  const nativeGroup =
    expandsLine &&
    !line.inlineBoxes?.length &&
    getParagraphInlineDirection(block.attrs) !== 'rtl' &&
    !line.segments?.some((segment) => segment.x !== undefined) &&
    runs.every(
      (run) =>
        !('text' in run) ||
        !run.text ||
        run.vanish ||
        ((run.kind === 'text' || run.kind === undefined) &&
          !run.textEffects?.reflection &&
          !run.bidi?.rtl &&
          !/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}\p{Bidi_Control}]/u.test(
            run.text,
          ) &&
          normalizeBaselineShift(run.baselineShift) == null &&
          run.vertAlign == null &&
          (run.horizontalScale == null || run.horizontalScale === 1) &&
          getRunFontString(run, fontContext) === getRunFontString(selectedRun, fontContext)),
    );
  const bottomInset =
    hasNativeBox && nativeGroup
      ? native.normalLineHeight! - native.normalLineBaseline! - native.nativeTextBoxDescent!
      : 0;
  return Number.isFinite(height) && height > 0 && Number.isFinite(ascent)
    ? { ascent, height, bottomAligned: expandsLine === true, bottomInset }
    : null;
}

const normalizeJustifiedCaretLine = (
  block: FlowBlock,
  line: Line,
  charOffset: number,
  availableWidthOverride?: number,
  alignmentOverride?: string,
): { line: Line; charOffset: number } => {
  if (
    block.kind !== 'paragraph' ||
    line.segments?.some(
      (segment) =>
        segment.x !== undefined ||
        (segment.toChar > segment.fromChar && block.runs[segment.runIndex]?.kind === 'image'),
    )
  )
    return { line, charOffset };
  const justify = getJustifyAdjustment({ block, line, availableWidthOverride, alignmentOverride });
  if (justify.totalSpaces === 0 && justify.interCharacterBoundaries.length === 0) return { line, charOffset };
  const runs = sliceCaretRunsForLine(block, line);
  const lastSegment = line.segments?.at(-1);
  const sourceSpaces = runs.reduce(
    (sum, run) => sum + (!isVanishedRun(run) && 'text' in run ? countSpaces(run.text ?? '') : 0),
    0,
  );
  if (
    lastSegment?.runIndex === line.toRun &&
    lastSegment.toChar === line.toChar &&
    (line.spaceCount == null || line.spaceCount === sourceSpaces)
  )
    return { line, charOffset };
  if (!runs.some((run) => (run.kind === 'text' || run.kind === undefined) && 'text' in run && run.text?.trim()))
    return { line, charOffset };

  let trailingSpaces = 0;
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const run = runs[i];
    if ((run.kind !== 'text' && run.kind !== undefined) || !('text' in run)) break;
    const text = run.text ?? '';
    const count = / +$/.exec(text)?.[0].length ?? 0;
    trailingSpaces += count;
    if (count < text.length) break;
  }
  if (trailingSpaces === 0) return { line, charOffset };

  let toRun = line.toRun;
  let toChar = line.toChar;
  let remaining = trailingSpaces;
  while (remaining > 0) {
    const length = toChar - (toRun === line.fromRun ? line.fromChar : 0);
    if (remaining < length) {
      toChar -= remaining;
      break;
    }
    remaining -= length;
    toRun -= 1;
    toChar = getRunCharacterLength(block.runs[toRun]);
  }
  const charsInLine = runs.reduce((sum, run) => sum + getRunCharacterLength(run), 0);
  return { line: { ...line, toRun, toChar }, charOffset: Math.min(charOffset, charsInLine - trailingSpaces) };
};

function measureCharacterXWithoutInlineBoxes(
  block: FlowBlock,
  line: Line,
  charOffset: number,
  availableWidthOverride?: number,
  alignmentOverride?: string,
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
): number {
  const ctx = getMeasurementContext();
  const availableWidth = availableWidthOverride ?? line.maxWidth ?? line.width;
  const explicitSegmentCount =
    line.segments?.reduce((count, segment) => count + (segment.x !== undefined ? 1 : 0), 0) ?? 0;
  const justify = getJustifyAdjustment({
    block,
    line,
    availableWidthOverride: availableWidth,
    alignmentOverride,
    skipJustifyOverride: explicitSegmentCount > 1,
  });
  const alignment = alignmentOverride ?? (block.kind === 'paragraph' ? block.attrs?.alignment : undefined);
  const renderedLineWidth =
    alignment === 'justify' && (justify.extraPerSpace !== 0 || justify.interCharacterSpacing !== 0)
      ? availableWidth
      : line.width;
  const hasExplicitPositioning = explicitSegmentCount > 0;
  const alignmentOffset =
    !hasExplicitPositioning && alignment === 'center'
      ? Math.max(0, (availableWidth - renderedLineWidth) / 2)
      : !hasExplicitPositioning && alignment === 'right'
        ? Math.max(0, availableWidth - renderedLineWidth)
        : 0;

  const hasMeasuredImage =
    block.kind === 'paragraph' &&
    line.segments?.some(
      (segment) => segment.toChar > segment.fromChar && block.runs[segment.runIndex]?.kind === 'image',
    );
  if ((hasExplicitPositioning || hasMeasuredImage) && line.segments && ctx) {
    const naturalX = measureCharacterXSegmentBased(
      block,
      line,
      charOffset,
      ctx,
      fontContext,
      hasMeasuredImage === true,
    );
    let sourceRun = line.fromRun;
    let sourceRunStart = -line.fromChar;
    let spaces = 0;
    for (const segment of line.segments) {
      while (block.kind === 'paragraph' && sourceRun < segment.runIndex) {
        sourceRunStart += caretRunCharacterLength(block, line, sourceRun++);
      }
      const segmentStart = sourceRunStart + segment.fromChar;
      const length = segment.toChar - segment.fromChar;
      const run = block.kind === 'paragraph' ? block.runs[segment.runIndex] : undefined;
      if (run && !isTabRun(run) && !isVanishedRun(run) && 'text' in run && run.text) {
        spaces += countSpaces(
          run.text.slice(segment.fromChar, segment.fromChar + Math.max(0, Math.min(length, charOffset - segmentStart))),
        );
      }
      if (segmentStart + length >= charOffset) break;
    }
    return (
      alignmentOffset +
      naturalX +
      justify.extraPerSpace * spaces +
      interCharacterJustifyAdvanceBeforeOffset(
        justify.interCharacterBoundaries,
        charOffset,
        justify.interCharacterSpacing,
      )
    );
  }

  if (!ctx) {
    const runs = sliceCaretRunsForLine(block, line);
    const charsInLine = Math.max(
      1,
      runs.reduce((sum, run) => {
        if (isTabRun(run)) return sum + TAB_CHAR_LENGTH;
        if (run.kind === 'math') return sum + 1;
        if ('src' in run || run.kind === 'lineBreak' || run.kind === 'break' || run.kind === 'fieldAnnotation')
          return sum;
        return sum + (run.text ?? '').length;
      }, 0),
    );
    return (charOffset / charsInLine) * renderedLineWidth;
  }

  const runs = sliceCaretRunsForLine(block, line);
  let currentX = 0;
  let currentCharOffset = 0;
  let nextTabRunIndex = line.fromRun;
  let nextImageRunIndex = line.fromRun;

  for (const run of runs) {
    if (run.kind === 'image' || run.kind === 'math') {
      const runIndex = block.kind === 'paragraph' ? block.runs.indexOf(run, nextImageRunIndex) : -1;
      nextImageRunIndex = runIndex + 1;
      const imageWidth =
        line.segments?.find((segment) => segment.runIndex === runIndex)?.width ??
        (run.kind === 'image' ? run.width + (run.distLeft ?? 0) + (run.distRight ?? 0) : 0);
      if (currentCharOffset + 1 >= charOffset) {
        return (
          alignmentOffset +
          currentX +
          (charOffset > currentCharOffset ? imageWidth : 0) +
          interCharacterJustifyAdvanceBeforeOffset(
            justify.interCharacterBoundaries,
            charOffset,
            justify.interCharacterSpacing,
          )
        );
      }
      currentX += imageWidth;
      currentCharOffset += 1;
      continue;
    }
    if (isTabRun(run)) {
      const sourceRunIndex = block.kind === 'paragraph' ? block.runs.indexOf(run, nextTabRunIndex) : -1;
      nextTabRunIndex = sourceRunIndex + 1;
      const runLength = TAB_CHAR_LENGTH;
      const tabWidth = line.tabWidths?.[sourceRunIndex] ?? run.width ?? 0;
      if (currentCharOffset + runLength >= charOffset) {
        const offsetInRun = charOffset - currentCharOffset;
        return currentX + (offsetInRun <= 0 ? 0 : tabWidth);
      }
      currentX += tabWidth;
      currentCharOffset += runLength;
      continue;
    }

    const text =
      'src' in run || run.kind === 'lineBreak' || run.kind === 'break' || run.kind === 'fieldAnnotation'
        ? ''
        : (run.text ?? '');
    const runLength = text.length;
    if (isVanishedRun(run)) {
      if (currentCharOffset + runLength >= charOffset) {
        return alignmentOffset + currentX;
      }
      currentCharOffset += runLength;
      continue;
    }

    const transform =
      isTabRun(run) ||
      'src' in run ||
      run.kind === 'lineBreak' ||
      run.kind === 'break' ||
      run.kind === 'fieldAnnotation'
        ? undefined
        : run.textTransform;
    const displayText = applyTextTransform(text, transform);

    if (currentCharOffset + runLength >= charOffset) {
      const offsetInRun = charOffset - currentCharOffset;
      const runFont = getRunFontString(run, fontContext);
      ctx.font = runFont;

      const measuredWidth = memoizedCaretWidth(ctx, runFont, displayText, offsetInRun);
      const spacingWidth = computeLetterSpacingWidth(run, offsetInRun, runLength);
      const horizontalScale = getHorizontalScale(run);
      const spacesInPortion = justify.extraPerSpace !== 0 ? countSpaces(text.slice(0, offsetInRun)) : 0;
      const lineOffset = currentCharOffset + offsetInRun;
      return (
        alignmentOffset +
        currentX +
        (measuredWidth + spacingWidth) * horizontalScale +
        justify.extraPerSpace * spacesInPortion +
        interCharacterJustifyAdvanceBeforeOffset(
          justify.interCharacterBoundaries,
          lineOffset,
          justify.interCharacterSpacing,
        )
      );
    }

    const wholeRunFont = getRunFontString(run, fontContext);
    ctx.font = wholeRunFont;
    const wholeRunWidth = memoizedCaretWidth(ctx, wholeRunFont, displayText, displayText.length);
    const runLetterSpacing = computeLetterSpacingWidth(run, runLength, runLength);
    const spacesInRun = justify.extraPerSpace !== 0 ? countSpaces(text) : 0;
    currentX += (wholeRunWidth + runLetterSpacing) * getHorizontalScale(run) + justify.extraPerSpace * spacesInRun;

    currentCharOffset += runLength;
  }

  return (
    alignmentOffset +
    currentX +
    interCharacterJustifyAdvanceBeforeOffset(
      justify.interCharacterBoundaries,
      currentCharOffset,
      justify.interCharacterSpacing,
    )
  );
}

const inlineBoxAdvanceAtOffset = (line: Line, charOffset: number): number =>
  (line.inlineBoxes ?? []).reduce((advance, box) => {
    if (charOffset >= box.from) {
      advance += box.style.paddingInlineStart + box.style.borderWidth + (box.startsRange ? box.style.gapBefore : 0);
    }
    if (charOffset >= box.to) {
      advance += box.style.paddingInlineEnd + box.style.borderWidth + (box.endsRange ? box.style.gapAfter : 0);
    }
    return advance;
  }, 0);

const inlineBoxTextX = (block: FlowBlock, line: Line, charOffset: number): number | undefined => {
  if (block.kind !== 'paragraph' || !line.inlineBoxes?.length || !line.segments?.length) return undefined;

  const runStarts: number[] = [];
  let paragraphOffset = 0;
  for (const run of block.runs) {
    runStarts.push(paragraphOffset);
    paragraphOffset += getRunCharacterLength(run);
  }

  const lineStart = (runStarts[line.fromRun] ?? 0) + line.fromChar;
  const target = lineStart + charOffset;
  let x = 0;
  for (const segment of line.segments) {
    const segmentX = segment.x ?? x;
    const segmentStart = (runStarts[segment.runIndex] ?? 0) + segment.fromChar;
    const segmentEnd = (runStarts[segment.runIndex] ?? 0) + segment.toChar;
    if (target >= segmentEnd) {
      x = segmentX + segment.width;
      continue;
    }
    if (target > segmentStart && segmentEnd > segmentStart) {
      x = segmentX + segment.width * ((target - segmentStart) / (segmentEnd - segmentStart));
    } else if (target === segmentStart) {
      x = segmentX;
    }
    break;
  }
  return x;
};

export function measureCharacterX(
  block: FlowBlock,
  line: Line,
  charOffset: number,
  availableWidthOverride?: number,
  alignmentOverride?: string,
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
): number {
  const sourceCharOffset = charOffset;
  ({ line, charOffset } = normalizeJustifiedCaretLine(
    block,
    line,
    charOffset,
    availableWidthOverride,
    alignmentOverride,
  ));
  const measuredTextX = measureCharacterXWithoutInlineBoxes(
    block,
    line,
    charOffset,
    availableWidthOverride,
    alignmentOverride,
    fontContext,
  );
  const inlineTextX = inlineBoxTextX(block, line, charOffset);
  const textX =
    inlineTextX === undefined
      ? measuredTextX
      : inlineTextX +
        measuredTextX -
        measureCharacterXWithoutInlineBoxes(block, line, charOffset, line.width, 'left', fontContext);
  return textX + inlineBoxAdvanceAtOffset(line, sourceCharOffset);
}

function measureCharacterXSegmentBased(
  block: FlowBlock,
  line: Line,
  charOffset: number,
  ctx: LayoutMeasurementContext,
  fontContext: FontMeasureContext,
  measuredImageBoundaries = false,
): number {
  if (block.kind !== 'paragraph' || !line.segments) return 0;

  let sourceRun = line.fromRun;
  let sourceRunStart = -line.fromChar;

  for (const segment of line.segments) {
    const run = block.runs[segment.runIndex];
    if (!run) continue;
    while (sourceRun < segment.runIndex) {
      sourceRunStart += caretRunCharacterLength(block, line, sourceRun++);
    }

    const segmentChars = segment.toChar - segment.fromChar;
    const segmentStart = sourceRunStart + segment.fromChar;

    if (segmentStart + segmentChars >= charOffset) {
      const offsetInSegment = Math.max(0, charOffset - segmentStart);

      let segmentBaseX = segment.x;

      if (segmentBaseX === undefined) {
        segmentBaseX = 0;
        for (const prevSeg of line.segments) {
          if (prevSeg === segment) break;
          const prevRun = block.runs[prevSeg.runIndex];
          if (!prevRun) continue;

          if (prevSeg.x !== undefined) {
            segmentBaseX = prevSeg.x + (prevSeg.width ?? 0);
          } else {
            segmentBaseX += prevSeg.width ?? 0;
          }
        }
      }

      if (isTabRun(run) || ('text' in run && run.text?.slice(segment.fromChar, segment.toChar) === '\t')) {
        return segmentBaseX + (offsetInSegment > 0 ? (segment.width ?? 0) : 0);
      }

      if (
        'src' in run ||
        run.kind === 'lineBreak' ||
        run.kind === 'break' ||
        run.kind === 'fieldAnnotation' ||
        run.kind === 'math'
      ) {
        return (
          segmentBaseX +
          ((run.kind === 'math' ? offsetInSegment > 0 : offsetInSegment >= segmentChars) ? (segment.width ?? 0) : 0)
        );
      }

      if (isVanishedRun(run)) {
        return segmentBaseX;
      }

      if (measuredImageBoundaries && offsetInSegment === segmentChars) {
        return segmentBaseX + segment.width;
      }
      const text = run.text ?? '';
      const transform = 'textTransform' in run ? run.textTransform : undefined;
      const displayText = applyTextTransform(text, transform);
      const displaySegmentText = displayText.slice(segment.fromChar, segment.toChar);

      const segmentFont = getRunFontString(run, fontContext);
      ctx.font = segmentFont;
      const segmentPrefixWidth = memoizedCaretWidth(ctx, segmentFont, displaySegmentText, offsetInSegment);
      const spacingWidth = computeLetterSpacingWidth(run, offsetInSegment, segmentChars);

      return segmentBaseX + (segmentPrefixWidth + spacingWidth) * getHorizontalScale(run);
    }
  }

  const lastSegment = line.segments.at(-1);
  if (lastSegment && line.spaceCount != null) {
    let omittedTail = '';
    for (let runIndex = lastSegment.runIndex; runIndex <= line.toRun; runIndex += 1) {
      const run = block.runs[runIndex];
      if ((run.kind != null && run.kind !== 'text') || typeof run.text !== 'string') return line.width;
      const fromChar = runIndex === lastSegment.runIndex ? lastSegment.toChar : 0;
      const toChar = runIndex === line.toRun ? line.toChar : run.text.length;
      omittedTail += run.text.slice(fromChar, toChar);
    }
    if (/^ +$/.test(omittedTail)) {
      return line.segments.reduce((edge, segment) => (segment.x ?? edge) + segment.width, 0);
    }
  }

  return line.width;
}

/**
 * Convert a character offset within a line back to a ProseMirror position.
 *
 * This function is the inverse of finding a character offset from a PM position.
 * It accounts for PM position gaps that can occur between runs due to wrapper nodes
 * (e.g., inline formatting marks, link nodes) that don't correspond to visible characters.
 *
 * Algorithm:
 * 1. Iterate through runs in the line, tracking cumulative character offset
 * 2. For each run, determine its character length (accounting for tabs as 1 character)
 * 3. When the target charOffset falls within a run:
 *    - Calculate the offset within that run
 *    - Add to the run's pmStart to get the final PM position
 * 4. If charOffset exceeds all runs, return the last known PM position
 *
 * Edge Cases:
 * - **Character offset beyond line bounds**: Returns the last PM position in the line (clamped to end)
 * - **Negative character offset**: Clamped to 0, returns fallbackPmStart
 * - **Runs with missing PM data**: Falls back to fallbackPmStart + charOffset calculation
 * - **Non-paragraph blocks**: Returns fallbackPmStart + charOffset (simple arithmetic fallback)
 * - **Empty runs**: Skipped during iteration, don't contribute to character count
 * - **Tab runs**: Counted as 1 character regardless of visual width
 *
 * @param block - The paragraph block containing the line
 * @param line - The line to map within
 * @param charOffset - Character offset from start of line (0-based)
 * @param fallbackPmStart - PM position to use when run PM data is missing or invalid
 * @returns ProseMirror position corresponding to the character offset
 *
 * @example
 * ```typescript
 * // Line with runs: "Hello" (PM 0-5) + "World" (PM 7-12), gap at 5-7
 * const block = { kind: 'paragraph', runs: [...] };
 * const line = { fromRun: 0, toRun: 1, ... };
 *
 * // Character 3 maps to PM position 3 (within "Hello")
 * charOffsetToPm(block, line, 3, 0); // returns 3
 *
 * // Character 7 maps to PM position 9 (within "World", accounting for gap)
 * charOffsetToPm(block, line, 7, 0); // returns 9
 * ```
 */
export function charOffsetToPm(block: FlowBlock, line: Line, charOffset: number, fallbackPmStart: number): number {
  if (!Number.isFinite(charOffset) || !Number.isFinite(fallbackPmStart)) {
    console.warn('[charOffsetToPm] Invalid input:', { charOffset, fallbackPmStart });
    return fallbackPmStart;
  }

  const safeCharOffset = Math.max(0, charOffset);

  if (block.kind !== 'paragraph') {
    return fallbackPmStart + safeCharOffset;
  }

  const runs = sliceCaretRunsForLine(block, line);
  let cursor = 0;
  let lastPm = fallbackPmStart;

  for (let runIndex = 0; runIndex < runs.length; runIndex += 1) {
    const run = runs[runIndex];
    const runLength = getRunCharacterLength(run);
    const runPmStart = resolveRunPmStart(run, runLength);
    const runPmEnd = resolveRunPmEnd(run, runLength, runPmStart);

    if (runPmStart != null) {
      lastPm = runPmStart;
    }

    if (safeCharOffset <= cursor + runLength) {
      const offsetInRun = Math.max(0, safeCharOffset - cursor);
      if (runPmStart != null) {
        const coordinateLength = isBodyNoteReferenceRun(run)
          ? Math.max(0, (runPmEnd ?? runPmStart + 1) - runPmStart)
          : runLength;
        return runPmStart + Math.min(offsetInRun, coordinateLength);
      }

      if (isVisualOnlyRun(run)) {
        return resolveVisualOnlyRunBoundary(runs, runIndex, offsetInRun, runLength, lastPm);
      }

      return fallbackPmStart + safeCharOffset;
    }

    if (runPmEnd != null) {
      lastPm = runPmEnd;
    }

    cursor += runLength;
  }

  return lastPm;
}

const resolveRunPmStart = (run: Run | undefined, runLength: number): number | null => {
  if (!run) {
    return null;
  }

  if (typeof run.pmStart === 'number') {
    return run.pmStart;
  }

  if (typeof run.pmEnd === 'number') {
    return run.pmEnd - runLength;
  }

  return null;
};

const resolveRunPmEnd = (run: Run | undefined, runLength: number, runPmStart: number | null): number | null => {
  if (!run) {
    return null;
  }

  if (typeof run.pmEnd === 'number') {
    return run.pmEnd;
  }

  if (runPmStart != null) {
    return runPmStart + runLength;
  }

  return null;
};

const findNextPmBoundary = (runs: readonly Run[], startIndex: number, fallbackPm: number): number => {
  for (let runIndex = startIndex; runIndex < runs.length; runIndex += 1) {
    const run = runs[runIndex];
    const runLength = getRunCharacterLength(run);
    const nextPmStart = resolveRunPmStart(run, runLength);
    if (nextPmStart != null) {
      return nextPmStart;
    }

    const nextPmEnd = resolveRunPmEnd(run, runLength, nextPmStart);
    if (nextPmEnd != null) {
      return nextPmEnd;
    }
  }

  return fallbackPm;
};

const resolveVisualOnlyRunBoundary = (
  runs: readonly Run[],
  runIndex: number,
  offsetInRun: number,
  runLength: number,
  previousPmBoundary: number,
): number => {
  const nextPmBoundary = findNextPmBoundary(runs, runIndex + 1, previousPmBoundary);
  if (runLength <= 0 || previousPmBoundary === nextPmBoundary) {
    return previousPmBoundary;
  }

  const midpoint = runLength / 2;
  return offsetInRun < midpoint ? previousPmBoundary : nextPmBoundary;
};

const caretWidthMemoByCtx = new WeakMap<LayoutMeasurementContext, Map<string, Map<number, number>>>();
const CARET_WIDTH_MEMO_MAX_TEXTS = 512;

function memoizedCaretWidth(ctx: LayoutMeasurementContext, fontKey: string, displayText: string, upTo: number): number {
  ctx.fontKerning = 'none';
  let caretWidthMemo = caretWidthMemoByCtx.get(ctx);
  if (!caretWidthMemo) {
    caretWidthMemo = new Map();
    caretWidthMemoByCtx.set(ctx, caretWidthMemo);
  }
  const key = `${fontKey}\u0000${displayText}`;
  let perOffset = caretWidthMemo.get(key);
  if (!perOffset) {
    if (caretWidthMemo.size >= CARET_WIDTH_MEMO_MAX_TEXTS) caretWidthMemo.clear();
    perOffset = new Map();
    caretWidthMemo.set(key, perOffset);
  }
  const hit = perOffset.get(upTo);
  if (hit != null) return hit;
  const boundary = Math.max(0, Math.min(upTo, displayText.length));
  let fullWidth = perOffset.get(displayText.length);
  if (fullWidth == null) {
    fullWidth = ctx.measureText(displayText).width;
    perOffset.set(displayText.length, fullWidth);
  }
  const width =
    boundary === displayText.length ? fullWidth : fullWidth - ctx.measureText(displayText.slice(boundary)).width;
  perOffset.set(upTo, width);
  return width;
}

export function findCharacterAtX(
  block: FlowBlock,
  line: Line,
  x: number,
  pmStart: number,
  availableWidthOverride?: number,
  alignmentOverride?: string,
  fontContext: FontMeasureContext = DEFAULT_FONT_MEASURE_CONTEXT,
): { charOffset: number; pmPosition: number } {
  for (const box of line.inlineBoxes ?? []) {
    const leadingEdge = box.style.paddingInlineStart + box.style.borderWidth;
    const leadingEnd = measureCharacterX(block, line, box.from, availableWidthOverride, alignmentOverride, fontContext);
    if (x >= leadingEnd - leadingEdge && x <= leadingEnd) {
      return { charOffset: box.from, pmPosition: charOffsetToPm(block, line, box.from, pmStart) };
    }
    const trailingEdge = box.style.paddingInlineEnd + box.style.borderWidth;
    const trailingEnd =
      measureCharacterX(block, line, box.to, availableWidthOverride, alignmentOverride, fontContext) -
      (box.endsRange ? box.style.gapAfter : 0);
    if (x >= trailingEnd - trailingEdge && x <= trailingEnd) {
      return { charOffset: box.to, pmPosition: charOffsetToPm(block, line, box.to, pmStart) };
    }
  }

  const maxOffset = lineCharLength(block, line);
  const xAtOffset = (offset: number): number =>
    measureCharacterX(block, line, offset, availableWidthOverride, alignmentOverride, fontContext);
  const charOffset = nearestOffsetToX(x, maxOffset, xAtOffset);
  return { charOffset, pmPosition: charOffsetToPm(block, line, charOffset, pmStart) };
}

function lineCharLength(block: FlowBlock, line: Line): number {
  return sliceCaretRunsForLine(block, line).reduce((length, run) => length + getRunCharacterLength(run), 0);
}

function nearestOffsetToX(x: number, maxOffset: number, xAtOffset: (offset: number) => number): number {
  if (maxOffset <= 0 || x <= xAtOffset(0)) return 0;
  if (x >= xAtOffset(maxOffset)) return maxOffset;

  let lo = 0;
  let hi = maxOffset;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (xAtOffset(mid) <= x) lo = mid;
    else hi = mid - 1;
  }
  const upper = Math.min(lo + 1, maxOffset);
  return x - xAtOffset(lo) < xAtOffset(upper) - x ? lo : upper;
}

const computeLetterSpacingWidth = (run: Run, precedingChars: number, runLength: number): number => {
  if (
    isTabRun(run) ||
    'src' in run ||
    run.kind === 'fieldAnnotation' ||
    !('letterSpacing' in run) ||
    !run.letterSpacing
  ) {
    return 0;
  }
  const maxGaps = Math.max(runLength - 1, 0);
  if (maxGaps === 0) {
    return 0;
  }
  const clamped = Math.min(Math.max(precedingChars, 0), maxGaps);
  return clamped * run.letterSpacing;
};

const getHorizontalScale = (run: Run): number => {
  if (!('horizontalScale' in run)) return 1;
  const value = run.horizontalScale;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 1;
};
