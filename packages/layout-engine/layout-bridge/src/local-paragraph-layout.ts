import type { FontMetricsCache } from './font-metrics-cache';
import type { LineInfo } from './paragraph-line-cache';

export interface LocalLayoutResult {
  lines: LineInfo[];
  totalHeight: number;
  width: number;
}

export interface TextRun {
  text: string;
  fontKey: string;
}

export class LocalParagraphLayout {
  private fontMetricsCache: FontMetricsCache;

  constructor(fontMetricsCache: FontMetricsCache) {
    this.fontMetricsCache = fontMetricsCache;
  }

  layout(text: string, fontKey: string, maxWidth: number): LocalLayoutResult {
    if (!text || maxWidth <= 0) {
      return { lines: [], totalHeight: 0, width: 0 };
    }

    let metrics = this.fontMetricsCache.getMetrics(fontKey);
    if (!metrics) {
      this.fontMetricsCache.measureChar(fontKey, 'M');
      metrics = this.fontMetricsCache.getMetrics(fontKey);
    }

    if (!metrics) {
      return { lines: [], totalHeight: 0, width: 0 };
    }

    const lines: LineInfo[] = [];
    const lineHeight = metrics.lineHeight;
    let currentLineStart = 0;
    let currentLineWidth = 0;
    let maxLineWidth = 0;
    let i = 0;

    while (i < text.length) {
      const char = text[i];

      const charWidth = this.fontMetricsCache.measureChar(fontKey, char);

      if (currentLineWidth + charWidth > maxWidth && currentLineWidth > 0) {
        let breakPoint = i;

        for (let j = i - 1; j >= currentLineStart; j--) {
          const c = text[j];
          if (c === ' ' || c === '\t' || c === '-') {
            breakPoint = j + 1;
            break;
          }
        }

        if (breakPoint === i && currentLineStart < i) {
          breakPoint = i;
        }

        lines.push({
          localStart: currentLineStart,
          localEnd: breakPoint,
          width: currentLineWidth,
          height: lineHeight,
        });

        maxLineWidth = Math.max(maxLineWidth, currentLineWidth);

        currentLineStart = breakPoint;
        currentLineWidth = 0;

        while (currentLineStart < text.length && text[currentLineStart] === ' ') {
          currentLineStart++;
        }

        i = currentLineStart;
        continue;
      }

      currentLineWidth += charWidth;
      i++;

      if (char === '\n') {
        lines.push({
          localStart: currentLineStart,
          localEnd: i,
          width: currentLineWidth - charWidth,
          height: lineHeight,
        });

        maxLineWidth = Math.max(maxLineWidth, currentLineWidth - charWidth);
        currentLineStart = i;
        currentLineWidth = 0;
      }
    }

    if (currentLineStart < text.length) {
      lines.push({
        localStart: currentLineStart,
        localEnd: text.length,
        width: currentLineWidth,
        height: lineHeight,
      });

      maxLineWidth = Math.max(maxLineWidth, currentLineWidth);
    }

    if (lines.length === 0) {
      lines.push({
        localStart: 0,
        localEnd: 0,
        width: 0,
        height: lineHeight,
      });
    }

    const totalHeight = lines.reduce((sum, line) => sum + line.height, 0);

    return {
      lines,
      totalHeight,
      width: maxLineWidth,
    };
  }

  layoutRuns(runs: TextRun[], maxWidth: number): LocalLayoutResult {
    if (!runs.length || maxWidth <= 0) {
      return { lines: [], totalHeight: 0, width: 0 };
    }

    const chars: Array<{ char: string; fontKey: string; globalIndex: number }> = [];
    let globalIndex = 0;

    for (const run of runs) {
      for (let i = 0; i < run.text.length; i++) {
        chars.push({
          char: run.text[i],
          fontKey: run.fontKey,
          globalIndex,
        });
        globalIndex++;
      }
    }

    if (chars.length === 0) {
      const fontKey = runs[0]?.fontKey ?? 'Arial|16|normal|normal';
      const metrics = this.fontMetricsCache.getMetrics(fontKey);
      const lineHeight = metrics?.lineHeight ?? 20;

      return {
        lines: [{ localStart: 0, localEnd: 0, width: 0, height: lineHeight }],
        totalHeight: lineHeight,
        width: 0,
      };
    }

    const lines: LineInfo[] = [];
    const firstFontKey = chars[0].fontKey;
    const metrics = this.fontMetricsCache.getMetrics(firstFontKey);
    const lineHeight = metrics?.lineHeight ?? 20;

    let currentLineStart = 0;
    let currentLineWidth = 0;
    let maxLineWidth = 0;
    let i = 0;

    while (i < chars.length) {
      const { char, fontKey } = chars[i];

      const charWidth = this.fontMetricsCache.measureChar(fontKey, char);

      if (currentLineWidth + charWidth > maxWidth && currentLineWidth > 0) {
        let breakPoint = i;

        for (let j = i - 1; j >= currentLineStart; j--) {
          const c = chars[j].char;
          if (c === ' ' || c === '\t' || c === '-') {
            breakPoint = j + 1;
            break;
          }
        }

        lines.push({
          localStart: chars[currentLineStart].globalIndex,
          localEnd: chars[breakPoint]?.globalIndex ?? chars[i].globalIndex,
          width: currentLineWidth,
          height: lineHeight,
        });

        maxLineWidth = Math.max(maxLineWidth, currentLineWidth);

        currentLineStart = breakPoint;
        currentLineWidth = 0;

        while (currentLineStart < chars.length && chars[currentLineStart].char === ' ') {
          currentLineStart++;
        }

        i = currentLineStart;
        continue;
      }

      currentLineWidth += charWidth;
      i++;

      if (char === '\n') {
        lines.push({
          localStart: chars[currentLineStart].globalIndex,
          localEnd: chars[i]?.globalIndex ?? globalIndex,
          width: currentLineWidth - charWidth,
          height: lineHeight,
        });

        maxLineWidth = Math.max(maxLineWidth, currentLineWidth - charWidth);
        currentLineStart = i;
        currentLineWidth = 0;
      }
    }

    if (currentLineStart < chars.length) {
      lines.push({
        localStart: chars[currentLineStart].globalIndex,
        localEnd: globalIndex,
        width: currentLineWidth,
        height: lineHeight,
      });

      maxLineWidth = Math.max(maxLineWidth, currentLineWidth);
    }

    const totalHeight = lines.reduce((sum, line) => sum + line.height, 0);

    return {
      lines,
      totalHeight,
      width: maxLineWidth,
    };
  }

  estimateHeight(textLength: number, fontKey: string, maxWidth: number): number {
    const metrics = this.fontMetricsCache.getMetrics(fontKey);
    if (!metrics) {
      return 20;
    }

    const avgCharWidth = metrics.avgCharWidth;
    const lineHeight = metrics.lineHeight;

    const charsPerLine = Math.max(1, Math.floor(maxWidth / avgCharWidth));

    const lineCount = Math.max(1, Math.ceil(textLength / charsPerLine));

    return lineCount * lineHeight;
  }
}
