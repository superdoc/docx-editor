import type { DrawingBlock, DrawingMeasure, DrawingFragment, TextboxContentMeasure } from '@superdoc/contracts';
import type { NormalizedColumns } from './layout-image.js';
import { breakParagraphAdjacency, type PageState } from './paginator.js';
import { extractBlockPmRange } from './layout-utils.js';
import { getFragmentZIndex } from '@superdoc/contracts';

export type DrawingLayoutContext = {
  inlineParagraphBound?: boolean;
  block: DrawingBlock;
  measure: DrawingMeasure;
  columns: NormalizedColumns;
  ensurePage: () => PageState;
  advanceColumn: (state: PageState) => PageState;
  columnX: (state: PageState, columnIndex?: number) => number;
  textboxContentMeasures?: TextboxContentMeasure[];
};

export function layoutDrawingBlock({
  block,
  measure,
  columns,
  ensurePage,
  advanceColumn,
  columnX,
  textboxContentMeasures,
  inlineParagraphBound,
}: DrawingLayoutContext): void {
  if (block.anchor?.isAnchored || inlineParagraphBound === true) {
    return;
  }

  const marginTop = Math.max(0, block.margin?.top ?? 0);
  const marginBottom = Math.max(0, block.margin?.bottom ?? 0);
  const marginLeft = Math.max(0, block.margin?.left ?? 0);
  const marginRight = Math.max(0, block.margin?.right ?? 0);

  const maxWidth = Math.max(0, columns.width - (marginLeft + marginRight));
  let width = measure.width;
  let height = measure.height;

  const attrs = block.attrs as Record<string, unknown> | undefined;
  const indentLeft = typeof attrs?.hrIndentLeft === 'number' ? attrs.hrIndentLeft : 0;
  const indentRight = typeof attrs?.hrIndentRight === 'number' ? attrs.hrIndentRight : 0;
  const maxWidthForBlock =
    attrs?.isFullWidth === true && maxWidth > 0 ? Math.max(1, maxWidth - indentLeft - indentRight) : maxWidth;
  const rawWrap = attrs?.wrap as { type?: unknown } | undefined;
  const isInlineShapeGroup = block.drawingKind === 'shapeGroup' && rawWrap?.type === 'Inline';
  const sourceExtent = attrs?.sourceExtent as { width?: unknown; height?: unknown } | undefined;
  const isInlineZeroHeightDrawing =
    block.drawingKind === 'vectorShape' &&
    rawWrap?.type === 'Inline' &&
    sourceExtent?.height === 0 &&
    typeof sourceExtent.width === 'number' &&
    Number.isFinite(sourceExtent.width);
  const isParagraphAlignedDrawing = isInlineShapeGroup || isInlineZeroHeightDrawing;
  const inlineParagraphAlignment =
    attrs?.inlineParagraphAlignment === 'center' || attrs?.inlineParagraphAlignment === 'right'
      ? attrs.inlineParagraphAlignment
      : undefined;
  const paragraphIndentLeft =
    isParagraphAlignedDrawing && typeof attrs?.paragraphIndentLeft === 'number' ? attrs.paragraphIndentLeft : 0;
  const paragraphIndentRight =
    isParagraphAlignedDrawing && typeof attrs?.paragraphIndentRight === 'number' ? attrs.paragraphIndentRight : 0;
  const availableWidth = isParagraphAlignedDrawing
    ? Math.max(0, maxWidthForBlock - paragraphIndentLeft - paragraphIndentRight)
    : maxWidthForBlock;
  const authoredFitWidth = isInlineZeroHeightDrawing ? (sourceExtent.width as number) : width;

  if (authoredFitWidth > availableWidth && availableWidth > 0) {
    const scale = availableWidth / authoredFitWidth;
    width *= scale;
    height *= scale;
  }

  let state = ensurePage();
  const pageContentHeight = Math.max(0, state.contentBottom - state.topMargin);
  if (height > pageContentHeight && pageContentHeight > 0) {
    const scale = pageContentHeight / height;
    height = pageContentHeight;
    width *= scale;
  }

  const requiredHeight = marginTop + height + marginBottom;

  if (requiredHeight > 0) {
    breakParagraphAdjacency(state);
  }

  if (state.cursorY + requiredHeight > state.contentBottom && state.cursorY > state.topMargin) {
    state = advanceColumn(state);
  }

  const pmRange = extractBlockPmRange(block);
  let x = columnX(state) + marginLeft + indentLeft;
  if (isParagraphAlignedDrawing) {
    const layoutScale = measure.width > 0 ? width / measure.width : 1;
    const alignedWidth = isInlineZeroHeightDrawing ? (sourceExtent.width as number) * layoutScale : width;
    const extra = Math.max(0, availableWidth - alignedWidth);
    x +=
      paragraphIndentLeft +
      (inlineParagraphAlignment === 'center' ? extra / 2 : inlineParagraphAlignment === 'right' ? extra : 0);
    if (isInlineZeroHeightDrawing) {
      x -= (block.drawingKind === 'vectorShape' ? (block.effectExtent?.left ?? 0) : 0) * layoutScale;
    }
  }

  const fragment: DrawingFragment = {
    kind: 'drawing',
    blockId: block.id,
    drawingKind: block.drawingKind,
    x,
    y: state.cursorY + marginTop,
    width,
    height,
    geometry: measure.geometry,
    scale: measure.scale,
    drawingContentId: block.drawingContentId,
    zIndex: getFragmentZIndex(block),
    pmStart: pmRange.pmStart,
    pmEnd: pmRange.pmEnd,
    sourceAnchor: block.sourceAnchor,
  };

  if (textboxContentMeasures) {
    fragment.contentMeasures = textboxContentMeasures;
    const textboxId = block.attrs?.textboxId;
    if (typeof textboxId === 'string' && textboxId.length > 0) fragment.textboxId = textboxId;
  }
  if (block.drawingKind === 'shapeGroup' && measure.groupChildContentMeasures) {
    fragment.groupChildContentMeasures = measure.groupChildContentMeasures;
  }

  state.page.fragments.push(fragment);
  state.cursorY += requiredHeight;
  state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
}
