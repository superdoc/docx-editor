import { describe, it, expect, vi } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import { nextTick, ref, computed } from 'vue';
import FindReplacePopover from './FindReplacePopover.vue';
import { surfaceRequest } from '../../test-support/surface-request.js';
import type {
  DirectSurfaceRequest,
  FindReplaceHandle,
  ResolvedFindReplaceTexts,
  SurfaceHandle,
  SurfaceRequest,
} from '../../core/types/index.js';
import { ENGLISH_I18N, loadSuperDocI18n, type SuperDocI18n } from '../../core/i18n/create-i18n.js';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { iconOverridesKey, normalizeIconOverrides } from '@superdoc/common/icons/registry';
import { useFindReplace } from '../../composables/use-find-replace.js';
import { createSearchHandle } from '../../public/ui/search-handle.js';
import type { SearchSnapshot, SnapshotSubscribable, Subscribable } from '../../public/ui/types.js';

const DEFAULT_TEXTS: ResolvedFindReplaceTexts = {
  findPlaceholder: 'Find',
  findAriaLabel: 'Find text',
  replacePlaceholder: 'Replace',
  replaceAriaLabel: 'Replace text',
  noResultsLabel: 'No results',
  previousMatchLabel: 'Previous',
  previousMatchAriaLabel: 'Previous',
  nextMatchLabel: 'Next',
  nextMatchAriaLabel: 'Next',
  closeLabel: 'Close',
  closeAriaLabel: 'Close',
  replaceLabel: 'Replace',
  replaceAllLabel: 'All',
  toggleReplaceLabel: 'Toggle replace',
  toggleReplaceAriaLabel: 'Toggle replace',
  matchCaseLabel: 'Aa',
  matchCaseAriaLabel: 'Match case',
  ignoreDiacriticsLabel: 'ä≡a',
  ignoreDiacriticsAriaLabel: 'Ignore diacritics',
  regexLabel: '.*',
  regexAriaLabel: 'Use regular expression',
  invalidPatternLabel: 'Invalid pattern',
};

function createHandle(overrides: { stealFocusInto?: HTMLElement; handle?: Partial<FindReplaceHandle> } = {}) {
  const findQuery = ref('Lorem');
  const replaceText = ref('');
  const caseSensitive = ref(false);
  const ignoreDiacritics = ref(false);
  const showReplace = ref(false);
  const matchCount = ref(16);
  const activeMatchIndex = ref(0);

  return {
    findQuery,
    replaceText,
    caseSensitive,
    ignoreDiacritics,
    showReplace,
    matchCount,
    activeMatchIndex,
    matchLabel: computed(() => `${activeMatchIndex.value + 1} of ${matchCount.value}`),
    hasMatches: computed(() => matchCount.value > 0),
    canReplace: computed(() => true),
    replacePending: ref(false),
    replaceCanMutate: ref(true),
    ignoreDiacriticsSupported: ref(true),
    regexSupported: ref(false),
    regex: ref(false),
    searchError: ref<string | null>(null),
    replaceEnabled: true,
    texts: { ...DEFAULT_TEXTS },
    goNext: vi.fn(() => overrides.stealFocusInto?.focus()),
    goPrev: vi.fn(() => overrides.stealFocusInto?.focus()),
    replaceCurrent: vi.fn(),
    replaceAll: vi.fn(),
    registerFocusFn: vi.fn(),
    close: vi.fn(),
    ...overrides.handle,
  } satisfies FindReplaceHandle;
}

function mountSurface(
  handle: FindReplaceHandle,
  i18n: SuperDocI18n = ENGLISH_I18N,
  icons: Record<string, string> = {},
) {
  return mount(FindReplacePopover, {
    global: { provide: { [SUPERDOC_I18N_KEY]: i18n, [iconOverridesKey as symbol]: normalizeIconOverrides(icons) } },
    attachTo: document.body,
    props: {
      surfaceId: 'fr-1',
      mode: 'floating',
      request: surfaceRequest(),
      resolve: vi.fn(),
      close: vi.fn(),
      findReplace: handle,
    },
  });
}

