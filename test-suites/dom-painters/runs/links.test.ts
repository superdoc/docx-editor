import '../setup-dom.ts';
import { describe, expect, it } from 'bun:test';
import { buildLinkRenderData } from '../../../packages/layout-engine/painters/dom/src/runs/links.js';

describe('imported bookmark links', () => {
  for (const input of [{ anchor: '_heading=h198104667' }, { href: '#_heading=h198104667' }]) {
    it(`preserves equals in ${Object.keys(input)[0]} destinations`, () => {
      expect(buildLinkRenderData({ version: 2, ...input })).toMatchObject({ href: '#_heading=h198104667' });
    });
  }
  it('preserves square bracket encoding alongside equals', () => {
    expect(buildLinkRenderData({ version: 2, anchor: 'Target[1]=Clause' })).toMatchObject({
      href: '#Target%5B1%5D%3DClause',
    });
  });
  it('encodes Unicode bookmark anchors with interior ASCII hyphens', () => {
    expect(buildLinkRenderData({ version: 2, anchor: 'Cláusula-123' })).toMatchObject({
      href: '#Cl%C3%A1usula-123',
      blocked: false,
    });
  });
  for (const input of [
    { anchor: 'bad=" onclick="alert(1)' },
    { href: '#bad=<script>' },
    { href: 'javascript:alert(1)' },
    { anchor: 'bad:name' },
    { anchor: '' },
  ]) {
    it(`blocks unsafe or empty destination ${JSON.stringify(input)}`, () => {
      expect(buildLinkRenderData({ version: 2, ...input })).toMatchObject({ blocked: true });
    });
  }
});
