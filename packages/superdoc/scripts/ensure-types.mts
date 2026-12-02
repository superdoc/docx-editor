#!/usr/bin/env node

import type { SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';

import {
  isRelocatedSharedCommonSpecifier,
  npmDistRoot as distRoot,
  sharedCommonDistRoot,
} from './build-output-paths.mts';
import { typeSurface } from './type-surface.config.mts';
import type { Relocation } from './type-surface.config.mts';
import { formatTypeScriptLaunchError, runTypeScript } from './typescript-runner.mts';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');

const sharedCommonSourceRoot = path.join(repoRoot, 'shared/common');
const declarationSourceMirrorRoot = path.resolve(import.meta.dirname, '..', '..');

function emitSharedCommonDeclarations(sources: string[]): void {
  fs.mkdirSync(sharedCommonDistRoot, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'superdoc-ensure-types-'));
  const tempTsconfig = path.join(tempDir, 'tsconfig.shared-common.json');
  fs.writeFileSync(
    tempTsconfig,
    `${JSON.stringify(
      {
        compilerOptions: {
          declaration: true,
          emitDeclarationOnly: true,
          skipLibCheck: true,
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          types: [],
          outDir: sharedCommonDistRoot,
          rootDir: sharedCommonSourceRoot,
        },
        files: sources,
      },
      null,
      2,
    )}\n`,
  );
  let tscResult: SpawnSyncReturns<string | Buffer>;
  try {
    tscResult = runTypeScript(['-p', tempTsconfig], { stdio: 'inherit' });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  const launchError = formatTypeScriptLaunchError(tscResult, 'shared/common declarations');
  if (launchError) {
    console.error(`[ensure-types] ${launchError}`);
    process.exit(1);
  }
  if (tscResult.status !== 0) {
    console.error('[ensure-types] tsc failed emitting shared/common declarations');
    process.exit(1);
  }
  console.log(`[ensure-types] ✓ Emitted ${sources.length} shared/common declarations`);
}

{
  const fontSystemSrc = path.join(repoRoot, 'shared/font-system/src');
  const fontSystemDistDir = path.join(distRoot, 'shared/font-system/src');
  fs.mkdirSync(fontSystemDistDir, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'superdoc-ensure-types-fs-'));
  const tempTsconfig = path.join(tempDir, 'tsconfig.font-system.json');
  fs.writeFileSync(
    tempTsconfig,
    `${JSON.stringify(
      {
        compilerOptions: {
          declaration: true,
          emitDeclarationOnly: true,
          skipLibCheck: true,
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          types: [],
          lib: ['ES2022', 'DOM'],
          outDir: fontSystemDistDir,
          rootDir: fontSystemSrc,
        },
        files: [path.join(fontSystemSrc, 'index.ts')],
      },
      null,
      2,
    )}\n`,
  );
  let tscResult: SpawnSyncReturns<string | Buffer>;
  try {
    tscResult = runTypeScript(['-p', tempTsconfig], { stdio: 'inherit' });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  const launchError = formatTypeScriptLaunchError(tscResult, '@superdoc/font-system declarations');
  if (launchError) {
    console.error(`[ensure-types] ${launchError}`);
    process.exit(1);
  }
  if (tscResult.status !== 0) {
    console.error('[ensure-types] tsc failed emitting @superdoc/font-system declarations');
    process.exit(1);
  }
  console.log('[ensure-types] ✓ Emitted @superdoc/font-system declarations');
}

interface CjsDeclarationShim {
  file: string;
  source: string;
  target: string;
  typeOnly?: boolean;
}

const cjsDeclarationShims: CjsDeclarationShim[] = [
  {
    file: path.join(distRoot, 'superdoc/src/public/index.d.cts'),
    source: path.join(distRoot, 'superdoc/src/public/index.d.ts'),
    target: './index.js',
  },
  {
    file: path.join(distRoot, 'superdoc/src/public/ui.d.cts'),
    source: path.join(distRoot, 'superdoc/src/public/ui.d.ts'),
    target: './ui.js',
  },
  {
    file: path.join(distRoot, 'superdoc/src/public/ui-react.d.cts'),
    source: path.join(distRoot, 'superdoc/src/public/ui-react.d.ts'),
    target: './ui-react.js',
  },
  {
    file: path.join(distRoot, 'superdoc/src/public/ui-vue.d.cts'),
    source: path.join(distRoot, 'superdoc/src/public/ui-vue.d.ts'),
    target: './ui-vue.js',
  },
  {
    file: path.join(distRoot, 'superdoc/src/public/collaboration-upgrade-engine.d.cts'),
    source: path.join(distRoot, 'superdoc/src/public/collaboration-upgrade-engine.d.ts'),
    target: './collaboration-upgrade-engine.js',
  },
  {
    file: path.join(distRoot, 'superdoc/src/public/collaboration.d.cts'),
    source: path.join(distRoot, 'superdoc/src/public/collaboration.d.ts'),
    target: './collaboration.js',
  },
  {
    file: path.join(distRoot, 'superdoc/src/public/collaboration-worker.d.cts'),
    source: path.join(distRoot, 'superdoc/src/public/collaboration-worker.d.ts'),
    target: './collaboration-worker.js',
  },
];

function isValidIdentifier(name: string): boolean {
  return /^[$A-Z_a-z][$\w]*$/.test(name);
}

function emitCjsDeclarationShim({ file, source, target, typeOnly = false }: CjsDeclarationShim): void {
  const program = ts.createProgram([source], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.Node16,
    moduleResolution: ts.ModuleResolutionKind.Node16,
    skipLibCheck: true,
    noEmit: true,
  });
  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(source);
  const moduleSymbol = sourceFile && checker.getSymbolAtLocation(sourceFile);

  if (!moduleSymbol) {
    console.error(`[ensure-types] Could not inspect exports for ${path.relative(distRoot, source)}`);
    process.exit(1);
  }

  const importRef = `import('${target}', { with: { "resolution-mode": "import" } })`;
  const importLines = ['// Generated by scripts/ensure-types.mts. Do not edit by hand.'];
  const exportLines: string[] = [];

  for (const symbol of checker.getExportsOfModule(moduleSymbol).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = symbol.getName();
    if (name === 'default' || !isValidIdentifier(name)) continue;

    const resolved = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const hasValue = Boolean(resolved.flags & ts.SymbolFlags.Value);
    const hasType = Boolean(resolved.flags & ts.SymbolFlags.Type);

    if (typeOnly) {
      const typeAlias = `__Cjs_${name}`;
      importLines.push(
        `import type { ${name} as ${typeAlias} } from '${target}' with { "resolution-mode": "import" };`,
      );
      exportLines.push(`export type { ${typeAlias} as ${name} };`);
      continue;
    }

    if (hasType) {
      const typeAlias = `__Cjs_${name}`;
      importLines.push(
        `import type { ${name} as ${typeAlias} } from '${target}' with { "resolution-mode": "import" };`,
      );
      if (hasValue) {
        exportLines.push(`export type ${name} = ${typeAlias};`);
      } else {
        exportLines.push(`export type { ${typeAlias} as ${name} };`);
      }
    }

    if (hasValue) {
      exportLines.push(`export declare const ${name}: typeof ${importRef}.${name};`);
    }
  }

  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${importLines.concat(exportLines).join('\n')}\n`);
}

const indexPath = path.join(distRoot, 'superdoc/src/public/index.d.ts');
const content = fs.readFileSync(indexPath, 'utf8');

const hasSuperDocExport = /export\s+\{[^}]*\bSuperDoc\b[^}]*\}/m.test(content);
if (!hasSuperDocExport) {
  console.error(`[ensure-types] SuperDoc export missing in superdoc/src/public/index.d.ts`);
  process.exit(1);
}

const INLINED_COMMON_RUNTIME_NAMES = new Set(['DOCX', 'PDF', 'HTML', 'getFileObject', 'compareVersions', 'BlankDOCX']);

function inlineCommonRuntimeDeclarations(filePath: string): boolean {
  let fileContent = fs.readFileSync(filePath, 'utf8');
  const commonRuntimeImportPatterns = [
    /import\s*\{[^}]*\}\s*from\s*['"]@superdoc\/common['"];?\s*\n?/g,
    /import\s*\{[^}]*\}\s*from\s*['"]@superdoc\/common\/document-types['"];?\s*\n?/g,
    /import\s*\{[^}]*\}\s*from\s*['"]@superdoc\/common\/helpers\/get-file-object['"];?\s*\n?/g,
    /import\s*\{[^}]*\}\s*from\s*['"]@superdoc\/common\/helpers\/compare-superdoc-versions['"];?\s*\n?/g,
    /import\s*\{[^}]*\}\s*from\s*['"][^'"]*\/shared\/common(?:\/index)?(?:\.js)?['"];?\s*\n?/g,
    /import\s*\{[^}]*\}\s*from\s*['"][^'"]*\/shared\/common\/document-types(?:\.js)?['"];?\s*\n?/g,
    /import\s*\{[^}]*\}\s*from\s*['"][^'"]*\/shared\/common\/helpers\/get-file-object(?:\.js)?['"];?\s*\n?/g,
    /import\s*\{[^}]*\}\s*from\s*['"][^'"]*\/shared\/common\/helpers\/compare-superdoc-versions(?:\.js)?['"];?\s*\n?/g,
  ];

  const hasCommonRuntimeImport = commonRuntimeImportPatterns.some((pattern) => pattern.test(fileContent));
  if (!hasCommonRuntimeImport) return false;

  for (const pattern of commonRuntimeImportPatterns) {
    fileContent = fileContent.replace(pattern, (statement) => {
      const [, quote, specifier] = statement.match(/from\s*(['"])([^'"]+)\1/) ?? [];
      const remaining = statement
        .slice(statement.indexOf('{') + 1, statement.indexOf('}'))
        .split(',')
        .map((entry) => entry.trim())
        .filter(
          (entry) => entry && !INLINED_COMMON_RUNTIME_NAMES.has(entry.replace(/^type\s+/, '').split(/\s+as\s+/)[0]),
        );
      return remaining.length ? `import { ${remaining.join(', ')} } from ${quote}${specifier}${quote};\n` : '';
    });
  }

  const hasExportedBlankDocxDeclaration = /\bexport\s+declare\s+const\s+BlankDOCX\b/.test(fileContent);
  const declarations = [
    fileContent.includes('DOCX') &&
      "declare const DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';",
    fileContent.includes('PDF') && "declare const PDF: 'application/pdf';",
    fileContent.includes('HTML') && "declare const HTML: 'text/html';",
    fileContent.includes('getFileObject') &&
      'declare function getFileObject(fileUrl: string, name: string, type: string): Promise<File>;',
    fileContent.includes('compareVersions') &&
      'declare function compareVersions(version1: string, version2: string): -1 | 0 | 1;',
    fileContent.includes('BlankDOCX') && !hasExportedBlankDocxDeclaration && '/** URL to the blank DOCX template */',
    fileContent.includes('BlankDOCX') && !hasExportedBlankDocxDeclaration && 'declare const BlankDOCX: string;',
  ].filter(Boolean);

  fs.writeFileSync(filePath, `${declarations.join('\n')}\n${fileContent}`);
  return true;
}

const commonInlineTargets = [path.join(distRoot, 'superdoc/src/public/index.d.ts')];
const inlinedCommonTargets = commonInlineTargets.filter(
  (target) => fs.existsSync(target) && inlineCommonRuntimeDeclarations(target),
);
if (inlinedCommonTargets.length) {
  console.log(
    `[ensure-types] ✓ Inlined @superdoc/common runtime declarations in ${inlinedCommonTargets.length} entry point(s)`,
  );
}

function failSharedCommon(filePath: string, message: string): never {
  console.error(`[ensure-types] ${path.relative(distRoot, filePath)}: ${message}`);
  process.exit(1);
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function mentionsSharedCommon(specifier: string): boolean {
  return (
    specifier.includes('shared/common') || specifier === '@superdoc/common' || specifier.startsWith('@superdoc/common/')
  );
}

function declarationSourceMirror(filePath: string): string {
  const rel = path.relative(distRoot, filePath);
  return path.join(rel.startsWith(`shared${path.sep}`) ? repoRoot : declarationSourceMirrorRoot, rel);
}

type SharedCommonReference =
  | {
      kind: 'statement';
      filePath: string;
      node: ts.ImportDeclaration | ts.ExportDeclaration;
      literal: ts.StringLiteral;
      bindings: ts.NamedImports | ts.NamedExports;
      sourceModule: string;
      elements: Array<ts.ImportSpecifier | ts.ExportSpecifier>;
    }
  | {
      kind: 'importType';
      filePath: string;
      node: ts.ImportTypeNode;
      literal: ts.StringLiteral;
      sourceModule: string;
      head: ts.Identifier;
    };

interface SourceEdit {
  start: number;
  end: number;
  replacement: string;
}

function relocateSharedCommonImports(dtsFiles: string[]): number {
  const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  };
  const references: SharedCommonReference[] = [];
  const leftmostIdentifier = (name: ts.EntityName): ts.Identifier =>
    ts.isIdentifier(name) ? name : leftmostIdentifier(name.left);

  for (const filePath of dtsFiles) {
    if (isInside(sharedCommonDistRoot, filePath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    if (!text.includes('shared/common') && !text.includes('@superdoc/common')) continue;
    const sourceFile = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);

    const resolveSpecifier = (literal: ts.StringLiteral): string | null => {
      const specifier = literal.text;
      if (!mentionsSharedCommon(specifier) || isRelocatedSharedCommonSpecifier(specifier, filePath)) return null;
      const { resolvedModule } = ts.resolveModuleName(
        specifier,
        declarationSourceMirror(filePath),
        compilerOptions,
        ts.sys,
      );
      const resolved = resolvedModule && fs.realpathSync(resolvedModule.resolvedFileName);
      if (!resolved || !isInside(sharedCommonSourceRoot, resolved) || resolved.endsWith('.d.ts')) {
        failSharedCommon(filePath, `cannot resolve '${specifier}' to a shared/common source module`);
      }
      return resolved;
    };

    const visit = (node: ts.Node): void => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const literal = node.moduleSpecifier;
        const sourceModule = resolveSpecifier(literal);
        if (sourceModule) {
          const bindings = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
          const namedBindings =
            bindings && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) ? bindings : null;
          if (!namedBindings || (ts.isImportDeclaration(node) && node.importClause?.name)) {
            failSharedCommon(filePath, `'${node.getText()}' must name each symbol it takes from '${literal.text}'`);
          }
          references.push({
            kind: 'statement',
            filePath,
            node,
            literal,
            bindings: namedBindings,
            sourceModule,
            elements: [...namedBindings.elements],
          });
        }
      } else if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        const literal = node.argument.literal;
        const sourceModule = resolveSpecifier(literal);
        if (sourceModule) {
          if (!node.qualifier) {
            failSharedCommon(filePath, `'${node.getText()}' must name the symbol it takes from '${literal.text}'`);
          }
          references.push({
            kind: 'importType',
            filePath,
            node,
            literal,
            sourceModule,
            head: leftmostIdentifier(node.qualifier),
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }

  const alwaysEmitted = typeSurface.sharedCommonDtsTargets.map((file) => path.join(sharedCommonSourceRoot, file));
  if (!references.length) {
    emitSharedCommonDeclarations(alwaysEmitted);
    return 0;
  }

  const program = ts.createProgram(
    [...new Set(references.map((reference) => reference.sourceModule))],
    compilerOptions,
  );
  const checker = program.getTypeChecker();
  const exportsOf = (fileName: string): ts.Symbol[] => {
    const sourceFile = program.getSourceFile(fileName);
    const moduleSymbol = sourceFile && checker.getSymbolAtLocation(sourceFile);
    return moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];
  };
  const resolveAlias = (symbol: ts.Symbol): ts.Symbol =>
    symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

  const locate = (
    filePath: string,
    sourceModule: string,
    name: string,
  ): { declaringFile: string; exportName: string } => {
    const exported = exportsOf(sourceModule).find((symbol) => symbol.name === name);
    if (!exported) {
      failSharedCommon(filePath, `'${name}' is not exported by ${path.relative(repoRoot, sourceModule)}`);
    }
    const target = resolveAlias(exported);
    const declaringFiles = [
      ...new Set((target.declarations ?? []).map((declaration) => declaration.getSourceFile().fileName)),
    ];
    const declaringFile = declaringFiles.length === 1 ? fs.realpathSync(declaringFiles[0]) : null;
    if (!declaringFile || !isInside(sharedCommonSourceRoot, declaringFile) || !/(?<!\.d)\.ts$/.test(declaringFile)) {
      failSharedCommon(
        filePath,
        `'${name}' from ${path.relative(repoRoot, sourceModule)} has no shared/common TypeScript declaration to publish`,
      );
    }
    const ownExport = exportsOf(declaringFile).find((symbol) => resolveAlias(symbol) === target);
    if (!ownExport) {
      failSharedCommon(
        filePath,
        `'${name}' is declared in ${path.relative(repoRoot, declaringFile)} but not exported there`,
      );
    }
    return { declaringFile, exportName: ownExport.name };
  };

  const edits = new Map<string, SourceEdit[]>();
  const declaringFiles = new Set<string>();
  const addEdit = (filePath: string, start: number, end: number, replacement: string): void => {
    let fileEdits = edits.get(filePath);
    if (!fileEdits) {
      fileEdits = [];
      edits.set(filePath, fileEdits);
    }
    fileEdits.push({ start, end, replacement });
  };
  const specifierFor = (filePath: string, declaringFile: string): string => {
    const target = path
      .join(sharedCommonDistRoot, path.relative(sharedCommonSourceRoot, declaringFile))
      .replace(/\.ts$/, '.js');
    const rel = path.relative(path.dirname(filePath), target).split(path.sep).join('/');
    return rel.startsWith('.') ? rel : `./${rel}`;
  };

  for (const reference of references) {
    const { filePath, node, sourceModule } = reference;
    if (reference.kind === 'importType') {
      const { declaringFile, exportName } = locate(filePath, sourceModule, reference.head.text);
      declaringFiles.add(declaringFile);
      const literal = reference.literal;
      const quote = literal.getText()[0];
      addEdit(
        filePath,
        literal.getStart(),
        literal.getEnd(),
        `${quote}${specifierFor(filePath, declaringFile)}${quote}`,
      );
      if (exportName !== reference.head.text)
        addEdit(filePath, reference.head.getStart(), reference.head.getEnd(), exportName);
      continue;
    }

    const groups = new Map<string, string[]>();
    for (const element of reference.elements) {
      const importedName = (element.propertyName ?? element.name).text;
      const { declaringFile, exportName } = locate(filePath, sourceModule, importedName);
      declaringFiles.add(declaringFile);
      const elementText =
        exportName === importedName
          ? element.getText()
          : `${element.isTypeOnly ? 'type ' : ''}${exportName} as ${element.name.text}`;
      const group = groups.get(declaringFile);
      if (group) group.push(elementText);
      else groups.set(declaringFile, [elementText]);
    }
    const statement = node.getText();
    const literal = reference.literal;
    const quote = literal.getText()[0];
    const bindings = reference.bindings;
    const before = statement.slice(0, bindings.getStart() - node.getStart());
    const between = statement.slice(bindings.getEnd() - node.getStart(), literal.getStart() - node.getStart());
    const after = statement.slice(literal.getEnd() - node.getStart());
    const originalBindings = bindings.getText();
    const replacement = [...groups]
      .map(([declaringFile, elementTexts]) => {
        const rewrittenBindings =
          groups.size === 1 &&
          elementTexts.every((elementText, index) => elementText === reference.elements[index].getText())
            ? originalBindings
            : `{ ${elementTexts.join(', ')} }`;
        return `${before}${rewrittenBindings}${between}${quote}${specifierFor(filePath, declaringFile)}${quote}${after}`;
      })
      .join('\n');
    addEdit(filePath, node.getStart(), node.getEnd(), replacement);
  }

  emitSharedCommonDeclarations([...new Set([...alwaysEmitted, ...[...declaringFiles].sort()])]);

  for (const [filePath, fileEdits] of edits) {
    let fileContent = fs.readFileSync(filePath, 'utf8');
    for (const { start, end, replacement } of fileEdits.sort((a, b) => b.start - a.start)) {
      fileContent = `${fileContent.slice(0, start)}${replacement}${fileContent.slice(end)}`;
    }
    fs.writeFileSync(filePath, fileContent);
  }
  return edits.size;
}

const relocatedSharedCommonFiles = relocateSharedCommonImports(findDtsFiles(distRoot));
console.log(`[ensure-types] ✓ Relocated shared/common imports per symbol in ${relocatedSharedCommonFiles} .d.ts files`);

function findDtsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findDtsFiles(fullPath));
    } else if (entry.name.endsWith('.d.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

const PNPM_PATH_RE =
  /(['"])([^'"]*\/node_modules\/\.pnpm\/[^/]+\/node_modules\/(@[^/]+\/[^/]+|[^/]+)\/dist\/index\.js)\1/g;

const BAD_ABSOLUTE_PATH_RE = /(['"])packages\/superdoc\/src\/([^'"]+)\1/g;

const BAD_SUBPATH_RE = /(['"])([^'"]*\/index\.(?:js|ts))(\/[^'"]+)\1/g;

let fixedFiles = 0;
let totalReplacements = 0;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function appendJsExtensionToRelativeSpecifier(specifier: string, filePath: string): string {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return specifier;
  if (specifier.includes('?') || specifier.includes('#')) return specifier;
  const targetBase = path.resolve(path.dirname(filePath), specifier);
  if (path.posix.extname(specifier) === '.vue') {
    return fs.existsSync(`${targetBase}.d.ts`) ? `${specifier}.js` : specifier;
  }
  if (path.posix.extname(specifier)) return specifier;
  if (fs.existsSync(`${targetBase}.d.ts`)) return `${specifier}.js`;
  if (fs.existsSync(path.join(targetBase, 'index.d.ts'))) return `${specifier}/index.js`;
  return specifier;
}

const DOC_API_PATH_RE = /(['"])@superdoc\/document-api(\/[^'"]+)?\1/g;
function rewriteDocApiPaths(fileContent: string, filePath: string): string {
  return fileContent.replace(DOC_API_PATH_RE, (_match: string, quote: string, subpath: string = '') => {
    const target = path.join(distRoot, 'document-api/src/index.d.ts');
    let rel = path.relative(path.dirname(filePath), target).split(path.sep).join('/');
    if (!rel.startsWith('.')) rel = './' + rel;
    rel = rel.replace(/\.d\.ts$/, '.js');
    if (subpath) rel = rel.replace(/\/index\.js$/, subpath);
    return `${quote}${rel}${quote}`;
  });
}

const RELOCATION_RULES = typeSurface.relocations.map(({ pkg, distEntry, matchSubpaths }) => ({
  pkg,
  distEntry,
  matchSubpaths,
}));

function makeRelocationRewriter({
  pkg,
  distEntry,
  matchSubpaths,
}: Pick<Relocation, 'pkg' | 'distEntry' | 'matchSubpaths'>) {
  const escaped = escapeRegExp(pkg);
  const subpathPattern = matchSubpaths ? `(\\/[^'"]+)?` : '';
  const re = new RegExp(`(['"])${escaped}${subpathPattern}\\1`, 'g');
  return (fileContent: string, filePath: string): string => {
    return fileContent.replace(re, (_match: string, quote: string, subpath: string = '') => {
      const target = path.join(distRoot, distEntry);
      let rel = path.relative(path.dirname(filePath), target).split(path.sep).join('/');
      if (!rel.startsWith('.')) rel = './' + rel;
      rel = rel.replace(/\.d\.ts$/, '.js');
      if (matchSubpaths && subpath) rel = rel.replace(/\/index\.js$/, subpath);
      return `${quote}${rel}${quote}`;
    });
  };
}

const RELOCATION_REWRITERS = RELOCATION_RULES.map((rule) => ({
  pkg: rule.pkg,
  rewrite: makeRelocationRewriter(rule),
}));

const dtsFiles = findDtsFiles(distRoot);
for (const filePath of dtsFiles) {
  let fileContent = fs.readFileSync(filePath, 'utf8');
  let changed = false;

  const beforeDocApi = fileContent;
  fileContent = rewriteDocApiPaths(fileContent, filePath);
  if (fileContent !== beforeDocApi) {
    changed = true;
    totalReplacements++;
  }

  for (const { rewrite } of RELOCATION_REWRITERS) {
    const before = fileContent;
    fileContent = rewrite(fileContent, filePath);
    if (fileContent !== before) {
      changed = true;
      totalReplacements++;
    }
  }

  fileContent = fileContent.replace(
    PNPM_PATH_RE,
    (_match: string, quote: string, _fullPath: string, packageName: string) => {
      changed = true;
      totalReplacements++;
      return `${quote}${packageName}${quote}`;
    },
  );

  const relDir = path.relative(path.dirname(filePath), path.join(distRoot, 'superdoc/src'));
  fileContent = fileContent.replace(BAD_ABSOLUTE_PATH_RE, (_match: string, quote: string, rest: string) => {
    changed = true;
    totalReplacements++;
    let relativePath = path.posix.join(relDir.split(path.sep).join('/'), rest);
    if (!relativePath.startsWith('.') && !relativePath.startsWith('/')) {
      relativePath = './' + relativePath;
    }
    return `${quote}${relativePath}${quote}`;
  });

  fileContent = fileContent.replace(
    BAD_SUBPATH_RE,
    (_match: string, quote: string, basePath: string, subpath: string) => {
      changed = true;
      totalReplacements++;
      const dir = basePath.replace(/\/index\.(?:js|ts)$/, '');
      return `${quote}${dir}${subpath}.js${quote}`;
    },
  );

  fileContent = fileContent.replace(
    /(?<=from\s+['"]|import\(['"])([^'"]+)\.ts(?=['"])/g,
    (_match: string, pathWithoutExt: string) => {
      changed = true;
      totalReplacements++;
      return `${pathWithoutExt}.js`;
    },
  );

  fileContent = fileContent.replace(/(?<=from\s+['"]|import\(['"])(\.{1,2}\/[^'"]+)(?=['"])/g, (specifier) => {
    const rewritten = appendJsExtensionToRelativeSpecifier(specifier, filePath);
    if (rewritten === specifier) return specifier;
    changed = true;
    totalReplacements++;
    return rewritten;
  });

  if (changed) {
    fs.writeFileSync(filePath, fileContent);
    fixedFiles++;
  }
}

if (fixedFiles > 0) {
  console.log(`[ensure-types] ✓ Fixed ${totalReplacements} import paths in ${fixedFiles} .d.ts files`);
}

for (const shim of cjsDeclarationShims) {
  emitCjsDeclarationShim(shim);
}
console.log(`[ensure-types] ✓ Emitted ${cjsDeclarationShims.length} CJS declaration shims`);

const requiredEntryPoints = typeSurface.requiredEntryPoints;

for (const entry of requiredEntryPoints) {
  const fullPath = path.join(distRoot, entry);
  if (!fs.existsSync(fullPath)) {
    console.error(`[ensure-types] Missing ${entry}`);
    process.exit(1);
  }
}
console.log('[ensure-types] ✓ Verified type entry points');

const legacyShimPath = path.join(distRoot, '_internal-shims.d.ts');
if (fs.existsSync(legacyShimPath)) {
  fs.unlinkSync(legacyShimPath);
  console.log('[ensure-types] ✓ Removed legacy _internal-shims.d.ts');
}
