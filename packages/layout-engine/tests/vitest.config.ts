import { defineConfig } from 'vite-plus';
import vue from '@vitejs/plugin-vue';
import baseConfig from '../../../vitest.baseConfig';

const includeBench = process.env.VITEST_BENCH === 'true';
const layoutArtifact = process.env.NEXT_LAYOUT_ENGINE_ARTIFACT;
const artifactResolve = {
  ...baseConfig.resolve,
  alias: [
    ...(layoutArtifact ? [{ find: /^@superdoc\/layout-engine$/, replacement: layoutArtifact }] : []),
    ...baseConfig.resolve.alias,
  ],
};

export default defineConfig({
  ...baseConfig,
  plugins: [vue()],
  ...(layoutArtifact ? { resolve: artifactResolve, environments: { ssr: { resolve: artifactResolve } } } : {}),
  test: {
    environment: process.env.VITEST_DOM || 'happy-dom',
    include: includeBench ? ['src/**/*.bench.ts'] : ['src/**/*.test.ts'],
    exclude: includeBench ? [] : ['src/**/*.bench.ts'],
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      enabled: false,
    },
  },
});
