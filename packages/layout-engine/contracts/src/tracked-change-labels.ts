export const TRACKED_CHANGE_LIST_LABELS = {
  mergedListItems: 'Merged list items',
  splitListItem: 'Split list item',
  addedToList: 'Added to list',
  addedItemsToList: 'Added {count} items to a list',
  removedFromList: 'Removed from list',
  removedItemsFromList: 'Removed {count} items from list',
  indentedItem: 'Indented item',
  indentedItems: 'Indented {count} items',
  outdentedItem: 'Outdented item',
  outdentedItems: 'Outdented {count} items',
  changedListLevel: 'Changed list level',
  changedListStyle: 'Changed list style',
  changedListStyleFromTo: 'Changed list style: {from} → {to}',
  listStyleBullets: 'bullets',
  listStyleNumbers: 'numbers',
  listStyleLetters: 'letters',
  listStyleRomanNumerals: 'roman numerals',
  listStyleOther: 'list',
  restartedNumbering: 'Restarted numbering',
  restartedNumberingAt: 'Restarted numbering at {start}',
  changedIndent: 'Changed indent',
  changedFormatting: 'Changed formatting',
  changedListFormattingOneItem: 'Changed list formatting (1 item)',
  changedListFormattingItems: 'Changed list formatting ({count} items)',
} as const;

export const TRACKED_CHANGE_ROW_LABELS = {
  addedSectionBreak: 'Added section break',
  deletedSectionBreak: 'Deleted section break',
  addedField: 'Added field',
  deletedField: 'Deleted field',
  addedLink: 'Added link',
  deletedLink: 'Deleted link',
  addedFootnote: 'Added footnote',
  deletedFootnote: 'Deleted footnote',
  addedEndnote: 'Added endnote',
  deletedEndnote: 'Deleted endnote',
  addedContentControl: 'Added content control',
  deletedContentControl: 'Deleted content control',
  addedRow: 'Added row',
  addedColumn: 'Added column',
  addedCell: 'Added cell',
  deletedRow: 'Deleted row',
  deletedColumn: 'Deleted column',
  deletedCell: 'Deleted cell',
  addedImage: 'Added image',
  deletedImage: 'Deleted image',
  changedImage: 'Changed image',
  addedText: 'Added text',
  deletedText: 'Deleted text',
  linkText: 'Link text',
  deletedPageBreak: 'Deleted page break',
  deletedParagraphBreak: 'Deleted paragraph break',
  deletedParagraphMarks: 'Deleted: {marks}',
  moved: 'Moved',
  movedUp: 'Moved up',
  movedDown: 'Moved down',
  movedWithText: '{move}: {text}',
  movedInsertion: 'Moved (insertion)',
  formatted: 'Formatted: {details}',
  formattedTable: 'Formatted Table',
  formatFont: 'Format: Font {details}',
  formatDetails: 'Format: {details}',
  formattingList: '{first}, {rest}',
  formattingDetail: '{detail}',
  formatDefaultFont: '(Default) {font}',
  formatBold: 'Bold',
  formatBoldOff: 'Bold off',
  formatItalic: 'Italic',
  formatItalicOff: 'Italic off',
  formatUnderline: 'Underline',
  formatUnderlineOff: 'Underline off',
  formatUnderlineStyle: 'Underline {style}',
  formatStrikethrough: 'Strikethrough',
  formatStrikethroughOff: 'Strikethrough off',
  formatFontColor: 'Font color: {color}',
  colorRed: 'Red',
  colorYellow: 'Yellow',
  colorGreen: 'Green',
  colorBlue: 'Blue',
  colorBlack: 'Black',
  colorWhite: 'White',
  formatHighlight: 'Highlight {value}',
  formatAlignment: 'Alignment {value}',
  formatStyle: 'Style {value}',
  formatSpaceBefore: 'Space before {value}',
  formatSpaceAfter: 'Space after {value}',
  formatLineSpacing: 'Line spacing {value}',
  formatLeftIndent: 'Left indent {value}',
  formatRightIndent: 'Right indent {value}',
  formatHighlightInline: 'highlight {value}',
  formatAlignmentInline: 'alignment {value}',
  formatStyleInline: 'style {value}',
  formatSpaceBeforeInline: 'space before {value}',
  formatSpaceAfterInline: 'space after {value}',
  formatLineSpacingInline: 'line spacing {value}',
  formatLeftIndentInline: 'left indent {value}',
  formatRightIndentInline: 'right indent {value}',
  alignmentLeft: 'left',
  alignmentCenter: 'center',
  alignmentRight: 'right',
  alignmentBoth: 'both',
  alignmentStart: 'start',
  alignmentEnd: 'end',
  alignmentDistribute: 'distribute',
  indentLeft: 'Indent: Left: {value}',
  indentRight: 'Indent: Right: {value}',
  spaceBefore: 'Space before: {value}',
  spaceAfter: 'Space after: {value}',
  lineSpacing: 'Line spacing: {value}',
  lineSpacingExactly: 'Exactly {value}',
  lineSpacingAtLeast: 'At least {value}',
  lineSpacingSingle: 'Single',
  lineSpacingDouble: 'Double',
  lineSpacingLines: '{count} lines',
  mergedCells: 'Merged cells',
  splitCells: 'Split cells',
  splitTable: 'Split table',
  tableCellMergeCaption: 'table cell merge',
  cellMergeCaption: 'cell merge',
  tableCellSplitCaption: 'table cell split',
} as const;

