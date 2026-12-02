import type { TableFragment, ResolvedTableItem } from '@superdoc/contracts';
import { getCellSpacingPx } from '@superdoc/contracts';
import { requireResolvedBlockAndMeasure, type BlockMapEntry } from './resolvedBlockLookup.js';

function resolveTableFragmentId(fragment: TableFragment): string {
  const partialKey = fragment.partialRow
    ? `:${fragment.partialRow.fromLineByCell.join(',')}-${fragment.partialRow.toLineByCell.join(',')}`
    : '';
  return `table:${fragment.blockId}:${fragment.fromRow}:${fragment.toRow}${partialKey}`;
}

export function resolveTableItem(
  fragment: TableFragment,
  fragmentIndex: number,
  pageIndex: number,
  blockMap: Map<string, BlockMapEntry>,
): ResolvedTableItem {
  const { block, measure } = requireResolvedBlockAndMeasure(blockMap, fragment.blockId, 'table', 'table', 'table');

  const item: ResolvedTableItem = {
    kind: 'fragment',
    fragmentKind: 'table',
    id: resolveTableFragmentId(fragment),
    pageIndex,
    x: fragment.x,
    y: fragment.y,
    width: fragment.width,
    height: fragment.height,
    zIndex: undefined,
    blockId: fragment.blockId,
    fragmentIndex,
    fragment,
    block,
    measure,
    cellSpacingPx: measure.cellSpacingPx ?? getCellSpacingPx(block.attrs?.cellSpacing),
    effectiveColumnWidths: fragment.columnWidths ?? measure.columnWidths,
    sourceAnchor: fragment.sourceAnchor ?? block.sourceAnchor,
  };
  if (fragment.pmStart != null) item.pmStart = fragment.pmStart;
  if (fragment.pmEnd != null) item.pmEnd = fragment.pmEnd;
  if (fragment.continuesFromPrev != null) item.continuesFromPrev = fragment.continuesFromPrev;
  if (fragment.continuesOnNext != null) item.continuesOnNext = fragment.continuesOnNext;
  return item;
}
