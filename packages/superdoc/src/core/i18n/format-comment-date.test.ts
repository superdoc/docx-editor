import { describe, expect, it } from 'vite-plus/test';
import { createCommentDateFormatter } from './format-comment-date.js';

const english = createCommentDateFormatter('en', 'en');
const portuguese = createCommentDateFormatter('pt-BR', 'pt-BR');

describe('English comment dates', () => {
  it('keeps the historical shape', () => {
    expect(english(new Date(2025, 0, 5, 15, 5).getTime())).toBe('3:05PM Jan 5');
  });

  it('formats a morning timestamp with AM and padded minutes', () => {
    expect(english(new Date(2024, 0, 15, 9, 5).getTime())).toBe('9:05AM Jan 15');
  });

  it('displays midnight and noon as 12', () => {
    expect(english(new Date(2024, 11, 31, 0, 0).getTime())).toBe('12:00AM Dec 31');
    expect(english(new Date(2024, 6, 4, 12, 45).getTime())).toBe('12:45PM Jul 4');
  });

  it('pads single-digit minutes with a leading zero', () => {
    expect(english(new Date(2024, 2, 2, 8, 9).getTime())).toBe('8:09AM Mar 2');
  });

  it('keeps the historical shape for any English locale', () => {
    const british = createCommentDateFormatter('en', 'en-GB');
    expect(british(new Date(2025, 0, 5, 15, 5).getTime())).toBe('3:05PM Jan 5');
  });
});

describe('localized comment dates', () => {
  it('uses the 24-hour clock and Portuguese month names in pt-BR', () => {
    expect(portuguese(new Date(2025, 0, 5, 15, 5).getTime())).toBe('15:05 5 de jan.');
    expect(portuguese(new Date(2025, 0, 5, 9, 5).getTime())).toBe('09:05 5 de jan.');
  });

  it('formats with the requested regional variant', () => {
    const european = createCommentDateFormatter('pt-BR', 'pt-PT');
    expect(european(new Date(2025, 0, 5, 9, 5).getTime())).toBe('09:05 5/01');
  });
});

describe('timestamps given as strings or dates', () => {
  it('formats an ISO string the way a number is formatted', () => {
    expect(english('2025-01-05T15:05:00')).toBe('3:05PM Jan 5');
    expect(portuguese('2025-01-05T15:05:00')).toBe('15:05 5 de jan.');
  });

  it('formats a Date', () => {
    expect(english(new Date(2025, 0, 5, 15, 5))).toBe('3:05PM Jan 5');
  });
});

describe('invalid timestamps', () => {
  it('renders an empty string', () => {
    expect(english(Number.NaN)).toBe('');
    expect(english('not a date')).toBe('');
    expect(portuguese(Number.POSITIVE_INFINITY)).toBe('');
  });
});
