import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveTestCommand } from '../lib/test-command.mts';

const PUBLIC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function writeFixtureFile(repoDir: string, relativePath: string, content: string): void {
  const absolutePath = path.join(repoDir, relativePath);
  mkdirSync(path.dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content);
}

function runTestEntrypoint({ privateWorkspaces }: { privateWorkspaces: boolean }): string[] {
  const repoDir = mkdtempSync(path.join(os.tmpdir(), 'superdoc-test-entrypoint-'));
  const fakeBin = path.join(repoDir, 'fake-bin');
  const invocationLog = path.join(repoDir, 'pnpm-invocations.txt');
  mkdirSync(path.join(repoDir, 'scripts'), { recursive: true });
  mkdirSync(fakeBin, { recursive: true });
  copyFileSync(path.join(PUBLIC_ROOT, 'scripts/test.mts'), path.join(repoDir, 'scripts/test.mts'));
  writeFixtureFile(
    repoDir,
    'scripts/lib/test-command.mts',
    readFileSync(path.join(PUBLIC_ROOT, 'scripts/lib/test-command.mts'), 'utf8'),
  );
  copyFileSync(
    path.join(PUBLIC_ROOT, 'scripts/test-superdoc-command.mts'),
    path.join(repoDir, 'scripts/test-superdoc-command.mts'),
  );
  writeFixtureFile(
    repoDir,
    'package.json',
    `${JSON.stringify({ name: 'test-entrypoint-fixture', private: true, type: 'module' })}\n`,
  );
  if (privateWorkspaces) {
    writeFixtureFile(repoDir, 'apps/cli/package.json', '{}\n');
    writeFixtureFile(repoDir, 'packages/sdk/package.json', '{}\n');
  }
  writeFixtureFile(
    repoDir,
    'fake-bin/pnpm',
    `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(invocationLog)}\nexit 0\n`,
  );
  chmodSync(path.join(fakeBin, 'pnpm'), 0o755);

  const result = spawnSync(process.execPath, ['scripts/test.mts'], {
    cwd: repoDir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
    },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return readFileSync(invocationLog, 'utf8').trim().split('\n');
}

test('public test launcher calls the Orbit adapter only when the canonical suite lives beside public', () => {
  const checkout = mkdtempSync(path.join(os.tmpdir(), 'superdoc-test-dispatch-'));
  const publicRoot = path.join(checkout, 'superdoc', 'public');
  const launcher = 'scripts/test-superdoc-command.mts';
  writeFixtureFile(publicRoot, launcher, readFileSync(path.join(PUBLIC_ROOT, launcher), 'utf8'));
  writeFixtureFile(
    publicRoot,
    'scripts/lib/test-command.mts',
    readFileSync(path.join(PUBLIC_ROOT, 'scripts/lib/test-command.mts'), 'utf8'),
  );
  writeFixtureFile(checkout, 'scripts/public-editor-test-run.mjs', 'console.log("Orbit", ...process.argv.slice(2))');
  writeFixtureFile(publicRoot, 'runner.mjs', 'console.log("standalone", ...process.argv.slice(2))');
  const invoke = () =>
    spawnSync(process.execPath, [launcher, process.execPath, 'runner.mjs', '--grep', 'case name'], {
      cwd: publicRoot,
      encoding: 'utf8',
    });
  const exported = invoke();
  assert.equal(exported.status, 0, exported.stderr);
  assert.equal(exported.stdout.trim(), 'standalone --grep case name');
  writeFixtureFile(checkout, 'superdoc/test-suites/suite-homes.json', '{}');
  const orbit = invoke();
  assert.equal(orbit.status, 0, orbit.stderr);
  assert.equal(orbit.stdout.trim(), `Orbit ${process.execPath} runner.mjs --grep case name`);
});

test('Windows pnpm dispatch uses the executable entry point without a shell and preserves Vitest arguments', () => {
  const checkout = mkdtempSync(path.join(os.tmpdir(), 'superdoc-windows-test-dispatch-'));
  const args = ['exec', 'vp', 'test', 'run', '--project', '*@superdoc', 'case with spaces.test.ts'];
  const shim = path.join(checkout, 'pnpm with spaces.cjs');
  writeFixtureFile(checkout, 'pnpm with spaces.cjs', 'console.log(JSON.stringify(process.argv.slice(2)))');
  const [node, nodeArgs] = resolveTestCommand('pnpm', args, { platform: 'win32', pnpmEntry: shim });
  assert.equal(node, process.execPath);
  assert.deepEqual(nodeArgs, [shim, ...args]);
  const result = spawnSync(node, nodeArgs, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), args);
  const executable = path.join(checkout, 'pnpm.exe');
  assert.deepEqual(resolveTestCommand('pnpm', args, { platform: 'win32', pnpmEntry: executable }), [executable, args]);
});

