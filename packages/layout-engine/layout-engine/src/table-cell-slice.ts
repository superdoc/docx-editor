import type { TableCellMeasure, TableCell, ParagraphMeasure, TableMeasure } from '@superdoc/contracts';
import { effectiveTableCellSpacing } from '@superdoc/contracts';
import { getEmbeddedRowLines } from './layout-table.js';

export type CellRenderBlock = {
  kind: 'paragraph' | 'table' | 'other';
  globalStartLine: number;
  globalEndLine: number;
  lineHeights: number[];
  totalHeight: number;
  visibleHeight: number;
  isFirstBlock: boolean;
  isLastBlock: boolean;
  spacingBefore: number;
  spacingAfter: number;
};

export interface CellSliceCursor {
  advanceLine(globalLineIndex: number): number;

  minSegmentCost(globalLineIndex: number): number;
}

export function describeCellRenderBlocks(
  cellMeasure: TableCellMeasure,
  cellBlock: TableCell | undefined,
  cellPadding: { top: number; bottom: number },
): CellRenderBlock[] {
  const measuredBlocks = cellMeasure.blocks;
  const blockDataArray = cellBlock?.blocks;

  if (!measuredBlocks || measuredBlocks.length === 0) {
    if (cellMeasure.paragraph) {
      return buildSingleParagraphBlock(cellMeasure.paragraph, cellBlock?.paragraph, cellPadding);
    }
    return [];
  }

  const result: CellRenderBlock[] = [];
  let globalLine = 0;
  const blockCount = measuredBlocks.length;

  for (let i = 0; i < blockCount; i++) {
    const measure = measuredBlocks[i];
    const data = i < (blockDataArray?.length ?? 0) ? blockDataArray![i] : undefined;
    const isFirstBlock = i === 0;
    const isLastBlock = i === blockCount - 1;

    if (measure.kind === 'paragraph') {
      const paraMeasure = measure as ParagraphMeasure;
      const paraData = data?.kind === 'paragraph' ? data : undefined;

      const lines = paraMeasure.lines ?? [];
      const lineHeights = lines.map((l) => l.lineHeight);
      const sumLines = sumArray(lineHeights);

      const spacingBefore = effectiveTableCellSpacing(paraData?.attrs?.spacing?.before, isFirstBlock, cellPadding.top);
      const rawAfter = paraData?.attrs?.spacing?.after;
      const spacingAfter = isLastBlock ? 0 : typeof rawAfter === 'number' && rawAfter > 0 ? rawAfter : 0;

      const startLine = globalLine;
      globalLine += lines.length;

      result.push({
        kind: 'paragraph',
        globalStartLine: startLine,
        globalEndLine: globalLine,
        lineHeights,
        totalHeight: paraMeasure.totalHeight ?? sumLines,
        visibleHeight: sumLines,
        isFirstBlock,
        isLastBlock,
        spacingBefore,
        spacingAfter,
      });
    } else if (measure.kind === 'table') {
      const tableMeasure = measure as TableMeasure;
      const lineHeights: number[] = [];
      for (const row of tableMeasure.rows) {
        for (const seg of getEmbeddedRowLines(row)) {
          lineHeights.push(seg.lineHeight);
        }
      }

      const startLine = globalLine;
      globalLine += lineHeights.length;
      const sumLines = sumArray(lineHeights);

      result.push({
        kind: 'table',
        globalStartLine: startLine,
        globalEndLine: globalLine,
        lineHeights,
        totalHeight: sumLines,
        visibleHeight: sumLines,
        isFirstBlock,
        isLastBlock,
        spacingBefore: 0,
        spacingAfter: 0,
      });
    } else {
      const blockHeight = 'height' in measure ? (measure as { height: number }).height : 0;
      if (blockHeight > 0) {
        const outOfFlow = isAnchoredOutOfFlow(data);
        const startLine = globalLine;
        globalLine += 1;

        result.push({
          kind: 'other',
          globalStartLine: startLine,
          globalEndLine: globalLine,
          lineHeights: [blockHeight],
          totalHeight: outOfFlow ? 0 : blockHeight,
          visibleHeight: outOfFlow ? 0 : blockHeight,
          isFirstBlock,
          isLastBlock,
          spacingBefore: 0,
          spacingAfter: 0,
        });
      }
    }
  }

  return result;
}

