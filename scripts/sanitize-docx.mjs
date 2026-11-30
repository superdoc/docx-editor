#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  decodeXmlPart,
  attributeValueOf,
  decodeXmlEntities,
  encodeXmlText,
  elementEndSource,
  elementNameSource,
  emptyElementPattern,
  encodeXmlPart,
  isEncryptedDocx,
  isGenericContentTypeName,
  isReportableCustomProperty,
  organizationReceivers,
  relationshipTargetProblem,
  RELATIONSHIPS_PART,
  TEXT_ELEMENTS,
  VISIBLE_TEXT_PARTS,
  pairedElementPattern,
  isStandardsNamespace,
  contentTypeNames,
  readZipEntries,
  writeZipEntries,
} from './lib/docx-privacy.mts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SYNTHETIC_AUTHOR = 'SuperDoc Test User';
const SYNTHETIC_COMPANY = 'SuperDoc';
const SYNTHETIC_USER_ID = 'S::reviewer@example.com::00000000-0000-0000-0000-000000000000';
const SYNTHETIC_STAMP = 'SUPERDOC-TEST VERSION 1.0a';
const SYNTHETIC_HYPERLINK = 'https://example.com/';

const DOCUMENT_STAMP_PATTERN =
  /\b[A-Z][A-Z0-9]{2,}(?:[-_][A-Z0-9]+){1,4}\s+(?:VERSION|VER|V)\s*[\d.]+[a-z]?\b|\b(?:DMS|NRPORTBL|IMANAGE|EDOCS)[-_ ]?\d{4,}\b/g;

const ELEMENT_RULES = [
  { part: 'docProps/core.xml', tag: 'dc:creator', value: SYNTHETIC_AUTHOR },
  { part: 'docProps/core.xml', tag: 'cp:lastModifiedBy', value: SYNTHETIC_AUTHOR },
  { part: 'docProps/core.xml', tag: 'dc:title', value: '' },
  { part: 'docProps/core.xml', tag: 'dc:subject', value: '' },
  { part: 'docProps/core.xml', tag: 'cp:keywords', value: '' },
  { part: 'docProps/core.xml', tag: 'dc:description', value: '' },
  { part: 'docProps/app.xml', tag: 'Company', value: SYNTHETIC_COMPANY },
  { part: 'docProps/app.xml', tag: 'Manager', value: '' },
  { part: 'docProps/app.xml', tag: 'HyperlinkBase', value: '', when: (current) => Boolean(relationshipTargetProblem(current)) },
  { part: 'docProps/app.xml', tag: 'Template', value: 'Normal.dotm' },
];

function textOfElement(xml, tag) {
  const localName = tag.includes(':') ? tag.split(':').pop() : tag;
  const match = pairedElementPattern(localName, 'i').exec(xml);
  return match ? match[2].trim() : '';
}

function replaceElementText(xml, tag, value) {
  const localName = tag.includes(':') ? tag.split(':').pop() : tag;
  const paired = pairedElementPattern(localName);
  if (paired.test(xml)) {
    return xml.replace(paired, `$1${value}$3`);
  }
  return xml;
}

function replaceIdentityAttributes(xml) {
  const attributePattern = (attribute) =>
    new RegExp(`(<[A-Za-z_](?:[^>"']|"[^"]*"|'[^']*')*?\\s${attribute}\\s*=\\s*)(?:"([^"]*)"|'([^']*)')`, 'g');
  const rewrite = (value) => (match, prefix, double) => {
    const quote = double === undefined ? "'" : '"';
    return `${prefix}${quote}${value}${quote}`;
  };
  return xml
    .replace(attributePattern('[A-Za-z0-9_.-]+:author'), rewrite(SYNTHETIC_AUTHOR))
    .replace(attributePattern('[A-Za-z0-9_.-]+:initials'), rewrite('ST'))
    .replace(attributePattern('[A-Za-z0-9_.-]+:userId'), rewrite(SYNTHETIC_USER_ID));
}

/**
 * @param {Buffer} buffer
 * @returns {{ buffer: Buffer, changed: boolean }}
 */
