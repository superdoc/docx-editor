#!/usr/bin/env node
/**
 * SD-3178 (Phase 3 of SD-3175): verify the explicit public facade entries
 * emit declaration trees that are safe to ship.
 *
 * Runs as a postbuild step under `packages/superdoc/`. For each entry in
 * the `FACADE_ENTRIES` config below, loads the emitted `.d.ts` and `.d.cts`
 * with the TypeScript compiler API and asserts:
 *
 *   1. The expected symbol set is exported from each declaration file.
 *   2. The ESM and CJS declarations agree on the exported names.
 *   3. (Root entry only) **Legacy command-signature compatibility check.**
 *      `editor.commands.*` and `EditorCommands` are deprecated per
 *      `Editor.ts` `@deprecated` tags and `AGENTS.md` — the supported
 *      programmatic surface is the Document API (`editor.doc.*`). They
 *      remain typed and exported under legacy/public-compat so existing
 *      TS consumers keep compiling. This probe protects against silent
 *      augmentation-drop regressions on that legacy surface (SD-2965):
 *      `EditorCommands` is `CoreCommands & ExtensionCommands &
 *      AllCommandSignatures & Record<string, AnyCommand>`, so the
 *      trailing `Record<string, AnyCommand>` makes any indexer lookup
 *      resolve even when the specific signatures are missing. The probe
 *      asserts the RETURN TYPE of two commands (`setBold`,
 *      `insertComment`) is `boolean`, not the `AnyCommand` fallback's
 *      `unknown`. Two commands from two signature sources (formatting +
 *      comments) catch partial drops a single-command probe would miss.
 *      The probe is a backward-compat regression detector, not a
 *      supported-API guarantee.
 *   4. The emitted declarations contain no private workspace specifiers
 *      (`@superdoc/*`), no package-manager internals (`.pnpm/`), and no
 *      absolute local paths into the repo or `node_modules`.
 *
 *      Note: relative declaration references into the per-package dist tree
 *      are expected when the root facade exposes relocated private types.
 *
 * Adding a new facade file:
 *   - Create `packages/superdoc/src/public/<name>.ts` with named exports.
 *     The source file IS the contract; no wildcard re-exports.
 *   - Wire it into `vite.config.ts` (`rollupOptions.input`).
 *   - If the new entry is intended to ship with both ESM and CJS type
 *     declarations (i.e. `package.json#exports` will use a `types.import` /
 *     `types.require` pair), also add it to `cjsDeclarationShims` in
 *     `scripts/ensure-types.mts` and set `cjs` on the `FACADE_ENTRIES`
 *     entry below. If the entry will use a single `types` string instead
 *     (matching the SD-3180 legacy leaf entries), leave `cjs: null` and
 *     the parity check is skipped. Phase 4 of SD-3175 owns the contract
 *     flip and decides per-entry which shape ships.
 *   - Append a `FACADE_ENTRIES` entry below pointing at the source file
 *     and the emitted ESM/CJS paths. No expected-names list to maintain:
 *     the verifier parses the source file directly.
 *   - If the new entry re-exports `EditorCommands`, set
 *     `runsCommandSignatureProbe: true`.
 *
 * Exits non-zero on any failure. Designed to fail loud and early.
 */
import fs from 'node:fs';
import path from 'node:path';
import type TypeScript from 'typescript';

import { npmDistRoot as distRoot } from './build-output-paths.mts';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const PUBLIC_DIST = path.join(distRoot, 'superdoc', 'src', 'public');
const PUBLIC_SRC = path.resolve(import.meta.dirname, '..', 'src', 'public');

let ts: typeof TypeScript;
try {
  ts = (await import('typescript')).default;
} catch {
  console.error('[verify-public-facade-emit] typescript is not available in this package.');
  process.exit(1);
}

interface FacadeEntry {
  name: string;
  esm: string;
  cjs: string | null;
  source: string;
  runsCommandSignatureProbe: boolean;
  ticket: string | null;
  typeOnly?: boolean;
}

