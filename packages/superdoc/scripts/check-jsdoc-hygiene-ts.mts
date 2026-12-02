#!/usr/bin/env node
/**
 * SD-673 / type-hygiene-ts: gate for type-bearing JSDoc in `.ts`
 * source under `packages/superdoc/src/`.
 *
 * Policy: TypeScript syntax is the only source of truth for shape on
 * the public contract surface. Type-bearing JSDoc in `.ts` files is
 * documentation-only — TS ignores it — so duplicated type information
 * drifts silently. See `type-hygiene.md` for the full rule.
 *
 * Detection model:
 *
 *   - Positive detection on tag name. Two sets:
 *
 *     ALWAYS_FLAG_TAGS — tag is a violation purely by being present
 *     in a `.ts` file (the tag is a JSDoc-type-system construct that
 *     has a native TS equivalent):
 *       @type, @typedef, @callback, @template, @implements,
 *       @extends, @augments, @enum
 *
 *     FLAG_WHEN_TYPED_TAGS — tag is a violation only when it carries
 *     a type expression (the `{Type}` brace). Prose-only forms are
 *     fine:
 *       @param, @returns, @return, @this
 *
 *   - Every other JSDoc tag is ignored (allows `@deprecated`,
 *     `@example`, `@throws`, `@see`, `@typeParam`, etc.).
 *
 * Strict-zero gate. Every type-bearing JSDoc tag in scope is a
 * violation; the script exits non-zero on any violation. There is no
 * baseline, grandfathering, or --write mode.
 *
 * Scope: see `type-hygiene.md` § Scope. Excludes test files and
 * declaration files.
 */

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import { isObjectRecord } from '../src/helpers/object-guards.ts';

const scriptDir = import.meta.dirname;
const repoRoot = path.resolve(scriptDir, '..', '..', '..');

const POLICY_RELATIVE = 'packages/superdoc/scripts/type-hygiene.md';

const SCAN_ROOTS = ['packages/superdoc/src'];

const EXCLUDED_DIRS = new Set(['node_modules', 'dist', '__mocks__', '__fixtures__', 'dev']);
const EXCLUDED_FILE_SUFFIXES = ['.d.ts', '.test.ts', '.spec.ts', '.test.tsx', '.spec.tsx'];

export const ALWAYS_FLAG_TAGS = new Set([
  'type',
  'typedef',
  'callback',
  'template',
  'implements',
  'extends',
  'augments',
  'enum',
]);

export const FLAG_WHEN_TYPED_TAGS = new Set(['param', 'returns', 'return', 'this']);

export const CLASS_BY_TAG: Record<string, string> = {
  type: 'inline-fake-cast',
  typedef: 'typedef-style',
  callback: 'typedef-style',
  enum: 'typedef-style',
  template: 'declaration-doc-type',
  implements: 'declaration-doc-type',
  extends: 'declaration-doc-type',
  augments: 'declaration-doc-type',
  param: 'declaration-doc-type',
  returns: 'declaration-doc-type',
  return: 'declaration-doc-type',
  this: 'declaration-doc-type',
};

function listTsFiles(rootRel: string): string[] {
  const out: string[] = [];
  const absRoot = path.join(repoRoot, rootRel);
  if (!fs.existsSync(absRoot)) return out;

  const stack = [absRoot];
  for (let dir = stack.pop(); dir !== undefined; dir = stack.pop()) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(abs);
      } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.tsx')) {
        if (EXCLUDED_FILE_SUFFIXES.some((suffix) => entry.name.endsWith(suffix))) continue;
        out.push(path.relative(repoRoot, abs).replace(/\\/g, '/'));
      } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
        if (EXCLUDED_FILE_SUFFIXES.some((suffix) => entry.name.endsWith(suffix))) continue;
        out.push(path.relative(repoRoot, abs).replace(/\\/g, '/'));
      }
    }
  }
  return out;
}

function renderName(nameNode: ts.Node | undefined): string | null {
  if (!nameNode) return null;
  if (ts.isIdentifier(nameNode)) return String(nameNode.escapedText);
  if (ts.isPrivateIdentifier(nameNode)) {
    return nameNode.text;
  }
  if (ts.isStringLiteral(nameNode) || ts.isNumericLiteral(nameNode)) return String(nameNode.text);
  return null;
}

function isTsNode(value: unknown): value is ts.Node {
  return isObjectRecord(value) && typeof value.kind === 'number';
}

