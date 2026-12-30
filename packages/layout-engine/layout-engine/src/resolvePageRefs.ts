import type { Layout, FlowBlock, ParagraphBlock } from '@superdoc/contracts';

export function buildAnchorMap(bookmarks: Map<string, number>, layout: Layout): Map<string, number> {
  const anchorMap = new Map<string, number>();

  bookmarks.forEach((pmPosition, bookmarkName) => {
    for (const page of layout.pages) {
      for (const fragment of page.fragments) {
        if (fragment.kind === 'para' && fragment.pmStart != null && fragment.pmEnd != null) {
          if (pmPosition >= fragment.pmStart && pmPosition < fragment.pmEnd) {
            anchorMap.set(bookmarkName, page.number);
            return;
          }
        }
      }
    }

    console.warn(`[resolvePageRefs] Bookmark "${bookmarkName}" at PM position ${pmPosition} not found in layout`);
  });

  return anchorMap;
}

export function resolvePageRefTokens(blocks: FlowBlock[], anchorMap: Map<string, number>): Set<string> {
  const affectedBlockIds = new Set<string>();

  for (const block of blocks) {
    if (block.kind !== 'paragraph') continue;

    let blockModified = false;

    for (const run of block.runs) {
      if ('token' in run && run.token === 'pageReference' && run.pageRefMetadata) {
        const bookmarkId = run.pageRefMetadata.bookmarkId;
        const resolvedPage = anchorMap.get(bookmarkId);

        if (resolvedPage != null) {
          run.text = String(resolvedPage);
          delete run.token;
          delete run.pageRefMetadata;
          blockModified = true;
        } else {
          console.warn(`[resolvePageRefs] Cannot resolve PAGEREF to "${bookmarkId}" - bookmark not found`);
        }
      }
    }

    if (blockModified) {
      affectedBlockIds.add(block.id);
    }
  }

  return affectedBlockIds;
}

export function getTocBlocksForRemeasurement(blocks: FlowBlock[], affectedBlockIds: Set<string>): ParagraphBlock[] {
  const tocBlocks: ParagraphBlock[] = [];

  for (const block of blocks) {
    if (block.kind === 'paragraph' && block.attrs?.isTocEntry === true && affectedBlockIds.has(block.id)) {
      tocBlocks.push(block);
    }
  }

  return tocBlocks;
}
