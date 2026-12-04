import { DomMeasurementInfrastructureError } from './measurement-infrastructure-error.js';

export type FontInfo = {
  fontFamily: string;
  wordLineMetricFamily?: string;
  naturalLineMultiplier?: number;
  fontSize: number;
  bold?: boolean;
  italic?: boolean;
};

export type FontMetricsResult = {
  ascent: number;
  descent: number;
  naturalSingleLine?: number;
  naturalLineFamily?: string;
};

// SD-2735: Word's single-line pitch per font size, measured where Canvas metrics disagree.
const WORD_NATURAL_LINE_MULTIPLIER: Readonly<Record<string, number>> = Object.freeze({
  aptos: 1.224,
  'aptos display': 1.224,
  calibri: 1.219,
  'calibri light': 1.219,
  cambria: 1.219,
  helvetica: 1.2,
  'times new roman': 1.15,
  // SD-4125: A Symbol list marker sets the line height in Word though it paints in the gutter.
  symbol: 1.2218181818181817,
  'nunito sans': 1.374545,
});

const WORD_BODY_EMPTY_LINE_MULTIPLIER: Readonly<Record<string, number>> = Object.freeze({
  arial: 1.15,
  'liberation sans': 1.15,
});

function primaryFontFamily(fontFamily: string): string {
  const first = fontFamily.split(',')[0] ?? '';
  return first
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .toLowerCase();
}

export function getCalibratedNaturalSingleLine(fontFamily: string, fontSize: number): number | undefined {
  const multiplier = WORD_NATURAL_LINE_MULTIPLIER[primaryFontFamily(fontFamily)];
  if (multiplier == null || !Number.isFinite(fontSize) || fontSize <= 0) return undefined;
  return multiplier * fontSize;
}

export function getCalibratedBodyEmptyLine(fontFamily: string, fontSize: number): number | undefined {
  const multiplier = WORD_BODY_EMPTY_LINE_MULTIPLIER[primaryFontFamily(fontFamily)];
  if (multiplier == null || !Number.isFinite(fontSize) || fontSize <= 0) return undefined;
  return multiplier * fontSize;
}

type MeasurementFonts = {
  deterministicFamily: string;
  fallbackStack: string[];
};

const MAX_CACHE_SIZE = 1000;

const METRICS_TEST_STRING = 'MHgypbdlÁÉÍ';

function buildFontStringForMetrics(
  fontInfo: FontInfo,
  mode: 'browser' | 'deterministic',
  fonts: MeasurementFonts,
): string {
  const parts: string[] = [];

  if (fontInfo.italic) parts.push('italic');
  if (fontInfo.bold) parts.push('bold');
  parts.push(`${fontInfo.fontSize}px`);

  if (mode === 'deterministic') {
    parts.push(fonts.fallbackStack.length > 0 ? fonts.fallbackStack.join(', ') : fonts.deterministicFamily);
  } else {
    parts.push(fontInfo.fontFamily);
  }

  return parts.join(' ');
}

export class FontMetricsMeasurementCache {
  private entries = new Map<string, { result: FontMetricsResult; provisional: boolean }>();
  private disposed = false;
  private provisionalReads = 0;

  constructor(private readonly provisionalMeasurementCount?: () => number) {}

  get provisionalReadCount(): number {
    return this.provisionalReads;
  }

