import { describe, expect, it } from 'vite-plus/test';
import { runBrowserProbe, type ProbeBuild } from './src/test-support/browser-probe-bundle.ts';
import { vueDevtoolsApiStubAlias } from './vite.vue-devtools-api-stub.mts';

const PINIA_PROBE = `
import { computed, createApp, nextTick, ref } from 'vue';
import { createPinia, defineStore, disposePinia, storeToRefs } from 'pinia';

export async function runProbe() {
  const useCounterStore = defineStore('counter', () => {
    const count = ref(1);
    const doubled = computed(() => count.value * 2);
    const increment = () => {
      count.value += 1;
    };
    return { count, doubled, increment };
  });
  const app = createApp({ render: () => null });
  const pinia = createPinia();
  app.use(pinia);
  const store = useCounterStore(pinia);
  const { count, doubled } = storeToRefs(store);
  store.increment();
  const afterAction = { count: count.value, doubled: doubled.value };
  store.$patch({ count: 10 });
  await nextTick();
  const afterPatch = { count: count.value, doubled: doubled.value };
  disposePinia(pinia);
  return { afterAction, afterPatch, stateAfterDispose: pinia.state.value };
}
`;

const VUE_ONLY_PROBE = `
import { createApp } from 'vue';

export async function runProbe() {
  createApp({ render: () => null });
  return null;
}
`;

const PROBE_BUILDS: ProbeBuild[] = ['development', 'library'];

describe('the @vue/devtools-api build stub', () => {
  it.each(PROBE_BUILDS)(
    'keeps Pinia stores working in a %s build without bundling devtools or adding globals beyond Vue',
    async (probeBuild) => {
      const options = { probeBuild, aliases: [vueDevtoolsApiStubAlias] };
      const vueOnly = await runBrowserProbe(VUE_ONLY_PROBE, options);
      const withPinia = await runBrowserProbe(PINIA_PROBE, options);
      expect(withPinia).toEqual({
        bundledPackages: [...vueOnly.bundledPackages, 'pinia'].sort(),
        result: {
          afterAction: { count: 2, doubled: 4 },
          afterPatch: { count: 10, doubled: 20 },
          stateAfterDispose: {},
        },
        addedGlobals: vueOnly.addedGlobals,
      });
    },
  );
});
