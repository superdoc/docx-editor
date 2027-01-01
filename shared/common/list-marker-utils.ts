import { SPACE_SUFFIX_GAP_PX, DEFAULT_TAB_INTERVAL_PX } from './layout-constants.js';

export type MinimalMarkerRun = {
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  letterSpacing?: number;
  vanish?: boolean;
  allCaps?: boolean;
  smallCaps?: boolean;
};

export type MinimalMarkerTrackedChange = {
  id: string;
  kind: 'insert' | 'delete' | 'format';
  groupedIds?: readonly string[];
  type?: string;
  subtype?: string;
  targetKind?: string;
  semanticColorKey?: string;
  semanticColor?: string;
  color?: string;
  author?: string;
  authorEmail?: string;
  date?: string;
  storyKey?: string;
};

export type MinimalMarker = {
  markerBoxWidthPx?: number;
  glyphWidthPx?: number;
  markerX?: number;
  textStartX?: number;
  justification?: 'left' | 'center' | 'right';
  suffix?: 'tab' | 'space' | 'nothing';
  markerText?: string;
  originalMarkerLength?: number;
  run?: MinimalMarkerRun;
  trackedChange?: MinimalMarkerTrackedChange;
};

export type MinimalWordLayout = {
  textStartMode?: 'paragraph';
  firstLinePx?: number;
  hangingPx?: number;
  firstLineIndentMode?: boolean;
  textStartPx?: number;
  indentLeftPx?: number;
  tabsPx?: number[];
  numberingTabsPx?: number[];
  marker?: MinimalMarker;
};

export type MarkerTextMeasurer = (markerText: string, marker: MinimalMarker) => number;

export type ResolvedListMarkerGeometry = {
  markerStartPx: number;
  markerTextWidthPx: number;
  textStartPx: number;
  suffixWidthPx: number;
};

const getFiniteNumber = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  return value;
};

const getNonNegativeFiniteNumber = (value: unknown): number | undefined => {
  const numericValue = getFiniteNumber(value);
  if (numericValue == null || numericValue < 0) {
    return undefined;
  }
  return numericValue;
};

const getMarkerTextWidthPx = (marker: MinimalMarker, measureMarkerText: MarkerTextMeasurer): number => {
  const glyphWidthPx = getNonNegativeFiniteNumber(marker.glyphWidthPx);
  if (glyphWidthPx != null) {
    return glyphWidthPx;
  }

  if (marker.markerText) {
    const measuredWidthPx = measureMarkerText(marker.markerText, marker);
    const safeMeasuredWidthPx = getNonNegativeFiniteNumber(measuredWidthPx);
    if (safeMeasuredWidthPx != null) {
      return safeMeasuredWidthPx;
    }
  }

  return getNonNegativeFiniteNumber(marker.markerBoxWidthPx) ?? 0;
};

const getMarkerBoxWidthPx = (marker: MinimalMarker, markerTextWidthPx: number): number =>
  Math.max(getNonNegativeFiniteNumber(marker.markerBoxWidthPx) ?? 0, markerTextWidthPx);

const getExplicitFirstLineMarkerStartPx = (
  wordLayout: MinimalWordLayout | undefined,
  marker: MinimalMarker,
): number | undefined => {
  if (wordLayout?.firstLineIndentMode !== true) {
    return undefined;
  }

  return getFiniteNumber(marker.markerX);
};

const getMarkerAnchorPx = (indentLeft: number, firstLine: number, hanging: number): number =>
  indentLeft - hanging + firstLine;

const getMarkerStartPx = (anchorPx: number, justification: string, markerTextWidthPx: number): number => {
  if (justification === 'right') {
    return anchorPx - markerTextWidthPx;
  }
  if (justification === 'center') {
    return anchorPx - markerTextWidthPx / 2;
  }
  return anchorPx;
};

