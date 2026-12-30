const loadingOwners = new WeakMap<Element, number>();

export function retainLoadingOverlayWidth(editor: HTMLElement): () => void {
  const shell = editor.closest('.superdoc');
  if (!shell) return () => {};
  const owners = loadingOwners.get(shell) ?? 0;
  loadingOwners.set(shell, owners + 1);
  if (owners === 0) shell.setAttribute('data-v2-blocking-load', 'true');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = (loadingOwners.get(shell) ?? 1) - 1;
    if (remaining > 0) loadingOwners.set(shell, remaining);
    else {
      loadingOwners.delete(shell);
      shell.removeAttribute('data-v2-blocking-load');
    }
  };
}
