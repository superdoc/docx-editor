import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { trackedChangeLabel } from '@superdoc/contracts';
import { createPinia, setActivePinia } from 'pinia';
import { mount, type VueWrapper } from '@vue/test-utils';
import CommentDialog from './CommentDialog.vue';
import CommentInput from './CommentInput.vue';
import CommentsList from './commentsList/commentsList.vue';
import ReviewDirectoryListItem from './commentsList/ReviewDirectoryListItem.vue';
import useComment from './use-comment.js';
import { useCommentsStore } from '../../stores/comments-store.js';
import { useSuperdocStore } from '../../stores/superdoc-store.js';
import { ENGLISH_I18N, loadSuperDocI18n, type SuperDocI18n } from '../../core/i18n/create-i18n.js';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { globalPropertiesWith } from '../../test-support/global-properties.js';
import { recordSurfaceText } from '../../test-support/surface-text.js';
import type { CommentModel } from './use-comment.js';

const USER = { id: 'user-1', email: 'user@example.com', name: 'User', image: null };

const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
const portugueseWithTranslation = await loadSuperDocI18n({
  locale: 'pt-BR',
  translations: { 'pt-BR': { 'comments.replyPrompt': 'Escreva uma resposta' } },
});

function superdocStub() {
  return {
    activeEditor: { editorVersion: 1, commands: { setCursorById: vi.fn(), setActiveComment: vi.fn() } },
    users: [],
    emit: vi.fn(),
    focus: vi.fn(),
    canPerformPermission: vi.fn(() => true),
    config: { role: 'editor', isInternal: false, user: USER },
  };
}

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  document.body.innerHTML = '';
});

function mountDialog(host: HTMLElement, comment: CommentModel, i18n: SuperDocI18n) {
  return mount(CommentDialog, {
    attachTo: host,
    props: { comment },
    global: {
      config: { globalProperties: globalPropertiesWith({ $superdoc: superdocStub() }) },
      directives: { 'click-outside': {} },
      provide: { [SUPERDOC_I18N_KEY]: i18n },
      stubs: { CommentHeader: true, CommentInput: true, InternalDropdown: true, Avatar: true },
    },
  });
}

function mountResolvedThread(host: HTMLElement, i18n: SuperDocI18n) {
  const comment = useComment({
    commentId: 'locale-thread',
    fileId: 'doc-1',
    creatorName: 'Alice',
    commentText: 'Revisar a cláusula 4',
    resolvedTime: new Date(2026, 10, 19, 12, 0, 0).getTime(),
    resolvedByName: 'Bruno',
  });
  useCommentsStore().commentsList = [comment];
  return mountDialog(host, comment, i18n);
}

function mountOpenThread(host: HTMLElement, i18n: SuperDocI18n) {
  const comment = useComment({
    commentId: 'locale-open',
    fileId: 'doc-1',
    creatorName: 'Alice',
    commentText: 'Revisar a cláusula 4',
  });
  const store = useCommentsStore();
  store.commentsList = [comment];
  store.activeComment = comment.commentId;
  return mountDialog(host, comment, i18n);
}

function mountComposer(host: HTMLElement, i18n: SuperDocI18n) {
  const comment = useComment({ commentId: 'locale-input', fileId: 'doc-1' });
  return mount(CommentInput, {
    attachTo: host,
    props: { comment, config: {}, includeHeader: false },
    global: { provide: { [SUPERDOC_I18N_KEY]: i18n } },
  });
}

function mountCommentsList(host: HTMLElement, i18n: SuperDocI18n) {
  mountResolvedThread(document.createElement('div'), i18n).unmount();
  return mount(CommentsList, {
    attachTo: host,
    global: {
      config: { globalProperties: globalPropertiesWith({ $superdoc: superdocStub() }) },
      directives: { 'click-outside': {} },
      provide: { [SUPERDOC_I18N_KEY]: i18n },
      stubs: { CommentDialog: true },
    },
  });
}

