import { vi } from 'vite-plus/test';
import { trackedChangeLabel } from '@superdoc/contracts';
import { mount, type VueWrapper } from '@vue/test-utils';
import CommentDialog from '../components/CommentsLayer/CommentDialog.vue';
import CommentInput from '../components/CommentsLayer/CommentInput.vue';
import CommentsList from '../components/CommentsLayer/commentsList/commentsList.vue';
import ReviewDirectoryListItem from '../components/CommentsLayer/commentsList/ReviewDirectoryListItem.vue';
import useComment, { type CommentModel } from '../components/CommentsLayer/use-comment.js';
import { useCommentsStore } from '../stores/comments-store.js';
import type { SuperDocI18n } from '../core/i18n/create-i18n.js';
import { SUPERDOC_I18N_KEY } from '../composables/use-superdoc-i18n.js';
import { globalPropertiesWith } from './global-properties.js';

export const COMMENT_USER = { id: 'user-1', email: 'user@example.com', name: 'User', image: null };

function superdocStub() {
  return {
    activeEditor: { editorVersion: 1, commands: { setCursorById: vi.fn(), setActiveComment: vi.fn() } },
    users: [],
    emit: vi.fn(),
    focus: vi.fn(),
    canPerformPermission: vi.fn(() => true),
    config: { role: 'editor', isInternal: false, user: COMMENT_USER },
  };
}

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

export function mountResolvedThread(host: HTMLElement, i18n: SuperDocI18n) {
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

export function mountOpenThread(host: HTMLElement, i18n: SuperDocI18n) {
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

export function mountComposer(host: HTMLElement, i18n: SuperDocI18n) {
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

export type CommentsMounter = (host: HTMLElement, i18n: SuperDocI18n) => VueWrapper | VueWrapper[];

export const COMMENTS_SURFACES: readonly { readonly name: string; readonly mount: CommentsMounter }[] = [
  { name: 'open-thread', mount: mountOpenThread },
  { name: 'resolved-thread', mount: mountResolvedThread },
  { name: 'composer', mount: mountComposer },
  { name: 'comments-list', mount: mountCommentsList },
  { name: 'review-rows', mount: mountReviewRows },
];
