import { describe, expect, it } from 'vite-plus/test';
import {
  createEditorUIContract,
  type EditorUICommandOutcome,
  type EditorUICommandState,
  type EditorUICapabilities,
  type EditorUIAdapter,
  type EditorUIEvent,
  type EditorUISnapshot,
  type EditorUISelectionCapture,
  type EditorUISelectionRestoreResult,
} from './editor-ui-contract.js';
import { createSuperDocUI } from './ui/create-super-doc-ui.js';
import type { SelectionCapture, SuperDocDocumentChange } from './ui/types.js';

function createAdapter() {
  let revision = 0;
  let disposed = false;
  let executeCalls = 0;
  const listeners = new Set<(event: EditorUIEvent) => void>();
  const selection = { empty: false, text: 'agreement' } as const;
  const capabilities: EditorUICapabilities = {
    lifecycle: { canDispose: true },
    selection: { canCapture: true, canRestore: true },
    commands: { canDispatch: true, supported: ['bold'] },
  };

  const snapshot = (): EditorUISnapshot => ({
    state: disposed ? 'disposed' : 'ready',
    capabilities: disposed
      ? { lifecycle: { canDispose: false }, selection: { canCapture: false, canRestore: false }, commands: { canDispatch: false, supported: [] } }
      : capabilities,
  });

  const adapter: EditorUIAdapter & { invalidateCapture(): void; getExecuteCalls(): number } = {
    getSnapshot: snapshot,
    getSelection: () => (disposed ? null : selection),
    captureSelection: () =>
      disposed ? null : ({ token: `reference-${revision}` } satisfies EditorUISelectionCapture),
    restoreSelection: async (capture): Promise<EditorUISelectionRestoreResult> => {
      if (disposed) return { status: 'rejected', reason: 'disposed' };
      if (capture.token !== `reference-${revision}`) {
        return { status: 'rejected', reason: 'selection-invalidated' };
      }
      return { status: 'restored' };
    },
    getCommandState: (id): EditorUICommandState =>
      id === 'bold'
        ? { supported: true, enabled: !disposed }
        : { supported: false, enabled: false, reason: 'command-unsupported' },
    execute: async (id): Promise<EditorUICommandOutcome> => {
      executeCalls += 1;
      if (disposed) return { status: 'rejected', reason: 'disposed' };
      if (id !== 'bold') return { status: 'rejected', reason: 'command-unsupported' };
      revision += 1;
      return { status: 'committed', receipt: { revision } };
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose: () => {
      disposed = true;
    },
    invalidateCapture: () => {
      revision += 1;
    },
    getExecuteCalls: () => executeCalls,
  };

  return adapter;
}

describe('public editor UI semantic contract', () => {
  it('runs one command through capture and restore without exposing DOM concerns', async () => {
    const adapter = createAdapter();
    const contract = createEditorUIContract(adapter);
    const capture = contract.captureSelection();

    expect(contract.getSnapshot().state).toBe('ready');
    expect(contract.getSelection()).toEqual({ empty: false, text: 'agreement' });
    expect(contract.getCommand('bold').getState()).toEqual({ supported: true, enabled: true });
    expect(capture).not.toBeNull();
    await expect(contract.restoreSelection(capture!)).resolves.toEqual({ status: 'restored' });
    await expect(contract.getCommand('bold').execute()).resolves.toMatchObject({ status: 'committed' });
  });

  it('rejects an invalidated capture before any command write', async () => {
    const adapter = createAdapter();
    const contract = createEditorUIContract(adapter);
    const capture = contract.captureSelection();
    adapter.invalidateCapture();

    await expect(contract.restoreSelection(capture!)).resolves.toEqual({
      status: 'rejected',
      reason: 'selection-invalidated',
    });
    expect(adapter.getExecuteCalls()).toBe(0);
  });

  it('delivers an initial snapshot and stops command work after disposal', async () => {
    const adapter = createAdapter();
    const contract = createEditorUIContract(adapter);
    const events: EditorUIEvent[] = [];
    contract.subscribe((event) => events.push(event));

    await contract.dispose();

    expect(events[0]).toEqual({ type: 'snapshot', snapshot: expect.objectContaining({ state: 'ready' }) });
    expect(events.at(-1)).toEqual({ type: 'disposed' });
    expect(contract.getSnapshot().state).toBe('disposed');
    await expect(contract.getCommand('bold').execute()).resolves.toEqual({ status: 'rejected', reason: 'disposed' });
  });

  it('projects the existing public controller into the semantic slice', async () => {
    let notifyDocumentChange: ((change: SuperDocDocumentChange) => void) | undefined;
    let notifyDocumentReplacement: (() => void) | undefined;
    let currentText = 'agreement';
    let currentTargetId = 'target-1';
    let restoredText = 'agreement';
    let restoredTargetId = 'target-1';
    let notifySelection: ((selection: unknown) => void) | undefined;
    let executeResult: unknown = { success: true, effects: [] };
    let commandReason: string | undefined;
    const selectionCapture = {
      empty: false,
      quotedText: 'agreement',
      text: 'agreement',
      target: { kind: 'text', id: 'target-1' },
      selectionTarget: { kind: 'selection', id: 'target-1' },
      activeMarks: [],
      activeCommentIds: [],
      activeChangeIds: [],
      status: 'ready' as const,
      capturedAt: 1,
    };
    const state = {
      ready: true,
      toolbar: { context: 'editing' as const, commands: { bold: { supported: true, enabled: true, active: false } }, copyFormatActive: false },
    };
    const selection = {
      getSnapshot: () => ({
        ...selectionCapture,
        empty: currentText.length === 0,
        quotedText: currentText,
        text: currentText,
        target: { kind: 'text', id: currentTargetId },
        selectionTarget: { kind: 'selection', id: currentTargetId },
      }),
      current: () => ({
        ...selectionCapture,
        empty: currentText.length === 0,
        text: currentText,
        target: { kind: 'text', id: currentTargetId },
        selectionTarget: { kind: 'selection', id: currentTargetId },
      }),
      capture: () => (currentText.length === 0 ? null : selectionCapture),
      restore: (requested: typeof selectionCapture) => {
        queueMicrotask(() => {
          currentText = requested.quotedText ? restoredText : '';
          currentTargetId = requested.target?.id === 'target-1' ? restoredTargetId : requested.target?.id ?? currentTargetId;
          notifySelection?.(selection.getSnapshot());
        });
        return { success: true, ok: true as const };
      },
      observe: (listener: (selection: unknown) => void) => {
        notifySelection = listener;
        listener(selection.getSnapshot());
        return () => {
          if (notifySelection === listener) notifySelection = undefined;
        };
      },
    };
    const publicUi = {
      state,
      selection,
      commands: {
        get: (id: string) => ({
          getState: () =>
            id === 'bold'
              ? { supported: true, enabled: true, active: false, ...(commandReason ? { reason: commandReason } : {}) }
              : { supported: false, enabled: false, active: false, reason: 'command-unsupported' as const },
          executeAsync: async () => executeResult,
        }),
      },
      select: () => ({
        subscribe: (listener: () => void) => {
          listener();
          return () => {};
        },
      }),
      document: {
        onChange: (listener: (change: SuperDocDocumentChange) => void) => {
          notifyDocumentChange = listener;
          return () => {};
        },
        onReplacement: (listener: () => void) => {
          notifyDocumentReplacement = listener;
          return () => {};
        },
      },
    } as never;
    const contract = createEditorUIContract(publicUi);

    const capture = contract.captureSelection();
    expect(capture).toEqual({ token: expect.any(String) });
    const serializedCapture = JSON.parse(JSON.stringify(capture));
    await expect(contract.getCommand('bold').execute()).resolves.toMatchObject({ status: 'committed' });
    await expect(contract.restoreSelection(contract.captureSelection()!)).resolves.toEqual({ status: 'restored' });
    executeResult = true;
    await expect(contract.getCommand('bold').execute()).resolves.toEqual({ status: 'accepted' });
    executeResult = false;
    commandReason = 'document-readonly';
    await expect(contract.getCommand('bold').execute()).resolves.toEqual({
      status: 'rejected',
      reason: 'document-readonly',
    });
    executeResult = { success: true, effects: undefined };
    commandReason = undefined;
    await expect(contract.getCommand('bold').execute()).resolves.toEqual({
      status: 'committed',
      receipt: { success: true },
    });
    currentText = 'warranty';
    restoredText = 'warranty';
    await expect(contract.restoreSelection(capture!)).resolves.toEqual({
      status: 'rejected',
      reason: 'selection-invalidated',
    });
    restoredText = 'agreement';
    currentText = 'agreement';
    await expect(contract.restoreSelection(serializedCapture)).resolves.toEqual({ status: 'restored' });
    currentText = '';
    restoredText = 'warranty';
    await expect(contract.restoreSelection(capture!)).resolves.toEqual({
      status: 'rejected',
      reason: 'selection-invalidated',
    });
    expect(contract.getSelection()).toEqual({ empty: true, text: '' });
    restoredText = 'agreement';
    currentText = 'agreement';
    currentTargetId = 'other-target';
    await expect(contract.restoreSelection(capture!)).resolves.toEqual({ status: 'restored' });
    currentTargetId = 'target-1';
    executeResult = { success: true, effects: [] };
    notifyDocumentReplacement?.();
    notifyDocumentChange?.({
      documentEpoch: 'document-1',
      seq: 1,
      cause: 'remote',
      changeTag: null,
      txId: null,
      scope: { kind: 'unknown' },
    });
    await expect(contract.restoreSelection(capture!)).resolves.toEqual({
      status: 'rejected',
      reason: 'selection-invalidated',
    });
    const nextCapture = contract.captureSelection();
    notifyDocumentChange?.({
      documentEpoch: 'document-1',
      seq: 1,
      cause: 'remote',
      changeTag: null,
      txId: null,
      scope: { kind: 'unknown' },
    });
    await expect(contract.restoreSelection(nextCapture!)).resolves.toEqual({ status: 'restored' });
    notifyDocumentReplacement?.();
    notifyDocumentChange?.({
      documentEpoch: 'document-2',
      seq: 1,
      cause: 'remote',
      changeTag: null,
      txId: null,
      scope: { kind: 'unknown' },
    });
    await expect(contract.restoreSelection(nextCapture!)).resolves.toEqual({
      status: 'rejected',
      reason: 'selection-invalidated',
    });

    executeResult = true;
    expect(await contract.getCommand('bold').execute()).toEqual({ status: 'accepted' });
    commandReason = 'document-readonly';
    executeResult = false;
    expect(await contract.getCommand('bold').execute()).toEqual({ status: 'rejected', reason: 'document-readonly' });
    commandReason = undefined;
    executeResult = { success: false, failure: { code: 'NO_OP', message: 'Already applied' } };
    expect(await contract.getCommand('bold').execute()).toEqual({ status: 'accepted-noop', reason: 'accepted-noop' });
    executeResult = { success: true, effects: [], optional: undefined };
    expect(await contract.getCommand('bold').execute()).toEqual({ status: 'committed', receipt: { success: true, effects: [] } });
  });

  it('accepts an existing document handle without a replacement listener', async () => {
    const ui = createSuperDocUI({ superdoc: {} });
    const { onReplacement, ...document } = ui.document;
    const wrapper: typeof ui.document = document;
    const original = createEditorUIContract(ui);
    const wrapped = createEditorUIContract({ ...ui, document: wrapper });
    try {
      expect(typeof onReplacement).toBe('function');
      expect(wrapped.getSnapshot()).toEqual(original.getSnapshot());
    } finally {
      await wrapped.dispose();
      await original.dispose();
      ui.destroy();
    }
  });

  it('borrows a real controller, keeps captures to their own contract, and detaches on disposal', async () => {
    let notifyDocumentChange: ((change: SuperDocDocumentChange) => void) | undefined;
    const ui = createSuperDocUI({ superdoc: {} });
    const selection: SelectionCapture = {
      ...ui.selection.getSnapshot(),
      status: 'ready',
      empty: false,
      quotedText: 'agreement',
      target: { kind: 'text', segments: [{ blockId: 'paragraph', range: { start: 0, end: 9 } }] },
      capturedAt: 1,
    };
    ui.selection.capture = () => selection;
    ui.selection.getSnapshot = () => selection;
    ui.selection.restore = (capture) => ({ success: capture === selection, ok: capture === selection });
    ui.document.onChange = (listener) => {
      notifyDocumentChange = listener;
      return () => { notifyDocumentChange = undefined; };
    };
    const contract = createEditorUIContract(ui);
    const otherContract = createEditorUIContract(createSuperDocUI({ superdoc: {} }));

    const capture = contract.captureSelection();
    await expect(contract.restoreSelection(capture!)).resolves.toEqual({ status: 'restored' });
    await expect(otherContract.restoreSelection(capture!)).resolves.toEqual({
      status: 'rejected',
      reason: 'selection-invalidated',
    });
    expect(notifyDocumentChange).toBeDefined();
    await contract.dispose();
    expect(notifyDocumentChange).toBeUndefined();
    await otherContract.dispose();
    ui.destroy();
  });

  const createDelayedSelection = (selection: SelectionCapture) => {
    const ui = createSuperDocUI({ superdoc: {} });
    const restores: SelectionCapture[] = [];
    let updates: SelectionCapture[] = [];
    let current = selection;
    ui.selection.capture = () => current;
    ui.selection.getSnapshot = () => current;
    ui.selection.restore = (requested) => {
      restores.push(requested);
      return { success: true, ok: true };
    };
    ui.selection.observe = (listener) => {
      let active = true;
      listener(current);
      void (async () => {
        for (const update of updates) {
          await Promise.resolve();
          if (!active) return;
          current = update;
          listener(update);
        }
      })();
      return () => { active = false; };
    };
    const contract = createEditorUIContract(ui);
    const capture = contract.captureSelection();
    const restoreThrough = (start: SelectionCapture, next: SelectionCapture[]) => {
      current = start;
      updates = next;
      restores.length = 0;
      return contract.restoreSelection(capture!);
    };
    return { ui, contract, restores, restoreThrough };
  };

  const textSelection = (blockId: string, quotedText: string): SelectionCapture => ({
    status: 'ready',
    empty: false,
    quotedText,
    target: { kind: 'text', segments: [{ blockId, range: { start: 0, end: quotedText.length } }] },
    selectionTarget: null,
    activeMarks: [],
    activeCommentIds: [],
    activeChangeIds: [],
    capturedAt: 1,
  });

  const cellSelection = (nodeId: string, columnIndex: number, quotedText: string): SelectionCapture => ({
    ...textSelection(nodeId, quotedText),
    target: null,
    tableSelection: {
      kind: 'tableCells',
      tableId: 'table',
      type: 'cell',
      selectionMode: 'cells',
      isRectangular: true,
      start: { rowIndex: 0, columnIndex },
      end: { rowIndex: 0, columnIndex },
      cells: [{ nodeId, rowIndex: 0, columnIndex, rowspan: 1, colspan: 1 }],
    },
  });

  it('waits for the restored selection instead of an unrelated or stale update', async () => {
    const selection = textSelection('paragraph', 'agreement');
    const elsewhere = textSelection('other', 'other');
    const { ui, contract, restores, restoreThrough } = createDelayedSelection(selection);

    expect(await restoreThrough({ ...selection, status: 'stale' }, [selection])).toEqual({ status: 'restored' });
    expect(await restoreThrough(elsewhere, [elsewhere, selection])).toEqual({ status: 'restored' });
    expect(await restoreThrough({ ...selection, status: 'stale' }, [{ ...selection, quotedText: 'warranties' }])).toEqual({
      status: 'rejected',
      reason: 'selection-invalidated',
    });
    expect(restores).toEqual([selection, { ...selection, status: 'stale' }]);
    await contract.dispose();
    ui.destroy();
  });

  it('puts the previous selection back only when the failed restore still holds the selection', async () => {
    const selection = textSelection('paragraph', 'agreement');
    const previous = textSelection('other', 'other');
    const { ui, contract, restores, restoreThrough } = createDelayedSelection(selection);
    const rejected = { status: 'rejected', reason: 'selection-invalidated' } as const;

    const shortened = textSelection('paragraph', 'agree');
    const pointer = textSelection('third', 'user choice');
    expect(await restoreThrough(previous, [shortened])).toEqual(rejected);
    expect(restores).toEqual([selection, previous]);
    expect(await restoreThrough(previous, [shortened, pointer])).toEqual(rejected);
    expect(restores).toEqual([selection]);
    await contract.dispose();
    ui.destroy();
  });

  it('waits for the captured table cells when cell selections have no text target', async () => {
    const selection = cellSelection('cell-1', 0, 'Yes');
    const { ui, contract, restoreThrough } = createDelayedSelection(selection);

    expect(await restoreThrough(cellSelection('cell-2', 1, 'No'), [selection])).toEqual({ status: 'restored' });
    expect(await restoreThrough(cellSelection('cell-2', 1, 'Yes'), [{ ...selection, quotedText: 'No' }])).toEqual({
      status: 'rejected',
      reason: 'selection-invalidated',
    });
    await contract.dispose();
    ui.destroy();
  });

  it('stops waiting and leaves the selection alone when disposed during a restore', async () => {
    const selection = textSelection('paragraph', 'agreement');
    const { ui, contract, restores, restoreThrough } = createDelayedSelection(selection);

    const pending = restoreThrough(textSelection('other', 'other'), []);
    await contract.dispose();
    expect(await pending).toEqual({ status: 'rejected', reason: 'disposed' });
    expect(restores).toEqual([selection]);
    ui.destroy();
  });
});