const getNextDefaultTabStopPx = (currentPosPx: number, originPx = 0): number => {
  const remainderPx = (currentPosPx - originPx) % DEFAULT_TAB_INTERVAL_PX;
  if (remainderPx === 0) {
    return currentPosPx + DEFAULT_TAB_INTERVAL_PX;
  }
  return currentPosPx + DEFAULT_TAB_INTERVAL_PX - remainderPx;
};

const resolveExplicitStandardTextStartPx = (
  explicitTextStartPx: number | undefined,
  markerContentEndPx: number,
  originPx = 0,
): number | undefined => {
  if (explicitTextStartPx == null) {
    return undefined;
  }

  if (explicitTextStartPx > markerContentEndPx) {
    return explicitTextStartPx;
  }

  if (explicitTextStartPx > 0) {
    return getNextDefaultTabStopPx(markerContentEndPx, originPx);
  }

  return undefined;
};

const resolveExplicitStandardSuffixTabPx = (
  tabsPx: readonly number[] | undefined,
  markerContentEndPx: number,
  explicitTextStartPx: number | undefined,
  originPx = 0,
): number | undefined => {
  if (explicitTextStartPx == null) {
    return undefined;
  }

  const explicitTabsAfterMarker = tabsPx
    ?.filter((tabStopPx) => {
      return Number.isFinite(tabStopPx) && tabStopPx > markerContentEndPx;
    })
    .sort((a, b) => a - b);

  if (!explicitTabsAfterMarker?.length) {
    return undefined;
  }

  if (explicitTextStartPx > markerContentEndPx) {
    return explicitTabsAfterMarker.find((tabStopPx) => tabStopPx < explicitTextStartPx);
  }

  if (explicitTextStartPx > 0) {
    const nextDefaultTabStopPx = getNextDefaultTabStopPx(markerContentEndPx, originPx);
    return explicitTabsAfterMarker.find((tabStopPx) => tabStopPx < nextDefaultTabStopPx);
  }

  return undefined;
};

