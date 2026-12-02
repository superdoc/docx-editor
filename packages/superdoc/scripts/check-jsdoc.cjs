#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const packageDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(packageDir, '..', '..');

const tsconfigPath = path.join(packageDir, 'tsconfig.json');

const DEBT_SNAPSHOT_PATH = path.join(__dirname, 'jsdoc-debt-snapshot.json');
const ALLOWLIST_PATH = path.join(__dirname, 'jsdoc-allowlist.cjs');

const {
  CHECKED_FILES,
  REACHABILITY_EXEMPT_CHECKED_FILES: REACHABILITY_EXEMPT_LIST,
} = require('./jsdoc-checked-files.cjs');

const REACHABILITY_EXEMPT_CHECKED_FILES = new Set(REACHABILITY_EXEMPT_LIST);

const PUBLIC_ENTRY_FILES = [
  'packages/superdoc/src/public/index.ts',
];

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.vue'];

const PACKAGE_EXPORT_SOURCES = {};

const SOURCE_ALIASES = [
  ['@shared/', 'shared/'],
];

const HR = '='.repeat(72);
const flags = new Set(process.argv.slice(2));
const writeMode = flags.has('--write');

const toRepoRelative = (abs) => path.relative(repoRoot, abs).split(path.sep).join('/');

const TS_CHECK_DIRECTIVE_RE = /^\s*\/\/\s*@ts-check\b/m;
const hasTsCheckDirective = (abs) => {
  if (!abs.endsWith('.js')) return false;
  const head = fs.readFileSync(abs, 'utf8').slice(0, 4096);
  return TS_CHECK_DIRECTIVE_RE.test(head);
};

const JSDOC_TYPE_TAG_RE = /\/\*\*[\s\S]*?@(typedef|param|returns|template|callback|property|type)\b/;
const hasJSDocTypeSurface = (abs) => {
  if (!abs.endsWith('.js')) return false;
  const source = fs.readFileSync(abs, 'utf8');
  return JSDOC_TYPE_TAG_RE.test(source);
};

const tryResolveSourcePath = (basePath) => {
  if (path.extname(basePath)) {
    if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) return basePath;
    if (basePath.endsWith('.js')) {
      for (const extension of ['.ts', '.tsx']) {
        const sourcePath = `${basePath.slice(0, -3)}${extension}`;
        if (fs.existsSync(sourcePath)) return sourcePath;
      }
    }
    return null;
  }
  for (const extension of SOURCE_EXTENSIONS) {
    const sourcePath = `${basePath}${extension}`;
    if (fs.existsSync(sourcePath)) return sourcePath;
  }
  for (const extension of SOURCE_EXTENSIONS) {
    const sourcePath = path.join(basePath, `index${extension}`);
    if (fs.existsSync(sourcePath)) return sourcePath;
  }
  return null;
};

const resolveSourceSpecifier = (specifier, containingFile) => {
  if (Object.prototype.hasOwnProperty.call(PACKAGE_EXPORT_SOURCES, specifier)) {
    return path.join(repoRoot, PACKAGE_EXPORT_SOURCES[specifier]);
  }
  if (specifier.startsWith('.')) {
    return tryResolveSourcePath(path.resolve(path.dirname(containingFile), specifier));
  }
  for (const [alias, target] of SOURCE_ALIASES) {
    if (specifier === alias.replace(/\/$/, '')) return tryResolveSourcePath(path.join(repoRoot, target));
    if (specifier.startsWith(alias)) {
      return tryResolveSourcePath(path.join(repoRoot, target, specifier.slice(alias.length)));
    }
  }
  return null;
};

const createSourceFile = (filePath) => {
  const source = fs.readFileSync(filePath, 'utf8');
  const scriptKind = filePath.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : filePath.endsWith('.ts')
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS;
  return ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKind);
};

const findExportReachableTargets = (filePath) => {
  if (!/\.[jt]sx?$/.test(filePath)) return [];
  const sourceFile = createSourceFile(filePath);
  const importedBindings = new Map();
  const reachableTargets = [];

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const target = resolveSourceSpecifier(statement.moduleSpecifier.text, filePath);
    const clause = statement.importClause;
    if (!target || !clause) continue;
    if (clause.name) importedBindings.set(clause.name.text, target);
    const namedBindings = clause.namedBindings;
    if (!namedBindings) continue;
    if (ts.isNamespaceImport(namedBindings)) {
      importedBindings.set(namedBindings.name.text, target);
      continue;
    }
    if (ts.isNamedImports(namedBindings)) {
      for (const element of namedBindings.elements) {
        importedBindings.set(element.name.text, target);
      }
    }
  }

  for (const statement of sourceFile.statements) {
    if (!ts.isExportDeclaration(statement)) continue;
    if (statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
      const target = resolveSourceSpecifier(statement.moduleSpecifier.text, filePath);
      if (target) reachableTargets.push(target);
      continue;
    }
    if (!statement.exportClause || !ts.isNamedExports(statement.exportClause)) continue;
    for (const element of statement.exportClause.elements) {
      const localName = (element.propertyName || element.name).text;
      const target = importedBindings.get(localName);
      if (target) reachableTargets.push(target);
    }
  }
  return [...new Set(reachableTargets)];
};

