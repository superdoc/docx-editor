import { createEditorUIContract, type EditorUIContract } from 'superdoc/ui';
import type { SuperDoc } from 'superdoc';

export function attachBold(editor: SuperDoc, boldButton: HTMLButtonElement, status: HTMLElement) {
  const contract = createEditorUIContract(editor.ui);
  const detach = attachContractBold(contract, boldButton, status);
  return () => {
    detach();
    void contract.dispose();
  };
}

export function attachContractBold(contract: EditorUIContract, boldButton: HTMLButtonElement, status: HTMLElement) {
  const bold = contract.getCommand('bold');
  let pending = false;
  const render = () => {
    const state = bold.getState();
    boldButton.disabled = pending || !state.enabled;
    boldButton.setAttribute('aria-pressed', String(state.active ?? false));
  };
  const stop = contract.subscribe(render);

  boldButton.addEventListener('mousedown', (event) => event.preventDefault());
  boldButton.addEventListener('click', async () => {
    if (pending) return;
    const message = bold.getState().active ? 'Bold removed.' : 'Bold applied.';
    pending = true;
    boldButton.disabled = true;
    try {
      const result = await bold.execute();
      const applied = result.status === 'committed' || result.status === 'accepted-noop';
      status.textContent = applied
        ? result.status === 'accepted-noop'
          ? 'Bold was already applied.'
          : message
        : result.status === 'accepted'
          ? 'Bold request accepted.'
          : 'Bold was not changed.';
    } finally {
      pending = false;
      render();
    }
  });
  return () => {
    stop();
  };
}
