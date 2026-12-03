import { computed, getCurrentInstance, type ComputedRef } from 'vue';
import { isPlainObject } from '../helpers/object-guards.js';
import { DEFAULT_UI_FONT_FAMILY } from '../core/theme/default-ui-font-family.js';

function configuredUiFontFamily(proxy: object | null | undefined): unknown {
  const superdoc: unknown = proxy ? Reflect.get(proxy, '$superdoc') : undefined;
  const config = isPlainObject(superdoc) ? superdoc.config : undefined;
  return isPlainObject(config) ? config.uiDisplayFallbackFont : undefined;
}

export function useUiFontFamily(): { uiFontFamily: ComputedRef<string> } {
  const instance = getCurrentInstance();

  const uiFontFamily = computed(() => {
    const configured = configuredUiFontFamily(instance?.proxy);

    if (typeof configured === 'string' && configured.trim()) {
      return configured.trim();
    }

    return DEFAULT_UI_FONT_FAMILY;
  });

  return {
    uiFontFamily,
  };
}
