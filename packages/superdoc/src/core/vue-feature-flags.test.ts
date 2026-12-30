import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import { runBrowserProbe } from '../test-support/browser-probe-bundle.ts';
import { defineVueFeatureFlags } from './vue-feature-flags.js';

const FEATURE_FLAGS_MODULE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'vue-feature-flags.ts');

type AppFactory = 'createApp' | 'createVueApp';

const createAppProbe = (appFactory: AppFactory) => `
import { createApp, h } from 'vue';
import { createVueApp } from ${JSON.stringify(FEATURE_FLAGS_MODULE)};

export async function runProbe() {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args.map(String).join(' '));
  try {
    const app = ${appFactory}({ render: () => h('p', 'mounted') });
    const container = document.createElement('div');
    app.mount(container);
    const rendered = container.textContent;
    app.unmount();
    return {
      rendered,
      featureFlagWarnings: warnings.filter((warning) => warning.includes('Feature flag')).length,
      flags: {
        __VUE_OPTIONS_API__: globalThis.__VUE_OPTIONS_API__,
        __VUE_PROD_DEVTOOLS__: globalThis.__VUE_PROD_DEVTOOLS__,
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: globalThis.__VUE_PROD_HYDRATION_MISMATCH_DETAILS__,
      },
    };
  } finally {
    console.warn = originalWarn;
  }
}
`;

const VUE_DEFAULT_FLAGS = {
  __VUE_OPTIONS_API__: true,
  __VUE_PROD_DEVTOOLS__: false,
  __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
};

async function runInHostWithoutFlags(appFactory: AppFactory) {
  const testRunnerFlags: Array<[string, unknown]> = Object.keys(VUE_DEFAULT_FLAGS).map((flag) => [
    flag,
    Reflect.get(globalThis, flag),
  ]);
  for (const [flag] of testRunnerFlags) Reflect.deleteProperty(globalThis, flag);
  try {
    return await runBrowserProbe(createAppProbe(appFactory), { probeBuild: 'development' });
  } finally {
    for (const [flag, value] of testRunnerFlags) Reflect.set(globalThis, flag, value);
  }
}

describe('Vue feature flags', () => {
  it("createVueApp silences Vue's undefined feature flag warning in a host that did not define the flags, with Vue's own defaults", async () => {
    const withoutFlags = await runInHostWithoutFlags('createApp');
    const withFlags = await runInHostWithoutFlags('createVueApp');
    expect({ withoutFlags: withoutFlags.result, withFlags: withFlags.result }).toEqual({
      withoutFlags: { rendered: 'mounted', featureFlagWarnings: 1, flags: VUE_DEFAULT_FLAGS },
      withFlags: { rendered: 'mounted', featureFlagWarnings: 0, flags: VUE_DEFAULT_FLAGS },
    });
    expect(withFlags.addedGlobals).toEqual(withoutFlags.addedGlobals);
  });

  it('defineVueFeatureFlags keeps every flag the host already set', () => {
    const host = { __VUE_OPTIONS_API__: false, __VUE_PROD_DEVTOOLS__: true };
    defineVueFeatureFlags(host);
    expect(host).toEqual({
      __VUE_OPTIONS_API__: false,
      __VUE_PROD_DEVTOOLS__: true,
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
    });
  });
});
