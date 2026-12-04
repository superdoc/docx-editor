import { describe, it, expect, vi } from 'vite-plus/test';
import { createFontResolver } from '@superdoc/font-system';
import { resolveLayout } from './resolveLayout.js';
import type {
  Layout,
  FlowBlock,
  Measure,
  ParaFragment,
  ImageFragment,
  TableFragment,
  ListItemFragment,
  DrawingFragment,
  ResolvedTableItem,
  SourceAnchor,
  TableBlock,
  TableMeasure,
} from '@superdoc/contracts';
import { sliceRunsForLine } from '@superdoc/contracts';

describe('resolveLayout', () => {
  const baseLayout: Layout = {
    pageSize: { w: 800, h: 1000 },
    pages: [],
  };

  it('returns valid ResolvedLayout for empty pages', () => {
    const result = resolveLayout({ layout: baseLayout, flowMode: 'paginated', blocks: [], measures: [] });
    expect(result).toEqual({
      version: 1,
      flowMode: 'paginated',
      pageGap: 0,
      pages: [],
    });
  });

  it('offers a resolve failure only to the exact fragment owner', () => {
    const layout: Layout = {
      pageSize: { w: 612, h: 792 },
      pages: [
        {
          number: 1,
          fragments: [
            {
              kind: 'table',
              blockId: 'missing-table',
              fromRow: 0,
              toRow: 1,
              x: 0,
              y: 0,
              width: 100,
              height: 40,
            } as TableFragment,
          ],
        },
      ],
    };
    const input = { layout, flowMode: 'paginated' as const, blocks: [], measures: [] };
    const owner = vi.fn(
      (failure: {
        blockIds: readonly string[];
        debugDetail: unknown;
        sourcePageRange: { firstPage: number; lastPage: number };
      }) => {
        expect(failure.blockIds).toEqual(['missing-table']);
        expect(failure.debugDetail).toBeInstanceOf(Error);
        expect(failure.sourcePageRange).toEqual({ firstPage: 0, lastPage: 0 });
        return new Error('owned-resolve-failure');
      },
    );
    Object.defineProperty(input, Symbol.for('superdoc.v2.render-diagnostic.resolve-owner'), {
      configurable: true,
      value: owner,
    });

    expect(() => resolveLayout(input)).toThrow('owned-resolve-failure');
    expect(owner).toHaveBeenCalledTimes(1);
  });

  it('copies metadata for a single page', () => {
    const layout: Layout = {
      pageSize: { w: 800, h: 1000 },
      pages: [{ number: 1, fragments: [] }],
      pageGap: 24,
    };
    const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]).toEqual({
      id: 'page-0',
      index: 0,
      number: 1,
      width: 800,
      height: 1000,
      items: [],
    });
    expect(result.pageGap).toBe(24);
  });

  it('carries provisional body page-count mode onto every resolved page', () => {
    const layout: Layout = {
      pageSize: { w: 800, h: 1000 },
      pages: [
        { number: 1, fragments: [] },
        { number: 2, fragments: [] },
      ],
    };

    const provisional = resolveLayout({
      layout,
      flowMode: 'paginated',
      blocks: [],
      measures: [],
      pageCountFieldsExact: false,
    });
    const exact = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });

    expect(provisional.pages.map((page) => page.pageCountFieldsExact)).toEqual([false, false]);
    expect(exact.pages.every((page) => page.pageCountFieldsExact === undefined)).toBe(true);
  });

  it('uses per-page dimensions when page.size is defined', () => {
    const layout: Layout = {
      pageSize: { w: 800, h: 1000 },
      pages: [
        { number: 1, fragments: [], size: { w: 600, h: 900 } },
        { number: 2, fragments: [] },
        { number: 3, fragments: [], size: { w: 1200, h: 1600 } },
      ],
    };
    const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
    expect(result.pages).toHaveLength(3);
    expect(result.pages[0].width).toBe(600);
    expect(result.pages[0].height).toBe(900);
    expect(result.pages[1].width).toBe(800);
    expect(result.pages[1].height).toBe(1000);
    expect(result.pages[2].width).toBe(1200);
    expect(result.pages[2].height).toBe(1600);
  });

  it('forwards page-level columns and columnRegions onto ResolvedPage', () => {
    const columns = { count: 2, gap: 24, withSeparator: true } as const;
    const columnRegions = [
      { yStart: 0, yEnd: 400, columns: { count: 1, gap: 0 } },
      { yStart: 400, yEnd: 1000, columns: { count: 3, gap: 12 } },
    ] as const;
    const layout: Layout = {
      pageSize: { w: 800, h: 1000 },
      pages: [{ number: 1, fragments: [], columns, columnRegions: [...columnRegions] }],
    };
    const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
    expect(result.pages[0].columns).toEqual(columns);
    expect(result.pages[0].columnRegions).toEqual(columnRegions);
  });

  it('falls back to layout.pageSize when page.size is undefined', () => {
    const layout: Layout = {
      pageSize: { w: 612, h: 792 },
      pages: [{ number: 1, fragments: [] }],
    };
    const result = resolveLayout({ layout, flowMode: 'semantic', blocks: [], measures: [] });
    expect(result.pages[0].width).toBe(612);
    expect(result.pages[0].height).toBe(792);
    expect(result.flowMode).toBe('semantic');
  });

  it('produces deterministic output for the same input', () => {
    const layout: Layout = {
      pageSize: { w: 800, h: 1000 },
      pages: [
        { number: 1, fragments: [] },
        { number: 2, fragments: [] },
      ],
      pageGap: 10,
    };
    const a = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
    const b = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
    expect(a).toEqual(b);
  });

  describe('PAGEREF resolution', () => {
    const pageRefRun = (overrides: Partial<Extract<FlowBlock, { kind: 'paragraph' }>['runs'][number]> = {}) =>
      ({
        text: '5',
        fontFamily: 'Arial',
        fontSize: 12,
        token: 'pageReference',
        pmStart: 5,
        pmEnd: 6,
        pageRefMetadata: { bookmarkId: 'target', instruction: 'PAGEREF target' },
        ...overrides,
      }) as any;

    const makePageRefInput = (run = pageRefRun()) => {
      const sourceBlock: FlowBlock = { kind: 'paragraph', id: 'source', runs: [run] } as any;
      const targetBlock: FlowBlock = {
        kind: 'paragraph',
        id: 'target-block',
        runs: [{ text: 'Target', fontFamily: 'Arial', fontSize: 12, pmStart: 100, pmEnd: 106 }],
      } as any;
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 1, width: 8, ascent: 8, descent: 2, lineHeight: 12 }],
        } as any,
        {
          kind: 'paragraph',
          lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 6, width: 40, ascent: 8, descent: 2, lineHeight: 12 }],
        } as any,
      ];
      const layout: Layout = {
        pageSize: { w: 800, h: 1000 },
        pages: [
          {
            number: 1,
            displayNumber: 1,
            numberText: '1',
            fragments: [
              {
                kind: 'para',
                blockId: 'source',
                fromLine: 0,
                toLine: 1,
                x: 0,
                y: 0,
                width: 100,
                pmStart: 1,
                pmEnd: 10,
              },
            ],
          },
          {
            number: 2,
            displayNumber: 12,
            numberText: '12',
            fragments: [
              {
                kind: 'para',
                blockId: 'target-block',
                fromLine: 0,
                toLine: 1,
                x: 0,
                y: 0,
                width: 100,
                pmStart: 100,
                pmEnd: 106,
              },
            ],
          },
        ],
      };
      return { layout, blocks: [sourceBlock, targetBlock], measures };
    };

    it('resolves PAGEREF text to the target display page text', () => {
      const input = makePageRefInput();
      const result = resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });
      const item = result.pages[0].items[0] as any;

      expect(item.block.runs[0].text).toBe('12');
      expect(item.content.lines[0].line.toChar).toBe(2);
    });

    it('re-clamps inline box offsets when PAGEREF resolution changes run length', () => {
      const input = makePageRefInput();
      const sourceMeasure = input.measures[0] as any;
      sourceMeasure.lines[0].segments = [{ runIndex: 0, fromChar: 0, toChar: 1, width: 8 }];
      sourceMeasure.lines[0].inlineBoxes = [
        {
          id: 'page-ref-box',
          from: 0,
          to: 1,
          x: 0,
          width: 10,
          top: 0,
          height: 12,
          startsRange: true,
          endsRange: true,
          style: {
            paddingInlineStart: 1,
            paddingInlineEnd: 1,
            paddingBlockStart: 0,
            paddingBlockEnd: 0,
            gapBefore: 0,
            gapAfter: 0,
            borderWidth: 0,
          },
        },
      ];

      const result = resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });
      const line = (result.pages[0].items[0] as any).content.lines[0].line;

      expect(line.inlineBoxes[0]).toMatchObject({ from: 0, to: 2 });
    });

    it('does not duplicate resolved PAGEREF text across cached split lines', () => {
      const input = makePageRefInput(pageRefRun({ text: '123456', pmStart: 5, pmEnd: 11 }));
      input.measures[0] = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 3,
            width: 24,
            ascent: 8,
            descent: 2,
            lineHeight: 12,
            segments: [{ runIndex: 0, fromChar: 0, toChar: 3, width: 24, x: 0 }],
          },
          {
            fromRun: 0,
            fromChar: 3,
            toRun: 0,
            toChar: 6,
            width: 24,
            ascent: 8,
            descent: 2,
            lineHeight: 12,
            segments: [{ runIndex: 0, fromChar: 3, toChar: 6, width: 24, x: 0 }],
          },
        ],
        totalHeight: 24,
      } as any;
      input.layout.pages[0].fragments = [
        {
          kind: 'para',
          blockId: 'source',
          fromLine: 0,
          toLine: 2,
          x: 0,
          y: 0,
          width: 100,
          pmStart: 1,
          pmEnd: 12,
        },
      ];

      const result = resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });
      const item = result.pages[0].items[0] as any;
      const paintedText = item.content.lines
        .flatMap((lineItem: any) => sliceRunsForLine(item.block, lineItem.line))
        .map((run: any) => run.text ?? '')
        .join('');
      const segmentText = item.content.lines
        .flatMap((lineItem: any) => lineItem.line.segments ?? [])
        .map((segment: any) => item.block.runs[segment.runIndex].text.slice(segment.fromChar, segment.toChar))
        .join('');

      expect(item.block.runs[0].text).toBe('12');
      expect(paintedText).toBe('12');
      expect(segmentText).toBe('12');
    });

    it('changes the paint cache version when the target display page changes', () => {
      const input1 = makePageRefInput();
      const input2 = makePageRefInput();
      input2.layout.pages[1].displayNumber = 13;
      input2.layout.pages[1].numberText = '13';

      const result1 = resolveLayout({ ...input1, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });
      const result2 = resolveLayout({ ...input2, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });
      const item1 = result1.pages[0].items[0] as any;
      const item2 = result2.pages[0].items[0] as any;

      expect(item1.block.runs[0].text).toBe('12');
      expect(item2.block.runs[0].text).toBe('13');
      expect(item1.paintCacheVersion).not.toBe(item2.paintCacheVersion);
    });

    it('keeps fallback text when bookmarks are not passed', () => {
      const input = makePageRefInput();
      const result = resolveLayout({ ...input, flowMode: 'paginated' });

      expect((result.pages[0].items[0] as any).block.runs[0].text).toBe('5');
    });

    it('keeps fallback text when the target bookmark is missing', () => {
      const input = makePageRefInput();
      const result = resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['other', 100]]) });

      expect((result.pages[0].items[0] as any).block.runs[0].text).toBe('5');
    });

    it('resolves relative PAGEREF text across pages', () => {
      const input = makePageRefInput(
        pageRefRun({
          pageRefMetadata: { bookmarkId: 'target', instruction: 'PAGEREF target \\p', relativePosition: true },
        }),
      );
      const result = resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });

      expect((result.pages[0].items[0] as any).block.runs[0].text).toBe('on page 12');
    });

    it('resolves same-page relative PAGEREF text using PM order', () => {
      const input = makePageRefInput(
        pageRefRun({
          pmStart: 150,
          pageRefMetadata: { bookmarkId: 'target', instruction: 'PAGEREF target \\p', relativePosition: true },
        }),
      );
      input.layout.pages = [
        {
          number: 1,
          displayNumber: 1,
          numberText: '1',
          fragments: [
            {
              kind: 'para',
              blockId: 'source',
              fromLine: 0,
              toLine: 1,
              x: 0,
              y: 0,
              width: 100,
              pmStart: 140,
              pmEnd: 160,
            },
            {
              kind: 'para',
              blockId: 'target-block',
              fromLine: 0,
              toLine: 1,
              x: 0,
              y: 20,
              width: 100,
              pmStart: 100,
              pmEnd: 106,
            },
          ],
        },
      ];
      const result = resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });

      expect((result.pages[0].items[0] as any).block.runs[0].text).toBe('above');
    });

    it('resolves same-page relative PAGEREF text to below when the source precedes the target', () => {
      const input = makePageRefInput(
        pageRefRun({
          pmStart: 50,
          pageRefMetadata: { bookmarkId: 'target', instruction: 'PAGEREF target \\p', relativePosition: true },
        }),
      );
      input.layout.pages = [
        {
          number: 1,
          displayNumber: 1,
          numberText: '1',
          fragments: [
            {
              kind: 'para',
              blockId: 'source',
              fromLine: 0,
              toLine: 1,
              x: 0,
              y: 0,
              width: 100,
              pmStart: 40,
              pmEnd: 60,
            },
            {
              kind: 'para',
              blockId: 'target-block',
              fromLine: 0,
              toLine: 1,
              x: 0,
              y: 20,
              width: 100,
              pmStart: 100,
              pmEnd: 106,
            },
          ],
        },
      ];
      const result = resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });

      expect((result.pages[0].items[0] as any).block.runs[0].text).toBe('below');
    });

    it('applies Roman PAGEREF formatting while preserving the target chapter prefix', () => {
      const input = makePageRefInput(
        pageRefRun({
          pageRefMetadata: {
            bookmarkId: 'target',
            instruction: 'PAGEREF target \\* Roman',
            pageNumberFieldFormat: { format: 'upperRoman' },
          },
        }),
      );
      input.layout.pages[1].displayNumber = 4;
      input.layout.pages[1].numberText = 'A:4';
      input.layout.pages[1].pageNumberChapterText = 'A';
      input.layout.pages[1].pageNumberChapterSeparator = 'colon';
      const result = resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });

      expect((result.pages[0].items[0] as any).block.runs[0].text).toBe('A:IV');
    });

    it('applies PAGEREF numeric formatting against the target display number', () => {
      const input = makePageRefInput(
        pageRefRun({
          pageRefMetadata: {
            bookmarkId: 'target',
            instruction: 'PAGEREF target \\# "00"',
            numericPictureFormat: { picture: '00' },
          },
        }),
      );
      input.layout.pages[1].displayNumber = 3;
      input.layout.pages[1].numberText = '3';
      const result = resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });

      expect((result.pages[0].items[0] as any).block.runs[0].text).toBe('03');
    });

    it('resolves multiple PAGEREF tokens in one paragraph independently', () => {
      const input = makePageRefInput();
      input.blocks[0] = {
        kind: 'paragraph',
        id: 'source',
        runs: [
          pageRefRun({ text: '5', pmStart: 5, pmEnd: 6 }),
          { text: ' and ', fontFamily: 'Arial', fontSize: 12, pmStart: 6, pmEnd: 11 },
          pageRefRun({
            text: '6',
            pmStart: 11,
            pmEnd: 12,
            pageRefMetadata: { bookmarkId: 'other', instruction: 'PAGEREF other' },
          }),
        ],
      } as any;
      input.blocks.push({
        kind: 'paragraph',
        id: 'other-block',
        runs: [{ text: 'Other', fontFamily: 'Arial', fontSize: 12, pmStart: 200, pmEnd: 205 }],
      } as any);
      input.measures[0] = {
        kind: 'paragraph',
        lines: [
          {
            fromRun: 0,
            fromChar: 0,
            toRun: 2,
            toChar: 1,
            width: 60,
            ascent: 8,
            descent: 2,
            lineHeight: 12,
          },
        ],
      } as any;
      input.measures.push({
        kind: 'paragraph',
        lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 5, width: 40, ascent: 8, descent: 2, lineHeight: 12 }],
      } as any);
      input.layout.pages.push({
        number: 3,
        displayNumber: 23,
        numberText: '23',
        fragments: [
          {
            kind: 'para',
            blockId: 'other-block',
            fromLine: 0,
            toLine: 1,
            x: 0,
            y: 0,
            width: 100,
            pmStart: 200,
            pmEnd: 205,
          },
        ],
      });

      const result = resolveLayout({
        ...input,
        flowMode: 'paginated',
        bookmarks: new Map([
          ['target', 100],
          ['other', 200],
        ]),
      });
      const item = result.pages[0].items[0] as any;

      expect(item.block.runs.map((run: any) => run.text).join('')).toBe('12 and 23');
      expect(item.content.lines[0].line.toChar).toBe(2);
    });

    it('does not mutate input blocks', () => {
      const input = makePageRefInput();
      resolveLayout({ ...input, flowMode: 'paginated', bookmarks: new Map([['target', 100]]) });

      expect((input.blocks[0] as any).runs[0].text).toBe('5');
    });

    it('resolves PAGEREF text inside table cells', () => {
      const tableBlock: FlowBlock = {
        kind: 'table',
        id: 'source-table',
        rows: [
          {
            id: 'row1',
            cells: [
              {
                id: 'cell1',
                paragraph: {
                  kind: 'paragraph',
                  id: 'cell-para',
                  runs: [pageRefRun()],
                },
              },
            ],
          },
        ],
      } as any;
      const targetBlock: FlowBlock = {
        kind: 'paragraph',
        id: 'target-block',
        runs: [{ text: 'Target', fontFamily: 'Arial', fontSize: 12, pmStart: 100, pmEnd: 106 }],
      } as any;
      const measures: Measure[] = [
        {
          kind: 'table',
          rows: [
            {
              height: 20,
              cells: [
                {
                  width: 100,
                  paragraph: {
                    lines: [
                      { fromRun: 0, fromChar: 0, toRun: 0, toChar: 1, width: 8, ascent: 8, descent: 2, lineHeight: 12 },
                    ],
                    totalHeight: 12,
                  },
                },
              ],
            },
          ],
          columnWidths: [100],
        } as any,
        {
          kind: 'paragraph',
          lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 6, width: 40, ascent: 8, descent: 2, lineHeight: 12 }],
        } as any,
      ];
      const layout: Layout = {
        pageSize: { w: 800, h: 1000 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'table',
                blockId: 'source-table',
                fromRow: 0,
                toRow: 1,
                x: 0,
                y: 0,
                width: 100,
                height: 20,
              },
            ],
          },
          {
            number: 2,
            displayNumber: 12,
            numberText: '12',
            fragments: [
              {
                kind: 'para',
                blockId: 'target-block',
                fromLine: 0,
                toLine: 1,
                x: 0,
                y: 0,
                width: 100,
                pmStart: 100,
                pmEnd: 106,
              },
            ],
          },
        ],
      };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [tableBlock, targetBlock],
        measures,
        bookmarks: new Map([['target', 100]]),
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedTableItem;

      expect(item.block.rows[0].cells[0].paragraph?.runs[0].text).toBe('12');
      expect(item.measure.rows[0].cells[0].paragraph?.lines[0].toChar).toBe(2);
      expect((tableBlock as any).rows[0].cells[0].paragraph.runs[0].text).toBe('5');
    });

    it('resolves PAGEREF text inside list items', () => {
      const listBlock: FlowBlock = {
        kind: 'list',
        id: 'source-list',
        listType: 'number',
        items: [
          {
            id: 'li1',
            marker: { kind: 'number', text: '1.', level: 0 },
            paragraph: {
              kind: 'paragraph',
              id: 'list-para',
              runs: [pageRefRun()],
            },
          },
        ],
      } as any;
      const targetBlock: FlowBlock = {
        kind: 'paragraph',
        id: 'target-block',
        runs: [{ text: 'Target', fontFamily: 'Arial', fontSize: 12, pmStart: 100, pmEnd: 106 }],
      } as any;
      const measures: Measure[] = [
        {
          kind: 'list',
          items: [
            {
              itemId: 'li1',
              markerWidth: 20,
              markerTextWidth: 8,
              indentLeft: 0,
              paragraph: {
                lines: [
                  { fromRun: 0, fromChar: 0, toRun: 0, toChar: 1, width: 8, ascent: 8, descent: 2, lineHeight: 12 },
                ],
                totalHeight: 12,
              },
            },
          ],
          totalHeight: 12,
        } as any,
        {
          kind: 'paragraph',
          lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 6, width: 40, ascent: 8, descent: 2, lineHeight: 12 }],
        } as any,
      ];
      const layout: Layout = {
        pageSize: { w: 800, h: 1000 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'list-item',
                blockId: 'source-list',
                itemId: 'li1',
                fromLine: 0,
                toLine: 1,
                x: 0,
                y: 0,
                width: 100,
                markerWidth: 20,
              },
            ],
          },
          {
            number: 2,
            displayNumber: 12,
            numberText: '12',
            fragments: [
              {
                kind: 'para',
                blockId: 'target-block',
                fromLine: 0,
                toLine: 1,
                x: 0,
                y: 0,
                width: 100,
                pmStart: 100,
                pmEnd: 106,
              },
            ],
          },
        ],
      };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [listBlock, targetBlock],
        measures,
        bookmarks: new Map([['target', 100]]),
      });
      const item = result.pages[0].items[0] as any;

      expect(item.block.items[0].paragraph.runs[0].text).toBe('12');
      expect(item.measure.items[0].paragraph.lines[0].toChar).toBe(2);
      expect((listBlock as any).items[0].paragraph.runs[0].text).toBe('5');
    });
  });

  it('derives neutral layout identity for resolved fragments even when input fragments do not precompute it', () => {
    const layout: Layout = {
      pageSize: { w: 800, h: 1000 },
      pages: [
        {
          number: 1,
          fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 0, width: 468 }],
        },
      ],
    };
    const blocks: FlowBlock[] = [
      { kind: 'paragraph', id: 'p1', runs: [{ text: 'visible', fontFamily: 'Arial', fontSize: 12 }] } as any,
    ];
    const measures: Measure[] = [
      { kind: 'paragraph', lines: [{ lineHeight: 20 }, { lineHeight: 20 }], totalHeight: 40 } as any,
    ];

    const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
    const item = result.pages[0].items[0];

    expect(item?.kind).toBe('fragment');
    expect(item?.layoutSourceIdentity?.blockRef).toBe('p1');
    expect(item?.layoutSourceIdentity?.fragmentId).toContain('para:0:2');
  });

  it('includes precomputed block versions for every supplied block', () => {
    const layout: Layout = {
      pageSize: { w: 612, h: 792 },
      pages: [
        {
          number: 1,
          fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 0, width: 468 }],
        },
      ],
    };
    const blocks: FlowBlock[] = [
      { kind: 'paragraph', id: 'p1', runs: [{ text: 'visible', fontFamily: 'Arial', fontSize: 12 }] } as any,
      { kind: 'paragraph', id: 'p2', runs: [{ text: 'lookup-only', fontFamily: 'Arial', fontSize: 12 }] } as any,
    ];
    const measures: Measure[] = [
      { kind: 'paragraph', lines: [{ lineHeight: 20 }] } as any,
      { kind: 'paragraph', lines: [{ lineHeight: 20 }] } as any,
    ];

    const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });

    expect(result.blockVersions).toBeDefined();
    expect(result.blockVersions).toHaveProperty('p1');
    expect(result.blockVersions).toHaveProperty('p2');
    expect(result.blockVersions?.p1).not.toBe(result.blockVersions?.p2);
  });

  describe('per-document font-mapping isolation (paint reuse versions)', () => {
    const layout: Layout = {
      pageSize: { w: 800, h: 1000 },
      pages: [
        {
          number: 1,
          fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 0, width: 468 }],
        },
      ],
    } as any;
    const blocks: FlowBlock[] = [
      { kind: 'paragraph', id: 'p1', runs: [{ text: 'visible', fontFamily: 'Georgia', fontSize: 12 }] } as any,
    ];
    const measures: Measure[] = [{ kind: 'paragraph', lines: [{ lineHeight: 20 }] } as any];

    it('two documents mapping the same family differently get different paint-reuse versions', () => {
      const docA = createFontResolver();
      docA.map('Georgia', 'Gelasio');
      const docB = createFontResolver();
      docB.map('Georgia', 'Tinos');

      const rA = resolveLayout({ layout, flowMode: 'paginated', blocks, measures, fontSignature: docA.signature });
      const rB = resolveLayout({ layout, flowMode: 'paginated', blocks, measures, fontSignature: docB.signature });

      expect(rA.blockVersions?.p1).not.toBe(rB.blockVersions?.p1);
    });

    it('an empty signature is byte-identical to omitting it (default documents share paint reuse)', () => {
      const omitted = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const empty = resolveLayout({ layout, flowMode: 'paginated', blocks, measures, fontSignature: '' });
      expect(empty.blockVersions?.p1).toBe(omitted.blockVersions?.p1);
    });

    it('identical mappings yield identical versions (cache-shareable across same-mapping documents)', () => {
      const docA = createFontResolver();
      docA.map('Georgia', 'Gelasio');
      const docB = createFontResolver();
      docB.map('Georgia', 'Gelasio');
      expect(docA.signature).toBe(docB.signature);

      const rA = resolveLayout({ layout, flowMode: 'paginated', blocks, measures, fontSignature: docA.signature });
      const rB = resolveLayout({ layout, flowMode: 'paginated', blocks, measures, fontSignature: docB.signature });
      expect(rA.blockVersions?.p1).toBe(rB.blockVersions?.p1);
    });
  });

  it('defaults pageGap to 0 when layout.pageGap is undefined', () => {
    const result = resolveLayout({ layout: baseLayout, flowMode: 'paginated', blocks: [], measures: [] });
    expect(result.pageGap).toBe(0);
  });

  describe('fragment item resolution', () => {
    it('resolves a paragraph fragment with computed height', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 2,
        x: 72,
        y: 100,
        width: 468,
        pmStart: 1,
        pmEnd: 50,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const blocks: FlowBlock[] = [{ kind: 'paragraph', id: 'p1', runs: [] }];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [
            { fromRun: 0, fromChar: 0, toRun: 0, toChar: 10, width: 400, ascent: 12, descent: 4, lineHeight: 20 },
            { fromRun: 0, fromChar: 10, toRun: 0, toChar: 20, width: 350, ascent: 12, descent: 4, lineHeight: 22 },
          ],
          totalHeight: 42,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0];
      expect(item).toMatchObject({
        kind: 'fragment',
        id: 'para:p1:0:2',
        pageIndex: 0,
        x: 72,
        y: 100,
        width: 468,
        height: 42,
        zIndex: undefined,
        fragmentKind: 'para',
        blockId: 'p1',
        fragmentIndex: 0,
      });
      expect((item as any).content).toBeDefined();
      expect((item as any).content.lines).toHaveLength(2);
    });

    it('resolves a paragraph fragment with remeasured lines', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 3,
        x: 72,
        y: 50,
        width: 300,
        lines: [
          { fromRun: 0, fromChar: 0, toRun: 0, toChar: 5, width: 280, ascent: 10, descent: 3, lineHeight: 18 },
          { fromRun: 0, fromChar: 5, toRun: 0, toChar: 10, width: 260, ascent: 10, descent: 3, lineHeight: 18 },
          { fromRun: 0, fromChar: 10, toRun: 0, toChar: 15, width: 200, ascent: 10, descent: 3, lineHeight: 18 },
        ],
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const blocks: FlowBlock[] = [{ kind: 'paragraph', id: 'p1', runs: [] }];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [
            { fromRun: 0, fromChar: 0, toRun: 0, toChar: 15, width: 500, ascent: 10, descent: 3, lineHeight: 40 },
          ],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      expect(result.pages[0].items[0].height).toBe(54);
    });

    it('resolves an image fragment with height, zIndex, and pre-extracted block', () => {
      const imageFragment: ImageFragment = {
        kind: 'image',
        blockId: 'img1',
        x: 100,
        y: 200,
        width: 300,
        height: 250,
        isAnchored: true,
        zIndex: 5,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [imageFragment] }],
      };
      const imageBlock = { kind: 'image' as const, id: 'img1', src: 'test.png', width: 300, height: 250 };
      const blocks: FlowBlock[] = [imageBlock];
      const measures: Measure[] = [{ kind: 'image', width: 300, height: 250 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedImageItem;
      expect(item).toMatchObject({
        kind: 'fragment',
        id: 'image:img1:100:200',
        fragmentKind: 'image',
        height: 250,
        zIndex: 5,
      });
      expect(item.block).toBe(imageBlock);
    });

    it('resolves a drawing fragment with zIndex and pre-extracted block', () => {
      const drawingFragment: DrawingFragment = {
        kind: 'drawing',
        drawingKind: 'vectorShape',
        blockId: 'dr1',
        x: 50,
        y: 60,
        width: 200,
        height: 150,
        isAnchored: true,
        zIndex: 3,
        geometry: { width: 200, height: 150 },
        scale: 1,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [drawingFragment] }],
      };
      const drawingBlock = {
        kind: 'drawing' as const,
        id: 'dr1',
        drawingKind: 'vectorShape' as const,
        geometry: { width: 200, height: 150 },
      };
      const blocks: FlowBlock[] = [drawingBlock as any];
      const measures: Measure[] = [{ kind: 'drawing', width: 200, height: 150 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedDrawingItem;
      expect(item).toMatchObject({
        id: 'drawing:dr1:50:60',
        fragmentKind: 'drawing',
        height: 150,
        zIndex: 3,
      });
      expect(item.block).toBe(drawingBlock);
    });

    it('omits zIndex for non-anchored drawing fragments even when the fragment carries one', () => {
      const drawingFragment: DrawingFragment = {
        kind: 'drawing',
        drawingKind: 'vectorShape',
        blockId: 'dr-inline',
        x: 50,
        y: 60,
        width: 200,
        height: 150,
        zIndex: 1,
        geometry: { width: 200, height: 150 },
        scale: 1,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [drawingFragment] }],
      };
      const drawingBlock = {
        kind: 'drawing' as const,
        id: 'dr-inline',
        drawingKind: 'vectorShape' as const,
        geometry: { width: 200, height: 150 },
      };
      const drawingMeasure = { kind: 'drawing' as const, width: 200, height: 150 };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [drawingBlock as any],
        measures: [drawingMeasure as any],
      });
      expect(result.pages[0].items[0].zIndex).toBeUndefined();
    });

    it('resolves a table fragment with partialRow in id', () => {
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'tbl1',
        fromRow: 0,
        toRow: 3,
        x: 72,
        y: 100,
        width: 468,
        height: 300,
        partialRow: {
          rowIndex: 2,
          fromLineByCell: [0, 0, 1],
          toLineByCell: [2, 3, -1],
          isFirstPart: true,
          isLastPart: false,
          partialHeight: 50,
        },
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };
      const tableBlock = { kind: 'table' as const, id: 'tbl1', rows: [] };
      const tableMeasure = { kind: 'table' as const, rows: [], columnWidths: [], totalWidth: 0, totalHeight: 0 };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [tableBlock as any],
        measures: [tableMeasure as any],
      });
      const item = result.pages[0].items[0];
      expect(item.id).toBe('table:tbl1:0:3:0,0,1-2,3,-1');
      expect(item.height).toBe(300);
      expect(item.fragmentKind).toBe('table');
    });

    it('resolves a table fragment with pre-extracted block, measure, and computed fields', () => {
      const tableBlock = {
        kind: 'table' as const,
        id: 'tbl1',
        rows: [{ cells: [{ content: [] }] }],
        attrs: { cellSpacing: { type: 'px' as const, value: 4 } },
      };
      const tableMeasure = {
        kind: 'table' as const,
        rows: [{ height: 30, cells: [{ width: 200 }] }],
        columnWidths: [200, 268],
        totalWidth: 468,
        totalHeight: 30,
      };
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'tbl1',
        fromRow: 0,
        toRow: 1,
        x: 72,
        y: 100,
        width: 468,
        height: 30,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [tableBlock as any],
        measures: [tableMeasure as any],
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedTableItem;
      expect(item.fragmentKind).toBe('table');
      expect(item.block).toBe(tableBlock);
      expect(item.measure).toBe(tableMeasure);
      expect(item.cellSpacingPx).toBe(4);
      expect(item.effectiveColumnWidths).toEqual([200, 268]);
    });

    it('uses measure.cellSpacingPx when present on the table measure', () => {
      const tableBlock = {
        kind: 'table' as const,
        id: 'tbl2',
        rows: [],
        attrs: { cellSpacing: { type: 'px' as const, value: 10 } },
      };
      const tableMeasure = {
        kind: 'table' as const,
        rows: [],
        columnWidths: [100],
        totalWidth: 100,
        totalHeight: 0,
        cellSpacingPx: 7,
      };
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'tbl2',
        fromRow: 0,
        toRow: 0,
        x: 0,
        y: 0,
        width: 100,
        height: 0,
      };
      const layout: Layout = { pageSize: { w: 612, h: 792 }, pages: [{ number: 1, fragments: [tableFragment] }] };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [tableBlock as any],
        measures: [tableMeasure as any],
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedTableItem;
      expect(item.cellSpacingPx).toBe(7);
    });

    it('uses fragment.columnWidths over measure.columnWidths when present', () => {
      const tableBlock = { kind: 'table' as const, id: 'tbl3', rows: [] };
      const tableMeasure = {
        kind: 'table' as const,
        rows: [],
        columnWidths: [200, 300],
        totalWidth: 500,
        totalHeight: 0,
      };
      const rescaledWidths = [160, 240];
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'tbl3',
        fromRow: 0,
        toRow: 0,
        x: 0,
        y: 0,
        width: 400,
        height: 0,
        columnWidths: rescaledWidths,
      };
      const layout: Layout = { pageSize: { w: 612, h: 792 }, pages: [{ number: 1, fragments: [tableFragment] }] };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [tableBlock as any],
        measures: [tableMeasure as any],
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedTableItem;
      expect(item.effectiveColumnWidths).toEqual(rescaledWidths);
    });

    it('throws when a resolved table fragment is missing its block-map entry', () => {
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'missing-table',
        fromRow: 0,
        toRow: 1,
        x: 0,
        y: 0,
        width: 100,
        height: 40,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };

      expect(() => resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] })).toThrow(
        '[layout-resolved] Missing block/measure entry for table fragment "missing-table".',
      );
    });

    it('throws when a resolved image fragment points at the wrong block kinds', () => {
      const imageFragment: ImageFragment = {
        kind: 'image',
        blockId: 'img-wrong',
        x: 10,
        y: 20,
        width: 100,
        height: 80,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [imageFragment] }],
      };
      const wrongBlock = { kind: 'paragraph' as const, id: 'img-wrong', runs: [] };
      const wrongMeasure = { kind: 'paragraph' as const, lines: [], totalHeight: 0 };

      expect(() =>
        resolveLayout({
          layout,
          flowMode: 'paginated',
          blocks: [wrongBlock as any],
          measures: [wrongMeasure as any],
        }),
      ).toThrow(
        '[layout-resolved] Expected image fragment "img-wrong" to resolve to image/image, got paragraph/paragraph.',
      );
    });

    it('resolves a list-item fragment with computed height', () => {
      const listItemFragment: ListItemFragment = {
        kind: 'list-item',
        blockId: 'list1',
        itemId: 'item-a',
        fromLine: 0,
        toLine: 1,
        x: 108,
        y: 200,
        width: 432,
        markerWidth: 36,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [listItemFragment] }],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'list',
          id: 'list1',
          listType: 'bullet',
          items: [
            {
              id: 'item-a',
              marker: { text: '•', style: {} },
              paragraph: { kind: 'paragraph', id: 'item-a-p', runs: [] },
            },
          ],
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'list',
          items: [
            {
              itemId: 'item-a',
              markerWidth: 36,
              markerTextWidth: 10,
              indentLeft: 36,
              paragraph: {
                kind: 'paragraph',
                lines: [
                  { fromRun: 0, fromChar: 0, toRun: 0, toChar: 10, width: 400, ascent: 12, descent: 4, lineHeight: 24 },
                ],
                totalHeight: 24,
              },
            },
          ],
          totalHeight: 24,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0];
      expect(item).toMatchObject({
        kind: 'fragment',
        id: 'list-item:list1:item-a:0:1',
        fragmentKind: 'list-item',
        height: 24,
        blockId: 'list1',
      });
    });

    it('preserves fragment ordering across items', () => {
      const fragments = [
        { kind: 'para' as const, blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 },
        { kind: 'para' as const, blockId: 'p2', fromLine: 0, toLine: 1, x: 72, y: 130, width: 468 },
        { kind: 'image' as const, blockId: 'img1', x: 200, y: 0, width: 100, height: 80 },
      ];
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments }],
      };
      const imageBlock = { kind: 'image' as const, id: 'img1', src: 'ordered.png', width: 100, height: 80 };
      const imageMeasure = { kind: 'image' as const, width: 100, height: 80 };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [imageBlock as any],
        measures: [imageMeasure as any],
      });
      expect(result.pages[0].items.map((i) => i.id)).toEqual(['para:p1:0:1', 'para:p2:0:1', 'image:img1:200:0']);
      expect(result.pages[0].items[0].fragmentIndex).toBe(0);
      expect(result.pages[0].items[1].fragmentIndex).toBe(1);
      expect(result.pages[0].items[2].fragmentIndex).toBe(2);
    });

    it('resolves items per-page in a multi-page layout', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
          {
            number: 2,
            fragments: [
              {
                kind: 'para',
                blockId: 'p1',
                fromLine: 1,
                toLine: 2,
                x: 72,
                y: 72,
                width: 468,
                continuesFromPrev: true,
              },
            ],
          },
        ],
      };

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].items).toHaveLength(1);
      expect(result.pages[0].items[0].pageIndex).toBe(0);
      expect(result.pages[1].items).toHaveLength(1);
      expect(result.pages[1].items[0].pageIndex).toBe(1);
      expect(result.pages[1].items[0].id).toBe('para:p1:1:2');
    });

    it('returns height 0 for paragraph with missing block', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'missing', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].items[0].height).toBe(0);
    });

    it('omits zIndex when fragment has no zIndex', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].items[0].zIndex).toBeUndefined();
    });
  });

  describe('fragment back-pointer', () => {
    it('attaches the source ParaFragment to a paragraph item', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 100,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const blocks: FlowBlock[] = [{ kind: 'paragraph', id: 'p1', runs: [] }];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 20 }];
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as { fragment?: ParaFragment };
      expect(item.fragment).toBe(paraFragment);
    });

    it('attaches the source TableFragment to a table item', () => {
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 't1',
        fromRow: 0,
        toRow: 1,
        x: 0,
        y: 0,
        width: 400,
        height: 100,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };
      const blocks: FlowBlock[] = [
        { kind: 'table', id: 't1', rows: [{ id: 'r1', cells: [] }], attrs: { columnWidths: [400] } },
      ];
      const measures: Measure[] = [
        { kind: 'table', rowHeights: [100], columnWidths: [400], cells: [], rows: [] } as unknown as Measure,
      ];
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as { fragment?: TableFragment };
      expect(item.fragment).toBe(tableFragment);
    });

    it('attaches the source ImageFragment to an image item', () => {
      const imageFragment: ImageFragment = {
        kind: 'image',
        blockId: 'img1',
        x: 0,
        y: 0,
        width: 200,
        height: 150,
        isAnchored: false,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [imageFragment] }],
      };
      const blocks: FlowBlock[] = [
        { kind: 'image', id: 'img1', attrs: { src: 'about:blank', width: 200, height: 150 } },
      ];
      const measures: Measure[] = [{ kind: 'image' } as unknown as Measure];
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as { fragment?: ImageFragment };
      expect(item.fragment).toBe(imageFragment);
    });

    it('attaches the source DrawingFragment to a drawing item', () => {
      const drawingFragment: DrawingFragment = {
        kind: 'drawing',
        blockId: 'd1',
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        isAnchored: false,
        geometry: { width: 200, height: 200 },
      } as DrawingFragment;
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [drawingFragment] }],
      };
      const blocks: FlowBlock[] = [
        { kind: 'drawing', id: 'd1', drawingKind: 'image', shapes: [], attrs: {} } as unknown as FlowBlock,
      ];
      const measures: Measure[] = [{ kind: 'drawing' } as unknown as Measure];
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as { fragment?: DrawingFragment };
      expect(item.fragment).toBe(drawingFragment);
    });
  });

  describe('paragraph/list-item block and measure lifting', () => {
    it('lifts block and measure from a paragraph fragment', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 100,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const paragraphBlock: FlowBlock = { kind: 'paragraph', id: 'p1', runs: [] };
      const paragraphMeasure: Measure = {
        kind: 'paragraph',
        lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 10, width: 400, ascent: 12, descent: 4, lineHeight: 20 }],
        totalHeight: 20,
      };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [paragraphBlock],
        measures: [paragraphMeasure],
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.block).toBe(paragraphBlock);
      expect(item.measure).toBe(paragraphMeasure);
    });

    it('lifts block and measure from a list-item fragment', () => {
      const listItemFragment: ListItemFragment = {
        kind: 'list-item',
        blockId: 'list1',
        itemId: 'item-a',
        fromLine: 0,
        toLine: 1,
        x: 108,
        y: 200,
        width: 432,
        markerWidth: 36,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [listItemFragment] }],
      };
      const listBlock: FlowBlock = {
        kind: 'list',
        id: 'list1',
        listType: 'bullet',
        items: [
          {
            id: 'item-a',
            marker: { text: '•', style: {} },
            paragraph: { kind: 'paragraph', id: 'item-a-p', runs: [] },
          },
        ],
      };
      const listMeasure: Measure = {
        kind: 'list',
        items: [
          {
            itemId: 'item-a',
            markerWidth: 36,
            markerTextWidth: 10,
            indentLeft: 36,
            paragraph: {
              kind: 'paragraph',
              lines: [
                { fromRun: 0, fromChar: 0, toRun: 0, toChar: 10, width: 400, ascent: 12, descent: 4, lineHeight: 24 },
              ],
              totalHeight: 24,
            },
          },
        ],
        totalHeight: 24,
      };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [listBlock],
        measures: [listMeasure],
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.block).toBe(listBlock);
      expect(item.measure).toBe(listMeasure);
    });

    it('leaves block and measure undefined when the block entry is missing', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'missing',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 100,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.block).toBeUndefined();
      expect(item.measure).toBeUndefined();
    });

    it('does not set ResolvedFragmentItem.block on table fragments (they use ResolvedTableItem.block)', () => {
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 't1',
        fromRow: 0,
        toRow: 1,
        x: 10,
        y: 20,
        width: 400,
        height: 80,
        columnWidths: [200, 200],
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };
      const tableBlock = {
        kind: 'table' as const,
        id: 't1',
        rows: [],
        columnWidths: [200, 200],
      };
      const tableMeasure = {
        kind: 'table' as const,
        columnWidths: [200, 200],
        rows: [],
        totalHeight: 80,
      };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [tableBlock as any],
        measures: [tableMeasure as any],
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedTableItem;
      expect(item.fragmentKind).toBe('table');
      expect(item.block).toBe(tableBlock);
      expect(item.measure).toBe(tableMeasure);
    });
  });
  describe('fragment metadata lifting', () => {
    it('lifts pmStart and pmEnd from a paragraph fragment', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 100,
        width: 468,
        pmStart: 5,
        pmEnd: 42,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.pmStart).toBe(5);
      expect(item.pmEnd).toBe(42);
    });

    it('omits pmStart and pmEnd when not present on paragraph fragment', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 100,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.pmStart).toBeUndefined();
      expect(item.pmEnd).toBeUndefined();
    });

    it('lifts continuesFromPrev and continuesOnNext from a paragraph fragment', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 1,
        toLine: 3,
        x: 72,
        y: 72,
        width: 468,
        continuesFromPrev: true,
        continuesOnNext: true,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.continuesFromPrev).toBe(true);
      expect(item.continuesOnNext).toBe(true);
    });

    it('omits continuesFromPrev and continuesOnNext when not set', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 100,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.continuesFromPrev).toBeUndefined();
      expect(item.continuesOnNext).toBeUndefined();
    });

    it('lifts markerWidth from a paragraph fragment', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 100,
        width: 468,
        markerWidth: 36,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.markerWidth).toBe(36);
    });

    it('lifts continuesFromPrev, continuesOnNext, and markerWidth from a list-item fragment', () => {
      const listItemFragment: ListItemFragment = {
        kind: 'list-item',
        blockId: 'list1',
        itemId: 'item-a',
        fromLine: 1,
        toLine: 2,
        x: 108,
        y: 200,
        width: 432,
        markerWidth: 36,
        continuesFromPrev: true,
        continuesOnNext: false,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [listItemFragment] }],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'list',
          id: 'list1',
          listType: 'bullet',
          items: [
            {
              id: 'item-a',
              marker: { text: '•', style: {} },
              paragraph: { kind: 'paragraph', id: 'item-a-p', runs: [] },
            },
          ],
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'list',
          items: [
            {
              itemId: 'item-a',
              markerWidth: 36,
              markerTextWidth: 10,
              indentLeft: 36,
              paragraph: {
                kind: 'paragraph',
                lines: [
                  { fromRun: 0, fromChar: 0, toRun: 0, toChar: 5, width: 200, ascent: 12, descent: 4, lineHeight: 20 },
                  { fromRun: 0, fromChar: 5, toRun: 0, toChar: 10, width: 180, ascent: 12, descent: 4, lineHeight: 20 },
                ],
                totalHeight: 40,
              },
            },
          ],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.continuesFromPrev).toBe(true);
      expect(item.continuesOnNext).toBe(false);
      expect(item.markerWidth).toBe(36);
    });

    it('lifts pmStart, pmEnd, continuesFromPrev, and continuesOnNext from a table fragment', () => {
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'tbl1',
        fromRow: 0,
        toRow: 3,
        x: 72,
        y: 100,
        width: 468,
        height: 300,
        pmStart: 10,
        pmEnd: 200,
        continuesFromPrev: true,
        continuesOnNext: false,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };
      const tableBlock = { kind: 'table' as const, id: 'tbl1', rows: [] };
      const tableMeasure = { kind: 'table' as const, rows: [], columnWidths: [], totalWidth: 0, totalHeight: 0 };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [tableBlock as any],
        measures: [tableMeasure as any],
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedTableItem;
      expect(item.pmStart).toBe(10);
      expect(item.pmEnd).toBe(200);
      expect(item.continuesFromPrev).toBe(true);
      expect(item.continuesOnNext).toBe(false);
    });

    it('omits pmStart and pmEnd from table fragment when not set', () => {
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'tbl1',
        fromRow: 0,
        toRow: 1,
        x: 72,
        y: 100,
        width: 468,
        height: 30,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };
      const tableBlock = { kind: 'table' as const, id: 'tbl1', rows: [] };
      const tableMeasure = { kind: 'table' as const, rows: [], columnWidths: [], totalWidth: 0, totalHeight: 0 };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [tableBlock as any],
        measures: [tableMeasure as any],
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedTableItem;
      expect(item.pmStart).toBeUndefined();
      expect(item.pmEnd).toBeUndefined();
    });

    it('lifts pmStart, pmEnd, and metadata from an image fragment', () => {
      const imageFragment: ImageFragment = {
        kind: 'image',
        blockId: 'img1',
        x: 100,
        y: 200,
        width: 300,
        height: 250,
        pmStart: 15,
        pmEnd: 16,
        metadata: {
          originalWidth: 600,
          originalHeight: 500,
          maxWidth: 468,
          maxHeight: 700,
          aspectRatio: 1.2,
          minWidth: 50,
          minHeight: 42,
        },
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [imageFragment] }],
      };
      const imageBlock = { kind: 'image' as const, id: 'img1', src: 'test.png', width: 300, height: 250 };
      const blocks: FlowBlock[] = [imageBlock];
      const measures: Measure[] = [{ kind: 'image', width: 300, height: 250 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedImageItem;
      expect(item.pmStart).toBe(15);
      expect(item.pmEnd).toBe(16);
      expect(item.metadata).toEqual({
        originalWidth: 600,
        originalHeight: 500,
        maxWidth: 468,
        maxHeight: 700,
        aspectRatio: 1.2,
        minWidth: 50,
        minHeight: 42,
      });
    });

    it('omits metadata from image fragment when not set', () => {
      const imageFragment: ImageFragment = {
        kind: 'image',
        blockId: 'img1',
        x: 100,
        y: 200,
        width: 300,
        height: 250,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [imageFragment] }],
      };
      const imageBlock = { kind: 'image' as const, id: 'img1', src: 'test.png', width: 300, height: 250 };
      const blocks: FlowBlock[] = [imageBlock];
      const measures: Measure[] = [{ kind: 'image', width: 300, height: 250 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedImageItem;
      expect(item.metadata).toBeUndefined();
    });

    it('lifts pmStart and pmEnd from a drawing fragment', () => {
      const drawingFragment: DrawingFragment = {
        kind: 'drawing',
        drawingKind: 'vectorShape',
        blockId: 'dr1',
        x: 50,
        y: 60,
        width: 200,
        height: 150,
        isAnchored: true,
        zIndex: 3,
        geometry: { width: 200, height: 150 },
        scale: 1,
        pmStart: 30,
        pmEnd: 31,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [drawingFragment] }],
      };
      const drawingBlock = {
        kind: 'drawing' as const,
        id: 'dr1',
        drawingKind: 'vectorShape' as const,
        geometry: { width: 200, height: 150 },
      };
      const blocks: FlowBlock[] = [drawingBlock as any];
      const measures: Measure[] = [{ kind: 'drawing', width: 200, height: 150 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedDrawingItem;
      expect(item.pmStart).toBe(30);
      expect(item.pmEnd).toBe(31);
    });

    it('omits pmStart and pmEnd from drawing fragment when not set', () => {
      const drawingFragment: DrawingFragment = {
        kind: 'drawing',
        drawingKind: 'vectorShape',
        blockId: 'dr1',
        x: 50,
        y: 60,
        width: 200,
        height: 150,
        geometry: { width: 200, height: 150 },
        scale: 1,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [drawingFragment] }],
      };
      const drawingBlock = {
        kind: 'drawing' as const,
        id: 'dr1',
        drawingKind: 'vectorShape' as const,
        geometry: { width: 200, height: 150 },
      };
      const blocks: FlowBlock[] = [drawingBlock as any];
      const measures: Measure[] = [{ kind: 'drawing', width: 200, height: 150 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedDrawingItem;
      expect(item.pmStart).toBeUndefined();
      expect(item.pmEnd).toBeUndefined();
    });
  });

  describe('paragraph content resolution', () => {
    const makeLine = (
      overrides: Partial<import('@superdoc/contracts').Line> = {},
    ): import('@superdoc/contracts').Line => ({
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 10,
      width: 400,
      ascent: 12,
      descent: 4,
      lineHeight: 20,
      ...overrides,
    });

    it('resolves plain paragraph with correct line count and indent', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [{ kind: 'paragraph', id: 'p1', runs: [{ kind: 'text', text: 'Hello world' }] }];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as any;
      expect(item.content).toBeDefined();
      expect(item.content.lines).toHaveLength(2);
      expect(item.content.lines[0].lineIndex).toBe(0);
      expect(item.content.lines[1].lineIndex).toBe(1);
      expect(item.content.marker).toBeUndefined();
      expect(item.content.dropCap).toBeUndefined();
    });

    it('resolves paragraph with left indent as paddingLeft', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello' }],
          attrs: { indent: { left: 36 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine()],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const line0 = (result.pages[0].items[0] as any).content.lines[0];
      expect(line0.paddingLeftPx).toBe(36);
      expect(line0.textIndentPx).toBe(0);
    });

    it('resolves paragraph with hanging indent', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello world test' }],
          attrs: { indent: { left: 0, hanging: 36 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].textIndentPx).toBe(-36);
      expect(content.lines[1].paddingLeftPx).toBe(36);
    });

    it('resolves paragraph with firstLine indent', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello world test' }],
          attrs: { indent: { left: 36, firstLine: 72 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].paddingLeftPx).toBe(36);
      expect(content.lines[0].textIndentPx).toBe(72);
      expect(content.lines[1].paddingLeftPx).toBe(36);
      expect(content.lines[1].textIndentPx).toBe(0);
    });

    it('resolves suppressFirstLineIndent with zero firstLineOffset', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello' }],
          attrs: { indent: { left: 36, firstLine: 72 }, suppressFirstLineIndent: true } as any,
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine()],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const line0 = (result.pages[0].items[0] as any).content.lines[0];
      expect(line0.textIndentPx).toBe(0);
    });

    it('resolves last-line skip justify correctly', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId: 'p1',
                fromLine: 0,
                toLine: 2,
                x: 72,
                y: 100,
                width: 468,
              },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [{ kind: 'paragraph', id: 'p1', runs: [{ kind: 'text', text: 'Hello world test' }] }];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].skipJustify).toBe(false);
      expect(content.lines[1].skipJustify).toBe(true);
    });

    it('does not skip justify when continuesOnNext', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId: 'p1',
                fromLine: 0,
                toLine: 1,
                x: 72,
                y: 100,
                width: 468,
                continuesOnNext: true,
              },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [{ kind: 'paragraph', id: 'p1', runs: [{ kind: 'text', text: 'Hello' }] }];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine()],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].skipJustify).toBe(false);
    });

    it('does not skip justify when paragraph ends with lineBreak', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello' }, { kind: 'lineBreak' }],
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine()],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].skipJustify).toBe(false);
      expect(content.paragraphEndsWithLineBreak).toBe(true);
    });

    it('skips justify when a terminal tab precedes the paragraph lineBreak', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello' }, { kind: 'tab', text: '\t' }, { kind: 'lineBreak' }],
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [
            makeLine({ toRun: 1, toChar: 1 }),
            makeLine({ fromRun: 2, fromChar: 0, toRun: 2, toChar: 0, isLineBreakPlaceholder: true }),
          ],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].skipJustify).toBe(true);
      expect(content.paragraphEndsWithLineBreak).toBe(true);
    });

    it('resolves drop cap on first fragment', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello' }],
          attrs: {
            dropCapDescriptor: {
              mode: 'drop' as const,
              lines: 3,
              run: { text: 'H', fontFamily: 'Arial', fontSize: 72 },
            },
          },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine()],
          totalHeight: 20,
          dropCap: { width: 50, height: 60, lines: 3, mode: 'drop' as const },
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.dropCap).toBeDefined();
      expect(content.dropCap.text).toBe('H');
      expect(content.dropCap.mode).toBe('drop');
      expect(content.dropCap.fontFamily).toBe('Arial');
      expect(content.dropCap.fontSize).toBe(72);
      expect(content.dropCap.width).toBe(50);
      expect(content.dropCap.height).toBe(60);
    });

    it('omits drop cap on continuation fragment', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId: 'p1',
                fromLine: 1,
                toLine: 2,
                x: 72,
                y: 100,
                width: 468,
                continuesFromPrev: true,
              },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello world' }],
          attrs: {
            dropCapDescriptor: {
              mode: 'drop' as const,
              lines: 3,
              run: { text: 'H', fontFamily: 'Arial', fontSize: 72 },
            },
          },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
          dropCap: { width: 50, height: 60, lines: 3, mode: 'drop' as const },
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.dropCap).toBeUndefined();
    });

    it('resolves list marker on first fragment', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId: 'p1',
                fromLine: 0,
                toLine: 1,
                x: 72,
                y: 100,
                width: 468,
                markerWidth: 36,
                markerTextWidth: 10,
              },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'List item' }],
          attrs: {
            indent: { left: 36, hanging: 36 },
            wordLayout: {
              marker: {
                markerText: '1.',
                justification: 'left',
                suffix: 'tab',
                run: { fontFamily: 'Arial', fontSize: 12 },
              },
            },
          },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine()],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.marker).toBeDefined();
      expect(content.marker.text).toBe('1.');
      expect(content.marker.justification).toBe('left');
      expect(content.marker.suffix).toBe('tab');
      expect(content.marker.run.fontFamily).toBe('Arial');
      expect(content.marker.run.fontSize).toBe(12);
      expect(content.lines[0].isListFirstLine).toBe(true);
    });

    it.each([158, 58, undefined])('keeps resolved list text start and the measured width %s', (maxWidth) => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId: 'p1',
                fromLine: 0,
                toLine: 1,
                x: 72,
                y: 100,
                width: 200,
                markerWidth: 66,
                markerTextWidth: 6,
              },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'List item text' }],
          attrs: {
            indent: { left: 90, hanging: 66 },
            wordLayout: {
              textStartPx: 90,
              tabsPx: [42],
              marker: {
                markerText: '•',
                markerBoxWidthPx: 66,
                glyphWidthPx: 6,
                justification: 'left',
                suffix: 'tab',
                run: { fontFamily: 'Arial', fontSize: 12 },
              },
            },
          },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [
            makeLine({
              maxWidth,
              segments: [{ runIndex: 0, fromChar: 0, toChar: 14, width: 48, x: maxWidth === 58 ? 100 : 0 }],
            }),
          ],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;

      expect(content.lines[0].resolvedListTextStartPx).toBe(42);
      expect(content.lines[0].indentOffset).toBe(42);
      expect(content.lines[0].availableWidth).toBe(maxWidth ?? 158);
    });

    it('preserves increasing first-line marker anchor for nested RTL list levels', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId: 'rtl-l0',
                fromLine: 0,
                toLine: 1,
                x: 72,
                y: 100,
                width: 468,
                markerWidth: 36,
                markerTextWidth: 10,
              },
              {
                kind: 'para',
                blockId: 'rtl-l1',
                fromLine: 0,
                toLine: 1,
                x: 72,
                y: 130,
                width: 468,
                markerWidth: 36,
                markerTextWidth: 10,
              },
              {
                kind: 'para',
                blockId: 'rtl-l2',
                fromLine: 0,
                toLine: 1,
                x: 72,
                y: 160,
                width: 468,
                markerWidth: 36,
                markerTextWidth: 10,
              },
            ],
          },
        ],
      };

      const makeRtlBlock = (id: string, right: number, markerText: string): FlowBlock => ({
        kind: 'paragraph',
        id,
        runs: [{ kind: 'text', text: 'RTL list item' }],
        attrs: {
          directionContext: { inlineDirection: 'rtl', writingMode: 'horizontal-tb' },
          indent: { right, hanging: -24 },
          wordLayout: {
            marker: {
              markerText,
              justification: 'right',
              suffix: 'tab',
              run: { fontFamily: 'Arial', fontSize: 12 },
            },
          },
        },
      });

      const blocks: FlowBlock[] = [
        makeRtlBlock('rtl-l0', 24, '1.'),
        makeRtlBlock('rtl-l1', 48, 'a.'),
        makeRtlBlock('rtl-l2', 72, 'i.'),
      ];
      const measures: Measure[] = [
        { kind: 'paragraph', lines: [makeLine()], totalHeight: 20 },
        { kind: 'paragraph', lines: [makeLine()], totalHeight: 20 },
        { kind: 'paragraph', lines: [makeLine()], totalHeight: 20 },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const pageItems = result.pages[0].items as any[];

      const m0 = pageItems[0].content.marker;
      const m1 = pageItems[1].content.marker;
      const m2 = pageItems[2].content.marker;

      expect(m0.firstLinePaddingLeftPx).toBeLessThan(m1.firstLinePaddingLeftPx);
      expect(m1.firstLinePaddingLeftPx).toBeLessThan(m2.firstLinePaddingLeftPx);
      expect(m1.firstLinePaddingLeftPx - m0.firstLinePaddingLeftPx).toBe(24);
      expect(m2.firstLinePaddingLeftPx - m1.firstLinePaddingLeftPx).toBe(24);
      expect(m0.markerStartPx).toBeLessThan(m1.markerStartPx);
      expect(m1.markerStartPx).toBeLessThan(m2.markerStartPx);
    });

    it('omits marker on continuation fragment', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId: 'p1',
                fromLine: 1,
                toLine: 2,
                x: 72,
                y: 100,
                width: 468,
                markerWidth: 36,
                markerTextWidth: 10,
                continuesFromPrev: true,
              },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'List item continued' }],
          attrs: {
            indent: { left: 36, hanging: 36 },
            wordLayout: {
              marker: {
                markerText: '1.',
                justification: 'left',
                suffix: 'tab',
                run: { fontFamily: 'Arial', fontSize: 12 },
              },
            },
          },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.marker).toBeUndefined();
      expect(content.lines[0].isListFirstLine).toBe(false);
    });

    it('does not resolve content for table fragments', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'table',
                blockId: 't1',
                fromRow: 0,
                toRow: 1,
                x: 72,
                y: 100,
                width: 468,
                height: 200,
              },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'table',
          id: 't1',
          rows: [],
        } as any,
      ];
      const measures: Measure[] = [
        {
          kind: 'table',
          rows: [],
          totalHeight: 200,
        } as any,
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as any;
      expect(item.content).toBeUndefined();
    });

    it('resolves available width from fragment width minus positive indents', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello' }],
          attrs: { indent: { left: 36, right: 36 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine()],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const line0 = (result.pages[0].items[0] as any).content.lines[0];
      expect(line0.availableWidth).toBe(396);
    });

    it('increases availableWidth on first line when hanging indent produces negative textIndent', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello world test line' }],
          attrs: { indent: { left: 160, hanging: 160 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].textIndentPx).toBe(-160);
      expect(content.lines[0].availableWidth).toBe(468);
      expect(content.lines[1].textIndentPx).toBe(0);
      expect(content.lines[1].availableWidth).toBe(308);
    });

    it('decreases availableWidth on first line when firstLine indent produces positive textIndent', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello world test line' }],
          attrs: { indent: { left: 36, firstLine: 72 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].textIndentPx).toBe(72);
      expect(content.lines[0].availableWidth).toBe(360);
      expect(content.lines[1].textIndentPx).toBe(0);
      expect(content.lines[1].availableWidth).toBe(432);
    });

    it('adjusts availableWidth for hanging indent even when line.maxWidth is set (Math.min clamps it)', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello world test line' }],
          attrs: { indent: { left: 160, hanging: 160 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine({ maxWidth: 468 }), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].textIndentPx).toBe(-160);
      expect(content.lines[0].availableWidth).toBe(468);
    });

    it('adjusts first-line hanging availableWidth for default-tab segment positioning', () => {
      const layout: Layout = {
        pageSize: { w: 816, h: 1056 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 96, y: 100, width: 624 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [
            { kind: 'text', text: 'WHEREAS:' },
            { kind: 'tab', text: '\t' },
            { kind: 'text', text: "The Board of Directors of the Corporation has reviewed the Corporation's " },
          ],
          attrs: { alignment: 'justify', indent: { left: 144, hanging: 144 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [
            makeLine({
              fromRun: 0,
              fromChar: 0,
              toRun: 2,
              toChar: 73,
              width: 620.96875,
              maxWidth: 624,
              segments: [
                { runIndex: 0, fromChar: 0, toChar: 8, width: 81.7734375 },
                { runIndex: 2, fromChar: 0, toChar: 73, width: 476.96875, x: 144 },
              ],
            }),
            makeLine({ fromRun: 2, fromChar: 73, toRun: 2, toChar: 80, width: 60, maxWidth: 480 }),
          ],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].textIndentPx).toBe(0);
      expect(content.lines[0].hasExplicitSegmentPositioning).toBe(true);
      expect(content.lines[0].availableWidth).toBe(624);
      expect(content.lines[1].availableWidth).toBe(480);
    });

    it('does not adjust availableWidth for list paragraphs with hanging indent', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'para',
                blockId: 'p1',
                fromLine: 0,
                toLine: 2,
                x: 72,
                y: 100,
                width: 468,
                markerWidth: 36,
                markerTextWidth: 10,
              },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'List item text here' }],
          attrs: {
            indent: { left: 36, hanging: 36 },
            wordLayout: {
              marker: {
                markerText: '1.',
                justification: 'left',
                suffix: 'tab',
                run: { fontFamily: 'Arial', fontSize: 12 },
              },
            },
          },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].textIndentPx).toBe(0);
      expect(content.lines[0].availableWidth).toBe(432);
    });

    it('does not adjust availableWidth on continuation fragment even with hanging indent', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
          {
            number: 2,
            fragments: [
              {
                kind: 'para',
                blockId: 'p1',
                fromLine: 1,
                toLine: 2,
                x: 72,
                y: 72,
                width: 468,
                continuesFromPrev: true,
              },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello world test line continued' }],
          attrs: { indent: { left: 160, hanging: 160 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const page1Content = (result.pages[0].items[0] as any).content;
      expect(page1Content.lines[0].textIndentPx).toBe(-160);
      expect(page1Content.lines[0].availableWidth).toBe(468);

      const page2Content = (result.pages[1].items[0] as any).content;
      expect(page2Content.lines[0].textIndentPx).toBe(0);
      expect(page2Content.lines[0].availableWidth).toBe(308);
    });

    it('does not adjust availableWidth when suppressFirstLineIndent is true', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello world test line' }],
          attrs: { indent: { left: 160, hanging: 160 }, suppressFirstLineIndent: true } as any,
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine(), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].textIndentPx).toBe(0);
      expect(content.lines[0].availableWidth).toBe(308);
    });

    it('does not double-subtract positive firstLine indent when line.maxWidth already accounts for it', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 2, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [{ kind: 'text', text: 'Hello world test line' }],
          attrs: { indent: { left: 36, firstLine: 72 } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [makeLine({ maxWidth: 360 }), makeLine({ fromChar: 10, toChar: 20 })],
          totalHeight: 40,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const content = (result.pages[0].items[0] as any).content;
      expect(content.lines[0].textIndentPx).toBe(72);
      expect(content.lines[0].availableWidth).toBe(360);
    });
  });

  describe('page metadata fields', () => {
    it('carries margins through to resolved page', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [],
            margins: { top: 72, right: 72, bottom: 72, left: 72, header: 36, footer: 36, gutter: 0 },
          },
        ],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].margins).toEqual({
        top: 72,
        right: 72,
        bottom: 72,
        left: 72,
        header: 36,
        footer: 36,
        gutter: 0,
      });
    });

    it('leaves margins undefined when page has no margins', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [] }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].margins).toBeUndefined();
    });

    it('carries footnoteReserved through to resolved page', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [], footnoteReserved: 48 }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].footnoteReserved).toBe(48);
    });

    it('carries numberText through to resolved page', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [], numberText: 'i' }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].numberText).toBe('i');
    });

    it('carries vAlign and baseMargins through to resolved page', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [],
            vAlign: 'center',
            baseMargins: { top: 72, bottom: 72 },
          },
        ],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].vAlign).toBe('center');
      expect(result.pages[0].baseMargins).toEqual({ top: 72, bottom: 72 });
    });

    it('carries sectionIndex through to resolved page', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [], sectionIndex: 2 }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].sectionIndex).toBe(2);
    });

    it('carries sectionRefs through to resolved page', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [],
            sectionRefs: {
              headerRefs: { default: 'hdr1', first: 'hdr-first' },
              footerRefs: { default: 'ftr1' },
            },
          },
        ],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].sectionRefs).toEqual({
        headerRefs: { default: 'hdr1', first: 'hdr-first' },
        footerRefs: { default: 'ftr1' },
      });
    });

    it('carries orientation through to resolved page', () => {
      const layout: Layout = {
        pageSize: { w: 792, h: 612 },
        pages: [{ number: 1, fragments: [], orientation: 'landscape' }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.pages[0].orientation).toBe('landscape');
    });

    it('leaves optional metadata undefined when not set on source page', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [] }],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      const page = result.pages[0];
      expect(page.margins).toBeUndefined();
      expect(page.footnoteReserved).toBeUndefined();
      expect(page.numberText).toBeUndefined();
      expect(page.vAlign).toBeUndefined();
      expect(page.baseMargins).toBeUndefined();
      expect(page.sectionIndex).toBeUndefined();
      expect(page.sectionRefs).toBeUndefined();
      expect(page.orientation).toBeUndefined();
    });

    it('carries all metadata fields together on a fully-populated page', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 3,
            fragments: [],
            margins: { top: 72, right: 72, bottom: 72, left: 72 },
            footnoteReserved: 24,
            numberText: 'iii',
            vAlign: 'bottom',
            baseMargins: { top: 96, bottom: 96 },
            sectionIndex: 1,
            sectionRefs: {
              headerRefs: { default: 'h1' },
              footerRefs: { default: 'f1', even: 'f-even' },
            },
            orientation: 'portrait',
          },
        ],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      const page = result.pages[0];
      expect(page.margins).toEqual({ top: 72, right: 72, bottom: 72, left: 72 });
      expect(page.footnoteReserved).toBe(24);
      expect(page.numberText).toBe('iii');
      expect(page.vAlign).toBe('bottom');
      expect(page.baseMargins).toEqual({ top: 96, bottom: 96 });
      expect(page.sectionIndex).toBe(1);
      expect(page.sectionRefs).toEqual({
        headerRefs: { default: 'h1' },
        footerRefs: { default: 'f1', even: 'f-even' },
      });
      expect(page.orientation).toBe('portrait');
    });
  });

  describe('layoutEpoch', () => {
    it('carries layoutEpoch from source layout to resolved layout', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [],
        layoutEpoch: 42,
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.layoutEpoch).toBe(42);
    });

    it('defaults layoutEpoch to undefined when not set', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [],
      };
      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      expect(result.layoutEpoch).toBeUndefined();
    });
  });
  describe('sdtContainerKey resolution', () => {
    it('sets sdtContainerKey for a paragraph with block structuredContent sdt', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [],
          attrs: { sdt: { type: 'structuredContent', scope: 'block', id: 'sdt-1' } },
        },
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 0 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.sdtContainerKey).toBe('structuredContent:sdt-1');
    });

    it('sets sdtContainerKey for a paragraph with documentSection sdt', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [],
          attrs: { sdt: { type: 'documentSection', id: 'sec-1' } },
        },
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 0 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.sdtContainerKey).toBe('documentSection:sec-1');
    });

    it('uses sdBlockId for documentSection when id is absent', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [],
          attrs: { sdt: { type: 'documentSection', sdBlockId: 'blk-99' } },
        },
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 0 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.sdtContainerKey).toBe('documentSection:blk-99');
    });

    it('falls back to containerSdt when primary sdt has no container config', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [],
          attrs: {
            sdt: { type: 'structuredContent', scope: 'inline', id: 'inline-1' },
            containerSdt: { type: 'documentSection', id: 'sec-2' },
          },
        },
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 0 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.sdtContainerKey).toBe('documentSection:sec-2');
    });

    it('returns null (omits sdtContainerKey) for inline structuredContent scope', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [],
          attrs: { sdt: { type: 'structuredContent', scope: 'inline', id: 'inline-1' } },
        },
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 0 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.sdtContainerKey).toBeUndefined();
    });

    it('omits sdtContainerKey when paragraph has no sdt', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [{ kind: 'paragraph', id: 'p1', runs: [] }];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 0 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.sdtContainerKey).toBeUndefined();
    });

    it('sets sdtContainerKey for a list-item fragment from its item paragraph sdt', () => {
      const listItemFragment: ListItemFragment = {
        kind: 'list-item',
        blockId: 'list1',
        itemId: 'item-a',
        fromLine: 0,
        toLine: 1,
        x: 108,
        y: 200,
        width: 432,
        markerWidth: 36,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [listItemFragment] }],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'list',
          id: 'list1',
          listType: 'bullet',
          items: [
            {
              id: 'item-a',
              marker: { text: '•', style: {} },
              paragraph: {
                kind: 'paragraph',
                id: 'item-a-p',
                runs: [],
                attrs: { sdt: { type: 'structuredContent', scope: 'block', id: 'list-sdt-1' } },
              },
            },
          ],
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'list',
          items: [
            {
              itemId: 'item-a',
              markerWidth: 36,
              markerTextWidth: 10,
              indentLeft: 36,
              paragraph: {
                kind: 'paragraph',
                lines: [
                  { fromRun: 0, fromChar: 0, toRun: 0, toChar: 10, width: 400, ascent: 12, descent: 4, lineHeight: 24 },
                ],
                totalHeight: 24,
              },
            },
          ],
          totalHeight: 24,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.sdtContainerKey).toBe('structuredContent:list-sdt-1');
    });

    it('sets sdtContainerKey for a table fragment with sdt', () => {
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'tbl1',
        fromRow: 0,
        toRow: 1,
        x: 72,
        y: 100,
        width: 468,
        height: 30,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };
      const tableBlock = {
        kind: 'table' as const,
        id: 'tbl1',
        rows: [],
        attrs: { sdt: { type: 'documentSection' as const, id: 'tbl-sec-1' } },
      };
      const tableMeasure = {
        kind: 'table' as const,
        rows: [],
        columnWidths: [],
        totalWidth: 0,
        totalHeight: 0,
      };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [tableBlock as any],
        measures: [tableMeasure as any],
      });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedTableItem;
      expect(item.sdtContainerKey).toBe('documentSection:tbl-sec-1');
    });

    it('omits sdtContainerKey for image and drawing fragments', () => {
      const imageFragment: ImageFragment = {
        kind: 'image',
        blockId: 'img1',
        x: 100,
        y: 200,
        width: 300,
        height: 250,
      };
      const drawingFragment: DrawingFragment = {
        kind: 'drawing',
        drawingKind: 'vectorShape',
        blockId: 'dr1',
        x: 50,
        y: 60,
        width: 200,
        height: 150,
        geometry: { width: 200, height: 150 },
        scale: 1,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [imageFragment, drawingFragment] }],
      };
      const imageBlock = { kind: 'image' as const, id: 'img1', src: 'test.png', width: 300, height: 250 };
      const drawingBlock = {
        kind: 'drawing' as const,
        id: 'dr1',
        drawingKind: 'vectorShape' as const,
        geometry: { width: 200, height: 150 },
      };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [imageBlock, drawingBlock as any],
        measures: [
          { kind: 'image', width: 300, height: 250 },
          { kind: 'drawing', width: 200, height: 150 },
        ],
      });
      const imgItem = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedImageItem;
      const drItem = result.pages[0].items[1] as import('@superdoc/contracts').ResolvedDrawingItem;
      expect(imgItem.sdtContainerKey).toBeUndefined();
      expect(drItem.sdtContainerKey).toBeUndefined();
    });

    it('sets sdtContainerKey for image and drawing fragments inside a block SDT (SD-3303)', () => {
      const imageFragment: ImageFragment = {
        kind: 'image',
        blockId: 'img1',
        x: 100,
        y: 200,
        width: 300,
        height: 250,
      };
      const drawingFragment: DrawingFragment = {
        kind: 'drawing',
        drawingKind: 'vectorShape',
        blockId: 'dr1',
        x: 50,
        y: 60,
        width: 200,
        height: 150,
        geometry: { width: 200, height: 150 },
        scale: 1,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [imageFragment, drawingFragment] }],
      };
      const sdt = { type: 'structuredContent' as const, scope: 'block' as const, id: 'block-sdt-1' };
      const imageBlock = {
        kind: 'image' as const,
        id: 'img1',
        src: 'test.png',
        width: 300,
        height: 250,
        attrs: { sdt },
      };
      const drawingBlock = {
        kind: 'drawing' as const,
        id: 'dr1',
        drawingKind: 'vectorShape' as const,
        geometry: { width: 200, height: 150 },
        attrs: { sdt },
      };

      const result = resolveLayout({
        layout,
        flowMode: 'paginated',
        blocks: [imageBlock, drawingBlock as any],
        measures: [
          { kind: 'image', width: 300, height: 250 },
          { kind: 'drawing', width: 200, height: 150 },
        ],
      });
      const imgItem = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedImageItem;
      const drItem = result.pages[0].items[1] as import('@superdoc/contracts').ResolvedDrawingItem;
      expect(imgItem.sdtContainerKey).toBe('structuredContent:block-sdt-1');
      expect(drItem.sdtContainerKey).toBe('structuredContent:block-sdt-1');
    });

    it('sets an object-stable key for structuredContent block scope with no id', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [],
          attrs: { sdt: { type: 'structuredContent', scope: 'block' } },
        },
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 0 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.sdtContainerKey).toMatch(/^idlessSdt:/);
    });

    it('sets an object-stable key for documentSection with no id or sdBlockId', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [],
          attrs: { sdt: { type: 'documentSection' } },
        },
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 0 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.sdtContainerKey).toMatch(/^idlessSdt:/);
    });
  });

  describe('paragraphBorders pre-computation', () => {
    it('populates paragraphBorders and paragraphBorderHash for a paragraph with borders', () => {
      const borders = {
        top: { style: 'solid' as const, width: 4, color: '#000000' },
        bottom: { style: 'solid' as const, width: 4, color: '#000000' },
        left: { style: 'solid' as const, width: 4, color: '#000000' },
        right: { style: 'solid' as const, width: 4, color: '#000000' },
        between: { style: 'solid' as const, width: 4, color: '#000000' },
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [{ kind: 'paragraph', id: 'p1', runs: [], attrs: { borders } }];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 5, width: 200, ascent: 12, descent: 4, lineHeight: 20 }],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.paragraphBorders).toEqual(borders);
      expect(item.paragraphBorderHash).toBeDefined();
      expect(typeof item.paragraphBorderHash).toBe('string');
      expect(item.paragraphBorderHash!.length).toBeGreaterThan(0);
    });

    it('omits paragraphBorders and paragraphBorderHash when paragraph has no borders', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [{ kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 }],
          },
        ],
      };
      const blocks: FlowBlock[] = [{ kind: 'paragraph', id: 'p1', runs: [] }];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [], totalHeight: 0 }];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.paragraphBorders).toBeUndefined();
      expect(item.paragraphBorderHash).toBeUndefined();
    });

    it('produces matching hashes for identical border definitions', () => {
      const borders = {
        top: { style: 'solid' as const, width: 4, color: '#000000' },
        bottom: { style: 'solid' as const, width: 4, color: '#000000' },
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              { kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 },
              { kind: 'para', blockId: 'p2', fromLine: 0, toLine: 1, x: 72, y: 130, width: 468 },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        { kind: 'paragraph', id: 'p1', runs: [], attrs: { borders } },
        { kind: 'paragraph', id: 'p2', runs: [], attrs: { borders: { ...borders } } },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 5, width: 200, ascent: 12, descent: 4, lineHeight: 20 }],
          totalHeight: 20,
        },
        {
          kind: 'paragraph',
          lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 5, width: 200, ascent: 12, descent: 4, lineHeight: 20 }],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item0 = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      const item1 = result.pages[0].items[1] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item0.paragraphBorderHash).toBe(item1.paragraphBorderHash);
    });

    it('produces different hashes for different border definitions', () => {
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              { kind: 'para', blockId: 'p1', fromLine: 0, toLine: 1, x: 72, y: 100, width: 468 },
              { kind: 'para', blockId: 'p2', fromLine: 0, toLine: 1, x: 72, y: 130, width: 468 },
            ],
          },
        ],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [],
          attrs: { borders: { top: { style: 'solid' as const, width: 4, color: '#000000' } } },
        },
        {
          kind: 'paragraph',
          id: 'p2',
          runs: [],
          attrs: { borders: { top: { style: 'dashed' as const, width: 2, color: '#FF0000' } } },
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'paragraph',
          lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 5, width: 200, ascent: 12, descent: 4, lineHeight: 20 }],
          totalHeight: 20,
        },
        {
          kind: 'paragraph',
          lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 5, width: 200, ascent: 12, descent: 4, lineHeight: 20 }],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item0 = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      const item1 = result.pages[0].items[1] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item0.paragraphBorderHash).not.toBe(item1.paragraphBorderHash);
    });

    it('populates paragraphBorders for list-item fragments', () => {
      const borders = {
        top: { style: 'solid' as const, width: 2, color: '#0000FF' },
        between: { style: 'solid' as const, width: 1, color: '#0000FF' },
      };
      const listItemFragment: ListItemFragment = {
        kind: 'list-item',
        blockId: 'list1',
        itemId: 'item-a',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 100,
        width: 468,
        markerWidth: 36,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [listItemFragment] }],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'list',
          id: 'list1',
          listType: 'bullet',
          items: [
            {
              id: 'item-a',
              marker: { text: '•', style: {} },
              paragraph: { kind: 'paragraph', id: 'item-a-p', runs: [], attrs: { borders } },
            },
          ],
        },
      ];
      const measures: Measure[] = [
        {
          kind: 'list',
          items: [
            {
              itemId: 'item-a',
              markerWidth: 36,
              markerTextWidth: 10,
              indentLeft: 36,
              paragraph: {
                kind: 'paragraph',
                lines: [
                  { fromRun: 0, fromChar: 0, toRun: 0, toChar: 5, width: 200, ascent: 12, descent: 4, lineHeight: 20 },
                ],
                totalHeight: 20,
              },
            },
          ],
          totalHeight: 20,
        },
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as import('@superdoc/contracts').ResolvedFragmentItem;
      expect(item.paragraphBorders).toEqual(borders);
      expect(item.paragraphBorderHash).toBeDefined();
    });

    it('does not add paragraphBorders to table items', () => {
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'tbl1',
        fromRow: 0,
        toRow: 1,
        x: 72,
        y: 100,
        width: 468,
        height: 100,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };
      const blocks: FlowBlock[] = [{ kind: 'table', id: 'tbl1', rows: [{ cells: [] }] } as any];
      const measures: Measure[] = [
        {
          kind: 'table',
          columnWidths: [468],
          rows: [{ cells: [{ width: 468, height: 100 }] }],
        } as any,
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as any;
      expect(item.paragraphBorders).toBeUndefined();
      expect(item.paragraphBorderHash).toBeUndefined();
    });
  });

  describe('version signature', () => {
    it('sets version on paragraph fragment items', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const blocks: FlowBlock[] = [
        { kind: 'paragraph', id: 'p1', runs: [{ text: 'hello', fontFamily: 'Arial', fontSize: 12 }] } as any,
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [{ lineHeight: 20 }] } as any];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as any;
      expect(item.version).toBeDefined();
      expect(typeof item.version).toBe('string');
      expect(item.version.length).toBeGreaterThan(0);
    });

    it('sets version on table fragment items', () => {
      const tableFragment: TableFragment = {
        kind: 'table',
        blockId: 'tbl1',
        fromRow: 0,
        toRow: 1,
        x: 72,
        y: 0,
        width: 468,
        height: 100,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [tableFragment] }],
      };
      const blocks: FlowBlock[] = [{ kind: 'table', id: 'tbl1', rows: [{ cells: [] }] } as any];
      const measures: Measure[] = [
        {
          kind: 'table',
          columnWidths: [468],
          rows: [{ cells: [{ width: 468, height: 100 }] }],
        } as any,
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as any;
      expect(item.version).toBeDefined();
      expect(typeof item.version).toBe('string');
    });

    it('keeps table paint reuse and pm remapping local to the rendered rows', () => {
      const makeRow = (rowIndex: number, text: string, pmStart: number): TableBlock['rows'][number] => ({
        id: `row-${rowIndex}`,
        cells: [
          {
            id: `cell-${rowIndex}`,
            blocks: [
              {
                kind: 'paragraph',
                id: `paragraph-${rowIndex}`,
                runs: [
                  {
                    kind: 'text',
                    text,
                    fontFamily: 'Arial',
                    fontSize: 12,
                    pmStart,
                    pmEnd: pmStart + text.length,
                  },
                ],
              },
            ],
          },
        ],
      });
      const makeMeasure = (): TableMeasure => ({
        kind: 'table',
        columnWidths: [468],
        totalWidth: 468,
        totalHeight: 80,
        rows: Array.from({ length: 4 }, () => ({
          height: 20,
          cells: [{ width: 468, height: 20, gridColumnStart: 0 }],
        })),
      });
      const makeLayout = (secondPageStart: number, secondPageEnd: number): Layout => ({
        pageSize: { w: 612, h: 792 },
        pages: [
          {
            number: 1,
            fragments: [
              {
                kind: 'table',
                blockId: 'local-table',
                fromRow: 0,
                toRow: 2,
                x: 72,
                y: 0,
                width: 468,
                height: 40,
                pmStart: 10,
                pmEnd: secondPageStart - 1,
              },
            ],
          },
          {
            number: 2,
            fragments: [
              {
                kind: 'table',
                blockId: 'local-table',
                fromRow: 2,
                toRow: 4,
                x: 72,
                y: 0,
                width: 468,
                height: 40,
                pmStart: secondPageStart,
                pmEnd: secondPageEnd,
              },
            ],
          },
        ],
      });
      const resolve = (block: TableBlock, layout: Layout): ResolvedTableItem[] =>
        resolveLayout({ layout, flowMode: 'paginated', blocks: [block], measures: [makeMeasure()] }).pages.map(
          (page) => page.items[0] as ResolvedTableItem,
        );

      const before = resolve(
        {
          kind: 'table',
          id: 'local-table',
          rows: [makeRow(0, 'aaaa', 10), makeRow(1, 'bbbb', 15), makeRow(2, 'cccc', 20), makeRow(3, 'dddd', 25)],
        },
        makeLayout(20, 29),
      );
      const after = resolve(
        {
          kind: 'table',
          id: 'local-table',
          rows: [makeRow(0, 'aaaaa', 10), makeRow(1, 'bbbb', 16), makeRow(2, 'cccc', 21), makeRow(3, 'dddd', 26)],
        },
        makeLayout(21, 30),
      );

      expect(after[0].paintCacheVersion).not.toBe(before[0].paintCacheVersion);
      expect(after[1].paintCacheVersion).toBe(before[1].paintCacheVersion);
      expect(after[1].version).not.toBe(before[1].version);
      expect(after[1].pmInteriorVersion?.split('@')[0]).toBe(before[1].pmInteriorVersion?.split('@')[0]);
      expect(
        Number(after[1].pmInteriorVersion?.split('@')[1]) - Number(before[1].pmInteriorVersion?.split('@')[1]),
      ).toBe(1);
    });

    it('invalidates continuation fragments for repeated-header and table-structure changes', () => {
      const paragraph = (id: string, text: string) => ({
        kind: 'paragraph' as const,
        id,
        runs: [{ kind: 'text' as const, text, fontFamily: 'Arial', fontSize: 12 }],
      });
      const makeBlock = (headerText: string): TableBlock => ({
        kind: 'table',
        id: 'header-table',
        rows: Array.from({ length: 4 }, (_, rowIndex) => ({
          id: `row-${rowIndex}`,
          cells: [
            {
              id: `cell-${rowIndex}`,
              blocks: [paragraph(`paragraph-${rowIndex}`, rowIndex === 0 ? headerText : `row ${rowIndex}`)],
            },
          ],
        })),
      });
      const makeMeasure = (firstRowHeight = 20): TableMeasure => ({
        kind: 'table',
        columnWidths: [468],
        totalWidth: 468,
        totalHeight: firstRowHeight + 60,
        rows: Array.from({ length: 4 }, (_, rowIndex) => ({
          height: rowIndex === 0 ? firstRowHeight : 20,
          cells: [{ width: 468, height: rowIndex === 0 ? firstRowHeight : 20, gridColumnStart: 0 }],
        })),
      });
      const fragment: TableFragment = {
        kind: 'table',
        blockId: 'header-table',
        fromRow: 2,
        toRow: 4,
        repeatHeaderCount: 1,
        x: 72,
        y: 0,
        width: 468,
        height: 60,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [fragment] }],
      };
      const resolve = (block: TableBlock, measure: TableMeasure): ResolvedTableItem =>
        resolveLayout({ layout, flowMode: 'paginated', blocks: [block], measures: [measure] }).pages[0]
          .items[0] as ResolvedTableItem;

      const baseline = resolve(makeBlock('header'), makeMeasure());
      expect(resolve(makeBlock('changed header'), makeMeasure()).paintCacheVersion).not.toBe(
        baseline.paintCacheVersion,
      );
      expect(resolve(makeBlock('header'), makeMeasure(20.5)).paintCacheVersion).not.toBe(baseline.paintCacheVersion);
    });

    it('sets version on image fragment items', () => {
      const imageFragment: ImageFragment = {
        kind: 'image',
        blockId: 'img1',
        x: 72,
        y: 0,
        width: 200,
        height: 150,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [imageFragment] }],
      };
      const blocks: FlowBlock[] = [{ kind: 'image', id: 'img1', src: 'test.png', width: 200, height: 150 } as any];
      const measures: Measure[] = [{ kind: 'image' } as any];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as any;
      expect(item.version).toBeDefined();
      expect(typeof item.version).toBe('string');
    });

    it('sets version on drawing fragment items', () => {
      const drawingFragment: DrawingFragment = {
        kind: 'drawing',
        blockId: 'dr1',
        drawingKind: 'image',
        x: 72,
        y: 0,
        width: 200,
        height: 150,
        geometry: { width: 200, height: 150 },
        scale: 1,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [drawingFragment] }],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'drawing',
          drawingKind: 'image',
          id: 'dr1',
          src: 'test.png',
          width: 200,
          height: 150,
          geometry: { width: 200, height: 150 },
        } as any,
      ];
      const measures: Measure[] = [{ kind: 'drawing' } as any];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as any;
      expect(item.version).toBeDefined();
      expect(typeof item.version).toBe('string');
    });

    it('sets version on list-item fragment items', () => {
      const listFragment: ListItemFragment = {
        kind: 'list-item',
        blockId: 'list1',
        itemId: 'item1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [listFragment] }],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'list',
          id: 'list1',
          items: [
            {
              id: 'item1',
              marker: { text: '1.' },
              paragraph: {
                kind: 'paragraph',
                id: 'p-item1',
                runs: [{ text: 'item', fontFamily: 'Arial', fontSize: 12 }],
              },
            },
          ],
        } as any,
      ];
      const measures: Measure[] = [
        {
          kind: 'list',
          items: [{ itemId: 'item1', paragraph: { kind: 'paragraph', lines: [{ lineHeight: 20 }] } }],
        } as any,
      ];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const item = result.pages[0].items[0] as any;
      expect(item.version).toBeDefined();
      expect(typeof item.version).toBe('string');
    });

    it('produces different versions when block content changes', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const measures: Measure[] = [{ kind: 'paragraph', lines: [{ lineHeight: 20 }] } as any];

      const blocks1: FlowBlock[] = [
        { kind: 'paragraph', id: 'p1', runs: [{ text: 'hello', fontFamily: 'Arial', fontSize: 12 }] } as any,
      ];
      const blocks2: FlowBlock[] = [
        { kind: 'paragraph', id: 'p1', runs: [{ text: 'world', fontFamily: 'Arial', fontSize: 12 }] } as any,
      ];

      const result1 = resolveLayout({ layout, flowMode: 'paginated', blocks: blocks1, measures });
      const result2 = resolveLayout({ layout, flowMode: 'paginated', blocks: blocks2, measures });
      const ver1 = (result1.pages[0].items[0] as any).version;
      const ver2 = (result2.pages[0].items[0] as any).version;
      expect(ver1).not.toBe(ver2);
    });

    it('produces same version for identical inputs', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const blocks: FlowBlock[] = [
        { kind: 'paragraph', id: 'p1', runs: [{ text: 'hello', fontFamily: 'Arial', fontSize: 12 }] } as any,
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [{ lineHeight: 20 }] } as any];

      const result1 = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const result2 = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const ver1 = (result1.pages[0].items[0] as any).version;
      const ver2 = (result2.pages[0].items[0] as any).version;
      expect(ver1).toBe(ver2);
    });

    it('keeps visual version stable but changes paint cache version when source evidence changes', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };
      const measures: Measure[] = [{ kind: 'paragraph', lines: [{ lineHeight: 20 }] } as any];
      const anchorA: SourceAnchor = {
        sourceNodeId: 'srcnode_a',
        occurrenceId: 'occ_a',
        sourceRef: { partUri: 'word/document.xml', xpathLikePath: '/w:document[1]/w:body[1]/w:p[1]' },
      };
      const anchorB: SourceAnchor = {
        sourceNodeId: 'srcnode_b',
        occurrenceId: 'occ_b',
        sourceRef: { partUri: 'word/document.xml', xpathLikePath: '/w:document[1]/w:body[1]/w:p[1]' },
      };
      const blocks1: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          sourceAnchor: anchorA,
          runs: [{ text: 'hello', fontFamily: 'Arial', fontSize: 12 }],
        } as any,
      ];
      const blocks2: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          sourceAnchor: anchorB,
          runs: [{ text: 'hello', fontFamily: 'Arial', fontSize: 12 }],
        } as any,
      ];

      const result1 = resolveLayout({ layout, flowMode: 'paginated', blocks: blocks1, measures });
      const result2 = resolveLayout({ layout, flowMode: 'paginated', blocks: blocks2, measures });
      const item1 = result1.pages[0].items[0] as any;
      const item2 = result2.pages[0].items[0] as any;

      expect(item1.version).toBe(item2.version);
      expect(item1.evidenceVersion).not.toBe(item2.evidenceVersion);
      expect(item1.paintCacheVersion).not.toBe(item2.paintCacheVersion);
    });

    it('produces different versions when fragment line range changes', () => {
      const fragment1: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const fragment2: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 2,
        x: 72,
        y: 0,
        width: 468,
      };
      const blocks: FlowBlock[] = [
        { kind: 'paragraph', id: 'p1', runs: [{ text: 'hello', fontFamily: 'Arial', fontSize: 12 }] } as any,
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [{ lineHeight: 20 }, { lineHeight: 20 }] } as any];

      const layout1: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [fragment1] }],
      };
      const layout2: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [fragment2] }],
      };

      const result1 = resolveLayout({ layout: layout1, flowMode: 'paginated', blocks, measures });
      const result2 = resolveLayout({ layout: layout2, flowMode: 'paginated', blocks, measures });
      const ver1 = (result1.pages[0].items[0] as any).version;
      const ver2 = (result2.pages[0].items[0] as any).version;
      expect(ver1).not.toBe(ver2);
    });

    it('changes the paint cache version when only measured inline image alignment changes', () => {
      const fragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [fragment] }],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'p1',
          runs: [
            { kind: 'image', src: 'data:image/png;base64,AAA', width: 11, height: 10 },
            { text: ' Title', fontFamily: 'Arial', fontSize: 16 },
          ],
        } as any,
      ];
      const baseLine = {
        fromRun: 0,
        fromChar: 0,
        toRun: 1,
        toChar: 6,
        width: 60,
        ascent: 12,
        descent: 4,
        lineHeight: 18,
      };
      const topMeasure: Measure[] = [{ kind: 'paragraph', lines: [baseLine], totalHeight: 18 } as any];
      const baselineMeasure: Measure[] = [
        {
          kind: 'paragraph',
          lines: [{ ...baseLine, inlineImageAlignments: [{ runIndex: 0, verticalAlign: 'baseline' }] }],
          totalHeight: 18,
        } as any,
      ];

      const topResult = resolveLayout({ layout, flowMode: 'paginated', blocks, measures: topMeasure });
      const baselineResult = resolveLayout({ layout, flowMode: 'paginated', blocks, measures: baselineMeasure });
      const topItem = topResult.pages[0].items[0] as any;
      const baselineItem = baselineResult.pages[0].items[0] as any;

      expect(topItem.version).toBe(baselineItem.version);
      expect(topItem.paintCacheVersion).not.toBe(baselineItem.paintCacheVersion);
      expect(baselineItem.paintCacheVersion).toContain('inlineImageAlignments:0:0:baseline');
    });

    it('changes the paint cache version when only measured inline-box geometry or style changes', () => {
      const fragment: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [fragment] }],
      };
      const blocks: FlowBlock[] = [
        { kind: 'paragraph', id: 'p1', runs: [{ text: 'Citation', fontFamily: 'Arial', fontSize: 16 }] },
      ];
      const baseLine = {
        fromRun: 0,
        fromChar: 0,
        toRun: 0,
        toChar: 8,
        width: 60,
        ascent: 12,
        descent: 4,
        lineHeight: 18,
      };
      const style = {
        paddingInlineStart: 4,
        paddingInlineEnd: 4,
        paddingBlockStart: 1,
        paddingBlockEnd: 1,
        gapBefore: 1,
        gapAfter: 1,
        borderWidth: 1,
        backgroundColor: '#eef2ff',
      };
      const measureFor = (width: number, backgroundColor: string): Measure[] => [
        {
          kind: 'paragraph',
          lines: [
            {
              ...baseLine,
              inlineBoxes: [
                {
                  id: 'citation',
                  from: 0,
                  to: 8,
                  x: 0,
                  width,
                  top: 0,
                  height: 18,
                  startsRange: true,
                  endsRange: true,
                  style: { ...style, backgroundColor },
                },
              ],
            },
          ],
          totalHeight: 18,
        } as any,
      ];

      const base = resolveLayout({ layout, flowMode: 'paginated', blocks, measures: measureFor(68, '#eef2ff') });
      const metric = resolveLayout({ layout, flowMode: 'paginated', blocks, measures: measureFor(72, '#eef2ff') });
      const appearance = resolveLayout({ layout, flowMode: 'paginated', blocks, measures: measureFor(68, '#ffffff') });
      const baseVersion = (base.pages[0].items[0] as any).paintCacheVersion;

      expect((metric.pages[0].items[0] as any).paintCacheVersion).not.toBe(baseVersion);
      expect((appearance.pages[0].items[0] as any).paintCacheVersion).not.toBe(baseVersion);
      expect(baseVersion).toContain('inlineBoxes:0:[["citation"');
    });

    it('changes list-item paint cache version when measured inline image alignment changes', () => {
      const fragment: ListItemFragment = {
        kind: 'list-item',
        blockId: 'list1',
        itemId: 'li1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
        markerWidth: 24,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [fragment] }],
      };
      const blocks: FlowBlock[] = [
        {
          kind: 'list',
          id: 'list1',
          items: [
            {
              id: 'li1',
              marker: { text: '1.', level: 0 },
              paragraph: {
                kind: 'paragraph',
                id: 'li1-p',
                runs: [
                  { kind: 'image', src: 'data:image/png;base64,AAA', width: 11, height: 10 },
                  { text: ' Item', fontFamily: 'Arial', fontSize: 16 },
                ],
              },
            },
          ],
        } as any,
      ];
      const baseLine = {
        fromRun: 0,
        fromChar: 0,
        toRun: 1,
        toChar: 5,
        width: 56,
        ascent: 12,
        descent: 4,
        lineHeight: 18,
      };
      const topMeasure: Measure[] = [
        {
          kind: 'list',
          items: [
            {
              itemId: 'li1',
              markerWidth: 24,
              markerTextWidth: 12,
              indentLeft: 24,
              paragraph: { kind: 'paragraph', lines: [baseLine], totalHeight: 18 },
            },
          ],
          totalHeight: 18,
        } as any,
      ];
      const baselineMeasure: Measure[] = [
        {
          kind: 'list',
          items: [
            {
              itemId: 'li1',
              markerWidth: 24,
              markerTextWidth: 12,
              indentLeft: 24,
              paragraph: {
                kind: 'paragraph',
                lines: [{ ...baseLine, inlineImageAlignments: [{ runIndex: 0, verticalAlign: 'baseline' }] }],
                totalHeight: 18,
              },
            },
          ],
          totalHeight: 18,
        } as any,
      ];

      const topResult = resolveLayout({ layout, flowMode: 'paginated', blocks, measures: topMeasure });
      const baselineResult = resolveLayout({ layout, flowMode: 'paginated', blocks, measures: baselineMeasure });
      const topItem = topResult.pages[0].items[0] as any;
      const baselineItem = baselineResult.pages[0].items[0] as any;

      expect(topItem.version).toBe(baselineItem.version);
      expect(topItem.paintCacheVersion).not.toBe(baselineItem.paintCacheVersion);
      expect(baselineItem.paintCacheVersion).toContain('inlineImageAlignments:0:0:baseline');
    });

    it('caches block version across fragments sharing the same block', () => {
      const frag1: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const frag2: ParaFragment = {
        kind: 'para',
        blockId: 'p1',
        fromLine: 1,
        toLine: 2,
        x: 72,
        y: 20,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [frag1, frag2] }],
      };
      const blocks: FlowBlock[] = [
        { kind: 'paragraph', id: 'p1', runs: [{ text: 'hello world', fontFamily: 'Arial', fontSize: 12 }] } as any,
      ];
      const measures: Measure[] = [{ kind: 'paragraph', lines: [{ lineHeight: 20 }, { lineHeight: 20 }] } as any];

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks, measures });
      const ver1 = (result.pages[0].items[0] as any).version;
      const ver2 = (result.pages[0].items[1] as any).version;

      expect(ver1).toBeDefined();
      expect(ver2).toBeDefined();
      expect(ver1).not.toBe(ver2);
      const prefix1 = ver1.split('|')[0];
      const prefix2 = ver2.split('|')[0];
      expect(prefix1).toBe(prefix2);
    });

    it('uses "missing" for fragments with no matching block', () => {
      const paraFragment: ParaFragment = {
        kind: 'para',
        blockId: 'nonexistent',
        fromLine: 0,
        toLine: 1,
        x: 72,
        y: 0,
        width: 468,
      };
      const layout: Layout = {
        pageSize: { w: 612, h: 792 },
        pages: [{ number: 1, fragments: [paraFragment] }],
      };

      const result = resolveLayout({ layout, flowMode: 'paginated', blocks: [], measures: [] });
      const item = result.pages[0].items[0] as any;
      expect(item.version).toBeDefined();
      expect(item.version).toContain('missing');
    });
  });
});
