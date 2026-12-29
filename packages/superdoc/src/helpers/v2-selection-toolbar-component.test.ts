import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { defineComponent, h, nextTick } from 'vue';
import { EventEmitter } from 'eventemitter3';
import { DOCX } from '@superdoc/common';
import { useSuperdocStore } from '../stores/superdoc-store.js';
import { useCommentsStore } from '../stores/comments-store.js';
import { createSuperDocUI } from '../public/ui/create-super-doc-ui.js';
import { normalizeUiConfig } from '../core/config/normalize-ui-config.js';
import SuperDoc from '../SuperDoc.vue';
import { fixedCommentsLayout } from '../test-support/comments-layout.js';
import { makeV2CommentsAdapter } from '../test-support/v2-review-adapters.js';

vi.mock('@superdoc/v2-browser-shell/vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    V2SuperEditor: defineComponent({ setup: () => () => h('div') }),
    Ruler: defineComponent({ setup: () => () => h('div') }),
  };
});

vi.mock('../core/v2-integration/v2-integration.js', async (importOriginal) => {
  const actual = await importOriginal();
  const { createSuperDocV2Integration } = await import('@superdoc/v2-browser-shell/superdoc');
  return {
    ...actual,
    createDefaultV2Integration: () => ({
      ...createSuperDocV2Integration(),
      EditorComponent: defineComponent({
        name: 'V2SelectionToolbarFixture',
        emits: ['v2-render', 'v2-selection-changed'],
        setup: () => () => h('div'),
      }),
    }),
  };
});

const mounted = [];
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
  vi.unstubAllGlobals();
});

async function mountShell() {
  const frames = new Map();
  let frameId = 0;
  vi.stubGlobal('requestAnimationFrame', (callback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id) => frames.delete(id));

  const pinia = createPinia();
  const store = useSuperdocStore(pinia);
  const comments = useCommentsStore(pinia);
  store.documents = [{ id: 'doc-a', type: DOCX, data: new Uint8Array(), editorMountNonce: 0 }];
  const config = { modules: { comments: {} }, ui: { comments: {} }, documentMode: 'editing' };
  const uiConfig = normalizeUiConfig(config);
  Object.assign(store.modules, config.modules);
  const superdoc = Object.assign(new EventEmitter(), {
    config,
    ...fixedCommentsLayout(),
    uiConfig,
    activeEditor: { editorVersion: 2, documentId: 'doc-a', options: { documentId: 'doc-a' } },
    user: { name: 'Fixture author' },
    users: [],
    colors: [],
    broadcastSidebarToggle() {},
  });
  const wrapper = mount(SuperDoc, {
    global: {
      plugins: [pinia],
      config: { globalProperties: { $superdoc: superdoc } },
      stubs: { SurfaceHost: true, FloatingComments: true, CommentDialog: true },
    },
  });
  mounted.push(wrapper);
  await flushPromises();
  superdoc.emit('active-editor-change');
  await nextTick();

  const layers = wrapper.find('.superdoc__layers').element;
  layers.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
  const anchor = document.createElement('span');
  anchor.dataset.layoutFragmentId = 'checkbox-fragment';
  anchor.getBoundingClientRect = () => new DOMRect(100, 200, 24, 24);
  anchor.getClientRects = () => [anchor.getBoundingClientRect()];
  const mountContainer = document.createElement('div');
  mountContainer.append(anchor);
  const editor = wrapper.findComponent({ name: 'V2SelectionToolbarFixture' });

  const flushFrames = async () => {
    for (const [id, callback] of [...frames]) {
      frames.delete(id);
      callback(0);
    }
    await nextTick();
    await flushPromises();
  };
  const syncSelection = async (hasRangeSelection) => {
    editor.vm.$emit('v2-selection-changed', {
      hasRangeSelection,
      snapshot: hasRangeSelection
        ? {
            anchor: { fragmentId: 'checkbox-fragment', blockOffset: 0 },
            focus: { fragmentId: 'checkbox-fragment', blockOffset: 1 },
          }
        : null,
    });
    await flushFrames();
  };

  editor.vm.$emit('v2-render', { epoch: 1, mountContainer });
  await flushFrames();
  return { anchor, comments, frames, mountContainer, store, superdoc, syncSelection, wrapper };
}

const openFromFloatingTool = async (wrapper) => {
  await wrapper.find('.superdoc__tools .tools-item[data-id="is-tool"]').trigger('mousedown');
  return null;
};

const openFromPublicApi = async (_wrapper, superdoc) => {
  const ui = createSuperDocUI({ superdoc });
  superdoc.ui = ui;
  try {
    return await ui.comments.openComposer();
  } finally {
    ui.destroy();
  }
};