export type TrackedChangeListLabelCode = keyof typeof TRACKED_CHANGE_LIST_LABELS;

export type TrackedChangeLabelCode = keyof typeof TRACKED_CHANGE_ROW_LABELS | TrackedChangeListLabelCode;

export type TrackedChangeDocumentExcerpt = { readonly excerpt: string };

export type TrackedChangeLabelParam = string | number | TrackedChangeDocumentExcerpt | TrackedChangeLabelMessage;

export type TrackedChangeLabelMessage = {
  readonly code: TrackedChangeLabelCode;
  readonly params?: Readonly<Record<string, TrackedChangeLabelParam>>;
};

export type TrackedChangeLabelLookup = (
  key: string,
  params?: Readonly<Record<string, string | number>>,
) => string | undefined;

const TRACKED_CHANGE_LABEL_AREA = 'trackChanges';

const PLACEHOLDER = /\{(\w+)\}/g;

function fillTemplate(template: string, params: Readonly<Record<string, string | number>>): string {
  return template.replace(PLACEHOLDER, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
}

function isDocumentExcerpt(param: TrackedChangeLabelParam): param is TrackedChangeDocumentExcerpt {
  return typeof param === 'object' && 'excerpt' in param;
}

type EnglishTemplate = (code: TrackedChangeLabelCode) => string | undefined;

function fillTrackedChangeLabel(
  message: TrackedChangeLabelMessage,
  english: EnglishTemplate,
  lookup: TrackedChangeLabelLookup | undefined,
): string | undefined {
  const params: Record<string, string | number> = {};
  for (const [name, param] of Object.entries(message.params ?? {})) {
    if (typeof param === 'string' || typeof param === 'number') params[name] = param;
    else if (isDocumentExcerpt(param)) params[name] = param.excerpt;
    else params[name] = fillTrackedChangeLabel(param, english, lookup) ?? param.code;
  }
  const translated = lookup?.(`${TRACKED_CHANGE_LABEL_AREA}.${message.code}`, params);
  if (translated !== undefined) return translated;
  const template = english(message.code);
  return template === undefined ? undefined : fillTemplate(template, params);
}

export function trackedChangeLabel(
  code: TrackedChangeLabelCode,
  params?: Readonly<Record<string, TrackedChangeLabelParam>>,
): TrackedChangeLabelMessage {
  return params ? { code, params } : { code };
}

function isListLabelCode(code: string): code is TrackedChangeListLabelCode {
  return Object.prototype.hasOwnProperty.call(TRACKED_CHANGE_LIST_LABELS, code);
}

export function formatTrackedChangeLabel(
  message: TrackedChangeLabelMessage,
  lookup?: TrackedChangeLabelLookup,
): string {
  const english: EnglishTemplate = (code) =>
    isListLabelCode(code) ? TRACKED_CHANGE_LIST_LABELS[code] : TRACKED_CHANGE_ROW_LABELS[code];
  return fillTrackedChangeLabel(message, english, lookup) ?? message.code;
}

export function formatTrackedChangeListLabel(message: TrackedChangeLabelMessage): string {
  const english: EnglishTemplate = (code) => (isListLabelCode(code) ? TRACKED_CHANGE_LIST_LABELS[code] : undefined);
  return fillTrackedChangeLabel(message, english, undefined) ?? message.code;
}

export function translateTrackedChangeLabel(
  message: TrackedChangeLabelMessage,
  lookup: TrackedChangeLabelLookup,
): string | undefined {
  return fillTrackedChangeLabel(message, () => undefined, lookup);
}

export function trackedChangeLabelQuotesDocument(message: TrackedChangeLabelMessage): boolean {
  return Object.values(message.params ?? {}).some(
    (param) => typeof param === 'object' && (isDocumentExcerpt(param) || trackedChangeLabelQuotesDocument(param)),
  );
}

export function isTrackedChangeLabelMessage(value: unknown): value is TrackedChangeLabelMessage {
  if (typeof value !== 'object' || value === null || !('code' in value)) return false;
  const { code } = value;
  if (typeof code !== 'string' || code.length === 0) return false;
  if (!('params' in value) || value.params === undefined) return true;
  const { params } = value;
  if (typeof params !== 'object' || params === null) return false;
  return Object.values(params).every(
    (param) =>
      typeof param === 'string' ||
      typeof param === 'number' ||
      (typeof param === 'object' &&
        param !== null &&
        (('excerpt' in param && typeof param.excerpt === 'string') || isTrackedChangeLabelMessage(param))),
  );
}

function labelParamsEqual(a: TrackedChangeLabelParam, b: TrackedChangeLabelParam): boolean {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (isDocumentExcerpt(a) || isDocumentExcerpt(b)) {
    return isDocumentExcerpt(a) && isDocumentExcerpt(b) && a.excerpt === b.excerpt;
  }
  return trackedChangeLabelMessagesEqual(a, b);
}

export function trackedChangeLabelMessagesEqual(
  a: TrackedChangeLabelMessage | null | undefined,
  b: TrackedChangeLabelMessage | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.code !== b.code) return false;
  const aParams = Object.entries(a.params ?? {});
  const bParams = b.params ?? {};
  if (aParams.length !== Object.keys(bParams).length) return false;
  return aParams.every(([name, param]) => {
    const other = bParams[name];
    return other !== undefined && labelParamsEqual(param, other);
  });
}
