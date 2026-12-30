import type { FontMetricsCache } from './font-metrics-cache';
import type { ParagraphLineCache } from './paragraph-line-cache';

export interface WarmingConfig {
  fonts: string[];
  viewportPages: number[];
  prefetchAdjacent: boolean;
}

export interface ParagraphWarmInfo {
  index: number;
  text: string;
  fontKey: string;
  maxWidth: number;
}

export class CacheWarmer {
  private fontMetricsCache: FontMetricsCache;
  private paragraphLineCache: ParagraphLineCache;
  private warmingProgress = { fontsCached: 0, paragraphsCached: 0, total: 0 };

  constructor(fontMetricsCache: FontMetricsCache, paragraphLineCache: ParagraphLineCache) {
    this.fontMetricsCache = fontMetricsCache;
    this.paragraphLineCache = paragraphLineCache;
  }

  async warmOnLoad(config: WarmingConfig): Promise<void> {
    this.warmingProgress.total = config.fonts.length;
    this.warmingProgress.fontsCached = 0;

    for (const fontKey of config.fonts) {
      if (!this.fontMetricsCache.has(fontKey)) {
        this.fontMetricsCache.measureChar(fontKey, ' ');
      }
      this.warmingProgress.fontsCached++;
    }

    if (config.prefetchAdjacent) {
      for (const pageIndex of config.viewportPages) {
        this.warmForScroll(pageIndex);
      }
    }
  }

  warmForScroll(_currentPage: number): void {}

  precalculateLines(paragraphs: ParagraphWarmInfo[]): void {
    this.warmingProgress.total = paragraphs.length;
    this.warmingProgress.paragraphsCached = 0;

    for (const para of paragraphs) {
      const cached = this.paragraphLineCache.getLines(para.index);

      if (!cached) {
      }

      this.warmingProgress.paragraphsCached++;
    }
  }

  getProgress(): { fontsCached: number; paragraphsCached: number; total: number } {
    return { ...this.warmingProgress };
  }

  resetProgress(): void {
    this.warmingProgress = { fontsCached: 0, paragraphsCached: 0, total: 0 };
  }

  getCompletionPercentage(): number {
    if (this.warmingProgress.total === 0) return 100;

    const completed = this.warmingProgress.fontsCached + this.warmingProgress.paragraphsCached;
    return Math.min(100, Math.round((completed / this.warmingProgress.total) * 100));
  }
}
