import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.resolve(HERE, '../fixtures/nda.docx');
const OUT = path.resolve(HERE, '../public/fixtures/sample-nda.docx');

const SANITIZED_CORE_PROPERTIES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Mutual Non-Disclosure Agreement</dc:title><dc:subject></dc:subject><dc:creator></dc:creator><cp:keywords></cp:keywords><dc:description>Synthetic sample document for the SuperDoc quickstart.</dc:description><cp:lastModifiedBy></cp:lastModifiedBy><cp:revision>1</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">2025-01-15T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2025-01-15T00:00:00Z</dcterms:modified><cp:category></cp:category></cp:coreProperties>`;

function sanitizeAppProperties(xml) {
  return xml
    .replace(/<Template>[^<]*<\/Template>/, '<Template></Template>')
    .replace(/<TotalTime>[^<]*<\/TotalTime>/, '<TotalTime>0</TotalTime>')
    .replace(/<Application>[^<]*<\/Application>/, '<Application>SuperDoc</Application>')
    .replace(/<Manager>[^<]*<\/Manager>/, '<Manager></Manager>')
    .replace(/<Company>[^<]*<\/Company>/, '<Company></Company>');
}

const COMMENT_PARTS = [
  'word/comments.xml',
  'word/commentsExtended.xml',
  'word/commentsIds.xml',
  'word/commentsExtensible.xml',
  'word/people.xml',
];

const CUSTOM_XML_PARTS = ['customXml/item1.xml', 'customXml/itemProps1.xml', 'customXml/_rels/item1.xml.rels'];

const STRIPPED_PARTS = [...COMMENT_PARTS, ...CUSTOM_XML_PARTS];

function stripRevisionsAndComments(xml) {
  let out = xml;

  for (const tag of ['w:ins', 'w:moveTo']) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g'), '$1');
  }

  for (const tag of ['w:del', 'w:moveFrom']) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, 'g'), '');
  }

  for (const tag of [
    'w:rPrChange',
    'w:pPrChange',
    'w:tblPrChange',
    'w:trPrChange',
    'w:tcPrChange',
    'w:sectPrChange',
    'w:numberingChange',
    'w:cellIns',
    'w:cellDel',
    'w:cellMerge',
    'w:moveFromRangeStart',
    'w:moveFromRangeEnd',
    'w:moveToRangeStart',
    'w:moveToRangeEnd',
    'w:commentRangeStart',
    'w:commentRangeEnd',
    'w:commentReference',
  ]) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, 'g'), '');
    out = out.replace(new RegExp(`<${tag}\\b[^>]*/>`, 'g'), '');
  }

  return out;
}

function reviewBearingParts(zip) {
  return Object.keys(zip.files).filter(
    (name) =>
      /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name) && !COMMENT_PARTS.includes(name),
  );
}

function escapeForRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function removeRelationships(xml, removedTargets) {
  let out = xml;
  for (const target of removedTargets) {
    const file = escapeForRegExp(target.replace(/^word\//, ''));
    out = out.replace(new RegExp(`<Relationship\\b[^>]*Target="\\.?/?${file}"[^>]*/>`, 'g'), '');
  }
  return out;
}

function removeContentTypeOverrides(xml, removedTargets) {
  let out = xml;
  for (const target of removedTargets) {
    out = out.replace(new RegExp(`<Override\\b[^>]*PartName="/${escapeForRegExp(target)}"[^>]*/>`, 'g'), '');
  }
  return out;
}

async function main() {
  const zip = await JSZip.loadAsync(await readFile(SOURCE));

  for (const part of reviewBearingParts(zip)) {
    const xml = await zip.file(part).async('string');
    zip.file(part, stripRevisionsAndComments(xml));
  }

  const removed = STRIPPED_PARTS.filter((part) => zip.file(part));
  for (const part of removed) zip.remove(part);

  if (removed.length > 0) {
    const rels = 'word/_rels/document.xml.rels';
    if (zip.file(rels)) {
      zip.file(rels, removeRelationships(await zip.file(rels).async('string'), removed));
    }
    const contentTypes = '[Content_Types].xml';
    if (zip.file(contentTypes)) {
      zip.file(contentTypes, removeContentTypeOverrides(await zip.file(contentTypes).async('string'), removed));
    }
  }

  zip.file('docProps/core.xml', SANITIZED_CORE_PROPERTIES);

  const app = await zip.file('docProps/app.xml').async('string');
  zip.file('docProps/app.xml', sanitizeAppProperties(app));

  const FIXED_DATE = new Date('2025-01-15T00:00:00Z');
  for (const entry of Object.values(zip.files)) {
    entry.date = FIXED_DATE;
  }

  const bytes = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    date: FIXED_DATE,
  });
  await writeFile(OUT, bytes);

  console.log(`Wrote ${path.relative(process.cwd(), OUT)} (${bytes.length} bytes)`);
}

await main();
