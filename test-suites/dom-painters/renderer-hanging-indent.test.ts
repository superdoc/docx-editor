import './setup-dom.ts';
import { describe, it, expect, beforeEach } from 'bun:test';
import { createTestPainter as createDomPainter } from './_test-utils.js';
import type { FlowBlock, Measure, Layout, Line, TrackedChangesMode } from '@superdoc/contracts';

describe('DomPainter hanging indent with tabs', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  function createBlockWithIndent(
    blockId: string,
    text: string,
    indent: { left?: number; right?: number; firstLine?: number; hanging?: number },
  ): FlowBlock {
    return {
      kind: 'paragraph',
      id: blockId,
      runs: [{ text, fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: text.length }],
      attrs: {
        indent,
      },
    };
  }

  function createMeasure(textLength: number, hasExplicitPositioning: boolean): Measure {
    const line: Line = {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: textLength,
      width: 200,
      ascent: 12,
      descent: 4,
      lineHeight: 20,
    };

    if (hasExplicitPositioning) {
      line.segments = [
        { runIndex: 0, fromChar: 0, toChar: 5, width: 50, x: 0 },
        { runIndex: 0, fromChar: 5, toChar: textLength, width: 150, x: 144 },
      ];
    }

    return {
      kind: 'paragraph',
      lines: [line],
      totalHeight: 20,
    };
  }

  function createMultiLineMeasure(firstLineHasSegments: boolean): Measure {
    const firstLine: Line = {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 10,
      width: 200,
      ascent: 12,
      descent: 4,
      lineHeight: 20,
    };

    if (firstLineHasSegments) {
      firstLine.segments = [
        { runIndex: 0, fromChar: 0, toChar: 5, width: 50, x: 0 },
        { runIndex: 0, fromChar: 5, toChar: 10, width: 150, x: 144 },
      ];
    }

    const secondLine: Line = {
      fromRun: 0,
      fromChar: 10,
      toRun: 0,
      toChar: 20,
      width: 200,
      ascent: 12,
      descent: 4,
      lineHeight: 20,
    };

    return {
      kind: 'paragraph',
      lines: [firstLine, secondLine],
      totalHeight: 40,
    };
  }

  function createLayout(blockId: string, pmEnd: number, continuesFromPrev = false): Layout {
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
              x: 30,
              y: 40,
              width: 300,
              pmStart: 0,
              pmEnd,
              continuesFromPrev,
            },
          ],
        },
      ],
    };
  }

  describe('First line with hanging indent AND tabs', () => {
    it('should adjust paddingLeft and skip textIndent when segments have explicit X positions', () => {
      const blockId = 'hanging-with-tabs';
      const block = createBlockWithIndent(blockId, 'Text\twith tab', {
        left: 360,
        hanging: 360,
      });
      const measure = createMeasure(13, true);
      const layout = createLayout(blockId, 13);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');

      expect(lineEl.style.textIndent).toBe('');
    });

    it('should handle non-zero adjusted padding (left > hanging)', () => {
      const blockId = 'partial-hanging-tabs';
      const block = createBlockWithIndent(blockId, 'Text\twith tab', {
        left: 720,
        hanging: 360,
      });
      const measure = createMeasure(13, true);
      const layout = createLayout(blockId, 13);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('360px');

      expect(lineEl.style.textIndent).toBe('');
    });

    it('should handle edge case where hanging equals left indent', () => {
      const blockId = 'equal-hanging-tabs';
      const block = createBlockWithIndent(blockId, 'Tab\there', {
        left: 144,
        hanging: 144,
      });
      const measure = createMeasure(8, true);
      const layout = createLayout(blockId, 8);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');
      expect(lineEl.style.textIndent).toBe('');
    });
  });

  describe('Hanging indent WITHOUT tabs (normal behavior)', () => {
    it('should use normal paddingLeft and textIndent when no explicit positioning', () => {
      const blockId = 'hanging-no-tabs';
      const block = createBlockWithIndent(blockId, 'Text without tabs', {
        left: 360,
        hanging: 360,
      });
      const measure = createMeasure(17, false);
      const layout = createLayout(blockId, 17);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('360px');

      expect(lineEl.style.textIndent).toBe('-360px');
    });

    it('should handle partial hanging indent without tabs', () => {
      const blockId = 'partial-hanging-no-tabs';
      const block = createBlockWithIndent(blockId, 'Regular text', {
        left: 720,
        hanging: 360,
      });
      const measure = createMeasure(12, false);
      const layout = createLayout(blockId, 12);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('720px');
      expect(lineEl.style.textIndent).toBe('-360px');
    });

    it('materializes a hanging indent when horizontal scaling selects positioned text geometry', () => {
      const blockId = 'hanging-horizontal-scale';
      const block = createBlockWithIndent(blockId, 'Scaled text', {
        left: 720,
        hanging: 360,
      });
      block.runs[0] = { ...block.runs[0], horizontalScale: 1.5 };

      const measure = createMeasure(11, false);
      measure.lines![0]!.segments = [{ runIndex: 0, fromChar: 0, toChar: 11, width: 120 }];
      const layout = createLayout(blockId, 11);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      const textRun = lineEl.querySelector('.superdoc-text-run') as HTMLElement;

      expect(lineEl.style.paddingLeft).toBe('360px');
      expect(lineEl.style.textIndent).toBe('');
      expect(textRun.style.position).toBe('absolute');
      expect(textRun.style.left).toBe('360px');
    });
  });

  describe('Tabs WITHOUT hanging indent', () => {
    it('should use normal paddingLeft with tabs but no hanging', () => {
      const blockId = 'tabs-no-hanging';
      const block = createBlockWithIndent(blockId, 'Tab\there', {
        left: 360,
      });
      const measure = createMeasure(8, true);
      const layout = createLayout(blockId, 8);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');

      expect(lineEl.style.textIndent).toBe('');
    });

    it('should handle firstLine indent with tabs', () => {
      const blockId = 'tabs-with-firstline';
      const block = createBlockWithIndent(blockId, 'Tab\there', {
        left: 360,
        firstLine: 720,
      });
      const measure = createMeasure(8, true);
      const layout = createLayout(blockId, 8);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('1080px');

      expect(lineEl.style.textIndent).toBe('');
    });
  });

  describe('Continuation lines', () => {
    it('should not adjust padding for continuation lines even with hanging + tabs', () => {
      const blockId = 'continuation-line';
      const block = createBlockWithIndent(blockId, 'First line text continues here', {
        left: 360,
        hanging: 360,
      });
      const measure = createMultiLineMeasure(true);
      const layout: Layout = {
        pageSize: { w: 400, h: 500 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId,
                fromLine: 0,
                toLine: 2,
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 20,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lines = container.querySelectorAll('.superdoc-line');
      expect(lines.length).toBe(2);

      const firstLine = lines[0] as HTMLElement;
      const secondLine = lines[1] as HTMLElement;

      expect(firstLine.style.paddingLeft).toBe('');

      expect(secondLine.style.paddingLeft).toBe('360px');
      expect(secondLine.style.textIndent).toBe('0px');
    });

    it('should handle fragments that continue from previous page', () => {
      const blockId = 'continues-from-prev';
      const block = createBlockWithIndent(blockId, 'Text\twith tab', {
        left: 360,
        hanging: 360,
      });
      const measure = createMeasure(13, true);
      const layout = createLayout(blockId, 13, true);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');
      expect(lineEl.style.textIndent).toBe('0px');
    });
  });

  describe('Edge cases', () => {
    it('should handle zero hanging indent', () => {
      const blockId = 'zero-hanging';
      const block = createBlockWithIndent(blockId, 'Tab\there', {
        left: 360,
        hanging: 0,
      });
      const measure = createMeasure(8, true);
      const layout = createLayout(blockId, 8);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');
      expect(lineEl.style.textIndent).toBe('');
    });

    it('should handle undefined indent', () => {
      const blockId = 'no-indent';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Tab\there', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 8 }],
      };
      const measure = createMeasure(8, true);
      const layout = createLayout(blockId, 8);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');
      expect(lineEl.style.textIndent).toBe('');
    });

    it('should handle undefined left indent with hanging', () => {
      const blockId = 'hanging-no-left';
      const block = createBlockWithIndent(blockId, 'Text\twith tab', {
        hanging: 360,
      });
      const measure = createMeasure(13, true);
      const layout = createLayout(blockId, 13);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');
      expect(lineEl.style.textIndent).toBe('');
    });

    it('should handle mixed segments (some with X, some without)', () => {
      const blockId = 'mixed-segments';
      const block = createBlockWithIndent(blockId, 'Mixed segments', {
        left: 360,
        hanging: 360,
      });

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 14,
            width: 200,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 5, width: 50, x: 0 },
              { runIndex: 0, fromChar: 5, toChar: 10, width: 75 },
              { runIndex: 0, fromChar: 10, toChar: 14, width: 75, x: 200 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout = createLayout(blockId, 14);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');
      expect(lineEl.style.textIndent).toBe('');
    });

    it('should handle negative hanging (should not occur in practice but test defensive code)', () => {
      const blockId = 'negative-hanging';
      const block = createBlockWithIndent(blockId, 'Tab\there', {
        left: 360,
        hanging: -100,
      });
      const measure = createMeasure(8, true);
      const layout = createLayout(blockId, 8);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('460px');
    });

    it('should handle very large indent values', () => {
      const blockId = 'large-indent';
      const block = createBlockWithIndent(blockId, 'Tab\there', {
        left: 9999,
        hanging: 5000,
      });
      const measure = createMeasure(8, true);
      const layout = createLayout(blockId, 8);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('4999px');
      expect(lineEl.style.textIndent).toBe('');
    });
  });

  describe('firstLineIndentMode marker positioning', () => {
    it('should position marker at left + firstLine when firstLineIndentMode is true', () => {
      const blockId = 'firstline-indent-mode';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'List item text', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 14 }],
        attrs: {
          indent: {
            left: 0,
            firstLine: 720,
          },
          wordLayout: {
            marker: {
              markerText: '1.',
              justification: 'left',
              suffix: 'tab',
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 0,
            firstLineIndentMode: true,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 14,
            width: 200,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 14,
                markerWidth: 24,
                markerTextWidth: 12,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('720px');

      const marker = lineEl.querySelector('.superdoc-paragraph-marker');
      expect(marker).toBeTruthy();
      expect(marker?.textContent).toBe('1.');
    });

    it('uses default tab interval for tab width in firstLine mode', () => {
      const blockId = 'firstline-mode-tab-gap';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'List text', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 9 }],
        attrs: {
          indent: {
            left: 100,
            firstLine: 500,
          },
          wordLayout: {
            marker: {
              markerText: 'A.',
              justification: 'left',
              suffix: 'tab',
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 100,
            firstLineIndentMode: true,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 9,
            width: 150,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 9,
                markerWidth: 20,
                markerTextWidth: 14,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('600px');

      const tabEl = lineEl.querySelector('.superdoc-tab') as HTMLElement;
      expect(tabEl).toBeTruthy();
      expect(tabEl.style.width).toBe('10px');
    });

    it('should position right-justified marker correctly in firstLine mode', () => {
      const blockId = 'firstline-right-justified';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Item text', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 9 }],
        attrs: {
          indent: {
            left: 200,
            firstLine: 400,
          },
          wordLayout: {
            marker: {
              markerText: 'IV.',
              justification: 'right',
              suffix: 'tab',
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 200,
            firstLineIndentMode: true,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 9,
            width: 150,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 9,
                markerWidth: 30,
                markerTextWidth: 20,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('600px');

      const markerContainer = lineEl.querySelector('.superdoc-paragraph-marker')?.parentElement as HTMLElement;
      expect(markerContainer).toBeTruthy();

      expect(markerContainer.style.position).toBe('absolute');

      expect(markerContainer.style.left).toBe('580px');
    });

    it('should handle firstLineIndentMode with zero left indent', () => {
      const blockId = 'firstline-zero-left';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 4 }],
        attrs: {
          indent: {
            left: 0,
            firstLine: 360,
          },
          wordLayout: {
            marker: {
              markerText: '1.',
              justification: 'left',
              suffix: 'tab',
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 0,
            firstLineIndentMode: true,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 4,
            width: 50,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 4,
                markerWidth: 20,
                markerTextWidth: 12,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('360px');
    });
  });

  describe('List first lines (should take precedence)', () => {
    it('should not apply hanging indent adjustment for list first lines', () => {
      const blockId = 'list-with-hanging';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'List item\twith tab', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 18 }],
        attrs: {
          indent: {
            left: 360,
            hanging: 360,
          },
          wordLayout: {
            marker: {
              markerText: '1.',
              justification: 'right',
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
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 18,
            width: 200,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 9, width: 80, x: 0 },
              { runIndex: 0, fromChar: 9, toChar: 18, width: 120, x: 144 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 18,
                markerWidth: 24,
                markerTextWidth: 12,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('0px');

      const marker = lineEl.querySelector('.superdoc-paragraph-marker');
      expect(marker).toBeTruthy();
      expect(marker?.textContent).toBe('1.');
    });
  });

  describe('Right indent', () => {
    it('should apply right indent regardless of hanging + tabs interaction', () => {
      const blockId = 'with-right-indent';
      const block = createBlockWithIndent(blockId, 'Tab\there', {
        left: 360,
        hanging: 360,
        right: 180,
      });
      const measure = createMeasure(8, true);
      const layout = createLayout(blockId, 8);

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');
      expect(lineEl.style.paddingRight).toBe('180px');
      expect(lineEl.style.textIndent).toBe('');
    });
  });

  describe('FirstLineIndentMode with firstLine=0 style override', () => {
    it('uses left + firstLine when firstLine=0 even if markerX is provided', () => {
      const blockId = 'firstline-zero-override';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'List item', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 9 }],
        attrs: {
          indent: {
            left: 360,
            firstLine: 0,
          },
          wordLayout: {
            marker: {
              markerText: '1.',
              justification: 'left',
              suffix: 'tab',
              markerX: 720,
              textStartX: 760,
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 360,
            firstLineIndentMode: true,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 9,
            width: 100,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 9,
                markerWidth: 20,
                markerTextWidth: 16,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('360px');

      const marker = lineEl.querySelector('.superdoc-paragraph-marker');
      expect(marker).toBeTruthy();
      expect(marker?.textContent).toBe('1.');
    });

    it('should fall back to left + firstLine when markerX is not provided', () => {
      const blockId = 'firstline-zero-no-markerX';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'List item', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 9 }],
        attrs: {
          indent: {
            left: 360,
            firstLine: 0,
          },
          wordLayout: {
            marker: {
              markerText: '2.',
              justification: 'left',
              suffix: 'tab',
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 360,
            firstLineIndentMode: true,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 9,
            width: 100,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 9,
                markerWidth: 20,
                markerTextWidth: 16,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('360px');
    });
  });

  describe('Tab width calculation with explicit tab stops', () => {
    it('should use explicit tab stop when available and past current position', () => {
      const blockId = 'explicit-tab-stop';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Item', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 4 }],
        attrs: {
          indent: {
            left: 100,
            firstLine: 500,
          },
          wordLayout: {
            marker: {
              markerText: 'A.',
              justification: 'left',
              suffix: 'tab',
              markerX: 600,
              textStartX: 800,
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 100,
            firstLineIndentMode: true,
            tabsPx: [400, 800, 1200],
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 4,
            width: 80,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 4,
                markerWidth: 30,
                markerTextWidth: 20,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      const tabEl = lineEl.querySelector('.superdoc-tab') as HTMLElement;
      expect(tabEl).toBeTruthy();
      expect(tabEl.style.width).toBe('180px');
    });

    it('uses default tab interval when no explicit tab stops are past current position', () => {
      const blockId = 'use-textstartx';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Item', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 4 }],
        attrs: {
          indent: {
            left: 100,
            firstLine: 500,
          },
          wordLayout: {
            marker: {
              markerText: 'B.',
              justification: 'left',
              suffix: 'tab',
              markerX: 600,
              textStartX: 720,
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 100,
            firstLineIndentMode: true,
            tabsPx: [400, 500],
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 4,
            width: 80,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 4,
                markerWidth: 30,
                markerTextWidth: 20,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      const tabEl = lineEl.querySelector('.superdoc-tab') as HTMLElement;
      expect(tabEl).toBeTruthy();
      expect(tabEl.style.width).toBe('4px');
    });
  });

  describe('TextStartX fallback to default tab interval', () => {
    it('uses default tab interval when textStartX is behind current position', () => {
      const blockId = 'textstartx-behind';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Item', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 4 }],
        attrs: {
          indent: {
            left: 100,
            firstLine: 500,
          },
          wordLayout: {
            marker: {
              markerText: 'Very Long Marker Text.',
              justification: 'left',
              suffix: 'tab',
              markerX: 600,
              textStartX: 620,
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 100,
            firstLineIndentMode: true,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 4,
            width: 80,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 4,
                markerWidth: 150,
                markerTextWidth: 140,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      const tabEl = lineEl.querySelector('.superdoc-tab') as HTMLElement;
      expect(tabEl).toBeTruthy();
      expect(tabEl.style.width).toBe('28px');
    });

    it('uses default tab interval when textStartX is undefined', () => {
      const blockId = 'no-textstartx';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Item', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 4 }],
        attrs: {
          indent: {
            left: 100,
            firstLine: 500,
          },
          wordLayout: {
            marker: {
              markerText: 'C.',
              justification: 'left',
              suffix: 'tab',
              markerX: 600,
              run: {
                fontFamily: 'Arial',
                fontSize: 12,
                bold: false,
                italic: false,
              },
            },
            indentLeftPx: 100,
            firstLineIndentMode: true,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 4,
            width: 80,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 4,
                markerWidth: 30,
                markerTextWidth: 20,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      const tabEl = lineEl.querySelector('.superdoc-tab') as HTMLElement;
      expect(tabEl).toBeTruthy();
      expect(tabEl.style.width).toBe('4px');
    });
  });

  describe('indentOffset calculation for segment positioning', () => {
    it('calculates indentOffset correctly for first line with firstLine indent', () => {
      const blockId = 'firstline-indent-offset';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text\twith tab', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 13 }],
        attrs: {
          indent: {
            left: 100,
            firstLine: 200,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 13,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 4, width: 50, x: 0 },
              { runIndex: 0, fromChar: 4, toChar: 13, width: 130, x: 150 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 13,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      const spans = Array.from(lineEl.querySelectorAll('span')).filter(
        (s) => (s as HTMLElement).style.position === 'absolute',
      ) as HTMLElement[];
      expect(spans.length).toBeGreaterThan(0);

      const firstSpan = spans[0];
      expect(firstSpan.style.left).toBe('300px');

      const secondSpan = spans[1];
      expect(secondSpan.style.left).toBe('450px');
    });

    it('calculates indentOffset correctly for first line with hanging indent', () => {
      const blockId = 'hanging-indent-offset';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text\twith tab', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 13 }],
        attrs: {
          indent: {
            left: 360,
            hanging: 144,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 13,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 4, width: 50, x: 0 },
              { runIndex: 0, fromChar: 4, toChar: 13, width: 130, x: 150 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 13,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      const spans = Array.from(lineEl.querySelectorAll('span')).filter(
        (s) => (s as HTMLElement).style.position === 'absolute',
      ) as HTMLElement[];
      expect(spans.length).toBeGreaterThan(0);

      const firstSpan = spans[0];
      expect(firstSpan.style.left).toBe('216px');

      const secondSpan = spans[1];
      expect(secondSpan.style.left).toBe('366px');
    });

    it('calculates indentOffset correctly for non-first lines', () => {
      const blockId = 'non-first-line-offset';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [
          {
            text: 'First line text continues on second line\twith tab',
            fontFamily: 'Arial',
            fontSize: 12,
            pmStart: 0,
            pmEnd: 50,
          },
        ],
        attrs: {
          indent: {
            left: 360,
            firstLine: 720,
            hanging: 144,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 25,
            width: 280,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
          {
            fromRun: 0,
            fromChar: 25,
            toRun: 0,
            toChar: 50,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 25, toChar: 40, width: 80, x: 0 },
              { runIndex: 0, fromChar: 40, toChar: 50, width: 100, x: 150 },
            ],
          },
        ],
        totalHeight: 40,
      };

      const layout: Layout = {
        pageSize: { w: 400, h: 500 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId,
                fromLine: 0,
                toLine: 2,
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 50,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lines = container.querySelectorAll('.superdoc-line');
      expect(lines.length).toBe(2);

      const secondLine = lines[1];
      const spans = Array.from(secondLine.querySelectorAll('span')).filter(
        (s) => (s as HTMLElement).style.position === 'absolute',
      ) as HTMLElement[];
      expect(spans.length).toBeGreaterThan(0);

      const firstSpan = spans[0];
      expect(firstSpan.style.left).toBe('360px');

      const secondSpan = spans[1];
      expect(secondSpan.style.left).toBe('510px');
    });

    it('calculates indentOffset with firstLine and hanging combined', () => {
      const blockId = 'combined-indent-offset';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text\twith tab', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 13 }],
        attrs: {
          indent: {
            left: 200,
            firstLine: 400,
            hanging: 100,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 13,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 4, width: 50, x: 0 },
              { runIndex: 0, fromChar: 4, toChar: 13, width: 130, x: 150 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 13,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      const spans = Array.from(lineEl.querySelectorAll('span')).filter(
        (s) => (s as HTMLElement).style.position === 'absolute',
      ) as HTMLElement[];
      expect(spans.length).toBeGreaterThan(0);

      const firstSpan = spans[0];
      expect(firstSpan.style.left).toBe('500px');

      const secondSpan = spans[1];
      expect(secondSpan.style.left).toBe('650px');
    });

    it('handles zero indents correctly', () => {
      const blockId = 'zero-indent-offset';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text\twith tab', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 13 }],
        attrs: {
          indent: {
            left: 0,
            firstLine: 0,
            hanging: 0,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 13,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 4, width: 50, x: 0 },
              { runIndex: 0, fromChar: 4, toChar: 13, width: 130, x: 150 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout: Layout = {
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
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 13,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      const spans = Array.from(lineEl.querySelectorAll('span')).filter(
        (s) => (s as HTMLElement).style.position === 'absolute',
      ) as HTMLElement[];
      expect(spans.length).toBeGreaterThan(0);

      const firstSpan = spans[0];
      expect(firstSpan.style.left).toBe('0px');

      const secondSpan = spans[1];
      expect(secondSpan.style.left).toBe('150px');
    });
  });

  describe('paddingLeft edge cases with hasExplicitSegmentPositioning', () => {
    it('sets paddingLeft when hasExplicitPositioning=true, isFirstLine=true, firstLineOffset!=0', () => {
      const blockId = 'explicit-first-nonzero';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text\twith tab', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 13 }],
        attrs: {
          indent: {
            left: 100,
            firstLine: 200,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 13,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 4, width: 50, x: 0 },
              { runIndex: 0, fromChar: 4, toChar: 13, width: 130, x: 150 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout = createLayout(blockId, 13);
      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('300px');
    });

    it('does not set paddingLeft when hasExplicitPositioning=true, isFirstLine=true, firstLineOffset=0', () => {
      const blockId = 'explicit-first-zero';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text\twith tab', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 13 }],
        attrs: {
          indent: {
            left: 100,
            firstLine: 0,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 13,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 4, width: 50, x: 0 },
              { runIndex: 0, fromChar: 4, toChar: 13, width: 130, x: 150 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout = createLayout(blockId, 13);
      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('');
    });

    it('does not set paddingLeft when hasExplicitPositioning=true, isFirstLine=false', () => {
      const blockId = 'explicit-not-first';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [
          {
            text: 'First line text continues on second\twith tab',
            fontFamily: 'Arial',
            fontSize: 12,
            pmStart: 0,
            pmEnd: 45,
          },
        ],
        attrs: {
          indent: {
            left: 100,
            firstLine: 200,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 20,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
          {
            fromRun: 0,
            fromChar: 20,
            toRun: 0,
            toChar: 45,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 20, toChar: 36, width: 80, x: 0 },
              { runIndex: 0, fromChar: 36, toChar: 45, width: 100, x: 150 },
            ],
          },
        ],
        totalHeight: 40,
      };

      const layout: Layout = {
        pageSize: { w: 400, h: 500 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId,
                fromLine: 0,
                toLine: 2,
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 45,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lines = container.querySelectorAll('.superdoc-line');
      expect(lines.length).toBe(2);

      const secondLine = lines[1] as HTMLElement;

      expect(secondLine.style.paddingLeft).toBe('');
    });

    it('sets paddingLeft when hasExplicitPositioning=false, isFirstLine=true', () => {
      const blockId = 'no-explicit-first';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text without tabs', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 17 }],
        attrs: {
          indent: {
            left: 100,
            firstLine: 200,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 17,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 20,
      };

      const layout = createLayout(blockId, 17);
      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('100px');

      expect(lineEl.style.textIndent).toBe('200px');
    });

    it('sets paddingLeft when hasExplicitPositioning=false, isFirstLine=false', () => {
      const blockId = 'no-explicit-not-first';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [
          {
            text: 'First line text continues on second line',
            fontFamily: 'Arial',
            fontSize: 12,
            pmStart: 0,
            pmEnd: 41,
          },
        ],
        attrs: {
          indent: {
            left: 100,
            firstLine: 200,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 20,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
          {
            fromRun: 0,
            fromChar: 20,
            toRun: 0,
            toChar: 41,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
          },
        ],
        totalHeight: 40,
      };

      const layout: Layout = {
        pageSize: { w: 400, h: 500 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId,
                fromLine: 0,
                toLine: 2,
                x: 30,
                y: 40,
                width: 300,
                pmStart: 0,
                pmEnd: 41,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lines = container.querySelectorAll('.superdoc-line');
      expect(lines.length).toBe(2);

      const secondLine = lines[1] as HTMLElement;

      expect(secondLine.style.paddingLeft).toBe('100px');

      expect(secondLine.style.textIndent).toBe('0px');
    });

    it('handles negative firstLineOffset with explicit positioning', () => {
      const blockId = 'explicit-negative-offset';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text\twith tab', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 13 }],
        attrs: {
          indent: {
            left: 360,
            hanging: 144,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 13,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 4, width: 50, x: 0 },
              { runIndex: 0, fromChar: 4, toChar: 13, width: 130, x: 150 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout = createLayout(blockId, 13);
      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('216px');
    });

    it('handles zero left indent with explicit positioning and non-zero firstLineOffset', () => {
      const blockId = 'explicit-zero-left';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: 'Text\twith tab', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 13 }],
        attrs: {
          indent: {
            left: 0,
            firstLine: 200,
          },
        },
      };

      const measure: Measure = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 13,
            width: 180,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            segments: [
              { runIndex: 0, fromChar: 0, toChar: 4, width: 50, x: 0 },
              { runIndex: 0, fromChar: 4, toChar: 13, width: 130, x: 150 },
            ],
          },
        ],
        totalHeight: 20,
      };

      const layout = createLayout(blockId, 13);
      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);

      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();

      expect(lineEl.style.paddingLeft).toBe('200px');
    });
  });

  describe('Justified paragraphs with hanging indent (SD-2415)', () => {
    function createJustifiedHangingMeasure(opts: {
      naturalWidth: number;
      maxWidth: number;
      spaceCount: number;
      charCount: number;
    }): Measure {
      return {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: opts.charCount,
            width: opts.naturalWidth,
            maxWidth: opts.maxWidth,
            ascent: 12,
            descent: 4,
            lineHeight: 20,
            spaceCount: opts.spaceCount,
          } as Line,
        ],
        totalHeight: 20,
      };
    }

    function paintJustifiedHanging(opts: {
      text: string;
      fragmentWidth: number;
      left: number;
      hanging: number;
      naturalWidth: number;
      maxWidth: number;
      spaceCount: number;
    }): HTMLElement {
      const blockId = 'sd-2415';
      const block: FlowBlock = {
        kind: 'paragraph',
        id: blockId,
        runs: [{ text: opts.text, fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: opts.text.length }],
        attrs: {
          alignment: 'both',
          indent: { left: opts.left, hanging: opts.hanging },
        },
      };

      const measure = createJustifiedHangingMeasure({
        naturalWidth: opts.naturalWidth,
        maxWidth: opts.maxWidth,
        spaceCount: opts.spaceCount,
        charCount: opts.text.length,
      });

      const layout: Layout = {
        pageSize: { w: 600, h: 500 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId,
                fromLine: 0,
                toLine: 1,
                x: 50,
                y: 40,
                width: opts.fragmentWidth,
                pmStart: 0,
                pmEnd: opts.text.length,
                continuesOnNext: true,
              },
            ],
          },
        ],
      };

      const painter = createDomPainter({ blocks: [block], measures: [measure], container });
      painter.paint(layout, container);
      const lineEl = container.querySelector('.superdoc-line') as HTMLElement;
      expect(lineEl).toBeTruthy();
      return lineEl;
    }

    it('does not produce negative word-spacing on the first line when text fits within column width but exceeds body-line width', () => {
      const lineEl = paintJustifiedHanging({
        text: 'one two three four five six',
        fragmentWidth: 300,
        left: 160,
        hanging: 160,
        naturalWidth: 250,
        maxWidth: 300,
        spaceCount: 5,
      });

      const wordSpacingPx = lineEl.style.wordSpacing === '' ? 0 : parseFloat(lineEl.style.wordSpacing);
      expect(Number.isNaN(wordSpacingPx)).toBe(false);
      expect(wordSpacingPx).toBeGreaterThanOrEqual(0);
    });

    it('applies positive word-spacing to spread a short first line across the widened first-line width', () => {
      const lineEl = paintJustifiedHanging({
        text: 'one two three four five six',
        fragmentWidth: 300,
        left: 160,
        hanging: 160,
        naturalWidth: 200,
        maxWidth: 300,
        spaceCount: 5,
      });

      const wordSpacingPx = parseFloat(lineEl.style.wordSpacing);
      expect(wordSpacingPx).toBeGreaterThan(0);
      expect(wordSpacingPx).toBeCloseTo(20, 1);
    });

    it('leaves textIndent and paddingLeft intact for the hanging layout', () => {
      const lineEl = paintJustifiedHanging({
        text: 'one two three four five six',
        fragmentWidth: 300,
        left: 160,
        hanging: 160,
        naturalWidth: 250,
        maxWidth: 300,
        spaceCount: 5,
      });

      expect(lineEl.style.textIndent).toBe('-160px');
      expect(lineEl.style.paddingLeft).toBe('160px');
    });
  });
});

describe('DomPainter tracked list marker review (Plan 5)', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  const paint = (markerTrackedChange: unknown, trackedChangesMode: TrackedChangesMode = 'review'): HTMLElement => {
    const blockId = 'tracked-list-marker';
    const block: FlowBlock = {
      kind: 'paragraph',
      id: blockId,
      runs: [{ text: 'List item body', fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: 14 }],
      attrs: {
        indent: { left: 360, firstLine: 0 },
        trackedChangesMode,
        trackedChangesEnabled: true,
        wordLayout: {
          marker: {
            markerText: '1.',
            justification: 'left',
            suffix: 'tab',
            run: { fontFamily: 'Arial', fontSize: 12, bold: false, italic: false },
            ...(markerTrackedChange ? { trackedChange: markerTrackedChange } : {}),
          },
          indentLeftPx: 360,
          firstLineIndentMode: true,
        },
      } as FlowBlock['attrs'],
    };

    const measure: Measure = {
      kind: 'paragraph',
      lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 14, width: 120, ascent: 12, descent: 4, lineHeight: 20 }],
      totalHeight: 20,
    };

    const layout: Layout = {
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
              x: 30,
              y: 40,
              width: 300,
              pmStart: 0,
              pmEnd: 14,
              markerWidth: 20,
              markerTextWidth: 12,
            },
          ],
        },
      ],
    };

    const painter = createDomPainter({ blocks: [block], measures: [measure], container });
    painter.paint(layout, container);
    return container.querySelector('.superdoc-line') as HTMLElement;
  };

  it('paints review color + underline and stamps review identity on an inserted list marker', () => {
    const lineEl = paint({
      id: 'tc-ins-1',
      kind: 'insert',
      type: 'paragraph-mark',
      targetKind: 'list-item',
      semanticColor: '#00853d',
      author: 'Ada',
    });
    const markerEl = lineEl.querySelector('.superdoc-paragraph-marker') as HTMLElement;
    expect(markerEl).toBeTruthy();
    expect(markerEl.textContent).toBe('1.');

    expect(markerEl.dataset.trackChangeId).toBe('tc-ins-1');
    expect(markerEl.dataset.trackChangeKind).toBe('insert');
    expect(markerEl.dataset.trackChangeMarker).toBe('list');
    expect(markerEl.classList.contains('track-insert-dec')).toBe(true);

    expect(markerEl.style.color).toBe('');
    expect(markerEl.style.textDecorationLine).toBe('underline');
    expect(markerEl.style.textDecorationColor).toBe('currentColor');
    expect(markerEl.style.getPropertyValue('--sd-tracked-changes-insert-border')).toBe('#00853d');

    expect(markerEl.style.textDecorationLine).not.toBe('');

    const bodyRun = Array.from(lineEl.querySelectorAll('span')).find((el) => el.textContent === 'List item body') as
      | HTMLElement
      | undefined;
    expect(bodyRun).toBeTruthy();
    expect(bodyRun!.style.color).not.toBe('#00853d');
    expect(bodyRun!.style.textDecorationLine).not.toBe('underline');
  });

  it('leaves the marker glyph unstyled and unmarked for a normal (non-tracked) list item', () => {
    const lineEl = paint(undefined);
    const markerEl = lineEl.querySelector('.superdoc-paragraph-marker') as HTMLElement;
    expect(markerEl).toBeTruthy();
    expect(markerEl.textContent).toBe('1.');
    expect(markerEl.dataset.trackChangeId).toBeUndefined();
    expect(markerEl.classList.contains('track-insert-dec')).toBe(false);
    expect(markerEl.style.color).toBe('');
    expect(markerEl.style.textDecorationLine).toBe('');
  });

  it('preserves final-mode marker identity without leaking review color or underline', () => {
    const lineEl = paint(
      {
        id: 'tc-ins-final',
        kind: 'insert',
        type: 'paragraph-mark',
        targetKind: 'list-item',
        semanticColor: '#00853d',
      },
      'final',
    );
    const markerEl = lineEl.querySelector('.superdoc-paragraph-marker') as HTMLElement;
    expect(markerEl.dataset.trackChangeId).toBe('tc-ins-final');
    expect(markerEl.classList.contains('track-insert-dec')).toBe(true);
    expect(markerEl.classList.contains('normal')).toBe(true);
    expect(markerEl.classList.contains('highlighted')).toBe(false);
    expect(markerEl.style.color).toBe('');
    expect(markerEl.style.textDecorationLine).toBe('');
  });
});
