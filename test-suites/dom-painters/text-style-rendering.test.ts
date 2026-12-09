import './setup-dom.ts';
import { describe, it, expect, beforeEach } from 'bun:test';
import { createTestPainter as createDomPainter } from './_test-utils.js';
import type { FlowBlock, Measure, Layout } from '@superdoc/contracts';

const expectCssColor = (actual: string, expectedHex: string): void => {
  const normalizedActual = actual.replace(/\s+/g, '').toLowerCase();
  let normalizedHex = expectedHex.toLowerCase();
  if (!normalizedHex.startsWith('#')) {
    normalizedHex = `#${normalizedHex}`;
  }
  if (normalizedHex.length === 4) {
    normalizedHex = `#${normalizedHex[1]}${normalizedHex[1]}${normalizedHex[2]}${normalizedHex[2]}${normalizedHex[3]}${normalizedHex[3]}`;
  }
  const r = Number.parseInt(normalizedHex.slice(1, 3), 16);
  const g = Number.parseInt(normalizedHex.slice(3, 5), 16);
  const b = Number.parseInt(normalizedHex.slice(5, 7), 16);
  const rgb = `rgb(${r},${g},${b})`;
  expect([normalizedHex, rgb]).toContain(normalizedActual);
};

describe('DomPainter text style CSS rendering', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  function createParagraphBlock(blockId: string, runs: FlowBlock['runs']): FlowBlock {
    return {
      kind: 'paragraph',
      id: blockId,
      runs,
      attrs: {},
    };
  }

  function createParagraphMeasure(lineCount: number = 1): Measure {
    return {
      kind: 'paragraph',
      lines: Array.from({ length: lineCount }, (_, i) => ({
        fromRun: 0,
        fromChar: i * 10,
        toRun: 0,
        toChar: (i + 1) * 10,
        width: 100,
        ascent: 12,
        descent: 4,
        lineHeight: 20,
      })),
      totalHeight: lineCount * 20,
    };
  }

  function createParagraphLayout(blockId: string): Layout {
    return {
      pageSize: { w: 400, h: 500 },
      pages: [
        {
          number: 1,
          fragments: [
            {
              kind: 'para',
              blockId,
              fromLine: 0,
              toLine: 1,
              x: 48,
              y: 40,
              width: 300,
            },
          ],
        },
      ],
    };
  }

  describe('textTransform CSS rendering', () => {
    it('should apply uppercase textTransform to span element', () => {
      const block = createParagraphBlock('para-1', [
        {
          text: 'hello world',
          fontFamily: 'Arial',
          fontSize: 16,
          textTransform: 'uppercase',
          pmStart: 0,
          pmEnd: 11,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-1');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.textTransform).toBe('uppercase');
    });

    it('should apply lowercase textTransform to span element', () => {
      const block = createParagraphBlock('para-2', [
        {
          text: 'HELLO WORLD',
          fontFamily: 'Arial',
          fontSize: 16,
          textTransform: 'lowercase',
          pmStart: 0,
          pmEnd: 11,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-2');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.textTransform).toBe('lowercase');
    });

    it('should apply capitalize textTransform to span element', () => {
      const block = createParagraphBlock('para-3', [
        {
          text: 'hello world',
          fontFamily: 'Arial',
          fontSize: 16,
          textTransform: 'capitalize',
          pmStart: 0,
          pmEnd: 11,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-3');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.textTransform).toBe('capitalize');
    });

    it('should apply none textTransform to span element', () => {
      const block = createParagraphBlock('para-4', [
        {
          text: 'Hello World',
          fontFamily: 'Arial',
          fontSize: 16,
          textTransform: 'none',
          pmStart: 0,
          pmEnd: 11,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-4');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.textTransform).toBe('none');
    });

    it('should not apply textTransform when undefined', () => {
      const block = createParagraphBlock('para-5', [
        {
          text: 'hello world',
          fontFamily: 'Arial',
          fontSize: 16,
          pmStart: 0,
          pmEnd: 11,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-5');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.textTransform).toBe('');
    });

    it('should handle multiple runs with different textTransform values', () => {
      const block = createParagraphBlock('para-6', [
        {
          text: 'hello',
          fontFamily: 'Arial',
          fontSize: 16,
          textTransform: 'uppercase',
          pmStart: 0,
          pmEnd: 5,
        },
        {
          text: ' ',
          fontFamily: 'Arial',
          fontSize: 16,
          pmStart: 5,
          pmEnd: 6,
        },
        {
          text: 'WORLD',
          fontFamily: 'Arial',
          fontSize: 16,
          textTransform: 'lowercase',
          pmStart: 6,
          pmEnd: 11,
        },
      ]);

      const measure = {
        kind: 'paragraph' as const,
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 2,
            toChar: 11,
            width: 100,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout = createParagraphLayout('para-6');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const spans = container.querySelectorAll('span');
      expect(spans.length).toBeGreaterThanOrEqual(2);

      const firstSpan = Array.from(spans).find((s) => s.textContent === 'hello');
      expect(firstSpan?.style.textTransform).toBe('uppercase');

      const thirdSpan = Array.from(spans).find((s) => s.textContent === 'WORLD');
      expect(thirdSpan?.style.textTransform).toBe('lowercase');
    });

    it('should work together with other text styles', () => {
      const block = createParagraphBlock('para-7', [
        {
          text: 'styled text',
          fontFamily: 'Arial',
          fontSize: 16,
          bold: true,
          italic: true,
          color: '#FF0000',
          textTransform: 'uppercase',
          pmStart: 0,
          pmEnd: 11,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-7');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.textTransform).toBe('uppercase');
      expect(span?.style.fontWeight).toBe('bold');
      expect(span?.style.fontStyle).toBe('italic');
      expectCssColor(span?.style.color ?? '', '#ff0000');
    });

    it('should apply vertical-align super for superscript', () => {
      const block = createParagraphBlock('para-va-1', [
        {
          text: '1st',
          fontFamily: 'Arial',
          fontSize: 10.4,
          vertAlign: 'superscript' as const,
          pmStart: 0,
          pmEnd: 3,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-va-1');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.lineHeight).toBe('1');
      expect(span?.style.verticalAlign).toBe('5.28px');
    });

    it('should apply vertical-align sub for subscript', () => {
      const block = createParagraphBlock('para-va-2', [
        {
          text: '2',
          fontFamily: 'Arial',
          fontSize: 10.4,
          vertAlign: 'subscript' as const,
          pmStart: 0,
          pmEnd: 1,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-va-2');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.lineHeight).toBe('1');
      expect(span?.style.verticalAlign).toBe('-2.24px');
    });

    it('should apply vertical-align with pt offset for baselineShift', () => {
      const block = createParagraphBlock('para-va-3', [
        {
          text: 'shifted',
          fontFamily: 'Arial',
          fontSize: 16,
          baselineShift: 3,
          pmStart: 0,
          pmEnd: 7,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-va-3');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.lineHeight).toBe('1');
      expect(span?.style.verticalAlign).toBe('3pt');
    });

    it('should not apply vertical-align when neither vertAlign nor baselineShift is set', () => {
      const block = createParagraphBlock('para-va-4', [
        {
          text: 'normal',
          fontFamily: 'Arial',
          fontSize: 16,
          pmStart: 0,
          pmEnd: 6,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-va-4');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.lineHeight).toBe('');
      expect(span?.style.verticalAlign).toBe('');
    });

    it('should use baselineShift over vertAlign when both are set', () => {
      const block = createParagraphBlock('para-va-5', [
        {
          text: '1st',
          fontFamily: 'Arial',
          fontSize: 10.4,
          vertAlign: 'superscript' as const,
          baselineShift: 4,
          pmStart: 0,
          pmEnd: 3,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-va-5');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.verticalAlign).toBe('4pt');
    });

    it('should treat zero baselineShift as identity and keep superscript rendering', () => {
      const block = createParagraphBlock('para-va-5-zero', [
        {
          text: '1st',
          fontFamily: 'Arial',
          fontSize: 10.4,
          vertAlign: 'superscript' as const,
          baselineShift: 0,
          pmStart: 0,
          pmEnd: 3,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-va-5-zero');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.lineHeight).toBe('1');
      expect(span?.style.verticalAlign).toBe('5.28px');
    });

    it('should apply negative baselineShift', () => {
      const block = createParagraphBlock('para-va-6', [
        {
          text: 'lowered',
          fontFamily: 'Arial',
          fontSize: 16,
          baselineShift: -2.5,
          pmStart: 0,
          pmEnd: 7,
        },
      ]);

      const measure = createParagraphMeasure();
      const layout = createParagraphLayout('para-va-6');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const span = container.querySelector('span');
      expect(span).toBeTruthy();
      expect(span?.style.verticalAlign).toBe('-2.5pt');
    });

    it('should handle empty text with textTransform', () => {
      const block = createParagraphBlock('para-8', [
        {
          text: '',
          fontFamily: 'Arial',
          fontSize: 16,
          textTransform: 'uppercase',
          pmStart: 0,
          pmEnd: 0,
        },
      ]);

      const measure = {
        kind: 'paragraph' as const,
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 0,
            width: 0,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout = createParagraphLayout('para-8');

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      expect(container.children.length).toBeGreaterThan(0);
    });
  });
});
