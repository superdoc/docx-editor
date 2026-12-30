import { describe, expect, it } from 'vite-plus/test';
import { TOOLBAR_FONTS, composeToolbarFontOptions, mapFontFamilyOptionsToToolbar } from './constants.js';

describe('mapFontFamilyOptionsToToolbar', () => {
  it('maps host font-family options onto the toolbar option shape', () => {
    const options = [
      { label: 'Calibri', value: 'Calibri', previewFamily: 'Carlito' },
      { label: 'Garamond', value: 'Garamond', previewFamily: 'Cardo' },
    ];

    expect(mapFontFamilyOptionsToToolbar(options)).toEqual([
      {
        label: 'Calibri',
        key: 'Calibri',
        props: { style: { fontFamily: 'Carlito' }, 'data-item': 'btn-fontFamily-option' },
      },
      {
        label: 'Garamond',
        key: 'Garamond',
        props: { style: { fontFamily: 'Cardo' }, 'data-item': 'btn-fontFamily-option' },
      },
    ]);
  });

  it('returns undefined for an empty or missing list so the caller keeps its TOOLBAR_FONTS fallback', () => {
    expect(mapFontFamilyOptionsToToolbar([])).toBeUndefined();
    expect(mapFontFamilyOptionsToToolbar(undefined)).toBeUndefined();
  });

  it('falls back to the label for the preview family when previewFamily is empty', () => {
    const [option] = mapFontFamilyOptionsToToolbar([{ label: 'Aptos', value: 'Aptos', previewFamily: '' }])!;
    expect(option.props!.style!.fontFamily).toBe('Aptos');
  });
});

describe('toolbar font row shape', () => {
  const CANONICAL_ROW_KEYS = ['key', 'label', 'props'];

  const rowsFromCompose = composeToolbarFontOptions(
    [{ logicalFamily: 'Inter', previewFamily: 'Inter, sans-serif' }],
    undefined,
  );

  it.each([
    ['TOOLBAR_FONTS', TOOLBAR_FONTS],
    ['composeToolbarFontOptions', rowsFromCompose],
    [
      'mapFontFamilyOptionsToToolbar',
      mapFontFamilyOptionsToToolbar([{ label: 'Calibri', value: 'Calibri', previewFamily: 'Carlito' }]),
    ],
  ])('%s emits the canonical toolbar font-row key set', (_name, rows) => {
    expect(rows?.length).toBeGreaterThan(0);
    for (const row of rows!) {
      expect(Object.keys(row).sort()).toEqual(CANONICAL_ROW_KEYS);
    }
  });
});
