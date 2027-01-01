import { describe, expect, it, vi } from 'vite-plus/test';
import { computed, shallowReactive } from 'vue';
import { EditorRuntimeRegistry } from './editor-runtime-registry.js';
import { createFakeV2Runtime } from './conformance/fake-v2-runtime.js';

describe('EditorRuntimeRegistry  -  Vue computed projection reactivity', () => {
  it('a computed reading host.activeEditor re-fires after a registry-driven projection assignment', () => {
    const host = shallowReactive<{ activeEditor: unknown }>({ activeEditor: null });
    const registry = new EditorRuntimeRegistry();

    registry.subscribe((change) => {
      if (change.legacyEditorProjection) host.activeEditor = change.legacyEditorProjection;
    });

    const evaluations = vi.fn();
    const activeEditorRef = computed(() => {
      evaluations();
      return host.activeEditor;
    });

    expect(activeEditorRef.value).toBeNull();
    expect(evaluations).toHaveBeenCalledTimes(1);

    const v2 = createFakeV2Runtime({ id: 'v2-a' });
    registry.register(v2);
    registry.setActive('v2-a', 'focus');

    expect(activeEditorRef.value).toMatchObject({ editorVersion: 2, documentId: 'doc-v2' });
    expect(evaluations).toHaveBeenCalledTimes(2);
  });

  it('the computed does NOT re-fire when active selection is idempotent (no redundant projection)', () => {
    const host = shallowReactive<{ activeEditor: unknown }>({ activeEditor: null });
    const registry = new EditorRuntimeRegistry();
    registry.subscribe((change) => {
      if (change.legacyEditorProjection) host.activeEditor = change.legacyEditorProjection;
    });

    const evaluations = vi.fn();
    const activeEditorRef = computed(() => {
      evaluations();
      return host.activeEditor;
    });
    registry.register(createFakeV2Runtime({ id: 'v2-a' }));

    registry.setActive('v2-a', 'focus');
    expect(activeEditorRef.value).toMatchObject({ editorVersion: 2, documentId: 'doc-v2' });
    const callsAfterFirst = evaluations.mock.calls.length;

    registry.setActive('v2-a', 'focus-again');
    expect(activeEditorRef.value).toMatchObject({ editorVersion: 2, documentId: 'doc-v2' });
    expect(evaluations).toHaveBeenCalledTimes(callsAfterFirst);
  });
});
