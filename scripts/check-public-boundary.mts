#!/usr/bin/env node

import * as nodeFs from 'node:fs';
const { existsSync, readFileSync, readlinkSync } = nodeFs;
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

type CommentGrammar = {
  readonly lines?: readonly string[];
  readonly blocks?: readonly (readonly [string, string])[];
  readonly hashNeedsBoundary?: boolean;
  readonly hashNeedsBoundaryInRecipes?: boolean;
};

type CallContext = { readonly openParens: readonly number[]; readonly inComment: boolean };

type Callee = { readonly name: string; readonly receiver: string; readonly start: number };

type CwdAnchor = { readonly cwdRelative: boolean; readonly prefix?: string | undefined; readonly isData?: boolean };

type PathCandidate = {
  readonly candidate: string;
  readonly offset: number;
  readonly machineRooted?: boolean;
  readonly composed?: boolean;
};

type Finding = {
  readonly file: string;
  readonly line: number;
  readonly candidate: string;
  readonly existsLocally: boolean;
  readonly text: string;
};

type HeredocRange = { readonly start: number; readonly end: number; readonly expands: boolean };

type PendingHeredoc = {
  readonly delimiter: string;
  readonly strip: boolean;
  readonly expands: boolean;
  readonly isData: boolean;
  bodyStart: number;
};

type TemplateState = { readonly mode: string; readonly quoteWidth: number; readonly stringInterpolates: boolean };

const COLOCATED_TEST_IN_ANY_LANGUAGE = /\.(?:test|spec)\.[A-Za-z0-9]+$/;

const PUBLIC_CLONE_SURFACES = [
  /(?:^|\/)__tests__\//,
  /(?:^|\/)tests?\//,
  /(?:^|\/)fixtures?\//,
  COLOCATED_TEST_IN_ANY_LANGUAGE,
  /(?:^|\/)examples\//,
];

function isInPublicCloneSurface(file: string) {
  return PUBLIC_CLONE_SURFACES.some((pattern) => pattern.test(file));
}

const SCANNED_EXTENSIONS = new Set([
  '.cjs',
  '.code-workspace',
  '.cts',
  '.css',
  '.html',
  '.js',
  '.json',
  '.jsx',
  '.md',
  '.mdx',
  '.mjs',
  '.mts',
  '.php',
  '.py',
  '.sh',
  '.svg',
  '.ts',
  '.tsx',
  '.txt',
  '.vue',
  '.xml',
  '.yaml',
  '.yml',
]);

function basenameOf(file: string) {
  return file.slice(file.lastIndexOf('/') + 1);
}

function extensionAfterNonLeadingDot(basename: string) {
  const dot = basename.lastIndexOf('.');
  return dot > 0 ? basename.slice(dot) : '';
}

function shebangLineOf(contents: string | undefined) {
  if (!contents?.startsWith('#!')) return undefined;
  return contents.slice(0, contents.indexOf('\n') + 1 || contents.length);
}

const JS_COMMENTS: CommentGrammar = { lines: ['//'], blocks: [['/*', '*/']] };
const HASH_COMMENTS: CommentGrammar = { lines: ['#'] };
const BOUNDED_HASH_COMMENTS: CommentGrammar = { lines: ['#'], hashNeedsBoundary: true };
const SGML_COMMENTS: CommentGrammar = { blocks: [['<!--', '-->']] };
const CSS_COMMENTS: CommentGrammar = { blocks: [['/*', '*/']] };
const VUE_SCRIPT_AND_TEMPLATE_COMMENTS: CommentGrammar = {
  lines: ['//'],
  blocks: [
    ['/*', '*/'],
    ['<!--', '-->'],
  ],
};
const PHP_COMMENTS: CommentGrammar = { lines: ['//', '#'], blocks: [['/*', '*/']] };
const MAKE_COMMENTS_WITH_SHELL_RECIPES: CommentGrammar = { lines: ['#'], hashNeedsBoundaryInRecipes: true };

const COMMENT_GRAMMARS = new Map<string, CommentGrammar>([
  ['.cjs', JS_COMMENTS],
  ['.cts', JS_COMMENTS],
  ['.css', CSS_COMMENTS],
  ['.js', JS_COMMENTS],
  ['.jsx', JS_COMMENTS],
  ['.mjs', JS_COMMENTS],
  ['.mts', JS_COMMENTS],
  ['.ts', JS_COMMENTS],
  ['.tsx', JS_COMMENTS],
  ['.vue', VUE_SCRIPT_AND_TEMPLATE_COMMENTS],
  ['.php', PHP_COMMENTS],
  ['.py', HASH_COMMENTS],
  ['.sh', BOUNDED_HASH_COMMENTS],
  ['.yaml', BOUNDED_HASH_COMMENTS],
  ['.yml', BOUNDED_HASH_COMMENTS],
  ['.html', SGML_COMMENTS],
  ['.svg', SGML_COMMENTS],
  ['.xml', SGML_COMMENTS],
]);

const BASENAME_COMMENT_GRAMMARS = new Map<string, CommentGrammar>([
  ['Dockerfile', HASH_COMMENTS],
  ['Containerfile', HASH_COMMENTS],
  ['Makefile', MAKE_COMMENTS_WITH_SHELL_RECIPES],
  ['Justfile', MAKE_COMMENTS_WITH_SHELL_RECIPES],
  ['Procfile', HASH_COMMENTS],
]);

const ROUTE_REGISTERING_CALLEES = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all', 'use']);

const ROUTER_RECEIVERS = new Set(['app', 'router', 'server', 'api', 'fastify', 'express']);

const BROWSER_GLOBAL_RECEIVERS = new Set(['globalThis', 'window', 'self']);

function isFileUrl(text: string, offset: number) {
  return text.slice(Math.max(0, offset - 8), offset).endsWith('file://');
}

