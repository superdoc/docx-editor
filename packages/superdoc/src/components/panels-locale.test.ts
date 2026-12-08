import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { bookmark } from '@superdoc/common/ui-strings/bookmark';
import { contextMenu } from '@superdoc/common/ui-strings/contextMenu';
import { headerFooter } from '@superdoc/common/ui-strings/headerFooter';
import { createUiTranslator } from '@superdoc/common/helpers/ui-text';
import type { V2UiI18n } from '@superdoc/common/helpers/ui-i18n';
import type { LoadingOverlayState } from '@superdoc/common/components/panel-types.ts';
import BookmarkDialog from '@superdoc/common/components/dialogs/BookmarkDialog.vue';
import CrossReferenceDialog from '@superdoc/common/components/dialogs/CrossReferenceDialog.vue';
import TablePropertiesDialog from '@superdoc/common/components/dialogs/TablePropertiesDialog.vue';
import UntrackedTableChangeDialog from '@superdoc/common/components/dialogs/UntrackedTableChangeDialog.vue';
import ContextMenu from '@superdoc/common/components/menu/ContextMenu.vue';
import DocumentLoadingOverlay from '@superdoc/common/components/overlays/DocumentLoadingOverlay.vue';
import HeaderFooterOverlay from '@superdoc/common/components/editor/HeaderFooterOverlay.vue';
import ImageResizeOverlay from '@superdoc/common/components/editor/ImageResizeOverlay.vue';
import TableMoveOverlay from '@superdoc/common/components/editor/TableMoveOverlay.vue';
import InsertTableGrid from '@superdoc/common/components/pickers/InsertTableGrid.vue';
import ShadingPicker from '@superdoc/common/components/pickers/ShadingPicker.vue';
import CommentPopover from '@superdoc/common/components/popovers/CommentPopover.vue';
import ContextMenuLinkPopover from '@superdoc/common/components/popovers/ContextMenuLinkPopover.vue';
import SplitCellPopover from '@superdoc/common/components/popovers/SplitCellPopover.vue';
import { loadSuperDocI18n } from '../core/i18n/create-i18n.js';
import { recordSurfaceText } from '../test-support/surface-text.js';
import { findUnlocalizedText, loadPseudoI18n } from '../test-support/pseudo-locale.js';
import { renderedComponentFiles } from '../test-support/rendered-components.js';
import { loadBundledLocales } from '../test-support/bundled-locales.js';

const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
const i18n: V2UiI18n = { locale: portuguese.locale, lang: portuguese.lang, lookup: portuguese.lookup };

const pseudo = await loadPseudoI18n();
const pseudoSeam: V2UiI18n = { locale: pseudo.locale, lang: pseudo.lang, lookup: pseudo.lookup };

const LOCALES: readonly { readonly name: string; readonly i18n: V2UiI18n | undefined }[] = (
  await loadBundledLocales()
).map(({ name, i18n: loaded }) => ({
  name,
  i18n: name === 'en' ? undefined : { locale: loaded.locale, lang: loaded.lang, lookup: loaded.lookup },
}));

const TABLE_STATE = {
  cellCount: 1,
  cell: {
    marginsPt: { topPt: 5.4 },
    hasDirectMargins: true,
    hasDirectBorders: false,
    hasDirectShading: false,
  },
  table: {
    marginsPt: { topPt: 5.4 },
    hasDirectMargins: false,
    hasDirectBorders: false,
    hasDirectShading: false,
  },
};

const CROSS_REFERENCE_STATE = {
  loading: false,
  busy: false,
  error: '',
  candidates: [
    { id: 'h1', label: 'Payment terms', target: { kind: 'heading' as const, nodeId: 'p1' } },
    { id: 'b1', label: 'clause_4', target: { kind: 'bookmark' as const, name: 'clause_4' } },
  ],
};

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  document.body.innerHTML = '';
});

type Mounter = (host: HTMLElement, seam: V2UiI18n | undefined) => VueWrapper;

