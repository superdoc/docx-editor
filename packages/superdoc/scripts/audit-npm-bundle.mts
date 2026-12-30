#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import typescript from 'typescript';

import { auditInternalVue, findPrivateVue } from './audit-internal-vue.mts';
import { npmDistRoot as distRoot } from './build-output-paths.mts';
import { auditEntryGzipBudgets } from './entry-closure-size.ts';
import { findUnanalyzableRequires } from './webpack-require-audit.ts';

const prosemirrorFingerprint = 'ProseMirror expects the CSS white-space property to be set';
const vueDevtoolsKitFingerprint = '__VUE_DEVTOOLS_KIT_';
const bundledKonvaFingerprint = /Several Konva instances detected|node_modules\/(?:\.pnpm\/)?konva[@/]/;
const esKonvaImport = /\bfrom\s*["']konva["']/;
const cjsKonvaRequire = /\brequire\(\s*["']konva(?:\/[^"']*)?["']\s*\)/;
const customHighlightPseudoElement = /::highlight\s*\(/i;
const moduleSpecifier = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
const urlEngineSpecifier = /\bimport\s*\(\s*["']@superdoc\/docx-engine\/url["']\s*\)/;
const urlEntry = 'url/superdoc.es.js';
const failures: string[] = [];
const konvaFiles = new Set<string>();

if (!fs.existsSync(distRoot)) {
  throw new Error('Missing dist directory');
}

try {
  auditInternalVue(
    ['superdoc.es.js', 'superdoc.cjs', urlEntry, 'public/ui.es.js', 'public/ui.cjs'].map((file) =>
      path.join(distRoot, file),
    ),
    { typescript, vueEntries: ['superdoc.es.js', 'superdoc.cjs', urlEntry].map((file) => path.join(distRoot, file)) },
  );
} catch (error) {
  failures.push(error instanceof Error ? error.message : String(error));
}

failures.push(
  ...findPrivateVue(
    ['ui', 'ui-react', 'ui-vue'].flatMap((name) => [`public/${name}.es.js`, `public/${name}.cjs`]),
    { root: distRoot, typescript },
  ),
);

for (const file of walkFiles(distRoot)) {
  const relative = path.relative(distRoot, file).split(path.sep).join('/');
  if (/^(?:browser|collaboration|dom)-worker-entry-/.test(path.basename(file))) {
    failures.push(`${relative} is a DOCX Engine worker asset`);
  }
  if (file.endsWith('.css') && customHighlightPseudoElement.test(fs.readFileSync(file, 'utf8'))) {
    failures.push(`${relative} contains ::highlight(), which Next.js Turbopack before 16.2 rejects`);
  }
  if (relative.startsWith('url/') && !relative.endsWith('.es.js')) {
    failures.push(`${relative} duplicates a root package file; superdoc/url must reuse it`);
  }
  if (!/\.[cm]?js$/.test(file)) continue;
  const source = fs.readFileSync(file, 'utf8');
  if (relative.startsWith('url/')) failures.push(...auditUrlImports(file, relative, source));
  const copies = source.split(prosemirrorFingerprint).length - 1;
  if (copies > 1) failures.push(`${relative} contains ${copies} copies of prosemirror-view`);
  if (source.includes(vueDevtoolsKitFingerprint)) {
    failures.push(`${relative} bundles @vue/devtools-kit; build with the @vue/devtools-api stub alias`);
  }
  if (file.endsWith('.cjs')) {
    for (const finding of findUnanalyzableRequires(source)) {
      failures.push(`${relative} ${finding}, which stops webpack from building a CommonJS consumer`);
    }
    if (cjsKonvaRequire.test(source)) failures.push(`${relative} requires the ES-module-only konva package`);
    if (bundledKonvaFingerprint.test(source)) konvaFiles.add(relative);
  } else {
    if (esKonvaImport.test(source)) konvaFiles.add(relative);
    if (bundledKonvaFingerprint.test(source)) {
      failures.push(`${relative} bundles konva instead of importing the dependency`);
    }
  }
}

const urlEntryPath = path.join(distRoot, urlEntry);
if (!fs.existsSync(urlEntryPath) || !urlEngineSpecifier.test(fs.readFileSync(urlEntryPath, 'utf8'))) {
  failures.push(`${urlEntry} does not load @superdoc/docx-engine/url`);
}

for (const [entry, match] of [
  ['superdoc.es.js', /^chunks\/.+\.es\.js$/],
  [urlEntry, /^url\/chunks\/.+\.es\.js$/],
  ['superdoc.cjs', /^chunks\/.+\.cjs$/],
] as const) {
  if (![...konvaFiles].some((file) => match.test(file))) failures.push(`${entry} has no lazy Konva chunk`);
}

for (const budget of [
  { file: 'superdoc.es.js', soft: 3_145_728, hard: 4_194_304 },
  { file: urlEntry, soft: 3_145_728, hard: 4_194_304 },
  { file: 'superdoc.cjs', soft: 3_145_728, hard: 4_194_304 },
  { file: 'style.css', soft: 153_600, hard: 204_800 },
]) {
  const filePath = path.join(distRoot, budget.file);
  if (!fs.existsSync(filePath)) {
    failures.push(`missing ${budget.file}`);
    continue;
  }
  const size = fs.statSync(filePath).size;
  if (size > budget.hard) failures.push(`${budget.file} exceeds ${Math.round(budget.hard / 1024)} KB`);
  else if (size > budget.soft) console.warn(`[audit-npm-bundle] ${budget.file} is ${Math.round(size / 1024)} KB`);
}

const staticClosureGzip = auditEntryGzipBudgets(distRoot, [
  { entry: 'superdoc.es.js', limitBytes: 485_000 },
  { entry: urlEntry, limitBytes: 485_000 },
  { entry: 'public/ui.es.js', limitBytes: 142_000 },
  { entry: 'public/ui-react.es.js', limitBytes: 144_500 },
  { entry: 'public/ui-vue.es.js', limitBytes: 145_500 },
  { entry: 'style.css', limitBytes: 26_000 },
  { entry: 'superdoc.cjs', limitBytes: 562_500 },
  { entry: 'public/ui.cjs', limitBytes: 143_500 },
  { entry: 'public/ui-react.cjs', limitBytes: 146_000 },
  { entry: 'public/ui-vue.cjs', limitBytes: 147_000 },
]);
failures.push(...staticClosureGzip.failures);
for (const { entry, files } of staticClosureGzip.closures) {
  for (const { file } of files) {
    if (konvaFiles.has(file)) failures.push(`${entry} loads Konva eagerly through ${file}`);
  }
}
for (const summary of staticClosureGzip.summaries) console.log(`[audit-npm-bundle] ${summary}`);

if (failures.length > 0) {
  console.error('[audit-npm-bundle] npm bundle failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('[audit-npm-bundle] SuperDoc npm output keeps the DOCX Engine external');

function auditUrlImports(file: string, relative: string, source: string): string[] {
  const found: string[] = [];
  for (const [, specifier] of source.matchAll(moduleSpecifier)) {
    if (/^@superdoc\/docx-engine(?:\/|$)/.test(specifier) && specifier !== '@superdoc/docx-engine/url') {
      found.push(`${relative} imports ${specifier}; superdoc/url must load the DOCX Engine only by URL`);
    }
    if (specifier.startsWith('.') && !fs.existsSync(path.resolve(path.dirname(file), specifier))) {
      found.push(`${relative} imports missing file ${specifier}`);
    }
  }
  return found;
}

function* walkFiles(root: string): Generator<string> {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) yield* walkFiles(absolute);
    else if (entry.isFile()) yield absolute;
  }
}
