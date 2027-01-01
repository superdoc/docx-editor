import path from 'path';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import dts from 'vite-plugin-dts';
import sirv from 'sirv';
import { defineConfig, esmExternalRequirePlugin } from 'vite-plus';
import { configDefaults } from 'vite-plus';
import { fileURLToPath, URL } from 'node:url';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import vue from '@vitejs/plugin-vue';
import postcssNested from 'postcss-nested';
import type { PluginOption, UserConfig, ViteDevServer } from 'vite-plus';
import layeredCssPlugin from './vite-plugin-layered-css.mts';
import { preserveV2WorkerAssetPlugin } from './vite-plugin-v2-worker-asset.mts';
import { bundleInventoryPlugin } from './vite-plugin-bundle-inventory.mts';
import { englishCatalogPlugin } from './scripts/english-catalog.ts';
import { migrationCatalogPlugin } from './scripts/migration-catalog.ts';
import { uiStrings } from '../../shared/common/ui-strings/index.ts';
import { devNodeGlobalsPlugin } from './vite-plugin-node-polyfills-dev.mts';
import { nodeStdlibEntriesPlugin } from './vite-plugin-node-stdlib-entries.mts';
import { vueDevtoolsApiStubAlias } from './vite.vue-devtools-api-stub.mts';

import { version } from './package.json';
import sourceResolve from '../../vite.sourceResolve';
import { typeSurface } from './scripts/type-surface.config.mts';
import {
  headlessImportGuardPlugin,
  resolveEnginePackageRoot,
  resolveSuperDocV2RuntimeMode,
  type V2RuntimeAlias,
  type V2RuntimeResolution,
} from './vite.v2-runtime-mode.mts';

export const postcssConfig = { plugins: [postcssNested] };

type NpmFormat = 'es' | 'cjs';

function isNpmFormat(value: string): value is NpmFormat {
  return value === 'es' || value === 'cjs';
}

function readNpmFormatPass(value: string | undefined): NpmFormat | null {
  if (value === undefined) return null;
  if (!isNpmFormat(value)) {
    throw new Error(`SUPERDOC_NPM_FORMAT must be es or cjs, got ${value}`);
  }
  return value;
}

function stripQuery(id: string): string {
  const queryIndex = id.indexOf('?');
  return queryIndex === -1 ? id : id.slice(0, queryIndex);
}

const pdfRuntimeImport = 'superdoc-pdfjs-runtime/build/pdf.mjs';
const pdfWorkerSpecifier = 'superdoc-pdfjs-runtime/build/pdf.worker.min.mjs';
const pdfWorkerUrlImport = `${pdfWorkerSpecifier}?url`;

interface AssetEmitContext {
  emitFile(file: { type: 'asset'; fileName: string; source: string | Uint8Array }): string;
}

function bundledPdfAssets(urlDirectory: string) {
  const runtimePath = fileURLToPath(import.meta.resolve('superdoc-pdfjs-runtime/build/pdf.min.mjs'));
  const workerPath = fileURLToPath(import.meta.resolve(pdfWorkerSpecifier));
  const runtime = readFileSync(runtimePath);
  const runtimeFile = `pdf-runtime-${createHash('sha256').update(runtime).digest('hex').slice(0, 12)}.mjs`;
  const worker = readFileSync(workerPath);
  const hash = createHash('sha256').update(worker).digest('hex').slice(0, 12);
  const workerFile = `pdf.worker-${hash}.mjs`;
  const inlineWorkerFile = `pdf-worker-inline-${hash}.mjs`;
  const esmUrlFile = `pdf-worker-url-${hash}.mjs`;
  const inventoryPath = (file: string) => path.posix.join('chunks', urlDirectory, file);

  return {
    paths: {
      [pdfRuntimeImport]: `${urlDirectory}${runtimeFile}`,
      [pdfWorkerUrlImport]: `${urlDirectory}${esmUrlFile}`,
    },
    assets: [
      { fileName: inventoryPath(runtimeFile), moduleIds: [runtimePath], imports: [] },
      { fileName: inventoryPath(workerFile), moduleIds: [workerPath], imports: [] },
      { fileName: inventoryPath(inlineWorkerFile), moduleIds: [workerPath], imports: [] },
    ],
    plugin: {
      name: 'superdoc-bundled-pdf-assets',
      generateBundle(this: AssetEmitContext) {
        this.emitFile({ type: 'asset', fileName: `chunks/${runtimeFile}`, source: runtime });
        this.emitFile({
          type: 'asset',
          fileName: 'pdfjs-LICENSE.txt',
          source: readFileSync(fileURLToPath(import.meta.resolve('superdoc-pdfjs-runtime/LICENSE'))),
        });
        this.emitFile({ type: 'asset', fileName: `chunks/${workerFile}`, source: worker });
        this.emitFile({
          type: 'asset',
          fileName: `chunks/${inlineWorkerFile}`,
          source: `export default ${JSON.stringify(worker.toString('utf8'))};\n`,
        });
        this.emitFile({
          type: 'asset',
          fileName: `chunks/${esmUrlFile}`,
          source: `export default new URL(${JSON.stringify(`./${workerFile}`)}, import.meta.url).href;\nexport const loadInlineWorkerSource = () => import(${JSON.stringify(`./${inlineWorkerFile}`)}).then((module) => module.default);\n`,
        });
      },
    },
  };
}