const SURFACES: readonly { readonly name: string; readonly mount: Mounter }[] = [
  {
    name: 'table-properties',
    mount: (host, seam) => mount(TablePropertiesDialog, { attachTo: host, props: { state: TABLE_STATE, i18n: seam } }),
  },
  {
    name: 'bookmark-invalid-name',
    mount: (host, seam) =>
      mount(BookmarkDialog, {
        attachTo: host,
        props: {
          i18n: seam,
          state: {
            loading: false,
            busy: false,
            blocked: false,
            error: createUiTranslator('bookmark', bookmark, seam).string('invalidName'),
          },
        },
      }),
  },
  {
    name: 'untracked-merge',
    mount: (host, seam) =>
      mount(UntrackedTableChangeDialog, { attachTo: host, props: { action: 'merge', i18n: seam } }),
  },
  {
    name: 'untracked-split',
    mount: (host, seam) =>
      mount(UntrackedTableChangeDialog, { attachTo: host, props: { action: 'split', i18n: seam } }),
  },
  {
    name: 'table-grid',
    mount: (host, seam) => mount(InsertTableGrid, { attachTo: host, props: { i18n: seam } }),
  },
  {
    name: 'comment-input',
    mount: (host, seam) => mount(CommentPopover, { attachTo: host, props: { i18n: seam } }),
  },
  {
    name: 'cell-background',
    mount: (host, seam) => mount(ShadingPicker, { attachTo: host, props: { i18n: seam } }),
  },
  {
    name: 'link-input-edit',
    mount: (host, seam) =>
      mount(ContextMenuLinkPopover, {
        attachTo: host,
        props: { i18n: seam, editLink: { href: 'https://superdoc.dev', text: 'SuperDoc' } },
      }),
  },
  {
    name: 'cross-reference',
    mount: (host, seam) =>
      mount(CrossReferenceDialog, { attachTo: host, props: { i18n: seam, state: CROSS_REFERENCE_STATE } }),
  },
  {
    name: 'split-cell',
    mount: (host, seam) => mount(SplitCellPopover, { attachTo: host, props: { i18n: seam } }),
  },
];

const CASES = SURFACES.flatMap((surface) =>
  LOCALES.map((locale) => ({ surface, locale, title: `${surface.name}.${locale.name}` })),
);

describe('built-in panel text', () => {
  it.each(CASES)('records $title', async ({ surface, locale, title }) => {
    const host = document.body.appendChild(document.createElement('div'));
    wrappers.push(surface.mount(host, locale.i18n));
    await expect(recordSurfaceText(host)).toMatchFileSnapshot(`./__snapshots__/panels-locale/${title}.txt`);
  });
});

function pseudoLoaderState(): LoadingOverlayState {
  const text = (key: string) => pseudo.lookup(`loading.${key}`) ?? '';
  return {
    visible: true,
    phase: 'opening',
    terminal: 'none',
    title: text('title'),
    message: text('openingMessage'),
    progressLabel: text('progress'),
    progressPercent: 4,
    progressValueText: '4%',
    accessibleLabel: '',
    progressAriaLabel: text('progressLabel'),
  };
}

