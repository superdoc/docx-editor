import { trackedChangeThreadParentIdForComment } from './tracked-change-threading.js';

type CommentId = string | number;

export const collectTrackedChangeThread = <
  Comment extends {
    commentId: CommentId;
    parentCommentId?: CommentId | null;
    threadingParentCommentId?: CommentId | null;
    trackedChangeThreadParentId?: CommentId | null;
  },
>(
  parentComment: Comment,
  allComments: ReadonlyArray<Comment>,
): Array<Comment> => {
  const trackedChangeId = parentComment.commentId;
  const threadIds = new Set([trackedChangeId]);
  const queue: CommentId[] = [];

  allComments.forEach((comment) => {
    if (comment.commentId === trackedChangeId) return;
    const parentIds: CommentId[] = [comment.parentCommentId, comment.threadingParentCommentId]
      .filter((id) => id != null)
      .map((id) => String(id));
    const isDirectChild = parentIds.includes(trackedChangeId);
    const isTrackedChangeThreadRoot =
      String(trackedChangeThreadParentIdForComment(comment) ?? '') === trackedChangeId && !comment.parentCommentId;

    if (isDirectChild || isTrackedChangeThreadRoot) {
      threadIds.add(comment.commentId);
      queue.push(comment.commentId);
    }
  });

  for (let i = 0; i < queue.length; i += 1) {
    const parentId = queue[i];
    allComments.forEach((comment) => {
      const parentIds: CommentId[] = [comment.parentCommentId, comment.threadingParentCommentId]
        .filter((id) => id != null)
        .map((id) => String(id));
      if (parentIds.includes(parentId) && !threadIds.has(comment.commentId)) {
        threadIds.add(comment.commentId);
        queue.push(comment.commentId);
      }
    });
  }

  return allComments.filter((comment) => threadIds.has(comment.commentId));
};
