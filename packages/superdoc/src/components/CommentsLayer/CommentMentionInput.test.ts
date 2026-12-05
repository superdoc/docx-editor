import { describe, expect, it } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import CommentMentionInput from '@superdoc/common/components/comments/CommentMentionInput.vue';

const users = [
  { id: 'internal', name: 'Internal Reviewer', email: 'internal@example.com' },
  { id: 'external', name: 'External Reviewer', email: 'external@example.com' },
  { id: 'viewer', name: 'Read Only', email: 'viewer@example.com', access: 'viewer' },
];

describe('CommentMentionInput', () => {
  it('turns a configured user selection into visible text and a structured mention', async () => {
    const sut = mount(CommentMentionInput, {
      props: { modelValue: '', users },
    });
    const input = sut.get('textarea');

    await input.setValue('@Int');
    await sut.get('[data-sd-comment-mention-option="internal"]').trigger('mousedown');

    expect(sut.emitted('update:modelValue')?.at(-1)).toEqual(['@Internal Reviewer']);
    expect(sut.emitted('update:mentions')?.at(-1)).toEqual([
      [{ id: 'internal', name: 'Internal Reviewer', email: 'internal@example.com' }],
    ]);
  });

  it('opens all eligible users for a bare at-sign and excludes viewers', async () => {
    const sut = mount(CommentMentionInput, {
      props: { modelValue: '', users },
    });

    await sut.get('textarea').setValue('@');

    expect(sut.find('[role="listbox"]').exists()).toBe(true);
    expect(sut.findAll('[role="option"]').map((option) => option.text())).toEqual([
      'Internal Reviewerinternal@example.com',
      'External Reviewerexternal@example.com',
    ]);
  });

  it('selects a suggestion from the keyboard', async () => {
    const sut = mount(CommentMentionInput, {
      props: { modelValue: '', users },
    });
    const input = sut.get('textarea');

    await input.setValue('@Ext');
    await input.trigger('keydown', { key: 'Enter' });

    expect(sut.emitted('update:modelValue')?.at(-1)).toEqual(['@External Reviewer']);
    expect(sut.emitted('update:mentions')?.at(-1)?.[0]).toEqual([
      { id: 'external', name: 'External Reviewer', email: 'external@example.com' },
    ]);
  });
});
