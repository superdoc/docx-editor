import { ref, computed, watch, type Ref } from 'vue';
import { markRawComponent } from '../helpers/mark-raw-component.js';
import { createWarnOnce, vueComponentDeprecation } from '../helpers/deprecation.js';
import { isThenable } from '../helpers/object-guards.js';
import { createReplaceContinuation } from './replace-continuation.js';
import type { SurfaceManager } from '../core/surface-manager.js';
import { ENGLISH_I18N, type SuperDocTranslate } from '../core/i18n/create-i18n.js';
import type {
  Editor,
  FindReplaceConfig,
  FindReplaceContext,
  FindReplaceHandle,
  ResolvedFindReplaceTexts,
  SearchFloatingConfig,
  SurfaceHandle,
} from '../core/types/index.js';
import type { SearchController, SearchSlice, SearchSnapshot } from '../public/ui/types.js';

type FindReplaceSearchQuery = (...args: Parameters<SearchController['find']>) => Partial<SearchSnapshot>;

export type FindReplaceSearch = Pick<SearchController, 'next' | 'previous' | 'clear' | 'replace' | 'replaceAll'> & {
  getSnapshot: () => Partial<SearchSnapshot>;
  subscribe: (listener: (event: { snapshot: Partial<SearchSnapshot> }) => void) => () => void;
} & (
    | { find: FindReplaceSearchQuery; search?: FindReplaceSearchQuery }
    | { find?: undefined; search: FindReplaceSearchQuery }
  );

type FindReplaceRenderer = NonNullable<FindReplaceConfig['render']>;

type ResolvedFindReplaceConfig = {
  enabled: boolean;
  texts: ResolvedFindReplaceTexts;
  replaceEnabled: boolean;
  includeDeletedText?: boolean;
  component?: unknown;
  props?: Record<string, unknown>;
  render?: FindReplaceRenderer;
  resolver?: FindReplaceConfig['resolver'];
  floating?: SearchFloatingConfig;
};

type FindReplaceRendering = {
  suppressed?: boolean;
  component?: unknown;
  props?: Record<string, unknown>;
  render?: FindReplaceRenderer;
  builtin?: boolean;
};

type UseFindReplaceOptions = {
  getSurfaceManager: () => Pick<SurfaceManager, 'open'> | null;
  getActiveEditor: () => Editor | null;
  activeEditorRef?: Ref<Editor | null | undefined>;
  getFindReplaceConfig?: () => boolean | FindReplaceConfig | undefined;
  getSuperDocUI?: () => { search?: FindReplaceSearch | null } | null | undefined;
  translate?: SuperDocTranslate;
};

export function localizedFindReplaceTexts(t: SuperDocTranslate): ResolvedFindReplaceTexts {
  return {
    findPlaceholder: t('search.findPlaceholder'),
    findAriaLabel: t('search.findAriaLabel'),
    replacePlaceholder: t('search.replacePlaceholder'),
    replaceAriaLabel: t('search.replaceAriaLabel'),
    noResultsLabel: t('search.noResultsLabel'),
    previousMatchLabel: t('search.previousMatchLabel'),
    previousMatchAriaLabel: t('search.previousMatchAriaLabel'),
    nextMatchLabel: t('search.nextMatchLabel'),
    nextMatchAriaLabel: t('search.nextMatchAriaLabel'),
    closeLabel: t('search.closeLabel'),
    closeAriaLabel: t('search.closeAriaLabel'),
    replaceLabel: t('search.replaceLabel'),
    replaceAllLabel: t('search.replaceAllLabel'),
    toggleReplaceLabel: t('search.toggleReplaceLabel'),
    toggleReplaceAriaLabel: t('search.toggleReplaceAriaLabel'),
    matchCaseLabel: t('search.matchCaseLabel'),
    matchCaseAriaLabel: t('search.matchCaseAriaLabel'),
    regexLabel: t('search.regexLabel'),
    regexAriaLabel: t('search.regexAriaLabel'),
    invalidPatternLabel: t('search.invalidPatternLabel'),
    ignoreDiacriticsLabel: t('search.ignoreDiacriticsLabel'),
    ignoreDiacriticsAriaLabel: t('search.ignoreDiacriticsAriaLabel'),
  };
}

