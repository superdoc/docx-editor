import { describe, expect, it } from 'vitest';
import { parseSvgMarkup } from './parse-svg-markup.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

describe('parseSvgMarkup', () => {
  it('returns an SVG owned by the target document', () => {
    const svg = parseSvgMarkup('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0"/></svg>');

    expect(svg?.ownerDocument).toBe(document);
    expect(svg?.getAttribute('viewBox')).toBe('0 0 10 10');
    expect(svg?.querySelector('path')).not.toBeNull();
  });

  it('keeps no HTML element or handler when an attribute value breaks out of the SVG', () => {
    const svg = parseSvgMarkup('<svg viewBox="0 0 10 10"><path fill="#f00"/><img src="x" onerror="alert(1)"></svg>');

    expect(svg?.querySelector('[onerror]')).toBeNull();
    expect(Array.from(svg?.querySelectorAll('*') ?? []).every((el) => el.namespaceURI === SVG_NAMESPACE)).toBe(true);
  });

  it('removes event handlers on the root and descendants', () => {
    const svg = parseSvgMarkup('<svg onload="alert(1)"><path d="M0 0" onclick="alert(1)"/></svg>');

    expect(svg?.hasAttribute('onload')).toBe(false);
    expect(svg?.querySelector('[onclick]')).toBeNull();
    expect(svg?.querySelector('path')).not.toBeNull();
  });

  it('removes scripts and foreign content', () => {
    expect(parseSvgMarkup('<svg><script>alert(1)</script></svg>')?.querySelector('script')).toBeNull();
    expect(
      parseSvgMarkup('<svg><foreignObject><p>x</p></foreignObject></svg>')?.querySelector('foreignObject'),
    ).toBeNull();
  });

  it('keeps only shape elements and their presentation attributes', () => {
    const svg = parseSvgMarkup(
      '<svg viewBox="0 0 10 10"><path d="M1 1" fill="#f00" style="x" class="y"/>' +
        '<a href="javascript:alert(1)"><path d="M0 0"/></a><use href="#shape"/><animate attributeName="fill"/>' +
        '<style>body{display:none}</style></svg>',
    );

    expect(svg?.querySelector('a, use, style, animate')).toBeNull();
    const path = svg?.querySelector('path');
    expect(path?.getAttribute('fill')).toBe('#f00');
    expect(path?.hasAttribute('style')).toBe(false);
    expect(path?.hasAttribute('class')).toBe(false);
    expect(svg?.getAttribute('viewBox')).toBe('0 0 10 10');
  });

  it('drops paint that references an external resource', () => {
    const svg = parseSvgMarkup(
      '<svg><path d="M0 0" fill="url(https://example.com/x.svg#a)" stroke="url(#grad)"/></svg>',
    );

    expect(svg?.querySelector('path')?.hasAttribute('fill')).toBe(false);
    expect(svg?.querySelector('path')?.getAttribute('stroke')).toBe('url(#grad)');
  });

  it('returns null when the markup has no SVG', () => {
    expect(parseSvgMarkup('<img src="x" onerror="alert(1)">')).toBeNull();
    expect(parseSvgMarkup('')).toBeNull();
  });
});
