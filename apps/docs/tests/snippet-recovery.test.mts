import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test, type TestContext } from 'node:test';
import { Blob as BrowserBlob, Window } from 'happy-dom';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { isRecord } from '../lib/object-guards.ts';
import {
  callable as exported,
  importWithFakes,
  setGlobals,
  type ModuleExports as SnippetExports,
} from './support/snippet-modules.mts';
import type { FakeDocumentApi, FakeSuperDoc, SuperDocOptions } from './support/superdoc-fakes.mts';

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void };
type ContentControlsApi = NonNullable<FakeDocumentApi['contentControls']>;
type ControlList = Awaited<ReturnType<NonNullable<ContentControlsApi['list']>>>;
type CheckboxReceipt = Awaited<ReturnType<NonNullable<NonNullable<ContentControlsApi['checkbox']>['setState']>>>;
type ContentControlsHandle = NonNullable<NonNullable<FakeSuperDoc['ui']>['contentControls']>;
type ReplaceResult = Awaited<ReturnType<NonNullable<FakeSuperDoc['replaceFile']>>>;
type CachedField = { id: string; [key: string]: unknown };
type FakeRequestInit = { method?: string; headers?: Record<string, string>; body?: unknown };

function isComponent(value: unknown): value is React.FunctionComponent {
  return typeof value === 'function';
}

function exportedComponent(exports: SnippetExports, name: string): React.FunctionComponent {
  const value = exports[name];
  assert.ok(isComponent(value), `${name} must be a component`);
  return value;
}

function present<T>(value: T | null | undefined, label: string): T {
  assert.ok(value !== null && value !== undefined, `${label} is missing`);
  return value;
}

function options(config: SuperDocOptions | undefined): SuperDocOptions {
  return present(config, 'SuperDoc options');
}

function instance<T>(value: unknown, type: abstract new (...args: never[]) => T, label: string): T {
  assert.ok(value instanceof type, `${label} has the wrong element type`);
  return value;
}

function textOf(node: { textContent: string | null }): string {
  return present(node.textContent, 'text content');
}

const GLOBAL_NAMES = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT'];

function windowGlobal(window: Window, name: string): unknown {
  if (name === 'IS_REACT_ACT_ENVIRONMENT') return true;
  if (name === 'window') return window.window ?? window;
  if (name === 'document') return window.document ?? window;
  if (name === 'navigator') return window.navigator ?? window;
  return window;
}

const editorSnippet = (name: string) => new URL(`../snippets/editor/${name}`, import.meta.url);

test('cached field context requires known-current ranges and rejects ambiguous or boundary carets', async () => {
  const cachedControlAtCaret = exported(
    await importWithFakes(editorSnippet('cached-control-at-caret.ts')),
    'cachedControlAtCaret',
  );
  const point = (offset: number) => ({ kind: 'text', blockId: 'paragraph', offset });
  const range = { kind: 'selection', start: point(0), end: point(18) };
  const field = { id: 'field', kind: 'inline', lockMode: 'contentLocked', selectionTarget: range };
  let items: CachedField[] = [field];
  let lookups = 0;
  const controls = {
    getSnapshot: () => ({ status: 'stale', activeIds: [], items }),
    get: ({ id }: { id: string }) => {
      lookups++;
      return items.find((item) => item.id === id) ?? null;
    },
  };
  const selection = { status: 'ready', selectionTarget: { kind: 'selection', start: point(8), end: point(8) } };
  assert.equal(cachedControlAtCaret(controls, selection, false), null);
  assert.equal(lookups, 0, 'Unknown freshness must not produce cached field context');
  assert.equal(cachedControlAtCaret(controls, selection, true), field);
  for (const offset of [0, 18]) {
    assert.equal(
      cachedControlAtCaret(
        controls,
        { ...selection, selectionTarget: { ...range, start: point(offset), end: point(offset) } },
        true,
      ),
      null,
    );
  }
  assert.equal(cachedControlAtCaret(controls, { ...selection, status: 'stale' }, true), null);
  assert.equal(cachedControlAtCaret(controls, { ...selection, selectionTarget: range }, true), null);
  assert.equal(
    cachedControlAtCaret(
      controls,
      {
        ...selection,
        selectionTarget: {
          ...selection.selectionTarget,
          story: { kind: 'story', storyType: 'header', headerFooterType: 'default' },
        },
      },
      true,
    ),
    null,
  );
  items = [field, { ...field, id: 'nested' }];
  assert.equal(cachedControlAtCaret(controls, selection, true), null);
  items = [{ ...field, selectionTarget: null }];
  assert.equal(cachedControlAtCaret(controls, selection, true), null);
  items = [{ ...field, selectionTarget: { ...range, coordinateSpace: 'tracked' } }];
  assert.equal(cachedControlAtCaret(controls, selection, true), null);
  items = [{ ...field, selectionTarget: { ...range, end: { ...range.end, blockId: 'next-paragraph' } } }];
  assert.equal(cachedControlAtCaret(controls, selection, true), null);
});

