import { defineConfig } from 'vite-plus';
import vue from '@vitejs/plugin-vue';
import baseConfig from '../../../vitest.baseConfig';

const includeBench = process.env.VITEST_BENCH === 'true';

export default defineConfig({
  ...baseConfig,
  plugins: [...(baseConfig.plugins ?? []), vue()],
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
