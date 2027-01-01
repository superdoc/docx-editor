import type { CommentEvent } from '@superdoc/common';
import type { CommentInputParams } from '../../components/CommentsLayer/comment-params.js';
import type { CommentModel } from '../../components/CommentsLayer/use-comment.js';
import type {
  CommentId,
  CommentsStoreHost,
  CommentsUpdateEvent,
  ReconcileCommentsInput,
  ReconcileResult,
  StoreMutationOutcome,
} from '../comments-store.js';
import type { V2CommentMutationOutcome, V2CommentsAdapter } from './v2-review-adapters.js';

type CommentsUpdateEventExtras = Partial<Pick<CommentsUpdateEvent, 'comment' | 'changes'>>;
type ThreadLifecycle = NonNullable<V2CommentMutationOutcome['threadLifecycle']>;
const isPresent = <Value>(value: Value): value is NonNullable<Value> => Boolean(value);

type LifecycleHelpers = {
  isCommentResolved: typeof import('../../components/CommentsLayer/comment-params.js').isCommentResolved;
  isV2SyntheticTrackedChangeRow: typeof import('../../core/v2-integration/v2-integration.js').isV2SyntheticTrackedChangeRow;
  normalizeCommentId: typeof import('./tracked-change-identity.js').normalizeCommentId;
};

const applyV2ThreadLifecycleReceipt = (
  comments: CommentModel[],
  { normalizeCommentId, isV2SyntheticTrackedChangeRow, isCommentResolved }: LifecycleHelpers,
  {
    documentId,
    lifecycle,
  }: {
    documentId?: CommentId | null;
    lifecycle?: ThreadLifecycle | null;
  } = {},
): ReconcileResult | null => {
  const commentId = normalizeCommentId(lifecycle?.commentId);
  const status = lifecycle?.status;
  if (!commentId || (status !== 'open' && status !== 'resolved')) return null;

  const normalizedDocumentId = normalizeCommentId(documentId);
  const rows = comments.filter((comment) => {
    if (!comment || comment.trackedChange === true || isV2SyntheticTrackedChangeRow(comment)) return false;
    const rowDocumentId = normalizeCommentId(comment.fileId);
    return normalizedDocumentId == null || rowDocumentId == null || rowDocumentId === normalizedDocumentId;
  });
  const byAlias = new Map();
  const childrenByParentAlias = new Map();
  for (const row of rows) {
    for (const alias of [row.commentId, row.importedId].map(normalizeCommentId).filter(isPresent)) {
      if (!byAlias.has(alias)) byAlias.set(alias, row);
    }
    const parentId = normalizeCommentId(row.parentCommentId);
    if (parentId) {
      const children = childrenByParentAlias.get(parentId) ?? [];
      children.push(row);
      childrenByParentAlias.set(parentId, children);
    }
  }

  let root = byAlias.get(commentId) ?? null;
  const seenParents = new Set();
  while (root?.parentCommentId != null) {
    const parentId = normalizeCommentId(root.parentCommentId);
    if (!parentId || seenParents.has(parentId)) break;
    seenParents.add(parentId);
    const parent = byAlias.get(parentId);
    if (!parent) break;
    root = parent;
  }
  if (!root) return null;

  const family = [];
  const queue = [root];
  const visited = new Set();
  while (queue.length > 0) {
    const row = queue.shift();
    if (!row || visited.has(row)) continue;
    visited.add(row);
    family.push(row);
    for (const alias of [row.commentId, row.importedId].map(normalizeCommentId).filter(isPresent)) {
      queue.push(...(childrenByParentAlias.get(alias) ?? []));
    }
  }

  const isResolved = status === 'resolved';
  const resolution = isResolved ? lifecycle?.resolution : undefined;
  for (const row of family) {
    const wasResolved = isCommentResolved(row);
    row.isResolved = isResolved;
    if (wasResolved && isResolved && !resolution) continue;
    row.resolvedTime = resolution?.resolvedTime ?? null;
    row.resolvedById = resolution?.resolvedById ?? null;
    row.resolvedByEmail = resolution?.resolvedByEmail ?? null;
    row.resolvedByName = resolution?.resolvedByName ?? null;
  }
  return { added: null, lifecycleUpdated: family.length };
};