export function sanitizeDocxBuffer(buffer) {
  if (isEncryptedDocx(buffer)) {
    return { buffer, changed: false };
  }
  const entries = readZipEntries(buffer);
  let changed = false;

  for (const { part, tag, value, when } of ELEMENT_RULES) {
    if (!entries.has(part)) continue;
    const original = decodeXmlPart(entries.get(part));
    if (when && !when(textOfElement(original, tag))) continue;
    const updated = replaceElementText(original, tag, value);
    if (updated !== original) {
      entries.set(part, encodeXmlPart(updated));
      changed = true;
    }
  }

  for (const [name, content] of entries) {
    if (!/^word\/.*\.xml$/i.test(name)) continue;
    const original = decodeXmlPart(content);
    if (!/\s[A-Za-z0-9_.-]+:(?:author|initials|userId)\s*=\s*["']/.test(original)) continue;
    const updated = replaceIdentityAttributes(original);
    if (updated !== original) {
      entries.set(name, encodeXmlPart(updated));
      changed = true;
    }
  }

  if (entries.has('docProps/custom.xml')) {
    const original = decodeXmlPart(entries.get('docProps/custom.xml'));
    const updated = dropDmsProperties(original);
    if (updated !== original) {
      entries.set('docProps/custom.xml', encodeXmlPart(updated));
      changed = true;
    }
  }

  if (dropOrgCustomXml(entries)) {
    changed = true;
  }

  if (redactDocumentStamps(entries)) {
    changed = true;
  }

  if (retargetExternalRelationships(entries)) {
    changed = true;
  }

  return { buffer: changed ? writeZipEntries(entries) : buffer, changed };
}

/**
 * Point unreviewed external relationships at a reserved address.
 *
 * The relationship element is kept and only its `Target` is rewritten, so the
 * `r:id` referenced from the document body still resolves. Deleting it would
 * trade a privacy finding for a broken package.
 *
 * @param {Map<string, Buffer>} entries
 * @returns {boolean} whether anything was rewritten
 */
function retargetExternalRelationships(entries) {
  let changed = false;
  for (const [name, content] of entries) {
    if (!RELATIONSHIPS_PART.test(name)) continue;
    const original = decodeXmlPart(content);
    const updated = original.replace(emptyElementPattern('Relationship'), (element) => {
      if (!attributeValueOf(element, 'TargetMode').match(/^External$/i)) return element;
      const value = attributeValueOf(element, 'Target');
      if (!relationshipTargetProblem(value)) return element;
      return element.replace(/(Target\s*=\s*)(?:"[^"]*"|'[^']*')/i, `$1"${SYNTHETIC_HYPERLINK}"`);
    });
    if (updated !== original) {
      entries.set(name, encodeXmlPart(updated));
      changed = true;
    }
  }
  return changed;
}

/**
 * Replace document-management stamps rendered into visible text.
 *
 * A firm's template or matter reference is printed in a footer as an ordinary
 * run, so it survives every property-level cleanup and shows on the page. The
 * run is rewritten in place, which keeps the paragraph, its formatting, and
 * every surrounding element intact: layout tests still see a footer with text,
 * just not somebody else's reference.
 *
 * @param {Map<string, Buffer>} entries
 * @returns {boolean} whether anything was rewritten
 */
function redactDocumentStamps(entries) {
  let changed = false;
  for (const [name, content] of entries) {
    if (!VISIBLE_TEXT_PARTS.test(name)) continue;
    const original = decodeXmlPart(content);

    const nodes = TEXT_ELEMENTS
      .flatMap((localName) => [...original.matchAll(pairedElementPattern(localName))])
      .sort((left, right) => left.index - right.index);
    if (nodes.length === 0) continue;

    const decoded = nodes.map((node) => decodeXmlEntities(node[2]));
    const joined = decoded.join('');
    const spaced = decoded.join(' ');
    const spans = [];
    for (const match of joined.matchAll(DOCUMENT_STAMP_PATTERN)) {
      const stamp = match[0].trim();
      if (stamp === SYNTHETIC_STAMP || SYNTHETIC_STAMP.startsWith(stamp)) continue;
      spans.push([match.index, match.index + match[0].length]);
    }
    for (const match of spaced.matchAll(DOCUMENT_STAMP_PATTERN)) {
      const stamp = match[0].trim();
      if (stamp === SYNTHETIC_STAMP || SYNTHETIC_STAMP.startsWith(stamp)) continue;
      const gapsBefore = (position) => {
        let consumed = 0;
        for (let index = 0; index < nodes.length; index += 1) {
          consumed += decoded[index].length + (index > 0 ? 1 : 0);
          if (consumed > position) return index;
        }
        return Math.max(0, nodes.length - 1);
      };
      const start = match.index - gapsBefore(match.index);
      const end = match.index + match[0].length - gapsBefore(match.index + match[0].length);
      if (!spans.some(([a, b]) => a === start && b === end)) spans.push([start, end]);
    }
    if (spans.length === 0) continue;
    spans.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [start, end] of spans) {
      const last = merged[merged.length - 1];
      if (last && start <= last[1]) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    spans.length = 0;
    spans.push(...merged);

    let cursor = 0;
    let updated = original;
    const replacements = [];
    for (const [nodeIndex, node] of nodes.entries()) {
      const value = decoded[nodeIndex];
      const start = cursor;
      const end = cursor + value.length;
      cursor = end;
      let text = '';
      let position = start;
      let emitted = false;
      for (const [spanStart, spanEnd] of spans) {
        if (spanEnd <= start || spanStart >= end) continue;
        text += value.slice(position - start, Math.max(0, spanStart - start));
        if (spanStart >= start && !emitted) {
          text += SYNTHETIC_STAMP;
          emitted = true;
        }
        position = Math.min(end, spanEnd);
      }
      if (position === start && !emitted) continue;
      text += value.slice(position - start);
      const isCdata = node[2].includes('<![CDATA[');
      const written = isCdata ? `<![CDATA[${text.replace(/\]\]>/g, ']]]]><![CDATA[>')}]]>` : encodeXmlText(text);
      replacements.push([node.index, node[0].length, `${node[1]}${written}${node[3]}`]);
    }
    for (const [index, length, replacement] of replacements.slice().reverse()) {
      updated = updated.slice(0, index) + replacement + updated.slice(index + length);
    }

    if (updated !== original) {
      entries.set(name, encodeXmlPart(updated));
      changed = true;
    }
  }
  return changed;
}

/**
 * Remove `customXml` parts that name the originating organization (SharePoint
 * content types, contract-automation vocabularies).
 *
 * These parts are inert document-management baggage: nothing in the editor,
 * the diff engine, or any test reads them. They are dropped together with their
 * `itemProps`/`_rels` siblings and their `[Content_Types].xml` overrides and
 * document relationships, so the package stays internally consistent.
 *
 * @param {Map<string, Buffer>} entries
 * @returns {boolean} whether anything was removed
 */
function dropOrgCustomXml(entries) {
  const doomed = new Set();
  for (const [name, content] of entries) {
    if (!/^customXml\/item(?:Props)?\d*\.xml$/i.test(name)) continue;
    const xml = decodeXmlPart(content);
    const namesOrg =
      contentTypeNames(xml).some((value) => !isGenericContentTypeName(value)) ||
      organizationReceivers(xml).length > 0 ||
      (decodeXmlEntities(xml).match(/https?:\/\/[^\s"'<>]+/gi) ?? []).some((url) => !isStandardsNamespace(url));
    if (!namesOrg) continue;
    const index = name.replace(/\.xml$/i, '').replace(/^customXml\/item(?:Props)?/i, '');
    doomed.add(name);
    doomed.add(`customXml/item${index}.xml`);
    doomed.add(`customXml/itemProps${index}.xml`);
    doomed.add(`customXml/_rels/item${index}.xml.rels`);
    doomed.add(`customXml/_rels/itemProps${index}.xml.rels`);
  }
  if (doomed.size === 0) return false;

  const removedIds = new Set();
  for (const name of doomed) entries.delete(name);

  for (const relsName of [...entries.keys()].filter((name) => /(?:^|\/)_rels\/[^/]+\.rels$/i.test(name))) {
    const rels = decodeXmlPart(entries.get(relsName));
    const updated = rels.replace(emptyElementPattern('Relationship'), (element) => {
      const target = attributeValueOf(element, 'Target');
      const resolved = `customXml/${path.posix.basename(target)}`;
      if (!/customXml/i.test(target) || !doomed.has(resolved)) return element;
      const id = /Id="([^"]*)"/i.exec(element)?.[1];
      if (id) removedIds.add(id);
      return '';
    });
    entries.set(relsName, encodeXmlPart(updated));
  }

  if (entries.has('[Content_Types].xml')) {
    const types = decodeXmlPart(entries.get('[Content_Types].xml'));
    const updated = types.replace(emptyElementPattern('Override'), (element) => {
      const partName = attributeValueOf(element, 'PartName').replace(/^\//, '');
      return doomed.has(partName) ? '' : element;
    });
    entries.set('[Content_Types].xml', encodeXmlPart(updated));
  }

  return true;
}

/**
 * Remove `<property>` elements whose name matches a document-management system.
 * Remaining properties keep their original `pid` values; Word tolerates gaps in
 * the sequence, and renumbering would churn every fixture unnecessarily.
 *
 * @param {string} xml
 * @returns {string}
 */
function dropDmsProperties(xml) {
  return xml.replace(
    new RegExp(
      `<${elementNameSource('property')}\\b[^>]*\\bname\\s*=\\s*(?:"([^"]*)"|'([^']*)')[^>]*>[\\s\\S]*?${elementEndSource('property')}`,
      'gi',
    ),
    (element, doubleQuoted, singleQuoted) => {
      const name = (doubleQuoted ?? singleQuoted ?? '').trim();
      return isReportableCustomProperty(name) ? '' : element;
    },
  );
}

function listTrackedDocx() {
  const out = execFileSync('git', ['ls-files', '-z', '--', ':(icase)*.docx'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  return out.split('\0').filter(Boolean);
}

function main(argv) {
  const targets = argv.includes('--all')
    ? listTrackedDocx()
    : argv.filter((arg) => !arg.startsWith('-'));

  if (targets.length === 0) {
    console.error('Usage: node scripts/sanitize-docx.mjs <file.docx> [...] | --all');
    return 1;
  }

  let changedCount = 0;
  for (const target of targets) {
    const absolute = path.isAbsolute(target) ? target : path.join(REPO_ROOT, target);
    const { buffer, changed } = sanitizeDocxBuffer(readFileSync(absolute));
    if (changed) {
      writeFileSync(absolute, buffer);
      changedCount += 1;
      console.log(`sanitized ${target}`);
    }
  }
  console.log(`\n${changedCount} of ${targets.length} fixtures rewritten.`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}
