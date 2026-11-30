#!/usr/bin/env node

const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  defaultEffects,
  defaultRegistry,
  isVersionLookupNotFoundError,
  makeChecksumLookup,
  makeRegistryLookup,
  rootDir,
  tarballIntegrity,
  tarballShasum,
} = require('./npm-registry.cjs');

const assertPublishedArtifactMatches = ({ tarballPath, manifest, getChecksums }) => {
  if (typeof getChecksums !== 'function') {
    throw new Error(
      `${manifest.name}@${manifest.version} is already published, but no checksum lookup was provided to prove it matches this build.`,
    );
  }

  const remote = getChecksums(manifest.name, manifest.version) || {};
  const comparisons = [
    { field: 'dist.integrity', remote: remote.integrity, local: () => tarballIntegrity(tarballPath) },
    { field: 'dist.shasum', remote: remote.shasum, local: () => tarballShasum(tarballPath) },
  ].filter((entry) => entry.remote);

  if (comparisons.length === 0) {
    throw new Error(
      `${manifest.name}@${manifest.version} is already published, but the registry reports no ` +
        'dist.integrity or dist.shasum to compare against. Refusing to retag an unverified artifact.',
    );
  }

  for (const { field, remote: recorded, local } of comparisons) {
    const computed = local();
    if (computed !== recorded) {
      throw new Error(
        `${manifest.name}@${manifest.version} is already published from a different artifact.\n` +
          `  registry ${field}: ${recorded}\n` +
          `  local    ${field}: ${computed}\n` +
          'Publish a new version rather than resuming against a changed build.',
      );
    }
  }
};

const assertPackedVersion = ({ manifest, expectedVersion }) => {
  if (!expectedVersion || manifest.version === expectedVersion) return;

  throw new Error(
    `${manifest.name} packed version ${manifest.version} does not match the requested ${expectedVersion}.\n` +
      'The checkout cannot produce the requested version, so publishing it would upload or retag the wrong release.\n' +
      'Release from a tree whose manifest is at the requested version.',
  );
};

const assertPlatformVersionsAligned = ({ manifest, platformPackages = [] }) => {
  if (platformPackages.length === 0) return;

  const optional = manifest.optionalDependencies || {};
  const mismatches = [];

  for (const platformName of platformPackages) {
    const pinned = optional[platformName];
    if (!pinned) {
      mismatches.push(`${platformName} is missing from optionalDependencies`);
      continue;
    }
    if (pinned !== manifest.version) {
      mismatches.push(`${platformName} is pinned to ${pinned}, expected ${manifest.version}`);
    }
  }

  if (mismatches.length > 0) {
    throw new Error(
      `${manifest.name}@${manifest.version} platform version mismatch:\n  ${mismatches.join('\n  ')}`,
    );
  }
};

const assertPlatformPackagesPublished = ({
  manifest,
  platformPackages = [],
  isPublished,
  logger = console,
}) => {
  if (platformPackages.length === 0) return;

  const missing = platformPackages.filter((name) => !isPublished(name, manifest.version));

  if (missing.length > 0) {
    throw new Error(
      `${manifest.name}@${manifest.version} cannot publish before its platform packages:\n  ` +
        `${missing.map((name) => `${name}@${manifest.version} is not on the registry`).join('\n  ')}`,
    );
  }

  logger.log(`All ${platformPackages.length} platform packages present at ${manifest.version}.`);
};

const realpathOfNearestExisting = (target) => {
  let current = target;
  const missing = [];

  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) return target;
    missing.unshift(path.basename(current));
    current = parent;
  }

  return path.join(realpathSync(current), ...missing);
};

const resolveWorkspacePath = (packageDir, workspaceRoot = rootDir) => {
  const root = path.resolve(workspaceRoot);
  const resolved = path.resolve(root, packageDir);

  const realRoot = existsSync(root) ? realpathSync(root) : root;
  const realResolved = realpathOfNearestExisting(resolved);
  const withinRoot =
    realResolved === realRoot || realResolved.startsWith(`${realRoot}${path.sep}`);

  if (!withinRoot) {
    throw new Error(`packageDir must stay inside the repository, got: ${packageDir}`);
  }

  return resolved;
};

