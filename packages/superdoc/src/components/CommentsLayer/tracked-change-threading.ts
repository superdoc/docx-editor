export type TrackedChangeThreadSource<Id> = {
  trackedChangeThreadParentId?: Id | null;
  trackedChangeParentId?: Id | null;
  trackedChangeLink?: unknown;
  trackedChangeType?: unknown;
  trackedChangeDisplayType?: unknown;
  trackedChangeText?: unknown;
  deletedText?: unknown;
  trackedChange?: unknown;
};

const hasLegacyTrackedChangeThreadSignal = <Id>(comment: TrackedChangeThreadSource<Id> | null | undefined): boolean =>
  Boolean(comment?.trackedChangeLink) ||
  Boolean(comment?.trackedChangeType) ||
  Boolean(comment?.trackedChangeDisplayType) ||
  Boolean(comment?.trackedChangeText) ||
  Boolean(comment?.deletedText) ||
  comment?.trackedChange === true;

export const trackedChangeThreadParentIdForComment = <Id>(
  comment: TrackedChangeThreadSource<Id> | null | undefined,
): Id | null => {
  if (comment?.trackedChangeThreadParentId != null) return comment.trackedChangeThreadParentId;
  if (comment?.trackedChangeParentId != null && hasLegacyTrackedChangeThreadSignal(comment)) {
    return comment.trackedChangeParentId;
  }
  return null;
};
