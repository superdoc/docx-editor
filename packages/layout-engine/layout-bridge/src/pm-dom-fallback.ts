export interface CursorRect {
  pageIndex: number;
  x: number;
  y: number;
  height: number;
  width?: number;
}

export interface PageTransform {
  pageIndex: number;
  x: number;
  y: number;
  scale: number;
  height?: number;
}

export interface PmEditorView {
  coordsAtPos(pos: number): { left: number; top: number; bottom: number } | null;

  dom: HTMLElement;
}

export class PmDomFallback {
  private pmView: PmEditorView;
  private getPageTransforms: () => PageTransform[];

  constructor(pmView: PmEditorView, getPageTransforms: () => PageTransform[]) {
    this.pmView = pmView;
    this.getPageTransforms = getPageTransforms;
  }

  getCursorRect(pmPos: number): CursorRect | null {
    const coords = this.pmView.coordsAtPos(pmPos);
    if (!coords) {
      return null;
    }

    return this.mapToPageSpace(coords);
  }

  mapToPageSpace(coords: { left: number; top: number; bottom: number }): CursorRect | null {
    const editorRect = this.pmView.dom.getBoundingClientRect();

    const containerX = coords.left - editorRect.left;
    const containerY = coords.top - editorRect.top;
    const height = coords.bottom - coords.top;

    const pageTransforms = this.getPageTransforms();

    for (const transform of pageTransforms) {
      const pageTop = transform.y;
      const pageHeightUnscaled = transform.height ?? 1000;
      const pageBottom = transform.y + pageHeightUnscaled / transform.scale;

      if (containerY >= pageTop && containerY < pageBottom) {
        return {
          x: (containerX - transform.x) / transform.scale,
          y: (containerY - transform.y) / transform.scale,
          height: height / transform.scale,
          pageIndex: transform.pageIndex,
        };
      }
    }

    return null;
  }

  isPositionVisible(pmPos: number): boolean {
    const coords = this.pmView.coordsAtPos(pmPos);
    if (!coords) {
      return false;
    }

    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;

    return coords.top >= 0 && coords.top <= viewportHeight && coords.left >= 0 && coords.left <= viewportWidth;
  }

  getSelectionRects(from: number, to: number): CursorRect[] {
    if (from === to) {
      return [];
    }

    if (from > to) {
      [from, to] = [to, from];
    }

    const rects: CursorRect[] = [];

    const startRect = this.getCursorRect(from);
    if (startRect) {
      rects.push(startRect);
    }

    const distance = to - from;
    if (distance > 10) {
      const sampleCount = Math.min(5, Math.floor(distance / 10));
      for (let i = 1; i < sampleCount; i++) {
        const samplePos = from + Math.floor((distance * i) / sampleCount);
        const rect = this.getCursorRect(samplePos);
        if (rect) {
          rects.push(rect);
        }
      }
    }

    const endRect = this.getCursorRect(to);
    if (endRect) {
      rects.push(endRect);
    }

    return rects;
  }
}
