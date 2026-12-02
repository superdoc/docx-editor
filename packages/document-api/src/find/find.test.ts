import { describe, expect, it } from 'bun:test';
import { normalizeFindQuery } from './find.js';
import type { Query, Selector } from '../types/index.js';

describe('normalizeFindQuery', () => {
  it('passes through a full Query object with canonical selector', () => {
    const query: Query = {
      select: { type: 'node', nodeType: 'paragraph' },
      limit: 10,
    };

    const result = normalizeFindQuery(query);
    expect(result).toStrictEqual(query);
  });

  it('wraps a NodeSelector into a Query', () => {
    const selector: Selector = { type: 'node', nodeType: 'heading' };

    expect(normalizeFindQuery(selector)).toEqual({ select: selector });
  });

  it('normalizes the nodeType shorthand into a canonical NodeSelector', () => {
    const selector: Selector = { nodeType: 'paragraph' };

    expect(normalizeFindQuery(selector)).toEqual({
      select: { type: 'node', nodeType: 'paragraph' },
      limit: undefined,
      offset: undefined,
      within: undefined,
      includeNodes: undefined,
      includeUnknown: undefined,
    });
  });

  it('maps FindOptions fields onto the Query', () => {
    const selector: Selector = { type: 'text', pattern: 'hello' };
    const within = { kind: 'block' as const, nodeType: 'paragraph' as const, nodeId: 'p1' };

    const result = normalizeFindQuery(selector, {
      limit: 5,
      offset: 2,
      within,
      includeNodes: true,
      includeUnknown: true,
    });

    expect(result).toEqual({
      select: selector,
      limit: 5,
      offset: 2,
      within,
      includeNodes: true,
      includeUnknown: true,
    });
  });

  it('leaves optional fields undefined when options are omitted', () => {
    const selector: Selector = { type: 'node', nodeType: 'table' };

    const result = normalizeFindQuery(selector);

    expect(result.select).toStrictEqual(selector);
    expect(result.limit).toBeUndefined();
    expect(result.offset).toBeUndefined();
    expect(result.within).toBeUndefined();
    expect(result.includeNodes).toBeUndefined();
    expect(result.includeUnknown).toBeUndefined();
  });

  it('preserves wholeWord on text selectors', () => {
    const selector: Selector = { type: 'text', pattern: 'alpha', wholeWord: true };

    expect(normalizeFindQuery(selector)).toEqual({
      select: { type: 'text', pattern: 'alpha', wholeWord: true },
    });
  });
});

describe('BUG: SDK params shape vs Document API contract', () => {
  it('SDK-shaped params with top-level "type" and "pattern" should produce a valid Query', () => {
    const sdkShapedParams = { type: 'text', pattern: 'termination' } as unknown as Selector;

    const result = normalizeFindQuery(sdkShapedParams);

    expect(result.select).toEqual({ type: 'text', pattern: 'termination' });
  });

  it('SDK-shaped params with additional CLI-only fields pollute the Query', () => {
    const sdkShapedParams = {
      type: 'text',
      pattern: 'hello',
      limit: 10,
      offset: 0,
      sessionId: 'sess-1',
      doc: './contract.docx',
    } as unknown as Selector;

    const result = normalizeFindQuery(sdkShapedParams);

    expect(result.select).toEqual({ type: 'text', pattern: 'hello' });
    expect(result.select).not.toHaveProperty('limit');
    expect(result.select).not.toHaveProperty('sessionId');
    expect(result.select).not.toHaveProperty('doc');
  });

  it('SDK-shaped nodeType params should produce a valid node Query', () => {
    const sdkShapedParams = { type: 'node', nodeType: 'paragraph' } as unknown as Selector;

    const result = normalizeFindQuery(sdkShapedParams);

    expect(result.select.type).toBe('node');
    expect((result.select as { nodeType?: string }).nodeType).toBe('paragraph');
  });
});
