import { describe, expect, it } from 'vite-plus/test';
import {
  resolveRunDirectionAttribute,
  normalizeRtlDateTokenForWordParity,
  RTL_DATE_LIKE_TOKEN_RE,
  STRONG_RTL_CHAR_RE,
  LATIN_DIGIT_NEUTRAL_ONLY_RE,
} from './run-direction.js';

describe('resolveRunDirectionAttribute', () => {
  describe('rtl-tagged runs', () => {
    it('returns "rtl" for Hebrew text', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: 'שלום',
          effectiveText: 'שלום',
          isRtlTagged: true,
        }),
      ).toBe('rtl');
    });

    it('returns "rtl" for Arabic text', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: 'مرحبا',
          effectiveText: 'مرحبا',
          isRtlTagged: true,
        }),
      ).toBe('rtl');
    });

    it('returns null for Latin-only text (Word-parity: §17.3.2.30 unspecified)', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: 'Hello',
          effectiveText: 'Hello',
          isRtlTagged: true,
        }),
      ).toBe(null);
    });

    it('returns null for digit-only text', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: '2026',
          effectiveText: '2026',
          isRtlTagged: true,
        }),
      ).toBe(null);
    });

    it('returns "ltr" for Hebrew date-like numeric (keeps Word date order)', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: '26/07/2026',
          effectiveText: '26/07/2026',
          isRtlTagged: true,
          bidiLanguage: 'he-IL',
        }),
      ).toBe('ltr');
    });

    it('returns "rtl" for Arabic date-like numeric', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: '23/03/2026',
          effectiveText: '23/03/2026',
          isRtlTagged: true,
          bidiLanguage: 'ar-SA',
        }),
      ).toBe('rtl');
    });

    it('returns "rtl" for mixed strong-RTL + Latin (Hebrew present)', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: 'first שלום',
          effectiveText: 'first שלום',
          isRtlTagged: true,
        }),
      ).toBe('rtl');
    });

    it('returns "rtl" for empty text (honor source signal when no content)', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: '',
          effectiveText: '',
          isRtlTagged: true,
        }),
      ).toBe('rtl');
    });

    it('returns "rtl" for whitespace-only text', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: '   ',
          effectiveText: '   ',
          isRtlTagged: true,
        }),
      ).toBe('rtl');
    });

    it('returns "rtl" for text that is neither Latin nor strong-RTL', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: '世界',
          effectiveText: '世界',
          isRtlTagged: true,
        }),
      ).toBe('rtl');
    });

    it('uses effectiveText when runText is undefined', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: undefined,
          effectiveText: 'שלום',
          isRtlTagged: true,
        }),
      ).toBe('rtl');
    });
  });

  describe('non-rtl-tagged runs', () => {
    it('returns "ltr" for date-like numeric (Word-parity in RTL paragraph)', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: '2026-03-15',
          effectiveText: '2026-03-15',
          isRtlTagged: false,
        }),
      ).toBe('ltr');
    });

    it('returns null for plain Latin (let paragraph + UBA decide)', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: 'Hello',
          effectiveText: 'Hello',
          isRtlTagged: false,
        }),
      ).toBe(null);
    });

    it('returns null for Hebrew text without w:rtl (paragraph context resolves)', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: 'שלום',
          effectiveText: 'שלום',
          isRtlTagged: false,
        }),
      ).toBe(null);
    });

    it('returns null when runText is undefined (no date pattern to match)', () => {
      expect(
        resolveRunDirectionAttribute({
          runText: undefined,
          effectiveText: '2026-03-15',
          isRtlTagged: false,
        }),
      ).toBe(null);
    });
  });
});

describe('normalizeRtlDateTokenForWordParity', () => {
  it('leaves Hebrew date text unchanged', () => {
    expect(normalizeRtlDateTokenForWordParity('26/07/2026', 'he-IL')).toBe('26/07/2026');
  });

  it('preserves the Arabic date marker contract', () => {
    expect(normalizeRtlDateTokenForWordParity('23/03/2026', 'ar-SA')).toBe('23\u200F/\u200F03\u200F/\u200F2026');
  });
});

describe('regex coverage smoke tests', () => {
  it('RTL_DATE_LIKE_TOKEN_RE matches numeric dates', () => {
    expect(RTL_DATE_LIKE_TOKEN_RE.test('2026-03-15')).toBe(true);
    expect(RTL_DATE_LIKE_TOKEN_RE.test('15/03/2026')).toBe(true);
    expect(RTL_DATE_LIKE_TOKEN_RE.test('1.2.3')).toBe(true);
    expect(RTL_DATE_LIKE_TOKEN_RE.test('-2026-03')).toBe(true);
    expect(RTL_DATE_LIKE_TOKEN_RE.test('2026')).toBe(false);
    expect(RTL_DATE_LIKE_TOKEN_RE.test('a-b-c')).toBe(false);
  });

  it('STRONG_RTL_CHAR_RE matches Hebrew and Arabic core blocks', () => {
    expect(STRONG_RTL_CHAR_RE.test('שלום')).toBe(true);
    expect(STRONG_RTL_CHAR_RE.test('مرحبا')).toBe(true);
    expect(STRONG_RTL_CHAR_RE.test('Hello')).toBe(false);
    expect(STRONG_RTL_CHAR_RE.test('2026')).toBe(false);
  });

  it('STRONG_RTL_CHAR_RE matches Hebrew/Arabic presentation forms', () => {
    expect(STRONG_RTL_CHAR_RE.test('\uFB21')).toBe(true);
    expect(STRONG_RTL_CHAR_RE.test('\uFB4F')).toBe(true);
    expect(STRONG_RTL_CHAR_RE.test('\uFB50')).toBe(true);
    expect(STRONG_RTL_CHAR_RE.test('\uFDF2')).toBe(true);
    expect(STRONG_RTL_CHAR_RE.test('\uFE70')).toBe(true);
    expect(STRONG_RTL_CHAR_RE.test('\uFEFC')).toBe(true);
  });

  it('STRONG_RTL_CHAR_RE excludes noncharacters and the BOM', () => {
    expect(STRONG_RTL_CHAR_RE.test('\uFDD0')).toBe(false);
    expect(STRONG_RTL_CHAR_RE.test('\uFDEF')).toBe(false);
    expect(STRONG_RTL_CHAR_RE.test('\uFEFF')).toBe(false);
  });

  it('LATIN_DIGIT_NEUTRAL_ONLY_RE matches Latin + digit + neutral chars', () => {
    expect(LATIN_DIGIT_NEUTRAL_ONLY_RE.test('Hello world')).toBe(true);
    expect(LATIN_DIGIT_NEUTRAL_ONLY_RE.test('copy 2')).toBe(true);
    expect(LATIN_DIGIT_NEUTRAL_ONLY_RE.test('a/b-c.d')).toBe(true);
    expect(LATIN_DIGIT_NEUTRAL_ONLY_RE.test('שלום')).toBe(false);
    expect(LATIN_DIGIT_NEUTRAL_ONLY_RE.test('Hello שלום')).toBe(false);
  });
});
