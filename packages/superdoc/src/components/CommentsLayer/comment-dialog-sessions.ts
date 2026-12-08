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
  threadId: string | undefined;
  fileId: string | null | undefined;
  canResume: () => boolean;
  isRecipientCurrent: () => boolean;
  draftRevision: number;
  open: boolean;
  submitting: boolean;
  failure: string;
  publish: (session: CommentReplySession, submissionOnly?: boolean) => void;
};

export const commentEditSessions = new WeakMap<object, CommentEditSession>();
export const commentReplySessions = new WeakMap<object, CommentReplySession>();
