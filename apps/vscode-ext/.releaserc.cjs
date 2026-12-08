const {
  createCommitAnalyzer,
  createReleaseNotesGenerator,
} = require('../../scripts/semantic-release/strict-breaking-parser.mts');

require('../../scripts/semantic-release/patch-commit-filter.mts').patchCommitFilter([
  'apps/vscode-ext',
  'packages/superdoc',
  'packages/super-editor',
  'packages/layout-engine',
  'packages/word-layout',
  'packages/preset-geometry',
  'shared',
  'pnpm-workspace.yaml',
]);

const branch = process.env.GITHUB_REF_NAME || process.env.CI_COMMIT_BRANCH;

const branches = [
  { name: 'stable', channel: 'latest' },
  { name: 'main', prerelease: 'next', channel: 'next' },
];

const isPrerelease = branches.some((b) => typeof b === 'object' && b.name === branch && b.prerelease);

const shouldCommentOnRelease = !isPrerelease;
const shouldCommentOnLinearRelease = true;

const notesPlugin = isPrerelease ? createReleaseNotesGenerator() : ['semantic-release-ai-notes', { style: 'concise' }];

const config = {
  branches,
  tagFormat: 'vscode-v${version}',
  plugins: [
    createCommitAnalyzer({
      releaseRules: [
        { breaking: true, release: 'minor' },
        { type: 'feat', release: 'minor' },
        { type: 'fix', release: 'patch' },
        { type: 'perf', release: 'patch' },
        { type: 'revert', release: 'patch' },
      ],
    }),
    notesPlugin,
    ['semantic-release-pnpm', { npmPublish: false }],
  ],
};

if (isPrerelease) {
  config.plugins.push([
    '@semantic-release/exec',
    {
      prepareCmd: 'pnpm run package',
    },
  ]);
} else {
  config.plugins.push([
    '@semantic-release/exec',
    {
      prepareCmd: 'pnpm run package',
      publishCmd: 'pnpm run publish:vsce',
    },
  ]);

  config.plugins.push([
    '@semantic-release/git',
    {
      assets: ['package.json'],
      message: 'chore(vscode): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}',
    },
  ]);
}

config.plugins.push([
  '../../scripts/semantic-release/linear-commit-sync.mts',
  {
    teamKeys: ['SD'],
    addComment: shouldCommentOnLinearRelease,
    packageName: 'vscode-ext',
    commentTemplate: 'shipped in {package} {releaseLink} {channel}',
  },
]);

config.plugins.push([
  '@semantic-release/github',
  {
    assets: [{ path: '*.vsix', label: 'VS Code Extension' }],
    successComment:
      ':tada: This ${issue.pull_request ? "PR" : "issue"} is included in **vscode-ext** v${nextRelease.version}',
    successCommentCondition: shouldCommentOnRelease ? undefined : false,
  },
]);

module.exports = config;