describe('FindReplacePopover — typing', () => {
  it('writes the typed find text to findQuery', async () => {
    const handle = createHandle();
    const wrapper = mountSurface(handle);

    await wrapper.find('.sd-find-replace__input--search').setValue('ipsum');

    expect(handle.findQuery.value).toBe('ipsum');
    wrapper.unmount();
  });

  it('writes the typed replace text to replaceText', async () => {
    const handle = createHandle({ handle: { showReplace: ref(true) } });
    const wrapper = mountSurface(handle);

    const [, replaceInput] = wrapper.findAll('input[type="text"]');
    await replaceInput.setValue('dolor');

    expect(handle.replaceText.value).toBe('dolor');
    wrapper.unmount();
  });

  it('turns spell checking off for the literal find and replace text', () => {
    const wrapper = mountSurface(createHandle({ handle: { showReplace: ref(true) } }));

    expect(wrapper.findAll('input[type="text"]').map((input) => input.attributes('spellcheck'))).toEqual([
      'false',
      'false',
    ]);
    wrapper.unmount();
  });
});

describe('FindReplacePopover — keyboard focus (SD-3045)', () => {
  it('keeps focus on the find input after pressing Enter, even when goNext steals focus to another element', async () => {
    const stealTarget = document.createElement('div');
    stealTarget.tabIndex = -1;
    document.body.appendChild(stealTarget);

    try {
      const handle = createHandle({ stealFocusInto: stealTarget });
      const wrapper = mountSurface(handle);
      const input = wrapper.find<HTMLInputElement>('.sd-find-replace__input').element;
      input.focus();
      expect(document.activeElement).toBe(input);

      await wrapper.find('.sd-find-replace__input').trigger('keydown', { key: 'Enter' });
      await nextTick();

      expect(handle.goNext).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(input);

      wrapper.unmount();
    } finally {
      stealTarget.remove();
    }
  });

  it('keeps focus on the find input after Shift+Enter (previous match)', async () => {
    const stealTarget = document.createElement('div');
    stealTarget.tabIndex = -1;
    document.body.appendChild(stealTarget);

    try {
      const handle = createHandle({ stealFocusInto: stealTarget });
      const wrapper = mountSurface(handle);
      const input = wrapper.find<HTMLInputElement>('.sd-find-replace__input').element;
      input.focus();

      await wrapper.find('.sd-find-replace__input').trigger('keydown', { key: 'Enter', shiftKey: true });
      await nextTick();

      expect(handle.goPrev).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(input);

      wrapper.unmount();
    } finally {
      stealTarget.remove();
    }
  });

  it('prevents the default Enter behaviour so the editor never receives the keystroke', () => {
    const handle = createHandle();
    const wrapper = mountSurface(handle);
    const input = wrapper.find<HTMLInputElement>('.sd-find-replace__input').element;
    input.focus();

    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    wrapper.unmount();
  });

  it('restores focus without scrolling the document back to the find input', async () => {
    const stealTarget = document.createElement('div');
    stealTarget.tabIndex = -1;
    document.body.appendChild(stealTarget);

    try {
      const handle = createHandle({ stealFocusInto: stealTarget });
      const wrapper = mountSurface(handle);
      const input = wrapper.find<HTMLInputElement>('.sd-find-replace__input').element;

      const focusSpy = vi.spyOn(input, 'focus');
      input.focus();

      await wrapper.find('.sd-find-replace__input').trigger('keydown', { key: 'Enter' });
      await nextTick();

      const calls = focusSpy.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const restoreCall = calls[calls.length - 1];
      expect(restoreCall[0]).toEqual(expect.objectContaining({ preventScroll: true }));

      focusSpy.mockRestore();
      wrapper.unmount();
    } finally {
      stealTarget.remove();
    }
  });

  it('uses preventScroll on Shift+Enter focus restore too', async () => {
    const stealTarget = document.createElement('div');
    stealTarget.tabIndex = -1;
    document.body.appendChild(stealTarget);

    try {
      const handle = createHandle({ stealFocusInto: stealTarget });
      const wrapper = mountSurface(handle);
      const input = wrapper.find<HTMLInputElement>('.sd-find-replace__input').element;

      const focusSpy = vi.spyOn(input, 'focus');
      input.focus();

      await wrapper.find('.sd-find-replace__input').trigger('keydown', { key: 'Enter', shiftKey: true });
      await nextTick();

      const calls = focusSpy.mock.calls;
      const restoreCall = calls[calls.length - 1];
      expect(restoreCall[0]).toEqual(expect.objectContaining({ preventScroll: true }));

      focusSpy.mockRestore();
      wrapper.unmount();
    } finally {
      stealTarget.remove();
    }
  });

  it('restores focus to the find input after clicking the next-match button', async () => {
    const stealTarget = document.createElement('div');
    stealTarget.tabIndex = -1;
    document.body.appendChild(stealTarget);

    try {
      const handle = createHandle({ stealFocusInto: stealTarget });
      const wrapper = mountSurface(handle);
      const input = wrapper.find<HTMLInputElement>('.sd-find-replace__input').element;
      const focusSpy = vi.spyOn(input, 'focus');

      const buttons = wrapper.findAll('.sd-find-replace__btn--icon');
      const nextBtn = buttons[1];
      expect(nextBtn.exists()).toBe(true);

      await nextBtn.trigger('click');
      await nextTick();

      expect(handle.goNext).toHaveBeenCalledTimes(1);
      const focusCall = focusSpy.mock.calls.find((args) => args[0]?.preventScroll === true);
      expect(focusCall).toBeDefined();

      focusSpy.mockRestore();
      wrapper.unmount();
    } finally {
      stealTarget.remove();
    }
  });

  it('disables replace controls when canReplace is false (read-only) and hides the unsupported diacritics toggle', () => {
    const handle = createHandle({
      handle: {
        showReplace: ref(true),
        canReplace: computed(() => false),
        replacePending: ref(false),
        ignoreDiacriticsSupported: ref(false),
      },
    });
    const wrapper = mountSurface(handle);

    const actionButtons = wrapper.findAll('.sd-find-replace__btn--action');
    expect(actionButtons.length).toBe(2);
    for (const btn of actionButtons) {
      expect(btn.attributes('disabled')).toBeDefined();
    }
    const toggleButtons = wrapper.findAll('.sd-find-replace__btn--toggle');
    const labels = toggleButtons.map((b) => b.text());
    expect(labels).not.toContain('ä≡a');

    wrapper.unmount();
  });

  it('disables only Replace all when the session is truncated', () => {
    const handle = createHandle({
      handle: {
        showReplace: ref(true),
        canReplace: computed(() => true),
        canReplaceAll: computed(() => false),
        replacePending: ref(false),
      },
    });
    const wrapper = mountSurface(handle);

    const [replaceButton, replaceAllButton] = wrapper.findAll('.sd-find-replace__btn--action');
    expect(replaceButton.attributes('disabled')).toBeUndefined();
    expect(replaceAllButton.attributes('disabled')).toBeDefined();

    wrapper.unmount();
  });

  it('hides the replace expander and row entirely when the session cannot mutate (SD-3569)', () => {
    const handle = createHandle({
      handle: {
        showReplace: ref(true),
        canReplace: computed(() => false),
        replaceCanMutate: ref(false),
        replacePending: ref(false),
      },
    });
    const wrapper = mountSurface(handle);

    expect(wrapper.find('.sd-find-replace__btn--expander').exists()).toBe(false);
    expect(wrapper.findAll('.sd-find-replace__btn--action').length).toBe(0);
    expect(wrapper.findAll('input').length).toBe(1);

    wrapper.unmount();
  });

  it('disables replace controls while a replace is pending', () => {
    const handle = createHandle({
      handle: {
        showReplace: ref(true),
        canReplace: computed(() => true),
        replacePending: ref(true),
        ignoreDiacriticsSupported: ref(true),
      },
    });
    const wrapper = mountSurface(handle);
    const actionButtons = wrapper.findAll('.sd-find-replace__btn--action');
    for (const btn of actionButtons) {
      expect(btn.attributes('disabled')).toBeDefined();
    }
    wrapper.unmount();
  });

  it('restores focus to the find input after clicking the previous-match button', async () => {
    const stealTarget = document.createElement('div');
    stealTarget.tabIndex = -1;
    document.body.appendChild(stealTarget);

    try {
      const handle = createHandle({ stealFocusInto: stealTarget });
      const wrapper = mountSurface(handle);
      const input = wrapper.find<HTMLInputElement>('.sd-find-replace__input').element;
      const focusSpy = vi.spyOn(input, 'focus');

      const buttons = wrapper.findAll('.sd-find-replace__btn--icon');
      const prevBtn = buttons[0];

      await prevBtn.trigger('click');
      await nextTick();

      expect(handle.goPrev).toHaveBeenCalledTimes(1);
      const focusCall = focusSpy.mock.calls.find((args) => args[0]?.preventScroll === true);
      expect(focusCall).toBeDefined();

      focusSpy.mockRestore();
      wrapper.unmount();
    } finally {
      stealTarget.remove();
    }
  });
});