export function useFindReplace({
  getSurfaceManager,
  getActiveEditor,
  activeEditorRef,
  getFindReplaceConfig,
  getSuperDocUI,
  translate = ENGLISH_I18N.t,
}: UseFindReplaceOptions) {
  const defaultTexts = localizedFindReplaceTexts(translate);

  const warnDeprecatedOnce = createWarnOnce();

  let currentSurfaceHandle: SurfaceHandle | null = null;
  let currentEditor: Editor | null = null;
  let currentSearch: FindReplaceSearch | null = null;
  let destroyed = false;
  let opening = false;

  const isOpen = ref(false);

  let focusFindInputFn: (() => void) | null = null;

  const findQuery = ref('');
  const replaceText = ref('');
  const caseSensitive = ref(false);
  const ignoreDiacritics = ref(false);
  const regex = ref(false);
  const showReplace = ref(false);
  const matchCount = ref(0);
  const activeMatchIndex = ref(-1);
  const replaceRowAvailable = ref(false);
  const canReplaceState = ref(true);
  const canReplaceAllState = ref(true);
  const replacePending = ref(false);
  const ignoreDiacriticsSupported = ref(false);
  const regexSupported = ref(false);
  const searchError = ref<string | null>(null);
  const matchCountIsCurrent = ref(false);
  let searchAwaitingResult = false;

  let currentTexts = defaultTexts;

  const matchLabel = computed(() => {
    if (!findQuery.value) return '';
    if (matchCount.value === 0) return currentTexts.noResultsLabel;
    return translate('search.matchCount', { current: activeMatchIndex.value + 1, total: matchCount.value });
  });

  const hasMatches = computed(() => matchCount.value > 0);

  const canReplaceComputed = computed(() => hasMatches.value && !replacePending.value && canReplaceState.value);
  const canReplaceAllComputed = computed(() => canReplaceComputed.value && canReplaceAllState.value);

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubscribeSearch: (() => void) | null = null;

  function resolveSearch(): FindReplaceSearch | null {
    try {
      const ui = typeof getSuperDocUI === 'function' ? getSuperDocUI() : null;
      const search = ui?.search;
      return search && (typeof search.find === 'function' || typeof search.search === 'function') ? search : null;
    } catch {
      return null;
    }
  }

  function applySlice(snapshot: unknown) {
    if (!snapshot) return;
    const slice: Partial<SearchSlice> = typeof snapshot === 'object' ? snapshot : {};
    matchCount.value = typeof slice.total === 'number' ? slice.total : 0;
    activeMatchIndex.value = typeof slice.activeIndex === 'number' ? slice.activeIndex : -1;
    const settled = searchHasSettled(snapshot);
    if (settled) replaceRowAvailable.value = slice.canReplace === true;
    canReplaceState.value = settled && slice.canReplace === true;
    canReplaceAllState.value =
      typeof slice.canReplaceAll === 'boolean' ? slice.canReplaceAll : slice.canReplace === true;
    searchError.value = slice.reason === 'search-invalid-pattern' ? currentTexts.invalidPatternLabel : null;
  }

  function searchHasSettled(snapshot: unknown): boolean {
    if (!snapshot || typeof snapshot !== 'object' || !('status' in snapshot)) return true;
    return snapshot.status !== 'pending' && snapshot.status !== 'stale';
  }

  function markSearchStale() {
    matchCountIsCurrent.value = false;
    searchAwaitingResult = false;
  }

  function runSearch() {
    const search = currentSearch;
    if (!search) {
      matchCountIsCurrent.value = true;
      return;
    }
    if (!findQuery.value) {
      try {
        search.clear();
      } catch {}
      matchCount.value = 0;
      activeMatchIndex.value = -1;
      searchError.value = null;
      matchCountIsCurrent.value = true;
      return;
    }
    let slice: unknown;
    try {
      const commonOptions = {
        caseSensitive: caseSensitive.value,
        regex: regex.value,
      };
      const includeTrackedDeletions = resolveConfig().includeDeletedText === true;
      slice =
        typeof search.find === 'function'
          ? search.find(findQuery.value, { ...commonOptions, includeTrackedDeletions })
          : search.search(findQuery.value, { ...commonOptions, includeDeletedText: includeTrackedDeletions });
      applySlice(slice);
    } catch {}
    searchAwaitingResult = !searchHasSettled(slice);
    matchCountIsCurrent.value = !searchAwaitingResult;
  }

  function debouncedSearch() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runSearch, 150);
  }

  watch(findQuery, () => {
    markSearchStale();
    if (isOpen.value) debouncedSearch();
  });
  watch([caseSensitive, ignoreDiacritics, regex], () => {
    markSearchStale();
    if (isOpen.value) runSearch();
  });

  let currentReplaceEnabled = true;

  function goNext() {
    if (!hasMatches.value) return;
    if (!currentSearch) return;
    try {
      currentSearch.next();
      applySlice(currentSearch.getSnapshot());
    } catch {}
  }

  function goPrev() {
    if (!hasMatches.value) return;
    if (!currentSearch) return;
    try {
      currentSearch.previous();
      applySlice(currentSearch.getSnapshot());
    } catch {}
  }

  function replaceCurrent() {
    if (!currentReplaceEnabled) return;
    if (replacePending.value) return;
    if (!hasMatches.value) return;
    if (!currentSearch) return;
    if (!canReplaceState.value) return;
    const search = currentSearch;
    replacePending.value = true;
    const finish = createReplaceContinuation(search, {
      getCurrentSession: () => currentSearch,
      applySlice,
      onSettled: () => {
        replacePending.value = false;
      },
    });
    let result: unknown = null;
    try {
      result = search.replace(replaceText.value);
    } catch {}
    if (isThenable(result)) {
      void Promise.resolve(result).then(finish, finish);
    } else {
      finish();
    }
  }

  function replaceAll() {
    if (!currentReplaceEnabled) return;
    if (replacePending.value) return;
    if (!hasMatches.value) return;
    if (!currentSearch) return;
    if (!canReplaceState.value || !canReplaceAllState.value) return;
    const search = currentSearch;
    replacePending.value = true;
    const finish = createReplaceContinuation(search, {
      getCurrentSession: () => currentSearch,
      applySlice,
      onSettled: () => {
        replacePending.value = false;
      },
    });
    let result: unknown = null;
    try {
      result = search.replaceAll(replaceText.value);
    } catch {}
    if (isThenable(result)) {
      void Promise.resolve(result).then(finish, finish);
    } else {
      finish();
    }
  }

  function syncFromSearchSnapshot(snapshot: unknown) {
    applySlice(snapshot);
    if (searchAwaitingResult && searchHasSettled(snapshot)) {
      searchAwaitingResult = false;
      matchCountIsCurrent.value = true;
    }
  }

  function followSearchSession() {
    stopFollowingSearchSession();
    const search = currentSearch;
    if (!search || typeof search.subscribe !== 'function') return;
    try {
      unsubscribeSearch = search.subscribe((event) => {
        if (search === currentSearch && event?.snapshot) syncFromSearchSnapshot(event.snapshot);
      });
    } catch {}
  }

  function stopFollowingSearchSession() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = null;
    const unsubscribe = unsubscribeSearch;
    unsubscribeSearch = null;
    try {
      unsubscribe?.();
    } catch {}
  }

  function resetState() {
    findQuery.value = '';
    replaceText.value = '';
    caseSensitive.value = false;
    ignoreDiacritics.value = false;
    regex.value = false;
    searchError.value = null;
    showReplace.value = false;
    matchCount.value = 0;
    activeMatchIndex.value = -1;
    replaceRowAvailable.value = false;
    canReplaceState.value = true;
    canReplaceAllState.value = true;
    replacePending.value = false;
    markSearchStale();
  }

  function resolveConfig(): ResolvedFindReplaceConfig {
    const raw = typeof getFindReplaceConfig === 'function' ? getFindReplaceConfig() : undefined;

    if (raw === false || raw == null) {
      return { enabled: false, texts: defaultTexts, replaceEnabled: true };
    }

    if (raw === true) {
      return { enabled: true, texts: defaultTexts, replaceEnabled: true };
    }

    const cfg: FindReplaceConfig = typeof raw === 'object' ? raw : {};

    if (cfg.component != null && typeof cfg.render === 'function') {
      throw new Error('Search configuration cannot provide both "component" and "render". Use one or the other.');
    }

    const texts: ResolvedFindReplaceTexts = {
      findPlaceholder: cfg.findPlaceholder ?? defaultTexts.findPlaceholder,
      findAriaLabel: cfg.findAriaLabel ?? defaultTexts.findAriaLabel,
      replacePlaceholder: cfg.replacePlaceholder ?? defaultTexts.replacePlaceholder,
      replaceAriaLabel: cfg.replaceAriaLabel ?? defaultTexts.replaceAriaLabel,
      noResultsLabel: cfg.noResultsLabel ?? defaultTexts.noResultsLabel,
      previousMatchLabel: cfg.previousMatchLabel ?? defaultTexts.previousMatchLabel,
      previousMatchAriaLabel: cfg.previousMatchAriaLabel ?? defaultTexts.previousMatchAriaLabel,
      nextMatchLabel: cfg.nextMatchLabel ?? defaultTexts.nextMatchLabel,
      nextMatchAriaLabel: cfg.nextMatchAriaLabel ?? defaultTexts.nextMatchAriaLabel,
      closeLabel: cfg.closeLabel ?? defaultTexts.closeLabel,
      closeAriaLabel: cfg.closeAriaLabel ?? defaultTexts.closeAriaLabel,
      replaceLabel: cfg.replaceLabel ?? defaultTexts.replaceLabel,
      replaceAllLabel: cfg.replaceAllLabel ?? defaultTexts.replaceAllLabel,
      toggleReplaceLabel: cfg.toggleReplaceLabel ?? defaultTexts.toggleReplaceLabel,
      toggleReplaceAriaLabel: cfg.toggleReplaceAriaLabel ?? defaultTexts.toggleReplaceAriaLabel,
      matchCaseLabel: cfg.matchCaseLabel ?? defaultTexts.matchCaseLabel,
      matchCaseAriaLabel: cfg.matchCaseAriaLabel ?? defaultTexts.matchCaseAriaLabel,
      regexLabel: cfg.regexLabel ?? defaultTexts.regexLabel,
      regexAriaLabel: cfg.regexAriaLabel ?? defaultTexts.regexAriaLabel,
      invalidPatternLabel: cfg.invalidPatternLabel ?? defaultTexts.invalidPatternLabel,
      ignoreDiacriticsLabel: cfg.ignoreDiacriticsLabel ?? defaultTexts.ignoreDiacriticsLabel,
      ignoreDiacriticsAriaLabel: cfg.ignoreDiacriticsAriaLabel ?? defaultTexts.ignoreDiacriticsAriaLabel,
    };

    return {
      enabled: true,
      texts,
      replaceEnabled: cfg.replaceEnabled ?? true,
      includeDeletedText: cfg.includeDeletedText ?? false,
      component: cfg.component,
      props: cfg.props,
      render: cfg.render,
      resolver: cfg.resolver,
      floating: cfg.floating && typeof cfg.floating === 'object' ? cfg.floating : undefined,
    };
  }

  function resolveRendering(config: ResolvedFindReplaceConfig, resolverCtx: FindReplaceContext): FindReplaceRendering {
    if (typeof config.resolver === 'function') {
      const resolution = config.resolver(resolverCtx);

      if (resolution != null && resolution.type !== 'default') {
        if (resolution.type === 'none') return { suppressed: true };
        if (resolution.type === 'custom') {
          warnDeprecatedOnce(
            'search.resolver.custom',
            vueComponentDeprecation(
              "A Search `resolver` result of `{ type: 'custom', component }`",
              'Build your own Search UI with `superdoc.ui.search` instead.',
            ),
          );
          return { component: resolution.component, props: resolution.props };
        }
        if (resolution.type === 'external') return { render: resolution.render };
      }
    }

    if (config.component != null) {
      warnDeprecatedOnce(
        'search.component',
        vueComponentDeprecation(
          'The Search `component` option (`ui.search` or `modules.surfaces.findReplace`)',
          'Build your own Search UI with `superdoc.ui.search` instead.',
        ),
      );
      return { component: config.component, props: config.props };
    }
    if (typeof config.render === 'function') return { render: config.render };

    return { builtin: true };
  }

  function createHandle(config: ResolvedFindReplaceConfig, closeFn: (reason?: unknown) => void): FindReplaceHandle {
    return {
      findQuery,
      replaceText,
      caseSensitive,
      ignoreDiacritics,
      regex,
      showReplace,
      matchCount,
      activeMatchIndex,
      matchLabel,
      hasMatches,
      canReplace: canReplaceComputed,
      canReplaceAll: canReplaceAllComputed,
      replaceCanMutate: replaceRowAvailable,
      replacePending,
      ignoreDiacriticsSupported,
      regexSupported,
      searchError,
      replaceEnabled: config.replaceEnabled ?? true,
      texts: config.texts,
      goNext,
      goPrev,
      replaceCurrent,
      replaceAll,
      registerFocusFn: (fn) => {
        focusFindInputFn = fn;
      },
      close: (reason) => closeFn(reason),
    };
  }

  function wrapHandleForExternal(handle: FindReplaceHandle) {
    return {
      get findQuery() {
        return handle.findQuery.value;
      },
      set findQuery(v) {
        handle.findQuery.value = v;
      },
      get replaceText() {
        return handle.replaceText.value;
      },
      set replaceText(v) {
        handle.replaceText.value = v;
      },
      get caseSensitive() {
        return handle.caseSensitive.value;
      },
      set caseSensitive(v) {
        handle.caseSensitive.value = v;
      },
      get ignoreDiacritics() {
        return handle.ignoreDiacritics.value;
      },
      set ignoreDiacritics(v) {
        handle.ignoreDiacritics.value = v;
      },
      get regex() {
        return handle.regex.value;
      },
      set regex(v) {
        handle.regex.value = v;
      },
      get regexSupported() {
        return handle.regexSupported.value;
      },
      get searchError() {
        return handle.searchError.value;
      },
      get replaceCanMutate() {
        return handle.replaceCanMutate.value;
      },
      get showReplace() {
        return handle.showReplace.value;
      },
      set showReplace(v) {
        handle.showReplace.value = v;
      },
      get matchCount() {
        return handle.matchCount.value;
      },
      get activeMatchIndex() {
        return handle.activeMatchIndex.value;
      },
      get matchLabel() {
        return handle.matchLabel.value;
      },
      get hasMatches() {
        return handle.hasMatches.value;
      },
      get canReplace() {
        return handle.canReplace.value;
      },
      get canReplaceAll() {
        return handle.canReplaceAll ? handle.canReplaceAll.value : handle.canReplace.value;
      },
      get replacePending() {
        return handle.replacePending.value;
      },
      get ignoreDiacriticsSupported() {
        return handle.ignoreDiacriticsSupported.value;
      },
      replaceEnabled: handle.replaceEnabled,
      texts: handle.texts,
      goNext: handle.goNext,
      goPrev: handle.goPrev,
      replaceCurrent: handle.replaceCurrent,
      replaceAll: handle.replaceAll,
      registerFocusFn: handle.registerFocusFn,
      close: handle.close,
    };
  }

  function clearEditorSession(editor: Editor | null | undefined) {
    if (!editor) return;
    if (currentSearch && editor === currentEditor) {
      try {
        currentSearch.clear();
      } catch {}
    }
  }

  function wouldOpen() {
    try {
      if (destroyed) return false;
      if (!getSurfaceManager()) return false;
      if (!getActiveEditor()) return false;

      if (currentSurfaceHandle && isOpen.value) return true;

      const config = resolveConfig();
      if (!config.enabled) return false;

      const resolverCtx: FindReplaceContext = { texts: config.texts, replaceEnabled: config.replaceEnabled ?? true };
      const resolution = resolveRendering(config, resolverCtx);
      if (resolution.suppressed) return false;

      const search = resolveSearch();
      if (!search) return false;
      try {
        if (search.getSnapshot?.().available !== true) return false;
      } catch {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  async function open() {
    if (destroyed) return;

    const manager = getSurfaceManager();
    if (!manager) return;

    if (currentSurfaceHandle && isOpen.value) {
      focusFindInputFn?.();
      return;
    }

    if (opening) return;
    opening = true;

    try {
      const editor = getActiveEditor();
      if (!editor) {
        opening = false;
        return;
      }

      const config = resolveConfig();
      if (!config.enabled) {
        opening = false;
        return;
      }

      const resolverCtx: FindReplaceContext = { texts: config.texts, replaceEnabled: config.replaceEnabled ?? true };
      const resolution = resolveRendering(config, resolverCtx);

      if (resolution.suppressed) {
        opening = false;
        return;
      }

      resetState();
      currentTexts = config.texts;
      currentReplaceEnabled = config.replaceEnabled ?? true;

      const floatingOptions: SearchFloatingConfig = {
        placement: 'top-right',
        autoFocus: true,
        width: 420,
        ...config.floating,
      };

      if (currentEditor && currentEditor !== editor) {
        clearEditorSession(currentEditor);
      }
      currentEditor = editor;
      currentSearch = resolveSearch();
      regexSupported.value = Boolean(currentSearch);
      if (currentSearch) {
        try {
          applySlice(currentSearch.getSnapshot());
        } catch {}
      }
      focusFindInputFn = null;

      let lateCloseFn: (reason?: unknown) => void = () => {};

      const handle = createHandle(config, (reason) => lateCloseFn(reason));

      let surfaceHandle: SurfaceHandle;

      if (resolution.component) {
        surfaceHandle = manager.open({
          mode: 'floating',
          ariaLabel: config.texts.findAriaLabel,
          closeOnEscape: true,
          floating: floatingOptions,
          component: markRawComponent(resolution.component),
          props: { ...resolution.props, findReplace: handle },
        });
      } else if (resolution.render) {
        const userRender = resolution.render;
        surfaceHandle = manager.open({
          mode: 'floating',
          ariaLabel: config.texts.findAriaLabel,
          closeOnEscape: true,
          floating: floatingOptions,
          render: (ctx) =>
            userRender({
              container: ctx.container,
              findReplace: wrapHandleForExternal(handle),
              resolve: ctx.resolve,
              close: ctx.close,
              surfaceId: ctx.surfaceId,
              mode: ctx.mode,
            }),
        });
      } else {
        let FindReplacePopover: unknown;
        try {
          const mod = await import('../components/popovers/FindReplacePopover.vue');
          FindReplacePopover = mod.default;
        } catch {
          opening = false;
          return;
        }

        if (destroyed || (currentSurfaceHandle && isOpen.value)) {
          opening = false;
          return;
        }

        const freshEditor = getActiveEditor() || editor;
        if (currentEditor !== freshEditor) {
          clearEditorSession(currentEditor);
          currentEditor = freshEditor;
          currentSearch = resolveSearch();
        }

        surfaceHandle = manager.open({
          mode: 'floating',
          ariaLabel: config.texts.findAriaLabel,
          component: markRawComponent(FindReplacePopover),
          closeOnEscape: true,
          floating: floatingOptions,
          props: { findReplace: handle, isSearchSettled: () => matchCountIsCurrent.value },
        });
      }

      lateCloseFn = (reason) => surfaceHandle.close(reason ?? 'programmatic');
      currentSurfaceHandle = surfaceHandle;
      isOpen.value = true;
      opening = false;

      followSearchSession();

      const handleId = surfaceHandle.id;

      void surfaceHandle.result.then(() => {
        if (currentSurfaceHandle?.id === handleId) {
          stopFollowingSearchSession();
          clearEditorSession(currentEditor);
          currentSurfaceHandle = null;
          isOpen.value = false;
          focusFindInputFn = null;
        } else {
          clearEditorSession(editor !== currentEditor ? editor : null);
        }
      });
    } catch (err) {
      opening = false;
      throw err;
    }
  }

  function close() {
    if (currentSurfaceHandle) {
      currentSurfaceHandle.close('programmatic');
    }
  }

  if (activeEditorRef) {
    watch(activeEditorRef, (newEditor, oldEditor) => {
      if (!isOpen.value || !currentSurfaceHandle) return;
      if (newEditor === oldEditor) return;

      clearEditorSession(oldEditor);
      close();
    });
  }

  function destroy() {
    destroyed = true;
    stopFollowingSearchSession();
    close();
    currentEditor = null;
    currentSearch = null;
    focusFindInputFn = null;
  }

  return {
    open,
    close,
    isOpen,
    wouldOpen,
    destroy,
  };
}
