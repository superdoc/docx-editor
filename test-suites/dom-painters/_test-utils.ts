import { createDomPainter } from '../../packages/layout-engine/painters/dom/src/index.js';
import type { DomPainterHandle, DomPainterOptions, PaintSnapshot } from '../../packages/layout-engine/painters/dom/src/index.js';
import type { PageDecorationProvider } from '../../packages/layout-engine/painters/dom/src/renderer.js';
import { resolveLayout } from '@superdoc/layout-resolved';
import type { FlowBlock, Fragment, Layout, Measure, ResolvedLayout, ResolvedPaintItem } from '@superdoc/contracts';

export const emptyResolved: ResolvedLayout = { version: 1, flowMode: 'paginated', pageGap: 0, pages: [] };

export function paintResolvedLayoutPersistent(
  painter: DomPainterHandle,
  resolvedLayout: ResolvedLayout,
  mount: HTMLElement,
): void {
  const gapPx = resolvedLayout.pageGap ?? 24;
  let topPx = 0;
  const pages = resolvedLayout.pages.map((page, index) => {
    const band = {
      index,
      topPx,
      widthPx: page.width,
      heightPx: page.height,
      pageNumber: page.number,
    };
    topPx += page.height + gapPx;
    return band;
  });
  const last = pages.at(-1);
  painter.paintPersistentPages(
    {
      scaffold: {
        generation: resolvedLayout.layoutEpoch ?? 0,
        pageCount: pages.length,
        gapPx,
        totalHeightPx: last ? last.topPx + last.heightPx : 0,
        pages,
      },
      desiredContentPageIndices: pages.map((page) => page.index),
      packetsByPageIndex: new Map(resolvedLayout.pages.map((page, index) => [index, page])),
      sectionPageCounts: resolvedLayout.sectionPageCounts,
      documentBackground: resolvedLayout.documentBackground,
    },
    mount,
  );
}

export function createTestPainter(opts: { blocks?: FlowBlock[]; measures?: Measure[] } & DomPainterOptions) {
  const { blocks: initBlocks, measures: initMeasures, headerProvider, footerProvider, ...painterOpts } = opts;
  let lastPaintSnapshot: PaintSnapshot | null = null;

  let currentBlocks: FlowBlock[] = initBlocks ?? [];
  let currentMeasures: Measure[] = initMeasures ?? [];
  let currentResolved: ResolvedLayout = emptyResolved;
  let headerBlocks: FlowBlock[] | undefined;
  let headerMeasures: Measure[] | undefined;
  let footerBlocks: FlowBlock[] | undefined;
  let footerMeasures: Measure[] | undefined;
  let resolvedLayoutOverridden = false;

  const resolveDecorationItems = (
    fragments: readonly Fragment[],
    kind: 'header' | 'footer',
  ): ResolvedPaintItem[] | undefined => {
    const decorationBlocks = kind === 'header' ? headerBlocks : footerBlocks;
    const decorationMeasures = kind === 'header' ? headerMeasures : footerMeasures;
    const mergedBlocks = [...(currentBlocks ?? []), ...(decorationBlocks ?? [])];
    const mergedMeasures = [...(currentMeasures ?? []), ...(decorationMeasures ?? [])];
    if (mergedBlocks.length !== mergedMeasures.length || mergedBlocks.length === 0) {
      return undefined;
    }
    const fakeLayout: Layout = { pageSize: { w: 400, h: 500 }, pages: [{ number: 1, fragments: [...fragments] }] };
    try {
      const resolved = resolveLayout({
        layout: fakeLayout,
        flowMode: opts.flowMode ?? 'paginated',
        blocks: mergedBlocks,
        measures: mergedMeasures,
      });
      return resolved.pages[0]?.items;
    } catch {
      return undefined;
    }
  };

  const wrapProvider = (
    provider: PageDecorationProvider | undefined,
    kind: 'header' | 'footer',
  ): PageDecorationProvider | undefined => {
    if (!provider) return undefined;
    return (pageNumber, pageMargins, page) => {
      const payload = provider(pageNumber, pageMargins, page);
      if (!payload) return payload;
      if (payload.items) return payload;
      const items = resolveDecorationItems(payload.fragments, kind);
      return items ? { ...payload, items } : { ...payload, items: [] };
    };
  };

  const userOnPaintSnapshot = painterOpts.onPaintSnapshot;
  const painter = createDomPainter({
    ...painterOpts,
    headerProvider: wrapProvider(headerProvider, 'header'),
    footerProvider: wrapProvider(footerProvider, 'footer'),
    onPaintSnapshot: (snapshot) => {
      lastPaintSnapshot = snapshot;
      userOnPaintSnapshot?.(snapshot);
    },
  });

  return {
    paint(layout: Layout, mount: HTMLElement, mapping?: unknown) {
      const knownIds = new Set(currentBlocks.map((b) => b.id));
      const syntheticBlocks: FlowBlock[] = [];
      const syntheticMeasures: Measure[] = [];
      for (const page of layout.pages) {
        for (const fragment of page.fragments ?? []) {
          if (fragment.kind !== 'para' || knownIds.has(fragment.blockId)) continue;
          syntheticBlocks.push({ kind: 'paragraph', id: fragment.blockId, runs: [] });
          syntheticMeasures.push({ kind: 'paragraph', lines: [], totalHeight: 0 });
          knownIds.add(fragment.blockId);
        }
      }
      const effectiveBlocks = syntheticBlocks.length ? [...currentBlocks, ...syntheticBlocks] : currentBlocks;
      const effectiveMeasures = syntheticMeasures.length ? [...currentMeasures, ...syntheticMeasures] : currentMeasures;

      const effectiveResolved = resolvedLayoutOverridden
        ? currentResolved
        : resolveLayout({
            layout,
            flowMode: opts.flowMode ?? 'paginated',
            blocks: effectiveBlocks,
            measures: effectiveMeasures,
          });
      if ((opts.flowMode ?? 'paginated') === 'semantic') {
        painter.paint({ resolvedLayout: effectiveResolved }, mount, mapping as never);
      } else {
        paintResolvedLayoutPersistent(painter, effectiveResolved, mount);
      }
    },
    setData(
      blocks: FlowBlock[],
      measures: Measure[],
      hb?: FlowBlock[],
      hm?: Measure[],
      fb?: FlowBlock[],
      fm?: Measure[],
    ) {
      currentBlocks = blocks;
      currentMeasures = measures;
      headerBlocks = hb;
      headerMeasures = hm;
      footerBlocks = fb;
      footerMeasures = fm;
    },
    setResolvedLayout(rl: ResolvedLayout | null) {
      currentResolved = rl ?? emptyResolved;
      resolvedLayoutOverridden = true;
    },
    setProviders(header?: PageDecorationProvider, footer?: PageDecorationProvider) {
      painter.setProviders(wrapProvider(header, 'header'), wrapProvider(footer, 'footer'));
    },
    getPersistentPageIndices() {
      return painter.getPersistentPageIndices();
    },
    getPaintSnapshot() {
      return lastPaintSnapshot;
    },
    setShowFormattingMarks(showFormattingMarks: boolean) {
      painter.setShowFormattingMarks(showFormattingMarks);
    },
    dispose() {
      painter.dispose();
    },
  };
}
