// Image sources in imported HTML and Markdown are kept unchanged in a real browser page.
// The test runner is Node, so the runtime check is replaced to act as a browser.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { initTestEditor, loadTestDataForEditorTests } from '@tests/helpers/helpers.js';
import { createDocFromHTML } from '@core/helpers/importHtml.js';
import { createDocFromMarkdown } from '@core/helpers/importMarkdown.js';
import { urlToFile, validateUrlAccessibility } from './imageHelpers/handleUrl.js';

vi.mock('../../utils/isBrowserRuntime.js', () => ({ isBrowserRuntime: () => true }));

vi.mock('./imageHelpers/handleUrl.js', () => ({
  urlToFile: vi.fn(() => Promise.resolve(null)),
  validateUrlAccessibility: vi.fn(() => Promise.resolve(true)),
}));

const REMOTE_SRC = 'https://example.com/picture.png';

const imageSources = (doc) => {
  const sources = [];
  doc.descendants((node) => {
    if (node.type.name === 'image') sources.push(node.attrs.src);
  });
  return sources;
};

describe('HTML import of image sources in a browser', () => {
  let editor;

  beforeEach(async () => {
    vi.spyOn(console, 'warn');
    const { docx, media, mediaFiles, fonts } = await loadTestDataForEditorTests('blank-doc.docx');
    ({ editor } = initTestEditor({ content: docx, media, mediaFiles, fonts }));
  });

  afterEach(() => {
    editor?.destroy();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('keeps remote image sources by default', () => {
    const doc = createDocFromHTML(`<p><img src="${REMOTE_SRC}"></p>`, editor);

    expect(imageSources(doc)).toEqual([REMOTE_SRC]);
    expect(console.warn).not.toHaveBeenCalledWith(expect.stringContaining('Skipped an image'));
  });

  it('keeps remote image sources from Markdown by default', () => {
    const doc = createDocFromMarkdown(`![picture](${REMOTE_SRC})`, editor);

    expect(imageSources(doc)).toEqual([REMOTE_SRC]);
  });

  it('still fetches remote image sources to register them after insertContent', async () => {
    editor.commands.insertContent(`<p><img src="${REMOTE_SRC}"></p>`, { contentType: 'html' });

    await vi.waitFor(() => expect(urlToFile).toHaveBeenCalledWith(REMOTE_SRC));
    expect(validateUrlAccessibility).toHaveBeenCalledWith(REMOTE_SRC);
  });
});
