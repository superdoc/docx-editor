import type {
  HeaderFooterType,
  Layout,
  SectionMetadata,
  Page,
  HeaderFooterResolutionSection,
} from '@superdoc/contracts';
import { resolveEffectiveHeaderFooterRef, selectHeaderFooterVariantForPage } from '@superdoc/contracts';

export type HeaderFooterIdentifier = {
  headerIds: Record<'default' | 'first' | 'even' | 'odd', string | null>;
  footerIds: Record<'default' | 'first' | 'even' | 'odd', string | null>;
  titlePg: boolean;
  alternateHeaders: boolean;
};

export const defaultHeaderFooterIdentifier = (): HeaderFooterIdentifier => ({
  headerIds: { default: null, first: null, even: null, odd: null },
  footerIds: { default: null, first: null, even: null, odd: null },
  titlePg: false,
  alternateHeaders: false,
});

export type ConverterLike = {
  headerIds?: {
    default?: string | null;
    first?: string | null;
    even?: string | null;
    odd?: string | null;
    titlePg?: boolean;
  };
  footerIds?: {
    default?: string | null;
    first?: string | null;
    even?: string | null;
    odd?: string | null;
    titlePg?: boolean;
  };
  pageStyles?: {
    alternateHeaders?: boolean;
  };
};

export const extractIdentifierFromConverter = (converter?: ConverterLike | null): HeaderFooterIdentifier => {
  const identifier = defaultHeaderFooterIdentifier();
  if (!converter) return identifier;

  const headerIds = converter.headerIds ?? {};
  const footerIds = converter.footerIds ?? {};

  identifier.headerIds = {
    default: headerIds.default ?? null,
    first: headerIds.first ?? null,
    even: headerIds.even ?? null,
    odd: headerIds.odd ?? null,
  };

  identifier.footerIds = {
    default: footerIds.default ?? null,
    first: footerIds.first ?? null,
    even: footerIds.even ?? null,
    odd: footerIds.odd ?? null,
  };

  identifier.titlePg = Boolean(headerIds.titlePg ?? footerIds.titlePg ?? false);
  identifier.alternateHeaders = Boolean(converter.pageStyles?.alternateHeaders ?? false);

  return identifier;
};

export const getHeaderFooterType = (
  pageNumber: number,
  identifier: HeaderFooterIdentifier,
  options?: { kind?: 'header' | 'footer'; parityPageNumber?: number },
): HeaderFooterType | null => {
  if (pageNumber <= 0) return null;

  const kind = options?.kind ?? 'header';
  const parityPageNumber = options?.parityPageNumber ?? pageNumber;
  const ids = kind === 'header' ? identifier.headerIds : identifier.footerIds;

  const hasFirst = Boolean(ids.first);
  const hasEven = Boolean(ids.even);
  const hasOdd = Boolean(ids.odd);
  const hasDefault = Boolean(ids.default);

  const titlePgEnabled = identifier.titlePg && hasFirst;
  const isFirstPage = pageNumber === 1;
  if (isFirstPage && titlePgEnabled) {
    return 'first';
  }

  if (identifier.alternateHeaders) {
    if (parityPageNumber % 2 === 0 && hasEven) {
      return 'even';
    }
    if (parityPageNumber % 2 !== 0 && (hasOdd || hasDefault)) {
      return hasOdd ? 'odd' : 'default';
    }
    return null;
  }

  if (hasDefault) {
    return 'default';
  }

  return null;
};

export const resolveHeaderFooterForPage = (
  layout: Layout,
  pageIndex: number,
  identifier: HeaderFooterIdentifier,
  options?: { kind?: 'header' | 'footer'; parityPageNumber?: number },
) => {
  const layoutPage = layout.pages[pageIndex];
  const pageNumber = layoutPage?.number ?? pageIndex + 1;
  const parityPageNumber = options?.parityPageNumber ?? layoutPage?.displayNumber ?? pageNumber;
  const type = getHeaderFooterType(pageNumber, identifier, { ...options, parityPageNumber });
  if (!type) {
    return null;
  }
  const slot = layout.headerFooter?.[type];
  if (!slot) {
    return null;
  }
  const page = slot.pages.find((entry) => entry.number === pageNumber) ?? slot.pages[0];
  if (!page) {
    return null;
  }

  return {
    type,
    layout: slot,
    page,
  };
};

export type SectionHeaderFooterIds = Record<'default' | 'first' | 'even' | 'odd', string | null>;

export type MultiSectionHeaderFooterIdentifier = {
  headerIds: SectionHeaderFooterIds;
  footerIds: SectionHeaderFooterIds;
  titlePg: boolean;
  alternateHeaders: boolean;

  sectionCount: number;
  sectionHeaderIds: Map<number, SectionHeaderFooterIds>;
  sectionFooterIds: Map<number, SectionHeaderFooterIds>;
  sectionTitlePg: Map<number, boolean>;
  sections: HeaderFooterResolutionSection[];
};

