import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const docsRoot = process.env.SUPERDOC_SOURCE_ROOT
  ? join(process.env.SUPERDOC_SOURCE_ROOT, 'public/apps/docs')
  : fileURLToPath(new URL('..', import.meta.url));
const skipped = new Set(['node_modules', 'out', '.next', '.source', 'public']);

async function filesUnder(directory: string, extension: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries
      .filter((entry) => !skipped.has(entry.name))
      .map((entry) => {
        const path = `${directory}/${entry.name}`;
        if (entry.isDirectory()) return filesUnder(path, extension);
        return Promise.resolve(entry.name.endsWith(extension) ? [path] : []);
      }),
  );
  return nested.flat();
}

async function declarations(extension: string, pattern: RegExp): Promise<string[]> {
  const files = await filesUnder(docsRoot.replace(/\/$/u, ''), extension);
  const found = await Promise.all(
    files.map(async (file) => {
      const source = await readFile(file, 'utf8');
      return [...source.matchAll(pattern)].map((match) => `${relative(docsRoot, file)}: ${match[1]}`);
    }),
  );
  return found.flat();
}

test('site stylesheets keep their custom properties out of the product --sd- namespace', async () => {
  const offenders = await declarations('.css', /(?<![\w-])(--sd-[\w-]+)\s*:/gu);
  assert.deepEqual(
    offenders,
    [],
    'The embedded SuperDoc demos read --sd-* names, so a site value under one of them restyles the product. ' +
      'Name site tokens --site-*, and theme a demo through createTheme instead of a stylesheet override.',
  );
});

test('site components set no --sd- custom property through an inline style', async () => {
  const offenders = await declarations('.tsx', /['"](--sd-[\w-]+)['"]\s*:/gu);
  assert.deepEqual(
    offenders,
    [],
    'An inline --sd-* value overrides the product token for the demo it wraps. Theme demos through createTheme.',
  );
});
