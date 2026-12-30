import { getParagraphInlineDirection, type ParagraphAttrs } from '@superdoc/contracts';

export const isRtlParagraph = (attrs: ParagraphAttrs | undefined): boolean =>
  getParagraphInlineDirection(attrs) === 'rtl';

export const resolveTextAlign = (alignment: ParagraphAttrs['alignment'], isRtl: boolean): string => {
  switch (alignment) {
    case 'center':
    case 'right':
    case 'left':
      return alignment;
    case 'justify':
    default:
      return isRtl ? 'right' : 'left';
  }
};

export const applyRtlStyles = (element: HTMLElement, attrs: ParagraphAttrs | undefined): boolean => {
  const rtl = isRtlParagraph(attrs);
  if (rtl) {
    element.setAttribute('dir', 'rtl');
    element.style.direction = 'rtl';
  } else {
    element.removeAttribute('dir');
    element.style.direction = '';
  }
  element.style.textAlign = resolveTextAlign(attrs?.alignment, rtl);
  return rtl;
};

export const shouldUseSegmentPositioning = (
  hasExplicitPositioning: boolean,
  hasSegments: boolean,
  isRtl: boolean,
): boolean => hasExplicitPositioning && hasSegments && !isRtl;
