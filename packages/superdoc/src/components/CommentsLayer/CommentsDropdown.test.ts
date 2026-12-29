import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { h, mergeProps, nextTick, shallowRef } from 'vue';
import CommentsDropdown from './CommentsDropdown.vue';
import { PORTAL_TARGET_KEY } from '../../core/theme/theme-scope.js';

const OPTIONS = [
  { key: 'edit', label: 'Edit' },
  { key: 'resolve', label: 'Resolve thread', attrs: { 'data-comment-action': 'resolve' } },
];

let wrapper: VueWrapper | null = null;

function mountDropdown() {
  wrapper = mount(CommentsDropdown, {
    attachTo: document.body,
    props: { options: OPTIONS },
    slots: {
      default: ({ trigger }: { trigger: Record<string, unknown> }) =>
        h('button', mergeProps({ type: 'button', class: 'trigger' }, trigger), 'More'),
    },
  });
  return wrapper;
}

function trigger(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>('button.trigger');
  if (!button) throw new Error('trigger missing');
  return button;
}

function menu(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.comments-dropdown__menu');
}

function openMenu(): HTMLElement {
  const root = menu();
  if (!root) throw new Error('menu missing');
  return root;
}

async function pressKey(target: EventTarget, key: string) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await nextTick();
}

async function openWithKeyboard() {
  trigger().focus();
  trigger().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
  await nextTick();
  await nextTick();
}

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe('CommentsDropdown keyboard access', () => {
  it('opens from the keyboard with focus in the menu and activates Resolve thread with Enter', async () => {
    const dropdown = mountDropdown();
    await openWithKeyboard();

    const root = openMenu();
    expect(document.activeElement).toBe(root);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');

    await pressKey(root, 'ArrowDown');
    expect(root.querySelector('.sd-menu__item--highlighted')?.getAttribute('data-comment-action')).toBe('resolve');

    await pressKey(root, 'Enter');
    expect(dropdown.emitted('select')?.[0]?.[0]).toBe('resolve');
    expect(menu()).toBeNull();
  });

  it('returns focus before dispatch and preserves focus chosen by the action handler', async () => {
    const dropdown = mountDropdown();
    const input = document.createElement('textarea');
    document.body.append(input);
    const dispatch: { focus: Element | null } = { focus: null };
    await dropdown.setProps({
      onSelect: () => {
        dispatch.focus = document.activeElement;
        input.focus();
      },
    });
    try {
      await openWithKeyboard();
      await pressKey(openMenu(), 'Enter');
      await nextTick();
      expect(dispatch.focus).toBe(trigger());
      expect(document.activeElement).toBe(input);
      expect(menu()).toBeNull();
    } finally {
      input.remove();
    }
  });

  it('returns focus to a trigger inside a shadow-root portal', async () => {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const mountPoint = document.createElement('div');
    const portal = document.createElement('div');
    shadow.append(mountPoint, portal);
    document.body.append(host);

    const dropdown = mount(CommentsDropdown, {
      attachTo: mountPoint,
      props: { options: OPTIONS },
      global: { provide: { [PORTAL_TARGET_KEY]: shallowRef(portal) } },
      slots: {
        default: ({ trigger }: { trigger: Record<string, unknown> }) =>
          h('button', mergeProps({ type: 'button', class: 'shadow-trigger' }, trigger), 'More'),
      },
    });

    try {
      const shadowTrigger = mountPoint.querySelector<HTMLButtonElement>('button.shadow-trigger');
      if (!shadowTrigger) throw new Error('shadow trigger missing');
      shadowTrigger.focus();
      shadowTrigger.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
      await nextTick();
      await nextTick();
      const shadowMenu = portal.querySelector<HTMLElement>('.comments-dropdown__menu');
      if (!shadowMenu) throw new Error('shadow menu missing');
      expect(shadow.activeElement).toBe(shadowMenu);

      await pressKey(shadowMenu, 'Enter');
      await nextTick();
      expect(shadow.activeElement).toBe(shadowTrigger);
    } finally {
      dropdown.unmount();
      host.remove();
    }
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    const dropdown = mountDropdown();
    await openWithKeyboard();

    await pressKey(openMenu(), 'Escape');
    await nextTick();

    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(dropdown.emitted('select')).toBeUndefined();
  });

  it('closes on Tab from the menu and returns focus to the trigger', async () => {
    mountDropdown();
    await openWithKeyboard();

    await pressKey(openMenu(), 'Tab');
    await nextTick();

    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('closes on Escape from outside the menu without moving focus', async () => {
    mountDropdown();
    const reply = document.createElement('textarea');
    document.body.append(reply);
    trigger().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await nextTick();
    reply.focus();

    await pressKey(reply, 'Escape');
    await nextTick();

    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(reply);
    reply.remove();
  });

  it('makes the slotted button the only trigger, a menu button that reports whether the menu is open', async () => {
    const dropdown = mountDropdown();
    const button = trigger();
    expect(button.classList.contains('comments-dropdown__trigger')).toBe(true);
    expect([button.getAttribute('aria-haspopup'), button.getAttribute('aria-expanded')]).toEqual(['menu', 'false']);

    dropdown.element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await nextTick();
    expect(menu()).toBeNull();

    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await nextTick();
    expect(menu()).not.toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps focus where it was when opened with the pointer', async () => {
    mountDropdown();
    trigger().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await nextTick();
    await nextTick();

    expect(menu()).not.toBeNull();
    expect(document.activeElement).not.toBe(menu());
  });
});