test('bulk-review status reports the latest decision without retaining an earlier denial', async (t) => {
  const window = new Window();
  t.after(() => window.happyDOM.close());
  window.document.body.innerHTML = '<output id="review-status" aria-live="polite"></output>';
  setGlobals(t, { document: window.document });
  const reportReviewDecisions = exported(
    await importWithFakes(editorSnippet('report-review-decisions.ts')),
    'reportReviewDecisions',
  );
  const result = {
    documentId: 'sample',
    decision: 'accept',
    requestedCount: 3,
    successfulCount: 2,
    permissionDeniedCount: 1,
  };
  reportReviewDecisions(result);
  const status = present(window.document.querySelector('output'), 'review status');
  assert.equal(status.value, 'Accepted 2 changes. 1 left undecided.');
  reportReviewDecisions({ ...result, decision: 'reject', requestedCount: 2, permissionDeniedCount: 0 });
  assert.equal(status.value, 'Rejected 2 changes.');
  status.remove();
  assert.doesNotThrow(() => reportReviewDecisions(result));
});

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function lifecycleMarkup() {
  const page = await readFile(new URL('../content/docs/editor/lifecycle-and-events.mdx', import.meta.url), 'utf8');
  assert.match(page, /`sample-edited\.docx`/u);
  return present(page.match(/```html\n([\s\S]*?)```/u), 'lifecycle markup')[1];
}

