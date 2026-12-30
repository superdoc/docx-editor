export function effectiveTableCellSpacing(spacing: number | undefined, isBoundary: boolean, padding: number): number {
  if (typeof spacing !== 'number' || spacing <= 0) {
    return 0;
  }
  return isBoundary ? Math.max(0, spacing - padding) : spacing;
}
