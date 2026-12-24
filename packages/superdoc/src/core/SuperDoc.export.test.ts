/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { DOCX } from '@superdoc/common';
import JSZip from 'jszip';
import { useSuperdocStore } from '../stores/superdoc-store.js';
import { SuperDoc } from '../public/index.js';
import type { ExportParams } from './types/index.js';

const blankDocx = readFileSync(resolve(__dirname, '../../../../shared/common/data/blank.docx'));
const mountedInstances: SuperDoc[] = [];

async function createInstance(): Promise<SuperDoc> {
  const selector = document.createElement('div');
  document.body.append(selector);

  const instance = await new Promise<SuperDoc>((resolveReady, rejectReady) => {
    const mounted = new SuperDoc({
      selector,
      document: Uint8Array.from(blankDocx),
      telemetry: { enabled: false },
      onReady: ({ superdoc }) => resolveReady(superdoc),
      onException: (failure) => {
        if ('code' in failure && failure.code === 'v2-integration-unavailable') {
          rejectReady(failure.error);
        }
      },
    });
    mountedInstances.push(mounted);
  });
  expect(instance.pinia).toBeDefined();
  expect(useSuperdocStore(instance.pinia).isReady).toBe(true);
  return instance;
}

function createDocxBlob(): Blob {
  return new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

function createForeignByteSource(kind: 'ArrayBuffer' | 'Uint8Array'): ArrayBuffer | Uint8Array {
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const foreignWindow = iframe.contentWindow!;
  return kind === 'ArrayBuffer' ? new foreignWindow.ArrayBuffer(4) : new foreignWindow.Uint8Array([1, 2, 3, 4]);
}

function createForeignDocxBlob(): Blob {
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const foreignWindow = iframe.contentWindow!;
  return new foreignWindow.Blob([new foreignWindow.Uint8Array([0x50, 0x4b, 0x03, 0x04])], { type: DOCX });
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

describe('SuperDoc.export', { timeout: 60_000 }, () => {
  it.each([undefined, 'external', 'internal', 'clean'] as const)(
    'rejects a mounted v2 generation failure with commentsType %s',
    async (commentsType) => {
      const instance = await createInstance();
      const error = new Error('DOCX generation failed');
      const editor = { editorVersion: 2, exportDocx: vi.fn().mockRejectedValue(error) };
      const doc = { id: 'edited-docx', type: DOCX, data: createDocxBlob(), getEditor: () => editor };
      (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = { documents: [doc] };
      const onException = vi.fn();
      instance.on('exception', onException);
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

      await expect(instance.export({ triggerDownload: false, commentsType })).rejects.toBe(error);

      expect(editor.exportDocx).toHaveBeenCalledOnce();
      expect(onException).toHaveBeenCalledTimes(2);
      expect(onException).toHaveBeenNthCalledWith(1, { error, document: doc });
      expect(onException).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          error,
          diagnosticCode: 'RENDER_ERROR',
          diagnosticStage: 'export',
          severity: 'error',
          internalCode: 'Error',
          documentId: 'edited-docx',
          message: 'DOCX generation failed',
        }),
      );
      expect(click).not.toHaveBeenCalled();
    },
  );

  it('rejects an already bridged v2 generation error without emitting it twice', async () => {
    const instance = await createInstance();
    const error = new Error('DOCX generation failed');
    const editor = {
      editorVersion: 2,
      exportDocx: vi.fn(async () => {
        instance.emit('exception', { error, editor });
        throw error;
      }),
    };
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'edited-docx', type: DOCX, data: createDocxBlob(), getEditor: () => editor }],
    };
    const onException = vi.fn();
    instance.on('exception', onException);

    await expect(instance.export({ triggerDownload: false })).rejects.toBe(error);

    expect(onException).toHaveBeenCalledExactlyOnceWith({ error, editor });
  });

  it('returns the mounted v2 editor export instead of the opened file', async () => {
    const instance = await createInstance();
    const original = createDocxBlob();
    const edited = createDocxBlob();
    const editor = { editorVersion: 2, exportDocx: vi.fn().mockResolvedValue(edited) };
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'edited-docx', type: DOCX, data: original, getEditor: () => editor }],
    };

    await expect(instance.export({ triggerDownload: false })).resolves.toBe(edited);

    expect(editor.exportDocx).toHaveBeenCalledExactlyOnceWith({
      commentsType: undefined,
      isFinalDoc: undefined,
      policies: undefined,
      fieldsHighlightColor: null,
    });
  });

  it('forwards independent policies without injecting conflicting legacy defaults', async () => {
    const instance = await createInstance();
    const exported = createDocxBlob();
    const editor = { editorVersion: 2, exportDocx: vi.fn().mockResolvedValue(exported) };
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'edited-docx', type: DOCX, data: createDocxBlob(), getEditor: () => editor }],
    };
    const policies = { trackedChanges: 'final', comments: 'resolve', contentControls: 'flatten' } as const;
    await expect(instance.export({ policies, triggerDownload: false })).resolves.toBe(exported);
    expect(editor.exportDocx).toHaveBeenCalledWith({
      policies,
      commentsType: undefined,
      isFinalDoc: undefined,
      fieldsHighlightColor: null,
    });
    await expect(instance.export({ policies, isFinalDoc: false })).rejects.toThrow(/conflict/);
    expect(editor.exportDocx).toHaveBeenCalledTimes(1);
  });

  it('rejects policies when no V2 exporter is available instead of returning the original file', async () => {
    const instance = await createInstance();
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'contract-1', type: DOCX, data: createDocxBlob(), getEditor: () => null }],
    };
    await expect(instance.export({ policies: { contentControls: 'flatten' }, triggerDownload: false })).rejects.toThrow(
      /V2/,
    );
  });

  it.each([
    ['File', new File(['content'], 'contract.docx', { type: DOCX })],
    ['Blob', new Blob(['content'], { type: DOCX })],
  ])('uses a local %s as the DOCX export fallback', async (_label, data) => {
    const instance = await createInstance();
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'contract-1', type: DOCX, data, getEditor: () => null }],
    };

    await expect(instance.exportEditorsToDOCX()).resolves.toEqual([data]);
  });

  it.each(['ArrayBuffer', 'Uint8Array'] as const)('uses a cross-realm %s as the DOCX export fallback', async (kind) => {
    const instance = await createInstance();
    const data = createForeignByteSource(kind);
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'foreign-docx', type: DOCX, data, getEditor: () => null }],
    };

    const [exported] = await instance.exportEditorsToDOCX();

    expect(exported).toBeInstanceOf(Blob);
    expect(exported.type).toBe(DOCX);
    expect(exported.size).toBe(4);
  });

  it('preserves a cross-realm Blob as the DOCX export fallback', async () => {
    const instance = await createInstance();
    const data = createForeignDocxBlob();
    expect(data).not.toBeInstanceOf(Blob);
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'foreign-docx', type: DOCX, data, getEditor: () => null }],
    };

    const [exported] = await instance.exportEditorsToDOCX();

    expect(exported).toBe(data);
  });

  it('downloads a cross-realm Blob through the default export path', async () => {
    const instance = await createInstance();
    const data = createForeignDocxBlob();
    expect(data).not.toBeInstanceOf(Blob);
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'foreign-docx', type: DOCX, data, getEditor: () => null }],
    };
    const objectUrl = 'blob:foreign-docx';
    const createObjectURL = vi.fn((_blob: Blob) => objectUrl);
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = createObjectURL;
        static revokeObjectURL = vi.fn();
      },
    );
    const download = vi
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.href).toBe(objectUrl);
        expect(this.download).toBe('foreign-docx.docx');
      });

    const exported = await instance.export({ exportedName: 'foreign-docx' });

    expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(exported);
    expect(download).toHaveBeenCalledTimes(1);
    expect(exported).toBeInstanceOf(Blob);
    expect(exported).not.toBe(data);
    expect(exported.type).toBe(DOCX);
    expect(exported.size).toBe(data.size);
  });

  it('rejects a plain object that mimics a DOCX Blob', async () => {
    const instance = await createInstance();
    const data = { size: 4, type: DOCX, arrayBuffer: async () => new ArrayBuffer(4) };
    (instance as unknown as { superdocStore: { documents: unknown[] } }).superdocStore = {
      documents: [{ id: 'fake-docx', type: DOCX, data, getEditor: () => null }],
    };

    await expect(instance.exportEditorsToDOCX()).resolves.toEqual([]);
  });

  it('reports a diagnostic when no DOCX or additional file is available', async () => {
    const instance = await createInstance();
    vi.spyOn(instance, 'exportEditorsToDOCX').mockResolvedValue([]);
    await expect(instance.export({ triggerDownload: false })).rejects.toThrow('No exportable DOCX is available');
  });

  it.each([
    ['pdf only', ['pdf']],
    ['HTML only', ['html']],
    ['an empty list', []],
    ['mixed supported and unsupported types', ['docx', 'pdf']],
  ])('rejects %s before exporting DOCX', async (_label, exportType) => {
    const instance = await createInstance();
    const exportDocx = vi.spyOn(instance, 'exportEditorsToDOCX').mockResolvedValue([createDocxBlob()]);

    await expect(
      instance.export({
        exportType: exportType as unknown as ExportParams['exportType'],
        triggerDownload: false,
      }),
    ).rejects.toThrow('SuperDoc.export() only supports exportType: ["docx"].');
    expect(exportDocx).not.toHaveBeenCalled();
  });

  it('rejects unsupported output before downloading an additional file', async () => {
    const instance = await createInstance();
    const exportDocx = vi.spyOn(instance, 'exportEditorsToDOCX').mockResolvedValue([createDocxBlob()]);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    await expect(
      instance.export({
        exportType: ['pdf'] as unknown as ExportParams['exportType'],
        additionalFiles: [new Blob(['audit'])],
        additionalFileNames: ['audit.json'],
      }),
    ).rejects.toThrow('SuperDoc.export() only supports exportType: ["docx"].');
    expect(exportDocx).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it.each([
    ['the default export type', undefined],
    ['DOCX', ['docx']],
  ])('keeps %s working', async (_label, exportType) => {
    const instance = await createInstance();
    const docx = createDocxBlob();
    const exportDocx = vi.spyOn(instance, 'exportEditorsToDOCX').mockResolvedValue([docx]);

    const result = await instance.export({
      exportType: exportType as unknown as ExportParams['exportType'],
      triggerDownload: false,
    });

    expect(result).toBe(docx);
    expect(exportDocx).toHaveBeenCalledOnce();
  });

  it('puts the exported DOCX and additional files in one ZIP', async () => {
    const instance = await createInstance();
    vi.spyOn(instance, 'exportEditorsToDOCX').mockResolvedValue([createDocxBlob()]);

    const result = await instance.export({
      exportedName: 'report',
      additionalFiles: [new Blob(['audit data'])],
      additionalFileNames: ['audit.txt'],
      triggerDownload: false,
    });

    if (!(result instanceof Blob)) throw new Error('Expected a ZIP blob');
    const zip = await JSZip.loadAsync(result);
    await expect(zip.file('report.docx')?.async('uint8array')).resolves.toEqual(
      new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
    );
    await expect(zip.file('audit.txt')?.async('string')).resolves.toBe('audit data');
  });
});
