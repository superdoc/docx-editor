import type { SuperDoc } from 'superdoc';
import type { CommandExecutionResult, FontSizeOption, SelectionCapture } from 'superdoc/ui';

function syncOptions(select: HTMLSelectElement, options: readonly FontSizeOption[], value: unknown): void {
  const selected = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const choices = selected && !options.some((option) => option.value === selected)
    ? [{ value: selected, label: selected }, ...options]
    : options;
  const mixed = document.createElement('option');
  mixed.value = '';
  mixed.textContent = 'Mixed';
  mixed.disabled = true;
  select.replaceChildren(
    mixed,
    ...choices.map(({ value: optionValue, label }) => {
      const option = document.createElement('option');
      option.value = optionValue;
      option.textContent = label;
      return option;
    }),
  );
  select.value = selected;
}

function report(result: CommandExecutionResult, status: HTMLElement): void {
  status.textContent = result === false
    ? 'Font size is unavailable.'
    : typeof result === 'object' && !result.success
      ? result.failure.message
      : 'Font size updated.';
}

function sameTextTargetAddress(left: unknown, right: unknown): boolean {
  if (!left || typeof left !== 'object' || !right || typeof right !== 'object') return false;
  const leftRecord = left as { kind?: unknown; start?: { kind?: unknown; blockId?: unknown; offset?: unknown }; end?: { kind?: unknown; blockId?: unknown; offset?: unknown } };
  const rightRecord = right as { kind?: unknown; start?: { kind?: unknown; blockId?: unknown; offset?: unknown }; end?: { kind?: unknown; blockId?: unknown; offset?: unknown } };
  return leftRecord.kind === 'selection' && rightRecord.kind === 'selection'
    && leftRecord.start?.kind === 'text' && rightRecord.start?.kind === 'text'
    && leftRecord.end?.kind === 'text' && rightRecord.end?.kind === 'text'
    && leftRecord.start.blockId === rightRecord.start.blockId
    && leftRecord.start.offset === rightRecord.start.offset
    && leftRecord.end.blockId === rightRecord.end.blockId
    && leftRecord.end.offset === rightRecord.end.offset;
}

async function captureStillAddressesCurrentDocument(editor: SuperDoc, capture: SelectionCapture): Promise<boolean> {
  const target = capture.selectionTarget;
  const firstSegment = capture.target?.segments?.[0];
  if (!target || target.kind !== 'selection') return true;
  const doc = editor.activeEditor?.doc as { query?: { match?: (input: unknown) => unknown } } | undefined;
  const selectionApi = editor.activeEditor?.doc?.selection as { current?: (input?: unknown) => unknown } | undefined;
  const capturedState = (target as { captureState?: unknown }).captureState ?? capture.target?.captureState;
  if (typeof capturedState === 'string' && typeof selectionApi?.current === 'function') {
    try {
      const current = await Promise.resolve(selectionApi.current({ includeText: true })) as { selectionTarget?: { captureState?: unknown }; target?: { captureState?: unknown } } | null;
      const currentTarget = current?.selectionTarget ?? current?.target;
      if (typeof currentTarget?.captureState === 'string') return currentTarget.captureState === capturedState;
    } catch {
      return false;
    }
  }
  if (!firstSegment || capture.target?.segments.length !== 1) return false;
  const query = doc?.query;
  const match = query?.match;
  if (typeof match !== 'function' || !query || !capture.quotedText) return false;
  try {
    const result = await Promise.resolve(match.call(query, {
      select: { type: 'text', pattern: capture.quotedText, mode: 'contains', caseSensitive: true },
      within: {
        kind: 'block',
        nodeType: 'paragraph',
        nodeId: firstSegment.blockId,
        ...(capture.target?.story ? { story: capture.target.story } : {}),
      },
      require: 'any',
    })) as { items?: Array<{ target?: unknown }> };
    return result.items?.some((item) => sameTextTargetAddress(item.target, target)) === true;
  } catch {
    return false;
  }
}

export function attachFontSize(editor: SuperDoc, select: HTMLSelectElement, status: HTMLElement): () => void {
  const command = editor.ui.commands.get('font-size');
  let pending = false;
  let capturedSelection: SelectionCapture | null = null;

  const render = () => {
    const state = command.getState();
    syncOptions(select, editor.ui.fonts.getSnapshot().sizeOptions, state.value);
    select.disabled = pending || !state.enabled;
  };

  const onChange = async () => {
    if (pending) return;
    const value = select.value;
    if (capturedSelection) {
      const capture = capturedSelection;
      capturedSelection = null;
      if (!(await captureStillAddressesCurrentDocument(editor, capture))) {
        status.textContent = 'Could not restore the selected text: the document changed.';
        render();
        return;
      }
      const restored = editor.ui.selection.restore(capture);
      if (!restored.success) {
        status.textContent = `Could not restore the selected text${restored.reason ? `: ${restored.reason}` : '.'}`;
        render();
        return;
      }
    }
    pending = true;
    render();
    try {
      report(await command.executeAsync(value), status);
    } finally {
      pending = false;
      render();
    }
  };

  const stopCommand = command.observe(render);
  const stopFonts = editor.ui.fonts.observe(render);
  const preserveSelection = () => {
    capturedSelection = editor.ui.selection.capture();
  };
  select.addEventListener('pointerdown', preserveSelection);
  select.addEventListener('focus', preserveSelection);
  select.addEventListener('change', onChange);
  render();

  return () => {
    stopCommand();
    stopFonts();
    select.removeEventListener('pointerdown', preserveSelection);
    select.removeEventListener('focus', preserveSelection);
    select.removeEventListener('change', onChange);
  };
}