function isFirstArgumentOf(text: string, paren: number, offset: number) {
  return (
    text
      .slice(paren + 1, offset)
      .replace(/['"`]\s*$/, '')
      .trim() === ''
  );
}

function lastSegmentOf(receiver: string) {
  return receiver.slice(receiver.lastIndexOf('.') + 1);
}

const URL_ARGUMENT_CALLEES = new Set(['fetch']);

function isBrowserFetchCall({ name, receiver }: Callee) {
  return URL_ARGUMENT_CALLEES.has(name) && (receiver === '' || BROWSER_GLOBAL_RECEIVERS.has(lastSegmentOf(receiver)));
}

function isUrlArgument(text: string, context: CallContext | undefined, offset: number) {
  const paren = context?.openParens?.at(-1);
  if (paren === undefined) return false;
  return isBrowserFetchCall(calleeBefore(text, paren)) && isFirstArgumentOf(text, paren, offset);
}

const HTTP_ORIGIN_LITERAL = /^(['"`])https?:\/\//i;

function isOriginRelativeUrl(text: string, context: CallContext | undefined, offset: number) {
  const paren = context?.openParens?.at(-1);
  if (paren === undefined) return false;
  if (calleeBefore(text, paren).name !== 'URL') return false;
  if (!isFirstArgumentOf(text, paren, offset)) return false;
  return HTTP_ORIGIN_LITERAL.test(currentArgument(completeArgumentList(text, paren)).trim());
}

function isRouterRegistration({ name, receiver }: Callee) {
  return ROUTER_RECEIVERS.has(lastSegmentOf(receiver)) && ROUTE_REGISTERING_CALLEES.has(name);
}

function isRouteLiteral(text: string, context: CallContext | undefined, offset: number) {
  const paren = context?.openParens?.at(-1);
  if (paren === undefined) return false;
  return isRouterRegistration(calleeBefore(text, paren)) && isFirstArgumentOf(text, paren, offset);
}

const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'srcset', 'poster', 'data', 'formaction', 'cite', 'ping']);

const OPEN_QUOTED_ATTRIBUTE_VALUE = /([A-Za-z][A-Za-z0-9-]*)\s*=\s*(?:"[^"]*|'[^']*)$/;
const ATTRIBUTE_NAME_BEFORE_VALUE = /([A-Za-z][A-Za-z0-9-]*)\s*=\s*['"]?\s*$/;

function isUrlAttributeName(name: string | undefined) {
  return name !== undefined && URL_ATTRIBUTES.has(name.toLowerCase());
}

function isUrlAttributeValue(text: string, offset: number) {
  if (!isInsideTag(text, offset)) return false;
  const tagPrefix = text.slice(text.lastIndexOf('<', offset), offset);
  const valuePrefix = text.slice(Math.max(0, offset - 32), offset);
  return (
    isUrlAttributeName(OPEN_QUOTED_ATTRIBUTE_VALUE.exec(tagPrefix)?.[1]) ||
    isUrlAttributeName(ATTRIBUTE_NAME_BEFORE_VALUE.exec(valuePrefix)?.[1])
  );
}

const STYLESHEET_HOST_LANGUAGES = new Set(['.html', '.svg', '.vue']);

function isCssUrlValue(text: string, offset: number, language: string) {
  const isStylesheet = language === '.css';
  if (!isStylesheet && !STYLESHEET_HOST_LANGUAGES.has(language)) return false;
  if (!/\burl\(\s*['"]?\s*$/i.test(text.slice(Math.max(0, offset - 16), offset))) return false;
  return isStylesheet || isInStyleElement(text, offset) || isStyleAttributeValue(text, offset);
}

const STYLE_ELEMENT_NAME_END = /^<style[\s/>]/;

function isInStyleElement(text: string, offset: number) {
  const open = text.lastIndexOf('<style', offset);
  if (open === -1 || !STYLE_ELEMENT_NAME_END.test(text.slice(open, open + 7))) return false;
  const tagEnd = text.indexOf('>', open);
  if (tagEnd === -1 || tagEnd >= offset) return false;
  const close = text.indexOf('</style', tagEnd);
  return close === -1 || close > offset;
}

function isStyleAttributeValue(text: string, offset: number) {
  if (!isInsideTag(text, offset)) return false;
  const tagPrefix = text.slice(text.lastIndexOf('<', offset), offset);
  return OPEN_QUOTED_ATTRIBUTE_VALUE.exec(tagPrefix)?.[1].toLowerCase() === 'style';
}

const TAG_NAME_AFTER_LESS_THAN = /^<\/?[A-Za-z][A-Za-z0-9:._-]*[\s/>]/;

function isInsideTag(text: string, offset: number) {
  const open = text.lastIndexOf('<', offset);
  if (open === -1 || open < text.lastIndexOf('>', offset)) return false;
  return TAG_NAME_AFTER_LESS_THAN.test(text.slice(open, open + 40));
}

function isUrlRatherThanPath(text: string, context: CallContext | undefined, offset: number, language: string) {
  if (isFileUrl(text, offset)) return false;
  return (
    isRouteLiteral(text, context, offset) ||
    isUrlAttributeValue(text, offset) ||
    isCssUrlValue(text, offset, language) ||
    isUrlArgument(text, context, offset) ||
    isOriginRelativeUrl(text, context, offset)
  );
}

const SHELL_SHEBANG = /\b(?:ba|z|k|da)?sh\b/;

const SHEBANG_GRAMMARS: readonly (readonly [RegExp, string])[] = [
  [/\b(?:php)\b/, '.php'],
  [SHELL_SHEBANG, '.sh'],
  [/\bpython[\d.]*\b/, '.py'],
  [/\b(?:node|bun|deno)\b/, '.js'],
];

function shebangLanguageOf(contents: string | undefined) {
  const shebang = shebangLineOf(contents);
  if (shebang === undefined) return undefined;
  return SHEBANG_GRAMMARS.find(([pattern]) => pattern.test(shebang))?.[1];
}

function languageExtensionFor(file: string, contents: string) {
  const extension = extensionAfterNonLeadingDot(basenameOf(file));
  if (extension !== '') return extension;
  return shebangLanguageOf(contents) ?? '';
}

const ENVIRONMENT_TEMPLATE = /^\.env(?:\.[A-Za-z0-9_-]+)*$/;

function commentGrammarFor(file: string, contents: string) {
  const basename = basenameOf(file);
  if (ENVIRONMENT_TEMPLATE.test(basename)) return BOUNDED_HASH_COMMENTS;
  const extension = extensionAfterNonLeadingDot(basename);
  if (extension !== '') return COMMENT_GRAMMARS.get(extension);
  const named = BASENAME_COMMENT_GRAMMARS.get(basename);
  if (named) return named;
  const language = shebangLanguageOf(contents);
  return language === undefined ? undefined : COMMENT_GRAMMARS.get(language);
}

const EXEMPT_PATHS = new Map([
  [
    'scripts/__tests__/docx-privacy.test.mts',
    {
      reason: 'embeds Windows template and hyperlink paths on purpose, to assert the privacy gate reports them',
      allow: /^[A-Za-z]:[\\/]{1,2}/,
    },
  ],
  [
    'apps/cli/scripts/__tests__/pinned-embedded-binaries.test.ts',
    {
      reason:
        'embeds build-machine paths on purpose, to assert the artifact audit accepts the pinned binary and rejects a planted path',
      allow: /^\/Users\/(?:runner|example)\//,
    },
  ],
  [
    'scripts/__tests__/check-public-boundary.test.mts',
    {
      reason: "this guard's own fixtures, which embed escaping paths on purpose to prove it fails on them",
      allow: /^(?:\.{0,2}[/\\]?(?:[A-Za-z0-9_.-]+[/\\])*\.\.(?:[/\\]|$)|\/home\/)/,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/v2-preset-compat.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /(?:^|\/)v2\/headless\/dist\//,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/tracked-only-policy.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /(?:^|\/)v2\/headless\/dist\//,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/contextual-formatting.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /(?:^|\/)v2\/headless\/dist\//,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/replace-granularity.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /(?:^|\/)v2\/headless\/dist\//,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/style-table.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /(?:^|\/)v2\/headless\/dist\//,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/full-preset-anchor-occurrence.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /^(?:\.\.\/){7}v2\/headless\/dist\/index\.js$/,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/full-preset-compare.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /^(?:\.\.\/){7}v2\/headless\/dist\/index\.js$/,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/full-preset-heading-adoption.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /^(?:\.\.\/){7}v2\/headless\/dist\/index\.js$/,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/full-preset-style-replace.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /^(?:\.\.\/){7}v2\/headless\/dist\/index\.js$/,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/agent-line-breaks.integration.test.ts',
    {
      reason: 'integration test against the native engine build the SDK ships; runs only where that build exists',
      allow: /^(?:\.\.\/){7}v2\/dist-native\/runtime\/native-runtime\.js$/,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/core-agent-receipts.integration.test.ts',
    {
      reason: 'integration test against the native engine build the SDK ships; runs only where that build exists',
      allow: /^(?:\.\.\/){7}v2\/dist-native\/runtime\/native-runtime\.js$/,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/full-preset-tracked-policy.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /^(?:\.\.\/){7}v2\/headless\/dist\/index\.js$/,
    },
  ],
  [
    'packages/sdk/langs/node/src/__tests__/full-preset-whole-body-font.integration.test.ts',
    {
      reason: 'integration test against the private engine build; skipped when absent',
      allow: /^(?:\.\.\/){7}v2\/headless\/dist\/index\.js$/,
    },
  ],
  [
    'apps/cli/src/__tests__/lib/collaboration/v2-error-mapping.test.ts',
    {
      reason: 'asserts the private engine diagnostics contract (one engine: the native runtime build)',
      allow: /^(?:\.\.\/){7}v2\/dist-native\/runtime\/native-runtime\.js$/,
    },
  ],
  [
    'apps/cli/src/__tests__/runtime-v2-open-lifecycle.test.ts',
    {
      reason: 'exercises the private engine runtime lifecycle (one engine: the native runtime build)',
      allow: /^(?:\.\.\/){5}v2\/dist-native\/runtime\/native-runtime\.js$/,
    },
  ],
  [
    'apps/cli/src/__tests__/runtime-typed-collaboration.test.ts',
    {
      reason: 'exercises typed collaborative open through the private native runtime build',
      allow: /^(?:\.\.\/){5}v2\/dist-native\/runtime\/native-runtime\.js$/,
    },
  ],
  [
    'apps/cli/src/__tests__/typed-collaborative-close-a3c.test.ts',
    {
      reason: 'asserts typed collaborative close against the private native runtime build and its engine host type',
      allow: /^(?:\.\.\/){5}v2\/(?:dist-native\/runtime\/native-runtime|src\/document-engine)\.js$/,
    },
  ],
  [
    'apps/cli/src/__tests__/runtime-typed-remote-change.test.ts',
    {
      reason: 'seeds a private collaboration room (bootstrap helpers) to assert the typed remote-change event',
      allow: /^(?:\.\.\/){5}v2\/collaboration-v2\/src\/(?:manifest\/bootstrap|setup\/bootstrap-docx)$/,
    },
  ],
  [
    'apps/cli/scripts/__tests__/cli-version-build.test.ts',
    {
      reason: 'pins the native CLI compile to the private engine canvas version and its built (dist-native) inputs',
      allow: /^(?:\.\.\/){5}v2\/(?:package\.json)?$/,
    },
  ],
  [
    'scripts/__tests__/check-repo-structure.test.mjs',
    { reason: 'fixture asserts the workspace-escape rule itself fires', allow: /(?:^|\/)v2(?:\/|$)/ },
  ],
  [
    'scripts/__tests__/publish-fonts-baseline.test.mts',
    {
      reason: 'asserts release scoping against the private engine tree, and uses a fake home path as a fixture',
      allow: /(?:(?:^|\/)v2(?:\/|$)|^\/(?:Users\/someone|home\/runner)\/|^[A-Za-z]:[\\/])/,
    },
  ],
  [
    'scripts/__tests__/audit-publish-artifact.test.mts',
    {
      reason:
        'embeds fake leaked absolute paths on purpose — a synthetic project path plus real-world CI ' +
        'build roots — to assert the publish audit reports them',
      allow: /^\/Users\/(?:example|runner|administrator)\//,
    },
  ],
  [
    'packages/superdoc/scripts/ensure-types.test.ts',
    {
      reason:
        'seeds emitted declarations into a temporary dist root; their shared/common specifiers resolve inside ' +
        'that root, which is what ensure-types rewrites',
      allow: /^(?:\.\.\/){4,5}shared\/common(?:\/[a-z-]+\.js)?$/,
    },
  ],
]);

const ABSOLUTE_PATH_PATTERN =
  /(?:^|[\s'"`([=,:/])((?:\/(?:home|Users)\/[^\s'"`)\],;]+|[A-Za-z]:[\\/]{1,2}[A-Za-z0-9_.-]{2,}[^\s'"`)\],;]*))/g;

const RELATIVE_PATH_PATTERN = /(?:^|[[\s'"`(=,:])((?:\.{1,2}[/\\]|[A-Za-z0-9_@.-]+[/\\])*\.\.[/\\][^\s'"`)\],;]*)/g;

const COMPOSED_TRAVERSAL_PATTERN = /((?:['"`]\.\.['"`]\s*,\s*)*['"`]\.\.['"`](?:\s*,\s*['"`][^'"`]*['"`])?)/g;

const PATH_COMPOSING_CALLEES = new Set(['join', 'normalize', 'resolve']);

function joinComposedTraversal(fragment: string) {
  return [...fragment.matchAll(/['"`]([^'"`]*)['"`]/g)]
    .map((match) => match[1])
    .filter(Boolean)
    .join('/');
}

const FD_FIRST_ARGUMENT = new Set([
  'close',
  'closeSync',
  'fchmod',
  'fchmodSync',
  'fchown',
  'fchownSync',
  'fdatasync',
  'fdatasyncSync',
  'fstat',
  'fstatSync',
  'fsync',
  'fsyncSync',
  'ftruncate',
  'ftruncateSync',
  'futimes',
  'futimesSync',
  'read',
  'readSync',
  'readv',
  'readvSync',
  'write',
  'writeSync',
  'writev',
  'writevSync',
]);

const CLASS_EXPORT_NAME = /^[A-Z]/;

function isPathTakingFsExport([name, value]: [string, unknown]) {
  return typeof value === 'function' && !CLASS_EXPORT_NAME.test(name) && !FD_FIRST_ARGUMENT.has(name);
}

const NODE_PATH_COMPOSERS = ['join', 'resolve'];

const PATH_BUILTINS_SHARED_BY_PYTHON_AND_NODE = ['Path', 'open'];

const CWD_ANCHORED_CALLEES = new Set([
  ...Object.entries(nodeFs)
    .filter(isPathTakingFsExport)
    .map(([name]) => name),
  ...NODE_PATH_COMPOSERS,
  ...PATH_BUILTINS_SHARED_BY_PYTHON_AND_NODE,
]);

const PYTHON_OS_AND_SHUTIL_CALLEES = [
  'chdir',
  'copy',
  'copy2',
  'copyfile',
  'copytree',
  'getsize',
  'isdir',
  'isfile',
  'listdir',
  'makedirs',
  'move',
  'remove',
  'replace',
  'removedirs',
  'rmtree',
  'walk',
];

const PYTHON_CWD_RESOLVING_CALLEES = ['abspath', 'realpath', 'expanduser'];

const PHP_FILESYSTEM_FUNCTIONS = [
  'file_get_contents',
  'file_put_contents',
  'chdir',
  'fopen',
  'file_exists',
  'is_dir',
  'is_file',
  'is_readable',
  'is_writable',
  'is_link',
  'scandir',
  'glob',
  'unlink',
  'mkdir',
  'rmdir',
  'realpath',
  'readfile',
  'file',
  'parse_ini_file',
  'copy',
  'rename',
  'touch',
];

const PHP_ALGORITHM_FIRST_FILE_FUNCTIONS = ['hash_file', 'hash_hmac_file'];

const PHP_DIGEST_AND_STAT_FUNCTIONS = [
  'md5_file',
  'sha1_file',
  'filemtime',
  'fileatime',
  'filectime',
  'filetype',
  'fileperms',
  'fileowner',
  'filegroup',
  'fileinode',
  'filesize',
  'is_executable',
  'disk_free_space',
  'disk_total_space',
];

const PHP_SPL_FILE_CLASSES = [
  'SplFileObject',
  'SplFileInfo',
  'DirectoryIterator',
  'RecursiveDirectoryIterator',
  'FilesystemIterator',
  'GlobIterator',
];

const LANGUAGE_CWD_ANCHORED_CALLEES = new Map([
  ['.py', new Set([...PYTHON_OS_AND_SHUTIL_CALLEES, ...PYTHON_CWD_RESOLVING_CALLEES])],
  [
    '.php',
    new Set([
      ...PHP_FILESYSTEM_FUNCTIONS,
      ...PHP_ALGORITHM_FIRST_FILE_FUNCTIONS,
      ...PHP_DIGEST_AND_STAT_FUNCTIONS,
      ...PHP_SPL_FILE_CLASSES,
    ]),
  ],
]);

function listTrackedFiles() {
  return execFileSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT, maxBuffer: 64 * 1024 * 1024 })
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
}

const SCANNED_BASENAMES = new Set(BASENAME_COMMENT_GRAMMARS.keys());

function isScannedByName(basename: string) {
  return (
    SCANNED_EXTENSIONS.has(extensionAfterNonLeadingDot(basename)) ||
    SCANNED_BASENAMES.has(basename) ||
    ENVIRONMENT_TEMPLATE.test(basename)
  );
}

function isExtensionlessScript(basename: string, contents: string | undefined) {
  return extensionAfterNonLeadingDot(basename) === '' && shebangLineOf(contents) !== undefined;
}

function isScanned(file: string, contents?: string) {
  const basename = basenameOf(file);
  if (!isScannedByName(basename) && !isExtensionlessScript(basename, contents)) return false;
  return isInPublicCloneSurface(file);
}

const RUNNER_WORKING_DIRECTORIES: readonly (readonly [string, string | readonly string[]])[] = [
  ['packages/superdoc/tests/cdn-smoke/', 'packages/superdoc/tests/cdn-smoke'],
  ['apps/mcp/', 'apps/mcp'],
  ['apps/cli/', 'apps/cli'],
  ['packages/sdk/scripts/', 'packages/sdk'],
  ['packages/document-api/', 'packages/document-api'],
  ['packages/layout-engine/layout-engine/', 'packages/layout-engine/layout-engine'],
  ['packages/layout-engine/style-engine/', 'packages/layout-engine/style-engine'],
  ['packages/layout-engine/geometry-utils/', 'packages/layout-engine/geometry-utils'],
  ['packages/word-layout/', 'packages/word-layout'],
  ['shared/common/', 'shared/common'],
  ['shared/font-utils/', 'shared/font-utils'],
  ['shared/url-validation/', 'shared/url-validation'],
  ['packages/react/', 'packages/react'],
  ['packages/layout-engine/tests/', ['packages/layout-engine/tests', '.']],
  ['apps/docs/', 'apps/docs'],
  ['apps/vscode-ext/', ['apps/vscode-ext', '.']],
  ['tests/document-api-smoke/', 'tests/document-api-smoke'],
];

function describeCallContexts(
  text: string,
  offsets: readonly number[],
  { grammar, language }: { grammar?: CommentGrammar | undefined; language?: string } = {},
) {
  const wanted = new Set(offsets);
  const contexts = new Map<number, CallContext>();
  const open: number[] = [];
  const templates: TemplateState[] = [];
  const braces: number[] = [];
  let mode = 'code';
  let quoteWidth = 1;
  let stringInterpolates = false;
  let blockClose: string | null = null;
  let inMakeRecipe = text[0] === '\t';
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (char === '\n') inMakeRecipe = text[i + 1] === '\t';
    if (wanted.has(i)) {
      contexts.set(i, {
        openParens: [...open],
        inComment: mode === 'line-comment' || mode === 'block-comment',
      });
    }
    if (mode === 'line-comment') {
      if (char === '\n') mode = 'code';
      i += 1;
      continue;
    }
    if (mode === 'block-comment') {
      if (blockClose !== null && text.startsWith(blockClose, i)) {
        mode = 'code';
        i += blockClose.length;
        blockClose = null;
        continue;
      }
      i += 1;
      continue;
    }
    if (mode !== 'code') {
      if (char === '\\') {
        i += 2;
        continue;
      }
      const startsJavaScriptInterpolation = mode === '`' && char === '$' && text[i + 1] === '{';
      if (language === '.py' && stringInterpolates && char === '{' && text[i + 1] === '{') {
        i += 2;
        continue;
      }
      const startsPythonInterpolation = language === '.py' && stringInterpolates && char === '{' && text[i + 1] !== '{';
      if (startsJavaScriptInterpolation || startsPythonInterpolation) {
        templates.push({ mode, quoteWidth, stringInterpolates });
        mode = 'code';
        stringInterpolates = false;
        braces.push(0);
        i += startsJavaScriptInterpolation ? 2 : 1;
        continue;
      }
      if (text.startsWith(mode.repeat(quoteWidth), i)) {
        mode = 'code';
        i += quoteWidth;
        quoteWidth = 1;
        stringInterpolates = false;
        continue;
      }
      i += 1;
      continue;
    }
    if (braces.length > 0 && char === '{') {
      braces[braces.length - 1] += 1;
      i += 1;
      continue;
    }
    if (braces.length > 0 && char === '}') {
      if (braces[braces.length - 1] === 0) {
        braces.pop();
        const restored = templates.pop();
        if (restored) {
          mode = restored.mode;
          quoteWidth = restored.quoteWidth;
          stringInterpolates = restored.stringInterpolates;
        }
      } else {
        braces[braces.length - 1] -= 1;
      }
      i += 1;
      continue;
    }
    const lineOpener = grammar?.lines?.find((opener) => text.startsWith(opener, i));
    const needsBoundary = grammar?.hashNeedsBoundary || (grammar?.hashNeedsBoundaryInRecipes && inMakeRecipe);
    const commentOpensHere = lineOpener !== '#' || !needsBoundary || i === 0 || /[\s;&|(]/.test(text[i - 1]);
    if (lineOpener && commentOpensHere) {
      mode = 'line-comment';
      i += lineOpener.length;
      continue;
    }
    const block = grammar?.blocks?.find(([opener]) => text.startsWith(opener, i));
    if (block) {
      mode = 'block-comment';
      blockClose = block[1];
      i += block[0].length;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      mode = char;
      quoteWidth = language === '.py' && text.startsWith(char.repeat(3), i) ? 3 : 1;
      const prefix = text.slice(Math.max(0, i - 3), i);
      stringInterpolates = language === '.py' && /(?:^|[^A-Za-z0-9_])(?:f|fr|rf)$/i.test(prefix);
      i += quoteWidth;
      continue;
    }
    if (char === '(') open.push(i);
    else if (char === ')') open.pop();
    i += 1;
  }
  return contexts;
}

const INDEPENDENT_PATH_ARGUMENTS = new Set([
  'copyFile',
  'copyFileSync',
  'cp',
  'cpSync',
  'link',
  'linkSync',
  'rename',
  'renameSync',
  'symlink',
  'symlinkSync',
  'copy',
  'copy2',
  'copyfile',
  'copytree',
  'move',
  'replace',
]);

const PYTHON_PATH_ARGUMENT_NAMES = new Set(['file', 'path', 'src', 'dst']);

const DATA_AFTER_PATH_CALLEES = new Set([
  'writeFile',
  'writeFileSync',
  'appendFile',
  'appendFileSync',
  'file_put_contents',
]);

const STATIC_COMPUTED_MEMBER = /\[\s*(['"`])([A-Za-z0-9_$]+)\1\s*\]$/;

function calleeBefore(text: string, parenIndex: number): Callee {
  let end = parenIndex;
  while (end > 0 && /\s/.test(text[end - 1])) end -= 1;
  if (text.slice(end - 2, end) === '?.') {
    end -= 2;
    while (end > 0 && /\s/.test(text[end - 1])) end -= 1;
  }
  const computed = STATIC_COMPUTED_MEMBER.exec(text.slice(0, end));
  if (computed) {
    const receiverEnd = end - computed[0].length;
    let receiverStart = receiverEnd;
    while (receiverStart > 0 && /[A-Za-z0-9_$.]/.test(text[receiverStart - 1])) receiverStart -= 1;
    return { name: computed[2], receiver: text.slice(receiverStart, receiverEnd), start: receiverStart };
  }
  let start = end;
  while (start > 0 && /[A-Za-z0-9_$.]/.test(text[start - 1])) start -= 1;
  const qualified = text.slice(start, end);
  const dot = qualified.lastIndexOf('.');
  return { name: qualified.slice(dot + 1), receiver: dot === -1 ? '' : qualified.slice(0, dot), start };
}

const PASS_THROUGH_PATH_CALLEES = new Set(['dirname', 'normalize', 'toNamespacedPath']);

const PATH_DISCARDING_CALLEES = new Set(['basename', 'stem']);

function enclosingCall(text: string, context: CallContext, offset: number) {
  const parens = context.openParens;
  let argumentEnd = offset;
  for (let i = parens.length - 1; i >= 0; i -= 1) {
    const { name, start } = calleeBefore(text, parens[i]);
    if (i === 0 || !PASS_THROUGH_PATH_CALLEES.has(name)) return { openParen: parens[i], argumentEnd };
    argumentEnd = start;
  }
  return { openParen: -1, argumentEnd };
}

function composesPath(text: string, context: CallContext | undefined) {
  const paren = context?.openParens?.at(-1);
  if (paren === undefined) return false;
  if (isArrayJoin(text, paren)) return false;
  return PATH_COMPOSING_CALLEES.has(calleeBefore(text, paren).name);
}

const PATH_NAME_PROPERTY_AFTER_LITERAL = /^['"`]\s*\)\s*\.\s*name\b/;

function discardsLeadingSegments(text: string, context: CallContext | undefined, offset: number, candidate: string) {
  const paren = context?.openParens?.at(-1);
  if (paren !== undefined && PATH_DISCARDING_CALLEES.has(calleeBefore(text, paren).name)) return true;
  return PATH_NAME_PROPERTY_AFTER_LITERAL.test(text.slice(offset + candidate.length));
}

const MODULE_RELATIVE_RECEIVERS = new Set(['require', 'import.meta', 'Promise']);

const CHILD_PROCESS_CALLEES = new Set(['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork']);

const ARGV_CHILD_PROCESS_CALLEES = new Set(['execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork']);

const OUTPUT_ONLY_PROGRAMS = /^(['"`])(?:echo|printf)\1$/;

const SHELL_OPTION = /\bshell\s*:/;

function firstArgument(argumentList: string) {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < argumentList.length; i += 1) {
    const char = argumentList[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '(' || char === '[' || char === '{') depth += 1;
    else if (char === ')' || char === ']' || char === '}') depth -= 1;
    else if (char === ',' && depth === 0) return argumentList.slice(0, i);
  }
  return argumentList;
}

const NON_FILESYSTEM_RECEIVERS = new Map([
  ['window', new Set(['open'])],
  ['globalThis', new Set(['open'])],
  ['self', new Set(['open'])],
]);

const FILESYSTEM_RECEIVER_CALLEES = new Map([['Bun', new Set(['file', 'write'])]]);

const DATA_AFTER_PATH_RECEIVER_CALLEES = new Map([['Bun', new Set(['write'])]]);

const FS_MODULE_RECEIVERS = new Set(['fs', 'fsp', 'fsPromises', 'promises', 'nodeFs']);

const HANDLE_DATA_METHODS = new Set(['writeFile', 'appendFile']);

const HANDLE_WRITE_OPTIONS =
  /^(?:\{[\s\S]*\}$|(['"`])(?:utf-?8|ascii|base64url|base64|binary|hex|latin1|ucs-?2|utf-?16le)\1$)/i;

function isHandleDataArgument(text: string, openParen: number, name: string, receiver: string) {
  if (!HANDLE_DATA_METHODS.has(name)) return false;
  if (receiver === '' || FS_MODULE_RECEIVERS.has(lastSegmentOf(receiver))) return false;
  const argumentList = completeArgumentList(text, openParen);
  const following = argumentPosition(argumentList);
  if (following === 0) return true;
  if (following > 1) return false;
  return HANDLE_WRITE_OPTIONS.test(currentArgument(argumentList).trim());
}

const LANGUAGE_PATH_ARGUMENT_POSITION = new Map([
  [
    '.php',
    new Map([
      ['hash_file', 1],
      ['hash_hmac_file', 1],
    ]),
  ],
]);

function argumentPosition(precedingArguments: string) {
  let depth = 0;
  let quote: string | null = null;
  let commas = 0;
  for (let i = 0; i < precedingArguments.length; i += 1) {
    const char = precedingArguments[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '(' || char === '[' || char === '{') depth += 1;
    else if (char === ')' || char === ']' || char === '}') depth -= 1;
    else if (char === ',' && depth === 0) commas += 1;
  }
  return commas;
}

function isArrayJoin(text: string, parenIndex: number) {
  const { name, start } = calleeBefore(text, parenIndex);
  if (name !== 'join') return false;
  let before = start;
  while (before > 0 && /\s/.test(text[before - 1])) before -= 1;
  return before > 0 && (text[before - 1] === ']' || text[before - 1] === ')');
}

function currentArgument(argumentList: string) {
  let depth = 0;
  let quote: string | null = null;
  let lastComma = -1;
  for (let i = 0; i < argumentList.length; i += 1) {
    const char = argumentList[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '(' || char === '[' || char === '{') depth += 1;
    else if (char === ')' || char === ']' || char === '}') depth -= 1;
    else if (char === ',' && depth === 0) lastComma = i;
  }
  return argumentList.slice(lastComma + 1);
}

function completeArgumentList(text: string, openParen: number) {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openParen + 1; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '(') depth += 1;
    else if (char === ')') {
      if (depth === 0) return text.slice(openParen + 1, i);
      depth -= 1;
    }
  }
  return text.slice(openParen + 1);
}

const CONFUSING_REGEX_BODY = String.raw`(?:[^/\n\\]|\\.)*`;
const ESCAPED_SLASH_REGEX = new RegExp(
  String.raw`/${CONFUSING_REGEX_BODY}\\/\\/${CONFUSING_REGEX_BODY}/[gimsuy]*`,
  'g',
);
const BRACED_REGEX = new RegExp(String.raw`/${CONFUSING_REGEX_BODY}[{}]${CONFUSING_REGEX_BODY}/[gimsuy]*`, 'g');
const CHARACTER_CLASS = /\[(?:[^\]\n\\]|\\.)*\]/g;
const PATH_SHAPED_CLASS_BODY = /\.\.|\/home|\/Users|[A-Za-z]:[\\/]/i;

function withoutSlashCharacterClasses(text: string) {
  return text.replace(CHARACTER_CLASS, (match) => {
    const body = match.slice(1, -1);
    if (!body.includes('/')) return match;
    if (PATH_SHAPED_CLASS_BODY.test(body)) {
      return /['"`]/.test(body) ? `[${body.replace(/['"`]/g, ' ')}]` : match;
    }
    return `[${' '.repeat(body.length)}]`;
  });
}

const REGEX_OPERAND_KEYWORDS =
  'return|await|yield|throw|typeof|void|delete|instanceof|in|of|case|do|else|new|default|extends';
const CONTROL_CONDITION = String.raw`\b(?:if|while|for(?:\s+await)?|switch)\s*\((?:[^()\n]|\([^()\n]*\))*\)`;

const REGEX_AFTER_OPERATOR = new RegExp(
  String.raw`(^|[=(,:[&|!?+\-*%;{}~]|=>|(?<!\.)\b(?:${REGEX_OPERAND_KEYWORDS})|${CONTROL_CONDITION})(\s*)(\/(?:[^/\n\\]|\\.)+\/[gimsuy]*)`,
  'g',
);

function withoutRegexQuotes(text: string) {
  return text.replace(REGEX_AFTER_OPERATOR, (whole: string, before: string, spacing: string, literal: string) => {
    const body = literal.slice(1, literal.lastIndexOf('/'));
    if (!/['"`]/.test(body)) return whole;
    if (PATH_SHAPED_CLASS_BODY.test(body)) return whole;
    return `${before}${spacing}${literal.replace(/['"`]/g, ' ')}`;
  });
}

function withoutEscapedSlashRegexes(text: string) {
  return withoutRegexQuotes(withoutSlashCharacterClasses(text))
    .replace(ESCAPED_SLASH_REGEX, (match) => ' '.repeat(match.length))
    .replace(BRACED_REGEX, (match) => ' '.repeat(match.length));
}

function withoutComments(text: string) {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (char === '\\' && i + 1 < text.length) {
        out += text.slice(i, i + 2);
        i += 1;
        continue;
      }
      if (char === quote) quote = null;
      out += char;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      out += char;
      continue;
    }
    if (char === '/' && text[i + 1] === '/') {
      const newline = text.indexOf('\n', i);
      const stop = newline === -1 ? text.length : newline;
      out += ' '.repeat(stop - i);
      i = stop - 1;
      continue;
    }
    if (char === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      const stop = close === -1 ? text.length : close + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
      continue;
    }
    out += char;
  }
  return out;
}

const PYTHON_CWD_EXPRESSION = /(?:Path\.cwd|os\.getcwd)\s*\(\s*\)/;
const NODE_CWD_EXPRESSION = /process\.cwd\s*\(\s*\)/;

function cwdAnchorFrom(text: string, language: string): CwdAnchor | null {
  const pattern = language === '.py' ? PYTHON_CWD_EXPRESSION : NODE_CWD_EXPRESSION;
  const match = pattern.exec(text);
  if (!match) return null;
  const segments = [...text.slice(match.index + match[0].length).matchAll(/['"`]([^'"`]*)['"`]/g)]
    .map((entry) => entry[1])
    .filter(Boolean);
  return { cwdRelative: true, prefix: segments.join('/') || undefined };
}

const NOT_CWD_ANCHORED: CwdAnchor = Object.freeze({ cwdRelative: false });
const CWD_ANCHORED: CwdAnchor = Object.freeze({ cwdRelative: true });
const DATA_NOT_PATH: CwdAnchor = Object.freeze({ cwdRelative: false, isData: true });

function cwdBaseAfterUrlCandidate(
  text: string,
  openParen: number,
  offset: number,
  candidate: string,
  language: string,
) {
  const allArguments = completeArgumentList(text, openParen);
  const candidateStart = offset - openParen - 1;
  const afterCandidate = allArguments.slice(candidateStart + candidate.length);
  const followingBase = /^(['"`])\s*,([\s\S]*)$/.exec(afterCandidate)?.[2];
  return followingBase ? cwdAnchorFrom(withoutComments(followingBase), language) : null;
}

function isModuleRelativeResolve({ name, receiver }: Callee) {
  return name === 'resolve' && MODULE_RELATIVE_RECEIVERS.has(receiver);
}

function isNonFilesystemReceiverCall({ name, receiver }: Callee) {
  return Boolean(NON_FILESYSTEM_RECEIVERS.get(receiver)?.has(name));
}

function isSpawnedOutputOnlyProgram(text: string, openParen: number, name: string) {
  const argumentList = completeArgumentList(text, openParen);
  const program = firstArgument(argumentList).trim();
  return ARGV_CHILD_PROCESS_CALLEES.has(name) && OUTPUT_ONLY_PROGRAMS.test(program) && !SHELL_OPTION.test(argumentList);
}

function isCwdAnchoringCallee({ name, receiver }: Callee, languageCallees: ReadonlySet<string> | undefined) {
  const anchors = (candidateName: string) =>
    CWD_ANCHORED_CALLEES.has(candidateName) ||
    Boolean(languageCallees?.has(candidateName)) ||
    Boolean(FILESYSTEM_RECEIVER_CALLEES.get(receiver)?.has(candidateName));
  return anchors(name) || anchors(lastSegmentOf(receiver));
}

const PASS_THROUGH_TEMPLATE_TAG = /(?:^|[\s(,])String\.raw\s*$/;
const PYTHON_KEYWORD_ARGUMENT = /^([A-Za-z_][A-Za-z0-9_]*)\s*=$/;

function isPythonPathKeyword(beforeCandidate: string) {
  const keyword = PYTHON_KEYWORD_ARGUMENT.exec(currentArgument(beforeCandidate).trim())?.[1];
  return keyword !== undefined && PYTHON_PATH_ARGUMENT_NAMES.has(keyword);
}

function isFirstPathArgument(precedingArguments: string, language: string) {
  const beforeCandidate = precedingArguments
    .replace(/['"`]\s*$/, '')
    .replace(PASS_THROUGH_TEMPLATE_TAG, '')
    .trim();
  return beforeCandidate === '' || (language === '.py' && isPythonPathKeyword(beforeCandidate));
}

const SYMLINK_CALLEES = new Set(['symlink', 'symlinkSync']);

function symlinkTargetDirectory(text: string, offset: number, candidate: string) {
  const afterTarget = text.slice(offset + candidate.length);
  const secondArgument = /^(['"`])\s*,\s*([\s\S]*)$/.exec(afterTarget)?.[2] ?? '';
  const destination = /^(['"`])([^'"`]*)\1/.exec(secondArgument)?.[2] ?? composedLiteralPath(secondArgument);
  return destination === undefined ? undefined : dirname(destination.replaceAll('\\', '/'));
}

function isDataAfterPath({ name, receiver }: Callee) {
  return DATA_AFTER_PATH_CALLEES.has(name) || Boolean(DATA_AFTER_PATH_RECEIVER_CALLEES.get(receiver)?.has(name));
}

function isRootedLiteral(literal: string) {
  return literal.startsWith('/') || /^[A-Za-z]:[\\/]/.test(literal);
}

function anchorFromEarlierLiterals(precedingArguments: string): CwdAnchor {
  const earlier = precedingArguments.replace(/,\s*['"`]\s*$/, '');
  const literals = [...earlier.matchAll(/['"`]([^'"`]*)['"`]/g)].map((match) => match[1]);
  const isBareArgumentList = /^[\s,'"`]*$/.test(earlier.replace(/['"`][^'"`]*['"`]/g, ''));
  if (!isBareArgumentList || literals.length === 0 || literals.some(isRootedLiteral)) {
    return { cwdRelative: false, prefix: literals.filter(Boolean).join('/') };
  }
  return { cwdRelative: true, prefix: literals.join('/') };
}

function isCwdAnchored(
  text: string,
  offset: number,
  candidate: string,
  context: CallContext | undefined,
  language: string,
  languageCallees: ReadonlySet<string> | undefined,
): CwdAnchor {
  if (!context || context.inComment) return NOT_CWD_ANCHORED;
  const { openParen, argumentEnd } = enclosingCall(text, context, offset);
  if (openParen === -1) return NOT_CWD_ANCHORED;
  const argumentList = text.slice(openParen + 1, argumentEnd);
  const callee = calleeBefore(text, openParen);
  const { name, receiver } = callee;
  const precedingArguments = withoutComments(
    INDEPENDENT_PATH_ARGUMENTS.has(name) ? currentArgument(argumentList) : argumentList,
  );
  const precedingCwd = cwdAnchorFrom(precedingArguments, language);
  if (precedingCwd) return precedingCwd;
  if (name === 'URL') {
    const baseCwd = cwdBaseAfterUrlCandidate(text, openParen, offset, candidate, language);
    if (baseCwd) return baseCwd;
  }
  if (isModuleRelativeResolve(callee)) return NOT_CWD_ANCHORED;
  if (isNonFilesystemReceiverCall(callee)) return NOT_CWD_ANCHORED;
  if (CHILD_PROCESS_CALLEES.has(name)) {
    return isSpawnedOutputOnlyProgram(text, openParen, name) ? DATA_NOT_PATH : CWD_ANCHORED;
  }
  if (isArrayJoin(text, openParen)) return NOT_CWD_ANCHORED;
  if (!isCwdAnchoringCallee(callee, languageCallees)) return NOT_CWD_ANCHORED;
  const isFirstArgument = isFirstPathArgument(precedingArguments, language);
  const pathPosition = LANGUAGE_PATH_ARGUMENT_POSITION.get(language)?.get(name);
  if (pathPosition !== undefined) {
    return { cwdRelative: argumentPosition(precedingArguments) === pathPosition };
  }
  if (isFirstArgument && isHandleDataArgument(text, openParen, name, receiver)) return DATA_NOT_PATH;
  if (isFirstArgument && SYMLINK_CALLEES.has(name)) {
    const targetDirectory = symlinkTargetDirectory(text, offset, candidate);
    if (targetDirectory !== undefined) return { cwdRelative: true, prefix: targetDirectory };
  }
  if (isFirstArgument) return CWD_ANCHORED;
  if (isDataAfterPath(callee)) return DATA_NOT_PATH;
  if (INDEPENDENT_PATH_ARGUMENTS.has(name)) return CWD_ANCHORED;
  return anchorFromEarlierLiterals(precedingArguments);
}

function composedLiteralPath(text: string) {
  const call = /^(?:[A-Za-z_$][\w$]*\s*\.\s*)?(?:join|resolve)\s*\(([^()]*)\)/.exec(text);
  if (!call) return undefined;
  const literal = /(['"`])([^'"`]*)\1/g;
  const segments = [...call[1].matchAll(literal)].map((match) => match[2]);
  if (segments.length === 0) return undefined;
  if (call[1].replace(literal, '').trim().replace(/,/g, '').trim() !== '') return undefined;
  return segments.join('/');
}

const CWD_RELATIVE_LANGUAGES = new Set(['.sh']);

function isCwdRelativeLanguage(file: string, contents: string) {
  const extension = extensionAfterNonLeadingDot(basenameOf(file));
  if (extension !== '') return CWD_RELATIVE_LANGUAGES.has(extension);
  const shebang = shebangLineOf(contents);
  return shebang !== undefined && SHELL_SHEBANG.test(shebang);
}

const COMMAND_WORD_PREFIX = String.raw`^\s*(?:[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|[^\s'"]*)\s+)*(?:(?:command|builtin)\s+(?:-[pvV]\s+)*)?`;

const OUTPUT_ONLY_SHELL_COMMANDS = new RegExp(`${COMMAND_WORD_PREFIX}(?:echo|printf)\\b`);
const SHELL_PATH_ROUTING = /[|`]|[$<>]\(/;

const PIPELINE_FILTER_COMMANDS = new RegExp(
  `${COMMAND_WORD_PREFIX}(?:cat|grep|egrep|fgrep|sed|awk|head|tail|sort|uniq|wc|tr|cut|rev|nl|fold|tee|column)\\b`,
);

function shellPipelineStage(segment: string, candidateOffset: number) {
  const stages: string[] = [];
  let start = 0;
  let quote: string | null = null;
  let candidateStage = 0;
  let stageStart = 0;
  for (let i = 0; i < segment.length; i += 1) {
    const char = segment[i];
    if (quote) {
      if (char === '\\' && quote === '"') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '\\') {
      i += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char !== '|' || segment[i + 1] === '|' || segment[i - 1] === '|') continue;
    stages.push(segment.slice(start, i));
    if (i < candidateOffset) {
      candidateStage = stages.length;
      stageStart = i + 1;
    }
    start = i + 1;
  }
  stages.push(segment.slice(start));
  return {
    stage: stages[candidateStage],
    offsetInStage: candidateOffset - stageStart,
    downstream: stages.slice(candidateStage + 1),
  };
}

function shellCommandSegment(line: string, offsetInLine: number) {
  let start = 0;
  let quote: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quote) {
      if (char === '\\' && quote === '"') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '\\') {
      i += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    let separator = 0;
    if (char === ';') separator = 1;
    else if ((char === '&' || char === '|') && line[i + 1] === char) separator = 2;
    else if (char === '&' && line[i + 1] !== '>' && line[i - 1] !== '>') separator = 1;
    if (!separator) continue;
    if (i >= offsetInLine) return { text: line.slice(start, i), start };
    start = i + separator;
    i += separator - 1;
  }
  return { text: line.slice(start), start };
}

function shellLogicalLine(contents: string, offset: number) {
  let start = 0;
  let end = contents.length;
  let quote: string | null = null;
  for (let i = 0; i < contents.length; i += 1) {
    const char = contents[i];
    if (quote) {
      if (char === '\\' && quote === '"') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '\\') {
      i += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char !== '\n') continue;
    if (i >= offset) {
      end = i;
      break;
    }
    start = i + 1;
  }

  return {
    text: contents.slice(start, end).replace(/\\\r?\n/g, (continuation) => ' '.repeat(continuation.length)),
    offset: offset - start,
  };
}

function isPrintedShellArgument(contents: string, offset: number) {
  const line = shellLogicalLine(contents, offset);
  const segment = shellCommandSegment(line.text, line.offset);
  const { stage, offsetInStage, downstream } = shellPipelineStage(segment.text, line.offset - segment.start);
  const syntax = withoutShellQuotes(stage);
  const candidateOffset = offsetInStage;
  const beforeCandidate = syntax.slice(0, candidateOffset);
  const lastOutputRedirect = beforeCandidate.lastIndexOf('>');
  const isRedirectTarget =
    lastOutputRedirect !== -1 && /^&?\s*['"]?\s*$/.test(beforeCandidate.slice(lastOutputRedirect + 1));
  const lastInputRedirect = beforeCandidate.lastIndexOf('<');
  const isRedirectSource =
    lastInputRedirect !== -1 &&
    beforeCandidate[lastInputRedirect - 1] !== '<' &&
    /^\s*['"]?\s*$/.test(beforeCandidate.slice(lastInputRedirect + 1));
  const command = OUTPUT_ONLY_SHELL_COMMANDS.exec(stage);
  const isArgument = command !== null && candidateOffset >= command.index + command[0].length;
  return (
    isArgument &&
    downstream.every((next) => PIPELINE_FILTER_COMMANDS.test(next)) &&
    !isInsideShellSubstitution(stage, candidateOffset) &&
    !isRedirectTarget &&
    !isRedirectSource
  );
}

function isInsideShellSubstitution(segment: string, candidateOffset: number) {
  let depth = 0;
  let inBackticks = false;
  let quote: string | null = null;
  for (let i = 0; i < candidateOffset && i < segment.length; i += 1) {
    const char = segment[i];
    if (quote === "'") {
      if (char === "'") quote = null;
      continue;
    }
    if (char === '\\') {
      i += 1;
      continue;
    }
    if (quote === '"') {
      if (char === '"') {
        quote = null;
        continue;
      }
    } else if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === '`') {
      inBackticks = !inBackticks;
      continue;
    }
    if ((char === '$' || char === '<' || char === '>') && segment[i + 1] === '(') {
      depth += 1;
      i += 1;
      continue;
    }
    if (char === ')' && depth > 0) depth -= 1;
  }
  return depth > 0 || inBackticks;
}

function isHereStringOperand(contents: string, offset: number) {
  const line = shellLogicalLine(contents, offset);
  const before = withoutShellQuotes(line.text).slice(0, line.offset);
  const marker = before.lastIndexOf('<<<');
  return marker !== -1 && /^\s*['"]?\s*$/.test(before.slice(marker + 3));
}

const HEREDOC_DATA_COMMANDS = new RegExp(`${COMMAND_WORD_PREFIX}(?:cat|echo|printf|tee)\\b`);

const HEREDOC_OPERATOR = /(?<!<)<<-?(?!<)/g;

const HEREDOC_DELIMITER = /^<<(-?)\s*(?:'([^']*)'|"([^"]*)"|((?:\\.|[A-Za-z0-9_])+))/;

function shellDataHeredocRanges(contents: string) {
  const ranges: HeredocRange[] = [];
  const queue: PendingHeredoc[] = [];
  let active: PendingHeredoc | null = null;
  let offset = 0;

  for (const raw of contents.split('\n')) {
    const lineStart = offset;
    offset += raw.length + 1;
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;

    if (active) {
      const terminator = active.strip ? line.replace(/^\t+/, '') : line;
      if (terminator === active.delimiter) {
        if (active.isData) ranges.push({ start: active.bodyStart, end: lineStart, expands: active.expands });
        active = queue.shift() ?? null;
        if (active) active.bodyStart = offset;
      }
      continue;
    }

    for (const operator of withoutShellQuotes(line).matchAll(HEREDOC_OPERATOR)) {
      const delimiter = HEREDOC_DELIMITER.exec(line.slice(operator.index));
      if (!delimiter) continue;
      const segment = shellCommandSegment(line, operator.index);
      const routing = withoutShellQuotes(segment.text).replace(HEREDOC_OPERATOR, (match) => ' '.repeat(match.length));
      queue.push({
        delimiter: delimiter[2] ?? delimiter[3] ?? delimiter[4].replace(/\\(.)/g, '$1'),
        strip: delimiter[1] === '-',
        expands: delimiter[4] !== undefined && !delimiter[4].includes('\\'),
        isData: HEREDOC_DATA_COMMANDS.test(segment.text) && !SHELL_PATH_ROUTING.test(routing),
        bodyStart: 0,
      });
    }

    active = queue.shift() ?? null;
    if (active) active.bodyStart = offset;
  }

  return ranges;
}

function isInDataHeredoc(ranges: readonly HeredocRange[], offset: number, contents: string) {
  const range = ranges.find((entry) => offset >= entry.start && offset < entry.end);
  if (range === undefined) return false;
  if (!range.expands) return true;
  return !isInsideShellSubstitution(contents.slice(range.start, range.end), offset - range.start);
}

function withoutShellQuotes(segment: string) {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < segment.length; i += 1) {
    const char = segment[i];
    if (quote) {
      if (char === '\\' && quote === '"' && i + 1 < segment.length) {
        out += '  ';
        i += 1;
        continue;
      }
      if (char === quote) {
        quote = null;
        out += char;
        continue;
      }
      if (quote === '"' && char === '$' && segment[i + 1] === '(') {
        out += '$(';
        i += 1;
        continue;
      }
      if (quote === '"' && char === '`') {
        out += char;
        continue;
      }
      out += ' ';
      continue;
    }
    if (char === '\\' && i + 1 < segment.length) {
      out += '  ';
      i += 1;
      continue;
    }
    if (char === "'" || char === '"') quote = char;
    out += char;
  }
  return out;
}

const PHP_INCLUDE_STATEMENT = /(?:^|[\s;{}(])(?:include|include_once|require|require_once)\s*\(?\s*$/;

function isPhpIncludeTarget(contents: string, offset: number, candidate: string) {
  if (!/^\.{1,2}[\\/]/.test(candidate)) return false;
  const lineStart = contents.lastIndexOf('\n', offset) + 1;
  return PHP_INCLUDE_STATEMENT.test(contents.slice(lineStart, offset).replace(/['"`]\s*$/, ''));
}

function resolveCandidate(fromFile: string, rawCandidate: string, cwdRelative: boolean) {
  if (/^[A-Za-z]:[\\/]/.test(rawCandidate)) {
    return { resolved: rawCandidate, escapes: true };
  }
  if (rawCandidate.startsWith('/')) {
    const resolved = resolve(rawCandidate.replace(/\\+/g, '/'));
    const rel = relative(REPO_ROOT, resolved);
    return { resolved, escapes: rel.startsWith('..') || isAbsolute(rel) };
  }
  const candidate = rawCandidate.replace(/\\+/g, '/');
  const fileBase = resolve(REPO_ROOT, dirname(fromFile));
  if (!cwdRelative) {
    const resolved = resolve(fileBase, candidate);
    const rel = relative(REPO_ROOT, resolved);
    return { resolved, escapes: rel.startsWith('..') || isAbsolute(rel) };
  }

  const configured = RUNNER_WORKING_DIRECTORIES.filter(([prefix]) => fromFile.startsWith(prefix)).sort(
    (a, b) => b[0].length - a[0].length,
  )[0];
  const bases = configured ? [configured[1]].flat() : ['.'];
  const attempts = bases.map((entry) => {
    const resolved = resolve(resolve(REPO_ROOT, entry), candidate);
    const rel = relative(REPO_ROOT, resolved);
    return { resolved, escapes: rel.startsWith('..') || isAbsolute(rel) };
  });
  return attempts.find((attempt) => attempt.escapes) ?? attempts[0];
}

const GIT_SYMLINK_MODE = '120000 ';

function trackedSymlinkPath(lsFilesStageEntry: string) {
  const tab = lsFilesStageEntry.indexOf('\t');
  if (tab === -1 || !lsFilesStageEntry.startsWith(GIT_SYMLINK_MODE)) return undefined;
  return lsFilesStageEntry.slice(tab + 1);
}

function readLinkTargetIfStillALink(file: string) {
  try {
    return readlinkSync(resolve(REPO_ROOT, file));
  } catch {
    return undefined;
  }
}

function listTrackedSymlinks() {
  return execFileSync('git', ['ls-files', '-sz'], { cwd: REPO_ROOT, maxBuffer: 64 * 1024 * 1024 })
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .flatMap((entry) => {
      const file = trackedSymlinkPath(entry);
      if (file === undefined || !isInPublicCloneSurface(file)) return [];
      const target = readLinkTargetIfStillALink(file);
      return target === undefined ? [] : [{ file, target }];
    });
}

function mightBeExecutableScript(file: string) {
  return extensionAfterNonLeadingDot(basenameOf(file)) === '' && isInPublicCloneSurface(file);
}

const findings: Finding[] = [];

for (const { file, target } of listTrackedSymlinks()) {
  const { resolved, escapes } = resolveCandidate(file, target, false);
  if (!escapes) continue;
  if (EXEMPT_PATHS.get(file)?.allow.test(target)) continue;
  findings.push({
    file,
    line: 1,
    candidate: target,
    existsLocally: existsSync(resolved),
    text: `symlink -> ${target}`,
  });
}

function readTrackedFileIfStillPresent(file: string) {
  try {
    return readFileSync(resolve(REPO_ROOT, file), 'utf8');
  } catch {
    return undefined;
  }
}

function matchedGroupAt(match: RegExpExecArray) {
  return { candidate: match[1], offset: match.index + match[0].indexOf(match[1]) };
}

function pathCandidatesIn(contents: string): PathCandidate[] {
  return [
    ...[...contents.matchAll(RELATIVE_PATH_PATTERN)].map(matchedGroupAt),
    ...[...contents.matchAll(ABSOLUTE_PATH_PATTERN)].map((match) => ({
      ...matchedGroupAt(match),
      machineRooted: match[1].startsWith('/'),
    })),
    ...[...contents.matchAll(COMPOSED_TRAVERSAL_PATTERN)].map((match) => ({
      ...matchedGroupAt(match),
      candidate: joinComposedTraversal(match[1]),
      composed: true,
    })),
  ];
}

function lineStartOffsets(contents: string) {
  const lineStarts = [0];
  for (let i = 0; i < contents.length; i += 1) {
    if (contents[i] === '\n') lineStarts.push(i + 1);
  }
  return lineStarts;
}

function lineNumberAt(lineStarts: readonly number[], offset: number) {
  const line = lineStarts.findIndex((start) => start > offset);
  return line === -1 ? lineStarts.length : line;
}

function findingSnippet(
  contents: string,
  lineStarts: readonly number[],
  line: number,
  offset: number,
  candidate: string,
) {
  return contents
    .slice(lineStarts[line - 1], offset + candidate.length + 40)
    .split('\n')[0]
    .trim()
    .slice(0, 110);
}

function isComposedTraversalNobodyJoins(
  { composed }: PathCandidate,
  cwdRelative: boolean,
  contents: string,
  context: CallContext | undefined,
) {
  return Boolean(composed) && !cwdRelative && !composesPath(contents, context);
}

function isShellPayloadData(contents: string, offset: number, dataHeredocs: readonly HeredocRange[]) {
  return (
    isPrintedShellArgument(contents, offset) ||
    isHereStringOperand(contents, offset) ||
    isInDataHeredoc(dataHeredocs, offset, contents)
  );
}

function findingsInFile(file: string, contents: string) {
  const exemption = EXEMPT_PATHS.get(file);
  const candidates = pathCandidatesIn(contents);
  const language = languageExtensionFor(file, contents);
  const contexts = describeCallContexts(
    withoutEscapedSlashRegexes(contents),
    candidates.map((entry) => entry.offset),
    { grammar: commentGrammarFor(file, contents), language },
  );
  const lineStarts = lineStartOffsets(contents);
  const languageCallees = LANGUAGE_CWD_ANCHORED_CALLEES.get(language);
  const shellCwd = isCwdRelativeLanguage(file, contents);
  const dataHeredocs = shellCwd ? shellDataHeredocRanges(contents) : [];
  const fileFindings: Finding[] = [];

  for (const entry of candidates) {
    const { candidate, offset, machineRooted } = entry;
    const context = contexts.get(offset);
    if (context?.inComment) continue;
    if (discardsLeadingSegments(contents, context, offset, candidate)) continue;
    const { cwdRelative, prefix, isData } = isCwdAnchored(
      contents,
      offset,
      candidate,
      context,
      language,
      languageCallees,
    );
    if (isData) continue;
    if (machineRooted && isUrlRatherThanPath(contents, context, offset, language)) continue;
    if (isComposedTraversalNobodyJoins(entry, cwdRelative, contents, context)) continue;
    if (shellCwd && !cwdRelative && isShellPayloadData(contents, offset, dataHeredocs)) continue;
    const phpInclude = language === '.php' && isPhpIncludeTarget(contents, offset, candidate);
    const { resolved, escapes } = resolveCandidate(
      file,
      prefix ? `${prefix}/${candidate}` : candidate,
      cwdRelative || shellCwd || phpInclude,
    );
    if (!escapes) continue;
    if (exemption?.allow.test(candidate)) continue;
    const line = lineNumberAt(lineStarts, offset);
    fileFindings.push({
      file,
      line,
      candidate,
      existsLocally: existsSync(resolved),
      text: findingSnippet(contents, lineStarts, line, offset, candidate),
    });
  }
  return fileFindings;
}

for (const file of listTrackedFiles()) {
  if (!isScanned(file) && !mightBeExecutableScript(file)) continue;
  const contents = readTrackedFileIfStillPresent(file);
  if (contents === undefined || !isScanned(file, contents)) continue;
  for (const finding of findingsInFile(file, contents)) findings.push(finding);
}

if (findings.length === 0) {
  console.log('[check:public-boundary] OK — no test, fixture, or example reaches outside the repository root.');
  process.exit(0);
}

console.error('[check:public-boundary] FAIL — these reference paths outside the repository root:');
console.error('');
const byFile = new Map<string, Finding[]>();
for (const finding of findings) {
  let fileList = byFile.get(finding.file);
  if (fileList === undefined) {
    fileList = [];
    byFile.set(finding.file, fileList);
  }
  fileList.push(finding);
}
for (const [file, fileFindings] of [...byFile.entries()].sort()) {
  console.error(`  ${file}`);
  for (const finding of fileFindings) {
    console.error(
      `    :${finding.line}  ${finding.candidate}  (${finding.existsLocally ? 'private sibling' : 'does not exist'})`,
    );
    console.error(`             ${finding.text}`);
  }
}
console.error('');
console.error(`Total: ${findings.length} reference(s) across ${byFile.size} file(s).`);
console.error('A public clone has no parent directory. Add a public fixture and point at that.');
console.error('An escape that is genuinely safe belongs in EXEMPT_PATHS with its reason.');
process.exit(1);