  get(
    ctx: CanvasRenderingContext2D,
    fontInfo: FontInfo,
    mode: 'browser' | 'deterministic',
    fonts: MeasurementFonts,
    fontSignature = '',
  ): FontMetricsResult {
    if (this.disposed) throw new DomMeasurementInfrastructureError('FontMetricsMeasurementCache has been disposed');
    const font = buildFontStringForMetrics(fontInfo, mode, fonts);
    const key = `${fontSignature}\u0000${fontInfo.wordLineMetricFamily ?? ''}\u0000${fontInfo.naturalLineMultiplier ?? ''}\u0000${font}`;
    const cached = this.entries.get(key);
    if (cached) {
      if (cached.provisional) this.provisionalReads += 1;
      return cached.result;
    }

    ctx.font = font;
    const provisionalBefore = this.provisionalMeasurementCount?.();
    const textMetrics = ctx.measureText(METRICS_TEST_STRING);
    const provisional = this.provisionalMeasurementCount?.() !== provisionalBefore;
    const glyphMetrics: FontMetricsResult =
      typeof textMetrics.actualBoundingBoxAscent === 'number' &&
      typeof textMetrics.actualBoundingBoxDescent === 'number' &&
      textMetrics.actualBoundingBoxAscent > 0
        ? {
            ascent: textMetrics.actualBoundingBoxAscent,
            descent: textMetrics.actualBoundingBoxDescent,
          }
        : {
            ascent: fontInfo.fontSize * 0.8,
            descent: fontInfo.fontSize * 0.2,
          };

    const calibratedNaturalSingleLine = getCalibratedNaturalSingleLine(
      fontInfo.wordLineMetricFamily ?? fontInfo.fontFamily,
      fontInfo.fontSize,
    );
    const embeddedNaturalSingleLine =
      typeof fontInfo.naturalLineMultiplier === 'number' &&
      Number.isFinite(fontInfo.naturalLineMultiplier) &&
      fontInfo.naturalLineMultiplier > 0
        ? fontInfo.naturalLineMultiplier * fontInfo.fontSize
        : undefined;
    const naturalSingleLine = calibratedNaturalSingleLine ?? embeddedNaturalSingleLine;
    const result: FontMetricsResult = { ...glyphMetrics, naturalSingleLine };
    const lineMetricFamily = primaryFontFamily(fontInfo.wordLineMetricFamily ?? fontInfo.fontFamily);
    if (calibratedNaturalSingleLine !== undefined && lineMetricFamily === 'times new roman') {
      result.naturalLineFamily = lineMetricFamily;
    }

    if (this.entries.size >= MAX_CACHE_SIZE) {
      const firstKey = this.entries.keys().next().value;
      if (firstKey !== undefined) this.entries.delete(firstKey);
    }
    this.entries.set(key, { result, provisional });
    return result;
  }

  clear(): void {
    if (this.disposed) throw new DomMeasurementInfrastructureError('FontMetricsMeasurementCache has been disposed');
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }

  dispose(): void {
    if (this.disposed) return;
    this.entries.clear();
    this.disposed = true;
  }
}

const defaultFontMetricsCache = new FontMetricsMeasurementCache();

export function getFontMetrics(
  ctx: CanvasRenderingContext2D,
  fontInfo: FontInfo,
  mode: 'browser' | 'deterministic',
  fonts: MeasurementFonts,
): FontMetricsResult {
  if (!ctx || typeof ctx !== 'object') {
    throw new TypeError('Canvas context must be a valid CanvasRenderingContext2D object');
  }

  if (typeof fontInfo.fontSize !== 'number' || !Number.isFinite(fontInfo.fontSize) || fontInfo.fontSize <= 0) {
    throw new TypeError(
      `Font size must be a positive finite number, got: ${typeof fontInfo.fontSize === 'number' ? fontInfo.fontSize : typeof fontInfo.fontSize}`,
    );
  }

  if (typeof fontInfo.fontFamily !== 'string' || fontInfo.fontFamily.trim().length === 0) {
    throw new TypeError('Font family must be a non-empty string');
  }

  if (mode !== 'browser' && mode !== 'deterministic') {
    throw new TypeError(`Mode must be 'browser' or 'deterministic', got: ${mode}`);
  }

  return defaultFontMetricsCache.get(ctx, fontInfo, mode, fonts);
}

export function clearFontMetricsCache(): void {
  defaultFontMetricsCache.clear();
}

export function getFontMetricsCacheSize(): number {
  return defaultFontMetricsCache.size();
}
