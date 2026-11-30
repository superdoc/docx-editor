import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  root: path.dirname(fileURLToPath(import.meta.url)),
  test: {
    name: 'public-scripts',
    environment: 'node',
    include: ['__tests__/docx-privacy.test.mts'],
  },
});
