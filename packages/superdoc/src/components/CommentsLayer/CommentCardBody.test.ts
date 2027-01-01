import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { h, nextTick, ref } from 'vue';
import CommentCardBody from './CommentCardBody.vue';
import useComment from './use-comment.js';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import { ENGLISH_I18N } from '../../core/i18n/create-i18n.js';

let wrapper: VueWrapper | null = null;
let parentClicks = 0;

function mountBody(overrides: Record<string, unknown> = {}) {
  const comment = useComment({ commentId: 'c1', fileId: 'doc-1', commentText: '<p>Long text</p>', ...overrides });
  const expanded = ref(false);
  wrapper = mount(
    {
      render: () =>
        h('div', { onClick: () => parentClicks++ }, [
          h(CommentCardBody, {
            comment,
            html: '<p>Long text</p>',
            overflowToggle: expanded.value ? 'less' : 'more',
            onToggleOverflow: () => (expanded.value = !expanded.value),
          }),
        ]),
    },
    { attachTo: document.body, global: { provide: { [SUPERDOC_I18N_KEY]: ENGLISH_I18N } } },
  );
  return wrapper;
}

const toggle = () => {
  const found = document.querySelector<HTMLButtonElement>('button.show-more-toggle');
  if (!found) throw new Error('show more toggle missing');
  return found;
};

const activateWithKeyboard = async (target: HTMLElement) => {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
  await nextTick();
};

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  parentClicks = 0;
});

describe('CommentCardBody show more toggle', () => {
  it('is a native button that controls the comment text', () => {
    mountBody();

    expect(toggle().type).toBe('button');
    expect(toggle().textContent?.trim()).toBe('Show more');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    const controlled = document.getElementById(toggle().getAttribute('aria-controls') ?? '');
    expect(controlled?.classList.contains('comment')).toBe(true);
  });

  it('toggles aria-expanded from the keyboard without activating the card', async () => {
    mountBody();
    toggle().focus();

    await activateWithKeyboard(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent?.trim()).toBe('Show less');
    expect(document.activeElement).toBe(toggle());

    await activateWithKeyboard(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(parentClicks).toBe(0);
  });

  it('controls the tracked-change summary on a review card', () => {
    mountBody({
      trackedChange: true,
      trackedChangeType: 'trackInsert',
      trackedChangeText: 'inserted',
      trackedChangeLabel: 'Added row',
    });

    const controlled = document.getElementById(toggle().getAttribute('aria-controls') ?? '');
    expect(controlled?.classList.contains('tracked-change')).toBe(true);
  });
});
