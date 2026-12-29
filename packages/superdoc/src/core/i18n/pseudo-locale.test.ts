import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { computed, nextTick, ref, type App } from 'vue';
import { trackedChangeLabel } from '@superdoc/contracts';
import { BuiltInToolbar } from '../../internal/toolbar/built-in-toolbar.js';
import { normalizeUiConfig } from '../config/normalize-ui-config.js';
import { createHighContrastMode } from '../../composables/use-high-contrast-mode.js';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { localizedFindReplaceTexts } from '../../composables/use-find-replace.js';
import { localizedPasswordPromptTexts } from '../../composables/use-password-prompt.js';
import { useSuperdocStore } from '../../stores/superdoc-store.js';
import { useCommentsStore } from '../../stores/comments-store.js';
import useComment from '../../components/CommentsLayer/use-comment.js';
import PdfViewer from '../../components/PdfViewer/PdfViewer.vue';
import Ruler from '@superdoc/common/components/editor/Ruler.vue';
import CommentDialog from '../../components/CommentsLayer/CommentDialog.vue';
import FindReplacePopover from '../../components/popovers/FindReplacePopover.vue';
import WatermarkDialog from '../../components/dialogs/WatermarkDialog.vue';
import PasswordPromptDialog from '../../components/dialogs/PasswordPromptDialog.vue';
import type { WatermarkDialogModel, WatermarkDialogSnapshot } from '../../public/ui/watermark-dialog-state.js';
import { createWatermarkDraft } from '../../public/ui/watermark-draft.js';
import type { FindReplaceHandle, PasswordPromptAttemptResult } from '../types/index.js';
import { globalPropertiesWith } from '../../test-support/global-properties.js';
import { surfaceRequest } from '../../test-support/surface-request.js';
import { TOOLBAR_POPUP_SURFACES, propsFor } from '../../test-support/toolbar-popup-surfaces.js';
import { COMMENT_USER, COMMENTS_SURFACES } from '../../test-support/comments-surfaces.js';
import { renderedComponentFiles } from '../../test-support/rendered-components.js';
import { findUnlocalizedText, loadPseudoI18n } from '../../test-support/pseudo-locale.js';

const pseudo = await loadPseudoI18n();
const SRC_ROOT = join(__dirname, '../..');

const covered = new Set<string>();
const wrappers: VueWrapper[] = [];
const toolbars: BuiltInToolbar[] = [];

function cover(...roots: (VueWrapper | App | null | undefined)[]) {
  for (const root of roots) {
    for (const file of renderedComponentFiles(root)) covered.add(relative(SRC_ROOT, file));
  }
}

function checked(root: Element, surface: string): string[] {
  return findUnlocalizedText(root).map((finding) => `${surface}: ${finding}`);
}

function unique(findings: readonly string[]): string[] {
  return [...new Set(findings)];
}

beforeEach(() => {
  setActivePinia(createPinia());
  useSuperdocStore().user = COMMENT_USER;
});

afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  for (const toolbar of toolbars.splice(0)) toolbar.destroy();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type FindReplaceState = 'matches' | 'no results' | 'invalid pattern';

function findReplaceHandle(state: FindReplaceState): FindReplaceHandle {
  const texts = localizedFindReplaceTexts(pseudo.t);
  const matchCount = ref(state === 'matches' ? 16 : 0);
  const activeMatchIndex = ref(0);
  const findQuery = ref('Lorem');
  return {
    findQuery,
    replaceText: ref(''),
    caseSensitive: ref(false),
    ignoreDiacritics: ref(false),
    showReplace: ref(true),
    matchCount,
    activeMatchIndex,
    matchLabel: computed(() =>
      matchCount.value === 0
        ? texts.noResultsLabel
        : pseudo.t('search.matchCount', { current: activeMatchIndex.value + 1, total: matchCount.value }),
    ),
    hasMatches: computed(() => matchCount.value > 0),
    canReplace: computed(() => true),
    replacePending: ref(false),
    replaceCanMutate: ref(true),
    ignoreDiacriticsSupported: ref(true),
    regexSupported: ref(true),
    regex: ref(false),
    searchError: ref<string | null>(state === 'invalid pattern' ? texts.invalidPatternLabel : null),
    replaceEnabled: true,
    texts,
    goNext: vi.fn(),
    goPrev: vi.fn(),
    replaceCurrent: vi.fn(),
    replaceAll: vi.fn(),
    registerFocusFn: vi.fn(),
    close: vi.fn(),
  };
}

