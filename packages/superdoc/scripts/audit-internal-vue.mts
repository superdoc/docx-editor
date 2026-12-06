import fs from 'node:fs';
import path from 'node:path';
import type ts from 'typescript';

export interface AuditInternalVueOptions {
  vueEntries?: string[];
  typescript: typeof ts;
}

/**
 * Text found only in SuperDoc's private Vue runtime, which every compiled
 * SuperDoc Vue component imports its render helpers from, or in a compiled
 * Vue single-file component itself.
 */
export const PRIVATE_VUE_FINGERPRINTS = [
  { name: "SuperDoc's private Vue runtime", text: 'SuperDoc rendering runtime is unavailable' },
  { name: 'a compiled Vue component', text: '__vccOpts' },
] as const;

function walkReachableFiles(
  entries: string[],
  typescript: typeof ts,
  inspect: (file: string, source: string, specifiers: string[]) => void,
): number {
  const visited = new Set<string>();
  function visit(file: string): void {
    if (visited.has(file)) return;
    visited.add(file);
    const source = fs.readFileSync(file, 'utf8');
    const parsed = typescript.createSourceFile(file, source, typescript.ScriptTarget.Latest, false);
    const specifiers: string[] = [];
    function collect(node: ts.Node): void {
      let literal: ts.Node | undefined;
      if (typescript.isImportDeclaration(node) || typescript.isExportDeclaration(node)) literal = node.moduleSpecifier;
      else if (typescript.isImportTypeNode(node) && typescript.isLiteralTypeNode(node.argument))
        literal = node.argument.literal;
      else if (
        typescript.isCallExpression(node) &&
        (node.expression.kind === typescript.SyntaxKind.ImportKeyword ||
          (typescript.isIdentifier(node.expression) && node.expression.text === 'require'))
      )
        literal = node.arguments[0];
      if (literal && typescript.isStringLiteral(literal)) specifiers.push(literal.text);
      typescript.forEachChild(node, collect);
    }
    collect(parsed);
    inspect(file, source, specifiers);
    for (const specifier of specifiers) {
      if (!specifier.startsWith('.')) continue;
      let target = path.resolve(path.dirname(file), specifier);
      if (/\.d\.[cm]?ts$/.test(file) && !fs.existsSync(target)) target = target.replace(/\.js$/, '.d.ts');
      if (/\.(?:[cm]?js|d\.[cm]?ts)$/.test(target) && fs.existsSync(target)) visit(target);
    }
  }
  for (const entry of entries) visit(entry);
  return visited.size;
}

export function auditInternalVue(entries: string[], { vueEntries = [], typescript }: AuditInternalVueOptions): number {
  const entryFiles = new Set(vueEntries);
  return walkReachableFiles(entries, typescript, (file, _source, specifiers) => {
    for (const specifier of specifiers) {
      if (/^(?:vue(?:\/|$)|@vue\/)/.test(specifier) && !entryFiles.has(file)) {
        throw new Error(`Internal UI chunk imports external Vue: ${file} -> ${specifier}`);
      }
    }
  });
}

/**
 * Lists every file reachable from a framework-independent entry that carries
 * SuperDoc's private Vue runtime or a compiled Vue component. Entries are
 * relative to `root` and walked separately, so each failure names the entry
 * that reaches the file.
 */
export function findPrivateVue(
  entries: string[],
  { root, typescript }: { root: string; typescript: typeof ts },
): string[] {
  const display = (file: string) => path.relative(root, file).split(path.sep).join('/');
  const failures: string[] = [];
  for (const entry of entries) {
    walkReachableFiles([path.join(root, entry)], typescript, (file, source) => {
      for (const fingerprint of PRIVATE_VUE_FINGERPRINTS) {
        if (source.includes(fingerprint.text)) {
          failures.push(`${entry} reaches ${display(file)}, which contains ${fingerprint.name}`);
        }
      }
    });
  }
  return failures;
}
