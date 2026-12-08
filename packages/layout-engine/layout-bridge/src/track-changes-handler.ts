interface PMNode {
  nodeSize: number;
  marks?: Array<{
    type: { name: string };
    attrs?: Record<string, unknown>;
  }>;
  descendants?: (callback: (node: PMNode, pos: number) => boolean | void) => void;
}

export interface TrackChangeSpan {
  pmStart: number;
  pmEnd: number;
  type: 'insertion' | 'deletion';
  author: string;
}

export class TrackChangesHandler {
  extractSpans(doc: PMNode): TrackChangeSpan[] {
    const spans: TrackChangeSpan[] = [];

    doc.descendants?.((node: PMNode, nodePos: number) => {
      if (node.marks) {
        for (const mark of node.marks) {
          if (mark.type.name === 'tracked_insert' || mark.type.name === 'tracked_delete') {
            spans.push({
              pmStart: nodePos,
              pmEnd: nodePos + node.nodeSize,
              type: mark.type.name === 'tracked_insert' ? 'insertion' : 'deletion',
              author: (mark.attrs?.author as string) || 'unknown',
            });
          }
        }
      }
      return true;
    });

    return spans;
  }

  getVisualPosition(pmPos: number, spans: TrackChangeSpan[]): number {
    let visualPos = pmPos;

    for (const span of spans) {
      if (span.type === 'deletion') {
        if (pmPos >= span.pmEnd) {
          visualPos -= span.pmEnd - span.pmStart;
        } else if (pmPos > span.pmStart && pmPos < span.pmEnd) {
          visualPos = span.pmStart;
        }
      }
    }

    return Math.max(0, visualPos);
  }

  getCursorAdjustment(pmPos: number, spans: TrackChangeSpan[]): number {
    let adjustment = 0;

    for (const span of spans) {
      if (span.type === 'deletion' && pmPos >= span.pmEnd) {
        adjustment -= span.pmEnd - span.pmStart;
      }
    }

    return adjustment;
  }

  isInDeletion(pmPos: number, spans: TrackChangeSpan[]): boolean {
    return spans.some((span) => span.type === 'deletion' && pmPos >= span.pmStart && pmPos < span.pmEnd);
  }

  getDeletionsInRange(startPos: number, endPos: number, spans: TrackChangeSpan[]): TrackChangeSpan[] {
    return spans.filter((span) => span.type === 'deletion' && span.pmStart < endPos && span.pmEnd > startPos);
  }
}
