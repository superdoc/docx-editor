#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isRecord } from '../lib/object-guards.ts';
import { MANIFEST_PATH, OUTPUT_DIR, readManifest } from './fixtures/word-compatibility/manifest.mts';

const RESOLUTION_DPI = 120;
const ANTIALIAS_BY_DOWNSCALING = 4;
const WEBP_LOSSLESS_AT_SMALLEST_SIZE = ['-quiet', '-lossless', '-z', '9'];
const GHOSTSCRIPT_REPORTED_A_PROBLEM = /^.*(?:\*{4}|were encountered at least once)[\s\S]*/mu;
const EXPORT_SCHEMA = 'superdoc.docs.word-compatibility-export.v1';
const USAGE = `Turns the PDFs Microsoft Word for Windows exported from the test documents into the page images the Word comparison shows: lossless WebP at ${RESOLUTION_DPI} dpi.

  1. node scripts/build-word-compatibility-fixtures.mts
  2. On Windows with Word, run scripts/fixtures/word-compatibility/export-word-pdfs.ps1
     in a folder holding the documents from public/fixtures/word-compatibility.
  3. node scripts/render-word-compatibility-screenshots.mts --pdfs=<that folder> [row id ...]

It needs Ghostscript (gs) and the WebP encoder (cwebp), for example \`brew install ghostscript webp\`.`;

type ExportedDocument = { name: string; sha256: string; status: string; error?: string };

type WordExport = {
  schema: string;
  word: { application: string; build: string } | null;
  documents: ExportedDocument[];
};

const isString = (value: unknown): value is string => typeof value === 'string';

function isExportedDocument(value: unknown): value is ExportedDocument {
  if (!isRecord(value) || !(value.error === undefined || isString(value.error))) return false;
  return isString(value.name) && isString(value.sha256) && isString(value.status);
}

function isWordExport(value: unknown): value is WordExport {
  if (!isRecord(value) || value.schema !== EXPORT_SCHEMA || !Array.isArray(value.documents)) return false;
  const { word } = value;
  const wordIsNamed = word === null || (isRecord(word) && isString(word.application) && isString(word.build));
  return wordIsNamed && value.documents.every(isExportedDocument);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function run(tool: 'gs' | 'cwebp', args: readonly string[]): string {
  const result = spawnSync(tool, args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  const report = `${result.stdout}${result.stderr}`.trim();
  if (result.status !== 0) throw new Error(report || `${tool} exited with status ${result.status}.`);
  return report;
}

function pdfPageCount(pdf: Buffer): number {
  const match = /\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)/u.exec(pdf.toString('latin1'));
  if (!match) throw new Error('Could not read the page count from the PDF Word exported.');
  return Number(match[1]);
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

const args = process.argv.slice(2);
const pdfDir = args.find((arg) => arg.startsWith('--pdfs='))?.slice('--pdfs='.length);
if (!pdfDir) fail(USAGE);

try {
  run('gs', ['--version']);
} catch {
  fail('Ghostscript is needed to rasterize the PDFs. Install it, for example with `brew install ghostscript`.');
}
try {
  run('cwebp', ['-version']);
} catch {
  fail('cwebp is needed to write the page images. Install it, for example with `brew install webp`.');
}

const manifest = await readManifest();
if (!manifest) fail(`Run build-word-compatibility-fixtures.mts first; ${MANIFEST_PATH} is missing.`);

let wordExport: unknown;
try {
  wordExport = JSON.parse(await readFile(path.join(pdfDir, 'word-export.json'), 'utf8'));
} catch {
  fail(`${pdfDir} has no readable word-export.json. Run export-word-pdfs.ps1 there first.`);
}
if (!isWordExport(wordExport)) fail(`word-export.json is not a ${EXPORT_SCHEMA} report.`);
const word = wordExport.word;
if (!word) fail('word-export.json does not say which Word exported the PDFs.');
const exported = new Map(wordExport.documents.map((document) => [document.name, document]));

const requested = args.filter((arg) => !arg.startsWith('--'));
const documents = manifest.documents.filter(
  (document) =>
    requested.length === 0 ||
    requested.some((prefix) => document.rowId === prefix || document.rowId.startsWith(prefix)),
);
if (documents.length === 0) fail(`No test documents match ${requested.join(', ')}.`);

const failures: string[] = [];

for (const document of documents) {
  const docxName = path.basename(document.docx);
  const pageDir = await mkdtemp(path.join(tmpdir(), 'word-compatibility-pages-'));
  try {
    const entry = exported.get(docxName);
    if (!entry) throw new Error('Word exported no PDF for it.');
    if (entry.status !== 'exported') throw new Error(entry.error ?? 'Word could not export it.');
    if (entry.sha256 !== sha256(await readFile(path.join(OUTPUT_DIR, docxName)))) {
      throw new Error('The PDF was exported from a different build of the document. Export it again.');
    }
    const pdfPath = path.join(pdfDir, docxName.replace(/\.docx$/u, '.pdf'));
    const pages = pdfPageCount(await readFile(pdfPath));
    const expected = document.wordImages.length;
    if (pages !== expected) {
      throw new Error(`Word laid it out on ${pages} page(s), but the document declares ${expected}.`);
    }
    const report = run('gs', [
      '-dSAFER',
      '-dBATCH',
      '-dNOPAUSE',
      '-sDEVICE=png16m',
      `-r${RESOLUTION_DPI * ANTIALIAS_BY_DOWNSCALING}`,
      `-dDownScaleFactor=${ANTIALIAS_BY_DOWNSCALING}`,
      `-sOutputFile=${path.join(pageDir, 'page-%d.png')}`,
      pdfPath,
    ]);
    const problem = GHOSTSCRIPT_REPORTED_A_PROBLEM.exec(report);
    if (problem) {
      throw new Error(
        `Ghostscript exited cleanly but may have left the page blank or incomplete: ${problem[0].replace(/\s+/gu, ' ')}`,
      );
    }
    const rendered = (await readdir(pageDir)).length;
    if (rendered !== expected) throw new Error(`Ghostscript wrote ${rendered} page image(s), not ${expected}.`);
    for (const [index, image] of document.wordImages.entries()) {
      const page = path.join(pageDir, `page-${index + 1}`);
      run('cwebp', [...WEBP_LOSSLESS_AT_SMALLEST_SIZE, `${page}.png`, '-o', `${page}.webp`]);
      await copyFile(`${page}.webp`, path.join(OUTPUT_DIR, path.basename(image)));
    }
    console.log(`Rendered ${document.rowId} ${document.title} → ${document.wordImages.join(', ')}`);
  } catch (error) {
    failures.push(`${document.rowId} ${document.title}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await rm(pageDir, { recursive: true, force: true });
  }
}

if (failures.length < documents.length) {
  manifest.word = { application: word.application, version: word.build };
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
}

if (failures.length > 0) fail(`${failures.length} document(s) have no new Word image:\n${failures.join('\n')}`);
console.log(`Rendered ${documents.length} document(s) from ${word.application} ${word.build}.`);
