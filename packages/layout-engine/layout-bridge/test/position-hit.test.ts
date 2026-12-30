import { describe, expect, it } from 'vite-plus/test';
import type { FlowBlock, ParagraphAttrs, Layout, Page, TableFragment } from '@superdoc/contracts';
import { isRtlBlock, determineColumn, determineTableColumn } from '../src/position-hit';

const paragraph = (attrs?: Record<string, unknown>): FlowBlock => ({
  kind: 'paragraph',
  id: 'p1',
  runs: [],
  attrs: attrs as ParagraphAttrs | undefined,
});

describe('isRtlBlock', () => {
  it('uses resolved paragraph direction context for inline direction', () => {
    expect(
      isRtlBlock(
        paragraph({
          directionContext: {
            inlineDirection: 'rtl',
            writingMode: 'horizontal-tb',
          },
        }),
      ),
    ).toBe(true);
  });

  it('does not treat writing mode as inline RTL direction', () => {
    expect(isRtlBlock(paragraph({ textDirection: 'tbRl' }))).toBe(false);
  });

  it('lets resolved direction context override paragraphProperties.rightToLeft', () => {
    expect(
      isRtlBlock(
        paragraph({
          paragraphProperties: { rightToLeft: true },
          directionContext: {
            inlineDirection: 'ltr',
            writingMode: 'horizontal-tb',
          },
        }),
      ),
    ).toBe(false);
  });

  it('falls through to paragraphProperties.rightToLeft when directionContext.inlineDirection is undefined', () => {
    expect(
      isRtlBlock(
        paragraph({
          paragraphProperties: { rightToLeft: true },
          directionContext: {
            inlineDirection: undefined,
            writingMode: 'horizontal-tb',
          },
        }),
      ),
    ).toBe(true);
  });

  it('falls back to paragraphProperties.rightToLeft when no other direction signal is present', () => {
    expect(isRtlBlock(paragraph({ paragraphProperties: { rightToLeft: true } }))).toBe(true);
    expect(isRtlBlock(paragraph({ paragraphProperties: { rightToLeft: false } }))).toBe(false);
  });
});

describe('determineColumn (SD-2629: resolved per-column boundaries)', () => {
  const makeLayout = (columns: Layout['columns']): Layout =>
    ({ pageSize: { w: 600, h: 800 }, pages: [], columns }) as unknown as Layout;

  it('returns 0 for single-column or missing columns', () => {
    expect(determineColumn(makeLayout(undefined), 300)).toBe(0);
    expect(determineColumn(makeLayout({ count: 1, gap: 0 }), 300)).toBe(0);
  });

  it('maps x to equal columns by uniform boundaries', () => {
    const layout = makeLayout({ count: 2, gap: 0 });
    expect(determineColumn(layout, 100)).toBe(0);
    expect(determineColumn(layout, 350)).toBe(1);
  });

  it('honors per-column widths for explicit columns, not a uniform stride', () => {
    const layout = makeLayout({ count: 2, gap: 0, widths: [100, 400], equalWidth: false });
    expect(determineColumn(layout, 50)).toBe(0);
    expect(determineColumn(layout, 150)).toBe(1);
  });

  it('maps an absolute x using the page margins and content width, not full page from origin 0 (SD-2629)', () => {
    const page = {
      columns: { count: 3, gap: 24 },
      margins: { left: 96, right: 96 },
      size: { w: 816, h: 1056 },
    } as unknown as Page;
    const layout = { pageSize: { w: 816, h: 1056 }, columns: page.columns, pages: [page] } as unknown as Layout;
    expect(determineColumn(layout, 300, page)).toBe(0);
    expect(determineColumn(layout, 540, page)).toBe(2);
  });

  it('resolves a click to the visually containing column in an RTL section', () => {
    const columns = { count: 3, gap: 24, direction: 'rtl' as const };
    const page = {
      columns,
      margins: { left: 96, right: 96 },
      size: { w: 816, h: 1056 },
    } as unknown as Page;
    const layout = { pageSize: { w: 816, h: 1056 }, columns, pages: [page] } as unknown as Layout;

    expect(determineColumn(layout, 700, page)).toBe(0);
    expect(determineColumn(layout, 400, page)).toBe(1);
    expect(determineColumn(layout, 150, page)).toBe(2);
    expect(determineColumn(layout, 816, page)).toBe(0);
    expect(determineColumn(layout, 0, page)).toBe(2);

    const ltrColumns = { count: 3, gap: 24 };
    const ltrPage = { ...page, columns: ltrColumns } as unknown as Page;
    const ltrLayout = { pageSize: { w: 816, h: 1056 }, columns: ltrColumns, pages: [ltrPage] } as unknown as Layout;
    expect(determineColumn(ltrLayout, 700, ltrPage)).toBe(2);
    expect(determineColumn(ltrLayout, 150, ltrPage)).toBe(0);
  });

  it('maps a hit to its mid-page column region, not the page-start columns (SD-2629)', () => {
    const page = {
      columns: { count: 1, gap: 0 },
      columnRegions: [
        { yStart: 96, yEnd: 300, columns: { count: 1, gap: 0 } },
        { yStart: 300, yEnd: 700, columns: { count: 2, gap: 24 } },
      ],
      margins: { left: 96, right: 96 },
      size: { w: 816, h: 1056 },
    } as unknown as Page;
    const layout = { pageSize: { w: 816, h: 1056 }, columns: page.columns, pages: [page] } as unknown as Layout;
    expect(determineColumn(layout, 450, page, 400)).toBe(1);
    expect(determineColumn(layout, 450, page, 200)).toBe(0);
  });

  it('clamps a table fragment columnIndex against its mid-page region count, not page-start (SD-2629)', () => {
    const page = {
      columns: { count: 1, gap: 0 },
      columnRegions: [
        { yStart: 96, yEnd: 300, columns: { count: 1, gap: 0 } },
        { yStart: 300, yEnd: 700, columns: { count: 2, gap: 24 } },
      ],
      margins: { left: 96, right: 96 },
      size: { w: 816, h: 1056 },
    } as unknown as Page;
    const layout = { pageSize: { w: 816, h: 1056 }, columns: page.columns, pages: [page] } as unknown as Layout;
    const tableInRegion = { kind: 'table', x: 96, y: 400, columnIndex: 1 } as unknown as TableFragment;
    const tableInSingle = { kind: 'table', x: 96, y: 200, columnIndex: 1 } as unknown as TableFragment;
    expect(determineTableColumn(layout, tableInRegion, page)).toBe(1);
    expect(determineTableColumn(layout, tableInSingle, page)).toBe(0);
  });
});
