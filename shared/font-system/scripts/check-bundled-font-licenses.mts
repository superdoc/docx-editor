#!/usr/bin/env node

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fontSystemRoot = path.resolve(here, '..');
const repoRoot = path.resolve(fontSystemRoot, '../..');
const assetsDir = path.join(fontSystemRoot, 'assets');
const manifestPath = path.join(assetsDir, 'font-assets.manifest.json');
const runtimeManifestPath = path.join(fontSystemRoot, 'src/bundled-manifest.ts');
const notices = {
  licenses: path.join(assetsDir, 'LICENSES.md'),
  ofl: path.join(assetsDir, 'OFL.txt'),
  apache: path.join(assetsDir, 'Apache-2.0.txt'),
  thirdParty: path.join(repoRoot, 'THIRD_PARTY_LICENSES.md'),
  fontsSync: path.join(repoRoot, 'packages/fonts/scripts/sync-assets.mts'),
  fontsPackageJson: path.join(repoRoot, 'packages/fonts/package.json'),
};

const BUNDLED_FONT_SPDX =
  'OFL-1.1 AND Apache-2.0 AND (AGPL-3.0-only WITH PS-or-PDF-font-exception-20170817) AND (GPL-2.0-only WITH Font-exception-2.0) AND LicenseRef-GUST-Font-License-1.0';
const VALID_LICENSES = new Set([
  'OFL-1.1',
  'Apache-2.0',
  'AGPL-3.0-only WITH PS-or-PDF-font-exception-20170817',
  'GPL-2.0-only WITH Font-exception-2.0',
  'LicenseRef-GUST-Font-License-1.0',
]);
const VALID_WEIGHTS = new Set(['normal', 'bold']);
const VALID_STYLES = new Set(['normal', 'italic']);
const FOUR_FACE_SUFFIXES = ['Regular', 'Bold', 'Italic', 'BoldItalic'];

interface RuntimeRow {
  family: string;
  license: string;
  files: string[];
}

const errors: string[] = [];

function fail(message: string): void {
  errors.push(message);
}

