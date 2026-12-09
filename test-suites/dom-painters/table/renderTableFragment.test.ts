import '../setup-dom.ts';
import { describe, it, expect, beforeEach, vi } from 'bun:test';
import {
  applyTableFragmentPatchWork,
  planTableFragmentPatch,
  renderTableFragment,
  type TableRenderDependencies,
} from '../../../packages/layout-engine/painters/dom/src/table/renderTableFragment.js';
import { completeRenderWork } from '../../../packages/layout-engine/painters/dom/src/render-work.js';
import type {
  CellBorders,
  TableBorders,
  TableBlock,
  TableFragment,
  TableMeasure,
  BlockId,
  TableColumnBoundary,
  TableRowBoundary,
  ParagraphBlock,
  SdtMetadata,
} from '@superdoc/contracts';
import type { FragmentRenderContext } from '../../../packages/layout-engine/painters/dom/src/renderer.js';

function createTestTableBlock(): TableBlock {
  return {
    kind: 'table',
    id: 'test-table-1' as BlockId,
    rows: [
      {
        id: 'row-1' as BlockId,
        cells: [
          {
            id: 'cell-1-1' as BlockId,
            paragraph: {
              kind: 'paragraph',
              id: 'para-1-1' as BlockId,
              runs: [],
            },
          },
        ],
      },
    ],
  };
}

function createTestTableMeasure(): TableMeasure {
  return {
    kind: 'table',
    rows: [
      {
        cells: [
          {
            paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
            width: 100,
            height: 20,
          },
        ],
        height: 20,
      },
    ],
    columnWidths: [100],
    totalWidth: 100,
    totalHeight: 20,
  };
}

function createTestTableFragment(
  columnBoundaries?: TableColumnBoundary[],
  rowBoundaries?: TableRowBoundary[],
): TableFragment {
  return {
    kind: 'table',
    blockId: 'test-table-1' as BlockId,
    fromRow: 0,
    toRow: 1,
    x: 0,
    y: 0,
    width: 100,
    height: 20,
    metadata: columnBoundaries
      ? {
          columnBoundaries,
          ...(rowBoundaries ? { rowBoundaries } : {}),
          coordinateSystem: 'fragment',
        }
      : undefined,
  };
}

