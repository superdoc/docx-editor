import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isRecord } from '../lib/object-guards.mts';
import {
  assertPlatformPackagesPublished,
  assertPlatformVersionsAligned,
  assertPublishedArtifactMatches,
  buildMirrorTarball,
  deprecateVersion,
  publishTarball,
  publishWithMirror,
  resolveWorkspacePath,
  tarballIntegrity,
  tarballShasum,
} from '../npm-mirror-publish.mts';
import type {
  MirrorTarballs,
  PackageManifest,
  PublishWithMirrorOptions,
  PublishWithMirrorResult,
} from '../npm-mirror-publish.mts';
import type { Checksums, PublishEffects } from '../npm-registry.mts';

const here = path.dirname(fileURLToPath(import.meta.url));

const silent = { log() {} };

const withTempPackage = <T,>(manifest: PackageManifest, run: (packageRoot: string, dir: string) => T): T => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mirror-test-'));
  const packageRoot = path.join(dir, 'package');
  mkdirSync(packageRoot);
  writeFileSync(path.join(packageRoot, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  try {
    return run(packageRoot, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

type RecordingEffects = PublishEffects & { calls: string[][] };

const recordingEffects = ({ packOutput = 'package.tgz' }: { packOutput?: string } = {}): RecordingEffects => {
  const calls: string[][] = [];
  return {
    calls,
    run: (command, args) => {
      calls.push([command, ...args]);
    },
    runCapture: (command, args) => {
      calls.push([command, ...args]);
      if (args[0] === 'deprecate') return '';
      const destIndex = args.indexOf('--pack-destination');
      if (destIndex !== -1) {
        writeFileSync(path.join(args[destIndex + 1], packOutput), 'stub');
      }
      return packOutput;
    },
  };
};

const sdkManifest = (overrides: Record<string, unknown> = {}): PackageManifest => ({
  name: '@superdoc/sdk',
  version: '1.22.0',
  optionalDependencies: {
    '@superdoc/sdk-darwin-arm64': '1.22.0',
    '@superdoc/sdk-linux-x64': '1.22.0',
  },
  ...overrides,
});

const SDK_PLATFORMS = ['@superdoc/sdk-darwin-arm64', '@superdoc/sdk-linux-x64'];

test('platform packages pinned to the root version pass', () => {
  assert.doesNotThrow(() =>
    assertPlatformVersionsAligned({ manifest: sdkManifest(), platformPackages: SDK_PLATFORMS }),
  );
});

test('a platform package left on an older version is rejected', () => {
  const manifest = sdkManifest({
    optionalDependencies: {
      '@superdoc/sdk-darwin-arm64': '1.22.0',
      '@superdoc/sdk-linux-x64': '1.21.1',
    },
  });

  assert.throws(
    () => assertPlatformVersionsAligned({ manifest, platformPackages: SDK_PLATFORMS }),
    /sdk-linux-x64 is pinned to 1\.21\.1, expected 1\.22\.0/u,
  );
});

test('a platform package starting a fresh version line is rejected', () => {
  const manifest = sdkManifest({
    optionalDependencies: {
      '@superdoc/sdk-darwin-arm64': '0.1.0',
      '@superdoc/sdk-linux-x64': '0.1.0',
    },
  });

  assert.throws(
    () => assertPlatformVersionsAligned({ manifest, platformPackages: SDK_PLATFORMS }),
    /pinned to 0\.1\.0, expected 1\.22\.0/u,
  );
});

test('a platform package missing from optionalDependencies is rejected', () => {
  const manifest = sdkManifest({
    optionalDependencies: { '@superdoc/sdk-darwin-arm64': '1.22.0' },
  });

  assert.throws(
    () => assertPlatformVersionsAligned({ manifest, platformPackages: SDK_PLATFORMS }),
    /sdk-linux-x64 is missing from optionalDependencies/u,
  );
});

test('every mismatch is reported at once', () => {
  const manifest = sdkManifest({
    optionalDependencies: { '@superdoc/sdk-darwin-arm64': '1.21.1' },
  });

  assert.throws(
    () => assertPlatformVersionsAligned({ manifest, platformPackages: SDK_PLATFORMS }),
    (error) =>
      error instanceof Error &&
      /darwin-arm64 is pinned to 1\.21\.1/u.test(error.message) &&
      /linux-x64 is missing/u.test(error.message),
  );
});

test('a package with no platform family skips the check', () => {
  assert.doesNotThrow(() => assertPlatformVersionsAligned({ manifest: { name: '@superdoc/fonts', version: '0.2.0' } }));
});

test('publishing is blocked until every platform package is on the registry', () => {
  const isPublished = (name: string): boolean => name !== '@superdoc/sdk-linux-x64';

  assert.throws(
    () =>
      assertPlatformPackagesPublished({
        manifest: sdkManifest(),
        platformPackages: SDK_PLATFORMS,
        isPublished,
        logger: silent,
      }),
    /sdk-linux-x64@1\.22\.0 is not on the registry/u,
  );
});

test('the preflight passes when all platform packages are present', () => {
  assert.doesNotThrow(() =>
    assertPlatformPackagesPublished({
      manifest: sdkManifest(),
      platformPackages: SDK_PLATFORMS,
      isPublished: () => true,
      logger: silent,
    }),
  );
});

test('the preflight checks the root version, not just presence', () => {
  const seen: string[] = [];
  assertPlatformPackagesPublished({
    manifest: sdkManifest(),
    platformPackages: SDK_PLATFORMS,
    isPublished: (name, version) => {
      seen.push(`${name}@${version}`);
      return true;
    },
    logger: silent,
  });

  assert.deepEqual(seen, ['@superdoc/sdk-darwin-arm64@1.22.0', '@superdoc/sdk-linux-x64@1.22.0']);
});

test('the mirror keeps new-scope platform dependencies', () => {
  withTempPackage(sdkManifest(), (packageRoot, dir) => {
    const { manifest } = buildMirrorTarball({
      packageRoot,
      mirrorName: '@superdoc-dev/sdk',
      destination: dir,
      effects: recordingEffects(),
      logger: silent,
    });

    assert.equal(manifest.name, '@superdoc-dev/sdk');
    assert.deepEqual(manifest.optionalDependencies, {
      '@superdoc/sdk-darwin-arm64': '1.22.0',
      '@superdoc/sdk-linux-x64': '1.22.0',
    });
    assert.doesNotThrow(() => assertPlatformVersionsAligned({ manifest, platformPackages: SDK_PLATFORMS }));
  });
});

test('the mirror keeps the canonical version and persists the rewrite', () => {
  withTempPackage(sdkManifest(), (packageRoot, dir) => {
    const { manifest } = buildMirrorTarball({
      packageRoot,
      mirrorName: '@superdoc-dev/sdk',
      destination: dir,
      effects: recordingEffects(),
      logger: silent,
    });

    assert.equal(manifest.version, '1.22.0');

    const onDisk = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
    assert.equal(onDisk.name, '@superdoc-dev/sdk');
    assert.equal(onDisk.publishConfig.access, 'public');
  });
});

test('the rewrite forces public access without dropping other publishConfig keys', () => {
  const manifest = sdkManifest({
    publishConfig: { access: 'restricted', registry: 'https://registry.example.com' },
  });

  withTempPackage(manifest, (packageRoot, dir) => {
    const { manifest: mirrored } = buildMirrorTarball({
      packageRoot,
      mirrorName: '@superdoc-dev/sdk',
      destination: dir,
      effects: recordingEffects(),
      logger: silent,
    });

    assert.equal(mirrored.publishConfig.access, 'public');
    assert.equal(mirrored.publishConfig.registry, 'https://registry.example.com');
  });
});

test('the rewrite changes nothing except name and access', () => {
  const manifest = sdkManifest({
    dependencies: { yjs: '^13.6.19' },
    exports: { '.': './dist/index.js' },
    files: ['dist'],
  });

  withTempPackage(manifest, (packageRoot, dir) => {
    const { manifest: mirrored } = buildMirrorTarball({
      packageRoot,
      mirrorName: '@superdoc-dev/sdk',
      destination: dir,
      effects: recordingEffects(),
      logger: silent,
    });

    assert.deepEqual(mirrored.dependencies, { yjs: '^13.6.19' });
    assert.deepEqual(mirrored.exports, { '.': './dist/index.js' });
    assert.deepEqual(mirrored.files, ['dist']);
  });
});

test('the mirror tarball is renamed so it cannot collide with the canonical one', () => {
  withTempPackage(sdkManifest(), (packageRoot, dir) => {
    const { tarballPath } = buildMirrorTarball({
      packageRoot,
      mirrorName: '@superdoc-dev/sdk',
      destination: dir,
      effects: recordingEffects({ packOutput: 'superdoc-sdk-1.22.0.tgz' }),
      logger: silent,
    });

    assert.match(path.basename(tarballPath), /^mirror-/u);
  });
});

test('publishing uploads the tarball by path, not the directory', () => {
  const effects = recordingEffects();

  publishTarball({
    tarballPath: '/tmp/pkg.tgz',
    manifest: { name: '@superdoc/fonts', version: '0.2.0' },
    tag: 'next',
    isPublished: () => false,
    effects,
    logger: silent,
  });

  const publish = effects.calls.find((call) => call[1] === 'publish');
  assert.ok(publish, 'expected a publish call');
  assert.equal(publish[2], '/tmp/pkg.tgz');
  assert.deepEqual(publish.slice(3, 7), ['--access', 'public', '--tag', 'next']);
});

test('an already-published version repairs its dist-tag instead of failing', () => {
  withTarball('published build', (tarballPath) => {
    const effects = recordingEffects();

    const result = publishTarball({
      tarballPath,
      manifest: { name: '@superdoc/fonts', version: '0.2.0' },
      tag: 'next',
      isPublished: () => true,
      getChecksums: () => ({ integrity: tarballIntegrity(tarballPath) }),
      effects,
      logger: silent,
    });

    assert.equal(result.published, false);
    assert.ok(!effects.calls.some((call) => call[1] === 'publish'));

    const distTag = effects.calls.find((call) => call[1] === 'dist-tag');
    assert.deepEqual(distTag?.slice(1), [
      'dist-tag',
      'add',
      '@superdoc/fonts@0.2.0',
      'next',
      '--registry',
      'https://registry.npmjs.org',
    ]);
  });
});

test('deprecation targets one exact version, never a range', () => {
  const effects = recordingEffects();

  deprecateVersion({
    packageName: '@superdoc-dev/fonts',
    version: '0.2.0',
    message: 'Moved to @superdoc/fonts',
    effects,
    logger: silent,
  });

  const call = effects.calls.find((entry) => entry[1] === 'deprecate');
  assert.equal(call?.[2], '@superdoc-dev/fonts@0.2.0');
  assert.equal(call?.[3], 'Moved to @superdoc/fonts');
});

test('mirror deprecation does not query metadata after npm accepts the publish', () => {
  const message = 'Moved to @superdoc/fonts';
  const effects = recordingEffects();
  const runCapture = effects.runCapture;
  effects.runCapture = (command, args) => {
    if (args[0] === 'view') throw new Error('E404 No match found for version 0.4.1');
    return runCapture(command, args);
  };
  deprecateVersion({ packageName: '@superdoc-dev/fonts', version: '0.4.1', message, effects, logger: silent });
  assert.deepEqual(effects.calls, [
    ['npm', 'deprecate', '@superdoc-dev/fonts@0.4.1', message, '--registry', 'https://registry.npmjs.org'],
  ]);
});

for (const failure of [new Error('E403 registry write denied'), new Error('ETIMEDOUT registry write')]) {
  test(`mirror deprecation does not hide a failed command: ${failure.message}`, () => {
    const effects = recordingEffects();
    effects.runCapture = (command, args) => {
      effects.calls.push([command, ...args]);
      throw failure;
    };
    assert.throws(
      () =>
        deprecateVersion({
          packageName: '@superdoc-dev/fonts',
          version: '0.4.1',
          message: 'Moved',
          effects,
          logger: silent,
        }),
      (error) => error === failure,
    );
    assert.deepEqual(effects.calls, [
      ['npm', 'deprecate', '@superdoc-dev/fonts@0.4.1', 'Moved', '--registry', 'https://registry.npmjs.org'],
    ]);
  });
}

test('mirror deprecation retries the command when npm metadata is still propagating', () => {
  const effects = recordingEffects();
  const waits: number[] = [];
  effects.runCapture = (command, args) => {
    effects.calls.push([command, ...args]);
    if (effects.calls.length <= 2) {
      throw Object.assign(new Error('npm command failed'), { stderr: 'npm error code E404' });
    }
    return '';
  };
  effects.run = effects.runCapture;

  deprecateVersion({
    packageName: '@superdoc-dev/fonts',
    version: '0.4.1',
    message: 'Moved',
    effects,
    logger: silent,
    waitForNextAttempt: (delay) => waits.push(delay),
  });

  assert.deepEqual(waits, [30_000, 30_000]);
  assert.deepEqual(
    effects.calls,
    Array.from({ length: 3 }, () => [
      'npm',
      'deprecate',
      '@superdoc-dev/fonts@0.4.1',
      'Moved',
      '--registry',
      'https://registry.npmjs.org',
    ]),
  );
});

test('mirror deprecation stops retrying when npm keeps returning 404', () => {
  const effects = recordingEffects();
  const failure = Object.assign(new Error('npm command failed'), { stderr: 'npm error code E404' });
  const waits: number[] = [];
  effects.runCapture = (command, args) => {
    effects.calls.push([command, ...args]);
    throw failure;
  };
  effects.run = effects.runCapture;

  assert.throws(
    () =>
      deprecateVersion({
        packageName: '@superdoc-dev/fonts',
        version: '0.4.1',
        message: 'Moved',
        effects,
        logger: silent,
        waitForNextAttempt: (delay) => waits.push(delay),
      }),
    (error) => error === failure,
  );

  assert.equal(effects.calls.length, 11);
  assert.deepEqual(waits, Array(10).fill(30_000));
});

const withTarball = <T,>(contents: string, run: (tarballPath: string) => T): T => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tarball-test-'));
  const tarballPath = path.join(dir, 'package.tgz');
  writeFileSync(tarballPath, contents);
  try {
    return run(tarballPath);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('local checksums are computed the way npm records them', () => {
  withTarball('hello', (tarballPath) => {
    assert.equal(tarballIntegrity(tarballPath), `sha512-${createHash('sha512').update('hello').digest('base64')}`);
    assert.equal(tarballShasum(tarballPath), createHash('sha1').update('hello').digest('hex'));
  });
});

test('resuming onto a version built from a different artifact fails closed', () => {
  withTarball('rebuilt artifact', (tarballPath) => {
    assert.throws(
      () =>
        assertPublishedArtifactMatches({
          tarballPath,
          manifest: { name: '@superdoc/fonts', version: '0.2.0' },
          getChecksums: () => ({ integrity: 'sha512-somethingElseEntirely==' }),
        }),
      /already published from a different artifact/u,
    );
  });
});

test('resuming onto the same artifact is allowed', () => {
  withTarball('same artifact', (tarballPath) => {
    const integrity = tarballIntegrity(tarballPath);
    assert.doesNotThrow(() =>
      assertPublishedArtifactMatches({
        tarballPath,
        manifest: { name: '@superdoc/fonts', version: '0.2.0' },
        getChecksums: () => ({ integrity }),
      }),
    );
  });
});

test('a version with only the legacy shasum still gets compared', () => {
  withTarball('legacy artifact', (tarballPath) => {
    assert.doesNotThrow(() =>
      assertPublishedArtifactMatches({
        tarballPath,
        manifest: { name: '@superdoc/fonts', version: '0.2.0' },
        getChecksums: () => ({ integrity: null, shasum: tarballShasum(tarballPath) }),
      }),
    );

    assert.throws(
      () =>
        assertPublishedArtifactMatches({
          tarballPath,
          manifest: { name: '@superdoc/fonts', version: '0.2.0' },
          getChecksums: () => ({ integrity: null, shasum: 'deadbeef' }),
        }),
      /already published from a different artifact/u,
    );
  });
});

test('a registry version with no checksum at all is refused, not skipped', () => {
  withTarball('anything', (tarballPath) => {
    assert.throws(
      () =>
        assertPublishedArtifactMatches({
          tarballPath,
          manifest: { name: '@superdoc/fonts', version: '0.2.0' },
          getChecksums: () => ({ integrity: null, shasum: null }),
        }),
      /Refusing to retag an unverified artifact/u,
    );
  });
});

test('resume without a checksum lookup is refused outright', () => {
  withTarball('anything', (tarballPath) => {
    assert.throws(
      () =>
        assertPublishedArtifactMatches({
          tarballPath,
          manifest: { name: '@superdoc/fonts', version: '0.2.0' },
        }),
      /no checksum lookup was provided/u,
    );
  });
});

test('the resume branch mutates nothing when identity cannot be proven', () => {
  const effects = recordingEffects();

  assert.throws(() =>
    publishTarball({
      tarballPath: '/tmp/does-not-exist.tgz',
      manifest: { name: '@superdoc/fonts', version: '0.2.0' },
      tag: 'next',
      isPublished: () => true,
      effects,
      logger: silent,
    }),
  );

  assert.deepEqual(effects.calls, []);
});

test('the resume branch refuses to retag a mismatched artifact', () => {
  withTarball('local build', (tarballPath) => {
    const effects = recordingEffects();

    assert.throws(
      () =>
        publishTarball({
          tarballPath,
          manifest: { name: '@superdoc/fonts', version: '0.2.0' },
          tag: 'next',
          isPublished: () => true,
          getChecksums: () => ({ integrity: 'sha512-differentBuild==' }),
          effects,
          logger: silent,
        }),
      /already published from a different artifact/u,
    );

    assert.deepEqual(effects.calls, []);
  });
});

interface PublishWithMirrorRun {
  manifest: PackageManifest;
  published?: Set<string>;
  divergentMirror?: boolean;
  overrides?: Partial<PublishWithMirrorOptions>;
}

function runPublishWithMirror(options: PublishWithMirrorRun & { expectThrow: RegExp }): {
  result: null;
  calls: string[][];
};
function runPublishWithMirror(options: PublishWithMirrorRun & { expectThrow?: undefined }): {
  result: PublishWithMirrorResult;
  calls: string[][];
};
function runPublishWithMirror({
  manifest,
  published = new Set(),
  divergentMirror = false,
  expectThrow,
  overrides = {},
}: PublishWithMirrorRun & { expectThrow?: RegExp | undefined }): {
  result: PublishWithMirrorResult | null;
  calls: string[][];
} {
  const workspace = mkdtempSync(path.join(os.tmpdir(), 'mirror-ws-'));
  const packageDir = '.';
  const calls: string[][] = [];
  const packedChecksums: { canonical: Checksums | null; mirror: Checksums | null } = { canonical: null, mirror: null };

  const effects: PublishEffects = {
    run: (command, args) => {
      calls.push([command, ...args]);
      if (command === 'mkdir') mkdirSync(args[1], { recursive: true });
      if (command === 'tar') {
        const dest = args[args.indexOf('-C') + 1];
        const root = path.join(dest, 'package');
        mkdirSync(root, { recursive: true });
        writeFileSync(path.join(root, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      }
    },
    runCapture: (command, args) => {
      calls.push([command, ...args]);
      if (args[0] === 'view') {
        if (args[2] === 'deprecated') return '';
        const spec = args[1];
        if (!published.has(spec)) {
          throw Object.assign(new Error('E404 Not found'), { stderr: 'npm error code E404' });
        }
        const which = spec.startsWith('@superdoc-dev/') ? 'mirror' : 'canonical';
        if (divergentMirror && which === 'mirror') {
          if (args[2] === 'dist.integrity') return 'sha512-someoneelsesbytes';
          if (args[2] === 'dist.shasum') return '0000000000000000000000000000000000000000';
        }
        if (args[2] === 'dist.integrity') return packedChecksums[which]?.integrity ?? '';
        if (args[2] === 'dist.shasum') return packedChecksums[which]?.shasum ?? '';
        return spec.split('@').pop() ?? '';
      }
      const destIndex = args.indexOf('--pack-destination');
      if (destIndex !== -1) {
        const isCanonical = command === 'pnpm';
        const name = isCanonical ? 'pkg.tgz' : 'mirror-src.tgz';
        const body = isCanonical ? 'canonical-stub' : 'mirror-stub';
        writeFileSync(path.join(args[destIndex + 1], name), body);
        packedChecksums[isCanonical ? 'canonical' : 'mirror'] = {
          integrity: `sha512-${createHash('sha512').update(body).digest('base64')}`,
          shasum: createHash('sha1').update(body).digest('hex'),
        };
        return name;
      }
      return 'pkg.tgz';
    },
  };

  const invoke = () =>
    publishWithMirror({
      packageDir,
      workspaceRoot: workspace,
      mirrorName: '@superdoc-dev/fonts',
      deprecationMessage: 'Moved to @superdoc/fonts',
      tag: 'next',
      effects,
      logger: silent,
      ...overrides,
    });

  try {
    if (expectThrow) {
      assert.throws(invoke, expectThrow);
      return { result: null, calls };
    }
    const result = publishWithMirror({
      packageDir,
      workspaceRoot: workspace,
      mirrorName: '@superdoc-dev/fonts',
      deprecationMessage: 'Moved to @superdoc/fonts',
      tag: 'next',
      effects,
      logger: silent,
      ...overrides,
    });
    return { result, calls };
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

test('dry runs audit both tarballs without publishing, retagging or deprecating', () => {
  for (const published of [new Set<string>(), new Set(['@superdoc/fonts@0.3.0', '@superdoc-dev/fonts@0.3.0'])]) {
    let audited = false;
    const { result, calls } = runPublishWithMirror({
      manifest: { name: '@superdoc/fonts', version: '0.3.0' },
      published,
      overrides: {
        dryRun: true,
        expectedVersion: '0.3.0',
        tag: 'latest',
        onTarballs: ({ canonicalTarball, mirrorTarball }) => {
          assert.ok(readFileSync(canonicalTarball).length);
          assert.ok(readFileSync(mirrorTarball).length);
          audited = true;
        },
      },
    });
    assert.equal(audited, true);
    assert.equal(result.canonical.published, false);
    assert.equal(result.mirror.published, false);
    assert.equal(calls.filter((call) => call[1] === 'publish').length, 2);
    assert.ok(calls.filter((call) => call[1] === 'publish').every((call) => call.includes('--dry-run')));
    assert.ok(calls.every((call) => !['deprecate', 'dist-tag'].includes(call[1])));
  }
});

const fontsManifest = { name: '@superdoc/fonts', version: '0.2.0' };

test('canonical publishes before the mirror, and the mirror is deprecated last', () => {
  const { calls } = runPublishWithMirror({ manifest: fontsManifest });

  const sequence = calls
    .filter((call) => call[1] === 'publish' || call[1] === 'deprecate')
    .map((call) => `${call[1]} ${call[2]}`);

  assert.equal(sequence.length, 3);
  assert.match(sequence[0], /^publish .*\/pkg\.tgz$/u);
  assert.match(sequence[1], /^publish .*\/mirror-/u);
  assert.equal(sequence[2], 'deprecate @superdoc-dev/fonts@0.2.0');
});

test('both names publish at the same version', () => {
  const { result } = runPublishWithMirror({ manifest: fontsManifest });

  assert.equal(result.version, '0.2.0');
  assert.equal(result.canonical.name, '@superdoc/fonts');
  assert.equal(result.mirror.name, '@superdoc-dev/fonts');
  assert.ok(result.canonical.published);
  assert.ok(result.mirror.published);
});

test('an audit callback sees both tarballs before anything is published', () => {
  const observed: Array<MirrorTarballs & { publishesSoFar: number }> = [];
  const { calls } = runPublishWithMirror({
    manifest: fontsManifest,
    overrides: {
      onTarballs: (tarballs) => {
        observed.push({ ...tarballs, publishesSoFar: 0 });
      },
    },
  });

  const [seen] = observed;
  assert.ok(seen, 'expected onTarballs to be called');
  assert.equal(path.basename(seen.canonicalTarball), 'pkg.tgz');
  assert.match(path.basename(seen.mirrorTarball), /^mirror-/u);
  assert.equal(seen.version, '0.2.0');
  assert.ok(calls.some((call) => call[1] === 'publish'));
});

test('an audit failure stops the release before any publish', () => {
  assert.throws(
    () =>
      runPublishWithMirror({
        manifest: fontsManifest,
        overrides: {
          onTarballs: () => {
            throw new Error('artifact contains a source map');
          },
        },
      }),
    /artifact contains a source map/u,
  );
});

test('a packed version other than the requested one publishes nothing', () => {
  const { calls } = runPublishWithMirror({
    manifest: fontsManifest,
    overrides: { expectedVersion: '0.3.0-next.1' },
    expectThrow: /packed version 0\.2\.0 does not match the requested 0\.3\.0-next\.1/u,
  });

  assert.deepEqual(
    calls.filter((call) => call[1] === 'publish' || call[1] === 'dist-tag' || call[1] === 'deprecate'),
    [],
    'nothing may publish, retag, or deprecate on a version mismatch',
  );
});

test('a packed version matching the requested one releases normally', () => {
  const { result } = runPublishWithMirror({
    manifest: fontsManifest,
    overrides: { expectedVersion: '0.2.0' },
  });

  assert.equal(result.version, '0.2.0');
  assert.ok(result.canonical.published);
  assert.ok(result.mirror.published);
});

test('omitting the requested version leaves the packed version unchallenged', () => {
  const { result } = runPublishWithMirror({ manifest: fontsManifest });

  assert.equal(result.version, '0.2.0');
});

test('a mirror name equal to the canonical name is rejected', () => {
  assert.throws(
    () =>
      runPublishWithMirror({
        manifest: fontsManifest,
        overrides: { mirrorName: '@superdoc/fonts' },
      }),
    /matches the canonical package name/u,
  );
});

test('a mirror without a deprecation message is rejected', () => {
  assert.throws(
    () =>
      runPublishWithMirror({
        manifest: fontsManifest,
        overrides: { deprecationMessage: '' },
      }),
    /deprecationMessage is required/u,
  );
});

test('the temp directory is cleaned up even when the release fails', () => {
  const before = new Set(readdirSync(os.tmpdir()).filter((entry) => entry.startsWith('superdoc-mirror-')));

  assert.throws(() =>
    runPublishWithMirror({
      manifest: fontsManifest,
      overrides: {
        onTarballs: () => {
          throw new Error('audit failed');
        },
      },
    }),
  );

  const after = readdirSync(os.tmpdir()).filter((entry) => entry.startsWith('superdoc-mirror-') && !before.has(entry));

  assert.deepEqual(after, []);
});

test('a resumed release retags instead of republishing', () => {
  const { calls, result } = runPublishWithMirror({
    manifest: fontsManifest,
    published: new Set(['@superdoc/fonts@0.2.0']),
  });

  assert.equal(result.canonical.published, false);
  assert.equal(result.mirror.published, true);

  const publishes = calls.filter((call) => call[1] === 'publish');
  assert.equal(publishes.length, 1);
  assert.match(path.basename(publishes[0][2]), /^mirror-/u);

  assert.ok(calls.some((call) => call[1] === 'dist-tag' && call[3] === '@superdoc/fonts@0.2.0'));
});

test('a divergent published mirror aborts before the canonical publish', () => {
  const { calls } = runPublishWithMirror({
    manifest: fontsManifest,
    published: new Set(['@superdoc-dev/fonts@0.2.0']),
    divergentMirror: true,
    expectThrow: /already published .*different artifact|does not match/iu,
  });

  assert.deepEqual(
    calls.filter((call) => call[1] === 'publish' || call[1] === 'deprecate'),
    [],
  );
});

test('a divergent published mirror aborts before the audit callback runs', () => {
  let seen = false;
  runPublishWithMirror({
    manifest: fontsManifest,
    published: new Set(['@superdoc-dev/fonts@0.2.0']),
    divergentMirror: true,
    overrides: {
      onTarballs: () => {
        seen = true;
      },
    },
    expectThrow: /already published .*different artifact|does not match/iu,
  });

  assert.equal(seen, false);
});

test('a matching published mirror still lets the canonical half publish', () => {
  const { result, calls } = runPublishWithMirror({
    manifest: fontsManifest,
    published: new Set(['@superdoc-dev/fonts@0.2.0']),
  });

  assert.equal(result.canonical.published, true);
  assert.equal(result.mirror.published, false);

  const publishes = calls.filter((call) => call[1] === 'publish');
  assert.equal(publishes.length, 1);
  assert.match(path.basename(publishes[0][2]), /^pkg\.tgz$/u);
});

test('a packageDir inside the repository resolves', () => {
  assert.ok(resolveWorkspacePath('packages/fonts').endsWith(path.join('packages', 'fonts')));
});

test('a packageDir that escapes the repository is rejected', () => {
  for (const escape of ['../../etc', 'packages/../../..', '/tmp', '../']) {
    assert.throws(
      () => resolveWorkspacePath(escape),
      /must stay inside the repository/u,
      `expected ${escape} to be rejected`,
    );
  }
});

test('a mirror pack that overwrites the canonical tarball is refused', () => {
  withTempPackage(sdkManifest(), (packageRoot, dir) => {
    const collidingPath = path.join(dir, 'package.tgz');

    assert.throws(
      () =>
        buildMirrorTarball({
          packageRoot,
          mirrorName: '@superdoc-dev/sdk',
          destination: dir,
          canonicalTarballPath: collidingPath,
          effects: recordingEffects(),
          logger: silent,
        }),
      /overwrote the canonical tarball/u,
    );
  });
});

test('a symlink inside the repository that points outside is rejected', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'symlink-root-'));
  const outside = mkdtempSync(path.join(os.tmpdir(), 'symlink-outside-'));

  try {
    try {
      symlinkSync(outside, path.join(root, 'link'), 'junction');
    } catch (error) {
      t.skip(`cannot create a directory symlink here: ${isRecord(error) ? (error.code ?? error.message) : error}`);
      return;
    }

    assert.throws(
      () => resolveWorkspacePath('link', root),
      /must stay inside the repository/u,
      'a symlink escaping the root must be refused',
    );

    mkdirSync(path.join(root, 'real-package'));
    assert.doesNotThrow(() => resolveWorkspacePath('real-package', root));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('a path that does not exist yet is still checked lexically', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'symlink-root-'));

  try {
    assert.doesNotThrow(() => resolveWorkspacePath('not/created/yet', root));
    assert.throws(() => resolveWorkspacePath('../escape', root), /must stay inside/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
