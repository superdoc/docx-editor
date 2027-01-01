import type { ImageFragment, ResolvedImageItem } from '@superdoc/contracts';
import { requireResolvedBlockAndMeasure, type BlockMapEntry } from './resolvedBlockLookup.js';

function resolveImageFragmentId(fragment: ImageFragment): string {
  return `image:${fragment.blockId}:${fragment.x}:${fragment.y}`;
}

export function resolveImageItem(
  fragment: ImageFragment,
  fragmentIndex: number,
  pageIndex: number,
  blockMap: Map<string, BlockMapEntry>,
): ResolvedImageItem {
  const { block } = requireResolvedBlockAndMeasure(blockMap, fragment.blockId, 'image', 'image', 'image');

  const item: ResolvedImageItem = {
    kind: 'fragment',
    fragmentKind: 'image',
    id: resolveImageFragmentId(fragment),
    pageIndex,
    x: fragment.x,
    y: fragment.y,
    width: fragment.width,
    height: fragment.height,
    zIndex: fragment.isAnchored ? fragment.zIndex : undefined,
    blockId: fragment.blockId,
    fragmentIndex,
    fragment,
    block,
    sourceAnchor: fragment.sourceAnchor ?? block.sourceAnchor,
  };
  if (fragment.pmStart != null) item.pmStart = fragment.pmStart;
  if (fragment.pmEnd != null) item.pmEnd = fragment.pmEnd;
  if (fragment.metadata != null) item.metadata = fragment.metadata;
  return item;
}
