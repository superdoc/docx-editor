import type { CellSpacing } from './index.js';

const TWIPS_PER_PX = 15;

export function getCellSpacingPx(cellSpacing: CellSpacing | number | null | undefined): number {
  if (cellSpacing == null) return 0;
  if (typeof cellSpacing === 'number') return Math.max(0, cellSpacing);
  const v = cellSpacing.value;
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  const t = (cellSpacing.type ?? '').toLowerCase();
  const asPx = t === 'dxa' && v >= 20 ? v / TWIPS_PER_PX : v;
  return Math.max(0, asPx);
}
