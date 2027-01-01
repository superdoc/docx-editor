import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';
import { frameworkTestRuntime } from '../../scripts/framework-test-runtime.mts';

export default defineConfig({
  plugins: frameworkTestRuntime(),
  resolve: {
    alias: {
      superdoc: fileURLToPath(new URL('./test/superdoc.mock.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'happy-dom',
  },
});
