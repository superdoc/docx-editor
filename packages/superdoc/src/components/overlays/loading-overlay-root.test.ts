import { describe, expect, it } from 'vite-plus/test';
import { retainLoadingOverlayWidth } from '@superdoc/common/components/overlays/loading-overlay-root.ts';

function mount() {
  const shell = document.createElement('div');
  shell.className = 'superdoc';
  shell.innerHTML = '<div><div class="v2-super-editor"></div><div class="v2-super-editor"></div></div>';
  const editors = Array.from(shell.querySelectorAll<HTMLElement>('.v2-super-editor'));
  return { document, shell, editors };
}

describe('loading overlay shell width', () => {
  it('holds the shell width until every loading document releases it', () => {
    const { shell, editors } = mount();
    const first = retainLoadingOverlayWidth(editors[0]!);
    const second = retainLoadingOverlayWidth(editors[1]!);
    expect(shell.getAttribute('data-v2-blocking-load')).toBe('true');
    first();
    expect(shell.getAttribute('data-v2-blocking-load')).toBe('true');
    second();
    expect(shell.hasAttribute('data-v2-blocking-load')).toBe(false);
  });

  it('releases a lease once without clearing another loading owner', () => {
    const { shell, editors } = mount();
    const first = retainLoadingOverlayWidth(editors[0]!);
    const second = retainLoadingOverlayWidth(editors[0]!);
    first();
    first();
    expect(shell.getAttribute('data-v2-blocking-load')).toBe('true');
    second();
    expect(shell.hasAttribute('data-v2-blocking-load')).toBe(false);
    const next = retainLoadingOverlayWidth(editors[1]!);
    expect(shell.getAttribute('data-v2-blocking-load')).toBe('true');
    next();
    expect(shell.hasAttribute('data-v2-blocking-load')).toBe(false);
  });

  it('keeps separate SuperDoc shells independent', () => {
    const first = mount(),
      second = mount();
    const releaseFirst = retainLoadingOverlayWidth(first.editors[0]!);
    const releaseSecond = retainLoadingOverlayWidth(second.editors[0]!);
    releaseFirst();
    expect(first.shell.hasAttribute('data-v2-blocking-load')).toBe(false);
    expect(second.shell.getAttribute('data-v2-blocking-load')).toBe('true');
    releaseSecond();
    expect(second.shell.hasAttribute('data-v2-blocking-load')).toBe(false);
  });

  it('supports an editor mounted without the SuperDoc shell', () => {
    const { document } = mount();
    const editor = document.createElement('div');
    const release = retainLoadingOverlayWidth(editor);
    expect(editor.attributes.length).toBe(0);
    release();
    release();
    expect(editor.attributes.length).toBe(0);
  });
});
