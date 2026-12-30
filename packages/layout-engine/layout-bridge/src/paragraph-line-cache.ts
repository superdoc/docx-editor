export interface LineInfo {
  localStart: number;
  localEnd: number;
  width: number;
  height: number;
}

export interface ParagraphLines {
  version: number;
  lines: LineInfo[];
  totalHeight: number;
  dirty: boolean;
}

export class ParagraphLineCache {
  private cache: Map<number, ParagraphLines> = new Map();

  getLines(paragraphIndex: number): ParagraphLines | undefined {
    return this.cache.get(paragraphIndex);
  }

  setLines(paragraphIndex: number, lines: ParagraphLines): void {
    this.cache.set(paragraphIndex, { ...lines, dirty: false });
  }

  markDirty(paragraphIndex: number): void {
    const entry = this.cache.get(paragraphIndex);
    if (entry) {
      entry.dirty = true;
    }
  }

  markDirtyFrom(startIndex: number): void {
    for (const [index, entry] of this.cache.entries()) {
      if (index >= startIndex) {
        entry.dirty = true;
      }
    }
  }

  markDirtyRange(startIndex: number, endIndex: number): void {
    for (const [index, entry] of this.cache.entries()) {
      if (index >= startIndex && index < endIndex) {
        entry.dirty = true;
      }
    }
  }

  isDirty(paragraphIndex: number): boolean {
    const entry = this.cache.get(paragraphIndex);
    return entry ? entry.dirty : true;
  }

  findLineContaining(paragraphIndex: number, localOffset: number): LineInfo | null {
    const entry = this.cache.get(paragraphIndex);
    if (!entry || entry.dirty) {
      return null;
    }

    for (const line of entry.lines) {
      if (localOffset >= line.localStart && localOffset < line.localEnd) {
        return line;
      }
    }

    if (entry.lines.length > 0 && localOffset >= entry.lines[entry.lines.length - 1].localEnd) {
      return entry.lines[entry.lines.length - 1];
    }

    return null;
  }

  findLineIndex(paragraphIndex: number, localOffset: number): number {
    const entry = this.cache.get(paragraphIndex);
    if (!entry || entry.dirty) {
      return -1;
    }

    for (let i = 0; i < entry.lines.length; i++) {
      const line = entry.lines[i];
      if (localOffset >= line.localStart && localOffset < line.localEnd) {
        return i;
      }
    }

    if (entry.lines.length > 0 && localOffset >= entry.lines[entry.lines.length - 1].localEnd) {
      return entry.lines.length - 1;
    }

    return -1;
  }

  remove(paragraphIndex: number): void {
    this.cache.delete(paragraphIndex);
  }

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }

  has(paragraphIndex: number): boolean {
    return this.cache.has(paragraphIndex);
  }

  getCachedIndices(): number[] {
    return Array.from(this.cache.keys()).sort((a, b) => a - b);
  }

  getStats(): {
    total: number;
    dirty: number;
    clean: number;
  } {
    let dirty = 0;
    let clean = 0;

    for (const entry of this.cache.values()) {
      if (entry.dirty) {
        dirty++;
      } else {
        clean++;
      }
    }

    return {
      total: this.cache.size,
      dirty,
      clean,
    };
  }

  validateVersion(currentVersion: number): number {
    let markedDirty = 0;

    for (const entry of this.cache.values()) {
      if (entry.version !== currentVersion && !entry.dirty) {
        entry.dirty = true;
        markedDirty++;
      }
    }

    return markedDirty;
  }

  pruneDirty(): number {
    let removed = 0;

    for (const [index, entry] of this.cache.entries()) {
      if (entry.dirty) {
        this.cache.delete(index);
        removed++;
      }
    }

    return removed;
  }
}
