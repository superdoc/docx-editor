export const DATA_ATTRS = {
  PM_START: 'data-pm-start',

  PM_END: 'data-pm-end',

  LAYOUT_EPOCH: 'data-layout-epoch',

  TABLE_BOUNDARIES: 'data-table-boundaries',

  TABLE_ID: 'data-table-id',
  ROW_INDEX: 'data-row-index',

  SDT_ID: 'data-sdt-id',

  SDT_TYPE: 'data-sdt-type',

  FIELD_ID: 'data-field-id',

  FIELD_TYPE: 'data-field-type',

  DRAGGABLE: 'data-draggable',

  DISPLAY_LABEL: 'data-display-label',

  VARIANT: 'data-variant',

  TYPE: 'data-type',

  LAYOUT_BOUNDARY_SCHEMA: 'data-layout-boundary-schema',

  LAYOUT_FRAGMENT_ID: 'data-layout-fragment-id',

  LAYOUT_STORY: 'data-layout-story',

  LAYOUT_BLOCK_REF: 'data-layout-block-ref',

  LAYOUT_COLUMN_INDEX: 'data-layout-column-index',
} as const;

export const DATASET_KEYS = {
  PM_START: 'pmStart',
  PM_END: 'pmEnd',
  LAYOUT_EPOCH: 'layoutEpoch',
  TABLE_BOUNDARIES: 'tableBoundaries',
  TABLE_ID: 'tableId',
  ROW_INDEX: 'rowIndex',
  SDT_ID: 'sdtId',
  SDT_TYPE: 'sdtType',
  FIELD_ID: 'fieldId',
  FIELD_TYPE: 'fieldType',
  DRAGGABLE: 'draggable',
  DISPLAY_LABEL: 'displayLabel',
  VARIANT: 'variant',
  TYPE: 'type',

  LAYOUT_BOUNDARY_SCHEMA: 'layoutBoundarySchema',
  LAYOUT_FRAGMENT_ID: 'layoutFragmentId',
  LAYOUT_STORY: 'layoutStory',
  LAYOUT_BLOCK_REF: 'layoutBlockRef',
  LAYOUT_COLUMN_INDEX: 'layoutColumnIndex',
} as const;

export const encodeLayoutStoryDataset = (story: {
  kind: 'body' | 'header' | 'footer' | 'footnote' | 'endnote' | 'textbox' | 'unknown';
  id?: string;
}): string => (story.kind === 'body' ? 'body' : story.id ? `${story.kind}:${story.id}` : story.kind);

export const decodeLayoutStoryDataset = (
  raw: string | undefined | null,
): { kind: 'body' | 'header' | 'footer' | 'footnote' | 'endnote' | 'textbox' | 'unknown'; id?: string } => {
  if (!raw) return { kind: 'unknown' };
  if (raw === 'body') return { kind: 'body' };
  const idx = raw.indexOf(':');
  const kind = idx === -1 ? raw : raw.slice(0, idx);
  const id = idx === -1 ? undefined : raw.slice(idx + 1);
  switch (kind) {
    case 'body':
    case 'header':
    case 'footer':
    case 'footnote':
    case 'endnote':
    case 'textbox':
      return id ? { kind, id } : { kind };
    default:
      return { kind: 'unknown' };
  }
};
