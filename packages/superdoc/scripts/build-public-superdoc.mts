#!/usr/bin/env node

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BUILD_ORCHESTRATED_ENV,
  observeEngineInputIdentity,
  resolveEngineInputContract,
  readDeclaredEngineVersion,
  verifyInstalledEngine,
  verifyPreparedEngine,
  ENGINE_EXPECTED_RECEIPT_DIGEST_ENV,
} from '../../../scripts/engine-prepared-input.mts';
import { createSuperDocArtifactStore } from '../../../scripts/superdoc-artifact-store.mts';
import { startBuildTiming } from '../../../scripts/superdoc-build-timing.mts';
import {
  observePublicSourceIdentity,
  observePublicEngineInput,
  writePublicOutputReceipt,
} from './public-output-receipt.mts';
import { BUNDLE_SBOM_DIR_ENV } from '../vite-plugin-bundle-inventory.mts';
import { readProductManifest, writePublishedInventory } from './bundle-inventory.mts';
import type { PublicEngineInput, PublicSurface } from './public-output-receipt.mts';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const V2_ROOT = path.resolve(PACKAGE_ROOT, '../../../v2');
const PUBLIC_ARTIFACT_STORE_ROOT = path.join(PACKAGE_ROOT, '.build-artifacts', 'public');

type EngineInputSummary =
  | { contract: 'source'; detail: string }
  | {
      contract: 'prepared';
      detail: string;
      verified: ReturnType<typeof verifyPreparedEngine>;
      identity: PublicEngineInput;
    }
  | {
      contract: 'installed';
      detail: string;
      verified: ReturnType<typeof verifyInstalledEngine>;
      identity: PublicEngineInput;
    };

interface PublicArtifactComponent {
  id: string;
  objectDigest: string;
}

interface PublicCompatibilityView {
  id: string;
  componentId: string;
  destination: string;
}

type PublicArtifactStore = ReturnType<typeof createSuperDocArtifactStore>;

async function promotePublicArtifacts(
  artifactStore: PublicArtifactStore,
  request: { components: PublicArtifactComponent[]; compatibilityViews: PublicCompatibilityView[] },
): Promise<string> {
  const { pointer } = await artifactStore.promote(request);
  if (!pointer) throw new Error('the public artifact store returned no pointer digest');
  return pointer.digest;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseArgs(argv: string[]): { surfaces: PublicSurface[] } {
  const args: { surfaces: PublicSurface[] } = { surfaces: ['npm', 'cdn'] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--surface') {
      const value = argv[++index];
      if (value !== 'npm' && value !== 'cdn') throw new Error(`--surface must be npm or cdn; got ${value}`);
      args.surfaces = [value];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function run(
  command: string,
  commandArgs: string[],
  { env = process.env }: { env?: NodeJS.ProcessEnv } = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, {
      cwd: PACKAGE_ROOT,
      stdio: 'inherit',
      env: { ...env, [BUILD_ORCHESTRATED_ENV]: '1' },
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0 && signal === null) {
        resolve();
        return;
      }
      reject(new Error(`${command} ${commandArgs.join(' ')} exited with ${code ?? signal ?? 'unknown'}`));
    });
  });
}

async function settleSurfaceBuilds(tasks: Promise<void>[]): Promise<void> {
  const results = await Promise.allSettled(tasks);
  const failures: unknown[] = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, 'Multiple public surface builds failed');
}

function verifyEngineInput(env: NodeJS.ProcessEnv): EngineInputSummary {
  if (env.SUPERDOC_V2_RUNTIME_MODE === 'source') {
    return { contract: 'source', detail: 'explicit source mode (Orbit dev surface)' };
  }
  const contract = resolveEngineInputContract({ env, v2Root: V2_ROOT });
  const expectedVersion = readDeclaredEngineVersion(PACKAGE_ROOT);
  if (contract.mode === 'prepared') {
    const verified = verifyPreparedEngine({
      v2Root: V2_ROOT,
      expectedVersion,
      surfaces: ['dist'],
      expectedReceiptDigest: env[ENGINE_EXPECTED_RECEIPT_DIGEST_ENV] ?? null,
      currentInputIdentity: observeEngineInputIdentity({ v2Root: V2_ROOT }),
    });
    const identity = observePublicEngineInput({ packageRoot: PACKAGE_ROOT, v2Root: V2_ROOT, env });
    return {
      contract: 'prepared',
      detail: `engine ${verified.engineVersion}, receipt ${verified.receipt.digest.slice(0, 12)}`,
      verified,
      identity,
    };
  }
  const verified = verifyInstalledEngine({ packageRoot: PACKAGE_ROOT, expectedVersion });
  return {
    contract: 'installed',
    detail: `engine ${verified.engineVersion} at ${verified.engineRoot}`,
    verified,
    identity: observePublicEngineInput({ packageRoot: PACKAGE_ROOT, v2Root: V2_ROOT, env }),
  };
}

