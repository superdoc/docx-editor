import './setup-dom.ts';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createTestPainter as createDomPainter } from './_test-utils.js';
import type { ColumnRegion, Fragment, FlowBlock, Layout, Measure, Page } from '@superdoc/contracts';

const fragAt = (x: number, y: number = 100): Fragment => ({
  kind: 'para',
  blockId: `frag-${x}-${y}`,
  fromLine: 0,
  toLine: 1,
  x,
  y,
  width: 100,
});

const buildPage = (overrides: Partial<Page> = {}): Page => ({
  number: 1,
  fragments: [],
  margins: { top: 96, right: 96, bottom: 96, left: 96 },
  ...overrides,
});

const buildLayout = (page: Page, pageSize = { w: 816, h: 1056 }): Layout => ({
  pageSize,
  pages: [page],
});

const querySeparators = (mount: HTMLElement): HTMLDivElement[] => {
  return Array.from(mount.querySelectorAll('div')).filter((el) => {
    const s = el.style;
    return s.position === 'absolute' && s.width === '1px' && s.backgroundColor === '#000000';
  }) as HTMLDivElement[];
};

const paintOnce = (layout: Layout, mount: HTMLElement): void => {
  const painter = createDomPainter({ blocks: [], measures: [] });
  painter.paint(layout, mount);
};

const paintWithBlocks = (layout: Layout, mount: HTMLElement, blocks: FlowBlock[], measures: Measure[]): void => {
  const painter = createDomPainter({ blocks, measures });
  painter.paint(layout, mount);
};

const FLOAT_BLOCK_ID = 'float-fixture';
const floatBlock: FlowBlock = {
  kind: 'image',
  id: FLOAT_BLOCK_ID,
  src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
  attrs: {},
};
const floatMeasure: Measure = { kind: 'image', width: 10, height: 10, scale: 1, naturalWidth: 10, naturalHeight: 10 };

const floatAt = (x: number, width: number, y: number = 100): Fragment => ({
  kind: 'image',
  blockId: FLOAT_BLOCK_ID,
  x,
  y,
  width,
  height: 10,
  isAnchored: true,
});

