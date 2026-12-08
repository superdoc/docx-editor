#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isObjectRecord } from '../src/helpers/object-guards.ts';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SBOM_DIR = path.join(PACKAGE_ROOT, 'build-receipts', 'sbom');
const SBOM_SUFFIX = '.cdx.json';
const OSV_EXIT_NO_FINDINGS = 0;
const OSV_EXIT_FINDINGS = 1;
const OSV_EXIT_NO_PACKAGES = 128;
const USAGE = [
  'Usage: scan-bundle-sbom.mts [--require-scanner] [file-or-directory ...]',
  'Scans bundled-component SBOMs (default: build-receipts/sbom) with osv-scanner.',
  'Fails on known malware (MAL- advisories) and prints other findings.',
  'Skips when osv-scanner is not on PATH, unless --require-scanner is given.',
].join('\n');

export interface OsvFinding {
  source: string;
  packageName: string;
  version: string;
  id: string;
  aliases: string[];
  malware: boolean;
}

function asRecord(value: unknown): Record<string, unknown> {
  return isObjectRecord(value) ? value : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isMalwareId(id: string): boolean {
  return id.startsWith('MAL-');
}

/** Flattens osv-scanner's `--format json` output into one finding per package and advisory. */
export function findingsFromOsvJson(output: unknown): OsvFinding[] {
  const findings: OsvFinding[] = [];
  for (const result of asArray(asRecord(output).results)) {
    const source = String(asRecord(asRecord(result).source).path ?? '');
    for (const entry of asArray(asRecord(result).packages)) {
      const pkg = asRecord(asRecord(entry).package);
      for (const vulnerability of asArray(asRecord(entry).vulnerabilities)) {
        const id = String(asRecord(vulnerability).id ?? '');
        const aliases = asArray(asRecord(vulnerability).aliases).map(String);
        findings.push({
          source,
          packageName: String(pkg.name ?? ''),
          version: String(pkg.version ?? ''),
          id,
          aliases,
          malware: isMalwareId(id) || aliases.some(isMalwareId),
        });
      }
    }
  }
  return findings;
}

export function formatFinding(finding: OsvFinding): string {
  const aliases = finding.aliases.length > 0 ? ` (${finding.aliases.join(', ')})` : '';
  return `${finding.packageName}@${finding.version}: ${finding.id}${aliases} in ${path.basename(finding.source)}`;
}

/** Expands files and directories into the sorted list of CycloneDX SBOMs to scan. */
export function collectSbomFiles(inputs: string[]): string[] {
  const files = new Set<string>();
  for (const input of inputs) {
    const resolved = path.resolve(input);
    if (!existsSync(resolved)) throw new Error(`SBOM path does not exist: ${resolved}`);
    if (statSync(resolved).isDirectory()) {
      for (const name of readdirSync(resolved)) {
        if (name.endsWith(SBOM_SUFFIX)) files.add(path.join(resolved, name));
      }
    } else {
      if (!resolved.endsWith(SBOM_SUFFIX))
        throw new Error(`osv-scanner only detects CycloneDX files named *${SBOM_SUFFIX}: ${resolved}`);
      files.add(resolved);
    }
  }
  return [...files].sort();
}

function parseArgs(argv: string[]): { requireScanner: boolean; inputs: string[] } {
  const inputs: string[] = [];
  let requireScanner = false;
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--require-scanner') requireScanner = true;
    else if (arg.startsWith('--')) throw new Error(`Unknown argument: ${arg}\n${USAGE}`);
    else inputs.push(arg);
  }
  return { requireScanner, inputs: inputs.length > 0 ? inputs : [DEFAULT_SBOM_DIR] };
}

function main(): number {
  const { requireScanner, inputs } = parseArgs(process.argv.slice(2));
  const files = collectSbomFiles(inputs);
  if (files.length === 0) {
    console.error(`[scan-bundle-sbom] no *${SBOM_SUFFIX} files in ${inputs.join(', ')}; run the public build first`);
    return 1;
  }

  const probe = spawnSync('osv-scanner', ['--version'], { encoding: 'utf8' });
  if (probe.error) {
    const message = `[scan-bundle-sbom] osv-scanner is not on PATH; ${files.length} SBOM(s) were not scanned`;
    if (requireScanner) {
      console.error(`${message}. Install osv-scanner or drop --require-scanner.`);
      return 1;
    }
    console.log(`${message}. Skipping.`);
    return 0;
  }

  const scan = spawnSync(
    'osv-scanner',
    ['scan', 'source', '--format', 'json', ...files.flatMap((file) => ['-L', file])],
    {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  if (scan.status === OSV_EXIT_NO_PACKAGES) {
    console.log(`[scan-bundle-sbom] osv-scanner found no packages in ${files.length} SBOM(s)`);
    return 0;
  }
  if (scan.status !== OSV_EXIT_NO_FINDINGS && scan.status !== OSV_EXIT_FINDINGS) {
    console.error(scan.stderr);
    console.error(`[scan-bundle-sbom] osv-scanner failed with exit ${scan.status ?? scan.signal}`);
    return 1;
  }

  const findings = findingsFromOsvJson(JSON.parse(scan.stdout));
  const malware = findings.filter((finding) => finding.malware);
  const other = findings.filter((finding) => !finding.malware);
  console.log(
    `[scan-bundle-sbom] scanned ${files.length} SBOM(s): ${files.map((file) => path.basename(file)).join(', ')}`,
  );
  for (const finding of other) console.log(`[scan-bundle-sbom] advisory: ${formatFinding(finding)}`);
  for (const finding of malware) console.error(`[scan-bundle-sbom] MALWARE: ${formatFinding(finding)}`);
  if (malware.length > 0) {
    console.error(`[scan-bundle-sbom] ${malware.length} known-malware finding(s) in bundled packages`);
    return 1;
  }
  console.log(`[scan-bundle-sbom] no known malware; ${other.length} other advisory finding(s)`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