const findTarball = (packOutput) => {
  const line = packOutput
    .split('\n')
    .map((entry) => entry.trim())
    .find((entry) => entry.endsWith('.tgz'));

  if (!line) throw new Error(`Could not find a .tgz in pack output:\n${packOutput}`);
  return line;
};

const packAndExtract = ({
  packageDir,
  destination,
  workspaceRoot,
  effects = defaultEffects,
  logger = console,
}) => {
  const cwd = resolveWorkspacePath(packageDir, workspaceRoot);
  logger.log(`Packing ${packageDir}...`);

  const packOutput = effects.runCapture('pnpm', ['pack', '--pack-destination', destination], cwd);
  const tarballLine = findTarball(packOutput);
  const tarballPath = path.isAbsolute(tarballLine)
    ? tarballLine
    : path.join(destination, tarballLine);

  const extractDir = path.join(destination, 'extracted');
  mkdirSync(extractDir, { recursive: true });
  effects.run('tar', ['-xzf', tarballPath, '-C', extractDir], destination);

  return { tarballPath, packageRoot: path.join(extractDir, 'package') };
};

const readManifest = (packageRoot) =>
  JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));

const buildMirrorTarball = ({
  packageRoot,
  mirrorName,
  destination,
  canonicalTarballPath,
  effects = defaultEffects,
  logger = console,
}) => {
  const manifestPath = path.join(packageRoot, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  manifest.name = mirrorName;
  manifest.publishConfig = { ...manifest.publishConfig, access: 'public' };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  logger.log(`Packing mirror ${mirrorName}...`);
  const packOutput = effects.runCapture(
    'npm',
    ['pack', '--ignore-scripts', '--pack-destination', destination],
    packageRoot,
  );
  const tarballLine = findTarball(packOutput);
  const packed = path.isAbsolute(tarballLine) ? tarballLine : path.join(destination, tarballLine);

  const mirrorPath = path.join(destination, `mirror-${path.basename(packed)}`);

  if (packed === canonicalTarballPath) {
    throw new Error(
      `Mirror pack overwrote the canonical tarball at ${packed}. ` +
        'The two package names produce the same tarball filename; pack them into separate directories.',
    );
  }

  renameSync(packed, mirrorPath);

  return { manifest, tarballPath: mirrorPath };
};

const assertResumableArtifacts = ({ entries, isPublished, getChecksums }) => {
  for (const { tarballPath, manifest } of entries) {
    if (isPublished(manifest.name, manifest.version)) {
      assertPublishedArtifactMatches({ tarballPath, manifest, getChecksums });
    }
  }
};

const publishTarball = ({
  tarballPath,
  manifest,
  tag,
  isPublished,
  getChecksums,
  effects = defaultEffects,
  logger = console,
}) => {
  if (isPublished(manifest.name, manifest.version)) {
    assertPublishedArtifactMatches({ tarballPath, manifest, getChecksums });

    logger.log(
      `${manifest.name}@${manifest.version} already published from this artifact, ensuring dist-tag "${tag}".`,
    );
    effects.run(
      'npm',
      ['dist-tag', 'add', `${manifest.name}@${manifest.version}`, tag, '--registry', defaultRegistry()],
      rootDir,
    );
    return { published: false };
  }

  logger.log(`Publishing ${manifest.name}@${manifest.version} with dist-tag "${tag}"...`);
  effects.run(
    'npm',
    ['publish', tarballPath, '--access', 'public', '--tag', tag, '--registry', defaultRegistry()],
    rootDir,
  );
  return { published: true };
};

const deprecateVersion = ({
  packageName,
  version,
  message,
  effects = defaultEffects,
  logger = console,
  waitForNextAttempt = (delayMs) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs),
}) => {
  logger.log(`Deprecating ${packageName}@${version}...`);
  for (let attempt = 1; attempt <= 11; attempt += 1) {
    try {
      const output = effects.runCapture(
        'npm',
        ['deprecate', `${packageName}@${version}`, message, '--registry', defaultRegistry()],
        rootDir,
      );
      if (output) logger.log(output);
      return;
    } catch (error) {
      if (!isVersionLookupNotFoundError(error) || attempt === 11) throw error;
      logger.log(`${packageName}@${version} is not visible to npm deprecate yet; retrying in 30 seconds (${attempt}/11).`);
      waitForNextAttempt(30_000);
    }
  }
};

