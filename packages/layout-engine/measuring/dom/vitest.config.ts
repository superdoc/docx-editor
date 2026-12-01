import { defineConfig } from 'vite-plus';
import baseConfig from '../../../../vitest.baseConfig';

export default defineConfig({
  ...baseConfig,
  test: {
    environment: process.env.VITEST_DOM || 'happy-dom',
    include: ['src/**/*.test.ts'],
    setupFiles: ['./vitest.setup.ts'],
  },
});
