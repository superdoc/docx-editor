import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import ColorPicker from '@superdoc/common/components/pickers/ColorPicker.vue';
import Menu from '@superdoc/common/components/menu/Menu.vue';
import DialogLayout from '@superdoc/common/components/ui/DialogLayout.vue';
import FormNumberInput from '@superdoc/common/components/ui/FormNumberInput.vue';
import FormSelect from '@superdoc/common/components/ui/FormSelect.vue';
import LinkPopover from '@superdoc/common/components/popovers/LinkPopover.vue';
import Icon from '@superdoc/common/components/ui/Icon.vue';
import MenuIcon from '@superdoc/common/components/menu/MenuIcon.vue';
import {
  BUILT_IN_ICONS,
  iconOverridesKey,
  menuIconId,
  normalizeIconOverrides,
  normalizeIconSvg,
  useIconOverrides,
} from '@superdoc/common/icons/registry';
import type { IconId } from '../core/types/index.js';

const LUCIDE_X =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-x"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const FILLED_CHECK = '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M2 8l4 4 8-8z"/></svg>';

const withIcons = (icons: Record<string, string>) => ({
  global: { provide: { [iconOverridesKey as symbol]: normalizeIconOverrides(icons) } },
});

async function importEngineRegistryCopy(): Promise<typeof import('@superdoc/common/icons/registry')> {
  if (!process.versions.bun) {
    vi.resetModules();
    return import('@superdoc/common/icons/registry');
  }
  const path = createRequire(import.meta.url).resolve('@superdoc/common/icons/registry');
  return import(path + '?engine-copy');
}

