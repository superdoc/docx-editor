import './setup-dom.ts';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
  applyParagraphBorderStyles,
  computeBetweenBorderFlags,
  createParagraphDecorationLayers,
  getParagraphBorderBox,
  computeBorderSpaceExpansion,
  type BetweenBorderInfo,
} from '../../packages/layout-engine/painters/dom/src/paragraph/borders/index.js';
import { hashParagraphBorders } from '../../packages/layout-engine/painters/dom/src/paragraph-hash-utils.js';

const betweenOn: BetweenBorderInfo = {
  showBetweenBorder: true,
  suppressTopBorder: false,
  suppressBottomBorder: false,
  gapBelow: 0,
};
const betweenOff: BetweenBorderInfo = {
  showBetweenBorder: false,
  suppressTopBorder: false,
  suppressBottomBorder: false,
  gapBelow: 0,
};
import { createTestPainter as createDomPainter } from './_test-utils.js';
import type {
  ParagraphBorders,
  ParagraphBorder,
  ParagraphBlock,
  Fragment,
  FlowBlock,
  Layout,
  Measure,
  ParaFragment,
  ImageFragment,
  ResolvedPaintItem,
  ResolvedFragmentItem,
} from '@superdoc/contracts';

const makeParagraphBlock = (id: string, borders?: ParagraphBorders): ParagraphBlock => ({
  kind: 'paragraph',
  id,
  runs: [],
  attrs: borders ? { borders } : undefined,
});

type TestBlockList = ReadonlyArray<ParagraphBlock>;

const buildLookup = (entries: { block: ParagraphBlock; measure?: unknown }[]): TestBlockList =>
  entries.map((e) => e.block);

const buildResolvedItems = (fragments: readonly Fragment[], blocks: TestBlockList): ResolvedPaintItem[] => {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  return fragments.map((fragment, index): ResolvedPaintItem => {
    const block = byId.get(fragment.blockId);
    let borders: ParagraphBorders | undefined;

    if (fragment.kind === 'para' && block?.kind === 'paragraph') {
      borders = block.attrs?.borders;
    }

    const item: ResolvedFragmentItem = {
      kind: 'fragment',
      id: `item:${index}`,
      pageIndex: 0,
      x: fragment.x,
      y: fragment.y,
      width: fragment.width,
      height: 'height' in fragment && typeof fragment.height === 'number' ? fragment.height : 0,
      fragmentKind: fragment.kind,
      fragment,
      blockId: fragment.blockId,
      fragmentIndex: index,
      paragraphBorders: borders,
      paragraphBorderHash: borders ? hashParagraphBorders(borders) : undefined,
    };
    return item;
  });
};

const runFlags = (fragments: readonly Fragment[], blocks: TestBlockList) =>
  computeBetweenBorderFlags(buildResolvedItems(fragments, blocks));

const paraFragment = (blockId: string, overrides?: Partial<ParaFragment>): ParaFragment => ({
  kind: 'para',
  blockId,
  fromLine: 0,
  toLine: 1,
  x: 0,
  y: 0,
  width: 100,
  ...overrides,
});

const imageFragment = (blockId: string): ImageFragment => ({
  kind: 'image',
  blockId,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
});

const MATCHING_BORDERS: ParagraphBorders = {
  top: { style: 'solid', width: 1, color: '#000' },
  bottom: { style: 'solid', width: 1, color: '#000' },
  between: { style: 'solid', width: 1, color: '#000' },
};

