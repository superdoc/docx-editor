import type { ParagraphBlock, ParagraphIndent, WordLayoutConfig } from '@superdoc/contracts';
import { resolveListTextStartPx, type MinimalWordLayout } from '@superdoc/common/list-marker-utils';

export function getWordLayoutConfig(block: ParagraphBlock | undefined): WordLayoutConfig | undefined {
  if (!block || block.kind !== 'paragraph') {
    return undefined;
  }
  return block.attrs?.wordLayout;
}

export function isListItem(markerWidth: number, block: ParagraphBlock | undefined): boolean {
  const hasMarkerWidth = markerWidth > 0;
  if (hasMarkerWidth) {
    return true;
  }

  if (!block || block.kind !== 'paragraph') {
    return false;
  }

  const wordLayout = getWordLayoutConfig(block);
  const rawAttrs = block.attrs as unknown as Record<string, unknown> | undefined;
  const hasListItemAttr = rawAttrs?.listItem != null;
  const hasListAttrs = hasListItemAttr || block.attrs?.numberingProperties != null || wordLayout?.marker != null;

  if (hasListAttrs) {
    return true;
  }

  return false;
}

export type TextIndentCalculationParams = {
  isFirstLine: boolean;
  isListItem: boolean;
  markerWidth: number;
  markerTextWidth?: number;
  paraIndentLeft: number;
  firstLineIndent: number;
  hangingIndent: number;
  wordLayout?: WordLayoutConfig;
};

export function calculateTextStartIndent(params: TextIndentCalculationParams): number {
  const {
    isFirstLine,
    isListItem,
    markerWidth,
    markerTextWidth,
    paraIndentLeft,
    firstLineIndent,
    hangingIndent,
    wordLayout,
  } = params;

  const firstLineOffset = firstLineIndent - hangingIndent;
  const effectiveMarkerTextWidth =
    typeof markerTextWidth === 'number' && Number.isFinite(markerTextWidth) && markerTextWidth > 0
      ? markerTextWidth
      : markerWidth;

  let indentAdjust = paraIndentLeft;

  if (isListItem && isFirstLine) {
    const resolvedTextStart = resolveListTextStartPx(
      wordLayout as MinimalWordLayout | undefined,
      paraIndentLeft,
      Math.max(firstLineIndent, 0),
      Math.max(hangingIndent, 0),
      () => effectiveMarkerTextWidth,
    );

    if (typeof resolvedTextStart === 'number' && Number.isFinite(resolvedTextStart)) {
      indentAdjust = resolvedTextStart;
    } else {
      const explicitTextStart = wordLayout?.marker?.textStartX ?? wordLayout?.textStartPx;
      if (typeof explicitTextStart === 'number' && Number.isFinite(explicitTextStart)) {
        indentAdjust = explicitTextStart;
      }
    }
  } else if (isFirstLine && !isListItem) {
    indentAdjust += firstLineOffset;
  }

  return indentAdjust;
}

export function extractParagraphIndent(indent: ParagraphIndent | undefined): {
  left: number;
  right: number;
  firstLine: number;
  hanging: number;
} {
  const left = typeof indent?.left === 'number' && Number.isFinite(indent.left) ? indent.left : 0;
  const right = typeof indent?.right === 'number' && Number.isFinite(indent.right) ? indent.right : 0;
  const firstLine = typeof indent?.firstLine === 'number' && Number.isFinite(indent.firstLine) ? indent.firstLine : 0;
  const hanging = typeof indent?.hanging === 'number' && Number.isFinite(indent.hanging) ? indent.hanging : 0;

  return { left, right, firstLine, hanging };
}
