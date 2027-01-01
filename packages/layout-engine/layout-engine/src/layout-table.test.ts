import type { BlockId, TableAttrs, TableBlock, TableFragment, TableMeasure } from '@superdoc/contracts';
import { describe, expect, it } from 'bun:test';
import { layoutTableBlock } from './layout-table.js';
import { createPaginator } from './paginator.js';

const createDummyFragment = (): TableFragment => ({
  kind: 'table',
  blockId: 'dummy' as BlockId,
  fromRow: 0,
  toRow: 0,
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  metadata: { columnBoundaries: [], coordinateSystem: 'fragment' },
});

function createMockTableBlock(
  rowCount: number,
  rowAttrs?: Array<{ repeatHeader?: boolean; cantSplit?: boolean }>,
  tableAttrs?: TableAttrs,
): TableBlock {
  const rows = Array.from({ length: rowCount }, (_, i) => ({
    id: `row-${i}` as BlockId,
    cells: [
      {
        id: `cell-${i}-0` as BlockId,
        paragraph: {
          kind: 'paragraph' as const,
          id: `para-${i}-0` as BlockId,
          runs: [],
        },
      },
      {
        id: `cell-${i}-1` as BlockId,
        paragraph: {
          kind: 'paragraph' as const,
          id: `para-${i}-1` as BlockId,
          runs: [],
        },
      },
    ],
    attrs: rowAttrs?.[i]
      ? {
          tableRowProperties: {
            repeatHeader: rowAttrs[i].repeatHeader,
            cantSplit: rowAttrs[i].cantSplit,
          },
        }
      : undefined,
  }));

  return {
    kind: 'table',
    id: 'test-table' as BlockId,
    rows,
    attrs: tableAttrs,
  };
}

function createMockTableMeasure(
  columnWidths: number[],
  rowHeights: number[],
  lineHeightsPerRow?: number[][],
  cellSpacingPx?: number,
): TableMeasure {
  const base = {
    kind: 'table',
    rows: rowHeights.map((height, rowIdx) => ({
      cells: columnWidths.map((width) => ({
        paragraph: {
          kind: 'paragraph',
          lines: (lineHeightsPerRow?.[rowIdx] ?? []).map((lineHeight) => ({
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 1,
            width,
            ascent: lineHeight * 0.75,
            descent: lineHeight * 0.25,
            lineHeight,
          })),
          totalHeight: height,
        },
        width,
        height,
      })),
      height,
    })),
    columnWidths,
    totalWidth: columnWidths.reduce((sum, w) => sum + w, 0),
    totalHeight: rowHeights.reduce((sum, h) => sum + h, 0),
  };
  if (cellSpacingPx !== undefined) {
    return { ...base, cellSpacingPx };
  }
  return base;
}