describe('applyParagraphBorderStyles — between borders', () => {
  const el = () => document.createElement('div');

  it('does not apply between border when showBetweenBorder is false', () => {
    const e = el();
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      between: { style: 'solid', width: 2, color: '#FF0000' },
    };
    applyParagraphBorderStyles(e, borders, betweenOff);
    expect(e.style.getPropertyValue('border-top-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('');
  });

  it('does not apply between border when showBetweenBorder is undefined', () => {
    const e = el();
    applyParagraphBorderStyles(e, { between: { style: 'solid', width: 2, color: '#F00' } });
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('');
  });

  it('applies between border as bottom border when showBetweenBorder is true', () => {
    const e = el();
    applyParagraphBorderStyles(e, { between: { style: 'dashed', width: 3, color: '#0F0' } }, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('dashed');
    expect(e.style.getPropertyValue('border-bottom-width')).toBe('3px');
    expect(e.style.getPropertyValue('border-bottom-color')).toBe('#0F0');
  });

  it('overwrites normal bottom border when between is active', () => {
    const e = el();
    applyParagraphBorderStyles(
      e,
      { bottom: { style: 'solid', width: 1, color: '#000' }, between: { style: 'double', width: 4, color: '#F00' } },
      betweenOn,
    );
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('double');
    expect(e.style.getPropertyValue('border-bottom-width')).toBe('4px');
    expect(e.style.getPropertyValue('border-bottom-color')).toBe('#F00');
  });

  it('preserves normal bottom border when showBetweenBorder is false', () => {
    const e = el();
    applyParagraphBorderStyles(
      e,
      { bottom: { style: 'solid', width: 1, color: '#000' }, between: { style: 'double', width: 4, color: '#F00' } },
      betweenOff,
    );
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-bottom-width')).toBe('1px');
    expect(e.style.getPropertyValue('border-bottom-color')).toBe('#000');
  });

  it('applies all four sides plus between when active', () => {
    const e = el();
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      right: { style: 'solid', width: 1, color: '#000' },
      bottom: { style: 'solid', width: 1, color: '#000' },
      left: { style: 'solid', width: 1, color: '#000' },
      between: { style: 'dashed', width: 2, color: '#F00' },
    };
    applyParagraphBorderStyles(e, borders, betweenOn);
    expect(e.style.getPropertyValue('border-top-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-right-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-left-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('dashed');
    expect(e.style.getPropertyValue('border-bottom-width')).toBe('2px');
  });

  it('handles between border with none style', () => {
    const e = el();
    applyParagraphBorderStyles(e, { between: { style: 'none', width: 0, color: '#000' } }, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('none');
    expect(e.style.getPropertyValue('border-bottom-width')).toBe('0px');
  });

  it('defaults width to 1px when between border has no width', () => {
    const e = el();
    applyParagraphBorderStyles(e, { between: { style: 'solid', color: '#F00' } }, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-width')).toBe('1px');
  });

  it('defaults color to #000 when between border has no color', () => {
    const e = el();
    applyParagraphBorderStyles(e, { between: { style: 'solid', width: 2 } }, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-color')).toBe('#000');
  });

  it('defaults style to solid when between border has no style', () => {
    const e = el();
    applyParagraphBorderStyles(e, { between: { width: 2, color: '#F00' } }, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('solid');
  });

  it('handles between border with only width', () => {
    const e = el();
    applyParagraphBorderStyles(e, { between: { width: 5 } }, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-bottom-width')).toBe('5px');
    expect(e.style.getPropertyValue('border-bottom-color')).toBe('#000');
  });

  it('clamps negative width to 0px', () => {
    const e = el();
    applyParagraphBorderStyles(e, { between: { style: 'solid', width: -3 } }, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-width')).toBe('0px');
  });

  it('handles width=0 (renders as zero-width border)', () => {
    const e = el();
    applyParagraphBorderStyles(e, { between: { style: 'solid', width: 0 } }, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-width')).toBe('0px');
  });

  it('no-ops when showBetweenBorder=true but borders.between is undefined', () => {
    const e = el();
    applyParagraphBorderStyles(e, { top: { style: 'solid', width: 1 } }, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('');
  });

  it('no-ops when borders is undefined', () => {
    const e = el();
    applyParagraphBorderStyles(e, undefined, betweenOn);
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('');
  });

  it('skips top border when suppressTopBorder is true', () => {
    const e = el();
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 2, color: '#F00' },
      left: { style: 'solid', width: 1, color: '#000' },
      right: { style: 'solid', width: 1, color: '#000' },
    };
    const info: BetweenBorderInfo = {
      showBetweenBorder: false,
      suppressTopBorder: true,
      suppressBottomBorder: false,
      gapBelow: 0,
    };
    applyParagraphBorderStyles(e, borders, info);
    expect(e.style.getPropertyValue('border-top-style')).toBe('');
    expect(e.style.getPropertyValue('border-left-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-right-style')).toBe('solid');
  });

  it('applies top border normally when suppressTopBorder is false', () => {
    const e = el();
    const borders: ParagraphBorders = {
      top: { style: 'dashed', width: 3, color: '#0F0' },
    };
    applyParagraphBorderStyles(e, borders, betweenOff);
    expect(e.style.getPropertyValue('border-top-style')).toBe('dashed');
    expect(e.style.getPropertyValue('border-top-width')).toBe('3px');
  });

  it('skips bottom border when suppressBottomBorder is true', () => {
    const e = el();
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      bottom: { style: 'solid', width: 2, color: '#F00' },
      left: { style: 'solid', width: 1, color: '#000' },
      right: { style: 'solid', width: 1, color: '#000' },
    };
    const info: BetweenBorderInfo = {
      showBetweenBorder: false,
      suppressTopBorder: false,
      suppressBottomBorder: true,
      gapBelow: 10,
    };
    applyParagraphBorderStyles(e, borders, info);
    expect(e.style.getPropertyValue('border-top-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-left-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-right-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('');
  });

  it('suppresses both top and bottom for middle fragment in nil/none group', () => {
    const e = el();
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      bottom: { style: 'solid', width: 1, color: '#000' },
      left: { style: 'solid', width: 1, color: '#000' },
      right: { style: 'solid', width: 1, color: '#000' },
    };
    const info: BetweenBorderInfo = {
      showBetweenBorder: false,
      suppressTopBorder: true,
      suppressBottomBorder: true,
      gapBelow: 10,
    };
    applyParagraphBorderStyles(e, borders, info);
    expect(e.style.getPropertyValue('border-top-style')).toBe('');
    expect(e.style.getPropertyValue('border-bottom-style')).toBe('');
    expect(e.style.getPropertyValue('border-left-style')).toBe('solid');
    expect(e.style.getPropertyValue('border-right-style')).toBe('solid');
  });
});

describe('createParagraphDecorationLayers — gap extension', () => {
  it('sets bottom to negative gapBelow when showBetweenBorder is true', () => {
    const attrs = { borders: { top: { style: 'solid' as const, width: 1 } }, shading: { fill: '#EEE' } };
    const info: BetweenBorderInfo = {
      showBetweenBorder: true,
      suppressTopBorder: false,
      suppressBottomBorder: false,
      gapBelow: 8,
    };
    const { borderLayer, shadingLayer } = createParagraphDecorationLayers(document, 400, attrs, info);
    expect(borderLayer!.style.bottom).toBe('-8px');
    expect(shadingLayer!.style.bottom).toBe('-8px');
  });

  it('sets bottom to 0px when gapBelow is 0', () => {
    const attrs = { borders: { top: { style: 'solid' as const, width: 1 } } };
    const info: BetweenBorderInfo = {
      showBetweenBorder: true,
      suppressTopBorder: false,
      suppressBottomBorder: false,
      gapBelow: 0,
    };
    const { borderLayer } = createParagraphDecorationLayers(document, 400, attrs, info);
    expect(borderLayer!.style.bottom).toBe('0px');
  });

  it('sets bottom to 0px when betweenInfo is undefined', () => {
    const attrs = { borders: { top: { style: 'solid' as const, width: 1 } } };
    const { borderLayer } = createParagraphDecorationLayers(document, 400, attrs);
    expect(borderLayer!.style.bottom).toBe('0px');
  });

  it('sets bottom to 0px when showBetweenBorder is false and suppressBottomBorder is false', () => {
    const attrs = { borders: { top: { style: 'solid' as const, width: 1 } } };
    const info: BetweenBorderInfo = {
      showBetweenBorder: false,
      suppressTopBorder: true,
      suppressBottomBorder: false,
      gapBelow: 12,
    };
    const { borderLayer } = createParagraphDecorationLayers(document, 400, attrs, info);
    expect(borderLayer!.style.bottom).toBe('0px');
  });

  it('sets bottom to negative gapBelow when suppressBottomBorder is true (nil/none between group)', () => {
    const attrs = {
      borders: { top: { style: 'solid' as const, width: 1 }, bottom: { style: 'solid' as const, width: 1 } },
    };
    const info: BetweenBorderInfo = {
      showBetweenBorder: false,
      suppressTopBorder: false,
      suppressBottomBorder: true,
      gapBelow: 10,
    };
    const { borderLayer } = createParagraphDecorationLayers(document, 400, attrs, info);
    expect(borderLayer!.style.bottom).toBe('-10px');
  });
});

describe('computeBetweenBorderFlags', () => {
  it('flags index when two adjacent paragraphs have matching between borders', () => {
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const b2 = makeParagraphBlock('b2', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2')];

    const flags = runFlags(fragments, lookup);
    expect(flags.has(0)).toBe(true);
    expect(flags.get(0)?.showBetweenBorder).toBe(true);
    expect(flags.has(1)).toBe(true);
    expect(flags.get(1)?.suppressTopBorder).toBe(true);
    expect(flags.size).toBe(2);
  });

  it('groups identical borders even when between border is not defined', () => {
    const noBetween: ParagraphBorders = { top: { style: 'solid', width: 1 } };
    const b1 = makeParagraphBlock('b1', noBetween);
    const b2 = makeParagraphBlock('b2', noBetween);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2')];

    const flags = runFlags(fragments, lookup);
    expect(flags.size).toBe(2);
    expect(flags.get(0)?.suppressBottomBorder).toBe(true);
    expect(flags.get(0)?.showBetweenBorder).toBe(false);
    expect(flags.get(1)?.suppressTopBorder).toBe(true);
  });

  it('does not flag when border definitions do not match', () => {
    const borders1: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      between: { style: 'solid', width: 1, color: '#000' },
    };
    const borders2: ParagraphBorders = {
      top: { style: 'dashed', width: 2, color: '#F00' },
      between: { style: 'dashed', width: 2, color: '#F00' },
    };
    const b1 = makeParagraphBlock('b1', borders1);
    const b2 = makeParagraphBlock('b2', borders2);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2')];

    expect(runFlags(fragments, lookup).size).toBe(0);
  });

  it('does not flag when fragment continuesOnNext (page split)', () => {
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const b2 = makeParagraphBlock('b2', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1', { continuesOnNext: true }), paraFragment('b2')];

    expect(runFlags(fragments, lookup).size).toBe(0);
  });

  it('does not flag when next fragment continuesFromPrev (page split continuation)', () => {
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const b2 = makeParagraphBlock('b2', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2', { continuesFromPrev: true })];

    expect(runFlags(fragments, lookup).size).toBe(0);
  });

  it('does not flag same blockId para fragments (same paragraph split across lines)', () => {
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b1 }]);
    const fragments: Fragment[] = [
      paraFragment('b1', { fromLine: 0, toLine: 3 }),
      paraFragment('b1', { fromLine: 3, toLine: 6 }),
    ];

    expect(runFlags(fragments, lookup).size).toBe(0);
  });

  it('skips image fragments', () => {
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const b2 = makeParagraphBlock('b2', MATCHING_BORDERS);
    const imgBlock: ParagraphBlock = { kind: 'paragraph', id: 'img1', runs: [] };
    const lookup = buildLookup([{ block: b1 }, { block: imgBlock }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), imageFragment('img1'), paraFragment('b2')];

    const flags = runFlags(fragments, lookup);
    expect(flags.has(0)).toBe(false);
    expect(flags.size).toBe(0);
  });

  it('flags all boundaries in a chain of three matching paragraphs', () => {
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const b2 = makeParagraphBlock('b2', MATCHING_BORDERS);
    const b3 = makeParagraphBlock('b3', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }, { block: b3 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2'), paraFragment('b3')];

    const flags = runFlags(fragments, lookup);
    expect(flags.has(0)).toBe(true);
    expect(flags.get(0)?.showBetweenBorder).toBe(true);
    expect(flags.has(1)).toBe(true);
    expect(flags.get(1)?.showBetweenBorder).toBe(true);
    expect(flags.get(1)?.suppressTopBorder).toBe(true);
    expect(flags.has(2)).toBe(true);
    expect(flags.get(2)?.suppressTopBorder).toBe(true);
    expect(flags.get(2)?.showBetweenBorder).toBe(false);
    expect(flags.size).toBe(3);
  });

  it('breaks chain when middle paragraph has different borders', () => {
    const different: ParagraphBorders = {
      top: { style: 'dashed', width: 3, color: '#F00' },
      between: { style: 'dashed', width: 3, color: '#F00' },
    };
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const b2 = makeParagraphBlock('b2', different);
    const b3 = makeParagraphBlock('b3', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }, { block: b3 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2'), paraFragment('b3')];

    const flags = runFlags(fragments, lookup);
    expect(flags.size).toBe(0);
  });

  it('does not flag when only first fragment has between border', () => {
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const noB: ParagraphBorders = { top: { style: 'solid', width: 1, color: '#000' } };
    const b2 = makeParagraphBlock('b2', noB);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2')];

    expect(runFlags(fragments, lookup).size).toBe(0);
  });

  it('does not flag when only second fragment has between border', () => {
    const noB: ParagraphBorders = { top: { style: 'solid', width: 1, color: '#000' } };
    const b1 = makeParagraphBlock('b1', noB);
    const b2 = makeParagraphBlock('b2', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2')];

    expect(runFlags(fragments, lookup).size).toBe(0);
  });

  it('returns empty set for empty fragment list', () => {
    const lookup = buildLookup([]);
    expect(runFlags([], lookup).size).toBe(0);
  });

  it('returns empty set for single fragment', () => {
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b1 }]);
    expect(runFlags([paraFragment('b1')], lookup).size).toBe(0);
  });

  it('handles missing blockId in lookup gracefully', () => {
    const b2 = makeParagraphBlock('b2', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2')];

    expect(runFlags(fragments, lookup).size).toBe(0);
  });

  it('does not flag when between borders match but other sides differ (different group)', () => {
    const borders1: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      between: { style: 'solid', width: 1, color: '#000' },
    };
    const borders2: ParagraphBorders = {
      top: { style: 'solid', width: 2, color: '#F00' },
      between: { style: 'solid', width: 1, color: '#000' },
    };
    const b1 = makeParagraphBlock('b1', borders1);
    const b2 = makeParagraphBlock('b2', borders2);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2')];

    expect(runFlags(fragments, lookup).size).toBe(0);
  });

  it('last fragment on page is never flagged (no next to pair with)', () => {
    const b1 = makeParagraphBlock('b1', MATCHING_BORDERS);
    const lookup = buildLookup([{ block: b1 }]);
    const fragments: Fragment[] = [paraFragment('b1')];

    const flags = runFlags(fragments, lookup);
    expect(flags.has(0)).toBe(false);
  });

  it('does not group fragments in different columns (different x positions)', () => {
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1 },
      between: { style: 'solid', width: 1 },
    };
    const b1 = makeParagraphBlock('b1', borders);
    const b2 = makeParagraphBlock('b2', borders);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1', { y: 100, x: 0 }), paraFragment('b2', { y: 0, x: 300 })];

    const flags = runFlags(fragments, lookup);
    expect(flags.size).toBe(0);
  });

  it('still groups fragments in the same column (same x positions)', () => {
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1 },
      between: { style: 'solid', width: 1 },
    };
    const b1 = makeParagraphBlock('b1', borders);
    const b2 = makeParagraphBlock('b2', borders);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1', { y: 0, x: 50 }), paraFragment('b2', { y: 16, x: 50 })];

    const flags = runFlags(fragments, lookup);
    expect(flags.size).toBe(2);
  });

  it('groups paragraphs with between: {style: "none"} (nil/none between)', () => {
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      right: { style: 'solid', width: 1, color: '#000' },
      bottom: { style: 'solid', width: 1, color: '#000' },
      left: { style: 'solid', width: 1, color: '#000' },
      between: { style: 'none' },
    };
    const b1 = makeParagraphBlock('b1', borders);
    const b2 = makeParagraphBlock('b2', borders);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1', { y: 0 }), paraFragment('b2', { y: 20 })];

    const flags = runFlags(fragments, lookup);
    expect(flags.size).toBe(2);
    expect(flags.get(0)?.showBetweenBorder).toBe(false);
    expect(flags.get(0)?.suppressBottomBorder).toBe(true);
    expect(flags.get(1)?.suppressTopBorder).toBe(true);
    expect(flags.get(1)?.suppressBottomBorder).toBe(false);
  });

  it('groups chain of 3 paragraphs with nil/none between', () => {
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      bottom: { style: 'solid', width: 1, color: '#000' },
      left: { style: 'solid', width: 1, color: '#000' },
      right: { style: 'solid', width: 1, color: '#000' },
      between: { style: 'none' },
    };
    const b1 = makeParagraphBlock('b1', borders);
    const b2 = makeParagraphBlock('b2', borders);
    const b3 = makeParagraphBlock('b3', borders);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }, { block: b3 }]);
    const fragments: Fragment[] = [
      paraFragment('b1', { y: 0 }),
      paraFragment('b2', { y: 20 }),
      paraFragment('b3', { y: 40 }),
    ];

    const flags = runFlags(fragments, lookup);
    expect(flags.size).toBe(3);
    expect(flags.get(0)?.suppressBottomBorder).toBe(true);
    expect(flags.get(0)?.suppressTopBorder).toBe(false);
    expect(flags.get(1)?.suppressTopBorder).toBe(true);
    expect(flags.get(1)?.suppressBottomBorder).toBe(true);
    expect(flags.get(2)?.suppressTopBorder).toBe(true);
    expect(flags.get(2)?.suppressBottomBorder).toBe(false);
  });

  it('does not group nil/none between with real between (different hashes)', () => {
    const nilBetween: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      between: { style: 'none' },
    };
    const realBetween: ParagraphBorders = {
      top: { style: 'solid', width: 1, color: '#000' },
      between: { style: 'solid', width: 1, color: '#000' },
    };
    const b1 = makeParagraphBlock('b1', nilBetween);
    const b2 = makeParagraphBlock('b2', realBetween);
    const lookup = buildLookup([{ block: b1 }, { block: b2 }]);
    const fragments: Fragment[] = [paraFragment('b1'), paraFragment('b2')];

    expect(runFlags(fragments, lookup).size).toBe(0);
  });
});

