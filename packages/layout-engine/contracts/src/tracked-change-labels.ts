import { formatUiMessage } from '@superdoc/common/helpers/format-ui-message';

export const TRACKED_CHANGE_LIST_LABELS = {
  mergedListItems: 'Merged list items',
  splitListItem: 'Split list item',
  addedToList: 'Added to list',
  addedItemsToList: '{count, plural, one {Added # item to a list} other {Added # items to a list}}',
  removedFromList: 'Removed from list',
  removedItemsFromList: '{count, plural, one {Removed # item from list} other {Removed # items from list}}',
  indentedItem: 'Indented item',
  indentedItems: '{count, plural, one {Indented # item} other {Indented # items}}',
  outdentedItem: 'Outdented item',
  outdentedItems: '{count, plural, one {Outdented # item} other {Outdented # items}}',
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
  changedListFormattingItems: 'Changed list formatting ({count, plural, one {# item} other {# items}})',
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
  addedPageBreak: 'Added page break',
  deletedPageBreak: 'Deleted page break',
  deletedParagraphBreak: 'Deleted paragraph break',
  addedParagraph: 'Added paragraph',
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
  lineSpacingLines: '{count, plural, one {# line} other {# lines}}',
  mergedCells: 'Merged cells',
  splitCells: 'Split cells',
  splitTable: 'Split table',
  tableCellMergeCaption: 'table cell merge',
  cellMergeCaption: 'cell merge',
  tableCellSplitCaption: 'table cell split',
  pointsValue: '{value} pt',
  inchesValue: '{value}"',
  fontSizeValue: '{value}pt',
} as const;

export type TrackedChangeListLabelCode = keyof typeof TRACKED_CHANGE_LIST_LABELS;

export type TrackedChangeLabelCode = keyof typeof TRACKED_CHANGE_ROW_LABELS | TrackedChangeListLabelCode;

export type TrackedChangeDocumentExcerpt = { readonly excerpt: string };

export type TrackedChangeLabelParam = string | number | TrackedChangeDocumentExcerpt | TrackedChangeLabelMessage;

export type TrackedChangeLabelNumber = { readonly code: TrackedChangeLabelCode; readonly value: number };

export type TrackedChangeLabelMessage = {
  readonly code: TrackedChangeLabelCode;
  readonly params?: Readonly<Record<string, TrackedChangeLabelParam>>;
  readonly numbers?: Readonly<Record<string, TrackedChangeLabelNumber>>;
};

export type TrackedChangeNumberFormatter = (value: number) => string;

export type TrackedChangeLabelLookup = (
  key: string,
  params?: Readonly<Record<string, string | number>>,
) => string | undefined;

const TRACKED_CHANGE_LABEL_AREA = 'trackChanges';

const ENGLISH_LOCALE = 'en';

function isDocumentExcerpt(param: TrackedChangeLabelParam): param is TrackedChangeDocumentExcerpt {
  return typeof param === 'object' && 'excerpt' in param;
}

type EnglishTemplate = (code: TrackedChangeLabelCode) => string | undefined;

function localizedNumber(
  message: TrackedChangeLabelMessage,
  name: string,
  english: EnglishTemplate,
  lookup: TrackedChangeLabelLookup | undefined,
  formatNumber: TrackedChangeNumberFormatter | undefined,
): string | undefined {
  const numbers = message.numbers;
  if (!formatNumber || !numbers || !Object.prototype.hasOwnProperty.call(numbers, name)) return undefined;
  const number = numbers[name];
  if (!number) return undefined;
  const measured = trackedChangeLabel(number.code, { value: formatNumber(number.value) });
  return fillTrackedChangeLabel(measured, english, lookup, undefined);
}

function fillTrackedChangeLabel(
  message: TrackedChangeLabelMessage,
  english: EnglishTemplate,
  lookup: TrackedChangeLabelLookup | undefined,
  formatNumber: TrackedChangeNumberFormatter | undefined,
): string | undefined {
  const params: Record<string, string | number> = {};
  for (const [name, param] of Object.entries(message.params ?? {})) {
    const number = localizedNumber(message, name, english, lookup, formatNumber);
    if (number !== undefined) params[name] = number;
    else if (typeof param === 'string' || typeof param === 'number') params[name] = param;
    else if (isDocumentExcerpt(param)) params[name] = param.excerpt;
    else params[name] = fillTrackedChangeLabel(param, english, lookup, formatNumber) ?? param.code;
  }
  const translated = lookup?.(`${TRACKED_CHANGE_LABEL_AREA}.${message.code}`, params);
  if (translated !== undefined) return translated;
  const template = english(message.code);
  return template === undefined ? undefined : formatUiMessage(template, params, ENGLISH_LOCALE);
}

