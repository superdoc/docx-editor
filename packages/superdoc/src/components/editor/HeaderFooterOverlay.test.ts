import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { mount, type VueWrapper } from '@vue/test-utils';
import HeaderFooterOverlay from '@superdoc/common/components/editor/HeaderFooterOverlay.vue';
import type { HeaderFooterRegion } from '@superdoc/common/components/editor/header-footer-types.ts';

const anchor: HeaderFooterRegion = {
  key: 'p0-header',
  kind: 'header',
  line: { x: 72, y: 70, width: 672 },
  label: { x: 72, y: 74 },
};
const continuation: HeaderFooterRegion = { ...anchor, key: 'p1-header', line: { x: 72, y: 1170, width: 672 } };

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
});

function mountOverlay(props: Record<string, unknown> = {}) {
  const wrapper = mount(HeaderFooterOverlay, {
    props: {
      active: true,
      anchor,
      continuations: [continuation],
      label: 'First Page Header',
      variant: 'first',
      refId: 'rIdHeader1',
      pendingCaret: null,
      typingPreview: null,
      optionsAvailable: true,
      optionsOpen: true,
      optionsPosition: { x: 80, y: 96 },
      section: { titlePage: true, oddEven: false },
      headerFromTop: '0.5',
      footerFromBottom: '0.5',
      ...props,
    },
  });
  wrappers.push(wrapper);
  return wrapper;
}

describe('HeaderFooterOverlay', () => {
  it('draws the active region, its label and the options panel', () => {
    const wrapper = mountOverlay();
    const active = wrapper.get('[data-sd-header-footer-active]');
    expect(active.attributes()).toMatchObject({
      'data-sd-hf-region': 'header',
      'data-sd-hf-variant': 'first',
      'data-sd-hf-ref-id': 'rIdHeader1',
      role: 'group',
      'aria-label': 'Header and footer controls',
    });
    expect(wrapper.get('[data-sd-hf-label]').text()).toContain('First Page Header');
    expect(wrapper.get('[data-sd-hf-continuation-label]').text()).toBe('Header');
    expect(wrapper.findAll('.sd-header-footer-line--header')).toHaveLength(2);
    expect(wrapper.get<HTMLInputElement>('[data-sd-hf-option="different-first-page"] input').element.checked).toBe(
      true,
    );
    expect(wrapper.get<HTMLInputElement>('[data-sd-hf-option="different-odd-even"] input').element.checked).toBe(false);
    expect(wrapper.get('[data-sd-hf-option="header-from-top"]').text()).toContain('in');
  });

  it('draws nothing interactive while inactive', () => {
    const wrapper = mountOverlay({ active: false });
    expect(wrapper.find('[data-sd-header-footer-overlay]').exists()).toBe(true);
    expect(wrapper.find('[data-sd-header-footer-active]').exists()).toBe(false);
    expect(wrapper.find('.sd-header-footer-line').exists()).toBe(false);
  });

  it('shows the pending caret inside the typing preview', () => {
    const box = { x: 90, y: 80, width: 1, height: 17 };
    expect(mountOverlay({ pendingCaret: box }).findAll('[data-sd-hf-pending-caret]')).toHaveLength(1);
    const typing = mountOverlay({ pendingCaret: box, typingPreview: { box, text: 'Acme' } });
    expect(typing.get('[data-sd-hf-typing-preview]').text()).toBe('Acme');
    expect(typing.find('.sd-header-footer-pending-caret--inline').exists()).toBe(true);
  });

  it('reports the controls as events and the distances as models', async () => {
    const wrapper = mountOverlay();
    await wrapper.get('[data-sd-hf-options]').trigger('pointerdown');
    await wrapper.get('[data-sd-hf-exit]').trigger('pointerdown');
    await wrapper.get('[data-sd-hf-option="different-first-page"] input').setValue(false);
    await wrapper.get('[data-sd-hf-option="different-odd-even"] input').setValue(true);
    const headerDistance = wrapper.get('[data-sd-hf-option="header-from-top"] input');
    await headerDistance.setValue('0.7');
    await headerDistance.trigger('keydown', { key: 'Enter' });
    await wrapper.get('[data-sd-hf-option="footer-from-bottom"] input').setValue('0.4');
    expect(wrapper.emitted('toggle-options')).toHaveLength(1);
    expect(wrapper.emitted('exit')).toHaveLength(1);
    expect(wrapper.emitted('different-first-page')).toEqual([[false]]);
    expect(wrapper.emitted('different-odd-even')).toEqual([[true]]);
    expect(wrapper.emitted('update:headerFromTop')).toEqual([[0.7]]);
    expect(wrapper.emitted('update:footerFromBottom')).toEqual([[0.4]]);
    expect(wrapper.emitted('commit-distance')).toEqual([['header'], ['header'], ['footer']]);
  });

  it('keeps the button text exactly as before', () => {
    const wrapper = mountOverlay();
    expect(wrapper.get('[data-sd-hf-options]').element.textContent).toBe('Options ▾');
    expect(wrapper.get('[data-sd-hf-exit]').element.textContent).toBe('×');
  });

  it('accepts the numbers a number input reports for the distances', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const wrapper = mountOverlay({ headerFromTop: 0.7, footerFromBottom: 0.4 });
      expect(wrapper.get<HTMLInputElement>('[data-sd-hf-option="header-from-top"] input').element.value).toBe('0.7');
      expect(warn.mock.calls.filter(([message]) => String(message).includes('Invalid prop'))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });

  it('hides the options button without a section bridge', () => {
    const wrapper = mountOverlay({ optionsAvailable: false, optionsOpen: false });
    expect(wrapper.find('[data-sd-hf-options]').exists()).toBe(false);
    expect(wrapper.find('[data-sd-hf-exit]').exists()).toBe(true);
  });
});
