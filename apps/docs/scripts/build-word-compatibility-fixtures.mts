#!/usr/bin/env node
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { isRecord } from '../lib/object-guards.ts';
import {
  loadSections,
  SECTION_NUMBERS,
  type Paragraph,
  type Run,
  type TestDocument,
} from './fixtures/word-compatibility/documents.mts';
import { DEFAULT_SECTION_PROPERTIES, escapeXml } from './fixtures/word-compatibility/documents/helpers.mts';
import {
  MANIFEST_PATH,
  OUTPUT_DIR,
  documentFiles,
  pageImages,
  readManifest,
  type WordCompatibilityManifest,
} from './fixtures/word-compatibility/manifest.mts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_DIR = path.join(HERE, 'fixtures/word-compatibility');
const TEMPLATE_DIR = path.join(SOURCE_DIR, 'template');
const ENTRY_DATE = new Date('2025-01-15T00:00:00Z');

const DOCUMENT_ROOT =
  '<w:document xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14">';
const HEADING_SIZE = '<w:sz w:val="24"/><w:szCs w:val="24"/>';
const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function runXml(run: Run): string {
  if (typeof run === 'string') return `<w:r><w:t xml:space="preserve">${escapeXml(run)}</w:t></w:r>`;
  if ('xml' in run) return run.xml;
  const properties = run.rPr ? `<w:rPr>${run.rPr}</w:rPr>` : '';
  return `<w:r>${properties}<w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r>`;
}

function paragraphXml(paragraph: Paragraph, numId: number): string {
  if (paragraph.kind === 'xml') return paragraph.xml;
  const runs = paragraph.runs.map(runXml).join('');
  if (paragraph.kind === 'item') {
    return `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr></w:pPr>${runs}</w:p>`;
  }
  const markProperties = paragraph.markRPr ? `<w:rPr>${paragraph.markRPr}</w:rPr>` : '';
  const properties = paragraph.pPr || markProperties ? `<w:pPr>${paragraph.pPr ?? ''}${markProperties}</w:pPr>` : '';
  return `<w:p>${properties}${runs}</w:p>`;
}

const headingXml = (text: string): string =>
  `<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:rPr>${HEADING_SIZE}</w:rPr></w:pPr><w:r><w:rPr>${HEADING_SIZE}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;

function documentParts(document: TestDocument): { body: string; listCount: number } {
  let listCount = 0;
  const body = document.groups
    .map((group) => {
      const numId = group.paragraphs.some((paragraph) => paragraph.kind === 'item') ? (listCount += 1) : 0;
      return headingXml(group.heading) + group.paragraphs.map((paragraph) => paragraphXml(paragraph, numId)).join('');
    })
    .join('');
  return { body, listCount };
}

function numberingXml(listCount: number, extra: TestDocument['numbering']): string {
  const instances = Array.from({ length: listCount }, (_, index) => {
    const restart = index === 0 ? '' : '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>';
    return `<w:num w:numId="${index + 1}"><w:abstractNumId w:val="0"/>${restart}</w:num>`;
  }).join('');
  return `${XML_DECLARATION}<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="792" w:hanging="432"/></w:pPr></w:lvl></w:abstractNum>${extra?.abstractNums ?? ''}${instances}${extra?.nums ?? ''}</w:numbering>`;
}

const coreProperties = (title: string): string =>
  `${XML_DECLARATION}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(`SuperDoc - ${title}`)}</dc:title><dc:subject></dc:subject><dc:creator></dc:creator><cp:keywords></cp:keywords><dc:description>Created by SuperDoc - https://www.superdoc.dev</dc:description><cp:lastModifiedBy></cp:lastModifiedBy><cp:revision>1</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">2025-01-15T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2025-01-15T00:00:00Z</dcterms:modified><cp:category></cp:category></cp:coreProperties>`;

const APP_PROPERTIES = `${XML_DECLARATION}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>SuperDoc</Application><Company></Company><Manager></Manager><Template></Template></Properties>`;

