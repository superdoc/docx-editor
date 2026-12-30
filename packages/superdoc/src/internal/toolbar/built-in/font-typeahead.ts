interface TypeaheadResult {
  matchIndex: number;
  display: string;
  selectionStart: number;
  selectionEnd: number;
}

const normalize = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toLowerCase();

export const findPrefixMatchIndex = (query: string, labels: ReadonlyArray<string>): number => {
  const q = normalize(query);
  if (!q) return -1;
  for (let i = 0; i < labels.length; i += 1) {
    if (normalize(labels[i]).startsWith(q)) return i;
  }
  return -1;
};

export const computeTypeahead = (
  query: string,
  labels: ReadonlyArray<string>,
  { autocomplete = true }: { autocomplete?: boolean } = {},
): TypeaheadResult => {
  const typed = String(query ?? '');
  const matchIndex = findPrefixMatchIndex(typed, labels);
  const completion = matchIndex >= 0 ? String(labels[matchIndex] ?? '') : '';

  if (autocomplete && matchIndex >= 0 && completion.length > typed.length) {
    return {
      matchIndex,
      display: completion,
      selectionStart: typed.length,
      selectionEnd: completion.length,
    };
  }

  return {
    matchIndex,
    display: typed,
    selectionStart: typed.length,
    selectionEnd: typed.length,
  };
};

const stripWrappingQuotes = (value: unknown): string => {
  let result = String(value ?? '').trim();
  while (
    result.length >= 2 &&
    ((result.startsWith('"') && result.endsWith('"')) || (result.startsWith("'") && result.endsWith("'")))
  ) {
    result = result.slice(1, -1).trim();
  }
  return result;
};

const isControlChar = (charCode: number): boolean => charCode <= 0x1f || charCode === 0x7f;

const isCollapsibleSpace = (charCode: number): boolean => charCode === 0x20 || charCode === 0xa0 || charCode === 0xfeff;

const stripControlChars = (value: string): string =>
  Array.from(String(value))
    .filter((char) => !isControlChar(char.charCodeAt(0)))
    .join('');

const collapseWhitespace = (value: string): string => {
  let result = '';
  let pendingSpace = false;
  for (const char of String(value)) {
    if (isCollapsibleSpace(char.charCodeAt(0))) {
      pendingSpace = result.length > 0;
      continue;
    }
    if (pendingSpace) result += ' ';
    pendingSpace = false;
    result += char;
  }
  return result;
};

export const normalizeCustomFontFamily = (value: unknown): string => {
  const firstFamily = String(value ?? '').split(',')[0] ?? '';
  const withoutControls = stripControlChars(firstFamily);
  return collapseWhitespace(stripWrappingQuotes(withoutControls)).trim();
};

// SD-3515: Word accepts font sizes from 1 to 1638 points.
const MIN_FONT_SIZE = 1;
const MAX_FONT_SIZE = 1638;

export const normalizeCustomFontSize = (value: unknown): string => {
  const cleaned = String(value ?? '').replace(/[^0-9.-]/g, '');
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed)) return '';
  const halfPoint = Math.round(parsed * 2) / 2;
  if (halfPoint < MIN_FONT_SIZE) return '';
  return String(Math.min(halfPoint, MAX_FONT_SIZE));
};
