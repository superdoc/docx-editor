import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import ToolbarButton from './ToolbarButton.vue';
import { makeDefaultItems } from './default-items.js';
import { toolbarIcons } from './toolbarIcons.js';
import { toolbarTexts } from './toolbarTexts.js';
import { ENGLISH_I18N, loadSuperDocI18n } from '../../../core/i18n/create-i18n.js';
import { recordSurfaceText } from '../../../test-support/surface-text.js';
import { SUPERDOC_I18N_KEY } from '../../../composables/superdoc-i18n-key.js';
import { loadBundledLocales } from '../../../test-support/bundled-locales.js';

const BUNDLED_LOCALES = await loadBundledLocales();

describe('built-in toolbar — link accessible name', () => {
  const mounted: Array<{ unmount: () => void }> = [];
  afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
  });

  const findLink = () => {
    const items = makeDefaultItems({
      superToolbar: { config: {}, ui: {} },
      toolbarIcons,
      toolbarTexts,
      t: ENGLISH_I18N.t,
      formatNumber: ENGLISH_I18N.formatNumber,
    });
    const link = items.defaultItems.find((item) => item.name?.value === 'link');
    if (!link) throw new Error('expected a link item in the default toolbar items');
    return link;
  };

  const mountLink = (link) => {
    const wrapper = mount(ToolbarButton, { props: { toolbarItem: link } });
    mounted.push(wrapper);
    return async () => {
      await nextTick();
      const root = wrapper.find('[data-sd-part="toolbar-item"]');
      return { name: root.attributes('aria-label'), pressed: root.attributes('aria-pressed') };
    };
  };

  it('announces a real name before any interaction', async () => {
    const link = findLink();
    const announced = mountLink(link);
    expect(link.attributes.value.ariaLabel).toBe('Link dropdown');
    expect(await announced()).toEqual({ name: 'Link dropdown', pressed: undefined });
  });

  it('keeps the name when activated with an href', async () => {
    const link = findLink();
    const announced = mountLink(link);
    link.activate({ href: 'https://example.com' });
    expect(link.attributes.value.ariaLabel).toBe('Link dropdown');
    expect(link.attributes.value.href).toBe('https://example.com');
    expect(await announced()).toEqual({ name: 'Link dropdown', pressed: undefined });
  });

  it('keeps the name when activated without an href', async () => {
    const link = findLink();
    const announced = mountLink(link);
    link.activate({});
    expect(link.attributes.value.ariaLabel).toBe('Link dropdown');
    expect(link.attributes.value.href).toBeUndefined();
    expect(await announced()).toEqual({ name: 'Link dropdown', pressed: undefined });
  });

  it('keeps the name across deactivation — the toolbar sync path that broke it', async () => {
    const link = findLink();
    const announced = mountLink(link);
    link.activate({ href: 'https://example.com' });
    link.deactivate();
    expect(link.attributes.value.ariaLabel).toBe('Link dropdown');
    expect(link.attributes.value.href).toBeUndefined();
    expect(await announced()).toEqual({ name: 'Link dropdown', pressed: undefined });
  });

  it('preserves attributes it was never told about', () => {
    const link = findLink();
    link.attributes.value = { ...link.attributes.value, dataTestSentinel: 'keep-me' };

    link.activate({ href: 'https://example.com' });
    expect(link.attributes.value.dataTestSentinel, 'activation must not drop unrelated attributes').toBe('keep-me');
    expect(link.attributes.value.href).toBe('https://example.com');

    link.deactivate();
    expect(link.attributes.value.dataTestSentinel, 'deactivation must not drop unrelated attributes').toBe('keep-me');
    expect(link.attributes.value.ariaLabel).toBe('Link dropdown');
    expect(link.attributes.value.href).toBeUndefined();
  });

  it('survives repeated toolbar state syncs', async () => {
    const link = findLink();
    const announced = mountLink(link);
    for (let i = 0; i < 5; i += 1) {
      link.activate({ href: `https://example.com/${i}` });
      expect(await announced()).toEqual({ name: 'Link dropdown', pressed: undefined });
      link.deactivate();
      expect(await announced()).toEqual({ name: 'Link dropdown', pressed: undefined });
    }
  });
});

describe('built-in toolbar — toggle state', () => {
  const defaultItem = (i18n, name) => {
    const { defaultItems, overflowItems } = makeDefaultItems({
      superToolbar: { config: {}, ui: {} },
      toolbarIcons,
      toolbarTexts,
      t: i18n.t,
      formatNumber: i18n.formatNumber,
    });
    const item = [...defaultItems, ...overflowItems].find((candidate) => candidate.name.value === name);
    if (!item) throw new Error(`expected a default ${name} item`);
    return item;
  };

  const record = (i18n, item, isOverflowItem = false) => {
    const wrapper = mount(ToolbarButton, {
      props: { toolbarItem: item, isOverflowItem },
      global: { provide: { [SUPERDOC_I18N_KEY]: i18n } },
    });
    try {
      return recordSurfaceText(wrapper.element);
    } finally {
      wrapper.unmount();
    }
  };

  it.each(BUNDLED_LOCALES.map(({ name, i18n }) => ({ locale: name, i18n })))(
    'records toggle and command buttons with their state in $locale',
    async ({ locale, i18n }) => {
      const sections = ['bold', 'italic', 'copyFormat', 'clearFormatting', 'link', 'list', 'numberedlist'].flatMap(
        (name) => {
          const item = defaultItem(i18n, name);
          const off = record(i18n, item);
          item.activate();
          return [
            `${name} inactive`,
            off,
            `${name} active`,
            record(i18n, item),
            `${name} active in the overflow menu`,
            record(i18n, item, true),
          ];
        },
      );
      await expect(sections.join('\n')).toMatchFileSnapshot(`./__snapshots__/ToolbarButton/states.${locale}.txt`);
    },
  );
});

describe('built-in toolbar — line spacing options', () => {
  const lineSpacingLabels = (i18n) => {
    const { defaultItems, overflowItems } = makeDefaultItems({
      superToolbar: { config: {}, ui: {} },
      toolbarIcons,
      toolbarTexts,
      t: i18n.t,
      formatNumber: i18n.formatNumber,
    });
    const item = [...defaultItems, ...overflowItems].find((candidate) => candidate.name.value === 'lineHeight');
    return item?.nestedOptions.value.map((option) => option.label);
  };

  it('writes each spacing with the decimal separator of the interface language', async () => {
    expect(lineSpacingLabels(ENGLISH_I18N)).toEqual(['1.00', '1.15', '1.50', '2.00', '2.50', '3.00']);
    const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
    expect(lineSpacingLabels(portuguese)).toEqual(['1,00', '1,15', '1,50', '2,00', '2,50', '3,00']);
  });
});