describe('getParagraphBorderBox', () => {
  const W = 600;

  it('returns full width with no indent', () => {
    const box = getParagraphBorderBox(W);
    expect(box).toEqual({ leftInset: 0, width: W });
  });

  it('returns full width when indent is undefined', () => {
    const box = getParagraphBorderBox(W, undefined);
    expect(box).toEqual({ leftInset: 0, width: W });
  });

  it('insets by left indent', () => {
    const box = getParagraphBorderBox(W, { left: 40 });
    expect(box.leftInset).toBe(40);
    expect(box.width).toBe(W - 40);
  });

  it('insets by right indent', () => {
    const box = getParagraphBorderBox(W, { right: 30 });
    expect(box.leftInset).toBe(0);
    expect(box.width).toBe(W - 30);
  });

  it('insets by both left and right', () => {
    const box = getParagraphBorderBox(W, { left: 40, right: 30 });
    expect(box.leftInset).toBe(40);
    expect(box.width).toBe(W - 40 - 30);
  });

  it('uses smaller of left and left+firstLine for leftInset', () => {
    const box = getParagraphBorderBox(W, { left: 50, firstLine: 20 });
    expect(box.leftInset).toBe(50);
    expect(box.width).toBe(W - 50);
  });

  it('reduces leftInset when hanging exceeds left indent', () => {
    const box = getParagraphBorderBox(W, { left: 50, hanging: 60 });
    expect(box.leftInset).toBe(0);
    expect(box.width).toBe(W);
  });

  it('handles hanging smaller than left indent', () => {
    const box = getParagraphBorderBox(W, { left: 50, hanging: 20 });
    expect(box.leftInset).toBe(30);
    expect(box.width).toBe(W - 30);
  });

  it('clamps negative leftInset to 0', () => {
    const box = getParagraphBorderBox(W, { hanging: 30 });
    expect(box.leftInset).toBe(0);
    expect(box.width).toBe(W);
  });

  it('clamps negative rightInset to 0', () => {
    const box = getParagraphBorderBox(W, { right: -10 });
    expect(box.leftInset).toBe(0);
    expect(box.width).toBe(W);
  });

  it('clamps width to 0 when indents exceed fragment width', () => {
    const box = getParagraphBorderBox(100, { left: 60, right: 60 });
    expect(box.width).toBe(0);
  });

  it('handles all indent properties together', () => {
    const box = getParagraphBorderBox(W, { left: 40, right: 30, firstLine: 10, hanging: 0 });
    expect(box.leftInset).toBe(40);
    expect(box.width).toBe(W - 40 - 30);
  });

  it('treats NaN indent values as 0', () => {
    const box = getParagraphBorderBox(W, { left: NaN, right: NaN });
    expect(box).toEqual({ leftInset: 0, width: W });
  });

  it('treats Infinity indent values as 0', () => {
    const box = getParagraphBorderBox(W, { left: Infinity });
    expect(box).toEqual({ leftInset: 0, width: W });
  });
});

