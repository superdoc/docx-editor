import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHECKER = resolve(dirname(fileURLToPath(import.meta.url)), '../check-public-boundary.mts');

function runCheckerOn(
  files: Record<string, string>,
  {
    symlinks = {},
    symlinksCheckedOutAsFiles = {},
  }: { symlinks?: Record<string, string>; symlinksCheckedOutAsFiles?: Record<string, string> } = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'public-boundary-'));
  try {
    mkdirSync(join(root, 'scripts'), { recursive: true });
    cpSync(CHECKER, join(root, 'scripts', 'check-public-boundary.mts'));

    for (const [relativePath, contents] of Object.entries(files)) {
      const absolute = join(root, relativePath);
      mkdirSync(dirname(absolute), { recursive: true });
      writeFileSync(absolute, contents);
    }

    for (const [relativePath, target] of Object.entries(symlinks)) {
      const absolute = join(root, relativePath);
      mkdirSync(dirname(absolute), { recursive: true });
      symlinkSync(target, absolute);
    }

    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });

    for (const [relativePath, target] of Object.entries(symlinksCheckedOutAsFiles)) {
      const absolute = join(root, relativePath);
      mkdirSync(dirname(absolute), { recursive: true });
      writeFileSync(absolute, target);
      const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: root, input: target })
        .toString()
        .trim();
      execFileSync('git', ['update-index', '--add', '--cacheinfo', `120000,${blob},${relativePath}`], { cwd: root });
    }

    const result = spawnSync(process.execPath, [join(root, 'scripts', 'check-public-boundary.mts')], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('fails an example test that reads a fixture from outside the repository', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/toolbar.spec.ts': `const DOC = new URL('../../../../labs/fixtures/source.docx', import.meta.url);\n`,
  });
  assert.equal(status, 1);
  assert.match(output, /examples\/__tests__\/toolbar\.spec\.ts/);
  assert.match(output, /labs\/fixtures\/source\.docx/);
});

test('passes the same test once it points at an in-repository fixture', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/toolbar.spec.ts': `const DOC = new URL('./fixtures/source.docx', import.meta.url);\n`,
    'examples/__tests__/fixtures/source.docx': 'binary-ish placeholder',
  });
  assert.equal(status, 0, output);
});

test('reports whether an escaping path exists locally, to separate a private dependency from a stale path', () => {
  const { output } = runCheckerOn({
    'examples/app/__tests__/a.test.ts': `import x from '../../../../nonexistent/thing.js';\n`,
  });
  assert.match(output, /does not exist/);
});

test('allows an in-repository relative path that dips through a parent directory', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `import helper from '../../b/helper.js';\n`,
    'packages/b/helper.js': 'export default 1;\n',
  });
  assert.equal(status, 0, output);
});

test('does not miscount a specifier resolved against import.meta.url', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const root = new URL('../..', import.meta.url);\n`,
  });
  assert.equal(status, 0, output);
});

test('catches an escape written as new URL against import.meta.url', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.spec.ts': `const DOC = new URL('../../../labs/private.docx', import.meta.url);\n`,
  });
  assert.equal(status, 1, output);
  assert.match(output, /labs\/private\.docx/);
});

test('catches an escape written as path.resolve from a directory', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/b.spec.ts': `const p = path.resolve(__dirname, '../../../labs/foo');\n`,
  });
  assert.equal(status, 1, output);
  assert.match(output, /labs\/foo/);
});

test('ignores runtime and build files, which the export seam owns instead', () => {
  const { status, output } = runCheckerOn({
    'packages/superdoc/vite.config.js': `const V2 = path.resolve(__dirname, '../../../v2');\n`,
    'apps/cli/src/lib/document-v2.ts': `export * from '../../../../../v2/headless/dist/index.js';\n`,
  });
  assert.equal(status, 0, output);
});

test('ignores prose that names the private repository without referencing a path', () => {
  const { status, output } = runCheckerOn({
    'examples/README.md': 'Fixtures promoted from the private labs/ corpus are rebuilt here as synthetic documents.\n',
  });
  assert.equal(status, 0, output);
});

test('scans markdown inside a scanned surface for real escaping paths', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/NOTES.md': 'See `../../../../labs/proofing/spec.md` for the scenario.\n',
  });
  assert.equal(status, 1, output);
});

test('catches a cwd-anchored escape that no plausible base keeps inside', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.spec.ts': `const p = path.resolve(process.cwd(), '../../../../../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
  assert.match(output, /labs\/private\.docx/);
});

test('catches a lone cwd-anchored escape rather than guessing a base that suits it', () => {
  const { status, output } = runCheckerOn({
    'packages/superdoc/src/a.test.ts': `const p = path.resolve(process.cwd(), '../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
  assert.match(output, /labs\/private\.docx/);
});

test('scans Windows-style backslash parent traversals', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.spec.ts': 'const p = path.resolve(__dirname, "..\\\\..\\\\..\\\\labs\\\\private.docx");\n',
  });
  assert.equal(status, 1, output);
});

test('carries cwd anchoring across a multiline call', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': [
      'const p = resolve(',
      '  process.cwd(),',
      "  '../private/secret.docx',",
      ');',
      '',
    ].join('\n'),
  });
  assert.equal(status, 1, output);
  assert.match(output, /private\/secret\.docx/);
});

test('does not read a comment mentioning process.cwd() as code', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': [
      '// Anchored at this file rather than at process.cwd().',
      "const p = fileURLToPath(new URL('../../b/x.mdx', import.meta.url));",
      '',
    ].join('\n'),
    'packages/b/x.mdx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('resolves an unbased relative path from the runner cwd', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const p = resolve('../private/secret.docx');\n`,
  });
  assert.equal(status, 1, output);
  assert.match(output, /private\/secret\.docx/);
});

test('rejects an absolute path naming somebody home directory', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.spec.ts': `const p = '/home/alice/private/secret.docx';\n`,
  });
  assert.equal(status, 1, output);
  assert.match(output, /home\/alice/);
});

test('ignores scratch absolute paths that tests pass as synthetic arguments', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `expect(buildArgs('/tmp/superdoc')).toContain('--minify');\n`,
  });
  assert.equal(status, 0, output);
});

test('an exemption approves only its own candidate, not the whole file', () => {
  const { status, output } = runCheckerOn({
    'scripts/__tests__/check-public-boundary.test.mts': [
      "const approved = '../../labs/fixtures/source.docx';",
      `const unrelated = '/${'Users'}/someone-else/private/secret.docx';`,
      '',
    ].join('\n'),
  });
  assert.equal(status, 1, output);
  assert.match(output, /someone-else/);
  assert.doesNotMatch(output, /labs\/fixtures\/source\.docx/);
});

test('treats every path-taking fs call as cwd-relative, not just resolve', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const e = readdirSync('../labs/private');\n`,
  });
  assert.equal(status, 1, output);
  assert.match(output, /labs\/private/);
});

test('rejects a Windows drive path even on a posix runner', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.spec.ts': `const w = 'C:/${'Users'}/alice/private.docx';\n`,
  });
  assert.equal(status, 1, output);
});

test('does not merge semicolon-free statements when anchoring cwd', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.spec.ts': [
      "const p = resolve(process.cwd(), 'apps/x')",
      "const q = new URL('../fixtures/y.mdx', import.meta.url)",
      '',
    ].join('\n'),
    'examples/fixtures/y.mdx': 'y\n',
  });
  assert.equal(status, 0, output);
});

test('does not read a string escape as a Windows drive path', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.spec.ts': 'const yaml = "jobs:\\n  d:\\n    steps: []";\n',
  });
  assert.equal(status, 0, output);
});

test('a url literal does not hide the cwd base later in the same call', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts':
      "const f = load('https://superdoc.dev', resolve(process.cwd(), '../labs/private.docx'));\n",
  });
  assert.equal(status, 1, output);
  assert.match(output, /labs\/private\.docx/);
});

test('anchors each path at its own call, not at one base per statement', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': [
      'const opts = {',
      '  cwd: process.cwd(),',
      "  fixture: new URL('../../../shared/fixtures/x.docx', import.meta.url),",
      '};',
      '',
    ].join('\n'),
    'shared/fixtures/x.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('anchors a call at the cwd when every earlier argument is relative', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const f = resolve('fixtures', '../../private/secret.docx');\n",
  });
  assert.equal(status, 1, output);
});

test('still treats an explicit directory base as file-relative', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const f = resolve(__dirname, '../../../shared/fix/x.docx');\n",
    'shared/fix/x.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('finds a traversal that follows a leading child segment', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const f = resolve(process.cwd(), 'fixtures/../../private/secret.docx');\n",
  });
  assert.equal(status, 1, output);
});

test('finds a traversal that follows a ./ prefix', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.spec.ts': "const u = new URL('./fixtures/../../../../labs/private.docx', import.meta.url);\n",
  });
  assert.equal(status, 1, output);
});

test('does not read // in a markdown url as the start of a comment', () => {
  const { status, output } = runCheckerOn({
    'examples/README.md': 'See https://example.com and [fixture](../../../private/secret.docx)\n',
  });
  assert.equal(status, 1, output);
});

test('resolves a cdn-smoke path from the directory its lane runs in', () => {
  const { status, output } = runCheckerOn({
    'packages/superdoc/tests/cdn-smoke/a.spec.ts': "const f = readFileSync('../fixtures/x.docx');\n",
    'packages/superdoc/tests/fixtures/x.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('anchors a bare path.join at the runner cwd', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const f = readFileSync(path.join('../labs/private.docx'));\n",
  });
  assert.equal(status, 1, output);
});

test('treats require.resolve as module-relative, not cwd-relative', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.cjs': "const p = require.resolve('../../../shared/x.cjs');\n",
    'shared/x.cjs': 'module.exports = 1;\n',
  });
  assert.equal(status, 0, output);
});

test('checks each path argument of a two-path call on its own', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "copyFileSync('/tmp/source.docx', '../labs/private.docx');\n",
  });
  assert.equal(status, 1, output);
  assert.match(output, /labs\/private\.docx/);
});

test('scans a python fixture, not only the javascript family', () => {
  const { status, output } = runCheckerOn({
    'packages/sdk/tests/test_fixture.py': "PATH = '../../../../labs/private.docx'\n",
  });
  assert.equal(status, 1, output);
});

test('scans an html fixture', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/fixtures/a.html': '<img src="../../../../labs/private.png">\n',
  });
  assert.equal(status, 1, output);
});

test('finds a traversal composed from separate arguments', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const p = resolve(__dirname, '..', '..', '..', '..', 'labs/private.docx');\n",
  });
  assert.equal(status, 1, output);
});

test('does not flag a composed traversal that stays inside the repository', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const p = resolve(__dirname, '..', '..', '..', 'shared/fix/x.docx');\n",
    'shared/fix/x.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('does not read a root-absolute html src as a filesystem path', () => {
  const { status, output } = runCheckerOn({
    'examples/x/index.html': '<script type="module" src="/src/main.tsx"></script>\n',
  });
  assert.equal(status, 0, output);
});

test('reports a traversal that ends at a directory', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.spec.ts': "const u = new URL('../../../', import.meta.url);\n",
  });
  assert.equal(status, 1, output);
});

test('carries preceding relative segments into the resolution', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const f = resolve('fixtures', '../shared/x.docx');\n",
    'shared/x.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('reads a template interpolation as code', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const p = `${resolve(process.cwd(), '../labs/private.docx')}`;\n",
  });
  assert.equal(status, 1, output);
});

test('treats a comment in a cts or mts test as prose', () => {
  for (const file of ['tests/consumer-typecheck/a.test.cts', 'tests/consumer-typecheck/b.test.mts']) {
    const { status, output } = runCheckerOn({
      [file]: '// the old fixture was ../../../../labs/private/x.cjs\nexport const a = 1;\n',
    });
    assert.equal(status, 0, `${file}: ${output}`);
  }
});

test('does not let a nested cwd base leak into a later independent path', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts':
      "copyFileSync(resolve(process.cwd(), 'fixtures/source.docx'), '../labs/private.docx');\n",
  });
  assert.equal(status, 1, output);
  assert.match(output, /labs\/private\.docx/);
});

test('still reads earlier arguments as the base for a join-style call', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const f = join(import.meta.dir, '../../shared/fix/x.docx');\n",
    'shared/fix/x.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('treats a native comment as prose in every scanned language', () => {
  const cases = {
    'packages/sdk/tests/t.py': '# old fixture ../../../../labs/private.docx\nX = 1\n',
    'examples/x/tests/run.sh': '# old fixture ../../../../labs/private.docx\necho hi\n',
    'examples/__tests__/a.yaml': '# old fixture ../../../../labs/private.docx\nkey: value\n',
    'examples/__tests__/a.html': '<!-- old fixture ../../../../labs/private.docx -->\n<p>hi</p>\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file}: ${output}`);
  }
});

