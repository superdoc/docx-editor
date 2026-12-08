import { createApp } from 'vue';

const VUE_FEATURE_FLAG_DEFAULTS = {
  __VUE_OPTIONS_API__: true,
  __VUE_PROD_DEVTOOLS__: false,
  __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
};

const isCdnBuildWithCompiledFlags = (): boolean =>
  typeof __SUPERDOC_BUILD__ !== 'undefined' && __SUPERDOC_BUILD__ === 'cdn-iife';

export function defineVueFeatureFlags(globalObject: object = globalThis): void {
  if (isCdnBuildWithCompiledFlags()) return;
  for (const [flag, defaultValue] of Object.entries(VUE_FEATURE_FLAG_DEFAULTS)) {
    if (Reflect.get(globalObject, flag) === undefined) Reflect.set(globalObject, flag, defaultValue);
  }
}

export const createVueApp: typeof createApp = (rootComponent, rootProps) => {
  defineVueFeatureFlags();
  return createApp(rootComponent, rootProps);
};
