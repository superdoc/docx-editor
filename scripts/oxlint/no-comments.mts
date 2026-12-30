import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Comment, CreateRule, ESTree, SourceCode } from '@oxlint/plugins';

export const DIRECTIVE =
  /^(?:\/\/\/?|\/\*+)\s*(?:@ts-(?:expect-error|ignore|check|nocheck)\b|[@#]__PURE__|[@#]__NO_SIDE_EFFECTS__|@vitest-environment\b|@vite-ignore\b|@jsxImportSource\b|webpack[A-Z]\w*:|(?:eslint|oxlint)-(?:disable|enable)\b|prettier-ignore\b|<reference\s)/;
export const TICKET_REFERENCE = /^\/\/ SD-\d+: \S.*$/;
export const JSDOC = /^\/\*\*(?!\/)[\s\S]*\*\/$/;
export const REGION_MARKER = /^\/\/ #(?:region [a-z0-9-]{1,32}|endregion)$/;
const REMOVE_COMMENT =
  'Remove this comment. Express the rule in names, types, a lint rule, or a test. For a reason the code cannot express, such as Word, OOXML, or browser behavior, keep one standalone line with a ticket: // SD-1234: Word drops empty runs here, so we keep one.';
const REGION_MARKER_FORM = 'Include region markers // #region <name> and // #endregion may each sit on their own line.';
export const PUBLIC_TYPE_SURFACES: ReadonlySet<string> = new Set([
  'packages/superdoc/src/core/types/index.ts',
  'packages/superdoc/src/public/ui/types.ts',
  'packages/react/src/types.ts',
]);
export const KEPT_TEXT: ReadonlyArray<readonly [string, RegExp]> = [
  [
    'directive',
    /@(?:vitest|jest)-environment\s+[\w-]+|@jsxImportSource\s+\S|(?:^|[\n\r\u2028\u2029])[\s/*]*@ts-(?:ignore|expect-error)\b[^\n\r\u2028\u2029]*\*\/$/,
  ],
  ['license', /@license|@preserve|copyright|SPDX-License/i],
  ['coverage', /\b(?:istanbul|c8|v8)\s+ignore\b/],
  ['source-map', /^\/\/[#@]\s*source(?:Mapping)?URL=/],
  [
    'tool-directive',
    /^(?:\/\/|\/\*+)\s*(?:global\s|eslint-env\b|biome-ignore\b|oxfmt-ignore\b|dprint-ignore\b|@refresh\b|@jsx\b|@jsxFrag\b|@flow\b|webpackIgnore\b|@__\w+__)/,
  ],
  ['deprecated', /@deprecated\b/],
  ['internal', /@internal\b/],
];

const PUBLIC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RULE_NAME = 'superdoc/no-comments';
const LINE_BREAK = /[\n\r]/;
const EXPORTS = new Set(['ExportNamedDeclaration', 'ExportDefaultDeclaration']);
const SCOPE_BOUNDARIES = new Set(['BlockStatement', 'StaticBlock', 'Program']);
const TYPE_DECLARATIONS = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration']);
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const TYPE_MEMBERS = new Set([
  'TSPropertySignature',
  'TSMethodSignature',
  'TSIndexSignature',
  'TSCallSignatureDeclaration',
  'TSConstructSignatureDeclaration',
]);
const PUBLIC_API_MEMBERS = [
  'MethodDefinition',
  'PropertyDefinition',
  'AccessorProperty',
  'TSAbstractMethodDefinition',
  'TSAbstractPropertyDefinition',
  'TSAbstractAccessorProperty',
  'TSPropertySignature',
  'TSMethodSignature',
  'TSIndexSignature',
  'TSCallSignatureDeclaration',
  'TSConstructSignatureDeclaration',
  'TSEnumMember',
  'Property',
] as const;

export interface CommentFacts {
  text: string;
  standalone: boolean;
  documentsDeclaration: boolean;
  inPublicTypeSurface: boolean;
  documentsPublicApi?: boolean;
  publicApiJsdoc?: boolean;
  regionMarkers?: boolean;
  ownLine?: boolean;
}

export interface NoCommentsOptions {
  publicApiJsdoc?: boolean;
  regionMarkers?: boolean;
}

export function keptReason(text: string): string | undefined {
  for (const [reason, pattern] of KEPT_TEXT) if (pattern.test(text)) return reason;
  return undefined;
}

export function isAllowedComment({
  text,
  standalone,
  documentsDeclaration,
  inPublicTypeSurface,
  documentsPublicApi = false,
  publicApiJsdoc = false,
  regionMarkers = false,
  ownLine = false,
}: CommentFacts): boolean {
  if (regionMarkers && ownLine && REGION_MARKER.test(text)) return true;
  if (DIRECTIVE.test(text)) return !text.includes(RULE_NAME);
  if (standalone && TICKET_REFERENCE.test(text)) return true;
  if (keptReason(text) !== undefined) return true;
  if (!JSDOC.test(text)) return false;
  if (inPublicTypeSurface && documentsDeclaration) return true;
  return publicApiJsdoc && documentsPublicApi;
}

export function isPublicTypeSurface(filename: string): boolean {
  return PUBLIC_TYPE_SURFACES.has(path.relative(PUBLIC_ROOT, filename).replaceAll('\\', '/'));
}

function isExportOf(
  parent: ESTree.Node | null,
  node: ESTree.Node,
): parent is ESTree.ExportNamedDeclaration | ESTree.ExportDefaultDeclaration {
  return (
    (parent?.type === 'ExportNamedDeclaration' || parent?.type === 'ExportDefaultDeclaration') &&
    parent.declaration === node
  );
}

function isPublicApi(node: ESTree.Node): boolean {
  let inTypeDeclaration = false;
  for (let current: ESTree.Node | null = node; current !== null; current = current.parent) {
    if (EXPORTS.has(current.type)) return true;
    if (TYPE_DECLARATIONS.has(current.type)) inTypeDeclaration = true;
    if (current.type === 'Program') return inTypeDeclaration;
    if (SCOPE_BOUNDARIES.has(current.type)) return false;
    if (current !== node && FUNCTIONS.has(current.type) && !TYPE_MEMBERS.has(node.type)) return false;
  }
  return false;
}

function hasLineBreakOutside(text: string, from: number, to: number, comments: readonly Comment[]): boolean {
  let cursor = from;
  for (const comment of comments) {
    if (LINE_BREAK.test(text.slice(cursor, comment.start))) return true;
    cursor = comment.end;
  }
  return LINE_BREAK.test(text.slice(cursor, to));
}

function leadingDocComment(sourceCode: SourceCode, node: ESTree.Node): Comment | undefined {
  const target = isExportOf(node.parent, node) ? node.parent : node;
  const comments = sourceCode.getCommentsBefore(target);
  const last = comments.at(-1);
  if (last === undefined) return undefined;
  const previous = sourceCode.getTokenBefore(target);
  if (previous === null) return last;
  return hasLineBreakOutside(sourceCode.text, previous.end, last.start, comments.slice(0, -1)) ? last : undefined;
}

function isStandalone(comments: readonly Comment[], index: number): boolean {
  const comment = comments[index];
  if (comment === undefined) return false;
  const before = comments[index - 1];
  const after = comments[index + 1];
  return (
    (before === undefined || before.loc.end.line < comment.loc.start.line - 1) &&
    (after === undefined || after.loc.start.line > comment.loc.end.line + 1)
  );
}

function isOnOwnLine(text: string, comment: Comment): boolean {
  const lineStart = Math.max(text.lastIndexOf('\n', comment.start - 1), text.lastIndexOf('\r', comment.start - 1)) + 1;
  return text.slice(lineStart, comment.start).trim() === '';
}

function isRegionMarker(text: string, comment: Comment, sourceText: string): boolean {
  return REGION_MARKER.test(text) && isOnOwnLine(sourceText, comment);
}

function readOptions(options: readonly unknown[]): NoCommentsOptions {
  const first = options[0];
  if (typeof first !== 'object' || first === null) return {};
  return {
    publicApiJsdoc: 'publicApiJsdoc' in first && first.publicApiJsdoc === true,
    regionMarkers: 'regionMarkers' in first && first.regionMarkers === true,
  };
}

export const noComments = {
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: { publicApiJsdoc: { type: 'boolean' }, regionMarkers: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const { sourceCode } = context;
    const { publicApiJsdoc = false, regionMarkers = false } = readOptions(context.options);
    const inPublicTypeSurface = isPublicTypeSurface(context.filename);
    const documenting = new Set<number>();
    const documentingPublicApi = new Set<number>();
    const noteDocComment = (node: ESTree.Node): void => {
      const comment = leadingDocComment(sourceCode, node);
      if (comment !== undefined) documenting.add(comment.start);
    };
    const notePublicApiDocComment = (node: ESTree.Node): void => {
      if (!publicApiJsdoc || !isPublicApi(node)) return;
      const comment = leadingDocComment(sourceCode, node);
      if (comment !== undefined) documentingPublicApi.add(comment.start);
    };
    const publicApiVisitors = Object.fromEntries(PUBLIC_API_MEMBERS.map((type) => [type, notePublicApiDocComment]));
    return {
      ...publicApiVisitors,
      ExportNamedDeclaration: notePublicApiDocComment,
      ExportDefaultDeclaration: notePublicApiDocComment,
      TSInterfaceDeclaration: (node: ESTree.TSInterfaceDeclaration) => {
        noteDocComment(node);
        notePublicApiDocComment(node);
      },
      TSTypeAliasDeclaration: (node: ESTree.TSTypeAliasDeclaration) => {
        noteDocComment(node);
        notePublicApiDocComment(node);
      },
      TSPropertySignature: (node: ESTree.TSPropertySignature) => {
        noteDocComment(node);
        notePublicApiDocComment(node);
      },
      TSMethodSignature: (node: ESTree.TSMethodSignature) => {
        noteDocComment(node);
        notePublicApiDocComment(node);
      },
      TSIndexSignature: (node: ESTree.TSIndexSignature) => {
        noteDocComment(node);
        notePublicApiDocComment(node);
      },
      'Program:exit'() {
        const comments = sourceCode.getAllComments().filter((comment) => comment.type !== 'Shebang');
        comments.forEach((comment, index) => {
          const text = sourceCode.text.slice(comment.start, comment.end);
          const facts: CommentFacts = {
            text,
            standalone: isStandalone(comments, index),
            documentsDeclaration: documenting.has(comment.start),
            inPublicTypeSurface,
            documentsPublicApi: documentingPublicApi.has(comment.start),
            publicApiJsdoc,
            regionMarkers,
            ownLine: regionMarkers && isRegionMarker(text, comment, sourceCode.text),
          };
          if (!isAllowedComment(facts)) {
            context.report({
              loc: comment.loc,
              message: regionMarkers ? `${REMOVE_COMMENT} ${REGION_MARKER_FORM}` : REMOVE_COMMENT,
            });
          }
        });
      },
    };
  },
} satisfies CreateRule;
