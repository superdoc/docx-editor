import { describe, it, expect } from 'vite-plus/test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const publicRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const scanRoots = [join(publicRoot, 'packages'), join(publicRoot, 'shared')];
const skippedDirectories = new Set(['node_modules', 'dist', 'dist-cdn', 'tmp']);
const styleFile = /\.(css|scss|vue)$/;
const customHighlightPseudoElement = /::highlight\s*\(/i;

const collectStyleFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || skippedDirectories.has(entry.name)) return [];
      if (entry.name === 'dev' && directory.endsWith('/src')) return [];
      return collectStyleFiles(path);
    }
    return styleFile.test(entry.name) ? [path] : [];
  });

const styleSource = (path: string): string => {
  const source = readFileSync(path, 'utf8');
  if (!path.endsWith('.vue')) return source;
  return [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join('\n');
};

describe('packaged stylesheet syntax', () => {
  it('keeps ::highlight() out of stylesheets that consumer bundlers parse (SD-9758)', () => {
    const files = scanRoots.flatMap(collectStyleFiles);
    expect(files.length).toBeGreaterThan(0);
    const offenders = files
      .filter((path) => customHighlightPseudoElement.test(styleSource(path)))
      .map((path) => relative(publicRoot, path));
    expect(offenders).toEqual([]);
  });
});
