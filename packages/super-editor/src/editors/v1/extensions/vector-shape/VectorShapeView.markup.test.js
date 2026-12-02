import { afterEach, describe, expect, it, vi } from 'vitest';
import { VectorShapeView } from './VectorShapeView.js';
import { extractFillColor } from '@converter/v3/handlers/wp/helpers/vector-shape-helpers.js';

const BREAKOUT = '"/><img src="x" onerror="globalThis.__sdShapeProbe=1">';

const capturedElements = [];
const realCreateElement = document.createElement.bind(document);

function captureCreatedElements() {
  vi.spyOn(document, 'createElement').mockImplementation((tag, options) => {
    const element = realCreateElement(tag, options);
    capturedElements.push(element);
    return element;
  });
}

function injectedHandlerElements() {
  return capturedElements.flatMap((element) => Array.from(element.querySelectorAll('[onerror], [onload], script')));
}

function buildView(attrs) {
  return new VectorShapeView({
    node: { attrs: { kind: 'star5', width: 100, height: 100, strokeWidth: 1, ...attrs } },
    editor: { view: {}, converter: { pageStyles: { pageMargins: { left: 1 } } } },
    getPos: () => 0,
    decorations: [],
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  capturedElements.length = 0;
});

describe('VectorShapeView preset markup', () => {
  it('does not create live elements from a DOCX srgbClr value', () => {
    const spPr = {
      elements: [
        {
          name: 'a:solidFill',
          elements: [{ name: 'a:srgbClr', attributes: { val: `FF0000${BREAKOUT}` } }],
        },
      ],
    };
    const fillColor = extractFillColor(spPr, null);
    captureCreatedElements();

    buildView({ fillColor });

    expect(injectedHandlerElements()).toEqual([]);
  });

  it('does not create live elements from a collaborator-set stroke color', () => {
    captureCreatedElements();

    buildView({ fillColor: '#ff0000', strokeColor: `#000000${BREAKOUT}` });

    expect(injectedHandlerElements()).toEqual([]);
  });

  it('still renders a preset shape with ordinary colors', () => {
    const view = buildView({ fillColor: '#ff0000', strokeColor: '#000000' });

    const svg = view.dom.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg.querySelector('path')?.getAttribute('fill')).toBe('#ff0000');
  });
});
