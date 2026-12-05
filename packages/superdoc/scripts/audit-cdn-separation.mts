#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { isPlainObject } from '../src/helpers/object-guards.ts';
import { cdnDistRoot as distRoot } from './build-output-paths.mts';
import { auditEntryGzipBudgets } from './entry-closure-size.ts';

const packageRoot = path.resolve(import.meta.dirname, '..');
const v2Root = path.resolve(packageRoot, '../../../v2');
const packageJson: unknown = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
const dependencies = isPlainObject(packageJson) ? packageJson.dependencies : undefined;
const engineDependency = isPlainObject(dependencies) ? dependencies['@superdoc/docx-engine'] : undefined;
const workspaceVersion =
  typeof engineDependency === 'string' ? engineDependency.match(/^workspace:(0\.\d+\.\d+(?:-next\.\d+)?)$/)?.[1] : null;
const exportedVersion =
  !fs.existsSync(v2Root) && typeof engineDependency === 'string'
    ? engineDependency.match(/^(0\.\d+\.\d+(?:-next\.\d+)?)$/)?.[1]
    : null;
const engineVersion = workspaceVersion ?? exportedVersion;
const failures: string[] = [];

if (!engineVersion) {
  failures.push(
    'package.json must pin the DOCX Engine dependency as workspace:0.x in Orbit or exact 0.x in an exported checkout',
  );
}

for (const file of ['superdoc.min.js', 'superdoc.min.css']) {
  if (!fs.existsSync(path.join(distRoot, file))) failures.push(`missing dist-cdn/${file}`);
}

if (fs.existsSync(distRoot)) {
  for (const file of walkFiles(distRoot)) {
    const relative = path.relative(distRoot, file).split(path.sep).join('/');
    if (/^(?:browser|collaboration|dom)-worker-entry-/.test(path.basename(file))) {
      failures.push(`dist-cdn/${relative} is an engine worker asset`);
    }
    if (['DOCX-ENGINE-LICENSE.md', 'NOTICE.md', 'THIRD_PARTY_NOTICES'].includes(path.basename(file))) {
      failures.push(`dist-cdn/${relative} belongs to the engine package`);
    }
  }
}

const scriptPath = path.join(distRoot, 'superdoc.min.js');
if (fs.existsSync(scriptPath)) {
  const script = fs.readFileSync(scriptPath, 'utf8');
  for (const required of [
    '@superdoc/docx-engine@',
    engineVersion,
    'dist-cdn/docx-engine.es.js',
    'dist-cdn/style.css',
    'SUPERDOC_ENGINE_CDN_BASE_URL',
  ]) {
    if (!script.includes(String(required))) failures.push(`dist-cdn/superdoc.min.js is missing ${required}`);
  }
  const forbiddenMarkers: Array<[string, RegExp]> = [
    ['version banner', /DOCX Engine v\d+\.\d+\.\d+/u],
    ['license title', /DOCX Engine \S+ License Agreement/u],
  ];
  for (const [label, forbidden] of forbiddenMarkers) {
    if (forbidden.test(script)) failures.push(`dist-cdn/superdoc.min.js contains engine ${label}`);
  }
  if (script.includes('__VUE_DEVTOOLS_KIT_')) {
    failures.push('dist-cdn/superdoc.min.js bundles @vue/devtools-kit; build with the @vue/devtools-api stub alias');
  }
}

const CDN_SIZE_BUDGETS = [
  { file: 'superdoc.min.js', soft: 1_572_864, hard: 1_835_008 },
  { file: 'superdoc.min.css', soft: 153_600, hard: 204_800 },
];

const CDN_SCRIPT_GZIP_BUDGET = { entry: 'superdoc.min.js', limitBytes: 525_500 };

const minifiedBuild = process.env.SUPERDOC_EVAL_FAST_BUILD !== '1';

for (const budget of CDN_SIZE_BUDGETS) {
  const filePath = path.join(distRoot, budget.file);
  if (!fs.existsSync(filePath)) continue;
  const size = fs.statSync(filePath).size;
  console.log(`[audit-cdn-separation] dist-cdn/${budget.file} is ${Math.round(size / 1024)} KB`);
  if (!minifiedBuild) {
    console.log(`[audit-cdn-separation] budget for dist-cdn/${budget.file} applies to minified builds only`);
  } else if (size > budget.hard) {
    failures.push(
      `dist-cdn/${budget.file} exceeds ${Math.round(budget.hard / 1024)} KB; the IIFE inlines every interface language`,
    );
  } else if (size > budget.soft) {
    console.warn(`[audit-cdn-separation] dist-cdn/${budget.file} is over ${Math.round(budget.soft / 1024)} KB`);
  }
}

if (minifiedBuild && fs.existsSync(scriptPath)) {
  const scriptGzip = auditEntryGzipBudgets(distRoot, [CDN_SCRIPT_GZIP_BUDGET]);
  failures.push(...scriptGzip.failures);
  for (const summary of scriptGzip.summaries) console.log(`[audit-cdn-separation] ${summary}`);
}

const stylePath = path.join(distRoot, 'superdoc.min.css');
if (fs.existsSync(stylePath) && fs.readFileSync(stylePath, 'utf8').includes('document-loading-overlay')) {
  failures.push('dist-cdn/superdoc.min.css contains inlined engine styles');
}

if (failures.length > 0) {
  console.error('[audit-cdn-separation] CDN separation failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('[audit-cdn-separation] SuperDoc CDN loads the exact separate DOCX Engine package');

function* walkFiles(root: string): Generator<string> {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) yield* walkFiles(absolute);
    else if (entry.isFile()) yield absolute;
  }
}
