import { isCommentResolved } from './comment-params';
import type { CommentModel } from './use-comment';
import type { V2TrackedChangeCommentTarget } from './comment-dialog-types';
import { trackedChangeRowSideGroup } from '../../stores/helpers/tracked-change-thread-index.js';

export const trackedChangeStoryType = (story: CommentModel['trackedChangeStory']) =>
  typeof story === 'object' ? story?.storyType : undefined;

export const getCommentFocusThreadId = (comment: CommentModel) => {
  if (isCommentResolved(comment)) {
    return comment.commentId;
  }

  return comment.importedId || comment.commentId;
};

export const getV2ExistingReplyParentId = (comment: CommentModel | null | undefined) => {
  if (!comment) return null;
  if (comment.trackedChange && comment.trackedChangeCanonicalId != null) {
    return String(comment.trackedChangeCanonicalId);
  }
  if (comment.commentId != null) return String(comment.commentId);
  return null;
};

export const getV2TrackedChangeCommentTarget = (comment: CommentModel) => {
  if (!comment?.trackedChange) return null;
  const trackedChangeId = getV2ExistingReplyParentId(comment);
  if (!trackedChangeId) return null;

  const target: V2TrackedChangeCommentTarget = { kind: 'trackedChange', trackedChangeId };
  if (comment.trackedChangeStory) target.story = comment.trackedChangeStory;
  const side = trackedChangeRowSideGroup(comment);
  if (side) target.side = side;
  return target;
};
