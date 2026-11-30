const path = require('path');

/**
 * Patch git-log-parser so semantic-release sees commits from additional paths.
 *
 * @param {string[]} includePaths - Repo-root-relative paths to include
 *   (e.g. ['packages/superdoc'])
 */
function patchCommitFilter(includePaths) {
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
    const mod = require.cache[moduleName];
    if (!mod || !mod.exports || typeof mod.exports.parse !== 'function') {
      throw new Error(
        `patchCommitFilter: git-log-parser module at ${moduleName} does not export a parse() function. ` +
          'The package may have changed its API — this patch needs updating.',
      );
    }

    const originalParse = mod.exports.parse;
    mod.exports.parse = (config, options) => {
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
  }
}

module.exports = patchCommitFilter;