test('still finds a real path in a language whose comments it now knows', () => {
  const { status, output } = runCheckerOn({
    'packages/sdk/tests/t.py': "PATH = '../../../../labs/private.docx'\n",
  });
  assert.equal(status, 1, output);
});

test('closes a template interpolation on its own brace, not an inner one', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const p = `${{ ok: true } && resolve(process.cwd(), '../labs/private.docx')}`;\n",
  });
  assert.equal(status, 1, output);
});

test('composes segments that follow an explicit directory base', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const f = resolve(__dirname, '..', '../../../labs/private.docx');\n",
  });
  assert.equal(status, 1, output);
});

test('does not over-compose a directory base that stays inside', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': "const f = resolve(__dirname, '..', 'fix/x.docx');\n",
    'packages/a/fix/x.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('looks through a path transformer to the call that anchors it', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const d = readFileSync(path.normalize('../labs/private.docx'));\n`,
  });
  assert.equal(status, 1, output);
  assert.match(output, /labs\/private\.docx/);
});

test('still takes the base from the call around a path transformer', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const d = resolve(__dirname, path.normalize('../../shared/fix/x.docx'));\n`,
    'shared/fix/x.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('matches a composed traversal whose last fragment ends the argument list', () => {
  const { status, output } = runCheckerOn({
    'examples/a.test.ts': `const r = resolve(__dirname, '..', '..');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not read a non-path array of dot-dot strings as a traversal', () => {
  const { status, output } = runCheckerOn({
    'examples/a.test.ts': `expect(parts).toEqual(['..', '..', 'literal']);\n`,
  });
  assert.equal(status, 0, output);
});

test('matches a lone dot-dot fragment that composes a whole path', () => {
  const { status, output } = runCheckerOn({
    'tests/a.test.ts': `const root = resolve(process.cwd(), '..');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not read a lone dot-dot string outside a path-composing call', () => {
  const { status, output } = runCheckerOn({
    'examples/a.test.ts': `expect(segment).toEqual('..');\n`,
  });
  assert.equal(status, 0, output);
});

test('anchors every path-taking fs call at the cwd, not only the listed ones', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `unlinkSync('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not anchor a descriptor-first fs call at the cwd', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `writeSync('../labs/handle', buffer);\n`,
  });
  assert.equal(status, 0, output);
});

test('treats the second native comment form of a format as prose too', () => {
  const cases = {
    'examples/__tests__/x.php': '<?php\n# old fixture ../../../labs/private.docx\n$p = 1;\n',
    'examples/__tests__/a.vue':
      '<template>\n  <!-- old fixture ../../../labs/private.docx -->\n  <p>hi</p>\n</template>\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file}: ${output}`);
  }
});

test('still finds a real path in php and vue beside their added comment forms', () => {
  const cases = {
    'examples/__tests__/x.php': "<?php\n$p = '../../../labs/private.docx';\n",
    'examples/__tests__/a.vue': '<template>\n  <img src="../../../labs/private.png">\n</template>\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file}: ${output}`);
  }
});

test('anchors the first argument of every two-path filesystem call', () => {
  for (const call of [
    "renameSync('../labs/private.docx', 'renamed.docx');",
    "linkSync('../labs/private.docx', 'l.docx');",
    "symlinkSync('../labs/private.docx', 's.docx');",
  ]) {
    const { status, output } = runCheckerOn({ 'packages/a/tests/a.test.ts': `${call}\n` });
    assert.equal(status, 1, `${call}: ${output}`);
  }
});

test('does not read path.relative as composing its arguments', () => {
  const { status, output } = runCheckerOn({
    'examples/a.test.ts': `const r = relative('..', '..');\n`,
  });
  assert.equal(status, 0, output);
});

test('looks through dirname before choosing the base', () => {
  const { status, output } = runCheckerOn({
    'packages/superdoc/src/__tests__/a.test.ts': `readFileSync(path.dirname('../../../labs/private.docx'));\n`,
  });
  assert.equal(status, 1, output);
});

test('catches a bare parent argument to a filesystem call', () => {
  const { status, output } = runCheckerOn({
    'tests/a.test.ts': `const entries = readdirSync('..');\n`,
  });
  assert.equal(status, 1, output);
});

test('still ignores a bare dot-dot that no call anchors or composes', () => {
  const { status, output } = runCheckerOn({
    'examples/a.test.ts': `expect(segments).toEqual(['..']);\n`,
  });
  assert.equal(status, 0, output);
});

test('anchors a dotted variant of a filesystem call', () => {
  const { status, output } = runCheckerOn({
    'packages/superdoc/src/__tests__/a.test.ts': `realpathSync.native('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not anchor a dotted call whose base function is not path-taking', () => {
  const { status, output } = runCheckerOn({
    'packages/superdoc/src/__tests__/a.test.ts': `logger.child('../labs/note.txt');\n`,
  });
  assert.equal(status, 0, output);
});

test('looks through a pass-through template tag to the first argument', () => {
  const { status, output } = runCheckerOn({
    'packages/superdoc/src/__tests__/a.test.ts': 'readFileSync(String.raw`../../../../labs/private.docx`);\n',
  });
  assert.equal(status, 1, output);
});

test('does not read a comment in an argument list as the base', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const p = resolve(__dirname, /* not process.cwd() */ '../../b/ok.txt');\n`,
    'packages/b/ok.txt': 'ok\n',
  });
  assert.equal(status, 0, output);
});

test('still reads a real process.cwd() base beside a comment', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const p = resolve(process.cwd(), /* the root */ '../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('anchors a Python relative path at the runner cwd', () => {
  const { status, output } = runCheckerOn({
    'packages/sdk/langs/python/tests/probe_test.py': "p = Path('../labs/private.docx')\n",
  });
  assert.equal(status, 1, output);
});

test('catches a machine path inside a file URL', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `readFileSync(new URL('file:///home/alice/private.docx'));\n`,
  });
  assert.equal(status, 1, output);
});

test('does not read a server route as a machine path', () => {
  const { status, output } = runCheckerOn({
    'examples/server/a.test.ts': `app.get('/home/alice/profile', handler);\n`,
  });
  assert.equal(status, 0, output);
});

