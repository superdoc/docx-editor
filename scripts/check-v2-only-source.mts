#!/usr/bin/env node

import { readFileSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FORBIDDEN = [
  { id: 'pkg-super-editor', re: /@superdoc\/super-editor/, label: '@superdoc/super-editor package import/dependency' },
  { id: 'subpath-super-editor', re: /\bsuperdoc\/super-editor\b/, label: 'superdoc/super-editor subpath' },
  { id: 'editor-open', re: /\bEditor\.open\b/, label: 'Editor.open() v1 lifecycle call' },
  { id: 'SuperEditor', re: /\bSuperEditor\b/, label: 'SuperEditor v1 surface' },
  { id: 'PresentationEditor', re: /\bPresentationEditor\b/, label: 'PresentationEditor v1 surface' },
  { id: 'packages-super-editor', re: /packages\/super-editor/, label: 'packages/super-editor path reference' },
  { id: 'editors-v1', re: /\beditors\/v1\b/, label: 'editors/v1 path reference' },
  {
    id: 'legacy-subpath',
    re: /['"`]superdoc\/(super-editor|types|converter|docx-zipper|file-zipper|headless-toolbar(\/(react|vue))?)['"`]/,
    label: 'removed legacy superdoc/* subpath import',
  },
];

const SCAN_DIRS = ['apps/cli/src', 'apps/mcp/src', 'apps/docs/content', 'examples', 'demos', 'packages/superdoc/src'];

const SCAN_FILES = [
  'apps/cli/package.json',
  'apps/mcp/package.json',
  'packages/superdoc/package.json',
  'vite.sourceResolve.ts',
  'tsconfig.references.json',
];

const SCANNED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.cts',
  '.mts',
  '.js',
  '.jsx',
  '.cjs',
  '.mjs',
  '.vue',
  '.mdx',
  '.md',
  '.json',
  '.css',
]);

const ALWAYS_IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.next',
  '.turbo',
  'coverage',
  '__snapshots__',
  '__tests__',
  'fixtures',
  'fixtures-cli',
]);

const ALLOWLIST = new Map([['scripts/check-v2-only-source.mts', 'the guard itself defines the forbidden markers']]);

const ALLOWLIST_PREFIXES = ['tests/consumer-typecheck/negative/', 'apps/docs/content/docs/editor/migrate-from-v1/'];

interface Finding {
  file: string;
  line: number;
  marker: string;
  label: string;
  text: string;
}

const findings: Finding[] = [];

function shouldScanFile(absPath: string): boolean {
  const relPath = relative(REPO_ROOT, absPath).split(sep).join('/');
  const basename = relPath.slice(relPath.lastIndexOf('/') + 1);
  if (basename === 'AGENTS.md') return false;
  if (basename.endsWith('.test.ts') || basename.endsWith('.test.js') || basename.endsWith('.test.mjs')) return false;
  if (basename.endsWith('.spec.ts') || basename.endsWith('.spec.js') || basename.endsWith('.spec.mjs')) return false;

  const ext = absPath.slice(absPath.lastIndexOf('.'));
  return SCANNED_EXTENSIONS.has(ext);
}

function isAllowlisted(relPath: string): boolean {
  if (ALLOWLIST.has(relPath)) return true;
  return ALLOWLIST_PREFIXES.some((prefix) => relPath.startsWith(prefix));
}

function scanFileContent(absPath: string): void {
  const relPath = relative(REPO_ROOT, absPath).split(sep).join('/');
  if (isAllowlisted(relPath)) return;

  let content;
  try {
    content = readFileSync(absPath, 'utf8');
  } catch {
    return;
  }

  const lines = content.split('\n');
  lines.forEach((line, index) => {
    for (const marker of FORBIDDEN) {
      if (marker.re.test(line)) {
        findings.push({
          file: relPath,
          line: index + 1,
          marker: marker.id,
          label: marker.label,
          text: line.trim().slice(0, 160),
        });
      }
    }
  });
}

function walk(absDir: string): void {
  let entries;
  try {
    entries = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
    const abs = join(absDir, entry.name);
    if (entry.isDirectory()) {
      if (ALWAYS_IGNORED_DIRS.has(entry.name)) continue;
      walk(abs);
    } else if (entry.isFile() && shouldScanFile(abs)) {
      scanFileContent(abs);
    }
  }
}

for (const dir of SCAN_DIRS) {
  const abs = resolve(REPO_ROOT, dir);
  try {
    if (statSync(abs).isDirectory()) walk(abs);
  } catch {}
}

for (const file of SCAN_FILES) {
  const abs = resolve(REPO_ROOT, file);
  try {
    if (statSync(abs).isFile()) scanFileContent(abs);
  } catch {}
}

if (findings.length === 0) {
  console.log('[check:v2-only-source] OK — no v1 super-editor references in active public surfaces.');
  process.exit(0);
}

console.error('[check:v2-only-source] FAIL — active public surfaces still reference v1 super-editor:');
console.error('');
const byFile = new Map<string, Finding[]>();
for (const f of findings) {
  const fileFindings = byFile.get(f.file) ?? [];
  fileFindings.push(f);
  byFile.set(f.file, fileFindings);
}
for (const [file, fileFindings] of [...byFile.entries()].sort()) {
  console.error(`  ${file}`);
  for (const f of fileFindings) {
    console.error(`    :${f.line}  [${f.marker}] ${f.text}`);
  }
}
console.error('');
console.error(`Total: ${findings.length} reference(s) across ${byFile.size} file(s).`);
console.error('Port the consumer to v2 (or fail closed) and remove the v1 reference.');
console.error('Allowlist (minimal) lives in scripts/check-v2-only-source.mts; do not add active source.');
process.exit(1);
