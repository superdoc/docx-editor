#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from './lib/object-guards.mts';
import type { Logger, ReleaseContext } from './npm-registry.mts';

export interface PublishPackagesOptions {
  distTag?: string;
  publishUnscoped?: boolean;
  build?: boolean;
  logger?: Logger;
  registry?: string;
}

const rootDir = path.resolve(import.meta.dirname, '..');
const superdocDir = path.join(rootDir, 'packages', 'superdoc');
const packageJsonPath = path.join(superdocDir, 'package.json');
const sealedTarballPath = path.join(superdocDir, 'superdoc.tgz');
const auditScript = path.join(rootDir, 'scripts', 'audit-publish-artifact.mts');
const defaultRegistry = process.env.NPM_CONFIG_REGISTRY || 'https://registry.npmjs.org';

const run = (command: string, args: string[], cwd: string): void => {
  execFileSync(command, args, { stdio: 'inherit', cwd });
};

const isVersionLookupNotFoundError = (error: unknown): boolean => {
  const details = (isRecord(error) ? [error.stderr, error.stdout, error.message] : []).filter(Boolean).join('\n');
  return /E404|Not found|not found|No match found/i.test(details);
};

const isVersionPublished = (packageName: string, version: unknown, registry: string = defaultRegistry): boolean => {
  try {
    execFileSync('pnpm', ['view', `${packageName}@${version}`, 'version', '--registry', registry], {
      stdio: 'pipe',
    });
    return true;
  } catch (error) {
    if (isVersionLookupNotFoundError(error)) return false;
    throw error;
  }
};

const ensurePackageJson = (): { name: string; version: unknown } => {
  const packageJson: unknown = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  if (!isRecord(packageJson) || packageJson.name !== 'superdoc') {
    throw new Error('Unexpected package name for packages/superdoc');
  }
  return { name: packageJson.name, version: packageJson.version };
};

export const assertPublicPublisherVersionAllowed = (version: unknown): void => {
  const match = /^(\d+)\./.exec(String(version));
  if (!match) throw new Error(`Invalid SuperDoc package version: ${version}`);
  if (Number(match[1]) >= 2) {
    throw new Error(
      `SuperDoc ${version} is not eligible for this publisher; ` +
        'the public publisher is restricted to 1.x releases.',
    );
  }
};

function assertSealedTarball(): void {
  if (!existsSync(sealedTarballPath)) {
    throw new Error(`Missing sealed SuperDoc tarball: ${sealedTarballPath}`);
  }
  run(process.execPath, [auditScript, sealedTarballPath, '--label', 'superdoc-release-tarball', '--superdoc'], rootDir);
}

function createSealedTarball({ build, logger }: { build: boolean; logger: Logger }): string {
  logger.log(build ? 'Building and sealed-packing SuperDoc...' : 'Sealed-packing existing verified SuperDoc output...');
  if (build) run('pnpm', ['run', 'pack:es'], rootDir);
  else run('pnpm', ['--prefix', 'packages/superdoc', 'run', 'pack:sealed'], rootDir);
  assertSealedTarball();
  return sealedTarballPath;
}

export function buildPublishArgs(
  tarballPath: string,
  { distTag, registry, access = 'public' }: { distTag: string; registry: string; access?: string },
): string[] {
  if (!tarballPath.endsWith('.tgz')) throw new Error(`publish target must be an audited tarball: ${tarballPath}`);
  return ['publish', tarballPath, '--access', access, '--tag', distTag, '--no-git-checks', '--registry', registry];
}

function ensureDistTag(packageName: string, version: unknown, distTag: string, registry: string): void {
  run('pnpm', ['dist-tag', 'add', `${packageName}@${version}`, distTag, '--registry', registry], rootDir);
}

export function publishPackages({
  distTag = 'latest',
  publishUnscoped = true,
  build = true,
  logger = console,
  registry = defaultRegistry,
}: PublishPackagesOptions = {}): void {
  const packageJson = ensurePackageJson();
  assertPublicPublisherVersionAllowed(packageJson.version);
  const baseTarball = createSealedTarball({ build, logger });

  if (publishUnscoped) {
    if (isVersionPublished(packageJson.name, packageJson.version, registry)) {
      logger.log(`superdoc@${packageJson.version} already published, ensuring dist-tag "${distTag}" and skipping.`);
      ensureDistTag(packageJson.name, packageJson.version, distTag, registry);
    } else {
      logger.log(`Publishing audited ${path.basename(baseTarball)} with dist-tag "${distTag}"...`);
      run('pnpm', buildPublishArgs(baseTarball, { distTag, registry }), rootDir);
    }
  }
}

export function publishFromSemanticRelease(
  context: ReleaseContext,
  publish: (options: PublishPackagesOptions) => unknown = publishPackages,
): unknown {
  const { nextRelease, logger = console } = context;
  return publish({
    distTag: (nextRelease && nextRelease.channel) || 'latest',
    publishUnscoped: true,
    build: true,
    logger,
  });
}

const parseArgs = (argv: string[]): Required<Omit<PublishPackagesOptions, 'logger'>> => {
  let distTag: string | undefined;
  let registry: string | undefined;
  let skipUnscoped = false;
  let skipBuild = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dist-tag' || arg === '--registry') {
      const value = argv[index + 1];
      if (!value) throw new Error(`${arg} requires a value`);
      if (arg === '--dist-tag') distTag = value;
      else registry = value;
      index += 1;
    } else if (arg === '--skip-unscoped') skipUnscoped = true;
    else if (arg === '--skip-build') skipBuild = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return {
    distTag: distTag || process.env.RELEASE_DIST_TAG || 'latest',
    registry: registry || defaultRegistry,
    publishUnscoped: !skipUnscoped && process.env.SKIP_UNSCOPED_PUBLISH !== 'true',
    build: !skipBuild && process.env.SKIP_BUILD !== 'true',
  };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    publishPackages(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error((isRecord(error) && error.message) || error);
    process.exit(1);
  }
}

export const publish = async (_pluginConfig: unknown, context: ReleaseContext): Promise<unknown> =>
  publishFromSemanticRelease(context);