describe('DomPainter renderColumnSeparators', () => {
  let mount: HTMLElement;

  beforeEach(() => {
    mount = document.createElement('div');
    document.body.appendChild(mount);
  });

  afterEach(() => {
    mount.remove();
  });

  describe('fallback path (page.columns only)', () => {
    it('draws a single separator centered in the gap for 2 equal columns', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [fragAt(96), fragAt(432)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.left).toBe('408px');
      expect(seps[0].style.top).toBe('96px');
      expect(seps[0].style.height).toBe('864px');
    });

    it('gates an RTL separator on the LEFT column, which is the later one there', () => {
      const firstColumnOnly = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true, direction: 'rtl' },
        fragments: [fragAt(432)],
      });
      paintOnce(buildLayout(firstColumnOnly), mount);
      expect(querySeparators(mount)).toHaveLength(0);

      mount.remove();
      mount = document.createElement('div');
      document.body.append(mount);

      const bothColumns = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true, direction: 'rtl' },
        fragments: [fragAt(432), fragAt(96)],
      });
      paintOnce(buildLayout(bothColumns), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.left).toBe('408px');
    });

    it('does not let a page-wide anchored graphic satisfy the RTL gate', () => {
      const watermark: Fragment = { ...fragAt(0), width: 816 };
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true, direction: 'rtl' },
        fragments: [fragAt(432), watermark],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('draws the RTL separator for a wide right-aligned table whose x is OUTSIDE its column', () => {
      const wideRtlTable: Fragment = { ...fragAt(-116), width: 500, columnIndex: 1 };
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true, direction: 'rtl' },
        fragments: [{ ...fragAt(432), columnIndex: 0 }, wideRtlTable],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.left).toBe('408px');
    });

    it('still ignores an over-wide table that belongs to the FIRST column', () => {
      const rtl = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true, direction: 'rtl' },
        fragments: [{ ...fragAt(220), width: 500, columnIndex: 0 }],
      });
      paintOnce(buildLayout(rtl), mount);
      expect(querySeparators(mount)).toHaveLength(0);

      mount.remove();
      mount = document.createElement('div');
      document.body.append(mount);

      const ltr = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [{ ...fragAt(96), width: 500, columnIndex: 0 }],
      });
      paintOnce(buildLayout(ltr), mount);
      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('counts a fragment nudged out of its column by a negative indent', () => {
      const outdented: Fragment = { ...fragAt(422), columnIndex: 1 };
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [{ ...fragAt(96), columnIndex: 0 }, outdented],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(1);
    });

    it('attributes a fragment on a zero-gap column boundary to the LATER column', () => {
      const page = buildPage({
        columns: { count: 2, gap: 0, withSeparator: true },
        fragments: [fragAt(96), fragAt(408)],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(1);
    });

    it('does not let a page-wide anchored graphic satisfy the LTR gate either', () => {
      const watermark: Fragment = { ...fragAt(0), width: 816 };
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [fragAt(96), watermark],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('still draws the separator when the later column holds only an outdented paragraph', () => {
      const outdented: Fragment = { ...fragAt(432 - 40), width: 288 };
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [fragAt(96), outdented],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(1);
    });

    it('ignores content that overflows the FIRST column when nothing recorded its column', () => {
      const overflowing: Fragment = { ...fragAt(96), width: 500 };
      const page = buildPage({
        columns: { count: 2, gap: 48, widths: [100, 400], equalWidth: false, withSeparator: true },
        fragments: [overflowing],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('does not let a page-wide graphic satisfy the gate when explicit widths overfill the page', () => {
      const overfull = { count: 2, gap: 48, widths: [150, 600], equalWidth: false, withSeparator: true };
      const pageWide: Fragment = { ...fragAt(96), width: 624 };
      const cases = {
        ltr: { first: fragAt(96), later: fragAt(300) },
        rtl: { first: fragAt(570), later: fragAt(200) },
      } as const;

      for (const direction of ['ltr', 'rtl'] as const) {
        const { first, later } = cases[direction];
        for (const [fragments, expected] of [
          [[first, pageWide], 0],
          [[first, later], 1],
        ] as const) {
          mount.remove();
          mount = document.createElement('div');
          document.body.append(mount);

          paintOnce(buildLayout(buildPage({ columns: { ...overfull, direction }, fragments })), mount);
          expect(querySeparators(mount)).toHaveLength(expected);
        }
      }
    });

    it('draws count-1 separators for 3 equal columns', () => {
      const page = buildPage({
        columns: { count: 3, gap: 48, withSeparator: true },
        fragments: [fragAt(96), fragAt(320), fragAt(544)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(2);
      expect(seps.map((s) => s.style.left)).toEqual(['296px', '520px']);
    });

    it('uses authored explicit column widths (unscaled) when drawing separators (SD-2629)', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, widths: [200, 300], equalWidth: false, withSeparator: true },
        fragments: [fragAt(96), fragAt(360)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.left).toBe('320px');
    });

    it('renders nothing when withSeparator is false', () => {
      const page = buildPage({ columns: { count: 2, gap: 48, withSeparator: false } });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('renders nothing when withSeparator is omitted (undefined)', () => {
      const page = buildPage({ columns: { count: 2, gap: 48 } });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('renders nothing for single-column pages', () => {
      const page = buildPage({ columns: { count: 1, gap: 0, withSeparator: true } });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('renders nothing when page has neither columns nor columnRegions', () => {
      paintOnce(buildLayout(buildPage()), mount);
      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('renders nothing when page.margins is missing', () => {
      const page: Page = {
        number: 1,
        fragments: [],
        columns: { count: 2, gap: 48, withSeparator: true },
      };
      paintOnce(buildLayout(page), mount);
      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('renders nothing when columnWidth collapses to <=1px', () => {
      const page = buildPage({
        margins: { top: 10, right: 10, bottom: 10, left: 10 },
        columns: { count: 2, gap: 100, withSeparator: true },
      });
      paintOnce(buildLayout(page, { w: 110, h: 200 }), mount);
      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('renders nothing for equal columns whose gap overflows the content area (SD-2629 legacy guard)', () => {
      const page = buildPage({
        columns: { count: 3, gap: 400, withSeparator: true },
        fragments: [fragAt(96), fragAt(2000)],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });
  });

  describe('region-aware path (page.columnRegions)', () => {
    it('draws per-region separators bounded by each region yStart/yEnd', () => {
      const regions: ColumnRegion[] = [
        { yStart: 96, yEnd: 400, columns: { count: 2, gap: 48, withSeparator: true } },
        { yStart: 400, yEnd: 700, columns: { count: 3, gap: 48, withSeparator: true } },
      ];
      const page = buildPage({
        columns: regions[0].columns,
        columnRegions: regions,
        fragments: [fragAt(96, 200), fragAt(432, 200), fragAt(96, 500), fragAt(320, 500), fragAt(544, 500)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(3);

      expect(seps[0].style.top).toBe('96px');
      expect(seps[0].style.height).toBe('304px');
      expect(seps[0].style.left).toBe('408px');

      expect(seps[1].style.top).toBe('400px');
      expect(seps[1].style.height).toBe('300px');
      expect(seps[2].style.top).toBe('400px');
      expect(seps[2].style.height).toBe('300px');
      expect([seps[1].style.left, seps[2].style.left]).toEqual(['296px', '520px']);
    });

    it('skips regions whose withSeparator is false even if other regions render', () => {
      const regions: ColumnRegion[] = [
        { yStart: 96, yEnd: 400, columns: { count: 2, gap: 48, withSeparator: true } },
        { yStart: 400, yEnd: 700, columns: { count: 2, gap: 48, withSeparator: false } },
        { yStart: 700, yEnd: 960, columns: { count: 2, gap: 48, withSeparator: true } },
      ];
      const page = buildPage({
        columnRegions: regions,
        fragments: [
          fragAt(96, 200),
          fragAt(432, 200),
          fragAt(96, 500),
          fragAt(432, 500),
          fragAt(96, 800),
          fragAt(432, 800),
        ],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(2);
      expect(seps.map((s) => s.style.top)).toEqual(['96px', '700px']);
      expect(seps.map((s) => s.style.height)).toEqual(['304px', '260px']);
    });

    it('skips single-column regions', () => {
      const regions: ColumnRegion[] = [
        { yStart: 96, yEnd: 400, columns: { count: 1, gap: 0, withSeparator: true } },
        { yStart: 400, yEnd: 700, columns: { count: 2, gap: 48, withSeparator: true } },
      ];
      const page = buildPage({
        columnRegions: regions,
        fragments: [fragAt(96, 500), fragAt(432, 500)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.top).toBe('400px');
    });

    it('skips regions with non-positive height', () => {
      const regions: ColumnRegion[] = [
        { yStart: 96, yEnd: 96, columns: { count: 2, gap: 48, withSeparator: true } },
        { yStart: 96, yEnd: 500, columns: { count: 2, gap: 48, withSeparator: true } },
      ];
      const page = buildPage({
        columnRegions: regions,
        fragments: [fragAt(96, 200), fragAt(432, 200)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.height).toBe('404px');
    });

    it('prefers columnRegions over page.columns when both are present', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: false },
        columnRegions: [{ yStart: 96, yEnd: 960, columns: { count: 2, gap: 48, withSeparator: true } }],
        fragments: [fragAt(96), fragAt(432)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.top).toBe('96px');
      expect(seps[0].style.height).toBe('864px');
    });

    it('uses authored explicit column widths when drawing separators for columnRegions (SD-2629)', () => {
      const page = buildPage({
        columnRegions: [
          {
            yStart: 96,
            yEnd: 500,
            columns: { count: 2, gap: 48, widths: [200, 952], equalWidth: false, withSeparator: true },
          },
        ],
        fragments: [fragAt(96, 200), fragAt(360, 200)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.top).toBe('96px');
      expect(seps[0].style.height).toBe('404px');
      expect(seps[0].style.left).toBe('320px');
    });
  });

  describe('content-presence gate', () => {
    it('suppresses the separator when no fragment sits past the column boundary', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [fragAt(96), fragAt(96, 300)],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('draws only the separator whose right neighbor has content (3-col, col 3 empty)', () => {
      const page = buildPage({
        columns: { count: 3, gap: 48, withSeparator: true },
        fragments: [fragAt(96), fragAt(320)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.left).toBe('296px');
    });

    it('checks fragment presence within the region only, not the whole page', () => {
      const regions: ColumnRegion[] = [
        { yStart: 96, yEnd: 400, columns: { count: 2, gap: 48, withSeparator: true } },
        { yStart: 400, yEnd: 700, columns: { count: 2, gap: 48, withSeparator: true } },
      ];
      const page = buildPage({
        columnRegions: regions,
        fragments: [fragAt(96, 200), fragAt(96, 500), fragAt(432, 500)],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.top).toBe('400px');
      expect(seps[0].style.height).toBe('300px');
    });
  });

  describe('FIX 1 - a float never lights the content-presence gate', () => {
    it('excludes an anchored float whose origin sits inside the other column', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [fragAt(96), floatAt(500, 200)],
      });
      paintWithBlocks(buildLayout(page), mount, [floatBlock], [floatMeasure]);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('excludes an anchored float sitting entirely in the gutter', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [fragAt(96), floatAt(416, 40)],
      });
      paintWithBlocks(buildLayout(page), mount, [floatBlock], [floatMeasure]);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('excludes an anchored float in an RTL section too', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true, direction: 'rtl' },
        fragments: [fragAt(432), floatAt(150, 200)],
      });
      paintWithBlocks(buildLayout(page), mount, [floatBlock], [floatMeasure]);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('still draws the separator for a NON-anchored fragment at the same position (guard)', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [fragAt(96), { ...fragAt(500), width: 200 }],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(1);
      expect(querySeparators(mount)[0].style.left).toBe('408px');
    });
  });

  describe('FIX 2 - an out-of-range recorded columnIndex is rejected, not clamped', () => {
    it('rejects columnIndex:5 on a 2-column page rather than clamping it to column 1', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [{ ...fragAt(96), columnIndex: 5 }],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('still lets a valid recorded columnIndex beat geometry (guard)', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [{ ...fragAt(96), columnIndex: 1 }],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.left).toBe('408px');
    });

    it('floors a near-integer columnIndex before range-checking it (guard)', () => {
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [{ ...fragAt(96), columnIndex: 1.0000001 }],
      });
      paintOnce(buildLayout(page), mount);

      const seps = querySeparators(mount);
      expect(seps).toHaveLength(1);
      expect(seps[0].style.left).toBe('408px');
    });
  });

  describe('a box wider than its column is the only origin the gate distrusts', () => {
    it('keeps a right-aligned framed paragraph in the column its origin is in', () => {
      const framed: Fragment = { ...fragAt(96 + 288 - 50), width: 288 };
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [fragAt(96), framed],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(0);
    });

    it('still distrusts the origin of a box that outgrew its column', () => {
      const centredOverWide: Fragment = { ...fragAt(96 + 280), width: 400 };
      const page = buildPage({
        columns: { count: 2, gap: 48, withSeparator: true },
        fragments: [fragAt(96), centredOverWide],
      });
      paintOnce(buildLayout(page), mount);

      expect(querySeparators(mount)).toHaveLength(1);
    });
  });

  describe('FIX 4 - columnOwningSpan folds the geometry bound instead of spreading it', () => {
    it('does not throw for a six-figure column count', () => {
      const page = buildPage({
        margins: { top: 10, right: 10, bottom: 10, left: 10 },
        columns: { count: 150000, gap: 0, withSeparator: true },
        fragments: [{ ...fragAt(10), width: 100 }],
      });

      expect(() => paintOnce(buildLayout(page, { w: 200020, h: 400 }), mount)).not.toThrow();
    });
  });
});
