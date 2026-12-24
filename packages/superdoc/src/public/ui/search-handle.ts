import { isFiniteNumber } from '../../helpers/is-finite-number.js';
import { isObjectRecord, isPlainObject } from '../../helpers/object-guards.js';
import { hostMethod, isPromiseLike, safeCall } from './command-results.js';
import { SUPERDOC_UI_REASONS } from './reasons.js';
import type {
  SearchController,
  SearchQueryOptions,
  SearchReplaceResult,
  SearchSnapshot,
  SelectionTarget,
  SliceStatus,
  SnapshotSubscribable,
  Subscribable,
  WorkflowActionResult,
} from './types.js';

type SearchFacade = Record<string, unknown>;

export type SearchCommandId = 'find.replace' | 'find.replaceAll';

export interface SearchCommandState {
  enabled?: unknown;
  reason?: unknown;
}

export interface SearchHandleDeps {
  editCommandSearch: () => unknown;
  editCommandState: (commandId: SearchCommandId) => SearchCommandState | null;
  snapshotHandle: (sub: Subscribable<SearchSnapshot>) => SnapshotSubscribable<SearchSnapshot>;
  isDisposed: () => boolean;
  onDocumentReset: (hook: () => void) => void;
  onDocumentModeChange: (hook: () => void) => void;
}

export interface SearchHandleController {
  handle: SearchController;
  scheduleRefresh: () => void;
  stopRefresh: () => void;
  clearListeners: () => void;
  invalidateInFlightRequests: () => void;
}

interface NormalizedSearchResult {
  query?: string;
  total: number;
  activeIndex: number;
  canReplace: boolean;
  canReplaceAll: boolean;
  includeDeletedText?: boolean;
  includeTrackedDeletions?: boolean;
  regex?: boolean;
  within?: SelectionTarget;
  reason?: SearchSnapshot['reason'];
}

type ScopedSearchSession = { within: SelectionTarget; editSearch: SearchFacade | null; refreshQueued: boolean };

export const SEARCH_REFRESH_DELAY_MS = 120;

const NO_SEARCH_MATCHES = { total: 0, activeIndex: -1, canReplace: false, canReplaceAll: false };

const SEARCH_UNAVAILABLE_SLICE: SearchSnapshot = {
  ...NO_SEARCH_MATCHES,
  query: '',
  open: false,
  available: false,
  caseSensitive: false,
  includeTrackedDeletions: false,
  includeDeletedText: false,
  regex: false,
  status: 'ready',
  reason: SUPERDOC_UI_REASONS.searchUnavailable,
};

const isSelectionTarget = (value: unknown): value is SelectionTarget =>
  isObjectRecord(value) && value.kind === 'selection';

function canQueryEditSearch(search: SearchFacade | null): search is SearchFacade {
  return typeof search?.query === 'function' && typeof search.getState === 'function';
}

function readScopeFailure(value: unknown): SearchSnapshot['reason'] {
  if (hasCode(value, 'invalid-scope')) return SUPERDOC_UI_REASONS.targetUnresolved;
  if (hasCode(value, 'unsupported-scope')) return SUPERDOC_UI_REASONS.operationUnavailable;
  return undefined;
}

function readActiveIndex(record: SearchFacade): number {
  if (typeof record.activeMatchIndex === 'number') return record.activeMatchIndex;
  if (typeof record.activeIndex === 'number') return record.activeIndex;
  return -1;
}

