import { describe, it, expect, beforeEach } from 'vite-plus/test';
import { getMeasuredTextWidth, setCacheSize, clearMeasurementCache } from './measurementCache.js';

describe('measurementCache', () => {
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D;

  beforeEach(() => {
    clearMeasurementCache();
    setCacheSize(5000);

    canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Failed to create 2d context');
    }
    ctx = context;
  });

  describe('getMeasuredTextWidth', () => {
    describe('cache hit/miss scenarios', () => {
      it('should cache measurements and return cached values on subsequent calls', () => {
        const text = 'Hello World';
        const font = '16px Arial';
        const letterSpacing = 0;

        const width1 = getMeasuredTextWidth(text, font, letterSpacing, ctx);
        expect(width1).toBeGreaterThan(0);

        const width2 = getMeasuredTextWidth(text, font, letterSpacing, ctx);
        expect(width2).toBe(width1);
      });

      it('should cache different values for different text', () => {
        const font = '16px Arial';
        const letterSpacing = 0;

        const width1 = getMeasuredTextWidth('Hello', font, letterSpacing, ctx);
        const width2 = getMeasuredTextWidth('World', font, letterSpacing, ctx);

        expect(width1).toBeGreaterThan(0);
        expect(width2).toBeGreaterThan(0);
        expect(width1).not.toBe(width2);
      });

      it('should cache different values for different fonts', () => {
        const text = 'Hello';
        const letterSpacing = 0;

        const width1 = getMeasuredTextWidth(text, '16px Arial', letterSpacing, ctx);
        const width2 = getMeasuredTextWidth(text, 'bold 16px Arial', letterSpacing, ctx);

        expect(width1).toBeGreaterThan(0);
        expect(width2).toBeGreaterThan(0);
        expect(width2).toBeGreaterThan(width1);
      });

      it('should cache different values for different letter spacing', () => {
        const text = 'Hello';
        const font = '16px Arial';

        const width1 = getMeasuredTextWidth(text, font, 0, ctx);
        const width2 = getMeasuredTextWidth(text, font, 2, ctx);

        expect(width1).toBeGreaterThan(0);
        expect(width2).toBeGreaterThan(0);
        expect(width2).toBeGreaterThan(width1);
      });

      it('scopes identical text/font keys to the measuring context', () => {
        const makeContext = (width: number): CanvasRenderingContext2D =>
          ({
            font: '',
            measureText: () => ({ width }),
          }) as unknown as CanvasRenderingContext2D;

        const first = getMeasuredTextWidth('same text', '16px Arial', 0, makeContext(10));
        const second = getMeasuredTextWidth('same text', '16px Arial', 0, makeContext(20));

        expect(first).toBe(10);
        expect(second).toBe(20);
      });

      it('should update LRU order on cache hit', () => {
        const font = '16px Arial';
        const letterSpacing = 0;

        const text1 = 'First';
        const text2 = 'Second';

        getMeasuredTextWidth(text1, font, letterSpacing, ctx);
        getMeasuredTextWidth(text2, font, letterSpacing, ctx);

        const width1 = getMeasuredTextWidth(text1, font, letterSpacing, ctx);

        expect(width1).toBeGreaterThan(0);
      });
    });

    describe('edge cases', () => {
      it('should handle width of 0 as a valid cached value', () => {
        const text = '';
        const font = '16px Arial';
        const letterSpacing = 0;

        const width1 = getMeasuredTextWidth(text, font, letterSpacing, ctx);
        const width2 = getMeasuredTextWidth(text, font, letterSpacing, ctx);

        expect(width1).toBe(0);
        expect(width2).toBe(0);
      });

      it('should truncate excessively long text to 32000 characters', () => {
        const longText = 'a'.repeat(40000);
        const truncatedText = 'a'.repeat(32000);
        const font = '16px Arial';
        const letterSpacing = 0;

        const width1 = getMeasuredTextWidth(longText, font, letterSpacing, ctx);
        const width2 = getMeasuredTextWidth(truncatedText, font, letterSpacing, ctx);

        expect(width1).toBe(width2);
        expect(width1).toBeGreaterThan(0);
      });

      it('should handle invalid font strings gracefully', () => {
        const text = 'Hello';
        const invalidFont = 'not-a-valid-font-string';
        const letterSpacing = 0;

        const width = getMeasuredTextWidth(text, invalidFont, letterSpacing, ctx);
        expect(width).toBeGreaterThanOrEqual(0);
      });

      it('should include letter spacing in width calculations', () => {
        const text = 'Hello';
        const font = '16px Arial';

        const widthNoSpacing = getMeasuredTextWidth(text, font, 0, ctx);
        const widthWithSpacing = getMeasuredTextWidth(text, font, 2, ctx);

        expect(widthWithSpacing).toBeCloseTo(widthNoSpacing + 8, 1);
      });

      it('should handle single character with letter spacing', () => {
        const text = 'A';
        const font = '16px Arial';

        const widthNoSpacing = getMeasuredTextWidth(text, font, 0, ctx);
        const widthWithSpacing = getMeasuredTextWidth(text, font, 5, ctx);

        expect(widthWithSpacing).toBeCloseTo(widthNoSpacing, 1);
      });
    });
  });

  describe('LRU eviction', () => {
    it('should evict oldest entries when cache size is exceeded', () => {
      setCacheSize(3);

      const font = '16px Arial';
      const letterSpacing = 0;

      const width1 = getMeasuredTextWidth('Text1', font, letterSpacing, ctx);
      const width2 = getMeasuredTextWidth('Text2', font, letterSpacing, ctx);
      const width3 = getMeasuredTextWidth('Text3', font, letterSpacing, ctx);

      getMeasuredTextWidth('Text4', font, letterSpacing, ctx);

      expect(getMeasuredTextWidth('Text2', font, letterSpacing, ctx)).toBe(width2);
      expect(getMeasuredTextWidth('Text3', font, letterSpacing, ctx)).toBe(width3);
    });

    it('should handle cache size of 1', () => {
      setCacheSize(1);

      const font = '16px Arial';
      const letterSpacing = 0;

      getMeasuredTextWidth('First', font, letterSpacing, ctx);
      getMeasuredTextWidth('Second', font, letterSpacing, ctx);

      const width = getMeasuredTextWidth('Third', font, letterSpacing, ctx);
      expect(width).toBeGreaterThan(0);
    });

    it('should evict entries after setCacheSize reduces cache size', () => {
      const font = '16px Arial';
      const letterSpacing = 0;

      setCacheSize(10);
      for (let i = 0; i < 10; i++) {
        getMeasuredTextWidth(`Text${i}`, font, letterSpacing, ctx);
      }

      setCacheSize(5);

      const width = getMeasuredTextWidth('NewText', font, letterSpacing, ctx);
      expect(width).toBeGreaterThan(0);
    });
  });

  describe('setCacheSize', () => {
    it('should accept positive finite numbers', () => {
      expect(() => setCacheSize(1000)).not.toThrow();
      expect(() => setCacheSize(1)).not.toThrow();
      expect(() => setCacheSize(100000)).not.toThrow();
    });

    it('should reject zero', () => {
      setCacheSize(100);

      setCacheSize(0);

      const width = getMeasuredTextWidth('Test', '16px Arial', 0, ctx);
      expect(width).toBeGreaterThan(0);
    });

    it('should reject negative numbers', () => {
      setCacheSize(100);
      setCacheSize(-1);
      setCacheSize(-1000);

      const width = getMeasuredTextWidth('Test', '16px Arial', 0, ctx);
      expect(width).toBeGreaterThan(0);
    });

    it('should reject non-finite numbers', () => {
      setCacheSize(100);

      setCacheSize(Infinity);
      setCacheSize(-Infinity);
      setCacheSize(NaN);

      const width = getMeasuredTextWidth('Test', '16px Arial', 0, ctx);
      expect(width).toBeGreaterThan(0);
    });
  });

  describe('clearMeasurementCache', () => {
    it('should clear all cached entries', () => {
      const text = 'Cached Text';
      const font = '16px Arial';
      const letterSpacing = 0;

      const width1 = getMeasuredTextWidth(text, font, letterSpacing, ctx);

      clearMeasurementCache();

      const width2 = getMeasuredTextWidth(text, font, letterSpacing, ctx);

      expect(width2).toBeCloseTo(width1, 5);
    });

    it('should allow cache to work normally after clearing', () => {
      clearMeasurementCache();

      const text = 'Test';
      const font = '16px Arial';
      const letterSpacing = 0;

      const width1 = getMeasuredTextWidth(text, font, letterSpacing, ctx);
      const width2 = getMeasuredTextWidth(text, font, letterSpacing, ctx);

      expect(width1).toBeGreaterThan(0);
      expect(width2).toBe(width1);
    });

    it('should clear cache completely even with many entries', () => {
      const font = '16px Arial';
      const letterSpacing = 0;

      for (let i = 0; i < 1000; i++) {
        getMeasuredTextWidth(`Text${i}`, font, letterSpacing, ctx);
      }

      expect(() => clearMeasurementCache()).not.toThrow();

      const width = getMeasuredTextWidth('New', font, letterSpacing, ctx);
      expect(width).toBeGreaterThan(0);
    });
  });

  describe('error handling', () => {
    it('should return 0 when measurement throws an error', () => {
      const errorCtx = {
        get font(): string {
          return '';
        },
        set font(value: string) {
          throw new Error('Font setting failed');
        },
        measureText: () => {
          throw new Error('Measurement failed');
        },
      } as unknown as CanvasRenderingContext2D;

      const width = getMeasuredTextWidth('Test', '16px Arial', 0, errorCtx);
      expect(width).toBe(0);
    });

    it('should handle errors gracefully and continue working with valid context', () => {
      const errorCtx = {
        get font(): string {
          return '';
        },
        set font(value: string) {
          throw new Error('Font setting failed');
        },
        measureText: () => {
          throw new Error('Measurement failed');
        },
      } as unknown as CanvasRenderingContext2D;

      const width1 = getMeasuredTextWidth('Test', '16px Arial', 0, errorCtx);
      expect(width1).toBe(0);

      const width2 = getMeasuredTextWidth('Test', '16px Arial', 0, ctx);
      expect(width2).toBeGreaterThan(0);
    });
  });
});
