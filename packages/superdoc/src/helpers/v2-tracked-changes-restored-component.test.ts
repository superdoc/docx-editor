import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { defineComponent, h, nextTick } from 'vue';
import { EventEmitter } from 'eventemitter3';
import { DOCX } from '@superdoc/common';
import { useSuperdocStore } from '../stores/superdoc-store.js';
import { normalizeUiConfig } from '../core/config/normalize-ui-config.js';
import SuperDoc from '../SuperDoc.vue';
import { fixedCommentsLayout } from '../test-support/comments-layout.js';
import { globalPropertiesWith } from '../test-support/global-properties.js';

vi.mock('../core/v2-integration/v2-integration.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../core/v2-integration/v2-integration.js')>();
  return {
    ...actual,
    createDefaultV2Integration: () => ({
      ...actual.createStubV2Integration(),
      EditorComponent: defineComponent({
        name: 'RestoredTrackedChangesFixture',
        emits: ['v2-host-event'],
        setup: () => () => h('div'),
      }),
    }),
  };
});

const mounted: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

async function mountShell() {
  const pinia = createPinia();
  const store = useSuperdocStore(pinia);
  store.documents = [{ id: 'doc-a', type: DOCX, data: new Uint8Array(), editorMountNonce: 0 }] as never;
  const config = { modules: { comments: false }, ui: { comments: false }, documentMode: 'editing' } as const;
  const superdoc = Object.assign(new EventEmitter(), {
    ...fixedCommentsLayout(),
    config,
    uiConfig: normalizeUiConfig(config),
    activeEditor: { editorVersion: 2, documentId: 'doc-a' },
    setActiveEditor: vi.fn(),
    user: { name: 'Fixture author' },
    users: [],
    colors: [],
  });
  const onRestored = vi.fn();
  superdoc.on('tracked-changes:restored', onRestored);
  const wrapper = mount(SuperDoc, {
    global: {
      plugins: [pinia],
      config: { globalProperties: globalPropertiesWith({ $superdoc: superdoc }) },
      stubs: { SurfaceHost: true, FloatingComments: true, CommentDialog: true },
    },
  });
  mounted.push(wrapper);
  await flushPromises();
  superdoc.emit('active-editor-change');
  await nextTick();
  const editor = wrapper.findComponent({ name: 'RestoredTrackedChangesFixture' });
  expect(editor.exists()).toBe(true);
  const hostEvent = async (event: Record<string, unknown>) => {
    editor.vm.$emit('v2-host-event', event);
    await flushPromises();
  };
  return { onRestored, hostEvent };
}

const tracked = (entityId: string) => ({ kind: 'entity', entityType: 'trackedChange', entityId });
const inserted = [tracked('tc-1'), tracked('tc-2')];

describe('SuperDoc tracked-changes:restored', () => {
  it('emits once with the restored ids when a local history step brings tracked changes back', async () => {
    const { onRestored, hostEvent } = await mountShell();
    await hostEvent({
      type: 'mutation:committed',
      origin: 'history',
      direction: 'undo',
      result: { noop: false, inserted, removed: [], history: { txId: 'tx-1', direction: 'undo' } },
    });
    expect(onRestored).toHaveBeenCalledOnce();
    expect(onRestored.mock.calls[0]![0]).toEqual({
      documentId: 'doc-a',
      cause: 'undo',
      changes: [
        { id: 'tc-1', story: { kind: 'story', storyType: 'body' } },
        { id: 'tc-2', story: { kind: 'story', storyType: 'body' } },
      ],
    });
  });

  it('stays silent for commands, typing, remote changes, dry runs, and history that restores nothing', async () => {
    const { onRestored, hostEvent } = await mountShell();
    await hostEvent({
      type: 'mutation:committed',
      origin: 'command',
      cause: 'api',
      receipt: { success: true, inserted },
    });
    await hostEvent({
      type: 'mutation:committed',
      origin: 'command',
      cause: 'user',
      editableCommandKind: 'insert-text',
      receipt: { success: true, inserted },
    });
    await hostEvent({ type: 'collaboration:remote-changed', reviewChanged: true });
    await hostEvent({
      type: 'mutation:committed',
      origin: 'history',
      direction: 'undo',
      dryRun: true,
      result: { noop: false, inserted },
    });
    await hostEvent({
      type: 'mutation:committed',
      origin: 'history',
      direction: 'redo',
      result: { noop: false, inserted: [], removed: inserted },
    });
    await hostEvent({ type: 'history:changed', state: { undoDepth: 0, redoDepth: 1, canUndo: false, canRedo: true } });
    expect(onRestored).not.toHaveBeenCalled();
  });
});
