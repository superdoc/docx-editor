import assert from 'node:assert/strict';
import test from 'node:test';

import { collectPathFilters, globToRegExp, matchesSomething } from '../lib/workflow-path-filters.mts';

const collectFilters = (source: string) => collectPathFilters(source).entries;

const TREE = [
  'packages/superdoc/src/index.ts',
  'packages/superdoc/README.md',
  'packages/layout-engine/painters/dom/src/renderer.ts',
  '.github/workflows/ci-superdoc.yml',
  'scripts/check-workflow-paths.mts',
];

test('a directory glob matches files beneath it', () => {
  assert.equal(matchesSomething('packages/superdoc/**', TREE), true);
});

test('a bare directory name does not stand in for a glob', () => {
  assert.equal(matchesSomething('packages/superdoc', TREE), false);
  assert.equal(matchesSomething('packages/superdoc/**', TREE), true);
});

test('an exact file path matches itself', () => {
  assert.equal(matchesSomething('scripts/check-workflow-paths.mts', TREE), true);
});

test('a deleted package is reported', () => {
  assert.equal(matchesSomething('packages/super-editor/**', TREE), false);
});

test('a deleted exact file is reported', () => {
  assert.equal(matchesSomething('scripts/gone.mjs', TREE), false);
});

test('a single star does not span directories', () => {
  assert.equal(globToRegExp('packages/*').test('packages/superdoc/src/index.ts'), false);
  assert.equal(globToRegExp('packages/**').test('packages/superdoc/src/index.ts'), true);
});

test('a repo-wide extension filter is never reported', () => {
  assert.equal(matchesSomething('**/*.md', TREE), true);
  assert.equal(matchesSomething('**/*.rs', TREE), true);
});

test('a root-level kind filter is never reported', () => {
  assert.equal(matchesSomething('*.[dD][oO][cC][xX]', TREE), true);
  assert.equal(matchesSomething('*.lock', TREE), true);
});

test('a specific basename under **/ is still checked', () => {
  assert.equal(matchesSomething('**/renamed-package.json', TREE), false);
  assert.equal(matchesSomething('**/gone-file.txt', TREE), false);

  assert.equal(matchesSomething('**/README.md', TREE), true);
});

test('collectFilters records each entry with its line number', () => {
  const workflow = [
    'on:',
    '  pull_request:',
    '    paths:',
    "      - 'packages/superdoc/**'",
    "      - 'packages/gone/**'",
    'jobs:',
    '  build:',
    '    runs-on: ubuntu-latest',
  ].join('\n');

  assert.deepEqual(collectFilters(workflow), [
    { glob: 'packages/superdoc/**', line: 4 },
    { glob: 'packages/gone/**', line: 5 },
  ]);
});

test('collectFilters skips negative patterns', () => {
  const workflow = ['on:', '  pull_request:', '    paths:', "      - '**/*.md'", "      - '!packages/gone/**'"].join(
    '\n',
  );
  assert.deepEqual(collectFilters(workflow), [{ glob: '**/*.md', line: 4 }]);
});

test('collectFilters skips paths-ignore entries', () => {
  const workflow = ['on:', '  push:', '    paths-ignore:', "      - 'docs/**'"].join('\n');
  assert.deepEqual(collectFilters(workflow), []);
});

test('a paths-ignore block does not swallow a following paths block', () => {
  const workflow = [
    'on:',
    '  push:',
    '    paths-ignore:',
    "      - 'docs/**'",
    '  pull_request:',
    '    paths:',
    "      - 'packages/superdoc/**'",
  ].join('\n');
  assert.deepEqual(collectFilters(workflow), [{ glob: 'packages/superdoc/**', line: 7 }]);
});

test('collectFilters stops at the end of the block', () => {
  const workflow = [
    'on:',
    '  pull_request:',
    '    paths:',
    "      - 'packages/superdoc/**'",
    'jobs:',
    '  build:',
    '    steps:',
    '      - run: echo hi',
  ].join('\n');
  assert.deepEqual(collectFilters(workflow), [{ glob: 'packages/superdoc/**', line: 4 }]);
});

test('collectFilters reads dorny/paths-filter blocks', () => {
  const workflow = [
    'jobs:',
    '  detect:',
    '    steps:',
    '      - uses: dorny/paths-filter@v3',
    '        with:',
    '          filters: |',
    '            superdoc:',
    "              - 'packages/superdoc/**'",
    "              - 'shared/**'",
    '            docs:',
    "              - 'apps/docs/**'",
    '      - run: echo done',
  ].join('\n');

  assert.deepEqual(collectFilters(workflow), [
    { glob: 'packages/superdoc/**', line: 8 },
    { glob: 'shared/**', line: 9 },
    { glob: 'apps/docs/**', line: 11 },
  ]);
});

