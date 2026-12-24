import type { SuperDoc } from 'superdoc';

export function attachBold(editor: SuperDoc, boldButton: HTMLButtonElement, status: HTMLElement) {
  const bold = editor.ui.commands.get('bold');
  let pending = false;
  const stop = bold.observe((state) => {
    boldButton.disabled = pending || !state.enabled;
    boldButton.setAttribute('aria-pressed', String(state.active));
  });

  boldButton.addEventListener('mousedown', (event) => event.preventDefault());
  boldButton.addEventListener('click', async () => {
    if (pending) return;
    const message = bold.getState().active ? 'Bold removed.' : 'Bold applied.';
    pending = true;
    boldButton.disabled = true;
    try {
      const result = await bold.executeAsync();
      const applied = typeof result === 'boolean' ? result : result.success;
      status.textContent = applied ? message : 'Bold was not changed.';
    } finally {
      pending = false;
      boldButton.disabled = !bold.getState().enabled;
    }
  });
  return stop;
}