const PSEUDO_ONLY_SURFACES: readonly { readonly name: string; readonly mount: Mounter }[] = [
  ...[
    { name: 'loading', state: { loading: true, busy: false, error: '', candidates: [] } },
    { name: 'empty', state: { loading: false, busy: false, error: '', candidates: [] } },
    {
      name: 'failed',
      state: { ...CROSS_REFERENCE_STATE, error: pseudo.lookup('crossReference.loadFailed') ?? '' },
    },
  ].map(({ name, state }) => ({
    name: `cross-reference-${name}`,
    mount: (host: HTMLElement, seam: V2UiI18n | undefined) =>
      mount(CrossReferenceDialog, { attachTo: host, props: { i18n: seam, state } }),
  })),
  ...[
    { name: 'checking', state: { loading: true, busy: false, blocked: false, error: '' } },
    {
      name: 'blocked',
      state: { loading: false, busy: false, blocked: true, error: pseudo.lookup('bookmark.bodyOnly') ?? '' },
    },
  ].map(({ name, state }) => ({
    name: `bookmark-${name}`,
    mount: (host: HTMLElement, seam: V2UiI18n | undefined) =>
      mount(BookmarkDialog, { attachTo: host, props: { i18n: seam, state } }),
  })),
  ...(['in', 'cm'] as const).map((measurementUnit) => ({
    name: `header-footer-options-${measurementUnit}`,
    mount: (host: HTMLElement, seam: V2UiI18n | undefined) => {
      const region = { key: 'p0', kind: 'header' as const, line: { x: 0, y: 40, width: 600 }, label: { x: 0, y: 44 } };
      return mount(HeaderFooterOverlay, {
        attachTo: host,
        props: {
          active: true,
          anchor: region,
          continuations: [{ ...region, key: 'p1' }],
          label: createUiTranslator('headerFooter', headerFooter, seam).string('header'),
          variant: 'default',
          refId: 'rId1',
          pendingCaret: null,
          typingPreview: null,
          optionsAvailable: true,
          optionsOpen: true,
          optionsPosition: { x: 0, y: 64 },
          section: { titlePage: false, oddEven: false },
          headerFromTop: '0.5',
          footerFromBottom: '0.5',
          measurementUnit,
          i18n: seam,
        },
      });
    },
  })),
  {
    name: 'image-resize-tooltip',
    mount: (host, seam) =>
      mount(ImageResizeOverlay, {
        attachTo: host,
        props: {
          images: [],
          interactive: true,
          tooltip: { left: 0, top: 0, widthLabel: '2.54', heightLabel: '1.27' },
          i18n: seam,
        },
      }),
  },
  {
    name: 'table-move-handle',
    mount: (host, seam) =>
      mount(TableMoveOverlay, {
        attachTo: host,
        props: {
          fragments: [
            {
              key: 'fragment-1',
              nodeId: 'table-1',
              box: { left: 40, top: 40, width: 400, height: 120 },
              selected: true,
              handle: { left: 18, top: 18 },
            },
          ],
          ghost: null,
          dropCue: null,
          i18n: seam,
        },
      }),
  },
  {
    name: 'loading-overlay',
    mount: (host, seam) =>
      mount(DocumentLoadingOverlay, { attachTo: host, props: { state: pseudoLoaderState(), i18n: seam } }),
  },
  {
    name: 'context-menu',
    mount: (host, seam) => {
      const text = createUiTranslator('contextMenu', contextMenu, seam);
      return mount(ContextMenu, {
        attachTo: host,
        props: {
          open: true,
          x: 10,
          y: 20,
          trigger: 'programmatic',
          i18n: seam,
          sections: [
            {
              id: 'clipboard',
              items: [
                { id: 'copy', label: text.string('copy'), icon: 'copy', shortcut: 'Ctrl+C', disabled: false },
                { id: 'cut', label: text.string('cut'), icon: 'cut', disabled: true },
              ],
            },
          ],
        },
      });
    },
  },
];

describe('built-in panels under the pseudo-locale', () => {
  const COMPONENTS_ROOT = join(__dirname, '../../../../shared/common/components');
  const covered = new Set<string>();

  it.each([...SURFACES, ...PSEUDO_ONLY_SURFACES])('shows only catalog text in $name', ({ name, mount: mounter }) => {
    const host = document.body.appendChild(document.createElement('div'));
    const wrapper = mounter(host, pseudoSeam);
    wrappers.push(wrapper);
    for (const file of renderedComponentFiles(wrapper)) covered.add(relative(COMPONENTS_ROOT, file));
    expect(findUnlocalizedText(document.body).map((finding) => `${name}: ${finding}`)).toEqual([]);
  });

  it('covers every shared component that binds an interface lang root', () => {
    const roots = readdirSync(COMPONENTS_ROOT, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.vue'))
      .filter((file) => /\buiLang\.surface\b/.test(readFileSync(join(COMPONENTS_ROOT, file), 'utf8')))
      .sort();
    expect(roots.length).toBeGreaterThan(0);
    expect(roots.filter((file) => !covered.has(file))).toEqual([]);
  });
});

describe('TablePropertiesDialog numbers', () => {
  it('keeps editable numbers parseable in pt-BR', async () => {
    const wrapper = mount(TablePropertiesDialog, { props: { state: TABLE_STATE, i18n } });
    wrappers.push(wrapper);
    const weights = wrapper.findAll('[data-sd-table-properties-border-width] option');
    expect(weights.map((option) => option.attributes('value'))).toEqual(['0.5', '0.75', '1', '1.5', '2.25', '3']);
    const top = wrapper.get<HTMLInputElement>('[data-sd-table-properties-padding="top"]');
    expect(top.element.value).toBe('0.075');
    expect(top.attributes('lang')).toBeUndefined();
    await top.setValue('0.1');
    await wrapper.get('[data-sd-table-properties-save]').trigger('click');
    expect(wrapper.emitted('submit')?.[0]).toEqual([{ applyTo: 'cell', padding: { topPt: 7.2 } }]);
  });
});
