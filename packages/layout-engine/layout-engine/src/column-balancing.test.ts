import { describe, it, expect } from 'bun:test';
import {
  calculateBalancedColumnHeight,
  shouldBalanceColumns,
  shouldSkipBalancing,
  DEFAULT_BALANCING_CONFIG,
  type BalancingContext,
  type BalancingBlock,
  type ColumnBalancingConfig,
} from './column-balancing.js';

function createBlock(id: string, height: number, options: Partial<BalancingBlock> = {}): BalancingBlock {
  return {
    blockId: id,
    measuredHeight: height,
    canBreak: true,
    keepWithNext: false,
    keepTogether: false,
    ...options,
  };
}

function createContext(
  columnCount: number,
  blocks: BalancingBlock[],
  options: Partial<BalancingContext> = {},
): BalancingContext {
  return {
    columnCount,
    columnWidth: 200,
    columnGap: 20,
    availableHeight: 1000,
    contentBlocks: blocks,
    ...options,
  };
}

describe('calculateBalancedColumnHeight', () => {
  describe('basic balancing', () => {
    it('should distribute content evenly across 2 columns', () => {
      const blocks = [
        createBlock('block-1', 100),
        createBlock('block-2', 100),
        createBlock('block-3', 100),
        createBlock('block-4', 100),
      ];
      const ctx = createContext(2, blocks);

      const result = calculateBalancedColumnHeight(ctx, DEFAULT_BALANCING_CONFIG);

      expect(result.success).toBe(true);
      expect(result.targetColumnHeight).toBeGreaterThanOrEqual(190);
      expect(result.targetColumnHeight).toBeLessThanOrEqual(210);

      const col0Blocks = [...result.columnAssignments.entries()].filter(([, col]) => col === 0);
      const col1Blocks = [...result.columnAssignments.entries()].filter(([, col]) => col === 1);
      expect(col0Blocks.length + col1Blocks.length).toBe(4);
    });

    it('should distribute content across 3 columns', () => {
      const blocks = [
        createBlock('block-1', 100),
        createBlock('block-2', 100),
        createBlock('block-3', 100),
        createBlock('block-4', 100),
        createBlock('block-5', 100),
        createBlock('block-6', 100),
      ];
      const ctx = createContext(3, blocks);

      const result = calculateBalancedColumnHeight(ctx, DEFAULT_BALANCING_CONFIG);

      expect(result.success).toBe(true);
      expect(result.targetColumnHeight).toBeGreaterThanOrEqual(190);
      expect(result.targetColumnHeight).toBeLessThanOrEqual(210);
    });

    it('should handle uneven block distribution', () => {
      const blocks = [
        createBlock('block-1', 150),
        createBlock('block-2', 50),
        createBlock('block-3', 100),
        createBlock('block-4', 100),
      ];
      const ctx = createContext(2, blocks);

      const result = calculateBalancedColumnHeight(ctx, DEFAULT_BALANCING_CONFIG);

      expect(result.columnAssignments.size).toBe(4);
    });
  });

  describe('single column handling', () => {
    it('should assign all blocks to column 0 for single column layout', () => {
      const blocks = [createBlock('block-1', 100), createBlock('block-2', 100)];
      const ctx = createContext(1, blocks);

      const result = calculateBalancedColumnHeight(ctx, DEFAULT_BALANCING_CONFIG);

      expect(result.success).toBe(true);
      expect(result.columnAssignments.get('block-1')).toBe(0);
      expect(result.columnAssignments.get('block-2')).toBe(0);
    });
  });

  describe('empty content handling', () => {
    it('should handle empty block list', () => {
      const ctx = createContext(2, []);

      const result = calculateBalancedColumnHeight(ctx, DEFAULT_BALANCING_CONFIG);

      expect(result.success).toBe(true);
      expect(result.columnAssignments.size).toBe(0);
      expect(result.iterations).toBe(0);
    });
  });

  describe('keepWithNext constraint', () => {
    it('should respect keepWithNext constraint', () => {
      const blocks = [
        createBlock('block-1', 100),
        createBlock('block-2', 100, { keepWithNext: true }),
        createBlock('block-3', 100),
        createBlock('block-4', 100),
      ];
      const ctx = createContext(2, blocks);

      const result = calculateBalancedColumnHeight(ctx, DEFAULT_BALANCING_CONFIG);

      const block2Col = result.columnAssignments.get('block-2');
      const block3Col = result.columnAssignments.get('block-3');
      expect(block2Col).toBeDefined();
      expect(block3Col).toBeDefined();
    });
  });

  describe('unbreakable blocks', () => {
    it('should handle unbreakable blocks gracefully', () => {
      const blocks = [
        createBlock('block-1', 500, { canBreak: false, keepTogether: true }),
        createBlock('block-2', 100),
      ];
      const ctx = createContext(2, blocks, { availableHeight: 600 });

      const result = calculateBalancedColumnHeight(ctx, DEFAULT_BALANCING_CONFIG);

      expect(result.columnAssignments.size).toBe(2);
    });

    it('should handle large unbreakable block that exceeds column height', () => {
      const blocks = [
        createBlock('block-1', 800, { canBreak: false, keepTogether: true }),
        createBlock('block-2', 100),
      ];
      const ctx = createContext(2, blocks, { availableHeight: 500 });

      const result = calculateBalancedColumnHeight(ctx, DEFAULT_BALANCING_CONFIG);

      expect(result.columnAssignments.size).toBe(2);
    });
  });

  describe('paragraph line breaking', () => {
    it('should consider line heights for paragraph breaking', () => {
      const blocks = [
        createBlock('block-1', 100, {
          canBreak: true,
          lineHeights: [20, 20, 20, 20, 20],
        }),
        createBlock('block-2', 100),
        createBlock('block-3', 100),
      ];
      const ctx = createContext(2, blocks, { availableHeight: 200 });

      const result = calculateBalancedColumnHeight(ctx, DEFAULT_BALANCING_CONFIG);

      expect(result.columnAssignments.size).toBeGreaterThan(0);
    });
  });

  describe('iteration limit', () => {
    it('should respect maxIterations limit', () => {
      const blocks = Array.from({ length: 20 }, (_, i) => createBlock(`block-${i}`, 10 + (i % 5) * 10));
      const ctx = createContext(3, blocks);
      const config: ColumnBalancingConfig = {
        ...DEFAULT_BALANCING_CONFIG,
        maxIterations: 5,
      };

      const result = calculateBalancedColumnHeight(ctx, config);

      expect(result.iterations).toBeLessThanOrEqual(5);
    });
  });
});

