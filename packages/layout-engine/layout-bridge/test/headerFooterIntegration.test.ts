import { describe, it, expect, vi } from 'vite-plus/test';
import type { FlowBlock, Measure, ParagraphBlock, TextRun, SectionMetadata } from '@superdoc/contracts';
import { incrementalLayout } from '../src/incrementalLayout';
import type { HeaderFooterBatch } from '../src/layoutHeaderFooter';

const makePageNumberParagraph = (id: string): FlowBlock => ({
  kind: 'paragraph',
  id,
  runs: [
    { text: 'Page ', fontFamily: 'Arial', fontSize: 12 },
    { text: '0', token: 'pageNumber', fontFamily: 'Arial', fontSize: 12 } as TextRun,
    { text: ' of ', fontFamily: 'Arial', fontSize: 12 },
    { text: '0', token: 'totalPageCount', fontFamily: 'Arial', fontSize: 12 } as TextRun,
  ],
});

const makeTextParagraph = (id: string, text: string): FlowBlock => ({
  kind: 'paragraph',
  id,
  runs: [{ text, fontFamily: 'Arial', fontSize: 12 }],
});

const makeMeasure = (totalHeight: number): Measure => ({
  kind: 'paragraph',
  lines: [
    {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 1,
      width: 200,
      ascent: totalHeight * 0.8,
      descent: totalHeight * 0.2,
      lineHeight: totalHeight,
    },
  ],
  totalHeight,
});

