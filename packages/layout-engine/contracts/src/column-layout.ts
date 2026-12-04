import type { BaseDirection, ColumnLayout } from './index.js';

export type ColumnGeometry = {
  index: number;
  x: number;
  width: number;
  gapAfter: number;
  separatorX?: number;
};

export type NormalizedColumnLayout = ColumnLayout & {
  width: number;
  contentWidth?: number;
};

export function widthsEqual(a?: number[], b?: number[]): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function usableExplicitWidths(input: ColumnLayout | undefined): number[] {
  if (!input || input.equalWidth !== false || !Array.isArray(input.widths)) return [];
  return input.widths.filter((width) => typeof width === 'number' && Number.isFinite(width) && width > 0);
}

export function resolveColumnMode(input: ColumnLayout | undefined): 'explicit' | 'equal' {
  return usableExplicitWidths(input).length > 0 ? 'explicit' : 'equal';
}

export function resolveColumnCount(input: ColumnLayout | undefined): number {
  const rawCount = input && Number.isFinite(input.count) ? Math.max(1, Math.floor(input.count)) : 1;
  const explicit = usableExplicitWidths(input);
  return explicit.length > 0 ? Math.min(rawCount, explicit.length) : rawCount;
}

export function cloneColumnLayout(columns?: ColumnLayout): ColumnLayout {
  return columns
    ? {
        count: columns.count,
        gap: columns.gap,
        ...(Array.isArray(columns.widths) ? { widths: [...columns.widths] } : {}),
        ...(Array.isArray(columns.gaps) ? { gaps: [...columns.gaps] } : {}),
        ...(columns.equalWidth !== undefined ? { equalWidth: columns.equalWidth } : {}),
        ...(columns.withSeparator !== undefined ? { withSeparator: columns.withSeparator } : {}),
        ...(columns.direction !== undefined ? { direction: columns.direction } : {}),
      }
    : { count: 1, gap: 0 };
}

export function resolveColumnLayout(input: ColumnLayout): ColumnLayout {
  const count = resolveColumnCount(input);
  const resolved = cloneColumnLayout(input);
  resolved.count = count;
  if (resolveColumnMode(input) === 'explicit') {
    if (Array.isArray(resolved.widths)) {
      const rawGaps = Array.isArray(resolved.gaps) ? resolved.gaps : [];
      const usable = resolved.widths
        .map((width, i) => ({ width, gapAfter: rawGaps[i] }))
        .filter((record) => typeof record.width === 'number' && Number.isFinite(record.width) && record.width > 0)
        .slice(0, count);
      resolved.widths = usable.map((record) => record.width);
      if (Array.isArray(resolved.gaps)) {
        resolved.gaps = usable.slice(0, Math.max(0, count - 1)).map((record) => record.gapAfter ?? 0);
      }
    }
  } else {
    delete resolved.widths;
    delete resolved.gaps;
  }
  return resolved;
}

function buildColumnGeometry(
  widths: number[],
  gap: number,
  withSeparator: boolean,
  gaps?: number[],
  direction?: BaseDirection,
  contentWidth?: number,
): ColumnGeometry[] {
  const geometry: ColumnGeometry[] = [];
  let x = 0;
  for (let i = 0; i < widths.length; i += 1) {
    const width = widths[i];
    const isLast = i === widths.length - 1;
    const gapAfter = isLast ? 0 : (gaps?.[i] ?? gap);
    const col: ColumnGeometry = { index: i, x, width, gapAfter };
    if (withSeparator && !isLast) col.separatorX = x + width + gapAfter / 2;
    geometry.push(col);
    x += width + gapAfter;
  }
  if (direction !== 'rtl') return geometry;

  const span = contentWidth ?? x;
  return geometry.map((col) => ({
    ...col,
    x: span - (col.x + col.width),
    ...(col.separatorX === undefined ? {} : { separatorX: span - col.separatorX }),
  }));
}