function declaredName(node: ts.Node): ts.Node | undefined {
  return 'name' in node && isTsNode(node.name) ? node.name : undefined;
}

function enclosingSymbolName(node: ts.Node): string {
  let n: ts.Node | undefined = node;
  while (n) {
    const name = declaredName(n);
    if (name) {
      const rendered = renderName(name);
      if (rendered) return rendered;
    }
    if (ts.isVariableStatement(n) && n.declarationList && n.declarationList.declarations.length > 0) {
      const d = n.declarationList.declarations[0];
      const rendered = renderName(d.name);
      if (rendered) return rendered;
    }
    if (ts.isVariableDeclaration(n)) {
      const rendered = renderName(n.name);
      if (rendered) return rendered;
    }
    n = n.parent;
  }
  return '<inline>';
}

export interface JsdocViolation {
  file: string;
  line: number;
  tag: string;
  class: string;
  symbol: string;
}

export function findViolations(filePath: string, sourceText: string): JsdocViolation[] {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  const findings: JsdocViolation[] = [];
  const seenPositions = new Set<string>();

  function visit(node: ts.Node): void {
    const tags = ts.getJSDocTags(node);
    if (tags && tags.length > 0) {
      const symbol = enclosingSymbolName(node);
      for (const tag of tags) {
        const name = tag.tagName && tag.tagName.escapedText ? String(tag.tagName.escapedText) : '';
        const violation = classifyTag(name, tag);
        if (!violation) continue;
        const positionKey = `${tag.pos}:${tag.end}:${name}`;
        if (seenPositions.has(positionKey)) continue;
        seenPositions.add(positionKey);
        const { line } = sf.getLineAndCharacterOfPosition(tag.pos);
        findings.push({
          file: filePath,
          line: line + 1,
          tag: name,
          class: violation,
          symbol,
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.tag.localeCompare(b.tag));
  return findings;
}

export function classifyTag(name: string, tag: ts.JSDocTag): string | null {
  if (ALWAYS_FLAG_TAGS.has(name)) {
    return CLASS_BY_TAG[name];
  }
  if (FLAG_WHEN_TYPED_TAGS.has(name)) {
    if ('typeExpression' in tag && tag.typeExpression) return CLASS_BY_TAG[name];
  }
  return null;
}

function main() {
  if (process.argv.includes('--write')) {
    console.error(
      '[jsdoc-hygiene-ts] --write is no longer supported. The gate is\n' +
        'strict zero — every type-bearing JSDoc tag in scope must be\n' +
        'fixed, not grandfathered. See ' +
        POLICY_RELATIVE +
        ' for fix patterns.',
    );
    process.exit(2);
  }

  const files: string[] = [];
  for (const root of SCAN_ROOTS) {
    files.push(...listTsFiles(root));
  }
  files.sort();

  const allViolations: JsdocViolation[] = [];
  for (const rel of files) {
    const abs = path.join(repoRoot, rel);
    const text = fs.readFileSync(abs, 'utf8');
    const violations = findViolations(rel, text);
    allViolations.push(...violations);
  }

  console.log(`[jsdoc-hygiene-ts] type-bearing JSDoc scanner (strict zero)`);
  console.log('========================================================================');
  console.log(`Scope:              ${SCAN_ROOTS.join(', ')} (excludes test files / .d.ts)`);
  console.log(`Files scanned:      ${files.length}`);
  console.log(`Total violations:   ${allViolations.length}`);

  if (allViolations.length > 0) {
    console.log('');
    console.log(`FAIL  ${allViolations.length} type-bearing JSDoc tag(s) in .ts source:`);
    for (const v of allViolations.slice(0, 30)) {
      console.log(`  - ${v.file}:${v.line}  @${v.tag}  on \`${v.symbol}\` [${v.class}]`);
    }
    if (allViolations.length > 30) {
      console.log(`  ... and ${allViolations.length - 30} more.`);
    }
    console.log('');
    console.log(
      'Type-bearing JSDoc is not allowed in .ts source under packages/superdoc/src.\n' +
        'Use TypeScript for shape (signatures, interfaces,\n' +
        '`as Type` casts) and prose-only JSDoc for documentation. Zero allowed — fix\n' +
        'each violation in place. See ' +
        POLICY_RELATIVE +
        ' for the rule and fix patterns.\n',
    );
    process.exit(1);
  }

  console.log('');
  console.log(`OK    zero type-bearing JSDoc in .ts source.`);
}

if (import.meta.main) {
  main();
}
