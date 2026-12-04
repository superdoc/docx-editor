import type {
  FlowBlock,
  Fragment,
  Layout,
  LayoutBlockRef,
  LayoutFragmentId,
  LayoutSourceIdentity,
  LayoutStoryLocator,
  Measure,
  SourceAnchor,
} from '@superdoc/contracts';
import {
  LAYOUT_BOUNDARY_SCHEMA,
  bodyStoryLocator,
  buildLayoutSourceIdentity,
  buildLayoutSourceIdentityForFragment,
} from '@superdoc/contracts';
import {
  calculatePageTopFallback,
  clickToPositionGeometry,
  type ClickToPositionGeometryOptions,
  findBlockIndexByFragmentId,
  hitTestAtomicFragment,
  hitTestFragment,
  hitTestPage,
  hitTestTableFragment,
  snapToNearestFragment,
  type PositionHit,
  type Point,
} from './position-hit.js';

export type LayoutRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  pageIndex: number;
};

export type LayoutHit = {
  schema: typeof LAYOUT_BOUNDARY_SCHEMA;
  layoutRevision: number;
  identity: LayoutSourceIdentity;
  story: LayoutStoryLocator;
  blockRef: LayoutBlockRef;
  fragmentId: LayoutFragmentId;
  pageIndex: number;
  sourceAnchor?: SourceAnchor;
  diagnostics?: LayoutHitDiagnostic[];
  legacyPm?: PositionHit;
};

export type LayoutHitDiagnostic =
  | { code: 'no-page-hit' }
  | { code: 'no-fragment-hit' }
  | { code: 'pm-position-unavailable' }
  | { code: 'unsupported-fragment-kind'; fragmentKind: string };

export type LayoutFragmentSubrange = {
  identity: LayoutSourceIdentity;
  story: LayoutStoryLocator;
  blockRef: LayoutBlockRef;
  fragmentId: LayoutFragmentId;
  pageIndex: number;
  rect: LayoutRect;
  inlineFromOpaque?: string;
  inlineToOpaque?: string;
};

export type LayoutFragmentOpaqueRange = {
  fragmentIds: readonly LayoutFragmentId[];
};

export type LayoutRangeMapping = {
  schema: typeof LAYOUT_BOUNDARY_SCHEMA;
  layoutRevision: number;
  fragments: LayoutFragmentSubrange[];
  diagnostics?: LayoutHitDiagnostic[];
};

export type PmOpaqueRange = { pmFrom: number; pmTo: number };

const buildIdentityForFragment = (fragment: Fragment, story: LayoutStoryLocator): LayoutSourceIdentity => {
  return buildLayoutSourceIdentityForFragment(fragment, story);
};

const resolveBodyStoryForHit = (): LayoutStoryLocator => bodyStoryLocator();

const resolvePageHitForPoint = (layout: Layout, containerPoint: Point, options?: ClickToPositionGeometryOptions) => {
  const pageHint = options?.pageHint;
  if (pageHint != null && pageHint.pageIndex >= 0 && pageHint.pageIndex < layout.pages.length) {
    return { pageIndex: pageHint.pageIndex, page: layout.pages[pageHint.pageIndex] };
  }
  return hitTestPage(layout, containerPoint, options?.geometryHelper);
};

const resolvePageRelativePoint = (
  layout: Layout,
  pageIndex: number,
  containerPoint: Point,
  options?: ClickToPositionGeometryOptions,
): Point => {
  const pageTopY = options?.geometryHelper
    ? options.geometryHelper.getPageTop(pageIndex)
    : calculatePageTopFallback(layout, pageIndex);
  return {
    x: containerPoint.x,
    y: options?.pageHint?.pageRelativeY ?? containerPoint.y - pageTopY,
  };
};

const isWithinTableFragment = (fragment: Fragment, point: Point): boolean => {
  if (fragment.kind !== 'table') return false;
  return (
    point.x >= fragment.x &&
    point.x <= fragment.x + fragment.width &&
    point.y >= fragment.y &&
    point.y <= fragment.y + fragment.height
  );
};

