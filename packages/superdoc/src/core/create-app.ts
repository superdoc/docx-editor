import type { App as VueApp, Component } from 'vue';
import { createPinia, type Pinia } from 'pinia';

import { vClickOutside } from '@superdoc/common';
import { useSuperdocStore } from '../stores/superdoc-store';
import { useCommentsStore } from '../stores/comments-store';
import App from '../SuperDoc.vue';
import { HIGH_CONTRAST_MODE_KEY, type HighContrastMode } from '../composables/use-high-contrast-mode';
import { SUPERDOC_I18N_KEY } from '../composables/use-superdoc-i18n.js';
import type { SuperDocI18n } from './i18n/create-i18n.js';
import { createVueApp } from './vue-feature-flags.js';

interface SuperdocVueAppOptions {
  highContrastMode: HighContrastMode;
  i18n: SuperDocI18n;
}

interface SuperdocVueAppRefs {
  app: VueApp;
  pinia: Pinia;
  superdocStore: ReturnType<typeof useSuperdocStore>;
  commentsStore: ReturnType<typeof useCommentsStore>;
}

export const createSuperdocVueApp = ({ highContrastMode, i18n }: SuperdocVueAppOptions): SuperdocVueAppRefs => {
  const app = createVueApp(App as Component);
  const pinia = createPinia();
  app.use(pinia);
  app.directive('click-outside', vClickOutside);

  const superdocStore = useSuperdocStore();
  const commentsStore = useCommentsStore();
  app.provide(HIGH_CONTRAST_MODE_KEY, highContrastMode);
  app.provide(SUPERDOC_I18N_KEY, i18n);

  return { app, pinia, superdocStore, commentsStore };
};
