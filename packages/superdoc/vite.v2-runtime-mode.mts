import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import {
  ENGINE_EXPECTED_RECEIPT_DIGEST_ENV,
  observeEngineInputIdentity,
  readDeclaredEngineVersion,
  resolveEngineInputContract,
  verifyInstalledEngine,
  verifyPreparedEngine,
} from '../../scripts/engine-prepared-input.mts';
import { isObjectRecord } from './src/helpers/object-guards.ts';

export const PACKAGE_MODE = 'package';
export const SOURCE_MODE = 'source';

export type V2RuntimeMode = typeof PACKAGE_MODE | typeof SOURCE_MODE;

export interface V2RuntimeAlias {
  find: string | RegExp;
  replacement: string;
}

export type V2RuntimeEngineInput =
  | {
      contract: 'prepared';
      engineVersion: string;
      receiptDigest: string;
      surfaceRoots: { dist: string };
    }
  | { contract: 'installed'; engineVersion: string; engineRoot: string };

export interface V2RuntimeResolution {
  mode: V2RuntimeMode;
  reason: string;
  aliases: V2RuntimeAlias[];
  conditions: string[];
  engineInput?: V2RuntimeEngineInput;
}

export interface V2RuntimeModeParams {
  command: 'build' | 'serve';
  env?: NodeJS.ProcessEnv;
  packageRoot: string;
  v2Root: string;
  layoutEngineRoot: string;
}

function isV2RuntimeMode(value: string): value is V2RuntimeMode {
  return value === PACKAGE_MODE || value === SOURCE_MODE;
}

function readRequestedMode(env: NodeJS.ProcessEnv): V2RuntimeMode | undefined {
  const requested = env.SUPERDOC_V2_RUNTIME_MODE;
  if (!requested) return undefined;
  if (!isV2RuntimeMode(requested)) {
    throw new Error(
      `[v2-runtime-mode] invalid SUPERDOC_V2_RUNTIME_MODE="${requested}"; expected "package" or "source".`,
    );
  }
  return requested;
}

function preparedDistRoot(surfaces: object): string {
  const dist = 'dist' in surfaces ? surfaces.dist : undefined;
  if (isObjectRecord(dist) && typeof dist.root === 'string') return dist.root;
  throw new Error('[v2-runtime-mode] the verified prepared engine has no dist surface root.');
}

export function resolveEnginePackageRoot(fromUrl: string | URL): string {
  const require = createRequire(fromUrl);
  return path.dirname(require.resolve('@superdoc/docx-engine/package.json'));
}

