import { getActorIdentityKey } from '@superdoc/common';
import type { User } from '../../core/types/index.js';
import type { CommentMention } from './comment-params';
import type { DialogEditor, V2CommentsAdapter } from './comment-dialog-types';
import type { CommentModel } from './use-comment';

export const replyAuthor = (actor: User | undefined) =>
  JSON.stringify([
    getActorIdentityKey({ actor, fallbackKey: actor?.name }),
    actor?.commentIdentity?.providerId,
    actor?.commentIdentity?.userId,
  ]);

export function captureReplyOwner(editor: DialogEditor | null, adapter: V2CommentsAdapter | null, user: User) {
  const document = editor?.doc;
  const documentId = adapter?.documentId;
  const author = replyAuthor(user);
  return (current: DialogEditor | null, currentAdapter: V2CommentsAdapter | null, actor: User) =>
    editor !== null &&
    editor === current &&
    editor.doc === document &&
    adapter !== null &&
    currentAdapter === adapter &&
    adapter.documentId === documentId &&
    replyAuthor(actor) === author;
}

export type CommentEditSession = {
  owner: object | null;
  submission: symbol | null;
  applicationPending: { value: boolean };
  thread: object;
  canResume: () => boolean;
  isRecipientCurrent: () => boolean;
  failure: string;
  reportFailure: (failure: string) => void;
};
export type CommentReplySession = {
  owner: object | null;
  ownsReply: ReturnType<typeof captureReplyOwner>;
  threadId: string | undefined;
  fileId: string | null | undefined;
  canResume: () => boolean;
  isRecipientCurrent: () => boolean;
  draftRevision: number;
  selection?: [start: number, end: number, direction: HTMLTextAreaElement['selectionDirection']];
  readSelection: () => CommentReplySession['selection'];
  open: boolean;
  submission: { revision: number } | null;
  failure: string;
  publish: (session: CommentReplySession, reason?: 'submission' | 'peer-resolution') => void;
};

export const commentEditSessions = new WeakMap<object, CommentEditSession>();
export const commentReplySessions = new WeakMap<object, CommentReplySession>();

type InterruptedReply = Pick<CommentReplySession, 'threadId' | 'fileId' | 'ownsReply' | 'selection' | 'submission'> & {
  thread: CommentModel;
  text: string;
  mentions: CommentMention[];
};

export const interruptedReplies = new WeakMap<object, InterruptedReply>();
