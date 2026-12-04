import { describe, expect, it } from 'bun:test';
import { createFloatingObjectManager } from './floating-objects.js';
import type { ImageBlock, ImageMeasure, TableBlock, TableMeasure } from '@superdoc/contracts';

describe('FloatingObjectManager', () => {
  const mockColumns = { width: 600, gap: 20, count: 1 };

  const createMockImageBlock = (overrides: Partial<ImageBlock> = {}): ImageBlock => ({
    kind: 'image',
    id: 'test-image',
    src: 'test.png',
    width: 200,
    height: 150,
    anchor: {
      isAnchored: true,
      hRelativeFrom: 'column',
      vRelativeFrom: 'paragraph',
      alignH: 'left',
      offsetH: 0,
      offsetV: 0,
    },
    wrap: {
      type: 'Square',
      wrapText: 'right',
      distTop: 0,
      distBottom: 0,
      distLeft: 0,
      distRight: 10,
    },
    ...overrides,
  });

  const createMockMeasure = (overrides: Partial<ImageMeasure> = {}): ImageMeasure => ({
    kind: 'image',
    width: 200,
    height: 150,
    ...overrides,
  });

  describe('registerDrawing', () => {
    it('creates exclusion zone for anchored image with Square wrap', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock();
      const measure = createMockMeasure();

      manager.registerDrawing(imageBlock, measure, 100, 0, 1);

      const zones = manager.getAllFloatsForPage(1);
      expect(zones).toHaveLength(1);
      expect(zones[0]).toMatchObject({
        imageBlockId: 'test-image',
        pageNumber: 1,
        columnIndex: 0,
        bounds: {
          x: 0,
          y: 100,
          width: 200,
          height: 150,
        },
        distances: {
          top: 0,
          bottom: 0,
          left: 0,
          right: 10,
        },
        wrapMode: 'left',
      });
    });

    it('skips non-anchored images', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        anchor: undefined,
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      expect(manager.getAllFloatsForPage(1)).toHaveLength(0);
    });

    it('skips images with None wrap type', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        wrap: { type: 'None' },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      expect(manager.getAllFloatsForPage(1)).toHaveLength(0);
    });

    it('skips images with Inline wrap type', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        wrap: { type: 'Inline' },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      expect(manager.getAllFloatsForPage(1)).toHaveLength(0);
    });

    it('computes correct X position for right-aligned image', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          alignH: 'right',
          offsetH: 20,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const zones = manager.getAllFloatsForPage(1);
      expect(zones[0].bounds.x).toBe(600 - 200 - 20);
    });

    it('computes correct X position for center-aligned image', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          alignH: 'center',
          offsetH: 10,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const zones = manager.getAllFloatsForPage(1);
      expect(zones[0].bounds.x).toBe((600 - 200) / 2 + 10);
    });

    it('uses fully resolved anchor Y for exclusion bounds (offset applied upstream)', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          offsetV: 50,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 150, 0, 1);

      const zones = manager.getAllFloatsForPage(1);
      expect(zones[0].bounds.y).toBe(150);
    });

    it('uses the physical page number for logical inside alignment', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 72, right: 72 }, 600);
      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'margin',
          alignH: 'inside',
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure({ width: 100 }), 100, 0, 2);

      expect(manager.getAllFloatsForPage(2)[0]?.bounds.x).toBe(428);
    });
  });

  describe('registerTable', () => {
    it('uses the shared physical-page placement contract for logical table alignment', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 72, right: 72 }, 600);
      const table: TableBlock = {
        kind: 'table',
        id: 'logical-table',
        rows: [],
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'margin',
          alignH: 'inside',
          vRelativeFrom: 'paragraph',
        },
        wrap: { type: 'Square' },
      };
      const measure: TableMeasure = {
        kind: 'table',
        rows: [],
        columnWidths: [100],
        totalWidth: 100,
        totalHeight: 30,
      };

      manager.registerTable(table, measure, 80, 0, 2);

      expect(manager.getAllFloatsForPage(2)[0]?.bounds.x).toBe(428);
    });

    it('replaces the stale exclusion when a table follows its anchor to another page', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const table: TableBlock = {
        kind: 'table',
        id: 'moving-table',
        rows: [],
        anchor: { isAnchored: true, vRelativeFrom: 'paragraph' },
        wrap: { type: 'Square' },
      };
      const measure: TableMeasure = {
        kind: 'table',
        rows: [],
        columnWidths: [100],
        totalWidth: 100,
        totalHeight: 30,
      };

      manager.registerTable(table, measure, 80, 0, 1);
      manager.registerTable(table, measure, 20, 0, 2);

      expect(manager.getAllFloatsForPage(1)).toHaveLength(0);
      expect(manager.getAllFloatsForPage(2)).toHaveLength(1);
      expect(manager.getAllFloatsForPage(2)[0].bounds.y).toBe(20);
    });
  });

  describe('getExclusionsForLine', () => {
    it('returns exclusion when line vertically overlaps image', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock();

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const exclusions = manager.getExclusionsForLine(120, 20, 0, 1);
      expect(exclusions).toHaveLength(1);
    });

    it('returns empty array when line does not overlap image vertically', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock();

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const exclusions = manager.getExclusionsForLine(300, 20, 0, 1);
      expect(exclusions).toHaveLength(0);
    });

    it('considers distance margins in overlap calculation', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distTop: 10,
          distBottom: 10,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const exclusions = manager.getExclusionsForLine(95, 5, 0, 1);
      expect(exclusions).toHaveLength(1);

      const exclusions2 = manager.getExclusionsForLine(255, 5, 0, 1);
      expect(exclusions2).toHaveLength(1);
    });

    it('filters by page number', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock();

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const exclusions = manager.getExclusionsForLine(120, 20, 0, 2);
      expect(exclusions).toHaveLength(0);
    });

    it('filters by column index', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock();

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const exclusions = manager.getExclusionsForLine(120, 20, 1, 1);
      expect(exclusions).toHaveLength(0);
    });
  });

  describe('computeAvailableWidth', () => {
    it('returns full width when no exclusions', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);
      expect(result).toEqual({ width: 600, offsetX: 0 });
    });

    it('reduces width for left-side image (wrapText=right)', () => {
      const manager = createFloatingObjectManager(mockColumns);
      const imageBlock = createMockImageBlock({
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distLeft: 5,
          distRight: 10,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);
      expect(result.width).toBe(600 - 200 - 10);
      expect(result.offsetX).toBe(200 + 10);
    });

    it('reduces width for right-side image (wrapText=left)', () => {
      const manager = createFloatingObjectManager(mockColumns);
      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          alignH: 'right',
        },
        wrap: {
          type: 'Square',
          wrapText: 'left',
          distLeft: 5,
          distRight: 10,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);
      expect(result.width).toBe(600 - 200 - 5);
      expect(result.offsetX).toBe(0);
    });

    it('returns full width for TopAndBottom wrap', () => {
      const manager = createFloatingObjectManager(mockColumns);
      const imageBlock = createMockImageBlock({
        wrap: {
          type: 'TopAndBottom',
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);
      expect(result).toEqual({ width: 600, offsetX: 0 });
    });

    it('ensures minimum width of 1px', () => {
      const manager = createFloatingObjectManager(mockColumns);
      const imageBlock = createMockImageBlock({
        width: 700,
        wrap: {
          type: 'Square',
          wrapText: 'right',
        },
      });
      const measure = createMockMeasure({ width: 700 });

      manager.registerDrawing(imageBlock, measure, 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);
      expect(result.width).toBeGreaterThanOrEqual(1);
    });
  });

  describe('computeAvailableRegions', () => {
    it('preserves both regions around a centered bothSides float', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        width: 200,
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'column',
          vRelativeFrom: 'paragraph',
          alignH: 'center',
        },
        wrap: {
          type: 'Square',
          wrapText: 'bothSides',
          distLeft: 10,
          distRight: 10,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure({ width: 200 }), 100, 0, 1);

      expect(manager.computeAvailableRegions(120, 20, 600, 0, 1)).toEqual([
        { offsetX: 0, width: 190 },
        { offsetX: 410, width: 190 },
      ]);
    });

    it('returns a minimal constraint when a float consumes the whole column', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        width: 700,
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'column',
          vRelativeFrom: 'paragraph',
          alignH: 'left',
        },
        wrap: { type: 'Square', wrapText: 'bothSides' },
      });

      manager.registerDrawing(imageBlock, createMockMeasure({ width: 700 }), 100, 0, 1);

      expect(manager.computeAvailableRegions(120, 20, 600, 0, 1)).toEqual([{ offsetX: 0, width: 1 }]);
    });

    it('returns the whole column outside the float band', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      manager.registerDrawing(createMockImageBlock(), createMockMeasure(), 100, 0, 1);

      expect(manager.computeAvailableRegions(300, 20, 600, 0, 1)).toEqual([{ offsetX: 0, width: 600 }]);
    });
  });

  describe('computeVerticalClearance', () => {
    it('clears a TopAndBottom float including its bottom text distance', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        wrap: {
          type: 'TopAndBottom',
          distBottom: 12,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure({ height: 150 }), 100, 0, 1);

      expect(manager.computeVerticalClearance(120, 20, 0, 1)).toBe(262);
      expect(manager.computeVerticalClearance(300, 20, 0, 1)).toBeNull();
    });

    it('clears a Square float when it leaves no usable horizontal region', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        width: 700,
        wrap: {
          type: 'Square',
          wrapText: 'bothSides',
          distBottom: 12,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure({ width: 700, height: 150 }), 100, 0, 1);

      expect(manager.computeVerticalClearance(120, 20, 0, 1)).toBe(262);
      expect(manager.computeVerticalClearance(300, 20, 0, 1)).toBeNull();
    });

    it('does not clear a Square float while a usable side region remains', () => {
      const manager = createFloatingObjectManager(mockColumns, { left: 0, right: 0 }, 600);
      const imageBlock = createMockImageBlock({
        width: 300,
        wrap: { type: 'Square', wrapText: 'bothSides' },
      });

      manager.registerDrawing(imageBlock, createMockMeasure({ width: 300, height: 150 }), 100, 0, 1);

      expect(manager.computeVerticalClearance(120, 20, 0, 1)).toBeNull();
    });
  });

  describe('getAllFloatsForPage', () => {
    it('returns only floats for specified page', () => {
      const manager = createFloatingObjectManager(mockColumns);
      const image1 = createMockImageBlock({ id: 'img-1' });
      const image2 = createMockImageBlock({ id: 'img-2' });
      const measure = createMockMeasure();

      manager.registerDrawing(image1, measure, 100, 0, 1);
      manager.registerDrawing(image2, measure, 200, 0, 2);

      const page1Floats = manager.getAllFloatsForPage(1);
      expect(page1Floats).toHaveLength(1);
      expect(page1Floats[0].imageBlockId).toBe('img-1');

      const page2Floats = manager.getAllFloatsForPage(2);
      expect(page2Floats).toHaveLength(1);
      expect(page2Floats[0].imageBlockId).toBe('img-2');
    });
  });

  describe('clear', () => {
    it('removes all registered exclusion zones', () => {
      const manager = createFloatingObjectManager(mockColumns);
      const imageBlock = createMockImageBlock();

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);
      expect(manager.getAllFloatsForPage(1)).toHaveLength(1);

      manager.clear();
      expect(manager.getAllFloatsForPage(1)).toHaveLength(0);
    });
  });

  describe('computeAvailableWidth - Multiple Floats', () => {
    it('handles multiple floats on same side (left)', () => {
      const manager = createFloatingObjectManager(mockColumns);

      const float1 = createMockImageBlock({
        id: 'float-1',
        width: 100,
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distLeft: 0,
          distRight: 10,
        },
      });

      const float2 = createMockImageBlock({
        id: 'float-2',
        width: 150,
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distLeft: 0,
          distRight: 5,
        },
      });

      manager.registerDrawing(float1, createMockMeasure({ width: 100 }), 100, 0, 1);
      manager.registerDrawing(float2, createMockMeasure({ width: 150 }), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);

      expect(result.width).toBe(600 - 155);
      expect(result.offsetX).toBe(155);
    });

    it('handles multiple floats on same side (right)', () => {
      const manager = createFloatingObjectManager(mockColumns);

      const float1 = createMockImageBlock({
        id: 'float-1',
        width: 100,
        anchor: {
          isAnchored: true,
          alignH: 'right',
        },
        wrap: {
          type: 'Square',
          wrapText: 'left',
          distLeft: 10,
          distRight: 0,
        },
      });

      const float2 = createMockImageBlock({
        id: 'float-2',
        width: 120,
        anchor: {
          isAnchored: true,
          alignH: 'right',
        },
        wrap: {
          type: 'Square',
          wrapText: 'left',
          distLeft: 15,
          distRight: 0,
        },
      });

      manager.registerDrawing(float1, createMockMeasure({ width: 100 }), 100, 0, 1);
      manager.registerDrawing(float2, createMockMeasure({ width: 120 }), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);

      expect(result.width).toBe(465);
      expect(result.offsetX).toBe(0);
    });

    it('handles floats on both sides', () => {
      const manager = createFloatingObjectManager(mockColumns);

      const leftFloat = createMockImageBlock({
        id: 'left-float',
        width: 100,
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distLeft: 0,
          distRight: 10,
        },
      });

      const rightFloat = createMockImageBlock({
        id: 'right-float',
        width: 150,
        anchor: {
          isAnchored: true,
          alignH: 'right',
        },
        wrap: {
          type: 'Square',
          wrapText: 'left',
          distLeft: 10,
          distRight: 0,
        },
      });

      manager.registerDrawing(leftFloat, createMockMeasure({ width: 100 }), 100, 0, 1);
      manager.registerDrawing(rightFloat, createMockMeasure({ width: 150 }), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);

      expect(result.width).toBe(330);
      expect(result.offsetX).toBe(110);
    });

    it('returns minimal width when floats completely overlap', () => {
      const manager = createFloatingObjectManager(mockColumns);

      const leftFloat = createMockImageBlock({
        id: 'left-float',
        width: 400,
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distLeft: 0,
          distRight: 0,
        },
      });

      const rightFloat = createMockImageBlock({
        id: 'right-float',
        width: 300,
        anchor: {
          isAnchored: true,
          alignH: 'right',
        },
        wrap: {
          type: 'Square',
          wrapText: 'left',
          distLeft: 0,
          distRight: 0,
        },
      });

      manager.registerDrawing(leftFloat, createMockMeasure({ width: 400 }), 100, 0, 1);
      manager.registerDrawing(rightFloat, createMockMeasure({ width: 300 }), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);

      expect(result.width).toBe(1);
      expect(result.offsetX).toBe(0);
    });

    it('handles mix of wrapping and non-wrapping floats', () => {
      const manager = createFloatingObjectManager(mockColumns);

      const nonWrappingFloat = createMockImageBlock({
        id: 'non-wrapping',
        width: 200,
        wrap: {
          type: 'TopAndBottom',
        },
      });

      const wrappingFloat = createMockImageBlock({
        id: 'wrapping',
        width: 100,
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distLeft: 0,
          distRight: 10,
        },
      });

      manager.registerDrawing(nonWrappingFloat, createMockMeasure({ width: 200 }), 100, 0, 1);
      manager.registerDrawing(wrappingFloat, createMockMeasure({ width: 100 }), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);

      expect(result.width).toBe(600 - 110);
      expect(result.offsetX).toBe(110);
    });

    it('handles bothSides wrapText for float on left', () => {
      const manager = createFloatingObjectManager(mockColumns);

      const float = createMockImageBlock({
        id: 'both-float',
        width: 100,
        anchor: {
          isAnchored: true,
          alignH: 'left',
        },
        wrap: {
          type: 'Square',
          wrapText: 'bothSides',
          distLeft: 5,
          distRight: 10,
        },
      });

      manager.registerDrawing(float, createMockMeasure({ width: 100 }), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);

      expect(result.width).toBe(600 - 110);
      expect(result.offsetX).toBe(110);
    });

    it('handles bothSides wrapText for float on right', () => {
      const manager = createFloatingObjectManager(mockColumns);

      const float = createMockImageBlock({
        id: 'both-float',
        width: 100,
        anchor: {
          isAnchored: true,
          alignH: 'right',
        },
        wrap: {
          type: 'Square',
          wrapText: 'bothSides',
          distLeft: 10,
          distRight: 5,
        },
      });

      manager.registerDrawing(float, createMockMeasure({ width: 100 }), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);

      expect(result.width).toBe(490);
      expect(result.offsetX).toBe(0);
    });

    it('handles largest wrapText mode', () => {
      const manager = createFloatingObjectManager(mockColumns);

      const float = createMockImageBlock({
        id: 'largest-float',
        width: 100,
        anchor: {
          isAnchored: true,
          alignH: 'left',
        },
        wrap: {
          type: 'Square',
          wrapText: 'largest',
          distLeft: 5,
          distRight: 10,
        },
      });

      manager.registerDrawing(float, createMockMeasure({ width: 100 }), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);

      expect(result.width).toBe(600 - 110);
      expect(result.offsetX).toBe(110);
    });

    it('returns full width when all exclusions are non-wrapping', () => {
      const manager = createFloatingObjectManager(mockColumns);

      const float1 = createMockImageBlock({
        id: 'float-1',
        wrap: { type: 'TopAndBottom' },
      });

      const float2 = createMockImageBlock({
        id: 'float-2',
        wrap: { type: 'TopAndBottom' },
      });

      manager.registerDrawing(float1, createMockMeasure(), 100, 0, 1);
      manager.registerDrawing(float2, createMockMeasure(), 100, 0, 1);

      const result = manager.computeAvailableWidth(120, 20, 600, 0, 1);

      expect(result.width).toBe(600);
      expect(result.offsetX).toBe(0);
    });
  });

  describe('setLayoutContext', () => {
    it('updates column context for wrapping calculations', () => {
      const initialColumns = { width: 400, gap: 20, count: 1 };
      const manager = createFloatingObjectManager(initialColumns, { left: 50, right: 50 }, 500);

      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'column',
          alignH: 'left',
          offsetH: 0,
          offsetV: 0,
        },
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distLeft: 0,
          distRight: 10,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const initialResult = manager.computeAvailableWidth(120, 20, 400, 0, 1);
      expect(initialResult.width).toBe(400 - 200 - 10);
      expect(initialResult.offsetX).toBe(210);

      const newColumns = { width: 200, gap: 24, count: 2 };
      manager.setLayoutContext(newColumns, { left: 36, right: 36 }, 612);

      const imageBlock2 = createMockImageBlock({
        id: 'test-image-2',
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'column',
          alignH: 'left',
          offsetH: 0,
          offsetV: 0,
        },
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distLeft: 0,
          distRight: 10,
        },
      });

      manager.registerDrawing(imageBlock2, createMockMeasure(), 200, 1, 1);

      const newResult = manager.computeAvailableWidth(220, 20, 200, 1, 1);
      expect(newResult.width).toBeLessThanOrEqual(200);
    });

    it('updates margins for positioning calculations', () => {
      const initialMargins = { left: 72, right: 72 };
      const initialColumns = { width: 468, gap: 0, count: 1 };
      const manager = createFloatingObjectManager(initialColumns, initialMargins, 612);

      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'margin',
          alignH: 'left',
          offsetH: 0,
          offsetV: 0,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const zones = manager.getAllFloatsForPage(1);
      expect(zones[0].bounds.x).toBe(72);

      const newMargins = { left: 36, right: 36 };
      const newColumns = { width: 540, gap: 0, count: 1 };
      manager.setLayoutContext(newColumns, newMargins, 612);

      const imageBlock2 = createMockImageBlock({
        id: 'test-image-2',
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'margin',
          alignH: 'left',
          offsetH: 0,
          offsetV: 0,
        },
      });

      manager.registerDrawing(imageBlock2, createMockMeasure(), 200, 0, 1);

      const newZones = manager.getAllFloatsForPage(1);
      const newImageZone = newZones.find((z) => z.imageBlockId === 'test-image-2');
      expect(newImageZone?.bounds.x).toBe(36);
    });

    it('updates page width for page-relative positioning', () => {
      const initialColumns = { width: 468, gap: 0, count: 1 };
      const manager = createFloatingObjectManager(initialColumns, { left: 72, right: 72 }, 612);

      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'page',
          alignH: 'right',
          offsetH: 0,
          offsetV: 0,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 0, 1);

      const zones = manager.getAllFloatsForPage(1);
      expect(zones[0].bounds.x).toBe(412);

      const newColumns = { width: 698, gap: 0, count: 1 };
      manager.setLayoutContext(newColumns, { left: 72, right: 72 }, 842);

      const imageBlock2 = createMockImageBlock({
        id: 'test-image-2',
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'page',
          alignH: 'right',
          offsetH: 0,
          offsetV: 0,
        },
      });

      manager.registerDrawing(imageBlock2, createMockMeasure(), 200, 0, 1);

      const newZones = manager.getAllFloatsForPage(1);
      const newImageZone = newZones.find((z) => z.imageBlockId === 'test-image-2');
      expect(newImageZone?.bounds.x).toBe(642);
    });

    it('handles context update for multi-column to single-column transition', () => {
      const initialColumns = { width: 234, gap: 48, count: 2 };
      const manager = createFloatingObjectManager(initialColumns, { left: 36, right: 36 }, 612);

      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'column',
          alignH: 'left',
          offsetH: 0,
          offsetV: 0,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 1, 1);

      const zones = manager.getAllFloatsForPage(1);
      expect(zones[0].bounds.x).toBe(318);

      const newColumns = { width: 468, gap: 0, count: 1 };
      manager.setLayoutContext(newColumns, { left: 72, right: 72 }, 612);

      const imageBlock2 = createMockImageBlock({
        id: 'test-image-2',
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'column',
          alignH: 'left',
          offsetH: 0,
          offsetV: 0,
        },
      });

      manager.registerDrawing(imageBlock2, createMockMeasure(), 200, 0, 1);

      const newZones = manager.getAllFloatsForPage(1);
      const newImageZone = newZones.find((z) => z.imageBlockId === 'test-image-2');
      expect(newImageZone?.bounds.x).toBe(72);
    });

    it('correctly computes wrapping with updated column gap', () => {
      const initialColumns = { width: 200, gap: 20, count: 2 };
      const manager = createFloatingObjectManager(initialColumns, { left: 50, right: 50 }, 500);

      const newColumns = { width: 200, gap: 40, count: 2 };
      manager.setLayoutContext(newColumns, { left: 50, right: 50 }, 500);

      const imageBlock = createMockImageBlock({
        anchor: {
          isAnchored: true,
          hRelativeFrom: 'column',
          alignH: 'left',
          offsetH: 0,
          offsetV: 0,
        },
        wrap: {
          type: 'Square',
          wrapText: 'right',
          distLeft: 0,
          distRight: 10,
        },
      });

      manager.registerDrawing(imageBlock, createMockMeasure(), 100, 1, 1);

      const result = manager.computeAvailableWidth(120, 20, 200, 1, 1);

      expect(result.width).toBeLessThanOrEqual(200);
      expect(result.offsetX).toBeGreaterThanOrEqual(0);
    });

    it('preserves existing floats when context is updated', () => {
      const initialColumns = { width: 400, gap: 0, count: 1 };
      const manager = createFloatingObjectManager(initialColumns, { left: 50, right: 50 }, 500);

      const imageBlock1 = createMockImageBlock({ id: 'image-1' });
      const imageBlock2 = createMockImageBlock({ id: 'image-2' });

      manager.registerDrawing(imageBlock1, createMockMeasure(), 100, 0, 1);
      manager.registerDrawing(imageBlock2, createMockMeasure(), 200, 0, 1);

      expect(manager.getAllFloatsForPage(1)).toHaveLength(2);

      const newColumns = { width: 500, gap: 0, count: 1 };
      manager.setLayoutContext(newColumns, { left: 40, right: 40 }, 600);

      expect(manager.getAllFloatsForPage(1)).toHaveLength(2);

      const imageBlock3 = createMockImageBlock({ id: 'image-3' });
      manager.registerDrawing(imageBlock3, createMockMeasure(), 300, 0, 1);

      expect(manager.getAllFloatsForPage(1)).toHaveLength(3);
    });
  });
});
