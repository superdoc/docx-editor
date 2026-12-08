import { afterEach, expect, it } from 'vite-plus/test';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { nextTick, shallowRef } from 'vue';
import ToolbarDropdown from './ToolbarDropdown.vue';
import { PORTAL_TARGET_KEY, createThemeScope } from '../../../core/theme/theme-scope.js';
import type { ToolbarItemOption } from './use-toolbar-item.js';
let wrapper: VueWrapper | null;
afterEach(() => {
  wrapper?.unmount();
  document.body.replaceChildren();
});
it('carries the toolbar owner into teleported palette content', async () => {
  wrapper = mount(ToolbarDropdown, {
    props: { show: true, options: [{ key: 'red', label: 'Red' }] },
    attachTo: document.body,
    global: { provide: { sdToolbarOwnerId: 'palette-editor-owner' } },
  });
  await nextTick();
  const menu = document.querySelector<HTMLElement>('.toolbar-dropdown-menu');
  expect(menu?.dataset.superdocUiOwner).toBe('palette-editor-owner');
  expect(menu?.textContent).toContain('Red');
});

it.each([
  ['inside', true],
  ['outside', false],
])(
  'teleports to the instance portal while fullscreen only when the fullscreen element contains it (%s)',
  async (_case, inside) => {
    const fullscreen = document.body.appendChild(document.createElement('section'));
    const scope = createThemeScope({ className: 'sd-theme-a', portalTarget: inside ? fullscreen : document.body });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreen });
    try {
      wrapper = mount(ToolbarDropdown, {
        props: { show: true, options: [{ key: 'red', label: 'Red' }] },
        attachTo: document.body,
        global: { provide: { [PORTAL_TARGET_KEY]: shallowRef(scope.portalRoot) } },
      });
      await nextTick();
      const menu = document.querySelector('.toolbar-dropdown-menu');
      expect(fullscreen.contains(menu)).toBe(true);
      expect(scope.portalRoot.contains(menu)).toBe(inside);
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement');
    }
  },
);

const focusedLabelOnOpen = async (options: ToolbarItemOption[]) => {
  wrapper = mount(ToolbarDropdown, { props: { show: true, options }, attachTo: document.body });
  await flushPromises();
  return document.activeElement?.textContent;
};

it('focuses the option whose object class sets sd-selected to a truthy value', async () => {
  const focused = await focusedLabelOnOpen([
    { key: 'missing', label: 'Missing', class: { other: true } },
    { key: 'falsy', label: 'Falsy', class: { 'sd-selected': false } },
    { key: 'selected', label: 'Selected', props: { class: { 'sd-selected': true } } },
  ]);
  expect(focused).toBe('Selected');
});

it('focuses the option whose array class contains a selected object', async () => {
  const focused = await focusedLabelOnOpen([
    { key: 'plain', label: 'Plain' },
    { key: 'selected', label: 'Selected', class: ['foo', { 'sd-selected': true }] },
  ]);
  expect(focused).toBe('Selected');
});
