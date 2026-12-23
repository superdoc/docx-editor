/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { SuperDoc } from './SuperDoc.js';

const integrationLoad = vi.hoisted(() => vi.fn(() => Promise.resolve()));

const renderer = vi.hoisted(() => {
  let reject!: (error: Error) => void;
  const load = new Promise<never>((_, rejectLoad) => {
    reject = rejectLoad;
  });
  return { reject, requested: vi.fn(() => load) };
});

vi.mock('../SuperDoc.vue', () => ({ default: { render: () => null } }));
vi.mock('./whiteboard/WhiteboardRenderer', () => renderer.requested());
vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: integrationLoad,
}));

const instances: SuperDoc[] = [];

function createEditor(whiteboard?: false | { enabled: boolean }) {
  const selector = document.createElement('div');
  document.body.append(selector);
  const onException = vi.fn();
  const editor = new SuperDoc({
    selector,
    document: new File(
      [readFileSync(resolve(import.meta.dirname, '../../../../shared/common/data/blank.docx'))],
      'blank.docx',
      {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
    ),
    modules: { whiteboard },
    telemetry: { enabled: false },
    onException,
  });
  instances.push(editor);
  return { editor, selector, onException };
}

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
});

it('keeps the board API available without requesting the renderer for unused boards', async () => {
  for (const config of [undefined, false] as const) {
    const { editor } = createEditor(config);
    await vi.waitFor(() => expect(editor.whiteboard).toBeTruthy());
    editor.whiteboard?.setPageSize(0, { width: 20, height: 20 });
    expect(editor.whiteboard?.getPage(0)).toBeDefined();
    expect(renderer.requested).not.toHaveBeenCalled();
  }
});

it('waits for read-only and interactive boards, reports import failure and respects teardown', async () => {
  let finishIntegration!: () => void;
  integrationLoad.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finishIntegration = resolve;
    }),
  );
  const readOnly = createEditor({ enabled: false });
  const onInit = vi.fn();
  readOnly.editor.on('whiteboard:init', onInit);
  await vi.waitFor(() => expect(renderer.requested).toHaveBeenCalled());
  expect(readOnly.editor.whiteboard).toBeNull();
  finishIntegration();
  const interactive = createEditor({ enabled: true });
  await vi.waitFor(() => expect(interactive.selector.childNodes).toHaveLength(1));
  interactive.editor.destroy();
  instances.pop();
  renderer.reject(new Error('offline'));
  await vi.waitFor(() => {
    expect(readOnly.onException).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'whiteboard-renderer-unavailable' }),
    );
    expect(readOnly.selector.querySelector('[data-v-app]')).toBeTruthy();
  });
  expect(onInit).toHaveBeenCalledTimes(1);
  const board = readOnly.editor.whiteboard;
  if (!board) throw new Error('Whiteboard data must remain available after a renderer failure');
  const text = [{ id: 'note', xN: 0.2, yN: 0.3, content: 'Saved annotation' }];
  board.setWhiteboardData({ pages: { 0: { text } } });
  expect(board.getWhiteboardData().pages[0]?.text).toEqual(text);
  await expect(board.getPage(0)?.mount(document.createElement('div'))).rejects.toThrow();
  expect(board.getWhiteboardData().pages[0]?.text).toEqual(text);
  expect(interactive.onException).not.toHaveBeenCalled();
  expect(interactive.editor.listenerCount('exception')).toBe(0);
  expect(interactive.selector.childNodes).toHaveLength(0);
});