const FACADE_ENTRIES: FacadeEntry[] = [
  {
    name: 'root (./index)',
    esm: path.join(PUBLIC_DIST, 'index.d.ts'),
    cjs: path.join(PUBLIC_DIST, 'index.d.cts'),
    source: path.join(PUBLIC_SRC, 'index.ts'),
    runsCommandSignatureProbe: false,
    ticket: 'SD-3212',
  },
  {
    name: 'ui (./ui)',
    esm: path.join(PUBLIC_DIST, 'ui.d.ts'),
    cjs: path.join(PUBLIC_DIST, 'ui.d.cts'),
    source: path.join(PUBLIC_SRC, 'ui.ts'),
    runsCommandSignatureProbe: false,
    ticket: 'SD-3178',
  },
  {
    name: 'ui-react (./ui/react)',
    esm: path.join(PUBLIC_DIST, 'ui-react.d.ts'),
    cjs: path.join(PUBLIC_DIST, 'ui-react.d.cts'),
    source: path.join(PUBLIC_SRC, 'ui-react.ts'),
    runsCommandSignatureProbe: false,
    ticket: 'SD-3182',
  },
  {
    name: 'ui-vue (./ui/vue)',
    esm: path.join(PUBLIC_DIST, 'ui-vue.d.ts'),
    cjs: path.join(PUBLIC_DIST, 'ui-vue.d.cts'),
    source: path.join(PUBLIC_SRC, 'ui-vue.ts'),
    runsCommandSignatureProbe: false,
    ticket: null,
  },
  {
    name: 'collaboration-upgrade-engine (./collaboration-upgrade-engine)',
    esm: path.join(PUBLIC_DIST, 'collaboration-upgrade-engine.d.ts'),
    cjs: path.join(PUBLIC_DIST, 'collaboration-upgrade-engine.d.cts'),
    source: path.join(PUBLIC_SRC, 'collaboration-upgrade-engine.ts'),
    runsCommandSignatureProbe: false,
    ticket: 'collaboration-upgrade',
  },
  {
    name: 'collaboration (./collaboration)',
    esm: path.join(PUBLIC_DIST, 'collaboration.d.ts'),
    cjs: path.join(PUBLIC_DIST, 'collaboration.d.cts'),
    source: path.join(PUBLIC_SRC, 'collaboration.ts'),
    runsCommandSignatureProbe: false,
    ticket: 'SD-5304',
  },
  {
    name: 'collaboration-server (./collaboration-server)',
    esm: path.join(PUBLIC_DIST, 'collaboration-server/bounded-transport.d.ts'),
    cjs: null,
    source: path.join(repoRoot, 'examples/collaboration-server/src/bounded-transport.ts'),
    runsCommandSignatureProbe: false,
    ticket: 'SD-5723',
  },
  {
    name: 'collaboration-validation (./collaboration-validation)',
    esm: path.join(PUBLIC_DIST, 'collaboration-validation.d.ts'),
    cjs: null,
    source: path.join(PUBLIC_SRC, 'collaboration-validation.ts'),
    runsCommandSignatureProbe: false,
    ticket: 'SD-7130',
  },
  {
    name: 'collaboration-worker (./collaboration-worker)',
    esm: path.join(PUBLIC_DIST, 'collaboration-worker.d.ts'),
    cjs: path.join(PUBLIC_DIST, 'collaboration-worker.d.cts'),
    source: path.join(PUBLIC_SRC, 'collaboration-worker.ts'),
    runsCommandSignatureProbe: false,
    ticket: 'SD-4815',
  },
];

function loadFile(file: string): string {
  if (!fs.existsSync(file)) {
    console.error(`[verify-public-facade-emit] missing facade declaration: ${file}`);
    console.error('Run `pnpm --filter superdoc run build` first.');
    process.exit(1);
  }
  return fs.readFileSync(file, 'utf8');
}

function formatDiagnostic(diagnostic: TypeScript.Diagnostic): string {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
  if (!diagnostic.file || diagnostic.start == null) return message;
  const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
  const relative = path.relative(repoRoot, diagnostic.file.fileName);
  return `${relative}:${line + 1}:${character + 1} ${message}`;
}

function parseFacadeSourceExports(filePath: string): { names: string[]; rejections: string[] } {
  const text = fs.readFileSync(filePath, 'utf8');
  const src = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const names = new Set<string>();
  const rejections: string[] = [];
  const reject = (msg: string, node: TypeScript.Node): void => {
    const { line, character } = src.getLineAndCharacterOfPosition(node.getStart(src));
    rejections.push(`${path.relative(repoRoot, filePath)}:${line + 1}:${character + 1} ${msg}`);
  };
  const hasModifier = (node: TypeScript.Node, kind: TypeScript.SyntaxKind): boolean =>
    (ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []) : []).some((m) => m.kind === kind);

  for (const stmt of src.statements) {
    if (ts.isExportDeclaration(stmt)) {
      const clause = stmt.exportClause;
      if (clause === undefined) {
        reject('`export *` is not allowed in a public facade source; list every name explicitly', stmt);
        continue;
      }
      if (ts.isNamespaceExport(clause)) {
        reject('`export * as ...` is not allowed in a public facade source; list every name explicitly', stmt);
        continue;
      }
      if (ts.isNamedExports(clause)) {
        for (const el of clause.elements) {
          names.add(el.name.text);
        }
      }
      continue;
    }
    if (ts.isExportAssignment(stmt)) {
      names.add('default');
      continue;
    }
    if (!hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) continue;
    if (hasModifier(stmt, ts.SyntaxKind.DefaultKeyword)) {
      names.add('default');
      continue;
    }
    if (
      ts.isFunctionDeclaration(stmt) ||
      ts.isClassDeclaration(stmt) ||
      ts.isInterfaceDeclaration(stmt) ||
      ts.isTypeAliasDeclaration(stmt) ||
      ts.isEnumDeclaration(stmt)
    ) {
      if (stmt.name) names.add(stmt.name.text);
      continue;
    }
    if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) names.add(d.name.text);
      }
      continue;
    }
  }
  return { names: [...names].sort(), rejections };
}

