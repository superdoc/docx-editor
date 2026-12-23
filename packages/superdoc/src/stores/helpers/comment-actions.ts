import { uuidv4 } from '../../helpers/uuid.js';
import type {
  BrowserDocumentApi,
  CommentAction,
  CommentActionResult,
  CommentActionSelection,
  CommentsConfig,
} from '../../core/types/index.js';
import type { SelectionInfo } from '@superdoc/document-api';
import { isPlainObject } from '../../helpers/object-guards.js';
import type { V2CommentMutationOutcome, V2CommentsAdapter } from './v2-review-adapters.js';

type ActionProposal<Action = CommentAction> = Action extends CommentAction
  ? Omit<Action, 'actionId' | 'author' | 'documentId'>
  : never;

type ActionOwner = {
  activeEditor?: { doc?: { comments?: Partial<Pick<BrowserDocumentApi['comments'], 'get'>> } | null } | null;
  user?: { id?: string | null; name?: string | null; email?: string | null } | null;
};

type ActionAttempt = {
  id: string;
  handledId?: string;
  committedFailure?: V2CommentMutationOutcome;
};

type ActionState = {
  document: NonNullable<ActionOwner['activeEditor']>['doc'];
  active: Set<string>;
  attempts: Map<string, ActionAttempt>;
  draftAttempts: WeakMap<object, Map<string, ActionAttempt>>;
};

const asAuthor = (user: ActionOwner['user']): CommentAction['author'] => ({
  ...(user?.id ? { id: user.id } : {}),
  ...(user?.name ? { name: user.name } : {}),
  ...(user?.email ? { email: user.email } : {}),
});

function freezeProposal<Value>(value: Value): Value {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) freezeProposal(child);
    Object.freeze(value);
  }
  return value;
}

function commentActionSelection(
  snapshot: SelectionInfo | null,
  capturedTarget: unknown,
): CommentActionSelection | null {
  if (
    isPlainObject(capturedTarget) &&
    capturedTarget.kind === 'trackedChange' &&
    typeof capturedTarget.trackedChangeId === 'string' &&
    capturedTarget.side === 'deleted'
  ) {
    const { trackedChangeId } = capturedTarget;
    return { target: { kind: 'trackedChange', trackedChangeId, side: 'deleted' }, text: snapshot?.text ?? '' };
  }
  if (!snapshot || snapshot.empty || !snapshot.text) return null;
  const target = snapshot.target ?? snapshot.selectionTarget;
  if (!target?.captureState || target.captureState === 'unavailable') return null;
  const singleParagraph =
    target.kind === 'text'
      ? target.segments.length === 1 && target.coordinateSpace !== 'tracked'
      : target.start.kind === 'text' && target.end.kind === 'text' && target.start.blockId === target.end.blockId;
  return { target, text: snapshot.text, ...(singleParagraph ? { expectedText: snapshot.text } : {}) };
}

