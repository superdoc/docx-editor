import { describe, expect, it } from 'vitest';
import { DomPainter } from './renderer.js';

const BREAKOUT_FILL =
  '#f00"/><foreignObject width="10" height="10"><iframe xmlns="http://www.w3.org/1999/xhtml" ' +
  'src="javascript:parent.__sdShapeProbe=1"></iframe></foreignObject>' +
  '<a href="javascript:parent.__sdShapeProbe=2"><path d="M0 0"/></a><style>*{display:none}</style><path a="';

type ShapeSvgPainter = {
  tryCreatePresetSvg: (block: unknown) => string | null;
  parseSafeSvg: (markup: string) => SVGElement | null;
};

function shapeSvgPainter(): ShapeSvgPainter {
  const painter = Object.create(DomPainter.prototype) as Record<string, unknown>;
  painter.doc = document;
  return painter as unknown as ShapeSvgPainter;
}

function presetBlock(fillColor: string) {
  return {
    shapeKind: 'star5',
    fillColor,
    strokeColor: '#000000',
    strokeWidth: 1,
    geometry: { width: 100, height: 100 },
  };
}

describe('DomPainter shape SVG', () => {
  it('keeps no embedded, linked or styling content injected through a document fill color', () => {
    const painter = shapeSvgPainter();
    const svg = painter.parseSafeSvg(painter.tryCreatePresetSvg(presetBlock(BREAKOUT_FILL)) ?? '');

    expect(svg).not.toBeNull();
    expect(svg?.querySelector('foreignObject, iframe, a, style')).toBeNull();
    expect(svg?.innerHTML).not.toContain('javascript:');
  });

  it('still renders an ordinary preset shape', () => {
    const painter = shapeSvgPainter();
    const svg = painter.parseSafeSvg(painter.tryCreatePresetSvg(presetBlock('#00ff00')) ?? '');

    expect(svg?.ownerDocument).toBe(document);
    expect(svg?.querySelector('path')?.getAttribute('fill')).toBe('#00ff00');
  });
});
