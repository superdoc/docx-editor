#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { docxPrivacyFindings, type DocxPrivacyFinding } from './lib/docx-privacy.mts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function listTrackedDocx(): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--', ':(icase)*.docx'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  return out.split('\0').filter(Boolean);
}

function main(): number {
  const files = listTrackedDocx();
  const failures: { file: string; findings: DocxPrivacyFinding[] }[] = [];

  for (const relativePath of files) {
    let bytes: Buffer;
    try {
      bytes = readFileSync(path.join(REPO_ROOT, relativePath));
    } catch (error) {
      failures.push({
        file: relativePath,
        findings: [{ kind: 'unreadable', detail: error instanceof Error ? error.message : String(error) }],
      });
      continue;
    }

    const findings = docxPrivacyFindings(relativePath, bytes);
    if (findings.length > 0) {
      failures.push({ file: relativePath, findings });
    }
  }

  if (failures.length === 0) {
    console.log(`DOCX privacy gate: ${files.length} fixtures clean.`);
    return 0;
  }

  console.error(
    `DOCX privacy gate FAILED: ${failures.length} of ${files.length} fixtures carry unapproved metadata.\n`,
  );
  for (const failure of failures) {
    console.error(`  ${failure.file}`);
    for (const finding of failure.findings) {
      console.error(`      ${finding.kind}: ${finding.detail}`);
    }
  }
  console.error(
    [
      '',
      'Fix by one of:',
      '  1. node scripts/sanitize-docx.mts <file>   (strip identity metadata in place)',
      '  2. Replace the fixture with a synthetic equivalent.',
      '  3. Move an externally sourced document out of the public tree.',
      '',
      'Only add a REVIEWED_EXCEPTIONS entry (lib/docx-privacy.mts) when the metadata is',
      'provably synthetic or cleared for redistribution, and record why.',
    ].join('\n'),
  );
  return 1;
}

process.exit(main());