test('lifecycle preview preserves clean exports, dirty exports, and retry navigation', async (t) => {
  const window = new Window();
  const originals = new Map(GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const name of GLOBAL_NAMES) {
    Object.defineProperty(globalThis, name, { configurable: true, value: windowGlobal(window, name) });
  }
  const root = createRoot(document.body);
  t.after(async () => {
    await React.act(async () => root.unmount());
    await window.happyDOM.close();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  const LifecycleJourney = exportedComponent(
    await importWithFakes(new URL('../components/embeds/lifecycle-journey.tsx', import.meta.url)),
    'LifecycleJourney',
  );
  await React.act(async () => root.render(React.createElement(LifecycleJourney)));
  const app = () => present(window.document.querySelector('.sd-lifecycle-preview'), 'lifecycle preview');
  const exportButton = () => present(app().querySelector('button'), 'export button');
  const status = () => present(app().querySelector('output'), 'lifecycle status');
  const choose = async (label: string) =>
    React.act(async () =>
      instance(
        [...window.document.querySelectorAll('.sd-lifecycle-nav button')].find(
          (button) => button.querySelector('strong')?.textContent === label,
        ),
        window.HTMLElement,
        label,
      ).click(),
    );
  assert.equal(exportButton().disabled, true);
  await choose('Ready');
  await React.act(async () => exportButton().click());
  assert.equal(textOf(status()).trim(), 'Ready');
  assert.equal(status().dataset.tone, 'ready');
  assert.match(textOf(app()), /DOCX copy downloaded/u);
  await React.act(async () => exportButton().click());
  assert.equal(textOf(status()).trim(), 'Ready');
  await choose('Edit');
  await React.act(async () => exportButton().click());
  assert.equal(textOf(status()).trim(), 'Unsaved changes');
  assert.equal(status().dataset.tone, 'dirty');
  assert.match(textOf(app()), /DOCX copy downloaded/u);
  assert.doesNotMatch(textOf(app()), /Saved to your backend/u);
  await choose('Load fails');
  await React.act(async () =>
    present(
      [...app().querySelectorAll('button')].find((button) => textOf(button).includes('Retry')),
      'Retry button',
    ).click(),
  );
  assert.equal(exportButton().disabled, true);
  assert.equal(textOf(status()).trim(), 'Opening…');
});

test('replacement preview checks the operation result and preserves rejections', async (t) => {
  const page = await readFile(new URL('../content/docs/editor/load-and-save-documents.mdx', import.meta.url), 'utf8');
  assert.match(page, /source-preview API, not part of the published Quickstart release yet/u);
  assert.ok(page.includes('<include>../../../snippets/editor/switch-document.ts#example</include>'));
  const file = new Blob(['next']);
  const failure = new Error('Busy');
  let result: unknown;
  setGlobals(t, {
    superdoc: {
      replaceDocument: async (input: unknown) => {
        assert.equal(input, file);
        if (result instanceof Error) throw result;
        return result;
      },
    },
  });
  const switchDocument = exported(await importWithFakes(editorSnippet('switch-document.ts')), 'switchDocument');
  result = { ok: true };
  await switchDocument(file);
  result = { ok: false, detail: 'Bad document' };
  await assert.rejects(Promise.resolve(switchDocument(file)), /Bad document/u);
  result = { ok: false, reason: 'busy' };
  await assert.rejects(Promise.resolve(switchDocument(file)), /busy/u);
  result = failure;
  await assert.rejects(Promise.resolve(switchDocument(file)), (error) => error === failure);
});

test('lifecycle example gates export, preserves edits, and cleans up pending work', async (t) => {
  const window = new Window();
  window.document.body.innerHTML = await lifecycleMarkup();
  setGlobals(t, { document: window.document });
  const button = instance(window.document.querySelector('#export-docx'), window.HTMLButtonElement, '#export-docx');
  const status = instance(window.document.querySelector('#editor-status'), window.HTMLOutputElement, '#editor-status');
  const pending = deferred<Blob>();
  let config: SuperDocOptions | undefined;
  let exports = 0;
  let destroyed = 0;
  const unmountEditor = exported(
    await importWithFakes(editorSnippet('editor-lifecycle.ts'), {
      superdoc: {
        SuperDoc: class {
          constructor(value: SuperDocOptions) {
            const { selector } = value;
            assert.ok(typeof selector === 'string');
            assert.ok(window.document.querySelector(selector));
            config = value;
          }
          export(options: unknown) {
            assert.deepEqual(options, { exportedName: 'sample-edited' });
            exports += 1;
            return pending.promise;
          }
          destroy() {
            destroyed += 1;
          }
        },
      },
    }),
    'unmountEditor',
  );

  button.dispatchEvent(new window.Event('click'));
  assert.equal(exports, 0);
  present(options(config).onReady, 'onReady')({});
  assert.equal(button.disabled, false);
  present(options(config).onEditorUpdate, 'onEditorUpdate')({});
  assert.equal(status.value, 'Unsaved changes');
  button.dispatchEvent(new window.Event('click'));
  button.dispatchEvent(new window.Event('click'));
  assert.equal(exports, 1);
  assert.equal(button.disabled, true);
  assert.equal(status.value, 'Unsaved changes');

  unmountEditor();
  present(options(config).onReady, 'onReady')({});
  pending.resolve(new Blob(['docx']));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(button.disabled, true);
  assert.equal(destroyed, 1);
  button.dispatchEvent(new window.Event('click'));
  assert.equal(exports, 1);
  window.close();
});

test('lifecycle example reports opening and export failures without claiming a save', async (t) => {
  const window = new Window();
  window.document.body.innerHTML = await lifecycleMarkup();
  setGlobals(t, { document: window.document });
  let config: SuperDocOptions | undefined;
  const errors: unknown[][] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => {
    errors.push(args);
  });
  const unmountEditor = exported(
    await importWithFakes(editorSnippet('editor-lifecycle.ts'), {
      superdoc: {
        SuperDoc: class {
          constructor(value: SuperDocOptions) {
            config = value;
          }
          async export(): Promise<Blob> {
            throw new Error('Export rejected');
          }
          destroy() {}
        },
      },
    }),
    'unmountEditor',
  );
  const button = instance(window.document.querySelector('#export-docx'), window.HTMLButtonElement, '#export-docx');
  const status = instance(window.document.querySelector('#editor-status'), window.HTMLOutputElement, '#editor-status');
  for (const callback of [
    present(options(config).onContentError, 'onContentError'),
    present(options(config).onException, 'onException'),
  ]) {
    callback({ error: new Error('Missing document') });
    assert.equal(status.value, 'Could not open the document');
    assert.equal(button.disabled, true);
  }
  present(options(config).onReady, 'onReady')({});
  button.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(status.value, 'Export failed. Try again.');
  assert.equal(button.disabled, false);
  assert.equal(errors.length, 3);
  unmountEditor();
  window.close();
});

test('lifecycle export retries restore the current document state', async (t) => {
  for (const editTiming of ['never', 'before-failure', 'during-retry']) {
    await t.test(`after ${editTiming === 'never' ? 'no edit' : `an edit ${editTiming}`}`, async (attempt) => {
      attempt.mock.method(console, 'error', () => {});
      const window = new Window();
      window.document.body.innerHTML = await lifecycleMarkup();
      setGlobals(attempt, { document: window.document });
      const button = instance(window.document.querySelector('#export-docx'), window.HTMLButtonElement, '#export-docx');
      const status = instance(
        window.document.querySelector('#editor-status'),
        window.HTMLOutputElement,
        '#editor-status',
      );
      const pending = deferred<Blob>();
      let config: SuperDocOptions | undefined;
      let exports = 0;
      const unmountEditor = exported(
        await importWithFakes(editorSnippet('editor-lifecycle.ts'), {
          superdoc: {
            SuperDoc: class {
              constructor(value: SuperDocOptions) {
                config = value;
              }
              async export() {
                if (++exports === 1) throw new Error('Export rejected');
                return pending.promise;
              }
              destroy() {}
            },
          },
        }),
        'unmountEditor',
      );
      present(options(config).onReady, 'onReady')({});
      if (editTiming === 'before-failure') present(options(config).onEditorUpdate, 'onEditorUpdate')({});
      button.click();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(status.value, 'Export failed. Try again.');
      button.click();
      if (editTiming === 'during-retry') present(options(config).onEditorUpdate, 'onEditorUpdate')({});
      pending.resolve(new Blob(['docx']));
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(status.value, editTiming === 'never' ? 'Ready' : 'Unsaved changes', editTiming);
      assert.equal(button.disabled, false);
      assert.equal(exports, 2);
      unmountEditor();
      window.close();
    });
  }
});

test('export guide examples select download, bytes, independent policies, and paired attachments', async (t) => {
  const page = await readFile(new URL('../content/docs/editor/export-options.mdx', import.meta.url), 'utf8');
  const examples = ['export-download', 'export-bytes', 'export-policies', 'export-with-attachments'];
  for (const name of examples) {
    assert.ok(page.includes(`<include>../../../snippets/editor/${name}.ts#example</include>`), `${name} is shown`);
  }
  const calls: unknown[] = [];
  const results: Blob[] = [];
  const superdoc: FakeSuperDoc = {
    export: async (options) => {
      calls.push(options);
      const result = new Blob(['docx']);
      results.push(result);
      return result;
    },
  };
  setGlobals(t, { superdoc, Blob: BrowserBlob });
  const loaded: SnippetExports[] = [];
  for (const name of examples) loaded.push(await importWithFakes(editorSnippet(`${name}.ts`)));
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.slice(0, 3), [
    { exportedName: 'sample-edited' },
    { triggerDownload: false },
    {
      triggerDownload: false,
      policies: { trackedChanges: 'review-preserving', comments: 'resolve', contentControls: 'flatten' },
    },
  ]);
  assert.equal(loaded[1].docx, results[1], 'the bytes example keeps the returned Blob');
  assert.equal(loaded[2].redline, results[2], 'the policy example keeps the returned Blob');
  assert.equal(loaded[3].bundle, results[3], 'the attachment example keeps the returned ZIP');
  const bundle = calls[3];
  assert.ok(isRecord(bundle));
  assert.equal(bundle.exportedName, 'sample-edited');
  assert.equal(bundle.triggerDownload, false);
  assert.deepEqual(bundle.additionalFileNames, ['metadata.json']);
  const additionalFiles: unknown = bundle.additionalFiles;
  assert.ok(Array.isArray(additionalFiles));
  assert.equal(additionalFiles.length, 1);
  const metadata = instance(additionalFiles[0], Blob, 'metadata attachment');
  assert.equal(metadata.type, 'application/json');
  const metadataJson: unknown = JSON.parse(await metadata.text());
  assert.deepEqual(metadataJson, { document: 'sample-edited' });
});

