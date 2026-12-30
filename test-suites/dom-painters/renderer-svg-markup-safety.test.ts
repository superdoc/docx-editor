import './setup-dom.ts';
import { afterEach, beforeEach, describe, expect, it, vi, mock } from 'bun:test';
import type { DrawingGeometry, FlowBlock, Layout, Measure } from '@superdoc/contracts';


const presetMarkup = { override: null as string | null };
import * as actual from '@superdoc/preset-geometry';
import { createTestPainter } from './_test-utils.js';
const originalGetPresetShapeSvg = actual.getPresetShapeSvg;

mock.module('@superdoc/preset-geometry', () => {
  return {
    ...actual,
    getPresetShapeSvg: (options: Parameters<typeof actual.getPresetShapeSvg>[0]) =>
      presetMarkup.override ?? originalGetPresetShapeSvg(options),
  };
});



const HOSTILE_PAINT =
  '#FF0000"/><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject><path d="M0 0';
const HOSTILE_THEME_PAINT = '#FF0000"/><FOREIGNOBJECT/><PATH D="M0 0';

const geometry: DrawingGeometry = { width: 100, height: 50, rotation: 0, flipH: false, flipV: false };

function paintShape(mount: HTMLElement, shape: Partial<FlowBlock> & Record<string, unknown>): SVGElement | null {
  const block = {
    kind: 'drawing',
    id: 'svg-safety-shape',
    drawingKind: 'vectorShape',
    geometry,
    ...shape,
  } as FlowBlock;
  const measure: Measure = {
    kind: 'drawing',
    drawingKind: 'vectorShape',
    width: geometry.width,
    height: geometry.height,
    scale: 1,
    naturalWidth: geometry.width,
    naturalHeight: geometry.height,
    geometry,
  };
  const layout: Layout = {
    pageSize: { w: 600, h: 800 },
    pages: [
      {
        number: 1,
        fragments: [
          {
            kind: 'drawing',
            blockId: block.id,
            drawingKind: 'vectorShape',
            x: 50,
            y: 50,
            width: geometry.width,
            height: geometry.height,
            geometry,
            scale: 1,
            isAnchored: false,
          },
        ],
      },
    ],
  };
  createTestPainter({ blocks: [block], measures: [measure] }).paint(layout, mount);
  return mount.querySelector('.superdoc-vector-shape svg');
}

function elementNames(svg: SVGElement): string[] {
  return Array.from(svg.querySelectorAll('*')).map((element) => element.localName);
}