type NpmEntry = 'url';

function readNpmEntryPass(value: string | undefined, format: NpmFormat | null): NpmEntry | null {
  if (value === undefined) return null;
  if (value !== 'url') throw new Error(`SUPERDOC_NPM_ENTRY must be url, got ${value}`);
  if (format !== 'es') throw new Error('the superdoc/url entry is built only as an ES module');
  return value;
}

const bundledEngineImport = "import('@superdoc/docx-engine')";
const urlEngineImport = "import('@superdoc/docx-engine/url').then((engine) => engine.loadDocxEngine())";

function urlEngineEntryPlugin(): PluginOption {
  const rootEntry = path.resolve(__dirname, 'src/public/index.ts');
  return {
    name: 'superdoc-url-engine-entry',
    enforce: 'pre',
    transform(code: string, id: string) {
      if (stripQuery(id) !== rootEntry) return null;
      const parts = code.split(bundledEngineImport);
      if (parts.length !== 2) {
        throw new Error(`superdoc/url expects src/public/index.ts to contain ${bundledEngineImport} exactly once`);
      }
      return { code: parts.join(urlEngineImport), map: null };
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const [fileName, output] of Object.entries(bundle)) {
          if (output.type === 'asset' && fileName.endsWith('.css')) delete bundle[fileName];
        }
      },
    },
  };
}

const nodePolyfillShimAliases = ['buffer', 'global', 'process'].map((name) => ({
  find: `vite-plugin-node-polyfills/shims/${name}`,
  replacement: fileURLToPath(import.meta.resolve(`vite-plugin-node-polyfills/shims/${name}`)),
}));

function resolveV2DistRelativeImportsPlugin(v2DistRoot: string): PluginOption {
  const isRelativeImport = (specifier: string): boolean => specifier.startsWith('./') || specifier.startsWith('../');
  const normalizeId = (id: string): string => {
    let clean = stripQuery(id);
    if (clean.startsWith('\0')) clean = clean.slice(1);
    if (clean.startsWith('file://')) clean = fileURLToPath(clean);
    return path.isAbsolute(clean) ? clean : path.resolve(__dirname, clean);
  };

  return {
    name: 'superdoc-resolve-v2-dist-relative-imports',
    enforce: 'pre',
    resolveId(source: string, importer: string | undefined) {
      if (!importer || !isRelativeImport(source)) return null;
      const importerPath = normalizeId(importer);
      if (!importerPath.startsWith(`${v2DistRoot}${path.sep}`)) return null;

      const resolved = path.resolve(path.dirname(importerPath), source);
      if (existsSync(resolved)) return { id: resolved };
      if (existsSync(`${resolved}.js`)) return { id: `${resolved}.js` };
      return null;
    },
  };
}

const superdocSrcAliases = ['components', 'composables', 'core', 'helpers', 'stores', 'public'];

const V2_ROOT = resolveEnginePackageRoot(import.meta.url);
const LAYOUT_ENGINE_ROOT = path.resolve(__dirname, '../layout-engine');

