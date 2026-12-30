module.exports = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [2, 'always', ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'chore', 'ci', 'revert']],
    'body-max-line-length': [0, 'always'],
    'footer-max-line-length': [0, 'always'],
  },
} satisfies { extends: string[]; rules: Record<string, readonly [0 | 1 | 2, 'always' | 'never', ...unknown[]]> };
