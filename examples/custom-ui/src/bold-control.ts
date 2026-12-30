import type { EditorUIContract, EditorUISelectionCapture } from 'superdoc/ui';

export async function applyBold(
  contract: EditorUIContract,
  capture: EditorUISelectionCapture | null,
): Promise<{ message: string; applied: boolean }> {
  if (!capture) return { message: 'Select text first.', applied: false };

  const restored = await contract.restoreSelection(capture);
  if (restored.status !== 'restored') {
    return { message: 'The selection is no longer available. Select it again.', applied: false };
  }

  const outcome = await contract.getCommand('bold').execute();
  if (outcome.status === 'committed') {
    return { message: 'Bold applied.', applied: true };
  }
  if (outcome.status === 'accepted') {
    return { message: 'Bold request accepted.', applied: false };
  }
  if (outcome.status === 'accepted-noop') {
    return { message: 'Bold was already applied.', applied: true };
  }
  return { message: 'Bold was not changed.', applied: false };
}

export function bindBoldButton(
  contract: EditorUIContract,
  button: HTMLButtonElement,
  status: HTMLElement,
): () => void {
  const render = () => {
    const state = contract.getCommand('bold').getState();
    button.disabled = !state.enabled;
    button.setAttribute('aria-pressed', String(state.active ?? false));
  };
  let capture: EditorUISelectionCapture | null = null;
  const preserveSelection = () => {
    capture ??= contract.captureSelection();
  };
  const onClick = async () => {
    const result = await applyBold(contract, capture);
    capture = null;
    status.textContent = result.message;
    render();
  };
  const onMouseDown = (event: MouseEvent) => {
    event.preventDefault();
    capture = contract.captureSelection();
  };
  const onBlur = () => {
    capture = null;
  };

  button.addEventListener('mousedown', onMouseDown);
  button.addEventListener('focus', preserveSelection);
  button.addEventListener('blur', onBlur);
  button.addEventListener('click', onClick);
  const stop = contract.subscribe(render);
  render();
  return () => {
    stop();
    button.removeEventListener('mousedown', onMouseDown);
    button.removeEventListener('focus', preserveSelection);
    button.removeEventListener('blur', onBlur);
    button.removeEventListener('click', onClick);
  };
}
