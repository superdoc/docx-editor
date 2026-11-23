import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import LinkedStyle from './LinkedStyle.vue';

describe('LinkedStyle', () => {
  it('renders catalogue preview CSS on style option labels', () => {
    const wrapper = mount(LinkedStyle, {
      props: {
        styles: [
          {
            id: 'Heading1',
            name: 'Heading 1',
            preview: {
              available: true,
              css: {
                fontFamily: 'Aptos Display',
                fontSize: '16pt',
                fontWeight: 'bold',
              },
            },
          },
        ],
      },
    });

    const option = wrapper.find<HTMLElement>('[data-item="btn-linkedStyles-option"]');
    expect(option.text()).toBe('Heading 1');
    expect(option.element.style.fontFamily).toContain('Aptos Display');
    expect(option.element.style.fontSize).toBe('16pt');
    expect(option.element.style.fontWeight).toBe('bold');

    wrapper.unmount();
  });

  it('emits update, not select, from a row\'s "Update to match selection" action', async () => {
    const heading = { id: 'Heading1', name: 'Heading 1' };
    const wrapper = mount(LinkedStyle, {
      props: { styles: [heading, { id: 'Title', name: 'Title' }], updateLabel: 'Update to match selection' },
    });

    const actions = wrapper.findAll('[data-item="btn-linkedStyles-update"]');
    expect(actions).toHaveLength(2);
    expect(actions[0].attributes('aria-label')).toBe('Update to match selection: Heading 1');

    await actions[0].trigger('click');
    await actions[0].trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('update')).toEqual([[heading]]);
    expect(wrapper.emitted('select')).toBeUndefined();

    await wrapper.find('[data-item="btn-linkedStyles-option"]').trigger('click');
    expect(wrapper.emitted('select')).toEqual([[heading]]);

    wrapper.unmount();
  });

  it('shows a busy loading row while styles load, then an empty row when none exist', async () => {
    const wrapper = mount(LinkedStyle, {
      props: { styles: [], loading: true, loadingLabel: 'Loading styles…', emptyLabel: 'No styles available' },
    });

    expect(wrapper.find('.linked-style-buttons').attributes('aria-busy')).toBe('true');
    expect(wrapper.find('[data-item="btn-linkedStyles-loading"]').text()).toBe('Loading styles…');
    expect(wrapper.find('[data-item="btn-linkedStyles-option"]').exists()).toBe(false);

    await wrapper.setProps({ loading: false });
    expect(wrapper.find('.linked-style-buttons').attributes('aria-busy')).toBeUndefined();
    expect(wrapper.find('[data-item="btn-linkedStyles-loading"]').exists()).toBe(false);
    expect(wrapper.find('[data-item="btn-linkedStyles-empty"]').text()).toBe('No styles available');

    await wrapper.setProps({ styles: [{ id: 'Heading1', name: 'Heading 1' }] });
    expect(wrapper.find('[data-item="btn-linkedStyles-empty"]').exists()).toBe(false);
    expect(wrapper.find('[data-item="btn-linkedStyles-option"]').text()).toBe('Heading 1');

    wrapper.unmount();
  });
});
