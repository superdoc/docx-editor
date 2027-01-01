export type TableCellGridPosition = {
  rowIndex: number;
  rowSpan?: number;
  gridColumnStart: number;
  colSpan?: number;
  totalRows: number;
  totalCols: number;
};

export type TableCellGridBounds = {
  startRow: number;
  endRowExclusive: number;
  startCol: number;
  endColExclusive: number;
  touchesTopEdge: boolean;
  touchesBottomEdge: boolean;
  touchesLeftEdge: boolean;
  touchesRightEdge: boolean;
};

const normalizeSpan = (span?: number): number => {
  if (typeof span !== 'number' || !Number.isFinite(span) || span < 1) {
    return 1;
  }

  return Math.floor(span);
};

const clampStartIndex = (index: number, totalCount: number): number => {
  if (totalCount <= 0) {
    return 0;
  }

  return Math.min(Math.max(0, index), totalCount - 1);
};

const getExclusiveEndIndex = (startIndex: number, span: number, totalCount: number): number => {
  if (totalCount <= 0) {
    return 0;
  }

  return Math.min(startIndex + span, totalCount);
};

export const getTableCellGridBounds = (position: TableCellGridPosition): TableCellGridBounds => {
  const normalizedRowSpan = normalizeSpan(position.rowSpan);
  const normalizedColSpan = normalizeSpan(position.colSpan);

  const startRow = clampStartIndex(position.rowIndex, position.totalRows);
  const startCol = clampStartIndex(position.gridColumnStart, position.totalCols);

  const endRowExclusive = getExclusiveEndIndex(startRow, normalizedRowSpan, position.totalRows);
  const endColExclusive = getExclusiveEndIndex(startCol, normalizedColSpan, position.totalCols);

  const hasRows = position.totalRows > 0;
  const hasCols = position.totalCols > 0;

  return {
    startRow,
    endRowExclusive,
    startCol,
    endColExclusive,
    touchesTopEdge: hasRows && startRow === 0,
    touchesBottomEdge: hasRows && endRowExclusive === position.totalRows,
    touchesLeftEdge: hasCols && startCol === 0,
    touchesRightEdge: hasCols && endColExclusive === position.totalCols,
  };
};
