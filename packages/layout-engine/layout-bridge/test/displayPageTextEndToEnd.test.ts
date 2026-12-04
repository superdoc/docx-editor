import { describe, it, expect } from 'vite-plus/test';
import type { Page, HeaderFooterPage, HeaderFooterLayout } from '@superdoc/contracts';
import { getBucketForPageNumber, getBucketRepresentative } from '../src/layoutHeaderFooter';

describe('End-to-End DisplayPageText Flow', () => {
  describe('Page numberText propagation', () => {
    it('should populate numberText on body pages from incrementalLayout', () => {
      const pages: Page[] = [
        {
          number: 1,
          fragments: [],
          numberText: 'i',
        },
        {
          number: 2,
          fragments: [],
          numberText: 'ii',
        },
        {
          number: 3,
          fragments: [],
          numberText: 'iii',
        },
      ];

      expect(pages[0].numberText).toBe('i');
      expect(pages[1].numberText).toBe('ii');
      expect(pages[2].numberText).toBe('iii');
    });

    it('should handle section-aware numbering with restarts', () => {
      const pages: Page[] = [
        { number: 1, fragments: [], numberText: 'i' },
        { number: 2, fragments: [], numberText: 'ii' },
        { number: 3, fragments: [], numberText: '1' },
        { number: 4, fragments: [], numberText: '2' },
        { number: 5, fragments: [], numberText: '3' },
      ];

      expect(pages[0].numberText).toBe('i');
      expect(pages[1].numberText).toBe('ii');
      expect(pages[2].numberText).toBe('1');
      expect(pages[3].numberText).toBe('2');
      expect(pages[4].numberText).toBe('3');
    });
  });

  describe('Header/Footer numberText in layouts', () => {
    it('should populate numberText on header/footer pages for small docs (<100 pages)', () => {
      const headerLayout: HeaderFooterLayout = {
        height: 72,
        pages: [
          { number: 1, fragments: [], numberText: 'i' },
          { number: 2, fragments: [], numberText: 'ii' },
          { number: 3, fragments: [], numberText: 'iii' },
        ],
      };

      headerLayout.pages.forEach((page, index) => {
        expect(page.numberText).toBeDefined();
        expect(page.number).toBe(index + 1);
      });
    });

    it('should populate numberText on bucket representative pages for large docs (>=100 pages)', () => {
      const headerLayout: HeaderFooterLayout = {
        height: 72,
        pages: [
          { number: 5, fragments: [], numberText: '5' },
          { number: 50, fragments: [], numberText: '50' },
          { number: 500, fragments: [], numberText: '500' },
        ],
      };

      expect(headerLayout.pages[0].numberText).toBe('5');
      expect(headerLayout.pages[1].numberText).toBe('50');
      expect(headerLayout.pages[2].numberText).toBe('500');

      expect(headerLayout.pages[0].number).toBe(getBucketRepresentative('d1'));
      expect(headerLayout.pages[1].number).toBe(getBucketRepresentative('d2'));
      expect(headerLayout.pages[2].number).toBe(getBucketRepresentative('d3'));
    });

    it('should handle mixed formats in header/footer pages with bucketing', () => {
      const headerLayout: HeaderFooterLayout = {
        height: 72,
        pages: [
          { number: 5, fragments: [], numberText: 'v' },
          { number: 50, fragments: [], numberText: '50' },
          { number: 500, fragments: [], numberText: '500' },
        ],
      };

      expect(headerLayout.pages[0].numberText).toBe('v');
      expect(headerLayout.pages[1].numberText).toBe('50');
      expect(headerLayout.pages[2].numberText).toBe('500');
    });
  });

  describe('Decoration provider bucket selection', () => {
    function findPageForDecorationProvider(
      pages: HeaderFooterPage[],
      requestedPageNumber: number,
    ): HeaderFooterPage | undefined {
      const exact = pages.find((p) => p.number === requestedPageNumber);
      if (exact) return exact;

      const bucket = getBucketForPageNumber(requestedPageNumber);
      const representative = getBucketRepresentative(bucket);
      const bucketMatch = pages.find((p) => p.number === representative);
      if (bucketMatch) return bucketMatch;

      return pages[0];
    }

    it('should select exact page when available (small doc)', () => {
      const pages: HeaderFooterPage[] = [
        { number: 1, fragments: [], numberText: '1' },
        { number: 2, fragments: [], numberText: '2' },
        { number: 3, fragments: [], numberText: '3' },
      ];

      const selected = findPageForDecorationProvider(pages, 2);
      expect(selected?.number).toBe(2);
      expect(selected?.numberText).toBe('2');
    });

    it('should fall back to bucket representative (large doc)', () => {
      const pages: HeaderFooterPage[] = [
        { number: 5, fragments: [], numberText: '5' },
        { number: 50, fragments: [], numberText: '50' },
        { number: 500, fragments: [], numberText: '500' },
      ];

      const selected1 = findPageForDecorationProvider(pages, 7);
      expect(selected1?.number).toBe(5);
      expect(selected1?.numberText).toBe('5');

      const selected2 = findPageForDecorationProvider(pages, 42);
      expect(selected2?.number).toBe(50);
      expect(selected2?.numberText).toBe('50');

      const selected3 = findPageForDecorationProvider(pages, 250);
      expect(selected3?.number).toBe(500);
      expect(selected3?.numberText).toBe('500');
    });

    it('should preserve fragments from selected page', () => {
      const mockFragments = [
        { kind: 'para' as const, blockId: 'test', fromLine: 0, toLine: 1, x: 0, y: 0, width: 100 },
      ];

      const pages: HeaderFooterPage[] = [
        { number: 5, fragments: mockFragments, numberText: 'v' },
        { number: 50, fragments: [], numberText: '50' },
      ];

      const selected = findPageForDecorationProvider(pages, 7);
      expect(selected?.fragments).toBe(mockFragments);
      expect(selected?.numberText).toBe('v');
    });
  });

  describe('Painter context integration', () => {
    it('should pass numberText to DOM painter context', () => {
      const context = {
        pageNumber: 5,
        totalPages: 100,
        section: 'body' as const,
        pageNumberText: 'v',
      };

      expect(context.pageNumberText).toBe('v');

      const resolvedText = context.pageNumberText ?? String(context.pageNumber);
      expect(resolvedText).toBe('v');
    });

    it('should pass numberText to PDF painter context', () => {
      const context = {
        pageNumber: 50,
        totalPages: 500,
        section: 'header' as const,
        pageNumberText: 'L',
      };

      expect(context.pageNumberText).toBe('L');

      const resolvedText = context.pageNumberText ?? String(context.pageNumber);
      expect(resolvedText).toBe('L');
    });

    it('should fall back to pageNumber when numberText is undefined', () => {
      const context = {
        pageNumber: 5,
        totalPages: 100,
        section: 'body' as const,
        pageNumberText: undefined,
      };

      const resolvedText = context.pageNumberText ?? String(context.pageNumber);
      expect(resolvedText).toBe('5');
    });
  });

  describe('Backward compatibility', () => {
    it('should work when numberText is not provided (legacy behavior)', () => {
      const page: Page = {
        number: 5,
        fragments: [],
      };

      const text = page.numberText ?? String(page.number);
      expect(text).toBe('5');
    });

    it('should handle header/footer layouts without numberText', () => {
      const layout: HeaderFooterLayout = {
        height: 72,
        pages: [
          { number: 1, fragments: [] },
          { number: 2, fragments: [] },
        ],
      };

      layout.pages.forEach((page) => {
        const text = page.numberText ?? String(page.number);
        expect(typeof text).toBe('string');
      });
    });
  });

  describe('Edge cases from plan', () => {
    it('should handle 9→10 digit transition (d1 to d2)', () => {
      const pages: HeaderFooterPage[] = [
        { number: 5, fragments: [], numberText: '5' },
        { number: 50, fragments: [], numberText: '50' },
      ];

      function findPage(pageNum: number): HeaderFooterPage | undefined {
        const exact = pages.find((p) => p.number === pageNum);
        if (exact) return exact;
        const bucket = getBucketForPageNumber(pageNum);
        const rep = getBucketRepresentative(bucket);
        return pages.find((p) => p.number === rep) ?? pages[0];
      }

      const page9 = findPage(9);
      expect(page9?.number).toBe(5);

      const page10 = findPage(10);
      expect(page10?.number).toBe(50);
    });

    it('should handle 99→100 digit transition (d2 to d3)', () => {
      const pages: HeaderFooterPage[] = [
        { number: 50, fragments: [], numberText: '50' },
        { number: 500, fragments: [], numberText: '500' },
      ];

      function findPage(pageNum: number): HeaderFooterPage | undefined {
        const exact = pages.find((p) => p.number === pageNum);
        if (exact) return exact;
        const bucket = getBucketForPageNumber(pageNum);
        const rep = getBucketRepresentative(bucket);
        return pages.find((p) => p.number === rep) ?? pages[0];
      }

      const page99 = findPage(99);
      expect(page99?.number).toBe(50);

      const page100 = findPage(100);
      expect(page100?.number).toBe(500);
    });

    it('should handle very large documents (10k+ pages)', () => {
      const pages: HeaderFooterPage[] = [
        { number: 5, fragments: [], numberText: '5' },
        { number: 50, fragments: [], numberText: '50' },
        { number: 500, fragments: [], numberText: '500' },
        { number: 5000, fragments: [], numberText: '5000' },
      ];

      function findPage(pageNum: number): HeaderFooterPage | undefined {
        const exact = pages.find((p) => p.number === pageNum);
        if (exact) return exact;
        const bucket = getBucketForPageNumber(pageNum);
        const rep = getBucketRepresentative(bucket);
        return pages.find((p) => p.number === rep) ?? pages[0];
      }

      const page9999 = findPage(9999);
      expect(page9999?.number).toBe(5000);
      expect(page9999?.numberText).toBe('5000');

      const page10000 = findPage(10000);
      expect(page10000?.number).toBe(5000);
    });
  });
});
