import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import DocumentMode from './DocumentMode.vue';

const options = [
  { label: 'Editing', value: 'editing', icon: '', description: 'Edit directly' },
  { label: 'Suggesting', value: 'suggesting', icon: '', description: 'Edits become suggestions' },
];

let wrapper: VueWrapper | null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe('DocumentMode', () => {
  it('emits select with the option focused when Enter is pressed', async () => {
    wrapper = mount(DocumentMode, { props: { options }, attachTo: document.body });
    const [, suggesting] = wrapper.findAll('[role="menuitem"]');

    await suggesting.trigger('keydown', { key: 'Enter' });

    expect(wrapper.emitted('select')).toEqual([[options[1]]]);
  });

  it('is a named menu that moves one tab stop with the arrows, selects with Space and lets Tab leave', async () => {
    wrapper = mount(DocumentMode, { props: { options, label: 'Document mode' }, attachTo: document.body });
    const menu = wrapper.get('[role="menu"]');
    const [editing, suggesting] = wrapper.findAll('[role="menuitem"]');
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.activeElement?.dispatchEvent(event);
      return event;
    };

    expect(menu.attributes('aria-label')).toBe('Document mode');
    expect(document.activeElement).toBe(editing.element);
    expect(press('ArrowDown').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(suggesting.element);
    expect([editing.attributes('tabindex'), suggesting.attributes('tabindex')]).toEqual(['-1', '0']);
    expect(press('Tab').defaultPrevented).toBe(false);
    expect(press(' ').defaultPrevented).toBe(true);

    expect(wrapper.emitted('select')).toEqual([[options[1]]]);
  });
});
