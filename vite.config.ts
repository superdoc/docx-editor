import { defineConfig } from 'vite-plus';
import type { OxlintOverride } from 'vite-plus/lint';

const snippetsKeepOnContentControlClickUntilTheDocsEmbedRuntimeHasUiContentControlsOnClick: OxlintOverride = {
  files: [
    'apps/docs/snippets/editor/built-in-content-controls.ts',
    'apps/docs/snippets/editor/react-built-in-content-controls.tsx',
  ],
  rules: {
    'typescript/no-deprecated': [
      'error',
      {
        allow: [
          { from: 'file', name: 'onContentControlClick', path: '../../packages/superdoc/src/core/types/index.ts' },
        ],
      },
    ],
  },
};

const docsTestsEvaluateSnippetTextUntilTheyImportSnippets: OxlintOverride = {
  files: ['apps/docs/tests/content.test.mts', 'apps/docs/tests/snippet-recovery.test.mts'],
  rules: { 'typescript/no-implied-eval': 'off' },
};

export default defineConfig({
  fmt: {
    printWidth: 120,
    tabWidth: 2,
    useTabs: false,
    semi: true,
    singleQuote: true,
    jsxSingleQuote: true,
    trailingComma: 'all',
    bracketSameLine: false,
    sortPackageJson: false,
    ignorePatterns: [
      '**/*.md',
      '**/*.mjs',
      '**/*.cjs',
      '**/*.yml',
      '**/*.yaml',
      '**/*.toml',
      '**/*.html',
      '**/*.json5',
      'examples/**',
      'public/**',
      'dist/**',
      '**/dist/**',
      '**/node_modules/**',
      'docs/.vitepress/cache/**',
      'docs/.vitepress/dist/**',
      'vite.config.js',
      'packages/superdoc/src/components/PdfViewer/worker.js',
      'packages/superdoc/src/components/PdfViewer/helpers/pdfjs-worker.js',
      '**/data/**',
      'apps/mcp/src/generated/**',
      'apps/docs/generated/**',
      'apps/docs/content/docs/document-api/reference/**',
      'apps/docs/public/reference/**',
      'packages/sdk/langs/browser/src/intent-dispatch.ts',
      'tests/consumer-typecheck/tsconfig.matrix.json',
      'packages/sdk/langs/node/src/embedded-prompts.generated.ts',
      'packages/sdk/codegen/src/node22-core-characters.json',
      'packages/sdk/langs/rust/assets/action-policy.json',
    ],
  },
  lint: {
    jsPlugins: [{ name: 'superdoc', specifier: './scripts/oxlint/superdoc-plugin.mts' }],
    categories: { correctness: 'error' },
    rules: {
      'superdoc/disable-directive-reason': 'error',
      'superdoc/no-local-object-guard': 'error',
      'typescript/ban-ts-comment': ['error', { 'ts-expect-error': true, 'ts-ignore': true, 'ts-nocheck': true }],
      'superdoc/no-ts-comment-in-js': 'error',
      'typescript/no-explicit-any': 'error',
      'typescript/no-floating-promises': [
        'error',
        {
          allowForKnownSafeCalls: [
            { from: 'package', package: 'node:test', name: ['test', 'it', 'describe', 'suite'] },
          ],
        },
      ],
      'typescript/unbound-method': 'off',
      'typescript/no-redundant-type-constituents': 'off',
      'typescript/no-base-to-string': 'off',
      'typescript/restrict-template-expressions': 'off',
      'typescript/await-thenable': 'off',
      'typescript/require-array-sort-compare': 'off',
      'typescript/no-duplicate-type-constituents': 'off',
      'typescript/no-misused-spread': 'off',
      'typescript/no-useless-default-assignment': 'off',
      'unicorn/no-new-array': 'off',
      'no-control-regex': 'off',
      'unicorn/no-useless-spread': 'off',
    },
    overrides: [
      {
        files: ['packages/document-api/src/contract/schemas.ts'],
        rules: { 'unicorn/no-thenable': 'off' },
      },
      {
        files: [
          'packages/superdoc/src/helpers/object-guards.test.ts',
          'packages/superdoc/src/helpers/interaction-trace.test.ts',
          'packages/superdoc/src/stores/helpers/pending-selection-snapshot.test.ts',
        ],
        rules: { 'unicorn/no-thenable': 'off' },
      },
      {
        files: ['apps/docs/snippets/**', 'examples/**'],
        rules: { 'typescript/no-deprecated': 'error' },
      },
      {
        files: ['packages/superdoc/src/**/*.test.*'],
        rules: {
          'superdoc/no-hand-copied-output': 'error',
          'superdoc/no-piece-by-piece-output': 'error',
          'superdoc/no-source-text-assertions': 'error',
        },
      },
      {
        files: [
          'packages/superdoc/src/components/CommentsLayer/CommentDialog.test.ts',
          'packages/superdoc/src/components/CommentsLayer/CommentInput.test.ts',
          'packages/superdoc/src/core/config/ui-config-wiring.test.ts',
          'packages/superdoc/src/core/v2-integration/internal-vue-runtime-exports.test.ts',
          'packages/superdoc/src/core/v2-integration/reopen-cross-surface-coherence.test.ts',
          'packages/superdoc/src/core/v2-integration/v2-review-window-route.test.ts',
        ],
        rules: { 'superdoc/no-source-text-assertions': 'off' },
      },
      {
        files: [
          'packages/superdoc/src/components/CommentsLayer/CommentDialog.test.ts',
          'packages/superdoc/src/core/config/ui-config-wiring.test.ts',
          'packages/superdoc/src/core/v2-integration/v2-review-window-route.test.ts',
        ],
        rules: { 'superdoc/no-piece-by-piece-output': 'off' },
      },
      snippetsKeepOnContentControlClickUntilTheDocsEmbedRuntimeHasUiContentControlsOnClick,
      docsTestsEvaluateSnippetTextUntilTheyImportSnippets,
      {
        files: ['**/*.test.*', '**/*.typecheck.ts'],
        rules: {
          'typescript/ban-ts-comment': [
            'error',
            {
              'ts-expect-error': 'allow-with-description',
              'ts-ignore': true,
              'ts-nocheck': true,
              minimumDescriptionLength: 10,
            },
          ],
        },
      },
    ],
    ignorePatterns: [
      '**/*.vue',
      '**/dist/**',
      '**/dist-types/**',
      '**/pdfjs.js',
      '**/worker.js',
      '**/pdfjs-worker.js',
      '**/*.min.js',
      '**/vendor/**',
      '**/lib/**/*.umd.js',
      'packages/preset-geometry/**',
      '**/src/**/*.d.ts',
      '**/*.test.*',
      '**/*.spec.*',
      '**/tests/**',
      '**/test/**',
      '**/__tests__/**',
      '!apps/docs/**/*.test.*',
      '!apps/docs/tests/**',
      '!apps/docs/collaboration-server/tests/**',
      'apps/docs/generated/**',
      'apps/docs/.source/**',
      'apps/docs/.next/**',
      'apps/docs/out/**',
      'apps/docs/public/**',
      'apps/docs/**/.wrangler/**',
      'apps/docs/next-env.d.ts',
      'examples/**',
      '**/examples/**',
      '!examples/**/*.{ts,tsx}',
      'examples/**/{node_modules,dist,test,tests}/**',
      'examples/**/*.{config,test,spec}.*',
      'examples/**/*.d.ts',
      'e2e-tests/**',
      '!packages/superdoc/src/**/*.vue',
      '!packages/superdoc/src/**/*.test.*',
    ],
    options: { reportUnusedDisableDirectives: 'error', typeAware: true },
  },
  staged: {
    '*.{js,jsx,ts,tsx,mts,cts}': 'vp check --fix',
    '*.{css,scss,json,jsonc,vue}': 'vp fmt --no-error-on-unmatched-pattern',
  },
});
