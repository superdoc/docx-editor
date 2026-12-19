import { afterEach, expect, it } from 'vite-plus/test';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { h, nextTick, shallowRef } from 'vue';
import ToolbarDropdown from './ToolbarDropdown.vue';
import ToolbarInsertTableGrid from './ToolbarInsertTableGrid.vue';
import { PORTAL_TARGET_KEY, createThemeScope } from '../../../core/theme/theme-scope.js';
import type { ToolbarItemOption } from './use-toolbar-item.js';
let wrapper: VueWrapper<InstanceType<typeof ToolbarDropdown>> | null;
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

it('opens only from the control the trigger slot binds the toggle to, not from the wrapper around it', async () => {
  const shown: boolean[] = [];
  wrapper = mount(ToolbarDropdown, {
    props: {
      show: false,
      options: [{ key: 'red', label: 'Red' }],
      'onUpdate:show': (open: boolean) => shown.push(open),
    },
    slots: {
      trigger: ({ toggle }: { toggle: () => void }) => h('button', { type: 'button', onClick: toggle }, 'Color'),
    },
    attachTo: document.body,
  });
  const triggerWrapper = wrapper.get('[data-sd-part="dropdown-trigger"]');

  triggerWrapper.element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(shown).toEqual([]);

  await triggerWrapper.get('button').trigger('click');
  expect(shown).toEqual([true]);
});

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

