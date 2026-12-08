import { describe, it, expect, beforeEach } from 'vite-plus/test';
import { PageGeometryHelper } from '../src/page-geometry-helper';
import type { Layout } from '@superdoc/contracts';

function createMockLayout(config: {
  pageCount: number;
  defaultHeight: number;
  pageGap?: number;
  perPageHeights?: Record<number, number>;
}): Layout {
  const pages = [];
  for (let i = 0; i < config.pageCount; i++) {
    const customHeight = config.perPageHeights?.[i];
    pages.push({
      fragments: [],
      size: customHeight !== undefined ? { w: 612, h: customHeight } : undefined,
    });
  }

  return {
    pages,
    pageSize: { w: 612, h: config.defaultHeight },
    pageGap: config.pageGap,
  } as Layout;
}

describe('PageGeometryHelper', () => {
  describe('Construction and initialization', () => {
    it('should create instance with layout and default gap', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageCount()).toBe(3);
      expect(helper.getPageGap()).toBe(0);
    });

    it('should use layout.pageGap when provided', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageGap()).toBe(24);
    });

    it('should override layout.pageGap with config.pageGap', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout, pageGap: 48 });

      expect(helper.getPageGap()).toBe(48);
    });
  });

  describe('getPageTop', () => {
    it('should return 0 for first page', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(0)).toBe(0);
    });

    it('should calculate correct cumulative Y for uniform page heights', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(0)).toBe(0);
      expect(helper.getPageTop(1)).toBe(1024);
      expect(helper.getPageTop(2)).toBe(2048);
    });

    it('should calculate correct cumulative Y for mixed page heights', () => {
      const layout = createMockLayout({
        pageCount: 4,
        defaultHeight: 1000,
        pageGap: 24,
        perPageHeights: { 1: 1200, 3: 800 },
      });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(0)).toBe(0);
      expect(helper.getPageTop(1)).toBe(1024);
      expect(helper.getPageTop(2)).toBe(2248);
      expect(helper.getPageTop(3)).toBe(3272);
    });

    it('should handle zero gap correctly', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 0 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(0)).toBe(0);
      expect(helper.getPageTop(1)).toBe(1000);
      expect(helper.getPageTop(2)).toBe(2000);
    });

    it('should return 0 for invalid page index (negative)', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(-1)).toBe(0);
    });

    it('should return 0 for invalid page index (beyond page count)', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(3)).toBe(0);
      expect(helper.getPageTop(100)).toBe(0);
    });
  });

  describe('getPageHeight', () => {
    it('should return default height when no per-page height specified', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageHeight(0)).toBe(1000);
      expect(helper.getPageHeight(1)).toBe(1000);
      expect(helper.getPageHeight(2)).toBe(1000);
    });

    it('should return per-page height when specified', () => {
      const layout = createMockLayout({
        pageCount: 3,
        defaultHeight: 1000,
        perPageHeights: { 1: 1200 },
      });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageHeight(0)).toBe(1000);
      expect(helper.getPageHeight(1)).toBe(1200);
      expect(helper.getPageHeight(2)).toBe(1000);
    });

    it('should return 0 for invalid page index', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageHeight(-1)).toBe(0);
      expect(helper.getPageHeight(3)).toBe(0);
    });
  });

  describe('getTotalHeight', () => {
    it('should calculate correct total for uniform heights', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getTotalHeight()).toBe(3048);
    });

    it('should calculate correct total for mixed heights', () => {
      const layout = createMockLayout({
        pageCount: 3,
        defaultHeight: 1000,
        pageGap: 24,
        perPageHeights: { 1: 1200 },
      });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getTotalHeight()).toBe(3248);
    });

    it('should calculate correct total with zero gap', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 0 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getTotalHeight()).toBe(3000);
    });

    it('should return 0 for empty layout', () => {
      const layout = createMockLayout({ pageCount: 0, defaultHeight: 1000 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getTotalHeight()).toBe(0);
    });

    it('should return correct total for single page', () => {
      const layout = createMockLayout({ pageCount: 1, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getTotalHeight()).toBe(1000);
    });
  });

  describe('getPageIndexAtY', () => {
    it('should find correct page for Y coordinate', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageIndexAtY(0)).toBe(0);
      expect(helper.getPageIndexAtY(500)).toBe(0);
      expect(helper.getPageIndexAtY(999)).toBe(0);

      expect(helper.getPageIndexAtY(1024)).toBe(1);
      expect(helper.getPageIndexAtY(1500)).toBe(1);
      expect(helper.getPageIndexAtY(2023)).toBe(1);

      expect(helper.getPageIndexAtY(2048)).toBe(2);
      expect(helper.getPageIndexAtY(2500)).toBe(2);
      expect(helper.getPageIndexAtY(3047)).toBe(2);
    });

    it('should return null for Y in gap between pages', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageIndexAtY(1000)).toBe(null);
      expect(helper.getPageIndexAtY(1010)).toBe(null);
      expect(helper.getPageIndexAtY(1023)).toBe(null);

      expect(helper.getPageIndexAtY(2024)).toBe(null);
      expect(helper.getPageIndexAtY(2047)).toBe(null);
    });

    it('should return null for Y beyond all pages', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageIndexAtY(5000)).toBe(null);
      expect(helper.getPageIndexAtY(-100)).toBe(null);
    });

    it('should handle mixed page heights correctly', () => {
      const layout = createMockLayout({
        pageCount: 3,
        defaultHeight: 1000,
        pageGap: 24,
        perPageHeights: { 1: 1200 },
      });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageIndexAtY(500)).toBe(0);
      expect(helper.getPageIndexAtY(1500)).toBe(1);
      expect(helper.getPageIndexAtY(2500)).toBe(2);

      expect(helper.getPageIndexAtY(1010)).toBe(null);
      expect(helper.getPageIndexAtY(2230)).toBe(null);
    });
  });

  describe('getNearestPageIndex', () => {
    it('should snap to closest page when in gap', () => {
      const layout = createMockLayout({ pageCount: 2, defaultHeight: 1000, pageGap: 200 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageIndexAtY(1100)).toBe(null);
      expect(helper.getNearestPageIndex(1100)).toBe(0);
      expect(helper.getNearestPageIndex(50)).toBe(0);
      expect(helper.getNearestPageIndex(1300)).toBe(1);
    });

    it('should return null when there are no pages', () => {
      const layout = createMockLayout({ pageCount: 0, defaultHeight: 1000 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getNearestPageIndex(0)).toBe(null);
    });
  });

  describe('Cache behavior', () => {
    it('should build cache on first access', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      const debug1 = helper.getDebugInfo();
      expect(debug1.isCached).toBe(true);
      expect(debug1.cumulativeY).toEqual([0, 1024, 2048]);
    });

    it('should reuse cached values on subsequent access', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      const y1 = helper.getPageTop(1);
      const y2 = helper.getPageTop(1);
      const y3 = helper.getPageTop(1);

      expect(y1).toBe(1024);
      expect(y2).toBe(1024);
      expect(y3).toBe(1024);
    });

    it('should invalidate cache when layout updated', () => {
      const layout1 = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout: layout1 });

      const y1 = helper.getPageTop(1);
      expect(y1).toBe(1024);

      const layout2 = createMockLayout({ pageCount: 3, defaultHeight: 1200, pageGap: 24 });
      helper.updateLayout(layout2);

      const y2 = helper.getPageTop(1);
      expect(y2).toBe(1224);
    });

    it('should invalidate cache when page gap updated', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      const y1 = helper.getPageTop(1);
      expect(y1).toBe(1024);

      helper.updatePageGap(48);

      const y2 = helper.getPageTop(1);
      expect(y2).toBe(1048);
    });

    it('should not invalidate cache when updating to same gap', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      helper.getPageTop(1);
      const debug1 = helper.getDebugInfo();

      helper.updatePageGap(24);
      const debug2 = helper.getDebugInfo();

      expect(debug2.cumulativeY).toEqual(debug1.cumulativeY);
    });

    it('should clear cache when explicitly requested', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      helper.getPageTop(1);
      expect(helper.getDebugInfo().isCached).toBe(true);

      helper.clearCache();
      const y = helper.getPageTop(1);
      expect(y).toBe(1024);
      expect(helper.getDebugInfo().isCached).toBe(true);
    });
  });

  describe('Edge cases', () => {
    it('should handle empty layout (0 pages)', () => {
      const layout = createMockLayout({ pageCount: 0, defaultHeight: 1000 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageCount()).toBe(0);
      expect(helper.getTotalHeight()).toBe(0);
      expect(helper.getPageTop(0)).toBe(0);
      expect(helper.getPageIndexAtY(0)).toBe(null);
    });

    it('should handle single page layout', () => {
      const layout = createMockLayout({ pageCount: 1, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(0)).toBe(0);
      expect(helper.getPageHeight(0)).toBe(1000);
      expect(helper.getTotalHeight()).toBe(1000);
      expect(helper.getPageIndexAtY(500)).toBe(0);
      expect(helper.getPageIndexAtY(1000)).toBe(null);
    });

    it('should handle very large page gap', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 500 });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(1)).toBe(1500);
      expect(helper.getPageTop(2)).toBe(3000);
      expect(helper.getTotalHeight()).toBe(4000);
    });

    it('should handle zero-height pages gracefully', () => {
      const layout = createMockLayout({
        pageCount: 3,
        defaultHeight: 1000,
        pageGap: 24,
        perPageHeights: { 1: 0 },
      });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(0)).toBe(0);
      expect(helper.getPageTop(1)).toBe(1024);
      expect(helper.getPageTop(2)).toBe(1048);
      expect(helper.getPageHeight(1)).toBe(0);
    });

    it('should handle very large documents (100+ pages) efficiently', () => {
      const layout = createMockLayout({ pageCount: 150, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      const lastPageY = helper.getPageTop(149);
      expect(lastPageY).toBe(149 * (1000 + 24));

      const totalHeight = helper.getTotalHeight();
      expect(totalHeight).toBe(150 * 1000 + 149 * 24);
    });

    it('should handle fractional pixel heights correctly', () => {
      const layout = createMockLayout({
        pageCount: 3,
        defaultHeight: 1000.5,
        pageGap: 24.25,
      });
      const helper = new PageGeometryHelper({ layout });

      expect(helper.getPageTop(1)).toBeCloseTo(1024.75, 2);
      expect(helper.getPageTop(2)).toBeCloseTo(2049.5, 2);
    });
  });

  describe('getDebugInfo', () => {
    it('should return complete debug information', () => {
      const layout = createMockLayout({ pageCount: 3, defaultHeight: 1000, pageGap: 24 });
      const helper = new PageGeometryHelper({ layout });

      const debug = helper.getDebugInfo();

      expect(debug.isCached).toBe(true);
      expect(debug.pageCount).toBe(3);
      expect(debug.pageGap).toBe(24);
      expect(debug.totalHeight).toBe(3048);
      expect(debug.cumulativeY).toEqual([0, 1024, 2048]);
      expect(debug.pageHeights).toEqual([1000, 1000, 1000]);
    });

    it('should show per-page heights correctly', () => {
      const layout = createMockLayout({
        pageCount: 3,
        defaultHeight: 1000,
        pageGap: 24,
        perPageHeights: { 1: 1200 },
      });
      const helper = new PageGeometryHelper({ layout });

      const debug = helper.getDebugInfo();
      expect(debug.pageHeights).toEqual([1000, 1200, 1000]);
    });
  });
});
