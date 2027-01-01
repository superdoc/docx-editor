#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from './lib/object-guards.mts';
import { defaultRegistry, isVersionLookupNotFoundError, makeRegistryLookup, rootDir } from './npm-registry.mts';
import type { Logger, PublishEffects } from './npm-registry.mts';

export { isVersionLookupNotFoundError };

const run = (command: string, args: string[], cwd: string = rootDir): void => {
  execFileSync(command, args, { stdio: 'inherit', cwd });
};

export const isVersionPublished = makeRegistryLookup();

const getPackageMetadata = (packageDir: string): { name: string; version: string } => {
  const pkgPath = path.join(rootDir, packageDir, 'package.json');
  const pkg: unknown = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const name = isRecord(pkg) ? pkg.name : undefined;
  const version = isRecord(pkg) ? pkg.version : undefined;
  if (!name || !version || typeof name !== 'string' || typeof version !== 'string') {
    throw new Error(`Expected ${packageDir}/package.json to include name and version.`);
  }
  return { name, version };
};

export const publishPackage = ({
  packageDir,
  tag = 'latest',
  logger = console,
  effects,
}: {
  packageDir: string;
  tag?: string;
  logger?: Logger;
  effects?: PublishEffects;
}): void => {
  const cwd = path.join(rootDir, packageDir);
  const pkg = getPackageMetadata(packageDir);
  const lookup = effects ? makeRegistryLookup(effects) : isVersionPublished;
  const exec = effects ? effects.run : run;

  if (lookup(pkg.name, pkg.version)) {
    logger.log(`${pkg.name}@${pkg.version} already published, ensuring dist-tag "${tag}" and skipping.`);
    exec('pnpm', ['dist-tag', 'add', `${pkg.name}@${pkg.version}`, tag, '--registry', defaultRegistry()], rootDir);
    return;
  }

  logger.log(`Publishing ${pkg.name} with dist-tag "${tag}"...`);
  exec('pnpm', ['publish', '--access', 'public', '--tag', tag, '--no-git-checks'], cwd);
};

const parseArgs = (argv: string[]): { packageDir: string; tag: string } => {
  let packageDir = '';
  let tag = 'latest';

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--package-dir') {
      packageDir = argv[index + 1] || '';
      index += 1;
    } else if (arg === '--tag') {
      tag = argv[index + 1] || tag;
      index += 1;
    }
  }

  if (!packageDir) {
    throw new Error('--package-dir is required');
  }

  return { packageDir, tag };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    publishPackage(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error((isRecord(error) && error.message) || error);
    process.exit(1);
  }
}
