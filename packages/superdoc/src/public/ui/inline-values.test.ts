import { describe, expect, it } from 'vite-plus/test';
import { normalizeLayoutFontFamily, projectionRunSelectionLength } from './inline-values.js';

describe('projectionRunSelectionLength', () => {
  it('counts painted deleted text as zero selection characters', () => {
    expect(projectionRunSelectionLength({ text: 'gone', trackedChange: { kind: 'delete' } })).toBe(0);
  });

  it('keeps inserted text selectable', () => {
    expect(projectionRunSelectionLength({ text: 'new', trackedChange: { kind: 'insert' } })).toBe(3);
  });
});

describe('normalizeLayoutFontFamily', () => {
  it('returns the first family without surrounding quotes', () => {
    expect(normalizeLayoutFontFamily('"Calibri Light", sans-serif')).toBe('Calibri Light');
    expect(normalizeLayoutFontFamily(" 'Times New Roman' ")).toBe('Times New Roman');
    expect(normalizeLayoutFontFamily('a""')).toBe('a');
    expect(normalizeLayoutFontFamily('"a"b"')).toBe('a"b');
  });

  it('ignores quote-only and generic families', () => {
    expect(normalizeLayoutFontFamily('""')).toBeUndefined();
    expect(normalizeLayoutFontFamily("'serif'")).toBeUndefined();
    expect(normalizeLayoutFontFamily(42)).toBeUndefined();
  });

  it('keeps interior quotes of a 200,000-character family name', () => {
    const family = `x${'"'.repeat(200_000)}x`;

    expect(normalizeLayoutFontFamily(family)).toBe(family);
  });
});