export function resolveListMarkerGeometry(
  wordLayout: MinimalWordLayout | undefined,
  indentLeft: number,
  firstLine: number,
  hanging: number,
  measureMarkerText: MarkerTextMeasurer,
  markerOffsetX = 0,
): ResolvedListMarkerGeometry | undefined {
  const marker = wordLayout?.marker;
  if (!marker) {
    return undefined;
  }

  if (wordLayout?.textStartMode === 'paragraph') {
    const reference = resolveListMarkerGeometry(
      { ...wordLayout, textStartMode: undefined },
      wordLayout.indentLeftPx ?? indentLeft,
      wordLayout.firstLinePx ?? 0,
      wordLayout.hangingPx ?? 0,
      measureMarkerText,
      markerOffsetX,
    );
    if (!reference) return undefined;
    const textStartPx = indentLeft + firstLine - hanging;
    return { ...reference, textStartPx, markerStartPx: reference.markerStartPx + textStartPx - reference.textStartPx };
  }

  const markerTextWidthPx = getMarkerTextWidthPx(marker, measureMarkerText);
  const markerBoxWidthPx = getMarkerBoxWidthPx(marker, markerTextWidthPx);
  const justification = marker.justification ?? 'left';
  const explicitFirstLineMarkerStartPx = getExplicitFirstLineMarkerStartPx(wordLayout, marker);
  const anchorPx = getMarkerAnchorPx(indentLeft, firstLine, hanging) + markerOffsetX;
  const markerStartPx =
    explicitFirstLineMarkerStartPx != null
      ? explicitFirstLineMarkerStartPx + markerOffsetX
      : getMarkerStartPx(anchorPx, justification, markerTextWidthPx);
  const markerContentEndPx = markerStartPx + markerTextWidthPx;
  const suffix = marker.suffix ?? 'tab';

  if (suffix === 'nothing') {
    return {
      markerStartPx,
      markerTextWidthPx,
      textStartPx: markerContentEndPx,
      suffixWidthPx: 0,
    };
  }

  if (suffix === 'space') {
    return {
      markerStartPx,
      markerTextWidthPx,
      textStartPx: markerContentEndPx + SPACE_SUFFIX_GAP_PX,
      suffixWidthPx: SPACE_SUFFIX_GAP_PX,
    };
  }

  if (wordLayout?.firstLineIndentMode === true) {
    const markerCurrentPosPx = justification === 'right' ? anchorPx : markerContentEndPx;
    const suffixWidthPx = computeTabWidth(
      markerCurrentPosPx,
      justification,
      wordLayout.tabsPx,
      hanging,
      firstLine,
      indentLeft,
    );
    const textStartPx = markerContentEndPx + suffixWidthPx;

    return {
      markerStartPx,
      markerTextWidthPx,
      textStartPx,
      suffixWidthPx,
    };
  }

  if (justification !== 'left') {
    const markerCurrentPosPx = justification === 'right' ? anchorPx : markerContentEndPx;
    const suffixWidthPx = computeTabWidth(
      markerCurrentPosPx,
      justification,
      wordLayout?.tabsPx,
      hanging,
      firstLine,
      indentLeft,
    );
    return {
      markerStartPx,
      markerTextWidthPx,
      textStartPx: markerContentEndPx + suffixWidthPx,
      suffixWidthPx,
    };
  }

  const wordTextStartPx = getFiniteNumber(wordLayout?.textStartPx);
  const hasNoIndent = indentLeft === 0 && firstLine === 0 && hanging === 0;
  const explicitSuffixTabPx =
    resolveExplicitStandardSuffixTabPx(wordLayout?.tabsPx, markerContentEndPx, wordTextStartPx, markerOffsetX) ??
    (!hasNoIndent && wordTextStartPx != null && wordTextStartPx >= 0 && wordTextStartPx <= markerContentEndPx
      ? wordLayout?.numberingTabsPx?.find((tabStopPx) => Number.isFinite(tabStopPx) && tabStopPx > markerContentEndPx)
      : undefined);
  if (explicitSuffixTabPx != null) {
    return {
      markerStartPx,
      markerTextWidthPx,
      textStartPx: explicitSuffixTabPx,
      suffixWidthPx: explicitSuffixTabPx - markerContentEndPx,
    };
  }

  const explicitTextStartPx = resolveExplicitStandardTextStartPx(wordTextStartPx, markerContentEndPx, markerOffsetX);
  if (explicitTextStartPx != null) {
    return {
      markerStartPx,
      markerTextWidthPx,
      textStartPx: explicitTextStartPx,
      suffixWidthPx: explicitTextStartPx - markerContentEndPx,
    };
  }

  if (hasNoIndent) {
    const explicitNumberingTabPx = wordLayout?.tabsPx?.find(
      (tabStopPx) => Number.isFinite(tabStopPx) && tabStopPx > markerContentEndPx,
    );
    if (explicitNumberingTabPx != null) {
      return {
        markerStartPx,
        markerTextWidthPx,
        textStartPx: explicitNumberingTabPx,
        suffixWidthPx: explicitNumberingTabPx - markerContentEndPx,
      };
    }
  }

  const markerBoxEndPx = markerStartPx + markerBoxWidthPx;
  const implicitTextStartPx = indentLeft + firstLine;
  let textStartPx = implicitTextStartPx;
  if (textStartPx <= markerBoxEndPx) {
    textStartPx = getNextDefaultTabStopPx(markerBoxEndPx, markerOffsetX);
  }

  return {
    markerStartPx,
    markerTextWidthPx,
    textStartPx,
    suffixWidthPx: textStartPx - markerContentEndPx,
  };
}