describe('renderTableFragment', () => {
  let doc: Document;
  let context: FragmentRenderContext;

  beforeEach(() => {
    doc = document.implementation.createHTMLDocument('test');
    context = {
      sectionIndex: 0,
      pageIndex: 0,
      columnIndex: 0,
    };
  });

  describe('compound frame patching', () => {
    const compound = { style: 'thinThickThinLargeGap', width: 4, color: '#112233' } as const;
    const prepare = (borders: TableBorders) => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const fragment = createTestTableFragment();
      block.attrs = { borderCollapse: 'separate', borders };
      const none = { style: 'none', width: 0 } as const;
      block.rows[0].cells[0].attrs = { borders: { top: none, right: none, bottom: none, left: none } };
      const dependencies = (nextFragment: TableFragment): TableRenderDependencies => ({
        doc,
        fragment: nextFragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: () => doc.createElement('div'),
        applyFragmentFrame: (element) => {
          element.style.width = `${nextFragment.width}px`;
          element.style.height = `${nextFragment.height}px`;
        },
        applySdtDataset: () => {},
        applyStyles: (element, styles) => Object.assign(element.style, styles),
      });
      return { fragment, dependencies, container: renderTableFragment(dependencies(fragment)) };
    };

    it.each(['width', 'height'] as const)(
      'rebuilds a resized compound frame (%s) to match a fresh paint',
      (dimension) => {
        const { fragment, dependencies, container } = prepare({ top: compound, right: compound });
        const nextFragment = { ...fragment, [dimension]: fragment[dimension] + 20 };
        const plan = planTableFragmentPatch({ ...dependencies(nextFragment), container });
        if (plan) completeRenderWork(applyTableFragmentPatchWork(plan));
        const actual = plan ? container : renderTableFragment(dependencies(nextFragment));
        const expected = renderTableFragment(dependencies(nextFragment));
        const overlay = '[data-superdoc-cell-border-overlay]';
        expect(actual.querySelector(overlay)?.getAttribute('viewBox')).toBe(
          expected.querySelector(overlay)?.getAttribute('viewBox'),
        );
        expect(actual.outerHTML).toBe(expected.outerHTML);
        expect(plan).toBeNull();
      },
    );

    it.each([
      ['ordinary frame', { top: { ...compound, style: 'single' } }],
      ['disabled compound frame', { top: { ...compound, width: 0 } }],
      ['compound interior border only', { insideH: compound }],
    ] as const)('keeps dimension-only patches for %s', (_label, borders) => {
      const { fragment, dependencies, container } = prepare(borders);
      const nextFragment = { ...fragment, height: fragment.height + 20 };
      const plan = planTableFragmentPatch({ ...dependencies(nextFragment), container });
      expect(plan).not.toBeNull();
      completeRenderWork(applyTableFragmentPatchWork(plan!));
      expect(container.outerHTML).toBe(renderTableFragment(dependencies(nextFragment)).outerHTML);
    });

    it('keeps patches when compound frame dimensions are unchanged', () => {
      const { fragment, dependencies, container } = prepare({ top: compound });
      const plan = planTableFragmentPatch({ ...dependencies(fragment), container });
      expect(plan).not.toBeNull();
      completeRenderWork(applyTableFragmentPatchWork(plan!));
      expect(container.outerHTML).toBe(renderTableFragment(dependencies(fragment)).outerHTML);
    });
  });

  describe.each(['separate frame', 'merged continuation'] as const)('compound borders on %s', (path) => {
    const compound = { style: 'thinThickThinLargeGap', width: 4, color: '#112233' } as const;
    const cssColor = (value: string) => {
      const element = doc.createElement('div');
      element.style.color = value;
      return element.style.color;
    };
    const renderBorders = (borders: CellBorders, isRtl = false) => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const fragment: TableFragment = { ...createTestTableFragment(), width: 200, height: 80 };
      block.attrs = {
        tableProperties: { rightToLeft: isRtl },
        borderCollapse: path === 'separate frame' ? 'separate' : 'collapse',
        borders: { ...borders, insideV: borders.right },
      };
      measure.columnWidths = [120, 80];
      measure.totalWidth = 200;
      measure.rows[0].height = 80;
      measure.rows[0].cells[0].width = 120;
      measure.rows[0].cells[0].height = 80;
      measure.rows[0].cells[0].gridColumnStart = 0;
      if (path === 'merged continuation') {
        block.rows[0].cells[0].attrs = { rowspan: 2 };
        block.rows.push({ id: 'row-2', cells: [] });
        measure.rows[0].cells[0].rowSpan = 2;
        measure.rows.push({ height: 80, cells: [] });
        fragment.fromRow = 1;
        fragment.toRow = 2;
        fragment.continuesFromPrev = true;
      } else {
        const none = { style: 'none', width: 0 } as const;
        block.attrs.cellSpacing = 2;
        block.rows[0].cells[0].attrs = { borders: { top: none, right: none, bottom: none, left: none } };
      }
      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: path === 'separate frame' ? 2 : 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: () => doc.createElement('div'),
        applyFragmentFrame: (el) => {
          el.style.width = `${fragment.width}px`;
        },
        applySdtDataset: () => {},
        applyStyles: (el, styles) => Object.assign(el.style, styles),
      });
      const borderedElement =
        path === 'separate frame'
          ? element
          : element.querySelector<HTMLElement>('[data-superdoc-table-row-role="body"]')!;
      return { element, borderedElement };
    };

    it.each([false, true])('paints three joined rings on every edge (RTL=%s)', (isRtl) => {
      const { element, borderedElement } = renderBorders(
        { top: compound, right: { ...compound, color: '#445566' }, bottom: compound, left: compound },
        isRtl,
      );
      for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
        expect(borderedElement.style[`border${side}Width`]).toBe('12px');
        expect(borderedElement.style[`border${side}Color`]).toBe('transparent');
      }
      const overlays = element.querySelectorAll<SVGElement>('[data-superdoc-cell-border-overlay]');
      expect(overlays).toHaveLength(1);
      const overlay = overlays[0];
      expect(overlay.parentElement).toBe(element);
      expect(overlay.style.left).toBe(path === 'separate frame' ? '-12px' : isRtl ? '80px' : '0px');
      expect(overlay.style.top).toBe(path === 'separate frame' ? '-12px' : '0px');
      const width = path === 'separate frame' ? 200 : 120;
      expect(overlay.getAttribute('viewBox')).toBe(`0 0 ${width} 80`);
      const expectedPaths = {
        top: [`M 0.5 0.5 H ${width - 0.5}`, `M 6 6 H ${width - 6}`, `M 11.5 11.5 H ${width - 11.5}`],
        right: [`M ${width - 0.5} 0.5 V 79.5`, `M ${width - 6} 6 V 74`, `M ${width - 11.5} 11.5 V 68.5`],
        bottom: [`M 0.5 79.5 H ${width - 0.5}`, `M 6 74 H ${width - 6}`, `M 11.5 68.5 H ${width - 11.5}`],
        left: ['M 0.5 0.5 V 79.5', 'M 6 6 V 74', 'M 11.5 11.5 V 68.5'],
      };
      for (const [side, paths] of Object.entries(expectedPaths)) {
        const paintedPaths = [...overlay.querySelectorAll(`[data-side="${side}"] path`)];
        expect(paintedPaths.map((line) => line.getAttribute('d'))).toEqual(paths);
        expect(paintedPaths.map((line) => line.getAttribute('stroke-width'))).toEqual(['1', '2', '1']);
      }
      const coloredSide = isRtl ? 'left' : 'right';
      expect(overlay.querySelector(`[data-side="${coloredSide}"] path`)?.getAttribute('stroke')).toBe('#445566');
    });

    it.each([false, true])('preserves ordinary edges beside a compound edge (RTL=%s)', (isRtl) => {
      const { element, borderedElement } = renderBorders(
        {
          top: compound,
          right: { style: 'double', width: 3, color: '#445566' },
          bottom: { style: 'none', width: 4 },
          left: { ...compound, width: 0 },
        },
        isRtl,
      );
      const ordinarySide = isRtl ? 'Left' : 'Right';
      const zeroSide = isRtl ? 'Right' : 'Left';
      expect(borderedElement.style[`border${ordinarySide}Style`]).toBe('double');
      expect(borderedElement.style[`border${ordinarySide}Width`]).toBe('3px');
      expect(borderedElement.style[`border${ordinarySide}Color`]).toBe(cssColor('#445566'));
      expect(borderedElement.style[`border${zeroSide}Style`]).toBe('none');
      expect(borderedElement.style.borderBottomStyle).toBe('none');
      const overlay = element.querySelector<SVGElement>('[data-superdoc-cell-border-overlay]')!;
      expect(overlay).not.toBeNull();
      expect(overlay.querySelectorAll('path')).toHaveLength(3);
      expect(overlay.querySelectorAll('[data-side="top"] path')).toHaveLength(3);
      expect(overlay.style.left).toBe(path === 'separate frame' ? (isRtl ? '-3px' : '0px') : isRtl ? '80px' : '0px');
      expect(overlay.style.top).toBe(path === 'separate frame' ? '-12px' : '0px');
    });

    it('leaves none, zero-width compound, and ordinary borders on their existing CSS path', () => {
      const { element, borderedElement } = renderBorders({
        top: { style: 'none', width: 4 },
        right: { ...compound, width: 0 },
        bottom: { style: 'single', width: 2, color: '#112233' },
        left: { style: 'triple', width: 2, color: '#445566' },
      });
      expect(element.querySelector('[data-superdoc-cell-border-overlay]')).toBeNull();
      expect(borderedElement.style.borderTopStyle).toBe('none');
      expect(borderedElement.style.borderRightStyle).toBe('none');
      expect(borderedElement.style.borderBottomWidth).toBe('2px');
      expect(borderedElement.style.borderBottomColor).toBe(cssColor('#112233'));
      expect(borderedElement.style.borderLeftWidth).toBe('2px');
      expect(borderedElement.style.borderLeftColor).toBe(cssColor('#445566'));
    });

    it('aligns the compound frame when an adjacent thick border has zero width', () => {
      const { element, borderedElement } = renderBorders({
        top: compound,
        left: { style: 'thick', width: 0 },
      });
      expect(borderedElement.style.borderLeftStyle).toBe('none');
      const overlay = element.querySelector<SVGElement>('[data-superdoc-cell-border-overlay]')!;
      expect(overlay.style.left).toBe('0px');
    });
  });

  it('paints inherited compound outer borders continuously across a two-by-two table', () => {
    const border = { style: 'thinThickThinLargeGap', width: 4, color: '#000000' } as const;
    const block: TableBlock = {
      kind: 'table',
      id: 'compound-table',
      attrs: { borders: { top: border, right: border, bottom: border, left: border } },
      rows: [0, 1].map((row) => ({
        id: `row-${row}`,
        cells: [0, 1].map((column) => ({
          id: `cell-${row}-${column}`,
          paragraph: { kind: 'paragraph', id: `paragraph-${row}-${column}`, runs: [] },
        })),
      })),
    };
    const measure: TableMeasure = {
      kind: 'table',
      totalWidth: 200,
      totalHeight: 80,
      columnWidths: [100, 100],
      rows: [0, 1].map(() => ({
        height: 40,
        cells: [0, 1].map((column) => ({
          width: 100,
          height: 40,
          gridColumnStart: column,
          paragraph: { kind: 'paragraph', lines: [], totalHeight: 16 },
        })),
      })),
    };
    const element = renderTableFragment({
      doc,
      fragment: { kind: 'table', blockId: block.id, fromRow: 0, toRow: 2, x: 0, y: 0, width: 200, height: 80 },
      context,
      block,
      measure,
      cellSpacingPx: 0,
      effectiveColumnWidths: measure.columnWidths,
      renderLine: () => doc.createElement('div'),
      applyFragmentFrame: () => {},
      applySdtDataset: () => {},
      applyStyles: () => {},
    });
    const cells = [...element.querySelectorAll<HTMLElement>('[data-superdoc-table-row-role="body"]')];
    expect(cells).toHaveLength(4);
    for (const [index, sides] of [
      [0, ['Top', 'Left']],
      [1, ['Top', 'Right']],
      [2, ['Bottom', 'Left']],
      [3, ['Bottom', 'Right']],
    ] as const) {
      for (const side of sides) {
        expect(cells[index].style[`border${side}Width`]).toBe('12px');
        expect(cells[index].style[`border${side}Color`]).toBe('transparent');
      }
    }
    const overlays = [...element.querySelectorAll<SVGElement>('[data-superdoc-cell-border-overlay]')];
    expect(overlays).toHaveLength(4);
    expect(overlays.map((overlay) => overlay.querySelectorAll('path').length)).toEqual([6, 6, 6, 6]);
    expect(overlays[0].querySelector('[data-side="top"] path')?.getAttribute('d')).toBe('M 0.5 0.5 H 100');
    expect(overlays[1].querySelector('[data-side="top"] path')?.getAttribute('d')).toBe('M 0 0.5 H 99.5');
    expect(overlays[0].querySelector('[data-side="left"] path')?.getAttribute('d')).toBe('M 0.5 0.5 V 40');
    expect(overlays[2].querySelector('[data-side="left"] path')?.getAttribute('d')).toBe('M 0.5 0 V 39.5');
    expect(overlays[0].querySelector('[data-side="right"], [data-side="bottom"]')).toBeNull();
    expect(overlays[3].querySelector('[data-side="left"], [data-side="top"]')).toBeNull();
  });

  it.each(['inherited', 'explicit', 'none'] as const)(
    'closes a merged continuation at the page edge with %s bottom borders',
    (border) => {
      const block = createTestTableBlock();
      block.attrs = {
        borders: {
          bottom: { style: 'single', width: 2, color: '#334455' },
          insideH: { style: 'single', width: 1, color: '#998877' },
        },
      };
      block.rows = Array.from({ length: 6 }, (_, index) => ({
        id: `row-${index}` as BlockId,
        cells:
          index === 0
            ? [
                {
                  ...createTestTableBlock().rows[0].cells[0],
                  attrs: {
                    rowspan: 6,
                    ...(border === 'inherited'
                      ? {}
                      : {
                          borders: {
                            bottom: { style: border === 'none' ? 'none' : 'single', width: 3, color: '#AABBCC' },
                          },
                        }),
                  },
                },
              ]
            : [],
      }));
      const measure = createTestTableMeasure();
      measure.totalHeight = 120;
      measure.rows = Array.from({ length: 6 }, (_, index) => ({
        height: 20,
        cells: index === 0 ? [{ ...measure.rows[0].cells[0], rowSpan: 6, gridColumnStart: 0 }] : [],
      }));
      const element = renderTableFragment({
        doc,
        fragment: {
          ...createTestTableFragment(),
          fromRow: 2,
          toRow: 4,
          height: 40,
          continuesFromPrev: true,
          continuesOnNext: true,
        },
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: () => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });
      const cell = element.querySelector<HTMLElement>('[data-superdoc-table-row-role="body"]')!;
      expect(cell.style.height).toBe('40px');
      expect(cell.style.borderBottomStyle).toBe(border === 'none' ? 'none' : 'solid');
      if (border !== 'none') {
        expect(cell.style.borderBottomWidth).toBe(border === 'inherited' ? '2px' : '3px');
        const expectedColor = doc.createElement('div');
        expectedColor.style.color = border === 'inherited' ? '#334455' : '#AABBCC';
        expect(cell.style.borderBottomColor).toBe(expectedColor.style.color);
      }
    },
  );

  it.each([false, true])('bounds merged origin and continuation cells to rendered rows (partial=%s)', (partial) => {
    const block: TableBlock = {
      kind: 'table',
      id: 'merged' as BlockId,
      rows: Array.from({ length: 4 }, (_, row) => ({
        id: `row-${row}` as BlockId,
        cells: (row === 0 ? [0, 1] : [1]).map((column) => ({
          id: `cell-${row}-${column}` as BlockId,
          paragraph: { kind: 'paragraph' as const, id: `p-${row}-${column}` as BlockId, runs: [] },
          ...(column === 0 ? { attrs: { rowspan: 4, background: '#D9E2F3' } } : {}),
        })),
      })),
    };
    const measure: TableMeasure = {
      kind: 'table',
      columnWidths: [100, 100],
      totalWidth: 200,
      totalHeight: 80,
      rows: block.rows.map((row, index) => ({
        height: 20,
        cells: row.cells.map((_cell, cellIndex) => ({
          width: 100,
          height: 20,
          gridColumnStart: index === 0 ? cellIndex : 1,
          colSpan: 1,
          rowSpan: index === 0 && cellIndex === 0 ? 4 : 1,
          paragraph: { kind: 'paragraph' as const, lines: [], totalHeight: 20 },
        })),
      })),
    };
    const render = (fragment: TableFragment) =>
      renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: () => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });
    const height = partial ? 30 : 40;
    const first: TableFragment = {
      kind: 'table',
      blockId: block.id,
      fromRow: 0,
      toRow: 2,
      x: 0,
      y: 0,
      width: 200,
      height,
      continuesOnNext: true,
      ...(partial
        ? {
            partialRow: {
              rowIndex: 1,
              partialHeight: 10,
              fromLineByCell: [0],
              toLineByCell: [-1],
              isFirstPart: true,
              isLastPart: false,
            },
          }
        : {}),
    };
    expect(render(first).querySelector<HTMLElement>('[data-superdoc-table-row-role]')!.style.height).toBe(
      `${height}px`,
    );
    const last = render({
      ...first,
      fromRow: 2,
      toRow: 4,
      height: 40,
      partialRow: undefined,
      continuesFromPrev: true,
      continuesOnNext: false,
    });
    expect(last.firstElementChild?.getAttribute('style')).toContain('height: 40px');
    expect(
      render({
        ...first,
        toRow: 4,
        height: 80,
        partialRow: undefined,
        continuesOnNext: false,
      }).querySelector<HTMLElement>('[data-superdoc-table-row-role]')!.style.height,
    ).toBe('80px');
    measure.rows[0].cells[0].height = 60;
    expect(render(first).querySelector<HTMLElement>('[data-superdoc-table-row-role]')!.style.height).toBe('60px');
  });

  it('stamps both continuation edges', () => {
    const measure = createTestTableMeasure();
    const element = renderTableFragment({
      doc,
      context,
      block: createTestTableBlock(),
      fragment: { ...createTestTableFragment(), continuesFromPrev: true, continuesOnNext: true },
      measure,
      cellSpacingPx: 0,
      effectiveColumnWidths: measure.columnWidths,
      renderLine: () => doc.createElement('div'),
      applyFragmentFrame: () => {},
      applySdtDataset: () => {},
      applyStyles: () => {},
    });
    expect(element.dataset.continuesFromPrev).toBe('true');
    expect(element.dataset.continuesOnNext).toBe('true');
  });

  it('writes PM range attributes on the table fragment wrapper', () => {
    const fragment = {
      ...createTestTableFragment(),
      pmStart: 12,
      pmEnd: 34,
    };
    const measure = createTestTableMeasure();

    const element = renderTableFragment({
      doc,
      fragment,
      context,
      block: createTestTableBlock(),
      measure,
      cellSpacingPx: 0,
      effectiveColumnWidths: measure.columnWidths,
      renderLine: () => doc.createElement('div'),
      applyFragmentFrame: () => {},
      applySdtDataset: () => {},
      applyStyles: () => {},
    });

    expect(element.dataset.pmStart).toBe('12');
    expect(element.dataset.pmEnd).toBe('34');
  });

  it('applies outer left/right borders in separate mode even when cellSpacing is unset or zero', () => {
    const block = createTestTableBlock();
    block.attrs = {
      borderCollapse: 'separate',
      borders: {
        left: { style: 'single', width: 2, color: '#ff0000' },
        right: { style: 'single', width: 3, color: '#0000ff' },
      },
    };

    const element = renderTableFragment({
      doc,
      fragment: createTestTableFragment(),
      context,
      block,
      measure: createTestTableMeasure(),
      cellSpacingPx: 0,
      effectiveColumnWidths: [100],
      renderLine: () => doc.createElement('div'),
      applyFragmentFrame: () => {},
      applySdtDataset: () => {},
      applyStyles: () => {},
    });

    expect(element.style.borderLeftWidth).toBe('2px');
    expect(element.style.borderRightWidth).toBe('3px');
  });

  it('suppresses child chrome when table containerSdt shares id-less metadata', () => {
    const sharedSdt: SdtMetadata = {
      type: 'structuredContent',
      scope: 'block',
      alias: 'Shared Container',
    };
    const block: TableBlock = {
      kind: 'table',
      id: 'container-sdt-table' as BlockId,
      attrs: {
        containerSdt: sharedSdt,
      },
      rows: [
        {
          id: 'container-sdt-row' as BlockId,
          cells: [
            {
              id: 'container-sdt-cell' as BlockId,
              blocks: [
                {
                  kind: 'paragraph',
                  id: 'container-sdt-para' as BlockId,
                  runs: [{ text: 'Shared', fontFamily: 'Arial', fontSize: 16 }],
                  attrs: {
                    containerSdt: sharedSdt,
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const measure: TableMeasure = {
      kind: 'table',
      rows: [
        {
          cells: [
            {
              blocks: [
                {
                  kind: 'paragraph',
                  lines: [
                    {
                      fromRun: 0,
                      fromChar: 0,
                      toRun: 0,
                      toChar: 6,
                      width: 60,
                      ascent: 12,
                      descent: 4,
                      lineHeight: 20,
                    },
                  ],
                  totalHeight: 20,
                },
              ],
              width: 100,
              height: 20,
              gridColumnStart: 0,
              colSpan: 1,
              rowSpan: 1,
            },
          ],
          height: 20,
        },
      ],
      columnWidths: [100],
      totalWidth: 100,
      totalHeight: 20,
    };

    const element = renderTableFragment({
      doc,
      fragment: createTestTableFragment(),
      context,
      block,
      measure,
      cellSpacingPx: 0,
      effectiveColumnWidths: measure.columnWidths,
      renderLine: () => doc.createElement('div'),
      applyFragmentFrame: () => {},
      applySdtDataset: () => {},
      applyStyles: (el, styles) => Object.assign(el.style, styles),
    });

    const chromeElements = [
      ...(element.classList.contains('superdoc-structured-content-block') ? [element] : []),
      ...Array.from(element.querySelectorAll('.superdoc-structured-content-block')),
    ];
    expect(chromeElements).toHaveLength(1);
  });

  it('preserves keyed ancestor suppression through an id-less table SDT', () => {
    const idlessTableSdt: SdtMetadata = {
      type: 'structuredContent',
      scope: 'block',
      alias: 'Idless Table',
    };
    const outerSdt: SdtMetadata = {
      type: 'structuredContent',
      scope: 'block',
      id: 'outer-sdt',
      alias: 'Outer',
    };
    const block: TableBlock = {
      kind: 'table',
      id: 'idless-nested-table' as BlockId,
      attrs: {
        sdt: idlessTableSdt,
      },
      rows: [
        {
          id: 'idless-nested-row' as BlockId,
          cells: [
            {
              id: 'idless-nested-cell' as BlockId,
              blocks: [
                {
                  kind: 'paragraph',
                  id: 'idless-nested-para' as BlockId,
                  runs: [{ text: 'Nested', fontFamily: 'Arial', fontSize: 16 }],
                  attrs: {
                    containerSdt: outerSdt,
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const measure: TableMeasure = {
      kind: 'table',
      rows: [
        {
          cells: [
            {
              blocks: [
                {
                  kind: 'paragraph',
                  lines: [
                    {
                      fromRun: 0,
                      fromChar: 0,
                      toRun: 0,
                      toChar: 6,
                      width: 60,
                      ascent: 12,
                      descent: 4,
                      lineHeight: 20,
                    },
                  ],
                  totalHeight: 20,
                },
              ],
              width: 100,
              height: 20,
              gridColumnStart: 0,
              colSpan: 1,
              rowSpan: 1,
            },
          ],
          height: 20,
        },
      ],
      columnWidths: [100],
      totalWidth: 100,
      totalHeight: 20,
    };

    const element = renderTableFragment({
      doc,
      fragment: createTestTableFragment(),
      context,
      block,
      measure,
      cellSpacingPx: 0,
      effectiveColumnWidths: measure.columnWidths,
      ancestorContainerKey: 'structuredContent:outer-sdt',
      renderLine: () => doc.createElement('div'),
      applyFragmentFrame: () => {},
      applySdtDataset: () => {},
      applyStyles: (el, styles) => Object.assign(el.style, styles),
    });

    const chromeElements = [
      ...(element.classList.contains('superdoc-structured-content-block') ? [element] : []),
      ...Array.from(element.querySelectorAll('.superdoc-structured-content-block')),
    ];
    expect(chromeElements).toHaveLength(1);
    expect(chromeElements[0].querySelector('.superdoc-structured-content__label')?.textContent).toBe('Idless Table');
  });

  it('omits the table SDT label but keeps the wrapper when chrome is none', () => {
    const block = createTestTableBlock();
    block.attrs = {
      sdt: {
        type: 'structuredContent',
        scope: 'block',
        id: 'table-sdt-none',
        alias: 'Table Control',
      },
    };

    const element = renderTableFragment({
      doc,
      fragment: createTestTableFragment(),
      context,
      block,
      measure: createTestTableMeasure(),
      cellSpacingPx: 0,
      effectiveColumnWidths: [100],
      chrome: 'none',
      renderLine: () => doc.createElement('div'),
      applyFragmentFrame: () => {},
      applySdtDataset: () => {},
      applyStyles: (el, styles) => Object.assign(el.style, styles),
    });

    const chromeElements = [
      ...(element.classList.contains('superdoc-structured-content-block') ? [element] : []),
      ...Array.from(element.querySelectorAll('.superdoc-structured-content-block')),
    ];
    expect(chromeElements.length).toBeGreaterThanOrEqual(1);
    expect(element.querySelector('.superdoc-structured-content__label')).toBeFalsy();
  });

  describe('merged-cell border ownership', () => {
    it('renders the outer right border for a merged header cell in collapsed mode', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'merged-border-table' as BlockId,
        attrs: {
          borders: {
            top: { style: 'single', width: 2, color: '#000000' },
            right: { style: 'single', width: 2, color: '#000000' },
            bottom: { style: 'single', width: 2, color: '#000000' },
            left: { style: 'single', width: 2, color: '#000000' },
            insideH: { style: 'single', width: 1, color: '#333333' },
            insideV: { style: 'single', width: 1, color: '#333333' },
          },
        },
        rows: [
          {
            id: 'row-1' as BlockId,
            cells: [
              {
                id: 'cell-1' as BlockId,
                colSpan: 2,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-1' as BlockId,
                  runs: [],
                },
              },
            ],
          },
          {
            id: 'row-2' as BlockId,
            cells: [
              {
                id: 'cell-2-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-2-1' as BlockId,
                  runs: [],
                },
              },
              {
                id: 'cell-2-2' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-2-2' as BlockId,
                  runs: [],
                },
              },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 200,
                height: 20,
                gridColumnStart: 0,
                colSpan: 2,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 0,
                colSpan: 1,
                rowSpan: 1,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
        ],
        columnWidths: [100, 100],
        totalWidth: 200,
        totalHeight: 40,
      };

      const fragment: TableFragment = {
        kind: 'table',
        blockId: block.id,
        fromRow: 0,
        toRow: 2,
        x: 0,
        y: 0,
        width: 200,
        height: 40,
      };

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const mergedHeaderCell = element.children[0] as HTMLElement;
      expect(mergedHeaderCell.style.borderRightWidth).toBe('2px');
      expect(mergedHeaderCell.style.borderRightStyle).toBe('solid');
    });
  });

  describe('metadata embedding', () => {
    it('should embed metadata in data-table-boundaries attribute', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const columnBoundaries: TableColumnBoundary[] = [{ index: 0, x: 0, width: 100, minWidth: 25, resizable: true }];
      const fragment = createTestTableFragment(columnBoundaries);

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      expect(metadataAttr).toBeTruthy();

      const parsed = JSON.parse(metadataAttr!);
      expect(parsed.columns).toBeDefined();
      expect(parsed.columns).toHaveLength(1);
      expect(parsed.columns[0]).toMatchObject({
        i: 0,
        x: 0,
        w: 100,
        min: 25,
        r: 1,
      });
    });

    const spacerMeasure = (spacerWidth: number): TableMeasure => ({
      kind: 'table',
      rows: [
        {
          cells: [
            {
              paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
              width: 100,
              height: 20,
              gridColumnStart: 0,
              colSpan: 1,
            },
          ],
          height: 20,
        },
      ],
      columnWidths: [100, spacerWidth],
      totalWidth: 100 + spacerWidth,
      totalHeight: 20,
    });

    const renderSpacerTable = (spacerWidth: number): Element =>
      renderTableFragment({
        doc,
        fragment: createTestTableFragment([
          { index: 0, x: 0, width: 100, minWidth: 25, resizable: true },
          { index: 1, x: 100, width: spacerWidth, minWidth: 25, resizable: true },
        ]),
        context,
        block: createTestTableBlock(),
        measure: spacerMeasure(spacerWidth),
        cellSpacingPx: 0,
        effectiveColumnWidths: [100, spacerWidth],
        renderLine: () => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

    it('omits the resize boundary for a degenerate trailing gridAfter spacer column (SD-3345)', () => {
      const parsed = JSON.parse(renderSpacerTable(7).getAttribute('data-table-boundaries')!);
      expect(parsed.segments[1]).toEqual([]);
    });

    it('keeps the resize boundary for a normal-width trailing column (control)', () => {
      const parsed = JSON.parse(renderSpacerTable(40).getAttribute('data-table-boundaries')!);
      expect(parsed.segments[1].length).toBeGreaterThan(0);
    });

    it('should embed row boundary metadata when rowBoundaries are present', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const columnBoundaries: TableColumnBoundary[] = [{ index: 0, x: 0, width: 100, minWidth: 25, resizable: true }];
      const rowBoundaries: TableRowBoundary[] = [{ index: 0, y: 0, height: 20, minHeight: 10, resizable: true }];
      const fragment = createTestTableFragment(columnBoundaries, rowBoundaries);

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      expect(metadataAttr).toBeTruthy();

      const parsed = JSON.parse(metadataAttr!);
      expect(parsed.rows).toHaveLength(1);
      expect(parsed.rows[0]).toMatchObject({
        i: 0,
        y: 0,
        h: 20,
        min: 10,
        r: 1,
      });
    });

    it('should apply contentTop offset to row boundary y positions', () => {
      const block = createTestTableBlock();
      block.attrs = {
        borderCollapse: 'separate',
        borders: {
          top: { size: 2, color: '#000000', val: 'single' },
          right: { size: 2, color: '#000000', val: 'single' },
          bottom: { size: 2, color: '#000000', val: 'single' },
          left: { size: 2, color: '#000000', val: 'single' },
        },
      };

      const measure = createTestTableMeasure();
      measure.tableBorderWidths = { top: 2, right: 2, bottom: 2, left: 2 };

      const columnBoundaries: TableColumnBoundary[] = [{ index: 0, x: 0, width: 100, minWidth: 25, resizable: true }];
      const rowBoundaries: TableRowBoundary[] = [{ index: 0, y: 3, height: 20, minHeight: 10, resizable: false }];
      const fragment = createTestTableFragment(columnBoundaries, rowBoundaries);

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      expect(metadataAttr).toBeTruthy();

      const parsed = JSON.parse(metadataAttr!);
      expect(parsed.rows).toHaveLength(1);
      expect(parsed.rows[0]).toMatchObject({
        i: 0,
        y: 5,
        h: 20,
        min: 10,
        r: 0,
      });
    });

    it('should produce valid JSON serialization', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const columnBoundaries: TableColumnBoundary[] = [
        { index: 0, x: 0, width: 100, minWidth: 25, resizable: true },
        { index: 1, x: 100, width: 150, minWidth: 30, resizable: true },
      ];
      const fragment = createTestTableFragment(columnBoundaries);

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      expect(metadataAttr).toBeTruthy();

      expect(() => JSON.parse(metadataAttr!)).not.toThrow();

      const parsed = JSON.parse(metadataAttr!);
      expect(parsed.columns).toHaveLength(2);
    });

    it('should handle missing metadata gracefully', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const fragment = createTestTableFragment();

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      expect(element).toBeDefined();
      expect(element.getAttribute('data-table-boundaries')).toBeNull();
    });

    it('should handle empty columnBoundaries array', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const fragment = createTestTableFragment([]);

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      expect(metadataAttr).toBeTruthy();

      const parsed = JSON.parse(metadataAttr!);
      expect(parsed.columns).toHaveLength(0);
    });

    it('should correctly map resizable flag to binary', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const columnBoundaries: TableColumnBoundary[] = [
        { index: 0, x: 0, width: 100, minWidth: 25, resizable: true },
        { index: 1, x: 100, width: 150, minWidth: 30, resizable: false },
      ];
      const fragment = createTestTableFragment(columnBoundaries);

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      const parsed = JSON.parse(metadataAttr!);

      expect(parsed.columns[0].r).toBe(1);
      expect(parsed.columns[1].r).toBe(0);
    });

    it('should embed block ID in data-sd-block-id attribute', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const fragment = createTestTableFragment();

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      expect(element.getAttribute('data-sd-block-id')).toBe('test-table-1');
    });

    it('should add superdoc-table-fragment class', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const fragment = createTestTableFragment();

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      expect(element.classList.contains('superdoc-table-fragment')).toBe(true);
    });
  });

  describe('error handling', () => {
    it('should return placeholder when doc is not available', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const fragment = createTestTableFragment();

      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const element = renderTableFragment({
        doc: null as unknown as Document,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      expect(element.classList.contains('superdoc-error-placeholder')).toBe(true);
      expect(element.textContent).toContain('Document not available');

      expect(consoleErrorSpy).toHaveBeenCalledWith('DomPainter: document is not available');

      consoleErrorSpy.mockRestore();
    });
  });

  describe('metadata format', () => {
    it('should use compact property names (i, x, w, min, r)', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const columnBoundaries: TableColumnBoundary[] = [{ index: 0, x: 50, width: 100, minWidth: 25, resizable: true }];
      const fragment = createTestTableFragment(columnBoundaries);

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      const parsed = JSON.parse(metadataAttr!);

      expect(parsed.columns[0]).toHaveProperty('i');
      expect(parsed.columns[0]).toHaveProperty('x');
      expect(parsed.columns[0]).toHaveProperty('w');
      expect(parsed.columns[0]).toHaveProperty('min');
      expect(parsed.columns[0]).toHaveProperty('r');

      expect(parsed.columns[0]).not.toHaveProperty('index');
      expect(parsed.columns[0]).not.toHaveProperty('width');
      expect(parsed.columns[0]).not.toHaveProperty('minWidth');
      expect(parsed.columns[0]).not.toHaveProperty('resizable');
    });

    it('should preserve numeric precision', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const columnBoundaries: TableColumnBoundary[] = [
        { index: 0, x: 123.456, width: 789.012, minWidth: 25.5, resizable: true },
      ];
      const fragment = createTestTableFragment(columnBoundaries);

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      const parsed = JSON.parse(metadataAttr!);

      expect(parsed.columns[0].x).toBe(123.456);
      expect(parsed.columns[0].w).toBe(789.012);
      expect(parsed.columns[0].min).toBe(25.5);
    });
  });

  describe('cell width rescaling (SD-1859)', () => {
    it('should use fragment.columnWidths for cell widths when present', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'test-table-1' as BlockId,
        rows: [
          {
            id: 'row-1' as BlockId,
            cells: [
              {
                id: 'cell-1-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-1-1' as BlockId,
                  runs: [],
                },
              },
              {
                id: 'cell-1-2' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-1-2' as BlockId,
                  runs: [],
                },
              },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 432,
                height: 20,
                gridColumnStart: 0,
                colSpan: 1,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 432,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
              },
            ],
            height: 20,
          },
        ],
        columnWidths: [432, 432],
        totalWidth: 864,
        totalHeight: 20,
      };

      const fragment: TableFragment = {
        kind: 'table',
        blockId: 'test-table-1' as BlockId,
        fromRow: 0,
        toRow: 1,
        x: 0,
        y: 0,
        width: 624,
        height: 20,
        columnWidths: [312, 312],
      };

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: fragment.columnWidths ?? measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const cells = element.querySelectorAll<HTMLElement>('div[style*="position: absolute"]');
      expect(cells.length).toBeGreaterThanOrEqual(2);

      const cell1 = cells[0];
      expect(cell1.style.left).toBe('0px');
      expect(cell1.style.width).toBe('312px');

      const cell2 = cells[1];
      expect(cell2.style.left).toBe('312px');
      expect(cell2.style.width).toBe('312px');
    });

    it('should fall back to cellMeasure.width when fragment.columnWidths is absent', () => {
      const block = createTestTableBlock();
      const measure = createTestTableMeasure();
      const fragment: TableFragment = {
        kind: 'table',
        blockId: 'test-table-1' as BlockId,
        fromRow: 0,
        toRow: 1,
        x: 0,
        y: 0,
        width: 100,
        height: 20,
      };

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: fragment.columnWidths ?? measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const cells = element.querySelectorAll<HTMLElement>('div[style*="position: absolute"]');
      expect(cells.length).toBeGreaterThanOrEqual(1);

      expect(cells[0].style.width).toBe('100px');
    });
  });

  describe('boundary segment logic', () => {
    it('should create segments for cells with varying rowspan', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'test-table-segments' as BlockId,
        rows: [
          {
            id: 'row-0' as BlockId,
            cells: [
              {
                id: 'cell-0-0' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-0-0' as BlockId,
                  runs: [],
                },
                attrs: { colspan: 1, rowspan: 2 },
              },
              {
                id: 'cell-0-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-0-1' as BlockId,
                  runs: [],
                },
                attrs: { colspan: 1, rowspan: 1 },
              },
            ],
          },
          {
            id: 'row-1' as BlockId,
            cells: [
              {
                id: 'cell-1-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-1-1' as BlockId,
                  runs: [],
                },
                attrs: { colspan: 1, rowspan: 1 },
              },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 40,
                gridColumnStart: 0,
                colSpan: 1,
                rowSpan: 2,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
        ],
        columnWidths: [100, 100],
        totalWidth: 200,
        totalHeight: 40,
      };

      const columnBoundaries: TableColumnBoundary[] = [
        { index: 0, x: 0, width: 100, minWidth: 25, resizable: true },
        { index: 1, x: 100, width: 100, minWidth: 25, resizable: true },
      ];

      const fragment = createTestTableFragment(columnBoundaries);
      fragment.fromRow = 0;
      fragment.toRow = 2;

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      expect(metadataAttr).toBeTruthy();

      const parsed = JSON.parse(metadataAttr!);
      expect(parsed.segments).toBeDefined();
      expect(Array.isArray(parsed.segments)).toBe(true);

      expect(parsed.segments[1]).toBeDefined();
      expect(Array.isArray(parsed.segments[1])).toBe(true);
    });

    it('should handle cells spanning multiple rows with boundary detection', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'test-table-rowspan' as BlockId,
        rows: [
          {
            id: 'row-0' as BlockId,
            cells: [
              {
                id: 'cell-0-0' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-0-0' as BlockId,
                  runs: [],
                },
                attrs: { colspan: 1, rowspan: 3 },
              },
              {
                id: 'cell-0-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-0-1' as BlockId,
                  runs: [],
                },
              },
            ],
          },
          {
            id: 'row-1' as BlockId,
            cells: [
              {
                id: 'cell-1-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-1-1' as BlockId,
                  runs: [],
                },
              },
            ],
          },
          {
            id: 'row-2' as BlockId,
            cells: [
              {
                id: 'cell-2-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-2-1' as BlockId,
                  runs: [],
                },
              },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 60,
                gridColumnStart: 0,
                colSpan: 1,
                rowSpan: 3,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
        ],
        columnWidths: [100, 100],
        totalWidth: 200,
        totalHeight: 60,
      };

      const columnBoundaries: TableColumnBoundary[] = [
        { index: 0, x: 0, width: 100, minWidth: 25, resizable: true },
        { index: 1, x: 100, width: 100, minWidth: 25, resizable: true },
      ];

      const fragment = createTestTableFragment(columnBoundaries);
      fragment.fromRow = 0;
      fragment.toRow = 3;

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      expect(metadataAttr).toBeTruthy();

      const parsed = JSON.parse(metadataAttr!);
      expect(parsed.segments).toBeDefined();

      expect(parsed.segments[1]).toBeDefined();
      expect(Array.isArray(parsed.segments[1])).toBe(true);
      expect(parsed.segments[1].length).toBeGreaterThan(0);
    });

    it('should handle empty rows gracefully', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'test-table-empty' as BlockId,
        rows: [
          {
            id: 'row-0' as BlockId,
            cells: [
              {
                id: 'cell-0-0' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-0-0' as BlockId,
                  runs: [],
                },
              },
            ],
          },
          {
            id: 'row-1' as BlockId,
            cells: [],
          },
          {
            id: 'row-2' as BlockId,
            cells: [
              {
                id: 'cell-2-0' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-2-0' as BlockId,
                  runs: [],
                },
              },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 0,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
          {
            cells: [],
            height: 20,
          },
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 0,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
        ],
        columnWidths: [100],
        totalWidth: 100,
        totalHeight: 60,
      };

      const columnBoundaries: TableColumnBoundary[] = [{ index: 0, x: 0, width: 100, minWidth: 25, resizable: true }];

      const fragment = createTestTableFragment(columnBoundaries);
      fragment.fromRow = 0;
      fragment.toRow = 3;

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      expect(element).toBeDefined();
      const metadataAttr = element.getAttribute('data-table-boundaries');
      expect(metadataAttr).toBeTruthy();
    });

    it('should properly merge adjacent segments', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'test-table-merge' as BlockId,
        rows: [
          {
            id: 'row-0' as BlockId,
            cells: [
              {
                id: 'cell-0-0' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-0-0' as BlockId,
                  runs: [],
                },
              },
              {
                id: 'cell-0-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-0-1' as BlockId,
                  runs: [],
                },
              },
            ],
          },
          {
            id: 'row-1' as BlockId,
            cells: [
              {
                id: 'cell-1-0' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-1-0' as BlockId,
                  runs: [],
                },
              },
              {
                id: 'cell-1-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-1-1' as BlockId,
                  runs: [],
                },
              },
            ],
          },
          {
            id: 'row-2' as BlockId,
            cells: [
              {
                id: 'cell-2-0' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-2-0' as BlockId,
                  runs: [],
                },
              },
              {
                id: 'cell-2-1' as BlockId,
                paragraph: {
                  kind: 'paragraph',
                  id: 'para-2-1' as BlockId,
                  runs: [],
                },
              },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 0,
                colSpan: 1,
                rowSpan: 1,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 0,
                colSpan: 1,
                rowSpan: 1,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 0,
                colSpan: 1,
                rowSpan: 1,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 20 },
                width: 100,
                height: 20,
                gridColumnStart: 1,
                colSpan: 1,
                rowSpan: 1,
              },
            ],
            height: 20,
          },
        ],
        columnWidths: [100, 100],
        totalWidth: 200,
        totalHeight: 60,
      };

      const columnBoundaries: TableColumnBoundary[] = [
        { index: 0, x: 0, width: 100, minWidth: 25, resizable: true },
        { index: 1, x: 100, width: 100, minWidth: 25, resizable: true },
      ];

      const fragment = createTestTableFragment(columnBoundaries);
      fragment.fromRow = 0;
      fragment.toRow = 3;

      const element = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block, _line, _ctx, _lineIndex, _isLastLine) => doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      });

      const metadataAttr = element.getAttribute('data-table-boundaries');
      expect(metadataAttr).toBeTruthy();

      const parsed = JSON.parse(metadataAttr!);
      expect(parsed.segments).toBeDefined();

      expect(parsed.segments[1]).toBeDefined();
      expect(Array.isArray(parsed.segments[1])).toBe(true);

      const col1Segments = parsed.segments[1];
      expect(col1Segments.length).toBeGreaterThan(0);

      col1Segments.forEach((seg: { c: number; y: number; h: number }) => {
        expect(seg).toHaveProperty('c');
        expect(seg).toHaveProperty('y');
        expect(seg).toHaveProperty('h');
        expect(typeof seg.y).toBe('number');
        expect(typeof seg.h).toBe('number');
      });
    });

    it('should scope segments to fragment row range for split tables', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'test-table-split' as BlockId,
        rows: [
          {
            id: 'row-0' as BlockId,
            cells: [
              { id: 'cell-0-0' as BlockId, paragraph: { kind: 'paragraph', id: 'p-0-0' as BlockId, runs: [] } },
              { id: 'cell-0-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-0-1' as BlockId, runs: [] } },
            ],
          },
          {
            id: 'row-1' as BlockId,
            cells: [
              { id: 'cell-1-0' as BlockId, paragraph: { kind: 'paragraph', id: 'p-1-0' as BlockId, runs: [] } },
              { id: 'cell-1-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-1-1' as BlockId, runs: [] } },
            ],
          },
          {
            id: 'row-2' as BlockId,
            cells: [
              { id: 'cell-2-0' as BlockId, paragraph: { kind: 'paragraph', id: 'p-2-0' as BlockId, runs: [] } },
              { id: 'cell-2-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-2-1' as BlockId, runs: [] } },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 30 },
                width: 100,
                height: 30,
                gridColumnStart: 0,
                colSpan: 1,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 30 },
                width: 100,
                height: 30,
                gridColumnStart: 1,
                colSpan: 1,
              },
            ],
            height: 30,
          },
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 30 },
                width: 100,
                height: 30,
                gridColumnStart: 0,
                colSpan: 1,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 30 },
                width: 100,
                height: 30,
                gridColumnStart: 1,
                colSpan: 1,
              },
            ],
            height: 30,
          },
          {
            cells: [
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 30 },
                width: 100,
                height: 30,
                gridColumnStart: 0,
                colSpan: 1,
              },
              {
                paragraph: { kind: 'paragraph', lines: [], totalHeight: 30 },
                width: 100,
                height: 30,
                gridColumnStart: 1,
                colSpan: 1,
              },
            ],
            height: 30,
          },
        ],
        columnWidths: [100, 100],
        totalWidth: 200,
        totalHeight: 90,
      };

      const columnBoundaries: TableColumnBoundary[] = [
        { index: 0, x: 0, width: 100, minWidth: 25, resizable: true },
        { index: 1, x: 100, width: 100, minWidth: 25, resizable: true },
      ];

      const renderDeps = {
        doc,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: (_block: ParagraphBlock, _line: unknown, _ctx: unknown, _lineIndex: number, _isLastLine: boolean) =>
          doc.createElement('div'),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
        applyStyles: () => {},
      };

      const fragment1: TableFragment = {
        kind: 'table',
        blockId: 'test-table-split' as BlockId,
        fromRow: 0,
        toRow: 2,
        x: 0,
        y: 0,
        width: 200,
        height: 60,
        continuesOnNext: true,
        metadata: { columnBoundaries, coordinateSystem: 'fragment' },
      };

      const el1 = renderTableFragment({ ...renderDeps, fragment: fragment1 });
      const parsed1 = JSON.parse(el1.getAttribute('data-table-boundaries')!);

      expect(parsed1.segments[1]).toHaveLength(1);
      expect(parsed1.segments[1][0].h).toBe(60);
      expect(parsed1.segments[1][0].y).toBe(0);

      const fragment2: TableFragment = {
        kind: 'table',
        blockId: 'test-table-split' as BlockId,
        fromRow: 2,
        toRow: 3,
        x: 0,
        y: 0,
        width: 200,
        height: 30,
        continuesFromPrev: true,
        metadata: { columnBoundaries, coordinateSystem: 'fragment' },
      };

      const el2 = renderTableFragment({ ...renderDeps, fragment: fragment2 });
      const parsed2 = JSON.parse(el2.getAttribute('data-table-boundaries')!);

      expect(parsed2.segments[1]).toHaveLength(1);
      expect(parsed2.segments[1][0].h).toBe(30);
      expect(parsed2.segments[1][0].y).toBe(0);
    });
  });

  describe('RTL table (bidiVisual)', () => {
    it('mirrors ghost cell x positions for RTL tables with rowspan continuations', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'rtl-ghost-table' as BlockId,
        attrs: {
          tableProperties: { rightToLeft: true },
          borders: {
            top: { style: 'single', width: 1, color: '#000' },
            bottom: { style: 'single', width: 1, color: '#000' },
            insideH: { style: 'single', width: 1, color: '#000' },
            insideV: { style: 'single', width: 1, color: '#000' },
          },
        },
        rows: [
          {
            id: 'row-1' as BlockId,
            cells: [
              { id: 'c-1-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-1-1' as BlockId, runs: [] } },
              { id: 'c-1-2' as BlockId, paragraph: { kind: 'paragraph', id: 'p-1-2' as BlockId, runs: [] } },
            ],
          },
          {
            id: 'row-2' as BlockId,
            cells: [
              { id: 'c-2-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-2-1' as BlockId, runs: [] } },
              { id: 'c-2-2' as BlockId, paragraph: { kind: 'paragraph', id: 'p-2-2' as BlockId, runs: [] } },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 2 },
              { width: 200, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
            ],
            height: 20,
          },
          {
            cells: [{ width: 200, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 }],
            height: 20,
          },
        ],
        columnWidths: [100, 200],
        totalWidth: 300,
        totalHeight: 40,
      };

      const fragment: TableFragment = {
        kind: 'table',
        blockId: 'rtl-ghost-table' as BlockId,
        fromRow: 1,
        toRow: 2,
        continuesFromPrev: true,
        x: 0,
        y: 0,
        width: 300,
        height: 20,
      };

      const el = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: () => doc.createElement('div'),
        applyStyles: (e, s) => Object.assign(e.style, s),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
      });

      const ghostCells = Array.from(el.querySelectorAll('div')).filter(
        (d) => d.style.position === 'absolute' && d.style.overflow === 'hidden' && d.childElementCount === 0,
      );

      expect(ghostCells.length).toBeGreaterThanOrEqual(1);
      const ghostLeft = parseFloat(ghostCells[0].style.left);
      expect(ghostLeft).toBe(200);
    });

    it('passes isRtl to renderTableRow for body rows', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'rtl-pass-table' as BlockId,
        attrs: { tableProperties: { rightToLeft: true } },
        rows: [
          {
            id: 'row-1' as BlockId,
            cells: [
              { id: 'c-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-1' as BlockId, runs: [] } },
              { id: 'c-2' as BlockId, paragraph: { kind: 'paragraph', id: 'p-2' as BlockId, runs: [] } },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
              { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
            ],
            height: 20,
          },
        ],
        columnWidths: [100, 100],
        totalWidth: 200,
        totalHeight: 20,
      };

      const fragment: TableFragment = {
        kind: 'table',
        blockId: 'rtl-pass-table' as BlockId,
        fromRow: 0,
        toRow: 1,
        x: 0,
        y: 0,
        width: 200,
        height: 20,
      };

      const el = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: () => doc.createElement('div'),
        applyStyles: (e, s) => Object.assign(e.style, s),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
      });

      const cells = Array.from(el.querySelectorAll('div')).filter(
        (d) => d.style.position === 'absolute' && d.style.width === '100px',
      );

      const positions = cells.map((c) => parseFloat(c.style.left)).sort((a, b) => a - b);
      expect(positions).toEqual([0, 100]);
    });

    it('mirrors cells when RTL comes from the typed tableDirectionContext', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'rtl-context-table' as BlockId,
        attrs: { tableDirectionContext: { visualDirection: 'rtl' } },
        rows: [
          {
            id: 'row-1' as BlockId,
            cells: [
              { id: 'c-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-1' as BlockId, runs: [] } },
              { id: 'c-2' as BlockId, paragraph: { kind: 'paragraph', id: 'p-2' as BlockId, runs: [] } },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              { width: 80, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
              { width: 120, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
            ],
            height: 20,
          },
        ],
        columnWidths: [80, 120],
        totalWidth: 200,
        totalHeight: 20,
      };

      const fragment: TableFragment = {
        kind: 'table',
        blockId: 'rtl-context-table' as BlockId,
        fromRow: 0,
        toRow: 1,
        x: 0,
        y: 0,
        width: 200,
        height: 20,
        metadata: {
          columnBoundaries: [
            { index: 0, x: 0, width: 80, minWidth: 25, resizable: true },
            { index: 1, x: 80, width: 120, minWidth: 25, resizable: true },
          ],
          coordinateSystem: 'fragment',
        },
      };

      const el = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: () => doc.createElement('div'),
        applyStyles: (e, s) => Object.assign(e.style, s),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
      });

      const cells = Array.from(el.querySelectorAll('div')).filter(
        (d) => d.style.position === 'absolute' && (d.style.width === '80px' || d.style.width === '120px'),
      );
      expect(cells).toHaveLength(2);

      const cellByWidth = new Map(cells.map((cell) => [cell.style.width, cell]));
      expect(cellByWidth.get('80px')?.style.left).toBe('120px');
      expect(cellByWidth.get('120px')?.style.left).toBe('0px');

      const boundaries = JSON.parse(el.getAttribute('data-table-boundaries')!);
      expect(boundaries.rtl).toBe(true);
    });
  });

  describe('repeated header rowspan crossing the header boundary (SD-1962)', () => {
    it('advances past both header rows before painting the body, when a header rowspan crosses into a non-header row', () => {
      const block: TableBlock = {
        kind: 'table',
        id: 'header-rowspan-table' as BlockId,
        rows: [
          {
            id: 'row-0' as BlockId,
            attrs: { tableRowProperties: { repeatHeader: true } },
            cells: [
              { id: 'c-0-0' as BlockId, paragraph: { kind: 'paragraph', id: 'p-0-0' as BlockId, runs: [] } },
              { id: 'c-0-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-0-1' as BlockId, runs: [] } },
            ],
          },
          {
            id: 'row-1' as BlockId,
            cells: [{ id: 'c-1-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-1-1' as BlockId, runs: [] } }],
          },
          {
            id: 'row-2' as BlockId,
            cells: [
              { id: 'c-2-0' as BlockId, paragraph: { kind: 'paragraph', id: 'p-2-0' as BlockId, runs: [] } },
              { id: 'c-2-1' as BlockId, paragraph: { kind: 'paragraph', id: 'p-2-1' as BlockId, runs: [] } },
            ],
          },
        ],
      };

      const measure: TableMeasure = {
        kind: 'table',
        rows: [
          {
            cells: [
              { width: 100, height: 20, gridColumnStart: 0, colSpan: 1, rowSpan: 2 },
              { width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
            ],
            height: 20,
          },
          {
            cells: [{ width: 100, height: 20, gridColumnStart: 1, colSpan: 1, rowSpan: 1 }],
            height: 20,
          },
          {
            cells: [
              { width: 100, height: 30, gridColumnStart: 0, colSpan: 1, rowSpan: 1 },
              { width: 100, height: 30, gridColumnStart: 1, colSpan: 1, rowSpan: 1 },
            ],
            height: 30,
          },
        ],
        columnWidths: [100, 100],
        totalWidth: 200,
        totalHeight: 70,
      };

      const fragment: TableFragment = {
        kind: 'table',
        blockId: 'header-rowspan-table' as BlockId,
        fromRow: 2,
        toRow: 3,
        continuesFromPrev: true,
        repeatHeaderCount: 2,
        x: 0,
        y: 0,
        width: 200,
        height: 70,
      };

      const el = renderTableFragment({
        doc,
        fragment,
        context,
        block,
        measure,
        cellSpacingPx: 0,
        effectiveColumnWidths: measure.columnWidths,
        renderLine: () => doc.createElement('div'),
        applyStyles: (e, s) => Object.assign(e.style, s),
        applyFragmentFrame: () => {},
        applySdtDataset: () => {},
      });

      const cellDivs = Array.from(el.querySelectorAll('div')).filter(
        (d) => d.style.position === 'absolute' && d.style.width === '100px',
      );

      const column0HeaderCell = cellDivs.find((d) => parseFloat(d.style.left) === 0 && parseFloat(d.style.top) === 0);
      expect(column0HeaderCell).toBeDefined();
      expect(parseFloat(column0HeaderCell!.style.height)).toBe(40);

      const column1Row1Cell = cellDivs.find((d) => parseFloat(d.style.left) === 100 && parseFloat(d.style.top) === 20);
      expect(column1Row1Cell).toBeDefined();
      expect(parseFloat(column1Row1Cell!.style.height)).toBe(20);

      const bodyCells = cellDivs.filter((d) => parseFloat(d.style.top) === 40);
      expect(bodyCells.length).toBe(2);
      const bodyLefts = bodyCells.map((d) => parseFloat(d.style.left)).sort((a, b) => a - b);
      expect(bodyLefts).toEqual([0, 100]);

      const overlappingColumn0Cell = cellDivs.find(
        (d) => parseFloat(d.style.left) === 0 && parseFloat(d.style.top) === 20,
      );
      expect(overlappingColumn0Cell).toBeUndefined();
    });
  });
});
