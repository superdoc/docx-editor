import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useSuperdocStore } from './superdoc-store.js';
import { DOCX, PDF, HTML, getFileObject } from '@superdoc/common';
import { normalizeDocumentEntry } from '../core/helpers/file.js';

// Mock getFileObject while keeping the rest of the module's exports intact
vi.mock('@superdoc/common', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getFileObject: vi.fn(),
  };
});

// Mock Blob/File constructors for the Node.js environment
class BlobMock {
  constructor(blobParts = [], options = {}) {
    this.parts = blobParts;
    this.type = options.type || '';
    this.size = 0;

    for (const part of blobParts) {
      if (typeof part === 'string') {
        this.size += new TextEncoder().encode(part).length;
      } else if (part instanceof ArrayBuffer) {
        this.size += part.byteLength;
      } else if (ArrayBuffer.isView(part)) {
        this.size += part.byteLength;
      } else if (part?.size) {
        this.size += part.size;
      }
    }
  }
}

globalThis.Blob = BlobMock;

globalThis.File = class FileMock extends BlobMock {
  constructor(fileBits, fileName, options = {}) {
    super(fileBits, options);
    this.name = fileName;
    this.lastModified = options.lastModified ?? Date.now();
  }
};

const createTestConfig = (documents = [], overrides = {}) => {
  const { modules = {}, user = {}, users = [], ...rest } = overrides;

  return {
    documents,
    modules: { collaboration: false, ...modules },
    user,
    users,
    ...rest,
  };
};

