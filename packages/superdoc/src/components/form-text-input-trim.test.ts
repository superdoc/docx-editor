/** @vitest-environment jsdom */

import { describe, expect, it } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import FormTextInput from '@superdoc/common/components/ui/FormTextInput.vue';

describe('FormTextInput trim modifier while focused', () => {
  it('keeps the focused text and caret until the edit is committed', async () => {
    const value = ref('#AABBCC');
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(FormTextInput, {
            variant: 'bare',
            modelValue: value.value,
            modelModifiers: { trim: true },
            'onUpdate:modelValue': (next: string | number) => (value.value = String(next)),
          }),
      }),
      { attachTo: document.body },
    );
    const input = wrapper.get<HTMLInputElement>('input');
    input.element.focus();
    input.element.value = ' #FBBCC';
    input.element.setSelectionRange(3, 3);
    await input.trigger('input');
    expect(value.value).toBe('#FBBCC');
    expect(input.element.value).toBe(' #FBBCC');
    expect(input.element.selectionStart).toBe(3);
    await input.trigger('change');
    expect(input.element.value).toBe('#FBBCC');
    wrapper.unmount();
  });
});
