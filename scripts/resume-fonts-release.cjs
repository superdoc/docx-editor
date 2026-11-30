#!/usr/bin/env node
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const {
  CANONICAL_PACKAGE_NAME,
  LEGACY_PACKAGE_NAME,
  publishFontsPackage,
} = require('./publish-fonts.cjs');

const rootDir = path.resolve(__dirname, '..');

const defaultRegistry = () => process.env.NPM_CONFIG_REGISTRY || 'https://registry.npmjs.org';

const defaultEffects = {
  runCapture: (command, args) =>
    execFileSync(command, args, { cwd: rootDir, encoding: 'utf8' }).trim(),
  publish: publishFontsPackage,
};

const viewField = (spec, field, effects) => {
  try {
    return effects.runCapture('npm', ['view', spec, field, '--registry', defaultRegistry()]);
  } catch {
    return null;
  }
};

const resumeFontsRelease = ({
  version,
  distTag = 'latest',
  canonicalName = CANONICAL_PACKAGE_NAME,
  mirrorName = LEGACY_PACKAGE_NAME,
  build = true,
  effects = defaultEffects,
  logger = console,
} = {}) => {
  if (!version) throw new Error('version is required');

  const spec = `${mirrorName}@${version}`;
  const published = viewField(spec, 'version', effects);
  const deprecated = published === null ? null : viewField(spec, 'deprecated', effects);

  const canonicalSpec = `${canonicalName}@${version}`;
  const canonicalPublished = viewField(canonicalSpec, 'version', effects);

  if (canonicalPublished && published && deprecated) {
    logger.log(`${canonicalSpec} and ${spec} are published and the mirror is deprecated; the release is complete.`);
    return { resumed: false, reason: 'already-complete' };
  }

  logger.log(
    published === null || canonicalPublished === null
      ? `${canonicalSpec} or ${spec} could not be read; resuming the publish to be sure it is complete.`
      : `${version} is incomplete (canonical: ${Boolean(canonicalPublished)}, mirror: ${Boolean(published)}, deprecated: ${Boolean(deprecated)}); resuming the publish.`,
  );

  effects.publish({ distTag, version, build, logger });

  return {
    resumed: true,
    reason: published === null || canonicalPublished === null ? 'unreadable' : 'incomplete',
  };
};

module.exports = { resumeFontsRelease, viewField };

if (require.main === module) {
  const flag = (name) => {
    const index = process.argv.indexOf(name);
    return index === -1 ? undefined : process.argv[index + 1];
  };

  try {
    resumeFontsRelease({ version: flag('--version'), distTag: flag('--dist-tag') || 'latest' });
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
}