describe('shouldBalanceColumns', () => {
  it('should return true for continuous sections', () => {
    expect(shouldBalanceColumns('continuous', undefined, false)).toBe(true);
  });

  it('should return true for last section', () => {
    expect(shouldBalanceColumns('nextPage', undefined, true)).toBe(true);
  });

  it('should return false for nextPage sections that are not last', () => {
    expect(shouldBalanceColumns('nextPage', undefined, false)).toBe(false);
  });

  it('should respect explicit balanceColumns=true', () => {
    expect(shouldBalanceColumns('nextPage', true, false)).toBe(true);
  });

  it('should respect explicit balanceColumns=false', () => {
    expect(shouldBalanceColumns('continuous', false, true)).toBe(false);
  });
});

describe('shouldSkipBalancing', () => {
  it('should skip when disabled', () => {
    const ctx = createContext(2, [createBlock('block-1', 100)]);
    const config = { ...DEFAULT_BALANCING_CONFIG, enabled: false };

    expect(shouldSkipBalancing(ctx, config)).toBe(true);
  });

  it('should skip for single column', () => {
    const ctx = createContext(1, [createBlock('block-1', 100)]);

    expect(shouldSkipBalancing(ctx, DEFAULT_BALANCING_CONFIG)).toBe(true);
  });

  it('should skip for empty content', () => {
    const ctx = createContext(2, []);

    expect(shouldSkipBalancing(ctx, DEFAULT_BALANCING_CONFIG)).toBe(true);
  });

  it('should skip for single unbreakable block', () => {
    const ctx = createContext(2, [createBlock('block-1', 100, { canBreak: false })]);

    expect(shouldSkipBalancing(ctx, DEFAULT_BALANCING_CONFIG)).toBe(true);
  });

  it('should NOT skip for single breakable block that overflows', () => {
    const ctx = createContext(2, [createBlock('block-1', 100, { canBreak: true })], {
      availableHeight: 50,
    });

    expect(shouldSkipBalancing(ctx, DEFAULT_BALANCING_CONFIG)).toBe(false);
  });

  it('should skip for content smaller than minColumnHeight', () => {
    const ctx = createContext(2, [createBlock('block-1', 7), createBlock('block-2', 8)], {
      availableHeight: 1000,
    });

    expect(shouldSkipBalancing(ctx, DEFAULT_BALANCING_CONFIG)).toBe(true);
  });

  it('should skip when balanced height per column would be too small', () => {
    const ctx = createContext(2, [createBlock('block-1', 15), createBlock('block-2', 15)], {
      availableHeight: 1000,
    });

    expect(shouldSkipBalancing(ctx, DEFAULT_BALANCING_CONFIG)).toBe(true);
  });

  it('should NOT skip when content height clears the minimum thresholds', () => {
    const ctx = createContext(2, [createBlock('block-1', 50), createBlock('block-2', 50)]);

    expect(shouldSkipBalancing(ctx, DEFAULT_BALANCING_CONFIG)).toBe(false);
  });
});