test('the React export guard runs each export example only while the editor has an instance', async (t) => {
  const calls: unknown[] = [];
  const instance: FakeSuperDoc = {
    export: async (options) => {
      calls.push(options);
      return new Blob(['docx']);
    },
  };
  const editorRef: { current: { getInstance: () => unknown } | null } = { current: { getInstance: () => instance } };
  setGlobals(t, { editorRef, superdoc: instance });
  const exportFromReact = exported(await importWithFakes(editorSnippet('export-react-instance.ts')), 'exportFromReact');
  const examples = ['export-download', 'export-bytes', 'export-policies', 'export-with-attachments'];
  const exportEach = async () => {
    for (const name of examples) {
      await exportFromReact(async (superdoc: unknown) => {
        assert.equal(superdoc, instance, 'the example uses the instance the ref holds');
        await importWithFakes(editorSnippet(`${name}.ts`));
      });
    }
  };

  await exportEach();
  assert.equal(calls.length, 4, 'a mounted editor runs every example');
  editorRef.current = { getInstance: () => null };
  await exportEach();
  assert.equal(calls.length, 4, 'an editor without an instance stops before exporting');
  editorRef.current = null;
  await exportEach();
  assert.equal(calls.length, 4, 'an unmounted editor stops before exporting');
});

const versionHistory = () =>
  importWithFakes(editorSnippet('editor-version-history.ts'), {
    superdoc: { DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  });

test('listed versions carry restoredFromVersionId only when the backend sends one', async (t) => {
  const versions = [
    { id: 'version-1', createdAt: '2026-01-01', createdBy: 'reader' },
    { id: 'version-2', createdAt: '2026-01-02', createdBy: 'reader', restoredFromVersionId: 'version-1' },
  ];
  setGlobals(t, { fetch: async () => Response.json(versions) });
  const listVersions = exported(await versionHistory(), 'listVersions');
  assert.deepEqual(await listVersions(), versions);
});

test('version saves reject a stale base and preserve its conflict message', async (t) => {
  const requests: Array<{ url: string; options?: FakeRequestInit }> = [];
  setGlobals(t, {
    fetch: async (url: string, options?: FakeRequestInit) => {
      requests.push({ url, options });
      return new Response(null, { status: 409 });
    },
  });
  const saveVersion = exported(await versionHistory(), 'saveVersion');
  const docx = new Blob(['edited snapshot']);
  await assert.rejects(
    Promise.resolve(saveVersion({ export: async () => docx }, 'version-1')),
    /A newer version exists/,
  );
  assert.equal(requests.length, 1);
  assert.equal(present(requests[0].options?.headers, 'request headers')['x-base-version-id'], 'version-1');
  assert.equal(requests[0].options?.body, docx);
});

test('a rejected version restore reloads current server content', async (t) => {
  const opened: string[] = [];
  const requests: Array<{ url: string; options?: FakeRequestInit }> = [];
  setGlobals(t, {
    fetch: async (url: string, options?: FakeRequestInit) => {
      requests.push({ url, options });
      if (options?.method === 'POST') return new Response(null, { status: 409 });
      return new Response(url.endsWith('/versions/version-1') ? 'version one' : 'current server version');
    },
  });
  const restoreVersion = exported(await versionHistory(), 'restoreVersion');
  const editor = {
    export: async () => new Blob(['active document']),
    replaceFile: async (blob: Blob) => {
      opened.push(await blob.text());
      return { state: 'editing-ready' };
    },
  };
  await assert.rejects(Promise.resolve(restoreVersion(editor, 'version-1', 'version-2')), /A newer version exists/);
  assert.deepEqual(opened, ['version one', 'current server version']);
  const restoreHeaders = present(requests[1].options?.headers, 'restore headers');
  assert.equal(restoreHeaders['x-restored-from-version-id'], 'version-1');
  assert.equal(restoreHeaders['x-base-version-id'], 'version-2');
});

for (const failure of ['network', 'status', 'body']) {
  test(`a rejected restore recovers the active document after a recovery ${failure} failure`, async (t) => {
    const opened: string[] = [];
    setGlobals(t, {
      fetch: async (url: string, options?: FakeRequestInit) => {
        if (options?.method === 'POST') return new Response(null, { status: 409 });
        if (url.endsWith('/versions/version-1')) return new Response('version one');
        if (failure === 'network') throw new Error('Offline');
        if (failure === 'status') return new Response(null, { status: 500 });
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new Error('Broken stream'));
            },
          }),
        );
      },
    });
    const restoreVersion = exported(await versionHistory(), 'restoreVersion');
    const editor = {
      export: async () => new Blob(['active document']),
      replaceFile: async (blob: Blob) => {
        opened.push(await blob.text());
        return { state: 'editing-ready' };
      },
    };
    await assert.rejects(Promise.resolve(restoreVersion(editor, 'version-1', 'version-2')), /A newer version exists/);
    assert.deepEqual(opened, ['version one', 'active document']);
  });
}