const REVIEW_ROWS: readonly (() => CommentModel)[] = [
  () => useComment({ commentId: 'row-body', fileId: 'doc-1', commentText: 'Review clause 4' }),
  () => useComment({ commentId: 'row-empty', fileId: 'doc-1' }),
  () =>
    useComment({
      commentId: 'row-coded',
      fileId: 'doc-1',
      trackedChange: true,
      trackedChangeLabel: 'Added row',
      trackedChangeLabelMessage: trackedChangeLabel('addedRow'),
    }),
  () =>
    useComment({
      commentId: 'row-quoting',
      fileId: 'doc-1',
      trackedChange: true,
      trackedChangeLabel: 'Moved up: Oi',
      trackedChangeLabelMessage: trackedChangeLabel('movedWithText', {
        move: trackedChangeLabel('movedUp'),
        text: { excerpt: 'Oi' },
      }),
    }),
];

function mountReviewRows(host: HTMLElement, i18n: SuperDocI18n) {
  return REVIEW_ROWS.map((createComment) => {
    const comment = createComment();
    return mount(ReviewDirectoryListItem, {
      attachTo: host.appendChild(document.createElement('div')),
      props: {
        item: {
          id: comment.commentId,
          comment,
          floatingInstanceId: null,
          floatingPageIndex: null,
          floatingPositionEntry: null,
          isFloatingInstanceActive: false,
          threadComments: [comment],
        },
        index: 0,
        total: 1,
      },
      global: { provide: { [SUPERDOC_I18N_KEY]: i18n }, stubs: { CommentDialog: true } },
    });
  });
}

type Mounter = (host: HTMLElement, i18n: SuperDocI18n) => VueWrapper | VueWrapper[];

const SURFACES: readonly { readonly name: string; readonly mount: Mounter }[] = [
  { name: 'open-thread', mount: mountOpenThread },
  { name: 'resolved-thread', mount: mountResolvedThread },
  { name: 'composer', mount: mountComposer },
  { name: 'comments-list', mount: mountCommentsList },
  { name: 'review-rows', mount: mountReviewRows },
];

const LOCALES: readonly { readonly name: string; readonly i18n: SuperDocI18n }[] = [
  { name: 'en', i18n: ENGLISH_I18N },
  { name: 'pt-BR', i18n: portuguese },
];

const CASES = [
  ...SURFACES.flatMap((surface) =>
    LOCALES.map((locale) => ({ surface, locale, title: `${surface.name}.${locale.name}` })),
  ),
  {
    surface: { name: 'open-thread', mount: mountOpenThread },
    locale: { name: 'pt-BR-with-translations', i18n: portugueseWithTranslation },
    title: 'open-thread.pt-BR-with-translations',
  },
];

function render(mounter: Mounter, i18n: SuperDocI18n): HTMLElement {
  const host = document.body.appendChild(document.createElement('div'));
  wrappers.push(...[mounter(host, i18n)].flat());
  return host;
}

describe('comments locale', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useSuperdocStore().user = USER;
  });

  it.each(CASES)('records $title', async ({ surface, locale, title }) => {
    const host = render(surface.mount, locale.i18n);
    await expect(recordSurfaceText(host)).toMatchFileSnapshot(`./__snapshots__/comments-locale/${title}.txt`);
  });

  it.each(SURFACES)('adds no lang to $name without a locale', ({ mount: mounter }) => {
    expect(render(mounter, ENGLISH_I18N).querySelectorAll('[lang]')).toHaveLength(0);
  });

  it('marks the comment body and the resolver name as document text', () => {
    const host = render(mountResolvedThread, portuguese);
    const actor = host.querySelector('[data-resolution-actor]');
    const body = host.querySelector('.comment');
    expect(body?.textContent).toBe('Revisar a cláusula 4');
    expect(actor?.closest('[lang]')?.getAttribute('lang')).toBe('');
    expect(body?.closest('[lang]')?.getAttribute('lang')).toBe('');
  });

  it('leaves what the user types in the composer untagged', () => {
    const textarea = render(mountComposer, portuguese).querySelector('textarea');
    expect(textarea).not.toBeNull();
    expect(textarea?.closest('[lang]')).toBeNull();
  });
});