export function trackedChangeLabel(
  code: TrackedChangeLabelCode,
  params?: Readonly<Record<string, TrackedChangeLabelParam>>,
  numbers?: Readonly<Record<string, TrackedChangeLabelNumber>>,
): TrackedChangeLabelMessage {
  if (!params) return { code };
  return numbers ? { code, params, numbers } : { code, params };
}

function isListLabelCode(code: string): code is TrackedChangeListLabelCode {
  return Object.prototype.hasOwnProperty.call(TRACKED_CHANGE_LIST_LABELS, code);
}

export function formatTrackedChangeLabel(
  message: TrackedChangeLabelMessage,
  lookup?: TrackedChangeLabelLookup,
  formatNumber?: TrackedChangeNumberFormatter,
): string {
  const english: EnglishTemplate = (code) =>
    isListLabelCode(code) ? TRACKED_CHANGE_LIST_LABELS[code] : TRACKED_CHANGE_ROW_LABELS[code];
  return fillTrackedChangeLabel(message, english, lookup, formatNumber) ?? message.code;
}

export function formatTrackedChangeListLabel(message: TrackedChangeLabelMessage): string {
  const english: EnglishTemplate = (code) => (isListLabelCode(code) ? TRACKED_CHANGE_LIST_LABELS[code] : undefined);
  return fillTrackedChangeLabel(message, english, undefined, undefined) ?? message.code;
}

export function translateTrackedChangeLabel(
  message: TrackedChangeLabelMessage,
  lookup: TrackedChangeLabelLookup,
  formatNumber?: TrackedChangeNumberFormatter,
): string | undefined {
  return fillTrackedChangeLabel(message, () => undefined, lookup, formatNumber);
}

export function trackedChangeLabelQuotesDocument(message: TrackedChangeLabelMessage): boolean {
  return Object.values(message.params ?? {}).some(
    (param) => typeof param === 'object' && (isDocumentExcerpt(param) || trackedChangeLabelQuotesDocument(param)),
  );
}

function isTrackedChangeLabelNumber(value: unknown): value is TrackedChangeLabelNumber {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    typeof value.code === 'string' &&
    value.code.length > 0 &&
    'value' in value &&
    typeof value.value === 'number' &&
    Number.isFinite(value.value)
  );
}

function hasValidNumbers(value: object): boolean {
  if (!('numbers' in value) || value.numbers === undefined) return true;
  const { numbers } = value;
  return typeof numbers === 'object' && numbers !== null && Object.values(numbers).every(isTrackedChangeLabelNumber);
}

export function isTrackedChangeLabelMessage(value: unknown): value is TrackedChangeLabelMessage {
  if (typeof value !== 'object' || value === null || !('code' in value)) return false;
  const { code } = value;
  if (typeof code !== 'string' || code.length === 0) return false;
  if (!hasValidNumbers(value)) return false;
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

function labelNumbersEqual(a: TrackedChangeLabelMessage, b: TrackedChangeLabelMessage): boolean {
  const aNumbers = Object.entries(a.numbers ?? {});
  const bNumbers = b.numbers ?? {};
  if (aNumbers.length !== Object.keys(bNumbers).length) return false;
  return aNumbers.every(([name, number]) => {
    const other = bNumbers[name];
    return other !== undefined && other.code === number.code && other.value === number.value;
  });
}

export function trackedChangeLabelMessagesEqual(
  a: TrackedChangeLabelMessage | null | undefined,
  b: TrackedChangeLabelMessage | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.code !== b.code || !labelNumbersEqual(a, b)) return false;
  const aParams = Object.entries(a.params ?? {});
  const bParams = b.params ?? {};
  if (aParams.length !== Object.keys(bParams).length) return false;
  return aParams.every(([name, param]) => {
    const other = bParams[name];
    return other !== undefined && labelParamsEqual(param, other);
  });
}