export function buildSourceModeAliases({
  v2Root,
  layoutEngineRoot,
}: {
  v2Root: string;
  layoutEngineRoot: string;
}): V2RuntimeAlias[] {
  return [
    { find: /^fflate$/, replacement: path.resolve(v2Root, 'v2-browser-shell/node_modules/fflate/esm/browser.js') },
    { find: /^@superdoc\/typed-core\/(.*)$/, replacement: path.resolve(v2Root, 'typed-core/src/$1') },
    { find: /^@superdoc\/v2-test-support\/leaf\/(.*)$/, replacement: path.resolve(v2Root, 'test-support/src/$1') },
    { find: /^@superdoc\/headless\/leaf\/(.*)$/, replacement: path.resolve(v2Root, 'headless/src/$1') },
    { find: /^@superdoc\/v2-host\/leaf\/(.*)$/, replacement: path.resolve(v2Root, 'v2-host/src/$1') },
    {
      find: /^@superdoc\/document-api-v2-adapter\/leaf\/(.*)$/,
      replacement: path.resolve(v2Root, 'document-api-v2-adapter/src/$1'),
    },
    { find: /^@superdoc\/style-model\/leaf\/(.*)$/, replacement: path.resolve(v2Root, 'style-model/src/$1') },
    {
      find: '@superdoc/review-index/worker-entry',
      replacement: path.resolve(v2Root, 'packages/review-index/src/worker/review-index-worker-entry.ts'),
    },
    {
      find: '@superdoc/review-index/worker',
      replacement: path.resolve(v2Root, 'packages/review-index/src/worker/index.ts'),
    },
    {
      find: /^@superdoc\/review-index$/,
      replacement: path.resolve(v2Root, 'packages/review-index/src/index.ts'),
    },
    {
      find: '@superdoc/docx-engine/collaboration-upgrade-engine',
      replacement: path.resolve(v2Root, 'src/collaboration-upgrade-engine.ts'),
    },
    {
      find: /^@superdoc\/docx-engine\/collaboration$/,
      replacement: path.resolve(v2Root, 'src/collaboration.ts'),
    },
    {
      find: '@superdoc/docx-engine/collaboration-worker',
      replacement: path.resolve(v2Root, 'src/collaboration-worker.ts'),
    },
    {
      find: '@superdoc/v2-browser-shell/superdoc',
      replacement: path.resolve(v2Root, 'v2-browser-shell/src/superdoc/index.ts'),
    },
    { find: '@superdoc/v2-browser-shell/vue', replacement: path.resolve(v2Root, 'v2-browser-shell/src/vue/index.ts') },
    {
      find: '@superdoc/v2-browser-shell/superdoc-bridge',
      replacement: path.resolve(v2Root, 'v2-browser-shell/src/superdoc-bridge/index.ts'),
    },
    {
      find: '@superdoc/v2-browser-shell/browser',
      replacement: path.resolve(v2Root, 'v2-browser-shell/src/browser.ts'),
    },
    {
      find: /^@superdoc\/v2-browser-shell$/,
      replacement: path.resolve(v2Root, 'v2-browser-shell/src/superdoc-bridge/index.ts'),
    },
    { find: /^@superdoc\/docx-engine$/, replacement: path.resolve(v2Root, 'src/superdoc/index.ts') },
    { find: '@superdoc/editor-core/browser', replacement: path.resolve(v2Root, 'editor-core/src/browser.ts') },
    { find: /^@superdoc\/collaboration-v2\/leaf\/(.*)$/, replacement: path.resolve(v2Root, 'collaboration-v2/src/$1') },
    { find: /^@superdoc\/editor-core\/leaf\/(.*)$/, replacement: path.resolve(v2Root, 'editor-core/src/$1') },
    {
      find: '@superdoc/editor-core/document/internal',
      replacement: path.resolve(v2Root, 'editor-core/src/document/sd-document-session-internal.ts'),
    },
    {
      find: '@superdoc/editor-core/fixtures',
      replacement: path.resolve(v2Root, 'editor-core/src/document/source-signals/fixtures.ts'),
    },
    { find: '@superdoc/editor-core/search', replacement: path.resolve(v2Root, 'editor-core/src/search/index.ts') },
    { find: /^@superdoc\/editor-core$/, replacement: path.resolve(v2Root, 'editor-core/src/browser.ts') },
    { find: /^@superdoc\/document-compare$/, replacement: path.resolve(v2Root, 'document-compare/src/index.ts') },
    {
      find: /^@superdoc\/document-compare\/xml-part-decoder$/,
      replacement: path.resolve(v2Root, 'document-compare/src/xml-part-decoder.ts'),
    },
    {
      find: '@superdoc/collaboration-v2/legacy',
      replacement: path.resolve(v2Root, 'collaboration-v2/src/legacy/index.ts'),
    },
    {
      find: '@superdoc/collaboration-v2/projection/session-controller',
      replacement: path.resolve(v2Root, 'collaboration-v2/src/projection/session-controller.ts'),
    },
    {
      find: '@superdoc/collaboration-v2/setup',
      replacement: path.resolve(v2Root, 'collaboration-v2/src/setup/index.ts'),
    },
    { find: /^@superdoc\/collaboration-v2$/, replacement: path.resolve(v2Root, 'collaboration-v2/src/index.ts') },
    {
      find: '@superdoc/document-api-v2-adapter/browser',
      replacement: path.resolve(v2Root, 'document-api-v2-adapter/src/browser.ts'),
    },
    {
      find: '@superdoc/document-api-v2-adapter/projection/source-provider',
      replacement: path.resolve(v2Root, 'document-api-v2-adapter/src/projection/source-provider.ts'),
    },
    {
      find: /^@superdoc\/document-api-v2-adapter\/worker\/collaboration-sdk$/,
      replacement: path.resolve(v2Root, 'document-api-v2-adapter/src/worker/collaboration-sdk.ts'),
    },
    {
      find: /^@superdoc\/document-api-v2-adapter\/worker\/node$/,
      replacement: path.resolve(v2Root, 'document-api-v2-adapter/src/worker/node-channel.ts'),
    },
    {
      find: /^@superdoc\/document-api-v2-adapter\/worker$/,
      replacement: path.resolve(v2Root, 'document-api-v2-adapter/src/worker/index.ts'),
    },
    {
      find: /^@superdoc\/document-api-v2-adapter$/,
      replacement: path.resolve(v2Root, 'document-api-v2-adapter/src/index.ts'),
    },
    { find: /^@superdoc\/document-compare$/, replacement: path.resolve(v2Root, 'document-compare/src/index.ts') },
    { find: /^@superdoc\/contracts$/, replacement: path.resolve(layoutEngineRoot, 'contracts/src/index.ts') },
    { find: /^@superdoc\/dom-contract$/, replacement: path.resolve(layoutEngineRoot, 'dom-contract/src/index.ts') },
    {
      find: /^@superdoc\/layout-engine\/internal-source-preparation$/,
      replacement: path.resolve(layoutEngineRoot, 'layout-engine/src/source-preparation.ts'),
    },
    { find: /^@superdoc\/layout-engine$/, replacement: path.resolve(layoutEngineRoot, 'layout-engine/src/index.ts') },
    {
      find: /^@superdoc\/measuring-dom\/canvas-resolver$/,
      replacement: path.resolve(layoutEngineRoot, 'measuring/dom/src/canvas-resolver.ts'),
    },
    { find: /^@superdoc\/measuring-dom$/, replacement: path.resolve(layoutEngineRoot, 'measuring/dom/src/index.ts') },
    {
      find: /^@superdoc\/painter-dom\/ruler-core$/,
      replacement: path.resolve(layoutEngineRoot, 'painters/dom/src/ruler/ruler-core.ts'),
    },
    { find: /^@superdoc\/painter-dom$/, replacement: path.resolve(layoutEngineRoot, 'painters/dom/src/index.ts') },
    {
      find: /^@superdoc\/style-engine\/ooxml\/word-style-model\/parse-xml$/,
      replacement: path.resolve(layoutEngineRoot, 'style-engine/src/ooxml/word-style-model/parse-xml.ts'),
    },
    {
      find: /^@superdoc\/style-engine\/ooxml\/word-style-model\/parse-theme$/,
      replacement: path.resolve(layoutEngineRoot, 'style-engine/src/ooxml/word-style-model/parse-theme.ts'),
    },
    {
      find: /^@superdoc\/style-engine\/normalize$/,
      replacement: path.resolve(layoutEngineRoot, 'style-engine/src/normalize/index.ts'),
    },
    {
      find: /^@superdoc\/style-engine\/ooxml$/,
      replacement: path.resolve(layoutEngineRoot, 'style-engine/src/ooxml/index.ts'),
    },
    { find: /^@superdoc\/style-engine$/, replacement: path.resolve(layoutEngineRoot, 'style-engine/src/index.ts') },
    { find: /^@superdoc\/word-layout$/, replacement: path.resolve(layoutEngineRoot, '../word-layout/src/index.ts') },
    {
      find: /^@superdoc\/font-utils$/,
      replacement: path.resolve(layoutEngineRoot, '../../shared/font-utils/index.js'),
    },
    {
      find: /^@superdoc\/font-system\/bundled$/,
      replacement: path.resolve(layoutEngineRoot, '../../shared/font-system/src/bundled.ts'),
    },
    {
      find: /^@superdoc\/font-system$/,
      replacement: path.resolve(layoutEngineRoot, '../../shared/font-system/src/index.ts'),
    },
    { find: '@superdoc/headless/contracts', replacement: path.resolve(v2Root, 'headless/src/contracts/index.ts') },
    { find: '@superdoc/headless/browser', replacement: path.resolve(v2Root, 'headless/src/browser.ts') },
    { find: '@superdoc/headless/host', replacement: path.resolve(v2Root, 'headless/src/host.ts') },
    {
      find: '@superdoc/headless/worker/collaboration-entry',
      replacement: path.resolve(v2Root, 'headless/src/worker/browser-collaboration-worker-entry.ts'),
    },
    {
      find: '@superdoc/headless/worker/collaboration',
      replacement: path.resolve(v2Root, 'headless/src/worker/collaboration-worker-opener.ts'),
    },
    {
      find: /^@superdoc\/headless\/extensions$/,
      replacement: path.resolve(v2Root, 'headless/src/extensions/index.ts'),
    },
    { find: /^@superdoc\/headless$/, replacement: path.resolve(v2Root, 'headless/src/index.ts') },
    { find: '@superdoc/v2-host/browser', replacement: path.resolve(v2Root, 'v2-host/src/browser.ts') },
    { find: '@superdoc/v2-host/shell-support', replacement: path.resolve(v2Root, 'v2-host/src/shell-support.ts') },
    { find: '@superdoc/v2-host/review-ui', replacement: path.resolve(v2Root, 'v2-host/src/review-ui.ts') },
    { find: /^@superdoc\/v2-host$/, replacement: path.resolve(v2Root, 'v2-host/src/index.ts') },
    { find: /^@superdoc\/v2-layout-adapter$/, replacement: path.resolve(v2Root, 'v2-layout-adapter/src/index.ts') },
    { find: /^@superdoc\/style-model$/, replacement: path.resolve(v2Root, 'style-model/src/index.ts') },
  ];
}

