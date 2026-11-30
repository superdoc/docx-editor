import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const MUST_BE_COVERED = ['packages/superdoc/src/public'];

const MISFORMATTED_SOURCE = 'export const   probe:number    =   1;\n\n\n\n';

for (const dir of MUST_BE_COVERED) {
  test(`vp fmt covers ${dir}`, () => {
    const probeDir = mkdtempSync(join(REPO_ROOT, dir, 'fmt-coverage-'));
    const probe = join(probeDir, 'probe.ts');
    try {
      writeFileSync(probe, MISFORMATTED_SOURCE, 'utf8');
      const rel = relative(REPO_ROOT, probe);

      const result = spawnSync('pnpm', ['exec', 'vp', 'fmt', '--check', rel], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      });
      const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;

      assert.doesNotMatch(
        output,
        /Expected at least one target file/,
        `vp fmt --check matched no file for a probe inside ${dir}, so that directory is excluded from ` +
          `the formatter. Check fmt.ignorePatterns in vite.config.ts and .gitignore.\n${output}`,
      );
      assert.notStrictEqual(
        result.status,
        0,
        `vp fmt --check passed on a deliberately misformatted file in ${dir}. The probe reached Oxfmt ` +
          `but was reported clean, so the formatter is not enforcing this directory.\n${output}`,
      );
      assert.match(
        output,
        /probe\.ts/,
        `vp fmt --check failed without naming the probe in ${dir}, so the failure is unrelated to ` +
          `coverage.\n${output}`,
      );
    } finally {
      rmSync(probeDir, { recursive: true, force: true });
    }
  });
}
