import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick, type Component } from 'vue';
import { ENGLISH_I18N, loadSuperDocI18n, type SuperDocI18n } from '../../../core/i18n/create-i18n.js';
import { recordSurfaceText } from '../../../test-support/surface-text.js';
import { SUPERDOC_I18N_KEY } from '../../../composables/use-superdoc-i18n.js';
import LinkedStyle from './LinkedStyle.vue';
import { localizedBulletStyleButtons } from './list-style-buttons.js';
import {
  LINKED_STYLES,
  TOOLBAR_POPUP_SURFACES as SURFACES,
  propsFor,
} from '../../../test-support/toolbar-popup-surfaces.js';
import { loadBundledLocales, localeLabel } from '../../../test-support/bundled-locales.js';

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

const LOCALES: readonly { readonly name: string; readonly i18n: SuperDocI18n }[] = [
  ...(await loadBundledLocales()),
  { name: 'pt-BR-with-translations', i18n: portugueseWithOverride },
];

const CASES = SURFACES.flatMap((surface) =>
  LOCALES.map((locale) => ({ surface, locale, title: `${surface.name}.${locale.name}` })),
);

describe('toolbar popup locale', () => {
  it.each(CASES)('records $title', async ({ surface, locale, title }) => {
    const wrapper = render(surface.component, locale.i18n, propsFor(surface.props, locale.i18n));
    await nextTick();
    await expect(recordSurfaceText(wrapper.element.parentElement ?? wrapper.element)).toMatchFileSnapshot(
      `./__snapshots__/popups-locale/${title}.txt`,
    );
  });

  it.each(SURFACES)('adds no lang to $name without a locale', async ({ component, props }) => {
    const wrapper = render(component, ENGLISH_I18N, propsFor(props, ENGLISH_I18N));
    await nextTick();
    expect((wrapper.element.parentElement ?? wrapper.element).querySelectorAll('[lang]')).toHaveLength(0);
  });

  it('records the bullet style names', async () => {
    const lines = (await loadBundledLocales()).flatMap(({ name, i18n }) =>
      localizedBulletStyleButtons(i18n.t).map((button) => `${localeLabel(name)}${button.ariaLabel}`),
    );
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./__snapshots__/popups-locale/bullet-styles.txt');
  });

  it('selects and updates the stored style, not the displayed name', async () => {
    const wrapper = render(LinkedStyle, portuguese, { styles: LINKED_STYLES });
    await wrapper.findAll('[data-item="btn-linkedStyles-option"]')[1]?.trigger('click');
    await wrapper.findAll('[data-item="btn-linkedStyles-update"]')[2]?.trigger('click');
    expect(wrapper.emitted('select')).toEqual([[{ id: 'Heading1', name: 'heading 1' }]]);
    expect(wrapper.emitted('update')).toEqual([[{ id: 'ListParagraph', name: 'List Paragraph' }]]);
  });
});