describe('End-to-End Header/Footer Token Resolution', () => {
  it('should resolve header/footer tokens with section-aware page numbering', async () => {
    const blocks: FlowBlock[] = Array.from({ length: 50 }, (_, i) =>
      makeTextParagraph(`body-${i}`, `Body paragraph ${i + 1}`),
    );

    const headerBlocks: HeaderFooterBatch = {
      default: [makePageNumberParagraph('header-default')],
    };

    const sectionMetadata: SectionMetadata[] = [
      {
        sectionIndex: 0,
        numbering: {
          format: 'decimal',
          start: 1,
        },
      },
    ];

    const measureBlock = vi.fn(async () => makeMeasure(20));

    const result = await incrementalLayout(
      [],
      null,
      blocks,
      {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        sectionMetadata,
      },
      measureBlock,
      {
        headerBlocks,
        constraints: { width: 468, height: 40 },
      },
    );

    expect(result.layout).toBeDefined();
    expect(result.layout.pages.length).toBeGreaterThan(0);

    expect(result.headers).toBeDefined();
    expect(result.headers?.length).toBe(1);

    const headerResult = result.headers![0];
    expect(headerResult.kind).toBe('header');
    expect(headerResult.type).toBe('default');

    expect(headerResult.layout.pages.length).toBeGreaterThan(0);

    const totalPages = result.layout.pages.length;
    expect(totalPages).toBeGreaterThan(1);
    expect(totalPages).toBeLessThan(100);

    expect(headerResult.layout.pages.length).toBe(totalPages);
  });

  it('should use digit bucketing for large documents (>=100 pages)', async () => {
    const blocks: FlowBlock[] = Array.from({ length: 3500 }, (_, i) => makeTextParagraph(`body-${i}`, `Para ${i + 1}`));

    const headerBlocks: HeaderFooterBatch = {
      default: [makePageNumberParagraph('header-large-doc')],
    };

    const measureBlock = vi.fn(async () => makeMeasure(20));

    const result = await incrementalLayout(
      [],
      null,
      blocks,
      {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      },
      measureBlock,
      {
        headerBlocks,
        constraints: { width: 468, height: 40 },
      },
    );

    expect(result.headers).toBeDefined();
    const headerResult = result.headers![0];

    const totalPages = result.layout.pages.length;

    if (totalPages >= 100) {
      expect(headerResult.layout.pages.length).toBeLessThan(10);
      expect(headerResult.layout.pages.length).toBeGreaterThan(0);

      const pageNumbers = headerResult.layout.pages.map((p) => p.number);
      expect(pageNumbers).toContain(5);
      expect(pageNumbers).toContain(50);
      expect(pageNumbers).toContain(500);
    } else {
      expect(headerResult.layout.pages.length).toBe(totalPages);
    }
  });

  it('should handle multiple header/footer variants independently', async () => {
    const blocks: FlowBlock[] = Array.from({ length: 30 }, (_, i) =>
      makeTextParagraph(`body-${i}`, `Content ${i + 1}`),
    );

    const headerBlocks: HeaderFooterBatch = {
      default: [makePageNumberParagraph('header-default')],
      first: [makeTextParagraph('header-first', 'First Page Header')],
      odd: [makePageNumberParagraph('header-odd')],
    };

    const footerBlocks: HeaderFooterBatch = {
      default: [makePageNumberParagraph('footer-default')],
    };

    const measureBlock = vi.fn(async () => makeMeasure(20));

    const result = await incrementalLayout(
      [],
      null,
      blocks,
      {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      },
      measureBlock,
      {
        headerBlocks,
        footerBlocks,
        constraints: { width: 468, height: 40 },
      },
    );

    expect(result.headers).toBeDefined();
    expect(result.headers?.length).toBe(3);

    const variantTypes = result.headers!.map((h) => h.type);
    expect(variantTypes).toContain('default');
    expect(variantTypes).toContain('first');
    expect(variantTypes).toContain('odd');

    expect(result.footers).toBeDefined();
    expect(result.footers?.length).toBe(1);
    expect(result.footers![0].type).toBe('default');

    const firstVariant = result.headers!.find((h) => h.type === 'first');
    expect(firstVariant?.layout.pages.length).toBe(1);

    const defaultVariant = result.headers!.find((h) => h.type === 'default');
    const totalPages = result.layout.pages.length;
    expect(defaultVariant?.layout.pages.length).toBe(totalPages);
  });

  it('should not mutate original header/footer blocks', async () => {
    const originalHeaderBlock = makePageNumberParagraph('header-original');
    const originalBlockCopy = JSON.parse(JSON.stringify(originalHeaderBlock));

    const blocks: FlowBlock[] = [makeTextParagraph('body-1', 'Content 1'), makeTextParagraph('body-2', 'Content 2')];

    const headerBlocks: HeaderFooterBatch = {
      default: [originalHeaderBlock],
    };

    const measureBlock = vi.fn(async () => makeMeasure(20));

    await incrementalLayout(
      [],
      null,
      blocks,
      {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      },
      measureBlock,
      {
        headerBlocks,
        constraints: { width: 468, height: 40 },
      },
    );

    expect(originalHeaderBlock).toEqual(originalBlockCopy);
  });

  it('should work with section-aware numbering (roman numerals)', async () => {
    const blocks: FlowBlock[] = Array.from({ length: 20 }, (_, i) => makeTextParagraph(`body-${i}`, `Text ${i + 1}`));

    const headerBlocks: HeaderFooterBatch = {
      default: [makePageNumberParagraph('header-roman')],
    };

    const sectionMetadata: SectionMetadata[] = [
      {
        sectionIndex: 0,
        numbering: {
          format: 'lowerRoman',
          start: 1,
        },
      },
    ];

    const measureBlock = vi.fn(async () => makeMeasure(20));

    const result = await incrementalLayout(
      [],
      null,
      blocks,
      {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
        sectionMetadata,
      },
      measureBlock,
      {
        headerBlocks,
        constraints: { width: 468, height: 40 },
      },
    );

    expect(result.headers).toBeDefined();
    const headerResult = result.headers![0];

    expect(headerResult.layout.pages.length).toBeGreaterThan(0);

    expect(headerResult.layout.height).toBeGreaterThan(0);
  });

  it('should handle edge case: single page document', async () => {
    const blocks: FlowBlock[] = [makeTextParagraph('body-1', 'Single page content')];

    const headerBlocks: HeaderFooterBatch = {
      default: [makePageNumberParagraph('header-single')],
    };

    const measureBlock = vi.fn(async () => makeMeasure(20));

    const result = await incrementalLayout(
      [],
      null,
      blocks,
      {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      },
      measureBlock,
      {
        headerBlocks,
        constraints: { width: 468, height: 40 },
      },
    );

    expect(result.layout.pages.length).toBe(1);
    expect(result.headers).toBeDefined();

    const headerResult = result.headers![0];
    expect(headerResult.layout.pages.length).toBe(1);
    expect(headerResult.layout.pages[0].number).toBe(1);
  });

  it('should handle documents without headers/footers', async () => {
    const blocks: FlowBlock[] = Array.from({ length: 10 }, (_, i) =>
      makeTextParagraph(`body-${i}`, `Content ${i + 1}`),
    );

    const measureBlock = vi.fn(async () => makeMeasure(20));

    const result = await incrementalLayout(
      [],
      null,
      blocks,
      {
        pageSize: { w: 612, h: 792 },
        margins: { top: 72, right: 72, bottom: 72, left: 72 },
      },
      measureBlock,
    );

    expect(result.layout.pages.length).toBeGreaterThan(0);
    expect(result.headers).toBeUndefined();
    expect(result.footers).toBeUndefined();
  });
});
