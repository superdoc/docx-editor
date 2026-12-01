export const SPACE_CHARS = new Set([' ', '\u00A0']);

export type ShouldApplyJustifyParams = {
  alignment: string | undefined;
  hasExplicitPositioning?: boolean;
  hasExplicitTabStops?: boolean;
  justifyAfterHangingTab?: boolean;
  isLastLineOfParagraph: boolean;
  paragraphEndsWithLineBreak: boolean;
  skipJustifyOverride?: boolean;
};

export function shouldApplyJustify(params: ShouldApplyJustifyParams): boolean {
  const {
    alignment,
    hasExplicitPositioning,
    hasExplicitTabStops,
    justifyAfterHangingTab,
    isLastLineOfParagraph,
    paragraphEndsWithLineBreak,
    skipJustifyOverride,
  } = params;
  const lineHasExplicitTabStops = hasExplicitTabStops ?? hasExplicitPositioning ?? false;

  if (alignment !== 'justify' && alignment !== 'both') {
    return false;
  }

  if (skipJustifyOverride === true) {
    return false;
  }

  if (lineHasExplicitTabStops && !justifyAfterHangingTab) {
    return false;
  }

  if (isLastLineOfParagraph && !paragraphEndsWithLineBreak) {
    return false;
  }

  return true;
}

export type CalculateJustifySpacingParams = {
  lineWidth: number;
  availableWidth: number;
  spaceCount: number;
  shouldJustify: boolean;
};

export type CalculateInterCharacterJustifySpacingParams = {
  lineWidth: number;
  availableWidth: number;
  boundaryCount: number;
  shouldJustify: boolean;
};

export function getFirstLineIndentOffset(
  indent: { firstLine?: number; hanging?: number } | undefined,
  suppressFirstLineIndent: boolean,
): number {
  if (suppressFirstLineIndent) return 0;
  return (indent?.firstLine ?? 0) - (indent?.hanging ?? 0);
}

export function adjustAvailableWidthForTextIndent(
  availableWidth: number,
  textIndentOffset: number,
  lineMaxWidth: number | null | undefined,
): number {
  if (textIndentOffset !== 0 && (textIndentOffset < 0 || lineMaxWidth == null)) {
    return Math.max(0, availableWidth - textIndentOffset);
  }
  return availableWidth;
}

export function calculateJustifySpacing(params: CalculateJustifySpacingParams): number {
  const { lineWidth, availableWidth, spaceCount, shouldJustify } = params;

  if (!shouldJustify) {
    return 0;
  }

  if (spaceCount <= 0) {
    return 0;
  }

  const slack = availableWidth - lineWidth;

  return slack / spaceCount;
}

export function calculateInterCharacterJustifySpacing(params: CalculateInterCharacterJustifySpacingParams): number {
  const { lineWidth, availableWidth, boundaryCount, shouldJustify } = params;
  if (!shouldJustify || boundaryCount <= 0 || availableWidth <= lineWidth) return 0;
  return (availableWidth - lineWidth) / boundaryCount;
}

export function interCharacterJustifyAdvanceBeforeOffset(
  boundaries: readonly number[],
  offset: number,
  spacing: number,
): number {
  if (spacing === 0 || boundaries.length === 0) return 0;
  let count = 0;
  while (count < boundaries.length && boundaries[count]! <= offset) count += 1;
  return count * spacing;
}
