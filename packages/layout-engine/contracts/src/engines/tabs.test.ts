import { describe, expect, it } from 'vite-plus/test';
import { calculateTabWidth, computeTabStops, layoutWithTabs } from './tabs.js';

describe('engines-tabs computeTabStops', () => {
  it('merges explicit and default stops and filters by indent', () => {
    const stops = computeTabStops({
      explicitStops: [
        { val: 'start', pos: 720, leader: 'none' },
        { val: 'end', pos: 1440, leader: 'dot' },
      ],
      defaultTabInterval: 720,
      paragraphIndent: { left: 360 },
    });

    expect(stops[0].pos).toBeGreaterThanOrEqual(360);
    expect(stops.find((stop) => stop.pos === 1440)?.val).toBe('end');
    expect(stops.find((stop) => stop.pos === 1440)?.source).toBe('explicit');
  });

  it('filters out clear tabs', () => {
    const stops = computeTabStops({
      explicitStops: [
        { val: 'start', pos: 720, leader: 'none' },
        { val: 'clear', pos: 1440, leader: 'none' },
        { val: 'decimal', pos: 2160, leader: 'dot' },
      ],
      defaultTabInterval: 720,
      paragraphIndent: { left: 0 },
    });

    expect(stops.find((stop) => stop.val === 'clear')).toBeUndefined();
    expect(stops.find((stop) => stop.pos === 720)).toBeDefined();
    expect(stops.find((stop) => stop.pos === 2160)).toBeDefined();
  });

  it('clear tabs suppress default stops within 20 twips tolerance', () => {
    const stops = computeTabStops({
      explicitStops: [{ val: 'clear', pos: 1440, leader: 'none' }],
      defaultTabInterval: 720,
      paragraphIndent: { left: 0 },
    });

    expect(stops.find((stop) => Math.abs(stop.pos - 720) < 20)).toBeDefined();
    expect(stops.find((stop) => Math.abs(stop.pos - 1440) < 20)).toBeUndefined();
    expect(stops.find((stop) => Math.abs(stop.pos - 2160) < 20)).toBeDefined();
  });

  it('clear tabs suppress stops within tolerance even with slight offset', () => {
    const stops = computeTabStops({
      explicitStops: [{ val: 'clear', pos: 1438, leader: 'none' }],
      defaultTabInterval: 720,
      paragraphIndent: { left: 0 },
    });

    expect(stops.find((stop) => Math.abs(stop.pos - 1440) < 20)).toBeUndefined();
  });

  it('adds default tabs with start alignment', () => {
    const stops = computeTabStops({
      explicitStops: [],
      defaultTabInterval: 720,
      paragraphIndent: { left: 0 },
    });

    const firstDefault = stops.find((stop) => stop.pos === 720);
    expect(firstDefault?.val).toBe('start');
    expect(firstDefault?.leader).toBe('none');
    expect(firstDefault?.source).toBe('default');
  });

  it.each([
    { label: 'positive', defaultTabInterval: 720 },
    { label: 'zero', defaultTabInterval: 0 },
    { label: 'negative', defaultTabInterval: -720 },
    { label: 'NaN', defaultTabInterval: Number.NaN },
    { label: 'infinite', defaultTabInterval: Number.POSITIVE_INFINITY },
  ])('uses the 720-twip grid for a $label interval', ({ defaultTabInterval }) => {
    const stops = computeTabStops({
      explicitStops: [
        { val: 'start', pos: 720, leader: 'none' },
        { val: 'clear', pos: 1440, leader: 'none' },
      ],
      defaultTabInterval,
      paragraphIndent: { left: 0 },
    });

    expect(stops.find((stop) => stop.pos === 720)).toEqual({
      val: 'start',
      pos: 720,
      leader: 'none',
      source: 'explicit',
    });
    expect(stops.find((stop) => stop.pos === 1440)).toBeUndefined();
    expect(stops.find((stop) => stop.pos === 2160)).toEqual({
      val: 'start',
      pos: 2160,
      leader: 'none',
      source: 'default',
    });
  });

  it('adds an implicit left-margin stop when hanging indent starts before the margin', () => {
    const stops = computeTabStops({
      explicitStops: [{ val: 'start', pos: -1440, leader: 'none' }],
      defaultTabInterval: 720,
      paragraphIndent: { left: 0, hanging: 567 },
    });

    expect(stops[0]).toEqual({ val: 'start', pos: 0, leader: 'none', source: 'default', implicitIndent: true });
    expect(stops.find((stop) => stop.pos === 720)).toBeDefined();
  });

  it.each([
    {
      label: 'with explicit negative tab stop',
      explicitStops: [{ val: 'start' as const, pos: -1440, leader: 'none' as const }],
    },
    { label: 'without explicit tab stops', explicitStops: [] },
  ])('adds an implicit left-indent stop for hanging indent paragraphs $label', ({ explicitStops }) => {
    const stops = computeTabStops({
      explicitStops,
      defaultTabInterval: 720,
      paragraphIndent: { left: -600, hanging: 141 },
    });

    expect(stops[0]).toEqual({ val: 'start', pos: 0, leader: 'none', source: 'default', implicitIndent: true });
    expect(stops[1]).toEqual({ val: 'start', pos: 600, leader: 'none', source: 'default', implicitIndent: true });
    expect(stops.find((stop) => stop.pos === 720)).toBeDefined();
  });

  it('adds the implicit zero stop without adding a left-indent stop for negative left indent paragraphs', () => {
    const stops = computeTabStops({
      explicitStops: [{ val: 'start', pos: -1440, leader: 'none' }],
      defaultTabInterval: 720,
      paragraphIndent: { left: -567, hanging: 0 },
    });

    expect(stops[0]).toEqual({ val: 'start', pos: 0, leader: 'none', source: 'default', implicitIndent: true });
    expect(stops.find((stop) => stop.pos === 567)).toBeUndefined();
    expect(stops.find((stop) => stop.pos === 720)).toBeDefined();
  });

  it('uses raw negative indent for implicit stops while keeping normalized indent for defaults', () => {
    const stops = computeTabStops({
      explicitStops: [{ val: 'start', pos: -1440, leader: 'none' }],
      defaultTabInterval: 720,
      paragraphIndent: { left: 0, hanging: 0 },
      rawParagraphIndent: { left: -567, hanging: 0 },
    });

    expect(stops[0]).toEqual({ val: 'start', pos: 0, leader: 'none', source: 'default', implicitIndent: true });
    expect(stops.find((stop) => stop.pos === 567)).toBeUndefined();
    expect(stops.find((stop) => stop.pos === 720)).toBeDefined();
  });

  it('preserves tab stops between (left - hanging) and left when hanging indent exists', () => {
    const stops = computeTabStops({
      explicitStops: [
        { val: 'start', pos: 340, leader: 'none' },
        { val: 'start', pos: 709, leader: 'none' },
      ],
      defaultTabInterval: 720,
      paragraphIndent: { left: 709, hanging: 709 },
    });

    expect(stops.find((stop) => stop.pos === 340)).toBeDefined();
    expect(stops.find((stop) => stop.pos === 709)).toBeDefined();
  });

  it('filters tab stops before effective first-line indent with partial hanging', () => {
    const stops = computeTabStops({
      explicitStops: [
        { val: 'start', pos: 200, leader: 'none' },
        { val: 'start', pos: 400, leader: 'none' },
      ],
      defaultTabInterval: 720,
      paragraphIndent: { left: 500, hanging: 200 },
    });

    expect(stops.find((stop) => stop.pos === 200)).toBeUndefined();
    expect(stops.find((stop) => stop.pos === 400)).toBeDefined();
  });

  it('handles hanging indent larger than left indent gracefully', () => {
    const stops = computeTabStops({
      explicitStops: [
        { val: 'start', pos: 100, leader: 'none' },
        { val: 'start', pos: 500, leader: 'none' },
      ],
      defaultTabInterval: 720,
      paragraphIndent: { left: 200, hanging: 400 },
    });

    expect(stops.find((stop) => stop.pos === 100)).toBeDefined();
    expect(stops.find((stop) => stop.pos === 500)).toBeDefined();
  });

  it('default tabs respect leftIndent even with hanging indent (no explicit stops)', () => {
    const stops = computeTabStops({
      explicitStops: [],
      defaultTabInterval: 720,
      paragraphIndent: { left: 3600, hanging: 3600 },
    });

    const firstStop = stops[0];
    expect(firstStop.pos).toBe(3600);
    expect(stops.find((stop) => stop.pos === 720)).toBeUndefined();
    expect(stops.find((stop) => stop.pos === 1440)).toBeUndefined();
    expect(stops.find((stop) => stop.pos === 4320)).toBeDefined();
  });

  it('adds an implicit stop at the hanging-indent body text start', () => {
    const stops = computeTabStops({
      explicitStops: [],
      defaultTabInterval: 720,
      paragraphIndent: { left: 1000, hanging: 500 },
    });

    const implicitBodyStop = stops.find((stop) => stop.pos === 1000);
    expect(implicitBodyStop).toMatchObject({
      val: 'start',
      leader: 'none',
      source: 'default',
      implicitIndent: true,
    });
    expect(stops[0]?.pos).toBe(1000);
    expect(stops.find((stop) => stop.pos === 720)).toBeUndefined();
    expect(stops.find((stop) => stop.pos === 1440)).toBeDefined();
  });

  it('does not duplicate the implicit hanging stop when it lands on the default grid', () => {
    const stops = computeTabStops({
      explicitStops: [],
      defaultTabInterval: 720,
      paragraphIndent: { left: 3600, hanging: 3600 },
    });

    expect(stops.filter((stop) => stop.pos === 3600)).toHaveLength(1);
  });

  it('does not synthesize the implicit hanging stop when it was explicitly cleared', () => {
    const stops = computeTabStops({
      explicitStops: [{ val: 'clear', pos: 1000 }],
      defaultTabInterval: 720,
      paragraphIndent: { left: 1000, hanging: 500 },
    });

    expect(stops.find((stop) => stop.pos === 1000)).toBeUndefined();
    expect(stops.find((stop) => stop.pos === 1440)).toBeDefined();
  });

  it('combines explicit stops in hanging range with defaults starting at leftIndent', () => {
    const stops = computeTabStops({
      explicitStops: [
        { val: 'start', pos: 340, leader: 'none' },
        { val: 'start', pos: 709, leader: 'none' },
      ],
      defaultTabInterval: 720,
      paragraphIndent: { left: 709, hanging: 709 },
    });

    expect(stops.find((stop) => stop.pos === 340)).toBeDefined();
    expect(stops.find((stop) => stop.pos === 709)).toBeDefined();
    expect(stops.find((stop) => stop.pos === 1429)).toBeDefined();
    expect(stops.filter((stop) => stop.pos === 720).length).toBe(0);
  });

  it('adds the implicit left-indent stop before explicit right tabs (TOC regression)', () => {
    const stops = computeTabStops({
      explicitStops: [{ val: 'end', pos: 10593, leader: 'dot' }],
      defaultTabInterval: 720,
      paragraphIndent: { left: 454, hanging: 454 },
    });

    const startStops = stops.filter((stop) => stop.val === 'start' && stop.leader === 'none');
    expect(startStops[0]?.pos).toBe(454);
    expect(startStops.find((stop) => stop.pos === 720)).toBeDefined();
    expect(startStops[0]!.pos).toBeLessThan(10593);
    expect(stops.find((stop) => stop.val === 'end' && stop.pos === 10593)).toBeDefined();
  });

  it('does not duplicate default stops when an implicit left-indent stop lands on the default grid', () => {
    const stops = computeTabStops({
      explicitStops: [],
      defaultTabInterval: 720,
      paragraphIndent: { left: 720, hanging: 720 },
    });

    expect(stops.filter((stop) => stop.pos === 720)).toHaveLength(1);
    expect(stops[0]).toEqual({ val: 'start', pos: 720, leader: 'none', source: 'default', implicitIndent: true });
    expect(stops.find((stop) => stop.pos === 1440)).toEqual({
      val: 'start',
      pos: 1440,
      leader: 'none',
      source: 'default',
    });
  });

  it('preserves legacy defaults-after-rightmost behavior when a start stop is present', () => {
    const explicitStops = [
      { val: 'start' as const, pos: 500, leader: 'none' as const },
      { val: 'end' as const, pos: 5000, leader: 'dot' as const },
    ];
    const stops = computeTabStops({
      explicitStops,
      defaultTabInterval: 720,
      paragraphIndent: { left: 0 },
    });

    const explicitPositions = new Set(explicitStops.map((s) => s.pos));
    const generatedBelowEnd = stops.filter((stop) => stop.pos < 5000 && !explicitPositions.has(stop.pos));
    expect(generatedBelowEnd).toHaveLength(0);
    expect(stops.find((stop) => stop.val === 'start' && stop.pos === 5720)).toBeDefined();
  });
});