describe('DomPainter SVG markup safety', () => {
  let mount: HTMLElement;

  beforeEach(() => {
    mount = document.createElement('div');
    document.body.appendChild(mount);
    presetMarkup.override = null;
  });

  afterEach(() => {
    mount.remove();
    presetMarkup.override = null;
  });

  it.each([
    ['preset fill', { shapeKind: 'rect', fillColor: HOSTILE_PAINT, strokeColor: '#000000' }],
    ['preset stroke', { shapeKind: 'rect', fillColor: '#00FF00', strokeColor: HOSTILE_PAINT }],
    ['theme-derived preset fill', { shapeKind: 'rect', fillColor: HOSTILE_THEME_PAINT }],
    ['line stroke', { shapeKind: 'line', strokeColor: HOSTILE_PAINT }],
    [
      'custom geometry fill',
      { customGeometry: { paths: [{ d: 'M 0 0 L 100 50 Z', w: 100, h: 50 }] }, fillColor: HOSTILE_PAINT },
    ],
    [
      'custom geometry stroke',
      {
        customGeometry: { paths: [{ d: 'M 0 0 L 100 50 Z', w: 100, h: 50 }] },
        fillColor: '#00FF00',
        strokeColor: HOSTILE_PAINT,
        strokeWidth: 2,
      },
    ],
  ])('keeps a hostile %s value from adding elements', (_label, shape) => {
    const svg = paintShape(mount, shape);

    expect(svg).not.toBeNull();
    expect(elementNames(svg!).every((name) => name === 'path' || name === 'line' || name === 'defs')).toBe(true);
    expect(svg!.outerHTML.toLowerCase()).not.toContain('foreignobject');
    svg!.querySelectorAll('[fill], [stroke]').forEach((element) => {
      expect(element.getAttribute('fill') ?? '').not.toContain('"');
      expect(element.getAttribute('stroke') ?? '').not.toContain('"');
    });
  });

  it('falls back to the default paint when a custom geometry color is invalid', () => {
    const svg = paintShape(mount, {
      customGeometry: { paths: [{ d: 'M 0 0 L 100 50 Z', w: 100, h: 50 }] },
      fillColor: HOSTILE_PAINT,
      strokeColor: HOSTILE_PAINT,
    });

    const path = svg!.querySelector('path')!;
    expect(path.getAttribute('fill')).toBe('#000000');
    expect(path.getAttribute('stroke')).toBe('#000000');
  });

  it('escapes custom geometry path data instead of parsing it as markup', () => {
    const hostilePath = 'M 0 0 L 100 50 Z"/><foreignObject/><path d="M 1 1';
    const svg = paintShape(mount, {
      customGeometry: { paths: [{ d: hostilePath, w: 100, h: 50 }] },
      fillColor: '#00FF00',
    });

    expect(elementNames(svg!)).toEqual(['path']);
    expect(svg!.querySelector('path')!.getAttribute('d')).toBe(hostilePath);
  });

  it('renders valid hex, keyword and none paints unchanged', () => {
    const preset = paintShape(mount, { shapeKind: 'rect', fillColor: '#FF0000', strokeColor: 'none' });
    const presetPath = preset!.querySelector('path')!;
    expect(presetPath.getAttribute('fill')).toBe('#FF0000');
    expect(presetPath.getAttribute('stroke')).toBe('none');

    mount.innerHTML = '';
    const custom = paintShape(mount, {
      customGeometry: { paths: [{ d: 'M 0 0 L 100 50 Z', w: 100, h: 50 }] },
      fillColor: 'yellow',
      strokeColor: '#336699CC',
      strokeWidth: 2,
    });
    const customPath = custom!.querySelector('path')!;
    expect(customPath.getAttribute('d')).toBe('M 0 0 L 100 50 Z');
    expect(customPath.getAttribute('fill')).toBe('yellow');
    expect(customPath.getAttribute('stroke')).toBe('#336699CC');
    expect(customPath.getAttribute('stroke-width')).toBe('2');

    mount.innerHTML = '';
    const line = paintShape(mount, { shapeKind: 'line', strokeColor: '#0000FF', strokeWidth: 3 });
    const lineElement = line!.querySelector('line')!;
    expect(lineElement.getAttribute('stroke')).toBe('#0000FF');
    expect(lineElement.getAttribute('stroke-width')).toBe('3');
  });

  it('strips elements and attributes outside the painter allowlist from shape markup', () => {
    presetMarkup.override = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10" onload="alert(1)">
  <foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>
  <a href="javascript:alert(1)"><path d="M0 0 L10 10" /></a>
  <use xlink:href="javascript:alert(1)" />
  <animate attributeName="href" to="javascript:alert(1)" />
  <set attributeName="onclick" to="alert(1)" />
  <script>alert(1)</script>
  <path d="M0 0 L10 0 L10 10 Z" fill="#FF0000" style="fill:url(https://example.invalid/x.svg#p)" href="javascript:alert(1)" xlink:href="#ok" onclick="alert(1)" />
  <path d="M0 0 L10 10" fill="url(https://example.invalid/x.svg#p)" stroke="#000000" />
</svg>`;
    const svg = paintShape(mount, { shapeKind: 'rect', fillColor: '#FF0000' });

    expect(svg).not.toBeNull();
    expect(elementNames(svg!)).toEqual(['path', 'path']);
    expect(svg!.hasAttribute('onload')).toBe(false);
    expect(svg!.hasAttribute('xmlns:xlink')).toBe(false);
    const [filled, outlined] = Array.from(svg!.querySelectorAll('path'));
    expect(Array.from(filled.attributes, (attribute) => attribute.name)).toEqual(['d', 'fill']);
    expect(filled.getAttribute('fill')).toBe('#FF0000');
    expect(outlined.hasAttribute('fill')).toBe(false);
    expect(outlined.getAttribute('stroke')).toBe('#000000');
  });

  it('paints connector line ends with the same resolved stroke as the connector', () => {
    const svg = paintShape(mount, {
      shapeKind: 'straightConnector1',
      strokeColor: 'rgb(255, 0, 0)',
      strokeWidth: 2,
      lineEnds: { head: { type: 'triangle' }, tail: { type: 'oval' } },
    });

    expect(svg).not.toBeNull();
    expect(svg!.querySelector('line')?.getAttribute('stroke')).toBe('#000000');
    const markerShapes = Array.from(svg!.querySelectorAll('marker > *'));
    expect(markerShapes).toHaveLength(2);
    markerShapes.forEach((shape) => expect(shape.getAttribute('fill')).toBe('#000000'));
  });

  it('refuses shape markup whose root is not an SVG element', () => {
    presetMarkup.override = '<html xmlns="http://www.w3.org/1999/xhtml"><path d="M0 0" /></html>';

    expect(paintShape(mount, { shapeKind: 'rect', fillColor: '#FF0000' })).toBeNull();
  });
});
