import type { SuperDocDocument } from '@superdoc/sdk';

type ChangeRecord = Awaited<ReturnType<SuperDocDocument['changes']['list']>>['items'][number];

type PriorReviewItem = { author: string | null; snapshot: object };

export function toReviewActivity(record: ChangeRecord, priorItems: ReadonlyMap<string, PriorReviewItem> = new Map()) {
  const history = (record.reviewHistory ?? []).map((event, index) => {
    const thread = event.kind === 'commentThread';
    return {
      key: record.id + ':reviewHistory:' + index,
      kind: event.kind,
      action: event.action,
      reason: event.reason,
      actorId: event.actor?.id ?? null,
      at: event.at,
      originalAuthor: (thread ? event.thread.root.creatorName : event.change.author) ?? null,
      prior: thread ? event.thread : event.change,
    };
  });
  const decisions = (record.actions ?? []).map((decision, index) => {
    const prior = priorItems.get(decision.targetId);
    const before = decision.before;
    const author = decision.kind === 'trackedChange' ? decision.before?.author : decision.before?.creatorName;
    return {
      key: record.id + ':actions:' + index,
      kind: decision.kind,
      action: decision.action,
      targetId: decision.targetId,
      scope: decision.kind === 'trackedChange' ? (decision.scope ?? null) : null,
      actorId: decision.actor?.id ?? null,
      at: decision.at,
      originalAuthor: author ?? prior?.author ?? null,
      prior: before ?? prior?.snapshot ?? null,
    };
  });
  return { history, decisions };
}
