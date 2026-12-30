/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, nextTick, shallowRef, type VNodeProps } from 'vue';
import FormControlledInput from '@superdoc/common/components/ui/FormControlledInput.vue';

type Field = 'native' | 'FormControlledInput';
type Draft = { value: string | number | null; tick?: number };
type Handlers = { onInput?: (event: Event) => void; onChange?: (event: Event) => void };

const wrappers: VueWrapper[] = [];
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = '';
});

const Slot = defineComponent({
  setup:
    (_, { slots }) =>
    () =>
      h('div', slots.default?.()),
});

function mountOwner(
  field: Field,
  initial: Draft['value'],
  handlers: (draft: { value: Draft }) => Handlers,
  { type = 'text', slotted = false } = {},
) {
  const draft = shallowRef<Draft>({ value: initial });
  const listeners = handlers(draft);
  const renderField = () => {
    const props: Record<string, unknown> & VNodeProps = { type, value: draft.value.value, ...listeners };
    return field === 'native' ? h('input', props) : h(FormControlledInput, props);
  };
  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(
          'div',
          { 'data-tick': draft.value.tick },
          slotted ? [h(Slot, null, { default: renderField })] : [renderField()],
        ),
    }),
    { attachTo: document.body },
  );
  wrappers.push(wrapper);
  const input = wrapper.get<HTMLInputElement>('input').element;
  const rerender = async () => {
    draft.value = { ...draft.value, tick: (draft.value.tick ?? 0) + 1 };
    await nextTick();
  };
  return { draft, input, rerender };
}

const type = (input: HTMLInputElement, text: string, event = 'input') => {
  input.value = text;
  input.dispatchEvent(new Event(event, { bubbles: true }));
  return nextTick();
};

describe.each<Field>(['native', 'FormControlledInput'])('controlled field parity (%s)', (field) => {
  it('shows the bound value and renders null as empty text', async () => {
    const { draft, input } = mountOwner(field, 48, () => ({}));
    expect(input.value).toBe('48');
    draft.value = { value: null };
    await nextTick();
    expect(input.value).toBe('');
  });

  it('formats committed text even when the bound value does not change', async () => {
    const { input } = mountOwner(field, 48, (draft) => ({
      onChange: (event) => (draft.value = { value: Number((event.target as HTMLInputElement).value) }),
    }));
    await type(input, '48.0', 'change');
    expect(input.value).toBe('48');
  });

  it('shows 0 after a number field is emptied and the owner reads it as 0', async () => {
    const { input } = mountOwner(
      field,
      0,
      (draft) => ({ onInput: (event) => (draft.value = { value: Number((event.target as HTMLInputElement).value) }) }),
      { type: 'number' },
    );
    await type(input, '');
    expect(input.value).toBe('0');
  });

  it('keeps typed text until the owner renders, then shows the bound value', async () => {
    const { input, rerender } = mountOwner(field, 48, () => ({}));
    await type(input, '60');
    expect(input.value).toBe('60');
    await rerender();
    expect(input.value).toBe('48');
  });

  it('keeps focus and the caret when the re-synced text already matches', async () => {
    const { input } = mountOwner(field, 'Arial', (draft) => ({
      onInput: (event) => (draft.value = { value: (event.target as HTMLInputElement).value }),
    }));
    input.focus();
    input.value = 'Arial';
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 2]);
  });

  it('keeps text and selection the owner writes during the event, as typeahead does', async () => {
    const { input } = mountOwner(field, 'Arial', (draft) => ({
      onInput: (event) => {
        const el = event.target as HTMLInputElement;
        el.value = 'Courier New';
        el.setSelectionRange(3, 11);
        draft.value = { value: 'Courier New' };
      },
    }));
    input.focus();
    await type(input, 'Cou');
    expect(input.value).toBe('Courier New');
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 11]);
  });

  it('replaces composing text when the owner renders an unchanged value', async () => {
    const { input, rerender } = mountOwner(field, 'Arial', () => ({}));
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    await type(input, 'Ar');
    expect(input.value).toBe('Ar');
    await rerender();
    expect(input.value).toBe('Arial');
  });

  it('re-syncs when rendered inside another component slot', async () => {
    const { input } = mountOwner(
      field,
      48,
      (draft) => ({ onChange: (event) => (draft.value = { value: Number((event.target as HTMLInputElement).value) }) }),
      { slotted: true },
    );
    await type(input, '48.0', 'change');
    expect(input.value).toBe('48');
  });

  it('passes the raw input event to the owner', async () => {
    const onInput = vi.fn();
    const { input } = mountOwner(field, 'Arial', () => ({ onInput }));
    const event = new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' });
    input.dispatchEvent(event);
    expect(onInput).toHaveBeenCalledWith(event);
    expect(onInput.mock.calls[0][0].target).toBe(input);
  });
});

describe('FormControlledInput', () => {
  it('stops syncing a field once it unmounts and keeps syncing the fields that remain', async () => {
    const draft = shallowRef({ value: 48, show: true, tick: 0 });
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h('div', { 'data-tick': draft.value.tick }, [
            draft.value.show ? h(FormControlledInput, { 'data-field': 'toggled', value: draft.value.value }) : null,
            h(FormControlledInput, { 'data-field': 'kept', value: draft.value.value }),
          ]),
      }),
      { attachTo: document.body },
    );
    wrappers.push(wrapper);
    for (const show of [false, true, false]) {
      draft.value = { ...draft.value, show };
      await nextTick();
    }
    const kept = wrapper.get<HTMLInputElement>('[data-field="kept"]').element;
    kept.value = '48.0';
    draft.value = { ...draft.value, tick: 1 };
    await nextTick();
    expect(kept.value).toBe('48');
    expect(wrapper.find('[data-field="toggled"]').exists()).toBe(false);
  });

  it('exposes the input element, focus and select', () => {
    const wrapper = mount(FormControlledInput, { props: { value: 'Arial' }, attachTo: document.body });
    wrappers.push(wrapper);
    const input = wrapper.get<HTMLInputElement>('input').element;
    expect(wrapper.vm.input).toBe(input);
    wrapper.vm.focus();
    expect(document.activeElement).toBe(input);
    wrapper.vm.select();
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 5]);
  });
});
