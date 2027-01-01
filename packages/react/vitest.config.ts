import { defineConfig } from 'vite-plus';
import { fileURLToPath, URL } from 'node:url';
import { frameworkTestRuntime } from '../../scripts/framework-test-runtime.mts';

export default defineConfig({
  plugins: frameworkTestRuntime(),
  resolve: {
    alias: {
      superdoc: fileURLToPath(new URL('./test/superdoc.mock.ts', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.d.ts', 'src/**/*.test.{ts,tsx}'],
    },
  },
  esbuild: {
    jsx: 'automatic',
  },
});