export function buildPackageModeDistAliases(v2Dist: string): V2RuntimeAlias[] {
  return [
    {
      find: /^@superdoc\/docx-engine\/collaboration-upgrade-engine$/,
      replacement: path.join(v2Dist, 'collaboration-upgrade-engine.js'),
    },
    {
      find: /^@superdoc\/docx-engine\/collaboration$/,
      replacement: path.join(v2Dist, 'collaboration.js'),
    },
    {
      find: /^@superdoc\/docx-engine\/collaboration-worker$/,
      replacement: path.join(v2Dist, 'collaboration-worker.js'),
    },
    { find: '@superdoc/docx-engine/style.css', replacement: path.join(v2Dist, 'style.css') },
    { find: /^@superdoc\/docx-engine$/, replacement: path.join(v2Dist, 'docx-engine.es.js') },
  ];
}

export interface HeadlessImportGuardPlugin {
  name: string;
  enforce: 'pre';
  resolveId(source: string): undefined;
}

export function headlessImportGuardPlugin(mode: V2RuntimeMode): HeadlessImportGuardPlugin | null {
  if (mode !== PACKAGE_MODE) return null;
  return {
    name: 'superdoc-package-mode-headless-guard',
    enforce: 'pre',
    resolveId(source) {
      if (source === '@superdoc/headless' || source.startsWith('@superdoc/headless/')) {
        throw new Error(
          `[v2-runtime-mode] package mode must not resolve ${source}: the published engine has no headless surface. ` +
            'Public source may only consume @superdoc/docx-engine through its approved seams. ' +
            'If a legitimate package-mode dependency is being introduced, it must be explicitly sealed and verified ' +
            'as a pre-public component first (see docs/superdoc-build-profiles.md).',
        );
      }
    },
  };
}