const mountOpenMenu = async (options: ToolbarItemOption[]) => {
  const selected: unknown[] = [];
  const state = { open: false };
  wrapper = mount(ToolbarDropdown, {
    props: {
      show: false,
      options,
      'onUpdate:show': (open: boolean) => {
        state.open = open;
        return wrapper!.setProps({ show: open });
      },
      onSelect: (key: unknown) => selected.push(key),
    },
    slots: { trigger: '<button type="button" aria-label="Zoom">Zoom</button>' },
    attachTo: document.body,
  });
  const trigger = document.querySelector<HTMLElement>('[aria-label="Zoom"]')!;
  trigger.focus();
  state.open = true;
  await wrapper.setProps({ show: true });
  await flushPromises();
  return { selected, state, trigger };
};
const press = (target: EventTarget, key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

it.each(['Enter', ' '])('only activates the focused, enabled option with %j', async (key) => {
  const { selected, state } = await mountOpenMenu([
    { key: 1, label: '100%' },
    { key: 2, label: '200%', disabled: true },
  ]);
  const [enabled, disabled] = document.querySelectorAll<HTMLElement>('.toolbar-dropdown-option');
  expect(document.activeElement).toBe(enabled);
  expect(disabled.getAttribute('aria-disabled')).toBe('true');

  disabled.focus();
  expect(press(disabled, key).defaultPrevented).toBe(true);
  await flushPromises();
  expect(selected).toEqual([]);
  expect(state.open).toBe(true);

  enabled.focus();
  expect(press(enabled, key).defaultPrevented).toBe(true);
  await flushPromises();
  expect(selected).toEqual([1]);
  expect(state.open).toBe(false);
});

it.each([false, true])(
  'closes on Tab from an option and leaves native Tab to continue from the trigger (shift: %s)',
  async (shiftKey) => {
    const { selected, state, trigger } = await mountOpenMenu([
      { key: 1, label: '100%', props: { role: 'menuitemradio' } },
      { key: 2, label: '200%', props: { role: 'menuitemradio' } },
    ]);
    const option = document.activeElement as HTMLElement;
    expect(option.textContent).toBe('100%');

    const tab = press(option, 'Tab', { shiftKey });
    await flushPromises();

    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(state.open).toBe(false);

    press(document.body, 'Enter');
    expect(selected).toEqual([]);
  },
);

it('closes on Tab from a rendered menu that handles its own keys', async () => {
  const { default: AlignmentButtons } = await import('./AlignmentButtons.vue');
  const { state, trigger } = await mountOpenMenu([{ key: 'align', type: 'render', render: () => h(AlignmentButtons) }]);
  const button = document.activeElement as HTMLElement;
  expect(button.getAttribute('role')).toBe('menuitem');

  const tab = press(button, 'Tab');
  await flushPromises();

  expect(tab.defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(trigger);
  expect(state.open).toBe(false);
});

it('closes on Tab from a rendered menu that keeps focus on itself', async () => {
  const { default: TableActions } = await import('./TableActions.vue');
  const options = [{ label: 'Add row', command: 'addRowAfter', icon: '<svg />' }];
  const { state, trigger } = await mountOpenMenu([
    {
      key: 'actions',
      type: 'render',
      rendersMenu: true,
      render: () => h(TableActions, { options, label: 'Table actions' }),
    },
  ]);
  const menu = document.activeElement as HTMLElement;
  expect(menu.getAttribute('role')).toBe('menu');

  const tab = press(menu, 'Tab');
  await flushPromises();

  expect(tab.defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(trigger);
  expect(state.open).toBe(false);
});

it.each([false, true])(
  'closes on Tab (shift: %s) after a click on the padding around a picker that renders its own menu',
  async (shiftKey) => {
    const { default: AlignmentButtons } = await import('./AlignmentButtons.vue');
    const { state, trigger } = await mountOpenMenu([
      { key: 'align', type: 'render', rendersMenu: true, render: () => h(AlignmentButtons, { label: 'Text align' }) },
    ]);
    const optionWrapper = document.querySelector<HTMLElement>('.toolbar-dropdown-option')!;
    expect(optionWrapper.hasAttribute('role')).toBe(false);
    optionWrapper.focus();
    expect(document.activeElement).toBe(optionWrapper);

    const tab = press(optionWrapper, 'Tab', { shiftKey });
    await flushPromises();

    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(state.open).toBe(false);
  },
);

it('leaves focus in the document when table actions open from the pointer', async () => {
  const { default: TableActions } = await import('./TableActions.vue');
  const options = [{ label: 'Add row', command: 'addRowAfter', icon: '<svg />' }];
  const editor = document.body.appendChild(document.createElement('textarea'));
  editor.focus();
  wrapper = mount(ToolbarDropdown, {
    props: {
      show: false,
      options: [{ key: 'actions', type: 'render', rendersMenu: true, render: () => h(TableActions, { options }) }],
    },
    slots: { trigger: '<button type="button" data-test-trigger>Table actions</button>' },
    attachTo: document.body,
  });

  await wrapper.setProps({ show: true });
  await flushPromises();

  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  expect(document.activeElement).toBe(editor);
  expect(menu.hasAttribute('aria-activedescendant')).toBe(false);
  expect(menu.querySelector('.sd-menu__item--highlighted')).toBeNull();
});

it.each([false, true])(
  'returns Tab (shift: %s) from a pointer-opened table grid to the dropdown trigger',
  async (shiftKey) => {
    const onClose = () => wrapper?.setProps({ show: false });
    wrapper = mount(ToolbarDropdown, {
      props: {
        show: false,
        options: [{ key: 'grid', type: 'render', render: () => h(ToolbarInsertTableGrid, { onClose }) }],
      },
      slots: { trigger: '<button type="button" data-test-trigger>Insert table</button>' },
      attachTo: document.body,
    });
    expect(document.activeElement).toBe(document.body);

    await wrapper.setProps({ show: true });
    await flushPromises();
    const firstCell = document.querySelector<HTMLElement>('[data-cols="1"][data-rows="1"]');
    expect(document.activeElement).toBe(firstCell);

    const tab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
    firstCell!.dispatchEvent(tab);
    await flushPromises();

    expect(tab.defaultPrevented).toBe(true);
    expect(wrapper.props('show')).toBe(false);
    expect(document.activeElement).toBe(wrapper.get('[data-test-trigger]').element);
  },
);

it('exposes a menu only while its options exist and clears a stale active item', async () => {
  wrapper = mount(ToolbarDropdown, {
    props: {
      show: true,
      options: [],
      menuProps: () => ({ role: 'menu', 'aria-label': 'Layouts', 'aria-activedescendant': 'layout' }),
    },
    attachTo: document.body,
  });
  await flushPromises();
  const panel = document.querySelector('[aria-label="Layouts"]')!;
  expect(panel.getAttribute('role')).toBe('group');
  expect(panel.hasAttribute('aria-activedescendant')).toBe(false);
  await wrapper.setProps({ options: [{ key: 'layout', label: 'Layout', props: { id: 'layout', role: 'menuitem' } }] });
  expect(panel.getAttribute('role')).toBe('menu');
  expect(panel.getAttribute('aria-activedescendant')).toBe(panel.querySelector('[role="menuitem"]')?.id);
  await wrapper.setProps({ options: [] });
  expect(panel.getAttribute('role')).toBe('group');
  expect(panel.hasAttribute('aria-activedescendant')).toBe(false);
});
