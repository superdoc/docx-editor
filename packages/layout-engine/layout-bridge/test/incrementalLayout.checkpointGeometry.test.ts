import { beforeEach, describe, expect, it } from 'vite-plus/test';
import type {
  FlowBlock,
  Layout,
  Line,
  Page,
  ParagraphBlock,
  ParagraphMeasure,
  SectionBreakBlock,
} from '@superdoc/contracts';
import { clearIncrementalModuleState, incrementalLayout, type IncrementalLayoutReuseOptions } from '../src/index.js';

const PAGE_SIZE = { w: 600, h: 500 };
const DOC_MARGINS = { top: 40, right: 40, bottom: 40, left: 40, header: 20, footer: 20 };

function paragraph(id: string, text: string, pmStart: number): ParagraphBlock {
  return {
    kind: 'paragraph',
    id,
    runs: [{ kind: 'text', text, pmStart, pmEnd: pmStart + text.length }],
  };
}

function makeLine(lineHeight: number): Line {
  return {
    fromRun: 0,
    fromChar: 0,
    toRun: 0,
    toChar: 4,
    width: 100,
    ascent: lineHeight * 0.75,
    descent: lineHeight * 0.25,
    lineHeight,
  };
}

async function measureBlock(block: FlowBlock): Promise<ParagraphMeasure> {
  if (block.kind !== 'paragraph') throw new Error(`unexpected block kind ${block.kind}`);
  const lineHeights = block.id.startsWith('hdr-tall')
    ? [60, 60]
    : block.id.startsWith('hdr-small')
      ? [10]
      : block.id.startsWith('ftr-')
        ? [50]
        : [60];
  return {
    kind: 'paragraph',
    lines: lineHeights.map(makeLine),
    totalHeight: lineHeights.reduce((sum, height) => sum + height, 0),
  };
}

function buildBlocks(
  edited: boolean,
  options: { dirtyBlockId?: string; unequalColumnParagraphCount?: number; centerFirstSection?: boolean } = {},
): FlowBlock[] {
  const dirtyBlockId = options.dirtyBlockId ?? 'q40';
  const unequalColumnParagraphCount = options.unequalColumnParagraphCount ?? 6;
  const blocks: FlowBlock[] = [];
  let pm = 1;
  const push = (block: FlowBlock, textLength: number) => {
    blocks.push(block);
    pm += textLength + 2;
  };
  if (options.centerFirstSection) {
    push(
      {
        kind: 'sectionBreak',
        id: 'section-seed-0',
        type: 'continuous',
        attrs: { sectionIndex: 0 },
        vAlign: 'center',
      } as SectionBreakBlock,
      0,
    );
  }
  for (let index = 0; index < 10; index += 1) {
    const id = `p${index}`;
    const text = edited && dirtyBlockId === id ? `section-zerO-${index}` : `section-zero-${index}`;
    push(paragraph(id, text, pm), text.length);
  }
  const sb1: SectionBreakBlock = {
    kind: 'sectionBreak',
    id: 'sb1',
    type: 'nextPage',
    attrs: { sectionIndex: 1 },
    margins: { ...DOC_MARGINS },
    columns: { count: 2, gap: 40, equalWidth: false, widths: [120, 360] },
    headerRefs: { default: 'hdr-small' },
  };
  push(sb1, 0);
  for (let index = 0; index < unequalColumnParagraphCount; index += 1) {
    const id = `c${index}`;
    const text = edited && dirtyBlockId === id ? `columnS-${index}` : `columns-${index}`;
    push(paragraph(id, text, pm), text.length);
  }
  const sb2: SectionBreakBlock = {
    kind: 'sectionBreak',
    id: 'sb2',
    type: 'nextPage',
    attrs: { sectionIndex: 2 },
    margins: { top: 60, right: 40, bottom: 50, left: 40, header: 20, footer: 20 },
    columns: { count: 1, gap: 0 },
    headerRefs: { default: 'hdr-tall' },
    footerRefs: { default: 'ftr-tall' },
  };
  push(sb2, 0);
  for (let index = 0; index < 60; index += 1) {
    const id = `q${index}`;
    const text = edited && dirtyBlockId === id ? `section-twO-${index}` : `section-two-${index}`;
    push(paragraph(id, text, pm), text.length);
  }
  return blocks;
}

