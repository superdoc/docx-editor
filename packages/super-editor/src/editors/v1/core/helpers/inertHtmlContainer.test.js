// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sanitizeHtml } from '../InputRule.js';
import { createInertContainer } from './inertHtmlContainer.js';

const PAYLOAD = '<p>Hello<img src="x" onerror="globalThis.__sdPasteProbe=1"></p><svg onload="1"></svg>';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createInertContainer', () => {
  it('creates a container outside the live document', () => {
    const container = createInertContainer(document);

    expect(container.ownerDocument).not.toBe(document);
    expect(container.localName).toBe('div');
  });
});

describe('sanitizeHtml', () => {
  it('parses pasted or exported HTML without creating live elements from it', () => {
    const liveElements = [];
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) => {
      const element = realCreateElement(tag, options);
      liveElements.push(element);
      return element;
    });

    const container = sanitizeHtml(PAYLOAD);

    expect(liveElements.flatMap((element) => Array.from(element.querySelectorAll('img')))).toEqual([]);
    expect(container.ownerDocument).not.toBe(document);
  });

  it('removes noscript and other raw-text elements that can change meaning when re-parsed live', () => {
    const container = sanitizeHtml(
      '<p>kept</p><noscript><p title="</noscript><img src=x onerror=alert(1)>"></p></noscript>' +
        '<template><img src=x onerror=1></template><iframe srcdoc="x"></iframe><textarea>&lt;img&gt;</textarea>',
    );

    expect(container.querySelector('noscript, template, iframe, textarea, [onerror]')).toBeNull();
    expect(container.innerHTML).not.toContain('onerror');
    expect(container.querySelector('p')?.textContent).toBe('kept');
  });

  it('removes event handler attributes so later innerHTML copies stay inert', () => {
    const container = sanitizeHtml(PAYLOAD);

    expect(container.querySelector('[onerror], [onload], svg')).toBeNull();
    expect(container.querySelector('p')?.textContent).toBe('Hello');
    expect(container.querySelector('img')?.getAttribute('src')).toBe('x');
  });
});