describe('engines-tabs layoutWithTabs', () => {
  it('advances to the next tab stop', () => {
    const stops = [
      { val: 'start', pos: 720, leader: 'none' },
      { val: 'decimal', pos: 1440, leader: 'dot' },
    ];

    const runs = [
      { run: 'First', width: 20 },
      { run: '\t', width: 0, isTab: true },
      { run: 'Second', width: 25 },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000);
    const tabRun = positioned.find((entry) => entry.tabStop);
    expect(tabRun?.tabStop?.pos).toBe(720);
    const secondRun = positioned.find((entry) => entry.run === 'Second');
    expect(secondRun?.x).toBe(720);
  });

  it('aligns decimal text so the separator sits on the tab stop', () => {
    const stops = [{ val: 'decimal', pos: 1000, leader: 'none' }];

    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'Price', width: 40, text: '12.99' },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000, {
      measureTextWidth: (_run, text) => text.length * 5,
    });

    const priceRun = positioned.find((entry) => entry.run === 'Price');
    expect(priceRun?.x).toBe(990);
  });

  it('aligns decimal text using a comma separator', () => {
    const stops = [{ val: 'decimal', pos: 1000, leader: 'none' }];

    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'PriceComma', width: 40, text: '12,99' },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000, {
      measureTextWidth: (_run, text) => text.length * 5,
      decimalSeparator: ',',
    });

    const priceRun = positioned.find((entry) => entry.run === 'PriceComma');
    expect(priceRun?.x).toBe(990);
  });

  it('falls back to stop position when decimal separator missing', () => {
    const stops = [{ val: 'decimal', pos: 1600, leader: 'none' }];
    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'Label', width: 30, text: 'Total' },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000);
    const labelRun = positioned.find((entry) => entry.run === 'Label');
    expect(labelRun?.x).toBe(1600);
  });

  it('centers text at center tab stop', () => {
    const stops = [{ val: 'center', pos: 1000, leader: 'none' }];
    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'Centered', width: 60 },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000);
    const centeredRun = positioned.find((entry) => entry.run === 'Centered');
    expect(centeredRun?.x).toBe(970);
  });

  it('centers text with measureTextWidth callback', () => {
    const stops = [{ val: 'center', pos: 800, leader: 'none' }];
    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'Title', width: 40, text: 'Title' },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000, {
      measureTextWidth: (_run, text) => text.length * 8,
    });

    const titleRun = positioned.find((entry) => entry.run === 'Title');
    expect(titleRun?.x).toBe(780);
  });

  it('right-aligns text at end tab stop', () => {
    const stops = [{ val: 'end', pos: 1200, leader: 'none' }];
    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'RightAlign', width: 80 },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000);
    const rightRun = positioned.find((entry) => entry.run === 'RightAlign');
    expect(rightRun?.x).toBe(1120);
  });

  it('right-aligns text with measureTextWidth callback', () => {
    const stops = [{ val: 'end', pos: 1500, leader: 'none' }];
    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'Amount', width: 50, text: 'Amount' },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000, {
      measureTextWidth: (_run, text) => text.length * 10,
    });

    const amountRun = positioned.find((entry) => entry.run === 'Amount');
    expect(amountRun?.x).toBe(1450);
  });

  it('handles mixed alignment types on same line', () => {
    const stops = [
      { val: 'start', pos: 400, leader: 'none' },
      { val: 'center', pos: 1000, leader: 'none' },
      { val: 'end', pos: 1800, leader: 'none' },
    ];

    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'Left', width: 30 },
      { run: '\t', width: 0, isTab: true },
      { run: 'Center', width: 40 },
      { run: '\t', width: 0, isTab: true },
      { run: 'Right', width: 50 },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000);

    const leftRun = positioned.find((entry) => entry.run === 'Left');
    expect(leftRun?.x).toBe(400);

    const centerRun = positioned.find((entry) => entry.run === 'Center');
    expect(centerRun?.x).toBe(980);

    const rightRun = positioned.find((entry) => entry.run === 'Right');
    expect(rightRun?.x).toBe(1750);
  });

  it('handles center and end with decimal alignment', () => {
    const stops = [
      { val: 'center', pos: 500, leader: 'none' },
      { val: 'decimal', pos: 1000, leader: 'none' },
      { val: 'end', pos: 1500, leader: 'none' },
    ];

    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'Header', width: 60 },
      { run: '\t', width: 0, isTab: true },
      { run: 'Price', width: 40, text: '99.99' },
      { run: '\t', width: 0, isTab: true },
      { run: 'Total', width: 50 },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000, {
      measureTextWidth: (_run, text) => text.length * 5,
    });

    const headerRun = positioned.find((entry) => entry.run === 'Header');
    expect(headerRun?.x).toBe(470);

    const priceRun = positioned.find((entry) => entry.run === 'Price');
    expect(priceRun?.x).toBe(990);

    const totalRun = positioned.find((entry) => entry.run === 'Total');
    expect(totalRun?.x).toBe(1450);
  });

  it('clamps center alignment to prevent negative x position', () => {
    const stops = [{ val: 'center', pos: 20, leader: 'none' }];
    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'Wide', width: 100 },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000);
    const wideRun = positioned.find((entry) => entry.run === 'Wide');
    expect(wideRun?.x).toBe(0);
  });

  it('clamps end alignment to prevent negative x position', () => {
    const stops = [{ val: 'end', pos: 30, leader: 'none' }];
    const runs = [
      { run: '\t', width: 0, isTab: true },
      { run: 'VeryWide', width: 100 },
    ];

    const positioned = layoutWithTabs(runs, stops, 2000);
    const veryWideRun = positioned.find((entry) => entry.run === 'VeryWide');
    expect(veryWideRun?.x).toBe(0);
  });
});

