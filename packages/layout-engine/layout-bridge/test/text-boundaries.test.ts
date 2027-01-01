import { describe, it, expect } from 'vite-plus/test';
import { findWordBoundaries, findParagraphBoundaries } from '../src/index.ts';
import type { FlowBlock } from '@superdoc/contracts';

describe('findWordBoundaries', () => {
  it('selects a word in the middle of text', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello world test', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 16 }],
      },
    ];

    const result = findWordBoundaries(blocks, 8);
    expect(result).toEqual({ from: 6, to: 11 });
  });

  it('selects a word at the start of text', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello world', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 11 }],
      },
    ];

    const result = findWordBoundaries(blocks, 2);
    expect(result).toEqual({ from: 0, to: 5 });
  });

  it('selects a word at the end of text', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello world', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 11 }],
      },
    ];

    const result = findWordBoundaries(blocks, 9);
    expect(result).toEqual({ from: 6, to: 11 });
  });

  it('handles multiple runs', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [
          { text: 'Hello ', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 6 },
          { text: 'world', fontFamily: 'Arial', fontSize: 16, pmStart: 6, pmEnd: 11 },
        ],
      },
    ];

    const result = findWordBoundaries(blocks, 8);
    expect(result).toEqual({ from: 6, to: 11 });
  });

  it('selects whitespace when clicking on space', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello   world', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 13 }],
      },
    ];

    const result = findWordBoundaries(blocks, 6);
    expect(result).toBeDefined();
    expect(result!.from).toBeLessThanOrEqual(6);
    expect(result!.to).toBeGreaterThan(6);
  });

  it('handles punctuation correctly', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello, world!', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 13 }],
      },
    ];

    const result = findWordBoundaries(blocks, 8);
    expect(result).toEqual({ from: 7, to: 12 });
  });

  it('handles Unicode characters', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello 世界 test', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 14 }],
      },
    ];

    const result = findWordBoundaries(blocks, 7);
    expect(result).toBeDefined();
    expect(result!.from).toBe(6);
    expect(result!.to).toBe(8);
  });

  it('handles empty paragraph', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: '', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 0 }],
      },
    ];

    const result = findWordBoundaries(blocks, 0);
    expect(result).toBeNull();
  });

  it('returns null for position outside block range', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello world', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 11 }],
      },
    ];

    const result = findWordBoundaries(blocks, 100);
    expect(result).toBeNull();
  });

  it('handles image blocks gracefully', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'image',
        id: 'test-image',
        src: 'test.jpg',
      },
    ];

    const result = findWordBoundaries(blocks, 0);
    expect(result).toBeNull();
  });

  it('handles multiple blocks', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'block-1',
        runs: [{ text: 'First paragraph', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 15 }],
      },
      {
        kind: 'paragraph',
        id: 'block-2',
        runs: [{ text: 'Second paragraph', fontFamily: 'Arial', fontSize: 16, pmStart: 15, pmEnd: 31 }],
      },
    ];

    const result = findWordBoundaries(blocks, 17);
    expect(result).toEqual({ from: 15, to: 21 });
  });
});

describe('findParagraphBoundaries', () => {
  it('selects entire paragraph for single block', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello world', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 11 }],
      },
    ];

    const result = findParagraphBoundaries(blocks, 5);
    expect(result).toEqual({ from: 0, to: 11 });
  });

  it('selects entire paragraph with multiple runs', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [
          { text: 'Hello ', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 6 },
          { text: 'world ', fontFamily: 'Arial', fontSize: 16, pmStart: 6, pmEnd: 12 },
          { text: 'test', fontFamily: 'Arial', fontSize: 16, pmStart: 12, pmEnd: 16 },
        ],
      },
    ];

    const result = findParagraphBoundaries(blocks, 8);
    expect(result).toEqual({ from: 0, to: 16 });
  });

  it('selects correct paragraph in multi-block document', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'block-1',
        runs: [{ text: 'First paragraph', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 15 }],
      },
      {
        kind: 'paragraph',
        id: 'block-2',
        runs: [{ text: 'Second paragraph', fontFamily: 'Arial', fontSize: 16, pmStart: 15, pmEnd: 31 }],
      },
      {
        kind: 'paragraph',
        id: 'block-3',
        runs: [{ text: 'Third paragraph', fontFamily: 'Arial', fontSize: 16, pmStart: 31, pmEnd: 46 }],
      },
    ];

    const result = findParagraphBoundaries(blocks, 20);
    expect(result).toEqual({ from: 15, to: 31 });
  });

  it('handles position at start of paragraph', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello world', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 11 }],
      },
    ];

    const result = findParagraphBoundaries(blocks, 0);
    expect(result).toEqual({ from: 0, to: 11 });
  });

  it('handles position at end of paragraph', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello world', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 11 }],
      },
    ];

    const result = findParagraphBoundaries(blocks, 11);
    expect(result).toEqual({ from: 0, to: 11 });
  });

  it('handles empty paragraph', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: '', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 0 }],
      },
    ];

    const result = findParagraphBoundaries(blocks, 0);
    expect(result).toEqual({ from: 0, to: 0 });
  });

  it('returns null for position outside block range', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello world', fontFamily: 'Arial', fontSize: 16, pmStart: 0, pmEnd: 11 }],
      },
    ];

    const result = findParagraphBoundaries(blocks, 100);
    expect(result).toBeNull();
  });

  it('returns null for image block without PM positions', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'image',
        id: 'test-image',
        src: 'test.jpg',
      },
    ];

    const result = findParagraphBoundaries(blocks, 0);
    expect(result).toBeNull();
  });

  it('handles blocks without pmStart/pmEnd', () => {
    const blocks: FlowBlock[] = [
      {
        kind: 'paragraph',
        id: 'test-block',
        runs: [{ text: 'Hello world', fontFamily: 'Arial', fontSize: 16 }],
      },
    ];

    const result = findParagraphBoundaries(blocks, 5);
    expect(result).toBeDefined();
  });

  it('does not match image when pos is outside paragraph ranges (mixed content)', () => {
    const blocks: FlowBlock[] = [
      { kind: 'image', id: 'img-1', src: 'img.jpg' },
      {
        kind: 'paragraph',
        id: 'block-1',
        runs: [{ text: 'Hello', fontFamily: 'Arial', fontSize: 16, pmStart: 10, pmEnd: 15 }],
      },
    ];

    const outOfRange = 5;
    const result = findParagraphBoundaries(blocks, outOfRange);
    expect(result).toBeNull();

    const insidePara = 12;
    const result2 = findParagraphBoundaries(blocks, insidePara);
    expect(result2).toEqual({ from: 10, to: 15 });
  });
});
