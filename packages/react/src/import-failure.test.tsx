import { afterEach, expect, it, vi } from 'vite-plus/test';
import { cleanup, render, waitFor } from '@testing-library/react';
import { SuperDocEditor } from './SuperDocEditor';

vi.mock('superdoc', () => {
  throw new Error('Module unavailable');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows a safe fallback and reports the original module-load error', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const onException = vi.fn();
  const { container } = render(<SuperDocEditor locale='pt-BR' document='missing.docx' onException={onException} />);
  await waitFor(() =>
    expect(container.querySelector('.superdoc-error-container')?.textContent).toBe(
      'Failed to load editor. Check console for details.',
    ),
  );
  expect(onException).toHaveBeenCalledTimes(1);
  expect(String(onException.mock.calls[0][0].error)).toContain('mocking a module');
});
