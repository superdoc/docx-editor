import { resolveColumnCount } from '@superdoc/contracts';
import type { ColumnLayout, Page, PageMargins } from '@superdoc/contracts';

export type ConstraintBoundary = {
  y: number;
  columns: ColumnLayout;
};

export type PageState = {
  page: Page;
  cursorY: number;
  columnIndex: number;
  topMargin: number;
  contentBottom: number;
  constraintBoundaries: ConstraintBoundary[];
  activeConstraintIndex: number;
  trailingSpacing: number;
  lastParagraphStyleId?: string;
  lastParagraphContextualSpacing: boolean;
  lastParagraphBorderHash?: string;
  maxCursorY: number;
  committedBodyBottom?: number;
  pageFootnoteReserve: number;
  footnoteDemandThisPage: number;
  footnoteRefsThisPage: number;
  footnoteAnchorsThisPage: Array<{
    pmPos: number;
    refId: string;
    fullHeight: number;
    firstLineHeight: number;
    rowIndex?: number;
  }>;
  footnoteRequiredStartRefId?: string;
};

export type PaginatorOptions = {
  margins: { left: number; right: number };
  getActiveTopMargin(): number;
  getActiveBottomMargin(): number;
  getActiveHeaderDistance(): number;
  getActiveFooterDistance(): number;
  getActivePageSize(): { w: number; h: number };
  getDefaultPageSize(): { w: number; h: number };
  getActiveColumns(): ColumnLayout;
  initialPageState?: {
    prefixFragments: readonly Page['fragments'][number][];
    cursorY: number;
    maxCursorY: number;
    committedBodyBottom?: number;
    columnIndex: number;
    trailingSpacing: number;
    lastParagraphStyleId?: string;
    lastParagraphContextualSpacing: boolean;
    lastParagraphBorderHash?: string;
    constraintBoundaries: readonly ConstraintBoundary[];
    activeConstraintIndex: number;
    footnoteDemandThisPage: number;
    footnoteRefsThisPage: number;
    footnoteAnchorsThisPage: readonly PageState['footnoteAnchorsThisPage'][number][];
    footnoteRequiredStartRefId?: string;
  };
  pageNumberOffset?: number;
  createPage(number: number, pageMargins: PageMargins, pageSizeOverride?: { w: number; h: number }): Page;
  onNewPage?: (
    state: PageState | undefined,
    options?: { applyPendingSection: boolean; replaceCurrentPage: boolean },
  ) => void;
  shouldStopBeforeNewPage?: (input: {
    completedPageIndex: number;
    pages: readonly Page[];
    states: readonly PageState[];
  }) => boolean;
  getFootnoteReserveForPage?: (pageIndex: number) => number;
  keepNoteOnlyPages?: boolean;
  initializeEmptyBodyBottom?: boolean;
};

export class PaginationEarlyStop extends Error {
  constructor() {
    super('layoutDocument pagination stopped at page boundary');
    this.name = 'PaginationEarlyStop';
  }
}

export function isPaginationEarlyStop(error: unknown): error is PaginationEarlyStop {
  return error instanceof PaginationEarlyStop;
}

export function breakParagraphAdjacency(state: PageState): void {
  state.trailingSpacing = 0;
  state.lastParagraphStyleId = undefined;
  state.lastParagraphContextualSpacing = false;
  state.lastParagraphBorderHash = undefined;
}

