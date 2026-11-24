import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { trackedChangeLabel } from '@superdoc/contracts';
import CommentDialog from './CommentDialog.vue';
import useComment from './use-comment.js';
import { useCommentsStore } from '../../stores/comments-store.js';
import { useSuperdocStore } from '../../stores/superdoc-store.js';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { ENGLISH_I18N, loadSuperDocI18n, type SuperDocI18n } from '../../core/i18n/create-i18n.js';
import { globalPropertiesWith } from '../../test-support/global-properties.js';
import { recordSurfaceText } from '../../test-support/surface-text.js';

const PORTUGUESE = await loadSuperDocI18n({ locale: 'pt-BR' });

const addedText = trackedChangeLabel('addedText');

const addedRowComment = () =>
  useComment({
    commentId: 'tc-row-add',
    fileId: 'doc-1',
    commentText: '',
    trackedChange: true,
    trackedChangeText: '',
    trackedChangeType: 'trackInsert',
    trackedChangeDisplayType: 'tableInsert',
    trackedChangeLabel: 'Added row',
    trackedChangeLabelMessage: trackedChangeLabel('addedRow'),
    trackedChangeDetailLines: [
      { excerpt: 'Alpha', label: 'Added text', labelMessage: addedText },
      { excerpt: 'Beta', label: 'Added text', labelMessage: addedText },
    ],
  });

describe('CommentDialog tracked-change labels in the viewer locale', () => {
  let superdocStub: Record<string, unknown>;

  beforeEach(() => {
    setActivePinia(createPinia());
    const superdocStore = useSuperdocStore();
    superdocStore.user = { id: 'user-1', email: 'user@example.com', name: 'User', image: null };
    superdocStub = {
      activeEditor: { editorVersion: 1, commands: {} },
      users: [],
      emit: vi.fn(),
      focus: vi.fn(),
      canPerformPermission: vi.fn(() => true),
      config: { role: 'editor', isInternal: false, user: superdocStore.user },
    };
  });

  const mountCard = (comment: ReturnType<typeof useComment>, i18n: SuperDocI18n, host: HTMLElement) => {
    useCommentsStore().commentsList = [comment];
    return mount(CommentDialog, {
      attachTo: host,
      props: { comment },
      global: {
        provide: { [SUPERDOC_I18N_KEY]: i18n },
        config: { globalProperties: globalPropertiesWith({ $superdoc: superdocStub }) },
        directives: { 'click-outside': {} },
        stubs: { CommentHeader: true, CommentInput: true, InternalDropdown: true, Avatar: true },
      },
    });
  };

  const renderCard = (comment: ReturnType<typeof useComment>, i18n: SuperDocI18n) => {
    useCommentsStore().commentsList = [comment];
    const wrapper = mount(CommentDialog, {
      attachTo: document.body,
      props: { comment },
      global: {
        provide: { [SUPERDOC_I18N_KEY]: i18n },
        config: { globalProperties: globalPropertiesWith({ $superdoc: superdocStub }) },
        directives: { 'click-outside': {} },
        stubs: { CommentHeader: true, CommentInput: true, InternalDropdown: true, Avatar: true },
      },
    });
    try {
      return {
        label: wrapper.find('.tracked-change-label').text(),
        rootLang: wrapper.find('.comments-dialog').attributes('lang'),
        labelLang: wrapper.find('.tracked-change-label').attributes('lang'),
        lines: wrapper.findAll('.tracked-change-detail-line').map((line) => line.text()),
        excerptLangs: wrapper
          .findAll('.tracked-change-detail-line .tracked-change-text')
          .map((excerpt) => excerpt.attributes('lang')),
        ariaLabel: wrapper.find('[aria-label]').attributes('aria-label'),
      };
    } finally {
      wrapper.unmount();
    }
  };

  const CARDS = [
    { name: 'added-row', comment: addedRowComment },
    {
      name: 'replaced-text',
      comment: () =>
        useComment({
          commentId: 'tc-replace',
          fileId: 'doc-1',
          commentText: '',
          trackedChange: true,
          trackedChangeType: 'both',
          deletedText: 'old',
          trackedChangeText: 'new',
        }),
    },
    {
      name: 'moved-paragraph',
      comment: () =>
        useComment({
          commentId: 'tc-move',
          fileId: 'doc-1',
          commentText: '',
          trackedChange: true,
          trackedChangeLabel: 'Moved up: Oi',
          trackedChangeLabelMessage: trackedChangeLabel('movedWithText', {
            move: trackedChangeLabel('movedUp'),
            text: { excerpt: 'Oi' },
          }),
        }),
    },
  ];

  it.each(
    CARDS.flatMap((card) =>
      [
        { locale: 'en', i18n: ENGLISH_I18N },
        { locale: 'pt-BR', i18n: PORTUGUESE },
      ].map((locale) => ({ ...card, ...locale })),
    ),
  )('records the $name card in $locale', async ({ name, comment, locale, i18n }) => {
    const host = document.body.appendChild(document.createElement('div'));
    const wrapper = mountCard(comment(), i18n, host);
    try {
      await expect(recordSurfaceText(host)).toMatchFileSnapshot(
        `./__snapshots__/CommentDialog-track-changes/${name}.${locale}.txt`,
      );
    } finally {
      wrapper.unmount();
      host.remove();
    }
  });

  it('shows two viewers their own label for the same shared change without changing its values', () => {
    const comment = addedRowComment();
    const shared = JSON.stringify(comment.getValues());
    expect(renderCard(comment, ENGLISH_I18N).label).toBe('Added row');
    expect(renderCard(comment, PORTUGUESE).label).toBe('Linha inserida');
    expect(JSON.stringify(comment.getValues())).toBe(shared);
    expect(comment.getValues()).toMatchObject({
      trackedChangeLabel: 'Added row',
      trackedChangeLabelMessage: { code: 'addedRow' },
    });
    expect(shared).not.toContain('Linha inserida');
  });
});
