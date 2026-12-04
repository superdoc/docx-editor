#!/usr/bin/env node

import childProcess from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ABSOLUTE_PATH_MARKERS, PRIVATE_SOURCE_PATH_MARKERS, auditTarball } from './audit-publish-artifact.mts';
import { isRecord } from './lib/object-guards.mts';
import { publishWithMirror } from './npm-mirror-publish.mts';
import type { PublishWithMirrorResult } from './npm-mirror-publish.mts';
import type { Logger, ReleaseContext } from './npm-registry.mts';

export interface FontsTarballs {
  canonicalTarball: string;
  mirrorTarball: string;
  version: string | undefined;
}

export interface PublishFontsOptions {
  distTag?: string;
  version?: string | undefined;
  build?: boolean;
  dryRun?: boolean;
  onTarballs?: (tarballs: FontsTarballs) => void;
  logger?: Logger;
}

const rootDir = path.resolve(import.meta.dirname, '..');

export const CANONICAL_PACKAGE_NAME = '@superdoc/fonts';
export const LEGACY_PACKAGE_NAME = '@superdoc-dev/fonts';

export const KNOWN_ARTIFACT_VIOLATIONS: readonly string[] = Object.freeze([
  'dist/superdoc-fonts.min.js: contains a sourceMappingURL reference',
  'dist/superdoc-fonts.min.js.map: source map files are not allowed in published artifacts',
  'package.json: exports...source uses a "source" export condition',
  'src/asset-urls.ts: raw source file (.ts/.tsx/.mts/.cts/.vue) is not allowed in published artifacts',
  'src/bundled-families.ts: raw source file (.ts/.tsx/.mts/.cts/.vue) is not allowed in published artifacts',
  'src/bundled-files.ts: raw source file (.ts/.tsx/.mts/.cts/.vue) is not allowed in published artifacts',
  'src/cdn-entry.test.ts: raw source file (.ts/.tsx/.mts/.cts/.vue) is not allowed in published artifacts',
  'src/cdn-entry.ts: raw source file (.ts/.tsx/.mts/.cts/.vue) is not allowed in published artifacts',
  'src/curation.ts: raw source file (.ts/.tsx/.mts/.cts/.vue) is not allowed in published artifacts',
  'src/index.test.ts: raw source file (.ts/.tsx/.mts/.cts/.vue) is not allowed in published artifacts',
  'src/index.ts: raw source file (.ts/.tsx/.mts/.cts/.vue) is not allowed in published artifacts',
]);

export const assertNoLeakedMarkers = (tarballPath: string, label: string): void => {
  const entries = childProcess
    .execFileSync('tar', ['-tzf', tarballPath], { encoding: 'utf8' })
    .split('\n')
    .map((entry) => entry.trim())
    .filter((entry) => /\.(?:ts|map)$/u.test(entry));

  const findings: string[] = [];

  for (const entry of entries) {
    const contents = childProcess.execFileSync('tar', ['-xzOf', tarballPath, entry], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });

    const relPath = entry.replace(/^package\//u, '');

    for (const marker of PRIVATE_SOURCE_PATH_MARKERS) {
      if (contents.includes(marker)) {
        findings.push(`${relPath}: contains private source path "${marker}"`);
      }
    }

    for (const marker of ABSOLUTE_PATH_MARKERS) {
      if (marker.test(contents)) {
        findings.push(`${relPath}: contains an absolute build path (${marker})`);
      }
    }
  }

  if (findings.length > 0) {
    throw new Error(
      `${label} has leaked markers inside baseline-exempted files:\n` +
        `${findings.map((f) => `  - ${f}`).join('\n')}\n` +
        'The baseline exempts these files from type checks, not from content checks.',
    );
  }
};

export const assertOnlyKnownViolations = (tarballPath: string, label: string, logger: Logger = console): void => {
  assertNoLeakedMarkers(tarballPath, label);

  const { violations } = auditTarball(tarballPath, { label });

  const unexpected = violations.filter((v) => !KNOWN_ARTIFACT_VIOLATIONS.includes(v));
  const resolved = KNOWN_ARTIFACT_VIOLATIONS.filter((v) => !violations.includes(v));

  if (unexpected.length > 0) {
    throw new Error(
      `${label} failed the publish-artifact audit with violations that are not in the fonts baseline:\n` +
        `${unexpected.map((v) => `  - ${v}`).join('\n')}\n` +
        'Fix the artifact. Do not add these to KNOWN_ARTIFACT_VIOLATIONS to make the release pass.',
    );
  }

  if (resolved.length > 0) {
    throw new Error(
      `${label} no longer has these baseline violations, so their exemptions are stale:\n` +
        `${resolved.map((v) => `  - ${v}`).join('\n')}\n` +
        'Remove them from KNOWN_ARTIFACT_VIOLATIONS. A stale exemption would silently re-permit the violation later.',
    );
  }

  logger.log(`${label}: audited, baseline matched exactly (${violations.length} known violations).`);
};

export const DEPRECATION_MESSAGE =
  'This package is now published as @superdoc/fonts and is kept only as a compatibility mirror. Check https://www.npmjs.com/package/@superdoc/fonts for the release channel to install.';

const run = (command: string, args: string[], cwd: string = rootDir): void => {
  childProcess.execFileSync(command, args, { stdio: 'inherit', cwd });
};

const buildFontsPackage = (logger: Logger = console): void => {
  logger.log(`Building ${CANONICAL_PACKAGE_NAME}...`);
  run('pnpm', ['--filter', CANONICAL_PACKAGE_NAME, '--fail-if-no-match', 'build']);
};

export const publishFontsPackage = ({
  distTag = 'latest',
  version,
  build = true,
  dryRun = false,
  onTarballs,
  logger = console,
}: PublishFontsOptions = {}): PublishWithMirrorResult => {
  if (build) {
    buildFontsPackage(logger);
  }

  return publishWithMirror({
    packageDir: 'packages/fonts',
    mirrorName: LEGACY_PACKAGE_NAME,
    deprecationMessage: DEPRECATION_MESSAGE,
    tag: distTag,
    expectedVersion: version,
    dryRun,
    logger,
    onTarballs: ({ canonicalTarball, mirrorTarball }) => {
      assertOnlyKnownViolations(canonicalTarball, CANONICAL_PACKAGE_NAME, logger);
      assertOnlyKnownViolations(mirrorTarball, LEGACY_PACKAGE_NAME, logger);
      onTarballs?.({ canonicalTarball, mirrorTarball, version });
    },
  });
};

const parseArgs = (argv: string[]): { distTag: string; version: string | undefined; build: boolean } => {
  let distTag: string | undefined;
  let version: string | undefined;
  let skipBuild = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dist-tag') {
      distTag = argv[index + 1];
      index += 1;
    } else if (arg === '--version') {
      version = argv[index + 1];
      index += 1;
    } else if (arg === '--skip-build') {
      skipBuild = true;
    }
  }

  return {
    distTag: distTag || process.env.RELEASE_DIST_TAG || 'latest',
    version,
    build: !skipBuild && process.env.SKIP_BUILD !== 'true',
  };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    publishFontsPackage(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error((isRecord(error) && error.message) || error);
    process.exit(1);
  }
}

export const publish = async (_pluginConfig: unknown, context: ReleaseContext): Promise<void> => {
  const { nextRelease, logger = console } = context;
  const distTag = (nextRelease && nextRelease.channel) || 'latest';

  publishFontsPackage({
    distTag,
    version: nextRelease?.version,
    build: true,
    logger,
  });
};
