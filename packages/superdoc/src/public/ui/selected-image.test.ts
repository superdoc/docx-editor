import { describe, expect, it, vi } from 'vitest';
import type { SelectionInfo } from '@superdoc/document-api';
import type { SelectionTarget } from './types.js';
import { createSuperDocUI } from './create-super-doc-ui.js';

function imageSource() {
  let value: { readonly sdImageId: string } | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    registerExternalToolbar: vi.fn(() => vi.fn()),
    clear: vi.fn(() => {
      value = null;
      for (const listener of [...listeners]) listener();
    }),
    select: (sdImageId: string) => {
      value = Object.freeze({ sdImageId });
      for (const listener of [...listeners]) listener();
    },
  };
}

function setup() {
  const source = imageSource();
  const point: Extract<SelectionTarget['start'], { kind: 'text' }> = { kind: 'text', blockId: 'paragraph', offset: 1 };
  const target: SelectionTarget = { kind: 'selection', start: point, end: { ...point, offset: 4 } };
  let text: SelectionInfo = {
    empty: true,
    target: null,
    selectionTarget: null,
    activeMarks: [],
    activeCommentIds: [],
    activeChangeIds: [],
    text: '',
  };
  const textListeners = new Set<() => void>();
  const handles = {
    editing: {
      selection: {
        getSnapshot: () => text,
        subscribe: (cb: () => void) => {
          textListeners.add(cb);
          return () => textListeners.delete(cb);
        },
      },
      selectionTargets: { apply: () => ({ ok: true }) },
    },
  };
  const editor = {
    editorVersion: 2,
    imageSelection: source,
    doc: { selection: { current: () => text } },
    host: {
      getHandles: () => handles,
    },
  };
  const events = new Map<string, Set<() => void>>();
  const superdoc = {
    activeEditor: ((): typeof editor | null => editor)(),
    on: (name: string, cb: () => void) => {
      if (!events.has(name)) events.set(name, new Set());
      events.get(name)?.add(cb);
    },
    off: (name: string, cb: () => void) => events.get(name)?.delete(cb),
  };
  const ui = createSuperDocUI({ superdoc });
  return {
    ui,
    source,
    superdoc,
    target,
    emit: (name: string) => {
      for (const cb of [...(events.get(name) ?? [])]) cb();
    },
    selectText: () => {
      text = { ...text, empty: false, selectionTarget: target, text: 'abc' };
      for (const listener of [...textListeners]) listener();
    },
  };
}

describe('public clicked image selection', () => {
  it('normalizes unsupported/empty image selection to null', () => {
    const ui = createSuperDocUI({ superdoc: {} });
    expect(ui.selection.getSnapshot()).toHaveProperty('selectedImage', null);
    ui.destroy();
  });

  it('publishes image switches independently of unchanged collapsed text', () => {
    const { ui, source } = setup();
    const seen: unknown[] = [];
    ui.selection.observe((value) => seen.push(value.selectedImage));
    source.select('inline');
    expect(ui.selection.getSnapshot()).toMatchObject({ empty: true, selectedImage: { sdImageId: 'inline' } });
    expect(ui.selection.capture()).toBeNull();
    source.select('floating');
    expect(seen.at(-1)).toEqual({ sdImageId: 'floating' });
    source.clear();
    expect(seen.at(-1)).toBeNull();
    ui.destroy();
  });

  it('registers before ready, rebinds leases on editor changes and disposes idempotently', () => {
    const { ui, source, superdoc, emit } = setup();
    const editor = superdoc.activeEditor;
    superdoc.activeEditor = null;
    emit('active-editor-change');
    const root = document.createElement('div');
    const release = ui.selection.registerExternalToolbar(root);
    expect(source.registerExternalToolbar).not.toHaveBeenCalled();
    superdoc.activeEditor = editor;
    emit('active-editor-change');
    expect(source.registerExternalToolbar).toHaveBeenCalledWith(root);
    release();
    release();
    expect(source.registerExternalToolbar.mock.results[0].value).toHaveBeenCalledTimes(1);
    ui.destroy();
  });

  it('clears on successful public text apply and preserves text capture/restore receipts', () => {
    const { ui, source, target, selectText, emit } = setup();
    source.select('inline');
    expect(ui.selection.apply(target)).toEqual({ ok: true });
    expect(source.clear).toHaveBeenCalled();
    selectText();
    emit('selection-change');
    const capture = ui.selection.capture();
    expect(capture).toMatchObject({ empty: false, selectionTarget: target });
    if (!capture) throw new Error('Expected a text capture.');
    expect(ui.selection.restore(capture)).toEqual({ ok: true, success: true });
    ui.destroy();
  });

  it('publishes terminal null on UI destruction without clearing another controller target', () => {
    const { ui, source, superdoc } = setup();
    const second = createSuperDocUI({ superdoc });
    const seen: unknown[] = [];
    ui.selection.observe((value) => {
      seen.push(value.selectedImage);
      if (seen.length > 1 && value.selectedImage === null) ui.destroy();
    });
    source.select('inline');
    ui.destroy();
    expect(seen.at(-1)).toBeNull();
    expect(second.selection.getSnapshot().selectedImage).toEqual({ sdImageId: 'inline' });
    second.destroy();
  });
});
