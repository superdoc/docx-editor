import { expect, it, vi } from 'vite-plus/test';
import { createApp, h } from 'vue';
import { SuperDocEditor } from './SuperDocEditor';

vi.mock('superdoc', () => {
  throw new Error('Module unavailable');
});

it('shows a safe fallback when the editor module cannot load', async () => {
  const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {});
  const el = document.createElement('div');
  document.body.append(el);
  const app = createApp({ render: () => h(SuperDocEditor, { locale: 'pt-BR', document: 'missing.docx' }) });
  try {
    app.mount(el);
    await vi.waitFor(() =>
      expect(el.querySelector('.superdoc-error-container')?.textContent).toBe(
        'Failed to load editor. Check console for details.',
      ),
    );
    expect(diagnostic).toHaveBeenCalledTimes(1);
  } finally {
    app.unmount();
    el.remove();
    vi.restoreAllMocks();
  }
});
