import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vite-plus/test';
import { ref, shallowRef, nextTick, type Ref } from 'vue';
import { useFindReplace, type FindReplaceSearch } from './use-find-replace.js';
import { createSearchHandle } from '../public/ui/search-handle.js';
import { loadSuperDocI18n, type SuperDocStringOverrides } from '../core/i18n/create-i18n.js';
import { normalizeUiConfig } from '../core/config/normalize-ui-config.js';
import type {
  DirectSurfaceRequest,
  Editor,
  ExternalSurfaceRenderContext,
  FindReplaceConfig,
  FindReplaceHandle,
  FindReplaceRenderContext,
  SurfaceHandle,
  SurfaceOutcome,
} from '../core/types/index.js';
import type {
  SearchController,
  SearchQueryOptions,
  SearchSnapshot,
  SnapshotSubscribable,
  Subscribable,
  WorkflowActionResult,
} from '../public/ui/types.js';

async function settleFindReplacePopover(): Promise<void> {
  if (!process.versions.bun) {
    await vi.dynamicImportSettled();
    return;
  }
  await import('../components/popovers/FindReplacePopover.vue');
  await nextTick();
}

type SurfaceRenderContext = Omit<ExternalSurfaceRenderContext, 'request'>;

type FindReplaceSurfaceRequest = Omit<DirectSurfaceRequest, 'props' | 'render'> & {
  props?: Record<string, unknown> & { findReplace: FindReplaceHandle };
  render?: (ctx: SurfaceRenderContext) => { destroy?: () => void } | void;
};

type ManagerStubHandle = SurfaceHandle & { _settle?: (outcome: SurfaceOutcome) => void };

type SearchQuery = NonNullable<FindReplaceSearch['search']>;

type SearchStub = {
  getSnapshot: Mock<() => Partial<SearchSnapshot>>;
  subscribe: Mock<FindReplaceSearch['subscribe']>;
  publish: (patch: Partial<SearchSnapshot>) => void;
  listenerCount: () => number;
  next: Mock<SearchController['next']>;
  previous: Mock<SearchController['previous']>;
  clear: Mock<SearchController['clear']>;
  replace: Mock<SearchController['replace']>;
  replaceAll: Mock<SearchController['replaceAll']>;
} & ({ find: Mock<SearchQuery>; search?: Mock<SearchQuery> } | { find?: undefined; search: Mock<SearchQuery> });

type ExternalFindReplaceContext = Omit<FindReplaceRenderContext, 'findReplace'> & {
  findReplace: Partial<Record<keyof FindReplaceHandle, unknown>>;
};

let surfaceIdSeq = 0;

function createManagerStub() {
  const handles: ManagerStubHandle[] = [];

  const stub = {
    open: vi.fn<(request: FindReplaceSurfaceRequest) => ManagerStubHandle>(() => {
      let settleHandle: ((outcome: SurfaceOutcome) => void) | undefined;
      const handle: ManagerStubHandle = {
        id: `surface-${++surfaceIdSeq}`,
        mode: 'floating',
        close: vi.fn(),
        result: new Promise<SurfaceOutcome>((resolve) => {
          settleHandle = resolve;
        }),
      };
      handle._settle = (outcome) => settleHandle!(outcome);
      handles.push(handle);
      return handle;
    }),
    get lastHandle() {
      return handles[handles.length - 1] ?? null;
    },
    handles,
  };
  return stub;
}

function createEditorStub(): Editor {
  return { editorVersion: 2 };
}