const findNeutralHitFragment = (
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  pageHit: { pageIndex: number; page: Layout['pages'][number] },
  pageRelativePoint: Point,
): Fragment | undefined => {
  const textHit = hitTestFragment(layout, pageHit, blocks, measures, pageRelativePoint);
  if (textHit) return textHit.fragment;

  const tableHit = hitTestTableFragment(pageHit, blocks, measures, pageRelativePoint);
  if (tableHit) return tableHit.fragment;

  const atomicHit = hitTestAtomicFragment(pageHit, blocks, measures, pageRelativePoint);
  if (atomicHit) return atomicHit.fragment;

  if (!pageHit.page.fragments.some((fragment) => isWithinTableFragment(fragment, pageRelativePoint))) {
    const snapped = snapToNearestFragment(pageHit, blocks, measures, pageRelativePoint);
    if (snapped) return snapped.fragment;
  }

  return undefined;
};

const isPmOpaqueRange = (range: PmOpaqueRange | LayoutFragmentOpaqueRange): range is PmOpaqueRange =>
  typeof (range as PmOpaqueRange).pmFrom === 'number' && typeof (range as PmOpaqueRange).pmTo === 'number';

const pageTopForRectMapping = (layout: Layout, pageIndex: number): number =>
  calculatePageTopFallback(layout, pageIndex);

const sumLineHeights = (lines: { lineHeight: number }[] | undefined, fromLine: number, toLine: number): number => {
  if (!lines) return 0;
  let height = 0;
  for (let i = fromLine; i < toLine && i < lines.length; i += 1) {
    height += lines[i]?.lineHeight ?? 0;
  }
  return height;
};

const fragmentHeight = (fragment: Fragment, blocks: FlowBlock[], measures: Measure[]): number => {
  if (fragment.kind === 'table' || fragment.kind === 'image' || fragment.kind === 'drawing') return fragment.height;
  const blockIndex = findBlockIndexByFragmentId(blocks, fragment.blockId);
  if (blockIndex === -1) return 0;
  const measure = measures[blockIndex];
  if (fragment.kind === 'para' && measure?.kind === 'paragraph') {
    return sumLineHeights(measure.lines, fragment.fromLine, fragment.toLine);
  }
  if (fragment.kind === 'list-item' && measure?.kind === 'list') {
    const item = measure.items.find((candidate) => candidate.itemId === fragment.itemId);
    return sumLineHeights(item?.paragraph.lines, fragment.fromLine, fragment.toLine);
  }
  return 0;
};

const fragmentRect = (
  layout: Layout,
  fragment: Fragment,
  pageIndex: number,
  blocks: FlowBlock[],
  measures: Measure[],
): LayoutRect => ({
  x: fragment.x,
  y: fragment.y + pageTopForRectMapping(layout, pageIndex),
  width: fragment.width,
  height: fragmentHeight(fragment, blocks, measures),
  pageIndex,
});

const rectOverlapArea = (a: LayoutRect, b: LayoutRect): number => {
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return Math.max(0, right - left) * Math.max(0, bottom - top);
};

const findFragmentForRect = (
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  rect: LayoutRect,
): Fragment | undefined => {
  const page = layout.pages[rect.pageIndex];
  if (!page) return undefined;
  let best: { fragment: Fragment; overlap: number } | undefined;
  for (const fragment of page.fragments) {
    const candidateRect = fragmentRect(layout, fragment, rect.pageIndex, blocks, measures);
    const overlap = rectOverlapArea(candidateRect, rect);
    if (overlap > 0 && (!best || overlap > best.overlap)) {
      best = { fragment, overlap };
    }
  }
  return best?.fragment;
};

const findFragmentsByNeutralRange = (
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  range: LayoutFragmentOpaqueRange,
  story: LayoutStoryLocator,
): LayoutFragmentSubrange[] => {
  const wanted = new Set(range.fragmentIds);
  const fragments: LayoutFragmentSubrange[] = [];
  layout.pages.forEach((page, pageIndex) => {
    for (const fragment of page.fragments) {
      const identity = buildIdentityForFragment(fragment, story);
      if (!wanted.has(identity.fragmentId)) continue;
      fragments.push({
        identity,
        story,
        blockRef: identity.blockRef,
        fragmentId: identity.fragmentId,
        pageIndex,
        rect: fragmentRect(layout, fragment, pageIndex, blocks, measures),
      });
    }
  });
  return fragments;
};

