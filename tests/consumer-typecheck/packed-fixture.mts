import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { packEngine } from '../../scripts/ci-docx-engine-artifact.mts';
import { isRecord, recordField, stringField } from './script-guards.mts';

interface ConsumerEngineOptions {
  env?: NodeJS.ProcessEnv;
  pack?: () => unknown;
}

interface PackedFixtureOptions {
  fixtureRoot: string;
  superdocTarball: string;
  engineTarball?: string | undefined;
  fontsTarball?: string | undefined;
}

export function consumerEngineTarball({ env = process.env, pack = packEngine }: ConsumerEngineOptions = {}):
  | string
  | undefined {
  if (env.SUPERDOC_DOCX_ENGINE_TARBALL) return env.SUPERDOC_DOCX_ENGINE_TARBALL;
  const packed = pack();
  if (!packed) return undefined;
  const filePath = stringField(packed, 'filePath');
  const tarballPath = stringField(recordField(recordField(packed, 'receipt'), 'tarball'), 'path');
  if (filePath === undefined || tarballPath === undefined) {
    throw new Error('The packed engine receipt does not name its file path and tarball path.');
  }
  return join(dirname(filePath), tarballPath);
}

export function installPackedSuperdocFixture({
  fixtureRoot,
  superdocTarball,
  engineTarball,
  fontsTarball,
}: PackedFixtureOptions): void {
  const manifestPath = join(fixtureRoot, 'package.json');
  const workspacePath = join(fixtureRoot, 'pnpm-workspace.yaml');
  const originalManifest = readFileSync(manifestPath, 'utf8');
  let workspaceCreated = false;

  try {
    const parsedManifest: unknown = JSON.parse(originalManifest);
    const manifest = isRecord(parsedManifest) ? parsedManifest : {};
    manifest.dependencies = {
      ...recordField(manifest, 'dependencies'),
      superdoc: `file:${superdocTarball}`,
      ...(engineTarball ? { '@superdoc/docx-engine': `file:${engineTarball}` } : {}),
      ...(fontsTarball ? { '@superdoc/fonts': `file:${fontsTarball}` } : {}),
    };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    if (existsSync(workspacePath)) {
      throw new Error(`Packed fixture workspace already exists: ${workspacePath}`);
    }

    const workspace = [
      'packages:',
      '  - "."',
      'minimumReleaseAgeExclude:',
      '  - "@superdoc/docx-engine"',
      ...(engineTarball ? ['overrides:', `  "@superdoc/docx-engine": ${JSON.stringify(`file:${engineTarball}`)}`] : []),
      '',
    ].join('\n');
    writeFileSync(workspacePath, workspace);
    workspaceCreated = true;

    execFileSync('pnpm', ['install', '--ignore-scripts', '--no-frozen-lockfile', '--no-lockfile', '--prefer-offline'], {
      cwd: fixtureRoot,
      stdio: 'inherit',
    });
  } finally {
    writeFileSync(manifestPath, originalManifest);
    if (workspaceCreated) rmSync(workspacePath, { force: true });
  }
}
