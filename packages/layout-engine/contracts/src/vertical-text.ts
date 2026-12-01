export type VerticalTextAlign = 'superscript' | 'subscript' | 'baseline';

type VerticalTextFormatting = {
  vertAlign?: VerticalTextAlign | null;
  baselineShift?: number | null;
};

export const SUBSCRIPT_SUPERSCRIPT_SCALE = 0.65;

const BASELINE_SHIFT_EPSILON = 1e-6;

export function normalizeBaselineShift(baselineShift: number | null | undefined): number | undefined {
  if (!Number.isFinite(baselineShift)) {
    return undefined;
  }

  const normalizedShift = baselineShift as number;
  return Math.abs(normalizedShift) <= BASELINE_SHIFT_EPSILON ? undefined : normalizedShift;
}

export function hasExplicitBaselineShift(baselineShift: number | null | undefined): boolean {
  return normalizeBaselineShift(baselineShift) != null;
}

export function isSuperscriptOrSubscript(vertAlign: VerticalTextAlign | null | undefined): boolean {
  return vertAlign === 'superscript' || vertAlign === 'subscript';
}

export function usesDefaultScriptLayout(formatting: VerticalTextFormatting): boolean {
  return isSuperscriptOrSubscript(formatting.vertAlign) && !hasExplicitBaselineShift(formatting.baselineShift);
}

export function scaleFontSizeForVerticalText(fontSize: number, formatting: VerticalTextFormatting): number {
  if (!Number.isFinite(fontSize)) {
    return fontSize;
  }

  return usesDefaultScriptLayout(formatting) ? fontSize * SUBSCRIPT_SUPERSCRIPT_SCALE : fontSize;
}

export function resolveBaseFontSizeForVerticalText(fontSize: number, formatting: VerticalTextFormatting): number {
  if (!Number.isFinite(fontSize)) {
    return fontSize;
  }

  return usesDefaultScriptLayout(formatting) ? fontSize / SUBSCRIPT_SUPERSCRIPT_SCALE : fontSize;
}