async function loadingApp(t: TestContext) {
  const window = new Window();
  t.after(() => window.happyDOM.close());
  window.document.body.innerHTML = await readFile(
    new URL('../snippets/editor/custom-loading.html', import.meta.url),
    'utf8',
  );
  let config: SuperDocOptions | undefined;
  let replacement: Deferred<ReplaceResult> | undefined;
  setGlobals(t, { window, document: window.document });
  t.mock.method(console, 'error', () => {});
  await importWithFakes(editorSnippet('custom-loading.ts'), {
    superdoc: {
      SuperDoc: class {
        constructor(options: SuperDocOptions) {
          config = options;
        }
        replaceFile() {
          return present(replacement, 'replacement').promise;
        }
        destroy() {}
      },
    },
  });
  const picker = present(window.document.querySelector('input'), 'document picker');
  return {
    config,
    picker,
    editor: instance(window.document.querySelector('#editor'), window.HTMLElement, '#editor'),
    status: present(window.document.querySelector('#document-status'), '#document-status'),
    replace() {
      const next = deferred<ReplaceResult>();
      replacement = next;
      Object.defineProperty(picker, 'files', { configurable: true, value: [new window.File(['bad'], 'sample.docx')] });
      picker.dispatchEvent(new window.Event('change'));
      return next;
    },
  };
}

