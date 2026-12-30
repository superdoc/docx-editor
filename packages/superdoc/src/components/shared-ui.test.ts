import { describe, it, expect, vi } from 'vite-plus/test';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import DialogLayout from '@superdoc/common/components/ui/DialogLayout.vue';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import FormCheckbox from '@superdoc/common/components/ui/FormCheckbox.vue';
import FormColorInput from '@superdoc/common/components/ui/FormColorInput.vue';
import FormFileInput from '@superdoc/common/components/ui/FormFileInput.vue';
import FormNativeCheckbox from '@superdoc/common/components/ui/FormNativeCheckbox.vue';
import FormNativeSelect from '@superdoc/common/components/ui/FormNativeSelect.vue';
import FormNumberInput from '@superdoc/common/components/ui/FormNumberInput.vue';
import FormRadio from '@superdoc/common/components/ui/FormRadio.vue';
import FormRange from '@superdoc/common/components/ui/FormRange.vue';
import FormSegmented from '@superdoc/common/components/ui/FormSegmented.vue';
import FormSelect from '@superdoc/common/components/ui/FormSelect.vue';
import FormTextInput from '@superdoc/common/components/ui/FormTextInput.vue';
import FormTextarea from '@superdoc/common/components/ui/FormTextarea.vue';
import LinkPopover from '@superdoc/common/components/popovers/LinkPopover.vue';
import InsertTableGrid from '@superdoc/common/components/pickers/InsertTableGrid.vue';
import PopoverLayout from '@superdoc/common/components/ui/PopoverLayout.vue';
import { linkInput } from '@superdoc/common/ui-strings/linkInput';

const UI_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../shared/common/components/ui');

const translate = (key: keyof typeof linkInput, params?: Record<string, string | number>) =>
  linkInput[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ''));

describe('FormButton', () => {
  it('renders the variant and size and keeps native button semantics', async () => {
    const onClick = vi.fn();
    const wrapper = mount(FormButton, {
      props: { variant: 'primary', size: 'compact', type: 'submit' },
      attrs: { onClick, 'data-item': 'btn' },
      slots: { default: 'Apply' },
    });
    const button = wrapper.get('button');
    expect(button.classes()).toEqual(
      expect.arrayContaining(['sd-form-button', 'sd-form-button--primary', 'sd-form-button--compact']),
    );
    expect(button.attributes('type')).toBe('submit');
    expect(button.attributes('data-item')).toBe('btn');
    await button.trigger('click');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('defaults to a secondary button that does not submit forms', () => {
    const button = mount(FormButton, { slots: { default: 'Cancel' } }).get('button');
    expect(button.attributes('type')).toBe('button');
    expect(button.classes()).toContain('sd-form-button--secondary');
  });

  it.each(['icon', 'pill', 'text'] as const)('renders the %s variant without the framed button classes', (variant) => {
    const onClick = vi.fn();
    const button = mount(FormButton, {
      props: { variant },
      attrs: { class: 'owner-button', onClick },
      slots: { default: 'Go' },
    }).get('button');
    expect(button.classes()).toEqual([`sd-${variant}-button`, 'owner-button']);
    expect(button.attributes('type')).toBe('button');
    button.element.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('FormTextInput', () => {
  it('binds the value, sends attributes to the input and layout classes to the field', async () => {
    const value = ref('one');
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(FormTextInput, {
            modelValue: value.value,
            'onUpdate:modelValue': (next: string | number) => (value.value = String(next)),
            class: 'host-class',
            name: 'text',
            placeholder: 'Text',
            'data-sd-autofocus': '',
          }),
      }),
    );
    const input = wrapper.get('input');
    expect(input.element.value).toBe('one');
    expect(input.attributes('name')).toBe('text');
    expect(input.attributes('placeholder')).toBe('Text');
    expect(input.attributes('data-sd-autofocus')).toBe('');
    expect(input.classes()).not.toContain('host-class');
    expect(wrapper.get('.sd-form-field').classes()).toContain('host-class');
    await input.setValue('two');
    expect(value.value).toBe('two');
  });

  it('marks invalid fields for assistive technology and exposes focus', async () => {
    const wrapper = mount(FormTextInput, { props: { invalid: true }, attachTo: document.body });
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true');
    expect(wrapper.get('.sd-form-field').classes()).toContain('sd-form-field--invalid');
    (wrapper.vm as unknown as { focus: () => void }).focus();
    expect(document.activeElement).toBe(wrapper.get('input').element);
    wrapper.unmount();
  });
});

describe('FormTextInput bare variant', () => {
  it('renders the input alone with every attribute, class and listener on it', async () => {
    const value = ref<string | number>('one');
    const onKeydown = vi.fn();
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(FormTextInput, {
            variant: 'bare',
            modelValue: value.value,
            'onUpdate:modelValue': (next: string | number) => (value.value = next),
            class: 'owner-input',
            style: 'width: 40px',
            placeholder: 'Find',
            onKeydown,
          }),
      }),
    );
    const input = wrapper.get('input');
    expect(wrapper.element).toBe(input.element);
    expect(wrapper.find('.sd-form-field').exists()).toBe(false);
    expect(input.classes()).toEqual(['sd-bare-input', 'owner-input']);
    expect(input.attributes('style')).toContain('width: 40px');
    expect(input.attributes('placeholder')).toBe('Find');
    await input.setValue('two');
    expect(value.value).toBe('two');
    await input.trigger('keydown', { key: 'Enter' });
    expect(onKeydown).toHaveBeenCalledTimes(1);
  });

  it('marks an invalid bare input and adds the input class', () => {
    const input = mount(FormTextInput, { props: { variant: 'bare', invalid: true, inputClass: 'owner-field' } }).get(
      'input',
    );
    expect(input.attributes('aria-invalid')).toBe('true');
    expect(input.classes()).toEqual(['sd-bare-input', 'owner-field']);
  });

  it('exposes the input element and focus', () => {
    const wrapper = mount(FormTextInput, { props: { variant: 'bare' }, attachTo: document.body });
    const exposed = wrapper.vm as unknown as { input: HTMLInputElement; focus: () => void };
    expect(exposed.input).toBe(wrapper.get('input').element);
    exposed.focus();
    expect(document.activeElement).toBe(wrapper.get('input').element);
    wrapper.unmount();
  });
});