describe('FindReplacePopover — interface lang', () => {
  it('adds no lang with no locale', () => {
    const wrapper = mountSurface(createHandle({ handle: { showReplace: ref(true) } }));
    expect(wrapper.findAll('[lang]')).toHaveLength(0);
    wrapper.unmount();
  });

  it('tags the surface root once; controls, count and inputs inherit it', async () => {
    const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
    const wrapper = mountSurface(createHandle({ handle: { showReplace: ref(true) } }), portuguese);
    expect(wrapper.findAll('[lang]').map((element) => element.classes()[0])).toEqual(['sd-find-replace']);
    expect(wrapper.attributes('lang')).toBe('pt-BR');
    for (const element of wrapper.findAll('button, input, .sd-find-replace__count')) {
      expect(element.element.closest('[lang]')?.getAttribute('lang')).toBe('pt-BR');
    }
    wrapper.unmount();
  });
});

describe('FindReplacePopover — icons', () => {
  const glyphs = (wrapper: ReturnType<typeof mountSurface>) =>
    wrapper.findAll('svg').map((svg) => ({
      size: svg.attributes('width'),
      paths: svg.findAll('path').map((path) => path.attributes('d')),
    }));

  it('draws the built-in glyphs at their sizes', () => {
    const wrapper = mountSurface(createHandle());
    expect(glyphs(wrapper)).toEqual([
      { size: '14', paths: ['M6 3.5 10.5 8 6 12.5'] },
      {
        size: '15',
        paths: [
          'M7 1a6 6 0 1 0 3.7 10.7l3.3 3.3 1-1-3.3-3.3A6 6 0 0 0 7 1Zm0 1.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z',
        ],
      },
      { size: '16', paths: ['M10 3.5 5.5 8 10 12.5'] },
      { size: '16', paths: ['M6 3.5 10.5 8 6 12.5'] },
      { size: '16', paths: ['m4.5 4.5 7 7m0-7-7 7'] },
    ]);
    wrapper.unmount();
  });

  it('renders configured icons while each button keeps its accessible name', () => {
    const custom = '<svg viewBox="0 0 24 24"><path d="M1 1h22v22H1z"/></svg>';
    const wrapper = mountSurface(createHandle(), ENGLISH_I18N, {
      'find-toggle-replace': custom,
      'find-search': custom,
      'find-previous': custom,
      'find-next': custom,
      'find-close': custom,
    });
    const icons = wrapper.findAll('.sd-icon');
    expect(icons).toHaveLength(5);
    expect(icons.map((icon) => icon.element.closest('button')?.getAttribute('aria-label') ?? null)).toEqual([
      'Toggle replace',
      null,
      'Previous',
      'Next',
      'Close',
    ]);
    expect(icons[1].classes()).toContain('sd-find-replace__search-icon');
    expect(icons[0].classes()).toContain('sd-find-replace__expander-icon');
    wrapper.unmount();
  });
});

