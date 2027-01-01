const MISSING_GLYPH_BOX = '\u25A1';
const GRAPHEME_JOINER = '\u034F';

function isVariationSelector(cp: number | undefined): boolean {
  return cp !== undefined && ((cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef));
}

export function orphanVariationSelectorBoxes(
  runs: readonly { readonly text: string; readonly hidden?: boolean }[],
): string | null {
  let shown = '';
  for (const run of runs) {
    if (!run.text) continue;
    if (run.hidden) break;
    for (const ch of run.text) {
      if (!isVariationSelector(ch.codePointAt(0))) return shown || null;
      shown += ch.length === 2 ? MISSING_GLYPH_BOX + GRAPHEME_JOINER : MISSING_GLYPH_BOX;
    }
  }
  return shown || null;
}

export function withOrphanVariationSelectorBoxes(text: string, start: number, boxes: string | null): string {
  if (!boxes || start >= boxes.length) return text;
  const end = boxes.length - start;
  for (const ch of text.slice(0, end)) if (!isVariationSelector(ch.codePointAt(0))) return text;
  return boxes.slice(start, start + text.length) + text.slice(end);
}

export function paintedOrphanVariationSelectorRuns<
  T extends { kind?: string; text?: string; vanish?: boolean; dataAttrs?: Record<string, string> },
>(runs: T[]): T[] {
  let boxes = '';
  for (const run of runs) {
    if (run.kind !== undefined && run.kind !== 'text') break;
    if (typeof run.dataAttrs?.['data-bookmark-marker'] === 'string') continue;
    if (!run.text) continue;
    if (run.vanish) break;
    if (run.text) {
      for (const ch of run.text) {
        if (!isVariationSelector(ch.codePointAt(0))) return paintLeadingRuns(runs, boxes);
        boxes += ch.length === 2 ? MISSING_GLYPH_BOX + GRAPHEME_JOINER : MISSING_GLYPH_BOX;
      }
    }
  }
  return paintLeadingRuns(runs, boxes);
}

function paintLeadingRuns<T extends { text?: string; dataAttrs?: Record<string, string> }>(
  runs: T[],
  boxes: string,
): T[] {
  if (!boxes) return runs;
  let offset = 0;
  return runs.map((run) => {
    if (offset >= boxes.length || !run.text || typeof run.dataAttrs?.['data-bookmark-marker'] === 'string') return run;
    const text = withOrphanVariationSelectorBoxes(run.text, offset, boxes);
    offset += run.text.length;
    return text === run.text ? run : { ...run, text };
  });
}
