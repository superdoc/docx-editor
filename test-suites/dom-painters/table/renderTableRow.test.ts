import '../setup-dom.ts';
import { beforeEach, describe, expect, it } from 'bun:test';
import { renderTableRow } from '../../../packages/layout-engine/painters/dom/src/table/renderTableRow.js';
import { describeChildren } from '../test-utils/describe-element.js';

const makeParagraph = (trackedChangesMode?: string, trackedChangesEnabled?: boolean) => ({
  kind: 'paragraph',
  id: 'p1',
  runs: [],
  attrs: { trackedChangesMode, trackedChangesEnabled },
});

const LAYOUT_ONLY_STYLES = new Set(['position', 'box-sizing', 'overflow', 'pointer-events', 'z-index']);
const OVERLAY_BOX_STYLES = new Set(['left', 'top', 'width', 'height']);
const isThinDoubleOverlay = (element: Element) => element.classList.contains('superdoc-thin-double-border-overlay');
const PAINTED_BORDERS = {
  keepStyle: (property: string, element: Element) =>
    isThinDoubleOverlay(element) ? OVERLAY_BOX_STYLES.has(property) : !LAYOUT_ONLY_STYLES.has(property),
  skipChildren: (element: Element) =>
    element.hasAttribute('data-superdoc-table-row-role') || isThinDoubleOverlay(element),
};

