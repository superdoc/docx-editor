import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { h } from 'vue';
import { globalPropertiesWith } from '../../test-support/global-properties.js';
import CommentCollapsedReplies from './CommentCollapsedReplies.vue';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { ENGLISH_I18N, loadSuperDocI18n } from '../../core/i18n/create-i18n.js';

const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
const AUTHORS = [{ name: 'Ana Lima', email: 'ana@example.com' }, { name: 'Bo Chen' }];

let wrapper: VueWrapper | null = null;
let parentClicks = 0;

function mountReplies(i18n = ENGLISH_I18N) {
  wrapper = mount(
    {
      render: () =>
        h('div', { onClick: () => parentClicks++ }, [h(CommentCollapsedReplies, { authors: AUTHORS, count: 3 })]),
    },
    {
      attachTo: document.body,
      global: {
        provide: { [SUPERDOC_I18N_KEY]: i18n },
        config: { globalProperties: globalPropertiesWith({ $superdoc: { config: {} } }) },
      },
    },
  );
  return wrapper;
}

const button = () => {
  const found = document.querySelector<HTMLButtonElement>('button.collapsed-replies');
  if (!found) throw new Error('collapsed replies button missing');
  return found;
};

const activateWithKeyboard = (target: HTMLElement) =>
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  parentClicks = 0;
});

describe('CommentCollapsedReplies', () => {
  it('is a collapsed native button named by its visible reply count', () => {
    mountReplies();

    expect(button().type).toBe('button');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(button().querySelector('.collapsed-avatars')?.getAttribute('aria-hidden')).toBe('true');
    const visibleName = [...button().children]
      .filter((child) => child.getAttribute('aria-hidden') !== 'true')
      .map((child) => child.textContent)
      .join('');
    expect(visibleName).toBe('3 more replies');
  });

  it('expands from the keyboard without activating the comment card behind it', () => {
    const replies = mountReplies().findComponent(CommentCollapsedReplies);

    button().focus();
    activateWithKeyboard(button());

    expect(replies.emitted('expand')).toHaveLength(1);
    expect(parentClicks).toBe(0);
  });

  it('uses the interface language for its name', () => {
    mountReplies(portuguese);

    expect(button().textContent).toContain('Mais 3 respostas');
  });
});