describe('calculateTabWidth', () => {
  const baseParams = {
    paragraphWidth: 200,
    defaultTabDistance: 48,
    defaultLineLength: 816,
    tabStops: [{ val: 'start', pos: 100, leader: 'none' } as const],
  };

  it('uses next tab stop for start alignment', () => {
    const result = calculateTabWidth({
      ...baseParams,
      currentX: 40,
      followingText: 'after',
    });
    expect(result.width).toBe(60);
    expect(result.alignment).toBe('start');
    expect(result.tabStopPosUsed).toBe(100);
  });

  it('falls back to default grid when no stop', () => {
    const result = calculateTabWidth({
      ...baseParams,
      tabStops: [],
      currentX: 50,
    });
    expect(result.alignment).toBe('default');
    expect(result.tabStopPosUsed).toBe('default');
    expect(result.width).toBeGreaterThan(0);
  });

  it('applies center alignment offset', () => {
    const result = calculateTabWidth({
      ...baseParams,
      tabStops: [{ val: 'center', pos: 150, leader: 'dot' }],
      currentX: 50,
      followingText: 'abcd',
      measureText: (text) => text.length * 5,
    });
    expect(Math.round(result.width)).toBe(90);
    expect(result.alignment).toBe('center');
    expect(result.leader).toBe('dot');
  });

  it('applies decimal alignment with custom separator', () => {
    const result = calculateTabWidth({
      ...baseParams,
      tabStops: [{ val: 'decimal', pos: 160 }],
      currentX: 40,
      followingText: '12,34',
      decimalSeparator: ',',
      measureText: (text) => text.length * 4,
    });
    expect(result.width).toBe(112);
    expect(result.alignment).toBe('decimal');
  });

  it('returns zero width for bar tabs', () => {
    const result = calculateTabWidth({
      ...baseParams,
      tabStops: [{ val: 'bar', pos: 120 }],
      currentX: 60,
    });
    expect(result.width).toBe(0);
    expect(result.alignment).toBe('bar');
  });
});