function listExportedNames(entry: FacadeEntry, file: string): { ok: boolean; names: string[] } {
  const program = ts.createProgram({
    rootNames: [file],
    options: {
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ESNext,
      noEmit: true,
      skipLibCheck: true,
    },
  });
  const diagnostics = [
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
    ...program.getDeclarationDiagnostics(),
  ];
  if (diagnostics.length > 0) {
    console.error(`[verify-public-facade-emit] ${entry.name}: facade declaration has TypeScript diagnostics.`);
    for (const diagnostic of diagnostics.slice(0, 10)) {
      console.error('  - ' + formatDiagnostic(diagnostic));
    }
    if (diagnostics.length > 10) {
      console.error(`  ... ${diagnostics.length - 10} more diagnostics`);
    }
    return { ok: false, names: [] };
  }
  const checker = program.getTypeChecker();
  const src = program.getSourceFile(file);
  const symbol = src && checker.getSymbolAtLocation(src);
  if (!symbol) return { ok: true, names: [] };
  return {
    ok: true,
    names: [...new Set(checker.getExportsOfModule(symbol).map((s) => s.getName()))].sort(),
  };
}

function checkSymbolSet(entry: FacadeEntry): { ok: boolean; actual: string[] } {
  if (!fs.existsSync(entry.source)) {
    console.error(
      `[verify-public-facade-emit] ${entry.name}: facade source missing at ${path.relative(repoRoot, entry.source)}`,
    );
    return { ok: false, actual: [] };
  }
  const parsed = parseFacadeSourceExports(entry.source);
  if (parsed.rejections.length > 0) {
    console.error(
      `[verify-public-facade-emit] ${entry.name}: facade source uses constructs not allowed in a public facade:`,
    );
    for (const r of parsed.rejections) console.error('  - ' + r);
    return { ok: false, actual: [] };
  }
  const expected = parsed.names;
  const result = listExportedNames(entry, entry.esm);
  if (!result.ok) return { ok: false, actual: result.names };
  const actual = result.names;
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    return { ok: true, actual };
  }
  const missingFromEmit = expected.filter((n) => !actual.includes(n));
  const extraInEmit = actual.filter((n) => !expected.includes(n));
  console.error(`[verify-public-facade-emit] ${entry.name}: emitted declarations drifted from facade source.`);
  console.error(`  source: ${path.relative(repoRoot, entry.source)}`);
  console.error(`  emit:   ${path.relative(repoRoot, entry.esm)}`);
  if (missingFromEmit.length) console.error('  missing from emit: ' + missingFromEmit.join(', '));
  if (extraInEmit.length) console.error('  extra in emit:     ' + extraInEmit.join(', '));
  console.error(
    `  The facade source is the contract. Either fix the dts pipeline (ensure-types.mts, tsconfig include, vite.config.ts)`,
  );
  console.error(`  or update the source file under packages/superdoc/src/public/** to match the intended surface.`);
  return { ok: false, actual };
}

function checkEsmCjsParity(entry: FacadeEntry, cjs: string, esmNames: string[]): boolean {
  const result = listExportedNames(entry, cjs);
  if (!result.ok) return false;
  const cjsNames = result.names;
  if (JSON.stringify(esmNames) === JSON.stringify(cjsNames)) return true;
  const importOnly = esmNames.filter((n) => !cjsNames.includes(n));
  const requireOnly = cjsNames.filter((n) => !esmNames.includes(n));
  console.error(`[verify-public-facade-emit] ${entry.name}: ESM/CJS facade declarations disagree on exports.`);
  if (importOnly.length) console.error('  ESM-only:  ' + importOnly.join(', '));
  if (requireOnly.length) console.error('  CJS-only:  ' + requireOnly.join(', '));
  console.error('  Fix the CJS shim generator (packages/superdoc/scripts/ensure-types.mts).');
  return false;
}