export function computeCellSliceContentHeight(blocks: CellRenderBlock[], fromLine: number, toLine: number): number {
  let height = 0;

  for (const block of blocks) {
    if (block.globalEndLine <= fromLine || block.globalStartLine >= toLine) continue;

    const localStart = Math.max(0, fromLine - block.globalStartLine);
    const localEnd = Math.min(block.lineHeights.length, toLine - block.globalStartLine);
    const rendersEntireBlock = localStart === 0 && localEnd >= block.lineHeights.length;

    if (block.kind === 'paragraph') {
      if (localStart === 0) {
        height += block.spacingBefore;
      }

      let sliceLineSum = 0;
      for (let i = localStart; i < localEnd; i++) {
        sliceLineSum += block.lineHeights[i];
      }

      if (rendersEntireBlock) {
        height += Math.max(sliceLineSum, block.totalHeight);
        height += block.spacingAfter;
      } else {
        height += sliceLineSum;
      }
    } else {
      if (block.visibleHeight === 0) continue;
      for (let i = localStart; i < localEnd; i++) {
        height += block.lineHeights[i];
      }
    }
  }

  return height;
}

export function createCellSliceCursor(blocks: CellRenderBlock[], startLine: number): CellSliceCursor {
  let blockIdx = 0;
  let startedFromLine0 = false;
  let blockLineSum = 0;

  while (blockIdx < blocks.length && blocks[blockIdx].globalEndLine <= startLine) {
    blockIdx++;
  }
  if (blockIdx < blocks.length) {
    const block = blocks[blockIdx];
    startedFromLine0 = startLine <= block.globalStartLine;
    if (!startedFromLine0) {
      for (let li = 0; li < startLine - block.globalStartLine; li++) {
        blockLineSum += block.lineHeights[li] ?? 0;
      }
    }
  }

  return {
    advanceLine(globalLineIndex: number): number {
      while (blockIdx < blocks.length && blocks[blockIdx].globalEndLine <= globalLineIndex) {
        blockIdx++;
        startedFromLine0 = true;
        blockLineSum = 0;
      }
      if (blockIdx >= blocks.length) return 0;

      const block = blocks[blockIdx];
      const localLine = globalLineIndex - block.globalStartLine;
      const lineHeight = block.lineHeights[localLine] ?? 0;
      let cost = 0;

      if (localLine === 0 && startedFromLine0 && block.kind === 'paragraph') {
        cost += block.spacingBefore;
      }

      if (block.kind === 'paragraph' || block.visibleHeight > 0) {
        cost += lineHeight;
      }

      blockLineSum += lineHeight;

      const isBlockComplete = localLine === block.lineHeights.length - 1;
      if (isBlockComplete && startedFromLine0 && block.kind === 'paragraph') {
        cost += Math.max(0, block.totalHeight - blockLineSum);
        cost += block.spacingAfter;
      }

      if (isBlockComplete) {
        blockIdx++;
        startedFromLine0 = true;
        blockLineSum = 0;
      }

      return cost;
    },

    minSegmentCost(globalLineIndex: number): number {
      const block = findBlockForLine(blocks, globalLineIndex);
      if (!block) return 0;

      const localLine = globalLineIndex - block.globalStartLine;
      const lineHeight = block.lineHeights[localLine] ?? 0;
      let cost = 0;

      if (localLine === 0 && block.kind === 'paragraph') {
        cost += block.spacingBefore;
      }

      if (block.kind === 'paragraph' || block.visibleHeight > 0) {
        cost += lineHeight;
      }

      if (block.lineHeights.length === 1 && block.kind === 'paragraph') {
        cost += Math.max(0, block.totalHeight - lineHeight);
        cost += block.spacingAfter;
      }

      return cost;
    },
  };
}

