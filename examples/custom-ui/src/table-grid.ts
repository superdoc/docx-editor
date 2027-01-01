import type { SuperDoc } from 'superdoc';
import type { SelectionCapture } from 'superdoc/ui';

export function attachTableGrid(editor: SuperDoc, grid: HTMLElement, status: HTMLElement) {
  const command = editor.ui.commands.get('table-insert');
  const selection = editor.ui.selection;
  const buttons = Array.from(grid.querySelectorAll<HTMLButtonElement>('button[data-rows][data-cols]'));
  let capture: SelectionCapture | null = null;
  let pending = false;

  function update() {
    const state = command.getState();
    for (const button of buttons) button.disabled = !state.enabled || !state.supported;
    grid.setAttribute('aria-busy', String(pending));
  }

  function rememberSelection() {
    capture = selection.capture();
  }

  function reportFailure(result: unknown) {
    const failure = typeof result === 'object' && result !== null && 'failure' in result ? result.failure : null;
    const message = typeof failure === 'object' && failure !== null && 'message' in failure ? String(failure.message) : '';
    status.textContent = message === 'anchor-in-table'
      ? 'Move the cursor outside the table to insert another table.'
      : 'The table could not be inserted here.';
  }

  async function insert(button: HTMLButtonElement) {
    if (pending) return;
    const rows = Number(button.dataset.rows);
    const cols = Number(button.dataset.cols);
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1) return;
    const held = capture;
    capture = null;
    if (held && !selection.restore(held).success) {
      status.textContent = 'Could not restore the insertion point.';
      return;
    }

    pending = true;
    update();
    try {
      const result = await command.executeAsync({ rows, cols });
      const inserted = typeof result === 'boolean' ? result : result.success;
      if (inserted) status.textContent = `Inserted ${rows} × ${cols} table.`;
      else reportFailure(result);
    } finally {
      pending = false;
      update();
    }
  }

  const cleanups = buttons.map((button) => {
    const onPointerDown = (event: PointerEvent) => {
      rememberSelection();
      event.preventDefault();
    };
    const onClick = () => void insert(button);
    button.addEventListener('pointerdown', onPointerDown);
    button.addEventListener('focus', rememberSelection);
    button.addEventListener('click', onClick);
    return () => {
      button.removeEventListener('pointerdown', onPointerDown);
      button.removeEventListener('focus', rememberSelection);
      button.removeEventListener('click', onClick);
    };
  });
  const stop = command.observe(update);
  update();

  return () => {
    stop();
    cleanups.forEach((cleanup) => cleanup());
  };
}
