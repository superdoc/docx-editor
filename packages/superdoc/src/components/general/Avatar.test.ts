import { describe, expect, it } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import Avatar from './Avatar.vue';

describe('Avatar', () => {
  it('exposes the author color to its stylesheet under the current and the 2.x token names', () => {
    const wrapper = mount(Avatar, { props: { user: { name: 'Alex Author' }, color: '#1f6feb' } });

    expect(wrapper.attributes('style')).toBe(
      '--sd-ui-comments-avatar-author-bg: #1f6feb; --sd-comment-avatar-author-bg: #1f6feb;',
    );
    expect(wrapper.text()).toBe('AA');
  });

  it('keeps the neutral background without an author color', () => {
    const wrapper = mount(Avatar, { props: { user: { name: 'Alex Author' } } });

    expect(wrapper.attributes('style')).toBeUndefined();
  });
});