const mapV2OutcomeCommentInputs = ({
  outcome,
  adapter,
  fileId,
}: {
  outcome: V2CommentMutationOutcome;
  adapter: V2CommentsAdapter;
  fileId: CommentId | null;
}) => {
  return (outcome.items ?? [])
    .map((item) =>
      adapter.mapV2CommentToUseCommentInput(item, {
        fileId,
        fileType: null,
      }),
    )
    .filter(isPresent);
};

const commentInputId = (input: CommentInputParams | null | undefined) => {
  const id = input?.commentId ?? input?.importedId;
  return id != null ? String(id) : null;
};

const commentInputParentId = (input: CommentInputParams | null | undefined) =>
  input?.parentCommentId != null ? String(input.parentCommentId) : null;

const validateV2ThreadLifecycleRefresh = ({
  outcome,
  adapter,
  fileId,
  commentId,
  operation,
  isCommentResolved,
  normalizeCommentId,
}: {
  outcome: V2CommentMutationOutcome;
  adapter: V2CommentsAdapter;
  fileId: CommentId | null;
  commentId: string;
  operation: 'resolve' | 'reopen';
  isCommentResolved: LifecycleHelpers['isCommentResolved'];
  normalizeCommentId: LifecycleHelpers['normalizeCommentId'];
}): StoreMutationOutcome => {
  const id = commentId;
  const expectedResolved = operation === 'resolve';
  const receiptLifecycle = outcome?.threadLifecycle;
  if (receiptLifecycle != null) {
    const observedId = normalizeCommentId(receiptLifecycle.commentId);
    const observedResolved = receiptLifecycle.status === 'resolved';
    if (observedId === id && observedResolved === expectedResolved) return { ok: true };
    return {
      ok: false,
      reason: `v2-${operation}-receipt-lifecycle-mismatch`,
      detail: {
        expected: { commentId: id, status: expectedResolved ? 'resolved' : 'open' },
        observed: receiptLifecycle,
      },
    };
  }
  const inputs = mapV2OutcomeCommentInputs({ outcome, adapter, fileId });
  const target = inputs.find((input) => commentInputId(input) === id) ?? null;
  const root = target?.parentCommentId
    ? (inputs.find((input) => commentInputId(input) === commentInputParentId(target)) ?? null)
    : target;
  const rootId = commentInputId(root);
  if (!root || !rootId) {
    return {
      ok: false,
      reason: `v2-${operation}-refresh-missing`,
      detail: `comment ${id} was absent from the refreshed v2 comment list after ${operation}`,
    };
  }

  const directReplies = inputs.filter((input) => commentInputParentId(input) === rootId);
  const family = [root, ...directReplies];
  const mismatched = family.filter((input) => isCommentResolved(input) !== expectedResolved);
  if (mismatched.length === 0) {
    return { ok: true };
  }

  const rootResolved = isCommentResolved(root);
  const hasMixedLifecycle = family.some((input) => isCommentResolved(input) !== rootResolved);
  if (hasMixedLifecycle) {
    return {
      ok: false,
      reason: `v2-${operation}-refresh-split-thread`,
      detail: {
        rootId,
        expected: expectedResolved ? 'resolved' : 'open',
        observed: family.map((input) => ({
          commentId: commentInputId(input),
          parentCommentId: commentInputParentId(input),
          status: isCommentResolved(input) ? 'resolved' : 'open',
        })),
      },
    };
  }

  return {
    ok: false,
    reason: expectedResolved ? `v2-${operation}-refresh-still-open` : `v2-${operation}-refresh-still-resolved`,
    detail: `comment ${rootId} remained ${rootResolved ? 'resolved' : 'open'} after ${operation}`,
  };
};

