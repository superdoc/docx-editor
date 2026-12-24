import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick, type App } from 'vue';
import { createHighContrastMode, useHighContrastMode } from '../composables/use-high-contrast-mode.js';
import { createSuperdocVueApp } from './create-app.js';
import { loadSuperDocI18n, ENGLISH_I18N } from './i18n/create-i18n.js';
import { useSuperDocI18n } from '../composables/use-superdoc-i18n.js';

vi.mock('../SuperDoc.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      setup() {
        const { isHighContrastMode } = useHighContrastMode();
        const { t } = useSuperDocI18n();
        return () => h('span', { title: t('toolbar.bold') }, isHighContrastMode.value ? 'high contrast' : 'standard');
      },
    }),
  };
});

let app: App | null = null;
afterEach(() => {
  app?.unmount();
  app = null;
});

describe('createSuperdocVueApp provides', () => {
  it('gives the SuperDoc component the high-contrast state it was created with', async () => {
    const highContrastMode = createHighContrastMode();
    const element = document.createElement('div');
    app = createSuperdocVueApp({ highContrastMode, i18n: ENGLISH_I18N }).app;
    app.mount(element);
    expect(element.textContent).toBe('standard');

    highContrastMode.setHighContrastMode(true);
    await nextTick();
    expect(element.textContent).toBe('high contrast');
  });

  it('gives the SuperDoc component the i18n it was created with', async () => {
    const element = document.createElement('div');
    app = createSuperdocVueApp({
      highContrastMode: createHighContrastMode(),
      i18n: await loadSuperDocI18n({ locale: 'pt-BR' }),
    }).app;
    app.mount(element);
    expect(element.querySelector('span')?.title).toBe('Negrito');
  });
});