function createSearchStub({
  canReplace = true,
  canReplaceAll = canReplace,
  available = true,
}: { canReplace?: boolean; canReplaceAll?: boolean; available?: boolean } = {}): SearchStub {
  const state = {
    query: '',
    total: 0,
    activeIndex: -1,
    canReplace,
    canReplaceAll: false,
    available,
    includeTrackedDeletions: false,
  };
  const listeners = new Set<(event: { snapshot: Partial<SearchSnapshot> }) => void>();
  return {
    getSnapshot: vi.fn(() => ({ ...state })),
    subscribe: vi.fn((listener) => {
      listeners.add(listener);
      listener({ snapshot: { ...state } });
      return () => listeners.delete(listener);
    }),
    publish: (patch) => {
      Object.assign(state, patch);
      for (const listener of [...listeners]) listener({ snapshot: { ...state } });
    },
    listenerCount: () => listeners.size,
    find: vi.fn((query: string, options: SearchQueryOptions = {}) => {
      state.query = query;
      state.total = query ? 2 : 0;
      state.activeIndex = query ? 0 : -1;
      state.canReplaceAll = state.total > 0 && canReplaceAll;
      state.includeTrackedDeletions = options.includeTrackedDeletions === true;
      return { ...state };
    }),
    next: vi.fn(() => {
      if (state.total > 0) state.activeIndex = (state.activeIndex + 1) % state.total;
      return { ok: true };
    }),
    previous: vi.fn(() => {
      if (state.total > 0) state.activeIndex = (state.activeIndex - 1 + state.total) % state.total;
      return { ok: true };
    }),
    clear: vi.fn(() => {
      state.query = '';
      state.total = 0;
      state.activeIndex = -1;
    }),
    replace: vi.fn(() => {
      state.total = Math.max(0, state.total - 1);
      state.activeIndex = state.total > 0 ? Math.min(state.activeIndex, state.total - 1) : -1;
      return { ok: true };
    }),
    replaceAll: vi.fn(() => {
      state.total = 0;
      state.activeIndex = -1;
      return { ok: true };
    }),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const flushMicrotasks = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('useFindReplace', () => {
  let manager: ReturnType<typeof createManagerStub>;
  let editor: Editor;
  let search: SearchStub;
  let activeEditorRef: Ref<Editor | null | undefined>;
  let findReplace: ReturnType<typeof useFindReplace>;
  let configValue: boolean | FindReplaceConfig | undefined;

  beforeEach(() => {
    surfaceIdSeq = 0;
    manager = createManagerStub();
    editor = createEditorStub();
    search = createSearchStub();
    activeEditorRef = shallowRef(editor);
    configValue = true;

    findReplace = useFindReplace({
      getSurfaceManager: () => manager,
      getActiveEditor: () => editor,
      activeEditorRef,
      getFindReplaceConfig: () => configValue,
      getSuperDocUI: () => ({ search }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('open()', () => {
    it('calls surfaceManager.open with floating mode', async () => {
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
      const call = manager.open.mock.calls[0][0];
      expect(call.mode).toBe('floating');
      expect(call.floating!.placement).toBe('top-right');
      expect(call.closeOnEscape).toBe(true);
    });

    it('does not create second surface when already open', async () => {
      await findReplace.open();
      await settleFindReplacePopover();

      await findReplace.open();

      expect(manager.open).toHaveBeenCalledTimes(1);
    });

    it('sets isOpen to true', async () => {
      expect(findReplace.isOpen.value).toBe(false);

      await findReplace.open();
      await settleFindReplacePopover();

      expect(findReplace.isOpen.value).toBe(true);
    });

    it('does nothing when no surface manager', async () => {
      const noManager = useFindReplace({
        getSurfaceManager: () => null,
        getActiveEditor: () => editor,
        getFindReplaceConfig: () => true,
      });

      await noManager.open();
    });

    it('does nothing when no active editor', async () => {
      const noActive = useFindReplace({
        getSurfaceManager: () => manager,
        getActiveEditor: () => null,
        getFindReplaceConfig: () => true,
      });

      await noActive.open();
      expect(manager.open).not.toHaveBeenCalled();
    });

    it('concurrent open() calls only produce one surface (race guard)', async () => {
      const p1 = findReplace.open();
      const p2 = findReplace.open();
      await Promise.all([p1, p2]);
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
    });

    it('passes findReplace handle in props', async () => {
      await findReplace.open();
      await settleFindReplacePopover();

      const call = manager.open.mock.calls[0][0];
      expect(call.props!.findReplace).toBeDefined();
      expect(typeof call.props!.findReplace.goNext).toBe('function');
      expect(typeof call.props!.findReplace.goPrev).toBe('function');
      expect(typeof call.props!.findReplace.registerFocusFn).toBe('function');
    });

    it('does not open when config is false', async () => {
      configValue = false;
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).not.toHaveBeenCalled();
    });

    it('does not open when config is undefined', async () => {
      configValue = undefined;
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).not.toHaveBeenCalled();
    });

    it('opens when config is an object', async () => {
      configValue = { findPlaceholder: 'Search...' };
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
    });

    it('does not open when resolver returns none', async () => {
      configValue = { resolver: () => ({ type: 'none' }) };
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).not.toHaveBeenCalled();
    });

    it('passes custom component to surface manager', async () => {
      const CustomComponent = { template: '<div />' };
      configValue = { component: CustomComponent };
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
      const call = manager.open.mock.calls[0][0];
      expect(call.component).toBe(CustomComponent);
      expect(call.props!.findReplace).toBeDefined();
    });

    it('passes external render function to surface manager', async () => {
      const renderFn = vi.fn();
      configValue = { render: renderFn };
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
      const call = manager.open.mock.calls[0][0];
      expect(typeof call.render).toBe('function');
    });

    it('resolver custom overrides direct component', async () => {
      const DirectComponent = { template: '<div>direct</div>' };
      const ResolverComponent = { template: '<div>resolver</div>' };
      configValue = {
        component: DirectComponent,
        resolver: () => ({ type: 'custom', component: ResolverComponent }),
      };
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
      const call = manager.open.mock.calls[0][0];
      expect(call.component).toBe(ResolverComponent);
    });

    it('resolver returning null falls through to direct component', async () => {
      const DirectComponent = { template: '<div>direct</div>' };
      configValue = {
        component: DirectComponent,
        resolver: () => null,
      };
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
      const call = manager.open.mock.calls[0][0];
      expect(call.component).toBe(DirectComponent);
    });

    it('resolver returning default falls through to built-in', async () => {
      configValue = {
        resolver: () => ({ type: 'default' }),
      };
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
    });

    it('throws when both component and render are provided', async () => {
      configValue = { component: {}, render: () => {} };
      await expect(findReplace.open()).rejects.toThrow('cannot provide both');
    });

    it('resets opening guard after config validation error', async () => {
      configValue = { component: {}, render: () => {} };
      await findReplace.open().catch(() => {});

      configValue = true;
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
    });

    it('resets opening guard after resolver throws', async () => {
      configValue = {
        resolver: () => {
          throw new Error('resolver boom');
        },
      };
      await findReplace.open().catch(() => {});

      configValue = true;
      await findReplace.open();
      await settleFindReplacePopover();

      expect(manager.open).toHaveBeenCalledTimes(1);
    });

    it('passes ariaLabel to surface manager', async () => {
      await findReplace.open();
      await settleFindReplacePopover();

      const call = manager.open.mock.calls[0][0];
      expect(call.ariaLabel).toBe('Find text');
    });

    it('passes custom ariaLabel from text overrides', async () => {
      configValue = { findAriaLabel: 'Search document' };
      await findReplace.open();
      await settleFindReplacePopover();

      const call = manager.open.mock.calls[0][0];
      expect(call.ariaLabel).toBe('Search document');
    });
  });

  describe('close()', () => {
    it('calls handle.close', async () => {
      await findReplace.open();
      await settleFindReplacePopover();

      findReplace.close();

      expect(manager.lastHandle.close).toHaveBeenCalledWith('programmatic');
    });
  });

  describe('search subscription', () => {
    it('follows published search snapshots while open and stops after close', async () => {
      await findReplace.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls.at(-1)![0].props!.findReplace;

      search.publish({ total: 2, activeIndex: 1, canReplace: true });
      expect(handle.matchCount.value).toBe(2);
      expect(handle.activeMatchIndex.value).toBe(1);

      search.publish({ status: 'stale', canReplace: false, canReplaceAll: false });
      expect(handle.replaceCanMutate.value).toBe(true);
      expect(handle.canReplace.value).toBe(false);
      expect(handle.canReplaceAll!.value).toBe(false);
      handle.replaceCurrent();
      handle.replaceAll();
      expect(search.replace).not.toHaveBeenCalled();
      expect(search.replaceAll).not.toHaveBeenCalled();

      search.publish({ status: 'ready', total: 0, activeIndex: -1, canReplace: true });
      expect(handle.replaceCanMutate.value).toBe(true);
      expect(handle.canReplace.value).toBe(false);
      search.publish({ status: 'ready', total: 2, canReplace: false });
      expect(handle.replaceCanMutate.value).toBe(false);

      manager.lastHandle!._settle!({ status: 'closed', reason: 'programmatic' });
      await tick();
      search.publish({ total: 5, activeIndex: 4 });
      expect(handle.matchCount.value).toBe(2);
    });

    it('waits for a stale snapshot to become ready and unsubscribes on destroy', async () => {
      vi.useFakeTimers();
      try {
        search.find!.mockImplementation((query) => ({ query, total: 0, activeIndex: -1, status: 'pending' }));
        await findReplace.open();
        await settleFindReplacePopover();
        const props = manager.open.mock.calls.at(-1)![0].props!;
        const isSearchSettled = props.isSearchSettled as () => boolean;

        props.findReplace.findQuery.value = 'needle';
        await nextTick();
        vi.advanceTimersByTime(150);
        expect(isSearchSettled()).toBe(false);

        search.publish({ query: 'needle', total: 1, activeIndex: 0, status: 'stale', canReplace: true });
        expect(props.findReplace.canReplace.value).toBe(false);
        expect(props.findReplace.canReplaceAll?.value).toBe(false);
        expect(props.findReplace.matchCount.value).toBe(1);
        expect(isSearchSettled()).toBe(false);

        search.publish({ status: 'ready' });
        expect(isSearchSettled()).toBe(true);
        expect(search.listenerCount()).toBe(1);

        findReplace.destroy();
        expect(search.listenerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('tells a pending search from one with no matches using only the public snapshot', async () => {
      vi.useFakeTimers();
      try {
        let finishQuery: (result: unknown) => void = () => {};
        let engineState: unknown = null;
        const editSearch = {
          query: vi.fn((input: { query: string }): unknown => {
            if (input.query === '') return (engineState = null);
            return new Promise((resolve) => {
              finishQuery = (result) => resolve((engineState = result));
            });
          }),
          refresh: vi.fn(
            () =>
              new Promise((resolve) => {
                finishQuery = resolve;
              }),
          ),
          getState: vi.fn(() => engineState),
        };
        const snapshotHandle = (sub: Subscribable<SearchSnapshot>): SnapshotSubscribable<SearchSnapshot> => ({
          get: () => sub.get(),
          getSnapshot: () => sub.get(),
          observe: (listener) => sub.subscribe(listener),
          subscribe: (listener) => sub.subscribe((snapshot) => listener({ snapshot })),
        });
        const { handle: publicSearch, scheduleRefresh } = createSearchHandle({
          editCommandSearch: () => editSearch,
          editCommandState: () => null,
          snapshotHandle,
          isDisposed: () => false,
          onDocumentReset: () => {},
          onDocumentModeChange: () => {},
        });
        const fr = useFindReplace({
          getSurfaceManager: () => manager,
          getActiveEditor: () => editor,
          getFindReplaceConfig: () => true,
          getSuperDocUI: () => ({ search: publicSearch }),
        });
        await fr.open();
        await settleFindReplacePopover();
        const props = manager.open.mock.calls.at(-1)![0].props!;
        const isSearchSettled = props.isSearchSettled as () => boolean;
        const handle = props.findReplace;

        handle.findQuery.value = 'needle';
        await nextTick();
        vi.advanceTimersByTime(150);
        expect(vi.getTimerCount()).toBe(0);
        expect(handle.matchCount.value).toBe(0);
        expect(isSearchSettled()).toBe(false);

        finishQuery({ query: 'needle', total: 3, activeIndex: 0 });
        await flushMicrotasks();
        expect(handle.matchCount.value).toBe(3);
        expect(isSearchSettled()).toBe(true);

        handle.findQuery.value = 'missing';
        await nextTick();
        vi.advanceTimersByTime(150);
        expect(isSearchSettled()).toBe(false);

        finishQuery({ status: 'ok', query: 'missing', total: 0, activeIndex: -1 });
        engineState = { query: 'missing', total: 0, activeIndex: -1, canReplace: true };
        await flushMicrotasks();
        expect(isSearchSettled()).toBe(true);
        expect(handle.matchCount.value).toBe(0);
        expect(handle.replaceCanMutate.value).toBe(true);
        expect(handle.canReplace.value).toBe(false);
        expect(handle.canReplaceAll!.value).toBe(false);

        scheduleRefresh();
        vi.advanceTimersByTime(120);
        expect(editSearch.refresh).toHaveBeenCalledOnce();
        expect(publicSearch.getSnapshot().status).toBe('stale');
        expect(handle.replaceCanMutate.value).toBe(true);
        expect(handle.canReplace.value).toBe(false);
        expect(handle.canReplaceAll!.value).toBe(false);
        finishQuery({ status: 'ok', query: 'missing', total: 0, activeIndex: -1 });
        await flushMicrotasks();
        expect(publicSearch.getSnapshot().status).toBe('ready');
        expect(handle.replaceCanMutate.value).toBe(true);

        handle.findQuery.value = 'read-only';
        await nextTick();
        vi.advanceTimersByTime(150);
        finishQuery({ status: 'ok', query: 'read-only', total: 0, activeIndex: -1 });
        engineState = { query: 'read-only', total: 0, activeIndex: -1, canReplace: false };
        await flushMicrotasks();
        expect(handle.replaceCanMutate.value).toBe(false);
        expect(handle.canReplace.value).toBe(false);
        expect(handle.matchLabel.value).toBe('No results');
        expect(vi.getTimerCount()).toBe(0);

        fr.destroy();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('surface close cleanup', () => {
    it('clears search session when surface settles as replaced', async () => {
      await findReplace.open();
      await settleFindReplacePopover();

      manager.lastHandle!._settle!({ status: 'replaced', replacedBy: 'some-other-surface' });
      await tick();

      expect(search.clear).toHaveBeenCalled();
      expect(findReplace.isOpen.value).toBe(false);
    });

    it('tracks the reopened surface after the first one was replaced', async () => {
      await findReplace.open();
      await settleFindReplacePopover();
      const [firstHandle] = manager.handles;

      firstHandle._settle!({ status: 'replaced', replacedBy: 'surface-2' });
      await tick();
      search.clear.mockClear();

      await findReplace.open();
      await settleFindReplacePopover();
      const [, secondHandle] = manager.handles;

      expect(manager.open).toHaveBeenCalledTimes(2);
      expect(findReplace.isOpen.value).toBe(true);

      findReplace.close();
      expect(secondHandle.close).toHaveBeenCalledWith('programmatic');
      expect(firstHandle.close).not.toHaveBeenCalled();

      secondHandle._settle!({ status: 'closed', reason: 'programmatic' });
      await tick();
      expect(findReplace.isOpen.value).toBe(false);
      expect(search.clear).toHaveBeenCalledTimes(1);
    });
  });

  describe('editor switch', () => {
    it('clears previous editor search and closes surface on editor switch', async () => {
      await findReplace.open();
      await settleFindReplacePopover();

      const newEditor = createEditorStub();
      activeEditorRef.value = newEditor;

      await tick();

      expect(search.clear).toHaveBeenCalled();
      expect(manager.lastHandle.close).toHaveBeenCalled();
    });
  });

  describe('destroy()', () => {
    it('closes open surface and prevents future opens', async () => {
      await findReplace.open();
      await settleFindReplacePopover();

      const handle = manager.lastHandle;
      findReplace.destroy();

      expect(handle.close).toHaveBeenCalled();

      manager.open.mockClear();

      await findReplace.open();
      expect(manager.open).not.toHaveBeenCalled();
    });
  });

  describe('wouldOpen()', () => {
    it('returns true when config is true and editor is present', () => {
      expect(findReplace.wouldOpen()).toBe(true);
    });

    it('returns false when config is false', () => {
      configValue = false;
      expect(findReplace.wouldOpen()).toBe(false);
    });

    it('returns false when config is undefined', () => {
      configValue = undefined;
      expect(findReplace.wouldOpen()).toBe(false);
    });

    it('returns false when resolver returns none', () => {
      configValue = { resolver: () => ({ type: 'none' }) };
      expect(findReplace.wouldOpen()).toBe(false);
    });

    it('returns false when resolver throws (does not propagate error)', () => {
      configValue = {
        resolver: () => {
          throw new Error('boom');
        },
      };
      expect(findReplace.wouldOpen()).toBe(false);
    });

    it('returns false when config is invalid (component + render)', () => {
      configValue = { component: {}, render: () => {} };
      expect(findReplace.wouldOpen()).toBe(false);
    });

    it('returns false when no editor', () => {
      const noEditor = useFindReplace({
        getSurfaceManager: () => manager,
        getActiveEditor: () => null,
        getFindReplaceConfig: () => true,
      });
      expect(noEditor.wouldOpen()).toBe(false);
    });

    it('returns false when no surface manager', () => {
      const noManager = useFindReplace({
        getSurfaceManager: () => null,
        getActiveEditor: () => editor,
        getFindReplaceConfig: () => true,
      });
      expect(noManager.wouldOpen()).toBe(false);
    });

    it('returns false after destroy', async () => {
      findReplace.destroy();
      expect(findReplace.wouldOpen()).toBe(false);
    });

    it('returns true when already open (will refocus)', async () => {
      await findReplace.open();
      await settleFindReplacePopover();

      expect(findReplace.wouldOpen()).toBe(true);
    });
  });

  describe('config resolution', () => {
    it('resolves text overrides from object config', async () => {
      configValue = { findPlaceholder: 'Search...', noResultsLabel: 'Nothing found' };
      await findReplace.open();
      await settleFindReplacePopover();

      const handle = manager.open.mock.calls[0][0].props!.findReplace;
      expect(handle.texts.findPlaceholder).toBe('Search...');
      expect(handle.texts.noResultsLabel).toBe('Nothing found');
      expect(handle.texts.replaceLabel).toBe('Replace');
    });

    it('replaceEnabled defaults to true', async () => {
      configValue = {};
      await findReplace.open();
      await settleFindReplacePopover();

      const handle = manager.open.mock.calls[0][0].props!.findReplace;
      expect(handle.replaceEnabled).toBe(true);
    });

    it('replaceEnabled: false is reflected in handle', async () => {
      configValue = { replaceEnabled: false };
      await findReplace.open();
      await settleFindReplacePopover();

      const handle = manager.open.mock.calls[0][0].props!.findReplace;
      expect(handle.replaceEnabled).toBe(false);
    });
  });

  describe('handle actions', () => {
    let handle: FindReplaceHandle;

    beforeEach(async () => {
      await findReplace.open();
      await settleFindReplacePopover();
      handle = manager.open.mock.calls[0][0].props!.findReplace;
    });

    it('replaceCurrent is a no-op when replaceEnabled is false', async () => {
      manager.lastHandle!._settle!({ status: 'closed' });
      await tick();

      configValue = { replaceEnabled: false };
      await findReplace.open();
      await settleFindReplacePopover();

      const newHandle = manager.open.mock.calls[1][0].props!.findReplace;
      newHandle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(newHandle.hasMatches.value).toBe(true);
      newHandle.replaceText.value = 'new text';

      newHandle.replaceCurrent();
      expect(search.replace).not.toHaveBeenCalled();
    });

    it('replaceAll is a no-op when replaceEnabled is false', async () => {
      manager.lastHandle!._settle!({ status: 'closed' });
      await tick();

      configValue = { replaceEnabled: false };
      await findReplace.open();
      await settleFindReplacePopover();

      const newHandle = manager.open.mock.calls[1][0].props!.findReplace;
      newHandle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(newHandle.hasMatches.value).toBe(true);
      newHandle.replaceText.value = 'new text';

      newHandle.replaceAll();
      expect(search.replaceAll).not.toHaveBeenCalled();
    });

    it('registerFocusFn stores the function', () => {
      const focusFn = vi.fn();
      handle.registerFocusFn(focusFn);

      void findReplace.open();
      expect(focusFn).toHaveBeenCalled();
    });
  });

  describe('handle reactive state', () => {
    let handle: FindReplaceHandle;

    beforeEach(async () => {
      await findReplace.open();
      await settleFindReplacePopover();
      handle = manager.open.mock.calls[0][0].props!.findReplace;
    });

    it('matchLabel is empty when no query', () => {
      expect(handle.matchLabel.value).toBe('');
    });

    it('matchLabel shows "No results" when query has no matches', async () => {
      handle.findQuery.value = 'test';
      await nextTick();
      expect(handle.matchLabel.value).toBe('No results');
    });

    it('matchLabel uses custom noResultsLabel', async () => {
      manager.lastHandle!._settle!({ status: 'closed' });
      await tick();

      configValue = { noResultsLabel: 'Nothing found' };
      await findReplace.open();
      await settleFindReplacePopover();

      const newHandle = manager.open.mock.calls[1][0].props!.findReplace;
      newHandle.findQuery.value = 'test';
      await nextTick();
      expect(newHandle.matchLabel.value).toBe('Nothing found');
    });

    it('hasMatches reflects matchCount', () => {
      expect(handle.hasMatches.value).toBe(false);
      handle.matchCount.value = 3;
      expect(handle.hasMatches.value).toBe(true);
    });

    it('state is reset between opens', async () => {
      handle.findQuery.value = 'old query';
      handle.matchCount.value = 5;

      manager.lastHandle!._settle!({ status: 'closed' });
      await tick();

      await findReplace.open();
      await settleFindReplacePopover();

      const newHandle = manager.open.mock.calls[1][0].props!.findReplace;
      expect(newHandle.findQuery.value).toBe('');
      expect(newHandle.matchCount.value).toBe(0);
    });
  });

  describe('ui.search session', () => {
    function makeSession({
      canReplace = true,
      canReplaceAll = canReplace,
      available = true,
    }: { canReplace?: boolean; canReplaceAll?: boolean; available?: boolean } = {}) {
      const activeEditor = createEditorStub();
      const search = createSearchStub({ canReplace, canReplaceAll, available });
      const fr = useFindReplace({
        getSurfaceManager: () => manager,
        getActiveEditor: () => activeEditor,
        activeEditorRef: ref(activeEditor),
        getFindReplaceConfig: () => true,
        getSuperDocUI: () => ({ search }),
      });
      return { fr, search };
    }

    it('wouldOpen requires the host search facade to be available', () => {
      const unavailable = makeSession({ available: false });
      expect(unavailable.fr.wouldOpen()).toBe(false);

      const noUi = useFindReplace({
        getSurfaceManager: () => manager,
        getActiveEditor: () => createEditorStub(),
        getFindReplaceConfig: () => true,
        getSuperDocUI: () => null,
      });
      expect(noUi.wouldOpen()).toBe(false);

      const available = makeSession();
      expect(available.fr.wouldOpen()).toBe(true);
    });

    it('keeps older ui.search handles working while preferring find()', async () => {
      const activeEditor = createEditorStub();
      const search = createSearchStub();
      search.search = search.find;
      delete search.find;
      const fr = useFindReplace({
        getSurfaceManager: () => manager,
        getActiveEditor: () => activeEditor,
        activeEditorRef: ref(activeEditor),
        getFindReplaceConfig: () => ({ includeDeletedText: true }),
        getSuperDocUI: () => ({ search }),
      });

      expect(fr.wouldOpen()).toBe(true);
      await fr.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls.at(-1)![0].props!.findReplace;
      handle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));

      expect(search.search).toHaveBeenCalledWith('needle', {
        caseSensitive: false,
        includeDeletedText: true,
        regex: false,
      });
      fr.close();
    });

    it('routes query and navigation through ui.search', async () => {
      const { fr, search } = makeSession();
      await fr.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls.at(-1)![0].props!.findReplace;

      handle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(search.find).toHaveBeenCalledWith('needle', {
        caseSensitive: false,
        includeTrackedDeletions: false,
        regex: false,
      });
      expect(handle.matchCount.value).toBe(2);
      expect(handle.activeMatchIndex.value).toBe(0);

      handle.goNext();
      expect(search.next).toHaveBeenCalled();
      expect(handle.activeMatchIndex.value).toBe(1);

      handle.goPrev();
      expect(search.previous).toHaveBeenCalled();
      expect(handle.activeMatchIndex.value).toBe(0);

      fr.close();
    });

    it('threads the regex toggle into ui.search and surfaces invalid-pattern errors (SD-3569)', async () => {
      const activeEditor = createEditorStub();
      const search = createSearchStub();
      search.find = vi.fn((query, options = {}) => ({
        query,
        total: options.regex && query === '(' ? 0 : 1,
        activeIndex: options.regex && query === '(' ? -1 : 0,
        canReplace: true,
        available: true,
        includeTrackedDeletions: false,
        regex: options.regex === true,
        reason: options.regex && query === '(' ? 'search-invalid-pattern' : undefined,
      }));
      const fr = useFindReplace({
        getSurfaceManager: () => manager,
        getActiveEditor: () => activeEditor,
        activeEditorRef: ref(activeEditor),
        getFindReplaceConfig: () => true,
        getSuperDocUI: () => ({ search }),
      });

      await fr.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls.at(-1)![0].props!.findReplace;

      expect(handle.regexSupported.value).toBe(true);

      handle.regex.value = true;
      handle.findQuery.value = 'nee(dle)';
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(search.find).toHaveBeenCalledWith('nee(dle)', {
        caseSensitive: false,
        includeTrackedDeletions: false,
        regex: true,
      });
      expect(handle.searchError.value).toBe(null);

      handle.findQuery.value = '(';
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(handle.searchError.value).toBe('Invalid pattern');
      expect(handle.matchCount.value).toBe(0);

      handle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(handle.searchError.value).toBe(null);

      fr.close();
    });

    it('passes tracked deletions from config into ui.search', async () => {
      const activeEditor = createEditorStub();
      const search = createSearchStub();
      const fr = useFindReplace({
        getSurfaceManager: () => manager,
        getActiveEditor: () => activeEditor,
        activeEditorRef: ref(activeEditor),
        getFindReplaceConfig: () => ({ includeDeletedText: true }),
        getSuperDocUI: () => ({ search }),
      });

      await fr.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls.at(-1)![0].props!.findReplace;

      handle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(search.find).toHaveBeenCalledWith('needle', {
        caseSensitive: false,
        includeTrackedDeletions: true,
        regex: false,
      });

      fr.close();
    });

    it('replaceCurrent / replaceAll mutate through ui.search and refresh state', async () => {
      const { fr, search } = makeSession();
      await fr.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls.at(-1)![0].props!.findReplace;

      handle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));

      handle.replaceText.value = 'pin';
      handle.replaceCurrent();
      expect(search.replace).toHaveBeenCalledWith('pin');
      expect(handle.matchCount.value).toBe(1);

      handle.replaceAll();
      expect(search.replaceAll).toHaveBeenCalledWith('pin');
      expect(handle.matchCount.value).toBe(0);

      fr.close();
    });

    it('holds replacePending across an async (worker) replace and blocks re-entry', async () => {
      const { fr, search } = makeSession();
      let resolveReplace: ((value: WorkflowActionResult) => void) | undefined;
      search.replace.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveReplace = resolve;
          }),
      );
      await fr.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls.at(-1)![0].props!.findReplace;

      handle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));

      handle.replaceText.value = 'pin';
      handle.replaceCurrent();
      expect(handle.replacePending.value).toBe(true);
      handle.replaceCurrent();
      expect(search.replace).toHaveBeenCalledTimes(1);

      resolveReplace!({ ok: true });
      await tick();
      await tick();
      expect(handle.replacePending.value).toBe(false);
      fr.close();
    });

    it('keeps Replace enabled and refuses Replace all for a truncated session', async () => {
      const { fr, search } = makeSession({ canReplace: true, canReplaceAll: false });
      await fr.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls.at(-1)![0].props!.findReplace;

      handle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));

      expect(handle.canReplace.value).toBe(true);
      expect(handle.canReplaceAll!.value).toBe(false);

      handle.replaceText.value = 'pin';
      handle.replaceAll();
      expect(search.replaceAll).not.toHaveBeenCalled();
      handle.replaceCurrent();
      expect(search.replace).toHaveBeenCalledTimes(1);
      fr.close();
    });

    it('disables replace and hides ignore-diacritics in read-only mode', async () => {
      const { fr, search } = makeSession({ canReplace: false });
      await fr.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls.at(-1)![0].props!.findReplace;

      handle.findQuery.value = 'needle';
      await new Promise((resolve) => setTimeout(resolve, 180));

      expect(handle.canReplace.value).toBe(false);
      expect(handle.ignoreDiacriticsSupported.value).toBe(false);

      handle.replaceText.value = 'pin';
      handle.replaceCurrent();
      handle.replaceAll();
      expect(search.replace).not.toHaveBeenCalled();
      expect(search.replaceAll).not.toHaveBeenCalled();

      fr.close();
    });

    it('clears the host search session on close', async () => {
      const { fr, search } = makeSession();
      await fr.open();
      await settleFindReplacePopover();

      manager.lastHandle!._settle!({ status: 'closed', reason: 'escape' });
      await tick();

      expect(search.clear).toHaveBeenCalled();
      expect(fr.isOpen.value).toBe(false);
    });
  });

  describe('external render wrapping', () => {
    it('external render receives wrapped handle with plain getters/setters', async () => {
      let capturedCtx: ExternalFindReplaceContext | undefined;
      configValue = {
        render: (ctx: ExternalFindReplaceContext) => {
          capturedCtx = ctx;
        },
      };
      await findReplace.open();
      await settleFindReplacePopover();

      const renderFn = manager.open.mock.calls[0][0].render;
      const mockSurfaceCtx: SurfaceRenderContext & { request: object } = {
        container: document.createElement('div'),
        surfaceId: 'test',
        mode: 'floating',
        request: {},
        resolve: vi.fn(),
        close: vi.fn(),
      };
      renderFn!(mockSurfaceCtx);

      expect(capturedCtx).toBeDefined();
      expect(capturedCtx!.findReplace).toBeDefined();
      expect(typeof capturedCtx!.findReplace.findQuery).toBe('string');
      expect(typeof capturedCtx!.findReplace.goNext).toBe('function');

      capturedCtx!.findReplace.findQuery = 'hello';
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(search.find).toHaveBeenLastCalledWith('hello', {
        caseSensitive: false,
        regex: false,
        includeTrackedDeletions: false,
      });
      expect(capturedCtx?.findReplace.matchCount).toBe(2);
    });
  });

  describe('locale', () => {
    const openLocalized = async (
      strings: SuperDocStringOverrides | undefined,
      config: boolean | FindReplaceConfig = true,
    ) => {
      const i18n = await loadSuperDocI18n({
        locale: 'pt-BR',
        translations: strings ? { 'pt-BR': strings } : undefined,
      });
      const localized = useFindReplace({
        getSurfaceManager: () => manager,
        getActiveEditor: () => editor,
        activeEditorRef,
        getFindReplaceConfig: () => config,
        getSuperDocUI: () => ({ search }),
        translate: i18n.t,
      });
      await localized.open();
      await settleFindReplacePopover();
      return manager.open.mock.calls[0][0].props!.findReplace;
    };

    it('keeps the English texts and match count with no translate option', async () => {
      await findReplace.open();
      await settleFindReplacePopover();
      const handle = manager.open.mock.calls[0][0].props!.findReplace;
      expect(handle.texts.findPlaceholder).toBe('Find');
      expect(handle.texts.closeLabel).toBe('Close (Escape)');
      handle.findQuery.value = 'test';
      handle.matchCount.value = 3;
      handle.activeMatchIndex.value = 0;
      expect(handle.matchLabel.value).toBe('1 of 3');
    });

    it('translates the built-in texts and the match count in pt-BR', async () => {
      const handle = await openLocalized(undefined);
      expect(handle.texts.findPlaceholder).toBe('Localizar');
      expect(handle.texts.matchCaseAriaLabel).toBe('Diferenciar maiúsculas de minúsculas');
      handle.findQuery.value = 'test';
      expect(handle.matchLabel.value).toBe('Nenhum resultado');
      handle.matchCount.value = 3;
      handle.activeMatchIndex.value = 1;
      expect(handle.matchLabel.value).toBe('2 de 3');
    });

    it('lets translations replace a pack text', async () => {
      const handle = await openLocalized({ 'search.findPlaceholder': 'Buscar no contrato' });
      expect(handle.texts.findPlaceholder).toBe('Buscar no contrato');
      expect(handle.texts.replacePlaceholder).toBe('Substituir');
    });

    it('lets ui.search.strings win over translations', async () => {
      const { options } = normalizeUiConfig({ ui: { search: { strings: { noResults: 'Sem ocorrências' } } } }).search;
      const handle = await openLocalized({ 'search.noResultsLabel': 'from translations' }, options);
      expect(handle.texts.noResultsLabel).toBe('Sem ocorrências');
    });
  });

  describe('Vue component deprecation', () => {
    const CustomComponent = { template: '<div />' };
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    async function openAndClose() {
      await findReplace.open();
      await settleFindReplacePopover();
      manager.lastHandle!._settle!({ status: 'closed', reason: 'programmatic' });
      await tick();
      return manager.open.mock.calls.at(-1)![0];
    }

    it('warns once per instance when config.component renders Search', async () => {
      configValue = { component: CustomComponent, props: { extra: true } };
      const first = await openAndClose();
      const second = await openAndClose();

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('The Search `component` option'));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('`superdoc.ui.search`'));
      for (const request of [first, second]) {
        expect(request.component).toBe(CustomComponent);
        expect(request.props!.extra).toBe(true);
        expect(request.props!.findReplace).toBeDefined();
      }
    });

    it('warns once per instance when the resolver returns a Vue component', async () => {
      configValue = { resolver: () => ({ type: 'custom', component: CustomComponent }) };
      const request = await openAndClose();
      await openAndClose();

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("A Search `resolver` result of `{ type: 'custom'"));
      expect(request.component).toBe(CustomComponent);
    });

    it('does not warn for the built-in Search, a render function, or an external resolver result', async () => {
      configValue = true;
      await openAndClose();
      configValue = { render: vi.fn() };
      await openAndClose();
      configValue = { resolver: () => ({ type: 'external', render: vi.fn() }) };
      await openAndClose();

      expect(manager.open).toHaveBeenCalledTimes(3);
      expect(warn).not.toHaveBeenCalled();
    });
  });
});
