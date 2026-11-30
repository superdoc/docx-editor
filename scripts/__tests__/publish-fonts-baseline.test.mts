import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CANONICAL_PACKAGE_NAME, KNOWN_ARTIFACT_VIOLATIONS, assertOnlyKnownViolations } from '../publish-fonts.mts';

type Mutate = ((pkg: string) => void) | null;

const silent = { log() {} };

test('the fonts build fails loudly when its workspace filter matches nothing', () => {
  const scriptsDir = path.dirname(fileURLToPath(new URL('../publish-fonts.mts', import.meta.url)));
  const probe = `
    const cp = require('node:child_process');
    cp.execFileSync = (command, args) => {
      if (command === 'pnpm') { console.log(JSON.stringify([command, ...args])); process.exit(0); }
      return '';
    };
    const { publishFontsPackage } = require(${JSON.stringify(path.join(scriptsDir, 'publish-fonts.mts'))});
    try { publishFontsPackage({ build: true, logger: { log() {} } }); } catch {}
  `;

  const argv = JSON.parse(execFileSync(process.execPath, ['-e', probe], { encoding: 'utf8' }).trim());

  assert.deepEqual(argv, ['pnpm', '--filter', CANONICAL_PACKAGE_NAME, '--fail-if-no-match', 'build']);
});

test('the canonical constant matches the real fonts workspace name', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../packages/fonts/package.json', import.meta.url), 'utf8'));

  assert.equal(manifest.name, CANONICAL_PACKAGE_NAME);
});

const buildBaselineTarball = (mutate: Mutate): { tarball: string; cleanup: () => void } => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fonts-baseline-'));
  const pkg = path.join(dir, 'package');
  mkdirSync(path.join(pkg, 'src'), { recursive: true });
  mkdirSync(path.join(pkg, 'dist'), { recursive: true });

  writeFileSync(
    path.join(pkg, 'package.json'),
    `${JSON.stringify(
      {
        name: '@superdoc/fonts',
        version: '0.0.0',
        exports: { '.': { source: './src/index.ts', default: './dist/index.js' } },
      },
      null,
      2,
    )}\n`,
  );

  for (const name of [
    'asset-urls',
    'bundled-families',
    'bundled-files',
    'cdn-entry.test',
    'cdn-entry',
    'curation',
    'index.test',
    'index',
  ]) {
    writeFileSync(path.join(pkg, 'src', `${name}.ts`), 'export const x = 1;\n');
  }

  writeFileSync(
    path.join(pkg, 'dist', 'superdoc-fonts.min.js'),
    'export const x=1;\n//# sourceMappingURL=superdoc-fonts.min.js.map\n',
  );
  writeFileSync(path.join(pkg, 'dist', 'superdoc-fonts.min.js.map'), '{"version":3}\n');

  if (mutate) mutate(pkg);

  const tarball = path.join(dir, 'package.tgz');
  execFileSync('tar', ['-czf', tarball, '-C', dir, 'package']);
  return { tarball, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
};

const withTarball = <T,>(mutate: Mutate, run: (tarball: string) => T): T => {
  const { tarball, cleanup } = buildBaselineTarball(mutate);
  try {
    return run(tarball);
  } finally {
    cleanup();
  }
};

test('an artifact matching the baseline exactly is allowed to publish', () => {
  withTarball(null, (tarball) => {
    assert.doesNotThrow(() => assertOnlyKnownViolations(tarball, 'fonts', silent));
  });
});

test('a violation outside the baseline blocks the release', () => {
  withTarball(
    (pkg) => writeFileSync(path.join(pkg, 'src', 'leaked.ts'), 'export const leaked = 1;\n'),
    (tarball) => {
      assert.throws(
        () => assertOnlyKnownViolations(tarball, 'fonts', silent),
        /violations that are not in the fonts baseline[\s\S]*leaked\.ts/u,
      );
    },
  );
});

test('a baseline violation that no longer occurs blocks the release', () => {
  withTarball(
    (pkg) => rmSync(path.join(pkg, 'src', 'curation.ts')),
    (tarball) => {
      assert.throws(
        () => assertOnlyKnownViolations(tarball, 'fonts', silent),
        /exemptions are stale[\s\S]*curation\.ts/u,
      );
    },
  );
});

test('the baseline has no duplicate entries', () => {
  assert.equal(
    new Set(KNOWN_ARTIFACT_VIOLATIONS).size,
    KNOWN_ARTIFACT_VIOLATIONS.length,
    'a duplicated exemption would survive one cleanup and keep permitting the violation',
  );
});

test('a leaked marker inside a baseline-exempted file blocks the release', () => {
  withTarball(
    (pkg) =>
      writeFileSync(
        path.join(pkg, 'src', 'index.ts'),
        'import secret from "../../v2/src/internal";\nexport const x = secret;\n',
      ),
    (tarball) => {
      assert.throws(
        () => assertOnlyKnownViolations(tarball, 'fonts', silent),
        /leaked markers inside baseline-exempted files[\s\S]*v2\/src/u,
      );
    },
  );
});

test('every absolute build path form the auditor rejects is also caught here', () => {
  const paths = [
    '/Users/someone/repo',
    '/home/runner/work/orbit',
    '/private/var/folders/xy/build',
    String.raw`C:\Users\dev\repo`,
  ];

  for (const leaked of paths) {
    withTarball(
      (pkg) => writeFileSync(path.join(pkg, 'src', 'index.ts'), `// built at ${leaked}\n`),
      (tarball) => {
        assert.throws(
          () => assertOnlyKnownViolations(tarball, 'fonts', silent),
          /leaked markers inside baseline-exempted files/u,
          `${leaked} should be rejected`,
        );
      },
    );
  }
});

test('ordinary file contents do not trip the content scan', () => {
  withTarball(
    (pkg) => writeFileSync(path.join(pkg, 'src', 'index.ts'), 'export const x = 1;\n'),
    (tarball) => {
      assert.doesNotThrow(() => assertOnlyKnownViolations(tarball, 'fonts', silent));
    },
  );
});
