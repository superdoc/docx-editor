import assert from 'node:assert/strict';
import test from 'node:test';
import { fontsExpectedNpmPackages } from '../fonts-release-scope.mjs';

const expectedPackages = fontsExpectedNpmPackages;


test('pre-migration versions are only expected under the legacy name', () => {
  for (const version of ['0.1.0', '0.1.1', '0.2.0']) {
    assert.deepEqual(
      expectedPackages(version),
      ['@superdoc-dev/fonts'],
      `${version} shipped before the scope move and has no canonical counterpart`,
    );
  }
});

test('post-migration versions are expected under both names', () => {
  for (const version of ['0.2.1', '0.3.0', '1.0.0']) {
    assert.deepEqual(expectedPackages(version), ['@superdoc/fonts', '@superdoc-dev/fonts']);
  }
});

test('prerelease suffixes do not change which side of the boundary a version falls on', () => {
  assert.deepEqual(expectedPackages('0.2.0-next.1'), ['@superdoc-dev/fonts']);
  assert.deepEqual(expectedPackages('0.2.1-next.1'), ['@superdoc/fonts', '@superdoc-dev/fonts']);
});

test('version components compare numerically, not lexically', () => {
  assert.deepEqual(expectedPackages('0.10.0'), ['@superdoc/fonts', '@superdoc-dev/fonts']);
});
