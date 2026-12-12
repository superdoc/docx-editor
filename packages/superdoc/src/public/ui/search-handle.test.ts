import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createSearchHandle, SEARCH_REFRESH_DELAY_MS, type SearchCommandState } from './search-handle.js';
import { SUPERDOC_UI_REASONS } from './reasons.js';
import { searchIsPending } from '../../core/internal-search-progress.js';
import type { SearchSnapshot, SelectionTarget, SnapshotSubscribable, Subscribable } from './types.js';

const within: SelectionTarget = {
  kind: 'selection',
  start: { kind: 'text', blockId: 'paragraph', offset: 4 },
  end: { kind: 'text', blockId: 'paragraph', offset: 12 },
};

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function snapshotHandle(sub: Subscribable<SearchSnapshot>): SnapshotSubscribable<SearchSnapshot> {
  return {
    get: () => sub.get(),
    getSnapshot: () => sub.get(),
    observe: (listener) => sub.subscribe(listener),
    subscribe: (listener) => sub.subscribe((snapshot) => listener({ snapshot })),
  };
}

function setup() {
  const env: {
    editSearch: unknown;
    commands: Partial<Record<'find.replace' | 'find.replaceAll', SearchCommandState>>;
    disposed: boolean;
  } = { editSearch: null, commands: {}, disposed: false };
  const resetHooks: Array<() => void> = [];
  const modeHooks: Array<() => void> = [];
  const controller = createSearchHandle({
    editCommandSearch: () => env.editSearch,
    editCommandState: (id) => env.commands[id] ?? null,
    snapshotHandle,
    isDisposed: () => env.disposed,
    onDocumentReset: (hook) => resetHooks.push(hook),
    onDocumentModeChange: (hook) => modeHooks.push(hook),
  });
  const emitted: SearchSnapshot[] = [];
  controller.handle.observe((snapshot) => emitted.push({ ...snapshot }));
  return { env, controller, search: controller.handle, resetHooks, modeHooks, emitted };
}

function editSession(state: Record<string, unknown> = { query: 'a', total: 2, activeMatchIndex: 0, canReplace: true }) {
  let current: Record<string, unknown> | null = null;
  const move = (activeMatchIndex: number) => {
    current = current ? { ...current, activeMatchIndex } : null;
    return current;
  };
  return {
    query: vi.fn((input: { query: string }) => {
      current = input.query === '' ? { query: '', total: 0, activeMatchIndex: -1 } : state;
      return current;
    }),
    getState: vi.fn(() => current),
    next: vi.fn(() => move(1)),
    previous: vi.fn(() => move(0)),
    replace: vi.fn((): unknown => ({ status: 'committed' })),
    replaceAll: vi.fn((): unknown => ({ status: 'committed' })),
    refresh: vi.fn((): unknown => current),
  };
}