export function computeFullCellContentHeight(
  cellMeasure: TableCellMeasure,
  cellBlock: TableCell | undefined,
  cellPadding: { top: number; bottom: number },
): number {
  const measuredBlocks = cellMeasure.blocks;
  const blockDataArray = cellBlock?.blocks;

  if (!measuredBlocks || measuredBlocks.length === 0) {
    if (cellMeasure.paragraph) {
      const pm = cellMeasure.paragraph;
      let sumLines = 0;
      for (const l of pm.lines) sumLines += l.lineHeight;
      const paraData = cellBlock?.paragraph;
      const spacingBefore = effectiveTableCellSpacing(paraData?.attrs?.spacing?.before, true, cellPadding.top);
      const spacingAfter = effectiveTableCellSpacing(paraData?.attrs?.spacing?.after, true, cellPadding.bottom);
      return spacingBefore + Math.max(sumLines, pm.totalHeight ?? sumLines) + spacingAfter;
    }
    return 0;
  }

  let height = 0;
  const blockCount = measuredBlocks.length;

  for (let i = 0; i < blockCount; i++) {
    const measure = measuredBlocks[i];
    const data = i < (blockDataArray?.length ?? 0) ? blockDataArray![i] : undefined;
    const isFirstBlock = i === 0;
    const isLastBlock = i === blockCount - 1;

    if (measure.kind === 'paragraph') {
      const pm = measure as ParagraphMeasure;
      const paraData = data?.kind === 'paragraph' ? data : undefined;
      let sumLines = 0;
      for (const l of pm.lines ?? []) sumLines += l.lineHeight;

      height += effectiveTableCellSpacing(paraData?.attrs?.spacing?.before, isFirstBlock, cellPadding.top);
      height += Math.max(sumLines, pm.totalHeight ?? sumLines);
      if (!isLastBlock) {
        const rawAfter = paraData?.attrs?.spacing?.after;
        if (typeof rawAfter === 'number' && rawAfter > 0) height += rawAfter;
      } else {
        height += effectiveTableCellSpacing(paraData?.attrs?.spacing?.after, true, cellPadding.bottom);
      }
    } else if (measure.kind === 'table') {
      const tm = measure as TableMeasure;
      for (const row of tm.rows) height += row.height;
    } else {
      const blockHeight = 'height' in measure ? (measure as { height: number }).height : 0;
      if (blockHeight > 0 && !isAnchoredOutOfFlow(data)) {
        height += blockHeight;
      }
    }
  }

  return height;
}

function buildSingleParagraphBlock(
  paraMeasure: ParagraphMeasure,
  paraData: { attrs?: { spacing?: { before?: number; after?: number } } } | undefined,
  cellPadding: { top: number; bottom: number },
): CellRenderBlock[] {
  const lines = paraMeasure.lines ?? [];
  if (lines.length === 0) return [];

  const lineHeights = lines.map((l) => l.lineHeight);
  const sumLines = sumArray(lineHeights);

  return [
    {
      kind: 'paragraph',
      globalStartLine: 0,
      globalEndLine: lines.length,
      lineHeights,
      totalHeight: paraMeasure.totalHeight ?? sumLines,
      visibleHeight: sumLines,
      isFirstBlock: true,
      isLastBlock: true,
      spacingBefore: effectiveTableCellSpacing(paraData?.attrs?.spacing?.before, true, cellPadding.top),
      spacingAfter: 0,
    },
  ];
}

function isAnchoredOutOfFlow(block: unknown): boolean {
  if (!block || typeof block !== 'object') return false;
  const b = block as Record<string, unknown>;
  const anchor = b.anchor as Record<string, unknown> | undefined;
  if (!anchor?.isAnchored) return false;
  const wrap = b.wrap as Record<string, string> | undefined;
  return (wrap?.type ?? 'Inline') !== 'Inline';
}

function findBlockForLine(blocks: CellRenderBlock[], globalLineIndex: number): CellRenderBlock | undefined {
  for (const block of blocks) {
    if (globalLineIndex >= block.globalStartLine && globalLineIndex < block.globalEndLine) {
      return block;
    }
  }
  return undefined;
}

function sumArray(arr: number[]): number {
  let total = 0;
  for (const v of arr) total += v;
  return total;
}
