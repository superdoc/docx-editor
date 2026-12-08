import { describe, expect, it, vi } from 'vite-plus/test';

import { createSuperDocUI } from './create-super-doc-ui.js';
import type { SuperDocUI } from './types.js';

function createDeferredSearchHost() {
  const pending: Array<(value: unknown) => void> = [];
  const defer = () =>
    new Promise((resolve) => {
      pending.push(resolve);
    });

  const MATCHES = { total: 3, activeMatchIndex: 0, matches: [{}, {}, {}], canReplace: true };
  const EMPTY = { total: 0, activeMatchIndex: -1, matches: [], canReplace: true };
  let state: Record<string, unknown> = MATCHES;
  const editSearch = {
    query: vi.fn((input: { query?: string } | undefined) => {
      state = input?.query ? MATCHES : EMPTY;
      return state;
    }),
    getState: vi.fn(() => state),
    next: vi.fn(defer),
    previous: vi.fn(defer),
    replace: vi.fn(defer),
    replaceAll: vi.fn(defer),
  };

  const listeners = new Map<string, Set<() => void>>();
  const editCommands = {
    search: editSearch,
    getSnapshot: vi.fn(() => ({
      commands: {
        'find.replace': { enabled: true, supported: true },
        'find.replaceAll': { enabled: true, supported: true },
      },
    })),
  };
  const superdoc: Record<string, unknown> = {
    activeEditor: { id: 'first', editorVersion: 2, editCommands },
    on: (event: string, handler: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
    },
    off: (event: string, handler: () => void) => listeners.get(event)?.delete(handler),
  };

  return {
    superdoc,
    editSearch,
    editorReads: () => ({
      getState: editSearch.getState.mock.calls.length,
      query: editSearch.query.mock.calls.length,
      getSnapshot: editCommands.getSnapshot.mock.calls.length,
    }),
    emit: (event: string) => {
      for (const handler of [...(listeners.get(event) ?? [])]) handler();
    },
    settleAllWithStaleMatches: async () => {
      const stale = {
        total: 99,
        activeMatchIndex: 7,
        matches: Array.from({ length: 99 }, () => ({})),
        status: 'committed',
      };
      for (const resolve of pending.splice(0)) resolve(stale);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

type Continuation = 'next' | 'previous' | 'replace' | 'replaceAll';
const CONTINUATIONS: Continuation[] = ['next', 'previous', 'replace', 'replaceAll'];

function openSession(ui: SuperDocUI): void {
  ui.search.search('clause');
}

const STALE_TOTAL = 99;

function observeTotals(ui: SuperDocUI): () => number[] {
  const totals: number[] = [];
  ui.search.observe((slice) => totals.push(slice.total));
  totals.length = 0;
  return () => totals;
}

function invoke(ui: SuperDocUI, continuation: Continuation): void {
  if (continuation === 'next') void ui.search.next();
  else if (continuation === 'previous') void ui.search.previous();
  else if (continuation === 'replace') void ui.search.replace('x');
  else void ui.search.replaceAll('x');
}

describe.each(['replace', 'replaceAll'] as const)('search.%s() outcome when it settles late', (continuation) => {
  const invalidate = {
    close: (ui: SuperDocUI) => ui.search.close(),
    clear: (ui: SuperDocUI) => ui.search.clear(),
    destroy: (ui: SuperDocUI) => ui.destroy(),
  };

  for (const [label, invalidateSession] of Object.entries(invalidate)) {
    it(`still reports the committed mutation after ${label}()`, async () => {
      const harness = createDeferredSearchHost();
      const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
      openSession(ui);

      const settled = continuation === 'replace' ? ui.search.replace('x') : ui.search.replaceAll('x');
      invalidateSession(ui);

      const emitted = observeTotals(ui);
      await harness.settleAllWithStaleMatches();
      const outcome = await settled;

      expect(outcome).not.toMatchObject({ reason: 'operation-unavailable' });
      expect(outcome.ok).toBe(true);
      expect(emitted()).not.toContain(STALE_TOTAL);
    });
  }
});

describe.each(['replace', 'replaceAll'] as const)('search.%s() with a re-entrant observer', (continuation) => {
  it('does not publish stale matches when an observer clears during the emit', async () => {
    const harness = createDeferredSearchHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    openSession(ui);

    let armed = false;
    let cleared = false;
    ui.search.observe(() => {
      if (!armed || cleared) return;
      cleared = true;
      ui.search.clear();
    });
    armed = true;

    const settled = continuation === 'replace' ? ui.search.replace('x') : ui.search.replaceAll('x');
    expect(cleared).toBe(true);

    const emitted = observeTotals(ui);
    await harness.settleAllWithStaleMatches();
    await settled;

    expect(emitted()).not.toContain(STALE_TOTAL);
    ui.destroy();
  });
});

describe.each(CONTINUATIONS)('search.%s() settling late', (continuation) => {
  it('does not write into a closed session', async () => {
    const harness = createDeferredSearchHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    openSession(ui);
    invoke(ui, continuation);

    ui.search.close();
    expect(ui.search.getSnapshot().total).toBe(0);

    const emitted = observeTotals(ui);
    await harness.settleAllWithStaleMatches();

    expect(emitted()).not.toContain(STALE_TOTAL);
    expect(ui.search.getSnapshot().open).toBe(false);
    ui.destroy();
  });

  it('does not write into a cleared session', async () => {
    const harness = createDeferredSearchHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    openSession(ui);
    invoke(ui, continuation);

    ui.search.clear();
    expect(ui.search.getSnapshot().total).toBe(0);

    const emitted = observeTotals(ui);
    await harness.settleAllWithStaleMatches();

    expect(emitted()).not.toContain(STALE_TOTAL);
    expect(ui.search.getSnapshot().query).toBe('');
    ui.destroy();
  });

  it('does not write into the replacement editor', async () => {
    const harness = createDeferredSearchHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    openSession(ui);
    invoke(ui, continuation);

    harness.superdoc.activeEditor = {
      id: 'second',
      editorVersion: 2,
      editCommands: { search: { query: () => null, getState: () => null } },
    };
    harness.emit('active-editor-change');
    expect(ui.search.getSnapshot().total).toBe(0);

    const emitted = observeTotals(ui);
    await harness.settleAllWithStaleMatches();

    expect(emitted()).not.toContain(STALE_TOTAL);
    ui.destroy();
  });

  it('does not read the old editor when it settles after the controller is destroyed', async () => {
    const harness = createDeferredSearchHost();
    const ui = createSuperDocUI({ superdoc: harness.superdoc as never });
    openSession(ui);
    invoke(ui, continuation);

    ui.destroy();
    const readsAtDestroy = harness.editorReads();

    await harness.settleAllWithStaleMatches();

    expect(harness.editorReads()).toEqual(readsAtDestroy);
  });
});