async function injectedCheckpoint(name: string, detail: unknown = {}): Promise<void> {
  const requested =
    process.env.SUPERDOC_BUILD_FAIL_AT?.split(',')
      .map((entry) => entry.trim())
      .filter(Boolean) ?? [];
  if (requested.includes(name) || requested.includes(`public:${name}`)) {
    throw Object.assign(new Error(`Injected public build failure at ${name}`), {
      code: 'SUPERDOC_INJECTED_FAILURE',
      detail,
    });
  }
}

async function main() {
  if (process.env.SUPERDOC_V2_CI_REQUIRE_PREPARED === '1') {
    throw new Error(
      'Prepared-candidate mode forbids rebuilding the public SuperDoc package. Materialize the sealed candidate instead.',
    );
  }
  const { surfaces } = parseArgs(process.argv.slice(2));
  const timing = startBuildTiming({
    target: 'public',
    command: `superdoc build-public-superdoc ${surfaces.join('+')}`,
    argv: process.argv.slice(2),
  });
  const timingFile =
    process.env.SUPERDOC_BUILD_TIMING_FILE ??
    path.join(PACKAGE_ROOT, 'build-timing', `public-${surfaces.join('-')}.json`);
  const artifactStore = createSuperDocArtifactStore({
    root: PUBLIC_ARTIFACT_STORE_ROOT,
    checkpoint: injectedCheckpoint,
  });
  const runOptions: Parameters<typeof artifactStore.createRun>[0] & { producer: string } = { producer: 'public' };
  const artifactRun = await artifactStore.createRun(runOptions);
  const surfaceRoots = {
    npm: path.join(artifactRun.stagingRoot, 'dist'),
    cdn: path.join(artifactRun.stagingRoot, 'dist-cdn'),
  };

  try {
    const engineInput: EngineInputSummary = await timing.stage('verify-engine-input', async () =>
      verifyEngineInput(process.env),
    );
    console.log(`[build-public] engine input: ${engineInput.contract} (${engineInput.detail})`);
    if (engineInput.contract === 'source') {
      throw new Error(
        'The sealed public producer requires package mode. Use build:dev or the Orbit dev/watch scripts for source mode.',
      );
    }
    const publicSourceIdentity = observePublicSourceIdentity({ packageRoot: PACKAGE_ROOT });
    const receiptPath = path.join(artifactRun.stagingRoot, 'build-receipts', 'public-producer-receipt.json');
    const buildEnv = {
      ...process.env,
      SUPERDOC_PUBLIC_NPM_OUT_DIR: surfaceRoots.npm,
      SUPERDOC_PUBLIC_CDN_OUT_DIR: surfaceRoots.cdn,
      [BUNDLE_SBOM_DIR_ENV]: path.join(path.dirname(receiptPath), 'sbom'),
      ...(engineInput.contract === 'prepared'
        ? { [ENGINE_EXPECTED_RECEIPT_DIGEST_ENV]: engineInput.verified.receipt.digest }
        : {}),
    };

    const surfaceTasks: Promise<void>[] = [];
    if (surfaces.includes('npm')) {
      surfaceTasks.push(
        timing.stage('npm', { label: 'public npm surface' }, async () => {
          await timing.stage('npm/vite', { parentId: 'npm', command: 'vp build' }, async () =>
            run('pnpm', ['exec', 'vp', 'build'], { env: { ...buildEnv, SUPERDOC_NPM_FORMAT: 'es' } }),
          );
          await timing.stage('npm/vite-cjs', { parentId: 'npm', command: 'vp build' }, async () =>
            run('pnpm', ['exec', 'vp', 'build'], { env: { ...buildEnv, SUPERDOC_NPM_FORMAT: 'cjs' } }),
          );
          await timing.stage('npm/vite-url', { parentId: 'npm', command: 'vp build' }, async () =>
            run('pnpm', ['exec', 'vp', 'build'], {
              env: { ...buildEnv, SUPERDOC_NPM_FORMAT: 'es', SUPERDOC_NPM_ENTRY: 'url' },
            }),
          );
          await timing.stage('npm/collaboration-bridge', { parentId: 'npm' }, async () =>
            run('pnpm', ['run', 'build:collaboration-upgrade-engine'], { env: buildEnv }),
          );
          await timing.stage('npm/collaboration-validation', { parentId: 'npm' }, async () =>
            run('pnpm', ['run', 'build:collaboration-validation'], { env: buildEnv }),
          );
          await timing.stage('npm/collaboration-server', { parentId: 'npm' }, async () =>
            run(
              'pnpm',
              [
                'exec',
                'tsc',
                '-p',
                'tsconfig.collaboration-server.json',
                '--outDir',
                path.join(surfaceRoots.npm, 'collaboration-server'),
                '--declarationDir',
                path.join(surfaceRoots.npm, 'superdoc/src/public/collaboration-server'),
              ],
              { env: buildEnv },
            ),
          );
          await timing.stage('npm/verify', { parentId: 'npm', command: 'pnpm run verify:npm' }, async () =>
            run('pnpm', ['run', 'verify:npm'], { env: buildEnv }),
          );
        }),
      );
    }

    if (surfaces.includes('cdn')) {
      surfaceTasks.push(
        timing.stage('cdn', { label: 'public CDN surface' }, async () => {
          await timing.stage(
            'cdn/vite',
            { parentId: 'cdn', command: 'vp build --config vite.config.cdn.ts' },
            async () => run('pnpm', ['exec', 'vp', 'build', '--config', 'vite.config.cdn.ts'], { env: buildEnv }),
          );
          await timing.stage('cdn/verify', { parentId: 'cdn', command: 'pnpm run verify:cdn' }, async () =>
            run('pnpm', ['run', 'verify:cdn'], { env: buildEnv }),
          );
        }),
      );
    }
    await settleSurfaceBuilds(surfaceTasks);
    if (surfaces.includes('npm')) {
      writePublishedInventory(
        buildEnv[BUNDLE_SBOM_DIR_ENV],
        surfaceRoots.npm,
        readProductManifest(path.join(PACKAGE_ROOT, 'package.json')),
        surfaces.includes('cdn'),
      );
    }

    await injectedCheckpoint('after-surfaces');
    const sealed = await timing.stage('seal-public-receipt', async () =>
      writePublicOutputReceipt({
        packageRoot: PACKAGE_ROOT,
        v2Root: V2_ROOT,
        surfaces,
        env: buildEnv,
        engineInput: engineInput.identity,
        sourceIdentity: publicSourceIdentity,
        surfaceRoots,
        receiptPath,
      }),
    );
    await injectedCheckpoint('after-receipt');

    const components: PublicArtifactComponent[] = [];
    for (const surface of surfaces) {
      const object = await artifactStore.installObject({ sourceRoot: surfaceRoots[surface] });
      components.push({ id: surface, objectDigest: object.digest });
    }
    const receiptObject = await artifactStore.installObject({
      sourceRoot: path.dirname(receiptPath),
    });
    components.push({ id: 'receipt', objectDigest: receiptObject.digest });
    const compatibilityViews: PublicCompatibilityView[] = surfaces.map((surface) => ({
      id: surface,
      componentId: surface,
      destination: path.join(PACKAGE_ROOT, surface === 'npm' ? 'dist' : 'dist-cdn'),
    }));
    compatibilityViews.push({
      id: 'receipt',
      componentId: 'receipt',
      destination: path.join(PACKAGE_ROOT, 'build-receipts'),
    });
    const pointerDigest = await timing.stage('promote', async () =>
      promotePublicArtifacts(artifactStore, { components, compatibilityViews }),
    );
    console.log(
      `[build-public] sealed receipt ${sealed.receipt.digest.slice(0, 12)}; pointer ${pointerDigest.slice(0, 12)}`,
    );

    const written = timing.write(timingFile, { status: 'ok' });
    console.log(`[build-public] timing written to ${written.filePath}`);
  } catch (error) {
    try {
      timing.write(timingFile, { status: 'failed' });
    } catch {}
    console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    process.exitCode = 1;
  } finally {
    await artifactStore.discardRun(artifactRun).catch((error) => {
      console.error(`[build-public] failed to discard staging run ${artifactRun.runId}: ${errorMessage(error)}`);
    });
  }
}

await main();
