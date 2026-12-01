import type {
  ColumnLayout,
  ColumnRegion,
  DocumentBackground,
  DrawingBlock,
  FlowMode,
  Fragment,
  ImageBlock,
  ImageFragmentMetadata,
  Line,
  ListBlock,
  ListMeasure,
  PageMargins,
  PageNumberChapterSeparator,
  PageNumberFormat,
  ParagraphBlock,
  ParagraphBorders,
  ParagraphMeasure,
  SectionVerticalAlign,
  SectionPageBorders,
  MarkerTrackedChange,
  SourceAnchor,
  TableBlock,
  TableMeasure,
} from './index.js';
import type { LayoutSourceIdentity } from './layout-identity.js';

export type ResolvedLayout = {
  version: 1;
  flowMode: FlowMode;
  pageGap: number;
  blockVersions?: Record<string, string>;
  pages: ResolvedPage[];
  sectionPageCounts?: Readonly<Record<string, number>>;
  documentBackground?: DocumentBackground;
  layoutEpoch?: number;
};

export type ResolvedPage = {
  id: string;
  index: number;
  layoutEpoch?: number;
  number: number;
  width: number;
  height: number;
  items: ResolvedPaintItem[];
  pageCountFieldsExact?: boolean;
  margins?: PageMargins;
  pageBorders?: SectionPageBorders;
  footnoteReserved?: number;
  displayNumber?: number;
  numberText?: string;
  effectivePageNumber?: number;
  sectionPageNumber?: number;
  pageNumberFormat?: PageNumberFormat;
  pageNumberChapterText?: string;
  pageNumberChapterSeparator?: PageNumberChapterSeparator;
  vAlign?: SectionVerticalAlign;
  baseMargins?: { top: number; bottom: number };
  sectionIndex?: number;
  sectionRefs?: {
    headerRefs?: { default?: string; first?: string; even?: string; odd?: string };
    footerRefs?: { default?: string; first?: string; even?: string; odd?: string };
  };
  orientation?: 'portrait' | 'landscape';
  columns?: ColumnLayout;
  columnRegions?: ColumnRegion[];
};

export type ResolvedPaintItem =
  | ResolvedGroupItem
  | ResolvedFragmentItem
  | ResolvedTableItem
  | ResolvedImageItem
  | ResolvedDrawingItem;

export type ResolvedGroupItem = {
  kind: 'group';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  children: ResolvedPaintItem[];
};

export type ResolvedFragmentItem = {
  kind: 'fragment';
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex?: number;
  fragmentKind: Fragment['kind'];
  fragment: Fragment;
  blockId: string;
  fragmentIndex: number;
  pmStart?: number;
  pmEnd?: number;
  continuesFromPrev?: boolean;
  continuesOnNext?: boolean;
  markerWidth?: number;
  content?: ResolvedParagraphContent;
  sdtContainerKey?: string | null;
  paragraphBorderHash?: string;
  paragraphBorders?: ParagraphBorders;
  version?: string;
  evidenceVersion?: string;
  paintCacheVersion?: string;
  pmInteriorVersion?: string;
  block?: ParagraphBlock | ListBlock;
  measure?: ParagraphMeasure | ListMeasure;
  sourceAnchor?: SourceAnchor;
  layoutSourceIdentity?: LayoutSourceIdentity;
};

export type ResolvedParagraphContent = {
  lines: ResolvedTextLineItem[];
  dropCap?: ResolvedDropCapItem;
  marker?: ResolvedListMarkerItem;
  continuesFromPrev?: boolean;
  continuesOnNext?: boolean;
  paragraphEndsWithLineBreak?: boolean;
};

export type ResolvedTextLineItem = {
  line: Line;
  lineIndex: number;
  availableWidth: number;
  skipJustify: boolean;
  paddingLeftPx: number;
  paddingRightPx: number;
  textIndentPx: number;
  isListFirstLine: boolean;
  resolvedListTextStartPx?: number;
  hasExplicitSegmentPositioning: boolean;
  indentOffset: number;
};

