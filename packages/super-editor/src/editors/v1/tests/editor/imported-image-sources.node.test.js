/* @vitest-environment node */

// Headless editor in Node: image sources from imported HTML and Markdown are not
// fetched, on import or on export. `fetch` is stubbed, so no request leaves the test.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Editor } from '@core/Editor.js';
import { getStarterExtensions } from '@extensions/index.js';
import { markdownToPmFragment } from '@core/helpers/markdown/markdownToPmContent.js';
import { createDOMGlobalsLifecycle } from '../helpers/dom-globals-test-utils.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');
const DATA_URI = `data:image/png;base64,${PNG_BASE64}`;
const FETCHED_MARKER = 'bytes-returned-by-stubbed-fetch';

const SIGNED_QUERY = 'X-Amz-Signature=signed-query-value';

const SOURCES = {
  http: 'http://127.0.0.1:9/http.png',
  https: `https://example.com/https.png?${SIGNED_QUERY}`,
  file: 'file:///tmp/superdoc-test/file.png',
  blob: 'blob:nodedata:00000000-0000-0000-0000-000000000000',
};

const createHeadlessEditor = async (options) => {
  const buffer = await readFile(join(__dirname, '../data', 'blank-doc.docx'));
  const [content, , mediaFiles, fonts] = await Editor.loadXmlData(buffer, true);
  return new Editor({
    mode: 'docx',
    document: new JSDOM('').window.document,
    documentId: 'imported-image-sources',
    extensions: getStarterExtensions(),
    content,
    mediaFiles,
    fonts,
    ...options,
  });
};

const imageSources = (editor) => {
  const sources = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'image') sources.push(node.attrs.src);
  });
  return sources;
};

const exportedMedia = async (editor) => {
  const zip = await JSZip.loadAsync(await editor.exportDocx());
  const files = Object.values(zip.files).filter((file) => file.name.startsWith('word/media/'));
  return Promise.all(files.map(async (file) => Buffer.from(await file.async('uint8array'))));
};

describe('image sources from imported HTML and Markdown in a headless Node editor', () => {
  const domLifecycle = createDOMGlobalsLifecycle();
  let fetchSpy;

  beforeEach(() => {
    domLifecycle.setup();
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(Buffer.concat([PNG_BYTES, Buffer.from(FETCHED_MARKER)]), {
          headers: { 'content-type': 'image/png' },
        }),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    domLifecycle.teardown();
  });

  it.each(Object.entries(SOURCES))('does not fetch a %s image source from HTML on export', async (_, src) => {
    const editor = await createHeadlessEditor({
      html: `<p>before <img src="${src}" width="10" height="10"> after</p>`,
    });

    const sources = imageSources(editor);
    const media = await exportedMedia(editor);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(media.some((bytes) => bytes.includes(FETCHED_MARKER))).toBe(false);
    expect(sources).toEqual([]);
    const warnings = console.warn.mock.calls.map((args) => args.join(' '));
    expect(warnings).toContainEqual(expect.stringContaining(`${new URL(src).protocol} scheme`));
    expect(warnings.some((warning) => warning.includes(src) || warning.includes(SIGNED_QUERY))).toBe(false);
    editor.destroy();
  });

  it.each(Object.entries(SOURCES))('does not fetch a %s image source from Markdown on export', async (_, src) => {
    const editor = await createHeadlessEditor({ markdown: `![block](${src})\n\ntext ![inline](${src}) text` });

    const sources = imageSources(editor);
    const media = await exportedMedia(editor);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(media.some((bytes) => bytes.includes(FETCHED_MARKER))).toBe(false);
    expect(sources).toEqual([]);
    editor.destroy();
  });

  it('reports skipped Markdown images without their source', async () => {
    const editor = await createHeadlessEditor({});
    const { diagnostics } = markdownToPmFragment(
      `![block](${SOURCES.https})\n\ntext ![inline](${SOURCES.https})`,
      editor,
    );

    const messages = diagnostics.filter((d) => d.nodeType === 'image').map((d) => d.message);
    expect(messages).toHaveLength(2);
    for (const message of messages) {
      expect(message).toContain('https: scheme');
      expect(message).not.toContain(SIGNED_QUERY);
    }
    editor.destroy();
  });

  it('does not fetch image sources inserted as HTML or Markdown', async () => {
    const editor = await createHeadlessEditor({});
    for (const src of Object.values(SOURCES)) {
      editor.commands.insertContent(`<p><img src="${src}" width="10" height="10"></p>`, { contentType: 'html' });
      editor.commands.insertContent(`![inserted](${src})`, { contentType: 'markdown' });
    }

    const sources = imageSources(editor);
    const media = await exportedMedia(editor);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(media.some((bytes) => bytes.includes(FETCHED_MARKER))).toBe(false);
    expect(sources).toEqual([]);
    editor.destroy();
  });

  it('still embeds images given as data URIs', async () => {
    const editor = await createHeadlessEditor({
      html: `<p><img src="${DATA_URI}" width="10" height="10"></p>`,
    });
    editor.commands.insertContent(`![inserted](${DATA_URI})`, { contentType: 'markdown' });

    expect(imageSources(editor)).toHaveLength(2);
    const media = await exportedMedia(editor);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(media.filter((bytes) => bytes.equals(PNG_BYTES))).not.toHaveLength(0);
    editor.destroy();
  });

  it('embeds data URIs whose scheme is not lowercase', async () => {
    const editor = await createHeadlessEditor({
      html: `<p><img src="DATA:image/png;base64,${PNG_BASE64}" width="10" height="10"></p>`,
    });
    editor.commands.insertContent(`![inserted](Data:image/png;base64,${PNG_BASE64})`, { contentType: 'markdown' });

    expect(imageSources(editor)).toHaveLength(2);
    const media = await exportedMedia(editor);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(media.filter((bytes) => bytes.equals(PNG_BYTES))).toHaveLength(2);
    editor.destroy();
  });
});