let loggedV2Mode = false;
export const getV2Resolution = (command: 'build' | 'serve'): V2RuntimeResolution => {
  const resolution = resolveSuperDocV2RuntimeMode({
    command,
    env: process.env,
    packageRoot: __dirname,
    v2Root: V2_ROOT,
    layoutEngineRoot: LAYOUT_ENGINE_ROOT,
  });
  if (!loggedV2Mode) {
    console.log(`[superdoc] v2 runtime mode: ${resolution.mode} - ${resolution.reason}`);
    loggedV2Mode = true;
  }
  return resolution;
};

export const getAliases = (command: 'build' | 'serve', v2Resolution = getV2Resolution(command)): V2RuntimeAlias[] => {
  const aliases: V2RuntimeAlias[] = [
    ...v2Resolution.aliases,
    ...(command === 'build' ? [vueDevtoolsApiStubAlias] : []),
    ...nodePolyfillShimAliases,

    { find: '@stores', replacement: fileURLToPath(new URL('./src/stores', import.meta.url)) },

    ...superdocSrcAliases.map((name) => ({
      find: `@superdoc/${name}`,
      replacement: path.resolve(__dirname, `./src/${name}`),
    })),
    ...sourceResolve.alias,
  ];

  return aliases;
};

export default defineConfig(({ mode, command }): UserConfig => {
  const v2Resolution = getV2Resolution(command);
  const internalEsOnly = process.env.SUPERDOC_INTERNAL_ES_ONLY === '1';
  if (internalEsOnly && (v2Resolution.mode !== 'source' || process.env.SUPERDOC_RELEASE_CANONICAL_REQUIRED === '1')) {
    throw new Error('internal ES-only output requires Orbit source mode and cannot be used for publication');
  }
  const npmOutDir = process.env.SUPERDOC_PUBLIC_NPM_OUT_DIR
    ? path.resolve(process.env.SUPERDOC_PUBLIC_NPM_OUT_DIR)
    : path.resolve(__dirname, 'dist');
  const engineDistRoot =
    v2Resolution.engineInput?.contract === 'prepared'
      ? v2Resolution.engineInput.surfaceRoots.dist
      : path.resolve(V2_ROOT, 'dist');
  const npmFormatPass = readNpmFormatPass(process.env.SUPERDOC_NPM_FORMAT);
  const npmEntryPass = readNpmEntryPass(process.env.SUPERDOC_NPM_ENTRY, npmFormatPass);
  if (npmEntryPass && v2Resolution.mode !== 'package') throw new Error('the superdoc/url entry requires package mode');
  const npmFormats: NpmFormat[] = npmFormatPass ? [npmFormatPass] : internalEsOnly ? ['es'] : ['es', 'cjs'];
  const importsKonvaDependency = !npmFormats.includes('cjs');
  const skipDts =
    internalEsOnly || npmFormatPass === 'cjs' || npmEntryPass !== null || process.env.SUPERDOC_SKIP_DTS === '1';
  const pdfAssets = command === 'build' ? bundledPdfAssets(npmEntryPass === 'url' ? '../../chunks/' : './') : null;
  const plugins: PluginOption[] = [
    {
      name: 'superdoc-interaction-compile-hints',
      apply: 'serve',
      enforce: 'post',
      transform(code: string, id: string) {
        const file = stripQuery(id);
        if (
          v2Resolution.mode !== 'source' ||
          !/\.[cm]?[jt]s$/.test(file) ||
          !(file.includes('/superdoc/v2/') || file.includes('/packages/layout-engine/'))
        )
          return null;
        return { code: '//# allFunctionsCalledOnLoad\n' + code, map: null };
      },
    },
    {
      name: 'superdoc-vue-entry-bindings',
      enforce: 'pre',
      resolveId(source: string) {
        if (command === 'build' && v2Resolution.mode === 'package' && source === 'vue') {
          return path.resolve(__dirname, 'src/core/v2-integration/internal-vue-runtime.ts');
        }
        return null;
      },
      transform(code: string, id: string) {
        if (command !== 'build' || v2Resolution.mode !== 'package') return null;
        const file = stripQuery(id);
        const entries = [
          path.resolve(__dirname, 'src/public/ui/vue.ts'),
          path.resolve(__dirname, 'src/core/v2-integration/browser-peer-runtime.ts'),
        ];
        if (!entries.includes(file)) return null;
        return { code: code.replace(/from (['"])vue\1/g, "from 'superdoc-entry-vue'"), map: null };
      },
    },
    headlessImportGuardPlugin(v2Resolution.mode),
    resolveV2DistRelativeImportsPlugin(engineDistRoot),
    npmEntryPass === 'url' && urlEngineEntryPlugin(),
    nodeStdlibEntriesPlugin(),
    vue(),
    npmEntryPass !== 'url' && layeredCssPlugin(),
    internalEsOnly && {
      name: 'superdoc-internal-review-worker',
      transform(code: string, id: string) {
        if (id !== path.resolve(__dirname, 'src/public/index.ts')) return null;
        const worker = path.resolve(V2_ROOT, 'packages/review-index/src/worker/review-index-worker-entry.ts');
        return { code: `${code}\nimport ${JSON.stringify(worker + '?worker&url')};\n`, map: null };
      },
    },
    preserveV2WorkerAssetPlugin(),
    npmEntryPass !== 'url' && pdfAssets?.plugin,
    command === 'build' && esmExternalRequirePlugin({ external: ['react'] }),
    !internalEsOnly &&
      npmEntryPass !== 'url' && {
        name: 'superdoc-react-shim-license',
        apply: 'build',
        generateBundle(this: AssetEmitContext) {
          this.emitFile({
            type: 'asset',
            fileName: 'use-sync-external-store-LICENSE.txt',
            source: readFileSync(new URL('./LICENSE', import.meta.resolve('use-sync-external-store/package.json'))),
          });
        },
      },
    npmEntryPass !== 'url' && englishCatalogPlugin(uiStrings),
    npmEntryPass !== 'url' && migrationCatalogPlugin(version),
    bundleInventoryPlugin(npmEntryPass === 'url' ? 'npm-url' : 'npm', { assets: pdfAssets?.assets }),
    !skipDts &&
      dts({
        include: ['src/**/*', '../document-api/src/**/*', ...typeSurface.relocations.flatMap((r) => r.viteIncludes)],
        exclude: [
          'src/helpers/bundled-pdfjs.ts',
          'src/dev/**',
          'src/test-support/**',
          'src/components/SuperToolbar/**',
        ],
        outDir: npmOutDir,
        logLevel: 'silent',
      }),
    {
      name: 'serve-dist-for-docs',
      configureServer(server: ViteDevServer) {
        server.middlewares.use(
          '/dist',
          sirv(path.resolve(__dirname, 'dist'), {
            dev: true,
            setHeaders(res) {
              res.setHeader('Access-Control-Allow-Origin', '*');
            },
          }),
        );
      },
    },
  ].filter(Boolean);
  if (mode !== 'test') plugins.push(nodePolyfills());
  const isDev = command === 'serve';
  const privateShell = path.resolve(__dirname, 'private-shell');
  const v2FsAllow = v2Resolution.mode === 'source' ? [V2_ROOT, privateShell] : [engineDistRoot];

  const projectLabel = '🦋 @superdoc';

  return {
    define: {
      __APP_VERSION__: JSON.stringify(version),
      __IS_DEBUG__: true,
    },
    plugins,
    worker: {
      plugins: () => (v2Resolution.mode === 'source' ? [devNodeGlobalsPlugin({ apply: 'build' })] : []),
    },
    test: {
      name: projectLabel,
      globals: true,
      environment: process.env.VITEST_DOM || 'happy-dom',
      restoreMocks: true,
      retry: 2,
      testTimeout: 20000,
      hookTimeout: 10000,
      include: [
        ...configDefaults.include,
        ...(v2Resolution.mode === 'source' ? [path.join(privateShell, '**/*.internal-test.ts')] : []),
      ],
      exclude: [...configDefaults.exclude, '**/*.spec.js', 'tests/cdn-smoke/**'],
      coverage: {
        provider: 'v8',
        reporter: ['text-summary', 'lcov'],
        include: ['src/**'],
        exclude: ['src/dev/**', 'src/main.ts', 'src/core/types/**', '**/types.js'],
      },
    },
    build: {
      outDir: npmEntryPass === 'url' ? path.join(npmOutDir, 'url') : npmOutDir,
      emptyOutDir: npmFormatPass !== 'cjs',
      target: 'es2022',
      cssCodeSplit: false,
      lib: {
        entry: 'src/public/index.ts',
        name: 'SuperDoc',
        cssFileName: 'style',
      },
      minify: false,
      cssMinify: true,
      reportCompressedSize: process.env.SUPERDOC_EVAL_FAST_BUILD !== '1',
      sourcemap: false,
      rollupOptions: {
        experimental: v2Resolution.mode === 'package' ? { attachDebugInfo: 'none' } : undefined,
        input:
          internalEsOnly || npmEntryPass === 'url'
            ? { superdoc: 'src/public/index.ts' }
            : {
                superdoc: 'src/public/index.ts',
                'public/ui': 'src/public/ui.ts',
                'public/ui-react': 'src/public/ui-react.ts',
                'public/ui-vue': 'src/public/ui-vue.ts',
                'public/collaboration-worker': 'src/public/collaboration-worker.ts',
                'public/collaboration': 'src/public/collaboration.ts',
              },
        external: (id) => {
          if (id === 'superdoc-entry-vue' || (pdfAssets && id === pdfWorkerUrlImport)) return true;
          if (id === 'vue' && v2Resolution.mode === 'source') return true;
          return [
            ...(v2Resolution.mode === 'package' ? [/^@superdoc\/docx-engine(?:\/.*)?$/] : []),
            'yjs',
            'fflate',
            ...(importsKonvaDependency ? [/^konva(?:\/.*)?$/] : []),
            'pdfjs-dist',
            'pdfjs-dist/build/pdf.mjs',
            'pdfjs-dist/legacy/build/pdf.mjs',
            'pdfjs-dist/web/pdf_viewer.mjs',
            pdfRuntimeImport,
            'react/jsx-runtime',
            'y-protocols',
            'y-protocols/awareness',
            'y-protocols/awareness.js',
            'lib0',
            '@liveblocks/client',
            '@liveblocks/yjs',
          ].some((entry) => (typeof entry === 'string' ? id === entry : entry.test(id)));
        },
        output: npmFormats.map((format) => ({
          format,
          ...(v2Resolution.mode === 'package' ? { comments: { legal: true, annotation: true, jsdoc: false } } : {}),
          paths: {
            'superdoc-entry-vue': 'vue',
            ...pdfAssets?.paths,
          },
          entryFileNames: format === 'es' ? '[name].es.js' : '[name].cjs',
          chunkFileNames: format === 'es' ? 'chunks/[name]-[hash].es.js' : 'chunks/[name]-[hash].cjs',
          manualChunks(id) {
            if (id.includes('/node_modules/vue/')) return 'vue';
            if (id.includes('/node_modules/eventemitter3/')) return 'eventemitter3';
            if (id.includes('/node_modules/xml-js/')) return 'xml-js';
            if (id.includes('blank.docx')) return 'blank-docx';
          },
        })),
      },
    },
    optimizeDeps: {
      include: ['yjs', '@hocuspocus/provider'],
      rollupOptions: {
        plugins: [nodeStdlibEntriesPlugin()],
      },
    },
    resolve: {
      alias: [
        ...(process.env.VITEST || isDev
          ? [
              {
                find: /^@superdoc\/font-system\/bundled$/,
                replacement: path.resolve(__dirname, '../../shared/font-system/src/bundled.ts'),
              },
              {
                find: /^@superdoc\/font-system$/,
                replacement: path.resolve(__dirname, '../../shared/font-system/src/index.ts'),
              },
            ]
          : []),
        ...getAliases(command, v2Resolution),
      ],
      dedupe: [
        'yjs',
        ...(mode === 'test' && v2Resolution.mode === 'source'
          ? ['@vue/test-utils', 'pinia', 'vue', 'eventemitter3']
          : []),
      ],
      extensions: ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'],
      conditions: v2Resolution.conditions,
      preserveSymlinks: false,
    },
    css: {
      postcss: postcssConfig,
    },
    server: {
      port: 9094,
      host: '0.0.0.0',
      fs: {
        allow: [path.resolve(__dirname, '../layout-engine'), ...v2FsAllow, '../', '../../'],
      },
    },
  };
});