const collectPublicExportSurface = () => {
  const seen = new Set();
  const stack = PUBLIC_ENTRY_FILES.map((file) => path.join(repoRoot, file));
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    for (const target of findExportReachableTargets(current)) {
      if (!seen.has(target)) stack.push(target);
    }
  }
  return seen;
};

function loadDebtSnapshot() {
  if (!fs.existsSync(DEBT_SNAPSHOT_PATH)) return [];
  const raw = JSON.parse(fs.readFileSync(DEBT_SNAPSHOT_PATH, 'utf8'));
  if (!Array.isArray(raw.knownUngated)) {
    console.error(`[check-jsdoc] invalid snapshot at ${DEBT_SNAPSHOT_PATH} (missing "knownUngated" array)`);
    process.exit(1);
  }
  return raw.knownUngated.slice().sort();
}

function loadAllowlist() {
  if (!fs.existsSync(ALLOWLIST_PATH)) return {};
  const mod = require(ALLOWLIST_PATH);
  if (typeof mod !== 'object' || mod === null) return {};
  return mod;
}

function writeDebtSnapshot(knownUngated) {
  const payload = {
    $comment:
      'Auto-managed by packages/superdoc/scripts/check-jsdoc.cjs. ' +
      'Run with --write to refresh after intentionally adding/removing public JSDoc files. ' +
      'Each entry is a public-reachable .js file with JSDoc that does not yet have // @ts-check.',
    knownUngated: knownUngated.slice().sort(),
  };
  fs.writeFileSync(DEBT_SNAPSHOT_PATH, JSON.stringify(payload, null, 2) + '\n');
}

function typeCheckGatedFiles(gatedFiles) {
  const configErrors = [];
  const config = ts.getParsedCommandLineOfConfigFile(tsconfigPath, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => configErrors.push(diagnostic),
  });
  const ambientDeclarations = config ? config.fileNames.filter((file) => file.endsWith('.d.ts')) : [];
  const program = config
    ? ts.createProgram({ rootNames: [...gatedFiles, ...ambientDeclarations], options: config.options })
    : null;
  const diagnostics = program
    ? [
        ...config.errors,
        ...program.getOptionsDiagnostics(),
        ...gatedFiles.flatMap((file) => {
          const sourceFile = program.getSourceFile(file);
          return [...program.getSyntacticDiagnostics(sourceFile), ...program.getSemanticDiagnostics(sourceFile)];
        }),
      ]
    : configErrors;
  return diagnostics.map((diagnostic) =>
    ts.formatDiagnostic(diagnostic, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => repoRoot,
      getNewLine: () => '',
    }),
  );
}

const publicSurface = collectPublicExportSurface();
const publicJsdocAbs = [...publicSurface].filter(hasJSDocTypeSurface).sort();
const publicJsdoc = publicJsdocAbs.map(toRepoRelative);
const publicJsdocSet = new Set(publicJsdoc);

const checkedFileSet = new Set(CHECKED_FILES);
const allowlist = loadAllowlist();
const allowlistedSet = new Set(Object.keys(allowlist));

const allowlistFailures = [];
for (const [rel, reason] of Object.entries(allowlist)) {
  if (typeof reason !== 'string' || reason.trim().length === 0) {
    allowlistFailures.push(`  - ${rel}: missing or empty reason (each entry must explain the exemption)`);
    continue;
  }
  const abs = path.join(repoRoot, rel);
  if (!fs.existsSync(abs)) {
    allowlistFailures.push(`  - ${rel}: file does not exist on disk`);
    continue;
  }
  if (!publicJsdocSet.has(rel)) {
    allowlistFailures.push(
      `  - ${rel}: no longer a public-reachable JSDoc file (allowlist entry is dead; remove it)`,
    );
  }
}

function isAccountedFor(rel) {
  if (allowlistedSet.has(rel)) return true;
  if (checkedFileSet.has(rel)) return true;
  return hasTsCheckDirective(path.join(repoRoot, rel));
}

const expectedKnownUngated = publicJsdoc.filter((rel) => !isAccountedFor(rel)).sort();

if (writeMode) {
  writeDebtSnapshot(expectedKnownUngated);
  console.log(`[check-jsdoc] wrote ${path.relative(repoRoot, DEBT_SNAPSHOT_PATH)} (${expectedKnownUngated.length} entries).`);
  process.exit(0);
}

const debtSnapshot = loadDebtSnapshot();
const debtSet = new Set(debtSnapshot);

const newUngated = expectedKnownUngated.filter((rel) => !debtSet.has(rel));
const staleDebt = debtSnapshot.filter((rel) => !expectedKnownUngated.includes(rel));

