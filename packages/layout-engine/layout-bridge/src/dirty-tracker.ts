export interface DirtyRange {
  startPage: number;
  endPage: number;
  startBlock: number;
  endBlock: number;
  reason: 'edit' | 'resize' | 'scroll' | 'pagination';
}

export class DirtyTracker {
  private dirtyPages: Set<number> = new Set();
  private dirtyBlocks: Set<number> = new Set();
  private dirtyRanges: DirtyRange[] = [];
  private maxPageTracked: number = -1;

  markPageDirty(pageIndex: number, reason: DirtyRange['reason']): void {
    if (pageIndex < 0) {
      console.warn(`[DirtyTracker] Invalid page index: ${pageIndex}. Must be non-negative. Ignoring.`);
      return;
    }

    this.dirtyPages.add(pageIndex);
    this.maxPageTracked = Math.max(this.maxPageTracked, pageIndex);

    this.addOrMergeRange({
      startPage: pageIndex,
      endPage: pageIndex,
      startBlock: -1,
      endBlock: -1,
      reason,
    });
  }

  markBlocksDirty(startBlock: number, endBlock: number, reason: DirtyRange['reason']): void {
    if (startBlock < 0 || endBlock < startBlock) {
      console.warn(
        `[DirtyTracker] Invalid block range: [${startBlock}, ${endBlock}]. Start must be non-negative and end must be >= start. Ignoring.`,
      );
      return;
    }

    for (let i = startBlock; i <= endBlock; i++) {
      this.dirtyBlocks.add(i);
    }

    this.addOrMergeRange({
      startPage: -1,
      endPage: -1,
      startBlock,
      endBlock,
      reason,
    });
  }

  markDirtyFrom(startPage: number, reason: DirtyRange['reason']): void {
    if (startPage < 0) {
      console.warn(`[DirtyTracker] Invalid start page: ${startPage}. Must be non-negative. Ignoring.`);
      return;
    }

    const endPage = Number.MAX_SAFE_INTEGER;

    this.addOrMergeRange({
      startPage,
      endPage,
      startBlock: -1,
      endBlock: -1,
      reason,
    });

    this.maxPageTracked = Math.max(this.maxPageTracked, startPage);
  }

  getDirtyPagesInViewport(viewportStart: number, viewportEnd: number): number[] {
    if (viewportStart < 0 || viewportEnd < viewportStart) {
      return [];
    }

    const resultSet = new Set<number>();

    for (const pageIndex of this.dirtyPages) {
      if (pageIndex >= viewportStart && pageIndex <= viewportEnd) {
        resultSet.add(pageIndex);
      }
    }

    for (const range of this.dirtyRanges) {
      if (range.startPage < 0 || range.endPage !== Number.MAX_SAFE_INTEGER) continue;
      for (let i = Math.max(range.startPage, viewportStart); i <= viewportEnd; i++) {
        resultSet.add(i);
      }
    }

    return Array.from(resultSet).sort((a, b) => a - b);
  }

  getDirtyRanges(): DirtyRange[] {
    return [...this.dirtyRanges];
  }

  clearDirty(pages: number[]): void {
    const pageSet = new Set(pages);

    for (const page of pages) {
      this.dirtyPages.delete(page);
    }

    this.dirtyRanges = this.dirtyRanges.filter((range) => {
      if (range.startPage < 0 || range.endPage < 0) {
        return true;
      }

      if (range.endPage === Number.MAX_SAFE_INTEGER) {
        return !pageSet.has(range.startPage);
      }

      for (let i = range.startPage; i <= range.endPage; i++) {
        if (!pageSet.has(i) && this.dirtyPages.has(i)) {
          return true;
        }
      }

      return false;
    });
  }

  hasDirty(): boolean {
    return this.dirtyPages.size > 0 || this.dirtyBlocks.size > 0 || this.dirtyRanges.length > 0;
  }

  clearAll(): void {
    this.dirtyPages.clear();
    this.dirtyBlocks.clear();
    this.dirtyRanges = [];
    this.maxPageTracked = -1;
  }

  private addOrMergeRange(newRange: DirtyRange): void {
    let merged = false;

    for (let i = 0; i < this.dirtyRanges.length; i++) {
      const existing = this.dirtyRanges[i];

      if (existing.reason !== newRange.reason) {
        continue;
      }

      if (
        existing.startPage >= 0 &&
        newRange.startPage >= 0 &&
        this.rangesOverlap(
          existing.startPage,
          existing.endPage === Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : existing.endPage,
          newRange.startPage,
          newRange.endPage === Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : newRange.endPage,
        )
      ) {
        existing.startPage = Math.min(existing.startPage, newRange.startPage);
        existing.endPage =
          existing.endPage === Number.MAX_SAFE_INTEGER || newRange.endPage === Number.MAX_SAFE_INTEGER
            ? Number.MAX_SAFE_INTEGER
            : Math.max(existing.endPage, newRange.endPage);
        merged = true;
        break;
      }

      if (
        existing.startBlock >= 0 &&
        newRange.startBlock >= 0 &&
        this.rangesOverlap(existing.startBlock, existing.endBlock, newRange.startBlock, newRange.endBlock)
      ) {
        existing.startBlock = Math.min(existing.startBlock, newRange.startBlock);
        existing.endBlock = Math.max(existing.endBlock, newRange.endBlock);
        merged = true;
        break;
      }
    }

    if (!merged) {
      this.dirtyRanges.push({ ...newRange });
    }
  }

  private rangesOverlap(start1: number, end1: number, start2: number, end2: number): boolean {
    return start1 <= end2 + 1 && start2 <= end1 + 1;
  }
}
