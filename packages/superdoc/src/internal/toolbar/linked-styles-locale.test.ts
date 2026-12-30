import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { BuiltInToolbar } from './built-in-toolbar.js';
import ButtonGroup from './built-in/ButtonGroup.vue';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { globalPropertiesWith } from '../../test-support/global-properties.js';
import { normalizeUiConfig } from '../../core/config/normalize-ui-config.js';
import type { SuperDocI18n } from '../../core/i18n/create-i18n.js';
import { createHighContrastMode } from '../../composables/use-high-contrast-mode.js';
import type { Config } from '../../core/types/index.js';
import type { StyleCatalogItem } from '../../public/ui/types.js';
import { recordSurfaceText } from '../../test-support/surface-text.js';
import { loadBundledLocales } from '../../test-support/bundled-locales.js';

const PX_PER_CHARACTER = 8;

class CharacterCountCanvas {
  getContext() {
    return { font: '', measureText: (text: string) => ({ width: text.length * PX_PER_CHARACTER }) };
  }
}

vi.stubGlobal('OffscreenCanvas', CharacterCountCanvas);
afterAll(() => {
  vi.unstubAllGlobals();
});

const toolbars: BuiltInToolbar[] = [];
const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  for (const toolbar of toolbars.splice(0)) toolbar.destroy();
  document.body.innerHTML = '';
});

function toolbarWith(i18n: SuperDocI18n, config: Omit<Config, 'selector'> = {}) {
  const options = normalizeUiConfig(config).toolbar.options;
  const toolbar = new BuiltInToolbar({ ...options, selector: null, highContrastMode: createHighContrastMode(), i18n });
  toolbars.push(toolbar);
  const item = toolbar.getToolbarItemByName('linkedStyles');
  if (!item) throw new Error('missing linkedStyles toolbar item');
  return { toolbar, item };
}

function linkedStyles(i18n: SuperDocI18n, config: Omit<Config, 'selector'> = {}) {
  return toolbarWith(i18n, config).item;
}

const LOCALES = await loadBundledLocales();

const ACTIVATIONS = [
  { styleId: 'Heading1', styleName: 'heading 1' },
  { styleId: 'ContractClause', styleName: 'Contract clause' },
  { styleId: 'Heading2', styleName: null },
  { styleId: 'Normal', styleName: 'Normal' },
];

describe('linked styles button locale', () => {
  it.each(LOCALES)('records the $name label and width as styles become active', async ({ name, i18n }) => {
    const item = linkedStyles(i18n);
    const state = (when: string) =>
      `${when}: label=${item.label.value} style=${JSON.stringify(item.style.value)} layoutWidth=${item.layoutWidth.value}`;
    const lines = [`characters measure ${PX_PER_CHARACTER}px`, state('initially')];
    for (const active of ACTIVATIONS) {
      item.activate(active);
      lines.push(state(`after ${JSON.stringify(active)}`));
    }
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot(
      `./__snapshots__/linked-styles-locale/button.${name}.txt`,
    );
  });
});

describe('linked styles menu accessible names', () => {
  function catalogItem(id: string, name: string, builtin: boolean): StyleCatalogItem {
    return {
      id,
      name,
      aliases: [],
      type: builtin ? 'linked' : 'paragraph',
      custom: !builtin,
      builtin,
      default: false,
      basedOn: null,
      next: null,
      link: null,
      priority: null,
      qFormat: true,
      hidden: false,
      semiHidden: false,
      unhideWhenUsed: false,
      locked: false,
      provenance: 'authored',
      visibility: { quickGallery: true, recommended: true, all: true, effectivelyHidden: false },
    };
  }
  const catalog = [catalogItem('Heading1', 'heading 1', true), catalogItem('ContractClause', 'Contract clause', false)];

  async function openMenu(i18n: SuperDocI18n, activeStyle: { styleId: string; styleName: string } | null) {
    const { toolbar, item } = toolbarWith(i18n);
    vi.spyOn(toolbar, 'getLinkedStyleOptions').mockReturnValue(catalog);
    vi.spyOn(toolbar, 'getActiveLinkedStyleId').mockReturnValue(activeStyle?.styleId ?? null);
    if (activeStyle) item.activate(activeStyle);
    const toolbarItems = [item];
    wrappers.push(
      mount(ButtonGroup, {
        props: { toolbarItems, overflowItems: [], position: 'left' },
        attachTo: document.body,
        global: {
          provide: { [SUPERDOC_I18N_KEY]: i18n },
          config: { globalProperties: globalPropertiesWith({ $toolbar: toolbar }) },
        },
      }),
    );
    item.expand.value = true;
    await nextTick();
    await nextTick();
    const menu = document.querySelector('.sd-toolbar-dropdown-menu');
    if (!menu) throw new Error('linked styles menu did not open');
    return menu;
  }

  it.each(
    LOCALES.flatMap((locale) =>
      [null, { styleId: 'Heading1', styleName: 'heading 1' }].map((activeStyle) => ({
        ...locale,
        activeStyle,
        title: `menu.${locale.name}.${activeStyle ? 'heading-active' : 'nothing-active'}`,
      })),
    ),
  )('records $title', async ({ i18n, activeStyle, title }) => {
    const menu = await openMenu(i18n, activeStyle);
    await expect(recordSurfaceText(menu)).toMatchFileSnapshot(`./__snapshots__/linked-styles-locale/${title}.txt`);
  });
});
