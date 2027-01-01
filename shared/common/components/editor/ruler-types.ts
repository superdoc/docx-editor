export type PageMarginSide = 'left' | 'right' | 'top' | 'bottom';

export type PageMargins = Partial<Record<PageMarginSide, number>>;

export interface RulerPageBase {
  widthPx: number;
  heightPx: number;
  marginTopPx: number;
  marginRightPx: number;
  marginBottomPx: number;
  marginLeftPx: number;
}

export type RulerIndentMarker = 'first-line' | 'hanging' | 'left' | 'right';

export interface RulerParagraph {
  firstParagraphId: string;
  lastParagraphId: string;
  count: number;
  leftPx: number;
  rightPx: number;
  firstLinePx: number;
  hangingPx: number;
  insetStartPx: number;
  insetEndPx: number;
  editable: boolean;
  disabledReason?: string;
}

export interface RulerContext {
  sectionId: string | null;
  sectionIndex: number;
  pageIndex: number;
  base: RulerPageBase;
  zoom: { scale: number };
  editable: boolean;
  renderEpoch: number;
  paragraph?: RulerParagraph | null;
}

export interface RulerViewedPage {
  mountId: string;
  pageId: string;
  commitSequence: number;
  modeVersion: number;
  rect: { left: number; top: number; width: number; height: number };
  context: RulerContext;
}

export interface RulerSetMarginsInput extends PageMargins {
  sectionId?: string | null;
  sectionIndex?: number;
}

export type RulerSetMarginsResult =
  | { status: 'committed'; sectionId: string; sectionIndex: number; applied: PageMargins; renderEpoch: number }
  | { status: 'rejected'; reason: string; detail?: string };

export interface RulerSetParagraphIndentInput {
  firstParagraphId: string;
  lastParagraphId: string;
  marker: RulerIndentMarker;
  positionTwips: number;
}

export type RulerSetParagraphIndentResult =
  | { status: 'committed'; renderEpoch: number }
  | { status: 'rejected'; reason: string; detail?: string };

export interface RulerPageLayout {
  setMargins(input: RulerSetMarginsInput): Promise<RulerSetMarginsResult>;
  setParagraphIndent?(input: RulerSetParagraphIndentInput): Promise<RulerSetParagraphIndentResult>;
  listSections(): ReadonlyArray<{ sectionId: string; margins?: PageMargins }>;
  getActiveRulerContext(): RulerContext | null;
  getViewedRulerPage?(): RulerViewedPage | null;
  subscribeActiveRulerContext(listener: (context: RulerContext | null) => void): () => void;
}

export interface PageMarginsChangePayload {
  sectionId: string;
  sectionIndex: number;
  side: PageMarginSide;
  value: number;
  pageMargins: PageMargins;
}
