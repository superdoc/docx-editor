import type { ColumnLayout, FlowBlock, SectionVerticalAlign } from '@superdoc/contracts';
import { cloneColumnLayout } from './column-utils.js';

export type SectionProps = {
  margins?: { header?: number; footer?: number; top?: number; right?: number; bottom?: number; left?: number };
  pageSize?: { w: number; h: number };
  columns?: ColumnLayout;
  orientation?: 'portrait' | 'landscape';
  vAlign?: SectionVerticalAlign;
};

const snapshotColumns = (columns?: ColumnLayout): ColumnLayout | undefined => {
  if (!columns) return undefined;
  return cloneColumnLayout(columns);
};

const _snapshotSectionProps = (block: FlowBlock): SectionProps | null => {
  if (block.kind !== 'sectionBreak') return null;

  let hasProps = false;
  const props: SectionProps = {};
  if (
    block.margins &&
    (block.margins.header != null ||
      block.margins.footer != null ||
      block.margins.top != null ||
      block.margins.right != null ||
      block.margins.bottom != null ||
      block.margins.left != null)
  ) {
    hasProps = true;
    props.margins = {
      header: block.margins.header,
      footer: block.margins.footer,
      top: block.margins.top,
      right: block.margins.right,
      bottom: block.margins.bottom,
      left: block.margins.left,
    };
  }
  if (block.pageSize) {
    hasProps = true;
    props.pageSize = { w: block.pageSize.w, h: block.pageSize.h };
  }
  if (block.columns) {
    hasProps = true;
    props.columns = snapshotColumns(block.columns);
  }
  if (block.orientation) {
    hasProps = true;
    props.orientation = block.orientation;
  }
  if (block.vAlign) {
    hasProps = true;
    props.vAlign = block.vAlign;
  }
  return hasProps ? props : null;
};

export type SectionPropsScanCheckpoint = {
  index: number;
  total: number;
};

export function* computeNextSectionPropsAtBreakSteps(
  blocks: FlowBlock[],
  checkpointEveryBlocks: number | null = null,
  candidateIndices?: readonly number[],
): Generator<SectionPropsScanCheckpoint, Map<number, SectionProps>, void> {
  const nextSectionPropsAtBreak = new Map<number, SectionProps>();
  const docxBreakIndexes: number[] = [];

  for (const i of candidateIndices ?? Array.from({ length: blocks.length }, (_, index) => index)) {
    if (checkpointEveryBlocks != null && i % checkpointEveryBlocks === 0) {
      yield { index: i, total: blocks.length };
    }
    const block = blocks[i];
    if (!block || block.kind !== 'sectionBreak') continue;
    if (block.attrs?.source !== 'sectPr') continue;
    docxBreakIndexes.push(i);
  }

  const snapshotProps = (source: FlowBlock): SectionProps => {
    const props: SectionProps = {};
    if (source.kind !== 'sectionBreak') return props;

    if (source.margins) {
      props.margins = {
        header: source.margins.header,
        footer: source.margins.footer,
        top: source.margins.top,
        right: source.margins.right,
        bottom: source.margins.bottom,
        left: source.margins.left,
      };
    }
    if (source.pageSize) {
      props.pageSize = { w: source.pageSize.w, h: source.pageSize.h };
    }
    if (source.columns) {
      props.columns = snapshotColumns(source.columns);
    }
    if (source.orientation) {
      props.orientation = source.orientation;
    }
    if (source.vAlign) {
      props.vAlign = source.vAlign;
    }
    return props;
  };

  for (let ordinal = 0; ordinal < docxBreakIndexes.length; ordinal += 1) {
    if (checkpointEveryBlocks != null && ordinal % checkpointEveryBlocks === 0) {
      yield { index: ordinal, total: docxBreakIndexes.length };
    }
    const index = docxBreakIndexes[ordinal]!;
    const current = blocks[index];
    const nextIndex = docxBreakIndexes[ordinal + 1];
    const useCurrent = current?.kind === 'sectionBreak' && current.attrs?.isFirstSection;
    const source = useCurrent || typeof nextIndex !== 'number' ? current : blocks[nextIndex];
    nextSectionPropsAtBreak.set(index, snapshotProps(source));
  }

  return nextSectionPropsAtBreak;
}

export function computeNextSectionPropsAtBreak(blocks: FlowBlock[]): Map<number, SectionProps> {
  const steps = computeNextSectionPropsAtBreakSteps(blocks);
  while (true) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