describe('FindReplaceSurface — match count status', () => {
  it('keeps an empty status region ready and announces the count once typing pauses', async () => {
    vi.useFakeTimers();
    try {
      const handle = createHandle();
      const wrapper = mountSurface(handle);
      const status = wrapper.get('[role="status"]');
      expect(status.attributes('aria-live')).toBe('polite');
      expect(status.attributes('aria-atomic')).toBe('true');
      expect(status.text()).toBe('');
      expect(wrapper.get('.sd-find-replace__count').attributes('aria-hidden')).toBe('true');
      vi.advanceTimersByTime(500);
      await nextTick();
      expect(status.text()).toBe('1 of 16');

      handle.findQuery.value = 'Lor';
      handle.matchCount.value = 20;
      await nextTick();
      vi.advanceTimersByTime(200);
      handle.matchCount.value = 0;
      handle.searchError.value = null;
      await nextTick();
      handle.matchCount.value = 3;
      await nextTick();
      vi.advanceTimersByTime(499);
      await nextTick();
      expect(status.text()).toBe('');
      expect(wrapper.get('.sd-find-replace__count').text()).toBe('1 of 3');
      vi.advanceTimersByTime(1);
      await nextTick();
      expect(status.text()).toBe('1 of 3');

      handle.findQuery.value = '';
      await nextTick();
      vi.advanceTimersByTime(500);
      await nextTick();
      expect(status.text()).toBe('');
      expect(wrapper.find('.sd-find-replace__count').exists()).toBe(false);
      wrapper.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('announces a second search that reads the same as the first', async () => {
    vi.useFakeTimers();
    try {
      const handle = createHandle({
        handle: { matchLabel: computed(() => 'No results'), hasMatches: computed(() => false) },
      });
      handle.findQuery.value = 'zzz';
      const wrapper = mountSurface(handle);
      const status = wrapper.get('[role="status"]');
      vi.advanceTimersByTime(500);
      await nextTick();
      expect(status.text()).toBe('No results');

      handle.findQuery.value = 'qqq';
      await nextTick();
      expect(status.text()).toBe('');
      vi.advanceTimersByTime(500);
      await nextTick();
      expect(status.text()).toBe('No results');
      wrapper.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a pending status when the query changes before it is written', async () => {
    vi.useFakeTimers();
    try {
      const handle = createHandle();
      const wrapper = mountSurface(handle);
      const status = wrapper.get('[role="status"]');
      vi.advanceTimersByTime(500);
      await nextTick();

      handle.matchCount.value = 5;
      await nextTick();
      vi.advanceTimersByTime(450);
      handle.findQuery.value = 'Lorem ip';
      await nextTick();
      vi.advanceTimersByTime(100);
      await nextTick();
      expect(status.text()).toBe('');

      handle.matchCount.value = 2;
      await nextTick();
      vi.advanceTimersByTime(500);
      await nextTick();
      expect(status.text()).toBe('1 of 2');
      wrapper.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

function snapshotHandle(sub: Subscribable<SearchSnapshot>): SnapshotSubscribable<SearchSnapshot> {
  return {
    get: () => sub.get(),
    getSnapshot: () => sub.get(),
    observe: (listener) => sub.subscribe(listener),
    subscribe: (listener) => sub.subscribe((snapshot) => listener({ snapshot })),
  };
}

async function mountWithSlowSearch() {
  let finishSearch: (result: unknown) => void = () => {};
  let failSearch: () => void = () => {};
  let editorState: unknown = null;
  const editSearch = {
    query: vi.fn((input: { query: string }): unknown => {
      if (input.query === '') return (editorState = null);
      return new Promise((resolve, reject) => {
        finishSearch = (result) => {
          editorState = result;
          resolve(result);
        };
        failSearch = () => reject(new Error('search failed'));
      });
    }),
    getState: vi.fn(() => editorState),
  };
  const { handle: search } = createSearchHandle({
    editCommandSearch: () => editSearch,
    editCommandState: () => null,
    snapshotHandle,
    isDisposed: () => false,
    onDocumentReset: () => {},
    onDocumentModeChange: () => {},
  });
  const open = vi.fn(
    (_request: SurfaceRequest): SurfaceHandle => ({
      id: 'find-1',
      mode: 'floating',
      close: vi.fn(),
      result: new Promise<never>(() => {}),
    }),
  );
  const findReplace = useFindReplace({
    getSurfaceManager: () => ({ open }),
    getActiveEditor: () => ({ editorVersion: 2 }),
    getFindReplaceConfig: () => true,
    getSuperDocUI: () => ({ search }),
  });
  await findReplace.open();
  const request = open.mock.calls[0][0] as DirectSurfaceRequest;
  const wrapper = mount(request.component as typeof FindReplacePopover, {
    global: { provide: { [SUPERDOC_I18N_KEY]: ENGLISH_I18N } },
    attachTo: document.body,
    props: { ...request.props, surfaceId: 'find-1', request: surfaceRequest() } as never,
  });
  const status = wrapper.get('[role="status"]');
  const announced: string[] = [];
  const observer = new MutationObserver(() => announced.push(status.text()));
  observer.observe(status.element, { childList: true, characterData: true, subtree: true });
  return {
    wrapper,
    status,
    announced,
    editSearch,
    finishSearch: (result: unknown) => finishSearch(result),
    failSearch: () => failSearch(),
    unmount() {
      observer.disconnect();
      wrapper.unmount();
      findReplace.destroy();
    },
  };
}

describe('FindReplaceSurface — match count status with a slow search', () => {
  it('reads nothing until a search slower than the quiet period finishes, then reads its count once', async () => {
    vi.useFakeTimers();
    try {
      const { wrapper, status, announced, editSearch, finishSearch, unmount } = await mountWithSlowSearch();

      await wrapper.get('.sd-find-replace__input--search').setValue('Lorem');
      vi.advanceTimersByTime(1500);
      await nextTick();
      expect(editSearch.query).toHaveBeenCalledWith(expect.objectContaining({ query: 'Lorem' }));
      expect(wrapper.get('.sd-find-replace__count').text()).toBe('No results');
      expect(status.text()).toBe('');

      finishSearch({ query: 'Lorem', total: 3, activeIndex: 0 });
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      await nextTick();
      expect(wrapper.get('.sd-find-replace__count').text()).toBe('1 of 3');
      vi.advanceTimersByTime(2000);
      await nextTick();
      await Promise.resolve();
      expect(status.text()).toBe('1 of 3');
      expect(announced.filter(Boolean)).toEqual(['1 of 3']);

      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops waiting when the search fails and reads the label the surface shows', async () => {
    vi.useFakeTimers();
    try {
      const { wrapper, status, failSearch, unmount } = await mountWithSlowSearch();

      await wrapper.get('.sd-find-replace__input--search').setValue('Lorem');
      vi.advanceTimersByTime(1500);
      await nextTick();
      expect(status.text()).toBe('');

      failSearch();
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      await nextTick();
      vi.advanceTimersByTime(2000);
      await nextTick();
      await Promise.resolve();
      const shownLabel = wrapper.get('.sd-find-replace__count').text();
      expect(shownLabel).not.toBe('');
      expect(status.text()).toBe(shownLabel);

      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