function obfuscateFont(font: Buffer, fontKey: string): Buffer {
  const hex = fontKey.replace(/[{}-]/gu, '');
  if (!/^[0-9A-F]{32}$/iu.test(hex)) throw new Error(`Invalid font key ${fontKey}.`);
  const key = Array.from({ length: 16 }, (_, index) => Number.parseInt(hex.slice(30 - index * 2, 32 - index * 2), 16));
  const obfuscated = Buffer.from(font);
  for (let index = 0; index < 32; index += 1) obfuscated[index] ^= key[index % 16];
  return obfuscated;
}

function insertBefore(xml: string, closingTag: string, insertion: string): string {
  if (!xml.includes(closingTag)) throw new Error(`Expected ${closingTag} in the template.`);
  return xml.replace(closingTag, `${insertion}${closingTag}`);
}

async function readTemplate(dir = TEMPLATE_DIR, prefix = ''): Promise<Map<string, Buffer>> {
  const parts = new Map<string, Buffer>();
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) {
      for (const [child, bytes] of await readTemplate(path.join(dir, entry.name), `${name}/`)) parts.set(child, bytes);
    } else {
      parts.set(name, await readFile(path.join(dir, entry.name)));
    }
  }
  return parts;
}

async function buildDocument(template: ReadonlyMap<string, Buffer>, document: TestDocument): Promise<Buffer> {
  const parts = new Map<string, Buffer | string>(template);
  const text = (name: string) => template.get(name)?.toString('utf8') ?? '';
  const { body, listCount } = documentParts(document);

  const sectionProperties = document.sectionProperties ?? DEFAULT_SECTION_PROPERTIES;
  parts.set(
    'word/document.xml',
    `${XML_DECLARATION}${DOCUMENT_ROOT}<w:body>${body}${sectionProperties}</w:body></w:document>`,
  );
  parts.set('word/numbering.xml', numberingXml(listCount, document.numbering));
  parts.set('docProps/core.xml', coreProperties(document.title));
  parts.set('docProps/app.xml', APP_PROPERTIES);

  if (document.theme) parts.set('word/theme/theme1.xml', document.theme(text('word/theme/theme1.xml')));

  let fontTable = text('word/fontTable.xml');
  let settings = text('word/settings.xml');
  if (document.fonts) fontTable = insertBefore(fontTable, '</w:fonts>', document.fonts);

  const embedded = document.embeddedFont;
  if (embedded) {
    const font = await readFile(path.join(SOURCE_DIR, embedded.file));
    parts.set('word/fonts/font1.odttf', obfuscateFont(font, embedded.fontKey));
    parts.set(
      'word/_rels/fontTable.xml.rels',
      `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font1.odttf"/></Relationships>`,
    );
    fontTable = insertBefore(
      fontTable,
      '</w:fonts>',
      `<w:font w:name="${embedded.name}"><w:charset w:val="00"/><w:family w:val="swiss"/><w:pitch w:val="variable"/><w:embedRegular r:id="rId1" w:fontKey="${embedded.fontKey}"/></w:font>`,
    );
    parts.set(
      '[Content_Types].xml',
      insertBefore(
        text('[Content_Types].xml'),
        '<Default Extension="png"',
        '<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>',
      ),
    );
    if (!/<w:zoom [^>]*\/>/u.test(settings)) throw new Error('Expected w:zoom in the template settings.');
    settings = settings.replace(/(<w:zoom [^>]*\/>)/u, '$1<w:embedTrueTypeFonts/>');
  }
  parts.set('word/fontTable.xml', fontTable);
  if (document.settings) settings = document.settings(settings);
  parts.set('word/settings.xml', settings);
  if (document.styles) parts.set('word/styles.xml', document.styles(text('word/styles.xml')));

  for (const [name, xml] of Object.entries(document.parts ?? {})) parts.set(name, xml);
  for (const [name, file] of Object.entries(document.files ?? {})) {
    parts.set(name, await readFile(path.join(SOURCE_DIR, file)));
  }
  if (document.relationships) {
    const rels = 'word/_rels/document.xml.rels';
    parts.set(rels, insertBefore(String(parts.get(rels) ?? ''), '</Relationships>', document.relationships));
  }
  if (document.contentTypes) {
    const types = '[Content_Types].xml';
    parts.set(types, insertBefore(String(parts.get(types) ?? ''), '</Types>', document.contentTypes));
  }

  const zip = new JSZip();
  for (const name of [...parts.keys()].sort()) {
    zip.file(name, parts.get(name) ?? '', { createFolders: false, date: ENTRY_DATE });
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
}

function option(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

const outDir = option('out');
const sectionFilter = option('sections')
  ?.split(',')
  .map((number) => Number.parseInt(number, 10))
  .filter((number) => SECTION_NUMBERS.includes(number));
const sectionNumbers = sectionFilter ?? SECTION_NUMBERS;
const sections = await loadSections(sectionNumbers);
const TEST_DOCUMENTS: readonly TestDocument[] = sections.flatMap((section) => section.documents);
const ROWS_WITHOUT_TEST_DOCUMENTS: Readonly<Record<string, string>> = Object.assign(
  {},
  ...sections.map((section) => section.rowsWithoutDocuments),
);

async function checkRowIds(): Promise<void> {
  const data: unknown = JSON.parse(await readFile(path.join(HERE, '../lib/word-compatibility-data.json'), 'utf8'));
  if (!isRecord(data) || !Array.isArray(data.rows)) throw new Error('word-compatibility-data.json has no rows.');
  const rows: unknown[] = data.rows;
  const known = new Set<string>();
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string' || typeof row.section !== 'string') {
      throw new Error('word-compatibility-data.json has a row without an id or a section.');
    }
    if (sectionNumbers.includes(Number.parseInt(row.section, 10))) known.add(row.id);
  }
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const document of TEST_DOCUMENTS) {
    if (!known.has(document.rowId)) problems.push(`${document.rowId} is not a row in word-compatibility-data.json.`);
    if (seen.has(document.rowId)) problems.push(`${document.rowId} has more than one test document.`);
    if (document.rowId in ROWS_WITHOUT_TEST_DOCUMENTS)
      problems.push(`${document.rowId} has a test document and a reason for having none.`);
    seen.add(document.rowId);
  }
  for (const rowId of Object.keys(ROWS_WITHOUT_TEST_DOCUMENTS)) {
    if (!known.has(rowId)) problems.push(`${rowId} is not a row in word-compatibility-data.json.`);
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
  const uncovered = [...known].filter((rowId) => !seen.has(rowId) && !(rowId in ROWS_WITHOUT_TEST_DOCUMENTS));
  if (uncovered.length > 0)
    console.log(`${uncovered.length} rows have neither a test document nor a reason: ${uncovered.join(', ')}.`);
}

