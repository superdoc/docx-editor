import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { nodeStdlibEntriesPlugin } from './vite-plugin-node-stdlib-entries.mts';

import { version } from './package.json';
import { getAliases, getV2Resolution, postcssConfig } from './vite.config.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

const fontSystemAliases = [
  {
    find: /^@superdoc\/font-system\/bundled$/,
    replacement: path.resolve(here, '../../shared/font-system/src/bundled.ts'),
  },
  { find: /^@superdoc\/font-system$/, replacement: path.resolve(here, '../../shared/font-system/src/index.ts') },
  { find: /^@superdoc\/font-utils$/, replacement: path.resolve(here, '../../shared/font-utils/index.js') },
];

export default defineConfig(({ command }) => {
  if (command !== 'build') {
    return {
      build: { outDir: 'dist-devapp' },
      preview: { port: 9096, strictPort: true },
    };
  }

  const v2Resolution = getV2Resolution(command);
  if (v2Resolution.mode !== 'source') {
    throw new Error(
      '[devapp] the dev-app page build requires SUPERDOC_V2_RUNTIME_MODE=source ' +
        '(use `pnpm run devapp:build`). It must bundle the exact source graph dev:orbit serves; ' +
        `got mode "${v2Resolution.mode}" (${v2Resolution.reason}).`,
    );
  }

  return {
    define: {
      __APP_VERSION__: JSON.stringify(version),
      __IS_DEBUG__: true,
    },
    plugins: [nodeStdlibEntriesPlugin(), vue(), nodePolyfills()],
    resolve: {
      alias: [...fontSystemAliases, ...getAliases(command, v2Resolution)],
      dedupe: ['yjs'],
      extensions: ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'],
      conditions: v2Resolution.conditions,
      preserveSymlinks: false,
    },
    css: {
      postcss: postcssConfig,
    },
    worker: { format: 'es' },
    build: {
      outDir: 'dist-devapp',
      emptyOutDir: true,
      target: 'es2022',
      minify: 'esbuild',
      sourcemap: false,
    },
    preview: { port: 9096, strictPort: true },
  };
});
