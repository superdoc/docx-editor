const path = require('path');
const {
  createCommitAnalyzer,
  createReleaseNotesGenerator,
} = require('../../scripts/semantic-release/strict-breaking-parser.mts');

const SUPERDOC_PACKAGES = [
  'packages/superdoc',
  'packages/layout-engine',
  'packages/word-layout',
  'packages/preset-geometry',
  'shared',
  'pnpm-workspace.yaml',
];

Object.keys(require.cache)
  .filter((m) => path.posix.normalize(m).endsWith('/node_modules/git-log-parser/src/index.js'))
  .forEach((moduleName) => {
    const parse = require.cache[moduleName].exports.parse;
    require.cache[moduleName].exports.parse = (config, options) => {
      const repoRoot = path.resolve(options.cwd, '..', '..');

      const packagePaths = ['--', ...SUPERDOC_PACKAGES.map((p) => path.join(repoRoot, p))];

      if (Array.isArray(config._)) {
        config._.push(...packagePaths);
      } else if (config._) {
        config._ = [config._, ...packagePaths];
      } else {
        config._ = packagePaths;
      }

      return parse(config, options);
    };
  });

const branch = process.env.GITHUB_REF_NAME || process.env.CI_COMMIT_BRANCH;
const isLocalPreview = process.env.SUPERDOC_RELEASE_PREVIEW === '1';

const branches = [
  {
    name: 'stable',
    channel: 'latest',
  },
  {
    name: 'main',
    channel: 'next',
    prerelease: 'next',
  },
  {
    name: '+([0-9])?(.{+([0-9]),x}).x',
  },
];

const isPrerelease = branches.some((b) => typeof b === 'object' && b.name === branch && b.prerelease);

const shouldCommentOnRelease = !isPrerelease;
const shouldCommentOnLinearRelease = true;

const notesPlugin =
  isLocalPreview || isPrerelease ? createReleaseNotesGenerator() : ['semantic-release-ai-notes', { style: 'concise' }];

const config = {
  branches,
  tagFormat: 'v${version}',
  plugins: [createCommitAnalyzer(), notesPlugin],
};

if (!isLocalPreview) {
  config.plugins.push(
    [
      'semantic-release-pnpm',
      {
        npmPublish: false,
      },
    ],
    '../../scripts/publish-superdoc.mts',
  );
}

if (!isLocalPreview && !isPrerelease) {
  config.plugins.push([
    '@semantic-release/git',
    {
      assets: ['package.json'],
      message: 'chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}',
    },
  ]);
}

if (!isLocalPreview) {
  config.plugins.push([
    '../../scripts/semantic-release/linear-commit-sync.mts',
    {
      teamKeys: ['SD'],
      addComment: shouldCommentOnLinearRelease,
      packageName: 'superdoc',
      commentTemplate: 'shipped in {package} {releaseLink} {channel}',
    },
  ]);
}

if (!isLocalPreview) {
  config.plugins.push([
    '@semantic-release/github',
    {
      successComment:
        ':tada: This ${issue.pull_request ? "PR" : "issue"} is included in **superdoc** v${nextRelease.version}\n\nThe release is available on [GitHub release](https://github.com/superdoc/docx-editor/releases/tag/${nextRelease.gitTag})',
      successCommentCondition: shouldCommentOnRelease ? undefined : false,
    },
  ]);
}

module.exports = config;
