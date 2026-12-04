import { describe, expect, it } from 'vite-plus/test';
import type { PageMetricsSnapshot } from '../../public/ui/page-metrics.js';
import {
  isAnchorOutsideFloatingViewport,
  resolveFloatingCommentPageOffset,
  resolveRemovedReviewCardContinuityTarget,
  resolveOffscreenFloatingCardTop,
  shouldKeepFloatingCardAtAnchor,
  shouldMountFloatingCommentDialog,
} from './floating-comment-positioning.js';

describe('floating comment positioning', () => {
  it('detects anchors outside the floating viewport', () => {
    expect(isAnchorOutsideFloatingViewport(-20, 0, 620, -1)).toBe(true);
    expect(isAnchorOutsideFloatingViewport(-20, 0, 620, 10)).toBe(false);
    expect(isAnchorOutsideFloatingViewport(621, 0, 620)).toBe(true);
    expect(isAnchorOutsideFloatingViewport(0, 0, 620)).toBe(false);
    expect(isAnchorOutsideFloatingViewport(620, 0, 620)).toBe(false);
    expect(isAnchorOutsideFloatingViewport(Number.NaN, 0, 620)).toBe(false);
  });

  it('keeps all review cards at offscreen anchors instead of collision-packing them into view', () => {
    expect(
      shouldKeepFloatingCardAtAnchor({
        anchorTop: -24,
        anchorBottom: -4,
        viewportTop: 0,
        viewportBottom: 620,
      }),
    ).toBe(true);
    expect(
      shouldKeepFloatingCardAtAnchor({
        anchorTop: 120,
        anchorBottom: 140,
        viewportTop: 0,
        viewportBottom: 620,
      }),
    ).toBe(false);
    expect(
      shouldKeepFloatingCardAtAnchor({
        anchorTop: -24,
        anchorBottom: -4,
        viewportTop: 0,
        viewportBottom: 620,
      }),
    ).toBe(true);
  });

  it('positions persistent review cards outside the viewport once their anchors are fully offscreen', () => {
    expect(
      resolveOffscreenFloatingCardTop({
        anchorTop: -26,
        anchorBottom: -8,
        cardHeight: 92,
        viewportTop: 0,
        viewportBottom: 620,
      }),
    ).toBe(-93);
    expect(
      resolveOffscreenFloatingCardTop({
        anchorTop: 621,
        anchorBottom: 640,
        cardHeight: 92,
        viewportTop: 0,
        viewportBottom: 620,
      }),
    ).toBe(621);
    expect(
      resolveOffscreenFloatingCardTop({
        anchorTop: -10,
        anchorBottom: 8,
        cardHeight: 92,
        viewportTop: 0,
        viewportBottom: 620,
      }),
    ).toBeNull();
  });

  it.each([
    ['anchorTop', { anchorTop: Number.NaN }],
    ['viewportTop', { viewportTop: undefined }],
    ['cardHeight', { cardHeight: null }],
    ['cardHeight as Infinity', { cardHeight: Number.POSITIVE_INFINITY }],
  ])('leaves an offscreen card unpositioned when %s is not a finite number', (_label, override) => {
    expect(
      resolveOffscreenFloatingCardTop({
        anchorTop: -26,
        anchorBottom: -8,
        cardHeight: 92,
        viewportTop: 0,
        viewportBottom: 620,
        ...override,
      }),
    ).toBeNull();
  });

  it('mounts ordinary dialogs only when pending, active, or near the viewport', () => {
    expect(
      shouldMountFloatingCommentDialog({
        id: 'c-1',
        visibleIds: new Set(),
        activeCommentInstanceId: null,
      }),
    ).toBe(false);
    expect(
      shouldMountFloatingCommentDialog({
        id: 'c-1',
        visibleIds: new Set(['c-1']),
        activeCommentInstanceId: null,
      }),
    ).toBe(true);
    expect(
      shouldMountFloatingCommentDialog({
        id: 'c-1',
        visibleIds: new Set(),
        activeCommentInstanceId: 'c-1',
      }),
    ).toBe(true);
    expect(
      shouldMountFloatingCommentDialog({
        id: 'pending',
        visibleIds: new Set(),
        activeCommentInstanceId: null,
      }),
    ).toBe(true);
  });

  it('bounds mounted tracked-change dialogs to visible and active rows (SD-3852)', () => {
    const rowCount = 1_316;
    const visibleIds = new Set(Array.from({ length: 6 }, (_, index) => `tc-${index}`));
    const activeCommentInstanceId = 'tc-700';
    const mountedCount = Array.from({ length: rowCount }, (_, index) => `tc-${index}`).filter((id) =>
      shouldMountFloatingCommentDialog({
        id,
        visibleIds,
        activeCommentInstanceId,
      }),
    ).length;

    expect(mountedCount).toBe(visibleIds.size + 1);
  });

  it('preserves review continuity with the next surviving card', () => {
    expect(
      resolveRemovedReviewCardContinuityTarget({
        previousIds: ['tc-1', 'tc-2', 'tc-3', 'tc-4'],
        currentIds: new Set(['tc-1', 'tc-3', 'tc-4']),
        removedId: 'tc-2',
      }),
    ).toBe('tc-3');
  });

  it('skips additional removed cards when resolving the next continuity target', () => {
    expect(
      resolveRemovedReviewCardContinuityTarget({
        previousIds: ['tc-1', 'tc-2', 'tc-3', 'tc-4'],
        currentIds: new Set(['tc-1', 'tc-4']),
        removedId: 'tc-2',
      }),
    ).toBe('tc-4');
  });

  it('falls back to the previous surviving card when the removed card was last', () => {
    expect(
      resolveRemovedReviewCardContinuityTarget({
        previousIds: ['tc-1', 'tc-2', 'tc-3'],
        currentIds: new Set(['tc-1', 'tc-2']),
        removedId: 'tc-3',
      }),
    ).toBe('tc-2');
  });

  it('returns no continuity target when no review cards survive', () => {
    expect(
      resolveRemovedReviewCardContinuityTarget({
        previousIds: ['tc-1'],
        currentIds: new Set(),
        removedId: 'tc-1',
      }),
    ).toBeNull();
  });
});

