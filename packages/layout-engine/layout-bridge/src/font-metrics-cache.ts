import {
  createLayoutMeasurementContext,
  getLayoutMeasurementFontGeneration,
  type LayoutMeasurementContext,
} from './measurement-environment.js';

export interface FontMetrics {
  charWidths: Map<string, number>;
  spaceWidth: number;
  lineHeight: number;
  baseline: number;
  avgCharWidth: number;
  measuredAt: number;
}

export interface FontMetricsCacheConfig {
  fontKey: string;
}

const PRINTABLE_ASCII = (() => {
  const chars: string[] = [];
  for (let i = 32; i <= 126; i++) {
    chars.push(String.fromCharCode(i));
  }
  return chars;
})();

const COMMON_UNICODE = [
  '\u00A3',
  '\u00A5',
  '\u20AC',
  '\u2013',
  '\u2014',
  '\u2018',
  '\u2019',
  '\u201C',
  '\u201D',
  '\u2026',
  '\u00A9',
  '\u00AE',
  '\u2122',
  '\u00B0',
  '\u00B1',
  '\u00D7',
  '\u00F7',
  '\u00C0',
  '\u00C1',
  '\u00C2',
  '\u00C3',
  '\u00C4',
  '\u00C5',
  '\u00E0',
  '\u00E1',
  '\u00E2',
  '\u00E3',
  '\u00E4',
  '\u00E5',
  '\u00C8',
  '\u00C9',
  '\u00CA',
  '\u00CB',
  '\u00E8',
  '\u00E9',
  '\u00EA',
  '\u00EB',
];

export class FontMetricsCache {
  private cache: Map<string, FontMetrics> = new Map();
  private ctx: LayoutMeasurementContext | null = null;
  private fontGeneration = -1;

  constructor() {
    this.initializeCanvas();
  }

  private initializeCanvas(): void {
    this.ctx = createLayoutMeasurementContext();
    this.fontGeneration = getLayoutMeasurementFontGeneration();
  }

  private ensureFontGeneration(): void {
    if (this.fontGeneration !== getLayoutMeasurementFontGeneration()) {
      this.cache.clear();
      this.initializeCanvas();
    }
  }

  warmCache(fonts: FontMetricsCacheConfig[]): void {
    this.ensureFontGeneration();
    for (const config of fonts) {
      if (!this.isValidFontKey(config.fontKey)) {
        console.warn(
          `[FontMetricsCache] Invalid fontKey format: "${config.fontKey}". Expected format: "family|size|weight|style". Skipping.`,
        );
        continue;
      }

      if (!this.cache.has(config.fontKey)) {
        this.measureFont(config.fontKey);
      }
    }
  }

  getMetrics(fontKey: string): FontMetrics | undefined {
    this.ensureFontGeneration();
    return this.cache.get(fontKey);
  }

  measureChar(fontKey: string, char: string): number {
    this.ensureFontGeneration();
    let metrics = this.cache.get(fontKey);

    if (!metrics) {
      metrics = this.measureFont(fontKey);
    }

    const cached = metrics.charWidths.get(char);
    if (cached !== undefined) {
      return cached;
    }

    const width = this.measureCharWidth(fontKey, char);
    metrics.charWidths.set(char, width);

    return width;
  }

  private measureFont(fontKey: string): FontMetrics {
    if (!this.ctx) {
      const fallbackMetrics = this.createDefaultMetrics(fontKey);
      this.cache.set(fontKey, fallbackMetrics);
      return fallbackMetrics;
    }

    const { family, size, weight, style } = FontMetricsCache.parseFontKey(fontKey);
    this.ctx.font = `${style} ${weight} ${size}px ${family}`;

    const charWidths = new Map<string, number>();

    for (const char of PRINTABLE_ASCII) {
      const width = this.ctx.measureText(char).width;
      charWidths.set(char, width);
    }

    for (const char of COMMON_UNICODE) {
      const width = this.ctx.measureText(char).width;
      charWidths.set(char, width);
    }

    const spaceWidth = charWidths.get(' ') ?? size * 0.25;

    let totalWidth = 0;
    let count = 0;
    for (const width of charWidths.values()) {
      totalWidth += width;
      count++;
    }
    const avgCharWidth = count > 0 ? totalWidth / count : size * 0.5;

    const textMetrics = this.ctx.measureText('M');
    const ascent = textMetrics.actualBoundingBoxAscent || size * 0.8;
    const descent = textMetrics.actualBoundingBoxDescent || size * 0.2;
    const lineHeight = ascent + descent;
    const baseline = ascent;

    const metrics: FontMetrics = {
      charWidths,
      spaceWidth,
      lineHeight,
      baseline,
      avgCharWidth,
      measuredAt: Date.now(),
    };

    this.cache.set(fontKey, metrics);
    return metrics;
  }

  private measureCharWidth(fontKey: string, char: string): number {
    if (!this.ctx) {
      const { size } = FontMetricsCache.parseFontKey(fontKey);
      return size * 0.5;
    }

    const { family, size, weight, style } = FontMetricsCache.parseFontKey(fontKey);
    this.ctx.font = `${style} ${weight} ${size}px ${family}`;

    return this.ctx.measureText(char).width;
  }

  private createDefaultMetrics(fontKey?: string): FontMetrics {
    const { size } = FontMetricsCache.parseFontKey(fontKey ?? '');
    return {
      charWidths: new Map(),
      spaceWidth: size * 0.25,
      lineHeight: size * 1.2,
      baseline: size * 0.8,
      avgCharWidth: size * 0.5,
      measuredAt: Date.now(),
    };
  }

  static createFontKey(family: string, size: number, weight: string = 'normal', style: string = 'normal'): string {
    return `${family}|${size}|${weight}|${style}`;
  }

  private static parseFontKey(fontKey: string): {
    family: string;
    size: number;
    weight: string;
    style: string;
  } {
    const parts = fontKey.split('|');
    return {
      family: parts[0] || 'Arial',
      size: Number(parts[1]) || 16,
      weight: parts[2] || 'normal',
      style: parts[3] || 'normal',
    };
  }

  clear(): void {
    this.cache.clear();
    this.initializeCanvas();
  }

  get size(): number {
    this.ensureFontGeneration();
    return this.cache.size;
  }

  has(fontKey: string): boolean {
    this.ensureFontGeneration();
    return this.cache.has(fontKey);
  }

  private isValidFontKey(fontKey: string): boolean {
    if (!fontKey || typeof fontKey !== 'string') {
      return false;
    }

    const parts = fontKey.split('|');
    if (parts.length !== 4) {
      return false;
    }

    const [family, size, weight, style] = parts;

    if (!family || family.trim().length === 0) {
      return false;
    }

    const sizeNum = Number(size);
    if (isNaN(sizeNum) || sizeNum <= 0) {
      return false;
    }

    if (!weight || !style) {
      return false;
    }

    return true;
  }
}