const missingDirective = [];
const missingFiles = [];
const nonPublicCheckedFiles = CHECKED_FILES.filter(
  (rel) => !publicJsdocSet.has(rel) && !REACHABILITY_EXEMPT_CHECKED_FILES.has(rel),
);
for (const rel of CHECKED_FILES) {
  const abs = path.join(repoRoot, rel);
  if (!fs.existsSync(abs)) {
    missingFiles.push(rel);
    continue;
  }
  if (!hasTsCheckDirective(abs)) missingDirective.push(rel);
}

const preflightFailures = [];
if (nonPublicCheckedFiles.length > 0) {
  preflightFailures.push('CHECKED_FILES contains entries not on the public superdoc export surface:');
  for (const f of nonPublicCheckedFiles) preflightFailures.push(`  - ${f}`);
  preflightFailures.push(
    'Gated files must be exported from the supported superdoc root entry ' +
      '(or listed in REACHABILITY_EXEMPT_CHECKED_FILES with an explicit reason).',
  );
}
if (missingFiles.length > 0) {
  if (preflightFailures.length > 0) preflightFailures.push('');
  preflightFailures.push('CHECKED_FILES entries do not exist:');
  for (const f of missingFiles) preflightFailures.push(`  - ${f}`);
}
if (missingDirective.length > 0) {
  if (preflightFailures.length > 0) preflightFailures.push('');
  preflightFailures.push('CHECKED_FILES entries are missing the `// @ts-check` directive:');
  for (const f of missingDirective) preflightFailures.push(`  - ${f}`);
  preflightFailures.push('Each gated file must opt into checkJs explicitly. Add `// @ts-check` and re-run.');
}

const ratchetFailures = [];
if (newUngated.length > 0) {
  ratchetFailures.push(
    `${newUngated.length} new public JSDoc file(s) without // @ts-check and not on the allowlist:`,
  );
  for (const rel of newUngated) ratchetFailures.push(`  + ${rel}`);
  ratchetFailures.push(
    'Either add `// @ts-check` to the file (preferred), or add an entry to ' +
      `${path.relative(repoRoot, ALLOWLIST_PATH)} with a one-line reason.`,
  );
}
if (staleDebt.length > 0) {
  if (ratchetFailures.length > 0) ratchetFailures.push('');
  ratchetFailures.push(`${staleDebt.length} stale entry/entries in the debt snapshot:`);
  for (const rel of staleDebt) ratchetFailures.push(`  - ${rel}`);
  ratchetFailures.push(
    'These files have been deleted, moved out of the public surface, or gained // @ts-check / allowlist. ' +
      'Run `pnpm --filter superdoc run check:jsdoc -- --write` to refresh the snapshot.',
  );
}

if (preflightFailures.length > 0 || allowlistFailures.length > 0 || ratchetFailures.length > 0) {
  console.log('[check-jsdoc] SuperDoc JSDoc ratchet');
  console.log(HR);
  if (preflightFailures.length > 0) {
    console.log('FAIL  CHECKED_FILES preflight:');
    for (const line of preflightFailures) console.log(line);
    console.log();
  }
  if (allowlistFailures.length > 0) {
    console.log('FAIL  jsdoc-allowlist.cjs contract violations:');
    for (const line of allowlistFailures) console.log(line);
    console.log();
  }
  if (ratchetFailures.length > 0) {
    console.log('FAIL  ratchet drift detected:');
    for (const line of ratchetFailures) console.log(line);
  }
  process.exit(1);
}

const checkedAbsolute = CHECKED_FILES.map((rel) => path.join(repoRoot, rel));
const checkedErrors = typeCheckGatedFiles(checkedAbsolute);

console.log('[check-jsdoc] SuperDoc JSDoc ratchet');
console.log(HR);
console.log(`Public JSDoc files discovered:        ${publicJsdoc.length}`);
console.log(`  - CHECKED_FILES (hand-curated):     ${publicJsdoc.filter((p) => checkedFileSet.has(p)).length} (+${REACHABILITY_EXEMPT_CHECKED_FILES.size} reachability-exempt)`);
console.log(`  - // @ts-check (informational):     ${publicJsdoc.filter((p) => hasTsCheckDirective(path.join(repoRoot, p))).length}`);
console.log(`  - allowlisted (with reason):        ${publicJsdoc.filter((p) => allowlistedSet.has(p)).length}`);
console.log(`  - tracked as known debt:            ${expectedKnownUngated.length}`);
console.log(`Snapshot at:                          ${path.relative(repoRoot, DEBT_SNAPSHOT_PATH)}`);
console.log();

if (checkedErrors.length === 0) {
  console.log(`OK    ${CHECKED_FILES.length} CHECKED_FILES clean; ratchet snapshot in sync.`);
  process.exit(0);
}

console.log(`FAIL  ${checkedErrors.length} error(s) in CHECKED_FILES:`);
for (const line of checkedErrors) console.log(`        ${line}`);
console.log();
console.log('Each error means a CHECKED_FILES entry has drifted from its JSDoc.');
console.log('Fix the type or the code so they match. Adding `// @ts-ignore` is not the answer.');
process.exit(1);
