import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick, type Component } from 'vue';
import { ENGLISH_I18N, loadSuperDocI18n, type SuperDocI18n } from '../../../core/i18n/create-i18n.js';
import { recordSurfaceText } from '../../../test-support/surface-text.js';
import { SUPERDOC_I18N_KEY } from '../../../composables/use-superdoc-i18n.js';
import LinkInput from './LinkInput.vue';
import PageNumberMenu from './PageNumberMenu.vue';
import IconGrid from './IconGrid.vue';
import AlignmentButtons from './AlignmentButtons.vue';
import LinkedStyle from './LinkedStyle.vue';
import AIWriter from './AIWriter.vue';
import { localizedBulletStyleButtons } from './list-style-buttons.js';

const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
const portugueseWithOverride = await loadSuperDocI18n({
  locale: 'pt-BR',
  translations: { 'pt-BR': { 'linkInput.apply': 'Salvar link', 'pageNumber.title': 'Numeração' } },
});

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  document.body.innerHTML = '';
});

function render(component: Component, i18n: SuperDocI18n | null, props: Record<string, unknown> = {}) {
  const wrapper = mount(component, {
    attachTo: document.body.appendChild(document.createElement('div')),
    props,
    global: { provide: i18n ? { [SUPERDOC_I18N_KEY]: i18n } : {} },
  });
  wrappers.push(wrapper);
  return wrapper;
}

const pageNumberProps = {
  pageNumbersState: { enabled: true, disabled: false },
  applyPageNumbers: vi.fn(async () => true),
  removePageNumbers: vi.fn(async () => true),
  insertAtCursor: vi.fn(async () => true),
  close: vi.fn(),
};

const color = { label: 'black', icon: '', value: '#111111', style: {} };

const SURFACES: readonly {
  readonly name: string;
  readonly component: Component;
  readonly props?: Record<string, unknown>;
}[] = [
  { name: 'link-input-add', component: LinkInput },
  { name: 'link-input-edit', component: LinkInput, props: { href: 'https://superdoc.dev' } },
  { name: 'link-input-anchor', component: LinkInput, props: { href: '#_Toc1' } },
  { name: 'page-number-menu', component: PageNumberMenu, props: pageNumberProps },
  { name: 'color-grid', component: IconGrid, props: { icons: [[color]], customIcons: [[color]], hasNoneIcon: true } },
  { name: 'alignment', component: AlignmentButtons },
  {
    name: 'linked-style',
    component: LinkedStyle,
    props: {
      styles: [
        { id: 'Heading1', name: 'Heading 1' },
        { id: 'ContractClause', name: 'Contract clause' },
      ],
    },
  },
  { name: 'ai-writer', component: AIWriter, props: { handleClose: vi.fn() } },
];

const LOCALES: readonly { readonly name: string; readonly i18n: SuperDocI18n }[] = [
  { name: 'en', i18n: ENGLISH_I18N },
  { name: 'pt-BR', i18n: portuguese },
  { name: 'pt-BR-with-translations', i18n: portugueseWithOverride },
];

const CASES = SURFACES.flatMap((surface) =>
  LOCALES.map((locale) => ({ surface, locale, title: `${surface.name}.${locale.name}` })),
);

describe('toolbar popup locale', () => {
  it.each(CASES)('records $title', async ({ surface, locale, title }) => {
    const wrapper = render(surface.component, locale.i18n, surface.props);
    await nextTick();
    await expect(recordSurfaceText(wrapper.element.parentElement ?? wrapper.element)).toMatchFileSnapshot(
      `./__snapshots__/popups-locale/${title}.txt`,
    );
  });

  it.each(SURFACES)('adds no lang to $name without a locale', async ({ component, props }) => {
    const wrapper = render(component, ENGLISH_I18N, props);
    await nextTick();
    expect((wrapper.element.parentElement ?? wrapper.element).querySelectorAll('[lang]')).toHaveLength(0);
  });

  it('records the bullet style names', async () => {
    const lines = [
      ...localizedBulletStyleButtons(ENGLISH_I18N.t).map((button) => `en:    ${button.ariaLabel}`),
      ...localizedBulletStyleButtons(portuguese.t).map((button) => `pt-BR: ${button.ariaLabel}`),
    ];
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./__snapshots__/popups-locale/bullet-styles.txt');
  });
});
