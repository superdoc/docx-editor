import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import type { FieldAnnotationRun } from '@superdoc/contracts';
import { renderFieldAnnotationRun } from './field-annotation-run.js';
import { sanitizeAnnotationHtml } from './annotation-html.js';
import type { RunRenderContext } from './types.js';

function makeContext(doc: Document = document): RunRenderContext {
  return {
    doc,
    layoutEpoch: 0,
    showFormattingMarks: false,
    contentControlsChrome: 'default',
    resolvePhysical: (family: string) => family,
    pendingTooltips: new WeakMap(),
    getNextLinkId: () => 'link-0',
    applySdtDataset: () => {},
    buildImageHyperlinkAnchor: (child: HTMLElement) => child,
    resolveTrackedChangesConfig: () => ({}),
    applyTrackedChangeDecorations: () => {},
    resolveRunSdtId: () => null,
    createInlineSdtWrapper: () => doc.createElement('span'),
    syncInlineSdtWrapperTypography: () => {},
    expandSdtWrapperPmRange: () => {},
  } as unknown as RunRenderContext;
}

function renderHtmlAnnotation(rawHtml: string, doc: Document = document): HTMLElement {
  const run: FieldAnnotationRun = {
    kind: 'fieldAnnotation',
    variant: 'html',
    displayLabel: 'Field',
    rawHtml,
    pmStart: 0,
    pmEnd: 1,
  };
  const element = renderFieldAnnotationRun(run, makeContext(doc));
  if (!element) throw new Error('annotation did not render');
  return element;
}

function sanitize(rawHtml: string): string {
  const host = document.createElement('div');
  host.appendChild(sanitizeAnnotationHtml(rawHtml, document));
  return host.innerHTML;
}

describe('HTML field annotation content', () => {
  it.each([
    ['<img src="x" onerror="alert(1)">', '<img src="x">'],
    ['<script>alert(1)</script>ok', 'ok'],
    ['<svg onload="alert(1)"><circle r="1"></circle></svg>ok', 'ok'],
    ['<iframe srcdoc="<script>alert(1)</script>"></iframe>ok', 'ok'],
    ['<a href="javascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href=" JaVaScRiPt:alert(1)">x</a>', '<a>x</a>'],
    ['<img src="data:text/html,<script>alert(1)</script>">', '<img>'],
    ['<p style="background:url(javascript:alert(1))">x</p>', '<p>x</p>'],
    ['<form action="https://evil.test"><button>go</button></form>ok', 'ok'],
    ['<form><input name=localName><input name=childNodes><img src=x onerror="alert(1)"></form>ok', 'ok'],
    ['<form><input name=childNodes><input name=childNodes><img src=x onerror="alert(1)"></form>ok', 'ok'],
    ['<a href="//evil.test/x">x</a><img src="/\\evil.test/p.png">', '<a>x</a><img>'],
    ['<my-widget>x</my-widget>', 'x'],
    ['<p is="x-y">t</p>', '<p>t</p>'],
    ['<span is="x-y" class="c">t</span>', '<span class="c">t</span>'],
    ['<video src="v.mp4" autoplay>a</video><audio src="a.mp3">b</audio>', 'ab'],
    ['<details open><summary>s</summary>d</details>', 'sd'],
  ])('removes active content from %s', (rawHtml, expected) => {
    expect(sanitize(rawHtml)).toBe(expected);
  });

  it('keeps ordinary rich content, safe links, relative and data images', () => {
    const html =
      '<p style="color: red;"><b>Name</b> <a href="https://example.com/a">link</a> <a href="#sec">jump</a></p>' +
      '<img src="logo.png" alt="logo"><img src="data:image/png;base64,iVBORw0KGgo=">';

    const result = sanitize(html);

    expect(result).toContain('<p style="color: red;"><b>Name</b>');
    expect(result).toContain('href="https://example.com/a"');
    expect(result).toContain('href="#sec"');
    expect(result).toContain('src="logo.png"');
    expect(result).toContain('src="data:image/png;base64,iVBORw0KGgo="');
  });

  it('paints a collaborator-supplied payload without event handlers or scripts', () => {
    const element = renderHtmlAnnotation(
      '<b>Signed</b><img src="x" onerror="globalThis.__sdAnnotationProbe=1"><script>globalThis.__sdAnnotationProbe=2</script>',
    );

    expect(element.querySelector('[onerror], script')).toBeNull();
    expect(element.textContent).toContain('Signed');
  });

  it('does not keep the custom element name of an element parsed with an is attribute', () => {
    const fragment = sanitizeAnnotationHtml('<p is="x-y">t</p>', document);
    const host = document.createElement('div');
    host.appendChild(fragment);

    // Serialization writes the is value back out when the element still carries one.
    expect(host.innerHTML).toBe('<p>t</p>');
    expect(host.firstElementChild?.outerHTML).toBe('<p>t</p>');
  });

  it('renders ordinary content with a document from another DOM realm when the global DOM classes are absent', () => {
    const otherWindow = new Window();
    const otherDocument = otherWindow.document as unknown as Document;
    const globals = globalThis as Record<string, unknown>;
    const saved = { Document: globals.Document, Element: globals.Element };
    delete globals.Document;
    delete globals.Element;
    try {
      const element = renderHtmlAnnotation(
        '<p><b>Bold</b> <i>italic</i> <a href="https://example.com">link</a></p><form><input name="childNodes"><img src="x" onerror="1"></form>',
        otherDocument,
      );
      const content = element.querySelector('.annotation-content') ?? element;

      expect(element.ownerDocument).toBe(otherDocument);
      expect(content.querySelector('p b')?.textContent).toBe('Bold');
      expect(content.querySelector('p i')?.textContent).toBe('italic');
      expect(content.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
      expect(content.querySelector('form, input, img, [onerror]')).toBeNull();
    } finally {
      globals.Document = saved.Document;
      globals.Element = saved.Element;
      void otherWindow.happyDOM.close();
    }
  });
});