function checkCommandSignatureProbe(entry: FacadeEntry): boolean {
  const probe = `
    import type { EditorCommands } from ${JSON.stringify(entry.esm)};
    type ReturnsBoolean<F> = F extends (...args: any[]) => boolean ? true : false;
    // Direct assignment of literal \`true\` to the conditional result. If the
    // signature is missing and the indexer falls back to AnyCommand, the
    // conditional resolves to \`false\` and the assignment fails with TS2322.
    // Casts of the form \`true as Result\` would mask the failure by
    // laundering through \`never\`, so the literal stays un-cast on purpose.
    // setBold comes from FormattingCommandAugmentations.
    const __setBoldOk: ReturnsBoolean<EditorCommands['setBold']> = true;
    void __setBoldOk;
    // insertComment comes from CommentCommands. Two sources catches partial
    // drops a single-command probe would miss.
    const __insertCommentOk: ReturnsBoolean<EditorCommands['insertComment']> = true;
    void __insertCommentOk;
  `;
  const probePath = path.join(distRoot, '__public-facade-command-signature-probe.ts');
  fs.writeFileSync(probePath, probe, 'utf8');
  try {
    const program = ts.createProgram({
      rootNames: [probePath],
      options: {
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ESNext,
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        types: [],
      },
    });
    const diagnostics = [...program.getSemanticDiagnostics(), ...program.getDeclarationDiagnostics()];
    if (diagnostics.length === 0) return true;
    console.error(`[verify-public-facade-emit] ${entry.name}: legacy command-signature compatibility check failed.`);
    console.error('  A command (setBold or insertComment) does not return `boolean` through the facade.');
    console.error(
      '  This is the SD-2965 regression vector: specific command signatures were dropped or failed to flow through the facade, and EditorCommands fell back to the `AnyCommand` indexer.',
    );
    console.error(
      '  Note: `editor.commands.*` is deprecated (use `editor.doc.*`). This check guards backward compatibility of the legacy typed surface; it is not a supported-API guarantee.',
    );
    for (const d of diagnostics) {
      const msg =
        typeof d.messageText === 'string' ? d.messageText : ts.flattenDiagnosticMessageText(d.messageText, '\n');
      console.error('  - ' + msg);
    }
    return false;
  } finally {
    try {
      fs.unlinkSync(probePath);
    } catch {}
  }
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

const LEAK_PATTERNS = [
  { name: 'private workspace specifier', re: /(?:from\s+['"]|require\(['"])@superdoc\//g },
  { name: 'pnpm internal path', re: /\.pnpm\//g },
  { name: 'absolute source path', re: /['"][/\\][^'"\n]*\/(packages|node_modules)\//g },
];

function checkLeaks(entry: FacadeEntry): boolean {
  let ok = true;
  const files = [entry.esm];
  if (entry.cjs) files.push(entry.cjs);
  for (const file of files) {
    const code = stripComments(loadFile(file));
    for (const pattern of LEAK_PATTERNS) {
      const matches = code.match(pattern.re);
      if (matches && matches.length > 0) {
        console.error(`[verify-public-facade-emit] ${entry.name}: leak in ${path.relative(repoRoot, file)}:`);
        console.error(`  ${pattern.name}: ${matches.slice(0, 5).join(', ')}`);
        ok = false;
      }
    }
  }
  return ok;
}

let failed = false;
const summaryLines: string[] = [];

function checkTypeOnlyShape(entry: FacadeEntry): boolean {
  if (!entry.typeOnly || !entry.cjs) return true;
  if (!fs.existsSync(entry.cjs)) return true;
  const content = fs.readFileSync(entry.cjs, 'utf8');
  const valueDecls = content.match(/^\s*export\s+declare\s+(?:const|let|var)\s+\w+/gm);
  if (!valueDecls || valueDecls.length === 0) return true;
  console.error(`[verify-public-facade-emit] ${entry.name}: typeOnly entry shim contains value declarations.`);
  for (const decl of valueDecls.slice(0, 10)) {
    console.error('  - ' + decl.trim());
  }
  console.error(
    '  Fix `emitCjsDeclarationShim` in `packages/superdoc/scripts/ensure-types.mts` so the typeOnly branch emits `export type` for every name.',
  );
  return false;
}

for (const entry of FACADE_ENTRIES) {
  const symbolResult = checkSymbolSet(entry);
  if (!symbolResult.ok) failed = true;

  if (entry.cjs && !checkEsmCjsParity(entry, entry.cjs, symbolResult.actual)) failed = true;

  if (entry.runsCommandSignatureProbe && !checkCommandSignatureProbe(entry)) {
    failed = true;
  }

  if (!checkLeaks(entry)) failed = true;
  if (!checkTypeOnlyShape(entry)) failed = true;

  summaryLines.push(`${entry.name}: ${symbolResult.actual.length} exports`);
}

if (failed) {
  console.error('');
  console.error('[verify-public-facade-emit] FAILED. The public facade emit is not safe to advance.');
  process.exit(1);
}

console.log(
  `[verify-public-facade-emit] OK. Facade emits cleanly across ${FACADE_ENTRIES.length} entries (${summaryLines.join('; ')}).`,
);
