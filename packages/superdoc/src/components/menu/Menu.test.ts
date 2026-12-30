import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { h, nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import Menu, { nextEnabledMenuIndex } from '@superdoc/common/components/menu/Menu.vue';
import type { MenuItem, MenuSection } from '@superdoc/common/components/menu/menu-types.ts';

const SECTIONS: MenuSection[] = [
  {
    id: 'clipboard',
    attrs: { 'data-section': 'clipboard' },
    items: [
      { id: 'cut', label: 'Cut', shortcut: 'Ctrl+X', icon: 'cut', attrs: { 'data-id': 'cut' } },
      { id: 'copy', label: 'Copy', disabled: true },
      { id: 'paste', label: 'Paste' },
    ],
  },
  {
    id: 'more',
    items: [{ id: 'insert', label: 'Insert', submenu: true }],
  },
];

function mountMenu(props: Record<string, unknown> = {}) {
  return mount(Menu, {
    attachTo: document.body,
    props: { sections: SECTIONS, ...props },
    slots: { icon: ({ item }: { item: MenuItem }) => h('svg', { 'data-icon': String(item.icon) }) },
  });
}

const highlightedId = (wrapper: ReturnType<typeof mountMenu>) =>
  wrapper.find('.sd-menu__item--highlighted').attributes('data-id') ??
  wrapper.find('.sd-menu__item--highlighted').text();

describe('Menu', () => {
  it('renders sections, separators, shortcuts, submenu chevrons and item attributes', () => {
    const wrapper = mountMenu({ label: 'Edit' });
    const menu = wrapper.get('[role="menu"]');
    expect(menu.attributes('aria-label')).toBe('Edit');
    expect(wrapper.findAll('[role="menuitem"]').map((item) => item.find('.sd-menu__label').text())).toEqual([
      'Cut',
      'Copy',
      'Paste',
      'Insert',
    ]);
    expect(wrapper.findAll('[role="separator"]')).toHaveLength(1);
    expect(wrapper.find('[data-section="clipboard"]').exists()).toBe(true);
    expect(wrapper.get('[data-id="cut"] .sd-menu__shortcut').text()).toBe('Ctrl+X');
    expect(wrapper.find('[data-id="cut"] [data-icon="cut"]').exists()).toBe(true);
    const insert = wrapper.findAll('[role="menuitem"]')[3];
    expect(insert.attributes('aria-haspopup')).toBe('menu');
    expect(insert.find('.sd-menu__chevron').exists()).toBe(true);
    wrapper.unmount();
  });

  it('marks disabled items and ignores clicks on them', async () => {
    const wrapper = mountMenu();
    const copy = wrapper.findAll('[role="menuitem"]')[1];
    expect(copy.attributes('aria-disabled')).toBe('true');
    expect(copy.classes()).toContain('sd-menu__item--disabled');
    await copy.trigger('click');
    expect(wrapper.emitted('select')).toBeUndefined();

    await wrapper.findAll('[role="menuitem"]')[2].trigger('click');
    expect(wrapper.emitted('select')?.[0]?.[0]).toMatchObject({ id: 'paste' });
    wrapper.unmount();
  });

  it('moves the highlight with the keyboard, skipping disabled items and wrapping', async () => {
    const wrapper = mountMenu({ highlightFirst: true });
    await nextTick();
    const menu = wrapper.get('[role="menu"]');
    expect(highlightedId(wrapper)).toBe('cut');

    await menu.trigger('keydown', { key: 'ArrowDown' });
    expect(highlightedId(wrapper)).toBe('Paste');
    await menu.trigger('keydown', { key: 'ArrowDown' });
    await menu.trigger('keydown', { key: 'ArrowDown' });
    expect(highlightedId(wrapper)).toBe('cut');
    await menu.trigger('keydown', { key: 'ArrowUp' });
    expect(highlightedId(wrapper)).toBe('Insert');
    await menu.trigger('keydown', { key: 'Home' });
    expect(highlightedId(wrapper)).toBe('cut');
    await menu.trigger('keydown', { key: 'End' });
    expect(highlightedId(wrapper)).toBe('Insert');
    wrapper.unmount();
  });

  it('activates with Enter or Space, opens submenus with ArrowRight and cancels with Escape', async () => {
    const wrapper = mountMenu({ highlightFirst: true });
    await nextTick();
    const menu = wrapper.get('[role="menu"]');

    await menu.trigger('keydown', { key: 'ArrowRight' });
    expect(wrapper.emitted('select')).toBeUndefined();
    await menu.trigger('keydown', { key: 'Enter' });
    await menu.trigger('keydown', { key: 'End' });
    await menu.trigger('keydown', { key: 'ArrowRight' });
    await menu.trigger('keydown', { key: ' ' });
    expect(wrapper.emitted('select')?.map(([item]) => (item as { id: string }).id)).toEqual([
      'cut',
      'insert',
      'insert',
    ]);

    await menu.trigger('keydown', { key: 'Escape' });
    expect(wrapper.emitted('cancel')).toHaveLength(1);
    wrapper.unmount();
  });

  it('lets a host drive the keyboard through handleKeydown and the highlighted model', async () => {
    const wrapper = mountMenu({ highlighted: 0 });
    const event = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true });
    expect((wrapper.vm as unknown as { handleKeydown(event: KeyboardEvent): boolean }).handleKeydown(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(wrapper.emitted('update:highlighted')).toEqual([[2]]);
    const ignored = new KeyboardEvent('keydown', { key: 'a', cancelable: true });
    expect((wrapper.vm as unknown as { handleKeydown(event: KeyboardEvent): boolean }).handleKeydown(ignored)).toBe(
      false,
    );
    expect(ignored.defaultPrevented).toBe(false);
    wrapper.unmount();
  });

  it('follows the pointer and clears the highlight when the pointer leaves', async () => {
    const wrapper = mountMenu();
    const items = wrapper.findAll('[role="menuitem"]');
    await items[2].trigger('pointermove');
    expect(highlightedId(wrapper)).toBe('Paste');
    await items[1].trigger('pointermove');
    expect(wrapper.find('.sd-menu__item--highlighted').exists()).toBe(false);
    await items[0].trigger('pointermove');
    await wrapper.get('[role="menu"]').trigger('pointerleave');
    expect(wrapper.find('.sd-menu__item--highlighted').exists()).toBe(false);
    wrapper.unmount();
  });

  it('takes focus when asked and points assistive technology at the highlighted item', async () => {
    const wrapper = mountMenu({ autofocus: true, highlightFirst: true });
    await nextTick();
    const menu = wrapper.get('[role="menu"]');
    expect(document.activeElement).toBe(menu.element);
    expect(menu.attributes('tabindex')).toBe('0');
    const active = menu.attributes('aria-activedescendant');
    expect(active).toBeTruthy();
    expect(document.getElementById(active!)?.textContent).toContain('Cut');
    wrapper.unmount();

    const passive = mountMenu();
    expect(passive.get('[role="menu"]').attributes('tabindex')).toBeUndefined();
    expect(passive.get('[role="menu"]').attributes('aria-activedescendant')).toBeUndefined();
    passive.unmount();
  });

  it('takes focus on request once its host can show it', async () => {
    const wrapper = mountMenu({ autofocus: true, highlightFirst: true });
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    (wrapper.vm as unknown as { focus(): void }).focus();
    expect(document.activeElement).toBe(wrapper.get('[role="menu"]').element);
    outside.remove();
    wrapper.unmount();
  });

  it('keeps focus where it is when an item is pressed', async () => {
    const wrapper = mountMenu();
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    wrapper.findAll('[role="menuitem"]')[0].element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    wrapper.unmount();
  });

  it('adds host classes and renders without the surface when embedded', () => {
    const wrapper = mountMenu({
      surface: false,
      classes: { item: 'host-item', icon: 'host-icon', label: 'host-label' },
    });
    expect(wrapper.get('[role="menu"]').classes()).not.toContain('sd-menu-surface');
    expect(wrapper.findAll('.host-item')).toHaveLength(4);
    expect(wrapper.findAll('.host-icon')).toHaveLength(4);
    expect(wrapper.findAll('.host-label')).toHaveLength(4);
    wrapper.unmount();
  });
});

describe('nextEnabledMenuIndex', () => {
  const items = (...disabled: boolean[]): MenuItem[] =>
    disabled.map((off, index) => ({ id: `${index}`, label: `${index}`, disabled: off }));

  it('moves in either direction, wraps and skips disabled items', () => {
    expect(nextEnabledMenuIndex(items(false, false, false), 0, 1)).toBe(1);
    expect(nextEnabledMenuIndex(items(false, false, false), 2, 1)).toBe(0);
    expect(nextEnabledMenuIndex(items(false, false, false), 0, -1)).toBe(2);
    expect(nextEnabledMenuIndex(items(false, true, true, false), 0, 1)).toBe(3);
  });

  it('starts from either end without a current item and returns -1 when nothing is enabled', () => {
    expect(nextEnabledMenuIndex(items(true, false, false), -1, 1)).toBe(1);
    expect(nextEnabledMenuIndex(items(false, false, true), -1, -1)).toBe(1);
    expect(nextEnabledMenuIndex(items(true, true), 0, 1)).toBe(-1);
    expect(nextEnabledMenuIndex([], 0, 1)).toBe(-1);
  });
});

describe('Menu theming', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const require = createRequire(import.meta.url);
  const menuSource = readFileSync(require.resolve('@superdoc/common/components/menu/Menu.vue'), 'utf-8');
  const style = menuSource.slice(menuSource.indexOf('<style>'));
  const forcedColorsBlock = /@media \(forced-colors: active\) \{[\s\S]*?\n\}\n/;
  const themableStyle = style.replace(forcedColorsBlock, '');
  const variables = readFileSync(resolve(here, '../../assets/styles/helpers/variables.css'), 'utf-8');
  const defaults = new Map(
    [...variables.matchAll(/(--sd-ui-menu-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
  );

  it('reads every value from a menu token whose fallback matches its default', () => {
    const declarations = [...themableStyle.matchAll(/^\s+([a-z-]+):\s*([^;]+);/gm)];
    const literal = declarations.filter(
      ([, property, value]) =>
        !value.includes('var(--sd-ui-menu-') &&
        ![
          'display',
          'flex',
          'flex-direction',
          'align-items',
          'justify-content',
          'box-sizing',
          'width',
          'height',
          'border',
          'background',
          'font',
          'text-align',
          'cursor',
          'outline',
          'outline-offset',
          'user-select',
          'line-height',
          'fill',
        ].includes(property),
    );
    expect(literal.map(([declaration]) => declaration.trim())).toEqual([]);

    const mismatched = [...themableStyle.matchAll(/var\((--sd-ui-menu-[\w-]+),\s*([^;]+?)\);/g)]
      .map(([, name, fallback]) => ({
        name,
        fallback: fallback.replace(/^var\(--sd-ui-menu-text-muted, (.+)\)$/, '$1'),
      }))
      .filter(({ name }) => defaults.has(name) && !defaults.get(name)!.startsWith('var('))
      .filter(({ name, fallback }) => defaults.get(name) !== fallback);
    expect(mismatched).toEqual([]);
  });
});