describe('V2 floating comment action selection continuity', () => {
  it.each([
    [true, 'the floating tool', openFromFloatingTool, null],
    [false, 'the floating tool', openFromFloatingTool, null],
    [true, 'ui.comments.openComposer', openFromPublicApi, { ok: true }],
    [false, 'ui.comments.openComposer', openFromPublicApi, { ok: false, reason: 'range-selection-required' }],
  ])(
    'flushes the latest native viewing range before comment capture and honors admission %s from %s',
    async (admitted, _route, openComposer, expectedResult) => {
      const { anchor, comments, frames, mountContainer, superdoc, syncSelection, wrapper } = await mountShell();
      const order = [];
      const target = {
        kind: 'selection',
        start: { kind: 'text', blockId: 'b1', offset: 0 },
        end: { kind: 'text', blockId: 'b1', offset: 4 },
      };
      const applyDomSelection = vi.fn((selection) => {
        expect(selection.toString()).toBe('need');
        order.push('apply-native');
        return { ok: admitted, mode: 'range' };
      });
      superdoc.config.documentMode = 'viewing';
      superdoc.activeEditor.host = {
        getHandles: () => ({
          selection: {
            applyDomSelection,
            getSnapshot: () => ({
              anchor: { fragmentId: 'checkbox-fragment', blockOffset: 0 },
              focus: { fragmentId: 'checkbox-fragment', blockOffset: 1 },
            }),
            toSelectionTarget: () => ({ kind: 'ok', mode: 'range', target }),
          },
        }),
      };
      superdoc.activeEditor.v2Comments = makeV2CommentsAdapter({
        documentId: 'doc-a',
        getCapabilityState: () => ({ canWrite: true }),
        captureCurrentSelection: vi.fn(async () => {
          order.push('capture');
          return { ok: true, target };
        }),
      });
      document.body.append(wrapper.element);
      wrapper.element.append(mountContainer);
      anchor.textContent = 'need';
      try {
        await syncSelection(true);
        const range = document.createRange();
        range.selectNodeContents(anchor);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
        expect(frames.size).toBeGreaterThan(0);
        const result = await openComposer(wrapper, superdoc);
        await flushPromises();
        expect(result).toEqual(expectedResult);
        expect(order.slice(0, 2)).toEqual(admitted ? ['apply-native', 'capture'] : ['apply-native']);
        expect(superdoc.activeEditor.v2Comments.captureCurrentSelection).toHaveBeenCalledTimes(admitted ? 1 : 0);
        expect(Boolean(comments.pendingComment)).toBe(admitted);
        expect(wrapper.find('.superdoc__tools .tools-item[data-id="is-tool"]').exists()).toBe(false);
      } finally {
        window.getSelection().removeAllRanges();
        wrapper.element.remove();
      }
    },
  );

  it('keeps the comment action mounted through a checkbox repaint with no painted geometry, then clears it when the host range ends', async () => {
    const { anchor, store, syncSelection, wrapper } = await mountShell();

    await syncSelection(true);
    expect(store.activeSelection).toMatchObject({
      documentId: 'doc-a',
      source: 'document-editor',
    });
    expect(wrapper.find('.superdoc__tools .tools-item[data-id="is-tool"]').exists()).toBe(true);

    anchor.remove();
    await syncSelection(true);
    expect(store.activeSelection).toMatchObject({
      documentId: 'doc-a',
      source: 'document-editor',
    });
    expect(wrapper.find('.superdoc__tools .tools-item[data-id="is-tool"]').exists()).toBe(true);

    await syncSelection(false);
    expect(store.activeSelection).toBeNull();
    expect(wrapper.find('.superdoc__tools .tools-item[data-id="is-tool"]').exists()).toBe(false);
  });
});

describe('ui.comments.closeComposer', () => {
  it('cancels an openComposer that is still capturing the selection', async () => {
    const { comments, superdoc } = await mountShell();
    let finishCapture;
    superdoc.activeEditor.v2Comments = makeV2CommentsAdapter({
      documentId: 'doc-a',
      getCapabilityState: () => ({ canWrite: true }),
      captureCurrentSelection: vi.fn(
        () =>
          new Promise((resolve) => {
            finishCapture = resolve;
          }),
      ),
    });
    const ui = createSuperDocUI({ superdoc });
    try {
      const opening = ui.comments.openComposer();
      await flushPromises();
      expect(superdoc.activeEditor.v2Comments.captureCurrentSelection).toHaveBeenCalledTimes(1);
      ui.comments.closeComposer();
      finishCapture({
        ok: true,
        target: { kind: 'text', segments: [{ blockId: 'b1', range: { start: 0, end: 4 } }] },
      });
      expect(await opening).toEqual({ ok: false, reason: 'operation-unavailable' });
      expect(comments.pendingComment).toBeNull();
    } finally {
      ui.destroy();
    }
  });

  it('leaves an unrelated reply draft alone when no composer is open', async () => {
    const { comments, superdoc } = await mountShell();
    comments.currentCommentText = 'reply draft';
    const ui = createSuperDocUI({ superdoc });
    try {
      ui.comments.closeComposer();
      expect(comments.currentCommentText).toBe('reply draft');
    } finally {
      ui.destroy();
    }
  });
});
