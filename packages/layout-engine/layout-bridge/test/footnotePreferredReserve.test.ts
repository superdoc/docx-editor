import { describe, it, expect, vi } from 'vite-plus/test';
import type { FlowBlock, Measure, FootnotePageLedger } from '@superdoc/contracts';
import { incrementalLayout } from '../src/incrementalLayout';

const PAGE_H = 800;
const PAGE_W = 612;
const MARGINS = { top: 72, right: 72, bottom: 72, left: 72 };
const BODY_LH = 24;
const FN_LH = 14;

type FootnoteShape = {
  lines: number;
};

async function runScenario(opts: { bodyParagraphs: number; footnotes: FootnoteShape[] }) {
  const blocks: FlowBlock[] = [];
  let pos = 0;
  for (let i = 0; i < opts.bodyParagraphs; i += 1) {
    const text = `body line ${i + 1}.`;
    blocks.push({
      kind: 'paragraph',
      id: `body-${i}`,
      runs: [{ text, fontFamily: 'Arial', fontSize: 12, pmStart: pos, pmEnd: pos + text.length }],
    });
    pos += text.length + 1;
  }
  const firstBlock = blocks[0];
  const firstRunStart = (firstBlock.kind === 'paragraph' ? firstBlock.runs?.[0]?.pmStart : undefined) ?? 0;
  const refs = opts.footnotes.map((_, i) => ({
    id: String(i + 1),
    pos: firstRunStart + 2 + i,
  }));

  const fnBlocks = new Map<string, FlowBlock[]>();
  refs.forEach((r) => {
    fnBlocks.set(r.id, [
      {
        kind: 'paragraph',
        id: `footnote-${r.id}-paragraph`,
        runs: [{ text: `fn ${r.id}`, fontFamily: 'Arial', fontSize: 10, pmStart: 0, pmEnd: 6 }],
      },
    ]);
  });

  const measureBlock = vi.fn(async (b: FlowBlock) => {
    if (b.id.startsWith('footnote-')) {
      const m = b.id.match(/^footnote-(\d+)-/);
      const fnIdx = m ? Number(m[1]) - 1 : 0;
      const totalLines = opts.footnotes[fnIdx]?.lines ?? 1;
      return {
        kind: 'paragraph',
        lines: Array.from({ length: totalLines }, () => ({
          fromRun: 0,
          fromChar: 0,
          toRun: 0,
          toChar: 1,
          width: 200,
          ascent: FN_LH * 0.8,
          descent: FN_LH * 0.2,
          lineHeight: FN_LH,
        })),
        totalHeight: totalLines * FN_LH,
      } as Measure;
    }
    const paragraphRun = b.kind === 'paragraph' ? b.runs?.[0] : undefined;
    const charCount = paragraphRun ? Math.max(1, (paragraphRun.pmEnd ?? 1) - (paragraphRun.pmStart ?? 0)) : 1;
    return {
      kind: 'paragraph',
      lines: [
        {
          fromRun: 0,
          fromChar: 0,
          toRun: 0,
          toChar: charCount,
          width: 200,
          ascent: BODY_LH * 0.8,
          descent: BODY_LH * 0.2,
          lineHeight: BODY_LH,
        },
      ],
      totalHeight: BODY_LH,
    } as Measure;
  });

  const result = await incrementalLayout(
    [],
    null,
    blocks,
    {
      pageSize: { w: PAGE_W, h: PAGE_H },
      margins: MARGINS,
      footnotes: { refs, blocksById: fnBlocks, topPadding: 4, dividerHeight: 2 },
    },
    measureBlock,
  );

  return { layout: result.layout, refs };
}

describe('SD-2656 Phase 7: preferred-reserve body acceptance', () => {
  it.skip('single long last footnote: renders MORE than firstLine when capacity exists', async () => {
    const { layout } = await runScenario({
      bodyParagraphs: 26,
      footnotes: [{ lines: 8 }],
    });
    const page0 = layout.pages[0];
    const ledger = page0.footnoteLedger as FootnotePageLedger;
    expect(ledger).toBeDefined();
    expect(ledger.anchorIds).toEqual(['1']);
    expect(ledger.lastAnchorRenderedLines).toBeGreaterThanOrEqual(8);
    expect(ledger.continuationOut).toEqual([]);
  });

  it('mandatory minimum: huge footnote keeps body anchor on page', async () => {
    const { layout } = await runScenario({
      bodyParagraphs: 50,
      footnotes: [{ lines: 30 }],
    });
    const page0 = layout.pages[0];
    const ledger = page0.footnoteLedger as FootnotePageLedger;
    expect(ledger).toBeDefined();
    expect(ledger.anchorIds).toEqual(['1']);
    expect(ledger.lastAnchorRenderedLines).toBeGreaterThanOrEqual(1);
    const bodyOnPage0 = layout.pages[0].fragments.some((f) => f.blockId === 'body-0');
    expect(bodyOnPage0).toBe(true);
  });
});