export const defaultMultiSectionIdentifier = (): MultiSectionHeaderFooterIdentifier => ({
  headerIds: { default: null, first: null, even: null, odd: null },
  footerIds: { default: null, first: null, even: null, odd: null },
  titlePg: false,
  alternateHeaders: false,
  sectionCount: 0,
  sectionHeaderIds: new Map(),
  sectionFooterIds: new Map(),
  sectionTitlePg: new Map(),
  sections: [],
});

function refreshResolutionSections(identifier: MultiSectionHeaderFooterIdentifier): void {
  if (
    identifier.sectionCount === 0 &&
    identifier.sectionHeaderIds.size === 0 &&
    identifier.sectionFooterIds.size === 0 &&
    identifier.sectionTitlePg.size === 0
  ) {
    identifier.sections = [];
    return;
  }

  const maxIndex = Math.max(
    identifier.sectionCount - 1,
    ...Array.from(identifier.sectionHeaderIds.keys()),
    ...Array.from(identifier.sectionFooterIds.keys()),
    ...Array.from(identifier.sectionTitlePg.keys()),
  );

  const sections: HeaderFooterResolutionSection[] = [];
  for (let sectionIndex = 0; sectionIndex <= maxIndex; sectionIndex += 1) {
    sections.push({
      sectionIndex,
      titlePg: identifier.sectionTitlePg.get(sectionIndex) ?? false,
      headerRefs: identifier.sectionHeaderIds.get(sectionIndex),
      footerRefs: identifier.sectionFooterIds.get(sectionIndex),
    });
  }

  identifier.sections = sections;
}

function getSectionTitlePg(identifier: MultiSectionHeaderFooterIdentifier, sectionIndex: number): boolean {
  return identifier.sectionTitlePg.get(sectionIndex) ?? false;
}

export function buildMultiSectionIdentifier(
  sectionMetadata: SectionMetadata[],
  pageStyles?: { alternateHeaders?: boolean },
  converterIds?: {
    headerIds?: {
      default?: string | null;
      first?: string | null;
      even?: string | null;
      odd?: string | null;
      titlePg?: boolean;
    };
    footerIds?: {
      default?: string | null;
      first?: string | null;
      even?: string | null;
      odd?: string | null;
      titlePg?: boolean;
    };
  },
): MultiSectionHeaderFooterIdentifier {
  const identifier = defaultMultiSectionIdentifier();

  identifier.alternateHeaders = Boolean(pageStyles?.alternateHeaders ?? false);
  identifier.sectionCount = sectionMetadata.length;

  for (const section of sectionMetadata) {
    const idx = section.sectionIndex;

    if (section.headerRefs) {
      identifier.sectionHeaderIds.set(idx, {
        default: section.headerRefs.default ?? null,
        first: section.headerRefs.first ?? null,
        even: section.headerRefs.even ?? null,
        odd: section.headerRefs.odd ?? null,
      });
    }

    if (section.footerRefs) {
      identifier.sectionFooterIds.set(idx, {
        default: section.footerRefs.default ?? null,
        first: section.footerRefs.first ?? null,
        even: section.footerRefs.even ?? null,
        odd: section.footerRefs.odd ?? null,
      });
    }

    if (Object.prototype.hasOwnProperty.call(section, 'titlePg')) {
      identifier.sectionTitlePg.set(idx, section.titlePg === true);
    }
  }

  const section0Headers = identifier.sectionHeaderIds.get(0);
  const section0Footers = identifier.sectionFooterIds.get(0);
  if (section0Headers) {
    identifier.headerIds = { ...section0Headers };
  }
  if (section0Footers) {
    identifier.footerIds = { ...section0Footers };
  }
  identifier.titlePg = identifier.sectionTitlePg.get(0) ?? false;

  if (converterIds?.headerIds) {
    if (!identifier.titlePg && converterIds.headerIds.titlePg) {
      identifier.titlePg = true;
    }
    identifier.headerIds.default = identifier.headerIds.default ?? converterIds.headerIds.default ?? null;
    identifier.headerIds.first = identifier.headerIds.first ?? converterIds.headerIds.first ?? null;
    identifier.headerIds.even = identifier.headerIds.even ?? converterIds.headerIds.even ?? null;
    identifier.headerIds.odd = identifier.headerIds.odd ?? converterIds.headerIds.odd ?? null;
  }
  if (converterIds?.footerIds) {
    if (!identifier.titlePg && converterIds.footerIds.titlePg) {
      identifier.titlePg = true;
    }
    identifier.footerIds.default = identifier.footerIds.default ?? converterIds.footerIds.default ?? null;
    identifier.footerIds.first = identifier.footerIds.first ?? converterIds.footerIds.first ?? null;
    identifier.footerIds.even = identifier.footerIds.even ?? converterIds.footerIds.even ?? null;
    identifier.footerIds.odd = identifier.footerIds.odd ?? converterIds.footerIds.odd ?? null;
  }

  refreshResolutionSections(identifier);

  return identifier;
}

