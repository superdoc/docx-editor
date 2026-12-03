import { describe, expect, it } from 'vite-plus/test';
import { nextTick } from 'vue';
import { BuiltInToolbar } from './built-in-toolbar.js';
import { normalizeUiConfig } from '../../core/config/normalize-ui-config.js';
import { createHighContrastMode } from '../../composables/use-high-contrast-mode.js';
import { ENGLISH_I18N } from '../../core/i18n/create-i18n.js';
import { DEFAULT_UI_FONT_FAMILY } from '../../core/theme/default-ui-font-family.js';

describe('BuiltInToolbar UI font', () => {
  it.each([
    [undefined, DEFAULT_UI_FONT_FAMILY],
    ['  ', DEFAULT_UI_FONT_FAMILY],
    [' Inter, sans-serif ', 'Inter, sans-serif'],
  ])('sets the UI font inline on its container when uiDisplayFallbackFont is %j', async (configured, expected) => {
    const toolbarContainer = document.createElement('div');
    document.body.append(toolbarContainer);
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: {},
      selector: toolbarContainer,
      ...normalizeUiConfig({ ui: { toolbar: { items: { center: ['bold'] } } } }).toolbar.options,
      uiDisplayFallbackFont: configured,
    });
    await nextTick();
    expect(toolbarContainer.style.getPropertyValue('--sd-ui-font-family')).toBe(expected);
    toolbar.destroy();
    toolbarContainer.remove();
  });
});
