import './setup-dom.ts';
import { describe, it, expect, beforeEach } from 'bun:test';
import { createTestPainter as createDomPainter } from './_test-utils.js';
import type { FlowBlock, Measure, Layout, WordParagraphLayoutOutput } from '@superdoc/contracts';

describe('DomPainter markerTextWidth feature', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  function createListBlock(
    blockId: string,
    markerText: string,
    justification: 'left' | 'right' | 'center' = 'left',
  ): FlowBlock {
    const wordLayout: WordParagraphLayoutOutput = {
      marker: {
        markerText,
        justification,
        suffix: 'tab',
        run: {
          fontFamily: 'Arial',
          fontSize: 12,
          bold: false,
          italic: false,
        },
      },
      gutter: {
        widthPx: 24,
      },
    };

    return {
      kind: 'paragraph',
      id: blockId,
      runs: [{ text: 'List item text', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 14 }],
      attrs: {
        wordLayout,
        indent: {
          left: 48,
        },
      },
    };
  }

  function createListMeasure(): Measure {
    return {
      kind: 'paragraph',
      lines: [
        {
          fromRun: 0,
          fromChar: 0,
          toRun: 0,
          toChar: 14,
          width: 120,
          ascent: 12,
          descent: 4,
          lineHeight: 20,
        },
      ],
      totalHeight: 20,
    };
  }

  function createListLayout(
    blockId: string,
    markerBoxWidth: number,
    markerTextWidth?: number,
    markerGutter?: number,
  ): Layout {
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
              markerWidth: markerBoxWidth,
              markerTextWidth,
              markerGutter,
              continuesFromPrev: false,
            },
          ],
        },
      ],
    };
  }

  describe('fallback behavior when markerTextWidth is undefined/null', () => {
    it('does not render list markers when markerTextWidth is undefined', () => {
      const blockId = 'list-undefined-textwidth';
      const block = createListBlock(blockId, '1.', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 24;
      const layout = createListLayout(blockId, markerBoxWidth, undefined);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const markerContainer = container.querySelector('.superdoc-paragraph-marker');
      expect(markerContainer).toBeFalsy();

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeFalsy();
    });

    it('does not render list markers when markerTextWidth is null', () => {
      const blockId = 'list-null-textwidth';
      const block = createListBlock(blockId, '2.', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 30;
      // @ts-expect-error Testing null case explicitly
      const layout = createListLayout(blockId, markerBoxWidth, null);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const markerContainer = container.querySelector('.superdoc-paragraph-marker');
      expect(markerContainer).toBeFalsy();

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeFalsy();
    });
  });

  describe('tab width calculation uses markerTextWidth', () => {
    it('should use markerTextWidth for left-justified marker tab calculation', () => {
      const blockId = 'list-left-textwidth';
      const block = createListBlock(blockId, 'a)', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 30;
      const markerTextWidth = 18;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeTruthy();

      const tabWidth = (tabElement as HTMLElement)?.style.width;
      expect(tabWidth).toBe('30px');
    });

    it('should calculate different tab width with markerTextWidth vs markerBoxWidth', () => {
      const blockId = 'list-textwidth-difference';
      const block = createListBlock(blockId, 'i.', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 40;
      const markerTextWidth = 15;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeTruthy();

      const tabWidth = (tabElement as HTMLElement)?.style.width;
      expect(tabWidth).toBe('33px');
    });

    it('uses hanging indent for right-justified marker tab width (no hanging => 0)', () => {
      const blockId = 'list-right-textwidth';
      const block = createListBlock(blockId, '1.', 'right');
      const measure = createListMeasure();
      const markerBoxWidth = 36;
      const markerTextWidth = 20;
      const markerGutter = 12;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth, markerGutter);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeTruthy();

      const tabWidth = (tabElement as HTMLElement)?.style.width;
      expect(tabWidth).toBe('0px');
    });
  });

  describe('edge case: markerTextWidth is 0', () => {
    it('does not render list markers when markerTextWidth is 0 for left-justified markers', () => {
      const blockId = 'list-zero-textwidth-left';
      const block = createListBlock(blockId, '', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 20;
      const markerTextWidth = 0;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeFalsy();
    });

    it('does not render list markers when markerTextWidth is 0 for right-justified markers', () => {
      const blockId = 'list-zero-textwidth-right';
      const block = createListBlock(blockId, '', 'right');
      const measure = createListMeasure();
      const markerBoxWidth = 20;
      const markerTextWidth = 0;
      const markerGutter = 16;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth, markerGutter);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeFalsy();
    });
  });

  describe('edge case: negative markerTextWidth', () => {
    it('uses negative markerTextWidth directly when provided', () => {
      const blockId = 'list-negative-textwidth';
      const block = createListBlock(blockId, 'A.', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 25;
      const markerTextWidth = -10;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeTruthy();

      const tabWidth = (tabElement as HTMLElement)?.style.width;
      expect(tabWidth).toBe('10px');
    });
  });

  describe('edge case: Infinity markerTextWidth', () => {
    it('does not apply a usable tab width when markerTextWidth is Infinity', () => {
      const blockId = 'list-infinity-textwidth';
      const block = createListBlock(blockId, 'I.', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 28;
      const markerTextWidth = Infinity;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeTruthy();

      const tabWidth = (tabElement as HTMLElement)?.style.width;
      expect(tabWidth).toBe('');
    });
  });

  describe('edge case: NaN markerTextWidth', () => {
    it('does not render list markers when markerTextWidth is NaN', () => {
      const blockId = 'list-nan-textwidth';
      const block = createListBlock(blockId, 'III.', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 32;
      const markerTextWidth = NaN;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeFalsy();
    });
  });

  describe('left-justified markers should NOT have fixed width set', () => {
    it('should not set width style on left-justified marker element', () => {
      const blockId = 'list-left-no-width';
      const block = createListBlock(blockId, '1.', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 30;
      const markerTextWidth = 18;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const markerEl = container.querySelector('.superdoc-paragraph-marker') as HTMLElement;
      expect(markerEl).toBeTruthy();

      expect(markerEl.style.width).toBe('');
    });

    it('does not set width style on right-justified marker element', () => {
      const blockId = 'list-right-has-width';
      const block = createListBlock(blockId, '2.', 'right');
      const measure = createListMeasure();
      const markerBoxWidth = 30;
      const markerTextWidth = 18;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const markerEl = container.querySelector('.superdoc-paragraph-marker') as HTMLElement;
      expect(markerEl).toBeTruthy();

      expect(markerEl.style.width).toBe('');
      expect(markerEl.style.textAlign).toBe('');
    });

    it('does not set width style on center-justified marker element', () => {
      const blockId = 'list-center-has-width';
      const block = createListBlock(blockId, '3.', 'center');
      const measure = createListMeasure();
      const markerBoxWidth = 35;
      const markerTextWidth = 20;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const markerEl = container.querySelector('.superdoc-paragraph-marker') as HTMLElement;
      expect(markerEl).toBeTruthy();

      expect(markerEl.style.width).toBe('');
      expect(markerEl.style.textAlign).toBe('');
    });
  });

  describe('integration test: markerTextWidth with various marker styles', () => {
    it('should handle long marker text with smaller textWidth', () => {
      const blockId = 'list-long-marker';
      const block = createListBlock(blockId, 'XXIV.', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 60;
      const markerTextWidth = 45;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const markerEl = container.querySelector('.superdoc-paragraph-marker');
      expect(markerEl).toBeTruthy();
      expect(markerEl?.textContent).toBe('XXIV.');

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeTruthy();

      const tabWidth = (tabElement as HTMLElement)?.style.width;
      expect(tabWidth).toBe('3px');
    });

    it('should handle small marker with markerTextWidth smaller than box', () => {
      const blockId = 'list-small-marker';
      const block = createListBlock(blockId, '•', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 20;
      const markerTextWidth = 8;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeTruthy();

      const tabWidth = (tabElement as HTMLElement)?.style.width;
      expect(tabWidth).toBe('40px');
    });

    it('should handle markerTextWidth equal to markerBoxWidth', () => {
      const blockId = 'list-equal-widths';
      const block = createListBlock(blockId, 'a)', 'left');
      const measure = createListMeasure();
      const markerBoxWidth = 22;
      const markerTextWidth = 22;
      const layout = createListLayout(blockId, markerBoxWidth, markerTextWidth);

      const painter = createDomPainter({
        blocks: [block],
        measures: [measure],
      });

      painter.paint(layout, container);

      const tabElement = container.querySelector('.superdoc-tab');
      expect(tabElement).toBeTruthy();

      const tabWidth = (tabElement as HTMLElement)?.style.width;
      expect(tabWidth).toBe('26px');
    });
  });
});
