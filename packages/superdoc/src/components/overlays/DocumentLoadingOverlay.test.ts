import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { expect, it } from 'vite-plus/test';
import DocumentLoadingOverlay from '@superdoc/common/components/overlays/DocumentLoadingOverlay.vue';
import type { LoadingOverlayState } from '@superdoc/common/components/panel-types.ts';

const visible: LoadingOverlayState = {
  visible: true,
  phase: 'preparing',
  message: 'Preparing',
  title: 'Opening',
  progressLabel: 'Progress',
  progressPercent: 50,
  progressValueText: '50%',
  terminal: 'none',
  accessibleLabel: 'Opening',
  progressAriaLabel: 'Progress',
};

it('holds shell width until every visible overlay is hidden or unmounted', async () => {
  const shell = document.createElement('div');
  shell.className = 'superdoc';
  document.body.append(shell);
  const first = mount(DocumentLoadingOverlay, { attachTo: shell, props: { state: visible } });
  const second = mount(DocumentLoadingOverlay, { attachTo: shell, props: { state: visible } });
  let firstMounted = true;
  let secondMounted = true;
  try {
    await nextTick();
    expect(shell.getAttribute('data-v2-blocking-load')).toBe('true');
    await first.setProps({ state: { ...visible, visible: false } });
    expect(shell.getAttribute('data-v2-blocking-load')).toBe('true');
    await second.setProps({ state: { ...visible, terminal: 'failed' } });
    expect(shell.getAttribute('data-v2-blocking-load')).toBe('true');
    second.unmount();
    secondMounted = false;
    await nextTick();
    expect(shell.hasAttribute('data-v2-blocking-load')).toBe(false);
    await first.setProps({ state: visible });
    expect(shell.getAttribute('data-v2-blocking-load')).toBe('true');
    first.unmount();
    firstMounted = false;
    await nextTick();
    expect(shell.hasAttribute('data-v2-blocking-load')).toBe(false);
  } finally {
    if (firstMounted) first.unmount();
    if (secondMounted) second.unmount();
    shell.remove();
  }
});
