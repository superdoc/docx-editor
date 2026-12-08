import { describe, expect, it, vi } from 'vite-plus/test';

import { createSuperDocUI } from './create-super-doc-ui.js';

const MATCHES = { total: 4, activeMatchIndex: 0, matches: [{}, {}, {}, {}], canReplace: true };
const EMPTY = { total: 0, activeMatchIndex: -1, matches: [], canReplace: true };

function createSwappableHost() {
  let state: Record<string, unknown> = EMPTY;
  const editSearch = {
    query: vi.fn((input: { query?: string } | undefined) => {
      state = input?.query ? MATCHES : EMPTY;
      return state;
    }),
    getState: vi.fn(() => state),
  };

  const detachGeometry = vi.fn();
  const observeGeometry = vi.fn((_callback: () => void): (() => void) | undefined => detachGeometry);

  let commentRows = [{ id: 'from-first-document' }];
  const commentsList = vi.fn(async () => ({ items: commentRows }));

  const listeners = new Map<string, Set<(payload?: unknown) => void>>();
  const editor: Record<string, unknown> = {
    id: 'editor-1',
    editorVersion: 2,
    editCommands: { search: editSearch },
    host: { observeGeometry },
    doc: { comments: { list: commentsList } },
  };
  const superdoc: Record<string, unknown> = {
    activeEditor: editor,
    on: (event: string, handler: (payload?: unknown) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
    },
    off: (event: string, handler: (payload?: unknown) => void) => listeners.get(event)?.delete(handler),
  };

  return {
    superdoc,
    editor,
    observeGeometry,
    detachGeometry,
    commentsList,
    emit: (event: string, payload?: unknown) => {
      for (const handler of [...(listeners.get(event) ?? [])]) handler(payload);
    },
    replaceDocument: () => {
      state = EMPTY;
      editSearch.query.mockClear();
      commentRows = [{ id: 'from-second-document' }];
    },
  };
}

