import { describe, expect, it } from 'vite-plus/test';
import { resolveMeasurementConstraints } from '../src/incrementalLayout';
import type { FlowBlock, SectionBreakBlock } from '@superdoc/contracts';
import type { LayoutOptions } from '../../layout-engine/src/index';

describe('resolveMeasurementConstraints', () => {
  const DEFAULT_PAGE_SIZE = { w: 612, h: 792 };
  const DEFAULT_MARGINS = { top: 72, right: 72, bottom: 72, left: 72 };

  describe('base constraints without blocks', () => {
    it('computes base content dimensions without blocks', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });

    it('accounts for columns in base options', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        columns: { count: 2, gap: 48 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(210);
      expect(result.measurementHeight).toBe(648);
    });

    it('handles single column explicitly (no gap subtraction)', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        columns: { count: 1, gap: 0 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });

    it('handles three columns with gap', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 36, right: 36, bottom: 36, left: 36 },
        columns: { count: 3, gap: 24 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(164);
      expect(result.measurementHeight).toBe(720);
    });
  });

  describe('section break constraints', () => {
    it('computes max width from section break with wider margins', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        columns: { count: 1, gap: 0 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-1',
          margins: { top: 36, right: 36, bottom: 36, left: 36 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(540);
      expect(result.measurementHeight).toBe(720);
    });

    it('computes max width from section with columns', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        columns: { count: 1, gap: 0 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-1',
          columns: { count: 2, gap: 48 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });

    it('treats a section break without columns as a reset to single-column layout', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        columns: { count: 2, gap: 48 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-1',
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });

    it('handles multiple section breaks and returns max dimensions', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        columns: { count: 2, gap: 48 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-1',
          columns: { count: 1, gap: 0 },
        } as SectionBreakBlock,
        {
          kind: 'sectionBreak',
          id: 'section-2',
          columns: { count: 3, gap: 24 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });

    it('keeps the widest section width for measurement constraints when a custom column section is narrower', () => {
      const options: LayoutOptions = {
        pageSize: { w: 800, h: 792 },
        margins: { top: 72, right: 50, bottom: 72, left: 50 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-custom',
          columns: { count: 2, gap: 50, widths: [100, 550], equalWidth: false },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(700);
      expect(result.measurementHeight).toBe(648);
    });

    it('skips sections with invalid dimensions (negative content width)', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'invalid-section',
          margins: { top: 72, right: 400, bottom: 72, left: 400 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });

    it('handles section with custom page size', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-1',
          pageSize: { w: 842, h: 1191 },
          margins: { top: 72, right: 72, bottom: 72, left: 72 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(698);
      expect(result.measurementHeight).toBe(1047);
    });

    it('ignores non-sectionBreak blocks', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'paragraph',
          id: 'para-1',
          runs: [],
        },
        {
          kind: 'sectionBreak',
          id: 'section-1',
          margins: { top: 36, right: 36, bottom: 36, left: 36 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(540);
      expect(result.measurementHeight).toBe(720);
    });
  });

  describe('margin normalization', () => {
    it('handles undefined margins with defaults', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });

    it('handles partially undefined margins', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 50, left: 50 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(490);
      expect(result.measurementHeight).toBe(670);
    });

    it('handles section with partially undefined margins', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-1',
          margins: { left: 36 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(504);
      expect(result.measurementHeight).toBe(648);
    });
  });

  describe('semantic flow constraints', () => {
    it('uses semantic content width directly when provided', () => {
      const options: LayoutOptions = {
        flowMode: 'semantic',
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        semantic: {
          contentWidth: 530,
          marginTop: 40,
          marginBottom: 50,
        },
      };

      const result = resolveMeasurementConstraints(options);
      expect(result.measurementWidth).toBe(530);
      expect(result.measurementHeight).toBe(999910);
    });

    it('normalizes fractional semantic content width to match layout rounding', () => {
      const options: LayoutOptions = {
        flowMode: 'semantic',
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        semantic: {
          contentWidth: 530.9,
          marginTop: 40,
          marginBottom: 50,
        },
      };

      const result = resolveMeasurementConstraints(options);
      expect(result.measurementWidth).toBe(530);
      expect(result.measurementHeight).toBe(999910);
    });

    it('falls back to paginated constraints when semantic content width is missing', () => {
      const options: LayoutOptions = {
        flowMode: 'semantic',
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const result = resolveMeasurementConstraints(options);
      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });
  });

  describe('column width calculations', () => {
    it('handles zero gap in multi-column layout', () => {
      const options: LayoutOptions = {
        pageSize: { w: 600, h: 800 },
        margins: { top: 50, right: 50, bottom: 50, left: 50 },
        columns: { count: 2, gap: 0 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(250);
    });

    it('handles undefined gap (defaults to 0)', () => {
      const options: LayoutOptions = {
        pageSize: { w: 600, h: 800 },
        margins: { top: 50, right: 50, bottom: 50, left: 50 },
        columns: { count: 2 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(250);
    });

    it('handles negative gap (treated as 0)', () => {
      const options: LayoutOptions = {
        pageSize: { w: 600, h: 800 },
        margins: { top: 50, right: 50, bottom: 50, left: 50 },
        columns: { count: 2, gap: -10 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(250);
    });
  });

  describe('real-world scenarios', () => {
    it('handles document transitioning from single to multi-column', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        columns: { count: 1, gap: 0 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-2',
          columns: { count: 2, gap: 48 },
          margins: { top: 36, right: 36, bottom: 36, left: 36 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(720);
    });

    it('handles complex multi-section document', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 108, bottom: 72, left: 108 },
        columns: { count: 1, gap: 0 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-1',
          columns: { count: 2, gap: 36 },
        } as SectionBreakBlock,
        {
          kind: 'sectionBreak',
          id: 'section-2',
          columns: { count: 1, gap: 0 },
          margins: { top: 72, right: 144, bottom: 72, left: 144 },
        } as SectionBreakBlock,
        {
          kind: 'sectionBreak',
          id: 'section-3',
          columns: { count: 3, gap: 24 },
          margins: { top: 36, right: 36, bottom: 36, left: 36 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(396);
      expect(result.measurementHeight).toBe(720);
    });
  });

  describe('edge cases', () => {
    it('handles empty blocks array', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const result = resolveMeasurementConstraints(options, []);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });

    it('handles undefined blocks parameter', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(468);
      expect(result.measurementHeight).toBe(648);
    });

    it('handles section with very narrow content area', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'section-1',
          columns: { count: 10, gap: 20 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(468);
    });

    it('returns positive dimensions even with tight constraints', () => {
      const options: LayoutOptions = {
        pageSize: { w: 200, h: 200 },
        margins: { top: 90, right: 90, bottom: 90, left: 90 },
      };

      const result = resolveMeasurementConstraints(options);

      expect(result.measurementWidth).toBe(20);
      expect(result.measurementHeight).toBe(20);
    });
  });

  describe('mixed-orientation documents (SD-1859)', () => {
    it('takes max width across portrait and landscape sections', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'sb-1',
          pageSize: { w: 792, h: 612 },
          margins: { top: 72, right: 72, bottom: 72, left: 72 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(648);
    });

    it('takes max width across sections with different margins', () => {
      const options: LayoutOptions = {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 50, bottom: 72, left: 50 },
      };

      const blocks: FlowBlock[] = [
        {
          kind: 'sectionBreak',
          id: 'sb-1',
          pageSize: { w: 612, h: 792 },
          margins: { top: 72, right: 100, bottom: 72, left: 100 },
        } as SectionBreakBlock,
      ];

      const result = resolveMeasurementConstraints(options, blocks);

      expect(result.measurementWidth).toBe(512);
    });
  });
});
