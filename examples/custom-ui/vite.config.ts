import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const exampleRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  build: {
    rollupOptions: {
      input: ['index.html', 'review-grouping.html', 'contract.html'].map((page) => path.join(exampleRoot, page)),
    },
  },
  optimizeDeps: {
    exclude: ['superdoc'],
  },
});