export function settleV2CommentMutation(
  {
    superdoc,
    adapter,
    fileId,
    eventType,
    rejectionFallbackReason,
    rejectionEventExtras = {},
    lifecycle,
    successEventBuilder,
  }: {
    superdoc: CommentsStoreHost | null | undefined;
    adapter: V2CommentsAdapter;
    fileId: CommentId | null;
    eventType: CommentEvent;
    rejectionFallbackReason: string;
    rejectionEventExtras?: CommentsUpdateEventExtras;
    lifecycle?: { commentId: string; operation: 'resolve' | 'reopen' };
    successEventBuilder?: (input: {
      outcome: V2CommentMutationOutcome;
      reconciled: ReconcileResult | null;
    }) => CommentsUpdateEvent | null;
  },
  outcome: V2CommentMutationOutcome,
  context: LifecycleHelpers & {
    comments: CommentModel[];
    isCurrent: (adapter: V2CommentsAdapter) => boolean;
    reconcile: (input: ReconcileCommentsInput) => ReconcileResult;
  },
) {
  if (!context.isCurrent(adapter)) {
    return { ok: false, reason: 'adapter-stale' };
  }

  if (!outcome?.ok) {
    const rejectedEvent: CommentsUpdateEvent = {
      type: eventType,
      rejected: true,
      reason: outcome?.reason ?? rejectionFallbackReason,
      ...(outcome?.committed ? { committed: true } : {}),
      ...(outcome?.code !== undefined ? { code: outcome.code } : {}),
      ...(outcome?.detail !== undefined ? { detail: outcome.detail } : {}),
      ...rejectionEventExtras,
    };
    superdoc?.emit?.('comments-update', rejectedEvent);
    return outcome;
  }

  const validation =
    lifecycle &&
    validateV2ThreadLifecycleRefresh({
      outcome,
      adapter,
      fileId,
      ...lifecycle,
      isCommentResolved: context.isCommentResolved,
      normalizeCommentId: context.normalizeCommentId,
    });
  if (validation?.ok === false) {
    const failedOutcome = {
      ok: false,
      committed: validation.committed ?? true,
      reason: validation.reason ?? rejectionFallbackReason,
      ...(validation.code !== undefined ? { code: validation.code } : {}),
      ...(validation.detail !== undefined ? { detail: validation.detail } : {}),
    };
    const rejectedEvent: CommentsUpdateEvent = {
      type: eventType,
      rejected: true,
      reason: failedOutcome.reason,
      ...(failedOutcome.committed ? { committed: true } : {}),
      ...(failedOutcome.code !== undefined ? { code: failedOutcome.code } : {}),
      ...(failedOutcome.detail !== undefined ? { detail: failedOutcome.detail } : {}),
      ...rejectionEventExtras,
    };
    superdoc?.emit?.('comments-update', rejectedEvent);
    return failedOutcome;
  }

  const documentId = adapter.documentId ?? fileId;
  const reconciled =
    applyV2ThreadLifecycleReceipt(context.comments, context, {
      documentId,
      lifecycle: outcome.threadLifecycle,
    }) ??
    context.reconcile({
      superdoc,
      adapter,
      documentId,
      items: outcome.items ?? [],
      pruneStale: outcome.complete !== false,
    });

  const successEvent = successEventBuilder?.({ outcome, reconciled }) ?? null;
  if (successEvent) {
    superdoc?.emit?.('comments-update', successEvent);
  }
  return {
    ok: true,
    items: outcome.items ?? [],
    reconciled,
    ...(outcome.complete === false ? { complete: false } : {}),
    ...(outcome.visibleWindowSource != null ? { visibleWindowSource: outcome.visibleWindowSource } : {}),
    ...(outcome.threadLifecycle != null ? { threadLifecycle: outcome.threadLifecycle } : {}),
    ...(outcome.mutationPath != null ? { mutationPath: outcome.mutationPath } : {}),
  };
}

export function pruneRemovedCommentThread(
  comments: CommentModel[],
  removedCommentIds: readonly string[] | undefined,
  commentId: CommentModel['commentId'],
  importedId: CommentModel['importedId'],
  normalizeCommentId: LifecycleHelpers['normalizeCommentId'],
) {
  const ids = new Set(
    (Array.isArray(removedCommentIds) ? removedCommentIds : []).map(normalizeCommentId).filter(isPresent),
  );
  if (!ids.has(normalizeCommentId(commentId) ?? '')) return null;
  if (importedId != null) ids.add(String(importedId));
  let addedChild = true;
  while (addedChild) {
    addedChild = false;
    for (const row of comments) {
      const parentId = normalizeCommentId(row?.parentCommentId);
      if (!parentId || !ids.has(parentId)) continue;
      for (const alias of [row?.commentId, row?.importedId].map(normalizeCommentId).filter(isPresent)) {
        if (ids.has(alias)) continue;
        ids.add(alias);
        addedChild = true;
      }
    }
  }
  const rows = comments.filter(
    (row) =>
      ![row?.commentId, row?.importedId]
        .map(normalizeCommentId)
        .filter(isPresent)
        .some((alias) => ids.has(alias)),
  );
  return { ids, rows };
}
