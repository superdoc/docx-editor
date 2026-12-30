import type { PageMetricsSnapshot } from '../../public/ui/page-metrics.js';
import { isFiniteNumber } from '../../helpers/is-finite-number';

type OptionalNumber = number | null | undefined;

type FloatingAnchorGeometry = {
  anchorTop: OptionalNumber;
  anchorBottom?: OptionalNumber;
  viewportTop: OptionalNumber;
  viewportBottom: OptionalNumber;
};

type OffscreenFloatingCardInput = FloatingAnchorGeometry & {
  cardHeight: OptionalNumber;
};

type FloatingCommentDialogMountInput = {
  id: string | null | undefined;
  visibleIds?: ReadonlySet<string> | null;
  activeCommentInstanceId?: string | null;
};

type RemovedReviewCardContinuityInput = {
  previousIds: readonly string[];
  currentIds: ReadonlySet<string>;
  removedId: string | null | undefined;
};

export const isAnchorOutsideFloatingViewport = (
  anchorTop: OptionalNumber,
  viewportTop: OptionalNumber,
  viewportBottom: OptionalNumber,
  anchorBottom: OptionalNumber = anchorTop,
): boolean => {
  if (!isFiniteNumber(anchorTop) || !isFiniteNumber(viewportTop) || !isFiniteNumber(viewportBottom)) {
    return false;
  }

  const resolvedAnchorBottom = isFiniteNumber(anchorBottom) ? anchorBottom : anchorTop;
  return resolvedAnchorBottom < viewportTop || anchorTop > viewportBottom;
};

export const shouldKeepFloatingCardAtAnchor = ({
  anchorTop,
  anchorBottom,
  viewportTop,
  viewportBottom,
}: FloatingAnchorGeometry): boolean => {
  return isAnchorOutsideFloatingViewport(anchorTop, viewportTop, viewportBottom, anchorBottom);
};

export const resolveOffscreenFloatingCardTop = ({
  anchorTop,
  anchorBottom,
  cardHeight,
  viewportTop,
  viewportBottom,
}: OffscreenFloatingCardInput): number | null => {
  if (
    !isFiniteNumber(anchorTop) ||
    !isFiniteNumber(viewportTop) ||
    !isFiniteNumber(cardHeight) ||
    !shouldKeepFloatingCardAtAnchor({ anchorTop, anchorBottom, viewportTop, viewportBottom })
  ) {
    return null;
  }

  const resolvedAnchorBottom = isFiniteNumber(anchorBottom) ? anchorBottom : anchorTop;
  if (resolvedAnchorBottom < viewportTop) {
    return Math.min(anchorTop, viewportTop - cardHeight - 1);
  }

  return anchorTop;
};

export const shouldMountFloatingCommentDialog = ({
  id,
  visibleIds,
  activeCommentInstanceId,
}: FloatingCommentDialogMountInput): boolean => {
  if (!id) {
    return false;
  }

  if (id === 'pending') {
    return true;
  }

  if (activeCommentInstanceId != null && id === activeCommentInstanceId) {
    return true;
  }

  if (visibleIds?.has(id)) {
    return true;
  }

  return false;
};

export const resolveRemovedReviewCardContinuityTarget = ({
  previousIds,
  currentIds,
  removedId,
}: RemovedReviewCardContinuityInput): string | null => {
  if (!removedId) return null;

  const removedIndex = previousIds.indexOf(removedId);
  if (removedIndex < 0) return null;

  for (let index = removedIndex + 1; index < previousIds.length; index += 1) {
    const candidateId = previousIds[index];
    if (currentIds.has(candidateId)) return candidateId;
  }

  for (let index = removedIndex - 1; index >= 0; index -= 1) {
    const candidateId = previousIds[index];
    if (currentIds.has(candidateId)) return candidateId;
  }

  return null;
};

export const resolveFloatingCommentPageOffset = (
  snapshot: PageMetricsSnapshot | null | undefined,
  pageIndex: OptionalNumber,
  card?: { top: number; height: number },
): number => {
  if (!snapshot || !isFiniteNumber(pageIndex) || !Number.isInteger(pageIndex) || pageIndex < 0) return 0;
  const pageWidth = snapshot.pages.find((page) => page.pageIndex === pageIndex)?.base.widthPx;
  const widestWidth = snapshot.widestPageWidthPx;
  const scale = snapshot.zoom.scale;
  if (
    !isFiniteNumber(pageWidth) ||
    pageWidth <= 0 ||
    !isFiniteNumber(widestWidth) ||
    widestWidth < pageWidth ||
    !isFiniteNumber(scale) ||
    scale <= 0
  )
    return 0;
  const pageOffset = (width: number) => (Math.round((widestWidth - width) / 2) + width - widestWidth) * scale;
  let offset = pageOffset(pageWidth);
  if (card && isFiniteNumber(card.top) && isFiniteNumber(card.height) && card.height > 0) {
    for (const page of snapshot.pages) {
      const band = page.viewport;
      if (
        band &&
        isFiniteNumber(band.yPx) &&
        isFiniteNumber(band.heightPx) &&
        band.heightPx > 0 &&
        card.top < band.yPx + band.heightPx &&
        card.top + card.height > band.yPx &&
        isFiniteNumber(page.base.widthPx) &&
        page.base.widthPx > 0 &&
        page.base.widthPx <= widestWidth
      ) {
        offset = Math.max(offset, pageOffset(page.base.widthPx));
      }
    }
  }
  return isFiniteNumber(offset) ? offset : 0;
};
