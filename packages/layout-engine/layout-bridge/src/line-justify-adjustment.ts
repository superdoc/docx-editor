import type { FlowBlock, Line, Run } from '@superdoc/contracts';
import {
  shouldApplyJustify,
  calculateJustifySpacing,
  calculateInterCharacterJustifySpacing,
  sliceRunsForLine,
  SPACE_CHARS,
} from '@superdoc/contracts';

const isTabRun = (run: Run): boolean => run?.kind === 'tab';

export type JustifyAdjustment = {
  extraPerSpace: number;
  totalSpaces: number;
  interCharacterSpacing: number;
  interCharacterBoundaries: readonly number[];
};

export type GetJustifyAdjustmentParams = {
  block: FlowBlock;
  line: Line;
  availableWidthOverride?: number;
  alignmentOverride?: string;
  isLastLineOfParagraph?: boolean;
  paragraphEndsWithLineBreak?: boolean;
  skipJustifyOverride?: boolean;
};

export const countSpaces = (text: string): number => {
  let spaces = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (SPACE_CHARS.has(text[i])) {
      spaces += 1;
    }
  }
  return spaces;
};

export const getJustifyAdjustment = ({
  block,
  line,
  availableWidthOverride,
  alignmentOverride,
  isLastLineOfParagraph,
  paragraphEndsWithLineBreak,
  skipJustifyOverride,
}: GetJustifyAdjustmentParams): JustifyAdjustment => {
  if (block.kind !== 'paragraph') {
    return { extraPerSpace: 0, totalSpaces: 0, interCharacterSpacing: 0, interCharacterBoundaries: [] };
  }

  if (block.runs.length === 0) {
    return { extraPerSpace: 0, totalSpaces: 0, interCharacterSpacing: 0, interCharacterBoundaries: [] };
  }

  const alignment = alignmentOverride ?? block.attrs?.alignment;

  let lastRunIndex = block.runs.length - 1;
  for (; lastRunIndex >= 0; lastRunIndex -= 1) {
    const run = block.runs[lastRunIndex];
    if (
      !run ||
      (run.kind && run.kind !== 'text') ||
      !('dataAttrs' in run) ||
      typeof run.dataAttrs?.['data-bookmark-marker'] !== 'string'
    ) {
      break;
    }
  }
  const lastRun = block.runs[lastRunIndex];
  const lastRunLength = getRunCharacterLength(lastRun);
  const derivedIsLastLine = line.toRun > lastRunIndex || (line.toRun === lastRunIndex && line.toChar >= lastRunLength);
  const derivedEndsWithLineBreak = lastRun ? lastRun.kind === 'lineBreak' : false;
  const shouldJustify = shouldApplyJustify({
    alignment,
    hasExplicitPositioning: line.segments?.some((seg) => seg.x !== undefined) ?? false,
    hasExplicitTabStops: line.hasExplicitTabStops === true,
    justifyAfterHangingTab: line.justifyAfterHangingTab === true,
    isLastLineOfParagraph: isLastLineOfParagraph ?? derivedIsLastLine,
    paragraphEndsWithLineBreak: paragraphEndsWithLineBreak ?? derivedEndsWithLineBreak,
    skipJustifyOverride,
  });

  if (!shouldJustify) {
    return { extraPerSpace: 0, totalSpaces: 0, interCharacterSpacing: 0, interCharacterBoundaries: [] };
  }

  let totalSpaces = line.spaceCount ?? 0;
  if (totalSpaces === 0) {
    const runs = sliceRunsForLine(block, line);
    totalSpaces = runs.reduce((sum, run) => {
      if (
        isVanishedRun(run) ||
        isTabRun(run) ||
        'src' in run ||
        run.kind === 'lineBreak' ||
        run.kind === 'break' ||
        run.kind === 'fieldAnnotation' ||
        run.kind === 'math'
      ) {
        return sum;
      }
      return sum + countSpaces(run.text ?? '');
    }, 0);
  }

  const availableWidth = availableWidthOverride ?? line.maxWidth ?? line.width;

  const lineWidth = line.naturalWidth ?? line.width;

  const extraPerSpace = calculateJustifySpacing({
    lineWidth,
    availableWidth,
    spaceCount: totalSpaces,
    shouldJustify: true,
  });
  const interCharacterBoundaries = totalSpaces === 0 ? (line.justificationPlan?.boundaries ?? []) : [];
  const interCharacterSpacing = calculateInterCharacterJustifySpacing({
    lineWidth,
    availableWidth,
    boundaryCount: interCharacterBoundaries.length,
    shouldJustify: true,
  });

  return {
    extraPerSpace,
    totalSpaces,
    interCharacterSpacing,
    interCharacterBoundaries,
  };
};

function getRunCharacterLength(run: Run | undefined): number {
  if (!run) return 0;
  if (isTabRun(run)) return 1;
  if (
    'src' in run ||
    run.kind === 'lineBreak' ||
    run.kind === 'break' ||
    run.kind === 'fieldAnnotation' ||
    run.kind === 'math'
  ) {
    return 0;
  }
  return run.text?.length ?? 0;
}

function isVanishedRun(run: Run | undefined): boolean {
  return !!run && 'vanish' in run && run.vanish === true;
}