describe('layoutTableBlock', () => {
  it('keeps partial-row continuations above the footnote bottom', () => {
    const block = createMockTableBlock(1);
    const measure = createMockTableMeasure([100], [300], [Array(10).fill(30)]);
    const pages: Array<{ fragments: TableFragment[] }> = [{ fragments: [] }];
    let pageIndex = 0;
    let state = {
      page: pages[0],
      columnIndex: 0,
      cursorY: 0,
      contentBottom: 150,
      pageFootnoteReserve: 50,
      topMargin: 0,
    };

    layoutTableBlock({
      block,
      measure,
      columnWidth: 100,
      ensurePage: () => state,
      advanceColumn: () => {
        pageIndex += 1;
        pages.push({ fragments: [] });
        state = { ...state, page: pages[pageIndex], cursorY: 0, contentBottom: 200, pageFootnoteReserve: 0 };
        return state;
      },
      columnX: () => 0,
      footnoteRowBottom: () => (pageIndex === 0 ? 150 : 200),
    });

    expect(pages[0].fragments.length).toBeGreaterThan(0);
    expect(Math.max(...pages[0].fragments.map((fragment) => fragment.y + fragment.height))).toBeLessThanOrEqual(150);
    expect(pages[1]?.fragments.length).toBeGreaterThan(0);
  });

  describe('metadata generation', () => {
    it('keeps row-span inspection proportional to the table across many page fragments', () => {
      const rowCount = 200;
      const block = createMockTableBlock(rowCount);
      const measure = createMockTableMeasure([100, 100], Array(rowCount).fill(20));
      let spanReads = 0;
      measure.rows.forEach((row) => {
        row.cells.forEach((cell) => {
          Object.defineProperty(cell, 'rowSpan', {
            get: () => {
              spanReads += 1;
              return 1;
            },
          });
        });
      });
      const fragments: TableFragment[] = [];
      const createPage = () => ({ page: { fragments }, columnIndex: 0, cursorY: 0, contentBottom: 100 });

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: createPage,
        advanceColumn: createPage,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(40);
      const boundaries = fragments.flatMap((fragment) => fragment.metadata?.rowBoundaries ?? []);
      expect(boundaries.map((boundary) => boundary.index)).toEqual(Array.from({ length: rowCount }, (_, row) => row));
      expect(boundaries.every((boundary) => boundary.resizable)).toBe(true);
      expect(spanReads).toBeLessThanOrEqual(rowCount * 2 * 2);
    });

    it('refreshes crossing merge boundaries when the same measured table is laid out again', () => {
      const block = createMockTableBlock(15);
      const measure = createMockTableMeasure([100, 100], Array(15).fill(20));
      measure.rows[0].cells[0].rowSpan = 8;
      measure.rows[3].cells[1].rowSpan = 10;
      const paginate = () => {
        const fragments: TableFragment[] = [];
        const createPage = () => ({ page: { fragments }, columnIndex: 0, cursorY: 0, contentBottom: 100 });
        layoutTableBlock({
          block,
          measure,
          columnWidth: 200,
          ensurePage: createPage,
          advanceColumn: createPage,
          columnX: () => 0,
        });
        return fragments.flatMap((fragment) => fragment.metadata?.rowBoundaries ?? []);
      };

      const merged = paginate();
      measure.rows[0].cells[0].rowSpan = 1;
      measure.rows[3].cells[1].rowSpan = 1;
      const unmerged = paginate();

      expect(merged.filter((boundary) => !boundary.resizable).map((boundary) => boundary.index)).toEqual(
        Array.from({ length: 12 }, (_, row) => row),
      );
      expect(merged.filter((boundary) => boundary.resizable).map((boundary) => boundary.index)).toEqual([12, 13, 14]);
      expect(unmerged.every((boundary) => boundary.resizable)).toBe(true);
    });

    it('should generate column boundary metadata for tables', () => {
      const block = createMockTableBlock(2);
      const measure = createMockTableMeasure([100, 150, 200], [20, 25]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 450,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      const fragment = fragments[0];

      expect(fragment.metadata).toBeDefined();
      expect(fragment.metadata?.columnBoundaries).toBeDefined();
      expect(fragment.metadata?.coordinateSystem).toBe('fragment');
    });

    it('should create correct number of column boundaries', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([100, 150, 200], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 450,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const fragment = fragments[0];
      expect(fragment.metadata?.columnBoundaries).toHaveLength(3);
    });

    it('should set correct column boundary positions', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([100, 150, 200], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 450,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries).toBeDefined();

      expect(boundaries![0]).toMatchObject({
        index: 0,
        x: 0,
        width: 100,
      });

      expect(boundaries![1]).toMatchObject({
        index: 1,
        x: 100,
        width: 150,
      });

      expect(boundaries![2]).toMatchObject({
        index: 2,
        x: 250,
        width: 200,
      });
    });

    it('should set minimum widths for columns', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([100, 150, 200], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 450,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries).toBeDefined();

      expect(boundaries?.map((b) => b.minWidth)).toEqual([100, 150, 200]);
    });

    it('should mark all columns as resizable', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([100, 150, 200], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 450,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries).toBeDefined();

      boundaries?.forEach((boundary) => {
        expect(boundary.resizable).toBe(true);
      });
    });

    it('should handle single-column tables', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([300], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 300,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries).toHaveLength(1);
      expect(boundaries![0]).toMatchObject({
        index: 0,
        x: 0,
        width: 300,
      });
    });

    it('should include rowBoundaries metadata', () => {
      const block = createMockTableBlock(3);
      const measure = createMockTableMeasure([100, 150], [20, 25, 30]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 250,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const fragment = fragments[0];
      const rowBoundaries = fragment.metadata?.rowBoundaries;
      expect(rowBoundaries).toBeDefined();
      expect(rowBoundaries).toHaveLength(3);

      expect(rowBoundaries![0]).toMatchObject({
        index: 0,
        y: 0,
        height: 20,
        resizable: true,
      });
      expect(rowBoundaries![1]).toMatchObject({
        index: 1,
        y: 20,
        height: 25,
        resizable: true,
      });
      expect(rowBoundaries![2]).toMatchObject({
        index: 2,
        y: 45,
        height: 30,
        resizable: true,
      });

      rowBoundaries!.forEach((rb) => {
        expect(rb.minHeight).toBeGreaterThanOrEqual(10);
      });
    });

    it('uses partial row height in rowBoundaries and marks it non-resizable', () => {
      const block = createMockTableBlock(1, [{ cantSplit: false }]);
      const measure = createMockTableMeasure([100], [200], [[10, 10, 10, 10, 10, 10]]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      let contentBottom = 40;

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: { fragments },
          columnIndex: 0,
          cursorY,
          contentBottom,
        }),
        advanceColumn: () => {
          cursorY = 0;
          contentBottom = 300;
          return {
            page: { fragments },
            columnIndex: 0,
            cursorY,
            contentBottom,
          };
        },
        columnX: () => 0,
      });

      const partialFragment = fragments.find((fragment) => fragment.partialRow != null);
      expect(partialFragment).toBeDefined();
      expect(partialFragment!.partialRow).toBeTruthy();

      const rowBoundaries = partialFragment!.metadata?.rowBoundaries;
      expect(rowBoundaries).toHaveLength(1);
      expect(rowBoundaries![0].height).toBe(partialFragment!.partialRow!.partialHeight);
      expect(rowBoundaries![0].resizable).toBe(false);
      expect(rowBoundaries![0].minHeight).toBe(partialFragment!.partialRow!.partialHeight);
    });

    it('marks repeated header row boundaries as non-resizable on continuation fragments', () => {
      const block = createMockTableBlock(4, [
        { repeatHeader: true },
        { repeatHeader: false },
        { repeatHeader: false },
        { repeatHeader: false },
      ]);
      const measure = createMockTableMeasure([100], [20, 20, 20, 20]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      let contentBottom = 60;

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: { fragments },
          columnIndex: 0,
          cursorY,
          contentBottom,
        }),
        advanceColumn: () => {
          cursorY = 0;
          contentBottom = 60;
          return {
            page: { fragments },
            columnIndex: 0,
            cursorY,
            contentBottom,
          };
        },
        columnX: () => 0,
      });

      const continuation = fragments.find((fragment) => (fragment.repeatHeaderCount ?? 0) > 0);
      expect(continuation).toBeDefined();

      const rowBoundaries = continuation!.metadata?.rowBoundaries;
      expect(rowBoundaries).toBeDefined();
      expect(rowBoundaries!.length).toBeGreaterThanOrEqual(2);
      expect(rowBoundaries![0].index).toBe(0);
      expect(rowBoundaries![0].resizable).toBe(false);
      expect(rowBoundaries![1].resizable).toBe(true);
    });

    it('marks row boundaries as non-resizable when a rowspan from a prior fragment crosses them', () => {
      const block = createMockTableBlock(5);
      const measure = createMockTableMeasure([100, 100], [30, 30, 30, 30, 30]);

      (measure.rows[0].cells[0] as any).rowSpan = 4;

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      let contentBottom = 65;

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: { fragments },
          columnIndex: 0,
          cursorY,
          contentBottom,
        }),
        advanceColumn: () => {
          cursorY = 0;
          contentBottom = 200;
          return {
            page: { fragments },
            columnIndex: 0,
            cursorY,
            contentBottom,
          };
        },
        columnX: () => 0,
      });

      const continuationFragments = fragments.filter((f) => f.fromRow >= 2);
      expect(continuationFragments.length).toBeGreaterThan(0);

      const allRowBoundaries = continuationFragments.flatMap((f) => f.metadata?.rowBoundaries ?? []);

      const row2 = allRowBoundaries.find((rb) => rb.index === 2);
      expect(row2).toBeDefined();
      expect(row2!.resizable).toBe(false);

      const row3 = allRowBoundaries.find((rb) => rb.index === 3);
      expect(row3).toBeDefined();
      expect(row3!.resizable).toBe(true);

      const row4 = allRowBoundaries.find((rb) => rb.index === 4);
      expect(row4).toBeDefined();
      expect(row4!.resizable).toBe(true);
    });
  });

  describe('cellSpacing', () => {
    it('should position column boundaries with cellSpacingPx (space before first column and between columns)', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([100, 150, 200], [20], undefined, 4);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 458,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries).toBeDefined();
      expect(boundaries!.length).toBe(3);
      expect(boundaries![0].x).toBe(4);
      expect(boundaries![0].width).toBe(100);
      expect(boundaries![1].x).toBe(108);
      expect(boundaries![1].width).toBe(150);
      expect(boundaries![2].x).toBe(262);
      expect(boundaries![2].width).toBe(200);
    });

    it('should use zero column boundary offset when cellSpacingPx is 0', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([100, 150], [20], undefined, 0);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 250,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries).toBeDefined();
      expect(boundaries![0].x).toBe(0);
      expect(boundaries![1].x).toBe(100);
    });

    it('should include vertical cell spacing in fragment height', () => {
      const block = createMockTableBlock(2);
      const measure = createMockTableMeasure([100, 150], [20, 25], undefined, 4);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 250,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 50,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 10,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].height).toBe(57);
    });

    it('should not add vertical spacing when cellSpacingPx is 0', () => {
      const block = createMockTableBlock(2);
      const measure = createMockTableMeasure([100, 150], [20, 25], undefined, 0);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 250,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 50,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 10,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].height).toBe(45);
    });

    it('should not add vertical spacing when measure.cellSpacingPx is undefined', () => {
      const block = createMockTableBlock(2);
      const measure = createMockTableMeasure([100, 150], [20, 25]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 250,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 50,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 10,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].height).toBe(45);
    });

    it('should include cell spacing in fragment height when table splits across pages', () => {
      const block = createMockTableBlock(4);
      const measure = createMockTableMeasure([100], [20, 20, 20, 20], undefined, 2);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 50,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 50,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);
      expect(fragments[0].height).toBe(46);
      expect(fragments[1].height).toBe(46);
    });
  });

  describe('justification alignment', () => {
    it('positions the table based on justification', () => {
      const measure = createMockTableMeasure([100, 100], [20]);
      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      const layoutWithJustification = (justification: 'center' | 'right') => {
        const block = createMockTableBlock(1, undefined, { justification });
        fragments.length = 0;

        layoutTableBlock({
          block,
          measure,
          columnWidth: 500,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 0,
        });

        return fragments[0];
      };

      const centerFragment = layoutWithJustification('center');
      expect(centerFragment.x).toBe(150);

      const rightFragment = layoutWithJustification('right');
      expect(rightFragment.x).toBe(300);
    });

    it('keeps left-aligned wide tables at the column origin while preserving overflow width', () => {
      const measure = createMockTableMeasure([300, 300], [20]);
      const fragments: TableFragment[] = [];
      const mockPage = { fragments };
      const block = createMockTableBlock(1);

      layoutTableBlock({
        block,
        measure,
        columnWidth: 500,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].x).toBe(0);
      expect(fragments[0].width).toBe(600);
    });

    it('allows centered wide tables to overflow into both margins', () => {
      const measure = createMockTableMeasure([300, 300], [20]);
      const fragments: TableFragment[] = [];
      const mockPage = { fragments };
      const block = createMockTableBlock(1, undefined, { justification: 'center' });

      layoutTableBlock({
        block,
        measure,
        columnWidth: 500,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].width).toBe(600);
      expect(fragments[0].x).toBe(-50);
    });

    it('allows right-aligned wide tables to overflow into the left margin', () => {
      const measure = createMockTableMeasure([300, 300], [20]);
      const fragments: TableFragment[] = [];
      const mockPage = { fragments };
      const block = createMockTableBlock(1, undefined, { justification: 'right' });

      layoutTableBlock({
        block,
        measure,
        columnWidth: 500,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].width).toBe(600);
      expect(fragments[0].x).toBe(-100);
    });
  });

  describe('table start preflight', () => {
    it('starts a splittable first row on the current page when some content fits', () => {
      const block = createMockTableBlock(1, [{ cantSplit: false }]);
      const measure = createMockTableMeasure([100], [200], [[10, 10, 10, 10, 10]]);

      const fragments: TableFragment[] = [createDummyFragment()];
      let advanced = false;
      const contentBottom = 40;

      const pageState = {
        page: { fragments },
        columnIndex: 0,
        cursorY: 10,
        contentBottom,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => pageState,
        advanceColumn: (state) => {
          advanced = true;
          pageState.cursorY = 0;
          return pageState;
        },
        columnX: () => 0,
      });

      expect(fragments[1]).toBeDefined();
      expect(fragments[1].y).toBe(10);
      expect(advanced).toBe(true);
      expect(fragments.length).toBeGreaterThan(2);
    });

    it('advances when the first row is cantSplit and does not fit the remaining space', () => {
      const block = createMockTableBlock(1, [{ cantSplit: true }]);
      const measure = createMockTableMeasure([100], [200], [[10, 10, 10, 10, 10, 10]]);

      const fragments: TableFragment[] = [createDummyFragment()];
      let cursorY = 20;
      let contentBottom = 60;
      let advanced = false;

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: { fragments },
          columnIndex: 0,
          cursorY,
          contentBottom,
        }),
        advanceColumn: () => {
          advanced = true;
          cursorY = 0;
          contentBottom = 300;
          return {
            page: { fragments },
            columnIndex: 0,
            cursorY,
            contentBottom,
          };
        },
        columnX: () => 0,
      });

      expect(advanced).toBe(true);
      expect(fragments.length).toBeGreaterThan(1);
      expect(fragments[1].y).toBe(0);
    });

    it('handles zero available space with prior fragments', () => {
      const block = createMockTableBlock(1, [{ cantSplit: false }]);
      const measure = createMockTableMeasure([100], [100], [[10, 10, 10]]);

      const fragments: TableFragment[] = [createDummyFragment()];
      let advanced = false;
      const contentBottom = 20;

      const pageState = {
        page: { fragments },
        columnIndex: 0,
        cursorY: 20,
        contentBottom,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => pageState,
        advanceColumn: (state) => {
          advanced = true;
          pageState.cursorY = 0;
          pageState.page = { fragments };
          return pageState;
        },
        columnX: () => 0,
      });

      expect(advanced).toBe(true);
      expect(fragments[1].y).toBe(0);
    });

    it('does not advance when no prior fragments regardless of available space', () => {
      const block = createMockTableBlock(1, [{ cantSplit: false }]);
      const measure = createMockTableMeasure([100], [100], [[10, 10, 10]]);

      const fragments: TableFragment[] = [];
      let advanced = false;
      const contentBottom = 50;

      const pageState = {
        page: { fragments },
        columnIndex: 0,
        cursorY: 10,
        contentBottom,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => pageState,
        advanceColumn: (state) => {
          advanced = true;
          pageState.cursorY = 0;
          return pageState;
        },
        columnX: () => 0,
      });

      expect(fragments[0]).toBeDefined();
      expect(fragments[0].y).toBe(10);
    });

    it('handles first row with empty paragraphs (no lines)', () => {
      const block = createMockTableBlock(1, [{ cantSplit: false }]);
      const measure = createMockTableMeasure([100], [50]);

      const fragments: TableFragment[] = [createDummyFragment()];
      let advanced = false;
      const contentBottom = 100;

      const pageState = {
        page: { fragments },
        columnIndex: 0,
        cursorY: 10,
        contentBottom,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => pageState,
        advanceColumn: (state) => {
          advanced = true;
          pageState.cursorY = 0;
          return pageState;
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);
      expect(fragments[1]).toBeDefined();
      expect(fragments[1].height).toBeGreaterThan(0);
    });
  });

  describe('calculateColumnMinWidth edge cases', () => {
    it('should handle out of bounds column index', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([100, 150], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 250,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries).toBeDefined();
      expect(boundaries!.length).toBe(2);
    });

    it('should handle single column table', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([300], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 300,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries).toHaveLength(1);
      expect(boundaries![0].minWidth).toBe(200);
    });

    it('should handle very wide column (> 200px)', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([500], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 500,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries![0].minWidth).toBe(200);
    });

    it('should handle very narrow column (< 25px)', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([10], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 10,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries![0].minWidth).toBe(25);
    });

    it('should handle empty columnWidths array', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries).toBeDefined();
      expect(boundaries!.length).toBe(0);
    });

    it('should handle negative measured width', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([-50], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries![0].minWidth).toBe(25);
    });

    it('should handle zero measured width', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([0], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries![0].minWidth).toBe(25);
    });

    it('should handle multiple columns with varying widths', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([10, 100, 500], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 610,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const boundaries = fragments[0].metadata?.columnBoundaries;
      expect(boundaries?.map((b) => b.minWidth)).toEqual([25, 100, 200]);
    });
  });

  describe('layout behavior', () => {
    it('should create table fragments with correct dimensions', () => {
      const block = createMockTableBlock(2);
      const measure = createMockTableMeasure([100, 150], [20, 25]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 250,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 50,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 10,
      });

      expect(fragments).toHaveLength(1);
      const fragment = fragments[0];

      expect(fragment.kind).toBe('table');
      expect(fragment.blockId).toBe('test-table');
      expect(fragment.x).toBe(10);
      expect(fragment.y).toBe(50);
      expect(fragment.width).toBe(250);
      expect(fragment.height).toBe(45);
    });

    it('should include all rows in fragment range', () => {
      const block = createMockTableBlock(5);
      const measure = createMockTableMeasure([100], Array(5).fill(20));

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const fragment = fragments[0];
      expect(fragment.fromRow).toBe(0);
      expect(fragment.toRow).toBe(5);
    });
  });

  describe('countHeaderRows behavior (via layoutTableBlock)', () => {
    it('should handle tables with no header rows', () => {
      const block = createMockTableBlock(3, [
        { repeatHeader: false },
        { repeatHeader: false },
        { repeatHeader: false },
      ]);
      const measure = createMockTableMeasure([100], [20, 20, 20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const fragment = fragments[0];
      expect(fragment.repeatHeaderCount).toBe(0);
      expect(fragment.fromRow).toBe(0);
      expect(fragment.toRow).toBe(3);
    });

    it('should handle tables with single header row', () => {
      const block = createMockTableBlock(3, [{ repeatHeader: true }, { repeatHeader: false }, { repeatHeader: false }]);
      const measure = createMockTableMeasure([100], [20, 20, 20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const fragment = fragments[0];
      expect(fragment.repeatHeaderCount).toBe(0);
      expect(fragment.fromRow).toBe(0);
      expect(fragment.toRow).toBe(3);
    });

    it('should handle tables with multiple contiguous header rows', () => {
      const block = createMockTableBlock(5, [
        { repeatHeader: true },
        { repeatHeader: true },
        { repeatHeader: true },
        { repeatHeader: false },
        { repeatHeader: false },
      ]);
      const measure = createMockTableMeasure([100], [20, 20, 20, 20, 20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const fragment = fragments[0];
      expect(fragment.repeatHeaderCount).toBe(0);
      expect(fragment.fromRow).toBe(0);
      expect(fragment.toRow).toBe(5);
    });

    it('should stop counting headers at first non-header row', () => {
      const block = createMockTableBlock(5, [
        { repeatHeader: true },
        { repeatHeader: true },
        { repeatHeader: false },
        { repeatHeader: true },
        { repeatHeader: false },
      ]);
      const measure = createMockTableMeasure([100], [20, 20, 20, 20, 20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const fragment = fragments[0];
      expect(fragment.fromRow).toBe(0);
      expect(fragment.toRow).toBe(5);
    });

    it('should handle all rows being headers', () => {
      const block = createMockTableBlock(3, [{ repeatHeader: true }, { repeatHeader: true }, { repeatHeader: true }]);
      const measure = createMockTableMeasure([100], [20, 20, 20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].fromRow).toBe(0);
      expect(fragments[0].toRow).toBe(3);
    });

    it('should handle undefined row attributes (no headers)', () => {
      const block = createMockTableBlock(3);
      const measure = createMockTableMeasure([100], [20, 20, 20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      const fragment = fragments[0];
      expect(fragment.repeatHeaderCount).toBe(0);
      expect(fragment.fromRow).toBe(0);
      expect(fragment.toRow).toBe(3);
    });
  });

  describe('findSplitPoint behavior (via layoutTableBlock)', () => {
    it('should split table when all rows fit on one page', () => {
      const block = createMockTableBlock(5);
      const measure = createMockTableMeasure([100], [20, 20, 20, 20, 20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].fromRow).toBe(0);
      expect(fragments[0].toRow).toBe(5);
    });

    it('should split table across multiple pages when rows exceed available height', () => {
      const block = createMockTableBlock(10);
      const measure = createMockTableMeasure([100], Array(10).fill(20));

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 100,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 100,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);
    });

    it('should use correct remainingHeight when first row exceeds availableHeight (cellSpacing)', () => {
      const block = createMockTableBlock(1, undefined, { cellSpacing: { value: 4, type: 'px' } });
      const measure = createMockTableMeasure([100], [60], [[15, 15, 15, 15]], 4);
      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 40,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThanOrEqual(1);
      expect(fragments[0].partialRow).not.toBeNull();
      expect(fragments[0].toRow).toBe(1);
      if (fragments.length > 1) {
        expect(fragments[1].continuesFromPrev).toBe(true);
      }
    });

    it('should handle cantSplit row that does not fit (move to next page)', () => {
      const block = createMockTableBlock(5, [
        { cantSplit: false },
        { cantSplit: false },
        { cantSplit: true },
        { cantSplit: false },
        { cantSplit: false },
      ]);
      const measure = createMockTableMeasure([100], [20, 20, 30, 20, 20]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 50,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 100,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);
      expect(fragments[0].toRow).toBeLessThanOrEqual(2);
    });

    it('should handle multiple cantSplit rows', () => {
      const block = createMockTableBlock(6, [
        { cantSplit: false },
        { cantSplit: true },
        { cantSplit: true },
        { cantSplit: false },
        { cantSplit: true },
        { cantSplit: false },
      ]);
      const measure = createMockTableMeasure([100], Array(6).fill(20));

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 50,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 50,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(0);
    });

    it('splits at the last fitting row when a vertical merge crosses the page boundary', () => {
      const block = createMockTableBlock(
        6,
        Array.from({ length: 6 }, () => ({ cantSplit: true })),
      );
      const measure = createMockTableMeasure(
        [100],
        Array.from({ length: 6 }, () => 20),
      );
      measure.rows[1].cells[0].rowSpan = 5;

      const pages = Array.from({ length: 3 }, () => ({ fragments: [] as TableFragment[] }));
      let pageIndex = 0;
      let state = {
        page: pages[pageIndex],
        columnIndex: 0,
        cursorY: 0,
        contentBottom: 60,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => state,
        advanceColumn: () => {
          pageIndex += 1;
          state = {
            page: pages[pageIndex],
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 60,
          };
          return state;
        },
        columnX: () => 0,
      });

      expect(pages[0].fragments).toHaveLength(1);
      expect(pages[0].fragments[0]).toMatchObject({ fromRow: 0, toRow: 3, continuesOnNext: true });
      expect(pages[1].fragments).toHaveLength(1);
      expect(pages[1].fragments[0]).toMatchObject({ fromRow: 3, toRow: 6, continuesFromPrev: true });
      expect(pages[2].fragments).toHaveLength(0);
    });

    it('should handle row that exactly fills available space', () => {
      const block = createMockTableBlock(3);
      const measure = createMockTableMeasure([100], [50, 50, 50]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 100,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 100,
          };
        },
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(2);
      expect(fragments[0].fromRow).toBe(0);
      expect(fragments[0].toRow).toBe(2);
      expect(fragments[1].fromRow).toBe(2);
      expect(fragments[1].toRow).toBe(3);
    });

    it('reserves a collapsed terminal border when deciding whether the final row fits', () => {
      const block = createMockTableBlock(2, undefined, { borderCollapse: 'collapse' });
      const measure = {
        ...createMockTableMeasure([100], [40, 60]),
        tableBorderWidths: { top: 1, right: 1, bottom: 1, left: 1 },
      };
      const pages: Array<{ fragments: TableFragment[] }> = [{ fragments: [] }];
      let state = {
        page: pages[0],
        columnIndex: 0,
        cursorY: 0,
        contentBottom: 100.5,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => state,
        advanceColumn: () => {
          const page = { fragments: [] as TableFragment[] };
          pages.push(page);
          state = { ...state, page, cursorY: 0 };
          return state;
        },
        columnX: () => 0,
      });

      expect(pages).toHaveLength(2);
      expect(pages[0].fragments).toHaveLength(1);
      expect(pages[0].fragments[0]).toMatchObject({ fromRow: 0, toRow: 1, height: 40 });
      expect(pages[1].fragments).toHaveLength(1);
      expect(pages[1].fragments[0]).toMatchObject({ fromRow: 1, toRow: 2, height: 60 });
    });
  });

  describe('integration: table splitting scenarios', () => {
    it('should split multi-page table with basic row boundaries', () => {
      const block = createMockTableBlock(20);
      const measure = createMockTableMeasure([100], Array(20).fill(25));

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 250,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 250,
          };
        },
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(2);
      expect(fragments[0].fromRow).toBe(0);
      expect(fragments[0].toRow).toBe(10);
      expect(fragments[1].fromRow).toBe(10);
      expect(fragments[1].toRow).toBe(20);
      expect(fragments[0].continuesOnNext).toBe(true);
      expect(fragments[1].continuesFromPrev).toBe(true);
    });

    it('should repeat header rows on continuation fragments', () => {
      const block = createMockTableBlock(10, [
        { repeatHeader: true },
        { repeatHeader: true },
        ...Array(8).fill({ repeatHeader: false }),
      ]);
      const measure = createMockTableMeasure([100], Array(10).fill(20));

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 120,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 120,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);
      expect(fragments[0].fromRow).toBe(0);
      if (fragments.length > 1) {
        expect(fragments[1].repeatHeaderCount).toBe(2);
      }
    });

    it('repeats only the completed header prefix when a later header row continues on a new page', () => {
      const block = createMockTableBlock(3, [{ repeatHeader: true }, { repeatHeader: true }, { repeatHeader: false }]);
      const measure = createMockTableMeasure([100, 100], [10, 20, 40], [[10], [10, 10, 10], [40]], 2);

      const firstPage = { fragments: [] as TableFragment[] };
      const secondPage = { fragments: [] as TableFragment[] };
      const thirdPage = { fragments: [] as TableFragment[] };
      const pages = [firstPage, secondPage, thirdPage];
      let currentPageIndex = 0;
      let state = {
        page: firstPage,
        columnIndex: 0,
        cursorY: 0,
        contentBottom: 35,
        topMargin: 0,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => state,
        advanceColumn: () => {
          currentPageIndex += 1;
          state = {
            ...state,
            page: pages[currentPageIndex],
            cursorY: 0,
            contentBottom: 60,
          };
          return state;
        },
        columnX: () => 0,
      });

      expect(firstPage.fragments).toHaveLength(1);
      expect(firstPage.fragments[0].partialRow?.rowIndex).toBe(1);

      expect(secondPage.fragments).toHaveLength(1);
      expect(secondPage.fragments[0].partialRow?.rowIndex).toBe(1);
      expect(secondPage.fragments[0].repeatHeaderCount).toBe(1);

      expect(thirdPage.fragments).toHaveLength(1);
      expect(thirdPage.fragments[0].fromRow).toBe(2);
      expect(thirdPage.fragments[0].repeatHeaderCount).toBe(2);
      expect(currentPageIndex).toBe(2);
    });

    it('should skip header repetition when headers are taller than page', () => {
      const block = createMockTableBlock(5, [
        { repeatHeader: true },
        { repeatHeader: true },
        { repeatHeader: false },
        { repeatHeader: false },
        { repeatHeader: false },
      ]);
      const measure = createMockTableMeasure([100], [80, 80, 20, 20, 20]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 100,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 100,
          };
        },
        columnX: () => 0,
      });

      if (fragments.length > 1) {
        expect(fragments[1].repeatHeaderCount).toBe(0);
      }
    });

    describe('header rowspan crossing the declared header boundary (SD-1962)', () => {
      it('extends repeatHeaderCount to cover a rowspan that crosses into a non-header row', () => {
        const block = createMockTableBlock(10, [{ repeatHeader: true }, ...Array(9).fill({ repeatHeader: false })]);
        const measure = createMockTableMeasure([100], Array(10).fill(20));
        (measure.rows[0].cells[0] as any).rowSpan = 2;

        const fragments: TableFragment[] = [];
        let cursorY = 0;
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY,
            contentBottom: 120,
          }),
          advanceColumn: () => {
            cursorY = 0;
            return {
              page: mockPage,
              columnIndex: 0,
              cursorY: 0,
              contentBottom: 120,
            };
          },
          columnX: () => 0,
        });

        expect(fragments.length).toBeGreaterThan(1);
        const continuation = fragments[1];
        expect(continuation.repeatHeaderCount).toBe(2);

        const rowBoundaries = continuation.metadata?.rowBoundaries;
        expect(rowBoundaries).toBeDefined();
        expect(rowBoundaries!.find((rb) => rb.index === 0)).toMatchObject({ y: 0, height: 20 });
        expect(rowBoundaries!.find((rb) => rb.index === 1)).toMatchObject({ y: 20, height: 20 });
        expect(rowBoundaries!.find((rb) => rb.index === 6)).toMatchObject({ y: 40, height: 20 });
      });

      it('extends to the farthest reach across multiple declared header rows with differing rowspans', () => {
        const block = createMockTableBlock(10, [
          { repeatHeader: true },
          { repeatHeader: true },
          ...Array(8).fill({ repeatHeader: false }),
        ]);
        const measure = createMockTableMeasure([100], Array(10).fill(20));
        (measure.rows[1].cells[0] as any).rowSpan = 3;

        const fragments: TableFragment[] = [];
        let cursorY = 0;
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY,
            contentBottom: 120,
          }),
          advanceColumn: () => {
            cursorY = 0;
            return {
              page: mockPage,
              columnIndex: 0,
              cursorY: 0,
              contentBottom: 120,
            };
          },
          columnX: () => 0,
        });

        expect(fragments.length).toBeGreaterThan(1);
        expect(fragments[1].repeatHeaderCount).toBe(4);
      });

      it('extends transitively when a row pulled in by one merge itself merges further (chained merges)', () => {
        const block = createMockTableBlock(10, [{ repeatHeader: true }, ...Array(9).fill({ repeatHeader: false })]);
        const measure = createMockTableMeasure([100], Array(10).fill(20));
        (measure.rows[0].cells[0] as any).rowSpan = 2;
        (measure.rows[1].cells[0] as any).rowSpan = 2;

        const fragments: TableFragment[] = [];
        let cursorY = 0;
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY,
            contentBottom: 120,
          }),
          advanceColumn: () => {
            cursorY = 0;
            return {
              page: mockPage,
              columnIndex: 0,
              cursorY: 0,
              contentBottom: 120,
            };
          },
          columnX: () => 0,
        });

        expect(fragments.length).toBeGreaterThan(1);
        const continuation = fragments[1];
        expect(continuation.repeatHeaderCount).toBe(3);

        const rowBoundaries = continuation.metadata?.rowBoundaries;
        expect(rowBoundaries!.find((rb) => rb.index === 2)).toMatchObject({ y: 40, height: 20 });
        expect(rowBoundaries!.find((rb) => rb.index === 6)).toMatchObject({ y: 60, height: 20 });
      });

      it('clamps the effective header count to the table row count instead of an out-of-range rowspan', () => {
        const block = createMockTableBlock(5, [
          { repeatHeader: true },
          { repeatHeader: false },
          { repeatHeader: false },
          { repeatHeader: false },
          { repeatHeader: false },
        ]);
        const measure = createMockTableMeasure([100], [20, 20, 20, 20, 20]);
        (measure.rows[0].cells[0] as any).rowSpan = 100;

        const fragments: TableFragment[] = [];
        let cursorY = 0;
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY,
            contentBottom: 60,
          }),
          advanceColumn: () => {
            cursorY = 0;
            return {
              page: mockPage,
              columnIndex: 0,
              cursorY: 0,
              contentBottom: 60,
            };
          },
          columnX: () => 0,
        });

        for (const fragment of fragments) {
          expect(fragment.repeatHeaderCount ?? 0).toBeLessThanOrEqual(block.rows.length);
        }
      });

      it('still skips header repetition gracefully when a rowspan-extended header no longer fits the page', () => {
        const block = createMockTableBlock(5, [
          { repeatHeader: true },
          { repeatHeader: false },
          { repeatHeader: false },
          { repeatHeader: false },
          { repeatHeader: false },
        ]);
        const measure = createMockTableMeasure([100], [80, 80, 20, 20, 20]);
        (measure.rows[0].cells[0] as any).rowSpan = 2;

        const fragments: TableFragment[] = [];
        let cursorY = 0;
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY,
            contentBottom: 100,
          }),
          advanceColumn: () => {
            cursorY = 0;
            return {
              page: mockPage,
              columnIndex: 0,
              cursorY: 0,
              contentBottom: 100,
            };
          },
          columnX: () => 0,
        });

        if (fragments.length > 1) {
          expect(fragments[1].repeatHeaderCount).toBe(0);
        }
      });

      it('does not repeat a completed header prefix that would still cut through a continued merged header row', () => {
        const block = createMockTableBlock(3, [
          { repeatHeader: true },
          { repeatHeader: false },
          { repeatHeader: false },
        ]);
        const measure = createMockTableMeasure([100, 100], [10, 40, 10], [[10], [10, 10, 10, 10], [10]]);
        (measure.rows[0].cells[0] as any).rowSpan = 2;

        const firstPage = { fragments: [] as TableFragment[] };
        const secondPage = { fragments: [] as TableFragment[] };
        const pages = [firstPage, secondPage];
        let currentPageIndex = 0;
        let state = {
          page: firstPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 35,
          topMargin: 0,
        };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 200,
          ensurePage: () => state,
          advanceColumn: () => {
            currentPageIndex += 1;
            state = {
              ...state,
              page: pages[currentPageIndex],
              cursorY: 0,
              contentBottom: 60,
            };
            return state;
          },
          columnX: () => 0,
        });

        expect(firstPage.fragments).toHaveLength(1);
        expect(firstPage.fragments[0].partialRow?.rowIndex).toBe(1);

        expect(secondPage.fragments.length).toBeGreaterThan(0);
        const continuedHeaderRow = secondPage.fragments.find((fragment) => fragment.partialRow?.rowIndex === 1);
        expect(continuedHeaderRow).toBeDefined();
        expect(continuedHeaderRow!.repeatHeaderCount).toBe(0);
        expect(currentPageIndex).toBe(1);
      });
    });

    it('retries a continued partial row without headers when repeated headers consume the body budget', () => {
      const block = createMockTableBlock(2, [{ repeatHeader: true }, undefined]);
      for (const cell of block.rows[1].cells) {
        cell.attrs = { padding: { top: 8, bottom: 8, left: 4, right: 4 } };
      }

      const measure = createMockTableMeasure([100, 100], [20, 50], [[20], [10, 10, 10, 10, 10]]);

      const pageHeights = [50, 26, 26, 26, 26];
      const pages = pageHeights.map(() => ({ fragments: [] as TableFragment[] }));
      let currentPageIndex = 0;
      let advanceCount = 0;
      let state = {
        page: pages[0],
        columnIndex: 0,
        cursorY: 0,
        contentBottom: pageHeights[0],
        topMargin: 0,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => state,
        advanceColumn: () => {
          advanceCount++;
          if (currentPageIndex + 1 >= pages.length) {
            throw new Error('Livelock detected while retrying partial row without headers');
          }
          currentPageIndex += 1;
          state = {
            ...state,
            page: pages[currentPageIndex],
            cursorY: 0,
            contentBottom: pageHeights[currentPageIndex],
          };
          return state;
        },
        columnX: () => 0,
      });

      expect(pages[0].fragments).toHaveLength(1);
      expect(pages[0].fragments[0].partialRow?.rowIndex).toBe(1);

      expect(pages[1].fragments).toHaveLength(1);
      expect(pages[1].fragments[0].repeatHeaderCount).toBe(0);
      expect(pages[1].fragments[0].continuesFromPrev).toBe(true);
      expect(pages[1].fragments[0].partialRow?.fromLineByCell[0]).toBeGreaterThan(0);
      expect(advanceCount).toBeLessThan(pageHeights.length);
    });

    it('suppresses repeated headers between same-page slices after a continuation-page partial split', () => {
      const block = createMockTableBlock(3, [{ repeatHeader: true }, { repeatHeader: false }, { repeatHeader: false }]);
      const measure = createMockTableMeasure([100, 100], [20, 20, 40], [[20], [20], [10, 10, 10, 10]]);

      const firstPage = { fragments: [] as TableFragment[] };
      const secondPage = { fragments: [] as TableFragment[] };
      let currentPageIndex = 0;
      let state = {
        page: firstPage,
        columnIndex: 0,
        cursorY: 0,
        contentBottom: 50,
        topMargin: 0,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => {
          if (currentPageIndex === 1) {
            state.cursorY = 0;
          }
          return state;
        },
        advanceColumn: () => {
          currentPageIndex += 1;
          state = {
            ...state,
            page: secondPage,
            cursorY: 0,
            contentBottom: 50,
          };
          return state;
        },
        columnX: () => 0,
      });

      expect(firstPage.fragments).toHaveLength(1);
      expect(firstPage.fragments[0].toRow).toBe(2);

      expect(secondPage.fragments.length).toBeGreaterThanOrEqual(2);
      expect(secondPage.fragments[0].repeatHeaderCount).toBe(1);
      expect(secondPage.fragments[1].repeatHeaderCount).toBe(0);
      expect(secondPage.fragments[0].partialRow?.rowIndex).toBe(2);
      expect(secondPage.fragments[1].partialRow?.rowIndex).toBe(2);
    });

    it('suppresses a repeated header when a split row completes and the next row fits on the same continuation page', () => {
      const block = createMockTableBlock(3, [{ repeatHeader: true }, undefined, undefined]);
      const measure = createMockTableMeasure([100, 100], [10, 40, 10], [[10], [10, 10, 10, 10], [10]]);

      const firstPage = { fragments: [] as TableFragment[] };
      const secondPage = { fragments: [] as TableFragment[] };
      let state = {
        page: firstPage,
        columnIndex: 0,
        cursorY: 0,
        contentBottom: 30,
        topMargin: 0,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => state,
        advanceColumn: () => {
          state = {
            ...state,
            page: secondPage,
            cursorY: 0,
            contentBottom: 50,
          };
          return state;
        },
        columnX: () => 0,
      });

      expect(firstPage.fragments).toHaveLength(1);
      expect(firstPage.fragments[0].partialRow?.rowIndex).toBe(1);

      expect(secondPage.fragments.length).toBeGreaterThanOrEqual(2);

      const completingFragment = secondPage.fragments.find((fragment) => fragment.fromRow === 1);
      expect(completingFragment).toBeDefined();
      expect(completingFragment!.repeatHeaderCount).toBe(1);

      const nextRowFragment = secondPage.fragments.find((fragment) => fragment.fromRow === 2);
      expect(nextRowFragment).toBeDefined();
      expect(nextRowFragment!.repeatHeaderCount).toBe(0);
    });

    it('repeats the header again when the row after a completed split advances to a fresh page', () => {
      const block = createMockTableBlock(3, [{ repeatHeader: true }, undefined, undefined]);
      const measure = createMockTableMeasure([100, 100], [10, 40, 40], [[10], [10, 10, 10, 10], [40]]);

      const firstPage = { fragments: [] as TableFragment[] };
      const secondPage = { fragments: [] as TableFragment[] };
      const thirdPage = { fragments: [] as TableFragment[] };
      const pages = [firstPage, secondPage, thirdPage];
      let currentPageIndex = 0;
      let state = {
        page: firstPage,
        columnIndex: 0,
        cursorY: 0,
        contentBottom: 30,
        topMargin: 0,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => state,
        advanceColumn: () => {
          currentPageIndex += 1;
          state = {
            ...state,
            page: pages[currentPageIndex],
            cursorY: 0,
            contentBottom: currentPageIndex === 1 ? 40 : 60,
          };
          return state;
        },
        columnX: () => 0,
      });

      expect(firstPage.fragments).toHaveLength(1);
      expect(firstPage.fragments[0].partialRow?.rowIndex).toBe(1);

      expect(secondPage.fragments).toHaveLength(1);
      expect(secondPage.fragments[0].fromRow).toBe(1);
      expect(secondPage.fragments[0].repeatHeaderCount).toBe(1);

      expect(thirdPage.fragments).toHaveLength(1);
      expect(thirdPage.fragments[0].fromRow).toBe(2);
      expect(thirdPage.fragments[0].repeatHeaderCount).toBe(1);
      expect(currentPageIndex).toBe(2);
    });

    it('suppresses repeated headers between same-page slices after a forced split on a continuation page', () => {
      const block = createMockTableBlock(2, [{ repeatHeader: true }, { cantSplit: true }]);
      for (const cell of block.rows[1].cells) {
        cell.attrs = { padding: { top: 4, bottom: 4, left: 2, right: 2 } };
      }

      const measure = createMockTableMeasure([100, 100], [10, 50], [[10], [8, 12]], 4);

      const pageHeights = [70, 55, 80];
      const firstPage = { fragments: [] as TableFragment[] };
      const secondPage = { fragments: [] as TableFragment[] };
      const thirdPage = { fragments: [] as TableFragment[] };
      const pages = [firstPage, secondPage, thirdPage];
      let currentPageIndex = 0;
      let state = {
        page: firstPage,
        columnIndex: 0,
        cursorY: 0,
        contentBottom: pageHeights[0],
        topMargin: 0,
      };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => state,
        advanceColumn: () => {
          currentPageIndex += 1;
          state = {
            ...state,
            page: pages[currentPageIndex],
            cursorY: 0,
            contentBottom: pageHeights[currentPageIndex],
          };
          return state;
        },
        columnX: () => 0,
      });

      expect(firstPage.fragments).toHaveLength(1);
      expect(secondPage.fragments).toHaveLength(2);
      expect(secondPage.fragments[0].partialRow?.rowIndex).toBe(1);
      expect(secondPage.fragments[1].partialRow?.rowIndex).toBe(1);
      expect(secondPage.fragments[0].repeatHeaderCount).toBe(0);
      expect(secondPage.fragments[1].repeatHeaderCount).toBe(0);
      expect(secondPage.fragments.reduce((sum, fragment) => sum + fragment.height, 0)).toBeLessThanOrEqual(
        pageHeights[1],
      );
      expect(thirdPage.fragments).toHaveLength(0);
    });

    it('should not split floating tables', () => {
      const block = createMockTableBlock(10, undefined, {
        tableProperties: { floatingTableProperties: { horizontalAnchor: 'page' } },
      });
      const measure = createMockTableMeasure([100], Array(10).fill(20));

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 50,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].fromRow).toBe(0);
      expect(fragments[0].toRow).toBe(10);
      expect(fragments[0].continuesOnNext).toBeUndefined();
    });

    it('should split full-width anchored tables with tblpPr across pages', () => {
      const block = createMockTableBlock(10, undefined, {
        tableProperties: { floatingTableProperties: { horizontalAnchor: 'page' } },
      });
      block.anchor = { isAnchored: true, offsetV: 0, offsetH: 0 };
      const measure = createMockTableMeasure([100, 100], Array(10).fill(20));

      const pages: Array<{ fragments: TableFragment[] }> = [{ fragments: [] }, { fragments: [] }];
      let pageIndex = 0;

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: pages[pageIndex],
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 50,
        }),
        advanceColumn: (state) => {
          pageIndex = Math.min(pageIndex + 1, pages.length - 1);
          return {
            page: pages[pageIndex],
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 50,
          };
        },
        columnX: () => 0,
      });

      const fragments = pages.flatMap((page) => page.fragments);
      expect(fragments.length).toBeGreaterThan(1);
      expect(fragments.some((fragment) => fragment.continuesOnNext === true)).toBe(true);
    });

    it('should handle cantSplit row forcing move to next page', () => {
      const block = createMockTableBlock(5, [
        { cantSplit: false },
        { cantSplit: false },
        { cantSplit: true },
        { cantSplit: false },
        { cantSplit: false },
      ]);
      const measure = createMockTableMeasure([100], [20, 20, 80, 20, 20]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 100,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 100,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);
      expect(fragments[0].toRow).toBe(2);
      expect(fragments[1].fromRow).toBe(2);
    });

    it('should handle over-tall row with forced mid-row split', () => {
      const block = createMockTableBlock(3);
      const measure = createMockTableMeasure([100], [20, 600, 20]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 500,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 500,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);
    });
  });

  describe('per-cell line fitting for partial row splits', () => {
    it('should allow cells to advance independently based on fitted lines', () => {
      const block = createMockTableBlock(1);

      const measure = createMockTableMeasure([100, 100], [120], [[20, 20, 20]]);

      if (measure.rows[0].cells[1]) {
        measure.rows[0].cells[1].paragraph = {
          kind: 'paragraph',
          lines: [
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 1,
              width: 100,
              ascent: 30,
              descent: 10,
              lineHeight: 40,
            },
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 1,
              width: 100,
              ascent: 30,
              descent: 10,
              lineHeight: 40,
            },
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 1,
              width: 100,
              ascent: 30,
              descent: 10,
              lineHeight: 40,
            },
          ],
          totalHeight: 120,
        };
      }

      const fragments: TableFragment[] = [];
      let pageCount = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 50,
        }),
        advanceColumn: (state) => {
          pageCount++;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 50,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);

      const fragmentWithPartial = fragments.find((f) => 'partialRow' in f && f.partialRow);
      expect(fragmentWithPartial).toBeDefined();

      if (fragmentWithPartial && 'partialRow' in fragmentWithPartial && fragmentWithPartial.partialRow) {
        const { toLineByCell } = fragmentWithPartial.partialRow;
        expect(toLineByCell[0]).toBeGreaterThan(toLineByCell[1]);
      }
    });

    it('should not call advanceColumn when partial row makes progress', () => {
      const block = createMockTableBlock(1);

      const measure = createMockTableMeasure([100], [100], [[20, 20, 20, 20, 20]]);

      const fragments: TableFragment[] = [];
      let advanceCallCount = 0;
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 40,
        }),
        advanceColumn: (state) => {
          advanceCallCount++;
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 40,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);

      expect(advanceCallCount).toBeLessThan(fragments.length);
    });

    it('should not create a partial row when all cells fit', () => {
      const block = createMockTableBlock(1);

      const measure = createMockTableMeasure(
        [100, 100],
        [40],
        [
          [20, 20],
          [10, 10, 10, 10],
        ],
      );

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 100,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments.length).toBe(1);

      const fragment = fragments[0];
      if ('partialRow' in fragment) {
        expect(fragment.partialRow == null).toBe(true);
      }
    });

    it('should handle cells with different line counts in partial row splits', () => {
      const block = createMockTableBlock(1);

      const measure = createMockTableMeasure([100, 100], [80], [[20, 20]]);

      if (measure.rows[0].cells[1]) {
        measure.rows[0].cells[1].paragraph = {
          kind: 'paragraph',
          lines: [
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 1,
              width: 100,
              ascent: 15,
              descent: 5,
              lineHeight: 20,
            },
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 1,
              width: 100,
              ascent: 15,
              descent: 5,
              lineHeight: 20,
            },
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 1,
              width: 100,
              ascent: 15,
              descent: 5,
              lineHeight: 20,
            },
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 1,
              width: 100,
              ascent: 15,
              descent: 5,
              lineHeight: 20,
            },
          ],
          totalHeight: 80,
        };
      }

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 30,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 30,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);

      const intermediateFragments = fragments.slice(0, -1);
      const fragmentWithUnevenAdvance = intermediateFragments.find((fragment) => {
        if (!('partialRow' in fragment) || !fragment.partialRow) return false;
        const { toLineByCell, fromLineByCell } = fragment.partialRow;
        const advancements = toLineByCell.map((to, idx) => to - fromLineByCell[idx]);
        return advancements.some((adv) => adv === 0) && advancements.some((adv) => adv > 0);
      });
      expect(fragmentWithUnevenAdvance).toBeDefined();
    });

    it('should handle continuation from partial rows correctly', () => {
      const block = createMockTableBlock(1);

      const measure = createMockTableMeasure([100], [100], [[20, 20, 20, 20, 20]]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 30,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 30,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);

      let expectedStartLine = 0;
      for (const fragment of fragments) {
        if ('partialRow' in fragment && fragment.partialRow) {
          const { fromLineByCell, toLineByCell, isFirstPart, isLastPart } = fragment.partialRow;

          expect(fromLineByCell[0]).toBe(expectedStartLine);

          expect(toLineByCell[0]).toBeGreaterThan(fromLineByCell[0]);

          expectedStartLine = toLineByCell[0];

          if (fragments.indexOf(fragment) === 0) {
            expect(isFirstPart).toBe(true);
          }
          if (fragments.indexOf(fragment) === fragments.length - 1) {
            expect(isLastPart).toBe(true);
          }
        }
      }
    });

    it('should handle edge case of zero line advancement (no progress)', () => {
      const block = createMockTableBlock(1);

      const measure = createMockTableMeasure([100], [60], [[20, 20, 20]]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 25,
        }),
        advanceColumn: (state) => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 25,
        }),
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);

      const fragmentsWithPartialRow = fragments.filter((f) => 'partialRow' in f && f.partialRow !== null);
      expect(fragmentsWithPartialRow.length).toBeGreaterThan(0);
    });

    it('should maintain monotonic per-cell advancement across continuation fragments', () => {
      const block = createMockTableBlock(1);

      const measure = createMockTableMeasure([100, 100, 100], [120], [[10, 10, 10, 10, 10]]);
      if (measure.rows[0].cells[1]) {
        measure.rows[0].cells[1].paragraph = {
          kind: 'paragraph',
          lines: [20, 20, 20, 20, 20].map((lineHeight) => ({
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 1,
            width: 100,
            ascent: lineHeight * 0.75,
            descent: lineHeight * 0.25,
            lineHeight,
          })),
          totalHeight: 100,
        };
      }
      if (measure.rows[0].cells[2]) {
        measure.rows[0].cells[2].paragraph = {
          kind: 'paragraph',
          lines: [40, 40, 40].map((lineHeight) => ({
            fromRun: 0,
            fromChar: 0,
            toRun: 0,
            toChar: 1,
            width: 100,
            ascent: lineHeight * 0.75,
            descent: lineHeight * 0.25,
            lineHeight,
          })),
          totalHeight: 120,
        };
      }

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 300,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 50,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 50,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);

      const partialFragments = fragments.filter((f) => 'partialRow' in f && Boolean(f.partialRow));
      expect(partialFragments.length).toBeGreaterThan(1);

      const firstPartial = partialFragments[0].partialRow!;
      const firstAdvancements = firstPartial.toLineByCell.map((to, idx) => to - firstPartial.fromLineByCell[idx]);
      expect(new Set(firstAdvancements.filter((a) => a > 0)).size).toBeGreaterThan(1);

      for (let i = 1; i < partialFragments.length; i += 1) {
        const prev = partialFragments[i - 1].partialRow!;
        const current = partialFragments[i].partialRow!;
        current.fromLineByCell.forEach((fromLine, idx) => {
          expect(fromLine).toBe(prev.toLineByCell[idx]);
        });
      }
    });

    it('should correctly set isFirstPart and isLastPart flags', () => {
      const block = createMockTableBlock(1);

      const measure = createMockTableMeasure([100], [60], [[20, 20, 20]]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 25,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 25,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBe(3);

      const firstFragment = fragments[0];
      if ('partialRow' in firstFragment && firstFragment.partialRow) {
        expect(firstFragment.partialRow.isFirstPart).toBe(true);
        expect(firstFragment.partialRow.isLastPart).toBe(false);
      }

      const lastFragment = fragments[fragments.length - 1];
      if ('partialRow' in lastFragment && lastFragment.partialRow) {
        expect(lastFragment.partialRow.isFirstPart).toBe(false);
        expect(lastFragment.partialRow.isLastPart).toBe(true);
      }

      if (fragments.length > 2) {
        for (let i = 1; i < fragments.length - 1; i++) {
          const fragment = fragments[i];
          if ('partialRow' in fragment && fragment.partialRow) {
            expect(fragment.partialRow.isFirstPart).toBe(false);
            expect(fragment.partialRow.isLastPart).toBe(false);
          }
        }
      }
    });
  });

  describe('block-aware partial row height (SD-1612)', () => {
    it('accounts for paragraph spacing.before in partial row height', () => {
      const block = createMockTableBlock(1);
      block.rows[0].cells[0].paragraph = {
        kind: 'paragraph',
        id: 'p0' as BlockId,
        runs: [],
        attrs: { spacing: { before: 10 } },
      };

      const measure = createMockTableMeasure([100, 100], [80], [[20, 20, 20]]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 55,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return { page: mockPage, columnIndex: 0, cursorY: 0, contentBottom: 200 };
        },
        columnX: () => 0,
      });

      const partialFragments = fragments.filter((f) => 'partialRow' in f && f.partialRow);
      if (partialFragments.length > 0) {
        const partial = partialFragments[0].partialRow!;
        expect(partial.partialHeight).toBeGreaterThan(0);
      }
    });

    it('promotes fully rendered paragraph to totalHeight', () => {
      const block = createMockTableBlock(1);

      const measure = createMockTableMeasure([100], [80], [[15, 15]]);
      measure.rows[0].cells[0].paragraph!.totalHeight = 50;
      measure.rows[0].height = 50;

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 55,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return { page: mockPage, columnIndex: 0, cursorY: 0, contentBottom: 200 };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThanOrEqual(1);
    });

    it('does not change line-index bookkeeping', () => {
      const block = createMockTableBlock(1);
      block.rows[0].cells[0].paragraph = {
        kind: 'paragraph',
        id: 'p0' as BlockId,
        runs: [],
        attrs: { spacing: { before: 5, after: 5 } },
      };

      const measure = createMockTableMeasure([100, 100], [80], [[10, 10, 10, 10]]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 25,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return { page: mockPage, columnIndex: 0, cursorY: 0, contentBottom: 25 };
        },
        columnX: () => 0,
      });

      const partialFragments = fragments.filter((f) => 'partialRow' in f && f.partialRow);

      for (let i = 1; i < partialFragments.length; i++) {
        const prev = partialFragments[i - 1].partialRow!;
        const current = partialFragments[i].partialRow!;
        current.fromLineByCell.forEach((fromLine, idx) => {
          expect(fromLine).toBe(prev.toLineByCell[idx]);
        });
      }
    });

    it('partial-row fragment height includes cellSpacingPx', () => {
      const block = createMockTableBlock(1);
      const cellSpacingPx = 4;
      const measure = createMockTableMeasure([100], [60], [[20, 20, 20]], cellSpacingPx);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 35,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return { page: mockPage, columnIndex: 0, cursorY: 0, contentBottom: 200 };
        },
        columnX: () => 0,
      });

      const partialFragments = fragments.filter((f) => 'partialRow' in f && f.partialRow);

      if (partialFragments.length > 0) {
        const frag = partialFragments[0];
        expect(frag.height).toBeGreaterThan(frag.partialRow!.partialHeight);
      }
    });

    it('partial-row fragment height includes separate table borders', () => {
      const block = createMockTableBlock(1, undefined, {
        borderCollapse: 'separate',
        cellSpacing: 0,
      });
      const measure = createMockTableMeasure([100], [60], [[20, 20, 20]]);
      measure.tableBorderWidths = { top: 2, right: 1, bottom: 2, left: 1 };

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 30,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return { page: mockPage, columnIndex: 0, cursorY: 0, contentBottom: 200 };
        },
        columnX: () => 0,
      });

      const partialFragments = fragments.filter((f) => 'partialRow' in f && f.partialRow);

      if (partialFragments.length > 0) {
        const frag = partialFragments[0];
        expect(frag.height).toBeGreaterThan(frag.partialRow!.partialHeight);
      }
    });

    it('forced-split path does not produce blank fragments', () => {
      const block = createMockTableBlock(1);
      const measure = createMockTableMeasure([100], [1200], [[400, 400, 400]]);

      const fragments: TableFragment[] = [];
      let advanceCount = 0;
      const maxAdvances = 20;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 500,
        }),
        advanceColumn: (state) => {
          advanceCount++;
          if (advanceCount > maxAdvances) {
            throw new Error('Livelock detected: too many page advances');
          }
          return { page: mockPage, columnIndex: 0, cursorY: 0, contentBottom: 500 };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(0);

      for (const frag of fragments) {
        if ('partialRow' in frag && frag.partialRow) {
          const progress = frag.partialRow.toLineByCell.some((to, idx) => to > frag.partialRow!.fromLineByCell[idx]);
          expect(progress).toBe(true);
        }
      }
    });

    it('force-progress accounts for repeated headers to avoid livelock', () => {
      const block = createMockTableBlock(3, [{ repeatHeader: true }, undefined, undefined]);

      const measure = createMockTableMeasure([100], [200, 500, 30], [[200], [500], [30]]);

      const fragments: TableFragment[] = [];
      let advanceCount = 0;
      const maxAdvances = 30;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 100,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 600,
        }),
        advanceColumn: (state) => {
          advanceCount++;
          if (advanceCount > maxAdvances) {
            throw new Error('Livelock detected: repeated-header force-progress failed');
          }
          return { page: mockPage, columnIndex: 0, cursorY: 0, contentBottom: 600 };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(0);
      const bodyFragments = fragments.filter((f) => f.fromRow >= 1);
      expect(bodyFragments.length).toBeGreaterThan(0);
    });
  });

  describe('tableIndent handling', () => {
    describe('getTableIndentWidth - edge cases', () => {
      it('should handle undefined attrs', () => {
        const block = createMockTableBlock(1);
        block.attrs = undefined;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle missing tableIndent property', () => {
        const block = createMockTableBlock(1);
        block.attrs = { borderCollapse: 'collapse' } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle null tableIndent', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: null } as unknown as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle tableIndent as string (invalid type)', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: 'invalid' } as unknown as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle tableIndent as array (invalid type)', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: [50] } as unknown as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle tableIndent object without width property', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { type: 'dxa' } } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle tableIndent with string width', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: '50' } } as unknown as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle tableIndent with NaN width', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: NaN } } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle tableIndent with Infinity width', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: Infinity } } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle tableIndent with negative Infinity width', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: -Infinity } } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });

      it('should handle valid positive tableIndent width', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: 50 } } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(60);
        expect(fragments[0].width).toBe(50);
      });

      it('should handle valid negative tableIndent width', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: -20 } } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(-10);
        expect(fragments[0].width).toBe(120);
      });

      it('should handle zero tableIndent width', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: 0 } } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 10,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(10);
        expect(fragments[0].width).toBe(100);
      });
    });

    describe('applyTableIndent - width clamping', () => {
      it('should apply positive indent correctly', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: 30 } } as TableAttrs;
        const measure = createMockTableMeasure([200], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 200,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 0,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(30);
        expect(fragments[0].width).toBe(170);
      });

      it('should not shrink width when table already fits after positive indent', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: 30 } } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 200,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 0,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(30);
        expect(fragments[0].width).toBe(100);
      });

      it('should avoid double-shrinking when measure width already reflects tblGrid with tblInd', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: 1440 } } as TableAttrs;
        const measure = createMockTableMeasure([7910], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 9350,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 0,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(1440);
        expect(fragments[0].width).toBe(7910);
      });

      it('should apply negative indent correctly (extends into margin)', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: -40 } } as TableAttrs;
        const measure = createMockTableMeasure([200], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 200,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 0,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(-40);
        expect(fragments[0].width).toBe(240);
      });

      it('preserves width for wide tables with positive indent', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: 30 } } as TableAttrs;
        const measure = createMockTableMeasure([300, 300], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 500,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 0,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(30);
        expect(fragments[0].width).toBe(600);
      });

      it('should clamp width to 0 when indent exceeds width', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: 250 } } as TableAttrs;
        const measure = createMockTableMeasure([100], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 100,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 0,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(250);
        expect(fragments[0].width).toBe(0);
      });

      it('should handle zero indent (no change)', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: 0 } } as TableAttrs;
        const measure = createMockTableMeasure([150], [20]);

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 150,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 5,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(5);
        expect(fragments[0].width).toBe(150);
      });
    });

    describe('tableIndent integration scenarios', () => {
      it('should apply tableIndent consistently across multiple fragments (table splitting)', () => {
        const block = createMockTableBlock(10);
        block.attrs = { tableIndent: { width: 25 } } as TableAttrs;
        const measure = createMockTableMeasure([100], Array(10).fill(20));

        const fragments: TableFragment[] = [];
        let cursorY = 0;
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 200,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY,
            contentBottom: 100,
          }),
          advanceColumn: (state) => {
            cursorY = 0;
            return {
              page: mockPage,
              columnIndex: 0,
              cursorY: 0,
              contentBottom: 100,
            };
          },
          columnX: () => 0,
        });

        expect(fragments.length).toBeGreaterThan(1);
        fragments.forEach((fragment) => {
          expect(fragment.x).toBe(25);
          expect(fragment.width).toBe(100);
        });
      });

      it('should apply negative tableIndent consistently across fragments', () => {
        const block = createMockTableBlock(10);
        block.attrs = { tableIndent: { width: -15 } } as TableAttrs;
        const measure = createMockTableMeasure([100], Array(10).fill(20));

        const fragments: TableFragment[] = [];
        let cursorY = 0;
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 200,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY,
            contentBottom: 100,
          }),
          advanceColumn: (state) => {
            cursorY = 0;
            return {
              page: mockPage,
              columnIndex: 0,
              cursorY: 0,
              contentBottom: 100,
            };
          },
          columnX: () => 0,
        });

        expect(fragments.length).toBeGreaterThan(1);
        fragments.forEach((fragment) => {
          expect(fragment.x).toBe(-15);
          expect(fragment.width).toBe(115);
        });
      });

      it('should apply tableIndent to floating tables (monolithic layout)', () => {
        const block = createMockTableBlock(5, undefined, {
          tableProperties: { floatingTableProperties: { horizontalAnchor: 'page' } },
        });
        block.attrs = { ...block.attrs, tableIndent: { width: 40 } } as TableAttrs;
        const measure = createMockTableMeasure([100], Array(5).fill(20));

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 200,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 50,
          }),
          advanceColumn: (state) => state,
          columnX: () => 0,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(40);
        expect(fragments[0].width).toBe(100);
      });

      it('should apply tableIndent to tables with no rows but non-zero totalHeight', () => {
        const block = createMockTableBlock(0);
        block.attrs = { tableIndent: { width: 20 } } as TableAttrs;
        const measure = createMockTableMeasure([100], []);
        measure.totalHeight = 50;

        const fragments: TableFragment[] = [];
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 150,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 1000,
          }),
          advanceColumn: (state) => state,
          columnX: () => 0,
        });

        expect(fragments).toHaveLength(1);
        expect(fragments[0].x).toBe(20);
        expect(fragments[0].width).toBe(100);
      });

      it('should apply tableIndent to partial row fragments', () => {
        const block = createMockTableBlock(1);
        block.attrs = { tableIndent: { width: 30 } } as TableAttrs;
        const measure = createMockTableMeasure([100], [100], [[20, 20, 20, 20, 20]]);

        const fragments: TableFragment[] = [];
        let cursorY = 0;
        const mockPage = { fragments };

        layoutTableBlock({
          block,
          measure,
          columnWidth: 150,
          ensurePage: () => ({
            page: mockPage,
            columnIndex: 0,
            cursorY,
            contentBottom: cursorY + 40,
          }),
          advanceColumn: (state) => {
            cursorY = 0;
            return {
              page: mockPage,
              columnIndex: 0,
              cursorY: 0,
              contentBottom: 40,
            };
          },
          columnX: () => 0,
        });

        expect(fragments.length).toBeGreaterThan(1);
        fragments.forEach((fragment) => {
          expect(fragment.x).toBe(30);
          expect(fragment.width).toBe(100);
        });
      });
    });
  });

  describe('PM range functionality', () => {
    it('should compute PM ranges for basic table fragments', () => {
      const block = createMockTableBlock(2);
      (block.rows[0].cells[0].paragraph as ParagraphBlock).attrs = { pmStart: 5, pmEnd: 6 };
      (block.rows[0].cells[0].paragraph as ParagraphBlock).runs = [
        { kind: 'text', text: 'A', fontFamily: 'Arial', fontSize: 12 },
      ];

      (block.rows[0].cells[1].paragraph as ParagraphBlock).attrs = { pmStart: 8, pmEnd: 9 };
      (block.rows[0].cells[1].paragraph as ParagraphBlock).runs = [
        { kind: 'text', text: 'B', fontFamily: 'Arial', fontSize: 12 },
      ];

      (block.rows[1].cells[0].paragraph as ParagraphBlock).attrs = { pmStart: 12, pmEnd: 13 };
      (block.rows[1].cells[0].paragraph as ParagraphBlock).runs = [
        { kind: 'text', text: 'C', fontFamily: 'Arial', fontSize: 12 },
      ];

      (block.rows[1].cells[1].paragraph as ParagraphBlock).attrs = { pmStart: 15, pmEnd: 16 };
      (block.rows[1].cells[1].paragraph as ParagraphBlock).runs = [
        { kind: 'text', text: 'D', fontFamily: 'Arial', fontSize: 12 },
      ];

      const measure = createMockTableMeasure([100, 100], [20, 20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      const fragment = fragments[0];

      expect(fragment.pmStart).toBe(5);
      expect(fragment.pmEnd).toBe(16);
    });

    it('should compute PM ranges for multi-page table splits', () => {
      const block = createMockTableBlock(4);

      for (let i = 0; i < 4; i++) {
        const pmStart = i * 10;
        const pmEnd = pmStart + 5;

        (block.rows[i].cells[0].paragraph as ParagraphBlock).attrs = { pmStart, pmEnd };
        (block.rows[i].cells[0].paragraph as ParagraphBlock).runs = [
          { kind: 'text', text: `Row${i}`, fontFamily: 'Arial', fontSize: 12 },
        ];

        (block.rows[i].cells[1].paragraph as ParagraphBlock).attrs = { pmStart: pmStart + 7, pmEnd: pmEnd + 7 };
        (block.rows[i].cells[1].paragraph as ParagraphBlock).runs = [
          { kind: 'text', text: `Data${i}`, fontFamily: 'Arial', fontSize: 12 },
        ];
      }

      const measure = createMockTableMeasure([100, 100], [25, 25, 25, 25]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 60,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 60,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBe(2);

      expect(fragments[0].pmStart).toBe(0);
      expect(fragments[0].pmEnd).toBe(22);

      expect(fragments[1].pmStart).toBe(20);
      expect(fragments[1].pmEnd).toBe(42);
    });

    it('should compute PM ranges for partial row splits', () => {
      const block = createMockTableBlock(1);

      const paragraph0 = block.rows[0].cells[0].paragraph as ParagraphBlock;
      paragraph0.attrs = { pmStart: 5, pmEnd: 22 };
      paragraph0.runs = [
        { kind: 'text', text: 'Line1', fontFamily: 'Arial', fontSize: 12 },
        { kind: 'lineBreak' },
        { kind: 'text', text: 'Line2', fontFamily: 'Arial', fontSize: 12 },
        { kind: 'lineBreak' },
        { kind: 'text', text: 'Line3', fontFamily: 'Arial', fontSize: 12 },
      ];

      const paragraph1 = block.rows[0].cells[1].paragraph as ParagraphBlock;
      paragraph1.attrs = { pmStart: 24, pmEnd: 30 };
      paragraph1.runs = [{ kind: 'text', text: 'Cell1', fontFamily: 'Arial', fontSize: 12 }];

      const measure = createMockTableMeasure([100, 100], [60], [[20, 20, 20]]);

      if (measure.rows[0].cells[1]) {
        measure.rows[0].cells[1].paragraph = {
          kind: 'paragraph',
          lines: [
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 5,
              width: 100,
              ascent: 15,
              descent: 5,
              lineHeight: 20,
            },
          ],
          totalHeight: 20,
        };
      }

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 25,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 25,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBe(3);

      fragments.forEach((fragment) => {
        if (fragment.pmStart !== undefined && fragment.pmEnd !== undefined) {
          expect(typeof fragment.pmStart).toBe('number');
          expect(typeof fragment.pmEnd).toBe('number');
          expect(fragment.pmEnd).toBeGreaterThanOrEqual(fragment.pmStart);
        }
      });
    });

    it('should handle multi-block cells with PM ranges', () => {
      const block = createMockTableBlock(1);

      block.rows[0].cells[0].blocks = [
        {
          kind: 'paragraph',
          id: 'para1' as BlockId,
          runs: [{ kind: 'text', text: 'Block1', fontFamily: 'Arial', fontSize: 12, pmStart: 5, pmEnd: 11 }],
          attrs: { pmStart: 5, pmEnd: 11 },
        },
        {
          kind: 'paragraph',
          id: 'para2' as BlockId,
          runs: [{ kind: 'text', text: 'Block2', fontFamily: 'Arial', fontSize: 12, pmStart: 12, pmEnd: 18 }],
          attrs: { pmStart: 12, pmEnd: 18 },
        },
      ];
      delete block.rows[0].cells[0].paragraph;

      const measure = createMockTableMeasure([200], [40]);
      measure.rows[0].cells[0].blocks = [
        {
          kind: 'paragraph',
          lines: [
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 6,
              width: 50,
              ascent: 15,
              descent: 5,
              lineHeight: 20,
            },
          ],
          totalHeight: 20,
        },
        {
          kind: 'paragraph',
          lines: [
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 6,
              width: 50,
              ascent: 15,
              descent: 5,
              lineHeight: 20,
            },
          ],
          totalHeight: 20,
        },
      ];
      delete measure.rows[0].cells[0].paragraph;

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].pmStart).toBe(5);
      expect(fragments[0].pmEnd).toBe(18);
    });

    it('should handle edge case with mismatched block and measure lengths', () => {
      const block = createMockTableBlock(1);

      block.rows[0].cells[0].blocks = [
        {
          kind: 'paragraph',
          id: 'para1' as BlockId,
          runs: [{ kind: 'text', text: 'Block1', fontFamily: 'Arial', fontSize: 12, pmStart: 5, pmEnd: 11 }],
          attrs: { pmStart: 5, pmEnd: 11 },
        },
        {
          kind: 'paragraph',
          id: 'para2' as BlockId,
          runs: [{ kind: 'text', text: 'Block2', fontFamily: 'Arial', fontSize: 12, pmStart: 12, pmEnd: 18 }],
          attrs: { pmStart: 12, pmEnd: 18 },
        },
        {
          kind: 'paragraph',
          id: 'para3' as BlockId,
          runs: [{ kind: 'text', text: 'Block3', fontFamily: 'Arial', fontSize: 12, pmStart: 19, pmEnd: 25 }],
          attrs: { pmStart: 19, pmEnd: 25 },
        },
      ];
      delete block.rows[0].cells[0].paragraph;

      const measure = createMockTableMeasure([200], [40]);
      measure.rows[0].cells[0].blocks = [
        {
          kind: 'paragraph',
          lines: [
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 6,
              width: 50,
              ascent: 15,
              descent: 5,
              lineHeight: 20,
            },
          ],
          totalHeight: 20,
        },
        {
          kind: 'paragraph',
          lines: [
            {
              fromRun: 0,
              fromChar: 0,
              toRun: 0,
              toChar: 6,
              width: 50,
              ascent: 15,
              descent: 5,
              lineHeight: 20,
            },
          ],
          totalHeight: 20,
        },
      ];
      delete measure.rows[0].cells[0].paragraph;

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].pmStart).toBe(5);
      expect(fragments[0].pmEnd).toBe(18);
    });

    it('should handle partial row with out-of-bounds cellIndex', () => {
      const block = createMockTableBlock(1);

      (block.rows[0].cells[0].paragraph as ParagraphBlock).attrs = { pmStart: 5, pmEnd: 10 };
      (block.rows[0].cells[0].paragraph as ParagraphBlock).runs = [
        { kind: 'text', text: 'Cell0', fontFamily: 'Arial', fontSize: 12 },
      ];

      (block.rows[0].cells[1].paragraph as ParagraphBlock).attrs = { pmStart: 12, pmEnd: 17 };
      (block.rows[0].cells[1].paragraph as ParagraphBlock).runs = [
        { kind: 'text', text: 'Cell1', fontFamily: 'Arial', fontSize: 12 },
      ];

      const measure = createMockTableMeasure(
        [100, 100],
        [60],
        [
          [20, 20, 20],
          [20, 20, 20],
        ],
      );

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: cursorY + 25,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 25,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(0);

      fragments.forEach((fragment) => {
        if (fragment.pmStart !== undefined) {
          expect(typeof fragment.pmStart).toBe('number');
        }
        if (fragment.pmEnd !== undefined) {
          expect(typeof fragment.pmEnd).toBe('number');
          if (fragment.pmStart !== undefined) {
            expect(fragment.pmEnd).toBeGreaterThanOrEqual(fragment.pmStart);
          }
        }
      });
    });

    it('should handle empty cells gracefully', () => {
      const block = createMockTableBlock(1);

      (block.rows[0].cells[0].paragraph as ParagraphBlock).runs = [];

      (block.rows[0].cells[1].paragraph as ParagraphBlock).attrs = { pmStart: 12, pmEnd: 17 };
      (block.rows[0].cells[1].paragraph as ParagraphBlock).runs = [
        { kind: 'text', text: 'Cell1', fontFamily: 'Arial', fontSize: 12 },
      ];

      const measure = createMockTableMeasure([100, 100], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].pmStart).toBe(12);
      expect(fragments[0].pmEnd).toBe(17);
    });

    it('should handle cells without PM range metadata', () => {
      const block = createMockTableBlock(1);

      (block.rows[0].cells[0].paragraph as ParagraphBlock).runs = [
        { kind: 'text', text: 'NoPM', fontFamily: 'Arial', fontSize: 12 },
      ];
      (block.rows[0].cells[1].paragraph as ParagraphBlock).runs = [
        { kind: 'text', text: 'AlsoNoPM', fontFamily: 'Arial', fontSize: 12 },
      ];

      const measure = createMockTableMeasure([100, 100], [20]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].pmStart).toBeUndefined();
      expect(fragments[0].pmEnd).toBeUndefined();
    });

    it('should compute correct PM ranges for table continuations with repeat headers', () => {
      const block = createMockTableBlock(5, [
        { repeatHeader: true },
        { repeatHeader: false },
        { repeatHeader: false },
        { repeatHeader: false },
        { repeatHeader: false },
      ]);

      for (let i = 0; i < 5; i++) {
        const pmStart = i * 10;
        const pmEnd = pmStart + 5;

        (block.rows[i].cells[0].paragraph as ParagraphBlock).attrs = { pmStart, pmEnd };
        (block.rows[i].cells[0].paragraph as ParagraphBlock).runs = [
          { kind: 'text', text: `Row${i}`, fontFamily: 'Arial', fontSize: 12 },
        ];

        (block.rows[i].cells[1].paragraph as ParagraphBlock).attrs = { pmStart: pmStart + 6, pmEnd: pmEnd + 6 };
        (block.rows[i].cells[1].paragraph as ParagraphBlock).runs = [
          { kind: 'text', text: `Data${i}`, fontFamily: 'Arial', fontSize: 12 },
        ];
      }

      const measure = createMockTableMeasure([100, 100], [20, 20, 20, 20, 20]);

      const fragments: TableFragment[] = [];
      let cursorY = 0;
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 200,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY,
          contentBottom: 50,
        }),
        advanceColumn: (state) => {
          cursorY = 0;
          return {
            page: mockPage,
            columnIndex: 0,
            cursorY: 0,
            contentBottom: 50,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThan(1);

      expect(fragments[0].pmStart).toBe(0);
      expect(fragments[0].pmEnd).toBeDefined();

      if (fragments.length > 1) {
        expect(fragments[1].pmStart).toBeGreaterThan(15);
      }
    });
  });

  describe('column width rescaling (SD-1859)', () => {
    it('does not rescale auto-width tables whose measured grid exceeds the section width', () => {
      const block = createMockTableBlock(2);
      const measure = createMockTableMeasure([250, 200, 250], [30, 30]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 450,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      const fragment = fragments[0];

      expect(fragment.width).toBe(700);
      expect(fragment.x).toBe(0);
      expect(fragment.columnWidths).toBeUndefined();
    });

    it('should rescale column widths when table is wider than section content width', () => {
      const block = createMockTableBlock(2, undefined, {
        tableWidth: { value: 5000, type: 'pct' },
      });
      const measure = createMockTableMeasure([250, 200, 250], [30, 30]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 450,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      const fragment = fragments[0];

      expect(fragment.width).toBe(450);

      expect(fragment.columnWidths).toBeDefined();
      expect(fragment.columnWidths!.length).toBe(3);

      const sum = fragment.columnWidths!.reduce((a, b) => a + b, 0);
      expect(sum).toBe(450);

      expect(fragment.columnWidths![0]).toBeGreaterThan(fragment.columnWidths![1]);
      expect(fragment.columnWidths![0]).toBeCloseTo(fragment.columnWidths![2], -1);
    });

    it('should not set fragment columnWidths when table fits within section width', () => {
      const block = createMockTableBlock(2);
      const measure = createMockTableMeasure([100, 150, 100], [30, 30]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 450,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      expect(fragments[0].columnWidths).toBeUndefined();
    });

    it('should rescale column widths on paginated table fragments', () => {
      const block = createMockTableBlock(4, undefined, {
        tableWidth: { value: 5000, type: 'pct' },
      });
      const measure = createMockTableMeasure([300, 300], [200, 200, 200, 200]);

      const fragments: TableFragment[] = [];
      let pageIndex = 0;

      layoutTableBlock({
        block,
        measure,
        columnWidth: 400,
        ensurePage: () => ({
          page: { fragments },
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 500,
        }),
        advanceColumn: (state) => {
          pageIndex++;
          return {
            ...state,
            cursorY: 0,
            contentBottom: 500,
          };
        },
        columnX: () => 0,
      });

      expect(fragments.length).toBeGreaterThanOrEqual(1);

      for (const fragment of fragments) {
        expect(fragment.columnWidths).toBeDefined();
        const sum = fragment.columnWidths!.reduce((a, b) => a + b, 0);
        expect(sum).toBe(400);
      }
    });

    it('should generate metadata boundaries from rescaled column widths when table is clamped', () => {
      const block = createMockTableBlock(2, undefined, {
        tableWidth: { value: 5000, type: 'pct' },
      });
      const measure = createMockTableMeasure([250, 200, 250], [30, 30]);

      const fragments: TableFragment[] = [];
      const mockPage = { fragments };

      layoutTableBlock({
        block,
        measure,
        columnWidth: 450,
        ensurePage: () => ({
          page: mockPage,
          columnIndex: 0,
          cursorY: 0,
          contentBottom: 1000,
        }),
        advanceColumn: (state) => state,
        columnX: () => 0,
      });

      expect(fragments).toHaveLength(1);
      const fragment = fragments[0];
      const boundaries = fragment.metadata?.columnBoundaries;

      expect(fragment.columnWidths).toBeDefined();
      expect(boundaries).toBeDefined();
      expect(boundaries!.map((boundary) => boundary.width)).toEqual(fragment.columnWidths);

      const lastBoundary = boundaries![boundaries!.length - 1];
      expect(lastBoundary.x + lastBoundary.width).toBe(fragment.width);
    });
  });
});

describe('SD-5834 repeating header start', () => {
  function paginateMidPageHeader(nextPageHeight = 100) {
    const paginator = createPaginator({
      margins: { left: 0, right: 0 },
      getActiveTopMargin: () => 0,
      getActiveBottomMargin: () => 0,
      getActiveHeaderDistance: () => 0,
      getActiveFooterDistance: () => 0,
      getActivePageSize: () => ({ w: 400, h: paginator.pages.length === 0 ? 100 : nextPageHeight }),
      getDefaultPageSize: () => ({ w: 400, h: 100 }),
      getActiveColumns: () => ({ count: 2, gap: 0 }),
      createPage: (number, margins, size) => ({ number, margins, size, fragments: [] }),
    });
    const state = paginator.ensurePage();
    state.page.fragments.push(createDummyFragment());
    state.cursorY = 80;
    state.maxCursorY = 80;
    state.constraintBoundaries = [{ y: 80, columns: { count: 2, gap: 0 } }];
    state.activeConstraintIndex = 0;
    layoutTableBlock({
      block: createMockTableBlock(2, [{ repeatHeader: true }, {}]),
      measure: createMockTableMeasure([100, 100], [40, 20], [[20, 20], [20]]),
      columnWidth: 200,
      ensurePage: paginator.ensurePage,
      advanceColumn: paginator.advanceColumn,
      columnX: (state) => state.columnIndex * 200,
    });
    return paginator.pages;
  }

  it('skips short mid-page columns until the whole repeating header fits', () => {
    const pages = paginateMidPageHeader();
    expect(pages[0].fragments).toHaveLength(1);
    const first = pages[1].fragments[0] as TableFragment;
    expect(first.fromRow).toBe(0);
    expect(first.partialRow?.rowIndex).not.toBe(0);
    expect(first.toRow).toBe(2);
  });

  it('retains partial-row progress if destination page geometry makes the header oversized', () => {
    const pages = paginateMidPageHeader(30);
    expect(pages[0].fragments).toHaveLength(1);
    expect(pages.length).toBeGreaterThan(1);
    const fragments = pages
      .flatMap((page) => page.fragments)
      .filter((fragment) => fragment.blockId === 'test-table') as TableFragment[];
    expect(fragments.some((fragment) => fragment.partialRow?.rowIndex === 0)).toBe(true);
    expect(fragments.at(-1)?.toRow).toBe(2);
  });

  function paginateHeader(rowHeights: number[], headerCount: number) {
    const block = createMockTableBlock(
      rowHeights.length,
      rowHeights.map((_, index) => ({ repeatHeader: index < headerCount })),
    );
    const measure = createMockTableMeasure(
      [100, 100],
      rowHeights,
      rowHeights.map((height) => Array.from({ length: height / 20 }, () => 20)),
    );
    const pages = [{ fragments: [createDummyFragment()] }];
    let state = { page: pages[0], columnIndex: 0, cursorY: 80, contentBottom: 100, topMargin: 0 };
    layoutTableBlock({
      block,
      measure,
      columnWidth: 200,
      ensurePage: () => state,
      advanceColumn: () => {
        const page = { fragments: [] as TableFragment[] };
        pages.push(page);
        state = { ...state, page, cursorY: 0 };
        return state;
      },
      columnX: () => 0,
    });
    return pages;
  }

  it('moves a repeating two-line header intact to the next page', () => {
    const pages = paginateHeader([40, 20, 20, 20, 20], 1);
    expect(pages[0].fragments).toHaveLength(1);
    expect(pages[1].fragments[0].fromRow).toBe(0);
    expect(pages[1].fragments[0].partialRow?.rowIndex).not.toBe(0);
    expect(pages[2].fragments[0].repeatHeaderCount).toBe(1);
  });

  it('moves the complete contiguous header group when it fits a fresh page', () => {
    const pages = paginateHeader([20, 20, 20, 20, 20, 20], 2);
    expect(pages[0].fragments).toHaveLength(1);
    expect(pages[1].fragments[0].fromRow).toBe(0);
    expect(pages[1].fragments[0].toRow).toBeGreaterThanOrEqual(2);
    expect(pages[2].fragments[0].repeatHeaderCount).toBe(2);
  });
});
