import type { SuperDocUI, SelectionCapture, SelectionSlice, SuperDocUIReason } from './ui/types.js';
import { SUPERDOC_UI_REASONS } from './ui/reasons.js';
import { selectionCellParagraphScope } from './ui/selection-targets.js';

/**
 * The smallest DOM-free editor-to-UI contract.
 *
 * An application owns markup, focus chrome, layout, and styling. An adapter
 * owns document semantics and implements this contract. The contract deliberately
 * contains no HTMLElement, framework, or built-in component surface.
 */

export type EditorUIJsonPrimitive = string | number | boolean | null;
export type EditorUIJsonValue = EditorUIJsonPrimitive | EditorUIJsonValue[] | { [key: string]: EditorUIJsonValue };

export type EditorUILifecycleState = 'not-ready' | 'ready' | 'failed' | 'disposed';

/** Stable reasons an application may branch on. Message text stays adapter-owned. */
export type EditorUIReason = SuperDocUIReason | 'selection-invalidated' | 'disposed';

/** A command's current support and availability. */
export interface EditorUICommandState {
  readonly supported: boolean;
  readonly enabled: boolean;
  readonly active?: boolean;
  readonly reason?: EditorUIReason;
}

/** Capabilities are static support plus the current dispatch posture. */
export interface EditorUICapabilities {
  readonly lifecycle: { readonly canDispose: boolean };
  readonly selection: { readonly canCapture: boolean; readonly canRestore: boolean };
  readonly commands: { readonly canDispatch: boolean; readonly supported: readonly string[] };
}

export interface EditorUISnapshot {
  readonly state: EditorUILifecycleState;
  readonly capabilities: EditorUICapabilities;
}

export interface EditorUISelectionSnapshot {
  readonly empty: boolean;
  readonly text: string;
}

/**
 * An adapter-owned selection token. Applications may store and pass it back,
 * but must not construct it or infer a document location from its fields.
 */
export interface EditorUISelectionCapture {
  /** An opaque token. Applications must store and return it unchanged. */
  readonly token: string;
}

export type EditorUISelectionRestoreResult =
  | { readonly status: 'restored' }
  | { readonly status: 'rejected'; readonly reason: EditorUIReason; readonly detail?: string };

export type EditorUICommandOutcome =
  | { readonly status: 'committed'; readonly receipt?: EditorUIJsonValue }
  | { readonly status: 'accepted' }
  | { readonly status: 'accepted-noop'; readonly reason: 'accepted-noop' }
  | { readonly status: 'receipt-failure'; readonly failure?: EditorUIJsonValue }
  | { readonly status: 'rejected'; readonly reason: EditorUIReason; readonly detail?: string };

export type EditorUIEvent =
  | { readonly type: 'snapshot'; readonly snapshot: EditorUISnapshot }
  | { readonly type: 'selection'; readonly selection: EditorUISelectionSnapshot | null }
  | { readonly type: 'disposed' };

export type EditorUIListener = (event: EditorUIEvent) => void;

/** The adapter-side implementation. It is intentionally framework-neutral. */
export interface EditorUIAdapter {
  getSnapshot(): EditorUISnapshot;
  getSelection(): EditorUISelectionSnapshot | null;
  captureSelection(): EditorUISelectionCapture | null;
  restoreSelection(capture: EditorUISelectionCapture): Promise<EditorUISelectionRestoreResult>;
  getCommandState(id: string): EditorUICommandState;
  execute(id: string, payload?: EditorUIJsonValue): Promise<EditorUICommandOutcome>;
  subscribe(listener: EditorUIListener): () => void;
  dispose(): void | Promise<void>;
}

export interface EditorUICommandHandle {
  readonly id: string;
  getState(): EditorUICommandState;
  execute(payload?: EditorUIJsonValue): Promise<EditorUICommandOutcome>;
}