function readText(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function includesNormalized(haystack: string, needle: unknown): boolean {
  return normalizeText(haystack).includes(normalizeText(String(needle)));
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  const property: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
  return property;
}

function listField(value: unknown, key: string): unknown[] | null {
  const list = field(value, key);
  return Array.isArray(list) ? list : null;
}

function listIncludes(value: unknown, key: string, needle: string): boolean {
  return listField(value, key)?.includes(needle) ?? false;
}

function isOneOf(values: ReadonlySet<string>, value: unknown): boolean {
  return typeof value === 'string' && values.has(value);
}

function oflNoticeFragments(family: unknown): string[] {
  const fragments: string[] = [];
  const singleRfnMarker = ' with Reserved Font Name ';
  const copyrightNotice = String(field(family, 'copyrightNotice'));
  const reservedFontName = field(family, 'reservedFontName');
  if (copyrightNotice.includes(singleRfnMarker)) {
    const [ownerNotice] = copyrightNotice.split(singleRfnMarker);
    if (ownerNotice) fragments.push(ownerNotice);
    if (reservedFontName) fragments.push(`Reserved Font Name "${reservedFontName}"`);
  } else if (field(family, 'copyrightNotice')) {
    fragments.push(copyrightNotice);
  }
  if (copyrightNotice.includes('Copyright (c) 2012 Red Hat, Inc.')) {
    fragments.push('Copyright (c) 2012 Red Hat, Inc.');
  }
  fragments.push('Licensed under the SIL Open Font License, Version 1.1');
  return fragments;
}

function sha256(file: string): string {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function readJson(file: string): unknown {
  const parsed: unknown = JSON.parse(readText(file));
  return parsed;
}

function sorted(values: Iterable<string>): string[] {
  return [...values].sort((a, b) => a.localeCompare(b));
}

function parseRuntimeManifest(): RuntimeRow[] {
  const source = readText(runtimeManifestPath);
  const rows: RuntimeRow[] = [];
  const pattern = /family\('([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\)/g;
  let match = pattern.exec(source);
  while (match !== null) {
    const [, family, filePrefix, license] = match;
    rows.push({
      family,
      license,
      files: FOUR_FACE_SUFFIXES.map((suffix) => `${filePrefix}-${suffix}.woff2`),
    });
    match = pattern.exec(source);
  }
  const customPattern = /familyWithFaces\('([^']+)'\s*,\s*'([^']+)'\s*,\s*\[([\s\S]*?)\]\)/g;
  const facePattern = /{\s*weight:\s*'([^']+)'\s*,\s*style:\s*'([^']+)'\s*,\s*file:\s*'([^']+)'\s*}/g;
  match = customPattern.exec(source);
  while (match !== null) {
    const [, family, license, faceBlock] = match;
    const files: string[] = [];
    let faceMatch = facePattern.exec(faceBlock);
    while (faceMatch !== null) {
      files.push(faceMatch[3]);
      faceMatch = facePattern.exec(faceBlock);
    }
    rows.push({ family, license, files });
    match = customPattern.exec(source);
  }
  return rows;
}

function compareSets(label: string, actual: ReadonlySet<string>, expected: ReadonlySet<string>): void {
  const actualSorted = sorted(actual);
  const expectedSorted = sorted(expected);
  const missing = expectedSorted.filter((value) => !actual.has(value));
  const extra = actualSorted.filter((value) => !expected.has(value));
  if (missing.length) fail(`${label}: missing ${missing.join(', ')}`);
  if (extra.length) fail(`${label}: extra ${extra.join(', ')}`);
}

for (const file of [manifestPath, runtimeManifestPath, ...Object.values(notices)]) {
  if (!fs.existsSync(file)) fail(`required file missing: ${path.relative(repoRoot, file)}`);
}

if (errors.length === 0) {
  const manifest = readJson(manifestPath);
  const assetFiles = new Set(fs.readdirSync(assetsDir).filter((name) => name.endsWith('.woff2')));
  const manifestFamilies = new Set<string>();
  const manifestFiles = new Set<string>();
  const manifestFamilyRows = new Map<string, unknown>();
  const spdxExpression = field(manifest, 'spdxExpression');
  const families = listField(manifest, 'families');

  if (field(manifest, 'schemaVersion') !== 1) fail('font-assets.manifest.json schemaVersion must be 1');
  if (spdxExpression !== BUNDLED_FONT_SPDX) {
    fail(`font-assets.manifest.json spdxExpression must be "${BUNDLED_FONT_SPDX}"`);
  }
  if (!families || families.length === 0) {
    fail('font-assets.manifest.json must contain at least one family');
  }

  for (const family of families ?? []) {
    const familyField = field(family, 'family');
    if (!familyField) {
      fail('manifest family row is missing family');
      continue;
    }
    const familyName = String(familyField);
    const license = field(family, 'license');
    if (manifestFamilies.has(familyName)) fail(`duplicate family in manifest: ${familyName}`);
    manifestFamilies.add(familyName);
    manifestFamilyRows.set(familyName, family);

    if (!isOneOf(VALID_LICENSES, license)) fail(`${familyName}: unsupported license ${license}`);
    if (!field(family, 'version')) fail(`${familyName}: missing version`);
    if (!field(family, 'upstreamSource')) fail(`${familyName}: missing upstreamSource`);
    if (!field(family, 'copyrightNotice')) fail(`${familyName}: missing copyrightNotice`);
    const licenseFiles = listField(family, 'licenseFiles');
    if (!licenseFiles || licenseFiles.length === 0) {
      fail(`${familyName}: missing licenseFiles`);
    }
    for (const licenseFile of licenseFiles ?? []) {
      if (!fs.existsSync(path.join(assetsDir, String(licenseFile))))
        fail(`${familyName}: license file missing: ${licenseFile}`);
    }
    if (license === 'OFL-1.1' && !listIncludes(family, 'licenseFiles', 'OFL.txt')) {
      fail(`${familyName}: OFL-1.1 row must list OFL.txt`);
    }
    if (license === 'Apache-2.0' && !listIncludes(family, 'licenseFiles', 'Apache-2.0.txt')) {
      fail(`${familyName}: Apache-2.0 row must list Apache-2.0.txt`);
    }
    if (
      license === 'AGPL-3.0-only WITH PS-or-PDF-font-exception-20170817' &&
      !listIncludes(family, 'licenseFiles', 'AGPL-3.0.txt')
    ) {
      fail(`${familyName}: AGPL-3.0 row must list AGPL-3.0.txt`);
    }
    if (license === 'GPL-2.0-only WITH Font-exception-2.0' && !listIncludes(family, 'licenseFiles', 'GPL-2.0.txt')) {
      fail(`${familyName}: GPL-2.0 row must list GPL-2.0.txt`);
    }
    if (
      license === 'LicenseRef-GUST-Font-License-1.0' &&
      !listIncludes(family, 'licenseFiles', 'GUST-Font-License-1.0.txt')
    ) {
      fail(`${familyName}: GUST row must list GUST-Font-License-1.0.txt`);
    }

    const faces = listField(family, 'faces');
    if (!faces || faces.length === 0) {
      fail(`${familyName}: missing faces`);
      continue;
    }
    for (const face of faces) {
      const faceFile = field(face, 'file');
      if (!faceFile) {
        fail(`${familyName}: face missing file`);
        continue;
      }
      const file = String(faceFile);
      const faceSha256 = field(face, 'sha256');
      const weight = field(face, 'weight');
      const style = field(face, 'style');
      if (manifestFiles.has(file)) fail(`duplicate face file in manifest: ${file}`);
      manifestFiles.add(file);

      const facePath = path.join(assetsDir, file);
      if (!fs.existsSync(facePath)) {
        fail(`${familyName}: missing face file ${file}`);
      } else if (sha256(facePath) !== faceSha256) {
        fail(`${file}: sha256 mismatch`);
      }
      if (!isOneOf(VALID_WEIGHTS, weight)) fail(`${file}: invalid weight ${weight}`);
      if (!isOneOf(VALID_STYLES, style)) fail(`${file}: invalid style ${style}`);
      if (!/^[a-f0-9]{64}$/.test(String(faceSha256 ?? ''))) fail(`${file}: sha256 must be 64 lowercase hex chars`);
    }
  }

  compareSets('asset directory vs font-assets.manifest.json', assetFiles, manifestFiles);

  const runtimeRows = parseRuntimeManifest();
  if (runtimeRows.length === 0) fail('could not parse bundled runtime manifest rows');
  const runtimeFamilies = new Set(runtimeRows.map((row) => row.family));
  compareSets('runtime BUNDLED_MANIFEST vs legal manifest families', runtimeFamilies, manifestFamilies);
  for (const runtime of runtimeRows) {
    const legal = manifestFamilyRows.get(runtime.family);
    if (!legal) continue;
    const legalLicense = field(legal, 'license');
    if (legalLicense !== runtime.license) {
      fail(`${runtime.family}: runtime license ${runtime.license} does not match legal manifest ${legalLicense}`);
    }
    compareSets(
      `${runtime.family}: runtime files vs legal manifest files`,
      new Set(runtime.files),
      new Set((listField(legal, 'faces') ?? []).map((face) => String(field(face, 'file') ?? ''))),
    );
  }

  const licensesText = readText(notices.licenses);
  const oflText = readText(notices.ofl);
  const thirdPartyText = readText(notices.thirdParty);
  const fontsSyncText = readText(notices.fontsSync);
  const fontsPackageJson = readJson(notices.fontsPackageJson);

  if (!licensesText.includes(String(spdxExpression))) fail('LICENSES.md missing bundled font SPDX expression');
  if (!thirdPartyText.includes(String(spdxExpression))) {
    fail('THIRD_PARTY_LICENSES.md missing bundled font SPDX expression');
  }
  if (!fontsSyncText.includes(".endsWith('.md')") || !fontsSyncText.includes(".endsWith('.txt')")) {
    fail('@superdoc/fonts sync-assets.mts must copy license texts (.md/.txt) alongside the .woff2');
  }
  if (!listIncludes(fontsPackageJson, 'files', 'assets')) {
    fail('@superdoc/fonts package.json "files" must include "assets" so licenses ship with the fonts');
  }

  for (const family of families ?? []) {
    const familyName = String(field(family, 'family'));
    const copyrightNotice = field(family, 'copyrightNotice');
    const trademarkNotice = field(family, 'trademarkNotice');
    if (!licensesText.includes(familyName)) fail(`LICENSES.md missing family ${familyName}`);
    if (!thirdPartyText.includes(familyName)) fail(`THIRD_PARTY_LICENSES.md missing family ${familyName}`);
    if (!includesNormalized(licensesText, copyrightNotice)) {
      fail(`LICENSES.md missing copyright notice for ${familyName}`);
    }
    if (trademarkNotice && !includesNormalized(licensesText, trademarkNotice)) {
      fail(`LICENSES.md missing trademark notice for ${familyName}`);
    }
    if (trademarkNotice && !includesNormalized(thirdPartyText, trademarkNotice)) {
      fail(`THIRD_PARTY_LICENSES.md missing trademark notice for ${familyName}`);
    }
    if (field(family, 'license') === 'OFL-1.1') {
      if (!oflText.includes(familyName)) fail(`OFL.txt missing family ${familyName}`);
      for (const fragment of oflNoticeFragments(family)) {
        if (!includesNormalized(oflText, fragment)) fail(`OFL.txt missing copyright notice for ${familyName}`);
      }
    }
  }
}

if (errors.length) {
  console.error('[font-license-check] FAIL');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log('[font-license-check] OK');