test('still rejects a machine path a route-named call does not receive', () => {
  const cases = {
    'examples/a.test.ts': `get('/${'home'}/alice/private.docx');\n`,
    'examples/b.test.ts': `const p = '/${'home'}/alice/private.docx';\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('rejects a file URL even where a route would be allowed', () => {
  const { status, output } = runCheckerOn({
    'examples/server/a.test.ts': `app.get(new URL('file:///${'home'}/alice/x.docx'), handler);\n`,
  });
  assert.equal(status, 1, output);
});

test('scans an extensionless build input for escapes', () => {
  const cases = {
    'examples/agent/Makefile': 'include ../../../../labs/private.mk\n',
    'examples/agent/server/Dockerfile': 'COPY ../../../../labs/private.pem /app/key.pem\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('treats a hash comment in an extensionless build input as prose', () => {
  const { status, output } = runCheckerOn({
    'examples/agent/Dockerfile': '# old key lived at ../../../../labs/private.pem\nFROM node:22\n',
  });
  assert.equal(status, 0, output);
});

test('does not let a regex containing an escaped slash-slash hide an escape', () => {
  const { status, output } = runCheckerOn({
    'examples/a.test.ts': 'const r = /\\/\\//; const p = "../../../labs/private.docx";\n',
  });
  assert.equal(status, 1, output);
});

test('still treats a real line comment as prose beside a slash', () => {
  const cases = {
    'examples/a.test.ts': 'const p = 1; // see ../../../labs/private.docx\n',
    'examples/b.test.ts': 'const p = 1; /* ../../../labs/private.docx */\n',
    'examples/c.test.ts': 'const r = /\\/\\//; export { r };\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('anchors a shell path at the runner cwd', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.sh': "#!/bin/sh\ncat '../../labs/private.docx'\n",
  });
  assert.equal(status, 1, output);
});

test('does not flag an in-repository shell path', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.sh': "#!/bin/sh\ncat './fixtures/ok.docx'\n",
    'packages/a/tests/fixtures/ok.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('does not read a shell parameter-length expansion as a comment', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.sh': '#!/bin/sh\necho ${#value}; cat "../../labs/private.docx"\n',
  });
  assert.equal(status, 1, output);
});

test('still treats a real shell comment as prose', () => {
  const cases = {
    'packages/a/tests/a.sh': '#!/bin/sh\n# note ../../labs/private.docx\n',
    'packages/a/tests/b.sh': '#!/bin/sh\necho hi   # note ../../labs/private.docx\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('scans an extensionless entrypoint that carries a shebang', () => {
  const { status, output } = runCheckerOn({
    'examples/laravel/artisan': '#!/usr/bin/env php\n<?php\nrequire "../../../../labs/private.php";\n',
  });
  assert.equal(status, 1, output);
});

test('reads an extensionless entrypoint with its interpreter comment syntax', () => {
  const { status, output } = runCheckerOn({
    'examples/laravel/artisan': '#!/usr/bin/env php\n<?php\n// old: ../../../../labs/private.php\n',
  });
  assert.equal(status, 0, output);
});

test('the route exemption covers only a router first argument', () => {
  const cases = {
    'examples/a.test.ts': `cache.get('/${'home'}/alice/private.docx');\n`,
    'examples/b.test.ts': `app.get('/ok', '/${'home'}/alice/private.docx');\n`,
    'examples/c.test.ts': `get('/${'home'}/alice/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('a router first argument is still a route', () => {
  const cases = {
    'examples/a.test.ts': `app.get('/home/alice/profile', handler);\n`,
    'examples/b.test.ts': `router.use('/home/alice/x', mw);\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('does not let a regex brace close a template interpolation', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': 'const x = `${/}/.test("}") && resolve(process.cwd(), "../labs/private.docx")}`;\n',
  });
  assert.equal(status, 1, output);
});

test('still reads an ordinary braced regex as code', () => {
  const { status, output } = runCheckerOn({
    'examples/a.test.ts': 'const r = /a{2}/; export { r };\n',
  });
  assert.equal(status, 0, output);
});

test('anchors an extensionless shell entrypoint at the runner cwd too', () => {
  const cases = {
    'packages/a/tests/run-thing': '#!/bin/sh\ncat "../../labs/private.docx"\n',
    'packages/a/tests/run-bash': '#!/usr/bin/env bash\ncat "../../labs/private.docx"\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('does not treat every extensionless entrypoint as cwd-relative', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/run-node': '#!/usr/bin/env node\nimport x from "../../b/helper.js";\n',
    'packages/b/helper.js': 'export default 1;\n',
  });
  assert.equal(status, 0, output);
});

test('does not anchor a same-named call that is not path.resolve', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const p = Promise.resolve('../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('still anchors a real path.resolve', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const p = path.resolve('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('anchors the rest of the Python filesystem surface', () => {
  const cases = {
    'packages/a/tests/a_test.py': 'import os\nos.remove("../labs/private.docx")\n',
    'packages/a/tests/b_test.py': 'import shutil\nshutil.copy("../labs/private.docx", "x")\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('reads a statically computed filesystem call as the name it spells', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `fs['readFileSync']('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('rejects a symlink whose target escapes the repository', () => {
  const dangling = runCheckerOn(
    { 'examples/__tests__/a.spec.ts': 'export const x = 1;\n' },
    { symlinks: { 'examples/__tests__/fixture.ts': '../../../labs/nonexistent.ts' } },
  );
  assert.equal(dangling.status, 1, dangling.output);
  assert.match(dangling.output, /examples\/__tests__\/fixture\.ts/);

  const binary = runCheckerOn({}, { symlinks: { 'examples/__tests__/source.docx': '../../../labs/private.docx' } });
  assert.equal(binary.status, 1, binary.output);
});

test('allows a symlink that stays inside the repository', () => {
  const { status, output } = runCheckerOn(
    { 'examples/__tests__/AGENTS.md': 'notes\n' },
    { symlinks: { 'examples/__tests__/CLAUDE.md': 'AGENTS.md' } },
  );
  assert.equal(status, 0, output);
});

test('scans an SVG asset for an escaping reference', () => {
  const { status, output } = runCheckerOn({
    'examples/app/public/logo.svg': '<svg><image href="../../../../labs/private.png"/></svg>\n',
  });
  assert.equal(status, 1, output);
});

test('treats an SGML comment in an SVG as prose', () => {
  const { status, output } = runCheckerOn({
    'examples/app/public/logo.svg': '<svg><!-- was ../../../../labs/private.png --></svg>\n',
  });
  assert.equal(status, 0, output);
});

test('does not read a hash after a token as a comment in Python or PHP', () => {
  const cases = {
    'packages/a/tests/a_test.py': `x=1# '../../labs/private.docx'\n`,
    'packages/a/tests/a.php': `<?php\n$x=1# '../../labs/private.docx'\n;\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still reads a Python path that only looks like a comment suffix', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a_test.py': `open("../labs/private.docx")# note\n`,
  });
  assert.equal(status, 1, output);
});

test('does not let a regex character class holding a slash open a comment', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const matcher = /[/*]/;\nreadFileSync('../../../../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('leaves a path-shaped character class visible', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const s = '[../../../../labs/private.docx]';\nreadFileSync('../../../../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not read an array join separator as a path', () => {
  const cases = {
    'packages/a/b/c/tests/a.test.ts': `const s = ['x','y'].join('../../../../labs/private.docx');\n`,
    'packages/a/b/c/tests/b.test.ts': `const s = xs.map(f).join('../../../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still anchors a real path.join', () => {
  const cases = {
    'packages/a/tests/a.test.ts': `path.join('../../../../labs/private.docx');\n`,
    'packages/a/tests/b.test.ts': `join('../../../../labs/private.docx');\n`,
    'packages/a/tests/c.test.ts': `segments.join('../../../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('does not judge a traversal whose leading segments are discarded', () => {
  const cases = {
    'packages/a/b/c/tests/a.test.ts': `readFileSync(path.basename('../../../../labs/private.docx'));\n`,
    'packages/a/b/c/tests/a_test.py': `open(Path('../../../../labs/private.docx').name)\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still judges a transformer that keeps the traversal', () => {
  const cases = {
    'packages/a/b/c/tests/a.test.ts': `readFileSync(path.dirname('../../../../labs/private.docx'));\n`,
    'packages/a/b/c/tests/b.test.ts': `readFileSync(path.normalize('../../../../labs/private.docx'));\n`,
    'packages/a/b/c/tests/c.test.ts': `path.basename(resolve('../../../../labs/private.docx'));\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors a PHP filesystem call at the runner cwd', () => {
  const cases = {
    'examples/getting-started/laravel/routes/web.php': `<?php\nfile_get_contents('../../../../labs/private.docx');\n`,
    'examples/getting-started/laravel/routes/api.php': `<?php\nfopen('../../../../labs/private.docx', 'r');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('does not flag an in-repository PHP path', () => {
  const { status, output } = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php\nfile_get_contents('./fixture.txt');\n`,
    'examples/getting-started/laravel/routes/fixture.txt': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('does not read a printed shell string as a filesystem access', () => {
  const cases = {
    'packages/a/tests/a.sh': `#!/bin/sh\nprintf '%s\\n' '../labs/private.docx'\n`,
    'packages/a/tests/b.sh': `#!/bin/sh\necho '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still reads a shell string that can reach the filesystem', () => {
  const cases = {
    'packages/a/tests/a.sh': `#!/bin/sh\ncat '../labs/private.docx'\n`,
    'packages/a/tests/c.sh': `#!/bin/sh\necho '../labs/private.docx' | xargs cat\n`,
    'packages/a/tests/d.sh': `#!/bin/sh\ncat $(echo '../labs/private.docx')\n`,
    'packages/a/tests/e.sh': `#!/bin/sh\necho 'x'; cat '../labs/private.docx'\n`,
    'packages/a/tests/f.sh': `#!/bin/sh\nechoserver '../labs/private.docx'\n`,
    'packages/a/tests/g.sh': `#!/bin/sh\nprintf '%s' 'x'\ncat '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors a package-local lane at the directory pnpm runs it from', () => {
  const { status, output } = runCheckerOn({
    'apps/mcp/src/__tests__/a.test.ts': `readFileSync('../../shared/common/data/blank.docx');\n`,
    'shared/common/data/blank.docx': 'x',
  });
  assert.equal(status, 0, output);
});

test('still catches a real escape from a package-local lane', () => {
  const { status, output } = runCheckerOn({
    'apps/mcp/src/__tests__/a.test.ts': `readFileSync('../../../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('reads a Makefile recipe line as shell, not as Make', () => {
  const { status, output } = runCheckerOn({
    'examples/a/b/c/Makefile': `run:\n\techo $\${#value}; cat '../../../../../labs/private.docx'\n`,
  });
  assert.equal(status, 1, output);
});

test('still treats a Makefile comment line as prose', () => {
  const { status, output } = runCheckerOn({
    'examples/a/b/c/Makefile': `# note ../../../../../labs/private.docx\nrun:\n\ttrue\n`,
  });
  assert.equal(status, 0, output);
});

test('does not read a generic method name as a Python filesystem call', () => {
  const cases = {
    'packages/a/b/c/tests/a.test.ts': `cache.remove('../../labs/private.docx');\n`,
    'packages/a/b/c/tests/b.test.ts': `queue.move('../../labs/private.docx');\n`,
    'packages/a/b/c/tests/c.test.ts': `tree.walk('../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still anchors those names in the language they belong to', () => {
  const cases = {
    'packages/a/b/c/tests/a_test.py': `os.remove('../../labs/private.docx')\n`,
    'packages/a/b/c/tests/b_test.py': `shutil.copy('../../labs/private.docx', 'x')\n`,
    'examples/getting-started/laravel/routes/web.php': `<?php\nfile_get_contents('../../../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('does not read window.open as a filesystem call', () => {
  const cases = {
    'packages/a/b/c/tests/a.test.ts': `window.open('../../labs/private.docx');\n`,
    'packages/a/b/c/tests/b.test.ts': `globalThis.open('../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still anchors the filesystem open', () => {
  const cases = {
    'packages/a/b/c/tests/a.test.ts': `open('../../labs/private.docx');\n`,
    'packages/a/b/c/tests/b.test.ts': `fs.open('../../labs/private.docx');\n`,
    'packages/a/b/c/tests/a_test.py': `open('../../labs/private.docx')\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors a Python path computed with abspath', () => {
  const cases = {
    'packages/a/b/c/tests/a_test.py': `open(os.path.abspath('../../labs/private.docx'))\n`,
    'packages/a/b/c/tests/b_test.py': `open(os.path.realpath('../../labs/private.docx'))\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors a PHP include statement at the runner cwd', () => {
  const cases = {
    'examples/getting-started/laravel/routes/web.php': `<?php\nrequire '../../../../labs/private.php';\n`,
    'examples/getting-started/laravel/routes/api.php': `<?php\ninclude_once '../../../../labs/private.php';\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('leaves a bare PHP include target alone', () => {
  const { status, output } = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php\nrequire 'bootstrap/app.php';\n`,
    'examples/getting-started/laravel/bootstrap/app.php': '<?php\n',
  });
  assert.equal(status, 0, output);
});

test('anchors the CLI lane at the directory pnpm runs it from', () => {
  const { status, output } = runCheckerOn({
    'apps/cli/src/__tests__/a.test.ts': `readFileSync('../../shared/common/data/blank.docx');\n`,
    'shared/common/data/blank.docx': 'x',
  });
  assert.equal(status, 0, output);
});

test('still catches a real escape from the CLI lane', () => {
  const { status, output } = runCheckerOn({
    'apps/cli/src/__tests__/a.test.ts': `readFileSync('../../../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('anchors a recursively run package at its own root', () => {
  const cases = {
    'packages/layout-engine/layout-engine/src/__tests__/a.test.ts': `readFileSync('../../../shared/common/data/blank.docx');\n`,
    'packages/document-api/src/__tests__/a.test.ts': `readFileSync('../../shared/common/data/blank.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents, 'shared/common/data/blank.docx': 'x' });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still catches a real escape from a recursively run package', () => {
  const { status, output } = runCheckerOn({
    'packages/layout-engine/layout-engine/src/__tests__/a.test.ts': `readFileSync('../../../../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('takes the longest matching runner prefix, not the first listed', () => {
  const cases = {
    'shared/common/src/__tests__/a.test.ts': `readFileSync('../font-utils/data/x.json');\n`,
    'shared/font-utils/src/__tests__/a.test.ts': `readFileSync('../common/data/y.json');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({
      [file]: contents,
      'shared/font-utils/data/x.json': '{}',
      'shared/common/data/y.json': '{}',
    });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('scans an environment template for an escaping path', () => {
  const cases = {
    'examples/x/server/.env.example': 'GOOGLE_APPLICATION_CREDENTIALS=../../../../labs/creds.json\n',
    'examples/x/server/.env.local': 'CREDS=../../../../labs/creds.json\n',
    'examples/x/server/.env': 'CREDS=../../../../labs/creds.json\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('treats a comment in an environment template as prose', () => {
  const { status, output } = runCheckerOn({
    'examples/x/server/.env.example': '# was ../../../../labs/creds.json\nCREDS=./creds.json\n',
    'examples/x/server/creds.json': '{}',
  });
  assert.equal(status, 0, output);
});

test('does not read a machine-rooted URL attribute as a path', () => {
  const cases = {
    'examples/x/index.html': `<a href="/home/alice/profile">go</a>\n`,
    'examples/x/page.html': `<img src="/Users/bob/avatar.png">\n`,
    'examples/x/form.html': `<form action="/home/alice/submit"></form>\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still reads a real path that only looks like a URL attribute', () => {
  const cases = {
    'examples/a/b/c/z.html': `<a href="../../../../../labs/private.docx">d</a>\n`,
    'examples/x/y.html': `<a href="file:///home/alice/private.docx">d</a>\n`,
    'examples/x/__tests__/a.test.ts': `readFileSync('/home/alice/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors a package-filtered test lane at its package root', () => {
  const cases = {
    'packages/react/src/__tests__/a.test.ts': `readFileSync('../../shared/common/data/blank.docx');\n`,
    'apps/docs/src/__tests__/a.test.ts': `readFileSync('../../shared/common/data/blank.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents, 'shared/common/data/blank.docx': 'x' });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still catches a real escape from a package-filtered lane', () => {
  const { status, output } = runCheckerOn({
    'packages/react/src/__tests__/a.test.ts': `readFileSync('../../../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not treat an assignment as a markup attribute', () => {
  const machine = '/home/alice/private.docx';
  const cases = {
    'examples/x/__tests__/a.test.ts': `const src = '${machine}';\n`,
    'examples/x/__tests__/b.test.ts': `let href = '${machine}';\n`,
    'examples/x/__tests__/c.test.ts': `let action = '${machine}';\n`,
    'examples/x/__tests__/a_test.py': `src = '${machine}'\n`,
    'examples/x/__tests__/a.sh': `#!/bin/sh\nsrc=${machine}\ncat "$src"\n`,
    'examples/x/.env.example': `SRC=${machine}\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('still exempts a real markup attribute', () => {
  const cases = {
    'examples/x/a.html': `<a class="x" href="/home/alice/profile" id="y">go</a>\n`,
    'examples/x/b.html': `<a\n  class="x"\n  href="/home/alice/profile"\n>go</a>\n`,
    'examples/x/__tests__/c.test.tsx': `const el = <a href="/home/alice/profile">go</a>;\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('does not read a less-than as an opening tag', () => {
  const { status, output } = runCheckerOn({
    'examples/x/__tests__/a.test.ts': `if (a < b) {}\nconst src = '/home/alice/private.docx';\n`,
  });
  assert.equal(status, 1, output);
});

test('anchors the document API smoke lane at its own root', () => {
  const { status, output } = runCheckerOn({
    'tests/document-api-smoke/src/__tests__/a.test.ts': `readFileSync('../../shared/common/data/blank.docx');\n`,
    'shared/common/data/blank.docx': 'x',
  });
  assert.equal(status, 0, output);
});

test('scans a VS Code workspace file for an escaping folder path', () => {
  const { status, output } = runCheckerOn({
    'examples/x/sample.code-workspace': `{ "folders": [{ "path": "../../../../labs/private" }] }\n`,
  });
  assert.equal(status, 1, output);
});

test('keeps a printed shell argument exempt across a command separator', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\necho '../labs/private.docx'; true\n`,
    'examples/x/__tests__/b.sh': `#!/bin/sh\necho '../labs/private.docx' && true\n`,
    'examples/x/__tests__/c.sh': `#!/bin/sh\ntrue; echo '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still reads a shell argument in a different command from the echo', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\necho 'x'; cat '../labs/private.docx'\n`,
    'examples/x/__tests__/b.sh': `#!/bin/sh\necho 'x' && cat '../labs/private.docx'\n`,
    'examples/x/__tests__/c.sh': `#!/bin/sh\necho hi | cat '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('does not read a quoted shell separator as a command split', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\ncat '; echo ' '../../labs/private.docx'\n`,
    'examples/x/__tests__/b.sh': `#!/bin/sh\ncat '&& echo ' '../../labs/private.docx'\n`,
    'examples/x/__tests__/c.sh': `#!/bin/sh\ncat "; echo " '../../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('does not anchor the data argument of a write call', () => {
  const cases = {
    'packages/a/tests/a.test.ts': `writeFileSync('snapshot.txt', '../../labs/private.docx');\n`,
    'packages/a/tests/b.test.ts': `appendFileSync('snapshot.txt', '../../labs/private.docx');\n`,
    'packages/a/tests/c.test.ts': `await writeFile('snapshot.txt', '../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still reads the path argument of a write call', () => {
  const cases = {
    'packages/a/tests/a.test.ts': `writeFileSync('../../labs/private.docx', 'contents');\n`,
    'packages/a/tests/b.test.ts': `appendFileSync('../../labs/private.docx', 'contents');\n`,
    'packages/a/tests/c.test.ts': `writeFileSync('out.txt', readFileSync('../../labs/private.docx'));\n`,
    'packages/a/tests/d.test.ts': `copyFileSync('/tmp/a.docx', '../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('splits a shell line on a backgrounding ampersand', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\necho 'x' & cat '../labs/private.docx'\n`,
    'examples/x/__tests__/b.sh': `#!/bin/sh\necho 'x'& cat '../labs/private.docx'\n`,
    'examples/x/__tests__/c.sh': `#!/bin/sh\nsleep 1 & cat '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('keeps printed path data exempt across output redirections', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\necho '../labs/private.docx' 2>&1\n`,
    'examples/x/__tests__/b.sh': `#!/bin/sh\necho '../labs/private.docx' &> out\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('keeps a printed argument exempt across a backgrounding ampersand', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\necho '../labs/private.docx' & true\n`,
    'examples/x/__tests__/b.sh': `#!/bin/sh\ntrue & echo '../labs/private.docx'\n`,
    'examples/x/__tests__/c.sh': `#!/bin/sh\necho a\\& cat '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('treats a language copy destination as its own path', () => {
  const cases = {
    'packages/a/b/tests/a_test.py': `shutil.copy('source.docx', '../labs/private.docx')\n`,
    'packages/a/b/tests/b_test.py': `shutil.move('source.docx', '../labs/private.docx')\n`,
    'packages/a/b/tests/c_test.py': `shutil.copytree('source', '../labs/private')\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('ignores a quoted shell metacharacter when detecting routing', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\necho '$(' '../labs/private.docx'\n`,
    'examples/x/__tests__/b.sh': `#!/bin/sh\necho '|' '../labs/private.docx'\n`,
    'examples/x/__tests__/c.sh': `#!/bin/sh\necho '>' '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still detects real routing outside quotes', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\ncat $(echo '../labs/private.docx')\n`,
    'examples/x/__tests__/b.sh': `#!/bin/sh\necho '../labs/private.docx' | xargs cat\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('detects command substitution inside double quotes', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\necho "$(cat '../labs/private.docx')"\n`,
    'examples/x/__tests__/b.sh': '#!/bin/sh\necho "`cat \'../labs/private.docx\'`"\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('ignores escaped command substitution inside double quotes', () => {
  const cases = {
    'examples/x/__tests__/a.sh': `#!/bin/sh\necho "\\$(cat '../labs/private.docx')"\n`,
    'examples/x/__tests__/b.sh': '#!/bin/sh\necho "\\`cat \'../labs/private.docx\'\\`"\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('does not let a quote inside a regex open string mode', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `const m = /'/;\nreadFileSync('../../labs/private.docx');\n`,
    'packages/a/b/tests/b.test.ts': `const m = /"/;\nreadFileSync('../../labs/private.docx');\n`,
    'packages/a/b/tests/c.test.ts': `const m = /[a'b]/g;\nreadFileSync('../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('does not read a mid-line slash pair as a regex literal', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.mjs':
      `const cases = {\n  'packages/a/tests/a.test.ts': "copyFileSync('/tmp/source.docx', 'ok.docx');\\n",\n};\n` +
      `// the pattern covers only /home/ paths.\n`,
  });
  assert.equal(status, 0, output);
});

test('recognizes a backtick-computed filesystem member', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': 'fs[`readFileSync`](`../../labs/private.docx`);\n',
  });
  assert.equal(status, 1, output);
});

test('recognizes an optional filesystem call', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `fs.readFileSync?.('../../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('anchors PHP chdir at the runner cwd', () => {
  const { status, output } = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php\nchdir('../../../../labs/private');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not anchor the data argument of file_put_contents', () => {
  const { status, output } = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php\nfile_put_contents('snapshot.txt', '../../../../../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('treats every srcset candidate as an attribute URL', () => {
  const { status, output } = runCheckerOn({
    'examples/example.html': `<img srcset="/home/alice/a.png 1x, /home/alice/b.png 2x">\n`,
  });
  assert.equal(status, 0, output);
});

test('resolves a symlink target from the destination directory', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `symlinkSync('../shared/data.docx', 'fixtures/link.docx');\n`,
    'shared/data.docx': 'fixture',
  });
  assert.equal(status, 0, output);
});

test('treats os.replace paths as independent', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a_test.py': `os.replace('source.docx', '../labs/private.docx')\n`,
  });
  assert.equal(status, 1, output);
});

test('detects shell input routing from an output-only command', () => {
  const cases = {
    'packages/a/tests/a.sh': `#!/bin/sh\necho < '../labs/private.docx'\n`,
    'packages/a/tests/b.sh': `#!/bin/bash\necho <(cat '../labs/private.docx')\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors a Python keyword path argument at the cwd', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a_test.py': `open(file='../labs/private.docx')\n`,
  });
  assert.equal(status, 1, output);
});

test('reads a Python f-string replacement field as code', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a_test.py': `value = f"{open('../labs/private.docx').read()}"\n`,
  });
  assert.equal(status, 1, output);
});

test('leaves doubled Python f-string braces as literal text', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a_test.py': `value = f"{{open('../labs/private.docx')}}"\n`,
  });
  assert.equal(status, 0, output);
});

test('recognizes Python cwd expressions as path bases', () => {
  const cases = {
    'packages/a/b/tests/a_test.py': `open(Path.cwd() / '../labs/private.docx')\n`,
    'packages/a/b/tests/b_test.py': `open(os.path.join(os.getcwd(), '../labs/private.docx'))\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('uses a URL base that follows the path candidate', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `readFileSync(new URL('../labs/private.docx', pathToFileURL(process.cwd() + '/')));\n`,
  });
  assert.equal(status, 1, output);
});

test('anchors parse_ini_file at the PHP runner cwd', () => {
  const { status, output } = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php\nparse_ini_file('../../../../labs/private.ini');\n`,
  });
  assert.equal(status, 1, output);
});

test('recognizes quote-bearing regexes after operand keywords', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `await /'/;\nreadFileSync('../labs/private.docx');\n`,
    'packages/a/b/tests/b.test.ts': `function* values() { yield /'/; }\nreadFileSync('../labs/private.docx');\n`,
    'packages/a/b/tests/c.test.ts': `throw /'/;\nreadFileSync('../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('keeps a backslash-continued shell argument in its logical command', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.sh': `#!/bin/sh\necho \\\n  '../labs/private.docx'\n`,
  });
  assert.equal(status, 0, output);
});

test('still rejects a continued shell path that is not only printed', () => {
  const cases = {
    'packages/a/tests/a.sh': `#!/bin/sh\ncat \\\n  '../labs/private.docx'\n`,
    'packages/a/tests/b.sh': `#!/bin/sh\necho \\\\\n  '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('reads a triple-quoted Python f-string replacement field as code', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a_test.py': `value = f"""{open('../labs/private.docx').read()}"""\n`,
  });
  assert.equal(status, 1, output);
});

test('leaves triple-quoted Python literal text alone', () => {
  const cases = {
    'packages/a/b/tests/a_test.py': `value = """open('../labs/private.docx')"""\n`,
    'packages/a/b/tests/b_test.py': `value = f"""{{open('../labs/private.docx')}}"""\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('keeps printed path data exempt when stdout is redirected', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.sh': `#!/bin/sh\necho '../labs/private.docx' > printed-path.txt\n`,
  });
  assert.equal(status, 0, output);
});

test('still rejects a path used as an output redirection target', () => {
  const cases = {
    'packages/a/tests/a.sh': `#!/bin/sh\necho value > '../labs/private.docx'\n`,
    'packages/a/tests/b.sh': `#!/bin/sh\necho value 2> '../labs/private.log'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('does not treat traversal text inside a regex as a path', () => {
  const { status, output } = runCheckerOn({
    'tests/a.test.ts': `const matcher = / \\.\\.\\/\\.\\.\\/labs\\/private/;\n`,
  });
  assert.equal(status, 0, output);
});

test('recognizes a long quote-bearing regex literal', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts':
      `const matcher = /aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'/;\n` + `readFileSync('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('recognizes a quote-bearing regex literal after a unary keyword', () => {
  for (const keyword of ['typeof', 'void']) {
    const { status, output } = runCheckerOn({
      'packages/a/b/tests/a.test.ts': `const matcher = ${keyword} /'/;\n` + `readFileSync('../labs/private.docx');\n`,
    });
    assert.equal(status, 1, `${keyword} should not hide the read:\n${output}`);
  }
});

test('treats a heredoc body written out as data rather than as paths', () => {
  const { status, output } = runCheckerOn({
    'tests/generate-expected.sh': `#!/bin/sh\ncat > expected.txt <<'END'\n../labs/private.docx\nEND\n`,
  });
  assert.equal(status, 0, output);
});

test('still rejects a traversal in a heredoc body the shell executes', () => {
  const cases = {
    'tests/run-private.sh': `#!/bin/sh\nsh <<'END'\ncat ../labs/private.docx\nEND\n`,
    'tests/pipe-private.sh': `#!/bin/sh\ncat <<'END' | sh\ncat ../labs/private.docx\nEND\n`,
    'tests/after-heredoc.sh': `#!/bin/sh\ncat > expected.txt <<'END'\nplain data\nEND\ncat ../labs/private.docx\n`,
    'tests/here-string.sh': `#!/bin/sh\ncat <<< 'x'\ncat ../labs/private.docx\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('treats an origin-relative CSS url() like the markup attribute it matches', () => {
  const cases = {
    'examples/app/fixtures/theme.css': `.hero { background-image: url('/home/assets/hero.png'); }\n`,
    'examples/app/fixtures/theme.vue': `<template><div/></template>\n<style scoped>\n.hero { background: url('/home/assets/hero.png'); }\n</style>\n`,
    'examples/app/fixtures/block.html': `<style>.hero { background: url('/home/assets/hero.png'); }</style>\n`,
    'examples/app/fixtures/inline.html': `<div style="background: url('/home/assets/hero.png')"></div>\n`,
    'examples/app/fixtures/icon.svg': `<svg><rect style="fill: url('/home/assets/hero.png')"/></svg>\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still rejects a CSS url() that leaves the repository', () => {
  const cases = {
    'examples/app/fixtures/escape.css': `.hero { background-image: url('../../../../labs/private.png'); }\n`,
    'examples/app/fixtures/file-url.css': `.hero { background-image: url('file:///home/alice/private.png'); }\n`,
    'tests/a.test.ts': `const x = url('/home/alice/private.png');\n`,
    'examples/app/fixtures/script.vue': `<template><div/></template>\n<script setup>\nconst logo = url('/home/alice/private.png');\n</script>\n`,
    'examples/app/fixtures/script.html': `<html><body><script>\nconst logo = url('/home/alice/private.png');\n</script></body></html>\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('reads an output-only command through its environment assignments', () => {
  const { status, output } = runCheckerOn({
    'tests/print.sh': `#!/bin/sh\nLC_ALL=C printf '%s\\n' '../labs/private.docx'\n`,
  });
  assert.equal(status, 0, output);
});

test('exempts only what an output-only command prints', () => {
  const cases = {
    'tests/assign.sh': `#!/bin/sh\nFOO=../labs/private.docx echo hi\n`,
    'tests/env-cat.sh': `#!/bin/sh\nLC_ALL=C cat '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('keeps printed data exempt when something else is the redirection operand', () => {
  const cases = {
    'tests/redirect.sh': `#!/bin/sh\necho '../labs/private.docx' < /dev/null\n`,
    'tests/here-string.sh': `#!/bin/sh\necho hi <<< '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('reads a quote inside a path-shaped regex character class', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `const matcher = /[/'..]/;\n` + `readFileSync('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('anchors a Python keyword path argument that is not written first', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a_test.py': `open(mode='r', file='../labs/private.docx')\n`,
  });
  assert.equal(status, 1, output);
});

test('scans an examples directory at any depth', () => {
  const cases = {
    'examples/headless/bad.py': `open('../../../labs/private.docx')\n`,
    'apps/site/examples/editor/bad.py': `open('../../../../../labs/private.docx')\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('matches the directory name rather than a word containing it', () => {
  const { status, output } = runCheckerOn({
    'apps/myexamples/thing/bad.py': `open('../../../labs/private.docx')\n`,
  });
  assert.equal(status, 0, output);
});

test('anchors Bun.file at the cwd, and only on that receiver', () => {
  const { status } = runCheckerOn({
    'packages/foo/src/a.test.ts': `const doc = Bun.file('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, 'Bun.file resolves from the process cwd');
  const bare = runCheckerOn({
    'packages/foo/src/b.test.ts': `const doc = cache.file('../labs/private.docx');\n`,
  });
  assert.equal(bare.status, 0, bare.output);
});

test('scans a colocated test whatever language it is written in', () => {
  const cases = {
    'packages/foo/client.test.py': `open('../labs/private.docx')\n`,
    'packages/foo/client.test.sh': `#!/bin/sh\ncat '../labs/private.docx'\n`,
    'packages/foo/client.spec.php': `<?php include '../labs/private.php';\n`,
    'packages/foo/client.test.mts': `readFileSync('../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('widening the test suffix does not pull in unreadable formats or plain sources', () => {
  const cases = {
    'packages/foo/a.test.docx': `open('../labs/private.docx')\n`,
    'packages/foo/client.py': `open('../labs/private.docx')\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('scans a substitution in a heredoc body the shell expands', () => {
  const cases = {
    'tests/expand.sh': `#!/bin/sh\ncat > expected.txt <<EOF\n$(cat '../../labs/package.json')\nEOF\n`,
    'tests/backtick.sh': "#!/bin/sh\ncat > expected.txt <<EOF\n`cat '../../labs/package.json'`\nEOF\n",
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('keeps a heredoc body data when the delimiter suppresses expansion', () => {
  const substitution = `$(cat '../../labs/package.json')`;
  const cases = {
    'tests/single.sh': `#!/bin/sh\ncat > expected.txt <<'END'\n${substitution}\nEND\n`,
    'tests/double.sh': `#!/bin/sh\ncat > expected.txt <<"END"\n${substitution}\nEND\n`,
    'tests/escaped.sh': `#!/bin/sh\ncat > expected.txt <<\\END\n${substitution}\nEND\n`,
    'tests/variable.sh': `#!/bin/sh\ncat > expected.txt <<END\n\${HOME}/../labs/private.docx\nEND\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('treats a here-string operand as data whatever command receives it', () => {
  const cases = {
    'tests/cat.sh': `#!/bin/sh\ncat <<< '../labs/private.docx'\n`,
    'tests/grep.sh': `#!/bin/sh\ngrep x <<< '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still rejects a path the same command really opens', () => {
  const cases = {
    'tests/after.sh': `#!/bin/sh\ngrep x <<< 'data'; cat '../labs/private.docx'\n`,
    'tests/redirect.sh': `#!/bin/sh\ncat < '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors a Bun.write destination while its payload stays data', () => {
  const destination = runCheckerOn({
    'apps/cli/src/a.test.ts': `await Bun.write('../../../labs/private.docx', data);\n`,
  });
  assert.equal(destination.status, 1, destination.output);
  const cases = {
    'apps/cli/src/b.test.ts': `await Bun.write('out.txt', '../../../labs/private.docx');\n`,
    'apps/cli/src/c.test.ts': `logger.write('x', '../../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('anchors a PHP is_link at the cwd', () => {
  const { status, output } = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php is_link('../../../../labs/private');\n`,
  });
  assert.equal(status, 1, output);
});

test('resolves a symlink target against a composed destination', () => {
  const cases = {
    'tests/a.test.ts': `symlinkSync('../shared/data.docx', join('fixtures', 'link.docx'));\n`,
    'tests/b.test.ts': `symlinkSync('../shared/data.docx', path.join('fixtures', 'link.docx'));\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents, 'shared/data.docx': 'placeholder' });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still reports a symlink target that escapes from its composed destination', () => {
  const escaping = runCheckerOn({
    'tests/a.test.ts': `symlinkSync('../../../../labs/private.docx', join('fixtures', 'link.docx'));\n`,
  });
  assert.equal(escaping.status, 1, escaping.output);
  const unknown = runCheckerOn({
    'tests/b.test.ts': `symlinkSync('../shared/data.docx', join(dir, 'link.docx'));\n`,
    'shared/data.docx': 'placeholder',
  });
  assert.equal(unknown.status, 1, unknown.output);
});

test('recognizes a quote-bearing regex literal after new', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `const unused = () => new /'/;\n` + `readFileSync('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('keeps a doubled slash inside a quoted path argument out of comment syntax', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `readFileSync(resolve('fixtures//foo', '../../../labs/private.docx'));\n`,
  });
  assert.equal(status, 1, output);
});

test('still blanks a real comment in either syntax', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `// readFileSync('../../../labs/private.docx')\nconst x = 1;\n`,
    'packages/a/b/tests/b.test.ts': `/* readFileSync('../../../labs/private.docx') */\nconst x = 1;\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('anchors an algorithm-first PHP call at its own path argument', () => {
  const escaping = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php hash_file('sha256', '../../../../labs/private');\n`,
  });
  assert.equal(escaping.status, 1, escaping.output);
  const inside = runCheckerOn({
    'examples/getting-started/laravel/routes/web2.php': `<?php hash_file('sha256', 'storage/app/x');\n`,
  });
  assert.equal(inside.status, 0, inside.output);
});

test('keeps a quote-spanning shell command together', () => {
  const printed = runCheckerOn({ 'tests/print.sh': `#!/bin/sh\nprintf '%s\\n' '\n../labs/private.docx'\n` });
  assert.equal(printed.status, 0, printed.output);
  const cases = {
    'tests/open.sh': `#!/bin/sh\ncat '\n../labs/private.docx'\n`,
    'tests/two.sh': `#!/bin/sh\necho hi\ncat '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors the PHP digest and stat family at the cwd', () => {
  const names = [
    'md5_file',
    'sha1_file',
    'filemtime',
    'fileatime',
    'filectime',
    'filetype',
    'fileperms',
    'fileowner',
    'filegroup',
    'fileinode',
    'is_executable',
    'disk_free_space',
    'disk_total_space',
  ];
  for (const name of names) {
    const escaping = runCheckerOn({
      [`examples/getting-started/laravel/routes/${name}.php`]: `<?php ${name}('../../../../labs/private');\n`,
    });
    assert.equal(escaping.status, 1, `${name} should fail:\n${escaping.output}`);
    const inside = runCheckerOn({
      [`examples/getting-started/laravel/routes/${name}.php`]: `<?php ${name}('storage/app/x');\n`,
    });
    assert.equal(inside.status, 0, `${name} should pass:\n${inside.output}`);
  }
});

test('keeps the PHP names scoped to PHP', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `cache.filemtime('../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('checks a multiply-invoked project against every cwd that runs it', () => {
  const escaping = runCheckerOn({
    'apps/vscode-ext/src/a.test.ts': `readFileSync(resolve(process.cwd(), '../../labs/package.json'));\n`,
  });
  assert.equal(escaping.status, 1, escaping.output);
  const inside = runCheckerOn({
    'apps/vscode-ext/src/b.test.ts': `readFileSync(resolve(process.cwd(), 'fixtures/a.docx'));\n`,
  });
  assert.equal(inside.status, 0, inside.output);
});

test('recognizes a quote-bearing regex literal after bitwise negation', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `const matcher = ~ /'/;\n` + `readFileSync('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('keeps an unrelated substitution from routing printed data', () => {
  const cases = {
    'tests/date.sh': `#!/bin/sh\necho "$(date)" '../labs/private.docx'\n`,
    'tests/backtick.sh': '#!/bin/sh\necho "`date`" \'../labs/private.docx\'\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still routes a candidate that is inside the substitution', () => {
  const cases = {
    'tests/inside.sh': `#!/bin/sh\necho "$(cat '../labs/private.docx')"\n`,
    'tests/backtick.sh': "#!/bin/sh\necho `cat '../labs/private.docx'`\n",
    'tests/pipe.sh': `#!/bin/sh\necho '../labs/private.docx' | xargs cat\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('recognizes a regex in statement position after a control condition', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `if (true) /'/.test('x');\n` + `readFileSync('../labs/private.docx');\n`,
    'packages/a/b/tests/b.test.ts': `while (x) /'/.test('y');\n` + `readFileSync('../labs/private.docx');\n`,
    'packages/a/b/tests/d.test.ts':
      `for await (const x of values) /'/.test(x);\n` + `readFileSync('../labs/private.docx');\n`,
    'packages/a/b/tests/c.test.ts': `const r = f(a) / 2;\n` + `readFileSync('../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('exempts an origin-relative URL passed to fetch', () => {
  const { status, output } = runCheckerOn({
    'examples/app/__tests__/a.spec.ts': `await fetch('/home/alice/profile');\n`,
  });
  assert.equal(status, 0, output);
});

test('keeps the fetch exemption to the URL it actually names', () => {
  const cases = {
    'examples/app/__tests__/a.spec.ts': `cache.fetch('/home/alice/private.docx');\n`,
    'examples/app/__tests__/b.spec.ts': `fetch(url, '/home/alice/private.docx');\n`,
    'examples/app/__tests__/c.spec.ts': `fetch('file:///home/alice/private.docx');\n`,
    'examples/app/__tests__/d.spec.ts': `fetch('../../../../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('reads an output-only builtin through the command wrapper', () => {
  const cases = {
    'tests/wrapped.sh': `#!/bin/sh\ncommand printf '%s\\n' '../labs/private.docx'\n`,
    'tests/flagged.sh': `#!/bin/sh\ncommand -v printf '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('does not let the command wrapper carry a path-opening builtin', () => {
  const cases = {
    'tests/wrapped-cat.sh': `#!/bin/sh\ncommand cat '../labs/private.docx'\n`,
    'tests/lookalike.sh': `#!/bin/sh\ncommandfoo printf '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('treats the sole argument of a FileHandle write as data', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `await handle.writeFile('../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('keeps every path-first write a path', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `await fs.writeFile('../labs/private.docx', data);\n`,
    'packages/a/b/tests/b.test.ts': `await writeFile('../labs/private.docx', data);\n`,
    'packages/a/b/tests/c.test.ts': `await myFs.writeFile('../labs/private.docx', data);\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('reads a heredoc data command through its environment assignments', () => {
  const { status, output } = runCheckerOn({
    'tests/generate.sh': `#!/bin/sh\nLC_ALL=C cat > expected.txt <<'END'\n../labs/private.docx\nEND\n`,
  });
  assert.equal(status, 0, output);
  const executing = runCheckerOn({
    'tests/run.sh': `#!/bin/sh\nLC_ALL=C sh <<'END'\ncat ../labs/private.docx\nEND\n`,
  });
  assert.equal(executing.status, 1, executing.output);
});

test('recognizes a quote-bearing regex literal after export default', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `export default /'/;\n` + `readFileSync('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not read a property of the same name as an operand position', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `const r = mod.default / 2, s = '/tmp/x';\nconst t = 1;\n`,
  });
  assert.equal(status, 0, output);
});

test('treats a FileHandle write as data when options are supplied', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `await handle.writeFile('../labs/private.docx', 'utf8');\n`,
    'packages/a/b/tests/b.test.ts': `await handle.appendFile('../labs/private.docx', { encoding: 'utf8' });\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('keeps a two-argument write a path unless the second argument is options', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `await fs.writeFile('../labs/private.docx', 'utf8');\n`,
    'packages/a/b/tests/b.test.ts': `await myFs.writeFile('../labs/private.docx', data);\n`,
    'packages/a/b/tests/c.test.ts': `await handle.writeFile('../labs/private.docx', data, opts);\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('keeps printed data exempt through filters that only consume bytes', () => {
  const cases = {
    'tests/cat.sh': `#!/bin/sh\necho '../labs/private.docx' | cat\n`,
    'tests/grep.sh': `#!/bin/sh\necho '../labs/private.docx' | grep labs\n`,
    'tests/chain.sh': `#!/bin/sh\necho '../labs/private.docx' | grep labs | sort | uniq\n`,
    'tests/prefixed.sh': `#!/bin/sh\necho '../labs/private.docx' | LC_ALL=C grep labs\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('still routes printed data into a command that reinterprets it', () => {
  const cases = {
    'tests/xargs.sh': `#!/bin/sh\necho '../labs/private.docx' | xargs cat\n`,
    'tests/sh.sh': `#!/bin/sh\necho 'cat ../labs/private.docx' | sh\n`,
    'tests/mixed.sh': `#!/bin/sh\necho '../labs/private.docx' | sort | xargs cat\n`,
    'tests/later.sh': `#!/bin/sh\necho hi | cat '../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors a path operand handed to a child process at the cwd', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `execFileSync('cat', ['../labs/private.docx']);\n`,
    'packages/a/b/tests/b.test.ts': `spawnSync('cat', ['../labs/private.docx']);\n`,
    'packages/a/b/tests/c.test.ts': `execSync('cat ../labs/private.docx');\n`,
    'packages/a/b/tests/d.test.ts': `child_process.execFileSync('cat', ['../labs/private.docx']);\n`,
    'packages/a/b/tests/e.test.ts': `spawnSync('ls', [], { cwd: '../labs' });\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
  const inside = runCheckerOn({
    'packages/a/b/tests/f.test.ts': `execFileSync('cat', ['fixtures/a.docx']);\n`,
  });
  assert.equal(inside.status, 0, inside.output);
});

test('exempts a URL constructed against an http origin', () => {
  const { status, output } = runCheckerOn({
    'examples/app/__tests__/a.spec.ts': `new URL('/home/alice/profile', 'https://example.com');\n`,
  });
  assert.equal(status, 0, output);
});

test('keeps the URL exemption to an origin-relative first argument', () => {
  const cases = {
    'examples/app/__tests__/a.spec.ts': `new URL('/home/alice/x', 'file:///tmp/');\n`,
    'examples/app/__tests__/b.spec.ts': `new URL(p, '/home/alice/private.docx');\n`,
    'examples/app/__tests__/c.spec.ts': `new URL('../../../../labs/x.docx', 'https://example.com');\n`,
    'examples/app/__tests__/d.spec.ts': `new URL('/home/alice/private.docx', base);\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('treats a spawned output-only program as printing data', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `execFileSync('echo', ['../labs/private.docx']);\n`,
  });
  assert.equal(status, 0, output);
});

test('keeps the spawned exemption to programs that only print', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `execFileSync('cat', ['../labs/private.docx']);\n`,
    'packages/a/b/tests/b.test.ts': `execSync('echo hi > ../labs/private.docx');\n`,
    'packages/a/b/tests/c.test.ts': `execFileSync('sh', ['-c', 'cat ../labs/private.docx']);\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('anchors the PHP SPL file classes at the cwd', () => {
  const names = [
    'SplFileObject',
    'SplFileInfo',
    'DirectoryIterator',
    'RecursiveDirectoryIterator',
    'FilesystemIterator',
    'GlobIterator',
  ];
  for (const name of names) {
    const escaping = runCheckerOn({
      [`examples/getting-started/laravel/routes/${name}.php`]: `<?php new ${name}('../../../../labs/private');\n`,
    });
    assert.equal(escaping.status, 1, `${name} should fail:\n${escaping.output}`);
    const inside = runCheckerOn({
      [`examples/getting-started/laravel/routes/${name}.php`]: `<?php new ${name}('storage/app/x');\n`,
    });
    assert.equal(inside.status, 0, `${name} should pass:\n${inside.output}`);
  }
  const javascript = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `new SplFileObject('../labs/private.docx');\n`,
  });
  assert.equal(javascript.status, 0, javascript.output);
});

test('recognizes a quote-bearing regex literal after extends', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `class C extends /'/.constructor {}\n` + `readFileSync('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
  const property = runCheckerOn({
    'packages/a/b/tests/b.test.ts': `const r = cfg.extends / 2, s = '/tmp/x';\nconst t = 1;\n`,
  });
  assert.equal(property.status, 0, property.output);
});

test('does not exempt a spawned program when a shell is in the way', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `execFileSync('echo', ['ok', '>', '../labs/private.docx'], { shell: true });\n`,
    'packages/a/b/tests/b.test.ts': `execFileSync('echo', ['ok', '>', '../labs/private.docx'], { shell: useShell });\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
  const argv = runCheckerOn({
    'packages/a/b/tests/c.test.ts': `execFileSync('echo', ['../labs/private.docx']);\n`,
  });
  assert.equal(argv.status, 0, argv.output);
});

test('keeps heredoc payload data when a substitution sits elsewhere in the body', () => {
  const { status, output } = runCheckerOn({
    'tests/generate.sh': `#!/bin/sh\ncat > expected.txt <<END\n$(date)\n../labs/private.docx\nEND\n`,
  });
  assert.equal(status, 0, output);
  const executed = runCheckerOn({
    'tests/read.sh': `#!/bin/sh\ncat > expected.txt <<END\n$(cat '../labs/private.docx')\nEND\n`,
  });
  assert.equal(executed.status, 1, executed.output);
});

test('reads markdown and JSON without a comment grammar, so comment-looking text still counts', () => {
  const cases = {
    'examples/__tests__/NOTES.md': '<!-- see ../../../../labs/private.docx -->\n',
    'examples/__tests__/data.json': '{ "path": "x" } // ../../../../labs/private.docx\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('scans every named build input, not only the Makefile and Dockerfile', () => {
  const cases = {
    'examples/agent/Containerfile': 'COPY ../../../labs/private.pem /app/key.pem\n',
    'examples/agent/Justfile': 'build:\n\tcat ../../../labs/private.mk\n',
    'examples/agent/Procfile': 'web: node ../../../labs/server.js\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('exempts the browser fetch reached through a global receiver', () => {
  const cases = {
    'examples/app/__tests__/a.spec.ts': `await window.fetch('/home/alice/profile');\n`,
    'examples/app/__tests__/b.spec.ts': `await globalThis.fetch('/home/alice/profile');\n`,
    'examples/app/__tests__/c.spec.ts': `await self.fetch('/home/alice/profile');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('does not read a longer element name that starts with style as a stylesheet', () => {
  const { status, output } = runCheckerOn({
    'examples/app/fixtures/page.html': `<styles>.hero { background: url('/home/alice/private.png'); }</styles>\n`,
  });
  assert.equal(status, 1, output);
});

test('reads a leading-dot name as having no extension, so its shebang decides', () => {
  const { status, output } = runCheckerOn({
    'examples/app/tests/.run': `#!/bin/sh\ncat '../../labs/private.docx'\n`,
  });
  assert.equal(status, 1, output);
});

test('reads a call a formatter split across lines as one argument list', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const p = resolve(\n  process.cwd(),\n  '../labs/private.docx',\n);\n`,
  });
  assert.equal(status, 1, output);
});

test('reads a CSS url() as a stylesheet reference only in a stylesheet host language', () => {
  const { status, output } = runCheckerOn({
    'examples/app/__tests__/a.test.tsx': `const el = <div style="background: url('/home/alice/private.png')" />;\n`,
  });
  assert.equal(status, 1, output);
});

test('treats an unbounded hash as a comment in Python and PHP even before an escaping path', () => {
  const cases = {
    'packages/a/tests/a_test.py': `x=1# '../../../../labs/private.docx'\n`,
    'packages/a/tests/a.php': `<?php\n$x=1# '../../../../labs/private.docx'\n;\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('reports every finding in a file with more escapes than a call can take as arguments', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/many.txt': "'../../../labs/x'\n".repeat(150_000),
  });
  assert.equal(status, 1, output.slice(0, 2000));
  assert.doesNotMatch(output, /RangeError/);
  assert.match(output, /examples\/__tests__\/many\.txt/);
});

test('says when an escaping path reaches something that exists locally', () => {
  const { status, output } = runCheckerOn({
    'examples/__tests__/a.test.ts': `const parent = readdirSync('../../../');\n`,
  });
  assert.equal(status, 1, output);
  assert.match(output, /private sibling/);
});

test('scans every public clone surface', () => {
  const files = {
    'packages/a/__tests__/x.ts': `import '../../../../labs/a.js';\n`,
    'packages/a/tests/x.ts': `import '../../../../labs/b.js';\n`,
    'packages/a/test/x.ts': `import '../../../../labs/c.js';\n`,
    'packages/a/fixtures/x.ts': `import '../../../../labs/d.js';\n`,
    'packages/a/fixture/x.ts': `import '../../../../labs/e.js';\n`,
    'packages/a/examples/x.ts': `import '../../../../labs/f.js';\n`,
  };
  const { status, output } = runCheckerOn(files);
  assert.equal(status, 1, output);
  for (const file of Object.keys(files)) assert.match(output, new RegExp(file.replaceAll('.', '\\.')));
});

test('scans every listed text extension', () => {
  const extensions = [
    '.cjs',
    '.code-workspace',
    '.cts',
    '.css',
    '.html',
    '.js',
    '.json',
    '.jsx',
    '.md',
    '.mdx',
    '.mjs',
    '.mts',
    '.php',
    '.py',
    '.sh',
    '.svg',
    '.ts',
    '.tsx',
    '.txt',
    '.vue',
    '.xml',
    '.yaml',
    '.yml',
  ];
  const files = Object.fromEntries(
    extensions.map((extension) => [`examples/x/a${extension}`, `"../../../labs/private.docx"\n`]),
  );
  const { status, output } = runCheckerOn(files);
  assert.equal(status, 1, output);
  for (const file of Object.keys(files)) assert.match(output, new RegExp(`${file.replaceAll('.', '\\.')}\\n`));
});

test('requires a boundary before a YAML hash comment, as in shell', () => {
  const { status, output } = runCheckerOn({
    'examples/a.yaml': 'value: x# ../../labs/private.docx\n',
  });
  assert.equal(status, 1, output);
});

test('reads a Makefile hash outside a recipe as a comment whatever precedes it', () => {
  const { status, output } = runCheckerOn({
    'examples/Makefile': `X=1# '../../labs/private.docx'\n`,
  });
  assert.equal(status, 0, output);
});

test('treats each remaining native comment form as prose', () => {
  const cases = {
    'examples/x/a.css': '/* was ../../../labs/private.png */\n',
    'examples/x/a.vue': '<script>\n// was ../../../labs/private.docx\n</script>\n',
    'examples/x/Containerfile': '# was ../../../labs/private.pem\n',
    'examples/x/Justfile': '# was ../../../labs/private.mk\n',
    'examples/x/Procfile': '# was ../../../labs/server.js\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('reads a JavaScript runtime shebang with JavaScript comments', () => {
  for (const runtime of ['node', 'bun', 'deno']) {
    const { status, output } = runCheckerOn({
      'examples/x/run': `#!/usr/bin/env ${runtime}\n// was ../../../labs/private.docx\n`,
    });
    assert.equal(status, 0, `${runtime} should pass:\n${output}`);
  }
});

test('lets an extension decide the language before a shebang does', () => {
  const { status, output } = runCheckerOn({
    'examples/x/a.py': `#!/usr/bin/env node\nx=1# '../../../labs/private.docx'\n`,
  });
  assert.equal(status, 0, output);
});

test('reads a shebang only in an extensionless file, and an extensionless file only with one', () => {
  const cases = {
    'examples/x/payload.docx': `#!/bin/sh\ncat '../../../labs/private.docx'\n`,
    'examples/x/notes': `'../../../labs/private.docx'\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('ignores a symlink outside the public clone surfaces', () => {
  const { status, output } = runCheckerOn({}, { symlinks: { 'runtime/link.docx': '../../labs/private.docx' } });
  assert.equal(status, 0, output);
});

test('skips a tracked symlink checked out as a plain file', () => {
  const { status, output } = runCheckerOn(
    {},
    { symlinksCheckedOutAsFiles: { 'examples/__tests__/link.docx': '../../../labs/private.docx' } },
  );
  assert.equal(status, 0, output);
});

test('treats the block comment form of PHP, Vue and XML as prose', () => {
  const cases = {
    'examples/x/a.php': '<?php\n/* was ../../../labs/private.docx */\n',
    'examples/x/a.vue': '<script>\n/* was ../../../labs/private.docx */\n</script>\n',
    'examples/x/a.xml': '<root><!-- was ../../../labs/private.docx --></root>\n',
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('takes a file language from its extension first and its shebang otherwise', () => {
  const cases = {
    'examples/x/a.py': `#!/usr/bin/env node\nos.remove('../labs/private.docx')\n`,
    'examples/x/run': `#!/usr/bin/env python3\nos.remove('../labs/private.docx')\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('joins dot-dot fragments that normalize composes', () => {
  const { status, output } = runCheckerOn({
    'examples/a.test.ts': `const r = path.normalize('..', '..');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not anchor an fs export that is a class or not a function', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `new Stats('../labs/private.docx');\n`,
    'packages/a/b/tests/b.test.ts': `new Dirent('../labs/private.docx');\n`,
    'packages/a/b/tests/c.test.ts': `promises('../labs/private.docx');\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('anchors every listed Python filesystem and cwd-resolving name at the cwd', () => {
  const names = [
    'chdir',
    'copy',
    'copy2',
    'copyfile',
    'copytree',
    'getsize',
    'isdir',
    'isfile',
    'listdir',
    'makedirs',
    'move',
    'remove',
    'replace',
    'removedirs',
    'rmtree',
    'walk',
    'abspath',
    'realpath',
    'expanduser',
  ];
  for (const name of names) {
    const { status, output } = runCheckerOn({
      [`packages/a/b/tests/${name}_test.py`]: `os.${name}('../labs/private.docx')\n`,
    });
    assert.equal(status, 1, `${name} should fail:\n${output}`);
  }
});

test('anchors every listed PHP filesystem function at the cwd', () => {
  const names = [
    'file_get_contents',
    'file_put_contents',
    'chdir',
    'fopen',
    'file_exists',
    'is_dir',
    'is_file',
    'is_readable',
    'is_writable',
    'is_link',
    'scandir',
    'glob',
    'unlink',
    'mkdir',
    'rmdir',
    'realpath',
    'readfile',
    'file',
    'parse_ini_file',
    'copy',
    'rename',
    'touch',
    'filesize',
  ];
  for (const name of names) {
    const { status, output } = runCheckerOn({
      [`examples/getting-started/laravel/routes/${name}.php`]: `<?php ${name}('../../../../labs/private');\n`,
    });
    assert.equal(status, 1, `${name} should fail:\n${output}`);
  }
});

test('anchors hash_hmac_file at the cwd', () => {
  const { status, output } = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php hash_hmac_file('sha256', '../../../../labs/private', 'key');\n`,
  });
  assert.equal(status, 1, output);
});

test('looks through toNamespacedPath before choosing the base', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `readFileSync(path.toNamespacedPath('../labs/private.docx'));\n`,
  });
  assert.equal(status, 1, output);
});

test('does not judge a traversal that basename or stem reduces to its last segment', () => {
  const cases = {
    'packages/a/b/c/tests/a.test.ts': `readFileSync(path.basename('../../../../../../labs/private.docx'));\n`,
    'packages/a/b/c/tests/a_test.py': `open(stem('../../../../../../labs/private.docx'))\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 0, `${file} should pass:\n${output}`);
  }
});

test('treats import.meta.resolve as module-relative, not cwd-relative', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `const url = import.meta.resolve('../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('anchors a forked module path at the cwd', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `fork('../labs/worker.js');\n`,
  });
  assert.equal(status, 1, output);
});

test('does not give a shell-command child process the output-only exemption', () => {
  const cases = {
    'packages/a/b/tests/a.test.ts': `execSync('echo', { cwd: '../labs/private' });\n`,
    'packages/a/b/tests/b.test.ts': `exec('echo', { cwd: '../labs/private' });\n`,
  };
  for (const [file, contents] of Object.entries(cases)) {
    const { status, output } = runCheckerOn({ [file]: contents });
    assert.equal(status, 1, `${file} should fail:\n${output}`);
  }
});

test('does not read self.open as a filesystem call', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/c/tests/a.test.ts': `self.open('../../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('reads writeFile on every fs module alias as the path-first function', () => {
  for (const receiver of ['fsp', 'fsPromises', 'nodeFs', 'promises', 'fs.promises']) {
    const { status, output } = runCheckerOn({
      'packages/a/b/tests/a.test.ts': `await ${receiver}.writeFile('../labs/private.docx', 'utf8');\n`,
    });
    assert.equal(status, 1, `${receiver} should fail:\n${output}`);
  }
});

test('anchors every Python path keyword argument at the cwd', () => {
  for (const keyword of ['file', 'path', 'src', 'dst']) {
    const { status, output } = runCheckerOn({
      'packages/a/b/tests/a_test.py': `os.listdir(${keyword}='../labs/private')\n`,
    });
    assert.equal(status, 1, `${keyword} should fail:\n${output}`);
  }
});

test('keeps a Bun.write payload data even when it would escape from the destination', () => {
  const { status, output } = runCheckerOn({
    'apps/cli/src/a.test.ts': `await Bun.write('out.txt', '../../../../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('reads a bare writeFile as the path-first fs function', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `await writeFile('../labs/private.docx', 'utf8');\n`,
  });
  assert.equal(status, 1, output);
});

test('keeps a three-argument write a path even when it ends with options', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `await handle.writeFile('../labs/private.docx', data, { flag: 'w' });\n`,
  });
  assert.equal(status, 1, output);
});

test('does not compose the algorithm of hash_hmac_file into its path', () => {
  const { status, output } = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php hash_hmac_file('sha256', '../labs/private', 'key');\n`,
  });
  assert.equal(status, 1, output);
});

test('keeps a join on a bare identifier anchored at the cwd', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const s = segments.join('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('reads a path keyword only in Python, not a JavaScript assignment', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `open(file = '../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('does not guess a symlink destination directory from a partly known join', () => {
  const { status, output } = runCheckerOn({
    'tests/a.test.ts': `symlinkSync('../shared/data.docx', join(dir, 'fixtures', 'link.docx'));\n`,
    'shared/data.docx': 'placeholder',
  });
  assert.equal(status, 1, output);
});

test('composes literal segments that follow an explicit directory base', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const f = resolve(__dirname, 'fixtures', '../../../../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('composes literal segments that follow a cwd base', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const f = resolve(process.cwd(), 'packages/a', '../../shared/x.docx');\n`,
    'shared/x.docx': 'x\n',
  });
  assert.equal(status, 0, output);
});

test('names the spawned program by the first argument only', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `execFileSync('cat', ['echo', '../labs/private.docx']);\n`,
  });
  assert.equal(status, 1, output);
});

test('treats only resolve on a module-relative receiver as module-relative', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `const p = Promise.join('../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});

test('lets an extension decide shell cwd anchoring before a shell shebang does', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.js': `#!/bin/sh\nconst p = '../labs/private.docx';\n`,
  });
  assert.equal(status, 0, output);
});

