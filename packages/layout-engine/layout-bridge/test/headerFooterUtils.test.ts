import { describe, expect, it } from 'vite-plus/test';
import type { Layout } from '@superdoc/contracts';
import {
  defaultHeaderFooterIdentifier,
  extractIdentifierFromConverter,
  getHeaderFooterType,
  getHeaderFooterTypeForSection,
  getHeaderFooterIdForPage,
  resolveHeaderFooterForPage,
  resolveHeaderFooterForPageAndSection,
  buildMultiSectionIdentifier,
  defaultMultiSectionIdentifier,
} from '../src/headerFooterUtils';
import type { SectionMetadata } from '@superdoc/contracts';

const makeLayout = (): Layout => ({
  pageSize: { w: 600, h: 800 },
  pages: [
    { number: 1, fragments: [] },
    { number: 2, fragments: [] },
    { number: 3, fragments: [] },
  ],
  headerFooter: {
    default: {
      height: 36,
      pages: [
        { number: 1, fragments: [] },
        { number: 2, fragments: [] },
        { number: 3, fragments: [] },
      ],
    },
    first: {
      height: 40,
      pages: [{ number: 1, fragments: [] }],
    },
    even: {
      height: 32,
      pages: [{ number: 2, fragments: [] }],
    },
    odd: {
      height: 32,
      pages: [{ number: 3, fragments: [] }],
    },
  },
});

