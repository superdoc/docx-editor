import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createHighContrastMode } from '../../../composables/use-high-contrast-mode.js';
import { ENGLISH_I18N } from '../../../core/i18n/create-i18n.js';
import { BuiltInToolbar } from '../built-in-toolbar.js';

let toolbar: BuiltInToolbar | undefined;

afterEach(() => {
  toolbar?.destroy();
  toolbar = undefined;
});

const fontSizeItem = () => {
  toolbar = new BuiltInToolbar({
    selector: null,
    highContrastMode: createHighContrastMode(),
    i18n: ENGLISH_I18N,
    hideButtons: false,
  });
  const item = toolbar.getToolbarItemByName('fontSize');
  if (!item) throw new Error('fontSize item missing');
  return item;
};

describe('font size active label', () => {
  it('shows the size read from a value with a unit', () => {
    const item = fontSizeItem();
    item.activate({ fontSize: '12pt' });
    expect(item.label.value).toBe('12');
  });

  it('shows the size read from a numeric value', () => {
    const item = fontSizeItem();
    item.activate({ fontSize: 14 });
    expect(item.label.value).toBe('14');
  });

  it('clamps sizes to the 8 to 96 display range', () => {
    const item = fontSizeItem();
    item.activate({ fontSize: '120pt' });
    expect(item.label.value).toBe('96');
    item.activate({ fontSize: '4' });
    expect(item.label.value).toBe('8');
  });

  it('falls back to 12 when no number can be read', () => {
    const item = fontSizeItem();
    item.activate({ fontSize: 'abc' });
    expect(item.label.value).toBe('12');
  });
});
