import { describe, expect, it, vi } from 'vite-plus/test';
import type { SuperDoc } from '../../core/SuperDoc.js';
import { createCommentContextMenu } from './comment-context-menu.js';
import { isCommentOwnedByUser } from './comment-ownership.js';

function setup() {
  let rows: Record<string, unknown>[] = [
    { id: 'root', rawOoxmlId: '0', status: 'open', creatorId: 'reviewer', text: 'Synthetic comment' },
    {
      id: 'reply',
      rawOoxmlId: '1',
      rootCommentId: 'root',
      parentCommentId: 'root',
      status: 'open',
      text: 'Synthetic reply',
    },
    { id: 'other', status: 'open', text: 'Independent thread' },
  ];
  const adapter = {
    documentId: 'document',
    setActiveComment: vi.fn(),
    commitPendingComment: vi.fn(),
    reply: vi.fn(),
    edit: vi.fn(),
    resolve: vi.fn(),
    reopen: vi.fn(),
    delete: vi.fn(),
    getCapabilityState: vi.fn(() => ({ canWrite: true })),
    selectVisibleReviewComments: vi.fn(async () => ({ ok: true, items: rows })),
    mapV2CommentToUseCommentInput: (item: Record<string, unknown>) => ({
      commentId: item.id as string,
      parentCommentId: item.parentCommentId as string | undefined,
      creatorId: item.creatorId as string | undefined,
      creatorName: item.creatorName as string | undefined,
      isResolved: item.status === 'resolved',
      trackedChange: item.trackedChange as boolean | undefined,
    }),
  };
  const editor = { documentId: 'document', v2Comments: adapter };
  const host = {
    activeEditor: editor,
    config: {
      user: { id: 'reviewer', name: 'Fidelity Reviewer' },
      role: 'editor',
      isInternal: true,
      documentMode: 'editing',
      modules: { comments: {} },
      permissionResolver: undefined,
    },
    interactionConfig: { comments: { readOnly: false, allowResolve: true } },
  };
  const store = {
    getConfig: { readOnly: false, allowResolve: true },
    pendingComment: null,
    resolveCommentV2: vi.fn(async () => ({ ok: true })),
  };
  const bridge = createCommentContextMenu(host as unknown as SuperDoc, store as never, 'document');
  return {
    host,
    store,
    adapter,
    bridge,
    rows,
    setRows: (value: typeof rows) => {
      rows = value;
    },
  };
}

async function resolveCurrent(h: ReturnType<typeof setup>, isCurrent = () => true) {
  const target = await h.bridge.resolveTarget(['root']);
  return target?.resolve(isCurrent) ?? { ok: false };
}