export interface EditorUIContract {
  getSnapshot(): EditorUISnapshot;
  getSelection(): EditorUISelectionSnapshot | null;
  captureSelection(): EditorUISelectionCapture | null;
  restoreSelection(capture: EditorUISelectionCapture): Promise<EditorUISelectionRestoreResult>;
  getCommand(id: string): EditorUICommandHandle;
  subscribe(listener: EditorUIListener): () => void;
  dispose(): Promise<void>;
}

const DISPOSED_CAPABILITIES: EditorUICapabilities = {
  lifecycle: { canDispose: false },
  selection: { canCapture: false, canRestore: false },
  commands: { canDispatch: false, supported: [] },
};

function disposedSnapshot(): EditorUISnapshot {
  return { state: 'disposed', capabilities: DISPOSED_CAPABILITIES };
}

function disposedCommandState(): EditorUICommandState {
  return { supported: false, enabled: false, reason: 'disposed' };
}

function createAdapterContract(adapter: EditorUIAdapter): EditorUIContract {
  let disposed = false;
  const listeners = new Set<EditorUIListener>();
  const commandHandles = new Map<string, EditorUICommandHandle>();
  const detachAdapter = adapter.subscribe((event) => {
    if (disposed) return;
    for (const listener of [...listeners]) listener(event);
  });

  const getSnapshot = (): EditorUISnapshot => (disposed ? disposedSnapshot() : adapter.getSnapshot());

  const getCommand = (id: string): EditorUICommandHandle => {
    const existing = commandHandles.get(id);
    if (existing) return existing;
    const handle: EditorUICommandHandle = {
      id,
      getState: () => (disposed ? disposedCommandState() : adapter.getCommandState(id)),
      execute: async (payload) => {
        if (disposed) return { status: 'rejected', reason: 'disposed' };
        try {
          return await adapter.execute(id, payload);
        } catch (error) {
          return {
            status: 'rejected',
            reason: 'operation-unavailable',
            detail: error instanceof Error ? error.message : String(error),
          };
        }
      },
    };
    commandHandles.set(id, handle);
    return handle;
  };

  return {
    getSnapshot,
    getSelection: () => (disposed ? null : adapter.getSelection()),
    captureSelection: () => (disposed ? null : adapter.captureSelection()),
    restoreSelection: async (capture) => {
      if (disposed) return { status: 'rejected', reason: 'disposed' };
      try {
        return await adapter.restoreSelection(capture);
      } catch (error) {
        return {
          status: 'rejected',
          reason: 'operation-unavailable',
          detail: error instanceof Error ? error.message : String(error),
        };
      }
    },
    getCommand,
    subscribe: (listener) => {
      if (disposed) {
        listener({ type: 'snapshot', snapshot: disposedSnapshot() });
        listener({ type: 'disposed' });
        return () => {};
      }
      listeners.add(listener);
      listener({ type: 'snapshot', snapshot: adapter.getSnapshot() });
      return () => listeners.delete(listener);
    },
    dispose: async () => {
      if (disposed) return;
      disposed = true;
      detachAdapter();
      await adapter.dispose();
      for (const listener of [...listeners]) listener({ type: 'disposed' });
      listeners.clear();
    },
  };
}

function stableReason(value: unknown): EditorUIReason {
  return isEditorUIReason(value) ? value : 'operation-unavailable';
}

function isEditorUIReason(value: unknown): value is EditorUIReason {
  return (
    typeof value === 'string' &&
    (value === 'selection-invalidated' ||
      value === 'disposed' ||
      Object.values(SUPERDOC_UI_REASONS).some((reason) => reason === value))
  );
}

function toJsonValue(value: unknown): EditorUIJsonValue | undefined {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toJsonValue(item) ?? null);
  }
  if (typeof value === 'object' && value !== null) {
    const result: { [key: string]: EditorUIJsonValue } = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) continue;
      const converted = toJsonValue(item);
      if (converted === undefined) return undefined;
      result[key] = converted;
    }
    return result;
  }
  return undefined;
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

