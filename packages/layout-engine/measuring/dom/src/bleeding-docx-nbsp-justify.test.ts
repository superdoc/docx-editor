import { describe, it, expect } from 'vite-plus/test';
import { measureBlock } from './index.js';
import type { FlowBlock, ParagraphMeasure, Measure } from '@superdoc/contracts';

const expectParagraphMeasure = (measure: Measure): ParagraphMeasure => {
  expect(measure.kind).toBe('paragraph');
  return measure as ParagraphMeasure;
};

const TWIPS_TO_PX = 96 / 1440;
const PAGE_CONTENT_WIDTH_PX = 9027 * TWIPS_TO_PX;
const INDENT_LEFT_PX = 567 * TWIPS_TO_PX;
const FONT_SIZE_PX = 12 * (96 / 72);
const FONT_FAMILY = 'Times New Roman';
const NBSP = ' ';
const FILLER = "A décidé de procéder, dans le cadre du programme d'émission, à l'émission d'obligations ";

const nbspRuns = [
  { text: FILLER, fontFamily: FONT_FAMILY, fontSize: FONT_SIZE_PX },
  { text: 'xxxxxx', fontFamily: FONT_FAMILY, fontSize: FONT_SIZE_PX },
  { text: NBSP, fontFamily: FONT_FAMILY, fontSize: FONT_SIZE_PX },
  { text: 'xxxxxxxx', fontFamily: FONT_FAMILY, fontSize: FONT_SIZE_PX },
  { text: NBSP + 'S.A.,', fontFamily: FONT_FAMILY, fontSize: FONT_SIZE_PX },
  {
    text: ' sociales et financières diverses portant sur un montant total significatif',
    fontFamily: FONT_FAMILY,
    fontSize: FONT_SIZE_PX,
  },
];

const makeBlock = (): FlowBlock => ({
  kind: 'paragraph',
  id: 'bleeding-repro',
  runs: nbspRuns,
  attrs: { alignment: 'justify', indent: { left: INDENT_LEFT_PX } },
});

const countTrueStretchPoints = (block: FlowBlock, line: ParagraphMeasure['lines'][number]): number => {
  if (block.kind !== 'paragraph') return 0;
  let lineText = '';
  for (let runIndex = line.fromRun; runIndex <= line.toRun; runIndex += 1) {
    const run = block.runs[runIndex] as { text?: string } | undefined;
    if (!run || typeof run.text !== 'string') continue;
    const start = runIndex === line.fromRun ? line.fromChar : 0;
    const end = runIndex === line.toRun ? line.toChar : run.text.length;
    lineText += run.text.slice(start, end);
  }
  lineText = lineText.replace(/ +$/, '');
  let count = 0;
  for (const ch of lineText) {
    if (ch === ' ' || ch === ' ') count += 1;
  }
  return count;
};

describe('bleeding.docx numeric repro', () => {
  it('every non-last justified line counts each space and NBSP the browser stretches', async () => {
    const measure = expectParagraphMeasure(await measureBlock(makeBlock(), PAGE_CONTENT_WIDTH_PX));
    expect(measure.lines.length).toBeGreaterThan(1);

    measure.lines.forEach((line, i) => {
      const isLastLine = i === measure.lines.length - 1;
      if (isLastLine) return;

      expect(line.spaceCount).toBe(countTrueStretchPoints(makeBlock(), line));
    });
  });
});