describe('computeBorderSpaceExpansion', () => {
  const PX_PER_PT = 96 / 72;

  it('returns zero expansion when no borders', () => {
    expect(computeBorderSpaceExpansion(undefined)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  });

  it('returns zero expansion when borders have no space', () => {
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1 },
      bottom: { style: 'solid', width: 1 },
    };
    expect(computeBorderSpaceExpansion(borders)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  });

  it('expands all sides by space in px', () => {
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1, space: 2 },
      bottom: { style: 'solid', width: 1, space: 3 },
      left: { style: 'solid', width: 1, space: 1 },
      right: { style: 'solid', width: 1, space: 4 },
    };
    const result = computeBorderSpaceExpansion(borders);
    expect(result.top).toBeCloseTo(2 * PX_PER_PT);
    expect(result.bottom).toBeCloseTo(3 * PX_PER_PT);
    expect(result.left).toBeCloseTo(1 * PX_PER_PT);
    expect(result.right).toBeCloseTo(4 * PX_PER_PT);
  });

  it('suppresses top expansion when suppressTopBorder is true', () => {
    const borders: ParagraphBorders = {
      top: { style: 'solid', width: 1, space: 2 },
      left: { style: 'solid', width: 1, space: 1 },
    };
    const info: BetweenBorderInfo = {
      showBetweenBorder: false,
      suppressTopBorder: true,
      suppressBottomBorder: false,
      gapBelow: 0,
    };
    const result = computeBorderSpaceExpansion(borders, info);
    expect(result.top).toBe(0);
    expect(result.left).toBeCloseTo(1 * PX_PER_PT);
  });

  it('suppresses bottom expansion when suppressBottomBorder is true', () => {
    const borders: ParagraphBorders = {
      bottom: { style: 'solid', width: 1, space: 2 },
      right: { style: 'solid', width: 1, space: 1 },
    };
    const info: BetweenBorderInfo = {
      showBetweenBorder: false,
      suppressTopBorder: false,
      suppressBottomBorder: true,
      gapBelow: 10,
    };
    const result = computeBorderSpaceExpansion(borders, info);
    expect(result.bottom).toBe(0);
    expect(result.right).toBeCloseTo(1 * PX_PER_PT);
  });

  it('suppresses bottom expansion when showBetweenBorder is true', () => {
    const borders: ParagraphBorders = {
      bottom: { style: 'solid', width: 1, space: 2 },
    };
    const info: BetweenBorderInfo = {
      showBetweenBorder: true,
      suppressTopBorder: false,
      suppressBottomBorder: false,
      gapBelow: 8,
    };
    const result = computeBorderSpaceExpansion(borders, info);
    expect(result.bottom).toBe(0);
  });
});

