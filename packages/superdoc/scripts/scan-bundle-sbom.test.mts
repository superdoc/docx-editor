import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import { collectSbomFiles, findingsFromOsvJson } from './scan-bundle-sbom.mts';

const SCRIPT = path.join(import.meta.dirname, 'scan-bundle-sbom.mts');

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'scan-bundle-sbom-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function osvOutput(vulnerabilities: Array<{ id: string; aliases?: string[] }>) {
  return {
    results: [
      {
        source: { path: '/receipts/sbom/npm-es.cdx.json', type: 'sbom' },
        packages: [{ package: { name: 'eventemitter3', version: '5.0.1', ecosystem: 'npm' }, vulnerabilities }],
      },
    ],
  };
}

function writeSbom(name: string): string {
  const directory = path.join(root, 'sbom');
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, name);
  writeFileSync(file, '{}');
  return file;
}

function writeBuiltinsOnlyFakeScanner(stdout: unknown, exitCode: number): string {
  const bin = path.join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  const scanner = path.join(bin, 'osv-scanner');
  writeFileSync(
    scanner,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "osv-scanner fake"; exit 0; fi\nprintf '%s\\n' '${JSON.stringify(stdout)}'\nexit ${exitCode}\n`,
  );
  chmodSync(scanner, 0o755);
  return bin;
}

function runScan(args: string[], binDirectory: string) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: binDirectory },
  });
}

describe('findingsFromOsvJson', () => {
  it('flags MAL- advisories by id or alias as malware', () => {
    const findings = findingsFromOsvJson(
      osvOutput([{ id: 'MAL-2025-1' }, { id: 'GHSA-aaaa', aliases: ['MAL-2025-2'] }, { id: 'GHSA-bbbb' }]),
    );
    expect(findings.map((finding) => [finding.id, finding.malware])).toEqual([
      ['MAL-2025-1', true],
      ['GHSA-aaaa', true],
      ['GHSA-bbbb', false],
    ]);
    expect(findings[0]).toMatchObject({ packageName: 'eventemitter3', version: '5.0.1' });
  });

  it('treats output without results as no findings', () => {
    expect(findingsFromOsvJson({})).toEqual([]);
  });
});

describe('collectSbomFiles', () => {
  it('keeps only CycloneDX files osv-scanner can detect', () => {
    const sbom = writeSbom('npm-es.cdx.json');
    writeFileSync(path.join(root, 'sbom', 'notes.json'), '{}');
    expect(collectSbomFiles([path.join(root, 'sbom')])).toEqual([sbom]);
    expect(() => collectSbomFiles([path.join(root, 'sbom', 'notes.json')])).toThrow(/\*\.cdx\.json/);
  });
});

describe('scan-bundle-sbom CLI', () => {
  it('skips with a message when osv-scanner is absent, unless the scanner is required', () => {
    writeSbom('npm-es.cdx.json');
    const empty = path.join(root, 'empty-bin');
    mkdirSync(empty);

    const skipped = runScan([path.join(root, 'sbom')], empty);
    expect(skipped.status).toBe(0);
    expect(skipped.stdout).toContain('osv-scanner is not on PATH; 1 SBOM(s) were not scanned. Skipping.');

    const required = runScan(['--require-scanner', path.join(root, 'sbom')], empty);
    expect(required.status).toBe(1);
    expect(required.stderr).toContain('Install osv-scanner or drop --require-scanner.');
  });

  it('accepts the separator that `pnpm run audit:sbom -- --require-scanner` forwards', () => {
    writeSbom('npm-es.cdx.json');
    const empty = path.join(root, 'empty-bin');
    mkdirSync(empty);

    const required = runScan(['--', '--require-scanner', path.join(root, 'sbom')], empty);
    expect(required.status).toBe(1);
    expect(required.stderr).toContain('Install osv-scanner or drop --require-scanner.');
    expect(required.stderr).not.toContain('Unknown argument');
  });

  it('fails on known malware and passes with other advisories', () => {
    writeSbom('npm-es.cdx.json');

    const malware = runScan(
      [path.join(root, 'sbom')],
      writeBuiltinsOnlyFakeScanner(osvOutput([{ id: 'MAL-2025-1' }]), 1),
    );
    expect(malware.status).toBe(1);
    expect(malware.stderr).toContain('MALWARE: eventemitter3@5.0.1: MAL-2025-1');

    rmSync(path.join(root, 'bin'), { recursive: true });
    const advisory = runScan(
      [path.join(root, 'sbom')],
      writeBuiltinsOnlyFakeScanner(osvOutput([{ id: 'GHSA-bbbb' }]), 1),
    );
    expect(advisory.status).toBe(0);
    expect(advisory.stdout).toContain('advisory: eventemitter3@5.0.1: GHSA-bbbb');
  });

  it('fails when there is nothing to scan', () => {
    mkdirSync(path.join(root, 'sbom'));
    expect(runScan([path.join(root, 'sbom')], path.join(root, 'sbom')).status).toBe(1);
  });
});