export function hitTestNeutral(
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  containerPoint: Point,
  options?: ClickToPositionGeometryOptions,
): LayoutHit | null {
  const layoutRevision = layout.layoutEpoch ?? 0;
  const story = resolveBodyStoryForHit();
  const pageHit = resolvePageHitForPoint(layout, containerPoint, options);
  if (!pageHit) {
    return null;
  }

  const pageRelativePoint = resolvePageRelativePoint(layout, pageHit.pageIndex, containerPoint, options);
  const fragment = findNeutralHitFragment(layout, blocks, measures, pageHit, pageRelativePoint);
  const legacy = clickToPositionGeometry(layout, blocks, measures, containerPoint, options);

  if (!fragment) {
    return {
      schema: LAYOUT_BOUNDARY_SCHEMA,
      layoutRevision,
      story,
      blockRef: legacy?.blockId ?? '',
      fragmentId: legacy?.blockId ?? '',
      identity: buildLayoutSourceIdentity({ blockId: legacy?.blockId ?? '', story, kind: 'unknown' }),
      pageIndex: pageHit.pageIndex,
      diagnostics: [{ code: 'no-fragment-hit' }],
      legacyPm: legacy ?? undefined,
    };
  }

  const identity = buildIdentityForFragment(fragment, story);
  const diagnostics = legacy ? undefined : [{ code: 'pm-position-unavailable' } satisfies LayoutHitDiagnostic];

  return {
    schema: LAYOUT_BOUNDARY_SCHEMA,
    layoutRevision,
    story,
    blockRef: identity.blockRef,
    fragmentId: identity.fragmentId,
    identity,
    pageIndex: pageHit.pageIndex,
    sourceAnchor: identity.sourceAnchor,
    diagnostics,
    legacyPm: legacy ?? undefined,
  };
}

export function mapRangeToFragmentsNeutral(
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  range: PmOpaqueRange,
  selectionToRectsFn: (
    layout: Layout,
    blocks: FlowBlock[],
    measures: Measure[],
    from: number,
    to: number,
  ) => LayoutRect[],
): LayoutRangeMapping;
export function mapRangeToFragmentsNeutral(
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  range: LayoutFragmentOpaqueRange,
): LayoutRangeMapping;
export function mapRangeToFragmentsNeutral(
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  range: PmOpaqueRange | LayoutFragmentOpaqueRange,
  selectionToRectsFn?: (
    layout: Layout,
    blocks: FlowBlock[],
    measures: Measure[],
    from: number,
    to: number,
  ) => LayoutRect[],
): LayoutRangeMapping {
  const layoutRevision = layout.layoutEpoch ?? 0;
  const story = resolveBodyStoryForHit();

  if (!isPmOpaqueRange(range)) {
    return {
      schema: LAYOUT_BOUNDARY_SCHEMA,
      layoutRevision,
      fragments: findFragmentsByNeutralRange(layout, blocks, measures, range, story),
    };
  }

  if (range.pmFrom === range.pmTo) {
    return {
      schema: LAYOUT_BOUNDARY_SCHEMA,
      layoutRevision,
      fragments: [],
    };
  }

  if (!selectionToRectsFn) {
    return {
      schema: LAYOUT_BOUNDARY_SCHEMA,
      layoutRevision,
      fragments: [],
      diagnostics: [{ code: 'pm-position-unavailable' }],
    };
  }

  const rects = selectionToRectsFn(layout, blocks, measures, range.pmFrom, range.pmTo);
  const fragments: LayoutFragmentSubrange[] = [];
  const diagnostics: LayoutHitDiagnostic[] = [];

  for (const rect of rects) {
    const fragment = findFragmentForRect(layout, blocks, measures, rect);
    if (!fragment) {
      diagnostics.push({ code: 'no-fragment-hit' });
      continue;
    }

    const identity = buildIdentityForFragment(fragment, story);
    fragments.push({
      identity,
      story,
      blockRef: identity.blockRef,
      fragmentId: identity.fragmentId,
      pageIndex: rect.pageIndex,
      rect,
    });
  }

  return {
    schema: LAYOUT_BOUNDARY_SCHEMA,
    layoutRevision,
    fragments,
    diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
  };
}