describe('createParagraphDecorationLayers — border layer positioning', () => {
  const PX_PER_PT = 96 / 72;

  it('extends borders into margins using negative offsets', () => {
    const attrs = {
      borders: {
        top: { style: 'solid' as const, width: 2, space: 5 },
        bottom: { style: 'solid' as const, width: 3, space: 10 },
        left: { style: 'dashed' as const, width: 1, space: 4 },
        right: { style: 'dotted' as const, width: 2, space: 6 },
      },
    };
    const { borderLayer } = createParagraphDecorationLayers(document, 260, attrs);

    expect(parseFloat(borderLayer!.style.top)).toBeCloseTo(-(5 * PX_PER_PT + 2));
    expect(parseFloat(borderLayer!.style.bottom)).toBeCloseTo(-(10 * PX_PER_PT + 3));
    expect(parseFloat(borderLayer!.style.left)).toBeCloseTo(-(4 * PX_PER_PT + 1));
    const leftExpansion = 4 * PX_PER_PT + 1;
    const rightExpansion = 6 * PX_PER_PT + 2;
    expect(parseFloat(borderLayer!.style.width)).toBeCloseTo(260 + leftExpansion + rightExpansion);
  });

  it('falls back to border width of 0 when width is not specified', () => {
    const attrs = {
      borders: {
        top: { style: 'solid' as const, space: 3 },
        bottom: { style: 'solid' as const, space: 6 },
      },
    };
    const { borderLayer } = createParagraphDecorationLayers(document, 260, attrs);

    expect(parseFloat(borderLayer!.style.top)).toBeCloseTo(-(3 * PX_PER_PT));
    expect(parseFloat(borderLayer!.style.bottom)).toBeCloseTo(-(6 * PX_PER_PT));
  });

  it('positions border flush when space is 0', () => {
    const attrs = {
      borders: {
        top: { style: 'solid' as const, width: 2, space: 0 },
        bottom: { style: 'solid' as const, width: 2, space: 0 },
        left: { style: 'dashed' as const, width: 2, space: 0 },
        right: { style: 'dotted' as const, width: 2, space: 0 },
      },
    };
    const { borderLayer } = createParagraphDecorationLayers(document, 260, attrs);

    expect(parseFloat(borderLayer!.style.top)).toBeCloseTo(-2);
    expect(parseFloat(borderLayer!.style.bottom)).toBeCloseTo(-2);
    expect(parseFloat(borderLayer!.style.left)).toBeCloseTo(-2);
    expect(parseFloat(borderLayer!.style.width)).toBeCloseTo(260 + 2 + 2);
  });
});

