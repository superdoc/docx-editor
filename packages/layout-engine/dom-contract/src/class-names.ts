export const DOM_CLASS_NAMES = {
  PAGE: 'superdoc-page',

  FRAGMENT: 'superdoc-fragment',

  FLOATING_FRAGMENT: 'superdoc-floating-fragment',

  LINE: 'superdoc-line',

  INLINE_SDT_WRAPPER: 'superdoc-structured-content-inline',

  INLINE_SDT_LABEL: 'superdoc-structured-content-inline__label',

  BLOCK_SDT: 'superdoc-structured-content-block',

  BLOCK_SDT_LABEL: 'superdoc-structured-content__label',

  TABLE_FRAGMENT: 'superdoc-table-fragment',

  DOCUMENT_SECTION: 'superdoc-document-section',

  SDT_GROUP_HOVER: 'sdt-group-hover',

  TOC_ENTRY: 'superdoc-toc-entry',

  TOC_GROUP_HOVER: 'toc-group-hover',

  IMAGE_FRAGMENT: 'superdoc-image-fragment',

  INLINE_IMAGE: 'superdoc-inline-image',

  LIST_MARKER: 'superdoc-list-marker',

  INLINE_IMAGE_CLIP_WRAPPER: 'superdoc-inline-image-clip-wrapper',

  ANNOTATION: 'annotation',

  ANNOTATION_CONTENT: 'annotation-content',

  ANNOTATION_CARET_ANCHOR: 'annotation-caret-anchor',
} as const;

export type DomClassName = (typeof DOM_CLASS_NAMES)[keyof typeof DOM_CLASS_NAMES];

export const STRUCTURED_CONTENT_CHROME_LABEL_CLASS_NAMES = [
  DOM_CLASS_NAMES.INLINE_SDT_LABEL,
  DOM_CLASS_NAMES.BLOCK_SDT_LABEL,
] as const;