test('loading exceptions do not hide a ready Editor or replace progress with a diagnostic', async (t) => {
  const app = await loadingApp(t);
  const runtimeErrors = [
    { itemName: 'bold', error: new Error('Command failed') },
    { source: 'hyperlinks.onActivate', error: new Error('Link failed') },
    { diagnosticCode: 'UNSUPPORTED_FEATURE', severity: 'warn', error: new Error('Warning') },
  ];
  for (const payload of runtimeErrors) {
    present(options(app.config).onException, 'onException')(payload);
    assert.equal(app.status.textContent, 'Opening document…');
  }
  present(options(app.config).onReady, 'onReady')({});
  for (const payload of runtimeErrors) {
    present(options(app.config).onException, 'onException')(payload);
    assert.equal(app.editor.hidden, false);
    assert.equal(app.picker.disabled, false);
  }
});

test('loading failures report an initial failure and allow retrying a replacement', async (t) => {
  const app = await loadingApp(t);
  present(options(app.config).onException, 'onException')({ stage: 'document-init', error: new Error('Fetch failed') });
  assert.match(textOf(app.status), /Reload the page/u);
  present(options(app.config).onReady, 'onReady')({});
  for (const outcome of ['reject', 'failed-state']) {
    const replacement = app.replace();
    assert.equal(app.picker.disabled, true);
    if (outcome === 'reject') replacement.reject(new Error('Invalid ZIP'));
    else replacement.resolve({ state: 'failed' });
    await React.act(async () => {});
    assert.equal(app.picker.disabled, false, 'replacement failure must leave the picker usable');
    assert.match(textOf(app.status), /Choose another DOCX/u);
    const retry = app.replace();
    retry.resolve({ state: 'editing-ready' });
    await React.act(async () => {});
    assert.equal(app.editor.hidden, false);
    assert.equal(app.picker.disabled, false);
  }
});

