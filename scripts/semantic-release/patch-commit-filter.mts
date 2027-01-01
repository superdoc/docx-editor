import { createRequire } from 'node:module';
import path from 'node:path';
import { isRecord } from '../lib/object-guards.mts';

interface GitLogConfig {
  _?: string | string[];
}

interface GitLogOptions {
  cwd: string;
}

type GitLogParse = (config: GitLogConfig, options: GitLogOptions) => unknown;

const require = createRequire(import.meta.url);

function isGitLogParse(value: unknown): value is GitLogParse {
  return typeof value === 'function';
}

export function patchCommitFilter(includePaths: readonly string[]): void {
  if (!Array.isArray(includePaths) || includePaths.length === 0) {
    throw new Error('patchCommitFilter: includePaths must be a non-empty array');
  }

  const matchingModules = Object.keys(require.cache).filter((m) =>
    path.posix.normalize(m).endsWith('/node_modules/git-log-parser/src/index.js'),
  );

  if (matchingModules.length === 0) {
    throw new Error(
      'patchCommitFilter: git-log-parser module not found in require.cache. ' +
        'This patch must be required AFTER semantic-release has loaded its plugins. ' +
        'If git-log-parser changed its export path, this patch needs updating.',
    );
  }

  for (const moduleName of matchingModules) {
    const moduleExports: unknown = require.cache[moduleName]?.exports;
    if (!isRecord(moduleExports) || !isGitLogParse(moduleExports.parse)) {
      throw new Error(
        `patchCommitFilter: git-log-parser module at ${moduleName} does not export a parse() function. ` +
          'The package may have changed its API — this patch needs updating.',
      );
    }

    const originalParse = moduleExports.parse;
    const patchedParse: GitLogParse = (config, options) => {
      const repoRoot = path.resolve(options.cwd, '..', '..');

      const expandedPaths = ['--', ...includePaths.map((p) => path.join(repoRoot, p))];

      if (Array.isArray(config._)) {
        config._.push(...expandedPaths);
      } else if (config._) {
        config._ = [config._, ...expandedPaths];
      } else {
        config._ = expandedPaths;
      }

      return originalParse(config, options);
    };
    moduleExports.parse = patchedParse;
  }
}
