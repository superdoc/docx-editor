import type { ParagraphAttrs, ParagraphBorder, ParagraphBorders } from '@superdoc/contracts';
import type { BetweenBorderInfo } from './group-analysis.js';

const PX_PER_PT = 96 / 72;

export const getParagraphBorderBox = (
  fragmentWidth: number,
  indent?: ParagraphAttrs['indent'],
): { leftInset: number; width: number } => {
  const indentLeft = Number.isFinite(indent?.left) ? indent!.left! : 0;
  const indentRight = Number.isFinite(indent?.right) ? indent!.right! : 0;
  const firstLine = Number.isFinite(indent?.firstLine) ? indent!.firstLine! : 0;
  const hanging = Number.isFinite(indent?.hanging) ? indent!.hanging! : 0;
  const firstLineOffset = firstLine - hanging;
  const minLeftInset = Math.min(indentLeft, indentLeft + firstLineOffset);
  const leftInset = Math.max(0, minLeftInset);
  const rightInset = Math.max(0, indentRight);
  return {
    leftInset,
    width: Math.max(0, fragmentWidth - leftInset - rightInset),
  };
};

export const computeBorderSpaceExpansion = (
  borders?: ParagraphBorders,
  betweenInfo?: BetweenBorderInfo,
): { top: number; bottom: number; left: number; right: number } => {
  if (!borders) return { top: 0, bottom: 0, left: 0, right: 0 };

  const suppressTop = betweenInfo?.suppressTopBorder ?? false;
  const suppressBottom = betweenInfo?.suppressBottomBorder ?? false;
  const showBetween = betweenInfo?.showBetweenBorder ?? false;

  return {
    top: suppressTop
      ? borders.between?.space
        ? borders.between.space * PX_PER_PT
        : 0
      : borders.top?.space
        ? borders.top.space * PX_PER_PT
        : 0,
    bottom: !suppressBottom && !showBetween && borders.bottom?.space ? borders.bottom.space * PX_PER_PT : 0,
    left: borders.left?.space ? borders.left.space * PX_PER_PT : 0,
    right: borders.right?.space ? borders.right.space * PX_PER_PT : 0,
  };
};

export const createParagraphDecorationLayers = (
  doc: Document,
  fragmentWidth: number,
  attrs?: ParagraphAttrs,
  betweenInfo?: BetweenBorderInfo,
): { shadingLayer?: HTMLElement; borderLayer?: HTMLElement } => {
  if (!attrs?.borders && !attrs?.shading) return {};

  const borderBox = getParagraphBorderBox(fragmentWidth, attrs.indent);
  const space = computeBorderSpaceExpansion(attrs.borders, betweenInfo);

  const betweenSpaceBelow =
    betweenInfo?.showBetweenBorder && attrs.borders?.between?.space ? attrs.borders.between.space * PX_PER_PT : 0;
  const rawGap = betweenInfo?.showBetweenBorder || betweenInfo?.suppressBottomBorder ? betweenInfo!.gapBelow : 0;
  const gapExtension = Math.max(0, rawGap - betweenSpaceBelow);

  const bw = computeRenderedBorderWidths(attrs.borders, betweenInfo);

  const shadingBottom = gapExtension + space.bottom;
  const borderBottom = gapExtension + space.bottom + bw.bottom;

  const commonStyles = {
    position: 'absolute',
    pointerEvents: 'none',
    boxSizing: 'border-box',
  } as const;

  let shadingLayer: HTMLElement | undefined;
  if (attrs.shading) {
    shadingLayer = doc.createElement('div');
    shadingLayer.classList.add('superdoc-paragraph-shading');
    Object.assign(shadingLayer.style, commonStyles);
    shadingLayer.style.top = space.top > 0 ? `-${space.top}px` : '0px';
    shadingLayer.style.bottom = shadingBottom > 0 ? `-${shadingBottom}px` : '0px';
    shadingLayer.style.left = `${borderBox.leftInset - space.left}px`;
    shadingLayer.style.width = `${borderBox.width + space.left + space.right}px`;
    applyParagraphShadingStyles(shadingLayer, attrs.shading);
  }

  let borderLayer: HTMLElement | undefined;
  if (attrs.borders) {
    borderLayer = doc.createElement('div');
    borderLayer.classList.add('superdoc-paragraph-border');
    Object.assign(borderLayer.style, commonStyles);
    borderLayer.style.top = space.top + bw.top > 0 ? `-${space.top + bw.top}px` : '0px';
    borderLayer.style.bottom = borderBottom > 0 ? `-${borderBottom}px` : '0px';
    borderLayer.style.left = `${borderBox.leftInset - space.left - bw.left}px`;
    borderLayer.style.width = `${borderBox.width + space.left + bw.left + space.right + bw.right}px`;
    borderLayer.style.zIndex = '1';
    applyParagraphBorderStyles(borderLayer, attrs.borders, betweenInfo);
  }

  return { shadingLayer, borderLayer };
};

