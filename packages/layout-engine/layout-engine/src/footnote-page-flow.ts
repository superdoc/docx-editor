import type { Page } from '@superdoc/contracts';
import type { PageState } from './paginator';
import type { FootnoteAnchorRef } from './layout-paragraph';

export const maxFootnoteBand = (physicalContentHeight: number): number =>
  Number.isFinite(physicalContentHeight) ? Math.max(0, physicalContentHeight - 1) : 0;

export const footnoteQueueDemand = (
  incomingHeight: number,
  committed: readonly FootnoteAnchorRef[],
  prior: readonly FootnoteAnchorRef[],
  currentLine: readonly FootnoteAnchorRef[],
): number =>
  Math.max(0, incomingHeight) +
  committed.reduce((height, anchor) => height + anchor.fullHeight, 0) +
  prior.reduce((height, anchor) => height + anchor.fullHeight, 0) +
  (currentLine[0]?.firstLineHeight ?? 0);

export type FootnotePageFlow = {
  completeDocument?: boolean;
  incomingDemand(pageIndex: number): { height: number; refs: number };
  completePage(input: {
    page: Page;
    pageIndex: number;
    bodyBottom: number;
    physicalBottom: number;
    anchors: readonly FootnoteAnchorRef[];
    requiredStartRefId?: string;
  }): void;
  hasPendingContinuation(): boolean;
};

export function coupledFootnoteBodyBottom(
  state: PageState,
  anchoredHeight: number,
  anchoredRefs: number,
  incoming: { height: number; refs: number },
  overhead: (refs: number) => number,
  minimumBodyHeight = 0,
): number {
  const physicalBottom = state.contentBottom + state.pageFootnoteReserve;
  const height = anchoredHeight + incoming.height;
  const reserve = height > 0 ? height + overhead(anchoredRefs + incoming.refs) + 1 : 0;
  const capacity = Math.max(0, physicalBottom - state.topMargin - minimumBodyHeight);
  return physicalBottom - Math.min(reserve, capacity);
}
