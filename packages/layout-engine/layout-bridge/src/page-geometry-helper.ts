import type { Layout } from '@superdoc/contracts';

export interface PageGeometryConfig {
  layout: Layout;
  pageGap?: number;
}

interface PageGeometryCache {
  cumulativeY: number[];
  pageHeights: number[];
  pageGap: number;
  totalHeight: number;
  layoutVersion: number;
}

export class PageGeometryHelper {
  private config: PageGeometryConfig;
  private cache: PageGeometryCache | null = null;

  constructor(config: PageGeometryConfig) {
    this.config = config;
  }

  updateLayout(layout: Layout, pageGap?: number): void {
    this.config.layout = layout;
    if (pageGap !== undefined) {
      this.config.pageGap = pageGap;
    }
    this.cache = null;
  }

  updatePageGap(pageGap: number): void {
    if (this.config.pageGap !== pageGap) {
      this.config.pageGap = pageGap;
      this.cache = null;
    }
  }

  getPageTop(pageIndex: number): number {
    this.ensureCache();
    if (pageIndex < 0 || pageIndex >= this.cache!.cumulativeY.length) {
      return 0;
    }
    return this.cache!.cumulativeY[pageIndex];
  }

  getPageHeight(pageIndex: number): number {
    this.ensureCache();
    if (pageIndex < 0 || pageIndex >= this.cache!.pageHeights.length) {
      return 0;
    }
    return this.cache!.pageHeights[pageIndex];
  }

  getPageGap(): number {
    this.ensureCache();
    return this.cache!.pageGap;
  }

  getTotalHeight(): number {
    this.ensureCache();
    return this.cache!.totalHeight;
  }

  getPageCount(): number {
    return this.config.layout.pages.length;
  }

  getPageIndexAtY(containerY: number): number | null {
    this.ensureCache();

    const cache = this.cache!;
    for (let i = 0; i < cache.cumulativeY.length; i++) {
      const pageTop = cache.cumulativeY[i];
      const pageBottom = pageTop + cache.pageHeights[i];

      if (containerY >= pageTop && containerY < pageBottom) {
        return i;
      }
    }

    return null;
  }

  getNearestPageIndex(containerY: number): number | null {
    this.ensureCache();
    const cache = this.cache!;
    const pageCount = cache.pageHeights.length;
    if (pageCount === 0) return null;

    const direct = this.getPageIndexAtY(containerY);
    if (direct !== null) return direct;

    let nearestIndex = 0;
    let nearestDistance = Infinity;
    for (let i = 0; i < pageCount; i++) {
      const top = cache.cumulativeY[i];
      const height = cache.pageHeights[i];
      const center = top + height / 2;
      const distance = Math.abs(containerY - center);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestIndex = i;
      }
    }
    return nearestIndex;
  }

  private ensureCache(): void {
    if (this.cache !== null) {
      if (!Array.isArray(this.cache.cumulativeY) || !Array.isArray(this.cache.pageHeights)) {
        console.warn('[PageGeometryHelper] Cache corruption detected, rebuilding cache');
        this.cache = null;
      } else {
        return;
      }
    }

    this.buildCache();
  }

  private buildCache(): void {
    try {
      const layout = this.config.layout;

      if (!layout || !Array.isArray(layout.pages)) {
        throw new Error('Invalid layout: missing or invalid pages array');
      }

      const pageGap = this.config.pageGap ?? layout.pageGap ?? 0;
      const pageCount = layout.pages.length;

      if (!Number.isFinite(pageGap) || pageGap < 0) {
        throw new Error(`Invalid pageGap: ${pageGap} (must be non-negative finite number)`);
      }

      const cumulativeY: number[] = new Array(pageCount);
      const pageHeights: number[] = new Array(pageCount);

      let currentY = 0;

      for (let i = 0; i < pageCount; i++) {
        const page = layout.pages[i];

        if (!page) {
          throw new Error(`Invalid page at index ${i}: page is null or undefined`);
        }

        const pageHeight = page.size?.h ?? layout.pageSize.h;

        if (!Number.isFinite(pageHeight) || pageHeight < 0) {
          throw new Error(`Invalid page height at index ${i}: ${pageHeight} (must be non-negative finite number)`);
        }

        cumulativeY[i] = currentY;
        pageHeights[i] = pageHeight;

        currentY += pageHeight;
        if (i < pageCount - 1) {
          currentY += pageGap;
        }
      }

      const totalHeight = currentY;

      this.cache = {
        cumulativeY,
        pageHeights,
        pageGap,
        totalHeight,
        layoutVersion: 0,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`[PageGeometryHelper] Cache build failed: ${errorMessage}. Using fallback empty cache.`);

      this.cache = {
        cumulativeY: [],
        pageHeights: [],
        pageGap: 0,
        totalHeight: 0,
        layoutVersion: 0,
      };
    }
  }

  clearCache(): void {
    this.cache = null;
  }

  /**
   * Gets debug information about the current cache state.
   * @internal
   */
  getDebugInfo(): {
    isCached: boolean;
    pageCount: number;
    pageGap: number;
    totalHeight: number;
    cumulativeY: number[];
    pageHeights: number[];
  } {
    this.ensureCache();
    return {
      isCached: this.cache !== null,
      pageCount: this.config.layout.pages.length,
      pageGap: this.cache!.pageGap,
      totalHeight: this.cache!.totalHeight,
      cumulativeY: [...this.cache!.cumulativeY],
      pageHeights: [...this.cache!.pageHeights],
    };
  }
}