const pageMetrics = (widths = [816, 1056, 816], scale = 1): PageMetricsSnapshot =>
  ({
    pages: widths.map((widthPx, pageIndex) => ({ pageIndex, base: { widthPx } })),
    widestPageWidthPx: Math.max(...widths),
    zoom: { scale },
  }) as PageMetricsSnapshot;

describe('floating comment page offsets (SD-8406)', () => {
  const packedPages = () => {
    const snapshot = pageMetrics(undefined, 0.25);
    snapshot.pages.forEach((page, index) => {
      page.viewport = {
        xPx: 0,
        yPx: [0, 270, 480][index],
        widthPx: page.base.widthPx * 0.25,
        heightPx: index === 1 ? 204 : 264,
      };
    });
    return snapshot;
  };

  it('clears wider paper crossed by the final packed card without changing its anchor page', () => {
    const snapshot = packedPages();
    expect(resolveFloatingCommentPageOffset(snapshot, 0, { top: 248.32, height: 134.2 })).toBe(0);
    expect(resolveFloatingCommentPageOffset(snapshot, 0, { top: 32.125, height: 201.2 })).toBe(-30);
    expect(resolveFloatingCommentPageOffset(snapshot, 2, { top: 450, height: 110 })).toBe(0);
  });

  it('uses exact painted bands rather than a section-boundary distance heuristic', () => {
    const snapshot = packedPages();
    expect(resolveFloatingCommentPageOffset(snapshot, 0, { top: 160, height: 110 })).toBe(-30);
    expect(resolveFloatingCommentPageOffset(snapshot, 0, { top: 160, height: 110.01 })).toBe(0);
    expect(resolveFloatingCommentPageOffset(snapshot, 2, { top: 474, height: 110 })).toBe(-30);
    snapshot.pages.splice(1, 0, {
      ...snapshot.pages[0],
      pageIndex: 3,
      viewport: { xPx: 0, yPx: 265, widthPx: 204, heightPx: 4 },
    });
    expect(resolveFloatingCommentPageOffset(snapshot, 0, { top: 248.32, height: 134.2 })).toBe(0);
  });

  it.each([0.25, 0.75, 1, 1.25])('uses the anchor page and coherent snapshot zoom %s', (scale) => {
    const snapshot = pageMetrics(undefined, scale);
    expect(resolveFloatingCommentPageOffset(snapshot, 0)).toBe(-120 * scale);
    expect(resolveFloatingCommentPageOffset(snapshot, 1)).toBe(0);
    expect(resolveFloatingCommentPageOffset(snapshot, 2)).toBe(-120 * scale);
  });

  it('preserves uniform and stretched-host placement', () => {
    expect(resolveFloatingCommentPageOffset(pageMetrics([816, 816]), 0)).toBe(0);
    expect(resolveFloatingCommentPageOffset(pageMetrics([1056, 1056]), 1)).toBe(0);
  });

  it('matches the renderer rounding before scaling odd width differences', () => {
    expect(resolveFloatingCommentPageOffset(pageMetrics([815, 1056], 1.25), 0)).toBe(-150);
  });

  it.each([undefined, null, -1, 0.5, 3, NaN, Infinity])('keeps unknown page index %s at the shared rail', (index) => {
    expect(resolveFloatingCommentPageOffset(pageMetrics(), index)).toBe(0);
  });

  it('uses explicit page identity even when metrics are not array ordered', () => {
    const snapshot = pageMetrics();
    snapshot.pages.reverse();
    expect(resolveFloatingCommentPageOffset(snapshot, 1)).toBe(0);
    expect(resolveFloatingCommentPageOffset(snapshot, 0)).toBe(-120);
  });

  it('keeps pending and invalid metrics at the shared rail', () => {
    expect(resolveFloatingCommentPageOffset(null, 0)).toBe(0);
    expect(resolveFloatingCommentPageOffset(pageMetrics([]), 0)).toBe(0);
    expect(resolveFloatingCommentPageOffset(pageMetrics([1, Number.MAX_VALUE], 4), 0)).toBe(0);
    for (const invalid of [0, -1, NaN, Infinity]) {
      expect(resolveFloatingCommentPageOffset(pageMetrics(undefined, invalid), 0)).toBe(0);
      const snapshot = pageMetrics();
      snapshot.widestPageWidthPx = invalid;
      expect(resolveFloatingCommentPageOffset(snapshot, 0)).toBe(0);
      const invalidPage = pageMetrics([invalid, 1056]);
      expect(resolveFloatingCommentPageOffset(invalidPage, 0)).toBe(0);
    }
  });
});
