import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { h, nextTick } from 'vue';
import InternalDropdown from './InternalDropdown.vue';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { ENGLISH_I18N, loadSuperDocI18n } from '../../core/i18n/create-i18n.js';

const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });

let wrapper: VueWrapper | null = null;
let parentClicks = 0;

function mountDropdown({ isDisabled = false, i18n = ENGLISH_I18N } = {}) {
  wrapper = mount(
    {
      render: () =>
        h('div', { onClick: () => parentClicks++ }, [
          h(InternalDropdown, { state: 'internal', isDisabled, onClick: (event: Event) => event.stopPropagation() }),
        ]),
    },
    { attachTo: document.body, global: { provide: { [SUPERDOC_I18N_KEY]: i18n } } },
  );
  return wrapper.findComponent(InternalDropdown);
}

const trigger = () => {
  const found = document.querySelector<HTMLButtonElement>('button.sd-comment-option');
  if (!found) throw new Error('visibility trigger missing');
  return found;
};

const menu = () => document.querySelector<HTMLElement>('.comments-dropdown__menu');

async function activateWithKeyboard(target: HTMLElement) {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
  await nextTick();
  await nextTick();
}

async function pressKey(target: EventTarget, key: string) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await nextTick();
}

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  parentClicks = 0;
});

describe('InternalDropdown keyboard access', () => {
  it('is a named, collapsed menu button that keeps the visible state in its name', () => {
    mountDropdown();

    expect(trigger().type).toBe('button');
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().getAttribute('aria-label')).toBe('Comment visibility: Internal');
    expect(trigger().textContent?.trim()).toBe('Internal');
  });

  it('opens from the keyboard, selects External with arrows and Enter, and returns focus', async () => {
    const dropdown = mountDropdown();
    trigger().focus();

    await activateWithKeyboard(trigger());
    const root = menu();
    expect(root).not.toBeNull();
    expect(document.activeElement).toBe(root);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');

    await pressKey(root!, 'ArrowDown');
    await pressKey(root!, 'Enter');
    await nextTick();

    expect(dropdown.emitted('select')?.[0]).toEqual(['external']);
    expect(menu()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().getAttribute('aria-label')).toBe('Comment visibility: External');
    expect(document.activeElement).toBe(trigger());
    expect(parentClicks).toBe(0);
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    mountDropdown();
    trigger().focus();
    await activateWithKeyboard(trigger());

    await pressKey(menu()!, 'Escape');
    await nextTick();

    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('stays focusable but does not open when the thread cannot change visibility', async () => {
    mountDropdown({ isDisabled: true });

    expect(trigger().getAttribute('aria-disabled')).toBe('true');
    await activateWithKeyboard(trigger());

    expect(menu()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('names the trigger in the interface language', () => {
    mountDropdown({ i18n: portuguese });

    expect(trigger().getAttribute('aria-label')).toBe('Visibilidade do comentário: Interno');
  });
});
