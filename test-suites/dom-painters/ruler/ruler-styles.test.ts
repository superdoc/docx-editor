import '../setup-dom.ts';
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
const createTestDocument = (): Document => document.implementation.createHTMLDocument('painter-test');

import { ensureRulerStyles, _resetRulerStylesInjection } from '../../../packages/layout-engine/painters/dom/src/ruler/ruler-styles.js';

describe('ensureRulerStyles', () => {
  let doc: Document;

  beforeEach(() => {
    _resetRulerStylesInjection();

    doc = createTestDocument();
  });

  afterEach(() => {
    _resetRulerStylesInjection();
  });

  it('injects styles into the document head', () => {
    ensureRulerStyles(doc);

    const styleElement = doc.querySelector('style[data-superdoc-ruler-styles]');
    expect(styleElement).not.toBeNull();
  });

  it('injects styles only once when called multiple times', () => {
    ensureRulerStyles(doc);
    ensureRulerStyles(doc);
    ensureRulerStyles(doc);

    const styleElements = doc.querySelectorAll('style[data-superdoc-ruler-styles]');
    expect(styleElements.length).toBe(1);
  });

  it('adds data attribute to style element', () => {
    ensureRulerStyles(doc);

    const styleElement = doc.querySelector('style[data-superdoc-ruler-styles]');
    expect(styleElement?.getAttribute('data-superdoc-ruler-styles')).toBe('true');
  });

  it('injects the ruler stylesheet', async () => {
    ensureRulerStyles(doc);

    const styleElement = doc.querySelector('style[data-superdoc-ruler-styles]');
    expect(styleElement?.textContent).toBe(await Bun.file(new URL('__snapshots__/ruler-styles/stylesheet.txt', import.meta.url)).text());
  });

  it('appends style element to document head', () => {
    const initialHeadChildCount = doc.head.children.length;

    ensureRulerStyles(doc);

    expect(doc.head.children.length).toBe(initialHeadChildCount + 1);

    const lastChild = doc.head.lastElementChild;
    expect(lastChild?.tagName).toBe('STYLE');
    expect(lastChild?.getAttribute('data-superdoc-ruler-styles')).toBe('true');
  });

  it('does nothing when document is null', () => {
    expect(() => {
      ensureRulerStyles(null);
    }).not.toThrow();
  });

  it('does nothing when document is undefined', () => {
    expect(() => {
      ensureRulerStyles(undefined);
    }).not.toThrow();
  });

  it('handles document without head gracefully', () => {
    const minimalDoc = createTestDocument();
    minimalDoc.head.remove();

    expect(() => {
      ensureRulerStyles(minimalDoc);
    }).not.toThrow();
  });

  describe('multiple document instances', () => {
    it('injects styles separately for different documents', () => {
      const doc1 = createTestDocument();

      const doc2 = createTestDocument();

      ensureRulerStyles(doc1);

      const styleInDoc2Before = doc2.querySelector('style[data-superdoc-ruler-styles]');
      expect(styleInDoc2Before).toBeNull();

      ensureRulerStyles(doc2);

      const styleInDoc2After = doc2.querySelector('style[data-superdoc-ruler-styles]');
      expect(styleInDoc2After).toBeNull();
    });
  });
});