describe('DomPainter between-border incremental update', () => {
  let mount: HTMLElement;

  beforeEach(() => {
    mount = document.createElement('div');
    document.body.appendChild(mount);
  });

  afterEach(() => {
    mount.remove();
  });

  const makeMeasure = (): Measure => ({
    kind: 'paragraph',
    lines: [
      {
        fromRun: 0,
        fromChar: 0,
        toRun: 0,
        toChar: 0,
        width: 100,
        ascent: 14,
        descent: 2,
        lineHeight: 16,
      },
    ],
    totalHeight: 16,
  });

  const layout: Layout = {
    pageSize: { w: 400, h: 500 },
    pages: [
      {
        number: 1,
        fragments: [
          { kind: 'para', blockId: 'b1', fromLine: 0, toLine: 1, x: 0, y: 0, width: 100 },
          { kind: 'para', blockId: 'b2', fromLine: 0, toLine: 1, x: 0, y: 16, width: 100 },
        ],
      },
    ],
  };

  it('rebuilds fragment when between-border flag switches on via setData', () => {
    const b1: FlowBlock = { kind: 'paragraph', id: 'b1', runs: [] };
    const b2: FlowBlock = { kind: 'paragraph', id: 'b2', runs: [] };

    const painter = createDomPainter({ blocks: [b1, b2], measures: [makeMeasure(), makeMeasure()] });
    painter.paint(layout, mount);

    const page = mount.querySelector('[data-page-number="1"]') as HTMLElement;
    const fragsBefore = page.querySelectorAll('[data-block-id]');
    const frag1Before = fragsBefore[0] as HTMLElement;
    expect(frag1Before.dataset.betweenBorder).toBeUndefined();

    const b1Updated: FlowBlock = {
      kind: 'paragraph',
      id: 'b1',
      runs: [],
      attrs: { borders: MATCHING_BORDERS },
    };
    const b2Updated: FlowBlock = {
      kind: 'paragraph',
      id: 'b2',
      runs: [],
      attrs: { borders: MATCHING_BORDERS },
    };

    painter.setData!([b1Updated, b2Updated], [makeMeasure(), makeMeasure()]);
    painter.paint(layout, mount);

    const fragsAfter = page.querySelectorAll('[data-block-id]');
    const frag1After = fragsAfter[0] as HTMLElement;
    expect(frag1After).not.toBe(frag1Before);
    expect(frag1After.dataset.betweenBorder).toBe('true');
  });

  it('rebuilds fragment when between-border flag switches off via setData', () => {
    const b1: FlowBlock = {
      kind: 'paragraph',
      id: 'b1',
      runs: [],
      attrs: { borders: MATCHING_BORDERS },
    };
    const b2: FlowBlock = {
      kind: 'paragraph',
      id: 'b2',
      runs: [],
      attrs: { borders: MATCHING_BORDERS },
    };

    const painter = createDomPainter({ blocks: [b1, b2], measures: [makeMeasure(), makeMeasure()] });
    painter.paint(layout, mount);

    const page = mount.querySelector('[data-page-number="1"]') as HTMLElement;
    const fragsBefore = page.querySelectorAll('[data-block-id]');
    const frag1Before = fragsBefore[0] as HTMLElement;
    expect(frag1Before.dataset.betweenBorder).toBe('true');

    const b1Updated: FlowBlock = { kind: 'paragraph', id: 'b1', runs: [] };
    const b2Updated: FlowBlock = { kind: 'paragraph', id: 'b2', runs: [] };

    painter.setData!([b1Updated, b2Updated], [makeMeasure(), makeMeasure()]);
    painter.paint(layout, mount);

    const fragsAfter = page.querySelectorAll('[data-block-id]');
    const frag1After = fragsAfter[0] as HTMLElement;
    expect(frag1After).not.toBe(frag1Before);
    expect(frag1After.dataset.betweenBorder).toBeUndefined();
  });
});