async function fieldApp(t: TestContext, framework: string) {
  const window = new Window();
  const originals = new Map(GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const name of GLOBAL_NAMES) {
    Object.defineProperty(globalThis, name, { configurable: true, value: windowGlobal(window, name) });
  }
  let cleanup: () => unknown = () => {};
  t.after(async () => {
    await cleanup();
    await window.happyDOM.close();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  const field = {
    id: 'approval',
    controlType: 'checkbox',
    lockMode: 'unlocked',
    properties: { alias: 'Review', checked: false },
    target: {},
  } as const;
  const snapshot = { status: 'ready', items: [field], total: 1, activeIds: [], activeId: null } as const;
  const reads: Deferred<ControlList>[] = [];
  let mutation: Deferred<CheckboxReceipt> | undefined;
  let observe: Parameters<NonNullable<ContentControlsHandle['observe']>>[0] | undefined;
  const contentControls: ContentControlsHandle = {
    getSnapshot: () => snapshot,
    observe(callback) {
      observe = callback;
      callback(snapshot);
      return () => {};
    },
  };
  const ui = { contentControls };
  const host = {
    ui,
    activeEditor: {
      doc: {
        contentControls: {
          list() {
            const read = deferred<ControlList>();
            reads.push(read);
            return read.promise;
          },
          checkbox: { setState: () => mutation?.promise ?? Promise.resolve({ success: true }) },
        },
      },
    },
  };
  if (framework === 'Vanilla') {
    window.document.body.innerHTML = '<p id="fields-count"></p><ul id="field-list"></ul><p id="fields-status"></p>';
    let config: SuperDocOptions | undefined;
    await importWithFakes(editorSnippet('custom-content-controls.ts'), {
      superdoc: {
        SuperDoc: class {
          constructor(options: SuperDocOptions) {
            config = options;
          }
          destroy() {}
        },
      },
    });
    present(options(config).onReady, 'onReady')({ superdoc: host });
    cleanup = () => window.dispatchEvent(new window.Event('beforeunload'));
  } else {
    const App = exportedComponent(
      await importWithFakes(editorSnippet('react-custom-content-controls.tsx'), {
        '@superdoc/react': { SuperDocEditor: () => null },
        'superdoc/ui/react': {
          SuperDocUIProvider: ({ children }) => children,
          useSetSuperDoc: () => () => {},
          useSuperDocHost: () => host,
          useSuperDocUI: () => ui,
        },
      }),
      'default',
    );
    const root = createRoot(document.body);
    await React.act(async () => root.render(React.createElement(App)));
    cleanup = () => React.act(async () => root.unmount());
  }
  await React.act(async () => reads[0].resolve({ items: [field], total: 1 }));
  return {
    reads,
    holdMutation() {
      mutation = deferred<CheckboxReceipt>();
      return mutation;
    },
    checkbox: () =>
      instance(window.document.querySelector('input[type="checkbox"]'), window.HTMLInputElement, 'checkbox'),
    status: () =>
      textOf(
        present(
          window.document.querySelector(framework === 'Vanilla' ? '#fields-status' : '[role="status"]'),
          'field status',
        ),
      ),
    async update() {
      await React.act(async () => present(window.document.querySelector('input'), 'checkbox').click());
    },
    async notify() {
      await React.act(async () => present(observe, 'observer')(snapshot));
    },
    async finish(read: Deferred<ControlList>, success: boolean) {
      await React.act(async () => {
        if (success)
          read.resolve({ items: [{ ...field, properties: { ...field.properties, checked: true } }], total: 1 });
        else read.reject(new Error('Catalog unavailable'));
      });
    },
  };
}

for (const framework of ['Vanilla', 'React']) {
  test(`${framework} field controls stay locked until the mutation receipt settles`, async (t) => {
    const app = await fieldApp(t, framework);
    const mutation = app.holdMutation();
    await app.update();
    await app.notify();
    await app.finish(app.reads[1], false);
    assert.equal(app.checkbox().disabled, true);
    await React.act(async () => mutation.resolve({ success: true }));
    await app.finish(app.reads[2], true);
    assert.equal(app.checkbox().disabled, false);
    assert.equal(app.checkbox().checked, true);
  });

  test(`${framework} field controls recover when the newest observer read fails`, async (t) => {
    const app = await fieldApp(t, framework);
    await app.update();
    assert.equal(app.checkbox().disabled, true);
    await app.notify();
    assert.equal(app.reads.length, 3);
    await app.finish(app.reads[2], false);
    await app.finish(app.reads[1], true);
    assert.equal(app.checkbox().disabled, false);
    assert.match(app.status(), /could not be refreshed/u);
    await app.notify();
    await app.finish(app.reads[3], true);
    assert.equal(app.checkbox().checked, true);
  });

  test(`${framework} field controls ignore a superseded failure while a newer read is pending`, async (t) => {
    const app = await fieldApp(t, framework);
    await app.update();
    await app.notify();
    await app.finish(app.reads[1], false);
    assert.equal(app.checkbox().disabled, true);
    assert.match(app.status(), /Updating/u);
    await app.finish(app.reads[2], true);
    assert.equal(app.checkbox().disabled, false);
    assert.equal(app.checkbox().checked, true);
    assert.equal(app.status(), 'Review checked.');
  });
}
