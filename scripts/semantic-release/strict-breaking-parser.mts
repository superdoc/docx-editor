export const strictBreakingParserOpts = {
  noteKeywords: ['BREAKING CHANGE', 'BREAKING-CHANGE'],
  notesPattern: (noteKeywordsSelection: string): RegExp => new RegExp(`^(${noteKeywordsSelection}):[ \\t]+(.+)$`),
};

interface PluginOptions {
  parserOpts?: Record<string, unknown>;
  [option: string]: unknown;
}

type PluginEntry = [string, PluginOptions];

function mergeStrictParserOpts(options: PluginOptions = {}): PluginOptions {
  return {
    ...options,
    parserOpts: {
      ...options.parserOpts,
      ...strictBreakingParserOpts,
    },
  };
}

export function createCommitAnalyzer(options: PluginOptions = {}): PluginEntry {
  return ['@semantic-release/commit-analyzer', mergeStrictParserOpts(options)];
}

export function createReleaseNotesGenerator(options: PluginOptions = {}): PluginEntry {
  return ['@semantic-release/release-notes-generator', mergeStrictParserOpts(options)];
}