function normalizeSearchResult(
  result: unknown,
  fallbackCanReplace = false,
  fallbackCanReplaceAll = fallbackCanReplace,
  includeOptions = true,
): NormalizedSearchResult | null {
  const record = isObjectRecord(result) ? result : null;
  if (!record) return null;
  const rejection = record.status === 'rejected' ? record.rejection : null;
  const scopeFailure = readScopeFailure(record.queryError) ?? readScopeFailure(rejection);
  if (scopeFailure) return { ...NO_SEARCH_MATCHES, reason: scopeFailure };
  const reason =
    hasCode(record.queryError, 'invalid-pattern') || hasCode(rejection, 'invalid-pattern')
      ? SUPERDOC_UI_REASONS.searchInvalidPattern
      : undefined;
  const matches = Array.isArray(record.matches) ? record.matches : [];
  const total = isFiniteNumber(record.total) ? record.total : matches.length;
  const activeIndex = readActiveIndex(record);
  const canReplace = record.canReplace === true || fallbackCanReplace;
  const includeDeletedText =
    includeOptions && typeof record.includeDeletedText === 'boolean' ? record.includeDeletedText : undefined;
  return {
    ...(typeof record.query === 'string' ? { query: record.query } : {}),
    total,
    activeIndex,
    canReplace,
    canReplaceAll:
      canReplace &&
      total > 0 &&
      record.truncated !== true &&
      (typeof record.canReplaceAll === 'boolean'
        ? record.canReplaceAll
        : record.canReplace === true || fallbackCanReplaceAll),
    ...(includeDeletedText !== undefined ? { includeDeletedText, includeTrackedDeletions: includeDeletedText } : {}),
    ...(includeOptions && record.regex === true ? { regex: true } : {}),
    ...(isSelectionTarget(record.within) ? { within: record.within } : {}),
    reason,
  };
}

function hasCode(value: unknown, code: string): boolean {
  return isObjectRecord(value) && value.code === code;
}

function readReplaceScopeFailure(result: unknown): SearchSnapshot['reason'] {
  const record = isObjectRecord(result) ? result : null;
  if (record?.status === 'rejected') return readScopeFailure(record.rejection);
  if (record?.status === 'receipt-failure' && hasCode(record.failure, 'REVISION_MISMATCH')) {
    return SUPERDOC_UI_REASONS.targetUnresolved;
  }
  return undefined;
}

function searchFailure(reason: NonNullable<SearchSnapshot['reason']>): WorkflowActionResult {
  return { ok: false, reason };
}

function mapReplaceResult(result: unknown): SearchReplaceResult {
  const record = isObjectRecord(result) ? result : null;
  if (record?.status === 'committed')
    return isFiniteNumber(record.replaced) ? { ok: true, replaced: record.replaced } : { ok: true };
  const scopeFailure = readReplaceScopeFailure(result);
  if (scopeFailure) return searchFailure(scopeFailure);
  if (record?.status === 'rejected') {
    const { reason, rejection } = record;
    if (reason === 'read-only' || hasCode(rejection, 'read-only-document')) {
      return searchFailure(SUPERDOC_UI_REASONS.documentReadonly);
    }
    if (reason === 'truncated') return searchFailure(SUPERDOC_UI_REASONS.searchTruncated);
  }
  return searchFailure(SUPERDOC_UI_REASONS.operationUnavailable);
}

function callSearch(search: SearchFacade | null, method: string, ...args: unknown[]): unknown {
  return safeCall<unknown>(() => hostMethod(search, method)?.(...args), null);
}

function clearEditSearch(search: SearchFacade | null): void {
  hostMethod(search, 'query')?.({ query: '' });
}

