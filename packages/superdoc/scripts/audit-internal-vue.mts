import fs from 'node:fs';
import path from 'node:path';
import type ts from 'typescript';

export interface AuditInternalVueOptions {
  vueEntries?: string[];
  typescript: typeof ts;
}

export function auditInternalVue(entries: string[], { vueEntries = [], typescript }: AuditInternalVueOptions): number {
  const entryFiles = new Set(vueEntries);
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
    for (const specifier of specifiers) {
      if (/^(?:vue(?:\/|$)|@vue\/)/.test(specifier) && !entryFiles.has(file)) {
        throw new Error(`Internal UI chunk imports external Vue: ${file} -> ${specifier}`);
      }
      if (!specifier.startsWith('.')) continue;
      let target = path.resolve(path.dirname(file), specifier);
      if (/\.d\.[cm]?ts$/.test(file) && !fs.existsSync(target)) target = target.replace(/\.js$/, '.d.ts');
      if (/\.(?:[cm]?js|d\.[cm]?ts)$/.test(target) && fs.existsSync(target)) visit(target);
    }
  }
  for (const entry of entries) visit(entry);
  return visited.size;
}