describe('FormTextarea', () => {
  const sized = (element: HTMLTextAreaElement, scrollHeight: number) =>
    Object.defineProperty(element, 'scrollHeight', { configurable: true, get: () => scrollHeight });

  it('binds the value and keeps attributes, classes and listeners on the textarea', async () => {
    const value = ref('one');
    const onKeydown = vi.fn();
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(FormTextarea, {
            modelValue: value.value,
            'onUpdate:modelValue': (next: string) => (value.value = next),
            class: 'owner-field',
            rows: 4,
            role: 'combobox',
            onKeydown,
          }),
      }),
    );
    const textarea = wrapper.get('textarea');
    expect(wrapper.element).toBe(textarea.element);
    expect(textarea.classes()).toEqual(['sd-form-textarea', 'owner-field']);
    expect(textarea.attributes('rows')).toBe('4');
    expect(textarea.attributes('role')).toBe('combobox');
    expect(textarea.element.value).toBe('one');
    await textarea.setValue('two');
    expect(value.value).toBe('two');
    await textarea.trigger('keydown', { key: 'a' });
    expect(onKeydown).toHaveBeenCalledTimes(1);
  });

  it('grows with its content between the minimum and maximum heights', async () => {
    const wrapper = mount(FormTextarea, { props: { modelValue: '', minHeight: 28, maxHeight: 132 } });
    const textarea = wrapper.get('textarea').element;
    await nextTick();
    await nextTick();
    expect(textarea.style.height).toBe('28px');
    expect(textarea.style.overflowY).toBe('hidden');
    sized(textarea, 80);
    await wrapper.get('textarea').setValue('two\nlines');
    expect(textarea.style.height).toBe('80px');
    sized(textarea, 200);
    await wrapper.setProps({ modelValue: 'many\nmore\nlines' });
    await nextTick();
    expect(textarea.style.height).toBe('132px');
    expect(textarea.style.overflowY).toBe('auto');
  });

  it('leaves the height alone without a maximum', async () => {
    const wrapper = mount(FormTextarea, { props: { modelValue: 'text' } });
    await nextTick();
    await nextTick();
    expect(wrapper.get('textarea').element.style.height).toBe('');
  });
});

