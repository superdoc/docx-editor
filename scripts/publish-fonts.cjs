#!/usr/bin/env node

const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { auditTarball } = require('./audit-publish-artifact.mjs');
const { publishWithMirror } = require('./npm-mirror-publish.cjs');

const rootDir = path.resolve(__dirname, '..');

const CANONICAL_PACKAGE_NAME = '@superdoc/fonts';
const LEGACY_PACKAGE_NAME = '@superdoc-dev/fonts';

const KNOWN_ARTIFACT_VIOLATIONS = Object.freeze([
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

const {
  ABSOLUTE_PATH_MARKERS,
  PRIVATE_SOURCE_PATH_MARKERS,
} = require('./audit-publish-artifact.mjs');

const assertNoLeakedMarkers = (tarballPath, label) => {
  const entries = execFileSync('tar', ['-tzf', tarballPath], { encoding: 'utf8' })
    .split('\n')
    .map((entry) => entry.trim())
    .filter((entry) => /\.(?:ts|map)$/u.test(entry));

  const findings = [];

  for (const entry of entries) {
    const contents = execFileSync('tar', ['-xzOf', tarballPath, entry], {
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

const assertOnlyKnownViolations = (tarballPath, label, logger = console) => {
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

const DEPRECATION_MESSAGE =
  'This package is now published as @superdoc/fonts and is kept only as a compatibility mirror. Check https://www.npmjs.com/package/@superdoc/fonts for the release channel to install.';

const run = (command, args, cwd = rootDir) => {
  execFileSync(command, args, { stdio: 'inherit', cwd });
};

const buildFontsPackage = (logger = console) => {
  logger.log(`Building ${CANONICAL_PACKAGE_NAME}...`);
  run('pnpm', ['--filter', CANONICAL_PACKAGE_NAME, '--fail-if-no-match', 'build']);
};

const publishFontsPackage = ({
  distTag = 'latest',
  version,
  build = true,
  dryRun = false,
  onTarballs,
  logger = console,
} = {}) => {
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

const parseArgs = (argv) => {
  let distTag;
  let version;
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

if (require.main === module) {
  try {
    publishFontsPackage(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message || error);
    process.exit(1);
  }
}

module.exports = {
  CANONICAL_PACKAGE_NAME,
  DEPRECATION_MESSAGE,
  assertNoLeakedMarkers,
  KNOWN_ARTIFACT_VIOLATIONS,
  LEGACY_PACKAGE_NAME,
  assertOnlyKnownViolations,
  publish: async (_pluginConfig, context) => {
    const { nextRelease, logger = console } = context;
    const distTag = (nextRelease && nextRelease.channel) || 'latest';

    publishFontsPackage({
      distTag,
      version: nextRelease && nextRelease.version,
      build: true,
      logger,
    });
  },
  publishFontsPackage,
};