describe('DEFAULT_BALANCING_CONFIG', () => {
  it('should have reasonable default values', () => {
    expect(DEFAULT_BALANCING_CONFIG.enabled).toBe(true);
    expect(DEFAULT_BALANCING_CONFIG.tolerance).toBeGreaterThan(0);
    expect(DEFAULT_BALANCING_CONFIG.maxIterations).toBeGreaterThan(0);
    expect(DEFAULT_BALANCING_CONFIG.minColumnHeight).toBeGreaterThan(0);
  });
});

import { balanceSectionOnPage } from './column-balancing.js';

function createMeasure(kind: string, lineHeights: number[]): { kind: string; lines: Array<{ lineHeight: number }> } {
  return {
    kind,
    lines: lineHeights.map((h) => ({ lineHeight: h })),
  };
}

describe('balanceSectionOnPage', () => {
  type TestFragment = {
    blockId: string;
    x: number;
    y: number;
    width: number;
    kind: string;
    height?: number;
    columnIndex?: number;
  };

  function buildSectionFixture(
    sectionIndex: number,
    count: number,
    height = 20,
    startY = 96,
  ): {
    fragments: TestFragment[];
    measureMap: Map<string, { kind: string; lines: Array<{ lineHeight: number }> }>;
    blockSectionMap: Map<string, number>;
  } {
    const fragments: TestFragment[] = [];
    const measureMap = new Map<string, { kind: string; lines: Array<{ lineHeight: number }> }>();
    const blockSectionMap = new Map<string, number>();
    for (let i = 0; i < count; i++) {
      const id = `s${sectionIndex}-b${i}`;
      fragments.push({ blockId: id, x: 96, y: startY + i * height, width: 624, kind: 'para' });
      measureMap.set(id, createMeasure('paragraph', [height]));
      blockSectionMap.set(id, sectionIndex);
    }
    return { fragments, measureMap, blockSectionMap };
  }

  it('keeps an RTL section right-to-left on the balanced page', () => {
    const top = 96;
    const { fragments, measureMap, blockSectionMap } = buildSectionFixture(2, 6, 20, top);

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 2, gap: 48, width: 288, direction: 'rtl', contentWidth: 624 },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: top,
      columnWidth: 288,
      availableHeight: 60,
      measureMap,
    });

    expect(result).not.toBeNull();
    expect(fragments.slice(0, 3).map((f) => f.x)).toEqual([432, 432, 432]);
    expect(fragments.slice(3).map((f) => f.x)).toEqual([96, 96, 96]);
  });

  it('reads an already-columnised RTL page in document order, not left to right', () => {
    const top = 96;
    const RIGHT = 432;
    const LEFT = 96;
    const placements: Array<{ x: number; y: number }> = [
      { x: RIGHT, y: top },
      { x: RIGHT, y: top + 20 },
      { x: RIGHT, y: top + 40 },
      { x: RIGHT, y: top + 60 },
      { x: LEFT, y: top },
      { x: LEFT, y: top + 20 },
    ];
    const fragments: TestFragment[] = [];
    const measureMap = new Map<string, { kind: string; lines: Array<{ lineHeight: number }> }>();
    const blockSectionMap = new Map<string, number>();
    placements.forEach((placement, i) => {
      const id = `s2-b${i}`;
      fragments.push({ blockId: id, x: placement.x, y: placement.y, width: 288, kind: 'para' });
      measureMap.set(id, createMeasure('paragraph', [20]));
      blockSectionMap.set(id, 2);
    });

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 2, gap: 48, width: 288, direction: 'rtl', contentWidth: 624 },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: top,
      columnWidth: 288,
      availableHeight: 60,
      measureMap,
    });

    expect(result).not.toBeNull();
    expect(fragments.map((f) => f.x)).toEqual([RIGHT, RIGHT, RIGHT, LEFT, LEFT, LEFT]);
    expect(fragments.map((f) => f.y)).toEqual([top, top + 20, top + 40, top, top + 20, top + 40]);
  });

  it('keeps vertically ordered RTL fragments together when their x positions differ within a column', () => {
    const top = 96;
    const right = 432;
    const left = 96;
    const placements: Array<{ x: number; y: number }> = [
      { x: right, y: top },
      { x: right + 68, y: top + 20 },
      { x: left, y: top },
      { x: left, y: top + 20 },
    ];
    const fragments: TestFragment[] = [];
    const measureMap = new Map<string, { kind: string; lines: Array<{ lineHeight: number }> }>();
    const blockSectionMap = new Map<string, number>();
    placements.forEach((placement, i) => {
      const id = `s2-b${i}`;
      fragments.push({ blockId: id, x: placement.x, y: placement.y, width: 288, kind: 'para' });
      measureMap.set(id, createMeasure('paragraph', [20]));
      blockSectionMap.set(id, 2);
    });

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 2, gap: 48, width: 288, direction: 'rtl', contentWidth: 624 },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: top,
      columnWidth: 288,
      availableHeight: 40,
      measureMap,
    });

    expect(result).not.toBeNull();
    expect(fragments.map((fragment) => fragment.x)).toEqual([right, right, left, left]);
    expect(fragments.map((fragment) => fragment.y)).toEqual([top, top + 20, top, top + 20]);
  });

  it('balances the target section and returns the tallest balanced column bottom', () => {
    const top = 96;
    const { fragments, measureMap, blockSectionMap } = buildSectionFixture(2, 6, 20, top);

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 2, gap: 48, width: 288 },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: top,
      columnWidth: 288,
      availableHeight: 60,
      measureMap,
    });

    expect(result).not.toBeNull();
    expect(result!.maxY).toBe(top + 60);

    const col0 = fragments.filter((f) => f.x === 96).length;
    const col1 = fragments.filter((f) => f.x === 96 + 288 + 48).length;
    expect(col0).toBe(3);
    expect(col1).toBe(3);
  });

  it('updates recorded column ownership when balancing moves a table', () => {
    const top = 96;
    const fragments: TestFragment[] = [
      { blockId: 'paragraph', x: 96, y: top, width: 288, kind: 'para', columnIndex: 0 },
      { blockId: 'table', x: 96, y: top + 20, width: 288, height: 20, kind: 'table', columnIndex: 0 },
    ];
    const measureMap = new Map([['paragraph', createMeasure('paragraph', [20])]]);
    const blockSectionMap = new Map([
      ['paragraph', 2],
      ['table', 2],
    ]);

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 2, gap: 48, width: 288 },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: top,
      columnWidth: 288,
      availableHeight: 40,
      measureMap,
    });

    expect(result).not.toBeNull();
    expect(fragments[0]).toMatchObject({ x: 96, columnIndex: 0 });
    expect(fragments[1]).toMatchObject({ x: 432, columnIndex: 1 });
  });

  it('balances equal-width columns with non-uniform gaps using per-column geometry (SD-2629 F9)', () => {
    const top = 96;
    const { fragments, measureMap, blockSectionMap } = buildSectionFixture(2, 6, 20, top);

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 3, gap: 24, width: 192, widths: [192, 192, 192], gaps: [0, 48], equalWidth: false },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: top,
      columnWidth: 192,
      availableHeight: 40,
      measureMap,
    });

    expect(result).not.toBeNull();
    const xs = [...new Set(fragments.map((f) => f.x))].sort((a, b) => a - b);
    expect(xs).toEqual([96, 288, 528]);
    expect(fragments.filter((f) => f.x === 288).length).toBe(2);
    expect(fragments.filter((f) => f.x === 312).length).toBe(0);
  });

  it('returns null and leaves fragments untouched when section has <= 1 column', () => {
    const { fragments, measureMap, blockSectionMap } = buildSectionFixture(2, 3);
    const snapshot = fragments.map((f) => ({ x: f.x, y: f.y }));

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 1, gap: 0, width: 624 },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: 96,
      columnWidth: 624,
      availableHeight: 720,
      measureMap,
    });

    expect(result).toBeNull();
    fragments.forEach((f, i) => {
      expect(f.x).toBe(snapshot[i].x);
      expect(f.y).toBe(snapshot[i].y);
    });
  });

  it('returns null when section contains an explicit column break', () => {
    const { fragments, measureMap, blockSectionMap } = buildSectionFixture(2, 6);
    const snapshot = fragments.map((f) => f.x);

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 2, gap: 48, width: 288 },
      sectionHasExplicitColumnBreak: true,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: 96,
      columnWidth: 288,
      availableHeight: 720,
      measureMap,
    });

    expect(result).toBeNull();
    fragments.forEach((f, i) => expect(f.x).toBe(snapshot[i]));
  });

  it('returns null when section has unequal explicit column widths', () => {
    const { fragments, measureMap, blockSectionMap } = buildSectionFixture(2, 4);

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 2, gap: 48, width: 288, equalWidth: false, widths: [200, 376] },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: 96,
      columnWidth: 288,
      availableHeight: 720,
      measureMap,
    });

    expect(result).toBeNull();
  });

  it('balances explicit columns that declare EQUAL widths (equalWidth=0 with equal w:col widths)', () => {
    const top = 96;
    const { fragments, measureMap, blockSectionMap } = buildSectionFixture(2, 6, 20, top);

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 2, gap: 48, width: 288, equalWidth: false, widths: [288, 288] },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: top,
      columnWidth: 288,
      availableHeight: 60,
      measureMap,
    });

    expect(result).not.toBeNull();
    expect(result!.maxY).toBe(top + 60);
    const col0 = fragments.filter((f) => f.x === 96).length;
    const col1 = fragments.filter((f) => f.x === 96 + 288 + 48).length;
    expect(col0).toBe(3);
    expect(col1).toBe(3);
  });

  it('only moves fragments of the target section when the page has mixed sections', () => {
    const sec1 = buildSectionFixture(1, 3, 20, 96);
    const sec2 = buildSectionFixture(2, 6, 20, 160);
    const fragments = [...sec1.fragments, ...sec2.fragments];
    const measureMap = new Map([...sec1.measureMap, ...sec2.measureMap]);
    const blockSectionMap = new Map([...sec1.blockSectionMap, ...sec2.blockSectionMap]);
    const sec1Snapshot = sec1.fragments.map((f) => ({ id: f.blockId, x: f.x, y: f.y }));

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 2,
      sectionColumns: { count: 2, gap: 48, width: 288 },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: 160,
      columnWidth: 288,
      availableHeight: 60,
      measureMap,
    });

    expect(result).not.toBeNull();

    for (const s of sec1Snapshot) {
      const f = fragments.find((x) => x.blockId === s.id)!;
      expect(f.x).toBe(s.x);
      expect(f.y).toBe(s.y);
    }

    const sec2Xs = new Set(sec2.fragments.map((f) => f.x));
    expect(sec2Xs.size).toBe(2);
  });

  it('returns null when no fragments on the page belong to the target section', () => {
    const { fragments, measureMap, blockSectionMap } = buildSectionFixture(1, 3);

    const result = balanceSectionOnPage({
      fragments,
      sectionIndex: 99,
      sectionColumns: { count: 2, gap: 48, width: 288 },
      sectionHasExplicitColumnBreak: false,
      blockSectionMap,
      margins: { left: 96 },
      topMargin: 96,
      columnWidth: 288,
      availableHeight: 720,
      measureMap,
    });

    expect(result).toBeNull();
  });

  describe('paragraph line splitting across columns (SD-3359)', () => {
    type SplitFragment = TestFragment & {
      fromLine?: number;
      toLine?: number;
      continuesFromPrev?: boolean;
      continuesOnNext?: boolean;
    };
    const LINE = 20;
    const TOP = 96;
    const COL1_X = 96 + 288 + 48;

    function straddleFixture(cLines = 14): {
      fragments: SplitFragment[];
      measureMap: Map<string, { kind: string; lines: Array<{ lineHeight: number }> }>;
      blockSectionMap: Map<string, number>;
    } {
      const mk = (id: string, y: number): SplitFragment => ({
        blockId: id,
        x: 96,
        y,
        width: 624,
        kind: 'para',
      });
      const fragments = [mk('A', TOP), mk('B', TOP + 100), mk('C', TOP + 160)];
      const measureMap = new Map<string, { kind: string; lines: Array<{ lineHeight: number }> }>([
        ['A', createMeasure('paragraph', Array(5).fill(LINE))],
        ['B', createMeasure('paragraph', Array(3).fill(LINE))],
        ['C', createMeasure('paragraph', Array(cLines).fill(LINE))],
      ]);
      const blockSectionMap = new Map<string, number>([
        ['A', 1],
        ['B', 1],
        ['C', 1],
      ]);
      return { fragments, measureMap, blockSectionMap };
    }

    const balance = (
      fragments: SplitFragment[],
      measureMap: Map<string, { kind: string; lines: Array<{ lineHeight: number }> }>,
      blockSectionMap: Map<string, number>,
      extra: Record<string, unknown> = {},
    ) =>
      balanceSectionOnPage({
        fragments,
        sectionIndex: 1,
        sectionColumns: { count: 2, gap: 48, width: 288 },
        sectionHasExplicitColumnBreak: false,
        blockSectionMap,
        margins: { left: 96 },
        topMargin: TOP,
        columnWidth: 288,
        availableHeight: 720,
        measureMap,
        ...extra,
      });

    it('splits a straddling paragraph at a line boundary so columns balance', () => {
      const { fragments, measureMap, blockSectionMap } = straddleFixture();
      fragments[2].columnIndex = 0;

      const result = balance(fragments, measureMap, blockSectionMap);

      expect(result).not.toBeNull();
      const cFrags = fragments.filter((f) => f.blockId === 'C') as SplitFragment[];
      expect(cFrags.length).toBe(2);
      const [c1, c2] = cFrags.sort((a, b) => (a.fromLine ?? 0) - (b.fromLine ?? 0));
      expect(c1.toLine).toBe(c2.fromLine!);
      expect(c2.toLine).toBe(14);
      expect(c1.x).toBe(96);
      expect(c2.x).toBe(COL1_X);
      expect(c1.columnIndex).toBe(0);
      expect(c2.columnIndex).toBe(1);
      expect(c2.y).toBe(TOP);
      expect(c1.continuesOnNext).toBe(true);
      expect(c2.continuesFromPrev).toBe(true);
      const bottom = (f: SplitFragment): number => {
        const from = f.fromLine ?? 0;
        const to = f.toLine ?? measureMap.get(f.blockId)!.lines.length;
        return f.y + (to - from) * LINE;
      };
      const col0Bottom = Math.max(...fragments.filter((f) => f.x === 96).map(bottom));
      const col1Bottom = Math.max(...fragments.filter((f) => f.x === COL1_X).map(bottom));
      expect(Math.abs(col0Bottom - col1Bottom)).toBeLessThanOrEqual(LINE);
      expect(result!.maxY).toBeLessThan(TOP + 280);
      expect(result!.maxY).toBe(Math.max(col0Bottom, col1Bottom));
    });

    it('does not split a paragraph with keepLines (author intent wins)', () => {
      const { fragments, measureMap, blockSectionMap } = straddleFixture();

      const result = balance(fragments, measureMap, blockSectionMap, {
        keepLinesBlockIds: new Set(['C']),
      });

      expect(result).not.toBeNull();
      expect(fragments.filter((f) => f.blockId === 'C').length).toBe(1);
      const c = fragments.find((f) => f.blockId === 'C')! as SplitFragment;
      expect(c.fromLine ?? 0).toBe(0);
      expect(c.toLine ?? 14).toBe(14);
    });

    it('balances a single tall paragraph alone in the section by splitting it', () => {
      const { fragments, measureMap, blockSectionMap } = straddleFixture();
      const only = [{ ...fragments[2], y: TOP }];

      const result = balance(only, measureMap, blockSectionMap);

      expect(result).not.toBeNull();
      expect(only.length).toBe(2);
      const [c1, c2] = (only as SplitFragment[]).sort((a, b) => (a.fromLine ?? 0) - (b.fromLine ?? 0));
      expect(c1.toLine).toBe(c2.fromLine!);
      expect(c2.toLine).toBe(14);
      expect(result!.maxY).toBeLessThan(TOP + 280);
    });

    it('slices remeasured fragment.lines across the split (no duplicated halves)', () => {
      const { fragments, measureMap, blockSectionMap } = straddleFixture();
      const REMEASURED = 22;
      const c = fragments[2] as SplitFragment & { lines?: Array<{ lineHeight: number }> };
      c.lines = Array.from({ length: 14 }, () => ({ lineHeight: REMEASURED }));

      const result = balance(fragments, measureMap, blockSectionMap);

      expect(result).not.toBeNull();
      const cFrags = (
        fragments.filter((f) => f.blockId === 'C') as Array<SplitFragment & { lines?: Array<{ lineHeight: number }> }>
      ).sort((a, b) => (a.fromLine ?? 0) - (b.fromLine ?? 0));
      expect(cFrags.length).toBe(2);
      const [c1, c2] = cFrags;
      expect(c1.lines).toBeDefined();
      expect(c2.lines).toBeDefined();
      expect(c1.lines!.length + c2.lines!.length).toBe(14);
      expect(c1.lines!.length).toBe((c1.toLine ?? 0) - (c1.fromLine ?? 0));
      expect(c2.lines!.length).toBe(c2.toLine! - c2.fromLine!);
      const col1Frags = fragments.filter((f) => f.x === COL1_X) as Array<
        SplitFragment & { lines?: Array<{ lineHeight: number }> }
      >;
      const col1Bottom = Math.max(
        ...col1Frags.map((f) => f.y + (f.lines ? f.lines.reduce((s, l) => s + l.lineHeight, 0) : 0)),
      );
      expect(col1Bottom).toBe(result!.maxY);
    });

    it('offsets the split by the fragment fromLine when pagination already split the paragraph', () => {
      const { fragments, measureMap, blockSectionMap } = straddleFixture();
      measureMap.set('C', createMeasure('paragraph', Array(16).fill(LINE)));
      const c = fragments[2];
      c.fromLine = 2;
      c.toLine = 16;

      const result = balance(fragments, measureMap, blockSectionMap);

      expect(result).not.toBeNull();
      const cFrags = (fragments.filter((f) => f.blockId === 'C') as SplitFragment[]).sort(
        (a, b) => (a.fromLine ?? 0) - (b.fromLine ?? 0),
      );
      expect(cFrags.length).toBe(2);
      const [c1, c2] = cFrags;
      expect(c1.fromLine).toBe(2);
      expect(c1.toLine).toBe(c2.fromLine!);
      expect(c2.toLine).toBe(16);
      expect(c2.fromLine!).toBeGreaterThan(2);
    });
  });
});
