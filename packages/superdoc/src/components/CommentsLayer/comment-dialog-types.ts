import type { ComponentPublicInstance, Ref } from 'vue';
import type { SuperDoc } from '../../core/SuperDoc.js';
import type { Editor, User } from '../../core/types/index.js';
import type { CommentsStoreEditor } from '../../stores/comments-store';
import type { V2CommentMutationOutcome } from '../../stores/helpers/v2-review-adapters.js';
import type { TrackedChangeSideGroup } from '../../stores/helpers/tracked-change-thread-index.js';
import type { CommentModel } from './use-comment';

export type PositionBounds = { top?: number; left?: number; right?: number; bottom?: number };

export type PositionEntry = {
  kind?: string;
  storyKey?: string;
  pageIndex?: number | null;
  start?: number;
  end?: number;
  bounds?: PositionBounds | null;
};

export type MutationOutcome = {
  noticeKey?: V2CommentMutationOutcome['noticeKey'];
  ok?: boolean;
  success?: boolean;
  reason?: string | null;
  code?: string;
  detail?: unknown;
};

export type CapabilityState = { canWrite?: boolean; canDecide?: boolean; reason?: string | null };

export type V2CommentsAdapter = {
  documentId?: string | null;
  focusComment(
    comment: CommentModel,
    options?: { selectRange?: boolean; isCurrent?: () => boolean },
  ): Promise<(MutationOutcome & { isSelectionCurrent?: () => boolean }) | undefined>;
  getCapabilityState?(command: string | null): CapabilityState | null | undefined;
};

export type V2TrackedChangesAdapter = {
  focusTrackedChange(
    target: CommentModel | Record<string, unknown> | string | null | undefined,
  ): Promise<MutationOutcome | undefined>;
  getCapabilityState?(): CapabilityState | null | undefined;
};

export type V2Host = NonNullable<CommentsStoreEditor['host']> & {
  subscribe?(listener: () => void): (() => void) | undefined;
};

export type DialogEditor = Editor & {
  documentId?: string;
  host?: V2Host | null;
};

export type V2TrackedChangeCommentTarget = {
  kind: 'trackedChange';
  trackedChangeId: string;
  story?: CommentModel['trackedChangeStory'];
  side?: TrackedChangeSideGroup;
};

export type CommentsHost = Parameters<CommentModel['setIsInternal']>[0]['superdoc'];

export type DialogSuperDoc = Pick<SuperDoc, 'interactionConfig' | 'on' | 'off' | 'focus'> & {
  emit: CommentsHost['emit'];
  activeEditor: DialogEditor | null;
  config: SuperDoc['config'];
  users: Array<User & { access?: string | { role?: string } | null }>;
};

export type DialogComponentProxy = ComponentPublicInstance & { $superdoc: DialogSuperDoc };

export type FocusableInput = { focus?: (options?: FocusOptions) => void };

export type ClickOutsideEvent = MouseEvent & { target: Node & Partial<Pick<Element, 'closest'>> };

export type TrackedChangeDecision = 'accept' | 'reject';

export type TrackedChangeDecisionFailure = { decision: TrackedChangeDecision; reason: string | null };

export type DialogCommentsStore = {
  readonly activeComment: string | null;
  readonly commentActivationRevision: number;
  addComment(params: {
    superdoc: DialogSuperDoc;
    comment: CommentModel;
    builtInAction?: boolean;
  }): Promise<MutationOutcome> | MutationOutcome;
  cancelComment(superdoc: DialogSuperDoc): void;
  deleteComment(params: {
    superdoc: DialogSuperDoc;
    commentId: string | undefined;
    builtInAction?: boolean;
    isCurrent?: (phase?: 'confirm-handled') => boolean;
  }): Promise<MutationOutcome> | MutationOutcome;
  getCommentAliasIds(commentOrId: CommentModel | string): Array<string | null>;
  getCommentDocumentId(comment: CommentModel): string | null;
  removePendingComment(superdoc: DialogSuperDoc): void;
  requestInstantSidebarAlignment(targetY?: number | null, threadId?: string | null, instanceId?: string | null): void;
  resolveCommentPositionEntry(commentOrId: CommentModel | string): {
    key: string | null;
    entry: PositionEntry | null;
  };
  clearInstantSidebarAlignment(): void;
  setActiveFloatingCommentInstance(instanceId?: string | null): void;
  getTrackedChangeThread(parentComment: CommentModel): readonly CommentModel[];
  getComment(id: string): Record<string, unknown> | null | undefined;
  setActiveComment(superdoc: DialogSuperDoc, id: string | null | undefined): void;
  beginExplicitCommentActivation(commentsListThreadId?: string | null): void;
  replyingCommentId: string | null;
  readonly hasCommentDraft: boolean;
  getPendingComment(params: {
    documentId?: string | null;
    isInternal?: boolean;
    parentCommentId?: string | null;
    selection?: ReturnType<CommentModel['selection']['getValues']>;
  }): CommentModel;
  replyCommentV2(params: {
    superdoc: DialogSuperDoc;
    parentCommentId: string | null;
    text: string;
    mentions?: CommentModel['mentions'];
    trackedChangeTarget?: V2TrackedChangeCommentTarget;
    actionIsCurrent?: () => boolean;
    actionDraft?: object;
  }): Promise<V2CommentMutationOutcome>;
  editCommentV2(params: {
    superdoc: DialogSuperDoc;
    commentId: string | undefined;
    text: string;
    actionIsCurrent?: () => boolean;
    actionDraft?: object;
  }): Promise<MutationOutcome>;
  resolveCommentV2(params: { superdoc: DialogSuperDoc; commentId: string | undefined }): Promise<MutationOutcome>;
  reopenCommentV2(params: { superdoc: DialogSuperDoc; commentId: string | undefined }): Promise<MutationOutcome>;
  decideTrackedChangeFromSidebar(params: {
    superdoc: DialogSuperDoc;
    comment: CommentModel;
    decision: TrackedChangeDecision;
  }): Promise<MutationOutcome> | MutationOutcome;
  commentsList: CommentModel[];
  lastUpdate?: Date;
  viewingVisibility: { documentMode: string };
};

export type DialogCommentsStoreRefs = {
  suppressInternalExternal: Ref<boolean>;
  getConfig: Ref<{ readOnly?: boolean; allowResolve?: boolean }>;
  activeComment: Ref<string | null | undefined>;
  isActiveCommentFromCaret: Ref<boolean>;
  activeFloatingCommentInstanceId: Ref<string | null>;
  floatingCommentsOffset: Ref<number>;
  pendingComment: Ref<CommentModel | null>;
  currentCommentText: Ref<string>;
  currentCommentMentions: Ref<CommentModel['mentions']>;
  editingCommentId: Ref<string | null | undefined>;
  editorCommentPositions: Ref<Record<string, PositionEntry | null | undefined>>;
  isCommentHighlighted: Ref<boolean>;
};
