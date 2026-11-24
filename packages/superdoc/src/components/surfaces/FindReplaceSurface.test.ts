import { describe, it, expect, vi } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import { nextTick, ref, computed } from 'vue';
import FindReplaceSurface from './FindReplaceSurface.vue';
import { surfaceRequest } from '../../test-support/surface-request.js';
import type { FindReplaceHandle, ResolvedFindReplaceTexts } from '../../core/types/index.js';
import { ENGLISH_I18N, loadSuperDocI18n, type SuperDocI18n } from '../../core/i18n/create-i18n.js';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';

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

/**
 * Build a ref-shaped findReplace handle that mirrors what useFindReplace provides.
 * goNext / goPrev simulate the real Search extension behaviour of focusing the
 * editor view (which is what causes SD-3045 in production) by moving focus to a
 * detached element supplied via `stealFocusInto`.
 */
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

function mountSurface(handle: FindReplaceHandle, i18n: SuperDocI18n = ENGLISH_I18N) {
  return mount(FindReplaceSurface, {
    global: { provide: { [SUPERDOC_I18N_KEY]: i18n } },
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

describe('FindReplaceSurface — typing', () => {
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

describe('FindReplaceSurface — keyboard focus (SD-3045)', () => {
  it('keeps focus on the find input after pressing Enter, even when goNext steals focus to another element', async () => {
    // The editor view focus steal is the real-world cause of SD-3045 — simulate it
    // with a detached div that goNext focuses synchronously, matching the Search
    // extension's editor.view.focus() side effect.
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

  // SD-3045 follow-up (Luccas's PR review comment on #3240): pressing Enter
  // when the next match is on a different page must not undo the
  // document renderer scroll that goNext just performed. The
  // surface is rendered in the normal document flow, so the browser's
  // default "scroll input into view" behaviour on .focus() snaps the
  // document back to wherever the find input is, hiding the new match. The
  // fix is to restore focus with { preventScroll: true } so the document
  // scroll stays where goNext placed it.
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

      // After Enter, the surface restores focus to the input. That focus call
      // must pass preventScroll so the browser does not scroll the document
      // back to the input — otherwise the goNext scroll is undone for any
      // match on a different page.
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

  // SD-3045 holistic: clicking the next/prev buttons must also restore focus to
  // the input — otherwise the button receives focus and the browser scrolls
  // the document back to the (off-screen) find bar, undoing the goNext scroll
  // exactly the same way pressing Enter without focus restore did.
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
      // First two icon buttons are prev (▲) and next (▼); third is close.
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
    // The ignore-diacritics toggle button is hidden for the V2 driver.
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

describe('FindReplaceSurface — interface lang', () => {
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