test('does not anchor a call at the cwd when an earlier literal is absolute', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `const f = resolve('fixtures', '/tmp', '../../../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('does not compose the algorithm of hash_file into its path', () => {
  const { status, output } = runCheckerOn({
    'examples/getting-started/laravel/routes/web.php': `<?php hash_file('sha256', '../labs/private');\n`,
  });
  assert.equal(status, 1, output);
});

test('reads a FileHandle options bag with several fields as one argument', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `await handle.writeFile('../labs/private.docx', { encoding: 'utf8', signal });\n`,
  });
  assert.equal(status, 0, output);
});

test('does not split an argument on a comma inside a quoted path', () => {
  const { status, output } = runCheckerOn({
    'packages/a/b/tests/a.test.ts': `copyFileSync(source, process.cwd() + 'x,y/' + '../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('does not read process.cwd() in a line comment inside an argument list as the base', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `resolve(__dirname, // process.cwd()\n  '../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('blanks a block comment in an argument list rather than joining the text around it', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `resolve(process./* note */cwd(), '../labs/private.docx');\n`,
  });
  assert.equal(status, 0, output);
});

test('does not read a doubled slash in a quoted argument as a comment that hides a later cwd base', () => {
  const { status, output } = runCheckerOn({
    'packages/a/tests/a.test.ts': `resolve('a//b', process.cwd(), '../labs/private.docx');\n`,
  });
  assert.equal(status, 1, output);
});