describe('FormTextInput trim modifier', () => {
  it('emits the trimmed value and trims the field when the edit is committed', async () => {
    const value = ref('#AA');
    const onChange = vi.fn((event: Event) => (event.target as HTMLInputElement).value);
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(FormTextInput, {
            variant: 'bare',
            modelValue: value.value,
            modelModifiers: { trim: true },
            'onUpdate:modelValue': (next: string | number) => (value.value = String(next)),
            onChange,
          }),
      }),
    );
    const input = wrapper.get('input');
    await input.setValue(' #BBCCDD ');
    expect(value.value).toBe('#BBCCDD');
    expect(input.element.value).toBe('#BBCCDD');
    expect(onChange).toHaveReturnedWith('#BBCCDD');
  });

  it('leaves the field alone without the modifier', async () => {
    const input = mount(FormTextInput, { props: { variant: 'bare', modelValue: '' } }).get('input');
    await input.setValue(' spaced ');
    expect(input.element.value).toBe(' spaced ');
  });
});

describe('FormNumberInput', () => {
  it('casts typed values to numbers and keeps the unit out of the accessible name', async () => {
    const onUpdate = vi.fn();
    const wrapper = mount(FormNumberInput, {
      props: { modelValue: 1, unit: 'in', 'onUpdate:modelValue': onUpdate },
      attrs: { min: '0', max: '2', 'aria-label': 'Top margin' },
    });
    const input = wrapper.get('input');
    expect(input.attributes('type')).toBe('number');
    expect(input.attributes('aria-label')).toBe('Top margin');
    expect(wrapper.get('.sd-form-number__unit').attributes('aria-hidden')).toBe('true');
    await input.setValue('1.5');
    expect(onUpdate).toHaveBeenLastCalledWith(1.5);
  });

  it('steps with the pointer stepper without entering the tab order', async () => {
    const onUpdate = vi.fn();
    const wrapper = mount(FormNumberInput, {
      props: { modelValue: 2, 'onUpdate:modelValue': onUpdate },
      attrs: { min: '1', max: '3', step: '1' },
    });
    const [up, down] = wrapper.findAll('.sd-form-number__stepper button');
    expect(up.attributes('tabindex')).toBe('-1');
    await up.trigger('click');
    expect(onUpdate).toHaveBeenLastCalledWith(3);
    await down.trigger('click');
    expect(onUpdate).toHaveBeenLastCalledWith(2);
  });

  it('names the stepper buttons from the interface strings', () => {
    const english = mount(FormNumberInput, { props: { modelValue: 1 } });
    expect(english.findAll('.sd-form-number__stepper button').map((b) => b.attributes('aria-label'))).toEqual([
      'Increase',
      'Decrease',
    ]);
    const lookup = (key: string) => ({ 'common.increase': 'Aumentar', 'common.decrease': 'Diminuir' })[key];
    const translated = mount(FormNumberInput, { props: { modelValue: 1, i18n: { locale: 'pt-BR', lookup } } });
    expect(translated.findAll('.sd-form-number__stepper button').map((b) => b.attributes('aria-label'))).toEqual([
      'Aumentar',
      'Diminuir',
    ]);
    expect(translated.get('input').attributes('i18n')).toBeUndefined();
    expect(english.get('.sd-form-number__stepper').attributes('aria-hidden')).toBeUndefined();
  });

  it('disables the stepper buttons while the input is disabled or read-only', () => {
    const states = (attrs: Record<string, unknown>) =>
      mount(FormNumberInput, { props: { modelValue: 1 }, attrs })
        .findAll('.sd-form-number__stepper button')
        .map((button) => button.attributes('disabled') !== undefined);
    expect(states({ disabled: true })).toEqual([true, true]);
    expect(states({ readonly: '' })).toEqual([true, true]);
    expect(states({ disabled: false })).toEqual([false, false]);
    expect(states({})).toEqual([false, false]);
  });

  it('does not step a disabled input', async () => {
    const onUpdate = vi.fn();
    const wrapper = mount(FormNumberInput, {
      props: { modelValue: 2, 'onUpdate:modelValue': onUpdate },
      attrs: { disabled: true },
    });
    await wrapper.get('.sd-form-number__stepper button').trigger('click');
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe('FormSelect', () => {
  it('binds the selected option and forwards attributes to the select', async () => {
    const onUpdate = vi.fn();
    const onChange = vi.fn();
    const wrapper = mount(FormSelect, {
      props: { modelValue: 'b', 'onUpdate:modelValue': onUpdate },
      attrs: { onChange, 'data-sd-test': '' },
      slots: { default: '<option value="a">A</option><option value="b">B</option>' },
    });
    const select = wrapper.get('select');
    expect(select.element.value).toBe('b');
    expect(select.attributes('data-sd-test')).toBe('');
    expect(wrapper.get('.sd-form-select__chevron').attributes('aria-hidden')).toBe('true');
    await select.setValue('a');
    expect(onUpdate).toHaveBeenLastCalledWith('a');
    expect(onChange).toHaveBeenCalled();
  });
});

describe('FormCheckbox', () => {
  it('toggles its model through the labelled checkbox', async () => {
    const onUpdate = vi.fn();
    const wrapper = mount(FormCheckbox, {
      props: { modelValue: false, 'onUpdate:modelValue': onUpdate },
      attrs: { 'data-sd-test': '' },
      slots: { default: 'Same as whole table' },
    });
    const input = wrapper.get('input[type="checkbox"]');
    expect(input.attributes('data-sd-test')).toBe('');
    expect(wrapper.get('label').text()).toBe('Same as whole table');
    await input.setValue(true);
    expect(onUpdate).toHaveBeenLastCalledWith(true);
  });
});

describe('FormNativeSelect', () => {
  it('renders the select alone with every attribute, class and listener on it', async () => {
    const onUpdate = vi.fn();
    const onChange = vi.fn();
    const wrapper = mount(FormNativeSelect, {
      props: { modelValue: 100, 'onUpdate:modelValue': onUpdate },
      attrs: { class: 'owner-select', onChange, 'aria-label': 'Scale' },
      slots: { default: '<option value="auto">Auto</option><option :value="100">100%</option>' },
    });
    const select = wrapper.get('select');
    expect(wrapper.element).toBe(select.element);
    expect(select.classes()).toEqual(['sd-native-select', 'owner-select']);
    expect(select.attributes('aria-label')).toBe('Scale');
    expect(select.element.selectedIndex).toBe(1);
    await select.setValue('auto');
    expect(onUpdate).toHaveBeenLastCalledWith('auto');
    expect(onChange).toHaveBeenCalled();
  });
});

describe('FormNativeCheckbox', () => {
  it('renders the checkbox alone and reports the checked state', async () => {
    const onUpdate = vi.fn();
    const onChange = vi.fn();
    const wrapper = mount(FormNativeCheckbox, {
      props: { modelValue: true, 'onUpdate:modelValue': onUpdate },
      attrs: { class: 'owner-check', value: 'w1', disabled: false, onChange },
    });
    const input = wrapper.get('input');
    expect(wrapper.element).toBe(input.element);
    expect(input.classes()).toEqual(['sd-native-checkbox', 'owner-check']);
    expect(input.attributes('type')).toBe('checkbox');
    expect(input.attributes('value')).toBe('w1');
    expect(input.element.checked).toBe(true);
    await input.setValue(false);
    expect(onUpdate).toHaveBeenLastCalledWith(false);
    expect(onChange).toHaveBeenCalled();
  });

  it('follows its model when the owner changes it', async () => {
    const wrapper = mount(FormNativeCheckbox, { props: { modelValue: false } });
    await wrapper.setProps({ modelValue: true });
    expect(wrapper.get<HTMLInputElement>('input').element.checked).toBe(true);
  });
});

describe('FormRadio', () => {
  it('checks the radio whose value matches the model and reports its value', async () => {
    const onUpdate = vi.fn();
    const wrapper = mount(FormRadio, {
      props: { value: 'diagonal', modelValue: 'horizontal', 'onUpdate:modelValue': onUpdate },
      attrs: { name: 'orientation', class: 'owner-radio' },
    });
    const input = wrapper.get<HTMLInputElement>('input');
    expect(input.classes()).toEqual(['sd-form-radio', 'owner-radio']);
    expect(input.attributes('type')).toBe('radio');
    expect(input.attributes('name')).toBe('orientation');
    expect(input.element.checked).toBe(false);
    await wrapper.setProps({ modelValue: 'diagonal' });
    expect(input.element.checked).toBe(true);
    await wrapper.setProps({ modelValue: null });
    expect(input.element.checked).toBe(false);
    await input.setValue(true);
    expect(onUpdate).toHaveBeenLastCalledWith('diagonal');
  });
});

describe('FormRange', () => {
  it('binds a number and keeps the range attributes', async () => {
    const onUpdate = vi.fn();
    const wrapper = mount(FormRange, {
      props: { modelValue: 50, 'onUpdate:modelValue': onUpdate },
      attrs: { min: '0', max: '100', 'aria-label': 'Transparency' },
    });
    const input = wrapper.get<HTMLInputElement>('input');
    expect(input.classes()).toEqual(['sd-form-range']);
    expect(input.attributes('type')).toBe('range');
    expect(input.attributes('max')).toBe('100');
    expect(input.element.value).toBe('50');
    await input.setValue('35');
    expect(onUpdate).toHaveBeenLastCalledWith(35);
    await wrapper.setProps({ modelValue: 70 });
    expect(input.element.value).toBe('70');
  });
});

describe('FormColorInput', () => {
  it('binds the color while it is being picked', async () => {
    const onUpdate = vi.fn();
    const wrapper = mount(FormColorInput, {
      props: { modelValue: '#c0c0c0', 'onUpdate:modelValue': onUpdate },
      attrs: { 'aria-label': 'Font color', 'data-sd-test': '' },
    });
    const input = wrapper.get<HTMLInputElement>('input');
    expect(input.classes()).toEqual(['sd-form-color-input']);
    expect(input.attributes('type')).toBe('color');
    expect(input.attributes('data-sd-test')).toBe('');
    expect(input.element.value).toBe('#c0c0c0');
    await input.setValue('#ff0000');
    expect(onUpdate).toHaveBeenLastCalledWith('#ff0000');
  });
});

describe('FormFileInput', () => {
  it('keeps attributes and listeners on the file input and opens the chooser', async () => {
    const onChange = vi.fn();
    const wrapper = mount(FormFileInput, { attrs: { accept: 'image/png', hidden: '', onChange } });
    const input = wrapper.get<HTMLInputElement>('input');
    expect(input.classes()).toEqual(['sd-form-file-input']);
    expect(input.attributes('type')).toBe('file');
    expect(input.attributes('accept')).toBe('image/png');
    expect(input.attributes('hidden')).toBeDefined();
    const click = vi.spyOn(input.element, 'click');
    (wrapper.vm as unknown as { open: () => void }).open();
    expect(click).toHaveBeenCalledTimes(1);
    await input.trigger('change');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('FormSegmented', () => {
  const options = [
    { value: 'cell', label: 'Cell', attrs: { 'data-sd-scope': 'cell' } },
    { value: 'table', label: 'Table', attrs: { 'data-sd-scope': 'table' } },
  ] as const;

  it('exposes a labelled group of pressed buttons and selects on click', async () => {
    const onUpdate = vi.fn();
    const wrapper = mount(FormSegmented, {
      props: { modelValue: 'cell', options, ariaLabel: 'Apply to', 'onUpdate:modelValue': onUpdate },
    });
    expect(wrapper.get('[role="group"]').attributes('aria-label')).toBe('Apply to');
    const buttons = wrapper.findAll('button');
    expect(buttons.map((button) => button.attributes('aria-pressed'))).toEqual(['true', 'false']);
    expect(buttons[1].attributes('data-sd-scope')).toBe('table');
    await buttons[1].trigger('click');
    expect(onUpdate).toHaveBeenLastCalledWith('table');
  });

  it('disables every option', () => {
    const wrapper = mount(FormSegmented, {
      props: { modelValue: 'cell', options, ariaLabel: 'Apply to', disabled: true },
    });
    expect(wrapper.findAll('button').every((button) => button.attributes('disabled') !== undefined)).toBe(true);
  });
});

describe('DialogLayout', () => {
  it('renders the shared chrome and reports header and footer actions', async () => {
    const wrapper = mount(DialogLayout, {
      props: {
        title: 'Insert bookmark',
        subtitle: 'Mark a place',
        closeLabel: 'Close bookmark',
        primaryLabel: 'Create',
        secondaryLabel: 'Cancel',
        primaryAttrs: { 'data-sd-save': '' },
      },
      attrs: { 'data-sd-bookmark-panel': '' },
      slots: { default: '<p class="body">Body</p>' },
    });
    expect(wrapper.attributes('data-sd-bookmark-panel')).toBe('');
    expect(wrapper.get('.sd-dialog-header h2').text()).toBe('Insert bookmark');
    expect(wrapper.get('.sd-dialog-subtitle').text()).toBe('Mark a place');
    expect(wrapper.find('.sd-dialog-body .body').exists()).toBe(true);
    expect(wrapper.get('.sd-dialog-primary').attributes('data-sd-save')).toBe('');
    const footer = wrapper.findAll('.sd-dialog-footer button').map((button) => button.text());
    expect(footer).toEqual(['Cancel', 'Create']);
    await wrapper.get('.sd-dialog-close').trigger('click');
    await wrapper.get('.sd-dialog-secondary').trigger('click');
    await wrapper.get('.sd-dialog-primary').trigger('click');
    expect(Object.keys(wrapper.emitted())).toEqual(expect.arrayContaining(['close', 'secondary', 'primary']));
  });

  it('submits forms through a submit primary button without a separate primary event', async () => {
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    const wrapper = mount(DialogLayout, {
      props: { as: 'form', title: 'Cross-reference', primaryLabel: 'Insert', primaryType: 'submit' },
      attrs: { onSubmit },
      attachTo: document.body,
    });
    expect(wrapper.element.tagName).toBe('FORM');
    await wrapper.get('.sd-dialog-primary').trigger('click');
    expect(wrapper.emitted('primary')).toBeUndefined();
    await wrapper.trigger('submit');
    expect(onSubmit).toHaveBeenCalled();
    wrapper.unmount();
  });

  it('disables actions and omits the close button and footer when not asked for', () => {
    const disabled = mount(DialogLayout, {
      props: { title: 'T', closeLabel: 'Close', closeDisabled: true, primaryLabel: 'OK', primaryDisabled: true },
    });
    expect(disabled.get('.sd-dialog-close').attributes('disabled')).toBeDefined();
    expect(disabled.get('.sd-dialog-primary').attributes('disabled')).toBeDefined();
    const bare = mount(DialogLayout, { props: { title: 'T' } });
    expect(bare.find('.sd-dialog-close').exists()).toBe(false);
    expect(bare.find('.sd-dialog-footer').exists()).toBe(false);
  });
});

describe('PopoverLayout', () => {
  it('keeps keys inside and cancels on Escape when trapping keys', async () => {
    const outer = vi.fn();
    const wrapper = mount(PopoverLayout, { props: { title: 'Add link', trapKeys: true }, attachTo: document.body });
    document.body.addEventListener('keydown', outer);
    await wrapper.trigger('keydown', { key: 'Escape' });
    await wrapper.trigger('keydown', { key: 'a' });
    expect(wrapper.emitted('cancel')).toHaveLength(1);
    expect(outer).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', outer);
    wrapper.unmount();
  });

  it('does not cancel while busy and lets keys bubble when not trapping', async () => {
    const busy = mount(PopoverLayout, { props: { trapKeys: true, busy: true } });
    await busy.trigger('keydown', { key: 'Escape' });
    expect(busy.emitted('cancel')).toBeUndefined();

    const outer = vi.fn();
    const open = mount(PopoverLayout, { props: { title: 'Add link' }, attachTo: document.body });
    document.body.addEventListener('keydown', outer);
    await open.trigger('keydown', { key: 'Escape' });
    expect(open.emitted('cancel')).toBeUndefined();
    expect(outer).toHaveBeenCalled();
    document.body.removeEventListener('keydown', outer);
    open.unmount();
  });

  it('names an untitled popover with its aria label', () => {
    const wrapper = mount(PopoverLayout, { props: { as: 'form', ariaLabel: 'Split cell' } });
    expect(wrapper.element.tagName).toBe('FORM');
    expect(wrapper.attributes('aria-label')).toBe('Split cell');
    expect(wrapper.find('.sd-popover-title').exists()).toBe(false);
    expect(wrapper.attributes('role')).toBeUndefined();
  });

  it('gives an untitled div popover the group role so its name is announced', () => {
    const named = mount(PopoverLayout, { props: { ariaLabel: 'Cell options' } });
    expect([named.attributes('role'), named.attributes('aria-label')]).toEqual(['group', 'Cell options']);

    const titled = mount(PopoverLayout, { props: { title: 'Add link', ariaLabel: 'Ignored' } });
    expect([titled.attributes('role'), titled.attributes('aria-label')]).toEqual([undefined, undefined]);
  });
});

describe('LinkPopover', () => {
  const base = { translate, canApply: true, openDisabled: false };

  it('renders the add form with the public data-item hooks and applies on Enter', async () => {
    const wrapper = mount(LinkPopover, { props: { ...base, mode: 'add', text: 'Terms', url: 'example.com' } });
    expect(wrapper.get('.link-title').text()).toBe('Add link');
    expect(wrapper.get<HTMLInputElement>('input[name="text"]').element.value).toBe('Terms');
    expect(wrapper.get<HTMLInputElement>('input[name="link"]').element.value).toBe('example.com');
    expect(wrapper.find('[data-item="btn-link-remove"]').exists()).toBe(false);
    await wrapper.get('input[name="link"]').trigger('keydown', { key: 'Enter' });
    await wrapper.get('[data-item="btn-link-apply"]').trigger('click');
    await wrapper.get('[data-item="btn-link-open"]').trigger('click');
    expect(wrapper.emitted('apply')).toHaveLength(2);
    expect(wrapper.emitted('open')).toHaveLength(1);
  });

  it('shows remove when editing and disables actions while busy or invalid', async () => {
    const wrapper = mount(LinkPopover, { props: { ...base, mode: 'edit', busy: true, urlInvalid: true } });
    expect(wrapper.get('.link-title').text()).toBe('Edit link');
    expect(wrapper.get('[data-item="btn-link-remove"]').attributes('disabled')).toBeDefined();
    expect(wrapper.get('[data-item="btn-link-apply"]').attributes('disabled')).toBeDefined();
    expect(wrapper.get('input[name="link"]').attributes('aria-invalid')).toBe('true');
    await wrapper.setProps({ busy: false, canApply: false, openDisabled: true });
    expect(wrapper.get('[data-item="btn-link-remove"]').attributes('disabled')).toBeUndefined();
    expect(wrapper.get('[data-item="btn-link-apply"]').attributes('disabled')).toBeDefined();
    expect(wrapper.get('[data-item="btn-link-open"]').attributes('disabled')).toBeDefined();
  });

  it('names the text and link fields with their translated placeholders', () => {
    const wrapper = mount(LinkPopover, { props: { ...base, mode: 'add' } });
    expect(wrapper.get('input[name="text"]').attributes('aria-label')).toBe('Text');
    expect(wrapper.get('input[name="link"]').attributes('aria-label')).toBe('Type or paste a link');
  });

  it('makes view mode read-only without actions', () => {
    const wrapper = mount(LinkPopover, { props: { ...base, mode: 'view', url: 'https://example.com' } });
    expect(wrapper.get('.link-title').text()).toBe('Link details');
    expect(wrapper.get('input[name="link"]').attributes('readonly')).toBeDefined();
    expect(wrapper.find('.sd-popover-actions').exists()).toBe(false);
  });

  it('offers keyboard-reachable anchor navigation', async () => {
    const wrapper = mount(LinkPopover, { props: { ...base, mode: 'anchor', url: '#_Toc1' } });
    expect(wrapper.get('.link-title').text()).toBe('Page anchor');
    const link = wrapper.get('.go-to-anchor a');
    expect(link.text()).toBe('Go to Toc1');
    expect(link.attributes('href')).toBe('#');
    await link.trigger('click');
    expect(wrapper.emitted('go-to-anchor')).toHaveLength(1);
    expect(wrapper.find('input').exists()).toBe(false);
  });

  it('reports errors as alerts and focuses the requested field', async () => {
    const wrapper = mount(LinkPopover, {
      props: { ...base, mode: 'add', autofocus: 'url', error: 'Could not apply link.' },
      attachTo: document.body,
    });
    await nextTick();
    expect(wrapper.get('[role="alert"]').text()).toBe('Could not apply link.');
    expect(document.activeElement).toBe(wrapper.get('input[name="link"]').element);
    wrapper.unmount();
  });
});

describe('InsertTableGrid', () => {
  it('names every cell button with the table size it inserts', () => {
    const wrapper = mount(InsertTableGrid);
    const cells = wrapper.findAll('button');
    expect(cells).toHaveLength(25);
    expect(cells[0].attributes('aria-label')).toBe('1 × 1');
    expect(wrapper.get('[data-sd-table-cell="2x3"]').attributes('aria-label')).toBe('2 × 3');
    wrapper.unmount();
  });

  it('keeps the active cell in its own grid when two editors are mounted', async () => {
    const grids = [mount(InsertTableGrid), mount(InsertTableGrid)];
    const [first, second] = grids;
    expect(first.attributes('aria-activedescendant')).not.toBe(second.attributes('aria-activedescendant'));
    await second.trigger('keydown', { key: 'ArrowRight' });
    for (const [index, grid] of grids.entries()) {
      const selected = grid.get('[role="gridcell"][aria-selected="true"]');
      expect(selected.attributes('aria-label')).toBe(`1 × ${index + 1}`);
      expect(selected.attributes('id')).toBe(grid.attributes('aria-activedescendant'));
      expect(grid.findAll('button:not([tabindex="-1"])')).toHaveLength(0);
      grid.unmount();
    }
  });

  it('lets Enter on a focused cell insert the size the cell announces', async () => {
    const wrapper = mount(InsertTableGrid, { attachTo: document.body });
    const cell = wrapper.get('[data-sd-table-cell="1x2"]');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    cell.element.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    expect(wrapper.emitted('submit')).toBeUndefined();
    await cell.trigger('click');
    expect(wrapper.emitted('submit')).toEqual([[{ rows: 1, columns: 2 }]]);
    await wrapper.trigger('keydown', { key: 'ArrowDown' });
    await wrapper.trigger('keydown', { key: 'Enter' });
    expect(wrapper.emitted('submit')?.[1]).toEqual([{ rows: 2, columns: 1 }]);
    wrapper.unmount();
  });
});

describe('shared UI theming', () => {
  const STYLED_PROPERTIES =
    /^\s*(color|background|background-color|border-color|border-radius|font-size|font-weight|padding|gap|width|height|min-width|min-height|box-shadow|accent-color):\s*(.+);$/gm;

  it('reads every themable value from a --sd-* token', () => {
    const untokened: string[] = [];
    for (const file of readdirSync(UI_DIR).filter((name) => name.endsWith('.vue'))) {
      const css = readFileSync(resolve(UI_DIR, file), 'utf8').split('<style scoped>')[1] ?? '';
      for (const match of css.matchAll(STYLED_PROPERTIES)) {
        const value = match[2];
        if (/var\(--sd-/.test(value)) continue;
        if (/^(0|none|transparent|inherit|100%|auto|1px solid transparent|50%|\d+px)$/.test(value)) continue;
        untokened.push(`${file}: ${match[1]}: ${value}`);
      }
    }
    expect(untokened).toEqual([]);
  });
});