test('collectFilters does not read past a dorny block', () => {
  const workflow = [
    'jobs:',
    '  detect:',
    '    steps:',
    '      - uses: dorny/paths-filter@v3',
    '        with:',
    '          filters: |',
    '            superdoc:',
    "              - 'packages/superdoc/**'",
    '      - run: echo after',
    '      - uses: actions/checkout@v6',
  ].join('\n');

  assert.deepEqual(collectFilters(workflow), [{ glob: 'packages/superdoc/**', line: 8 }]);
});

test('the shared parser reads every filter form both guards see', () => {
  const cases: Array<[string, string[]]> = [
    ["on:\n  push:\n    paths: ['scripts/**']", ['scripts/**']],
    ["on:\n  push:\n    paths: ['scripts/**'] # inputs", ['scripts/**']],
    ["on:\n  push:\n    paths: ['scripts/[Ss]uperdoc.mjs']", ['scripts/[Ss]uperdoc.mjs']],
    ["on:\n  push:\n    paths: [\n      'a/**',\n      'b/**'\n    ]", ['a/**', 'b/**']],
    [
      "jobs:\n  d:\n    steps:\n      - uses: dorny/paths-filter@v3\n        with:\n          filters: |2- # note\n            g:\n              - 'x/**'",
      ['x/**'],
    ],
  ];
  for (const [source, expected] of cases) {
    assert.deepEqual(
      collectFilters(source).map((entry) => entry.glob),
      expected,
      `failed on: ${JSON.stringify(source)}`,
    );
  }
});

test('an uninterpretable filter value is reported rather than skipped', () => {
  const anchor = collectPathFilters('on:\n  push:\n    paths: &alias\n');
  assert.equal(anchor.entries.length, 0);
  assert.equal(anchor.unparsed.length, 1);
  assert.equal(anchor.unparsed[0].line, 3);

  const unterminated = collectPathFilters("on:\n  push:\n    paths: ['a/**',\n");
  assert.equal(unterminated.unparsed.length, 1);

  assert.deepEqual(collectPathFilters("on:\n  push:\n    paths: ['a/**']\n").unparsed, []);
});

test('sequence entries may sit at the same indentation as their key', () => {
  const workflow = ['on:', '  push:', '    paths:', "    - 'packages/gone/**'", "    - 'scripts/**'"].join('\n');
  assert.deepEqual(
    collectFilters(workflow).map((entry) => entry.glob),
    ['packages/gone/**', 'scripts/**'],
  );
});

test('a per-entry comment in a multiline flow sequence is stripped', () => {
  const workflow = [
    'on:',
    '  push:',
    '    paths: [',
    "      'scripts/**', # workflow inputs",
    "      'package.json'",
    '    ]',
  ].join('\n');
  assert.deepEqual(
    collectFilters(workflow).map((entry) => entry.glob),
    ['scripts/**', 'package.json'],
  );
});

test('a hash inside a quoted glob is part of the path', () => {
  const workflow = ['on:', '  push:', '    paths:', "      - 'docs/c#-guide/**'"].join('\n');
  assert.deepEqual(
    collectFilters(workflow).map((entry) => entry.glob),
    ['docs/c#-guide/**'],
  );
});

test('? makes the preceding character optional, per the Actions dialect', () => {
  const pattern = globToRegExp('.github/workflows/superdoc-quality.ym?l');
  assert.equal(pattern.test('.github/workflows/superdoc-quality.yml'), true);
  assert.equal(pattern.test('.github/workflows/superdoc-quality.yl'), true);
  assert.equal(pattern.test('.github/workflows/superdoc-quality.yXl'), false);

  assert.equal(globToRegExp('a/*?b').test('a/b'), true);
  assert.equal(globToRegExp('a/*?b').test('a/xxb'), true);

  assert.equal(globToRegExp('?a').test('a'), true);
});

test('+ is one-or-more of the preceding character', () => {
  const pattern = globToRegExp('.github/workflows/superdoc-quality.ym+l');
  assert.equal(pattern.test('.github/workflows/superdoc-quality.yml'), true);
  assert.equal(pattern.test('.github/workflows/superdoc-quality.ymml'), true);
  assert.equal(pattern.test('.github/workflows/superdoc-quality.yl'), false);
});

test('a backslash escapes an operator so it matches literally', () => {
  assert.equal(globToRegExp('a\\+b').test('a+b'), true);
  assert.equal(globToRegExp('a\\+b').test('aab'), false);
  assert.equal(globToRegExp('a\\*b').test('a*b'), true);
});

test('a kind filter inside a directory needs that directory to exist', () => {
  const tree = ['superdoc/public/package.json', 'packages/live/src/a.ts'];

  assert.equal(matchesSomething('superdoc/public/*.[dD]ocx', tree), true);
  assert.equal(matchesSomething('packages/gone/*.ts', tree), false);

  assert.equal(
    matchesSomething('empty/dir/*.docx', tree, (dir) => dir === 'empty/dir'),
    true,
  );
  assert.equal(
    matchesSomething('empty/dir/*.docx', tree, () => false),
    false,
  );
});

