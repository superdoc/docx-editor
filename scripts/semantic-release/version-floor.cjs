/* eslint-env node */
// Version floor for packages whose npm history is ahead of their git tags.
//
// semantic-release computes the next version from the newest release tag it
// can reach. When a version was published without a tag (for example by a
// manual recovery), that tag lookup is behind npm, so the computed version can
// be one that already exists or one below the highest published version.
// Publishing it, or adding a dist-tag to the existing tarball, would move
// `latest` backwards.
//
// The floor is the highest stable (non-prerelease) version on npm:
//
//   - a new release must be strictly above it;
//   - an already-published version may only have its dist-tag re-applied when
//     it is the floor itself, which is what an interrupted publish recovers.
//
// Use it as a semantic-release plugin, so a bad version fails in
// verifyRelease before any commit or tag is pushed:
//
//   ['../../scripts/semantic-release/version-floor.cjs', { packageName: '@superdoc-dev/react' }]
//
// npm-publish-package.cjs runs the same check (with re-tagging allowed) when
// called with `versionFloor: true`, which covers the release-recovery path.

const { execFileSync } = require('node:child_process');

const STABLE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const ANY_VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseVersion(version) {
  const match = ANY_VERSION.exec(String(version));
  if (!match) {
    throw new Error(`Not a semantic version: "${version}"`);
  }
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ?? null,
  };
}

// Orders two versions by their core, then puts a prerelease below the stable
// version with the same core. Prerelease identifiers are not compared with
// each other: the floor is always a stable version, so that order never
// decides a result here.
function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let i = 0; i < 3; i += 1) {
    if (left.core[i] !== right.core[i]) return left.core[i] < right.core[i] ? -1 : 1;
  }
  if (left.prerelease === right.prerelease) return 0;
  if (left.prerelease === null) return 1;
  if (right.prerelease === null) return -1;
  return 0;
}

function highestStableVersion(publishedVersions) {
  return publishedVersions
    .filter((version) => STABLE_VERSION.test(version))
    .reduce(
      (highest, version) => (highest === null || compareVersions(version, highest) > 0 ? version : highest),
      null,
    );
}

// Returns null when `version` may be published (or, with allowRetag, have its
// dist-tag re-applied), and an explanation when it may not.
function versionFloorViolation({ packageName, version, publishedVersions, allowRetag = false }) {
  const floor = highestStableVersion(publishedVersions);
  const label = `${packageName}@${version}`;

  if (publishedVersions.includes(version)) {
    if (allowRetag && version === floor) return null;
    return (
      `${label} is already published, and the highest published version is ${floor ?? 'none'}. ` +
      (allowRetag
        ? 'Only the highest published version may have its dist-tag re-applied; tagging an older one moves the tag backwards.'
        : 'A release must publish a new version; re-tagging the existing one would move the dist-tag back to it.')
    );
  }

  if (floor !== null && compareVersions(version, floor) <= 0) {
    return (
      `${label} is not above ${floor}, the highest version already published. ` +
      'Releasing it would move the dist-tag backwards. The release tags are probably behind npm: ' +
      `tag the commit that matches ${floor} so the next version is computed from it.`
    );
  }

  return null;
}

function assertVersionFloor(options) {
  const violation = versionFloorViolation(options);
  if (violation) {
    throw new Error(`Version floor: ${violation}`);
  }
}

const isNotFoundError = (error) =>
  /E404|Not found|not found|No match found/i.test(
    [error?.stderr, error?.stdout, error?.message].filter(Boolean).join('\n'),
  );

// Every version npm lists for the package, or [] when the package has never
// been published. Any other lookup failure throws: the floor fails closed.
function fetchPublishedVersions(
  packageName,
  { registry = process.env.NPM_CONFIG_REGISTRY || 'https://registry.npmjs.org' } = {},
) {
  let output;
  try {
    output = execFileSync('pnpm', ['view', packageName, 'versions', '--json', '--registry', registry], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
  } catch (error) {
    if (isNotFoundError(error)) return [];
    throw new Error(`Version floor: could not read published versions of ${packageName}: ${error.message || error}`);
  }
  const parsed = JSON.parse(output.trim() || '[]');
  return Array.isArray(parsed) ? parsed : [parsed];
}

async function verifyRelease(pluginConfig = {}, context = {}) {
  const { packageName } = pluginConfig;
  if (!packageName) {
    throw new Error('Version floor: the plugin needs a packageName option.');
  }
  const version = context.nextRelease?.version;
  const publishedVersions = (pluginConfig.fetchPublishedVersions ?? fetchPublishedVersions)(packageName);
  assertVersionFloor({ packageName, version, publishedVersions });
  context.logger?.log?.(
    `Version floor: ${packageName}@${version} is above ${highestStableVersion(publishedVersions) ?? 'no published version'}.`,
  );
}

module.exports = {
  assertVersionFloor,
  compareVersions,
  fetchPublishedVersions,
  highestStableVersion,
  verifyRelease,
  versionFloorViolation,
};
