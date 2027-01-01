import { afterEach, describe, expect, it } from 'vite-plus/test';
import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { BuiltInToolbar } from './built-in-toolbar.js';
import { toolbarTexts } from './built-in/toolbarTexts.js';
import ToolbarButton from './built-in/ToolbarButton.vue';
import { useToolbarItem } from './built-in/use-toolbar-item.js';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { normalizeUiConfig } from '../../core/config/normalize-ui-config.js';
import { loadSuperDocI18n, ENGLISH_I18N, type SuperDocI18n } from '../../core/i18n/create-i18n.js';
import { createHighContrastMode } from '../../composables/use-high-contrast-mode.js';
import type { Config } from '../../core/types/index.js';

const toolbars: BuiltInToolbar[] = [];

afterEach(() => {
  for (const toolbar of toolbars.splice(0)) toolbar.destroy();
  document.body.innerHTML = '';
});

function createToolbar(config: Omit<Config, 'selector'>, i18n: SuperDocI18n, selector: HTMLElement | null = null) {
  const options = normalizeUiConfig(config).toolbar.options;
  const toolbar = new BuiltInToolbar({ ...options, selector, highContrastMode: createHighContrastMode(), i18n });
  toolbars.push(toolbar);
  return toolbar;
}

function item(toolbar: BuiltInToolbar, name: string) {
  const found = toolbar.getToolbarItemByName(name);
  if (!found) throw new Error(`missing toolbar item ${name}`);
  return found;
}

const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
const portugueseWithBoldOverride = await loadSuperDocI18n({
  locale: 'pt-BR',
  translations: { 'pt-BR': { 'toolbar.bold': 'from translations' } },
});

