import { actorIdentitiesMatch, getActorIdentity, normalizeActorName } from '@superdoc/common';
import type { User } from '../../core/types/index.js';
import type { CommentInputParams } from './comment-params.js';

export function isCommentOwnedByUser(
  comment: CommentInputParams & { origin?: unknown },
  currentUser: User | null | undefined,
): boolean {
  const otherUser = { id: comment?.creatorId, email: comment?.creatorEmail };
  if (actorIdentitiesMatch({ current: currentUser, other: otherUser })) return true;

  const currentIdentity = getActorIdentity(currentUser);
  const otherIdentity = getActorIdentity(otherUser);
  if (currentIdentity.hasId || currentIdentity.hasEmail || otherIdentity.hasId || otherIdentity.hasEmail) {
    return false;
  }

  const hasImportOrigin = comment?.origin != null || Boolean(comment?.importedAuthor?.name);
  if (hasImportOrigin) return false;

  const currentName = normalizeActorName(currentUser?.name);
  const commentName = normalizeActorName(comment?.creatorName);
  return Boolean(currentName && commentName && currentName === commentName);
}
