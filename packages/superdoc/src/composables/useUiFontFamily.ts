import { inject, type InjectionKey } from 'vue';
import { THEMED_UI_FONT_FAMILY } from '../core/theme/default-ui-font-family.js';

export const CONFIGURED_UI_FONT_FAMILY_KEY: InjectionKey<string | undefined> = Symbol('superdoc-configured-ui-font');

export function useUiFontFamily(): { uiFontFamily: string; configuredUiFontFamily: string | undefined } {
  const configuredUiFontFamily = inject(CONFIGURED_UI_FONT_FAMILY_KEY, undefined);
  return { uiFontFamily: configuredUiFontFamily ?? THEMED_UI_FONT_FAMILY, configuredUiFontFamily };
}
