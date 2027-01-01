import { describe, expect, it } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import CommentPopover from '@superdoc/common/components/popovers/CommentPopover.vue';

describe('CommentPopover', () => {
  it('submits the selected user identity with the readable comment text', async () => {
    const sut = mount(CommentPopover, {
      props: {
        users: [{ id: 'u1', name: 'Internal Reviewer', email: 'internal@example.com' }],
      },
    });

    await sut.get('textarea').setValue('@Int');
    await sut.get('[data-sd-comment-mention-option="u1"]').trigger('mousedown');
    await sut.get('textarea').setValue('@Internal Reviewer please review');
    await sut.get('[data-sd-comment-apply]').trigger('click');

    expect(sut.emitted('submit')).toEqual([
      [
        {
          text: '@Internal Reviewer please review',
          mentions: [{ id: 'u1', name: 'Internal Reviewer', email: 'internal@example.com' }],
        },
      ],
    ]);
  });
});
