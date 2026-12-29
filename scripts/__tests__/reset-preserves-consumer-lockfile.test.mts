import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('reset keeps the consumer typecheck lockfile', () => {
  const packageJson = JSON.parse(readFileSync(resolve(PUBLIC_ROOT, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>;
  };
  const reset = packageJson.scripts?.reset ?? '';

  assert.match(reset, /find \. -name 'package-lock\.json'/);
  assert.match(reset, /-not -path '\.\/tests\/consumer-typecheck\/package-lock\.json'/);
});
