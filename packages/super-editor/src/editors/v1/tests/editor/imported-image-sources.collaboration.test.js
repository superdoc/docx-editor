// Two headless peers in a shared room, plus a late joiner: HTML inserted on one peer
// with an image source that is not a data URI converges without that image, the
// shared media map never holds the source, and no peer fetches it on export.
// `fetch` is stubbed, so no request leaves the test.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Doc as YDoc, applyUpdate, encodeStateAsUpdate } from 'yjs';
import JSZip from 'jszip';
import { Editor } from '@core/Editor.js';
import { getStarterExtensions } from '@extensions/index.js';
import { loadTestDataForEditorTests } from '@tests/helpers/helpers.js';

const DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const REMOTE_SRC = 'http://127.0.0.1:9/remote.png';

const connect = (left, right) => {
  left.on('update', (update, origin) => {
    if (origin !== right) applyUpdate(right, update, left);
  });
  right.on('update', (update, origin) => {
    if (origin !== left) applyUpdate(left, update, right);
  });
};

const waitFor = async (predicate, timeoutMs = 2000) => {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for peers to converge');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const imageSources = (editor) => {
  const sources = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'image') sources.push(node.attrs.src);
  });
  return sources;
};

describe('image sources from imported HTML in a shared room outside the browser', () => {
  const editors = [];
  let fetchSpy;

  const openPeer = async (ydoc) => {
    const { docx, mediaFiles, fonts } = await loadTestDataForEditorTests('blank-doc.docx');
    const editor = new Editor({
      isHeadless: true,
      mode: 'docx',
      documentId: 'imported-image-sources-room',
      extensions: getStarterExtensions(),
      ydoc,
      content: docx,
      mediaFiles,
      fonts,
    });
    editors.push(editor);
    return editor;
  };

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new Uint8Array([1, 2, 3])));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    vi.restoreAllMocks();
  });

  it('converges on every peer without the image and without fetching it', async () => {
    const ydocA = new YDoc({ gc: false });
    const ydocB = new YDoc({ gc: false });
    connect(ydocA, ydocB);
    const peerA = await openPeer(ydocA);
    const peerB = await openPeer(ydocB);

    peerA.commands.insertContent(
      `<p>shared <img src="${REMOTE_SRC}" width="10" height="10"> and <img src="${DATA_URI}" width="10" height="10"></p>`,
      { contentType: 'html' },
    );
    await waitFor(() => peerB.state.doc.textContent.includes('shared'));

    const ydocC = new YDoc({ gc: false });
    applyUpdate(ydocC, encodeStateAsUpdate(ydocA));
    const lateJoiner = await openPeer(ydocC);
    await waitFor(() => lateJoiner.state.doc.textContent.includes('shared'));

    for (const peer of [peerA, peerB, lateJoiner]) {
      expect(imageSources(peer)).toHaveLength(1);
    }
    for (const value of ydocA.getMap('media').values()) {
      expect(value).toMatch(/^data:/);
    }

    for (const peer of [peerA, peerB, lateJoiner]) {
      await JSZip.loadAsync(await peer.exportDocx());
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