describe('document-replaced', () => {
  it('clears search state left over from the replaced document', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });

    ui.search.search('clause');
    expect(ui.search.getSnapshot().total).toBe(4);

    harness.replaceDocument();
    harness.emit('document-replaced', { editor: harness.editor });

    expect(ui.search.getSnapshot().total).toBe(0);
    expect(ui.search.getSnapshot().open).toBe(false);
    ui.destroy();
  });

  it('leaves host-scoped geometry subscriptions attached', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    ui.viewport.observe(() => {});
    const boundBefore = harness.observeGeometry.mock.calls.length;

    harness.replaceDocument();
    harness.emit('document-replaced', { editor: harness.editor });

    expect(harness.detachGeometry).not.toHaveBeenCalled();
    expect(harness.observeGeometry.mock.calls.length).toBe(boundBefore);
    ui.destroy();
  });

  it('does not reset search when only the document mode changes', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });

    ui.search.search('clause');
    expect(ui.search.getSnapshot().total).toBe(4);

    harness.emit('document-mode-change');

    expect(ui.search.getSnapshot().total).toBe(4);
    expect(ui.search.getSnapshot().open).toBe(true);
    ui.destroy();
  });

  it('invalidates the async read caches, not just search', async () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });

    const settle = async () => {
      for (let i = 0; i < 25; i += 1) {
        ui.comments.getSnapshot();
        await Promise.resolve();
      }
    };

    ui.comments.observe(() => {});
    await settle();
    const before = harness.commentsList.mock.calls.length;
    expect(before).toBeGreaterThan(0);

    harness.replaceDocument();
    harness.emit('document-replaced', { editor: harness.editor });
    await settle();

    expect(harness.commentsList.mock.calls.length).toBeGreaterThan(before);
    ui.destroy();
  });

  it('stops publishing the replaced document rows, not just re-requesting them', async () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });

    const settle = async () => {
      for (let i = 0; i < 25; i += 1) {
        ui.comments.getSnapshot();
        await Promise.resolve();
      }
    };

    ui.comments.observe(() => {});
    await settle();
    expect(ui.comments.getSnapshot().items.map((item) => item.id)).toEqual(['from-first-document']);

    harness.replaceDocument();
    harness.emit('document-replaced', { editor: harness.editor });

    expect(ui.comments.getSnapshot().items.map((item) => item.id)).not.toContain('from-first-document');

    await settle();
    expect(ui.comments.getSnapshot().items.map((item) => item.id)).toEqual(['from-second-document']);
    ui.destroy();
  });

  it('retries a geometry bind that threw, rather than treating it as live', () => {
    const harness = createSwappableHost();
    let failNext = true;
    harness.observeGeometry.mockImplementation(() => {
      if (failNext) throw new Error('host refused the subscription');
      return harness.detachGeometry;
    });
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    ui.viewport.observe(() => {});
    const attempts = harness.observeGeometry.mock.calls.length;
    expect(attempts).toBeGreaterThan(0);

    failNext = false;
    harness.superdoc.activeEditor = {
      id: 'editor-1-refreshed',
      editorVersion: 2,
      editCommands: (harness.editor as { editCommands: unknown }).editCommands,
      host: (harness.editor as { host: unknown }).host,
    };
    harness.emit('active-editor-change');

    expect(harness.observeGeometry.mock.calls.length).toBeGreaterThan(attempts);
    ui.destroy();
  });

  it('treats a subscription with no unsubscribe function as live', () => {
    const harness = createSwappableHost();
    harness.observeGeometry.mockImplementation(() => undefined);
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    ui.viewport.observe(() => {});
    const boundOnce = harness.observeGeometry.mock.calls.length;

    harness.superdoc.activeEditor = {
      id: 'editor-1-refreshed',
      editorVersion: 2,
      editCommands: (harness.editor as { editCommands: unknown }).editCommands,
      host: (harness.editor as { host: unknown }).host,
    };
    harness.emit('active-editor-change');

    expect(harness.observeGeometry.mock.calls.length).toBe(boundOnce);
    ui.destroy();
  });

  it('clears binding state on detach even with no unsubscribe function', () => {
    const harness = createSwappableHost();
    harness.observeGeometry.mockImplementation(() => undefined);
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    ui.viewport.observe(() => {});
    const originalHost = (harness.editor as { host: unknown }).host;
    const boundOnce = harness.observeGeometry.mock.calls.length;

    harness.superdoc.activeEditor = { id: 'no-geometry', editorVersion: 2, editCommands: {}, host: {} };
    harness.emit('active-editor-change');

    harness.superdoc.activeEditor = {
      id: 'editor-1-again',
      editorVersion: 2,
      editCommands: (harness.editor as { editCommands: unknown }).editCommands,
      host: originalHost,
    };
    harness.emit('active-editor-change');

    expect(harness.observeGeometry.mock.calls.length).toBeGreaterThan(boundOnce);
    ui.destroy();
  });

  it('releases geometry once a hostless moment proves permanent', async () => {
    const harness = createSwappableHost();
    const callbacks = new Set<() => void>();
    harness.observeGeometry.mockImplementation((cb: () => void) => {
      callbacks.add(cb);
      return () => {
        callbacks.delete(cb);
        harness.detachGeometry();
      };
    });
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    let fired = 0;
    ui.viewport.observe(() => {
      fired += 1;
    });

    harness.superdoc.activeEditor = null;
    harness.emit('active-editor-change');
    await Promise.resolve();
    await Promise.resolve();

    expect(harness.detachGeometry).toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 20));
    fired = 0;

    callbacks.forEach((cb) => cb());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fired).toBe(0);
    ui.destroy();
  });

  it('detaches geometry subscriptions on destroy', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    ui.viewport.observe(() => {});
    expect(harness.detachGeometry).not.toHaveBeenCalled();

    ui.destroy();

    expect(harness.detachGeometry).toHaveBeenCalled();
  });

  it('keeps the geometry subscription through the transient null of a V2 refresh', async () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    ui.viewport.observe(() => {});
    const boundOnce = harness.observeGeometry.mock.calls.length;
    const survivingHost = (harness.editor as { host: unknown }).host;

    harness.superdoc.activeEditor = null;
    harness.emit('active-editor-change');
    harness.superdoc.activeEditor = {
      id: 'editor-1-refreshed',
      editorVersion: 2,
      editCommands: (harness.editor as { editCommands: unknown }).editCommands,
      host: survivingHost,
    };
    harness.emit('active-editor-change');

    await Promise.resolve();
    await Promise.resolve();

    expect(harness.detachGeometry).not.toHaveBeenCalled();
    expect(harness.observeGeometry.mock.calls.length).toBe(boundOnce);
    ui.destroy();
  });

  it('keeps the geometry subscription across a facade refresh over the same host', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    ui.viewport.observe(() => {});
    const boundOnce = harness.observeGeometry.mock.calls.length;
    expect(boundOnce).toBe(1);

    harness.superdoc.activeEditor = {
      id: 'editor-1-refreshed',
      editorVersion: 2,
      editCommands: (harness.editor as { editCommands: unknown }).editCommands,
      host: (harness.editor as { host: unknown }).host,
    };
    harness.emit('active-editor-change');

    expect(harness.detachGeometry).not.toHaveBeenCalled();
    expect(harness.observeGeometry.mock.calls.length).toBe(boundOnce);
    ui.destroy();
  });

  it('resets across a V2 facade refresh, where the editor object no longer matches', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    const capturedEditor = harness.editor;
    const survivingHost = (harness.editor as { host: unknown }).host;

    ui.search.search('clause');
    expect(ui.search.getSnapshot().total).toBe(4);

    harness.superdoc.activeEditor = {
      id: 'editor-1-refreshed',
      editorVersion: 2,
      editCommands: (capturedEditor as { editCommands: unknown }).editCommands,
      host: survivingHost,
    };
    harness.replaceDocument();
    harness.emit('document-replaced', { editor: capturedEditor, host: survivingHost });

    expect(ui.search.getSnapshot().total).toBe(0);
    expect(ui.search.getSnapshot().open).toBe(false);
    ui.destroy();
  });

  it('ignores a replacement whose editor and host are both unrelated', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });

    ui.search.search('clause');
    expect(ui.search.getSnapshot().total).toBe(4);

    harness.emit('document-replaced', { editor: { id: 'other' }, host: { id: 'other-host' } });

    expect(ui.search.getSnapshot().total).toBe(4);
    expect(ui.search.getSnapshot().open).toBe(true);
    ui.destroy();
  });

  it('ignores a replacement that completed for a different editor', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });

    ui.search.search('clause');
    expect(ui.search.getSnapshot().total).toBe(4);

    harness.emit('document-replaced', { editor: { id: 'a-different-editor' } });

    expect(ui.search.getSnapshot().total).toBe(4);
    expect(ui.search.getSnapshot().open).toBe(true);
    ui.destroy();
  });

  it('ignores an event that names no editor at all', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });

    ui.search.search('clause');
    expect(ui.search.getSnapshot().total).toBe(4);

    harness.emit('document-replaced');
    harness.emit('document-replaced', {});
    harness.emit('document-replaced', { editor: null });

    expect(ui.search.getSnapshot().total).toBe(4);
    expect(ui.search.getSnapshot().open).toBe(true);
    ui.destroy();
  });

  it('still resets both scopes when the active editor changes', () => {
    const harness = createSwappableHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    ui.viewport.observe(() => {});
    ui.search.search('clause');

    harness.superdoc.activeEditor = {
      id: 'editor-2',
      editorVersion: 2,
      editCommands: { search: { query: () => null, getState: () => null } },
      host: { observeGeometry: harness.observeGeometry },
    };
    harness.emit('active-editor-change');

    expect(ui.search.getSnapshot().total).toBe(0);
    expect(harness.detachGeometry).toHaveBeenCalled();
    ui.destroy();
  });
});
