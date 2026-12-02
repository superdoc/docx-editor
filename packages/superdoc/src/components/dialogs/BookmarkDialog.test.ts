import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import BookmarkDialog from '@superdoc/common/components/dialogs/BookmarkDialog.vue';

const wrappers: ReturnType<typeof mount>[] = [];
afterEach(() => wrappers.splice(0).forEach((wrapper) => wrapper.unmount()));
function panel(state = { loading: false, busy: false, blocked: false, error: '' }) {
  const wrapper = mount(BookmarkDialog, { props: { state } });
  wrappers.push(wrapper);
  return wrapper;
}

describe('bookmark name panel', () => {
  it('passes the exact entered name without trimming, normalization or truncation', async () => {
    const wrapper = panel();
    const name = ` e\u0301${'\u{10400}'.repeat(21)} `;
    await wrapper.get('input').setValue(name);
    await wrapper.get('.sd-dialog-primary').trigger('click');
    expect(wrapper.emitted('submit')).toEqual([[name]]);
    expect(wrapper.get('input').element.value).toBe(name);
  });

  it('allows name correction after a recoverable error but keeps stale source blocked', async () => {
    const wrapper = panel({ loading: false, busy: false, blocked: false, error: 'Name already exists' });
    await wrapper.get('input').setValue('Corrected');
    expect(wrapper.emitted('edit')).toHaveLength(1);
    expect(wrapper.get('.sd-dialog-primary').attributes('disabled')).toBeUndefined();
    await wrapper.setProps({ state: { loading: false, busy: false, blocked: true, error: 'Reopen the menu' } });
    await wrapper.get('input').setValue('Another');
    expect(wrapper.get('.sd-dialog-primary').attributes('disabled')).toBeDefined();
    await wrapper.get('input').trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('submit')).toBeUndefined();
  });

  it('cannot submit a named bookmark until its source read settles', async () => {
    const wrapper = panel({ loading: true, busy: false, blocked: false, error: '' });
    await wrapper.get('input').setValue('Waiting');
    await wrapper.get('input').trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('submit')).toBeUndefined();
    await wrapper.setProps({ state: { loading: false, busy: false, blocked: false, error: '' } });
    await wrapper.get('input').trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('submit')).toEqual([['Waiting']]);
  });

  it('cancels with Escape without submitting', async () => {
    const wrapper = panel();
    await wrapper.get('input').setValue('Canceled');
    await wrapper.get('input').trigger('keydown', { key: 'Escape' });
    expect(wrapper.emitted('cancel')).toHaveLength(1);
    expect(wrapper.emitted('submit')).toBeUndefined();
  });

  it.each(['.sd-dialog-secondary', '.sd-dialog-close'])('preserves Enter activation for %s', async (selector) => {
    const wrapper = panel();
    await wrapper.get('input').setValue('CanceledWithEnter');
    const button = wrapper.get(selector);
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    button.element.dispatchEvent(event);
    expect(wrapper.emitted('submit')).toBeUndefined();
    expect(event.defaultPrevented).toBe(false);
    await button.trigger('click');
    expect(wrapper.emitted('cancel')).toHaveLength(1);
  });

  it('keeps a pending insert visible when Escape is pressed', async () => {
    const wrapper = panel({ loading: false, busy: true, blocked: false, error: '' });
    await wrapper.get('input').setValue('Pending');
    expect(
      wrapper
        .findAll('button')
        .find((button) => button.text() === 'Cancel')
        ?.attributes('disabled'),
    ).toBeDefined();
    await wrapper.get('input').trigger('keydown', { key: 'Escape' });
    expect(wrapper.emitted('cancel')).toBeUndefined();
    await wrapper.setProps({ state: { loading: false, busy: false, blocked: false, error: '' } });
    await wrapper.get('input').trigger('keydown', { key: 'Escape' });
    expect(wrapper.emitted('cancel')).toHaveLength(1);
  });
});