function buildHeaderFooter() {
  return {
    headerBlocksByRId: new Map<string, FlowBlock[]>([
      ['hdr-small', [paragraph('hdr-small-p', 'small header', 1)]],
      ['hdr-tall', [paragraph('hdr-tall-p', 'tall flowing header', 1)]],
    ]),
    footerBlocksByRId: new Map<string, FlowBlock[]>([['ftr-tall', [paragraph('ftr-tall-p', 'tall footer', 1)]]]),
    constraints: {
      width: PAGE_SIZE.w - DOC_MARGINS.left - DOC_MARGINS.right,
      height: PAGE_SIZE.h - DOC_MARGINS.top - DOC_MARGINS.bottom,
      pageWidth: PAGE_SIZE.w,
      pageHeight: PAGE_SIZE.h,
      margins: { ...DOC_MARGINS },
      overflowBaseHeight: PAGE_SIZE.h - DOC_MARGINS.top - DOC_MARGINS.bottom,
    },
    measure: measureBlock,
  };
}

function layoutOptions(options: { centerFirstSection?: boolean } = {}) {
  return {
    pageSize: { ...PAGE_SIZE },
    margins: { ...DOC_MARGINS },
    sectionMetadata: [
      {
        sectionIndex: 0,
        headerRefs: { default: 'hdr-small' },
        ...(options.centerFirstSection ? { vAlign: 'center' as const } : {}),
      },
      { sectionIndex: 1, headerRefs: { default: 'hdr-small' } },
      { sectionIndex: 2, headerRefs: { default: 'hdr-tall' }, footerRefs: { default: 'ftr-tall' } },
    ],
  };
}

function buildPageStartKey(page: Page): string {
  const first = page.fragments[0] as (Page['fragments'][number] & Record<string, unknown>) | undefined;
  const sectionIndex = page.sectionIndex ?? 0;
  if (!first) return `#empty#0#${sectionIndex}#0`;
  const from = 'fromLine' in first ? first.fromLine : 'fromRow' in first ? first.fromRow : 0;
  const carry = 'continuesFromPrev' in first && first.continuesFromPrev === true ? 1 : 0;
  return `${first.blockId}#${from ?? 0}#${sectionIndex}#${carry}`;
}

function buildBlockPageIndex(layout: Layout): Map<string, { firstPage: number; lastPage: number }> {
  const index = new Map<string, { firstPage: number; lastPage: number }>();
  layout.pages.forEach((page, pageIndex) => {
    for (const fragment of page.fragments) {
      const prior = index.get(fragment.blockId);
      if (prior) prior.lastPage = pageIndex;
      else index.set(fragment.blockId, { firstPage: pageIndex, lastPage: pageIndex });
    }
  });
  return index;
}

