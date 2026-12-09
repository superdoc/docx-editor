/* @vitest-environment jsdom */

// A mounted editor under JSDOM globals: `window` and `document` exist, so the editor
// view and its image registration run, but the code runs in Node. Image sources from
// imported HTML and Markdown are not fetched. `fetch` is stubbed, so no request leaves the test.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Editor } from '@core/Editor.js';

const PNG_BYTES = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
);

const SOURCES = ['http://127.0.0.1:9/http.png', 'file:///tmp/superdoc-test/file.png', 'images/relative.png'];

const openMountedEditor = (options) => {
  const element = document.createElement('div');
  document.body.appendChild(element);
  return Editor.open(undefined, { element, ...options });
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('image sources from imported HTML and Markdown in a mounted editor under JSDOM', () => {
  let fetchSpy;

  beforeEach(() => {
    fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(PNG_BYTES, { headers: { 'content-type': 'image/png' } }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not fetch image sources from the html option or inserted HTML', async () => {
    const [first, ...rest] = SOURCES;
    const editor = await openMountedEditor({ html: `<p><img src="${first}"></p>` });
    expect(editor.options.isHeadless).toBe(false);
    for (const src of rest) {
      editor.commands.insertContent(`<p><img src="${src}"></p>`, { contentType: 'html' });
    }
    await settle();

    expect(fetchSpy).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('does not fetch image sources from the markdown option or inserted Markdown', async () => {
    const [first, ...rest] = SOURCES;
    const editor = await openMountedEditor({ markdown: `![first](${first})` });
    for (const src of rest) {
      editor.commands.insertContent(`![inserted](${src})`, { contentType: 'markdown' });
    }
    await settle();

    expect(fetchSpy).not.toHaveBeenCalled();
    editor.destroy();
  });
});