export function createSearchHandle(deps: SearchHandleDeps): SearchHandleController {
  let searchState: SearchSnapshot = { ...SEARCH_UNAVAILABLE_SLICE };
  let scopedSession: ScopedSearchSession | null = null;
  const searchListeners = new Set<(slice: SearchSnapshot) => void>();
  const settleWaiters = new Set<(slice: SearchSnapshot) => void>();
  const resolveSettleWaiters = (snapshot: SearchSnapshot): void => {
    const waiters = [...settleWaiters];
    settleWaiters.clear();
    for (const resolve of waiters) resolve(snapshot);
  };
  const disposedSnapshot = (): SearchSnapshot => ({
    ...searchState,
    ...NO_SEARCH_MATCHES,
    available: false,
    status: 'ready',
    reason: SUPERDOC_UI_REASONS.searchUnavailable,
  });

  const getEditCommandSearch = (): SearchFacade | null => {
    const search = deps.editCommandSearch();
    return isPlainObject(search) ? search : null;
  };
  const getSessionEditSearch = (): SearchFacade | null => {
    const search = getEditCommandSearch();
    if (!scopedSession) return search;
    return search === scopedSession.editSearch && search?.supportsWithin === true ? search : null;
  };
  const scopedActionFailure = (): WorkflowActionResult | undefined =>
    scopedSession && searchState.reason ? searchFailure(searchState.reason) : undefined;
  const searchIsAvailable = (): boolean => canQueryEditSearch(getSessionEditSearch());
  const emitSearch = (): void => {
    searchState = { ...searchState, status: readStatus() };
    for (const listener of [...searchListeners]) safeCall(() => listener(searchState), undefined);
    if (searchState.status === 'ready') resolveSettleWaiters(searchState);
  };
  const publishStatus = (): void => {
    if (readStatus() !== searchState.status) emitSearch();
  };
  const setSearchState = (patch: Partial<SearchSnapshot>): SearchSnapshot => {
    searchState = { ...searchState, ...patch };
    const includeTrackedDeletions = patch.includeTrackedDeletions ?? patch.includeDeletedText;
    if (includeTrackedDeletions !== undefined) {
      searchState.includeTrackedDeletions = includeTrackedDeletions;
      searchState.includeDeletedText = includeTrackedDeletions;
    }
    emitSearch();
    return searchState;
  };

  let searchRequestGeneration = 0;
  let pendingFallbackGeneration: number | null = null;
  let completedFallbackSearch: SearchFacade | null = null;
  let shellFallbackOutstanding = false;
  let searchRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  let releaseActiveSearchSession: (() => void) | null = null;
  let releaseRefreshShellSearch: (() => void) | null = null;
  let busy = 0;
  let busyGeneration = 0;
  let refreshAfterBusy = false;
  let pendingStatus: SliceStatus = 'pending';
  const startBusy = (): (() => void) => {
    if (busyGeneration !== searchRequestGeneration) busy = 0;
    const generation = (busyGeneration = searchRequestGeneration);
    busy++;
    return () => {
      if (generation !== busyGeneration || --busy || !refreshAfterBusy) return;
      refreshAfterBusy = false;
      scheduleRefresh();
    };
  };

  const cancelRefreshShellSearch = (): void => {
    const release = releaseRefreshShellSearch;
    releaseRefreshShellSearch = null;
    safeCall<unknown>(release ?? undefined, null);
  };

  const releaseSearchSession = (): void => {
    const release = releaseActiveSearchSession;
    releaseActiveSearchSession = null;
    safeCall<unknown>(release ?? undefined, null);
  };

  const cancelOutstandingShellFallback = (): void => {
    if (!shellFallbackOutstanding) return;
    shellFallbackOutstanding = false;
    const editSearch = getEditCommandSearch();
    if (editSearch && typeof editSearch.query === 'function') {
      safeCall<unknown>(() => clearEditSearch(editSearch), null);
    }
  };

  const hasPendingQuery = (): boolean => pendingFallbackGeneration === searchRequestGeneration;
  const readStatus = (): SliceStatus =>
    searchState.reason
      ? 'ready'
      : hasPendingQuery()
        ? pendingStatus
        : (busy && busyGeneration === searchRequestGeneration) ||
            (searchRefreshTimer !== null && searchState.open && searchState.query)
          ? 'stale'
          : 'ready';
  const readReplaceCapability = (commandId: SearchCommandId): boolean =>
    !hasPendingQuery() && deps.editCommandState(commandId)?.enabled === true;

  const normalizeEditSearchResult = (result: unknown, includeOptions?: boolean): NormalizedSearchResult | null =>
    normalizeSearchResult(
      result,
      readReplaceCapability('find.replace'),
      readReplaceCapability('find.replaceAll'),
      includeOptions,
    );
  const emptyResult = { ...NO_SEARCH_MATCHES, reason: undefined };
  const applyEditCommandSearchResult = (result: unknown): void => {
    const normalized: NormalizedSearchResult = normalizeEditSearchResult(result) ?? emptyResult;
    if (scopedSession && normalized.within) scopedSession.within = normalized.within;
    setSearchState(normalized);
  };
  const markSearchUnavailable = (): void => {
    setSearchState({
      ...(scopedSession ? NO_SEARCH_MATCHES : {}),
      available: false,
      reason: SUPERDOC_UI_REASONS.searchUnavailable,
    });
  };
  const applyEditCommandQueryResult = (result: unknown): void => {
    if (scopedSession && !isObjectRecord(result)) {
      markSearchUnavailable();
      return;
    }
    if (scopedSession?.refreshQueued) {
      scopedSession.refreshQueued = false;
      scheduleRefresh();
    }
    if (
      !scopedSession &&
      isObjectRecord(result) &&
      result.status === 'ok' &&
      result.total === 0 &&
      result.canReplace === undefined &&
      result.query === searchState.query
    ) {
      const session = callSearch(getSessionEditSearch(), 'getState');
      if (
        isObjectRecord(session) &&
        session.query === result.query &&
        session.total === 0 &&
        session.canReplace === true
      ) {
        applyEditCommandSearchResult({ ...result, canReplace: true });
        return;
      }
    }
    applyEditCommandSearchResult(result);
  };

  const watchEditSearchQuery = (
    result: unknown,
    generation: number,
    applyResult: (result: unknown) => void,
  ): boolean => {
    if (!isPromiseLike(result)) {
      applyResult(result);
      return false;
    }
    shellFallbackOutstanding = !scopedSession;
    void Promise.resolve(result).then(
      (resolved) => {
        if (generation !== searchRequestGeneration) return;
        shellFallbackOutstanding = false;
        applyResult(resolved);
      },
      () => {
        if (generation !== searchRequestGeneration) return;
        shellFallbackOutstanding = false;
        markSearchUnavailable();
      },
    );
    return true;
  };

  const syncSearchState = (): SearchSnapshot => {
    if (scopedSession && (hasPendingQuery() || searchState.reason)) return searchState;
    const search = getSessionEditSearch();
    if (typeof search?.getState === 'function') {
      const snapshot = normalizeEditSearchResult(callSearch(search, 'getState'), false);
      if (hasPendingQuery()) return searchState;
      if (snapshot) {
        if (scopedSession && snapshot.within) scopedSession.within = snapshot.within;
        searchState = {
          ...searchState,
          ...snapshot,
          available: true,
          open: searchState.open || Boolean(snapshot.query),
        };
        return searchState;
      }
    }
    if (scopedSession) {
      searchState = {
        ...searchState,
        ...NO_SEARCH_MATCHES,
        available: false,
        reason: SUPERDOC_UI_REASONS.searchUnavailable,
      };
      return searchState;
    }
    searchState = {
      ...SEARCH_UNAVAILABLE_SLICE,
      query: searchState.query,
      caseSensitive: searchState.caseSensitive,
      includeTrackedDeletions: searchState.includeTrackedDeletions,
      includeDeletedText: searchState.includeDeletedText,
    };
    return searchState;
  };

  const resetForDocumentChange = (): void => {
    scopedSession = null;
    completedFallbackSearch = null;
    searchRequestGeneration += 1;
    pendingFallbackGeneration = null;
    shellFallbackOutstanding = false;
    cancelRefreshShellSearch();
    releaseSearchSession();
    const available = searchIsAvailable();
    searchState = {
      ...SEARCH_UNAVAILABLE_SLICE,
      available,
      reason: available ? undefined : SUPERDOC_UI_REASONS.searchUnavailable,
    };
    emitSearch();
  };
  deps.onDocumentReset(resetForDocumentChange);

  const republishReplaceCapabilityOnModeChange = (): void => {
    if (hasPendingQuery()) return;
    const before = searchState;
    const after = syncSearchState();
    if (
      after.canReplace !== before.canReplace ||
      after.canReplaceAll !== before.canReplaceAll ||
      after.available !== before.available ||
      after.reason !== before.reason
    ) {
      emitSearch();
    }
  };
  deps.onDocumentModeChange(republishReplaceCapabilityOnModeChange);

  const syncAndEmitSearch = (): void => {
    syncSearchState();
    emitSearch();
  };

  const publishEditCommandReplacement = (result: unknown): void => {
    const scopeFailure = scopedSession ? readReplaceScopeFailure(result) : undefined;
    if (scopeFailure) {
      setSearchState({ ...NO_SEARCH_MATCHES, reason: scopeFailure });
    } else {
      syncAndEmitSearch();
    }
  };

  const settleReplacement = (result: unknown): SearchReplaceResult | Promise<SearchReplaceResult> => {
    if (!isPromiseLike(result)) {
      publishEditCommandReplacement(result);
      return mapReplaceResult(result);
    }
    const generation = searchRequestGeneration;
    const done = startBusy();
    syncAndEmitSearch();
    const isCurrent = () => generation === searchRequestGeneration;
    return Promise.resolve(result).then(
      (resolved) => {
        const outcome = mapReplaceResult(resolved);
        if (isCurrent() && !scopedSession) applyEditCommandSearchResult(resolved);
        done();
        if (isCurrent()) publishEditCommandReplacement(resolved);
        return outcome;
      },
      () => {
        done();
        if (isCurrent()) markSearchUnavailable();
        return searchFailure(SUPERDOC_UI_REASONS.searchUnavailable);
      },
    );
  };

  const navigate = (direction: 'next' | 'previous'): WorkflowActionResult => {
    const failure = scopedActionFailure();
    if (failure) return failure;
    if (scopedSession && hasPendingQuery()) return searchFailure(SUPERDOC_UI_REASONS.operationUnavailable);
    const editSearch = getSessionEditSearch();
    if (typeof editSearch?.[direction] !== 'function' || typeof editSearch.getState !== 'function') {
      return searchFailure(SUPERDOC_UI_REASONS.searchUnavailable);
    }
    if (searchState.total === 0) return searchFailure(SUPERDOC_UI_REASONS.operationUnavailable);
    const result = callSearch(editSearch, direction);
    const sessionGeneration = searchRequestGeneration;
    if (isPromiseLike(result)) {
      const done = startBusy();
      void Promise.resolve(result).then(
        (resolved) => {
          done();
          if (sessionGeneration === searchRequestGeneration) applyEditCommandSearchResult(resolved);
        },
        () => {
          done();
          if (sessionGeneration === searchRequestGeneration) markSearchUnavailable();
        },
      );
    } else {
      applyEditCommandSearchResult(result);
    }
    if (sessionGeneration === searchRequestGeneration && (!scopedSession || !searchState.reason)) {
      applyEditCommandSearchResult(callSearch(editSearch, 'getState'));
    }
    return { ok: true };
  };

  const replaceMatches = (replacement: string, all: boolean): SearchReplaceResult | Promise<SearchReplaceResult> => {
    const failure = scopedActionFailure();
    if (failure) return failure;
    const text = typeof replacement === 'string' ? replacement : '';
    const editSearch = getSessionEditSearch();
    const method = all ? 'replaceAll' : 'replace';
    if (typeof editSearch?.[method] !== 'function' || typeof editSearch.getState !== 'function') {
      return searchFailure(SUPERDOC_UI_REASONS.searchUnavailable);
    }
    const commandId = all ? 'find.replaceAll' : 'find.replace';
    if (!readReplaceCapability(commandId)) {
      const truncated = all && deps.editCommandState(commandId)?.reason === 'search-truncated';
      return {
        ok: false,
        reason: truncated ? SUPERDOC_UI_REASONS.searchTruncated : SUPERDOC_UI_REASONS.operationUnavailable,
      };
    }
    return settleReplacement(callSearch(editSearch, method, { replacement: text }));
  };

  const searchSnap = deps.snapshotHandle({
    get: () => syncSearchState(),
    subscribe: (listener) => {
      searchListeners.add(listener);
      return () => searchListeners.delete(listener);
    },
  });

  const handle: SearchController = {
    get: searchSnap.get,
    getSnapshot: searchSnap.getSnapshot,
    subscribe: searchSnap.subscribe,
    observe: searchSnap.observe,
    open: (): WorkflowActionResult => {
      if (!searchIsAvailable()) {
        setSearchState({ available: false, open: false, reason: SUPERDOC_UI_REASONS.searchUnavailable });
        return searchFailure(SUPERDOC_UI_REASONS.searchUnavailable);
      }
      setSearchState({ available: true, open: true, ...(scopedSession ? {} : { reason: undefined }) });
      return { ok: true };
    },
    close: (): void => {
      completedFallbackSearch = null;
      searchRequestGeneration += 1;
      cancelRefreshShellSearch();
      if (releaseActiveSearchSession || scopedSession) {
        releaseSearchSession();
      } else {
        safeCall<unknown>(() => clearEditSearch(getEditCommandSearch()), null);
      }
      scopedSession = null;
      searchState = { ...SEARCH_UNAVAILABLE_SLICE, available: searchIsAvailable(), reason: undefined };
      if (!searchState.available) searchState.reason = SUPERDOC_UI_REASONS.searchUnavailable;
      emitSearch();
    },
    find: (query: string, options?: SearchQueryOptions): SearchSnapshot => {
      const within = options?.within;
      const editSearch = getEditCommandSearch();
      const querySearch = within === undefined || editSearch?.supportsWithin === true ? editSearch : null;
      const caseSensitive = Boolean(options?.caseSensitive);
      const includeDeletedText = (options?.includeTrackedDeletions ?? options?.includeDeletedText) === true;
      const regex = options?.regex === true;
      const queryInput = { query, caseSensitive, includeDeletedText, regex, within };
      if (
        within === undefined &&
        !scopedSession &&
        completedFallbackSearch !== null &&
        completedFallbackSearch === querySearch &&
        !hasPendingQuery() &&
        searchRefreshTimer === null &&
        searchState.open &&
        searchState.available &&
        !searchState.reason &&
        searchState.query === query &&
        searchState.caseSensitive === caseSensitive &&
        searchState.includeDeletedText === includeDeletedText &&
        searchState.regex === regex
      ) {
        syncAndEmitSearch();
        return searchState;
      }
      completedFallbackSearch = null;
      if (searchRefreshTimer !== null) {
        clearTimeout(searchRefreshTimer);
        searchRefreshTimer = null;
      }
      const generation = ++searchRequestGeneration;
      cancelRefreshShellSearch();
      cancelOutstandingShellFallback();
      if (scopedSession ? within === undefined || scopedSession.editSearch !== querySearch : within !== undefined) {
        releaseSearchSession();
      }
      scopedSession = within === undefined ? null : { within, editSearch: querySearch, refreshQueued: false };
      if (canQueryEditSearch(querySearch)) {
        pendingFallbackGeneration = generation;
        pendingStatus = 'pending';
        setSearchState({
          ...NO_SEARCH_MATCHES,
          ...queryInput,
          available: true,
          open: true,
          reason: undefined,
        });
        if (generation !== searchRequestGeneration) return searchState;
        releaseActiveSearchSession = () => clearEditSearch(querySearch);
        const result = callSearch(querySearch, 'query', queryInput);
        const fromPromise = watchEditSearchQuery(result, generation, (resolved) => {
          pendingFallbackGeneration = null;
          completedFallbackSearch = querySearch;
          applyEditCommandQueryResult(resolved);
        });
        if (!fromPromise && generation === searchRequestGeneration && (!scopedSession || !searchState.reason)) {
          applyEditCommandSearchResult(callSearch(querySearch, 'getState'));
        }
        return searchState;
      }
      return setSearchState({
        ...NO_SEARCH_MATCHES,
        ...queryInput,
        ...(within !== undefined ? { open: true } : {}),
        available: false,
        reason: SUPERDOC_UI_REASONS.searchUnavailable,
      });
    },
    search: (query: string, options?: SearchQueryOptions): SearchSnapshot => handle.find(query, options),
    next: (): WorkflowActionResult => navigate('next'),
    previous: (): WorkflowActionResult => navigate('previous'),
    clear: (): void => {
      completedFallbackSearch = null;
      searchRequestGeneration += 1;
      cancelRefreshShellSearch();
      cancelOutstandingShellFallback();
      const wasScoped = scopedSession !== null;
      if (wasScoped) {
        releaseSearchSession();
        scopedSession = null;
      } else {
        safeCall<unknown>(() => clearEditSearch(getEditCommandSearch()), null);
      }
      const available = wasScoped ? searchIsAvailable() : searchState.available;
      setSearchState({
        ...NO_SEARCH_MATCHES,
        query: '',
        within: undefined,
        available,
        reason: wasScoped && !available ? SUPERDOC_UI_REASONS.searchUnavailable : undefined,
      });
    },
    replace: (replacement) => replaceMatches(replacement, false),
    replaceAll: (replacement) => replaceMatches(replacement, true),
    whenSettled: () => {
      if (deps.isDisposed()) return Promise.resolve(disposedSnapshot());
      const snapshot = syncSearchState();
      if (snapshot.status === 'ready') return Promise.resolve(snapshot);
      return new Promise((resolve) => settleWaiters.add(resolve));
    },
  };

  const refreshOpenSession = (scheduledGeneration: number): void => {
    searchRefreshTimer = null;
    if (deps.isDisposed() || scheduledGeneration !== searchRequestGeneration || !searchState.open || !searchState.query)
      return;
    if (scopedSession) {
      if (!searchState.available) return;
      if (hasPendingQuery()) {
        scopedSession.refreshQueued = true;
        return;
      }
    }
    const input = {
      query: searchState.query,
      caseSensitive: searchState.caseSensitive,
      includeDeletedText: searchState.includeDeletedText,
      regex: searchState.regex,
      ...(scopedSession ? { within: scopedSession.within } : {}),
    };
    if (busy && busyGeneration === searchRequestGeneration) {
      refreshAfterBusy = true;
      return;
    }
    const editSearch = getSessionEditSearch();
    if (typeof editSearch?.refresh !== 'function') {
      if (scopedSession) markSearchUnavailable();
      return;
    }
    const generation = ++searchRequestGeneration;
    cancelOutstandingShellFallback();
    if (typeof editSearch.query === 'function') {
      releaseRefreshShellSearch = () => clearEditSearch(editSearch);
    }
    const result = callSearch(editSearch, 'refresh', input);
    if (isPromiseLike(result)) {
      pendingFallbackGeneration = generation;
      pendingStatus = 'stale';
      setSearchState({ canReplace: false, canReplaceAll: false });
      void Promise.resolve(result).then(
        (resolved) => {
          if (generation !== searchRequestGeneration || deps.isDisposed()) return;
          releaseRefreshShellSearch = null;
          pendingFallbackGeneration = null;
          completedFallbackSearch = editSearch;
          applyEditCommandQueryResult(resolved);
        },
        () => {
          if (generation !== searchRequestGeneration || deps.isDisposed()) return;
          releaseRefreshShellSearch = null;
          markSearchUnavailable();
        },
      );
    } else if (scopedSession || result !== null) {
      releaseRefreshShellSearch = null;
      completedFallbackSearch = editSearch;
      applyEditCommandQueryResult(result);
    }
  };

  const scheduleRefresh = (): void => {
    completedFallbackSearch = null;
    if (searchRefreshTimer !== null) clearTimeout(searchRefreshTimer);
    if (!searchState.open || !searchState.query) return;
    const scheduledGeneration = searchRequestGeneration;
    searchRefreshTimer = setTimeout(() => {
      refreshOpenSession(scheduledGeneration);
      publishStatus();
    }, SEARCH_REFRESH_DELAY_MS);
    publishStatus();
  };

  const stopRefresh = (): void => {
    refreshAfterBusy = false;
    if (scopedSession) scopedSession.refreshQueued = false;
    completedFallbackSearch = null;
    if (searchRefreshTimer !== null) clearTimeout(searchRefreshTimer);
    searchRefreshTimer = null;
    cancelRefreshShellSearch();
  };

  return {
    handle,
    scheduleRefresh,
    stopRefresh,
    clearListeners: () => {
      searchListeners.clear();
      resolveSettleWaiters(disposedSnapshot());
    },
    invalidateInFlightRequests: () => {
      searchRequestGeneration += 1;
    },
  };
}