describe('SD-10974 comment context menu bridge', () => {
  it('maps canonical and imported root/reply IDs to exactly one root and uses the store lifecycle once', async () => {
    const h = setup();
    const target = await h.bridge.resolveTarget(['0', '1']);
    expect(target).toEqual({ commentId: 'root', canResolve: true, resolve: expect.any(Function) });
    expect(h.adapter.selectVisibleReviewComments).toHaveBeenCalledWith({ targetIds: ['0', '1'] });
    expect(await target?.resolve(() => true)).toEqual({ ok: true });
    expect(h.adapter.selectVisibleReviewComments).toHaveBeenCalledTimes(1);
    expect(h.store.resolveCommentV2).toHaveBeenCalledExactlyOnceWith({ superdoc: h.host, commentId: 'root' });
    expect(h.adapter.resolve).not.toHaveBeenCalled();
    expect(h.rows[2].status).toBe('open');
  });

  it('binds each resolution to its own target across overlapping catalog lookups', async () => {
    const h = setup();
    const root = await h.bridge.resolveTarget(['root']);
    const other = await h.bridge.resolveTarget(['other']);
    expect(await root?.resolve(() => true)).toEqual({ ok: true });
    expect(await other?.resolve(() => true)).toEqual({ ok: true });
    expect(h.store.resolveCommentV2).toHaveBeenNthCalledWith(1, { superdoc: h.host, commentId: 'root' });
    expect(h.store.resolveCommentV2).toHaveBeenNthCalledWith(2, { superdoc: h.host, commentId: 'other' });
    expect(h.adapter.selectVisibleReviewComments).toHaveBeenCalledTimes(2);
  });

  it.each(['readOnly', 'replaced', 'adapter', 'document', 'permission'])(
    'rechecks live %s on a bound target without another catalog read',
    async (change) => {
      const h = setup();
      const target = await h.bridge.resolveTarget(['root']);
      if (change === 'readOnly') h.host.interactionConfig.comments.readOnly = true;
      if (change === 'replaced') h.host.activeEditor = { ...h.host.activeEditor };
      if (change === 'adapter') h.host.activeEditor.v2Comments = { ...h.adapter };
      if (change === 'document') h.host.activeEditor.documentId = 'another-document';
      if (change === 'permission') Object.assign(h.host.config, { permissionResolver: () => false });
      expect(await target?.resolve(() => true)).toEqual({ ok: false });
      expect(h.store.resolveCommentV2).not.toHaveBeenCalled();
      expect(h.adapter.selectVisibleReviewComments).toHaveBeenCalledTimes(1);
    },
  );

  it('checks interaction validity after the live permission resolver returns', async () => {
    const h = setup();
    const target = await h.bridge.resolveTarget(['root']);
    let current = true;
    Object.assign(h.host.config, {
      permissionResolver: () => {
        current = false;
        return true;
      },
    });
    expect(await target?.resolve(() => current)).toEqual({ ok: false });
    expect(h.store.resolveCommentV2).not.toHaveBeenCalled();
  });

  it('never falls back to an active sidebar thread for empty, unknown, missing-root, or ambiguous IDs', async () => {
    const h = setup();
    for (const ids of [[], ['missing'], ['root', 'other']]) expect(await h.bridge.resolveTarget(ids)).toBeNull();
    h.rows[2].rawOoxmlId = '0';
    expect(await h.bridge.resolveTarget(['0'])).toBeNull();
    h.setRows([h.rows[1]]);
    expect(await h.bridge.resolveTarget(['reply'])).toBeNull();
    expect(h.store.resolveCommentV2).not.toHaveBeenCalled();
  });

  it.each([
    'resolved',
    'deleted',
    'readOnly',
    'allowResolve',
    'pending',
    'unsupported',
    'viewer',
    'suggester',
    'resolver',
  ])('revalidates %s after the menu opens without mutating any thread', async (change) => {
    const h = setup();
    expect((await h.bridge.resolveTarget(['root']))?.canResolve).toBe(true);
    switch (change) {
      case 'resolved':
        h.rows[0].status = 'resolved';
        break;
      case 'deleted':
        h.setRows(h.rows.slice(1));
        break;
      case 'readOnly':
        h.host.interactionConfig.comments.readOnly = true;
        break;
      case 'allowResolve':
        h.store.getConfig.allowResolve = false;
        break;
      case 'pending':
        Object.assign(h.store, { pendingComment: {} });
        break;
      case 'unsupported':
        h.adapter.getCapabilityState.mockReturnValue({ canWrite: false });
        break;
      case 'viewer':
      case 'suggester':
        h.host.config.role = change;
        break;
      case 'resolver':
        Object.assign(h.host.config, { permissionResolver: () => false });
        break;
    }
    expect(await resolveCurrent(h)).toEqual({ ok: false });
    expect(h.store.resolveCommentV2).not.toHaveBeenCalled();
  });

  it.each(['caret', 'new-menu', 'mount', 'foreground'])(
    'refuses %s retirement while the final catalog read is pending',
    async () => {
      const h = setup();
      await h.bridge.resolveTarget(['root']);
      let finish = () => {};
      const ready = new Promise<void>((resolve) => {
        finish = resolve;
      });
      h.adapter.selectVisibleReviewComments.mockImplementationOnce(async () => {
        await ready;
        return { ok: true, items: h.rows };
      });
      let current = true;
      const action = resolveCurrent(h, () => current);
      current = false;
      finish();
      expect(await action).toEqual({ ok: false });
      expect(h.store.resolveCommentV2).not.toHaveBeenCalled();
    },
  );

  it('honors own/other permissions and the current top-level or deprecated resolver', async () => {
    const h = setup();
    const resolver = vi.fn(({ permission }: { permission: string }) => permission === 'RESOLVE_OWN');
    Object.assign(h.host.config.modules.comments, { permissionResolver: resolver });
    expect((await h.bridge.resolveTarget(['root']))?.canResolve).toBe(true);
    h.rows[0].creatorId = 'other-reviewer';
    expect((await h.bridge.resolveTarget(['root']))?.canResolve).toBe(false);
    Object.assign(h.host.config, { permissionResolver: () => true });
    expect((await h.bridge.resolveTarget(['root']))?.canResolve).toBe(true);
    Object.assign(h.host.config, { permissionResolver: () => false });
    expect(await resolveCurrent(h)).toEqual({ ok: false });
    expect(resolver).toHaveBeenCalledWith(expect.objectContaining({ permission: 'RESOLVE_OTHER' }));
  });

  it('hides resolved and tracked-change pseudo threads and refuses a targeted catalog read retired by replacement', async () => {
    const h = setup();
    h.rows[0].status = 'resolved';
    expect(await h.bridge.resolveTarget(['root'])).toBeNull();
    h.rows[0].status = 'open';
    h.rows[0].trackedChange = true;
    expect(await h.bridge.resolveTarget(['root'])).toBeNull();
    let finish!: () => void;
    const ready = new Promise<void>((resolve) => {
      finish = resolve;
    });
    h.adapter.selectVisibleReviewComments.mockImplementationOnce(async () => {
      await ready;
      return { ok: true, items: h.rows };
    });
    const target = h.bridge.resolveTarget(['root']);
    h.host.activeEditor = { ...h.host.activeEditor };
    finish();
    expect(await target).toBeNull();
  });

  it('keeps the same real-comment ownership policy as the comment header', () => {
    expect(isCommentOwnedByUser({ creatorId: 'reviewer' }, { id: 'reviewer' })).toBe(true);
    expect(
      isCommentOwnedByUser(
        { creatorId: 'other', creatorEmail: 'same@example.test' },
        { id: 'reviewer', email: 'same@example.test' },
      ),
    ).toBe(false);
    expect(isCommentOwnedByUser({ creatorName: ' Reviewer ' }, { name: 'Reviewer' })).toBe(true);
    expect(isCommentOwnedByUser({ creatorName: 'Reviewer', origin: {} }, { name: 'Reviewer' })).toBe(false);
    expect(
      isCommentOwnedByUser({ creatorName: 'Reviewer', importedAuthor: { name: 'Reviewer' } }, { name: 'Reviewer' }),
    ).toBe(false);
  });
});
