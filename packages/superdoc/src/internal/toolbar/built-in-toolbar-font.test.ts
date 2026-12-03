import { describe, expect, it } from 'vite-plus/test';
import { nextTick } from 'vue';
import { BuiltInToolbar } from './built-in-toolbar.js';
import { normalizeUiConfig } from '../../core/config/normalize-ui-config.js';
import { createHighContrastMode } from '../../composables/use-high-contrast-mode.js';
import { ENGLISH_I18N } from '../../core/i18n/create-i18n.js';

describe('BuiltInToolbar UI font', () => {
  it.each([
    [undefined, ''],
    ['  ', ''],
    [' Inter, sans-serif ', 'Inter, sans-serif'],
  ])('sets the UI font inline on its container only when uiDisplayFallbackFont is %j', async (configured, expected) => {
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

  it.each([
    ['removes the font it set', '', ''],
    ["restores the host's own inline font", 'Georgia, serif', 'Georgia, serif'],
  ])('%s on destroy, so a later toolbar on the same element is not stuck with it', async (_case, own, expected) => {
    const toolbarContainer = document.createElement('div');
    if (own) toolbarContainer.style.setProperty('--sd-ui-font-family', own);
    document.body.append(toolbarContainer);
    const toolbar = new BuiltInToolbar({
      highContrastMode: createHighContrastMode(),
      i18n: ENGLISH_I18N,
      superdoc: {},
      selector: toolbarContainer,
      ...normalizeUiConfig({ ui: { toolbar: { items: { center: ['bold'] } } } }).toolbar.options,
      uiDisplayFallbackFont: 'Inter, sans-serif',
    });
    await nextTick();
    toolbar.destroy();
    expect(toolbarContainer.style.getPropertyValue('--sd-ui-font-family')).toBe(expected);
    toolbarContainer.remove();
  });
});