describe('HTML documents', () => {
  let store;

  beforeEach(() => {
    setActivePinia(createPinia());
    store = useSuperdocStore();
    getFileObject.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  const htmlFile = (name = 'document.html', type = HTML) => new File(['<p>Document</p>'], name, { type });
  const rejection = 'SuperDoc: HTML document viewing is not supported. Open a DOCX or PDF document.';
  const GENERIC = 'application/octet-stream';

  it.each([
    ['File', () => htmlFile()],
    ['Blob', () => new Blob(['<p>Document</p>'], { type: HTML })],
    ['empty-MIME .html', () => htmlFile('document.html', '')],
    ['empty-MIME .htm', () => htmlFile('document.htm', '')],
    ['originFileObj wrapper', () => ({ originFileObj: htmlFile() })],
    ['file wrapper', () => ({ file: htmlFile() })],
    ['raw wrapper', () => ({ raw: htmlFile() })],
    ['structured File', () => ({ data: htmlFile(), type: 'html' })],
    ['typed bytes', () => ({ data: new Uint8Array([60, 112, 62]), type: 'HtMl' })],
    ['ArrayBuffer', () => ({ data: new ArrayBuffer(3), type: HTML.toUpperCase() })],
    ['URL', () => ({ url: 'https://example.com/document.html', type: 'html' })],
    ['MIME with parameters', () => ({ data: htmlFile('document.html', 'text/html; charset=utf-8') })],
    ['octet-stream .html', () => htmlFile('document.html', GENERIC)],
    ['octet-stream .htm', () => htmlFile('document.HTM', GENERIC)],
    ['octet-stream .html wrapper', () => ({ originFileObj: htmlFile('document.html', GENERIC) })],
    ['octet-stream .html structured File', () => ({ data: htmlFile('document.html', GENERIC) })],
    [
      'declared HTML over an octet-stream Blob',
      () => ({ data: new Blob(['<p>Document</p>'], { type: GENERIC }), type: HTML }),
    ],
    ['declared html over an octet-stream File', () => ({ data: htmlFile('document.bin', GENERIC), type: 'html' })],
  ])('rejects an HTML %s through the document-init exception', async (_label, source) => {
    const onException = vi.fn();

    await store.init(createTestConfig([normalizeDocumentEntry(source())], { onException }));

    expect(store.documents).toEqual([]);
    expect(getFileObject).not.toHaveBeenCalled();
    expect(onException).toHaveBeenCalledTimes(1);
    expect(onException).toHaveBeenCalledWith({
      error: expect.objectContaining({ message: rejection }),
      stage: 'document-init',
      document: expect.any(Object),
    });
  });

  it('rejects HTML before the collaboration shortcut', async () => {
    const onException = vi.fn();
    await store.init(
      createTestConfig([{ data: htmlFile(), type: HTML }], { modules: { collaboration: {} }, onException }),
    );

    expect(store.documents).toEqual([]);
    expect(onException).toHaveBeenCalledTimes(1);
  });

  it('rejects declared HTML over an octet-stream Blob before the collaboration shortcut', async () => {
    const onException = vi.fn();
    const data = new Blob(['<p>Document</p>'], { type: GENERIC });
    await store.init(createTestConfig([{ data, type: HTML }], { modules: { collaboration: {} }, onException }));

    expect(store.documents).toEqual([]);
    expect(onException).toHaveBeenCalledTimes(1);
  });

  it('keeps octet-stream DOCX and PDF uploads, and DOCX declared over an .html name', async () => {
    const onException = vi.fn();
    const docs = [
      normalizeDocumentEntry(new File(['docx'], 'document.docx', { type: GENERIC })),
      normalizeDocumentEntry(new File(['pdf'], 'document.pdf', { type: GENERIC })),
      { data: new File(['docx'], 'export.html', { type: GENERIC }), type: DOCX },
    ];

    await store.init(createTestConfig(docs, { onException }));

    expect(store.documents).toHaveLength(3);
    expect(onException).not.toHaveBeenCalled();
  });

  it('keeps DOCX and PDF siblings when an HTML entry is rejected', async () => {
    const onException = vi.fn();
    const docx = { id: 'docx', data: new File(['docx'], 'document.docx', { type: DOCX }), type: DOCX };
    const pdf = { id: 'pdf', data: new File(['pdf'], 'document.pdf', { type: PDF }), type: PDF };

    await store.init(createTestConfig([docx, { data: htmlFile(), type: HTML }, pdf], { onException }));

    expect(store.documents.map(({ id }) => id)).toEqual(['docx', 'pdf']);
    expect(onException).toHaveBeenCalledTimes(1);
  });

  it('keeps the html option for DOCX documents', async () => {
    const html = '<p>DOCX import content</p>';
    const data = new File(['docx'], 'document.docx', { type: DOCX });

    await store.init(createTestConfig([{ data, type: DOCX }], { html }));

    expect(store.documents[0]).toMatchObject({ type: DOCX, html });
  });
});

describe('SuperDoc Store - Blob Support', () => {
  let store;

  beforeEach(() => {
    setActivePinia(createPinia());
    store = useSuperdocStore();
  });

  describe('_initializeDocumentData', () => {
    it('should handle File objects', async () => {
      const file = new File(['test content'], 'test.docx', {
        type: DOCX,
      });

      const config = createTestConfig([{ data: file, name: 'test.docx', type: DOCX }]);

      await store.init(config);

      // Access the private method through the store's internal methods
      // Since _initializeDocumentData is private, we test through the public init method
      expect(store.documents.length).toBe(1);
    });

    it('should handle Blob objects with name', async () => {
      const blob = new Blob(['test content'], { type: DOCX });

      const config = createTestConfig([{ data: blob, name: 'test.docx', type: DOCX }]);

      await store.init(config);

      expect(store.documents.length).toBe(1);
      // The blob should be converted to a File internally
      const document = store.documents[0];
      expect(document.data).toBeInstanceOf(File);
      expect(document.data.name).toBe('test.docx');
    });

    it('should handle Blob objects without name', async () => {
      const blob = new Blob(['test content'], { type: DOCX });

      const config = createTestConfig([{ data: blob, type: DOCX }]);

      await store.init(config);

      expect(store.documents.length).toBe(1);
      // The blob should be converted to a File with generated name
      const document = store.documents[0];
      expect(document.data).toBeInstanceOf(File);
      expect(document.data.name).toBe('document.docx');
    });

    it('should generate appropriate file extensions based on type', async () => {
      const testCases = [
        { type: DOCX, expectedName: 'document.docx' },
        { type: PDF, expectedName: 'document.pdf' },
        { type: 'other', expectedName: 'document.bin' },
      ];

      for (const testCase of testCases) {
        const blob = new Blob(['test content'], { type: testCase.type });

        const config = createTestConfig([{ data: blob, type: testCase.type }]);

        await store.init(config);

        const document = store.documents[0];
        expect(document.data.name).toBe(testCase.expectedName);

        // Reset for next test
        store.reset();
      }
    });

    it('should preserve blob type during conversion', async () => {
      const blobType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const blob = new Blob(['test content'], { type: blobType });

      const config = createTestConfig([{ data: blob, name: 'test.docx', type: DOCX }]);

      await store.init(config);

      const document = store.documents[0];
      expect(document.data.type).toBe(blobType);
    });

    it('should use document type if blob type is not available', async () => {
      const blob = new Blob(['test content']); // No type specified

      const config = createTestConfig([{ data: blob, name: 'test.docx', type: DOCX }]);

      await store.init(config);

      const document = store.documents[0];
      expect(document.data.type).toBe(DOCX);
    });

    it('should handle mixed File and Blob objects', async () => {
      const file = new File(['file content'], 'file.docx', { type: DOCX });
      const blob = new Blob(['blob content'], { type: DOCX });

      const config = createTestConfig([
        { data: file, name: 'file.docx', type: DOCX },
        { data: blob, name: 'blob.docx', type: DOCX },
      ]);

      await store.init(config);

      expect(store.documents.length).toBe(2);

      // First document should remain as File
      expect(store.documents[0].data).toBeInstanceOf(File);
      expect(store.documents[0].data.name).toBe('file.docx');

      // Second document should be converted from Blob to File
      expect(store.documents[1].data).toBeInstanceOf(File);
      expect(store.documents[1].data.name).toBe('blob.docx');
    });

    it('should handle blob instanceof checks correctly', () => {
      const file = new File(['file content'], 'test.docx');
      const blob = new Blob(['blob content']);

      // Test our instanceof logic
      expect(file instanceof File).toBe(true);
      expect(file instanceof Blob).toBe(true);
      expect(blob instanceof File).toBe(false);
      expect(blob instanceof Blob).toBe(true);

      // Test the specific check used in the code: blob instanceof Blob && !(blob instanceof File)
      expect(blob instanceof Blob && !(blob instanceof File)).toBe(true);
      expect(file instanceof Blob && !(file instanceof File)).toBe(false);
    });
  });

  describe('error handling', () => {
    let consoleWarnSpy;

    beforeEach(() => {
      consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      consoleWarnSpy.mockRestore();
    });

    it('should handle invalid document configuration gracefully', async () => {
      const config = createTestConfig([
        {
          /* no data, url, or other valid config */
        },
      ]);

      await store.init(config);

      // Should not crash, but document might not be added due to error
      // The exact behavior depends on error handling implementation
      expect(store.documents.length).toBe(0);
    });

    it('should notify exception handler when document initialization fails', async () => {
      const handler = vi.fn();
      store.setExceptionHandler(handler);

      const config = createTestConfig([
        {
          /* invalid entry */
        },
      ]);

      await store.init(config);

      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler.mock.calls[0][0]).toMatchObject({ stage: 'document-init' });
      expect(handler.mock.calls[0][0].error).toBeInstanceOf(Error);
    });
  });
});

describe('SuperDoc Store - zoom.initial seeding', () => {
  let store;

  beforeEach(() => {
    setActivePinia(createPinia());
    store = useSuperdocStore();
  });

  const configWithZoom = (zoom) =>
    createTestConfig([{ data: new File(['x'], 'test.docx', { type: DOCX }), name: 'test.docx', type: DOCX }], {
      zoom,
    });

  it('defaults activeZoom to 100 when zoom.initial is absent', async () => {
    await store.init(configWithZoom(undefined));
    expect(store.activeZoom).toBe(100);
  });

  it('seeds activeZoom from zoom.initial before documents initialize', async () => {
    await store.init(configWithZoom({ initial: 50 }));
    expect(store.activeZoom).toBe(50);
  });

  it('ignores invalid zoom.initial values with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await store.init(configWithZoom({ initial: 0 }));
    expect(store.activeZoom).toBe(100);

    await store.init(configWithZoom({ initial: -25 }));
    expect(store.activeZoom).toBe(100);

    await store.init(configWithZoom({ initial: Number.NaN }));
    expect(store.activeZoom).toBe(100);

    await store.init(configWithZoom({ initial: '75' }));
    expect(store.activeZoom).toBe(100);

    expect(warn).toHaveBeenCalledTimes(4);
    warn.mockRestore();
  });
});

describe('SuperDoc Store - zoom.mode seeding', () => {
  let store;

  beforeEach(() => {
    setActivePinia(createPinia());
    store = useSuperdocStore();
  });

  const configWithZoom = (zoom) =>
    createTestConfig([{ data: new File(['x'], 'test.docx', { type: DOCX }), name: 'test.docx', type: DOCX }], {
      zoom,
    });

  it('defaults zoomMode to manual', async () => {
    await store.init(configWithZoom(undefined));
    expect(store.zoomMode).toBe('manual');
  });

  it('seeds zoomMode from zoom.mode', async () => {
    await store.init(configWithZoom({ mode: 'fit-width' }));
    expect(store.zoomMode).toBe('fit-width');
  });

  it('ignores invalid zoom.mode values with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await store.init(configWithZoom({ mode: 'fit-page' }));
    expect(store.zoomMode).toBe('manual');
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('starts with null viewport metrics', async () => {
    await store.init(configWithZoom(undefined));
    expect(store.viewportMetrics).toBeNull();
  });
});