function planLocalCi({
  privateWorkspaces,
  docsV1RouteScripts = privateWorkspaces,
}: {
  privateWorkspaces: boolean;
  docsV1RouteScripts?: boolean;
}): string {
  const repoDir = mkdtempSync(path.join(os.tmpdir(), 'superdoc-local-ci-plan-'));
  mkdirSync(path.join(repoDir, 'scripts/lib'), { recursive: true });
  copyFileSync(path.join(PUBLIC_ROOT, 'scripts/oss-local-ci.mts'), path.join(repoDir, 'scripts/oss-local-ci.mts'));
  copyFileSync(
    path.join(PUBLIC_ROOT, 'scripts/lib/object-guards.mts'),
    path.join(repoDir, 'scripts/lib/object-guards.mts'),
  );
  writeFixtureFile(repoDir, '.nvmrc', '22.21.1\n');
  writeFixtureFile(
    repoDir,
    'package.json',
    `${JSON.stringify({ name: 'local-ci-plan-fixture', packageManager: 'pnpm@11.24.0', private: true })}\n`,
  );
  writeFixtureFile(repoDir, '.github/workflows/validate.yml', 'name: Validate\n');
  for (const workflowPath of [
    '.github/workflows/declarations.yml',
    '.github/workflows/document-api.yml',
    '.github/workflows/examples.yml',
    '.github/workflows/react.yml',
    '.github/workflows/ci-vue.yml',
    '.github/workflows/vscode.yml',
  ]) {
    writeFixtureFile(repoDir, workflowPath, `name: ${workflowPath}\n`);
  }
  writeFixtureFile(
    repoDir,
    'apps/docs/package.json',
    `${JSON.stringify({
      name: '@superdoc/docs',
      scripts: docsV1RouteScripts
        ? {
            'check:v1-routes': 'node scripts/v1-routes.mts check',
            'test:v1-routes': 'node --test tests/v1-routes.test.mts',
          }
        : {},
    })}\n`,
  );
  if (privateWorkspaces) {
    writeFixtureFile(repoDir, 'apps/cli/package.json', '{}\n');
    writeFixtureFile(repoDir, 'apps/mcp/package.json', '{}\n');
    writeFixtureFile(repoDir, 'packages/sdk/package.json', '{}\n');
    for (const workflowPath of [
      '.github/workflows/ci-docs.yml',
      '.github/workflows/ci-mcp.yml',
      '.github/workflows/ci-sdk.yml',
      '.github/workflows/ci-superdoc.yml',
    ]) {
      writeFixtureFile(repoDir, workflowPath, `name: ${workflowPath}\n`);
    }
  }

  const result = spawnSync(process.execPath, ['scripts/oss-local-ci.mts', '--plan'], {
    cwd: repoDir,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

test('the root test entrypoint skips only commands owned by omitted private workspaces', () => {
  const projectedInvocations = runTestEntrypoint({ privateWorkspaces: false });
  assert.deepEqual(projectedInvocations, [
    'run test:layout-contracts',
    'exec vp test run',
    '-r --parallel --filter @superdoc/document-api --filter @superdoc/layout-engine --filter @superdoc/common test',
  ]);

  const orbitInvocations = runTestEntrypoint({ privateWorkspaces: true });
  assert.deepEqual(orbitInvocations, [
    ...projectedInvocations,
    '--prefix packages/sdk run test:scripts',
    '--silent --filter @superdoc-testing/document-api-smoke test',
  ]);
});

test('the local CI plan skips only stages owned by omitted private workspaces', () => {
  const privateStageIds = [
    'sdk-scripts',
    'docs-content',
    'docs-document-api-smoke',
    'docs-v1-routes',
    'docs-v1-routes-test',
  ];
  const projectedPlan = planLocalCi({ privateWorkspaces: false });
  assert.doesNotMatch(projectedPlan, /docs-collections/u);
  for (const stageId of privateStageIds) {
    assert.doesNotMatch(projectedPlan, new RegExp(`\\b${stageId}\\b`, 'u'));
  }
  assert.doesNotMatch(projectedPlan, /lane ci-sdk-mcp/u);
  assert.match(projectedPlan, /lane ci-superdoc: CI V2 Public validation/u);
  assert.match(projectedPlan, /workflow: \.github\/workflows\/validate\.yml/u);
  for (const stageId of ['typecheck', 'other-vitest', 'coverage']) {
    assert.match(projectedPlan, new RegExp(`\\b${stageId}:.*test-superdoc-command\\.mts`, 'u'));
  }
  for (const stageId of ['release-scripts', 'workflow-paths', 'consumer-install', 'public-boundary', 'slow-tests']) {
    assert.match(projectedPlan, new RegExp(`\\b${stageId}\\b`, 'u'));
  }
  assert.doesNotMatch(projectedPlan, /workflow: \.github\/workflows\/ci-superdoc\.yml/u);
  for (const publicWorkflow of ['declarations', 'document-api', 'examples', 'react', 'ci-vue', 'vscode']) {
    assert.match(projectedPlan, new RegExp(`\\.github/workflows/${publicWorkflow}\\.yml`, 'u'));
  }
  assert.doesNotMatch(projectedPlan, /workflow: \.github\/workflows\/ci-docs\.yml/u);

  const orbitPlan = planLocalCi({ privateWorkspaces: true });
  assert.doesNotMatch(orbitPlan, /docs-collections/u);
  for (const stageId of privateStageIds) {
    assert.match(orbitPlan, new RegExp(`\\b${stageId}\\b`, 'u'));
  }
  assert.match(orbitPlan, /lane ci-sdk-mcp/u);
  assert.match(orbitPlan, /lane ci-superdoc: CI SuperDoc/u);
  assert.match(orbitPlan, /workflow: \.github\/workflows\/ci-superdoc\.yml/u);
  for (const orbitWorkflow of ['declarations', 'document-api', 'examples', 'react', 'vscode', 'ci-docs']) {
    assert.match(orbitPlan, new RegExp(`\\.github/workflows/${orbitWorkflow}\\.yml`, 'u'));
  }

  const mixedPlan = planLocalCi({ privateWorkspaces: true, docsV1RouteScripts: false });
  assert.match(mixedPlan, /lane ci-sdk-mcp/u);
  for (const stageId of ['docs-v1-routes', 'docs-v1-routes-test']) {
    assert.doesNotMatch(mixedPlan, new RegExp(`\\b${stageId}\\b`, 'u'));
  }
});