test('every legal YAML shape for a path filter is either read or reported', () => {
  const shapes = [
    ['block sequence, deeper indent', "on:\n  push:\n    paths:\n      - 'X/**'\n"],
    ['block sequence, same indent', "on:\n  push:\n    paths:\n    - 'X/**'\n"],
    ['flow sequence', "on:\n  push:\n    paths: ['X/**']\n"],
    ['flow sequence, multiline', "on:\n  push:\n    paths: [\n      'X/**'\n    ]\n"],
    ['flow sequence with comment', "on:\n  push:\n    paths: ['X/**'] # note\n"],
    ['flow mapping', "on:\n  push: { paths: ['X/**'] }\n"],
    ['double-quoted scalar', 'on:\n  push:\n    paths:\n      - "X/**"\n'],
    ['unquoted scalar', 'on:\n  push:\n    paths:\n      - X/**\n'],
    ['dorny literal block', "j:\n d:\n  steps:\n   - with:\n      filters: |\n        g:\n          - 'X/**'\n"],
    ['dorny literal, chomped', "j:\n d:\n  steps:\n   - with:\n      filters: |-\n        g:\n          - 'X/**'\n"],
    ['dorny folded block', "j:\n d:\n  steps:\n   - with:\n      filters: >\n        g:\n          - 'X/**'\n"],
    ['dorny folded, chomped', "j:\n d:\n  steps:\n   - with:\n      filters: >-\n        g:\n          - 'X/**'\n"],
  ];

  for (const [name, source] of shapes) {
    const { entries, unparsed } = collectPathFilters(source);
    assert.ok(
      entries.some((entry) => entry.glob === 'X/**') || unparsed.length > 0,
      `${name}: filter neither read nor reported`,
    );
  }
});

test('the documented glob operators all behave as GitHub specifies', () => {
  const cases: Array<[string, string, boolean]> = [
    ['**/a.md', 'x/y/a.md', true],
    ['p/*', 'p/q/r.ts', false],
    ['a.ym?l', 'a.yml', true],
    ['a.ym?l', 'a.yl', true],
    ['a.ym+l', 'a.ymml', true],
    ['a.ym+l', 'a.yml', true],
    ['a.ym+l', 'a.yl', false],
    ['*.[dD]ocx', 'A.Docx', true],
    ['v[0-9].md', 'v7.md', true],
    ['a\\+b', 'a+b', true],
    ['a\\+b', 'aab', false],
    ['a\\*b', 'a*b', true],
    ['a\\?b', 'a?b', true],
  ];
  for (const [glob, file, want] of cases) {
    assert.equal(globToRegExp(glob).test(file), want, `${glob} vs ${file}`);
  }
});

test('a paths-ignore key in a flow mapping is still skipped', () => {
  const { entries } = collectPathFilters("on:\n  push: { paths-ignore: ['never/**'] }\n");
  assert.deepEqual(entries, []);
});

test('an unreadable value is reported even inside a flow mapping', () => {
  assert.equal(collectPathFilters('on:\n  push:\n    paths: &alias\n').unparsed.length, 1);
  assert.equal(collectPathFilters('on:\n  push: { paths: !!seq [ ] }\n').unparsed.length, 1);
});

test('a paths key outside the on: block is not a path filter', () => {
  const matrix = ['jobs:', '  build:', '    strategy:', '      matrix:', '        paths: [fast, thorough]'].join('\n');
  assert.deepEqual(collectPathFilters(matrix).entries, []);
  assert.deepEqual(collectPathFilters(matrix).unparsed, []);

  const blockMatrix = [
    'jobs:',
    '  build:',
    '    strategy:',
    '      matrix:',
    '        paths:',
    '          - fast',
  ].join('\n');
  assert.deepEqual(collectPathFilters(blockMatrix).entries, []);
});

test('a character class survives inside a flow mapping', () => {
  const workflow = "on: { push: { paths: ['scripts/[Ss]uperdoc-workflow-policy.mjs'] } }";
  assert.deepEqual(
    collectPathFilters(workflow).entries.map((entry) => entry.glob),
    ['scripts/[Ss]uperdoc-workflow-policy.mjs'],
  );
});

test('dorny filters are still read from under jobs:', () => {
  const workflow = [
    'jobs:',
    '  detect:',
    '    steps:',
    '      - uses: dorny/paths-filter@v3',
    '        with:',
    '          filters: |',
    '            group:',
    "              - 'packages/superdoc/**'",
  ].join('\n');
  assert.deepEqual(
    collectPathFilters(workflow).entries.map((entry) => entry.glob),
    ['packages/superdoc/**'],
  );
});

