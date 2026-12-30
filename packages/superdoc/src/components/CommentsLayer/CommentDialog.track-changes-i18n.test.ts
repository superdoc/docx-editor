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
import { loadBundledLocales } from '../../test-support/bundled-locales.js';

const PORTUGUESE = await loadSuperDocI18n({ locale: 'pt-BR' });
const BUNDLED_LOCALES = await loadBundledLocales();

const addedText = trackedChangeLabel('addedText');

const IMAGE_SRC = 'data:image/png;base64,iVBORw0KGgo=';

const fontColorComment = () =>
  useComment({
    commentId: 'tc-font-color',
    fileId: 'doc-1',
    commentText: '',
    trackedChange: true,
    trackedChangeType: 'trackFormat',
    trackedChangeDisplayType: 'format',
    trackedChangeText: 'Font color: Red',
    trackedChangeLabel: 'Formatted: Font color: Red',
    trackedChangeLabelMessage: trackedChangeLabel('formatted', {
      details: trackedChangeLabel('formatFontColor', { color: trackedChangeLabel('colorRed') }),
    }),
  });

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
    { name: 'font-color', comment: fontColorComment },
    {
      name: 'run-formatting',
      comment: () =>
        useComment({
          commentId: 'tc-run-format',
          fileId: 'doc-1',
          commentText: '',
          trackedChange: true,
          trackedChangeType: 'trackFormat',
          trackedChangeDisplayType: 'format',
          trackedChangeText: 'font family Arial, bold',
          trackedChangeLabel: 'Format: Font (Default) Arial, Bold',
          trackedChangeLabelMessage: trackedChangeLabel('formatFont', {
            details: trackedChangeLabel('formattingList', {
              first: trackedChangeLabel('formatDefaultFont', { font: 'Arial' }),
              rest: trackedChangeLabel('formatBold'),
            }),
          }),
        }),
    },
    {
      name: 'merged-cells',
      comment: () =>
        useComment({
          commentId: 'tc-merge',
          fileId: 'doc-1',
          commentText: '',
          trackedChange: true,
          trackedChangeType: 'trackFormat',
          trackedChangeDisplayType: 'format',
          trackedChangeText: 'Merged cells',
          trackedChangeLabel: 'Format: Merged cells',
          trackedChangeLabelMessage: trackedChangeLabel('formatDetails', {
            details: trackedChangeLabel('mergedCells'),
          }),
        }),
    },
    {
      name: 'image-preview',
      comment: () =>
        useComment({
          commentId: 'tc-image',
          fileId: 'doc-1',
          commentText: '',
          trackedChange: true,
          trackedChangeType: 'trackInsert',
          trackedChangeDisplayType: 'tableInsert',
          trackedChangeLabel: 'Added image',
          trackedChangeLabelMessage: trackedChangeLabel('addedImage'),
          trackedChangeImagePreview: { src: IMAGE_SRC },
        }),
    },
    {
      name: 'image-preview-with-alt',
      comment: () =>
        useComment({
          commentId: 'tc-image-alt',
          fileId: 'doc-1',
          commentText: '',
          trackedChange: true,
          trackedChangeType: 'trackInsert',
          trackedChangeDisplayType: 'tableInsert',
          trackedChangeLabel: 'Added image',
          trackedChangeLabelMessage: trackedChangeLabel('addedImage'),
          trackedChangeImagePreview: { src: IMAGE_SRC, alt: 'Company logo' },
        }),
    },
  ];

  it.each(CARDS.flatMap((card) => BUNDLED_LOCALES.map(({ name, i18n }) => ({ ...card, locale: name, i18n }))))(
    'records the $name card in $locale',
    async ({ name, comment, locale, i18n }) => {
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
    },
  );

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

  it('keeps the shared formatting values in English while each viewer reads its own summary', () => {
    const comment = fontColorComment();
    const shared = JSON.stringify(comment.getValues());
    expect(renderCard(comment, ENGLISH_I18N).label).toBe('Formatted: Font color: Red');
    expect(renderCard(comment, PORTUGUESE).label).toBe('Formatado: Cor da fonte: Vermelho');
    expect(JSON.stringify(comment.getValues())).toBe(shared);
    expect(comment.getValues()).toMatchObject({
      trackedChangeText: 'Font color: Red',
      trackedChangeLabel: 'Formatted: Font color: Red',
      trackedChangeLabelMessage: { code: 'formatted' },
    });
    expect(shared).not.toMatch(/Formatado|Vermelho/);
  });
});
