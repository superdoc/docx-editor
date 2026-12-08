import type { Run, TextRun } from '@superdoc/contracts';

export const hasStringProp = (run: Run, prop: string): run is Run & Record<string, string> => {
  return prop in run && typeof (run as Record<string, unknown>)[prop] === 'string';
};

export const hasNumberProp = (run: Run, prop: string): run is Run & Record<string, number> => {
  return prop in run && typeof (run as Record<string, unknown>)[prop] === 'number';
};

export const hasBooleanProp = (run: Run, prop: string): run is Run & Record<string, boolean> => {
  return prop in run && typeof (run as Record<string, unknown>)[prop] === 'boolean';
};

export const getRunStringProp = (run: Run, prop: string): string => {
  if (hasStringProp(run, prop)) {
    return run[prop];
  }
  return '';
};

export const getRunNumberProp = (run: Run, prop: string): number => {
  if (hasNumberProp(run, prop)) {
    return run[prop];
  }
  return 0;
};

export const getRunBooleanProp = (run: Run, prop: string): boolean => {
  if (hasBooleanProp(run, prop)) {
    return run[prop];
  }
  return false;
};

export const getRunUnderlineStyle = (run: Run): string => {
  if ('underline' in run && typeof run.underline === 'boolean') {
    return run.underline ? 'single' : '';
  }
  if ('underline' in run && run.underline && typeof run.underline === 'object') {
    return (run.underline as { style?: string }).style ?? '';
  }
  return '';
};

export const getRunUnderlineColor = (run: Run): string => {
  if ('underline' in run && run.underline && typeof run.underline === 'object') {
    return (run.underline as { color?: string }).color ?? '';
  }
  return '';
};

export const applyRunDataAttributes = (element: HTMLElement, dataAttrs?: Record<string, string>): void => {
  if (!dataAttrs) return;
  Object.entries(dataAttrs).forEach(([key, value]) => {
    if (typeof key !== 'string' || !key.toLowerCase().startsWith('data-')) return;
    if (typeof value !== 'string') return;
    try {
      element.setAttribute(key, value);
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.warn(`[DomPainter] Failed to set data attribute "${key}":`, error);
      }
    }
  });
};

const stableDataAttrs = (attrs: Record<string, string> | undefined): Record<string, string> | undefined => {
  if (!attrs) return undefined;
  const keys = Object.keys(attrs).sort();
  const out: Record<string, string> = {};
  keys.forEach((key) => {
    out[key] = attrs[key]!;
  });
  return out;
};

export const textRunMergeSignature = (run: TextRun): string =>
  JSON.stringify({
    kind: run.kind ?? 'text',
    vanish: run.vanish ?? false,
    fontFamily: run.fontFamily,
    fontSize: run.fontSize,
    bold: run.bold ?? false,
    italic: run.italic ?? false,
    smallCaps: run.smallCaps ?? false,
    letterSpacing: run.letterSpacing ?? null,
    horizontalScale: run.horizontalScale ?? null,
    color: run.color ?? null,
    underline: run.underline ?? null,
    strike: run.strike ?? false,
    highlight: run.highlight ?? null,
    textTransform: run.textTransform ?? null,
    textEffects: run.textEffects ?? null,
    token: run.token ?? null,
    pageNumberFieldFormat: run.pageNumberFieldFormat ?? null,
    pageRefMetadata: run.pageRefMetadata ?? null,
    trackedChange: run.trackedChange ?? null,
    trackedChanges: run.trackedChanges ?? null,
    sdt: run.sdt ?? null,
    link: run.link ?? null,
    comments: run.comments ?? null,
    dataAttrs: stableDataAttrs(run.dataAttrs) ?? null,
    bidi: run.bidi ?? null,
  });