export function normalizeColumnLayout(
  input: ColumnLayout | undefined,
  contentWidth: number,
  epsilon = 0.0001,
): NormalizedColumnLayout {
  const count = resolveColumnCount(input);
  const gap = Math.max(0, input?.gap ?? 0);
  const explicitWidths = usableExplicitWidths(input);
  const totalGap = gap * (count - 1);
  const availableWidth = contentWidth - totalGap;

  let widths =
    explicitWidths.length > 0
      ? explicitWidths.slice(0, count)
      : Array.from({ length: count }, () => (availableWidth > 0 ? availableWidth / count : contentWidth));

  if (widths.length < count) {
    const remaining = Math.max(0, availableWidth - widths.reduce((sum, width) => sum + width, 0));
    const fallbackWidth = count - widths.length > 0 ? remaining / (count - widths.length) : 0;
    widths.push(...Array.from({ length: count - widths.length }, () => fallbackWidth));
  }

  // SD-2629: Word renders explicit column widths as authored, even when they underfill the page.
  if (availableWidth > 0) {
    widths = widths.map((value) => Math.max(1, value));
  }

  const gaps =
    explicitWidths.length > 0 && Array.isArray(input?.gaps)
      ? input.gaps.slice(0, Math.max(0, count - 1)).map((value) => Math.max(0, value))
      : undefined;

  const width = widths.reduce((max, value) => Math.max(max, value), 0);

  if (!Number.isFinite(width) || width <= epsilon) {
    return {
      count: 1,
      gap: 0,
      width: Math.max(0, contentWidth),
      ...(input?.withSeparator !== undefined ? { withSeparator: input.withSeparator } : {}),
      ...(input?.direction !== undefined ? { direction: input.direction } : {}),
      contentWidth: Math.max(0, contentWidth),
    };
  }

  return {
    count,
    gap,
    ...(widths.length > 0 ? { widths } : {}),
    ...(gaps && gaps.length > 0 ? { gaps } : {}),
    ...(input?.equalWidth !== undefined ? { equalWidth: input.equalWidth } : {}),
    ...(input?.withSeparator !== undefined ? { withSeparator: input.withSeparator } : {}),
    ...(input?.direction !== undefined ? { direction: input.direction } : {}),
    width,
    contentWidth: Math.max(0, contentWidth),
  };
}

export function getColumnGeometry(normalized: NormalizedColumnLayout): ColumnGeometry[] {
  const count = Number.isFinite(normalized.count) ? Math.max(1, Math.floor(normalized.count)) : 1;
  const widths =
    Array.isArray(normalized.widths) && normalized.widths.length > 0
      ? normalized.widths
      : Array.from({ length: count }, () => normalized.width);
  return buildColumnGeometry(
    widths,
    normalized.gap,
    Boolean(normalized.withSeparator),
    normalized.gaps,
    normalized.direction,
    normalized.contentWidth,
  );
}

function clampColumnIndex(geometry: ColumnGeometry[], index: number): number {
  if (geometry.length === 0) return 0;
  return Math.max(0, Math.min(index, geometry.length - 1));
}

export function getColumnWidth(geometry: ColumnGeometry[], index: number): number {
  return geometry[clampColumnIndex(geometry, index)]?.width ?? 0;
}

export function getColumnX(geometry: ColumnGeometry[], index: number, originX = 0): number {
  return originX + (geometry[clampColumnIndex(geometry, index)]?.x ?? 0);
}

export function getColumnGapAfter(geometry: ColumnGeometry[], index: number): number {
  return geometry[clampColumnIndex(geometry, index)]?.gapAfter ?? 0;
}

export function getColumnSeparatorPositions(geometry: ColumnGeometry[], originX = 0): number[] {
  return geometry
    .filter((col) => typeof col.separatorX === 'number')
    .map((col) => originX + (col.separatorX as number));
}

export function findColumnContaining(geometry: ColumnGeometry[], x: number, originX = 0): number | null {
  const cx = x - originX;
  for (const col of geometry) {
    if (cx >= col.x && cx < col.x + col.width) return col.index;
  }
  return null;
}

export function getColumnAtX(geometry: ColumnGeometry[], x: number, originX = 0): number {
  if (geometry.length === 0) return 0;
  const cx = x - originX;
  const mirrored = geometry.length > 1 && geometry[1].x < geometry[0].x;
  let result = 0;
  for (const col of geometry) {
    if (mirrored ? cx < col.x + col.width : cx >= col.x) result = col.index;
    else break;
  }
  return result;
}

export function columnLayoutsEqual(a?: ColumnLayout, b?: ColumnLayout): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.count === b.count &&
    a.gap === b.gap &&
    a.equalWidth === b.equalWidth &&
    Boolean(a.withSeparator) === Boolean(b.withSeparator) &&
    (a.direction ?? 'ltr') === (b.direction ?? 'ltr') &&
    widthsEqual(a.widths, b.widths) &&
    widthsEqual(a.gaps, b.gaps)
  );
}

export function columnRenderLayoutsEqual(a?: ColumnLayout, b?: ColumnLayout): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const mode = resolveColumnMode(a);
  if (mode !== resolveColumnMode(b)) return false;
  if (resolveColumnCount(a) !== resolveColumnCount(b)) return false;
  if ((a.gap ?? 0) !== (b.gap ?? 0)) return false;
  if (Boolean(a.withSeparator) !== Boolean(b.withSeparator)) return false;
  if ((a.direction ?? 'ltr') !== (b.direction ?? 'ltr')) return false;
  if (mode === 'explicit') {
    const ra = resolveColumnLayout(a);
    const rb = resolveColumnLayout(b);
    if (!widthsEqual(ra.widths, rb.widths)) return false;
  }
  return true;
}
