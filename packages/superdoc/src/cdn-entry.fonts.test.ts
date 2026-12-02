import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';

vi.mock('./core/SuperDoc.js', () => ({ SuperDoc: class SuperDoc {} }));
vi.mock('./public/index.ts', () => ({}));

describe('cdn-entry is baseline-by-default (ships and activates no fonts)', () => {
  beforeEach(async () => {
    const { __resetBundledPackPresent } = await import('@superdoc/font-system');
    __resetBundledPackPresent();
    vi.resetModules();
  });

  afterEach(async () => {
    const { __resetBundledPackPresent } = await import('@superdoc/font-system');
    __resetBundledPackPresent();
    vi.resetModules();
  });

  it('does not mark the bundled pack present', async () => {
    await import('./cdn-entry.js');
    const { isBundledPackPresent } = await import('@superdoc/font-system');
    expect(isBundledPackPresent()).toBe(false);
  });

  it('leaves the default font asset base unchanged', async () => {
    const { getBundledFontAssetBase, DEFAULT_BUNDLED_FONT_BASE } = await import('@superdoc/font-system');
    const before = getBundledFontAssetBase();
    await import('./cdn-entry.js');
    expect(getBundledFontAssetBase()).toBe(before);
    expect(getBundledFontAssetBase()).toBe(DEFAULT_BUNDLED_FONT_BASE);
  });
});
