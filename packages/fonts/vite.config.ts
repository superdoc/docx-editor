import { defineConfig } from 'vite-plus';

export default defineConfig({
  build: {
    target: 'es2020',
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: 'src/cdn-entry.ts',
      formats: ['iife'],
      name: 'SuperDocFonts',
      fileName: () => 'superdoc-fonts.min.js',
    },
    minify: 'esbuild',
    sourcemap: true,
  },
});