describe('headerFooterUtils', () => {
  it('extracts identifiers from SuperConverter metadata', () => {
    const identifier = extractIdentifierFromConverter({
      headerIds: { default: 'rId1', first: 'rId2', even: 'rId3', odd: 'rId4', titlePg: true },
      footerIds: { default: 'rId10' },
      pageStyles: { alternateHeaders: true },
    });

    expect(identifier.headerIds).toMatchObject({
      default: 'rId1',
      first: 'rId2',
      even: 'rId3',
      odd: 'rId4',
    });
    expect(identifier.footerIds.default).toBe('rId10');
    expect(identifier.titlePg).toBe(true);
    expect(identifier.alternateHeaders).toBe(true);
  });

  it('resolves first/even/odd precedence', () => {
    const identifier = extractIdentifierFromConverter({
      headerIds: { default: 'rId1', first: 'rIdFirst', even: 'rIdEven', odd: 'rIdOdd', titlePg: true },
      pageStyles: { alternateHeaders: true },
    });

    expect(getHeaderFooterType(1, identifier)).toBe('first');
    expect(getHeaderFooterType(2, identifier)).toBe('even');
    expect(getHeaderFooterType(3, identifier)).toBe('odd');
  });

  it('uses display page number parity when provided', () => {
    const identifier = extractIdentifierFromConverter({
      headerIds: { default: 'rId1', even: 'rIdEven', odd: 'rIdOdd' },
      pageStyles: { alternateHeaders: true },
    });

    expect(getHeaderFooterType(1, identifier, { parityPageNumber: 2 })).toBe('even');
  });

  it('treats negative odd display page numbers as odd', () => {
    const identifier = extractIdentifierFromConverter({
      headerIds: { default: 'rId1', even: 'rIdEven', odd: 'rIdOdd' },
      pageStyles: { alternateHeaders: true },
    });

    expect(getHeaderFooterType(1, identifier, { parityPageNumber: -1 })).toBe('odd');
  });

  it('keeps section-aware header selection when the effective page number is zero', () => {
    const identifier = buildMultiSectionIdentifier(
      [{ sectionIndex: 0, headerRefs: { default: 'rIdDefault', even: 'rIdEven' } }],
      { alternateHeaders: true },
    );

    expect(
      getHeaderFooterTypeForSection(0, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
        parityPageNumber: 0,
      }),
    ).toBe('even');
  });

  it('resolves section-aware header/footer pages when the effective page number is zero', () => {
    const identifier = buildMultiSectionIdentifier(
      [{ sectionIndex: 0, headerRefs: { default: 'rIdDefault', even: 'rIdEven' } }],
      { alternateHeaders: true },
    );
    const layout: Layout = {
      pageSize: { w: 600, h: 800 },
      pages: [
        {
          number: 1,
          fragments: [],
          sectionIndex: 0,
          displayNumber: 0,
          effectivePageNumber: 0,
          sectionRefs: { headerRefs: { default: 'rIdDefault', even: 'rIdEven' }, footerRefs: {} },
        },
      ],
      headerFooter: {
        default: { height: 36, pages: [{ number: 1, fragments: [] }] },
        even: { height: 36, pages: [{ number: 1, fragments: [] }] },
      },
    };

    expect(resolveHeaderFooterForPageAndSection(layout, 0, identifier, { kind: 'header' })).toMatchObject({
      type: 'even',
      contentId: 'rIdEven',
    });
  });
  it('uses default only for odd pages when alternating slots are missing', () => {
    const identifier = extractIdentifierFromConverter({
      headerIds: { default: 'rId1' },
      pageStyles: { alternateHeaders: true },
    });

    expect(getHeaderFooterType(2, identifier)).toBeNull();
    expect(getHeaderFooterType(3, identifier)).toBe('default');
  });

  it('resolves layout/page payloads for a given page', () => {
    const identifier = extractIdentifierFromConverter({
      headerIds: { default: 'rId1', first: 'rIdFirst', titlePg: true },
    });
    const layout = makeLayout();

    const first = resolveHeaderFooterForPage(layout, 0, identifier, { kind: 'header' });
    expect(first?.type).toBe('first');
    expect(first?.page.number).toBe(1);

    const defaultPage = resolveHeaderFooterForPage(layout, 1, identifier, { kind: 'header' });
    expect(defaultPage?.type).toBe('default');
    expect(defaultPage?.page.number).toBe(2);
  });

  it('returns null when identifier is empty', () => {
    const identifier = defaultHeaderFooterIdentifier();
    expect(getHeaderFooterType(1, identifier)).toBeNull();
  });

  it('honors footer identifiers separately from headers', () => {
    const identifier = extractIdentifierFromConverter({
      headerIds: { default: 'header-default' },
      footerIds: { default: 'footer-default', even: 'footer-even' },
      pageStyles: { alternateHeaders: true },
    });

    expect(getHeaderFooterType(1, identifier)).toBe('default');
    expect(getHeaderFooterType(2, identifier, { kind: 'footer' })).toBe('even');
  });

  it('returns null for invalid page numbers', () => {
    const identifier = extractIdentifierFromConverter({ headerIds: { default: 'rId1' } });
    expect(getHeaderFooterType(0, identifier)).toBeNull();
    expect(getHeaderFooterType(-1, identifier)).toBeNull();
  });

  it('returns null when layout has no headerFooter data', () => {
    const identifier = extractIdentifierFromConverter({ headerIds: { default: 'rId1' } });
    const layout: Layout = { pageSize: { w: 600, h: 800 }, pages: [{ number: 1, fragments: [] }] };
    expect(resolveHeaderFooterForPage(layout, 0, identifier)).toBeNull();
  });

  it('resolves first page when alternate headers disabled', () => {
    const identifier = extractIdentifierFromConverter({
      headerIds: { default: 'rId1', first: 'rIdFirst', titlePg: true },
    });

    expect(getHeaderFooterType(1, identifier)).toBe('first');
    expect(getHeaderFooterType(2, identifier)).toBe('default');
  });

  describe('scenario tests', () => {
    it('handles document with first page header only (no default)', () => {
      const identifier = extractIdentifierFromConverter({
        headerIds: { first: 'rIdFirst', titlePg: true },
      });

      expect(getHeaderFooterType(1, identifier)).toBe('first');
      expect(getHeaderFooterType(2, identifier)).toBeNull();
      expect(getHeaderFooterType(3, identifier)).toBeNull();
    });

    it('handles document with odd pages only', () => {
      const identifier = extractIdentifierFromConverter({
        headerIds: { default: 'rIdDefault', odd: 'rIdOdd' },
        pageStyles: { alternateHeaders: true },
      });

      expect(getHeaderFooterType(1, identifier)).toBe('odd');
      expect(getHeaderFooterType(3, identifier)).toBe('odd');
      expect(getHeaderFooterType(5, identifier)).toBe('odd');
      expect(getHeaderFooterType(2, identifier)).toBeNull();
      expect(getHeaderFooterType(4, identifier)).toBeNull();
    });

    it('handles document with all header/footer variants defined', () => {
      const identifier = extractIdentifierFromConverter({
        headerIds: { default: 'hDefault', first: 'hFirst', even: 'hEven', odd: 'hOdd', titlePg: true },
        footerIds: { default: 'fDefault', first: 'fFirst', even: 'fEven', odd: 'fOdd' },
        pageStyles: { alternateHeaders: true },
      });

      expect(getHeaderFooterType(1, identifier, { kind: 'header' })).toBe('first');
      expect(getHeaderFooterType(2, identifier, { kind: 'header' })).toBe('even');
      expect(getHeaderFooterType(3, identifier, { kind: 'header' })).toBe('odd');
      expect(getHeaderFooterType(4, identifier, { kind: 'header' })).toBe('even');

      expect(getHeaderFooterType(1, identifier, { kind: 'footer' })).toBe('first');
      expect(getHeaderFooterType(2, identifier, { kind: 'footer' })).toBe('even');
      expect(getHeaderFooterType(3, identifier, { kind: 'footer' })).toBe('odd');
      expect(getHeaderFooterType(4, identifier, { kind: 'footer' })).toBe('even');
    });

    it('handles document with no headers but footers present', () => {
      const identifier = extractIdentifierFromConverter({
        footerIds: { default: 'fDefault', first: 'fFirst', titlePg: true },
      });

      expect(getHeaderFooterType(1, identifier, { kind: 'header' })).toBeNull();
      expect(getHeaderFooterType(2, identifier, { kind: 'header' })).toBeNull();

      expect(getHeaderFooterType(1, identifier, { kind: 'footer' })).toBe('first');
      expect(getHeaderFooterType(2, identifier, { kind: 'footer' })).toBe('default');
      expect(getHeaderFooterType(3, identifier, { kind: 'footer' })).toBe('default');
    });
  });

  describe('multi-section first-page variants', () => {
    const sectionMetadata: SectionMetadata[] = [
      { sectionIndex: 0, headerRefs: { default: 'h0-default', first: 'h0-first' }, titlePg: true },
      { sectionIndex: 1, headerRefs: { default: 'h1-default', first: 'h1-first' }, titlePg: true },
    ];
    const layout: Layout = {
      pageSize: { w: 600, h: 800 },
      pages: [
        { number: 1, fragments: [], sectionIndex: 0 },
        { number: 2, fragments: [], sectionIndex: 0 },
        { number: 3, fragments: [], sectionIndex: 1 },
        { number: 4, fragments: [], sectionIndex: 1 },
      ],
      headerFooter: {
        default: {
          height: 36,
          pages: [{ number: 1, fragments: [] }],
        },
        first: {
          height: 40,
          pages: [{ number: 1, fragments: [] }],
        },
      },
    };

    it('treats the first page of a later section as a first-page header/footer', () => {
      const identifier = buildMultiSectionIdentifier(sectionMetadata);
      const sectionFirstPageType = getHeaderFooterTypeForSection(3, 1, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      expect(sectionFirstPageType).toBe('first');

      const secondPageType = getHeaderFooterTypeForSection(4, 1, identifier, {
        kind: 'header',
        sectionPageNumber: 2,
      });
      expect(secondPageType).toBe('default');
    });

    it('resolves layout info with section-aware first-page detection', () => {
      const identifier = buildMultiSectionIdentifier(sectionMetadata);
      const resolved = resolveHeaderFooterForPageAndSection(layout, 2, identifier, { kind: 'header' });

      expect(resolved?.sectionIndex).toBe(1);
      expect(resolved?.type).toBe('first');
      expect(resolved?.contentId).toBe('h1-first');
    });
  });

  describe('titlePg behavior (regression test for OOXML compliance)', () => {
    it('should NOT use first header when titlePg is false, even if first header reference exists', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default', first: 'h0-first' },
          titlePg: false,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);

      const firstPageType = getHeaderFooterTypeForSection(1, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      expect(firstPageType).toBe('default');

      expect(identifier.sectionTitlePg.get(0)).toBe(false);
      expect(identifier.titlePg).toBe(false);
    });

    it('should NOT use first header when titlePg is omitted (undefined)', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default', first: 'h0-first' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);

      const firstPageType = getHeaderFooterTypeForSection(1, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      expect(firstPageType).toBe('default');
    });

    it('should use first header only when titlePg is explicitly true', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default', first: 'h0-first' },
          titlePg: true,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);

      const firstPageType = getHeaderFooterTypeForSection(1, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      expect(firstPageType).toBe('first');

      const secondPageType = getHeaderFooterTypeForSection(2, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 2,
      });
      expect(secondPageType).toBe('default');
    });

    it('respects per-section titlePg when earlier sections enable it and later sections disable it', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default', first: 'h0-first' },
          titlePg: true,
        },
        {
          sectionIndex: 1,
          headerRefs: { default: 'h1-default', first: 'h1-first' },
          titlePg: false,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);

      const section0First = getHeaderFooterTypeForSection(1, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      const section1First = getHeaderFooterTypeForSection(3, 1, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });

      expect(section0First).toBe('first');
      expect(section1First).toBe('default');
      expect(identifier.sectionTitlePg.get(0)).toBe(true);
      expect(identifier.sectionTitlePg.get(1)).toBe(false);
    });
  });

  describe('buildMultiSectionIdentifier with converterIds parameter', () => {
    it('should merge converter IDs as fallbacks for null values', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: null, first: null },
          footerRefs: { default: null, even: null },
        },
      ];

      const converterIds = {
        headerIds: { default: 'converter-h-default', first: 'converter-h-first', odd: 'converter-h-odd' },
        footerIds: { default: 'converter-f-default', even: 'converter-f-even' },
      };

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, converterIds);

      expect(identifier.headerIds.default).toBe('converter-h-default');
      expect(identifier.headerIds.first).toBe('converter-h-first');
      expect(identifier.headerIds.odd).toBe('converter-h-odd');
      expect(identifier.footerIds.default).toBe('converter-f-default');
      expect(identifier.footerIds.even).toBe('converter-f-even');
    });

    it('keeps converter fallbacks on legacy fields without exposing them through section-aware resolution', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: null },
          footerRefs: { default: null },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, {
        headerIds: { default: 'converter-h-default' },
        footerIds: { default: 'converter-f-default' },
      });

      expect(identifier.headerIds.default).toBe('converter-h-default');
      expect(identifier.footerIds.default).toBe('converter-f-default');
      expect(getHeaderFooterTypeForSection(1, 0, identifier, { kind: 'header' })).toBeNull();
      expect(
        getHeaderFooterIdForPage({ number: 1, fragments: [], sectionIndex: 0 }, identifier, { kind: 'header' }),
      ).toBeNull();
      expect(getHeaderFooterTypeForSection(1, 0, identifier, { kind: 'footer' })).toBeNull();
      expect(
        getHeaderFooterIdForPage({ number: 1, fragments: [], sectionIndex: 0 }, identifier, { kind: 'footer' }),
      ).toBeNull();
    });

    it('does not apply a legacy converter default footer to a footerless first section', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          titlePg: false,
        },
        {
          sectionIndex: 15,
          footerRefs: { default: 'rId22' },
          titlePg: false,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, {
        footerIds: { default: 'rId22' },
      });

      expect(
        getHeaderFooterIdForPage({ number: 1, fragments: [], sectionIndex: 0 }, identifier, { kind: 'footer' }),
      ).toBeNull();
      expect(
        getHeaderFooterIdForPage({ number: 2, fragments: [], sectionIndex: 15 }, identifier, { kind: 'footer' }),
      ).toBe('rId22');
    });

    it('keeps converter titlePg fallback on legacy fields without exposing first refs through section-aware resolution', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { first: null },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, {
        headerIds: { first: 'converter-h-first', titlePg: true },
      });

      expect(identifier.titlePg).toBe(true);
      expect(identifier.headerIds.first).toBe('converter-h-first');
      expect(
        getHeaderFooterIdForPage({ number: 1, fragments: [], sectionIndex: 0 }, identifier, { kind: 'header' }),
      ).toBeNull();
    });

    it('does not apply legacy converter titlePg to section-aware variant selection when titlePg is omitted', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, {
        headerIds: { first: 'legacy-first', titlePg: true },
      });

      expect(identifier.titlePg).toBe(true);
      expect(getHeaderFooterTypeForSection(1, 0, identifier, { kind: 'header', sectionPageNumber: 1 })).toBe('default');
      expect(
        getHeaderFooterIdForPage({ number: 1, fragments: [], sectionIndex: 0 }, identifier, { kind: 'header' }),
      ).toBe('h0-default');
    });

    it('should NOT override existing section metadata with converter IDs', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'section-h-default', first: 'section-h-first' },
          footerRefs: { default: 'section-f-default' },
        },
      ];

      const converterIds = {
        headerIds: { default: 'converter-h-default', first: 'converter-h-first', even: 'converter-h-even' },
        footerIds: { default: 'converter-f-default', odd: 'converter-f-odd' },
      };

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, converterIds);

      expect(identifier.headerIds.default).toBe('section-h-default');
      expect(identifier.headerIds.first).toBe('section-h-first');
      expect(identifier.headerIds.even).toBe('converter-h-even');
      expect(identifier.footerIds.default).toBe('section-f-default');
      expect(identifier.footerIds.odd).toBe('converter-f-odd');
    });

    it('should prefer non-null section refs over converter fallbacks in section-aware resolution', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'section-h-default' },
          footerRefs: { default: 'section-f-default' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, {
        headerIds: { default: 'converter-h-default' },
        footerIds: { default: 'converter-f-default' },
      });

      expect(
        getHeaderFooterIdForPage({ number: 1, fragments: [], sectionIndex: 0 }, identifier, { kind: 'header' }),
      ).toBe('section-h-default');
      expect(
        getHeaderFooterIdForPage({ number: 1, fragments: [], sectionIndex: 0 }, identifier, { kind: 'footer' }),
      ).toBe('section-f-default');
    });

    it('should handle missing converterIds parameter gracefully', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'section-h-default' },
          footerRefs: { default: 'section-f-default' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, undefined);

      expect(identifier.headerIds.default).toBe('section-h-default');
      expect(identifier.headerIds.first).toBeNull();
      expect(identifier.footerIds.default).toBe('section-f-default');
      expect(identifier.footerIds.even).toBeNull();
    });

    it('should handle partial converterIds (only headerIds)', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: null },
          footerRefs: { default: null },
        },
      ];

      const converterIds = {
        headerIds: { default: 'converter-h-default', first: 'converter-h-first' },
      };

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, converterIds);

      expect(identifier.headerIds.default).toBe('converter-h-default');
      expect(identifier.headerIds.first).toBe('converter-h-first');
      expect(identifier.footerIds.default).toBeNull();
      expect(identifier.footerIds.first).toBeNull();
    });

    it('should handle partial converterIds (only footerIds)', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: null },
          footerRefs: { default: null },
        },
      ];

      const converterIds = {
        footerIds: { default: 'converter-f-default', even: 'converter-f-even' },
      };

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, converterIds);

      expect(identifier.headerIds.default).toBeNull();
      expect(identifier.headerIds.first).toBeNull();
      expect(identifier.footerIds.default).toBe('converter-f-default');
      expect(identifier.footerIds.even).toBe('converter-f-even');
    });

    it('should handle empty converterIds object', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'section-h-default' },
        },
      ];

      const converterIds = {};

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, converterIds);

      expect(identifier.headerIds.default).toBe('section-h-default');
      expect(identifier.headerIds.first).toBeNull();
      expect(identifier.footerIds.default).toBeNull();
    });

    it('should merge converter IDs with null values in section metadata correctly', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'section-h-default', first: null, even: null, odd: null },
          footerRefs: { default: null, first: null, even: 'section-f-even', odd: null },
        },
      ];

      const converterIds = {
        headerIds: { default: 'conv-h-def', first: 'conv-h-first', even: 'conv-h-even', odd: 'conv-h-odd' },
        footerIds: { default: 'conv-f-def', first: 'conv-f-first', even: 'conv-f-even', odd: 'conv-f-odd' },
      };

      const identifier = buildMultiSectionIdentifier(sectionMetadata, undefined, converterIds);

      expect(identifier.headerIds.default).toBe('section-h-default');
      expect(identifier.headerIds.first).toBe('conv-h-first');
      expect(identifier.headerIds.even).toBe('conv-h-even');
      expect(identifier.headerIds.odd).toBe('conv-h-odd');

      expect(identifier.footerIds.default).toBe('conv-f-def');
      expect(identifier.footerIds.first).toBe('conv-f-first');
      expect(identifier.footerIds.even).toBe('section-f-even');
      expect(identifier.footerIds.odd).toBe('conv-f-odd');
    });
  });

  describe('public multi-section identifier mutation', () => {
    it('resolves sections appended after creating the default identifier', () => {
      const identifier = defaultMultiSectionIdentifier();
      identifier.sections.push({
        sectionIndex: 0,
        headerRefs: { default: 'late-header' },
      });

      expect(
        getHeaderFooterIdForPage({ number: 1, fragments: [], sectionIndex: 0 }, identifier, { kind: 'header' }),
      ).toBe('late-header');
    });

    it('resolves mutations to a built identifier map value', () => {
      const identifier = buildMultiSectionIdentifier([{ sectionIndex: 0, headerRefs: { default: 'initial-header' } }]);
      const sectionHeaderIds = identifier.sectionHeaderIds.get(0);
      expect(sectionHeaderIds).toBeDefined();
      sectionHeaderIds!.default = 'updated-header';

      expect(
        getHeaderFooterIdForPage({ number: 1, fragments: [], sectionIndex: 0 }, identifier, { kind: 'header' }),
      ).toBe('updated-header');
    });
  });

  describe('header/footer inheritance across sections (SD-1370)', () => {
    it('returns "first" variant type when titlePg enabled but no first header defined', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'rId6', first: 'rId7' },
          titlePg: true,
        },
        {
          sectionIndex: 1,
          headerRefs: { default: 'rId8' },
          titlePg: true,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);

      const section0FirstPage = getHeaderFooterTypeForSection(1, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      expect(section0FirstPage).toBe('first');

      const section1FirstPage = getHeaderFooterTypeForSection(3, 1, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      expect(section1FirstPage).toBe('first');

      const section1SecondPage = getHeaderFooterTypeForSection(4, 1, identifier, {
        kind: 'header',
        sectionPageNumber: 2,
      });
      expect(section1SecondPage).toBe('default');
    });

    it('returns null when titlePg enabled but no headers exist anywhere', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: {},
          titlePg: true,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);

      const firstPage = getHeaderFooterTypeForSection(1, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      expect(firstPage).toBeNull();
    });

    it('returns null when titlePg selects first but only default header exists', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'rId-default-only' },
          titlePg: true,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);

      const firstPage = getHeaderFooterTypeForSection(1, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      expect(firstPage).toBeNull();
    });

    it('applies same inheritance logic to footers', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          footerRefs: { default: 'f0-default', first: 'f0-first' },
          titlePg: true,
        },
        {
          sectionIndex: 1,
          footerRefs: { default: 'f1-default' },
          titlePg: true,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);

      const section1FirstPage = getHeaderFooterTypeForSection(3, 1, identifier, {
        kind: 'footer',
        sectionPageNumber: 1,
      });
      expect(section1FirstPage).toBe('first');
    });

    it('resolves first-page header refs through intermediate sections that omit first refs', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default', first: 'h0-first' },
          titlePg: true,
        },
        {
          sectionIndex: 1,
          headerRefs: { default: 'h1-default' },
          titlePg: true,
        },
        {
          sectionIndex: 2,
          headerRefs: { default: 'h2-default' },
          titlePg: true,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [
          { number: 1, fragments: [], sectionIndex: 0 },
          { number: 2, fragments: [], sectionIndex: 1 },
          {
            number: 3,
            fragments: [],
            sectionIndex: 2,
            sectionRefs: { headerRefs: { default: 'h2-default' } },
          },
        ],
        headerFooter: {
          first: { pages: [{ number: 1, fragments: [] }] },
        },
      };

      const resolved = resolveHeaderFooterForPageAndSection(layout, 2, identifier, { kind: 'header' });

      expect(resolved?.type).toBe('first');
      expect(resolved?.contentId).toBe('h0-first');
    });

    it('inherits from the nearest prior section when the current section has no explicit refs map', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default', first: 'h0-first' },
          titlePg: true,
        },
        {
          sectionIndex: 1,
          headerRefs: { default: 'h1-default', first: 'h1-first' },
          titlePg: true,
        },
        {
          sectionIndex: 2,
          titlePg: true,
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [
          { number: 1, fragments: [], sectionIndex: 0 },
          { number: 2, fragments: [], sectionIndex: 1 },
          { number: 3, fragments: [], sectionIndex: 2 },
        ],
        headerFooter: {
          first: { pages: [{ number: 1, fragments: [] }] },
        },
      };

      const resolved = resolveHeaderFooterForPageAndSection(layout, 2, identifier, { kind: 'header' });

      expect(resolved?.type).toBe('first');
      expect(resolved?.contentId).toBe('h1-first');
    });

    it('returns even/odd variants for alternate headers even when section defines only default', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { even: 'h0-even' },
        },
        {
          sectionIndex: 1,
          headerRefs: { default: 'h1-default' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, { alternateHeaders: true });

      const evenPageType = getHeaderFooterTypeForSection(4, 1, identifier, {
        kind: 'header',
        sectionPageNumber: 2,
      });
      expect(evenPageType).toBe('even');

      const oddPageType = getHeaderFooterTypeForSection(5, 1, identifier, {
        kind: 'header',
        sectionPageNumber: 3,
      });
      expect(oddPageType).toBe('odd');
    });

    it('uses section default content id for odd pages when alternate header odd ref is missing', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, { alternateHeaders: true });
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [
          {
            number: 1,
            fragments: [],
            sectionIndex: 0,
            sectionRefs: { headerRefs: { default: 'h0-default' } },
          },
        ],
        headerFooter: {
          default: { pages: [{ number: 1, fragments: [] }] },
        },
      };

      const oddPageHeader = resolveHeaderFooterForPageAndSection(layout, 0, identifier, { kind: 'header' });
      expect(oddPageHeader?.type).toBe('odd');
      expect(oddPageHeader?.contentId).toBe('h0-default');
    });

    it('uses section-aware display page number for odd/even parity', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-odd', even: 'h0-even' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, { alternateHeaders: true });
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [
          {
            number: 1,
            displayNumber: 2,
            fragments: [],
            sectionIndex: 0,
            sectionRefs: { headerRefs: { default: 'h0-odd', even: 'h0-even' } },
          },
        ],
        headerFooter: {
          even: { pages: [{ number: 1, fragments: [] }] },
        },
      };

      const type = getHeaderFooterTypeForSection(1, 0, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
        parityPageNumber: 2,
      });
      const evenPageHeader = resolveHeaderFooterForPageAndSection(layout, 0, identifier, { kind: 'header' });

      expect(type).toBe('even');
      expect(evenPageHeader?.type).toBe('even');
      expect(evenPageHeader?.contentId).toBe('h0-even');
    });

    it('allows callers to override section-aware odd/even parity', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-odd', even: 'h0-even' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, { alternateHeaders: true });
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [
          {
            number: 1,
            fragments: [],
            sectionIndex: 0,
            sectionRefs: { headerRefs: { default: 'h0-odd', even: 'h0-even' } },
          },
        ],
        headerFooter: {
          even: { pages: [{ number: 1, fragments: [] }] },
        },
      };

      const evenPageHeader = resolveHeaderFooterForPageAndSection(layout, 0, identifier, {
        kind: 'header',
        parityPageNumber: 2,
      });

      expect(evenPageHeader?.type).toBe('even');
      expect(evenPageHeader?.contentId).toBe('h0-even');
    });

    it('does not resolve a header for even pages when alternate header even ref is missing', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, { alternateHeaders: true });
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [
          { number: 1, fragments: [], sectionIndex: 0 },
          {
            number: 2,
            fragments: [],
            sectionIndex: 0,
            sectionRefs: { headerRefs: { default: 'h0-default' } },
          },
        ],
        headerFooter: {
          even: { pages: [{ number: 2, fragments: [] }] },
        },
      };

      const evenPageHeader = resolveHeaderFooterForPageAndSection(layout, 1, identifier, { kind: 'header' });
      expect(evenPageHeader).toBeNull();
    });

    it('does not resolve a footer for even pages when alternate footer even ref is missing', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          footerRefs: { default: 'f0-default' },
        },
        {
          sectionIndex: 1,
          footerRefs: { odd: 'f1-odd' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, { alternateHeaders: true });
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [
          { number: 1, fragments: [], sectionIndex: 0 },
          {
            number: 2,
            fragments: [],
            sectionIndex: 1,
            sectionRefs: { footerRefs: { odd: 'f1-odd' } },
          },
        ],
        headerFooter: {
          even: { pages: [{ number: 2, fragments: [] }] },
        },
      };

      const evenPageFooterId = resolveHeaderFooterForPageAndSection(layout, 1, identifier, { kind: 'footer' });
      expect(evenPageFooterId).toBeNull();
    });

    it('keeps inherited parity selection when the current section has no explicit refs', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { even: 'h0-even', odd: 'h0-odd' },
        },
        {
          sectionIndex: 1,
          headerRefs: {},
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata, { alternateHeaders: true });

      const evenPageType = getHeaderFooterTypeForSection(4, 1, identifier, {
        kind: 'header',
        sectionPageNumber: 2,
      });
      expect(evenPageType).toBe('even');
    });

    it('inherits default when a later section has no explicit default ref', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default' },
        },
        {
          sectionIndex: 1,
          headerRefs: {},
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);
      const inheritedDefaultType = getHeaderFooterTypeForSection(2, 1, identifier, {
        kind: 'header',
        sectionPageNumber: 1,
      });
      expect(inheritedDefaultType).toBe('default');
    });

    it('uses inherited default refs when alternate headers are disabled', () => {
      const sectionMetadata: SectionMetadata[] = [
        {
          sectionIndex: 0,
          headerRefs: { default: 'h0-default' },
        },
        {
          sectionIndex: 1,
          headerRefs: { even: 'h1-even' },
        },
      ];

      const identifier = buildMultiSectionIdentifier(sectionMetadata);
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [
          { number: 1, fragments: [], sectionIndex: 0 },
          { number: 2, fragments: [], sectionIndex: 1, sectionRefs: { headerRefs: { even: 'h1-even' } } },
        ],
        headerFooter: {
          default: { pages: [{ number: 2, fragments: [] }] },
        },
      };

      const resolved = resolveHeaderFooterForPageAndSection(layout, 1, identifier, { kind: 'header' });

      expect(resolved?.type).toBe('default');
      expect(resolved?.contentId).toBe('h0-default');
    });

    it('does not use converter fallback refs when section metadata has no explicit refs', () => {
      const identifier = buildMultiSectionIdentifier([{ sectionIndex: 0 }], undefined, {
        headerIds: { default: 'converter-default' },
      });
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [{ number: 1, fragments: [], sectionIndex: 0 }],
        headerFooter: {
          default: { pages: [{ number: 1, fragments: [] }] },
        },
      };

      const resolved = resolveHeaderFooterForPageAndSection(layout, 0, identifier, { kind: 'header' });

      expect(resolved).toBeNull();
    });

    it('does not use converter fallback refs when only later sections define refs', () => {
      const identifier = buildMultiSectionIdentifier(
        [{ sectionIndex: 0 }, { sectionIndex: 1, headerRefs: { default: 'section-1-default' } }],
        undefined,
        { headerIds: { default: 'converter-default' } },
      );
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [{ number: 1, fragments: [], sectionIndex: 0 }],
        headerFooter: {
          default: { pages: [{ number: 1, fragments: [] }] },
        },
      };

      const resolved = resolveHeaderFooterForPageAndSection(layout, 0, identifier, { kind: 'header' });

      expect(resolved).toBeNull();
    });

    it('does not inherit converter fallback refs into later sections with partial refs', () => {
      const identifier = buildMultiSectionIdentifier(
        [{ sectionIndex: 0 }, { sectionIndex: 1, headerRefs: { even: 'section-1-even' } }],
        undefined,
        { headerIds: { default: 'converter-default' } },
      );
      const layout: Layout = {
        pageSize: { w: 600, h: 800 },
        pages: [
          { number: 1, fragments: [], sectionIndex: 0 },
          { number: 2, fragments: [], sectionIndex: 1, sectionRefs: { headerRefs: { even: 'section-1-even' } } },
        ],
        headerFooter: {
          default: { pages: [{ number: 2, fragments: [] }] },
        },
      };

      const resolved = resolveHeaderFooterForPageAndSection(layout, 1, identifier, { kind: 'header' });

      expect(resolved).toBeNull();
    });

    it('gets an inherited first content id from section 0 when section 1 omits it', () => {
      const sectionMetadata: SectionMetadata[] = [
        { sectionIndex: 0, headerRefs: { first: 'h0-first' }, titlePg: true },
        { sectionIndex: 1, headerRefs: { default: 'h1-default' }, titlePg: true },
        { sectionIndex: 2, headerRefs: {}, titlePg: true },
      ];
      const identifier = buildMultiSectionIdentifier(sectionMetadata);
      const page = { number: 5, fragments: [], sectionIndex: 2 };

      expect(getHeaderFooterIdForPage(page, identifier, { kind: 'header', sectionPageNumber: 1 })).toBe('h0-first');
    });

    it('returns no first content when first section has only default and titlePg', () => {
      const identifier = buildMultiSectionIdentifier([
        { sectionIndex: 0, headerRefs: { default: 'h0-default' }, titlePg: true },
      ]);
      const page = { number: 1, fragments: [], sectionIndex: 0 };

      expect(getHeaderFooterIdForPage(page, identifier, { kind: 'header', sectionPageNumber: 1 })).toBeNull();
    });

    it('returns no even content when even page has only default', () => {
      const identifier = buildMultiSectionIdentifier([{ sectionIndex: 0, headerRefs: { default: 'h0-default' } }], {
        alternateHeaders: true,
      });
      const page = { number: 2, fragments: [], sectionIndex: 0 };

      expect(getHeaderFooterIdForPage(page, identifier, { kind: 'header', sectionPageNumber: 2 })).toBeNull();
    });

    it('resolves odd page content from default', () => {
      const identifier = buildMultiSectionIdentifier([{ sectionIndex: 0, headerRefs: { default: 'h0-default' } }], {
        alternateHeaders: true,
      });
      const page = { number: 3, fragments: [], sectionIndex: 0 };

      expect(getHeaderFooterIdForPage(page, identifier, { kind: 'header', sectionPageNumber: 3 })).toBe('h0-default');
    });
  });
});