export function resolveSuperDocV2RuntimeMode({
  command,
  env = process.env,
  packageRoot,
  v2Root,
  layoutEngineRoot,
}: V2RuntimeModeParams): V2RuntimeResolution {
  const requested = readRequestedMode(env);

  const v2SourceExists = existsSync(path.join(v2Root, 'src', 'superdoc', 'index.ts'));

  let mode: V2RuntimeMode;
  let reason: string;
  if (requested) {
    mode = requested;
    reason = `explicit SUPERDOC_V2_RUNTIME_MODE=${requested}`;
  } else {
    mode = PACKAGE_MODE;
    reason = command === 'serve' ? 'dev server default' : 'build/pack/release default';
  }

  if (mode === SOURCE_MODE) {
    if (!v2SourceExists) {
      throw new Error(
        `[v2-runtime-mode] source mode requires private v2 source at ${path.join(v2Root, 'src/superdoc/index.ts')}, which is missing.`,
      );
    }
    const aliases = buildSourceModeAliases({ v2Root, layoutEngineRoot });
    return { mode, reason, aliases, conditions: ['source'] };
  }

  const contract = resolveEngineInputContract({ env, v2Root });
  const expectedVersion = readDeclaredEngineVersion(packageRoot);

  if (contract.mode === 'prepared') {
    const verified = verifyPreparedEngine({
      v2Root,
      expectedVersion,
      surfaces: ['dist'],
      expectedReceiptDigest: env[ENGINE_EXPECTED_RECEIPT_DIGEST_ENV] ?? null,
      currentInputIdentity: observeEngineInputIdentity({ v2Root }),
    });
    const surfaceRoot = preparedDistRoot(verified.surfaces);
    const aliases = [
      ...buildPackageModeDistAliases(surfaceRoot),
      { find: /^@superdoc\/dom-contract$/, replacement: path.resolve(layoutEngineRoot, 'dom-contract/src/index.ts') },
    ];
    assertNoSrcAliases(aliases, v2Root);
    return {
      mode,
      reason: `${reason} (verified prepared engine ${verified.engineVersion}; ${contract.reason})`,
      aliases,
      conditions: [],
      engineInput: {
        contract: 'prepared',
        engineVersion: expectedVersion,
        receiptDigest: verified.receipt.digest,
        surfaceRoots: { dist: surfaceRoot },
      },
    };
  }

  const verified = verifyInstalledEngine({ packageRoot, expectedVersion });
  const aliases = [
    { find: /^@superdoc\/dom-contract$/, replacement: path.resolve(layoutEngineRoot, 'dom-contract/src/index.ts') },
  ];
  return {
    mode,
    reason: `${reason} (verified installed engine ${verified.engineVersion}; ${contract.reason})`,
    aliases,
    conditions: [],
    engineInput: { contract: 'installed', engineVersion: expectedVersion, engineRoot: verified.engineRoot },
  };
}

export function assertNoSrcAliases(aliases: readonly V2RuntimeAlias[], v2Root: string): void {
  const srcRoot = path.join(v2Root, 'src');
  const offenders: string[] = [];
  for (const alias of aliases) {
    const replacement = typeof alias.replacement === 'string' ? alias.replacement : '';
    if (
      replacement.startsWith(`${srcRoot}${path.sep}`) ||
      (replacement.includes(`${path.sep}v2${path.sep}`) &&
        replacement.includes(`${path.sep}src${path.sep}`) &&
        replacement.startsWith(v2Root))
    ) {
      offenders.push(`${String(alias.find)} -> ${replacement}`);
    }
  }
  if (offenders.length > 0) {
    throw new Error(
      `[v2-runtime-mode] package mode must not alias into superdoc/v2 source:\n  ${offenders.join('\n  ')}`,
    );
  }
}
