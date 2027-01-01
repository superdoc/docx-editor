import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick, ref } from 'vue';
import { SUPERDOC_I18N_KEY } from '../../../composables/use-superdoc-i18n.js';
import { ENGLISH_I18N, loadSuperDocI18n, type SuperDocI18n } from '../../../core/i18n/create-i18n.js';
import FontFamilyCombobox from './FontFamilyCombobox.vue';
import LinkedStyle from './LinkedStyle.vue';
import ToolbarTooltip from './ToolbarTooltip.vue';
import ToolbarDropdown from './ToolbarDropdown.vue';

const wrappers: VueWrapper[] = [];
let portuguese: SuperDocI18n;

beforeAll(async () => {
  portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
});

function unmountAll() {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  document.body.replaceChildren();
}

afterEach(unmountAll);

function provideI18n(i18n: SuperDocI18n) {
  return { provide: { [SUPERDOC_I18N_KEY]: i18n } };
}

async function dropdownMenuLang(i18n: SuperDocI18n) {
  wrappers.push(
    mount(ToolbarDropdown, {
      props: { show: true, options: [{ key: 'red', label: 'Vermelho' }] },
      attachTo: document.body,
      global: provideI18n(i18n),
    }),
  );
  await nextTick();
  return document.querySelector('.toolbar-dropdown-menu')?.getAttribute('lang');
}

async function tooltipLang(i18n?: SuperDocI18n) {
  const wrapper = mount(ToolbarTooltip, {
    props: { delay: 0 },
    slots: { trigger: '<button type="button">Aa</button>', default: 'Fonte' },
    attachTo: document.body,
    global: i18n ? provideI18n(i18n) : {},
  });
  wrappers.push(wrapper);
  await wrapper.get('.sd-tooltip-trigger').trigger('mouseenter');
  await nextTick();
  await nextTick();
  return document.querySelector('.sd-tooltip-content')?.getAttribute('lang');
}

async function fontListboxLang(i18n: SuperDocI18n) {
  const item = {
    id: ref('font-family'),
    type: 'dropdown',
    name: ref('fontFamily'),
    command: 'setFontFamily',
    label: ref('Arial'),
    defaultLabel: ref('Arial'),
    selectedValue: ref('Arial'),
    disabled: ref(false),
    expand: ref(false),
    style: ref({ width: '116px' }),
    attributes: ref({ ariaLabel: 'Fonte' }),
    nestedOptions: ref([{ key: 'Arial', label: 'Arial' }]),
  };
  const wrapper = mount(FontFamilyCombobox, {
    props: { item, uiFontFamily: 'Inter, sans-serif' },
    attachTo: document.body,
    global: provideI18n(i18n),
  });
  wrappers.push(wrapper);
  await wrapper.get('[data-item="btn-fontFamily-toggle"]').trigger('mousedown');
  await nextTick();
  await nextTick();
  return document.querySelector('.sd-font-combobox__listbox')?.getAttribute('lang');
}

function linkedStyleLangs(i18n: SuperDocI18n) {
  const wrapper = mount(LinkedStyle, {
    props: { styles: [{ id: 'Heading1', name: 'Título 1' }] },
    global: provideI18n(i18n),
  });
  wrappers.push(wrapper);
  return {
    list: wrapper.get('.linked-style-buttons').attributes('lang'),
    row: wrapper.get('.style-item').attributes('lang'),
    updateAction: wrapper.get('.style-update').attributes('lang'),
  };
}

describe('toolbar popup surfaces', () => {
  it('tag each teleported popup root with the interface lang only when a locale is set', async () => {
    const langs = async (i18n: SuperDocI18n) => {
      const result = {
        dropdown: await dropdownMenuLang(i18n),
        tooltip: await tooltipLang(i18n),
        fontListbox: await fontListboxLang(i18n),
      };
      unmountAll();
      return result;
    };
    expect(await tooltipLang()).toBeNull();
    unmountAll();
    expect(await langs(ENGLISH_I18N)).toEqual({ dropdown: null, tooltip: null, fontListbox: null });
    expect(await langs(portuguese)).toEqual({ dropdown: 'pt-BR', tooltip: 'pt-BR', fontListbox: 'pt-BR' });
  });

  it('keep document style names unknown inside a localized dropdown', () => {
    expect(linkedStyleLangs(ENGLISH_I18N)).toEqual({ list: undefined, row: undefined, updateAction: undefined });
    expect(linkedStyleLangs(portuguese)).toEqual({ list: undefined, row: '', updateAction: 'pt-BR' });
  });
});
