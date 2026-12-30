import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('../scripts/check-generated.mts', import.meta.url));

function write(root: string, file: string, contents: string) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), contents);
}

function git(root: string, args: string[]) {
  execFileSync('git', args, { cwd: root, stdio: 'ignore' });
}

function createApp(t: TestContext, generator: string, committed: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'superdoc-docs-generated-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  write(
    root,
    'package.json',
    JSON.stringify({
      name: 'generated-fixture',
      private: true,
      scripts: { 'generate:reference': 'node generate.mjs' },
    }),
  );
  write(root, 'generate.mjs', generator);
  for (const [file, contents] of Object.entries(committed)) write(root, file, contents);
  git(root, ['init', '-q']);
  git(root, ['add', '.']);
  git(root, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'fixture']);
  return root;
}

function check(root: string) {
  const result = spawnSync(process.execPath, [checker], { cwd: root, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const writesReference = `
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('generated', { recursive: true });
writeFileSync('generated/reference.json', '{"current":true}\\n');
`;

test('passes when the generator reproduces every committed file it owns', (t) => {
  const root = createApp(t, writesReference, {
    'generated/reference.json': '{"current":true}\n',
    'generated/theme-token-index.json': '{}\n',
  });
  const result = check(root);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /reproduces every committed generated file/);
});

test('names a committed file the generator now writes differently', (t) => {
  const root = createApp(t, writesReference, { 'generated/reference.json': '{"current":false}\n' });
  const result = check(root);
  assert.equal(result.status, 1);
  assert.match(result.output, /These committed generated files are stale:\n {2}generated\/reference\.json/);
});

test('names a committed file the generator no longer writes and keeps files written outside the app', (t) => {
  const root = createApp(t, writesReference, {
    'generated/reference.json': '{"current":true}\n',
    'generated/retired.json': '{}\n',
    'generated/theme-token-index.json': '{}\n',
  });
  const result = check(root);
  assert.equal(result.status, 1);
  assert.match(result.output, /no longer writes these committed generated files:\n {2}generated\/retired\.json\n\n/);
  assert.doesNotMatch(result.output, /theme-token-index/);
  assert.equal(existsSync(join(root, 'generated/retired.json')), false);
  assert.equal(readFileSync(join(root, 'generated/theme-token-index.json'), 'utf8'), '{}\n');
});

test('shows why the generator failed and restores the committed files', (t) => {
  const root = createApp(t, "console.log('reason printed on stdout');\nprocess.exit(3);\n", {
    'generated/reference.json': '{"current":true}\n',
  });
  const result = check(root);
  assert.equal(result.status, 1);
  assert.match(result.output, /reason printed on stdout/);
  assert.match(result.output, /generate:reference failed\. Its output is above\./);
  assert.equal(readFileSync(join(root, 'generated/reference.json'), 'utf8'), '{"current":true}\n');
});