describe('built-in toolbar locale', () => {
  it('keeps English tooltips and accessible names with no locale', async () => {
    const toolbar = createToolbar({}, ENGLISH_I18N);
    expect(toolbar.config.texts).toEqual(toolbarTexts);
    expect(item(toolbar, 'bold').tooltip.value).toBe('Bold');
    expect(item(toolbar, 'bold').attributes.value.ariaLabel).toBe('Bold');
    expect(item(toolbar, 'highlight').tooltip.value).toBe('Highlight color');
    expect(item(toolbar, 'highlight').attributes.value.ariaLabel).toBe('Highlight');
    expect(item(toolbar, 'link').attributes.value.ariaLabel).toBe('Link dropdown');
  });

  it('translates tooltips, accessible names and option labels in pt-BR', async () => {
    const toolbar = createToolbar({}, portuguese);
    expect(item(toolbar, 'bold').tooltip.value).toBe('Negrito');
    expect(item(toolbar, 'bold').attributes.value.ariaLabel).toBe('Negrito');
    expect(item(toolbar, 'highlight').tooltip.value).toBe('Cor de realce');
    expect(item(toolbar, 'highlight').attributes.value.ariaLabel).toBe('Realce');
    expect(item(toolbar, 'undo').attributes.value.ariaLabel).toBe('Desfazer');
    expect(item(toolbar, 'documentMode').label.value).toBe('Editando');
    expect(item(toolbar, 'documentMode').attributes.value.ariaLabel).toBe('Modo do documento');
    expect(item(toolbar, 'measurementUnit').nestedOptions.value.map((option) => option.label)).toEqual([
      'Polegadas',
      'Centímetros',
    ]);
  });

  it('applies translations over the pack and leaves other keys translated', async () => {
    const i18n = await loadSuperDocI18n({
      locale: 'pt-BR',
      translations: { 'pt-BR': { 'toolbar.bold': 'Negrito (Ctrl+N)' } },
    });
    const toolbar = createToolbar({}, i18n);
    expect(item(toolbar, 'bold').tooltip.value).toBe('Negrito (Ctrl+N)');
    expect(item(toolbar, 'bold').attributes.value.ariaLabel).toBe('Negrito (Ctrl+N)');
    expect(item(toolbar, 'italic').tooltip.value).toBe('Itálico');
  });

  describe('legacy toolbar text options win over translations and the pack', () => {
    const i18n = portugueseWithBoldOverride;
    const cases: ReadonlyArray<[string, Omit<Config, 'selector'>]> = [
      ['toolbarTexts', { toolbarTexts: { bold: 'legacy' } }],
      ['modules.toolbar.texts', { modules: { toolbar: { texts: { bold: 'legacy' } } } }],
      ['ui.toolbar.texts', { ui: { toolbar: { texts: { bold: 'legacy' } } } }],
      ['ui.toolbar.strings', { ui: { toolbar: { strings: { bold: 'legacy' } } } }],
    ];
    for (const [name, config] of cases) {
      it(name, async () => {
        const toolbar = createToolbar(config, i18n);
        expect(item(toolbar, 'bold').tooltip.value).toBe('legacy');
        expect(item(toolbar, 'italic').tooltip.value).toBe('Itálico');
      });
    }

    it('keeps the existing order between the legacy options', async () => {
      const toolbar = createToolbar(
        {
          toolbarTexts: { bold: 'toolbarTexts', italic: 'toolbarTexts', underline: 'toolbarTexts' },
          modules: { toolbar: { texts: { italic: 'modules', underline: 'modules' } } },
          ui: {
            toolbar: { texts: { underline: 'ui.texts', link: 'ui.texts' }, strings: { link: 'ui.toolbar.strings' } },
          },
        },
        i18n,
      );
      expect(item(toolbar, 'bold').tooltip.value).toBe('toolbarTexts');
      expect(item(toolbar, 'italic').tooltip.value).toBe('modules');
      expect(item(toolbar, 'underline').tooltip.value).toBe('ui.texts');
      expect(item(toolbar, 'link').tooltip.value).toBe('ui.toolbar.strings');
    });

    it('falls through an undefined legacy value', async () => {
      const toolbar = createToolbar({ ui: { toolbar: { strings: { bold: undefined } } } }, i18n);
      expect(item(toolbar, 'bold').tooltip.value).toBe('from translations');
    });
  });

  it('labels the mounted toolbar and sets lang only when a locale is configured', async () => {
    const english = document.createElement('div');
    const translated = document.createElement('div');
    document.body.append(english, translated);
    createToolbar({}, ENGLISH_I18N, english);
    createToolbar({}, portuguese, translated);
    await nextTick();
    const englishRoot = english.querySelector('[role="toolbar"]');
    const translatedRoot = translated.querySelector('[role="toolbar"]');
    expect(englishRoot?.getAttribute('aria-label')).toBe('Toolbar');
    expect(englishRoot?.hasAttribute('lang')).toBe(false);
    expect(translatedRoot?.getAttribute('aria-label')).toBe('Barra de ferramentas');
    expect(translatedRoot?.getAttribute('lang')).toBe('pt-BR');
  });

  it('names separators and split-field arrows from the catalog', async () => {
    const english = document.createElement('div');
    const translated = document.createElement('div');
    document.body.append(english, translated);
    const visible = { ui: { toolbar: { overflow: 'visible' } } } satisfies Omit<Config, 'selector'>;
    createToolbar(visible, ENGLISH_I18N, english);
    createToolbar(visible, portuguese, translated);
    await nextTick();
    const names = (root: HTMLElement) => ({
      separator: root.querySelector('[role="separator"]')?.getAttribute('aria-label'),
      listCaret: root.querySelector('[data-item="btn-list-caret"]')?.getAttribute('aria-label'),
      fontCaret: root.querySelector('[data-item="btn-fontFamily-toggle"]')?.getAttribute('aria-label'),
    });
    expect(names(english)).toEqual({
      separator: 'Toolbar separator',
      listCaret: 'Bullet list options',
      fontCaret: 'Font family options',
    });
    expect(names(translated)).toEqual({
      separator: 'Separador da barra de ferramentas',
      listCaret: 'Opções de Lista com marcadores',
      fontCaret: 'Opções de Fonte',
    });
  });

  it('names the busy list status from the catalog', async () => {
    const statusNames = (i18n: SuperDocI18n) =>
      [false, true].map((splitButton) => {
        const toolbarItem = useToolbarItem({
          type: 'button',
          name: 'list',
          icon: '<svg />',
          hasCaret: splitButton,
          splitButton,
          attributes: { ariaLabel: 'list', ariaBusy: true },
        });
        const wrapper = mount(ToolbarButton, {
          props: { toolbarItem },
          global: { provide: { [SUPERDOC_I18N_KEY]: i18n } },
        });
        const name = wrapper.find('[role="status"]').attributes('aria-label');
        wrapper.unmount();
        return name;
      });
    expect(statusNames(ENGLISH_I18N)).toEqual(['Applying list', 'Applying list']);
    expect(statusNames(portuguese)).toEqual(['Aplicando lista', 'Aplicando lista']);
  });
});