export function resolveListTextStartPx(
  wordLayout: MinimalWordLayout | undefined,
  indentLeft: number,
  firstLine: number,
  hanging: number,
  measureMarkerText: MarkerTextMeasurer,
): number | undefined {
  const geometry = resolveListMarkerGeometry(wordLayout, indentLeft, firstLine, hanging, measureMarkerText);
  if (geometry) {
    return geometry.textStartPx;
  }

  if (wordLayout?.firstLineIndentMode === true) {
    return getFiniteNumber(wordLayout.textStartPx);
  }

  return undefined;
}

export function isMinimalWordLayout(value: unknown): value is MinimalWordLayout {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const obj = value as Record<string, unknown>;

  if (obj.marker !== undefined) {
    if (typeof obj.marker !== 'object' || obj.marker === null) {
      return false;
    }
    const marker = obj.marker as Record<string, unknown>;

    if (marker.markerText !== undefined && typeof marker.markerText !== 'string') {
      return false;
    }
    if (marker.markerX !== undefined && typeof marker.markerX !== 'number') {
      return false;
    }
    if (marker.textStartX !== undefined && typeof marker.textStartX !== 'number') {
      return false;
    }
  }

  if (obj.indentLeftPx !== undefined) {
    if (typeof obj.indentLeftPx !== 'number') {
      return false;
    }
  }
  if (obj.firstLineIndentMode !== undefined) {
    if (typeof obj.firstLineIndentMode !== 'boolean') {
      return false;
    }
  }
  if (obj.textStartPx !== undefined) {
    if (typeof obj.textStartPx !== 'number') {
      return false;
    }
  }
  if (
    obj.numberingTabsPx !== undefined &&
    (!Array.isArray(obj.numberingTabsPx) || obj.numberingTabsPx.some((tab) => !Number.isFinite(tab)))
  ) {
    return false;
  }
  if (obj.tabsPx !== undefined) {
    if (!Array.isArray(obj.tabsPx)) {
      return false;
    }
    for (const tab of obj.tabsPx) {
      if (typeof tab !== 'number') {
        return false;
      }
    }
  }

  return true;
}

export type MarkerIndent = {
  anchorIndentPx: number;
  firstLinePx: number;
  hangingPx: number;
};

export function resolveMarkerIndent(
  indent: { left?: number; right?: number; firstLine?: number; hanging?: number } | undefined,
  isRtl: boolean,
): MarkerIndent {
  const left = indent?.left ?? 0;
  const right = indent?.right ?? 0;
  return {
    anchorIndentPx: isRtl ? right : left,
    firstLinePx: isRtl ? -(indent?.firstLine ?? 0) : (indent?.firstLine ?? 0),
    hangingPx: isRtl ? -(indent?.hanging ?? 0) : (indent?.hanging ?? 0),
  };
}

export function computeTabWidth(
  currentPos: number,
  justification: string,
  tabs: number[] | undefined,
  hangingIndent: number | undefined,
  firstLineIndent: number | undefined,
  leftIndent: number,
): number {
  const nextDefaultTabStop = currentPos + DEFAULT_TAB_INTERVAL_PX - (currentPos % DEFAULT_TAB_INTERVAL_PX);
  let tabWidth: number;
  if (justification === 'left') {
    const explicitTabs = [...(tabs ?? [])];
    if (hangingIndent && hangingIndent > 0) {
      explicitTabs.push(leftIndent);
      explicitTabs.sort((a, b) => a - b);
    }
    let targetTabStop: number | undefined;

    for (const tab of explicitTabs) {
      if (tab > currentPos) {
        targetTabStop = tab;
        break;
      }
    }

    if (targetTabStop === undefined) {
      targetTabStop = nextDefaultTabStop;
    }
    tabWidth = targetTabStop - currentPos;
  } else if (justification === 'right') {
    if (firstLineIndent != null && firstLineIndent > 0) {
      tabWidth = nextDefaultTabStop - currentPos;
    } else {
      tabWidth = hangingIndent ?? 0;
    }
  } else {
    tabWidth = nextDefaultTabStop - currentPos;
  }
  return tabWidth;
}
