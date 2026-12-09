import { describe, it, expect } from 'vitest';
import { canImportImageSource, normalizeImportedImageSource, skippedImageSourceReason } from './importedImageSource.js';

describe('canImportImageSource', () => {
  const fetchedSources = [
    'http://127.0.0.1/a.png',
    'https://example.com/a.png',
    '//example.com/a.png',
    'blob:http://localhost/1234',
    'file:///tmp/a.png',
    'images/a.png',
    '/a.png',
  ];

  it('keeps data URIs and DOCX package paths outside the browser', () => {
    expect(canImportImageSource('data:image/png;base64,iVBORw0KGgo=', false)).toBe(true);
    expect(canImportImageSource(' DATA:image/png;base64,AA== ', false)).toBe(true);
    expect(canImportImageSource('word/media/image1.png', false)).toBe(true);
  });

  it('drops every other source outside the browser', () => {
    for (const src of fetchedSources) {
      expect(canImportImageSource(src, false)).toBe(false);
      expect(canImportImageSource(` ${src} `, false)).toBe(false);
    }
  });

  it('keeps every source in a browser', () => {
    for (const src of fetchedSources) {
      expect(canImportImageSource(src, true)).toBe(true);
    }
  });

  it('treats the test runner, which runs in Node, as outside the browser', () => {
    expect(canImportImageSource('https://example.com/a.png')).toBe(false);
  });
});

describe('normalizeImportedImageSource', () => {
  it('writes the data URI scheme in lowercase', () => {
    expect(normalizeImportedImageSource('DATA:image/png;base64,AA==')).toBe('data:image/png;base64,AA==');
    expect(normalizeImportedImageSource(' Data:image/png;base64,AA==')).toBe('data:image/png;base64,AA==');
  });

  it('returns other sources unchanged', () => {
    expect(normalizeImportedImageSource('https://example.com/DATA:a.png')).toBe('https://example.com/DATA:a.png');
    expect(normalizeImportedImageSource('word/media/image1.png')).toBe('word/media/image1.png');
    expect(normalizeImportedImageSource(null)).toBe(null);
  });
});

describe('skippedImageSourceReason', () => {
  it('names the kind of source without the source itself', () => {
    const signed = 'HTTPS://user:pass@example.com/a.png?X-Amz-Signature=abc';
    const reason = skippedImageSourceReason(signed);
    expect(reason).toContain('a URL with the https: scheme');
    expect(reason).not.toContain('example.com');
    expect(reason).not.toContain('X-Amz-Signature');
    expect(skippedImageSourceReason('//example.com/a.png')).toContain('a protocol-relative URL');
    expect(skippedImageSourceReason('images/a.png')).toContain('a relative URL');
  });

  it('keeps the reason short for a long source', () => {
    expect(skippedImageSourceReason(`${'x'.repeat(100_000)}:payload`)).toContain('a relative URL');
    expect(skippedImageSourceReason(`https://example.com/${'x'.repeat(100_000)}`).length).toBeLessThan(200);
  });
});
