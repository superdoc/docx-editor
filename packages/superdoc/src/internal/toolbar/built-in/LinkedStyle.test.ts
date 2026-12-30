import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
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

  it('is a named menu whose rows hold a checked style choice and a separate update action', async () => {
    const styles = [
      { id: 'Normal', name: 'Normal' },
      { id: 'Heading1', name: 'Heading 1' },
    ];
    const wrapper = mount(LinkedStyle, {
      props: { styles, selectedOption: 'Heading1', label: 'Linked styles', updateLabel: 'Update to match selection' },
      attachTo: document.body,
    });
    const menu = wrapper.get('[role="menu"]');
    const choices = wrapper.findAll('[role="menuitemradio"]');
    const updates = wrapper.findAll('[role="menuitem"][data-item="btn-linkedStyles-update"]');

    expect(menu.attributes('aria-label')).toBe('Linked styles');
    expect(choices.map((choice) => [choice.text(), choice.attributes('aria-checked')])).toEqual([
      ['Normal', 'false'],
      ['Heading 1', 'true'],
    ]);
    expect(updates.map((update) => update.attributes('aria-label'))).toEqual([
      'Update to match selection: Normal',
      'Update to match selection: Heading 1',
    ]);
    expect(wrapper.find('[aria-label="Heading 1"]').exists()).toBe(false);
    expect(wrapper.get('[data-linked-style-id="Heading1"]').classes()).toContain('selected');

    wrapper.unmount();
  });

  it('starts on the checked style and moves through each choice and update action from the keyboard', async () => {
    const styles = [
      { id: 'Normal', name: 'Normal' },
      { id: 'Heading1', name: 'Heading 1' },
      { id: 'Title', name: 'Title' },
    ];
    const wrapper = mount(LinkedStyle, { props: { styles, selectedOption: 'Heading1' }, attachTo: document.body });
    const focusedRow = () =>
      document.activeElement?.closest('[data-linked-style-id]')?.getAttribute('data-linked-style-id');
    const focusedRole = () => document.activeElement?.getAttribute('role');
    const press = async (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.activeElement?.dispatchEvent(event);
      await nextTick();
      return event;
    };

    expect([focusedRow(), focusedRole()]).toEqual(['Heading1', 'menuitemradio']);
    expect((document.activeElement as HTMLElement).tabIndex).toBe(0);

    expect((await press('ArrowDown')).defaultPrevented).toBe(true);
    expect([focusedRow(), focusedRole()]).toEqual(['Heading1', 'menuitem']);
    await press('ArrowDown');
    expect([focusedRow(), focusedRole()]).toEqual(['Title', 'menuitemradio']);
    expect(wrapper.findAll('[tabindex="0"]')).toHaveLength(1);
    await press('Home');
    expect([focusedRow(), focusedRole()]).toEqual(['Normal', 'menuitemradio']);
    await press('End');
    expect([focusedRow(), focusedRole()]).toEqual(['Title', 'menuitem']);

    expect((await press('Enter')).defaultPrevented).toBe(false);
    expect(wrapper.emitted('select')).toBeUndefined();
    await press('ArrowUp');
    expect((await press(' ')).defaultPrevented).toBe(true);
    await press('Home');
    await press('Enter');
    expect(wrapper.emitted('select')).toEqual([[styles[2]], [styles[0]]]);
    expect(wrapper.emitted('update')).toBeUndefined();
    expect((await press('Tab')).defaultPrevented).toBe(false);

    wrapper.unmount();
  });

  it('selects a style when its row is clicked anywhere outside the update action', async () => {
    const heading = { id: 'Heading1', name: 'Heading 1' };
    const wrapper = mount(LinkedStyle, { props: { styles: [heading] }, attachTo: document.body });

    (wrapper.get('[data-linked-style-id="Heading1"]').element as HTMLElement).click();
    (wrapper.get('[data-item="btn-linkedStyles-update"]').element as HTMLElement).click();

    expect(wrapper.emitted('select')).toEqual([[heading]]);
    expect(wrapper.emitted('update')).toEqual([[heading]]);

    wrapper.unmount();
  });

  it('shows the loading and empty rows as disabled menu items', async () => {
    const wrapper = mount(LinkedStyle, { props: { styles: [], loading: true, label: 'Linked styles' } });

    const status = wrapper.get('[data-item="btn-linkedStyles-loading"]');
    expect([status.attributes('role'), status.attributes('aria-disabled')]).toEqual(['menuitem', 'true']);
    await wrapper.setProps({ loading: false });
    expect(wrapper.get('[data-item="btn-linkedStyles-empty"]').attributes('role')).toBe('menuitem');

    wrapper.unmount();
  });
});
