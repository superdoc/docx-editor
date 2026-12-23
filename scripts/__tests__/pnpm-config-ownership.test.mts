import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from '../lib/object-guards.mts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function toRepositoryPath(path: string, separator = sep): string {
  return path.split(separator).join('/');
}

const SHAREABLE_KEYS = [
  'overrides',
  'patchedDependencies',
  'allowBuilds',
  'packageExtensions',
  'peerDependencyRules',
  'allowedDeprecatedVersions',
  'supportedArchitectures',
];

interface WorkspaceProject {
  path: string;
}

function readWorkspaceProjects(): WorkspaceProject[] {
  const projects: unknown = JSON.parse(
    execFileSync('pnpm', ['--recursive', 'list', '--depth', '-1', '--json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    }),
  );
  if (!Array.isArray(projects)) throw new Error('pnpm list --json did not print an array of projects');
  return projects.map((project: unknown) => {
    if (!isRecord(project) || typeof project.path !== 'string') {
      throw new Error(`pnpm list --json printed a project without a path: ${JSON.stringify(project)}`);
    }
    return { path: project.path };
  });
}

function listWorkspaceManifests(
  projects: readonly WorkspaceProject[] = readWorkspaceProjects(),
  manifestExists: (path: string) => boolean = existsSync,
): string[] {
  const manifestNames = ['package.json', 'package.json5', 'package.yaml'];

  return projects
    .map(({ path }) => resolve(path))
    .filter((projectPath) => projectPath !== REPO_ROOT)
    .map((projectPath) => manifestNames.map((name) => resolve(projectPath, name)).find(manifestExists))
    .filter((manifestPath) => manifestPath !== undefined)
    .map((manifestPath) => toRepositoryPath(relative(REPO_ROOT, manifestPath)));
}

test('the root manifest declares no pnpm settings', () => {
  const manifest: unknown = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8'));
  assert.ok(
    isRecord(manifest) && !('pnpm' in manifest),
    'package.json#pnpm duplicates pnpm-workspace.yaml and is not read by pnpm 11. ' +
      'Declare the setting in pnpm-workspace.yaml instead.',
  );
});

interface Attestation {
  sha256: string;
  reviewedBy: string;
}

const REVIEWED_NON_JSON_MANIFESTS: Readonly<Record<string, Attestation>> = Object.freeze({});

function attestationProblem(
  relativePath: string,
  source: string,
  reviewed: Readonly<Record<string, Attestation>> = REVIEWED_NON_JSON_MANIFESTS,
): string | null {
  const digest = createHash('sha256').update(source).digest('hex');
  const entry = Object.hasOwn(reviewed, relativePath) ? reviewed[relativePath] : null;
  if (!entry) return `${relativePath} (never reviewed; sha256 ${digest})`;
  if (entry.sha256 !== digest) {
    return (
      `${relativePath} (edited since ${entry.reviewedBy} reviewed it; ` +
      `sha256 is now ${digest}, recorded ${entry.sha256})`
    );
  }
  return null;
}

test('no workspace manifest declares a setting that belongs to pnpm-workspace.yaml', () => {
  const offenders: string[] = [];
  const unreadable: string[] = [];
  for (const relativePath of listWorkspaceManifests()) {
    if (!relativePath.endsWith('.json')) {
      const problem = attestationProblem(relativePath, readFileSync(resolve(REPO_ROOT, relativePath), 'utf8'));
      if (problem) unreadable.push(problem);
      continue;
    }
    const manifest: unknown = JSON.parse(readFileSync(resolve(REPO_ROOT, relativePath), 'utf8'));
    if (!isRecord(manifest) || !manifest.pnpm) continue;
    const declared = Object.keys(manifest.pnpm);
    if (declared.length > 0) offenders.push(`${relativePath} (${declared.join(', ')})`);
  }
  assert.deepEqual(
    offenders,
    [],
    `these manifests declare pnpm settings that belong in pnpm-workspace.yaml:\n  ${offenders.join('\n  ')}\n` +
      `Settings pnpm reads from either file: ${SHAREABLE_KEYS.join(', ')}. ` +
      'Anything else is root-only, so a nested copy is dead configuration either way.',
  );
  assert.deepEqual(
    unreadable,
    [],
    `this guard parses package.json, and these manifests are another format pnpm reads:\n  ${unreadable.join('\n  ')}\n` +
      'Open each one. If it declares no pnpm block, record it in ' +
      'REVIEWED_NON_JSON_MANIFESTS with who checked it. If it does, move the ' +
      'settings to pnpm-workspace.yaml, because pnpm ignores a nested pnpm block ' +
      'whatever the format.',
  );
});

test('a manifest in a format this guard cannot parse is reported, not skipped', () => {
  const project = resolve(REPO_ROOT, 'apps/yaml-project');
  const manifest = resolve(project, 'package.yaml');
  assert.deepEqual(
    listWorkspaceManifests([{ path: REPO_ROOT }, { path: project }], (path) => path === manifest),
    ['apps/yaml-project/package.yaml'],
  );

  assert.ok(!'apps/yaml-project/package.yaml'.endsWith('.json'));
});

test('an attestation covers one exact file, not a pathname', () => {
  const path = 'apps/example/package.yaml';
  const reviewed = 'name: example\nversion: 1.0.0\n';
  const digest = createHash('sha256').update(reviewed).digest('hex');
  const attested = { [path]: { sha256: digest, reviewedBy: 'a human, 2026-07-31' } };

  assert.equal(attestationProblem(path, reviewed, attested), null);

  const never = attestationProblem(path, reviewed, {});
  assert.match(String(never), /never reviewed/);
  assert.match(String(never), new RegExp(digest));

  const edited = `${reviewed}pnpm:\n  overrides:\n    vue: "1.0.0"\n`;
  const changed = attestationProblem(path, edited, attested);
  assert.match(String(changed), /edited since a human, 2026-07-31 reviewed it/);
  assert.match(String(changed), new RegExp(createHash('sha256').update(edited).digest('hex')));

  assert.match(String(attestationProblem(path, `${reviewed}\n`, attested)), /edited since/);

  assert.match(String(attestationProblem('constructor', reviewed, {})), /never reviewed/);
});

test('a project path colliding with an Object prototype key is discovered', () => {
  const project = resolve(REPO_ROOT, 'constructor');
  assert.deepEqual(
    listWorkspaceManifests(
      [{ path: REPO_ROOT }, { path: project }],
      (path) => path === resolve(project, 'package.json'),
    ),
    ['constructor/package.json'],
  );
});

const MIGRATED = Object.freeze({
  allowBuilds: Object.freeze([
    '@parcel/watcher=false',
    '@playwright/browser-chromium=false',
    '@swc/core=false',
    '@vscode/vsce-sign=true',
    'canvas=true',
    'esbuild=true',
    'keytar=true',
    'lmdb=false',
    'msgpackr-extract=false',
    'msw=false',
    'onnxruntime-node=false',
    'protobufjs=false',
    'sharp=true',
  ]),
  overrides: Object.freeze([
    'canvas=3.2.3',
    'happy-dom=20.4.0',
    'jsdom=27.3.0',
    'vue=3.5.46',
    '@vue/compiler-core=3.5.46',
    '@vue/compiler-dom=3.5.46',
    '@vue/compiler-sfc=3.5.46',
    '@vue/runtime-core=3.5.46',
    '@vue/runtime-dom=3.5.46',
    '@vue/server-renderer=3.5.46',
    '@vue/shared=3.5.46',
    'axios=1.18.0',
    'protobufjs@7=7.6.4',
    'protobufjs@8=8.6.4',
    'superdoc=workspace:*',
    '@superdoc/react=workspace:*',
    '@superdoc/sdk=workspace:*',
    '@superdoc/common=workspace:*',
    '@superdoc/contracts=workspace:*',
    '@superdoc/dom-contract=workspace:*',
    '@superdoc/font-system=workspace:*',
    '@superdoc/font-utils=workspace:*',
    '@superdoc/geometry-utils=workspace:*',
    '@superdoc/layout-bridge=workspace:*',
    '@superdoc/layout-engine=workspace:*',
    '@superdoc/layout-resolved=workspace:*',
    '@superdoc/measuring-dom=workspace:*',
    '@superdoc/painter-dom=workspace:*',
    '@superdoc/preset-geometry=workspace:*',
    '@superdoc/style-engine=workspace:*',
    '@superdoc/url-validation=workspace:*',
    '@superdoc/word-layout=workspace:*',
    '@hocuspocus/provider=^2.13.6',
    '@liveblocks/client=^3.15.5',
    '@liveblocks/yjs=^3.15.5',
    '@types/minimatch=5.1.2',
    'xml-js=1.6.11',
    'y-websocket=^3.0.0',
    'yjs=^13.6.24',
  ]),
});

function readSectionEntries(workspace: string, key: string): string[] | null {
  const lines = workspace.replace(/\r\n/g, '\n').split('\n');
  const header = new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s*(?:#.*)?$`);
  const start = lines.findIndex((line) => header.test(line));
  if (start === -1) return null;
  const entries: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (/^\S/.test(line)) break;
    const sequence = line.match(/^\s+-\s+(.+?)\s*$/);
    if (sequence) {
      entries.push(unquote(stripComment(sequence[1])));
      continue;
    }
    const mapping = line.match(/^\s+('[^']+'|"[^"]+"|[^:#]+):\s*(.*)$/);
    if (mapping) entries.push(`${unquote(mapping[1].trim())}=${unquote(stripComment(mapping[2]))}`);
  }
  return entries;
}

function stripComment(value: string): string {
  const quote = value[0];
  if (quote === "'" || quote === '"') {
    const close = value.indexOf(quote, 1);
    return close === -1 ? value : value.slice(0, close + 1);
  }
  return value.replace(/\s+#.*$/, '').trim();
}

function unquote(value: string): string {
  const match = value.match(/^'(.*)'$/) ?? value.match(/^"(.*)"$/);
  return match ? match[1] : value;
}

test('the docs collaboration runtime may install its platform binary', () => {
  const workspace = readFileSync(resolve(REPO_ROOT, 'pnpm-workspace.yaml'), 'utf8');
  assert.ok(readSectionEntries(workspace, 'allowBuilds')?.includes('workerd=true'));
});

function lockedPackages(contents: string): Set<string> {
  const lines = contents.split(/\r?\n/u);
  const start = lines.indexOf('packages:');
  assert.notEqual(start, -1, 'pnpm-lock.yaml is missing packages');
  const packages = new Set<string>();
  for (const line of lines.slice(start + 1)) {
    if (/^\S/u.test(line)) break;
    const entry = /^  (\S.*?):(?:\s|$)/u.exec(line);
    if (!entry) continue;
    const key = unquote(entry[1]);
    packages.add(key);
    const at = key.indexOf('@', 1);
    if (at > 0) packages.add(key.slice(0, at));
  }
  return packages;
}

function allowanceIsLocked(selector: string, packages: ReadonlySet<string>): boolean {
  const at = selector.indexOf('@', 1);
  if (at === -1) return packages.has(selector);
  const name = selector.slice(0, at);
  const versions = selector.slice(at + 1).split('||');
  return versions.every((version) => packages.has(`${name}@${version.trim()}`));
}

test('install-script allowances only name packages in the locked graph', () => {
  const packages = lockedPackages(readFileSync(resolve(REPO_ROOT, 'pnpm-lock.yaml'), 'utf8'));
  const allowances: unknown = JSON.parse(
    execFileSync('pnpm', ['config', 'get', 'allowBuilds', '--location=project', '--json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }),
  );
  assert.ok(isRecord(allowances), 'pnpm-workspace.yaml is missing allowBuilds');
  for (const [selector, allowed] of Object.entries(allowances)) {
    if (allowed !== true) continue;
    assert.ok(
      allowanceIsLocked(selector, packages),
      `${selector} permits install scripts for a package or version absent from the public lockfile`,
    );
  }
});

test('install-script allowance guard accepts only locked package versions', () => {
  const packages = lockedPackages(
    [
      'importers:',
      '  other@1.0.0:',
      'packages:',
      '  canvas@3.2.3:',
      '  canvas@3.2.4:',
      "  '@napi-rs/canvas@0.1.100':",
      'snapshots:',
      '  other@1.0.0:',
    ].join('\r\n'),
  );
  assert.ok(allowanceIsLocked('canvas', packages));
  assert.ok(allowanceIsLocked('canvas@3.2.3', packages));
  assert.ok(allowanceIsLocked('canvas@3.2.3 || 3.2.4', packages));
  assert.ok(allowanceIsLocked('@napi-rs/canvas', packages));
  assert.ok(allowanceIsLocked('@napi-rs/canvas@0.1.100', packages));
  assert.equal(allowanceIsLocked('canvas@3.2.3 || 3.2.5', packages), false);
  assert.equal(allowanceIsLocked('@napi-rs/canvas@0.1.101', packages), false);
  assert.equal(allowanceIsLocked('other', packages), false);
});

test('readSectionEntries reads exact keys with their values, not substrings', () => {
  const sample = [
    'overrides:',
    '  vue: "3.5.32"',
    '  \'@vue/shared\': "3.5.32"',
    '  vite: npm:x # note',
    '  canvas: "3.2.3" # keep pinned',
    "  jsdom: '27.3.0' # single quotes too",
    '  marker: "a # b"',
    'packages:',
    '  - apps/*',
  ].join('\n');
  assert.deepEqual(readSectionEntries(sample, 'overrides'), [
    'vue=3.5.32',
    '@vue/shared=3.5.32',
    'vite=npm:x',
    'canvas=3.2.3',
    'jsdom=27.3.0',
    'marker=a # b',
  ]);
  assert.deepEqual(readSectionEntries(sample, 'packages'), ['apps/*']);
  assert.equal(readSectionEntries(sample, 'absent'), null);
  assert.deepEqual(
    readSectionEntries(['overrides: # pinned resolutions', '  canvas: "3.2.3"', ''].join('\n'), 'overrides'),
    ['canvas=3.2.3'],
  );
  assert.equal(readSectionEntries(['overridesExtra:', '  canvas: "3.2.3"', ''].join('\n'), 'overrides'), null);
  for (const header of ['overrides:  # pinned', 'overrides:\t# pinned', 'overrides:# pinned']) {
    assert.deepEqual(
      readSectionEntries([header, '  canvas: "3.2.3"', ''].join('\n'), 'overrides'),
      ['canvas=3.2.3'],
      `header ${JSON.stringify(header)} should name the overrides section`,
    );
  }
  assert.deepEqual(readSectionEntries(['overrides:', '  canvas: "3.2.3"', ''].join('\n'), 'overrides'), [
    'canvas=3.2.3',
  ]);
  assert.notDeepEqual(readSectionEntries(['overrides:', '  canvas: "9.9.9"', ''].join('\n'), 'overrides'), [
    'canvas=3.2.3',
  ]);
});

test('pnpm-workspace.yaml carries every setting the manifest used to hold', () => {
  const workspace = readFileSync(resolve(REPO_ROOT, 'pnpm-workspace.yaml'), 'utf8');
  const sdkWorkspaceExists = existsSync(resolve(REPO_ROOT, 'packages/sdk/langs/node/package.json'));
  for (const [key, expected] of Object.entries(MIGRATED)) {
    const present = readSectionEntries(workspace, key);
    assert.ok(present !== null, `pnpm-workspace.yaml is missing ${key}`);
    const applicableExpected = sdkWorkspaceExists
      ? expected
      : expected.filter((entry) => entry !== '@superdoc/sdk=workspace:*');
    const missing = applicableExpected.filter((entry) => !present.includes(entry));
    assert.deepEqual(
      missing,
      [],
      `pnpm-workspace.yaml#${key} no longer carries ${missing.join(', ')}, so the migration lost it`,
    );
  }

  if (!sdkWorkspaceExists) {
    const docsManifest: unknown = JSON.parse(readFileSync(resolve(REPO_ROOT, 'apps/docs/package.json'), 'utf8'));
    const devDependencies = isRecord(docsManifest) ? docsManifest.devDependencies : undefined;
    const expectedSdkVersion = String(isRecord(devDependencies) ? devDependencies['@superdoc/sdk'] : undefined);
    assert.match(expectedSdkVersion, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u);
    const overrides = readSectionEntries(workspace, 'overrides');
    assert.ok(overrides?.includes(`@superdoc/sdk=${expectedSdkVersion}`));
  }
});

test('the vite override stays a real Vite that still ships its binary', () => {
  const workspace = readFileSync(resolve(REPO_ROOT, 'pnpm-workspace.yaml'), 'utf8');

  const overrides = readSectionEntries(workspace, 'overrides');
  assert.ok(overrides !== null, 'pnpm-workspace.yaml is missing overrides');
  const vite = overrides.find((entry) => entry.startsWith('vite='));
  assert.ok(vite, 'pnpm-workspace.yaml#overrides no longer pins vite');
  assert.ok(
    !vite.includes('vite-plus-core'),
    'the vite override must not point at @voidzero-dev/vite-plus-core: it ships no `bin`, ' +
      'so every `vite` script and Playwright webServer in the workspace breaks. ' +
      'Packages that build through Vite+ take it from their own `vite-plus` devDependency.',
  );

  const catalog = readSectionEntries(workspace, 'catalog');
  assert.ok(catalog !== null, 'pnpm-workspace.yaml is missing catalog');
  assert.ok(
    catalog.some((entry) => entry.startsWith('vite-plus=')),
    'the catalog no longer carries a vite-plus entry',
  );

  const peerRules = readSectionEntries(workspace, 'peerDependencyRules');
  assert.ok(peerRules !== null, 'pnpm-workspace.yaml is missing peerDependencyRules');
  assert.ok(
    !workspace.includes('allowAny'),
    'peerDependencyRules must not waive whole peer ranges with allowAny; pin exact versions instead',
  );

  const catalogVitest = catalog.find((entry) => entry.startsWith('vitest='));
  assert.ok(catalogVitest, 'the catalog no longer carries a vitest entry');
  const vitestVersion = catalogVitest.slice('vitest='.length).replace(/^\^|^~/, '');
  assert.ok(
    peerRules.includes(`vitest=${vitestVersion}`),
    `peerDependencyRules must allow vitest ${vitestVersion} to match the catalog`,
  );
});

test('the Vitest peer exception agrees across every workspace that pins one', () => {
  const roots = {
    'superdoc/': resolve(REPO_ROOT, '..', 'pnpm-workspace.yaml'),
    'superdoc/public/': resolve(REPO_ROOT, 'pnpm-workspace.yaml'),
    'superdoc/v2/': resolve(REPO_ROOT, '..', 'v2', 'pnpm-workspace.yaml'),
  };

  const pins = new Map<string, string>();
  for (const [label, path] of Object.entries(roots)) {
    if (!existsSync(path)) continue;
    const workspace = readFileSync(path, 'utf8');
    const rules = readSectionEntries(workspace, 'peerDependencyRules');
    if (rules === null) continue;
    assert.ok(
      !workspace.includes('allowAny'),
      `${label}pnpm-workspace.yaml waives peer ranges with allowAny; pin exact versions instead`,
    );
    const vitest = rules.find((entry) => entry.startsWith('vitest='));
    if (vitest) pins.set(label, vitest.slice('vitest='.length));
  }

  assert.ok(pins.size > 0, 'expected at least one workspace to pin a Vitest peer exception');
  const [[firstLabel, expected]] = [...pins];
  for (const [label, version] of pins) {
    assert.equal(
      version,
      expected,
      `${label} pins vitest ${version} but ${firstLabel} pins ${expected}; ` +
        'the exception has to name one version or the same package resolves a different runner per root',
    );
  }
});

test('discovery follows pnpm workspace projects without mutating the repository', () => {
  const workspace = resolve(REPO_ROOT, 'packages/untracked-workspace');
  const standalone = resolve(REPO_ROOT, 'tests/standalone-project');
  const found = listWorkspaceManifests(
    [{ path: REPO_ROOT }, { path: workspace }],
    (path) => path === resolve(workspace, 'package.json'),
  );

  assert.deepEqual(found, ['packages/untracked-workspace/package.json']);
  const standalonePath = toRepositoryPath(relative(REPO_ROOT, standalone));
  assert.ok(!found.some((path) => path.startsWith(standalonePath)));
  assert.equal(
    toRepositoryPath('packages\\untracked-workspace\\package.json', '\\'),
    'packages/untracked-workspace/package.json',
  );
});