describe('icon registry', () => {
  it('keys every built-in glyph by a public icon id', () => {
    const ids: readonly IconId[] = Object.keys(BUILT_IN_ICONS) as (keyof typeof BUILT_IN_ICONS)[];
    expect(ids).toContain('close');
    for (const glyph of Object.values(BUILT_IN_ICONS)) {
      expect(glyph.viewBox).toMatch(/^-?\d+ -?\d+ \d+ \d+$/);
      expect(glyph.paths.length).toBeGreaterThan(0);
    }
  });

  it('shares overrides with a separately bundled copy of the registry, as the engine has', async () => {
    const engineCopy = await importEngineRegistryCopy();
    expect(engineCopy.useIconOverrides).not.toBe(useIconOverrides);
    expect(engineCopy.iconOverridesKey).toBe(iconOverridesKey);
    const EngineConsumer = defineComponent({
      setup() {
        const overrides = engineCopy.useIconOverrides();
        return () => h('output', Object.keys(overrides).join(','));
      },
    });
    expect(mount(EngineConsumer, withIcons({ 'merge-cells': FILLED_CHECK })).text()).toBe('merge-cells');
  });

  it('maps engine menu glyph names to semantic ids and passes ids through', () => {
    expect(menuIconId('check')).toBe('accept-change');
    expect(menuIconId('merge')).toBe('merge-cells');
    expect(menuIconId('table-properties')).toBe('table-properties');
    expect(menuIconId('unknown')).toBe('unknown');
  });

  it('normalizes a stroke-only Lucide svg so SuperDoc sizes it and keeps it unfilled', () => {
    const svg = normalizeIconSvg(LUCIDE_X);
    expect(svg).toContain('width="100%" height="100%"');
    expect(svg).not.toContain('"24"');
    expect(svg).toContain('style="fill: none"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain('focusable="false"');
    expect(svg).toContain('<path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>');
  });

  it('normalizes a filled svg without changing its fill', () => {
    expect(normalizeIconSvg(FILLED_CHECK)).toBe(
      '<svg viewBox="0 0 16 16" width="100%" height="100%" aria-hidden="true" focusable="false"><path d="M2 8l4 4 8-8z"/></svg>',
    );
  });

  it('keeps an author style and an explicit accessibility attribute', () => {
    expect(normalizeIconSvg('<svg style="opacity: .8;" fill="none" aria-hidden="false"><path/></svg>')).toBe(
      '<svg fill="none" width="100%" height="100%" style="opacity: .8; fill: none" aria-hidden="false" focusable="false"><path/></svg>',
    );
  });

  it('gives the same result when it runs again', () => {
    const once = normalizeIconSvg(LUCIDE_X);
    expect(normalizeIconSvg(once)).toBe(once);
  });

  it('leaves markup that does not start with an svg element untouched', () => {
    expect(normalizeIconSvg('B')).toBe('B');
  });

  it('drops non-string overrides', () => {
    expect(normalizeIconOverrides({ close: FILLED_CHECK, add: 42, delete: null })).toEqual({
      close: normalizeIconSvg(FILLED_CHECK),
    });
    expect(normalizeIconOverrides(undefined)).toEqual({});
  });
});

describe('Icon', () => {
  it('renders a filled built-in glyph the way MenuIcon did', () => {
    const wrapper = mount(MenuIcon, { props: { name: 'check' } });
    expect(wrapper.html()).toBe(
      `<svg viewBox="0 0 448 512" width="13" height="13" fill="currentColor" aria-hidden="true" class="sd-menu-icon">\n  <path d="${BUILT_IN_ICONS['accept-change'].paths[0]}"></path>\n</svg>`,
    );
  });

  it('renders a stroke-only built-in glyph with an unfilled stroked path', () => {
    const path = mount(Icon, { props: { id: 'close', size: 16 } }).get('path');
    expect(path.attributes()).toMatchObject({
      d: 'm4 4 8 8m0-8-8 8',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.5',
      'stroke-linecap': 'round',
    });
  });

  it('keeps the stroke caps and joins a glyph asks for', () => {
    expect(
      mount(Icon, { props: { id: 'submenu' } })
        .get('path')
        .attributes(),
    ).toMatchObject({
      'stroke-width': '1.2',
      'stroke-linecap': 'butt',
      'stroke-linejoin': 'miter',
    });
    expect(
      mount(Icon, { props: { id: 'chevron-down' } })
        .get('path')
        .attributes(),
    ).toMatchObject({
      'stroke-linecap': 'round',
      'stroke-linejoin': 'miter',
    });
  });

  it('leaves the size to CSS when asked for no size', () => {
    const svg = mount(Icon, { props: { id: 'submenu', size: null } }).get('svg');
    expect(svg.attributes('width')).toBeUndefined();
    expect(svg.attributes('height')).toBeUndefined();
  });

  it('renders nothing for an unknown id or a missing menu name', () => {
    expect(mount(Icon, { props: { id: 'nope' } }).html()).toBe('<!--v-if-->');
    expect(mount(MenuIcon).html()).toBe('<!--v-if-->');
  });

  it('renders a configured override at the requested size, hidden from assistive technology', () => {
    const wrapper = mount(MenuIcon, {
      props: { name: 'close', size: 20 },
      ...withIcons({ 'reject-change': LUCIDE_X }),
    });
    const host = wrapper.get<HTMLSpanElement>('span.sd-icon');
    expect(host.attributes('aria-hidden')).toBe('true');
    expect(host.element.style).toMatchObject({
      display: 'inline-flex',
      width: '20px',
      height: '20px',
      flexShrink: '0',
    });
    expect(host.get('svg').attributes()).toMatchObject({ fill: 'none', style: 'fill: none' });
    expect(host.get('svg').attributes()).toMatchObject({ width: '100%', height: '100%' });
  });
});

describe('DialogLayout close icon', () => {
  it('keeps the text glyph by default', () => {
    const wrapper = mount(DialogLayout, { props: { title: 'T', closeLabel: 'Close' } });
    expect(wrapper.get('.sd-dialog-close').text()).toBe('×');
  });

  it('renders the configured close icon while the button keeps its accessible name', () => {
    const wrapper = mount(DialogLayout, {
      props: { title: 'T', closeLabel: 'Close' },
      ...withIcons({ close: LUCIDE_X }),
    });
    const close = wrapper.get('.sd-dialog-close');
    expect(close.attributes('aria-label')).toBe('Close');
    expect(close.text()).toBe('');
    expect(close.find('.sd-icon svg.lucide-x').exists()).toBe(true);
  });
});

describe('shared control glyphs', () => {
  const linkProps = { mode: 'add', translate: (key: string) => key, canApply: true, openDisabled: false } as const;
  const cases = [
    ['chevron-down', () => mount(FormSelect, withIcons({ 'chevron-down': FILLED_CHECK }))],
    ['step-up', () => mount(FormNumberInput, withIcons({ 'step-up': FILLED_CHECK }))],
    ['step-down', () => mount(FormNumberInput, withIcons({ 'step-down': FILLED_CHECK }))],
    ['link-address', () => mount(LinkPopover, { props: linkProps, ...withIcons({ 'link-address': FILLED_CHECK }) })],
    ['open-link', () => mount(LinkPopover, { props: linkProps, ...withIcons({ 'open-link': FILLED_CHECK }) })],
    [
      'submenu',
      () =>
        mount(Menu, {
          props: { sections: [{ id: 's', items: [{ id: 'more', label: 'More', submenu: true }] }] },
          ...withIcons({ submenu: FILLED_CHECK }),
        }),
    ],
    [
      'selected',
      () =>
        mount(ColorPicker, {
          props: { palette: [{ rows: [[{ value: '#ff0000', label: 'Red' }]] }], selected: '#ff0000' },
          ...withIcons({ selected: FILLED_CHECK }),
        }),
    ],
  ] as const;

  it.each(cases)('draws %s from the registry, so ui.icons replaces it', (id, render) => {
    const wrapper = render();
    expect(wrapper.findAll('.sd-icon'), id).toHaveLength(1);
    wrapper.unmount();
  });
});