function shellSearch(result: (query: string) => unknown) {
  let current: unknown = null;
  return {
    query: vi.fn((input: { query: string }): unknown => {
      const answer = result(input.query);
      if (input.query === '') current = null;
      else if (!(answer instanceof Promise)) current = answer;
      else void answer.then((settled) => (current = settled));
      return answer;
    }),
    getState: vi.fn(() => current),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createSearchHandle', () => {
  it('fails closed when the search facade is unavailable', () => {
    const { search } = setup();
    expect(search.getSnapshot()).toMatchObject({ available: false, reason: SUPERDOC_UI_REASONS.searchUnavailable });
    expect(search.open()).toEqual({ ok: false, reason: SUPERDOC_UI_REASONS.searchUnavailable });
    expect(search.find('a')).toMatchObject({ query: 'a', total: 0, available: false });
    expect(search.next()).toEqual({ ok: false, reason: SUPERDOC_UI_REASONS.searchUnavailable });
    expect(search.replace('b')).toEqual({ ok: false, reason: SUPERDOC_UI_REASONS.searchUnavailable });
  });

  it('drives an edit-command session and releases it on close', () => {
    const { env, search } = setup();
    const editSearch = editSession();
    env.editSearch = editSearch;
    expect(search.find('a', { caseSensitive: true, regex: true })).toMatchObject({
      query: 'a',
      total: 2,
      activeIndex: 0,
      open: true,
      available: true,
      canReplace: true,
      canReplaceAll: true,
      caseSensitive: true,
      regex: true,
    });
    expect(editSearch.query).toHaveBeenCalledWith({
      query: 'a',
      caseSensitive: true,
      includeDeletedText: false,
      regex: true,
    });
    expect(search.next()).toEqual({ ok: true });
    expect(search.getSnapshot().activeIndex).toBe(1);
    expect(search.previous()).toEqual({ ok: true });
    expect(search.getSnapshot().activeIndex).toBe(0);
    search.close();
    expect(editSearch.query).toHaveBeenLastCalledWith({ query: '' });
    expect(search.getSnapshot()).toMatchObject({ open: false, total: 0, available: true, reason: undefined });
  });

  it('passes the scope through the facade and clears it before returning to document-wide search', async () => {
    const { env, search } = setup();
    const match = { query: 'a', total: 1, activeIndex: 0 };
    const editSearch = {
      ...shellSearch(() => match),
      supportsWithin: true,
      next: vi.fn(() => match),
      previous: vi.fn(() => match),
      replace: vi.fn(() => ({ status: 'committed' })),
      replaceAll: vi.fn(() => ({ status: 'committed' })),
    };
    env.editSearch = editSearch;
    env.commands = { 'find.replace': { enabled: true }, 'find.replaceAll': { enabled: true } };

    expect(search.find('a', { within, caseSensitive: true })).toMatchObject({ total: 1, canReplaceAll: true });
    expect(editSearch.query).toHaveBeenCalledExactlyOnceWith({
      query: 'a',
      within,
      caseSensitive: true,
      includeDeletedText: false,
      regex: false,
    });
    expect(search.getSnapshot().total).toBe(1);
    expect(search.next()).toEqual({ ok: true });
    expect(search.previous()).toEqual({ ok: true });
    expect(await search.replace('b')).toEqual({ ok: true });
    expect(await search.replaceAll('b')).toEqual({ ok: true });
    expect(editSearch.next).toHaveBeenCalledOnce();
    expect(editSearch.previous).toHaveBeenCalledOnce();
    expect(editSearch.replace).toHaveBeenCalledExactlyOnceWith({ replacement: 'b' });
    expect(editSearch.replaceAll).toHaveBeenCalledExactlyOnceWith({ replacement: 'b' });

    search.clear();
    expect(editSearch.query).toHaveBeenLastCalledWith({ query: '' });
    expect(search.getSnapshot()).toMatchObject({ total: 0, canReplace: false });
    expect(search.find('a').total).toBe(1);
    expect(editSearch.query).toHaveBeenLastCalledWith({
      query: 'a',
      caseSensitive: false,
      includeDeletedText: false,
      regex: false,
    });
  });

  it('publishes the validated scope on query and refresh and clears it for a new search', async () => {
    vi.useFakeTimers();
    const { env, search, controller, emitted } = setup();
    const captured = { ...within, captureState: 'revision-1' };
    const pending = deferred<unknown>();
    const state = { status: 'ok', query: 'a', total: 1, activeIndex: 0, within };
    env.editSearch = {
      supportsWithin: true,
      query: vi.fn(() => pending.promise),
      getState: vi.fn(() => state),
      refresh: vi.fn(async () => state),
    };
    expect(search.find('a', { within: captured }).within).toEqual(captured);
    pending.resolve(state);
    await pending.promise;
    expect(emitted.at(-1)?.within).toEqual(within);
    expect(search.getSnapshot().within).toEqual(within);
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    await Promise.resolve();
    expect(emitted.at(-1)?.within).toEqual(within);
    search.clear();
    expect(emitted.at(-1)?.within).toBeUndefined();
  });

  it('does not submit or refresh a scoped query when the facade does not advertise scope support', async () => {
    vi.useFakeTimers();
    const { env, search, controller } = setup();
    const editSearch = {
      ...shellSearch(() => ({ query: 'a', total: 5 })),
      refresh: vi.fn(),
      replaceAll: vi.fn(),
    };
    env.editSearch = editSearch;
    env.commands['find.replaceAll'] = { enabled: true };
    search.find('a');

    const unavailable = {
      total: 0,
      available: false,
      canReplace: false,
      canReplaceAll: false,
      reason: SUPERDOC_UI_REASONS.searchUnavailable,
    };
    expect(search.find('a', { within })).toMatchObject(unavailable);
    expect(search.getSnapshot()).toMatchObject(unavailable);
    expect(await search.replaceAll('b')).toEqual({ ok: false, reason: SUPERDOC_UI_REASONS.searchUnavailable });
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(editSearch.query.mock.calls).toEqual([
      [{ query: 'a', caseSensitive: false, includeDeletedText: false, regex: false }],
      [{ query: '' }],
    ]);
    expect(editSearch.refresh).not.toHaveBeenCalled();
    expect(editSearch.replaceAll).not.toHaveBeenCalled();
  });

  it('does not reuse a same-query result for a different scope or for a document-wide search', () => {
    const { env, search } = setup();
    const editSearch = { ...shellSearch(() => ({ query: 'a', total: 0 })), supportsWithin: true };
    env.editSearch = editSearch;
    const otherRange: SelectionTarget = { ...within, start: { kind: 'text', blockId: 'paragraph', offset: 0 } };

    search.find('a');
    search.find('a', { within });
    search.find('a', { within: otherRange });
    search.find('a');

    expect(editSearch.query.mock.calls.map(([input]) => input).filter(({ query }) => query)).toEqual([
      { query: 'a', caseSensitive: false, includeDeletedText: false, regex: false },
      { query: 'a', caseSensitive: false, includeDeletedText: false, regex: false, within },
      { query: 'a', caseSensitive: false, includeDeletedText: false, regex: false, within: otherRange },
      { query: 'a', caseSensitive: false, includeDeletedText: false, regex: false },
    ]);
  });

  it.each([
    { code: 'invalid-scope', reason: SUPERDOC_UI_REASONS.targetUnresolved },
    { code: 'unsupported-scope', reason: SUPERDOC_UI_REASONS.operationUnavailable },
  ])('maps a rejected $code query to $reason without exposing old matches', async ({ code, reason }) => {
    const { env, search, emitted } = setup();
    const pending = deferred<unknown>();
    const editSearch = {
      supportsWithin: true,
      query: vi.fn(() => pending.promise),
      getState: vi.fn(() => ({ query: 'a', total: 9, activeIndex: 0, canReplace: true })),
      replaceAll: vi.fn(),
    };
    env.editSearch = editSearch;
    env.commands = { 'find.replace': { enabled: true }, 'find.replaceAll': { enabled: true } };

    expect(search.find('a', { within })).toMatchObject({ total: 0, canReplace: false });
    expect(search.getSnapshot().total).toBe(0);
    pending.resolve({ queryError: { code } });
    await pending.promise;
    const failed = { total: 0, activeIndex: -1, available: true, canReplace: false, canReplaceAll: false, reason };
    expect(emitted.at(-1)).toMatchObject(failed);
    expect(search.getSnapshot()).toMatchObject(failed);
    expect(await search.replaceAll('b')).toEqual({ ok: false, reason });
    expect(editSearch.query).toHaveBeenCalledOnce();
    expect(editSearch.replaceAll).not.toHaveBeenCalled();
  });

  it('reads a persisted invalid scope from the bridge state', () => {
    const { env, search } = setup();
    const editSearch = {
      supportsWithin: true,
      query: vi.fn(() => ({ query: 'a', total: 1, activeIndex: 0 })),
      getState: vi.fn(() => ({ query: 'a', total: 0, queryError: { code: 'invalid-scope' } })),
    };
    env.editSearch = editSearch;
    env.commands['find.replaceAll'] = { enabled: true };
    expect(search.find('a', { within })).toMatchObject({ total: 0, reason: SUPERDOC_UI_REASONS.targetUnresolved });
    expect(search.getSnapshot()).toMatchObject({
      total: 0,
      canReplaceAll: false,
      reason: SUPERDOC_UI_REASONS.targetUnresolved,
    });
  });

  it('drops an older scoped query that settles after a new scope is active', async () => {
    const { env, search, emitted } = setup();
    const pending = deferred<unknown>();
    const editSearch = { ...shellSearch(() => ({ query: 'a', total: 1, activeIndex: 0 })), supportsWithin: true };
    editSearch.query.mockImplementationOnce(() => pending.promise);
    env.editSearch = editSearch;
    search.find('a', { within });
    const other: SelectionTarget = { ...within, start: { kind: 'text', blockId: 'paragraph', offset: 1 } };
    search.find('a', { within: other });
    const count = emitted.length;
    pending.resolve({ query: 'a', total: 99, activeIndex: 0 });
    await pending.promise;
    expect(emitted).toHaveLength(count);
    expect(search.getSnapshot().total).toBe(1);
  });

  it('withholds replace-all when edit search only admits replacing the current scoped match', () => {
    const { env, search } = setup();
    const match = { query: 'a', total: 1, activeIndex: 0, canReplace: true, canReplaceAll: false };
    const replaceAll = vi.fn();
    env.editSearch = { ...shellSearch(() => match), supportsWithin: true, replaceAll };
    env.commands = {
      'find.replace': { enabled: true },
      'find.replaceAll': { enabled: false, reason: 'search-truncated' },
    };

    expect(search.find('a', { within })).toMatchObject({ canReplace: true, canReplaceAll: false });
    expect(search.getSnapshot()).toMatchObject({ canReplace: true, canReplaceAll: false });
    expect(search.replaceAll('b')).toEqual({ ok: false, reason: SUPERDOC_UI_REASONS.searchTruncated });
    expect(replaceAll).not.toHaveBeenCalled();
  });

  it('invalidates scoped results when a replacement rejects the evaluated revision', async () => {
    const { env, search, emitted } = setup();
    const replaceAll = vi.fn(async () => ({ status: 'receipt-failure', failure: { code: 'REVISION_MISMATCH' } }));
    env.editSearch = {
      ...shellSearch(() => ({ query: 'a', total: 1, activeIndex: 0, canReplace: true })),
      supportsWithin: true,
      replaceAll,
    };
    env.commands['find.replaceAll'] = { enabled: true };
    expect(search.find('a', { within }).total).toBe(1);

    const stale = { ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved };
    expect(await search.replaceAll('b')).toEqual(stale);
    expect(emitted.at(-1)).toMatchObject({ total: 0, canReplaceAll: false, reason: stale.reason });
    expect(search.getSnapshot()).toMatchObject({ total: 0, canReplaceAll: false, reason: stale.reason });
    expect(await search.replaceAll('b')).toEqual(stale);
    expect(replaceAll).toHaveBeenCalledOnce();
  });

  it('keeps scoped results navigable when one replacement fails without invalidating the scope', async () => {
    const { env, search } = setup();
    const replaceAll = vi.fn(async () => ({ status: 'rejected', rejection: { code: 'INVALID_CONTEXT' } }));
    env.editSearch = {
      ...shellSearch(() => ({ query: 'a', total: 2, activeIndex: 0, canReplace: true })),
      supportsWithin: true,
      replaceAll,
    };
    env.commands['find.replaceAll'] = { enabled: true };
    expect(search.find('a', { within }).total).toBe(2);

    const failed = { ok: false, reason: SUPERDOC_UI_REASONS.operationUnavailable };
    expect(await search.replaceAll('b')).toEqual(failed);
    expect(search.getSnapshot()).toMatchObject({ total: 2, canReplaceAll: true, reason: undefined });
    expect(await search.replaceAll('b')).toEqual(failed);
    expect(replaceAll).toHaveBeenCalledTimes(2);
  });

  it('refreshes a scoped query only through edit search and retains an invalidation reason', async () => {
    vi.useFakeTimers();
    const { env, search, controller } = setup();
    const pending = deferred<unknown>();
    const editSearch = {
      ...shellSearch(() => ({ query: 'a', total: 1, activeIndex: 0, canReplace: true })),
      supportsWithin: true,
      refresh: vi.fn(() => pending.promise),
    };
    env.editSearch = editSearch;
    search.find('a', { within, includeTrackedDeletions: true, regex: true });
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);

    expect(editSearch.refresh).toHaveBeenCalledExactlyOnceWith({
      query: 'a',
      caseSensitive: false,
      includeDeletedText: true,
      regex: true,
      within,
    });
    pending.resolve({ status: 'rejected', rejection: { code: 'invalid-scope' } });
    await pending.promise;
    expect(search.getSnapshot()).toMatchObject({
      total: 0,
      canReplace: false,
      reason: SUPERDOC_UI_REASONS.targetUnresolved,
    });
    expect(editSearch.query).toHaveBeenCalledOnce();
  });

  it('waits for a scoped query to settle before refreshing its results', async () => {
    vi.useFakeTimers();
    const { env, search, controller } = setup();
    const pending = deferred<unknown>();
    const match = { query: 'a', total: 1, activeIndex: 0 };
    const editSearch = {
      ...shellSearch(() => pending.promise),
      supportsWithin: true,
      refresh: vi.fn(() => match),
    };
    env.editSearch = editSearch;
    search.find('a', { within });
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(editSearch.refresh).not.toHaveBeenCalled();

    pending.resolve(match);
    await pending.promise;
    expect(search.getSnapshot().total).toBe(1);
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(editSearch.refresh).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ within }));
    expect(editSearch.query).toHaveBeenCalledOnce();
  });

  it('does not replay a scoped query when scoped refresh is absent', () => {
    vi.useFakeTimers();
    const { env, search, controller } = setup();
    const editSearch = {
      ...shellSearch(() => ({ query: 'a', total: 1, activeIndex: 0 })),
      supportsWithin: true,
    };
    env.editSearch = editSearch;
    search.find('a', { within });
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);

    expect(search.getSnapshot()).toMatchObject({
      total: 0,
      canReplace: false,
      reason: SUPERDOC_UI_REASONS.searchUnavailable,
    });
    expect(editSearch.query).toHaveBeenCalledOnce();
  });

  it('keeps a session whose facade reports a query open after close', () => {
    const { env, search } = setup();
    const state = { query: 'still-painted', total: 1 };
    env.editSearch = { query: vi.fn(() => state), getState: vi.fn(() => state) };
    search.find('a');
    search.close();
    expect(search.getSnapshot()).toMatchObject({ query: 'still-painted', open: true });
  });

  it('routes the deprecated search alias through the current find', () => {
    const { search } = setup();
    const find = vi.fn(() => search.getSnapshot());
    search.find = find;
    search.search('x');
    expect(find).toHaveBeenCalledWith('x', undefined);
  });

  it('withholds replace-all from truncated or empty sessions', () => {
    const { env, search } = setup();
    env.editSearch = editSession({ total: 3, canReplace: true, truncated: true });
    expect(search.find('a')).toMatchObject({ canReplace: true, canReplaceAll: false });
    env.editSearch = editSession({ total: 0, canReplace: true });
    expect(search.find('b')).toMatchObject({ canReplace: true, canReplaceAll: false });
  });

  it('reports an invalid pattern without marking search unavailable', () => {
    const { env, search } = setup();
    env.editSearch = editSession({ total: 0, queryError: { code: 'invalid-pattern' } });
    expect(search.find('(')).toMatchObject({ available: true, reason: SUPERDOC_UI_REASONS.searchInvalidPattern });
  });

  it('maps replace outcomes to stable reasons', async () => {
    const { env, search } = setup();
    const editSearch = editSession();
    env.editSearch = editSearch;
    env.commands['find.replace'] = { enabled: true };
    env.commands['find.replaceAll'] = { enabled: true };
    search.find('a');
    const outcomes: Array<[unknown, unknown]> = [
      [{ status: 'committed' }, { ok: true }],
      [
        { status: 'rejected', reason: 'read-only' },
        { ok: false, reason: SUPERDOC_UI_REASONS.documentReadonly },
      ],
      [
        { status: 'rejected', rejection: { code: 'read-only-document' } },
        { ok: false, reason: SUPERDOC_UI_REASONS.documentReadonly },
      ],
      [
        { status: 'rejected', reason: 'truncated' },
        { ok: false, reason: SUPERDOC_UI_REASONS.searchTruncated },
      ],
      [
        { status: 'receipt-failure', failure: { code: 'REVISION_MISMATCH' } },
        { ok: false, reason: SUPERDOC_UI_REASONS.targetUnresolved },
      ],
      [null, { ok: false, reason: SUPERDOC_UI_REASONS.operationUnavailable }],
    ];
    for (const [raw, expected] of outcomes) {
      editSearch.replace.mockReturnValueOnce(raw);
      expect(search.replace('b')).toEqual(expected);
    }
    editSearch.replaceAll.mockReturnValueOnce(Promise.resolve({ status: 'committed' }));
    expect(await search.replaceAll('b')).toEqual({ ok: true });
    const emitted: SearchSnapshot[] = [];
    search.observe((snapshot) => emitted.push({ ...snapshot }));
    editSearch.replaceAll.mockReturnValueOnce(Promise.reject(new Error('boom')));
    expect(await search.replaceAll('b')).toEqual({ ok: false, reason: SUPERDOC_UI_REASONS.searchUnavailable });
    expect(emitted.at(-1)).toMatchObject({ available: false, reason: SUPERDOC_UI_REASONS.searchUnavailable });
  });

  it('publishes nothing from the shell until its own fallback query settles', async () => {
    const { env, search } = setup();
    const pending = deferred<unknown>();
    const editSearch = shellSearch(() => pending.promise);
    env.editSearch = editSearch;
    env.commands['find.replace'] = { enabled: true };
    expect(search.find('new')).toMatchObject({ query: 'new', total: 0, canReplace: false, open: true });
    editSearch.getState.mockReturnValueOnce({ query: 'old', total: 9, activeIndex: 4 });
    expect(search.getSnapshot()).toMatchObject({ query: 'new', total: 0 });
    pending.resolve({ query: 'new', total: 1, activeIndex: 0 });
    await pending.promise;
    await Promise.resolve();
    expect(search.getSnapshot()).toMatchObject({ query: 'new', total: 1, canReplace: true });
  });

  it('tells the built-in Find surface while its latest query is still running', async () => {
    const { env, search } = setup();
    const pending = deferred<unknown>();
    env.editSearch = shellSearch(() => pending.promise);
    expect(searchIsPending(search)).toBe(false);
    search.find('new');
    expect(searchIsPending(search)).toBe(true);
    pending.resolve({ query: 'new', total: 0, activeIndex: -1 });
    await pending.promise;
    await Promise.resolve();
    expect(searchIsPending(search)).toBe(false);
  });

  it('stops reporting a query as running once it rejects', async () => {
    const { env, search } = setup();
    const pending = deferred<unknown>();
    env.editSearch = { query: vi.fn(() => pending.promise), getState: vi.fn(() => null) };
    search.find('new');
    expect(searchIsPending(search)).toBe(true);
    pending.reject(new Error('search failed'));
    await pending.promise.catch(() => {});
    await Promise.resolve();
    expect(searchIsPending(search)).toBe(false);
    expect(search.getSnapshot()).toMatchObject({ available: false, reason: SUPERDOC_UI_REASONS.searchUnavailable });
  });

  it('drops a fallback result that lands after close', async () => {
    const { env, search, emitted } = setup();
    const pending = deferred<unknown>();
    const editSearch = { query: vi.fn((): unknown => pending.promise), getState: vi.fn(() => null) };
    env.editSearch = editSearch;
    search.find('a');
    search.close();
    expect(editSearch.query).toHaveBeenLastCalledWith({ query: '' });
    const count = emitted.length;
    pending.resolve({ query: 'a', total: 5 });
    await pending.promise;
    await Promise.resolve();
    expect(emitted).toHaveLength(count);
    expect(search.getSnapshot()).toMatchObject({ open: false, total: 0 });
  });

  it('resets state and releases the session on a document reset', () => {
    const { env, search, resetHooks } = setup();
    const editSearch = editSession();
    env.editSearch = editSearch;
    search.find('a');
    for (const hook of resetHooks) hook();
    expect(editSearch.query).toHaveBeenLastCalledWith({ query: '' });
    expect(search.getSnapshot()).toMatchObject({ query: '', total: 0, open: false, available: true });
  });

  it('republishes when a mode change alters replace capability', () => {
    const { env, search, modeHooks, emitted } = setup();
    const state: Record<string, unknown> = { query: 'a', total: 1, canReplace: true };
    env.editSearch = editSession(state);
    search.find('a');
    const count = emitted.length;
    for (const hook of modeHooks) hook();
    expect(emitted).toHaveLength(count);
    state.canReplace = false;
    for (const hook of modeHooks) hook();
    expect(emitted).toHaveLength(count + 1);
    expect(emitted.at(-1)).toMatchObject({ canReplace: false });
  });

  it('keeps the settled outcome but suppresses publication when an observer closes mid-replace', async () => {
    const { env, search, emitted } = setup();
    const pending = deferred<unknown>();
    const editSearch = {
      query: vi.fn(() => ({ query: 'a', total: 1, activeIndex: 0 })),
      getState: vi.fn(() => ({ query: 'a', total: 1, activeIndex: 0 })),
      replace: vi.fn((): unknown => pending.promise),
    };
    env.editSearch = editSearch;
    env.commands['find.replace'] = { enabled: true };
    search.find('a');
    let closeOnNextEmit = true;
    search.observe(() => {
      if (!closeOnNextEmit) return;
      closeOnNextEmit = false;
      search.close();
    });
    const replaced = search.replace('b');
    const count = emitted.length;
    pending.resolve({ status: 'committed', total: 0 });
    expect(await replaced).toEqual({ ok: true });
    expect(emitted).toHaveLength(count);
    expect(editSearch.replace).toHaveBeenCalledWith({ replacement: 'b' });
  });

  it('refuses edit-command replace-all with the shell reason', () => {
    const { env, search } = setup();
    env.editSearch = { query: vi.fn(), getState: vi.fn(), replaceAll: vi.fn() };
    env.commands['find.replaceAll'] = { enabled: false, reason: 'search-truncated' };
    expect(search.replaceAll('b')).toEqual({ ok: false, reason: SUPERDOC_UI_REASONS.searchTruncated });
    env.commands['find.replaceAll'] = { enabled: false };
    expect(search.replaceAll('b')).toEqual({ ok: false, reason: SUPERDOC_UI_REASONS.operationUnavailable });
  });

  it('ignores a late navigation result after in-flight requests are invalidated', async () => {
    const { env, search, controller, emitted } = setup();
    const pending = deferred<unknown>();
    env.editSearch = {
      query: vi.fn(() => ({ query: 'a', total: 2, activeIndex: 0 })),
      getState: vi.fn(() => ({ query: 'a', total: 2, activeIndex: 0 })),
      next: vi.fn((): unknown => pending.promise),
    };
    search.find('a');
    expect(search.next()).toEqual({ ok: true });
    controller.invalidateInFlightRequests();
    const count = emitted.length;
    pending.resolve({ query: 'a', total: 2, activeIndex: 1 });
    await pending.promise;
    await Promise.resolve();
    expect(emitted).toHaveLength(count);
  });

  it('refreshes an open session after the delay, and not after stop or disposal', () => {
    vi.useFakeTimers();
    const { env, search, controller } = setup();
    const editSearch = editSession();
    env.editSearch = editSearch;
    search.find('a');
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS - 1);
    expect(editSearch.refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(editSearch.refresh).toHaveBeenCalledOnce();

    controller.scheduleRefresh();
    controller.stopRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(editSearch.refresh).toHaveBeenCalledOnce();

    controller.scheduleRefresh();
    env.disposed = true;
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(editSearch.refresh).toHaveBeenCalledOnce();
  });

  it('keeps enabled replace commands when a refresh answers synchronously', () => {
    vi.useFakeTimers();
    const { env, search, controller, emitted } = setup();
    const state = { query: 'a', total: 2, activeMatchIndex: 0 };
    env.editSearch = { query: vi.fn(() => state), getState: vi.fn(() => state), refresh: vi.fn(() => state) };
    env.commands['find.replace'] = { enabled: true };
    env.commands['find.replaceAll'] = { enabled: true };
    search.find('a');
    const count = emitted.length;
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(emitted.length).toBeGreaterThan(count);
    for (const snapshot of emitted.slice(count)) {
      expect(snapshot).toMatchObject({ total: 2, canReplace: true, canReplaceAll: true });
    }
  });

  it('does not schedule a refresh while no query is open', () => {
    vi.useFakeTimers();
    const { env, controller } = setup();
    const editSearch = editSession();
    env.editSearch = editSearch;
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(editSearch.refresh).not.toHaveBeenCalled();
  });

  it('releases a pending shell refresh when refresh stops', () => {
    vi.useFakeTimers();
    const { env, search, controller } = setup();
    const editSearch = {
      query: vi.fn(() => ({ query: 'a', total: 1, activeIndex: 0 })),
      getState: vi.fn(() => ({ query: 'a', total: 1, activeIndex: 0 })),
      refresh: vi.fn(() => new Promise(() => {})),
    };
    env.editSearch = editSearch;
    search.find('a');
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(editSearch.refresh).toHaveBeenCalledWith({
      query: 'a',
      caseSensitive: false,
      includeDeletedText: false,
      regex: false,
    });
    editSearch.query.mockClear();
    controller.stopRefresh();
    expect(editSearch.query).toHaveBeenCalledExactlyOnceWith({ query: '' });
  });

  it('reports a new find as pending until its result settles', async () => {
    const { env, search, emitted } = setup();
    const pending = deferred<unknown>();
    env.editSearch = shellSearch(() => pending.promise);
    expect(search.find('a')).toMatchObject({ status: 'pending', total: 0 });
    const settled = search.whenSettled();
    pending.resolve({ query: 'a', total: 0, activeIndex: -1 });
    expect(await settled).toMatchObject({ status: 'ready', query: 'a', total: 0 });
    expect(emitted.map((snapshot) => snapshot.status).slice(-2)).toEqual(['pending', 'ready']);
    expect(await search.whenSettled()).toEqual(search.getSnapshot());
  });

  it('settles with the newer search when a find replaces the awaited one', async () => {
    const { env, search } = setup();
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    env.editSearch = shellSearch((query) => (query === 'a' ? first.promise : second.promise));
    search.find('a');
    const settled = search.whenSettled();
    search.find('b');
    first.resolve({ query: 'a', total: 4, activeIndex: 0 });
    await first.promise;
    expect(search.getSnapshot()).toMatchObject({ status: 'pending', query: 'b' });
    second.resolve({ query: 'b', total: 1, activeIndex: 0 });
    expect(await settled).toMatchObject({ status: 'ready', query: 'b', total: 1 });
  });

  it('keeps the previous result as stale while an edit refresh runs', async () => {
    vi.useFakeTimers();
    const { env, search, controller } = setup();
    const refreshed = deferred<unknown>();
    env.editSearch = {
      ...shellSearch(() => ({ query: 'a', total: 2, activeIndex: 0 })),
      refresh: vi.fn(() => refreshed.promise),
    };
    expect(search.find('a')).toMatchObject({ status: 'ready', total: 2 });
    controller.scheduleRefresh();
    expect(search.getSnapshot()).toMatchObject({ status: 'stale', total: 2 });
    let settled: SearchSnapshot | null = null;
    void search.whenSettled().then((snapshot) => (settled = snapshot));
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(search.getSnapshot()).toMatchObject({ status: 'stale', total: 2 });
    await Promise.resolve();
    expect(settled).toBeNull();
    refreshed.resolve({ query: 'a', total: 3, activeIndex: 0 });
    await vi.waitFor(() => expect(settled).toMatchObject({ status: 'ready', total: 3 }));
  });

  it('is stale while navigation or a replacement is in flight', async () => {
    const { env, search } = setup();
    const moved = deferred<unknown>();
    const replaced = deferred<unknown>();
    let state = { query: 'a', total: 2, activeIndex: 0 };
    env.editSearch = {
      query: vi.fn(() => state),
      getState: vi.fn(() => state),
      next: vi.fn(() => moved.promise),
      replace: vi.fn(() => replaced.promise),
    };
    env.commands['find.replace'] = { enabled: true };
    search.find('a');
    expect(search.next()).toEqual({ ok: true });
    expect(search.getSnapshot().status).toBe('stale');
    const afterMove = search.whenSettled();
    state = { ...state, activeIndex: 1 };
    moved.resolve(state);
    expect(await afterMove).toMatchObject({ status: 'ready', activeIndex: 1 });

    const result = search.replace('b');
    expect(search.getSnapshot().status).toBe('stale');
    const afterReplace = search.whenSettled();
    state = { query: 'a', total: 1, activeIndex: 0 };
    replaced.resolve({ status: 'committed', replaced: 1 });
    expect(await result).toEqual({ ok: true, replaced: 1 });
    expect(await afterReplace).toMatchObject({ status: 'ready', total: 1 });
  });

  it('waits for a scoped replacement when the edit refresh fires before it finishes', async () => {
    vi.useFakeTimers();
    const { env, search, controller } = setup();
    const replaced = deferred<unknown>();
    const rebased: SelectionTarget = { ...within, end: { kind: 'text', blockId: 'paragraph', offset: 14 } };
    let state: Record<string, unknown> = { query: 'a', total: 2, activeIndex: 0, within };
    const refresh = vi.fn(() => state);
    env.editSearch = {
      supportsWithin: true,
      query: vi.fn(() => state),
      getState: vi.fn(() => state),
      refresh,
      replaceAll: vi.fn(() => replaced.promise),
    };
    env.commands['find.replaceAll'] = { enabled: true };
    search.find('a', { within });
    const result = search.replaceAll('bb');
    let settled: SearchSnapshot | null = null;
    void search.whenSettled().then((snapshot) => (settled = snapshot));
    controller.scheduleRefresh();
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    await Promise.resolve();
    expect(refresh).not.toHaveBeenCalled();
    expect(settled).toBeNull();
    expect(search.getSnapshot().status).toBe('stale');

    state = { query: 'a', total: 0, activeIndex: -1, within: rebased };
    replaced.resolve({ status: 'committed', replaced: 2 });
    expect(await result).toEqual({ ok: true, replaced: 2 });
    vi.advanceTimersByTime(SEARCH_REFRESH_DELAY_MS);
    expect(refresh).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(settled).toMatchObject({ status: 'ready', total: 0, within: rebased }));
  });

  it('reports how many matches a replacement changed', async () => {
    const { env, search } = setup();
    const editSearch = editSession();
    env.editSearch = editSearch;
    env.commands = { 'find.replace': { enabled: true }, 'find.replaceAll': { enabled: true } };
    search.find('a');
    editSearch.replaceAll.mockReturnValueOnce({ status: 'committed', replaced: 2 });
    expect(search.replaceAll('b')).toEqual({ ok: true, replaced: 2 });
    editSearch.replace.mockReturnValueOnce(Promise.resolve({ status: 'committed', replaced: 0 }));
    expect(await search.replace('a')).toEqual({ ok: true, replaced: 0 });
  });

  it('reports the scope the search session holds after a replacement moves it', async () => {
    const { env, search } = setup();
    const rebased: SelectionTarget = { ...within, end: { kind: 'text', blockId: 'paragraph', offset: 18 } };
    let state: Record<string, unknown> = { query: 'a', total: 2, activeIndex: 0, within };
    env.editSearch = {
      supportsWithin: true,
      query: vi.fn(
        (input: { query: string }) => (state = input.query ? state : { query: '', total: 0, activeIndex: -1 }),
      ),
      getState: vi.fn(() => state),
      replaceAll: vi.fn(async () => {
        state = { query: 'a', total: 0, activeIndex: -1, within: rebased };
        return { status: 'committed', replaced: 2 };
      }),
    };
    env.commands['find.replaceAll'] = { enabled: true };
    expect(search.find('a', { within }).within).toEqual(within);
    expect(await search.replaceAll('abcd')).toEqual({ ok: true, replaced: 2 });
    expect(search.getSnapshot()).toMatchObject({ status: 'ready', total: 0, within: rebased });
    search.clear();
    expect(search.getSnapshot().within).toBeUndefined();
  });

  it('settles a pending wait as unavailable when the controller is disposed', async () => {
    const { env, search, controller } = setup();
    env.editSearch = shellSearch(() => deferred<unknown>().promise);
    search.find('a');
    const settled = search.whenSettled();
    env.disposed = true;
    controller.clearListeners();
    expect(await settled).toMatchObject({ status: 'ready', available: false, total: 0, reason: 'search-unavailable' });
    expect(await search.whenSettled()).toMatchObject({ status: 'ready', reason: 'search-unavailable' });
  });

  it('stops emitting after listeners are cleared', () => {
    const { env, search, controller, emitted } = setup();
    env.editSearch = editSession();
    controller.clearListeners();
    const count = emitted.length;
    search.find('a');
    expect(emitted).toHaveLength(count);
  });
});