const computeRenderedBorderWidths = (
  borders?: ParagraphBorders,
  betweenInfo?: BetweenBorderInfo,
): { top: number; bottom: number; left: number; right: number } => {
  if (!borders) return { top: 0, bottom: 0, left: 0, right: 0 };
  const suppressTop = betweenInfo?.suppressTopBorder ?? false;
  const suppressBottom = betweenInfo?.suppressBottomBorder ?? false;
  const showBetween = betweenInfo?.showBetweenBorder ?? false;

  return {
    top: !suppressTop ? (borders.top?.width ?? 0) : 0,
    bottom: showBetween ? (borders.between?.width ?? 0) : !suppressBottom ? (borders.bottom?.width ?? 0) : 0,
    left: borders.left?.width ?? 0,
    right: borders.right?.width ?? 0,
  };
};

type CssBorderSide = 'top' | 'right' | 'bottom' | 'left';
const BORDER_SIDES: CssBorderSide[] = ['top', 'right', 'bottom', 'left'];

export const applyParagraphBorderStyles = (
  element: HTMLElement,
  borders?: ParagraphAttrs['borders'],
  betweenInfo?: BetweenBorderInfo,
): void => {
  if (!borders) return;
  const showBetweenBorder = betweenInfo?.showBetweenBorder ?? false;
  const suppressTopBorder = betweenInfo?.suppressTopBorder ?? false;
  const suppressBottomBorder = betweenInfo?.suppressBottomBorder ?? false;

  element.style.boxSizing = 'border-box';
  BORDER_SIDES.forEach((side) => {
    if (side === 'top' && suppressTopBorder) return;
    if (side === 'bottom' && suppressBottomBorder) return;
    const border = borders[side];
    if (!border) return;
    setBorderSideStyle(element, side, border);
  });

  if (showBetweenBorder && borders.between) {
    setBorderSideStyle(element, 'bottom', borders.between);
  }
};

const setBorderSideStyle = (element: HTMLElement, side: CssBorderSide, border: ParagraphBorder): void => {
  const resolvedStyle =
    border.style && border.style !== 'none' ? border.style : border.style === 'none' ? 'none' : 'solid';
  if (resolvedStyle === 'none') {
    element.style.setProperty(`border-${side}-style`, 'none');
    element.style.setProperty(`border-${side}-width`, '0px');
    if (border.color) {
      element.style.setProperty(`border-${side}-color`, border.color);
    }
    return;
  }

  const width = border.width != null ? Math.max(0, border.width) : undefined;
  element.style.setProperty(`border-${side}-style`, resolvedStyle);
  element.style.setProperty(`border-${side}-width`, `${width ?? 1}px`);
  element.style.setProperty(`border-${side}-color`, border.color ?? '#000');
};

export const stampBetweenBorderDataset = (element: HTMLElement, betweenInfo?: BetweenBorderInfo): void => {
  if (!betweenInfo) return;
  if (betweenInfo.showBetweenBorder) element.dataset.betweenBorder = 'true';
  if (betweenInfo.suppressTopBorder) element.dataset.suppressTopBorder = 'true';
  if (betweenInfo.suppressBottomBorder) element.dataset.suppressBottomBorder = 'true';
  if (betweenInfo.gapBelow) element.dataset.gapBelow = String(betweenInfo.gapBelow);
};

export const applyParagraphShadingStyles = (element: HTMLElement, shading?: ParagraphAttrs['shading']): void => {
  if (!shading?.fill) return;
  element.style.backgroundColor = shading.fill;
};