await checkRowIds();
const template = await readTemplate();
if (outDir) {
  await mkdir(outDir, { recursive: true });
  for (const document of TEST_DOCUMENTS) {
    const bytes = await buildDocument(template, document);
    await writeFile(path.join(outDir, documentFiles(document).docxName), bytes);
  }
  console.log(
    `Wrote ${TEST_DOCUMENTS.length} test documents to ${outDir}; the site's files and manifest are unchanged.`,
  );
  process.exit(0);
}
if (sectionFilter) throw new Error('--sections only builds into --out; a site build writes every document.');

const previous = await readManifest();
const manifest: WordCompatibilityManifest = { word: previous?.word ?? null, documents: [] };
const keep = new Set<string>();

await mkdir(OUTPUT_DIR, { recursive: true });
for (const document of TEST_DOCUMENTS) {
  const files = documentFiles(document);
  const images = pageImages(document);
  const bytes = await buildDocument(template, document);
  await writeFile(path.join(OUTPUT_DIR, files.docxName), bytes);
  keep.add(files.docxName);
  for (const image of images) keep.add(path.basename(image));
  if (document.embeddedFont) {
    const licenseName = path.basename(document.embeddedFont.license);
    await copyFile(path.join(SOURCE_DIR, document.embeddedFont.license), path.join(OUTPUT_DIR, licenseName));
    keep.add(licenseName);
  }
  manifest.documents.push({ rowId: document.rowId, title: document.title, docx: files.docx, wordImages: images });
  console.log(`Wrote ${files.docx} (${bytes.length} bytes).`);
}

for (const name of await readdir(OUTPUT_DIR)) {
  if (!keep.has(name)) {
    await rm(path.join(OUTPUT_DIR, name));
    console.log(`Removed stale ${name}.`);
  }
}

await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote ${path.relative(process.cwd(), MANIFEST_PATH)} with ${manifest.documents.length} documents.`);
