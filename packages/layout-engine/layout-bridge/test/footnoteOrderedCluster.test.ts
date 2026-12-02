import { describe, it, expect, vi } from 'vite-plus/test';
import type { FlowBlock, Measure } from '@superdoc/contracts';
import { incrementalLayout } from '../src/incrementalLayout';

const BODY_LH = 24;
const FN_LH = 14;
const PAGE_H = 800;
const PAGE_W = 612;
const MARGINS = { top: 72, right: 72, bottom: 72, left: 72 };

type ClusterCase = {
  anchorCount: number;
  fnLineCounts: number[];
  fnParagraphCounts?: number[];
};

async function runClusterCase(c: ClusterCase) {
  expect(c.fnLineCounts.length).toBe(c.anchorCount);
  const text = 'cluster body with anchors here.';
  const block: FlowBlock = {
    kind: 'paragraph',
    id: 'body-0',
    runs: [{ text, fontFamily: 'Arial', fontSize: 12, pmStart: 0, pmEnd: text.length }],
  };
  const refs = Array.from({ length: c.anchorCount }, (_, i) => ({
    id: String(i + 1),
    pos: text.length - c.anchorCount + i,
  }));
  const fnBlocks = new Map<string, FlowBlock[]>();
  refs.forEach((r, refIdx) => {
    const paraCount = c.fnParagraphCounts?.[refIdx] ?? 1;
    const blocks: FlowBlock[] = [];
    for (let p = 0; p < paraCount; p += 1) {
      blocks.push({
        kind: 'paragraph',
        id: `footnote-${r.id}-${p}-paragraph`,
        runs: [{ text: `fn ${r.id} para ${p}`, fontFamily: 'Arial', fontSize: 10, pmStart: 0, pmEnd: 16 }],
      });
    }
    fnBlocks.set(r.id, blocks);
  });

  const measureBlock = vi.fn(async (b: FlowBlock) => {
    if (b.id.startsWith('footnote-')) {
      const m = b.id.match(/^footnote-(\d+)-(\d+)/);
      const idx = m ? Number(m[1]) - 1 : 0;
      const totalLines = c.fnLineCounts[idx] ?? 1;
      const paraCount = c.fnParagraphCounts?.[idx] ?? 1;
      const linesPerPara = Math.max(1, Math.ceil(totalLines / paraCount));
      const lines = Array.from({ length: linesPerPara }, () => ({
        fromRun: 0,
        fromChar: 0,
        toRun: 0,
        toChar: 1,
        width: 200,
        ascent: FN_LH * 0.8,
        descent: FN_LH * 0.2,
        lineHeight: FN_LH,
      }));
      return { kind: 'paragraph', lines, totalHeight: linesPerPara * FN_LH } as Measure;
    }
    const lines = Array.from({ length: 6 }, () => ({
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 1,
      width: 200,
      ascent: BODY_LH * 0.8,
      descent: BODY_LH * 0.2,
      lineHeight: BODY_LH,
    }));
    return { kind: 'paragraph', lines, totalHeight: 6 * BODY_LH } as Measure;
  });

  const result = await incrementalLayout(
    [],
    null,
    [block],
    {
      pageSize: { w: PAGE_W, h: PAGE_H },
      margins: MARGINS,
      footnotes: { refs, blocksById: fnBlocks, topPadding: 4, dividerHeight: 2 },
    },
    measureBlock,
  );

  type SliceInfo = { id: string; pageIndex: number; continuesOnNext: boolean; fromLine: number; toLine: number };
  const slices: SliceInfo[] = [];
  result.layout.pages.forEach((page, pageIndex) => {
    for (const frag of page.fragments) {
      if (typeof frag.blockId !== 'string') continue;
      const m = frag.blockId.match(/^footnote-(\d+)-/);
      if (!m || frag.kind !== 'para') continue;
      slices.push({
        id: m[1],
        pageIndex,
        continuesOnNext: !!(frag as { continuesOnNext?: boolean }).continuesOnNext,
        fromLine: (frag as { fromLine?: number }).fromLine ?? 0,
        toLine: (frag as { toLine?: number }).toLine ?? 0,
      });
    }
  });
  return { slices, refs };
}

describe('SD-2656: ordered-cluster rule', () => {
  it('1-anchor cluster: the single anchor starts on its anchor page', async () => {
    const { slices } = await runClusterCase({
      anchorCount: 1,
      fnLineCounts: [3],
    });
    const fn1OnPage0 = slices.filter((s) => s.id === '1' && s.pageIndex === 0);
    expect(fn1OnPage0.length).toBeGreaterThan(0);
    expect(fn1OnPage0[0].fromLine).toBe(0);
  });

  it('2-anchor cluster: A completes on anchor page, only B may split', async () => {
    const { slices } = await runClusterCase({
      anchorCount: 2,
      fnLineCounts: [3, 8],
    });
    const fn1Page0 = slices.filter((s) => s.id === '1' && s.pageIndex === 0);
    const fn2Page0 = slices.filter((s) => s.id === '2' && s.pageIndex === 0);

    expect(fn1Page0.length).toBeGreaterThan(0);
    expect(fn1Page0[fn1Page0.length - 1].continuesOnNext).toBe(false);

    expect(fn2Page0.length).toBeGreaterThan(0);
    expect(fn2Page0[0].fromLine).toBe(0);

    const fn1Later = slices.filter((s) => s.id === '1' && s.pageIndex > 0);
    expect(fn1Later.length).toBe(0);
  });

  it('multi-paragraph non-last footnote: ALL paragraphs render on anchor page (no orphan tail)', async () => {
    const { slices } = await runClusterCase({
      anchorCount: 2,
      fnLineCounts: [6, 3],
      fnParagraphCounts: [3, 2],
    });

    const fn1Pages = new Set(slices.filter((s) => s.id === '1').map((s) => s.pageIndex));
    const fn1AnchorPage = Math.min(...fn1Pages);
    const fn1Trailing = [...fn1Pages].filter((p) => p > fn1AnchorPage);
    expect(fn1Trailing).toEqual([]);

    const fn1OnAnchor = slices.filter((s) => s.id === '1' && s.pageIndex === fn1AnchorPage);
    expect(fn1OnAnchor.length).toBeGreaterThan(0);
    expect(fn1OnAnchor[fn1OnAnchor.length - 1].continuesOnNext).toBe(false);
  });

  it('3-anchor cluster: A and B complete on anchor page, only C may split', async () => {
    const { slices } = await runClusterCase({
      anchorCount: 3,
      fnLineCounts: [2, 2, 10],
    });
    const fn1Page0 = slices.filter((s) => s.id === '1' && s.pageIndex === 0);
    const fn2Page0 = slices.filter((s) => s.id === '2' && s.pageIndex === 0);
    const fn3Page0 = slices.filter((s) => s.id === '3' && s.pageIndex === 0);

    expect(fn1Page0.length).toBeGreaterThan(0);
    expect(fn1Page0[fn1Page0.length - 1].continuesOnNext).toBe(false);

    expect(fn2Page0.length).toBeGreaterThan(0);
    expect(fn2Page0[fn2Page0.length - 1].continuesOnNext).toBe(false);

    expect(fn3Page0.length).toBeGreaterThan(0);
    expect(fn3Page0[0].fromLine).toBe(0);

    expect(slices.filter((s) => s.id === '1' && s.pageIndex > 0).length).toBe(0);
    expect(slices.filter((s) => s.id === '2' && s.pageIndex > 0).length).toBe(0);
  });
});