describe('renderTableRow', () => {
  let doc: Document;
  let container: HTMLElement;

  beforeEach(() => {
    doc = document.implementation.createHTMLDocument('table-row');
    container = doc.createElement('div');
  });

  const createDeps = (overrides: Record<string, unknown> = {}) => ({
    doc,
    container,
    rowIndex: 3,
    y: 0,
    rowMeasure: {
      height: 20,
      cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
    },
    row: {
      id: 'row-1',
      cells: [{ id: 'cell-1', blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }] }],
    },
    totalRows: 10,
    tableBorders: {
      top: { style: 'single', width: 1, color: '#000000' },
      bottom: { style: 'single', width: 1, color: '#000000' },
      left: { style: 'single', width: 1, color: '#000000' },
      right: { style: 'single', width: 1, color: '#000000' },
      insideH: { style: 'single', width: 1, color: '#111111' },
      insideV: { style: 'single', width: 1, color: '#222222' },
    },
    columnWidths: [100],
    allRowHeights: [20, 20, 20, 20, 20, 20, 20, 20, 20, 20],
    tableIndent: 0,
    context: { sectionIndex: 0, pageIndex: 0, columnIndex: 0 },
    renderLine: () => doc.createElement('div'),
    applySdtDataset: () => {},
    cellSpacingPx: 6,
    ...overrides,
  });

  const takePaintedRow = (): string => {
    const painted = describeChildren(container, PAINTED_BORDERS);
    container.replaceChildren();
    return painted;
  };

  const expectPaintedRows = async (name: string, ...rows: string[]): Promise<void> => {
    expect(rows.join('--- next row ---\n')).toBe(await Bun.file(new URL(`./__snapshots__/renderTableRow/${name}.txt`, import.meta.url)).text());
  };

  it('carries a diagonal-only cell border through row resolution into paint', async () => {
    const tl2br = { style: 'single', width: 4 / 3, color: '#000080' };
    renderTableRow(
      createDeps({
        tableBorders: undefined,
        row: { id: 'row-1', cells: [{ id: 'cell-1', attrs: { borders: { tl2br } }, blocks: [] }] },
      }) as never,
    );
    await expectPaintedRows('diagonal-only-cell', takePaintedRow());
  });

  it('keeps table top, insideH, and bottom borders when RTL cells define only diagonals', async () => {
    const outer = { style: 'single' as const, width: 2 / 3, color: '#000000' };
    const redDivider = { style: 'single' as const, width: 4, color: '#FF0000' };
    const diagonal = { style: 'single' as const, width: 2 / 3, color: '#000000' };
    const tableBorders = { top: outer, bottom: outer, insideH: redDivider };
    const rowMeasure = { height: 20, cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }] };
    const firstRow = {
      id: 'first',
      cells: [{ id: 'a', attrs: { borders: { tl2br: diagonal, tr2bl: diagonal } }, blocks: [] }],
    };
    const secondRow = {
      id: 'second',
      cells: [{ id: 'b', attrs: { borders: { tl2br: diagonal, tr2bl: diagonal } }, blocks: [] }],
    };

    renderTableRow(
      createDeps({
        rowIndex: 0,
        totalRows: 2,
        cellSpacingPx: 0,
        isRtl: true,
        tableBorders,
        rowMeasure,
        row: firstRow,
        nextRow: secondRow,
        nextRowMeasure: rowMeasure,
      }) as never,
    );
    const upperRow = takePaintedRow();
    renderTableRow(
      createDeps({
        rowIndex: 1,
        totalRows: 2,
        cellSpacingPx: 0,
        isRtl: true,
        tableBorders,
        rowMeasure,
        row: secondRow,
        prevRow: firstRow,
        prevRowMeasure: rowMeasure,
      }) as never,
    );
    await expectPaintedRows('rtl-diagonal-cells-keep-table-edges', upperRow, takePaintedRow());
  });

  it('does not draw insideH on top edge for continuation fragments with cell spacing', async () => {
    renderTableRow(createDeps({ continuesFromPrev: true }) as never);
    await expectPaintedRows('continuation-from-previous-with-spacing', takePaintedRow());
  });

  it('does not draw insideH on bottom edge before continuation with cell spacing', async () => {
    renderTableRow(createDeps({ continuesOnNext: true }) as never);
    await expectPaintedRows('continues-on-next-with-spacing', takePaintedRow());
  });

  it('applies the table right border to a merged cell that spans the final column in collapsed mode', async () => {
    renderTableRow(
      createDeps({
        rowIndex: 0,
        totalRows: 5,
        cellSpacingPx: 0,
        columnWidths: [100, 100],
        rowMeasure: {
          height: 20,
          cells: [{ width: 200, height: 20, gridColumnStart: 0, colSpan: 2, rowSpan: 1 }],
        },
      }) as never,
    );
    await expectPaintedRows('merged-cell-spans-final-column', takePaintedRow());
  });

  it('falls back to the table right border when an explicit-border cell spans the final column', async () => {
    renderTableRow(
      createDeps({
        rowIndex: 0,
        totalRows: 5,
        cellSpacingPx: 0,
        columnWidths: [100, 100],
        rowMeasure: {
          height: 20,
          cells: [{ width: 200, height: 20, gridColumnStart: 0, colSpan: 2, rowSpan: 1 }],
        },
        row: {
          id: 'row-1',
          cells: [
            {
              id: 'cell-1',
              attrs: {
                borders: {
                  top: { style: 'single', width: 2, color: '#123456' },
                },
              },
              blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }],
            },
          ],
        },
      }) as never,
    );
    await expectPaintedRows('explicit-border-cell-spans-final-column', takePaintedRow());
  });

  const collapsedStyleRow = (overrides: Record<string, unknown> = {}) =>
    createDeps({
      rowIndex: 0,
      totalRows: 6,
      cellSpacingPx: 0,
      ...overrides,
    });
  const noneBorder = { none: true };
  const allNoneOverride = {
    id: 'row-next',
    attrs: {
      borders: {
        top: noneBorder,
        bottom: noneBorder,
        left: noneBorder,
        right: noneBorder,
        insideH: noneBorder,
        insideV: noneBorder,
      },
    },
    cells: [{ id: 'cell-next', blocks: [{ kind: 'paragraph', id: 'pn', runs: [] }] }],
  };

  it('closes the grid by drawing its own bottom when the next row suppresses the shared edge (tblPrEx none)', async () => {
    renderTableRow(collapsedStyleRow({ nextRow: allNoneOverride }) as never);
    await expectPaintedRows('next-row-tblprex-none-closes-grid', takePaintedRow());
  });

  it('does not draw an interior bottom when the next row has no override (lower cell owns it, no doubling)', async () => {
    renderTableRow(collapsedStyleRow() as never);
    await expectPaintedRows('next-row-without-override', takePaintedRow());
  });

  it('does not draw an interior bottom when the next row override keeps a present shared edge', async () => {
    renderTableRow(
      collapsedStyleRow({
        nextRow: {
          id: 'row-next',
          attrs: { borders: { insideH: { style: 'single', width: 1, color: '#D9D9D9' } } },
          cells: [{ id: 'cell-next', blocks: [{ kind: 'paragraph', id: 'pn', runs: [] }] }],
        },
      }) as never,
    );
    await expectPaintedRows('next-row-override-keeps-shared-edge', takePaintedRow());
  });

  const twoCellRow = (cell0Borders: unknown, cell1Borders: unknown) =>
    createDeps({
      rowIndex: 0,
      totalRows: 1,
      cellSpacingPx: 0,
      columnWidths: [100, 100],
      rowMeasure: {
        height: 20,
        cells: [
          { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
          { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
        ],
      },
      row: {
        id: 'row-1',
        cells: [
          { id: 'cell-1', attrs: { borders: cell0Borders }, blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }] },
          { id: 'cell-2', attrs: { borders: cell1Borders }, blocks: [{ kind: 'paragraph', id: 'p2', runs: [] }] },
        ],
      },
    });
  const noneSpec = { style: 'none' as const, width: 0 };
  const bottomOnly = {
    top: noneSpec,
    right: noneSpec,
    bottom: { style: 'single' as const, width: 1, color: '#000000' },
    left: noneSpec,
  };

  it('suppresses an interior vertical divider when BOTH adjacent cells set the shared edge to nil', async () => {
    renderTableRow(twoCellRow(bottomOnly, bottomOnly) as never);
    await expectPaintedRows('both-cells-nil-shared-vertical-edge', takePaintedRow());
  });

  it('still inherits the table insideV divider when only ONE side is explicitly nil (the other is unset)', async () => {
    renderTableRow(twoCellRow({ bottom: { style: 'single', width: 1, color: '#000000' } }, bottomOnly) as never);
    await expectPaintedRows('one-cell-nil-shared-vertical-edge', takePaintedRow());
  });

  it('keeps a uniform double-border rectangle on one cell so its corners can join', async () => {
    const redDouble = { style: 'double' as const, width: 2, color: '#C00000' };
    const ring = { top: redDouble, right: redDouble, bottom: redDouble, left: redDouble };
    renderTableRow(
      createDeps({
        rowIndex: 1,
        totalRows: 3,
        cellSpacingPx: 0,
        columnWidths: [100, 100],
        rowMeasure: {
          height: 20,
          cells: [
            { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
            { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
          ],
        },
        row: {
          id: 'row-1',
          cells: [
            { id: 'cell-1', attrs: { borders: ring }, blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }] },
            {
              id: 'cell-2',
              attrs: { borders: { left: redDouble } },
              blocks: [{ kind: 'paragraph', id: 'p2', runs: [] }],
            },
          ],
        },
      }) as never,
    );
    await expectPaintedRows('double-ring-keeps-corners', takePaintedRow());
  });

  it('defers a mirrored top edge to the complete double-border cell above', async () => {
    const redDouble = { style: 'double' as const, width: 2, color: '#C00000' };
    const ring = { top: redDouble, right: redDouble, bottom: redDouble, left: redDouble };
    renderTableRow(
      createDeps({
        rowIndex: 1,
        totalRows: 3,
        cellSpacingPx: 0,
        prevRowMeasure: {
          height: 20,
          cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
        },
        prevRow: {
          id: 'row-0',
          cells: [{ id: 'cell-0', attrs: { borders: ring }, blocks: [{ kind: 'paragraph', id: 'p0', runs: [] }] }],
        },
        row: {
          id: 'row-1',
          cells: [
            {
              id: 'cell-1',
              attrs: { borders: { top: redDouble } },
              blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }],
            },
          ],
        },
      }) as never,
    );
    await expectPaintedRows('top-defers-to-double-ring-above', takePaintedRow());
  });

  const sparseRow = (overrides: Record<string, unknown> = {}) =>
    createDeps({
      rowIndex: 2,
      totalRows: 6,
      cellSpacingPx: 0,
      columnWidths: [100, 100, 100, 100],
      rowMeasure: { height: 20, cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }] },
      row: { id: 'row-x', cells: [{ id: 'c', blocks: [{ kind: 'paragraph', id: 'p', runs: [] }] }] },
      ...overrides,
    });

  it('does not draw a right border on a leftmost cell of a rowspan-continuation row', async () => {
    renderTableRow(sparseRow({ rowOccupiedRightCol: 4 }) as never);
    await expectPaintedRows('rowspan-continuation-leftmost-cell', takePaintedRow());
  });

  it('does not treat a rowspan-covered column below a spanning cell as a gridAfter gap', async () => {
    renderTableRow(
      sparseRow({
        rowMeasure: { height: 20, cells: [{ width: 400, height: 20, gridColumnStart: 0, colSpan: 4, rowSpan: 1 }] },
        nextRowOccupiedRightCol: 4,
      }) as never,
    );
    await expectPaintedRows('rowspan-covered-column-is-not-grid-after', takePaintedRow());
  });

  it('still treats a genuine gridAfter gap as a bottom boundary (SD-3345 preserved)', async () => {
    renderTableRow(
      sparseRow({
        rowMeasure: { height: 20, cells: [{ width: 400, height: 20, gridColumnStart: 0, colSpan: 4, rowSpan: 1 }] },
        nextRowOccupiedRightCol: 2,
      }) as never,
    );
    await expectPaintedRows('grid-after-gap-is-bottom-boundary', takePaintedRow());
  });

  it('applies the table bottom border to a rowspan cell that reaches the final row', async () => {
    renderTableRow(
      createDeps({
        rowIndex: 3,
        totalRows: 5,
        cellSpacingPx: 0,
        columnWidths: [100, 100],
        rowMeasure: {
          height: 20,
          cells: [{ width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 2 }],
        },
      }) as never,
    );
    await expectPaintedRows('rowspan-cell-reaches-final-row', takePaintedRow());
  });

  describe('row-level border override (w:tblPrEx)', () => {
    const D9 = { style: 'single' as const, width: 1, color: '#D9D9D9' };
    const rowBorderOverride = { top: D9, right: D9, bottom: D9, left: D9, insideH: D9, insideV: D9 };

    it('applies the row border override over the table borders for that row', async () => {
      renderTableRow(
        createDeps({
          rowIndex: 0,
          totalRows: 1,
          cellSpacingPx: 0,
          columnWidths: [100],
          rowMeasure: {
            height: 20,
            cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
          },
          row: {
            id: 'row-1',
            cells: [{ id: 'cell-1', blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }] }],
            attrs: { borders: rowBorderOverride },
          },
        }) as never,
      );
      await expectPaintedRows('row-override-over-table-borders', takePaintedRow());
    });

    it('draws the row override even when the table borders are explicitly none (FWC form rows)', async () => {
      const none = { none: true as const };
      renderTableRow(
        createDeps({
          rowIndex: 1,
          totalRows: 3,
          cellSpacingPx: 0,
          columnWidths: [100],
          tableBorders: { top: none, right: none, bottom: none, left: none, insideH: none, insideV: none },
          rowMeasure: {
            height: 20,
            cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
          },
          row: {
            id: 'row-1',
            cells: [{ id: 'cell-1', blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }] }],
            attrs: { borders: rowBorderOverride },
          },
        }) as never,
      );
      await expectPaintedRows('row-override-over-none-table-borders', takePaintedRow());
    });

    it('leaves table borders unchanged for a row without an override (callout row)', async () => {
      renderTableRow(
        createDeps({
          rowIndex: 0,
          totalRows: 1,
          cellSpacingPx: 0,
          columnWidths: [100],
          rowMeasure: {
            height: 20,
            cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
          },
          row: {
            id: 'row-1',
            cells: [{ id: 'cell-1', blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }] }],
          },
        }) as never,
      );
      await expectPaintedRows('row-without-override', takePaintedRow());
    });
  });

  describe('trailing gridAfter columns (w:gridAfter)', () => {
    it('draws the right border on the rightmost real cell when gridAfter pads the grid', async () => {
      renderTableRow(
        createDeps({
          rowIndex: 0,
          totalRows: 1,
          cellSpacingPx: 0,
          columnWidths: [100, 100, 20],
          rowMeasure: {
            height: 20,
            cells: [
              { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
              { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
            ],
          },
          row: {
            id: 'row-1',
            cells: [
              { id: 'c0', blocks: [{ kind: 'paragraph', id: 'p0', runs: [] }] },
              { id: 'c1', blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }] },
            ],
          },
        }) as never,
      );
      await expectPaintedRows('grid-after-rightmost-real-cell', takePaintedRow());
    });
  });

  describe('collapsed cell-border conflict resolution (ECMA-376 §17.4.66, SD-3345)', () => {
    const B = { style: 'single' as const, width: 1.333, color: '#BDD7EE' };
    const allSides = { top: B, right: B, bottom: B, left: B };

    it('gives the shared edge below a double ring to a higher-weight dot-dash border', async () => {
      const double = { style: 'double' as const, width: 1, color: '#1F3864' };
      const dotDash = { style: 'dotDash' as const, width: 1, color: '#E55A2A' };
      const measure = { height: 20, cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }] };
      const upper = {
        id: 'upper',
        cells: [
          {
            id: 'double',
            attrs: { borders: { top: double, right: double, bottom: double, left: double } },
            blocks: [],
          },
        ],
      };
      const lower = { id: 'lower', cells: [{ id: 'dot-dash', attrs: { borders: { top: dotDash } }, blocks: [] }] };

      renderTableRow(
        createDeps({
          rowIndex: 0,
          totalRows: 2,
          cellSpacingPx: 0,
          tableBorders: undefined,
          rowMeasure: measure,
          row: upper,
          nextRow: lower,
          nextRowMeasure: measure,
        }) as never,
      );
      const upperRow = takePaintedRow();
      renderTableRow(
        createDeps({
          rowIndex: 1,
          totalRows: 2,
          cellSpacingPx: 0,
          tableBorders: undefined,
          rowMeasure: measure,
          row: lower,
          prevRow: upper,
          prevRowMeasure: measure,
        }) as never,
      );
      await expectPaintedRows('dot-dash-wins-below-double-ring', upperRow, takePaintedRow());
    });

    it('keeps an authored dashSmallGap top above E.2 P when the preceding cell has a single bottom', async () => {
      const single = { style: 'single' as const, width: 2 / 3, color: '#000000' };
      const smallGap = { style: 'dashSmallGap' as const, width: 2 / 3, color: '#000000' };
      const measure = { height: 20, cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }] };
      const upper = { id: 'previous', cells: [{ id: 'P-above', attrs: { borders: { bottom: single } }, blocks: [] }] };
      const lower = { id: 'E.2', cells: [{ id: 'P', attrs: { borders: { top: smallGap } }, blocks: [] }] };
      renderTableRow(
        createDeps({
          rowIndex: 1,
          totalRows: 3,
          cellSpacingPx: 0,
          tableBorders: undefined,
          rowMeasure: measure,
          row: lower,
          prevRow: upper,
          prevRowMeasure: measure,
        }) as never,
      );
      await expectPaintedRows('dash-small-gap-top-over-single-bottom', takePaintedRow());
    });

    it('resolves a merged double-ring bottom across both lower cells', async () => {
      const double = { style: 'double' as const, width: 1, color: '#1F3864' };
      const dotDash = { style: 'dotDash' as const, width: 1, color: '#E55A2A' };
      const single = { style: 'single' as const, width: 1, color: '#000000' };
      const upperMeasure = {
        height: 20,
        cells: [{ width: 200, height: 20, gridColumnStart: 0, colSpan: 2, rowSpan: 1 }],
      };
      const lowerMeasure = {
        height: 20,
        cells: [
          { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
          { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
        ],
      };
      const upper = {
        id: 'upper',
        cells: [
          { id: 'ring', attrs: { borders: { top: double, right: double, bottom: double, left: double } }, blocks: [] },
        ],
      };
      const lower = {
        id: 'lower',
        cells: [
          { id: 'strong', attrs: { borders: { top: dotDash } }, blocks: [] },
          { id: 'weak', attrs: { borders: { top: single } }, blocks: [] },
        ],
      };

      renderTableRow(
        createDeps({
          rowIndex: 0,
          totalRows: 2,
          cellSpacingPx: 0,
          tableBorders: undefined,
          columnWidths: [100, 100],
          rowMeasure: upperMeasure,
          row: upper,
          nextRow: lower,
          nextRowMeasure: lowerMeasure,
        }) as never,
      );
      const upperRow = takePaintedRow();
      renderTableRow(
        createDeps({
          rowIndex: 1,
          totalRows: 2,
          cellSpacingPx: 0,
          tableBorders: undefined,
          columnWidths: [100, 100],
          rowMeasure: lowerMeasure,
          row: lower,
          prevRow: upper,
          prevRowMeasure: upperMeasure,
        }) as never,
      );
      await expectPaintedRows('merged-double-ring-over-two-cells', upperRow, takePaintedRow());
    });

    it('draws a shared interior vertical edge once (no doubling) for adjacent cells with identical borders', async () => {
      renderTableRow(
        createDeps({
          rowIndex: 0,
          totalRows: 2,
          cellSpacingPx: 0,
          columnWidths: [100, 100],
          tableBorders: undefined,
          rowMeasure: {
            height: 20,
            cells: [
              { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
              { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
            ],
          },
          row: {
            id: 'r',
            cells: [
              { id: 'c0', attrs: { borders: allSides }, blocks: [{ kind: 'paragraph', id: 'p0', runs: [] }] },
              { id: 'c1', attrs: { borders: allSides }, blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }] },
            ],
          },
        }) as never,
      );
      await expectPaintedRows('shared-vertical-edge-drawn-once', takePaintedRow());
    });

    it('keeps BOTH side borders on a cell whose neighbors are borderless (SD-3345 RTL start/end)', async () => {
      const start = { style: 'single' as const, width: 2, color: '#FF0000' };
      const end = { style: 'single' as const, width: 2, color: '#0000FF' };
      renderTableRow(
        createDeps({
          rowIndex: 0,
          totalRows: 1,
          cellSpacingPx: 0,
          columnWidths: [100, 100, 100],
          tableBorders: undefined,
          rowMeasure: {
            height: 20,
            cells: [
              { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
              { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
              { width: 100, height: 20, gridColumnStart: 2, colSpan: 1, rowSpan: 1 },
            ],
          },
          row: {
            id: 'r',
            cells: [
              {
                id: 'c0',
                attrs: { borders: { left: start, right: end } },
                blocks: [{ kind: 'paragraph', id: 'p0', runs: [] }],
              },
              { id: 'c1', attrs: {}, blocks: [{ kind: 'paragraph', id: 'p1', runs: [] }] },
              { id: 'c2', attrs: {}, blocks: [{ kind: 'paragraph', id: 'p2', runs: [] }] },
            ],
          },
        }) as never,
      );
      await expectPaintedRows('borderless-neighbors-keep-side-borders', takePaintedRow());
    });

    it('keeps the above cell bottom border when this cell has no top (asymmetric → no dropped line)', async () => {
      const black = { style: 'single' as const, width: 1, color: '#000000' };
      renderTableRow(
        createDeps({
          rowIndex: 1,
          totalRows: 2,
          cellSpacingPx: 0,
          columnWidths: [100],
          tableBorders: undefined,
          rowMeasure: { height: 20, cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }] },
          row: {
            id: 'r1',
            cells: [
              {
                id: 'cb',
                attrs: { borders: { left: black, right: black, bottom: black } },
                blocks: [{ kind: 'paragraph', id: 'pb', runs: [] }],
              },
            ],
          },
          prevRow: {
            id: 'r0',
            cells: [
              {
                id: 'ch',
                attrs: { borders: { top: black, left: black, right: black, bottom: black } },
                blocks: [{ kind: 'paragraph', id: 'ph', runs: [] }],
              },
            ],
          },
          prevRowMeasure: {
            height: 20,
            cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
          },
        }) as never,
      );
      await expectPaintedRows('above-bottom-when-no-top', takePaintedRow());
    });

    it('paints the above cell bottom border on a fully BORDERLESS row below it (SD-2969 clause-header)', async () => {
      const black = { style: 'single' as const, width: 1, color: '#000000' };
      renderTableRow(
        createDeps({
          rowIndex: 1,
          totalRows: 2,
          cellSpacingPx: 0,
          columnWidths: [100],
          tableBorders: undefined,
          rowMeasure: { height: 8, cells: [{ width: 100, height: 8, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }] },
          row: {
            id: 'r1',
            cells: [{ id: 'cs', attrs: {}, blocks: [{ kind: 'paragraph', id: 'ps', runs: [] }] }],
          },
          prevRow: {
            id: 'r0',
            cells: [
              {
                id: 'ch',
                attrs: { borders: { top: black, left: black, right: black, bottom: black } },
                blocks: [{ kind: 'paragraph', id: 'ph', runs: [] }],
              },
            ],
          },
          prevRowMeasure: {
            height: 20,
            cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
          },
        }) as never,
      );
      await expectPaintedRows('above-bottom-on-borderless-row', takePaintedRow());
    });

    it('draws its own bottom border when the next row leaves a gridAfter gap under it (SD-3345 callout corner)', async () => {
      const blue = { style: 'single' as const, width: 1, color: '#342D8C' };
      renderTableRow(
        createDeps({
          rowIndex: 0,
          totalRows: 2,
          cellSpacingPx: 0,
          columnWidths: [100, 100],
          tableBorders: undefined,
          rowMeasure: { height: 20, cells: [{ width: 200, height: 20, gridColumnStart: 0, colSpan: 2, rowSpan: 1 }] },
          row: {
            id: 'r0',
            cells: [
              {
                id: 'callout',
                attrs: { borders: { top: blue, left: blue, right: blue, bottom: blue } },
                blocks: [{ kind: 'paragraph', id: 'p0', runs: [] }],
              },
            ],
          },
          nextRowMeasure: {
            height: 20,
            cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
          },
        }) as never,
      );
      await expectPaintedRows('callout-bottom-over-grid-after-gap', takePaintedRow());
    });

    it('suppresses this row top border when the cell above spans past it (gridAfter) so the edge is drawn once', async () => {
      const blue = { style: 'single' as const, width: 1, color: '#342D8C' };
      renderTableRow(
        createDeps({
          rowIndex: 1,
          totalRows: 2,
          cellSpacingPx: 0,
          columnWidths: [100, 100],
          tableBorders: undefined,
          rowMeasure: { height: 20, cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }] },
          row: {
            id: 'r1',
            cells: [{ id: 'opt', attrs: {}, blocks: [{ kind: 'paragraph', id: 'po', runs: [] }] }],
          },
          prevRow: {
            id: 'r0',
            cells: [
              {
                id: 'callout',
                attrs: { borders: { top: blue, left: blue, right: blue, bottom: blue } },
                blocks: [{ kind: 'paragraph', id: 'p0', runs: [] }],
              },
            ],
          },
          prevRowMeasure: {
            height: 20,
            cells: [{ width: 200, height: 20, gridColumnStart: 0, colSpan: 2, rowSpan: 1 }],
          },
        }) as never,
      );
      await expectPaintedRows('top-suppressed-under-spanning-callout', takePaintedRow());
    });
  });

  describe('RTL table (isRtl)', () => {
    it('mirrors cell x positions so first logical column is on the right', async () => {
      renderTableRow(
        createDeps({
          isRtl: true,
          rowIndex: 0,
          totalRows: 1,
          cellSpacingPx: 0,
          columnWidths: [100, 150, 200],
          rowMeasure: {
            height: 20,
            cells: [
              { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
              { width: 150, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
              { width: 200, height: 20, gridColumnStart: 2, colSpan: 1, rowSpan: 1 },
            ],
          },
          row: {
            id: 'row-1',
            cells: [
              { id: 'c1', blocks: [] },
              { id: 'c2', blocks: [] },
              { id: 'c3', blocks: [] },
            ],
          },
        }) as never,
      );
      await expectPaintedRows('rtl-mirrors-cell-positions', takePaintedRow());
    });

    it('swaps cell padding left↔right for RTL cells', async () => {
      renderTableRow(
        createDeps({
          isRtl: true,
          cellSpacingPx: 0,
          columnWidths: [100],
          row: {
            id: 'row-1',
            cells: [{ id: 'cell-1', attrs: { padding: { top: 1, right: 10, bottom: 3, left: 2 } }, blocks: [] }],
          },
          rowMeasure: {
            height: 20,
            cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
          },
        }) as never,
      );
      await expectPaintedRows('rtl-swaps-cell-padding', takePaintedRow());
    });

    it('swaps resolved border left↔right for RTL cells', async () => {
      renderTableRow(
        createDeps({
          isRtl: true,
          rowIndex: 0,
          totalRows: 1,
          cellSpacingPx: 0,
          columnWidths: [100],
          tableBorders: {
            top: { style: 'single', width: 1, color: '#000000' },
            bottom: { style: 'single', width: 1, color: '#000000' },
            left: { style: 'single', width: 3, color: '#0000FF' },
            right: { style: 'single', width: 0.5, color: '#FF0000' },
          },
          rowMeasure: {
            height: 20,
            cells: [{ width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 }],
          },
        }) as never,
      );
      await expectPaintedRows('rtl-swaps-side-borders', takePaintedRow());
    });

    it('mirrors correctly with non-zero cellSpacing and colspan', async () => {
      renderTableRow(
        createDeps({
          isRtl: true,
          rowIndex: 0,
          totalRows: 1,
          cellSpacingPx: 4,
          columnWidths: [100, 100, 100],
          rowMeasure: {
            height: 20,
            cells: [
              { width: 200, height: 20, gridColumnStart: 0, colSpan: 2, rowSpan: 1 },
              { width: 100, height: 20, gridColumnStart: 2, colSpan: 1, rowSpan: 1 },
            ],
          },
          row: {
            id: 'row-1',
            cells: [
              { id: 'c1', blocks: [] },
              { id: 'c2', blocks: [] },
            ],
          },
        }) as never,
      );
      await expectPaintedRows('rtl-mirrors-with-spacing-and-colspan', takePaintedRow());
    });
  });

  describe('structural row tracked changes', () => {
    const trackedRowDeps = (
      kind: 'insert' | 'delete',
      mode: string,
      overrides: Record<string, unknown> = {},
    ): Record<string, unknown> =>
      createDeps({
        rowIndex: 0,
        totalRows: 1,
        cellSpacingPx: 0,
        columnWidths: [100, 100],
        rowMeasure: {
          height: 20,
          cells: [
            { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
            { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
          ],
        },
        row: {
          id: 'row-1',
          attrs: {
            trackedChange: { kind, id: `row-tc-${kind}`, author: 'Alice', color: '#abcdef' },
          },
          cells: [
            { id: 'c1', blocks: [makeParagraph(mode, true)] },
            { id: 'c2', blocks: [makeParagraph(mode, true)] },
          ],
        },
        ...overrides,
      });

    it('adds the insert class + author-color vars to every cell element of an inserted row', () => {
      renderTableRow(trackedRowDeps('insert', 'review') as never);

      const cells = Array.from(container.children) as HTMLElement[];
      expect(cells).toHaveLength(2);
      for (const cell of cells) {
        expect(cell.classList.contains('track-insert-dec')).toBe(true);
        expect(cell.classList.contains('highlighted')).toBe(true);
        expect(cell.classList.contains('track-row-cell-dec')).toBe(true);
        expect(cell.style.getPropertyValue('--sd-tracked-changes-insert-border')).toBe('#abcdef');
        expect(cell.dataset.trackChangeKind).toBe('insert');
        expect(cell.dataset.trackChangeStructural).toBe('row');
      }
    });

    it('stamps row-level semantic metadata and leaves paint to the CSS category variables', () => {
      renderTableRow(
        trackedRowDeps('insert', 'review', {
          row: {
            id: 'row-1',
            attrs: {
              trackedChange: {
                kind: 'insert',
                id: 'row-tc-ins',
                author: 'Alice',
                color: '#abcdef',
                semanticColorKey: 'table-row-insertion',
                type: 'structural',
                subtype: 'table-row-insertion',
                targetKind: 'row',
              },
            },
            cells: [
              { id: 'c1', blocks: [makeParagraph('review', true)] },
              { id: 'c2', blocks: [makeParagraph('review', true)] },
            ],
          },
        }) as never,
      );

      const cells = Array.from(container.children) as HTMLElement[];
      expect(cells).toHaveLength(2);
      for (const cell of cells) {
        expect(cell.classList.contains('table-row-insertion')).toBe(true);
        expect(cell.dataset.trackChangeSemanticColorKey).toBe('table-row-insertion');
        expect(cell.dataset.trackChangeTargetKind).toBe('row');
        expect(cell.dataset.trackChangeAuthorColor).toBe('#abcdef');
        expect(cell.style.getPropertyValue('--sd-tracked-changes-insert-border')).toBe('');
        expect(cell.style.getPropertyValue('--sd-tracked-changes-insert-background-focused')).toBe('');
        expect(cell.style.getPropertyValue('--sd-tracked-changes-semantic-color')).toBe('');
      }
    });

    it('stamps table-level semantic metadata through the row carrier without inline color vars', () => {
      renderTableRow(
        trackedRowDeps('delete', 'review', {
          row: {
            id: 'row-1',
            attrs: {
              trackedChange: {
                kind: 'delete',
                id: 'table-tc-del',
                color: '#abcdef',
                semanticColorKey: 'table-deletion',
                type: 'structural',
                subtype: 'table-deletion',
                targetKind: 'table',
              },
            },
            cells: [
              { id: 'c1', blocks: [makeParagraph('review', true)] },
              { id: 'c2', blocks: [makeParagraph('review', true)] },
            ],
          },
        }) as never,
      );

      const cells = Array.from(container.children) as HTMLElement[];
      expect(cells).toHaveLength(2);
      for (const cell of cells) {
        expect(cell.classList.contains('table-deletion')).toBe(true);
        expect(cell.dataset.trackChangeId).toBe('table-tc-del');
        expect(cell.dataset.trackChangeSemanticColorKey).toBe('table-deletion');
        expect(cell.dataset.trackChangeTargetKind).toBe('table');
        expect(cell.style.getPropertyValue('--sd-tracked-changes-delete-border')).toBe('');
        expect(cell.style.getPropertyValue('--sd-tracked-changes-delete-text')).toBe('');
      }
    });

    it('keeps the row-category class when overlapping cell metadata overwrites the semantic dataset', () => {
      renderTableRow(
        trackedRowDeps('insert', 'review', {
          row: {
            id: 'row-1',
            attrs: {
              trackedChange: {
                kind: 'insert',
                id: 'row-tc-ins',
                author: 'Alice',
                semanticColorKey: 'table-row-insertion',
                type: 'structural',
                subtype: 'table-row-insertion',
                targetKind: 'row',
              },
            },
            cells: [
              {
                id: 'c1',
                attrs: {
                  trackedChange: {
                    kind: 'insert',
                    id: 'cell-tc-ins',
                    author: 'Alice',
                    semanticColorKey: 'table-cell-insertion',
                    type: 'structural',
                    subtype: 'table-cell-insertion',
                    targetKind: 'cell',
                  },
                },
                blocks: [makeParagraph('review', true)],
              },
              { id: 'c2', blocks: [makeParagraph('review', true)] },
            ],
          },
        }) as never,
      );

      const cells = Array.from(container.children) as HTMLElement[];
      expect(cells).toHaveLength(2);
      const overlapped = cells[0]!;
      expect(overlapped.dataset.trackChangeSemanticColorKey).toBe('table-cell-insertion');
      expect(overlapped.classList.contains('table-row-insertion')).toBe(true);
      expect(overlapped.classList.contains('table-cell-insertion')).toBe(true);
      expect(overlapped.style.getPropertyValue('--sd-tracked-changes-insert-border')).toBe('');
      expect(cells[1]!.dataset.trackChangeSemanticColorKey).toBe('table-row-insertion');
      expect(cells[1]!.classList.contains('table-row-insertion')).toBe(true);
    });

    it('adds the delete class + author-color vars to every cell element of a deleted row', () => {
      renderTableRow(trackedRowDeps('delete', 'review') as never);

      const cells = Array.from(container.children) as HTMLElement[];
      expect(cells).toHaveLength(2);
      for (const cell of cells) {
        expect(cell.classList.contains('track-delete-dec')).toBe(true);
        expect(cell.classList.contains('highlighted')).toBe(true);
        expect(cell.style.getPropertyValue('--sd-tracked-changes-delete-text')).toBe('#abcdef');
      }
    });

    it("hides an inserted row in 'original' mode (cells get the hidden modifier)", () => {
      renderTableRow(trackedRowDeps('insert', 'original') as never);

      const cells = Array.from(container.children) as HTMLElement[];
      for (const cell of cells) {
        expect(cell.classList.contains('track-insert-dec')).toBe(true);
        expect(cell.classList.contains('hidden')).toBe(true);
        expect(cell.classList.contains('highlighted')).toBe(false);
      }
    });

    it("hides a deleted row in 'final' mode (cells get the hidden modifier)", () => {
      renderTableRow(trackedRowDeps('delete', 'final') as never);

      const cells = Array.from(container.children) as HTMLElement[];
      for (const cell of cells) {
        expect(cell.classList.contains('track-delete-dec')).toBe(true);
        expect(cell.classList.contains('hidden')).toBe(true);
      }
    });

    it('leaves cells of an untracked row undecorated', () => {
      renderTableRow(createDeps() as never);

      const cells = Array.from(container.children) as HTMLElement[];
      for (const cell of cells) {
        expect(cell.classList.contains('track-insert-dec')).toBe(false);
        expect(cell.classList.contains('track-delete-dec')).toBe(false);
        expect(cell.classList.contains('track-row-cell-dec')).toBe(false);
      }
    });
  });

  it.each(['row', 'cell', 'overlap', 'off'] as const)(
    'binds the primary %s review carrier to its actual physical block',
    (mode) => {
      const meta = { kind: 'insert', id: 'imported:3', author: 'Shared Reviewer' };
      renderTableRow(
        createDeps({
          row: {
            id: 'actual-row',
            ...(mode === 'row' || mode === 'overlap' ? { attrs: { trackedChange: meta } } : {}),
            cells: [
              {
                id: 'actual-cell',
                attrs: { trackedChange: meta },
                blocks: [makeParagraph(mode === 'off' ? 'off' : 'review', true)],
              },
            ],
          },
        }) as never,
      );
      const cell = container.firstElementChild as HTMLElement;
      expect(cell.dataset.trackChangeSourceBlock).toBe(
        mode === 'off' ? undefined : mode === 'cell' ? 'actual-cell' : 'actual-row',
      );
    },
  );

  describe('structural cell tracked changes (SD-3481)', () => {
    const trackedCellDeps = (
      cellMeta: Record<string, unknown>,
      mode: string,
      overrides: Record<string, unknown> = {},
    ): Record<string, unknown> =>
      createDeps({
        rowIndex: 0,
        totalRows: 1,
        cellSpacingPx: 0,
        columnWidths: [100, 100],
        rowMeasure: {
          height: 20,
          cells: [
            { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
            { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
          ],
        },
        row: {
          id: 'row-1',
          cells: [
            { id: 'c1', attrs: { trackedChange: cellMeta }, blocks: [makeParagraph(mode, true)] },
            { id: 'c2', blocks: [makeParagraph(mode, true)] },
          ],
        },
        ...overrides,
      });

    it('paints an inserted cell with the cell marker class, broad class, semantic vars and datasets', () => {
      renderTableRow(
        trackedCellDeps(
          {
            kind: 'insert',
            id: 'cell-tc-ins',
            author: 'Bob',
            color: '#abcdef',
            semanticColorKey: 'table-cell-insertion',
            semanticColor: '#1f6feb',
          },
          'review',
        ) as never,
      );

      const cells = Array.from(container.children) as HTMLElement[];
      expect(cells).toHaveLength(2);
      const [tracked, untracked] = cells;

      expect(tracked.classList.contains('track-insert-dec')).toBe(true);
      expect(tracked.classList.contains('track-cell-dec')).toBe(true);
      expect(tracked.classList.contains('highlighted')).toBe(true);
      expect(tracked.classList.contains('table-cell-insertion')).toBe(true);
      expect(tracked.classList.contains('track-row-cell-dec')).toBe(false);
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-insert-border')).toBe('#1f6feb');
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-insert-background-focused')).toBe('#1f6feb44');
      expect(tracked.dataset.trackChangeKind).toBe('insert');
      expect(tracked.dataset.trackChangeStructural).toBe('cell');
      expect(tracked.dataset.trackChangeSemanticColorKey).toBe('table-cell-insertion');
      expect(tracked.dataset.trackChangeSemanticColor).toBe('#1f6feb');
      expect(tracked.dataset.trackChangeAuthorColor).toBe('#abcdef');

      expect(untracked.classList.contains('track-insert-dec')).toBe(false);
      expect(untracked.classList.contains('track-cell-dec')).toBe(false);
    });

    it('paints a deleted cell with the delete class, marker, and semantic delete vars', () => {
      renderTableRow(
        trackedCellDeps(
          {
            kind: 'delete',
            id: 'cell-tc-del',
            author: 'Bob',
            color: '#abcdef',
            semanticColorKey: 'table-cell-deletion',
            semanticColor: '#cb0e47',
          },
          'review',
        ) as never,
      );

      const tracked = container.children[0] as HTMLElement;
      expect(tracked.classList.contains('track-delete-dec')).toBe(true);
      expect(tracked.classList.contains('track-cell-dec')).toBe(true);
      expect(tracked.classList.contains('table-cell-deletion')).toBe(true);
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-delete-border')).toBe('#cb0e47');
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-delete-text')).toBe('#cb0e47');
      expect(tracked.dataset.trackChangeStructural).toBe('cell');
      expect(tracked.dataset.trackChangeSemanticColorKey).toBe('table-cell-deletion');
    });

    it('paints a cell-merge through the format variable family with subtype/target/anchor metadata', () => {
      renderTableRow(
        trackedCellDeps(
          {
            kind: 'format',
            id: 'cell-tc-merge',
            author: 'Bob',
            color: '#abcdef',
            semanticColorKey: 'cell-merge',
            semanticColor: '#d4a72c',
            type: 'cellMerge',
            subtype: 'cell-merge',
            targetKind: 'cell',
            semanticAnchorScope: 'direct',
          },
          'review',
        ) as never,
      );

      const tracked = container.children[0] as HTMLElement;
      expect(tracked.classList.contains('track-format-dec')).toBe(true);
      expect(tracked.classList.contains('track-cell-dec')).toBe(true);
      expect(tracked.classList.contains('cell-merge')).toBe(true);
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-format-border')).toBe('#d4a72c');
      expect(tracked.dataset.trackChangeSemanticColorKey).toBe('cell-merge');
      expect(tracked.dataset.trackChangeType).toBe('cellMerge');
      expect(tracked.dataset.trackChangeSubtype).toBe('cell-merge');
      expect(tracked.dataset.trackChangeTargetKind).toBe('cell');
      expect(tracked.dataset.trackChangeSemanticAnchorScope).toBe('direct');
    });

    it('paints a cell-split through the format variable family carrying affected-range anchor metadata', () => {
      renderTableRow(
        trackedCellDeps(
          {
            kind: 'format',
            id: 'cell-tc-split',
            semanticColorKey: 'cell-split',
            semanticColor: '#f4964f',
            subtype: 'cell-split',
            targetKind: 'cell',
            semanticAnchorScope: 'affected-range',
          },
          'review',
        ) as never,
      );

      const tracked = container.children[0] as HTMLElement;
      expect(tracked.classList.contains('track-format-dec')).toBe(true);
      expect(tracked.classList.contains('cell-split')).toBe(true);
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-format-border')).toBe('#f4964f');
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-format-background-focused')).toBe('#f4964f44');
      expect(tracked.dataset.trackChangeSemanticColorKey).toBe('cell-split');
      expect(tracked.dataset.trackChangeSemanticAnchorScope).toBe('affected-range');
    });

    it('suppresses cell-level painting when tracked changes are off', () => {
      renderTableRow(
        trackedCellDeps(
          {
            kind: 'insert',
            id: 'cell-tc-off',
            semanticColorKey: 'table-cell-insertion',
            semanticColor: '#1f6feb',
          },
          'off',
        ) as never,
      );

      const tracked = container.children[0] as HTMLElement;
      expect(tracked.classList.contains('track-insert-dec')).toBe(false);
      expect(tracked.classList.contains('track-cell-dec')).toBe(false);
      expect(tracked.classList.contains('table-cell-insertion')).toBe(false);
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-insert-border')).toBe('');
    });

    it('keeps both structural markers and gives the row precedence on shared datasets when both exist', () => {
      renderTableRow(
        trackedCellDeps(
          {
            kind: 'insert',
            id: 'cell-tc-ins',
            author: 'Bob',
            color: '#abcdef',
            semanticColorKey: 'table-cell-insertion',
            semanticColor: '#1f6feb',
          },
          'review',
          {
            row: {
              id: 'row-1',
              attrs: {
                trackedChange: { kind: 'insert', id: 'row-tc-ins', author: 'Alice', color: '#fedcba' },
              },
              cells: [
                {
                  id: 'c1',
                  attrs: {
                    trackedChange: {
                      kind: 'insert',
                      id: 'cell-tc-ins',
                      author: 'Bob',
                      color: '#abcdef',
                      semanticColorKey: 'table-cell-insertion',
                      semanticColor: '#1f6feb',
                    },
                  },
                  blocks: [makeParagraph('review', true)],
                },
                { id: 'c2', blocks: [makeParagraph('review', true)] },
              ],
            },
          },
        ) as never,
      );

      const tracked = container.children[0] as HTMLElement;
      expect(tracked.classList.contains('track-row-cell-dec')).toBe(true);
      expect(tracked.classList.contains('track-cell-dec')).toBe(true);
      expect(tracked.classList.contains('table-cell-insertion')).toBe(true);
      expect(tracked.dataset.trackChangeId).toBe('row-tc-ins');
      expect(tracked.dataset.trackChangeStructural).toBe('row cell');
      expect(tracked.dataset.trackChangeAuthorColor).toBe('#fedcba');
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-insert-border')).toBe('#fedcba');
      expect(tracked.dataset.trackChangeSemanticColorKey).toBe('table-cell-insertion');
      expect(tracked.dataset.trackChangeSemanticColor).toBe('#1f6feb');
    });

    it('preserves row vars while stamping independent cell vars when row and cell kinds differ', () => {
      renderTableRow(
        trackedCellDeps(
          {
            kind: 'format',
            id: 'cell-tc-merge',
            author: 'Bob',
            color: '#abcdef',
            semanticColorKey: 'cell-merge',
            semanticColor: '#d4a72c',
          },
          'review',
          {
            row: {
              id: 'row-1',
              attrs: {
                trackedChange: { kind: 'insert', id: 'row-tc-ins', author: 'Alice', color: '#fedcba' },
              },
              cells: [
                {
                  id: 'c1',
                  attrs: {
                    trackedChange: {
                      kind: 'format',
                      id: 'cell-tc-merge',
                      author: 'Bob',
                      color: '#abcdef',
                      semanticColorKey: 'cell-merge',
                      semanticColor: '#d4a72c',
                    },
                  },
                  blocks: [makeParagraph('review', true)],
                },
                { id: 'c2', blocks: [makeParagraph('review', true)] },
              ],
            },
          },
        ) as never,
      );

      const tracked = container.children[0] as HTMLElement;
      expect(tracked.classList.contains('track-row-cell-dec')).toBe(true);
      expect(tracked.classList.contains('track-cell-dec')).toBe(true);
      expect(tracked.classList.contains('track-insert-dec')).toBe(true);
      expect(tracked.classList.contains('track-format-dec')).toBe(true);
      expect(tracked.classList.contains('cell-merge')).toBe(true);
      expect(tracked.dataset.trackChangeId).toBe('row-tc-ins');
      expect(tracked.dataset.trackChangeAuthorColor).toBe('#fedcba');
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-insert-border')).toBe('#fedcba');
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-format-border')).toBe('#d4a72c');
      expect(tracked.style.getPropertyValue('--sd-tracked-changes-format-background-focused')).toBe('#d4a72c44');
      expect(tracked.dataset.trackChangeSemanticColorKey).toBe('cell-merge');
      expect(tracked.dataset.trackChangeSemanticColor).toBe('#d4a72c');
    });
  });
});
