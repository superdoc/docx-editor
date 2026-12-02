import type { FlowBlock } from '@superdoc/contracts';

/**
 * Represents a boundary range with start and end positions
 */
export type BoundaryRange = {
  from: number;
  to: number;
};

/**
 * Find word boundaries around a given position in a block
 * Uses Unicode word boundary detection
 */
export function findWordBoundaries(blocks: FlowBlock[], pos: number): BoundaryRange | null {
  const blockInfo = findBlockAtPosition(blocks, pos);
  if (!blockInfo) return null;

  const { block, localPos } = blockInfo;
  if (block.kind !== 'paragraph') return null;

  const { text, pmStart } = extractBlockText(block);
  if (text.length === 0) return null;

  const clampedPos = Math.max(0, Math.min(localPos, text.length));

  let wordStart = clampedPos;
  while (wordStart > 0 && isWordChar(text[wordStart - 1])) {
    wordStart--;
  }

  let wordEnd = clampedPos;
  while (wordEnd < text.length && isWordChar(text[wordEnd])) {
    wordEnd++;
  }

  if (wordStart === wordEnd) {
    while (wordStart > 0 && isWhitespace(text[wordStart - 1])) {
      wordStart--;
    }
    while (wordEnd < text.length && isWhitespace(text[wordEnd])) {
      wordEnd++;
    }
    if (wordStart === wordEnd) {
      return null;
    }
  }

  return {
    from: pmStart + wordStart,
    to: pmStart + wordEnd,
  };
}

/**
 * Find paragraph boundaries (entire block) around a given position
 */
export function findParagraphBoundaries(blocks: FlowBlock[], pos: number): BoundaryRange | null {
  const blockInfo = findBlockAtPosition(blocks, pos);
  if (!blockInfo) return null;

  const { block } = blockInfo;

  if (block.kind === 'paragraph') {
    const { pmStart, pmEnd } = extractBlockText(block);
    return { from: pmStart, to: pmEnd };
  }

  if (block.kind === 'image') {
    return { from: pos, to: pos + 1 };
  }

  return null;
}

function extractBlockText(block: FlowBlock): {
  text: string;
  pmStart: number;
  pmEnd: number;
} {
  if (block.kind !== 'paragraph') {
    return { text: '', pmStart: 0, pmEnd: 0 };
  }

  let text = '';
  let pmStart = Infinity;
  let pmEnd = 0;

  for (const run of block.runs) {
    text +=
      'src' in run ||
      run.kind === 'lineBreak' ||
      run.kind === 'break' ||
      run.kind === 'fieldAnnotation' ||
      run.kind === 'math'
        ? ''
        : run.text;
    if (run.pmStart !== undefined) {
      pmStart = Math.min(pmStart, run.pmStart);
    }
    if (run.pmEnd !== undefined) {
      pmEnd = Math.max(pmEnd, run.pmEnd);
    }
  }

  if (pmStart === Infinity) pmStart = 0;
  if (pmEnd === 0 && text.length > 0) pmEnd = pmStart + text.length;

  return { text, pmStart, pmEnd };
}

function findBlockAtPosition(blocks: FlowBlock[], pos: number): { block: FlowBlock; localPos: number } | null {
  for (const block of blocks) {
    if (block.kind === 'paragraph') {
      const { pmStart, pmEnd } = extractBlockText(block);
      if (pos >= pmStart && pos <= pmEnd) {
        return { block, localPos: pos - pmStart };
      }
    }
  }
  return null;
}

function isWordChar(char: string): boolean {
  return /[\p{L}\p{N}_]/u.test(char);
}

function isWhitespace(char: string): boolean {
  return /\s/.test(char);
}
