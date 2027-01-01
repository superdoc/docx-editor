#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isRecord } from './lib/object-guards.mts';

interface Logger {
  log(message: string): void;
}

export interface VerifyOptions {
  packageName: string;
  version: string;
  importCheck?: string | undefined;
  installOnly?: boolean;
  runScripts?: boolean;
  registry?: string;
  logger?: Logger;
}

export interface VerifyPairOptions extends Omit<VerifyOptions, 'packageName'> {
  canonicalName: string;
  mirrorName: string;
}

export interface VerifyResult {
  packageName: string;
  version: string;
  output: string;
}

interface CliArgs {
  registry: string;
  installOnly: boolean;
  runScripts: boolean;
  packageName?: string;
  mirrorName?: string;
  version?: string;
  importCheck?: string;
}

const defaultRegistry = process.env.NPM_CONFIG_REGISTRY || 'https://registry.npmjs.org';

const ENV_ALLOWLIST = [
  'PATH',
  'PATHEXT',
  'HOME',
  'USERPROFILE',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'SystemRoot',
  'ComSpec',
];

const INSTALL_TIMEOUT_MS = 5 * 60_000;
const COMMAND_TIMEOUT_MS = 60_000;

const scrubbedEnv = (npmHome: string): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ENV_ALLOWLIST) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }

  env.HOME = npmHome;
  env.USERPROFILE = npmHome;
  env.NPM_CONFIG_USERCONFIG = path.join(npmHome, '.npmrc');
  env.NPM_CONFIG_CACHE = path.join(npmHome, '.npm-cache');
  env.npm_config_userconfig = env.NPM_CONFIG_USERCONFIG;
  env.npm_config_cache = env.NPM_CONFIG_CACHE;

  return env;
};

export function verifyPublishedPackage({
  packageName,
  version,
  importCheck,
  installOnly = false,
  runScripts = false,
  registry = defaultRegistry,
  logger = console,
}: VerifyOptions): VerifyResult {
  if (!importCheck && !installOnly) {
    throw new Error(
      `${packageName}: pass importCheck to prove the package loads, or installOnly to accept an install-only check`,
    );
  }

  const spec = `${packageName}@${version}`;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'superdoc-verify-'));
  const npmHome = mkdtempSync(path.join(os.tmpdir(), 'superdoc-verify-home-'));
  const env = scrubbedEnv(npmHome);

  try {
    logger.log(`Installing ${spec} from ${registry}...`);
    writeFileSync(path.join(npmHome, '.npmrc'), `registry=${registry}\n`);
    writeFileSync(
      path.join(dir, 'package.json'),
      `${JSON.stringify({ name: 'superdoc-verify', private: true, type: 'module' }, null, 2)}\n`,
    );

    const installArgs = [
      'install',
      spec,
      '--registry',
      registry,
      '--no-audit',
      '--no-fund',
      runScripts ? '--foreground-scripts' : '--ignore-scripts',
    ];
    execFileSync('npm', installArgs, {
      cwd: dir,
      stdio: 'inherit',
      env,
      timeout: INSTALL_TIMEOUT_MS,
    });

    let listed: string;
    try {
      listed = execFileSync('npm', ['ls', packageName, '--json', '--depth', '0'], {
        cwd: dir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
        timeout: COMMAND_TIMEOUT_MS,
      });
    } catch (error) {
      listed = isRecord(error) && typeof error.stdout === 'string' ? error.stdout : '';
      if (!listed.trim()) throw error;
    }
    const tree: unknown = JSON.parse(listed);
    const dependencies = isRecord(tree) ? tree.dependencies : undefined;
    const installed = isRecord(dependencies) ? dependencies[packageName] : undefined;
    const resolved = isRecord(installed) ? installed.version : undefined;

    if (resolved !== version) {
      throw new Error(`${packageName} resolved to ${resolved}, expected ${version}`);
    }

    let output = '';
    if (importCheck) {
      logger.log(`Running import check for ${spec}...`);
      output = execFileSync('node', ['--input-type=module', '-e', importCheck], {
        cwd: dir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
        timeout: COMMAND_TIMEOUT_MS,
      }).trim();
    }

    logger.log(`${spec} verified.`);
    return { packageName, version: resolved, output };
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(npmHome, { recursive: true, force: true });
  }
}

export function verifyPublishedPair({
  canonicalName,
  mirrorName,
  version,
  importCheck,
  installOnly = false,
  runScripts = false,
  registry = defaultRegistry,
  logger = console,
}: VerifyPairOptions): VerifyResult[] {
  if (canonicalName === mirrorName) {
    throw new Error(`canonical and mirror names must differ, both were "${canonicalName}"`);
  }

  if (importCheck && !importCheck.includes('__PACKAGE__')) {
    throw new Error('importCheck must reference __PACKAGE__ so each name is imported under its own identity');
  }

  return [canonicalName, mirrorName].map((packageName) =>
    verifyPublishedPackage({
      packageName,
      version,
      importCheck: importCheck ? importCheck.replaceAll('__PACKAGE__', packageName) : undefined,
      installOnly,
      runScripts,
      registry,
      logger,
    }),
  );
}

const parseArgs = (argv: string[]): CliArgs & { packageName: string; version: string } => {
  const args: CliArgs = { registry: defaultRegistry, installOnly: false, runScripts: false };

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];

    if (flag === '--install-only') {
      args.installOnly = true;
      continue;
    }
    if (flag === '--run-scripts') {
      args.runScripts = true;
      continue;
    }

    const value = argv[index + 1];
    if (flag === '--package') args.packageName = value;
    else if (flag === '--mirror') args.mirrorName = value;
    else if (flag === '--version') args.version = value;
    else if (flag === '--import-check') args.importCheck = value;
    else if (flag === '--registry') args.registry = value;
    else continue;

    index += 1;
  }

  const { packageName, version } = args;
  if (!packageName) throw new Error('--package is required');
  if (!version) throw new Error('--version is required');
  if (!args.importCheck && !args.installOnly) {
    throw new Error('pass --import-check "<js>" or --install-only');
  }

  return { ...args, packageName, version };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = parseArgs(process.argv.slice(2));

    const { mirrorName } = args;
    if (mirrorName) {
      verifyPublishedPair({ canonicalName: args.packageName, ...args, mirrorName });
    } else {
      verifyPublishedPackage(args);
    }
  } catch (error) {
    console.error((isRecord(error) && error.message) || error);
    process.exit(1);
  }
}