export function getHeaderFooterTypeForSection(
  pageNumber: number,
  sectionIndex: number,
  identifier: MultiSectionHeaderFooterIdentifier,
  options?: { kind?: 'header' | 'footer'; sectionPageNumber?: number; parityPageNumber?: number },
): HeaderFooterType | null {
  if (!Number.isFinite(pageNumber)) return null;

  const kind = options?.kind ?? 'header';
  const sectionPageNumber = options?.sectionPageNumber ?? pageNumber;
  const parityPageNumber = options?.parityPageNumber ?? pageNumber;

  const sectionTitlePg = getSectionTitlePg(identifier, sectionIndex);
  const variant = selectHeaderFooterVariantForPage({
    documentPageNumber: parityPageNumber,
    sectionPageNumber,
    titlePg: sectionTitlePg,
    alternateHeaders: identifier.alternateHeaders,
  });
  if (!variant) return null;

  const resolved = resolveEffectiveHeaderFooterRef({
    sections: identifier.sections,
    sectionIndex,
    kind,
    variant,
  });
  return resolved ? variant : null;
}

export function getHeaderFooterIdForPage(
  page: Page,
  identifier: MultiSectionHeaderFooterIdentifier,
  options?: { kind?: 'header' | 'footer'; sectionPageNumber?: number; parityPageNumber?: number },
): string | null {
  const kind = options?.kind ?? 'header';
  const sectionIndex = page.sectionIndex ?? 0;
  const sectionPageNumber = options?.sectionPageNumber ?? page.number;
  const effectivePageNumber =
    options?.parityPageNumber ?? page.effectivePageNumber ?? page.displayNumber ?? page.number;
  const sectionTitlePg = getSectionTitlePg(identifier, sectionIndex);
  const variantType = selectHeaderFooterVariantForPage({
    documentPageNumber: effectivePageNumber,
    sectionPageNumber,
    titlePg: sectionTitlePg,
    alternateHeaders: identifier.alternateHeaders,
  });
  if (!variantType) return null;

  return (
    resolveEffectiveHeaderFooterRef({
      sections: identifier.sections,
      sectionIndex,
      kind,
      variant: variantType,
    })?.refId ?? null
  );
}

export function resolveHeaderFooterForPageAndSection(
  layout: Layout,
  pageIndex: number,
  identifier: MultiSectionHeaderFooterIdentifier,
  options?: { kind?: 'header' | 'footer'; parityPageNumber?: number },
): {
  type: HeaderFooterType;
  layout: NonNullable<NonNullable<Layout['headerFooter']>[HeaderFooterType]>;
  page: NonNullable<NonNullable<Layout['headerFooter']>[HeaderFooterType]>['pages'][number];
  sectionIndex: number;
  contentId: string | null;
} | null {
  const page = layout.pages[pageIndex];
  if (!page) return null;

  const kind = options?.kind ?? 'header';
  const sectionIndex = page.sectionIndex ?? 0;
  const pageNumber = page.number;
  const effectivePageNumber = options?.parityPageNumber ?? page.effectivePageNumber ?? page.displayNumber ?? pageNumber;
  const sectionFirstPageNumbers = new Map<number, number>();
  for (const layoutPage of layout.pages) {
    const idx = layoutPage.sectionIndex ?? 0;
    if (!sectionFirstPageNumbers.has(idx)) {
      sectionFirstPageNumbers.set(idx, layoutPage.number);
    }
  }
  const firstPageInSection = sectionFirstPageNumbers.get(sectionIndex);
  const sectionPageNumber = typeof firstPageInSection === 'number' ? pageNumber - firstPageInSection + 1 : pageNumber;

  const sectionTitlePg = getSectionTitlePg(identifier, sectionIndex);
  const type = selectHeaderFooterVariantForPage({
    documentPageNumber: effectivePageNumber,
    sectionPageNumber,
    titlePg: sectionTitlePg,
    alternateHeaders: identifier.alternateHeaders,
  });
  if (!type) return null;

  const resolvedRef = resolveEffectiveHeaderFooterRef({
    sections: identifier.sections,
    sectionIndex,
    kind,
    variant: type,
  });
  if (!resolvedRef) return null;

  const slot = layout.headerFooter?.[resolvedRef.matchedVariant] ?? layout.headerFooter?.[type];
  if (!slot) return null;

  const headerFooterPage = slot.pages.find((entry) => entry.number === pageNumber) ?? slot.pages[0];
  if (!headerFooterPage) return null;

  return {
    type,
    layout: slot,
    page: headerFooterPage,
    sectionIndex,
    contentId: resolvedRef.refId,
  };
}