export function createCommentActions() {
  const states = new WeakMap<V2CommentsAdapter, ActionState>();

  async function run(
    handler: NonNullable<CommentsConfig['onAction']>,
    owner: ActionOwner | null | undefined,
    adapter: V2CommentsAdapter,
    proposal: ActionProposal,
    operation: () => Promise<V2CommentMutationOutcome>,
    isCurrent: (phase?: 'confirm-handled') => boolean,
    draft?: object | null,
  ): Promise<V2CommentMutationOutcome> {
    const editor = owner?.activeEditor;
    const document = editor?.doc;
    const author = asAuthor(owner?.user);
    const authorIdentity = JSON.stringify(author);
    const documentId = adapter.documentId == null ? null : String(adapter.documentId);
    const current = (phase?: 'confirm-handled') =>
      Boolean(
        editor &&
        owner?.activeEditor === editor &&
        editor.doc === document &&
        JSON.stringify(asAuthor(owner?.user)) === authorIdentity &&
        isCurrent(phase),
      );
    if (!current()) return { ok: false, reason: 'comment-action-superseded' };
    const key = JSON.stringify([documentId, author, proposal]);
    const resource = JSON.stringify(
      proposal.type === 'create'
        ? ['create', proposal.selection.target]
        : ['comment', proposal.type === 'reply' ? proposal.parentCommentId : proposal.commentId],
    );
    const previous = states.get(adapter);
    const state =
      previous && previous.document === document
        ? previous
        : {
            document,
            active: new Set<string>(),
            attempts: new Map<string, ActionAttempt>(),
            draftAttempts: new WeakMap(),
          };
    states.set(adapter, state);
    if (state.active.has(resource)) return { ok: false, reason: 'comment-action-pending' };
    const attempts = draft ? (state.draftAttempts.get(draft) ?? new Map<string, ActionAttempt>()) : state.attempts;
    if (draft) state.draftAttempts.set(draft, attempts);
    const attempt = attempts.get(key) ?? { id: uuidv4() };
    attempts.set(key, attempt);
    if (attempt.committedFailure) return attempt.committedFailure;
    state.active.add(resource);
    try {
      if (!attempt.handledId) {
        const body =
          'mentions' in proposal
            ? { ...proposal, mentions: proposal.mentions.map((mention) => ({ ...mention })) }
            : proposal;
        const action = freezeProposal(structuredClone({ ...body, actionId: attempt.id, documentId, author }));
        const result: CommentActionResult = await handler(action);
        if (result?.status === 'cancel') {
          attempts.delete(key);
          return { ok: false, reason: 'comment-action-cancelled' };
        }
        if (result?.status === 'allow') {
          if (!current()) return { ok: false, reason: 'comment-action-superseded' };
          const outcome = await operation();
          if (outcome.ok) attempts.delete(key);
          else if (outcome.committed) attempt.committedFailure = outcome;
          return outcome;
        }
        if (result?.status !== 'handled') return { ok: false, reason: 'comment-action-invalid-result' };
        const originalId = 'commentId' in proposal ? proposal.commentId : undefined;
        const id = result.commentId ?? originalId;
        if (typeof id !== 'string' || !id || (originalId && originalId !== id)) {
          attempt.committedFailure = { ok: false, committed: true, reason: 'server-comment-id-invalid' };
          return attempt.committedFailure;
        }
        attempt.handledId = id;
      }
      const id = attempt.handledId;
      const confirmationPhase = proposal.type === 'delete' ? 'confirm-handled' : undefined;
      const deadline = performance.now() + 5_000;
      do {
        if (!current(confirmationPhase)) return { ok: false, committed: true, reason: 'comment-action-superseded' };
        if (!document?.comments?.get) return { ok: false, committed: true, reason: 'server-comment-read-unavailable' };
        let comment = null;
        try {
          comment = await document.comments.get({ commentId: id });
        } catch (error) {
          if (!(error instanceof Error) || Reflect.get(error, 'code') !== 'TARGET_NOT_FOUND') throw error;
        }
        if (!current(confirmationPhase)) return { ok: false, committed: true, reason: 'comment-action-superseded' };
        if (proposal.type === 'delete' && !comment) {
          attempts.delete(key);
          return { ok: true, items: [], complete: false, removedCommentIds: [id] };
        }
        if (proposal.type !== 'delete' && comment?.text === proposal.text) {
          const visible = await adapter.selectVisibleReviewComments?.({ targetIds: [id] });
          if (!current(confirmationPhase)) return { ok: false, committed: true, reason: 'comment-action-superseded' };
          if (visible?.ok && visible.items?.length && !visible.unresolvedIds?.includes(id)) {
            attempts.delete(key);
            return { ...visible, ok: true, complete: false, createdCommentId: id };
          }
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(50, deadline - performance.now())));
      } while (performance.now() < deadline);
      if (proposal.type === 'edit') {
        return {
          ok: false,
          committed: true,
          reason: 'server-comment-edit-unconfirmed',
          noticeKey: 'comments.actionEditUnconfirmed',
        };
      }
      return { ok: false, committed: true, reason: 'server-comment-not-visible' };
    } catch (error) {
      return {
        ok: false,
        ...(attempt.handledId ? { committed: true } : {}),
        reason: 'comment-action-failed',
        detail: error instanceof Error ? error.message : String(error),
      };
    } finally {
      state.active.delete(resource);
    }
  }

  async function create(
    handler: NonNullable<CommentsConfig['onAction']>,
    owner: ActionOwner,
    adapter: V2CommentsAdapter,
    snapshot: SelectionInfo | null,
    capturedTarget: unknown,
    text: string,
    mentions: Extract<ActionProposal, { type: 'create' }>['mentions'],
    isCurrent: () => boolean,
    draft?: object | null,
  ): Promise<V2CommentMutationOutcome> {
    if (!text.trim()) return { ok: false, reason: 'comment-text-empty' };
    const selection = commentActionSelection(snapshot, capturedTarget);
    if (!selection) return { ok: false, reason: 'comment-selection-unavailable' };
    return run(
      handler,
      owner,
      adapter,
      { type: 'create', text, mentions, selection },
      () =>
        adapter.commitPendingComment({
          text,
          target: selection.target,
          ...(selection.expectedText !== undefined ? { expectedText: selection.expectedText } : {}),
          ...(mentions.length ? { mentions } : {}),
        }),
      isCurrent,
      draft,
    );
  }

  const present = (outcome: V2CommentMutationOutcome) => {
    if (outcome.noticeKey) return outcome;
    let noticeKey: V2CommentMutationOutcome['noticeKey'];
    if (outcome.reason === 'comment-action-cancelled') noticeKey = 'comments.actionCancelled';
    else if (outcome.reason === 'comment-selection-unavailable' || outcome.code === 'PRECONDITION_FAILED') {
      noticeKey = 'comments.actionSelectionStale';
    } else if (outcome.committed) noticeKey = 'comments.actionSyncing';
    return noticeKey ? { ...outcome, noticeKey } : outcome;
  };

  return {
    run: (...args: Parameters<typeof run>) => run(...args).then(present),
    create: (...args: Parameters<typeof create>) => create(...args).then(present),
  };
}