function buildReuseOptions(
  previousLayout: Layout,
  nextBlocks: FlowBlock[],
  dirtyBlockId = 'q40',
): IncrementalLayoutReuseOptions {
  const keys = previousLayout.pages.map(buildPageStartKey);
  const keyIndex = new Map<string, number[]>();
  keys.forEach((key, index) => keyIndex.set(key, [...(keyIndex.get(key) ?? []), index]));
  const dirtyIndex = nextBlocks.findIndex((block) => block.id === dirtyBlockId);
  const provedDirtyRegion = {
    firstDirtyIndex: dirtyIndex,
    lastStableIndex: dirtyIndex - 1,
    insertedBlockIds: [] as string[],
    deletedBlockIds: [] as string[],
    changedBlockIds: [dirtyBlockId],
    stableBlockIds: new Set(nextBlocks.map((block) => block.id).filter((id) => id !== dirtyBlockId)),
  };
  return {
    previousLayout,
    retainedMetadataSourceLayoutEpoch: previousLayout.layoutEpoch ?? null,
    previousPageStartKeys: keys,
    previousBlockPageIndex: buildBlockPageIndex(previousLayout),
    previousPageStartKeyIndex: keyIndex,
    maxRelaidPages: 3,
    requireDocumentStartCheckpoint: false,
    dirtyBlockIds: [dirtyBlockId],
    currentBlockIndexById: new Map(nextBlocks.map((block, index) => [block.id, index])),
    provedDirtyRegion: provedDirtyRegion as IncrementalLayoutReuseOptions['provedDirtyRegion'],
    dependencyProof: {
      profile: 'page-checkpoint-local-text',
      blockIdsUnchanged: true,
      blockIdsUnique: true,
      globalDependenciesAbsent: false,
      globalDependenciesFencedByPageCheckpoint: true,
      admittedDependencyClasses: ['multiple-sections', 'non-balanceable-multi-column-sections'],
      multiColumnSectionsProvedNonBalanceable: true,
      renderInputsUnchanged: true,
      pageReferencesAbsent: true,
    },
  };
}

function buildHeaderFooterOnlyReuse(
  previousLayout: Layout,
  previousGeometryFingerprint: string,
): IncrementalLayoutReuseOptions {
  const keys = previousLayout.pages.map(buildPageStartKey);
  return {
    previousLayout,
    retainedMetadataSourceLayoutEpoch: previousLayout.layoutEpoch ?? null,
    previousPageStartKeys: keys,
    previousPageStartKeyIndex: new Map(keys.map((key, index) => [key, [index]])),
    previousBlockPageIndex: buildBlockPageIndex(previousLayout),
    provedHeaderFooterOnlyRefresh: {
      bodyProjectionRetainedExact: true,
      bodyLayoutInputsUnchanged: true,
      previousGeometryFingerprint,
    },
  };
}

function pageGeometry(layout: Layout) {
  return layout.pages.map((page) => ({
    size: page.size ?? null,
    margins: page.margins ?? null,
    baseMargins: page.baseMargins ?? null,
    sectionIndex: page.sectionIndex ?? 0,
    displayNumber: page.displayNumber ?? null,
    numberText: page.numberText ?? null,
    orientation: page.orientation ?? null,
    columns: page.columns ?? null,
    fragments: page.fragments.map((fragment) => ({
      blockId: fragment.blockId,
      x: fragment.x,
      y: fragment.y,
      fromLine: 'fromLine' in fragment ? fragment.fromLine : null,
    })),
  }));
}

