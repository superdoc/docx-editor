import { isFiniteNumber } from '../../helpers/is-finite-number.js';
import type { PositionBounds, PositionEntry } from './comment-dialog-types';

const getEntryBoundsCoordinate = (entry: PositionEntry | null | undefined, coordinate: keyof PositionBounds) => {
  const value = entry?.bounds?.[coordinate];
  return isFiniteNumber(value) ? value : null;
};

const entriesShareLine = (
  entry: PositionEntry | null | undefined,
  candidateEntry: PositionEntry | null | undefined,
) => {
  if (!entry || !candidateEntry) return false;
  if (entry.pageIndex !== candidateEntry.pageIndex) return false;

  const entryTop = getEntryBoundsCoordinate(entry, 'top');
  const candidateTop = getEntryBoundsCoordinate(candidateEntry, 'top');

  return entryTop != null && candidateTop != null && Math.abs(entryTop - candidateTop) < 0.5;
};

const entriesOverlapHorizontalSpan = (
  entry: PositionEntry | null | undefined,
  candidateEntry: PositionEntry | null | undefined,
) => {
  const entryLeft = getEntryBoundsCoordinate(entry, 'left');
  const candidateLeft = getEntryBoundsCoordinate(candidateEntry, 'left');
  const entryRight = getEntryBoundsCoordinate(entry, 'right');
  const candidateRight = getEntryBoundsCoordinate(candidateEntry, 'right');

  if (entryLeft == null || candidateLeft == null || entryRight == null || candidateRight == null) {
    return false;
  }

  return candidateLeft < entryRight && entryLeft < candidateRight;
};

const entriesOverlapRange = (
  entry: PositionEntry | null | undefined,
  candidateEntry: PositionEntry | null | undefined,
) => {
  const entryStart = entry?.start;
  const entryEnd = entry?.end;
  const candidateStart = candidateEntry?.start;
  const candidateEnd = candidateEntry?.end;

  if (
    !isFiniteNumber(entryStart) ||
    !isFiniteNumber(entryEnd) ||
    !isFiniteNumber(candidateStart) ||
    !isFiniteNumber(candidateEnd)
  ) {
    return false;
  }

  return candidateStart <= entryEnd && entryStart <= candidateEnd;
};

export const shouldIncludeThreadAlias = (
  entry: PositionEntry | null | undefined,
  candidateEntry: PositionEntry | null | undefined,
) => {
  if (!entry || !candidateEntry) return false;
  if (entry.kind && candidateEntry.kind && entry.kind !== candidateEntry.kind) return false;
  if (entry.storyKey && candidateEntry.storyKey && entry.storyKey !== candidateEntry.storyKey) return false;
  if (candidateEntry.start === entry.start && candidateEntry.end === entry.end) return true;
  return (
    entriesShareLine(entry, candidateEntry) &&
    entriesOverlapHorizontalSpan(entry, candidateEntry) &&
    entriesOverlapRange(entry, candidateEntry)
  );
};

export const isDialogAlreadyAlignedWithTarget = (
  dialogElement: HTMLElement | null,
  targetClientY: number | null,
  tolerancePx = 24,
) => {
  if (!isFiniteNumber(targetClientY) || typeof dialogElement?.getBoundingClientRect !== 'function') {
    return false;
  }

  const dialogTop = dialogElement.getBoundingClientRect().top;
  return Number.isFinite(dialogTop) && Math.abs(dialogTop - targetClientY) <= tolerancePx;
};