function withoutCaptureState(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutCaptureState);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'captureState')
      .map(([key, item]) => [key, withoutCaptureState(item)]),
  );
}

function selectionStart(selection: SelectionSlice): unknown {
  const start = selection.selectionTarget?.start;
  if (start) return start.kind === 'text' ? [start.blockId, start.offset] : start;
  const segment = selection.target?.segments[0];
  return segment ? [segment.blockId, segment.range.start] : null;
}

function startsAtSamePoint(left: SelectionSlice, right: SelectionSlice): boolean {
  const start = selectionStart(left);
  return start !== null && sameJsonValue(start, selectionStart(right));
}

let adapterSequence = 0;

type EditorUIController = Pick<SuperDocUI, 'state' | 'selection' | 'commands' | 'select'> & {
  readonly document?: Pick<SuperDocUI['document'], 'onChange'> & {
    readonly onReplacement?: (listener: () => void) => () => void;
  };
};

type EditorUIControllerOptions = { readonly destroy?: () => void | Promise<void> };

function createBrowserAdapter(ui: EditorUIController, options: EditorUIControllerOptions): EditorUIAdapter {
  const captures = new Map<
    string,
    { readonly selection: SelectionCapture; readonly documentEpoch: string | number | null }
  >();
  let captureSequence = 0;
  const adapterId = `superdoc-ui-${++adapterSequence}`;
  let documentEpoch: string | number | null = null;
  let disposed = false;
  const pendingRestores = new Set<() => void>();
  const adapter: EditorUIAdapter = {
    getSnapshot: () => ({
      state: ui.state.ready ? 'ready' : 'not-ready',
      capabilities: {
        lifecycle: { canDispose: Boolean(options.destroy) },
        selection: { canCapture: ui.state.ready, canRestore: ui.state.ready },
        commands: {
          canDispatch: ui.state.ready,
          supported: Object.keys(ui.state.toolbar.commands).filter((id) => ui.state.toolbar.commands[id]?.supported),
        },
      },
    }),
    getSelection: () => {
      const selection = ui.selection.getSnapshot();
      return { empty: selection.empty, text: selection.quotedText };
    },
    captureSelection: () => {
      const capture = ui.selection.capture();
      if (!capture) return null;
      const token = `${adapterId}-${captureSequence++}`;
      captures.set(token, { selection: capture, documentEpoch });
      return { token };
    },
    restoreSelection: async (capture) => {
      const stored = captures.get(capture.token);
      if (!stored || stored.documentEpoch !== documentEpoch)
        return { status: 'rejected', reason: 'selection-invalidated' };
      const previousSnapshot = ui.selection.getSnapshot();
      const previous =
        ui.selection.capture() ??
        (previousSnapshot.empty && (previousSnapshot.target || previousSnapshot.selectionTarget)
          ? { ...previousSnapshot, capturedAt: Date.now() }
          : null);
      const result = ui.selection.restore(stored.selection);
      if (!result.success) return { status: 'rejected', reason: stableReason(result.reason) };
      const capturedCells = selectionCellParagraphScope({ ...stored.selection, status: 'ready' });
      const isSettled = (snapshot: ReturnType<typeof ui.selection.getSnapshot>) =>
        snapshot.status === 'ready' &&
        !snapshot.empty &&
        sameJsonValue(withoutCaptureState(snapshot.target), withoutCaptureState(stored.selection.target)) &&
        sameJsonValue(
          withoutCaptureState(snapshot.selectionTarget),
          withoutCaptureState(stored.selection.selectionTarget),
        ) &&
        (!capturedCells || sameJsonValue(selectionCellParagraphScope(snapshot), capturedCells));
      let restored = ui.selection.getSnapshot();
      if (!isSettled(restored)) {
        restored = await new Promise<ReturnType<typeof ui.selection.getSnapshot>>((resolve) => {
          let detached = false;
          let detach: (() => void) | undefined;
          const cleanup = () => {
            if (detached) return;
            detached = true;
            clearTimeout(timeout);
            pendingRestores.delete(finish);
            detach?.();
          };
          const finish = () => {
            cleanup();
            resolve(ui.selection.getSnapshot());
          };
          const timeout = setTimeout(finish, 500);
          pendingRestores.add(finish);
          detach = ui.selection.observe((snapshot) => {
            if (!isSettled(snapshot)) return;
            cleanup();
            resolve(snapshot);
          });
          if (detached) detach();
        });
      }
      if (disposed) return { status: 'rejected', reason: 'disposed' };
      if (isSettled(restored) && restored.quotedText === stored.selection.quotedText) return { status: 'restored' };
      if (previous && (isSettled(restored) || startsAtSamePoint(restored, stored.selection))) {
        ui.selection.restore(previous);
      }
      return { status: 'rejected', reason: 'selection-invalidated' };
    },
    getCommandState: (id) => {
      const state = ui.commands.get(id).getState();
      return {
        supported: state.supported,
        enabled: state.enabled,
        ...(typeof state.active === 'boolean' ? { active: state.active } : {}),
        ...(state.reason ? { reason: stableReason(state.reason) } : {}),
      };
    },
    execute: async (id, payload) => {
      const result = await ui.commands.get(id).executeAsync(payload);
      if (result === false) {
        const reason = ui.commands.get(id).getState().reason;
        return { status: 'rejected', reason: reason ? stableReason(reason) : 'operation-unavailable' };
      }
      if (result === true) return { status: 'accepted' };
      if (result.success) return { status: 'committed', receipt: toJsonValue(result) };
      if (result.failure?.code === 'NO_OP') return { status: 'accepted-noop', reason: 'accepted-noop' };
      return { status: 'receipt-failure', failure: toJsonValue(result.failure) };
    },
    subscribe: (listener) => {
      const detachState = ui
        .select((state) => state)
        .subscribe(() => {
          listener({ type: 'snapshot', snapshot: adapter.getSnapshot() });
        });
      const detachSelection = ui.selection.observe((selection) => {
        listener({ type: 'selection', selection: { empty: selection.empty, text: selection.quotedText } });
      });
      const detachDocument = ui.document?.onChange((change) => {
        if (change && typeof change === 'object' && 'documentEpoch' in change) {
          const nextEpoch = change.documentEpoch;
          if (typeof nextEpoch === 'string' && nextEpoch.length > 0) {
            if (documentEpoch !== null && nextEpoch !== documentEpoch) captures.clear();
            if (documentEpoch === null) {
              for (const [token, stored] of captures) captures.set(token, { ...stored, documentEpoch: nextEpoch });
            }
            documentEpoch = nextEpoch;
          }
        }
        listener({ type: 'snapshot', snapshot: adapter.getSnapshot() });
      });
      const detachReplacement = ui.document?.onReplacement?.(() => {
        captures.clear();
        documentEpoch = null;
      });
      return () => {
        detachState();
        detachSelection();
        detachDocument?.();
        detachReplacement?.();
      };
    },
    dispose: async () => {
      disposed = true;
      for (const finish of [...pendingRestores]) finish();
      await options.destroy?.();
    },
  };
  return adapter;
}

/** Create a contract from a framework-neutral adapter. The contract owns delivery and disposal. */
export function createEditorUIContract(adapter: EditorUIAdapter): EditorUIContract;

/** Create a contract from borrowed `superdoc.ui`. Omit `destroy` for a borrowed controller. */
export function createEditorUIContract(ui: EditorUIController, options?: EditorUIControllerOptions): EditorUIContract;
export function createEditorUIContract(
  source: EditorUIAdapter | EditorUIController,
  options: EditorUIControllerOptions = {},
): EditorUIContract {
  const adapter = 'captureSelection' in source ? source : createBrowserAdapter(source, options);
  return createAdapterContract(adapter);
}
