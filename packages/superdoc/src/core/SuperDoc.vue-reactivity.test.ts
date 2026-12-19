/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { DOCX } from '@superdoc/common';
import { isReactive, reactive, ref } from 'vue';
import { useSuperdocStore } from '../stores/superdoc-store.js';
import { SuperDoc } from '../public/index.js';

const blankDocx = readFileSync(resolve(__dirname, '../../../../shared/common/data/blank.docx'));
const mountedInstances: SuperDoc[] = [];

async function createInstance(): Promise<SuperDoc> {
  const selector = document.createElement('div');
  document.body.append(selector);

  return new Promise<SuperDoc>((resolveReady, rejectReady) => {
    const mounted = new SuperDoc({
      selector,
      document: Uint8Array.from(blankDocx),
      telemetry: { enabled: false },
      onReady: ({ superdoc }) => resolveReady(superdoc),
      onException: (failure) => {
        if ('code' in failure && failure.code === 'v2-integration-unavailable') rejectReady(failure.error);
      },
    });
    mountedInstances.push(mounted);
  });
}

afterEach(() => {
  for (const instance of mountedInstances.splice(0)) {
    if (instance.pinia) Object.assign(instance, { superdocStore: useSuperdocStore(instance.pinia) });
    instance.destroy();
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SuperDoc kept in Vue reactive state reaches its private fields', { timeout: 60_000 }, () => {
  it('is not wrapped by ref() or reactive()', async () => {
    const instance = await createInstance();

    expect(ref(instance).value).toBe(instance);
    expect(reactive({ instance }).instance).toBe(instance);
    expect(isReactive(reactive(instance))).toBe(false);
  });

  it('exports and downloads when the application keeps it in a deep ref', async () => {
    const instance = await createInstance();
    const objectUrl = 'blob:http://localhost:3000/export';
    const createObjectURL = vi.fn(() => objectUrl);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = createObjectURL;
        static revokeObjectURL = revokeObjectURL;
      },
    );
    const editor = {
      editorVersion: 2,
      exportDocx: vi.fn().mockResolvedValue(new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], { type: DOCX })),
    };
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'edited-docx', type: DOCX, getEditor: () => editor }],
    };
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const state = ref<SuperDoc | null>(null);
    state.value = instance;

    const exported = await state.value!.export({ exportedName: 'x', triggerDownload: true });
    expect(exported).toBeInstanceOf(Blob);
    expect(createObjectURL).toHaveBeenCalledWith(exported);
    expect(editor.exportDocx).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith(objectUrl));
  });

  it('subscribes and unsubscribes through a reactive object', async () => {
    const instance = await createInstance();
    const state = reactive({ instance });
    const listener = vi.fn();

    state.instance.on('content-control:active-change', listener);
    state.instance.off('content-control:active-change', listener);
    state.instance.emit('content-control:active-change', { contentControl: null } as never);

    expect(listener).not.toHaveBeenCalled();
    expect(instance.listenerCount('content-control:active-change')).toBe(0);
  });
});