test('a bare directory name is not treated as a prefix', () => {
  const tree = ['scripts/a.mjs', 'package.json'];
  assert.equal(matchesSomething('scripts', tree), false);
  assert.equal(matchesSomething('scripts/', tree), false);
  assert.equal(matchesSomething('scripts/**', tree), true);

  assert.equal(matchesSomething('package.json', tree), true);
});

test('a quoted YAML key is the same key', () => {
  const cases = [
    "'on':\n  push:\n    paths:\n      - 'pkg/gone/**'\n",
    'on:\n  push:\n    "paths": ["pkg/gone/**"]\n',
    "on:\n  push:\n    'paths':\n      - 'pkg/gone/**'\n",
    "'on': { push: { 'paths': ['pkg/gone/**'] } }\n",
  ];
  for (const source of cases) {
    assert.deepEqual(
      collectPathFilters(source).entries.map((entry) => entry.glob),
      ['pkg/gone/**'],
      `failed on: ${JSON.stringify(source)}`,
    );
  }
});

test('a comment on any line a glob passes through is stripped', () => {
  const shapes = [
    ['block entry', "on:\n  push:\n    paths:\n      - 'a/**' # c\n"],
    ['block key line', "on:\n  push:\n    paths: # c\n      - 'a/**'\n"],
    ['flow single line', "on:\n  push:\n    paths: ['a/**'] # c\n"],
    ['flow opener', "on:\n  push:\n    paths: [ # c\n      'a/**'\n    ]\n"],
    ['flow continuation', "on:\n  push:\n    paths: [\n      'a/**', # c\n      'b/**'\n    ]\n"],
    ['flow closer line', "on:\n  push:\n    paths: [\n      'a/**'\n    ] # c\n"],
    ['flow mapping', "on:\n  push: { paths: ['a/**'] } # c\n"],
    ['dorny entry', "jobs:\n d:\n  steps:\n   - with:\n      filters: |\n        g:\n          - 'a/**' # c\n"],
    ['dorny header', "jobs:\n d:\n  steps:\n   - with:\n      filters: | # c\n        g:\n          - 'a/**'\n"],
    ['dorny group line', "jobs:\n d:\n  steps:\n   - with:\n      filters: |\n        g: # c\n          - 'a/**'\n"],
  ];

  for (const [name, source] of shapes) {
    const globs = collectPathFilters(source).entries.map((entry) => entry.glob);
    assert.ok(globs.length > 0, `${name}: filter not read at all`);
    for (const glob of globs) {
      assert.ok(!glob.includes('#'), `${name}: comment leaked into ${JSON.stringify(glob)}`);
    }
  }
});

test('every recognized key accepts every legal spelling', () => {
  const shapes: Array<[string, (key: string) => string]> = [
    ['on', (key) => `${key}:\n  push:\n    paths:\n      - 'X/**'\n`],
    ['paths', (key) => `on:\n  push:\n    ${key}:\n      - 'X/**'\n`],
    ['paths', (key) => `on:\n  push:\n    ${key}: ['X/**']\n`],
    ['paths', (key) => `on:\n  push: { ${key}: ['X/**'] }\n`],
    ['filters', (key) => `jobs:\n d:\n  steps:\n   - with:\n      ${key}: |\n        g:\n          - 'X/**'\n`],
  ];

  for (const [name, build] of shapes) {
    for (const spelling of [name, `'${name}'`, `"${name}"`]) {
      const globs = collectPathFilters(build(spelling)).entries.map((entry) => entry.glob);
      assert.ok(globs.includes('X/**'), `key ${spelling} in the ${name} position: filter not read`);
    }
  }
});

test('a dorny change-type mapping yields its paths, not the mapping', () => {
  const wrap = (body: string) => `jobs:\n d:\n  steps:\n   - with:\n      filters: |\n        g:\n${body}`;
  const cases: Array<[string, string[]]> = [
    ["          - 'X/**'\n", ['X/**']],
    ['          - X/**\n', ['X/**']],
    ["          - added: 'X/**'\n", ['X/**']],
    ["          - added|modified: 'X/**'\n", ['X/**']],
    ["          - added|deleted|modified: 'X/**'\n", ['X/**']],
    ['          - added|modified: X/**\n', ['X/**']],
    ["          - added|modified: ['X/**', 'Y/**']\n", ['X/**', 'Y/**']],
    ["          - added: 'X/**' # note\n", ['X/**']],
  ];
  for (const [body, expected] of cases) {
    assert.deepEqual(
      collectPathFilters(wrap(body)).entries.map((entry) => entry.glob),
      expected,
      `failed on: ${body.trim()}`,
    );
  }

  assert.deepEqual(
    collectPathFilters(wrap("          - 'added-files/**'\n")).entries.map((e) => e.glob),
    ['added-files/**'],
  );
});