export type ResolvedDropCapItem = {
  text: string;
  mode: 'drop' | 'margin';
  fontFamily: string;
  fontSize: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  position?: number;
  width?: number;
  height?: number;
};

export type ResolvedTableItem = {
  kind: 'fragment';
  fragmentKind: 'table';
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex?: number;
  blockId: string;
  fragmentIndex: number;
  fragment: Fragment;
  pmStart?: number;
  pmEnd?: number;
  continuesFromPrev?: boolean;
  continuesOnNext?: boolean;
  block: TableBlock;
  measure: TableMeasure;
  cellSpacingPx: number;
  effectiveColumnWidths: number[];
  sdtContainerKey?: string | null;
  version?: string;
  evidenceVersion?: string;
  paintCacheVersion?: string;
  pmInteriorVersion?: string;
  sourceAnchor?: SourceAnchor;
  layoutSourceIdentity?: LayoutSourceIdentity;
};

export type ResolvedImageItem = {
  kind: 'fragment';
  fragmentKind: 'image';
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex?: number;
  blockId: string;
  fragmentIndex: number;
  fragment: Fragment;
  pmStart?: number;
  pmEnd?: number;
  block: ImageBlock;
  metadata?: ImageFragmentMetadata;
  sdtContainerKey?: string | null;
  version?: string;
  evidenceVersion?: string;
  paintCacheVersion?: string;
  pmInteriorVersion?: string;
  sourceAnchor?: SourceAnchor;
  layoutSourceIdentity?: LayoutSourceIdentity;
};

export type ResolvedDrawingItem = {
  kind: 'fragment';
  fragmentKind: 'drawing';
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex?: number;
  blockId: string;
  fragmentIndex: number;
  fragment: Fragment;
  pmStart?: number;
  pmEnd?: number;
  block: DrawingBlock;
  sdtContainerKey?: string | null;
  version?: string;
  evidenceVersion?: string;
  paintCacheVersion?: string;
  pmInteriorVersion?: string;
  sourceAnchor?: SourceAnchor;
  layoutSourceIdentity?: LayoutSourceIdentity;
};

export function isResolvedTableItem(item: ResolvedPaintItem): item is ResolvedTableItem {
  return item.kind === 'fragment' && 'fragmentKind' in item && item.fragmentKind === 'table' && 'measure' in item;
}

export function isResolvedImageItem(item: ResolvedPaintItem): item is ResolvedImageItem {
  return item.kind === 'fragment' && 'fragmentKind' in item && item.fragmentKind === 'image' && 'block' in item;
}

export function isResolvedDrawingItem(item: ResolvedPaintItem): item is ResolvedDrawingItem {
  return item.kind === 'fragment' && 'fragmentKind' in item && item.fragmentKind === 'drawing' && 'block' in item;
}

export type ResolvedHeaderFooterPage = {
  number: number;
  measurementHeight?: number;
  minY?: number;
  maxY?: number;
  renderHeight?: number;
  numberText?: string;
  displayNumber?: number;
  pageNumberFormat?: PageNumberFormat;
  pageNumberChapterText?: string;
  pageNumberChapterSeparator?: PageNumberChapterSeparator;
  items: ResolvedPaintItem[];
};

export type ResolvedHeaderFooterLayout = {
  height: number;
  minY?: number;
  maxY?: number;
  renderHeight?: number;
  pages: ResolvedHeaderFooterPage[];
};

export type ResolvedListMarkerItem = {
  textStartPx?: number;
  text: string;
  originalMarkerLength?: number;
  justification: 'left' | 'right' | 'center';
  suffix: 'tab' | 'space' | 'nothing';
  vanish?: boolean;
  markerStartPx: number;
  suffixWidthPx: number;
  firstLinePaddingLeftPx: number;
  centerPaddingAdjustPx?: number;
  run: {
    fontFamily: string;
    fontSize: number;
    bold?: boolean;
    italic?: boolean;
    color?: string;
    letterSpacing?: number;
    allCaps?: boolean;
    smallCaps?: boolean;
  };
  sourceAnchor?: SourceAnchor;
  trackedChange?: MarkerTrackedChange;
};
