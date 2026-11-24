import { expect, it, vi } from 'vite-plus/test';
import type { CommentInfo } from '@superdoc/document-api';
import type { CommentAction, CommentActionResult } from '../../core/types/index.js';
import { createCommentActions } from './comment-actions.js';
import type { V2CommentsAdapter } from './v2-review-adapters.js';

function createAdapter(): V2CommentsAdapter {
  return {
    documentId: 'review-doc',
    setActiveComment: vi.fn(async () => ({ ok: true })),
    commitPendingComment: vi.fn(async () => ({ ok: true })),
    reply: vi.fn(async () => ({ ok: true })),
    edit: vi.fn(async () => ({ ok: true })),
    resolve: vi.fn(async () => ({ ok: true })),
    reopen: vi.fn(async () => ({ ok: true })),
    delete: vi.fn(async () => ({ ok: true })),
    mapV2CommentToUseCommentInput: vi.fn(() => null),
  };
}

it('offers the exact captured tracked deletion to the application and keeps that anchor on allow', async () => {
  const handler = vi.fn((_action: CommentAction): CommentActionResult => ({ status: 'allow' }));
  const adapter = createAdapter();
  const target = { kind: 'trackedChange', trackedChangeId: 'rev-3', side: 'deleted' };
  const owner = { activeEditor: { doc: {} } };
  const result = await createCommentActions().create(
    handler,
    owner,
    adapter,
    null,
    target,
    'Check the removed passage',
    [],
    () => true,
    {},
  );
  expect(result).toMatchObject({ ok: true });
  expect(handler).toHaveBeenCalledWith(expect.objectContaining({ type: 'create', selection: { target, text: '' } }));
  expect(adapter.commitPendingComment).toHaveBeenCalledOnce();
  expect(adapter.commitPendingComment).toHaveBeenCalledWith({ target, text: 'Check the removed passage' });
});

it('retains an unchanged retry ID within a draft and assigns a new ID after dismissal', async () => {
  const adapter = createAdapter();
  const actions = createCommentActions();
  const owner = { activeEditor: { doc: {} } };
  const originalDraft = {};
  const actionIds: string[] = [];
  const handler = vi.fn((action: CommentAction) => {
    actionIds.push(action.actionId);
    throw new Error('The application response was lost');
  });
  const propose = (draft: object) =>
    actions.run(
      handler,
      owner,
      adapter,
      { type: 'reply', parentCommentId: 'root-comment', text: 'Same reply', mentions: [] },
      () => adapter.reply({ parentCommentId: 'root-comment', text: 'Same reply' }),
      () => true,
      draft,
    );
  await expect(propose(originalDraft)).resolves.toMatchObject({ ok: false, reason: 'comment-action-failed' });
  await expect(propose(originalDraft)).resolves.toMatchObject({ ok: false, reason: 'comment-action-failed' });
  await expect(propose({})).resolves.toMatchObject({ ok: false, reason: 'comment-action-failed' });
  expect(actionIds).toHaveLength(3);
  expect(actionIds[1]).toBe(actionIds[0]);
  expect(actionIds[2]).not.toBe(actionIds[0]);
  expect(adapter.reply).not.toHaveBeenCalled();
});

it('rechecks an acknowledged edit after a delayed room confirmation without resubmitting', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'performance'] });
  try {
    const adapter = createAdapter();
    const actions = createCommentActions();
    const replica: CommentInfo = {
      address: { kind: 'entity', entityType: 'comment', entityId: 'c1' },
      commentId: 'c1',
      status: 'open',
      text: 'Later edit from another reviewer',
    };
    const get = vi.fn(() => replica);
    adapter.selectVisibleReviewComments = vi.fn(() => ({ ok: true, items: [replica] }));
    const owner = { activeEditor: { doc: { comments: { get } } } };
    const handler = vi.fn((): CommentActionResult => ({ status: 'handled' }));
    const draft = {};
    const propose = () =>
      actions.run(
        handler,
        owner,
        adapter,
        { type: 'edit', commentId: 'c1', text: 'Earlier acknowledged edit' },
        () => adapter.edit({ commentId: 'c1', text: 'Earlier acknowledged edit' }),
        () => true,
        draft,
      );
    const pending = propose();
    await vi.advanceTimersByTimeAsync(5_001);
    const result = await pending;
    expect(result).toMatchObject({
      ok: false,
      committed: true,
      reason: 'server-comment-edit-unconfirmed',
      noticeKey: 'comments.actionEditUnconfirmed',
    });
    const readsWhenTimedOut = get.mock.calls.length;
    replica.text = 'Earlier acknowledged edit';
    await expect(propose()).resolves.toMatchObject({ ok: true, items: [replica], createdCommentId: 'c1' });
    expect(get.mock.calls.length).toBeGreaterThan(readsWhenTimedOut);
    expect(handler).toHaveBeenCalledOnce();
    expect(adapter.edit).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