const publishWithMirror = ({
  packageDir,
  workspaceRoot,
  mirrorName,
  deprecationMessage,
  tag = 'latest',
  expectedVersion,
  platformPackages = [],
  dryRun = false,
  onTarballs,
  effects = defaultEffects,
  logger = console,
}) => {
  if (!mirrorName) throw new Error('mirrorName is required');
  if (!deprecationMessage) {
    throw new Error('deprecationMessage is required: a mirror must tell consumers where to go');
  }

  const isPublished = makeRegistryLookup(effects);
  const getChecksums = makeChecksumLookup(effects);
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'superdoc-mirror-'));

  try {
    const { tarballPath: canonicalTarball, packageRoot } = packAndExtract({
      packageDir,
      destination: tempDir,
      workspaceRoot,
      effects,
      logger,
    });
    const canonical = readManifest(packageRoot);

    if (canonical.name === mirrorName) {
      throw new Error(`Mirror name ${mirrorName} matches the canonical package name`);
    }

    assertPackedVersion({ manifest: canonical, expectedVersion });

    assertPlatformVersionsAligned({ manifest: canonical, platformPackages });
    assertPlatformPackagesPublished({
      manifest: canonical,
      platformPackages,
      isPublished,
      logger,
    });

    const { manifest: mirrored, tarballPath: mirrorTarball } = buildMirrorTarball({
      packageRoot,
      mirrorName,
      destination: tempDir,
      canonicalTarballPath: canonicalTarball,
      effects,
      logger,
    });
    assertPlatformVersionsAligned({ manifest: mirrored, platformPackages });

    assertResumableArtifacts({
      entries: [
        { tarballPath: canonicalTarball, manifest: canonical },
        { tarballPath: mirrorTarball, manifest: mirrored },
      ],
      isPublished,
      getChecksums,
    });

    if (onTarballs) {
      onTarballs({ canonicalTarball, mirrorTarball, version: canonical.version });
    }

    if (dryRun) {
      for (const tarball of [canonicalTarball, mirrorTarball]) {
        effects.run('npm', ['publish', tarball, '--dry-run', '--access', 'public', '--tag', tag, '--registry', defaultRegistry()], rootDir);
      }
      return {
        version: canonical.version,
        canonical: { name: canonical.name, published: false },
        mirror: { name: mirrorName, published: false },
      };
    }

    const canonicalResult = publishTarball({
      tarballPath: canonicalTarball,
      manifest: canonical,
      tag,
      isPublished,
      getChecksums,
      effects,
      logger,
    });
    const mirrorResult = publishTarball({
      tarballPath: mirrorTarball,
      manifest: mirrored,
      tag,
      isPublished,
      getChecksums,
      effects,
      logger,
    });

    deprecateVersion({
      packageName: mirrorName,
      version: mirrored.version,
      message: deprecationMessage,
      effects,
      logger,
    });

    return {
      version: canonical.version,
      canonical: { name: canonical.name, published: canonicalResult.published },
      mirror: { name: mirrorName, published: mirrorResult.published },
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
};

module.exports = {
  assertPackedVersion,
  assertPlatformPackagesPublished,
  resolveWorkspacePath,
  assertPlatformVersionsAligned,
  assertPublishedArtifactMatches,
  buildMirrorTarball,
  defaultEffects,
  deprecateVersion,
  makeChecksumLookup,
  makeRegistryLookup,
  packAndExtract,
  publishTarball,
  assertResumableArtifacts,
  publishWithMirror,
  tarballIntegrity,
  tarballShasum,
};
