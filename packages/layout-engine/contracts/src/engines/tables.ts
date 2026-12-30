export const OOXML_PCT_DIVISOR = 5000;

export interface TableWidthAttr {
  width?: number;
  value?: number;
  type?: 'pct' | 'px' | 'pixel' | string;
}

export function resolveTableWidthAttr(value: unknown): { width: number; type?: TableWidthAttr['type'] } | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const measurement = value as TableWidthAttr;
  const width = measurement.width ?? measurement.value;
  if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0) {
    return null;
  }

  return {
    width,
    type: measurement.type,
  };
}

export interface TableColumnSpec {
  type: 'auto' | 'fixed' | 'pct';
  width?: number;
  minWidth?: number;
  maxWidth?: number;
}

export function resolveColumnWidths(columns: TableColumnSpec[], availableWidth: number): number[] {
  const columnCount = columns.length;
  const width = availableWidth / columnCount;

  return columns.map(() => width);
}

export function measureRowHeights(cells: unknown[][], _columnWidths: number[]): number[] {
  return cells.map(() => 20);
}
