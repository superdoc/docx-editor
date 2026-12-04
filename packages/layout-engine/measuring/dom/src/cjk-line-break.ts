export const KINSOKU_FORBIDDEN_LINE_START = new Set('、。，．：；！？）］｝〉》」』】〕…‥ー々ゝゞヽヾ'.split(''));

export const KINSOKU_FORBIDDEN_LINE_END = new Set('（［｛〈《「『【〔'.split(''));

export const KINSOKU_MAX_HANG = 2;

export const KINSOKU_MAX_CARRY = 2;

const CJK_BREAK_OPPORTUNITY_PATTERN =
  /[\u1100-\u11FF\u2E80-\u2EFF\u3000-\u303F\u3040-\u30FF\u3130-\u318F\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]|[\uD840-\uD8BF][\uDC00-\uDFFF]/;

const CJK_SINGLE_CODE_POINT_PATTERN = new RegExp(`^(?:${CJK_BREAK_OPPORTUNITY_PATTERN.source})$`);

export const hasCjkBreakOpportunity = (text: string): boolean =>
  text.length > 1 && CJK_BREAK_OPPORTUNITY_PATTERN.test(text);

export const isCjkBreakOpportunityChar = (char: string): boolean =>
  Boolean(char) && CJK_SINGLE_CODE_POINT_PATTERN.test(char);

const isLowSurrogateAt = (text: string, index: number): boolean => {
  const code = text.charCodeAt(index);
  return code >= 0xdc00 && code <= 0xdfff;
};

export const nextCodePointBoundary = (text: string, index: number): number => {
  if (index >= text.length) return text.length;
  const code = text.charCodeAt(index);
  const isHighSurrogate = code >= 0xd800 && code <= 0xdbff;
  return isHighSurrogate && index + 1 < text.length && isLowSurrogateAt(text, index + 1) ? index + 2 : index + 1;
};

export const alignToCodePointBoundary = (text: string, index: number): number =>
  index > 0 && index < text.length && isLowSurrogateAt(text, index) ? index - 1 : index;

export const codePointAt = (text: string, index: number): string =>
  text.slice(index, nextCodePointBoundary(text, index));

export const isLatinRunChar = (char: string): boolean => {
  if (!char) return false;
  const code = char.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 0x00c0 && code <= 0x024f)
  );
};

export const firstBreakUnit = (text: string): string => {
  if (!text) return text;
  if (!isLatinRunChar(text[0])) return codePointAt(text, 0);
  let end = 1;
  while (end < text.length && isLatinRunChar(text[end])) end += 1;
  return text.slice(0, end);
};

export const resolveKinsokuBoundary = (text: string, rangeStart: number, greedyEnd: number): number => {
  let boundary = greedyEnd;

  let hung = 0;
  while (boundary < text.length && hung < KINSOKU_MAX_HANG && KINSOKU_FORBIDDEN_LINE_START.has(text[boundary])) {
    boundary += 1;
    hung += 1;
  }

  let carried = 0;
  while (
    boundary - 1 > rangeStart &&
    carried < KINSOKU_MAX_CARRY &&
    KINSOKU_FORBIDDEN_LINE_END.has(text[boundary - 1])
  ) {
    boundary -= 1;
    carried += 1;
  }

  let pulled = 0;
  while (boundary < text.length && pulled < KINSOKU_MAX_CARRY && KINSOKU_FORBIDDEN_LINE_END.has(text[boundary - 1])) {
    boundary = nextCodePointBoundary(text, boundary);
    pulled += 1;
  }

  if (boundary < text.length && isLatinRunChar(text[boundary - 1]) && isLatinRunChar(text[boundary])) {
    let latinStart = boundary - 1;
    while (latinStart > rangeStart && isLatinRunChar(text[latinStart - 1])) latinStart -= 1;
    if (latinStart > rangeStart) boundary = latinStart;
  }

  return alignToCodePointBoundary(text, boundary);
};
