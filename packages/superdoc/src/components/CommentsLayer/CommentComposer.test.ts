import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import CommentComposer from './CommentComposer.vue';
import useComment from './use-comment.js';

describe('CommentComposer keyboard submission', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it.each([
    { name: 'Ctrl+Enter', event: { ctrlKey: true }, submit: true, consumed: true },
    { name: 'opt-in omitted', props: { submitOnCtrlEnter: undefined }, event: { ctrlKey: true } },
    { name: 'disabled', props: { submitDisabled: true }, event: { ctrlKey: true }, consumed: true },
    { name: 'repeat', event: { ctrlKey: true, repeat: true }, consumed: true },
    { name: 'composition', event: { ctrlKey: true, isComposing: true } },
    { name: 'IME key code', event: { ctrlKey: true, isComposing: false, keyCode: 229 } },
    { name: 'Enter', event: {} },
    { name: 'Shift+Enter', event: { shiftKey: true } },
    { name: 'Ctrl+Shift+Enter', event: { ctrlKey: true, shiftKey: true } },
    { name: 'Ctrl+Alt+Enter', event: { ctrlKey: true, altKey: true } },
    { name: 'Ctrl+Meta+Enter', event: { ctrlKey: true, metaKey: true } },
    { name: 'Meta+Enter', event: { metaKey: true } },
    { name: 'another key', event: { key: 'a', ctrlKey: true } },
    { name: 'already consumed', event: { ctrlKey: true }, prevented: true, consumed: true },
    { name: 'non-textarea target', event: { ctrlKey: true }, wrapperTarget: true },
  ])('$name', ({ props, event: init, submit, consumed, prevented, wrapperTarget }) => {
    const wrapper = mount(CommentComposer, {
      props: {
        config: {},
        comment: useComment({ commentId: 'composer-root' }),
        submitLabel: 'Reply',
        submitOnCtrlEnter: true,
        ...props,
      },
    });
    const parentKeydown = vi.fn();
    const parent = document.createElement('div');
    parent.append(wrapper.element);
    parent.addEventListener('keydown', parentKeydown);
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', ...init });
    if (prevented) event.preventDefault();
    const eventTime = Date.now() + 1;
    const now = vi.spyOn(Date, 'now').mockReturnValue(eventTime);
    try {
      const target = wrapperTarget ? wrapper.get('.reply-input-wrapper') : wrapper.get('textarea');
      target.element.dispatchEvent(event);
      expect(wrapper.emitted('submit')?.length ?? 0).toBe(submit ? 1 : 0);
      expect(event.defaultPrevented).toBe(Boolean(consumed));
      expect(parentKeydown).toHaveBeenCalledTimes(consumed && !prevented ? 0 : 1);
    } finally {
      now.mockRestore();
      wrapper.unmount();
    }
  });
});
