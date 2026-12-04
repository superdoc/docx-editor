export const RTL_DATE_LIKE_TOKEN_RE = /^-?\d+(?:[./-]\d+)+$/;

export const STRONG_RTL_CHAR_RE = /[\u0590-\u08FF\p{Script=Hebrew}\p{Script=Arabic}]/u;

export const LATIN_DIGIT_NEUTRAL_ONLY_RE = /^[\s0-9A-Za-z./\-_:,+()]+$/;

const RLM = '\u200F';

const isArabicBidiLanguage = (language: string | undefined): boolean => /^ar(?:[-_]|$)/iu.test(language?.trim() ?? '');

export const normalizeRtlDateTokenForWordParity = (text: string, bidiLanguage: string | undefined): string => {
  if (!isArabicBidiLanguage(bidiLanguage) || !RTL_DATE_LIKE_TOKEN_RE.test(text)) {
    return text;
  }
  return text.replace(/[./-]/g, (separator) => `${RLM}${separator}${RLM}`);
};

export type RunDirAttribute = 'rtl' | 'ltr' | null;

export const resolveRunDirectionAttribute = (opts: {
  runText: string | undefined;
  effectiveText: string;
  isRtlTagged: boolean;
  bidiLanguage?: string;
}): RunDirAttribute => {
  if (opts.isRtlTagged) {
    const sample = (opts.runText ?? opts.effectiveText).trim();
    if (!sample) return 'rtl';
    if (RTL_DATE_LIKE_TOKEN_RE.test(sample)) return isArabicBidiLanguage(opts.bidiLanguage) ? 'rtl' : 'ltr';
    if (STRONG_RTL_CHAR_RE.test(sample)) return 'rtl';
    if (LATIN_DIGIT_NEUTRAL_ONLY_RE.test(sample)) return null;
    return 'rtl';
  }

  if (typeof opts.runText === 'string' && RTL_DATE_LIKE_TOKEN_RE.test(opts.runText)) {
    return 'ltr';
  }

  return null;
};