export function createPaginator(opts: PaginatorOptions) {
  const states: PageState[] = [];
  const pages: Page[] = [];

  const pruneTrailingEmptyPages = (): void => {
    while (
      pages.length > 0 &&
      pages[pages.length - 1].fragments.length === 0 &&
      !(opts.keepNoteOnlyPages && (pages[pages.length - 1].footnoteReserved ?? 0) > 0)
    ) {
      pages.pop();
      states.pop();
    }
  };

  const getActiveColumnsForState = (state: PageState): ColumnLayout => {
    if (state.activeConstraintIndex >= 0 && state.constraintBoundaries[state.activeConstraintIndex]) {
      return state.constraintBoundaries[state.activeConstraintIndex].columns;
    }
    return opts.getActiveColumns();
  };

  const startNewPage = (options: { applyPendingSection?: boolean; replaceCurrentPage?: boolean } = {}): PageState => {
    const replaceCurrentPage = options.replaceCurrentPage === true && pages.length > 0;
    if (replaceCurrentPage) {
      pages.pop();
      states.pop();
    }
    if (
      !replaceCurrentPage &&
      pages.length > 0 &&
      opts.shouldStopBeforeNewPage?.({
        completedPageIndex: pages.length - 1,
        pages,
        states,
      }) === true
    ) {
      throw new PaginationEarlyStop();
    }
    if (opts.onNewPage) {
      opts.onNewPage(undefined, { applyPendingSection: options.applyPendingSection !== false, replaceCurrentPage });
    }
    const topMargin = opts.getActiveTopMargin();
    const bottomMargin = opts.getActiveBottomMargin();
    const headerDistance = opts.getActiveHeaderDistance();
    const footerDistance = opts.getActiveFooterDistance();
    const currentPageSize = opts.getActivePageSize();
    const defaultPageSize = opts.getDefaultPageSize();

    const contentBottom = currentPageSize.h - bottomMargin;
    const contentHeight = contentBottom - topMargin;

    if (contentHeight <= 0) {
      throw new Error('layoutDocument: pageSize and margins yield non-positive content area');
    }
    const pageMargins: PageMargins = {
      top: topMargin,
      bottom: bottomMargin,
      left: opts.margins.left,
      right: opts.margins.right,
      header: headerDistance,
      footer: footerDistance,
    };

    const pageSizeOverride =
      currentPageSize.w !== defaultPageSize.w || currentPageSize.h !== defaultPageSize.h ? currentPageSize : undefined;

    const pageIndex = pages.length;
    const pageFootnoteReserve = opts.getFootnoteReserveForPage?.(pageIndex) ?? 0;
    const page = opts.createPage(pageIndex + 1 + (opts.pageNumberOffset ?? 0), pageMargins, pageSizeOverride);
    if (opts.getFootnoteReserveForPage) page.footnoteReserved = pageFootnoteReserve;
    const state: PageState = {
      page,
      cursorY: topMargin,
      columnIndex: 0,
      topMargin,
      contentBottom,
      constraintBoundaries: [],
      activeConstraintIndex: -1,
      trailingSpacing: 0,
      lastParagraphStyleId: undefined,
      lastParagraphContextualSpacing: false,
      maxCursorY: topMargin,
      ...(opts.initializeEmptyBodyBottom ? { committedBodyBottom: topMargin } : {}),
      pageFootnoteReserve,
      footnoteDemandThisPage: 0,
      footnoteRefsThisPage: 0,
      footnoteAnchorsThisPage: [],
      footnoteRequiredStartRefId: undefined,
    };
    const initial = pageIndex === 0 ? opts.initialPageState : undefined;
    if (initial) {
      state.page.fragments.push(...initial.prefixFragments.map((fragment) => ({ ...fragment })));
      state.cursorY = initial.cursorY;
      state.maxCursorY = initial.maxCursorY;
      if (initial.committedBodyBottom != null) state.committedBodyBottom = initial.committedBodyBottom;
      state.columnIndex = initial.columnIndex;
      state.trailingSpacing = initial.trailingSpacing;
      state.lastParagraphStyleId = initial.lastParagraphStyleId;
      state.lastParagraphContextualSpacing = initial.lastParagraphContextualSpacing;
      state.lastParagraphBorderHash = initial.lastParagraphBorderHash;
      state.constraintBoundaries = initial.constraintBoundaries.map((boundary) => ({
        y: boundary.y,
        columns: { ...boundary.columns },
      }));
      state.activeConstraintIndex = initial.activeConstraintIndex;
      state.footnoteDemandThisPage = initial.footnoteDemandThisPage;
      state.footnoteRefsThisPage = initial.footnoteRefsThisPage;
      state.footnoteAnchorsThisPage = initial.footnoteAnchorsThisPage.map((anchor) => ({ ...anchor }));
      state.footnoteRequiredStartRefId = initial.footnoteRequiredStartRefId;
    }
    states.push(state);
    pages.push(state.page);
    if (opts.onNewPage) opts.onNewPage(state);
    return state;
  };

  const ensurePage = (): PageState => {
    const last = states[states.length - 1];
    if (last) return last;
    return startNewPage();
  };

  const advanceColumn = (state: PageState): PageState => {
    const activeCols = getActiveColumnsForState(state);
    if (state.columnIndex < resolveColumnCount(activeCols) - 1) {
      state.maxCursorY = Math.max(state.maxCursorY, state.cursorY);
      state.columnIndex += 1;
      if (state.activeConstraintIndex >= 0 && state.constraintBoundaries[state.activeConstraintIndex]) {
        state.cursorY = state.constraintBoundaries[state.activeConstraintIndex].y;
      } else {
        state.cursorY = state.topMargin;
      }
      breakParagraphAdjacency(state);
      state.footnoteAnchorsThisPage = [];
      state.footnoteRequiredStartRefId = undefined;
      state.footnoteRefsThisPage = 0;
      return state;
    }
    return startNewPage();
  };

  const getPageByNumber = (pageNumber: number): PageState => {
    return states.find((s) => s.page.number === pageNumber) ?? ensurePage();
  };

  return {
    pages,
    states,
    startNewPage,
    ensurePage,
    advanceColumn,
    getActiveColumnsForState,
    getPageByNumber,
    pruneTrailingEmptyPages,
  } as const;
}