describe('incrementalLayout deep checkpoint geometry (SD-3772 D2)', () => {
  beforeEach(() => {
    clearIncrementalModuleState();
  });

  it('retains body pagination when a header text edit preserves measured furniture geometry', async () => {
    const blocks = buildBlocks(false);
    const previousFurniture = buildHeaderFooter();
    const previous = await incrementalLayout([], null, blocks, layoutOptions(), measureBlock, previousFurniture);
    previous.layout.layoutEpoch = 1;

    const currentFurniture = buildHeaderFooter();
    currentFurniture.headerBlocksByRId.set('hdr-tall', [paragraph('hdr-tall-p', 'updated tall flowing header', 1)]);
    const incremental = await incrementalLayout(
      blocks,
      previous.layout,
      blocks,
      layoutOptions(),
      measureBlock,
      currentFurniture,
      previous.measures,
      undefined,
      undefined,
      buildHeaderFooterOnlyReuse(previous.layout, previous.headerFooterGeometryFingerprint),
    );

    expect(incremental.layoutReuse).toMatchObject({
      mode: 'tail-splice',
      reason: 'm4-header-footer-geometry-stable-body-tail-adopted',
      pagesPaginated: 0,
      checkpointPageIndex: 0,
    });
    expect(incremental.measures).toBe(previous.measures);
    expect(incremental.measureReuse).toMatchObject({ mode: 'body-stable', blocksMeasured: 0 });

    clearIncrementalModuleState();
    const cold = await incrementalLayout([], null, blocks, layoutOptions(), measureBlock, currentFurniture);
    expect(pageGeometry(incremental.layout)).toEqual(pageGeometry(cold.layout));
    expect(incremental.headers).toEqual(cold.headers);
  });

  it('falls back to canonical pagination when a header edit changes measured furniture height', async () => {
    const blocks = buildBlocks(false);
    const previous = await incrementalLayout([], null, blocks, layoutOptions(), measureBlock, buildHeaderFooter());
    previous.layout.layoutEpoch = 1;

    const shorterFurniture = buildHeaderFooter();
    shorterFurniture.headerBlocksByRId.set('hdr-tall', [
      paragraph('hdr-small-replacement', 'short replacement header', 1),
    ]);
    const incremental = await incrementalLayout(
      blocks,
      previous.layout,
      blocks,
      layoutOptions(),
      measureBlock,
      shorterFurniture,
      previous.measures,
      undefined,
      undefined,
      buildHeaderFooterOnlyReuse(previous.layout, previous.headerFooterGeometryFingerprint),
    );

    expect(incremental.layoutReuse?.mode).toBe('full');
    expect(incremental.layoutReuse?.reason).toContain('header-footer-only=furniture-geometry-changed');

    clearIncrementalModuleState();
    const cold = await incrementalLayout([], null, blocks, layoutOptions(), measureBlock, shorterFurniture);
    expect(pageGeometry(incremental.layout)).toEqual(pageGeometry(cold.layout));
  });

  it('resumes a deep mid-section checkpoint with tall flowing furniture and matches cold geometry exactly', async () => {
    const previousBlocks = buildBlocks(false);
    const previous = await incrementalLayout(
      [],
      null,
      previousBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
    );
    previous.layout.layoutEpoch = 1;

    const sectionTwoPage = previous.layout.pages.find((page) => page.sectionIndex === 2);
    expect(sectionTwoPage?.baseMargins).toEqual({ top: 60, bottom: 50 });
    expect(sectionTwoPage?.margins?.top).toBeGreaterThan(100);
    expect(previous.layout.pages.every((page) => page.baseMargins != null)).toBe(true);

    const nextBlocks = buildBlocks(true);
    const reuseOptions = buildReuseOptions(previous.layout, nextBlocks);
    const incremental = await incrementalLayout(
      previousBlocks,
      previous.layout,
      nextBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
      previous.measures,
      undefined,
      undefined,
      reuseOptions,
    );

    expect(incremental.layoutReuse.mode).toBe('tail-splice');
    const sectionTwoFirstPage = previous.layout.pages.findIndex((page) => page.sectionIndex === 2);
    expect(incremental.layoutReuse.checkpointPageIndex).toBeGreaterThan(sectionTwoFirstPage);

    clearIncrementalModuleState();
    const cold = await incrementalLayout([], null, nextBlocks, layoutOptions(), measureBlock, buildHeaderFooter());
    expect(incremental.layout.pages.length).toBe(cold.layout.pages.length);
    expect(pageGeometry(incremental.layout)).toEqual(pageGeometry(cold.layout));
  });

  it.each(['pageBreakBefore', 'manual', 'none'] as const)(
    'preserves %s spacing when resuming at the heading',
    async (breakKind) => {
      const dirtyBlockId = breakKind === 'none' ? 'q41' : 'q40';
      const measureHeadingBlock = async (block: FlowBlock) =>
        block.kind === 'pageBreak' ? ({ kind: 'pageBreak' } as const) : measureBlock(block);
      const headingBlocks = (edited: boolean) => {
        const blocks = buildBlocks(edited, { dirtyBlockId });
        const index = blocks.findIndex((block) => block.id === dirtyBlockId);
        const heading = blocks[index] as ParagraphBlock;
        heading.attrs = { spacing: { before: 16 } };
        if (breakKind !== 'none') {
          blocks.splice(index, 0, {
            kind: 'pageBreak',
            id: 'heading-break',
            attrs: breakKind === 'pageBreakBefore' ? { source: 'pageBreakBefore' } : { lineBreakType: 'page' },
          });
        }
        return blocks;
      };
      const previousBlocks = headingBlocks(false);
      const previous = await incrementalLayout(
        [],
        null,
        previousBlocks,
        layoutOptions(),
        measureHeadingBlock,
        buildHeaderFooter(),
      );
      previous.layout.layoutEpoch = 1;
      const nextBlocks = headingBlocks(true);
      const incremental = await incrementalLayout(
        previousBlocks,
        previous.layout,
        nextBlocks,
        layoutOptions(),
        measureHeadingBlock,
        buildHeaderFooter(),
        previous.measures,
        undefined,
        undefined,
        buildReuseOptions(previous.layout, nextBlocks, dirtyBlockId),
      );
      expect(incremental.layoutReuse.mode).toBe('tail-splice');
      const headingPage = previous.layout.pages.findIndex((page) =>
        page.fragments.some((fragment) => fragment.blockId === dirtyBlockId),
      );
      if (breakKind !== 'none') expect(incremental.layoutReuse.checkpointPageIndex).toBe(headingPage);
      expect(incremental.layoutReuse.checkpointPageIndex).toBeGreaterThan(0);
      clearIncrementalModuleState();
      const cold = await incrementalLayout(
        [],
        null,
        nextBlocks,
        layoutOptions(),
        measureHeadingBlock,
        buildHeaderFooter(),
      );
      expect(pageGeometry(incremental.layout)).toEqual(pageGeometry(cold.layout));
    },
  );

  it('resumes inside a continuous unequal-column section without changing its reflow boundary', async () => {
    const fixtureOptions = { dirtyBlockId: 'c15', unequalColumnParagraphCount: 20 };
    const previousBlocks = buildBlocks(false, fixtureOptions);
    const previous = await incrementalLayout(
      [],
      null,
      previousBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
    );
    previous.layout.layoutEpoch = 1;

    const nextBlocks = buildBlocks(true, fixtureOptions);
    const incremental = await incrementalLayout(
      previousBlocks,
      previous.layout,
      nextBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
      previous.measures,
      undefined,
      undefined,
      buildReuseOptions(previous.layout, nextBlocks, fixtureOptions.dirtyBlockId),
    );

    expect(incremental.layoutReuse.mode).toBe('tail-splice');
    const sectionOneFirstPage = previous.layout.pages.findIndex((page) => page.sectionIndex === 1);
    expect(incremental.layoutReuse.checkpointPageIndex).toBeGreaterThan(sectionOneFirstPage);

    clearIncrementalModuleState();
    const cold = await incrementalLayout([], null, nextBlocks, layoutOptions(), measureBlock, buildHeaderFooter());
    expect(pageGeometry(incremental.layout)).toEqual(pageGeometry(cold.layout));
  });

  it('takes the named full fallback when the checkpoint page lacks stamped base margins', async () => {
    const previousBlocks = buildBlocks(false);
    const previous = await incrementalLayout(
      [],
      null,
      previousBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
    );
    previous.layout.layoutEpoch = 1;
    for (const page of previous.layout.pages) {
      delete (page as { baseMargins?: unknown }).baseMargins;
    }

    const nextBlocks = buildBlocks(true);
    const incremental = await incrementalLayout(
      previousBlocks,
      previous.layout,
      nextBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
      previous.measures,
      undefined,
      undefined,
      buildReuseOptions(previous.layout, nextBlocks),
    );

    expect(incremental.layoutReuse.mode).toBe('full');
    expect(incremental.layoutReuse.reason).toBe('m4-layout-reuse-disabled-checkpoint-base-margins-missing');
  });

  it('rejects a page-checkpoint proof that omits its admitted dependency classes', async () => {
    const previousBlocks = buildBlocks(false);
    const previous = await incrementalLayout(
      [],
      null,
      previousBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
    );
    previous.layout.layoutEpoch = 1;
    const nextBlocks = buildBlocks(true);
    const reuse = buildReuseOptions(previous.layout, nextBlocks) as IncrementalLayoutReuseOptions & {
      dependencyProof: Record<string, unknown>;
    };
    delete reuse.dependencyProof.admittedDependencyClasses;

    const result = await incrementalLayout(
      previousBlocks,
      previous.layout,
      nextBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
      previous.measures,
      undefined,
      undefined,
      reuse,
    );

    expect(result.layoutReuse).toMatchObject({
      mode: 'full',
      reason: 'm4-layout-reuse-disabled-dependency-proof-invalid',
    });
  });

  it('rejects a page-checkpoint proof that does not prove multi-column sections non-balanceable', async () => {
    const previousBlocks = buildBlocks(false);
    const previous = await incrementalLayout(
      [],
      null,
      previousBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
    );
    previous.layout.layoutEpoch = 1;
    const nextBlocks = buildBlocks(true);
    const reuse = buildReuseOptions(previous.layout, nextBlocks) as IncrementalLayoutReuseOptions & {
      dependencyProof: Record<string, unknown>;
    };
    reuse.dependencyProof.multiColumnSectionsProvedNonBalanceable = false;

    const result = await incrementalLayout(
      previousBlocks,
      previous.layout,
      nextBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
      previous.measures,
      undefined,
      undefined,
      reuse,
    );

    expect(result.layoutReuse).toMatchObject({
      mode: 'full',
      reason: 'm4-layout-reuse-disabled-dependency-proof-invalid',
    });

    clearIncrementalModuleState();
    const cold = await incrementalLayout([], null, nextBlocks, layoutOptions(), measureBlock, buildHeaderFooter());
    expect(result.layout.pages).toEqual(cold.layout.pages);
    expect(new Map(result.layout.blockResumeCheckpoints ?? [])).toEqual(
      new Map(cold.layout.blockResumeCheckpoints ?? []),
    );
  });

  it('resumes after a scoped vertically aligned section boundary', async () => {
    const previousBlocks = buildBlocks(false);
    const previous = await incrementalLayout(
      [],
      null,
      previousBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
    );
    previous.layout.layoutEpoch = 1;
    const nextBlocks = buildBlocks(true);
    const reuse = buildReuseOptions(previous.layout, nextBlocks) as IncrementalLayoutReuseOptions & {
      dependencyProof: Record<string, unknown>;
    };
    reuse.dependencyProof.vAlignSectionsBoundaryBlockId = 'p9';

    const result = await incrementalLayout(
      previousBlocks,
      previous.layout,
      nextBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
      previous.measures,
      undefined,
      undefined,
      reuse,
    );

    const boundaryPages = reuse.previousBlockPageIndex!.get('p9')!;
    expect(result.layoutReuse.mode).toBe('tail-splice');
    expect(typeof result.layoutReuse.checkpointPageIndex).toBe('number');
    expect(result.layoutReuse.checkpointPageIndex).toBeGreaterThan(boundaryPages.lastPage);
    expect(result.layoutReuse.pagesSplicedByReuse).toBeGreaterThan(boundaryPages.lastPage);
    expect(result.layoutReuse.pagesPaginated).toBeLessThanOrEqual(5);

    clearIncrementalModuleState();
    const cold = await incrementalLayout([], null, nextBlocks, layoutOptions(), measureBlock, buildHeaderFooter());
    expect(pageGeometry(result.layout)).toEqual(pageGeometry(cold.layout));
  });

  it('rejects a scoped vertically aligned section boundary that shares the dirty page', async () => {
    const previousBlocks = buildBlocks(false);
    const previous = await incrementalLayout(
      [],
      null,
      previousBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
    );
    previous.layout.layoutEpoch = 1;
    const nextBlocks = buildBlocks(true);
    const reuse = buildReuseOptions(previous.layout, nextBlocks) as IncrementalLayoutReuseOptions & {
      dependencyProof: Record<string, unknown>;
    };
    reuse.requireDocumentStartCheckpoint = true;
    reuse.dependencyProof.vAlignSectionsBoundaryBlockId = 'q40';

    const result = await incrementalLayout(
      previousBlocks,
      previous.layout,
      nextBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
      previous.measures,
      undefined,
      undefined,
      reuse,
    );

    expect(result.layoutReuse).toMatchObject({
      mode: 'full',
      reason: 'm5-layout-reuse-disabled-valign-boundary-page-shared',
    });
  });

  it('matches cold pagination after a page-separated vertically aligned section boundary', async () => {
    const previousBlocks = buildBlocks(false);
    const previous = await incrementalLayout(
      [],
      null,
      previousBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
    );
    previous.layout.layoutEpoch = 1;
    const nextBlocks = buildBlocks(true);
    const reuse = buildReuseOptions(previous.layout, nextBlocks) as IncrementalLayoutReuseOptions & {
      dependencyProof: Record<string, unknown>;
    };
    reuse.requireDocumentStartCheckpoint = true;
    reuse.dependencyProof.vAlignSectionsBoundaryBlockId = 'p9';

    const result = await incrementalLayout(
      previousBlocks,
      previous.layout,
      nextBlocks,
      layoutOptions(),
      measureBlock,
      buildHeaderFooter(),
      previous.measures,
      undefined,
      undefined,
      reuse,
    );

    expect(result.layoutReuse.mode).toBe('tail-splice');
    clearIncrementalModuleState();
    const cold = await incrementalLayout([], null, nextBlocks, layoutOptions(), measureBlock, buildHeaderFooter());
    expect(pageGeometry(result.layout)).toEqual(pageGeometry(cold.layout));
  });

  it('replays through one centered section before adopting the unchanged tail', async () => {
    const fixtureOptions = { dirtyBlockId: 'p4', centerFirstSection: true };
    const centeredOptions = layoutOptions({ centerFirstSection: true });
    const previousBlocks = buildBlocks(false, fixtureOptions);
    const previous = await incrementalLayout(
      [],
      null,
      previousBlocks,
      centeredOptions,
      measureBlock,
      buildHeaderFooter(),
    );
    previous.layout.layoutEpoch = 1;
    const boundaryPages = buildBlockPageIndex(previous.layout).get('p9')!;
    expect(boundaryPages.lastPage).toBeGreaterThan(0);
    expect(previous.layout.pages[0]?.vAlign).toBe('center');

    const nextBlocks = buildBlocks(true, fixtureOptions);
    const reuse = buildReuseOptions(previous.layout, nextBlocks, 'p4') as IncrementalLayoutReuseOptions & {
      dependencyProof: Record<string, unknown>;
    };
    reuse.requireDocumentStartCheckpoint = true;
    reuse.dependencyProof.vAlignSectionsBoundaryBlockId = 'p9';
    reuse.dependencyProof.vAlignSectionsReplayThroughBoundary = true;

    const result = await incrementalLayout(
      previousBlocks,
      previous.layout,
      nextBlocks,
      centeredOptions,
      measureBlock,
      buildHeaderFooter(),
      previous.measures,
      undefined,
      undefined,
      reuse,
    );

    expect(result.layoutReuse.mode).toBe('tail-splice');
    expect(result.layoutReuse.convergencePageIndex).toBeGreaterThan(boundaryPages.lastPage);
    clearIncrementalModuleState();
    const cold = await incrementalLayout([], null, nextBlocks, centeredOptions, measureBlock, buildHeaderFooter());
    expect(pageGeometry(result.layout)).toEqual(pageGeometry(cold.layout));
  });
});