function watermarkModel(state: Partial<WatermarkDialogSnapshot>): WatermarkDialogModel {
  const snapshot: WatermarkDialogSnapshot = {
    phase: 'editing',
    draft: createWatermarkDraft(),
    sections: [{ id: 'section-1', label: pseudo.t('watermark.sectionLabel', { number: 1 }) }],
    sectionId: null,
    variant: 'all',
    items: [],
    selectedIds: [],
    fonts: [{ value: 'Calibri', label: 'Calibri' }],
    dirty: true,
    canApply: true,
    error: null,
    stale: false,
    readonlyReason: null,
    impact: pseudo.t('watermark.impactNone'),
    impactDetails: [pseudo.t('watermark.sectionLabel', { number: 1 })],
    preview: null,
    ...state,
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    patchDraft: vi.fn(),
    setScope: vi.fn(),
    selectWatermarks: vi.fn(),
    apply: vi.fn(async () => {}),
    reload: vi.fn(async () => {}),
  };
}

describe('pseudo-locale: every built-in surface shows only catalog text', () => {
  it('PDF file and page loading', async () => {
    const page = {
      pageNumber: 1,
      getViewport: () => ({ width: 200, height: 300 }),
      render: () => ({ promise: new Promise(() => {}), cancel: vi.fn() }),
      cleanup: vi.fn(),
    };
    const pdfLib = {
      TextLayer: undefined,
      getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => page }) }),
    };
    const wrapper = mount(PdfViewer, {
      props: { file: new Blob(['PDF']), config: { pdfLib } },
      global: { provide: { [SUPERDOC_I18N_KEY]: pseudo } },
    });
    wrappers.push(wrapper);
    expect(wrapper.text()).toContain(pseudo.t('common.pdfLoading'));
    expect(checked(wrapper.element, 'PDF file')).toEqual([]);
    await vi.waitFor(() => expect(wrapper.text()).toContain(pseudo.t('common.pdfPageLoading')));
    expect(wrapper.get('[data-pdf-page]').attributes('aria-label')).toBe(
      pseudo.t('common.pdfPage', { page: 1, total: 1 }),
    );
    expect(checked(wrapper.element, 'PDF page')).toEqual([]);
  });

  it('ruler margin and indent settings', async () => {
    const wrapper = mount(Ruler, {
      props: {
        i18n: pseudo,
        pageLayout: {
          getActiveRulerContext: () => ({
            sectionId: 's',
            sectionIndex: 0,
            pageIndex: 0,
            renderEpoch: 1,
            zoom: { scale: 1 },
            editable: true,
            paragraph: {
              firstParagraphId: 'p',
              lastParagraphId: 'p',
              count: 1,
              leftPx: 48,
              rightPx: 0,
              firstLinePx: 0,
              hangingPx: 0,
              insetStartPx: 0,
              insetEndPx: 0,
              editable: true,
            },
            base: {
              widthPx: 816,
              heightPx: 1056,
              marginLeftPx: 96,
              marginRightPx: 96,
              marginTopPx: 96,
              marginBottomPx: 96,
            },
          }),
          setMargins: vi.fn(),
          setParagraphIndent: vi.fn(),
          listSections: () => [],
          subscribeActiveRulerContext: () => () => {},
        },
      },
    });
    wrappers.push(wrapper);
    await nextTick();
    await wrapper.get('button').trigger('click');
    await nextTick();
    expect(wrapper.get('select').text()).toContain(pseudo.lookup('editor.rulerLeftMargin'));
    expect(checked(wrapper.element, 'ruler settings')).toEqual([]);
    await wrapper.get('select').setValue('indent-first-line');
    expect(wrapper.get('input').attributes('aria-label')).toContain(pseudo.lookup('editor.rulerFirstLinePosition'));
    expect(wrapper.text()).toContain(pseudo.lookup('editor.rulerPositionOrigin'));
    expect(checked(wrapper.element, 'ruler indent settings')).toEqual([]);
  });

  it('toolbar, its tooltips and dropdowns', async () => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(4000);
    const host = document.body.appendChild(document.createElement('div'));
    const options = normalizeUiConfig({}).toolbar.options;
    const toolbar = new BuiltInToolbar({
      ...options,
      selector: host,
      highContrastMode: createHighContrastMode(),
      i18n: pseudo,
    });
    toolbars.push(toolbar);
    const items = [...toolbar.toolbarItems, ...toolbar.overflowItems];
    const findings: string[] = [];
    for (const disabled of [true, false]) {
      for (const item of items) item.setDisabled(disabled);
      await nextTick();
      findings.push(...checked(document.body, 'toolbar'));
      vi.useFakeTimers();
      for (const trigger of document.querySelectorAll('.sd-tooltip-trigger')) {
        trigger.dispatchEvent(new Event('mouseenter'));
        await vi.runOnlyPendingTimersAsync();
        findings.push(...checked(document.body, 'toolbar'));
        trigger.dispatchEvent(new Event('mouseleave'));
        await vi.runOnlyPendingTimersAsync();
      }
      vi.useRealTimers();
    }
    for (const item of items) {
      if (item.type !== 'dropdown' && item.type !== 'overflow') continue;
      item.expand.value = true;
      await nextTick();
      await nextTick();
      findings.push(...checked(document.body, 'toolbar'));
      cover(toolbar.app);
      item.expand.value = false;
      await nextTick();
    }
    cover(toolbar.app);
    expect(unique(findings)).toEqual([]);
  });

  it.each(TOOLBAR_POPUP_SURFACES)('toolbar popup $name', async ({ name, component, props }) => {
    const wrapper = mount(component, {
      attachTo: document.body.appendChild(document.createElement('div')),
      props: propsFor(props, pseudo),
      global: { provide: { [SUPERDOC_I18N_KEY]: pseudo } },
    });
    wrappers.push(wrapper);
    await nextTick();
    cover(wrapper);
    expect(checked(document.body, name)).toEqual([]);
  });

  it.each(COMMENTS_SURFACES)('comments $name', async ({ name, mount: mounter }) => {
    const host = document.body.appendChild(document.createElement('div'));
    const mounted = [mounter(host, pseudo)].flat();
    wrappers.push(...mounted);
    await nextTick();
    cover(...mounted);
    expect(checked(document.body, name)).toEqual([]);
  });

  it.each([
    { name: 'comment thread with its header menu', trackedChange: false },
    { name: 'tracked-change card', trackedChange: true },
  ])('$name', async ({ name, trackedChange }) => {
    const comment = useComment({
      commentId: 'pseudo-thread',
      fileId: 'doc-1',
      creatorName: 'Alice',
      creatorEmail: COMMENT_USER.email,
      commentText: 'Revisar a cláusula 4',
      ...(trackedChange
        ? {
            trackedChange: true,
            trackedChangeType: 'trackInsert',
            trackedChangeText: 'Alpha',
            trackedChangeLabel: 'Added text',
            trackedChangeLabelMessage: trackedChangeLabel('addedText'),
          }
        : {}),
    });
    const store = useCommentsStore();
    store.commentsList = [comment];
    store.activeComment = comment.commentId;
    const wrapper = mount(CommentDialog, {
      attachTo: document.body.appendChild(document.createElement('div')),
      props: { comment },
      global: {
        config: {
          globalProperties: globalPropertiesWith({
            $superdoc: {
              activeEditor: { editorVersion: 1, commands: { setCursorById: vi.fn(), setActiveComment: vi.fn() } },
              users: [],
              emit: vi.fn(),
              focus: vi.fn(),
              canPerformPermission: vi.fn(() => true),
              config: { role: 'editor', isInternal: false, user: COMMENT_USER },
            },
          }),
        },
        directives: { 'click-outside': {} },
        provide: { [SUPERDOC_I18N_KEY]: pseudo },
      },
    });
    wrappers.push(wrapper);
    await nextTick();
    const findings = checked(document.body, name);
    const trigger = wrapper.find('.comments-dropdown__trigger');
    expect(trigger.exists() || trackedChange, 'the thread has a header menu').toBe(true);
    if (trigger.exists()) {
      await trigger.trigger('click');
      await nextTick();
      expect(
        document.querySelector('.comments-dropdown__menu .comments-dropdown__option'),
        `${name} menu`,
      ).not.toBeNull();
      findings.push(...checked(document.body, name));
    }
    cover(wrapper);
    expect(unique(findings)).toEqual([]);
  });

  it.each<FindReplaceState>(['matches', 'no results', 'invalid pattern'])('find and replace with %s', async (state) => {
    const wrapper = mount(FindReplacePopover, {
      attachTo: document.body.appendChild(document.createElement('div')),
      props: {
        surfaceId: 'find-replace',
        mode: 'floating',
        request: surfaceRequest(),
        resolve: vi.fn(),
        close: vi.fn(),
        findReplace: findReplaceHandle(state),
      },
      global: { provide: { [SUPERDOC_I18N_KEY]: pseudo } },
    });
    wrappers.push(wrapper);
    await nextTick();
    cover(wrapper);
    expect(checked(document.body, `find and replace with ${state}`)).toEqual([]);
  });

  it.each([
    { name: 'required', errorCode: 'DOCX_PASSWORD_REQUIRED', attempt: null },
    { name: 'invalid on open', errorCode: 'DOCX_PASSWORD_INVALID', attempt: null },
    { name: 'wrong password', errorCode: 'DOCX_PASSWORD_REQUIRED', attempt: 'DOCX_PASSWORD_INVALID' },
    { name: 'timeout', errorCode: 'DOCX_PASSWORD_REQUIRED', attempt: 'timeout' },
    { name: 'other failure', errorCode: 'DOCX_PASSWORD_REQUIRED', attempt: 'DOCX_ENCRYPTION_UNSUPPORTED' },
    { name: 'decrypting', errorCode: 'DOCX_PASSWORD_REQUIRED', attempt: 'pending' },
  ])('password prompt, $name', async ({ name, errorCode, attempt }) => {
    const wrapper = mount(PasswordPromptDialog, {
      attachTo: document.body.appendChild(document.createElement('div')),
      props: {
        surfaceId: 'password',
        mode: 'dialog',
        request: surfaceRequest(),
        resolve: vi.fn(),
        close: vi.fn(),
        passwordPrompt: {
          documentId: 'doc-1',
          errorCode,
          texts: localizedPasswordPromptTexts(pseudo.t),
          attemptPassword: vi.fn((): Promise<PasswordPromptAttemptResult> => {
            if (attempt === 'pending') return new Promise(() => {});
            return Promise.resolve(attempt ? { success: false, errorCode: attempt } : { success: true });
          }),
        },
      },
      global: { provide: { [SUPERDOC_I18N_KEY]: pseudo } },
    });
    wrappers.push(wrapper);
    await nextTick();
    cover(wrapper);
    const findings = checked(document.body, `password prompt, ${name}`);
    if (attempt) {
      await wrapper.get('input[type="password"]').setValue('secret');
      await wrapper.get('.sd-password-prompt__btn--submit').trigger('click');
      await flushPromises();
      findings.push(...checked(document.body, `password prompt, ${name}`));
    }
    expect(unique(findings)).toEqual([]);
  });

  it.each([
    { name: 'editing', state: {} },
    { name: 'loading', state: { phase: 'loading' } },
    { name: 'applying', state: { phase: 'applying' } },
    { name: 'previewing', state: { phase: 'previewing' } },
    { name: 'stale', state: { stale: true } },
    { name: 'failed', state: { error: pseudo.t('watermark.updateFailedRetry') } },
    { name: 'read-only', state: { readonlyReason: pseudo.t('watermark.readonly') } },
  ] satisfies { name: string; state: Partial<WatermarkDialogSnapshot> }[])(
    'watermark dialog $name',
    async ({ name, state }) => {
      const wrapper = mount(WatermarkDialog, {
        attachTo: document.body.appendChild(document.createElement('div')),
        props: { model: watermarkModel(state), close: vi.fn(), surfaceId: 'watermark', strings: pseudo },
        global: { provide: { [SUPERDOC_I18N_KEY]: pseudo } },
      });
      wrappers.push(wrapper);
      await nextTick();
      cover(wrapper);
      expect(checked(document.body, `watermark dialog ${name}`)).toEqual([]);
    },
  );

  it('covers every component that binds an interface lang root', () => {
    const roots = readdirSync(SRC_ROOT, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.vue'))
      .filter((file) => /\buiLang\.surface\b/.test(readFileSync(join(SRC_ROOT, file), 'utf8')))
      .sort();
    expect(roots.filter((file) => !covered.has(file))).toEqual([]);
  });
});
