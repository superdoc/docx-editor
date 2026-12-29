// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vite-plus/test';

type Listener = (payload?: unknown) => void;
type SuperDocConfig = {
  onReady?: Listener;
  onEditorUpdate?: Listener;
};

const instances: FakeSuperDoc[] = [];

class FakeSuperDoc {
  readonly listeners = new Map<string, Listener[]>();
  readonly activeEditor = { editorVersion: 2, doc: { getHtml: () => '<p>hello</p>' } };
  readonly export = vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])]));
  readonly destroy = vi.fn();

  constructor(readonly config: SuperDocConfig) {
    if (config.onEditorUpdate) this.on('editor-update', config.onEditorUpdate);
    instances.push(this);
  }

  on(event: string, listener: Listener): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }

  emit(event: string, payload?: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload);
  }
}

const WEBVIEW_ORIGIN = 'vscode-webview://test';
const postMessage = vi.fn();
const originalWindowOrigin = Object.getOwnPropertyDescriptor(window, 'origin');

function postedTypes(): string[] {
  return postMessage.mock.calls.map(([message]) => message.type);
}

async function openDocument(): Promise<FakeSuperDoc> {
  window.dispatchEvent(
    new window.MessageEvent('message', {
      origin: WEBVIEW_ORIGIN,
      data: { type: 'update', content: { data: [80, 75] } },
    }),
  );
  const superdoc = instances.at(-1);
  if (!superdoc) {
    const messages = postMessage.mock.calls.map(([message]) => message.message).filter(Boolean);
    throw new Error(`webview did not create SuperDoc\n${messages.join('\n')}`);
  }
  return superdoc;
}

async function flushAsyncWork(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('webview autosave', () => {
  beforeAll(async () => {
    document.body.innerHTML = '<div id="superdoc-toolbar"></div><div id="superdoc"></div>';
    Object.defineProperty(window, 'origin', { configurable: true, value: WEBVIEW_ORIGIN });
    vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage }));
    vi.doMock('superdoc', () => ({ SuperDoc: FakeSuperDoc }));
    if (process.versions.bun) {
      vi.doMock('superdoc/style.css', () => ({ default: '' }));
    }
    await import('../webview/main.ts');
  });

  afterAll(() => {
    if (originalWindowOrigin) Object.defineProperty(window, 'origin', originalWindowOrigin);
    else Reflect.deleteProperty(window, 'origin');
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    instances.length = 0;
    postMessage.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves the document after a SuperDoc editor-update', async () => {
    const superdoc = await openDocument();
    superdoc.config.onReady?.();

    superdoc.emit('editor-update', { editor: superdoc.activeEditor, surface: 'body' });
    await vi.advanceTimersByTimeAsync(1000);

    expect(superdoc.export).toHaveBeenCalledWith({ exportType: ['docx'], triggerDownload: false });
    expect(postMessage).toHaveBeenCalledWith({ type: 'update', content: [1, 2, 3] });
  });

  it('saves without triggering a download for Ctrl+S', async () => {
    const superdoc = await openDocument();
    superdoc.config.onReady?.();

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 's', ctrlKey: true }));
    await flushAsyncWork();

    expect(superdoc.export).toHaveBeenCalledTimes(1);
    expect(superdoc.export).toHaveBeenCalledWith({ exportType: ['docx'], triggerDownload: false });
    expect(postMessage).toHaveBeenCalledWith({ type: 'update', content: [1, 2, 3] });
  });

  it('saves without triggering a download for Cmd+S', async () => {
    const superdoc = await openDocument();
    superdoc.config.onReady?.();

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 's', metaKey: true }));
    await flushAsyncWork();

    expect(superdoc.export).toHaveBeenCalledTimes(1);
    expect(superdoc.export).toHaveBeenCalledWith({ exportType: ['docx'], triggerDownload: false });
    expect(postMessage).toHaveBeenCalledWith({ type: 'update', content: [1, 2, 3] });
  });

  it('saves once for a burst of editor-updates', async () => {
    const superdoc = await openDocument();
    superdoc.config.onReady?.();

    for (let edit = 0; edit < 3; edit += 1) {
      superdoc.emit('editor-update', { editor: superdoc.activeEditor, surface: 'body' });
      await vi.advanceTimersByTimeAsync(200);
    }
    await vi.advanceTimersByTimeAsync(1000);

    expect(superdoc.export).toHaveBeenCalledTimes(1);
    expect(postedTypes().filter((type) => type === 'update')).toHaveLength(1);
  });

  it('does not save for updates before SuperDoc is ready', async () => {
    const superdoc = await openDocument();

    superdoc.emit('editor-update', { editor: superdoc.activeEditor, surface: 'body' });
    await vi.advanceTimersByTimeAsync(1000);

    expect(superdoc.export).not.toHaveBeenCalled();
    expect(postedTypes()).not.toContain('update');
  });
});
