import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  compareVersions,
  highestStableVersion,
  verifyRelease,
  versionFloorViolation,
} = require('../semantic-release/version-floor.cjs');

const REACT = '@superdoc-dev/react';

// @superdoc-dev/react on npm when the floor was added: 1.18.0 to 1.18.2 have no
// react-v tag on the OSS stable branch, whose newest tag is react-v1.17.1, and
// 2.0.0-next.* are abandoned V2 previews.
const PUBLISHED = [
  '1.16.0',
  '1.16.1-next.4',
  '1.16.1',
  '1.16.2',
  '1.17.0',
  '1.17.1',
  '1.18.0',
  '1.18.1',
  '1.18.2',
  '2.0.0-next.1',
  '2.0.0-next.4',
];

const release = (version, publishedVersions = PUBLISHED) =>
  verifyRelease(
    { packageName: REACT, fetchPublishedVersions: () => publishedVersions },
    { nextRelease: { version }, logger: { log() {} } },
  );

test('the floor is the highest stable version, ignoring prereleases above it', () => {
  assert.equal(highestStableVersion(PUBLISHED), '1.18.2');
  assert.equal(highestStableVersion([]), null);
  assert.equal(highestStableVersion(['2.0.0-next.1']), null);
});

test('versions order by core, with a prerelease below its stable version', () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.18.2', '1.18.2'), 0);
  assert.equal(compareVersions('1.19.0-next.1', '1.18.2'), 1);
  assert.equal(compareVersions('1.18.2-next.1', '1.18.2'), -1);
  assert.throws(() => compareVersions('latest', '1.0.0'), /Not a semantic version/);
});

test('a release computed from react-v1.17.1 is refused: 1.17.2 is below npm', async () => {
  await assert.rejects(release('1.17.2'), /1\.17\.2 is not above 1\.18\.2/);
});

test('a release of a version npm already has is refused: 1.18.0 would re-tag it', async () => {
  await assert.rejects(release('1.18.0'), /1\.18\.0 is already published/);
  await assert.rejects(release('1.18.2'), /1\.18\.2 is already published/);
});

test('a release above the highest published version passes', async () => {
  await release('1.18.3');
  await release('1.19.0');
});

test('a package with nothing on npm has no floor', async () => {
  await release('1.0.0', []);
});

test('the plugin fails closed without a package name', async () => {
  await assert.rejects(verifyRelease({}, { nextRelease: { version: '9.9.9' } }), /packageName/);
});

test('recovery may re-apply the dist-tag to the highest version only', () => {
  const retag = (version) =>
    versionFloorViolation({ packageName: REACT, version, publishedVersions: PUBLISHED, allowRetag: true });
  assert.equal(retag('1.18.2'), null);
  assert.match(retag('1.18.0'), /Only the highest published version/);
  assert.match(retag('2.0.0-next.4'), /Only the highest published version/);
  assert.match(retag('1.17.2'), /not above 1\.18\.2/);
  assert.equal(retag('1.18.3'), null);
});

test('the React release config runs the floor for its own package', () => {
  const config = readFileSync(new URL('../../packages/react/.releaserc.cjs', import.meta.url), 'utf8');
  assert.match(
    config,
    /\[\s*'\.\.\/\.\.\/scripts\/semantic-release\/version-floor\.cjs',\s*\{\s*packageName:\s*'@superdoc-dev\/react'\s*\}\s*\]/,
  );
});

// publishPackage shells out to pnpm. A fake pnpm on PATH answers `view` from a
// fixed version list and records every other call, so the test proves what
// would have reached npm.
function withFakePnpm(publishedVersions, run) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'version-floor-'));
  const log = path.join(dir, 'calls.log');
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(
    path.join(bin, 'pnpm'),
    `#!/bin/sh
echo "$*" >> "${log}"
if [ "$1" = "view" ]; then
  case "$2" in
    *@*@*)
      version="\${2##*@}"
      for v in ${publishedVersions.join(' ')}; do [ "$v" = "$version" ] && echo "$v" && exit 0; done
      echo "E404 Not found" >&2; exit 1 ;;
    *) echo '${JSON.stringify(publishedVersions)}'; exit 0 ;;
  esac
fi
exit 0
`,
  );
  chmodSync(path.join(bin, 'pnpm'), 0o755);
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${previousPath}`;
  try {
    return run(() => {
      try {
        return readFileSync(log, 'utf8').trim().split('\n');
      } catch {
        return [];
      }
    });
  } finally {
    process.env.PATH = previousPath;
    rmSync(dir, { recursive: true, force: true });
  }
}

// A throwaway package directory under scripts/ so publishPackage, which
// resolves packageDir from the workspace root, can read its manifest.
function withManifest(version, run) {
  const scriptsDir = path.dirname(require.resolve('../npm-publish-package.cjs'));
  const dir = mkdtempSync(path.join(scriptsDir, '.version-floor-pkg-'));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: REACT, version }));
  try {
    return run(path.relative(path.dirname(scriptsDir), dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const { publishPackage } = require('../npm-publish-package.cjs');
const quiet = { log() {} };

test('publishPackage with the floor refuses to publish or re-tag below npm', () => {
  withFakePnpm(PUBLISHED, (calls) => {
    for (const version of ['1.17.2', '1.18.0']) {
      withManifest(version, (packageDir) => {
        assert.throws(
          () => publishPackage({ packageDir, tag: 'latest', versionFloor: true, logger: quiet }),
          /Version floor/,
        );
      });
    }
    assert.deepEqual(
      calls().filter((call) => /^(publish|dist-tag)\b/.test(call)),
      [],
      'nothing may reach npm once the floor refuses',
    );
  });
});

test('publishPackage with the floor publishes above npm and re-tags the highest', () => {
  withFakePnpm(PUBLISHED, (calls) => {
    withManifest('1.18.3', (packageDir) =>
      publishPackage({ packageDir, tag: 'latest', versionFloor: true, logger: quiet }),
    );
    withManifest('1.18.2', (packageDir) =>
      publishPackage({ packageDir, tag: 'latest', versionFloor: true, logger: quiet }),
    );
    const writes = calls().filter((call) => /^(publish|dist-tag)\b/.test(call));
    assert.equal(writes.length, 2);
    assert.match(writes[0], /^publish --access public --tag latest/);
    assert.match(writes[1], /^dist-tag add @superdoc-dev\/react@1\.18\.2 latest/);
  });
});

test('publishPackage without the floor keeps its old behaviour', () => {
  withFakePnpm(PUBLISHED, (calls) => {
    withManifest('1.18.0', (packageDir) => publishPackage({ packageDir, tag: 'latest', logger: quiet }));
    assert.ok(calls().some((call) => /^dist-tag add @superdoc-dev\/react@1\.18\.0 latest/.test(call)));
  });
});

test('both React publish paths turn the floor on', () => {
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  assert.match(read('publish-react.cjs'), /versionFloor:\s*true/);
  const recovery = read('release-local-stable.mjs');
  const resumeReact = recovery.slice(
    recovery.indexOf('function resumeReactPublish'),
    recovery.indexOf('function resumeFontsPublish'),
  );
  assert.match(resumeReact, /'--version-floor'/);
});
