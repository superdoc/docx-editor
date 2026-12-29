import { actorIdentitiesMatch, getActorIdentity, normalizeActorName } from '@superdoc/common';
import type { TrackChangeCustomAttribute } from '@superdoc/document-api';
import type { TrackedChangeLabelMessage } from '@superdoc/contracts';
import type { StoryLocator } from '../../core/types/index.js';

export type TrackedChangeDecision = 'accept' | 'reject';

export type SelectionBounds = { top: number; left: number; right: number; bottom: number };

export type CommentFormat = 'html' | 'text';

export type CommentMention = { name?: string | null; email?: string | null };

export type CommentAuthor = { name?: string | null; email?: string | null };

export type TrackedChangeDetailLine = { excerpt: string; label: string; labelMessage?: TrackedChangeLabelMessage };

export type TrackedChangeRowImagePreview = {
  src: string;
  contentType?: string;
  role?: string;
  width?: number;
  height?: number;
  alt?: string;
};

export type CommentSelectionParams = {
  documentId?: unknown;
  page?: number;
  selectionBounds?: Partial<SelectionBounds> | null;
  source?: string | null;
};

export type CommentIdentity = {
  commentId?: string;
  importedId?: string | null;
  parentCommentId?: string | null;
  trackedChangeParentId?: string | null;
  trackedChangeThreadParentId?: string | null;
  threadingParentCommentId?: string | null;
};

export type CommentInputParams = CommentIdentity & {
  uid?: string;
  trackedChangeSide?: string | null;
  fileId?: string | null;
  fileType?: string | null;
  createdAtVersionNumber?: number | null;
  isInternal?: boolean;
  mentions?: CommentMention[];
  isFocused?: boolean;
  creatorId?: string | null;
  creatorEmail?: string | null;
  creatorName?: string | null;
  creatorImage?: string | null;
  createdTime?: number;
  importedAuthor?: CommentAuthor | null;
  docxCommentJSON?: unknown;
  commentText?: string;
  commentFormat?: CommentFormat;
  selection?: CommentSelectionParams | null;
  trackedChange?: boolean;
  trackedChangeType?: string | null;
  trackedChangeText?: string | null;
  trackedChangeDisplayType?: string | null;
  semanticColorKey?: string | null;
  semanticColor?: string | null;
  trackedChangeStory?: StoryLocator | null;
  trackedChangeStoryKind?: string | null;
  trackedChangeStoryLabel?: string;
  trackedChangeAnchorKey?: string | null;
  trackedChangeCanonicalId?: string | null;
  trackedChangePositionAliases?: string[];
  deletedText?: string | null;
  trackedChangeLabel?: string | null;
  trackedChangeLabelMessage?: TrackedChangeLabelMessage | null;
  trackedChangeDetailLines?: TrackedChangeDetailLine[] | null;
  trackedChangeImagePreview?: TrackedChangeRowImagePreview | null;
  customAttributes?: readonly TrackChangeCustomAttribute[] | null;
  isResolved?: boolean;
  resolvedTime?: number | null;
  resolvedById?: string | null;
  resolvedByEmail?: string | null;
  resolvedByName?: string | null;
  trackedChangeDecision?: TrackedChangeDecision | null;
};

export function isCommentResolved(comment?: Pick<CommentInputParams, 'isResolved' | 'resolvedTime'> | null): boolean {
  return comment?.isResolved ?? Boolean(comment?.resolvedTime);
}

export function isCommentOwnedByCurrentUser(
  comment: Pick<CommentInputParams, 'creatorId' | 'creatorEmail' | 'creatorName' | 'importedAuthor'> & {
    origin?: unknown;
  },
  currentUser: Parameters<typeof getActorIdentity>[0],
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
