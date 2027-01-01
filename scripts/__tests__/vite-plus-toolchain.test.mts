import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { delimiter, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from '../lib/object-guards.mts';

const PUBLIC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const SUPERDOC_ROOT = existsSync(resolve(PUBLIC_ROOT, '../v2/pnpm-workspace.yaml')) ? resolve(PUBLIC_ROOT, '..') : null;
const IN_ORBIT = SUPERDOC_ROOT !== null;

const WORKSPACES = Object.freeze(
  IN_ORBIT
    ? {
        'superdoc/': SUPERDOC_ROOT,
        'superdoc/public/': PUBLIC_ROOT,
        'superdoc/v2/': resolve(SUPERDOC_ROOT, 'v2'),
      }
    : { './': PUBLIC_ROOT },
);

function toRepositoryPath(path: string): string {
  return path.split(sep).join('/');
}

const MANIFEST_NAMES = Object.freeze(['package.json', 'package.json5', 'package.yaml']);

function listManifests(
  root: string,
  skip = new Set(['node_modules', 'dist', 'dist-cdn', '.next', 'out', '.git']),
): string[] {
  const tracked = trackedManifests(root);
  if (tracked) return tracked;
  const found: string[] = [];
  const walk = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!skip.has(entry.name)) walk(join(dir, entry.name));
      } else if (MANIFEST_NAMES.includes(entry.name)) {
        found.push(join(dir, entry.name));
      }
    }
  };
  walk(root);
  return found;
}

const manifestCache = new Map<string, string[] | null>();

function trackedManifests(root: string): string[] | null {
  const cached = manifestCache.get(root);
  if (cached !== undefined) return cached;
  let result: string[] | null = null;
  try {
    const output = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard', ...MANIFEST_NAMES.map((name) => `*${name}`)],
      { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    result = output
      .split('\0')
      .filter(Boolean)
      .map((relativePath) => resolve(root, relativePath))
      .filter((path) => !/(?:^|[\\/])(?:node_modules|dist|dist-cdn|\.next|out)[\\/]/u.test(path.slice(root.length)));
  } catch {
    result = null;
  }
  manifestCache.set(root, result);
  return result;
}

type Manifest = Record<string, unknown>;

function readManifest(path: string): Manifest | null {
  if (!path.endsWith('.json')) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function manifestScripts(manifest: Manifest | null): [string, string][] {
  const scripts = manifest?.scripts;
  if (!isRecord(scripts)) return [];
  return Object.entries(scripts).flatMap(([name, command]): [string, string][] =>
    typeof command === 'string' ? [[name, command]] : [],
  );
}

function dependencySpec(manifest: Manifest, name: string): string | undefined {
  const declared: Record<string, unknown> = {
    ...(isRecord(manifest.dependencies) ? manifest.dependencies : {}),
    ...(isRecord(manifest.devDependencies) ? manifest.devDependencies : {}),
    ...(isRecord(manifest.optionalDependencies) ? manifest.optionalDependencies : {}),
  };
  const spec = declared[name];
  return typeof spec === 'string' ? spec : undefined;
}

function namedGroup(match: RegExpExecArray | RegExpMatchArray, name: string): string {
  const value = match.groups?.[name];
  if (value === undefined) throw new Error(`the pattern did not capture ${name}`);
  return value;
}

const SECTION_PROPERTY = '(?:(?:&[^\\s]+|!![^\\s]+)\\s+)*';

function normalized(workspace: string): string {
  const text = workspace.replace(/\r\n/gu, '\n');
  const body = text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'))
    .filter((line) => !/^(?:---|\.\.\.|%\S+)\s*$/u.test(line.trim()) && !line.startsWith('%'));
  const indent = Math.min(...body.map((line) => line.length - line.trimStart().length), Infinity);
  if (!Number.isFinite(indent) || indent === 0) return text;
  return text
    .split('\n')
    .map((line) => line.slice(indent))
    .join('\n');
}

function sectionHeader(lines: string[], section: string): number {
  return lines.findIndex((line) => new RegExp(`^${SECTION_PROPERTY}'?"?${section}'?"?:\\s*(?:#.*)?$`, 'u').test(line));
}

interface SectionPair {
  key: string;
  value: string;
}

function sectionPairs(workspace: string, section: string, name: string): SectionPair[] {
  const lines = normalized(workspace).split('\n');
  const start = sectionHeader(lines, section);
  if (start === -1) {
    assertBlockStyle(workspace, section);
    return [];
  }
  const found: SectionPair[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (/^\S/u.test(line)) break;
    assert.ok(
      !/^\s+(?:'<<'|"<<"|<<)\s*:/u.test(line),
      `\`${section}:\` composes entries with a YAML merge key, which this guard cannot resolve and ` +
        'would read as an empty merge while pnpm applies the merged values. Inline the entries, or ' +
        'teach this file to resolve anchors.',
    );
    const entry = /^\s+(?<key>'[^']*'|"[^"]*"|[^:]+):\s*(?<value>.+?)\s*$/u.exec(line);
    if (!entry) continue;
    const key = namedGroup(entry, 'key').replace(/^['"]|['"]$/gu, '');
    if (selects(key, name)) found.push({ key, value: scalar(namedGroup(entry, 'value')) });
  }
  return found;
}

function sectionEntries(workspace: string, section: string, name: string): string[] {
  return sectionPairs(workspace, section, name).map(({ value }) => value);
}

function overrideKeys(workspace: string, name: string): string[] {
  return sectionPairs(workspace, 'overrides', name).map(({ key }) => key);
}

function assertBlockStyle(workspace: string, section: string): void {
  const text = normalized(workspace);
  const body = text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'))
    .join('\n')
    .replace(/^---(?:\s|$)/u, '')
    .trimStart();
  assert.ok(
    !body.startsWith('{'),
    'pnpm-workspace.yaml is written as a document-level flow mapping, which this guard reads as an ' +
      'empty file and would pass without checking anything. Rewrite it as a block mapping, or teach ' +
      'this file to parse it.',
  );
  const inline = new RegExp(`^${SECTION_PROPERTY}'?"?${section}'?"?:[^\\S\\n]*(?!#)\\S`, 'mu').exec(text);
  assert.ok(
    !inline,
    `\`${section}:\` is written in flow style, which this guard reads as an empty section and would ` +
      'pass without checking anything. Rewrite it as a block mapping, or teach this file to parse it.',
  );
}

function selects(key: string, name: string): boolean {
  const child = key.includes('>') ? key.slice(key.lastIndexOf('>') + 1) : key;
  return child.replace(/@[^@]*$/u, '') === name || child === name;
}

function sectionEntry(workspace: string, section: string, name: string): string | null {
  return sectionEntries(workspace, section, name)[0] ?? null;
}

function isRegistryRange(spec: string): boolean {
  return /^(?:[\^~><]|>=|<=|=)?\d+(?:\.[\dx*]+)*(?:[-+][\w.-]+)?$|^(?:\*|latest|next)$/u.test(spec);
}

function runBody(source: string, offset: number): string {
  const lines = source.split('\n');
  const lineIndex = source.slice(0, offset).split('\n').length - 1;
  const indent = (line: string): number => line.length - line.trimStart().length;
  const strip = (line: string): string => {
    const key = /(?:^|[-\s{,])'?"?run'?"?\s*:/u.exec(line);
    const brace = line.indexOf('{');
    if (brace !== -1 && key && brace < key.index + key[0].length) {
      const mapping = line.slice(brace);
      const mappingKey = /(?:^\{|,)\s*'?"?run'?"?\s*:\s*/u.exec(mapping);
      if (!mappingKey) return mapping;
      const rest = mapping.slice(mappingKey.index + mappingKey[0].length);
      const value = rest.slice(0, flowValueEnd(rest)).trim();
      return yamlScalar(value);
    }
    const value = line.replace(/^\s*-?\s*'?"?run'?"?\s*:\s*[|>]?[-+\d]*\s*/u, '').trim();
    return yamlScalar(value);
  };
  const opener = /^\s*-?\s*'?"?run'?"?\s*:\s*(?<style>[|>])(?:(?<indicator>[1-9])[-+]?|[-+](?<chomped>[1-9])?)?/u;
  if (opener.exec(lines[lineIndex])?.groups?.style !== '>') {
    let depth = indent(lines[lineIndex]);
    let found = -1;
    for (let index = lineIndex - 1; index >= 0; index -= 1) {
      if (lines[index].trim() === '') continue;
      if (indent(lines[index]) >= depth) continue;
      depth = indent(lines[index]);
      if (opener.exec(lines[index])) {
        found = index;
        break;
      }
      if (/^\s*-?\s*'?"?[\w-]+'?"?\s*:/u.test(lines[index])) break;
    }
    if (found === -1 || opener.exec(lines[found])?.groups?.style !== '>')
      return joinContinuations(lines, lineIndex, strip);
    return foldFrom(lines, found, indent, foldIndicator(opener.exec(lines[found])));
  }
  return foldFrom(lines, lineIndex, indent, foldIndicator(opener.exec(lines[lineIndex])));
}

function joinContinuations(lines: string[], lineIndex: number, strip: (line: string) => string): string {
  const continues = (line: string): boolean => /(?<!\\)(?:\\\\)*\\\s*$/u.test(line);
  let first = lineIndex;
  while (first > 0 && continues(lines[first - 1])) first -= 1;
  const joined = [strip(lines[first])];
  for (let index = first; continues(lines[index]) && index + 1 < lines.length; index += 1) {
    joined[joined.length - 1] = joined[joined.length - 1].replace(/\\\s*$/u, '');
    joined.push(lines[index + 1].trim());
  }
  return joined.join(' ');
}

function foldIndicator(match: RegExpExecArray | null): string | undefined {
  return match?.groups?.indicator ?? match?.groups?.chomped;
}

function foldFrom(
  lines: string[],
  start: number,
  indent: (line: string) => number,
  indicator: string | undefined,
): string {
  const body: string[] = [];
  let blank = false;
  let base = indicator ? indent(lines[start]) + Number(indicator) : null;
  let previousDeeper = false;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (lines[index].trim() === '') {
      if (body.length > 0) blank = true;
      continue;
    }
    if (indent(lines[index]) <= indent(lines[start])) break;
    base ??= indent(lines[index]);
    const deeper = indent(lines[index]) > base;
    body.push((blank || deeper || previousDeeper ? '\n' : '') + lines[index].trim());
    previousDeeper = deeper;
    blank = false;
  }
  return body.join(' ');
}

function inRunBody(source: string, offset: number): boolean {
  const lines = source.slice(0, offset).split('\n');
  const current = lines[lines.length - 1];
  if (/^\s*-?\s*'?"?run'?"?\s*:/u.test(current)) return true;
  const blockStart = lines.findLastIndex((line, index) => index < lines.length - 1 && /^\s*-\s|^\S/u.test(line));
  const region = lines.slice(blockStart === -1 ? 0 : blockStart).join('\n');
  const brace = openFlowMapping(region);
  if (brace !== -1) {
    const key = lastFlowKey(region.slice(brace));
    if (key === 'run') return true;
  }
  const indent = (line: string): number => line.length - line.trimStart().length;
  let depth = indent(source.split('\n')[lines.length - 1]);
  for (let index = lines.length - 2; index >= 0; index -= 1) {
    const line = lines[index];
    if (line.trim() === '') continue;
    if (indent(line) >= depth) continue;
    depth = indent(line);
    if (/^\s*-?\s*'?"?run'?"?\s*:\s*[|>]/u.test(line)) return true;
    if (/^\s*-?\s*'?"?[\w-]+'?"?\s*:/u.test(line)) return false;
  }
  return false;
}

function withoutComments(source: string, markers: string[]): string {
  const lines = source.split('\n');
  const stripped: string[] = [];
  let carried: string | null = null;
  for (const line of lines) {
    const { text, quote } = scanLine(line, markers, carried);
    stripped.push(text);
    carried = quote;
  }
  return stripped.join('\n');
}

function withoutComment(line: string, markers = ['#', '//']): string {
  return scanLine(line, markers, null).text;
}

function expectsOperand(text: string): boolean {
  return /[([{,;:=!&|?+\-*%~^<>]\s*$|^\s*$|\b(?:return|typeof|case|in|of|new|delete|void|yield|await)\s+$/u.test(text);
}

function regexEnd(line: string, start: number): number {
  let inClass = false;
  for (let index = start + 1; index < line.length; index += 1) {
    const character = line[index];
    if (character === '\\') {
      index += 1;
      continue;
    }
    if (character === '[') inClass = true;
    else if (character === ']') inClass = false;
    else if (character === '/' && !inClass) return index;
  }
  return -1;
}

function scanLine(line: string, markers: string[], carried: string | null): { text: string; quote: string | null } {
  const quotes = markers.includes('//') ? ["'", '"', '`'] : ["'", '"'];
  const blocks = markers.includes('//');
  let quote = carried;
  let text = '';
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quote === '/*') {
      if (line.startsWith('*/', index)) {
        quote = null;
        index += 1;
      }
      continue;
    }
    if (quote) {
      const escapes = quote !== "'" || markers.includes('//');
      if (character === '\\' && escapes) {
        text += character + (line[index + 1] ?? '');
        index += 1;
        continue;
      }
      if (character === quote) quote = null;
      text += character;
      continue;
    }
    if (blocks && line.startsWith('/*', index)) {
      quote = '/*';
      index += 1;
      continue;
    }
    if (blocks && character === '/' && line[index + 1] !== '/' && line[index + 1] !== '*' && expectsOperand(text)) {
      const end = regexEnd(line, index);
      if (end !== -1) {
        text += line.slice(index, end + 1);
        index = end;
        continue;
      }
    }
    if (quotes.includes(character)) {
      quote = character;
      text += character;
      continue;
    }
    const marker = markers.find((token) => line.startsWith(token, index));
    const boundary = marker === '//' ? line[index - 1] !== ':' : index === 0 || /\s/u.test(line[index - 1]);
    if (marker && boundary) {
      return { text, quote };
    }
    text += character;
  }
  return { text, quote: quote === '`' || quote === '/*' ? quote : null };
}

function scalar(raw: string): string {
  const quoted = /^(?<quote>['"])(?<value>.*?)\k<quote>/u.exec(raw);
  if (quoted) return namedGroup(quoted, 'value');
  return raw.replace(/\s+#.*$/u, '').trim();
}

function invokes(command: string, binary: string): boolean {
  return commandSegments(command).some((segment) => segmentInvokes(segment, binary));
}

function segmentInvokes(segment: string, binary: string): boolean {
  const bare = unquoted(segment);
  const pattern = new RegExp(binaryPattern(binary).source, 'gu');
  for (const match of bare.matchAll(pattern)) {
    const boundary = bare.slice(0, match.index).search(/\S+$/u);
    const start = boundary === -1 ? match.index : boundary;
    const word = bare.slice(start).split(/\s/u)[0];
    if (/^[\w.]+=/u.test(word) || /^-/u.test(word)) continue;
    if (isCommandPosition(bare.slice(0, start))) return true;
  }
  return false;
}

function unquoted(segment: string): string {
  const head = /^(?<lead>\s*(?:[\w.]+=\S*\s+)*(?:\S+\s+)*?)(?<quote>'|")(?<token>[\w./-]+)\k<quote>(?=\s|$)/u.exec(
    segment,
  );
  const unwrapped =
    head && isCommandPosition(namedGroup(head, 'lead'))
      ? `${namedGroup(head, 'lead')}${namedGroup(head, 'token')}${segment.slice(head[0].length)}`
      : segment;
  return unwrapped.replace(/'[^']*'/gu, ' ').replace(/"(?:\\.|[^"\\])*"/gu, ' ');
}

function isCommandPosition(lead: string): boolean {
  const runners: Record<string, string> = {
    exec: '',
    run: '',
    dlx: '',
    x: '',
    npx: 'p',
    env: 'CfuSa',
    time: 'o',
    nice: 'n',
    'xvfb-run': 'nsfe',
    command: '',
    dotenv: 'ev',
    timeout: 'ks',
  };
  const managers = ['pnpm', 'npm', 'yarn', 'bun'];
  const words = withoutCommandPrefix(lead)
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .filter((word) => !/^[\w.]+=/u.test(word));
  let index = 0;
  const keywords = ['if', 'while', 'until', 'then', 'do', 'else', 'elif', 'case', '!', '{', '('];
  while (index < words.length && keywords.includes(words[index])) index += 1;
  while (index < words.length) {
    const word = words[index].replace(/^.*\//u, '');
    const isManager = managers.includes(word);
    if (!(word in runners) && !isManager) return false;
    const valued = isManager ? 'CdirFfilterprefix' : runners[word];
    index += 1;
    const positionals = word === 'timeout' ? 1 : 0;
    while (index < words.length && words[index].startsWith('-')) {
      if (words[index] === '--') {
        index += 1;
        break;
      }
      const flag = words[index];
      index += 1;
      const takesValue = flag.startsWith('--')
        ? !flag.includes('=') && /^--(?:dir|prefix|filter|unset|chdir|file|adjustment|signal|kill-after)$/u.test(flag)
        : [...valued].some((letter) => flag.endsWith(letter));
      if (takesValue) {
        if (index >= words.length) return false;
        index += 1;
      }
    }
    index += positionals;
    if (index > words.length) return false;
  }
  return true;
}

function commandSegments(command: string): string[] {
  const segments: string[] = [];
  const substitution = /\$\(([^()]*)\)|`([^`]*)`/u;
  const expand = (text: string): void => {
    let outer = text;
    let match;
    while ((match = substitution.exec(outer))) {
      if (!singleQuoted(outer, match.index)) expand(match[1] ?? match[2]);
      outer = `${outer.slice(0, match.index)} ${outer.slice(match.index + match[0].length)}`;
    }
    for (const wrapped of outer.matchAll(SHELL_WRAPPER)) {
      for (const part of shellSplit(unwrapBody(namedGroup(wrapped, 'body')))) expand(part);
    }
    const multiplexer = MULTIPLEXER.exec(outer);
    if (multiplexer) {
      const rest = outer.slice(multiplexer.index + multiplexer[0].length);
      const valued =
        /^-(?:m|n|s|c|p|t|i|l|-(?:max-processes|names|success|prefix|prefix-colors|timings|name-separator|hide|kill-signal|restart-tries|restart-after|passthrough-arguments|default-input-target|cwd))$/u;
      for (const argument of rest.matchAll(/'[^']*'|"(?:\\.|[^"\\])*"|[^\s'"|;&]+/gu)) {
        const value = argument[0];
        if (/^-/u.test(value)) continue;
        const previous = rest.slice(0, argument.index).trimEnd().split(/\s+/u).at(-1) ?? '';
        if (valued.test(previous) && !/^['"]/u.test(value)) continue;
        for (const part of shellSplit(unwrapBody(value))) expand(part);
      }
    }
    segments.push(outer);
  };
  for (const part of shellSplit(command)) expand(part);
  return segments;
}

const SHELL_WRAPPER =
  /(?<![\w.-])(?:(?:sh|bash|zsh|dash)\s+-[a-z]*c|eval|env\s+-S|env\s+--split-string)\s*=?\s*(?<body>'[^']*'|"(?:\\.|[^"\\])*"|[^\s'"|;&]+)/gu;

function unwrapBody(body: string): string {
  return /^['"]/u.test(body) ? body.slice(1, -1) : body;
}

const MULTIPLEXER = /(?<![\w.-])(?:concurrently|npm-run-all|run-p|run-s)(?![\w./-])/u;

const BASE_LAUNCHERS = Object.freeze([
  'spawn',
  'spawnSync',
  'exec',
  'execSync',
  'execFile',
  'execFileSync',
  'fork',
  'run',
  'sh',
  'command',
  'cmd',
]);

function launcherNames(source: string): string[] {
  const names = new Set(BASE_LAUNCHERS);
  const add = (list: string, separator: string | RegExp): void => {
    for (const part of list.split(',')) {
      const [original, alias] = part.split(separator).map((piece) => piece.trim());
      if (BASE_LAUNCHERS.includes(original) && alias) names.add(alias);
    }
  };
  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](?:node:)?child_process['"]/gu)) {
    add(match[1], /\s+as\s+/u);
  }
  for (const match of source.matchAll(/\{([^}]*)\}\s*=\s*require\(\s*['"](?:node:)?child_process['"]/gu)) {
    add(match[1], ':');
  }
  return [...names];
}

const launchedCache = new Map<string, Set<string>>();

function launchedNames(source: string): Set<string> {
  const cached = launchedCache.get(source);
  if (cached) return cached;
  const pattern = new RegExp(
    `(?<![\\w$])(?:[\\w$]+\\s*\\.\\s*)?(?:${launcherNames(source).join('|')})\\s*\\(\\s*(?<name>[\\w$]+)\\s*[,)]`,
    'gu',
  );
  const names = new Set([...source.matchAll(pattern)].map((match) => namedGroup(match, 'name')));
  launchedCache.set(source, names);
  return names;
}

function yamlScalar(value: string): string {
  if (!/^(['"]).*\1$/su.test(value)) return value;
  const body = value.slice(1, -1);
  if (value.startsWith("'")) return body.replaceAll("''", "'");
  const decoded: Record<string, string> = {
    n: '\n',
    r: '\r',
    t: '\t',
    0: '\0',
    '\\': '\\',
    '"': '"',
    '/': '/',
    L: ' ',
    P: ' ',
    N: '',
    _: ' ',
  };
  return body.replace(
    /\\(?:([nrt0\\"/LPN_])|x([0-9A-Fa-f]{2})|u([0-9A-Fa-f]{4})|U([0-9A-Fa-f]{8}))/gu,
    (
      whole: string,
      letter: string | undefined,
      hex: string | undefined,
      short: string | undefined,
      long: string | undefined,
    ) => {
      if (letter) return decoded[letter] ?? whole;
      const code = Number.parseInt(hex ?? short ?? long ?? '', 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    },
  );
}

function flowValueEnd(text: string): number {
  let quote: string | null = null;
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (character === '\\' && quote === '"') index += 1;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }
    if (character === '{') depth += 1;
    else if (character === '}') {
      if (depth === 0) return index;
      depth -= 1;
    } else if (character === ',' && depth === 0) return index;
  }
  return text.length;
}

function openFlowMapping(text: string): number {
  const open: number[] = [];
  let quote: string | null = null;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (character === '\\' && quote === '"') index += 1;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }
    if (character === '{') open.push(index);
    else if (character === '}') open.pop();
  }
  return open.length > 0 ? open[0] : -1;
}

function lastFlowKey(mapping: string): string | null {
  let key: string | null = null;
  let candidate = '';
  let quote: string | null = null;
  for (let index = 0; index < mapping.length; index += 1) {
    const character = mapping[index];
    if (quote) {
      if (character === '\\' && quote === '"') {
        candidate += mapping[index + 1] ?? '';
        index += 1;
      } else if (character === quote) quote = null;
      else candidate += character;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }
    if (character === '{' || character === ',') {
      candidate = '';
      continue;
    }
    if (character === ':') {
      const name = candidate.trim().replace(/^['"]|['"]$/gu, '');
      const separates = /^[\w-]+$/u.test(name) && /^[\s]|^$/u.test(mapping.slice(index + 1));
      if (separates) {
        key = name;
        candidate = '';
      } else {
        candidate += character;
      }
      continue;
    }
    candidate += character;
  }
  return key;
}

function singleQuoted(text: string, offset: number): boolean {
  let quote: string | null = null;
  for (let index = 0; index < offset; index += 1) {
    const character = text[index];
    if (quote === "'") {
      if (character === "'") quote = null;
      continue;
    }
    if (quote === '"') {
      if (character === '\\') index += 1;
      else if (character === '"') quote = null;
      continue;
    }
    if (character === "'" || character === '"') quote = character;
  }
  return quote === "'";
}

function shellSplit(command: string): string[] {
  const operators = ['&&', '||', '|', ';', '&', '\n'];
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index];
    if (quote) {
      current += character;
      if (character === '\\' && quote === '"') {
        current += command[index + 1] ?? '';
        index += 1;
        continue;
      }
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      current += character;
      continue;
    }
    const duplication = character === '&' && /[<>]\s*$/u.test(current);
    const operator = duplication ? undefined : operators.find((token) => command.startsWith(token, index));
    if (operator) {
      parts.push(current);
      current = '';
      index += operator.length - 1;
      continue;
    }
    current += character;
  }
  parts.push(current);
  return parts;
}

function binaryPattern(binary: string): RegExp {
  return new RegExp(`(?<![\\w.-])${binary}(?![\\w./-])`, 'u');
}

function delegates(segment: string): boolean {
  const head = withoutCommandPrefix(unquoted(segment));
  if (!/^pnpm(?![\w./-])/u.test(head)) return false;
  const delegation = /(?<![\w-])(?:--dir|--prefix)[\s=]|(?<![\w-])-C\s/u.exec(head);
  if (!delegation) return false;
  return !/(?<![\w.-])(?:exec|run|dlx|x)(?![\w./-])/u.test(head.slice(0, delegation.index));
}

function withoutCommandPrefix(text: string): string {
  return text
    .replace(/^\s*(?:function\s+)?[\w$-]+\s*(?:\(\s*\))?\s*\{\s*/u, '')
    .replace(/^.*(?:^|;;|\bin\b)\s*[^()\s]*\)\s*/su, '')
    .replace(/^\s*(?:[\w.]+=\S*\s+|\d*(?:>>|>&|<&|>\||<>|>|<)\s*\S+\s+)*/u, '');
}

interface CatalogEntry {
  workspace: string;
  entry: string | null;
}

function catalogEntries(manifestPath: string, name: string): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  let directory = dirname(manifestPath);
  for (;;) {
    const workspace = resolve(directory, 'pnpm-workspace.yaml');
    if (existsSync(workspace) && installs(workspace, manifestPath)) {
      const source = readFileSync(workspace, 'utf8');
      entries.push({ workspace, entry: sectionEntry(source, 'catalog', name) });
    }
    const parent = dirname(directory);
    if (parent === directory) return entries;
    directory = parent;
  }
}

interface WorkspaceOverride {
  workspace: string;
  override: string;
}

function overridesFor(manifestPath: string, name: string): WorkspaceOverride[] {
  const found: WorkspaceOverride[] = [];
  let directory = dirname(manifestPath);
  for (;;) {
    const workspace = resolve(directory, 'pnpm-workspace.yaml');
    if (existsSync(workspace) && installs(workspace, manifestPath)) {
      const source = readFileSync(workspace, 'utf8');
      for (const { key, value } of sectionPairs(source, 'overrides', name)) {
        if (key.includes('>')) continue;
        found.push({ workspace, override: value });
      }
    }
    const parent = dirname(directory);
    if (parent === directory) return found;
    directory = parent;
  }
}

function installs(workspacePath: string, manifestPath: string): boolean {
  const relativeDir = toRepositoryPath(relative(dirname(workspacePath), dirname(manifestPath)));
  if (relativeDir === '') return true;
  return sectionItems(readFileSync(workspacePath, 'utf8'), 'packages').some((pattern) => {
    const expression = pattern
      .split('/')
      .map((part) => (part === '**' ? '.*' : part.replace(/[.+^${}()|[\]\\]/gu, '\\$&').replace(/\*/gu, '[^/]*')))
      .join('/');
    return new RegExp(`^${expression}$`, 'u').test(relativeDir);
  });
}

function sectionItems(workspace: string, section: string): string[] {
  const lines = normalized(workspace).split('\n');
  const start = sectionHeader(lines, section);
  if (start === -1) {
    const inline = new RegExp(`^${SECTION_PROPERTY}'?"?${section}'?"?:[^\\S\\n]*\\[(?<body>[^\\]]*)\\]`, 'mu').exec(
      normalized(workspace),
    );
    if (!inline) return [];
    return namedGroup(inline, 'body')
      .split(',')
      .map((item) => scalar(item.trim()))
      .filter(Boolean);
  }
  const items: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (/^\S/u.test(line)) break;
    const item = /^\s+-\s*(?<value>.+?)\s*$/u.exec(line);
    if (!item) continue;
    items.push(scalar(namedGroup(item, 'value')));
  }
  return items;
}

function runsViteBinary(root: string): boolean {
  return viteConsumers(root).length > 0;
}

interface ViteConsumer {
  path: string;
  spec: string | undefined;
}

function viteConsumers(root: string): ViteConsumer[] {
  const found: ViteConsumer[] = [];
  for (const path of listManifests(root)) {
    const manifest = readManifest(path);
    if (!manifest) continue;
    if (!manifestScripts(manifest).some(([, command]) => invokes(command, 'vite'))) continue;
    const spec = dependencySpec(manifest, 'vite');
    found.push({ path, spec });
  }
  return found;
}

test('the binary matcher recognises invocations without over-matching', () => {
  const invocations = [
    ['vp test run', 'vp'],
    ['vp', 'vp'],
    ['vp;', 'vp'],
    ['pnpm exec vp test', 'vp'],
    ['./node_modules/.bin/vp test run', 'vp'],
    ['node_modules/.bin/vp test', 'vp'],
    ['vite build', 'vite'],
    ['./node_modules/.bin/vite build', 'vite'],
    ['npx vitest run', 'vitest'],
    ['env vitest run', 'vitest'],
    ['env NODE_ENV=test vitest run', 'vitest'],
    ['time vitest run', 'vitest'],
    ['nice -n 10 vitest', 'vitest'],
    ['xvfb-run vitest run', 'vitest'],
    ['dotenv -e .env -- vitest run', 'vitest'],
    ['./node_modules/.bin/vitest run', 'vitest'],
    ["'vp' test run", 'vp'],
    ['"vp" test', 'vp'],
    ["'./node_modules/.bin/vp' test", 'vp'],
    ["sh -c 'vp test run'", 'vp'],
    ['bash -c "vp build"', 'vp'],
    ["sh -euc 'vp test'", 'vp'],
    ['sh -c vp', 'vp'],
    ['bash -c vp', 'vp'],
    ['eval "vp test run"', 'vp'],
    ["eval 'vp test'", 'vp'],
    ['eval vp', 'vp'],
    ["env -S 'vp test run'", 'vp'],
    ['env --split-string="vp test"', 'vp'],
    ['concurrently vp', 'vp'],
    ['concurrently -k vp', 'vp'],
    ['> /tmp/vp.log vp test run', 'vp'],
    ['2> err.log vp test', 'vp'],
    ['2>&1 vp test', 'vp'],
    ['FOO=1 > /tmp/vp.log vp test run', 'vp'],
    ['FOO=1 BAR=2 2> e vp test', 'vp'],
    ['case "$MODE" in test) vp test run;; *) echo ok;; esac', 'vp'],
    ['case $x in a) echo y;; b) vp test;; esac', 'vp'],
    ['probe() { vp test run; }; probe', 'vp'],
    ['function probe { vp test; }; probe', 'vp'],
    ['concurrently "vp test run"', 'vp'],
    ['concurrently -k -n A,B "echo x" "vp test"', 'vp'],
    ['run-p "vp test" "echo y"', 'vp'],
    ['npm-run-all -p "vp build"', 'vp'],
    ["pnpm exec 'vp' test", 'vp'],
    ["NODE_ENV=test 'vp' test", 'vp'],
    ["nice -n 10 'vp' test run", 'vp'],
    ["xvfb-run -a 'vp' test", 'vp'],
    ['env -i vp test', 'vp'],
    ['env -u FOO vp test', 'vp'],
    ['timeout 30 vp test', 'vp'],
    ['timeout -k 5 30 vp test', 'vp'],
    ['xvfb-run -n 99 vp test', 'vp'],
    ['if true; then vp test; fi', 'vp'],
    ['for f in a; do vp test; done', 'vp'],
    ['if x; then y; else vp test; fi', 'vp'],
    ['if vp test; then echo ok; fi', 'vp'],
    ['while vp test; do echo x; done', 'vp'],
    ['until vp check; do echo y; done', 'vp'],
  ];
  const nonInvocations = [
    ['vpx build', 'vp'],
    ['myvp run', 'vp'],
    ['./bin/vp.config check', 'vp'],
    ['vp-helper run', 'vp'],
    ['vite-plus run', 'vite'],
    ['myvite go', 'vite'],
    ['./bin/vite.config check', 'vite'],
    ['vitest run', 'vite'],
    ['vitest.config.mjs', 'vitest'],
    ["import { defineConfig } from 'vitest/config'", 'vitest'],
    ["echo 'vp test run'", 'vp'],
    ['echo "vp test"', 'vp'],
    ['node -e \'require("vp")\'', 'vp'],
    ["echo 'vp test && example'", 'vp'],
    ["echo 'vp test | grep x'", 'vp'],
    ["echo 'vp'", 'vp'],
    ['echo "vp"', 'vp'],
    ["cp a 'vp'", 'vp'],
    ["echo '$(vp test)'", 'vp'],
    ["echo '`vp build`'", 'vp'],
    ['echo vp', 'vp'],
    ['echo vp test run', 'vp'],
    ['cp a vp', 'vp'],
    ['case $x in a) echo vp;; esac', 'vp'],
    ['node -e vp', 'vp'],
    ['TOOL=vp echo ok', 'vp'],
    ['BIN=vp npm run x', 'vp'],
    ['env -u vp echo ok', 'vp'],
    ['env --unset vp echo ok', 'vp'],
    ['dotenv -e vp echo ok', 'vp'],
    ['xvfb-run -n vp echo ok', 'vp'],
    ['concurrently "echo vp" "echo ok"', 'vp'],
    ['eval "echo vp"', 'vp'],
    ['concurrently -n vp "echo x"', 'vp'],
  ];
  for (const [command, binary] of invocations) {
    assert.ok(invokes(command, binary), `expected to recognise \`${command}\` as running ${binary}`);
  }
  for (const [command, binary] of nonInvocations) {
    assert.ok(!invokes(command, binary), `expected \`${command}\` not to count as running ${binary}`);
  }

  for (const segment of [
    'pnpm --dir ../public exec vp test',
    'pnpm --dir=../public exec vp test',
    'pnpm -C ../public exec vp test',
    'pnpm --prefix packages/sdk run test',
    'pnpm --prefix=packages/sdk run test',
    'probe() { pnpm --dir ../public exec vp test; }',
    'FOO=1 pnpm --dir ../public exec vp test',
    'pnpm --silent --dir ../public exec vp test',
    'NODE_ENV=test pnpm --dir ../public exec vp test',
  ]) {
    assert.ok(delegates(segment), `expected \`${segment}\` to count as delegated`);
  }
  for (const segment of [
    'vp test run',
    'pnpm --filter x exec vp test',
    'pnpm exec vp test',
    'vp test --dir fixtures',
    'vp build -C sub',
    'vp test --prefix x',
    "vp build --filter 'pnpm -C x'",
    "vp test run -t 'pnpm --dir ../public'",
    'vp test --name "pnpm --prefix y"',
    'pnpm exec vp test --dir fixtures',
    'pnpm exec vp test -C sub',
    'pnpm exec vp test --prefix y',
    'pnpm dlx vp test --dir x',
  ]) {
    assert.ok(!delegates(segment), `expected \`${segment}\` to run locally`);
  }

  for (const command of [
    'vp test $(pnpm --dir ../public exec node -e "0")',
    'vp test `pnpm --dir x exec node -e 0`',
    'echo pnpm --dir ../public $(vp test)',
    'pnpm --dir ../public echo $(vp test)',
    'echo pnpm --dir x `vp build`',
    'vp test $(pnpm --dir a exec b) $(pnpm -C c run d)',
  ]) {
    assert.ok(
      commandSegments(command).some((segment) => segmentInvokes(segment, 'vp') && !delegates(segment)),
      `expected \`${command}\` to need vite-plus locally`,
    );
  }
  assert.ok(
    !commandSegments('pnpm --dir ../public exec vp test $(echo x)').some(
      (segment) => segmentInvokes(segment, 'vp') && !delegates(segment),
    ),
    'a substitution beside a real delegation must not make it local',
  );

  assert.equal(withoutComment('run: echo "foo # setup" && vitest run'), 'run: echo "foo # setup" && vitest run');
  assert.equal(withoutComment("run: echo 'a # b' && vp test"), "run: echo 'a # b' && vp test");
  assert.equal(
    withoutComment(String.raw`run: echo "foo \" # setup" && vitest run`),
    String.raw`run: echo "foo \" # setup" && vitest run`,
  );
  assert.equal(withoutComment(String.raw`run: echo "a \\" b # x" && vitest run`), String.raw`run: echo "a \\" b `);
  assert.equal(withoutComment(String.raw`run: echo 'a \' # x`, ['#']), String.raw`run: echo 'a \' `);
  assert.equal(
    withoutComment(String.raw`console.log('a \' // x'); y();`, ['//']),
    String.raw`console.log('a \' // x'); y();`,
  );
  assert.equal(withoutComment('run: vitest run # legacy'), 'run: vitest run ');
  assert.equal(withoutComment('# whole line'), '');
  assert.equal(withoutComment('  # indented'), '  ');
  assert.equal(withoutComment('const x = 1; // note'), 'const x = 1; ');
  assert.equal(withoutComment('run: curl https://example.com/x'), 'run: curl https://example.com/x');
  assert.equal(withoutComment('run: vp test --grep foo#bar'), 'run: vp test --grep foo#bar');

  assert.equal(withoutComment('run: echo setup // note && vitest run', ['#']), 'run: echo setup // note && vitest run');
  assert.equal(withoutComment('const x = 1; // note', ['#', '//']), 'const x = 1; ');
  assert.equal(withoutComment('run: vitest run # legacy', ['#']), 'run: vitest run ');
  assert.equal(withoutComment('console.log(`foo // setup`); x();', ['#', '//']), 'console.log(`foo // setup`); x();');
  assert.equal(withoutComment('const x = 1; // note', ['#', '//']), 'const x = 1; ');
  assert.equal(withoutComment('console.log(/foo # setup/); x();', ['//']), 'console.log(/foo # setup/); x();');
  assert.equal(withoutComment('console.log("x");// note', ['//']), 'console.log("x");');
  assert.equal(withoutComment('const x=1;//note', ['//']), 'const x=1;');
  assert.equal(withoutComment('const u = "https://x.com/a"; y();', ['//']), 'const u = "https://x.com/a"; y();');
  assert.equal(withoutComments('/* vitest run */\nx();', ['//']), '\nx();');
  assert.equal(withoutComments('/*\n * vitest run\n */\nx();', ['//']), '\n\n\nx();');
  assert.equal(withoutComments('/* old */ y();', ['//']), ' y();');
  const folded = 'steps:\n      - name: x\n        run: >\n          echo\n          vitest\n';
  assert.equal(runBody(folded, folded.indexOf('vitest')), 'echo vitest');
  const literal = 'steps:\n      - name: x\n        run: |\n          echo\n          vitest run\n';
  assert.equal(runBody(literal, literal.indexOf('vitest')).trim(), 'vitest run');
  const continued = 'steps:\n        run: |\n          echo ok \\\n          vitest run\n';
  assert.equal(runBody(continued, continued.indexOf('vitest')), 'echo ok  vitest run');
  assert.ok(launcherNames("import { spawnSync as launch } from 'node:child_process';").includes('launch'));
  assert.ok(launcherNames("const { spawn: go } = require('child_process');").includes('go'));
  assert.ok(!launcherNames("import { readFile as launch } from 'node:fs';").includes('launch'));

  const workspaceFile = resolve(PUBLIC_ROOT, 'pnpm-workspace.yaml');
  assert.ok(installs(workspaceFile, resolve(PUBLIC_ROOT, 'package.json')), 'a workspace owns its root manifest');
  assert.ok(!installs(workspaceFile, resolve(PUBLIC_ROOT, '../package.json')), 'and nothing above it');
  const inline = '        run: vitest run\n';
  assert.equal(runBody(inline, inline.indexOf('vitest')), 'vitest run');
  const flow = '      - { name: x, run: "echo a,b && vitest run" }\n';
  assert.equal(runBody(flow, flow.indexOf('vitest')), 'echo a,b && vitest run');
  const flowPlain = '      - { run: vitest run }\n';
  assert.equal(runBody(flowPlain, flowPlain.indexOf('vitest')), 'vitest run');
  const expression = '        run: vitest run --reporter=${{ env.R }}\n';
  assert.match(runBody(expression, expression.indexOf('vitest')), /^vitest run/u);
  const quoted = '      - run: "vitest run"\n';
  assert.equal(runBody(quoted, quoted.indexOf('vitest')), 'vitest run');
  assert.equal(yamlScalar(String.raw`"echo ok\nvitest run"`), 'echo ok\nvitest run');
  assert.equal(yamlScalar(String.raw`"echo ok\x0Avitest run"`), 'echo ok\nvitest run');
  assert.equal(yamlScalar(String.raw`"echo ok\u000Avitest run"`), 'echo ok\nvitest run');
  assert.equal(yamlScalar(String.raw`"echo ok\U0000000Avitest run"`), 'echo ok\nvitest run');
  assert.equal(yamlScalar(String.raw`"echo ok\x09vitest run"`), 'echo ok\tvitest run');
  assert.equal(yamlScalar(String.raw`"a\\nvitest"`), String.raw`a\nvitest`);
  assert.equal(yamlScalar(String.raw`'echo ok\nvitest run'`), String.raw`echo ok\nvitest run`);
  assert.equal(yamlScalar("'it''s'"), "it's");
  const deeper = 'x:\n        run: >\n          echo ok\n            vitest run\n';
  assert.match(runBody(deeper, deeper.indexOf('vitest')), /\n\s*vitest run$/u);
  const same = 'x:\n        run: >\n          echo\n          vitest\n';
  assert.equal(runBody(same, same.indexOf('vitest')), 'echo vitest');
  const indicated = 'x:\n        run: >2\n           echo ok\n          vitest run\n';
  assert.match(runBody(indicated, indicated.indexOf('vitest')), /\nvitest run$/u);
  const chompFirst = 'x:\n        run: >-2\n           echo ok\n          vitest run\n';
  assert.match(runBody(chompFirst, chompFirst.indexOf('vitest')), /\nvitest run$/u);
  const indentFirst = 'x:\n        run: >2-\n           echo ok\n          vitest run\n';
  assert.match(runBody(indentFirst, indentFirst.indexOf('vitest')), /\nvitest run$/u);
  const blank = 'steps:\n        run: >\n          echo ok\n\n          vitest run\n';
  assert.match(runBody(blank, blank.indexOf('vitest')), /\n\s*vitest run$/u);
  assert.equal(withoutComment('console.log(/[//]/); x();', ['//']), 'console.log(/[//]/); x();');
  assert.equal(withoutComment('const r = /a\\/\\/b/; x();', ['//']), 'const r = /a\\/\\/b/; x();');
  assert.equal(withoutComment('const q = a / b; // note', ['//']), 'const q = a / b; ');
  assert.equal(withoutComment('x();// note', ['//']), 'x();');

  assert.equal(lastFlowKey("{ 'run': vitest run"), 'run');
  assert.equal(lastFlowKey('{ "run": vitest run'), 'run');
  assert.equal(lastFlowKey("{ 'name': vitest, run: echo ok"), 'run');

  assert.equal(lastFlowKey('{ run: "echo a,b && vitest run"'), 'run');
  assert.equal(lastFlowKey('{ run: echo ok, name: vitest'), 'name');
  assert.equal(lastFlowKey('{ name: x, run: vitest run'), 'run');
  assert.equal(lastFlowKey("{ run: 'a,b', name: vitest"), 'name');
  assert.equal(lastFlowKey('{ run: echo http://example.com && vitest run'), 'run');
  assert.equal(lastFlowKey('{ run: vitest run --reporter=x:y'), 'run');
  assert.equal(lastFlowKey('{ run: echo http://x.com, name: vitest'), 'name');
  assert.equal(openFlowMapping('- { run: "echo ${{ github.actor }} && vitest run"'), 2);
  assert.equal(openFlowMapping('- { run: echo ok }'), -1);
  assert.equal(openFlowMapping('- name: x'), -1);

  for (const header of ['overrides:', "'overrides':", '&unsafe overrides:', '&a &b overrides:', '!!map overrides:']) {
    assert.notEqual(sectionHeader([header], 'overrides'), -1, `expected \`${header}\` to name the overrides section`);
  }
  for (const header of ['unrelated:', '  overrides:', 'overridesX:']) {
    assert.equal(sectionHeader([header], 'overrides'), -1, `expected \`${header}\` not to name the overrides section`);
  }

  for (const command of ["sh -c 'pnpm --dir ../public exec vp test'", 'eval "pnpm -C ../public exec vp test"']) {
    assert.ok(
      !commandSegments(command).some((segment) => segmentInvokes(segment, 'vp') && !delegates(segment)),
      `expected \`${command}\` to stay delegated`,
    );
  }

  assert.throws(() => assertBlockStyle("overrides: { vite: 'x' }\n", 'overrides'), /flow style/u);
  assert.throws(() => assertBlockStyle("catalog: {vite: 'x'}\n", 'catalog'), /flow style/u);
  assert.throws(
    () => assertBlockStyle("{ catalog: { vite: '^7.2.7' }, overrides: { vite: 'npm:react@19.0.0' } }\n", 'overrides'),
    /document-level flow mapping/u,
  );
  assert.throws(
    () => assertBlockStyle("# note\n\n{ overrides: { vite: 'x' } }\n", 'overrides'),
    /document-level flow mapping/u,
  );
  for (const yaml of ['overrides:\n  vite: ^7.2.7\n', 'overrides: # pinned\n  vite: ^7.2.7\n', 'catalog:\n']) {
    assert.doesNotThrow(() => assertBlockStyle(yaml, yaml.startsWith('catalog') ? 'catalog' : 'overrides'));
  }

  for (const command of [
    'pnpm --dir ../public exec vp test | vp test',
    'pnpm --dir ../public exec vp test\nvp test',
    'pnpm --dir ../public exec vp test && vp test',
    'pnpm --dir ../public exec vp test; vp test',
  ]) {
    assert.ok(
      commandSegments(command).some((segment) => segmentInvokes(segment, 'vp') && !delegates(segment)),
      `a local invocation after a separator must still be seen in \`${command.replace(/\n/gu, '\\n')}\``,
    );
  }

  for (const spec of ['^7.2.7', '~7.2.7', '7.2.7', '>=7.0.0', '7', '7.2.7-beta.1', '*', 'latest']) {
    assert.ok(isRegistryRange(spec), `expected \`${spec}\` to read as a registry range`);
  }
  for (const spec of [
    '*unsafe-vite',
    '*anchor',
    'npm:@voidzero-dev/vite-plus-core@0.2.7',
    'file:shared/common',
    'link:../common',
    'workspace:*',
    'catalog:',
    '../dummy',
  ]) {
    assert.ok(!isRegistryRange(spec), `expected \`${spec}\` not to read as a registry range`);
  }

  for (const key of ['vite', 'vite@7', 'vite@^7.2.7', 'vite@', 'some-pkg>vite', 'qar@1>vite', '@scope/x>vite']) {
    assert.ok(selects(key, 'vite'), `expected \`${key}\` to select vite`);
  }
  for (const key of ['vitest', 'vitest@3', 'vite-plus', 'vite-plus@0', 'rolldown-vite', 'vite>vitest']) {
    assert.ok(!selects(key, 'vite'), `expected \`${key}\` not to select vite`);
  }

  const coversCatalog = (yaml: string): boolean =>
    overrideKeys(`overrides:\n${yaml}\n`, 'vite').some((key) => key === 'vite');
  assert.ok(coversCatalog("  vite: '^7.2.7'"), 'a bare key covers the catalog');
  assert.ok(!coversCatalog("  'vite@7': '^7.2.7'"), 'a version-qualified key covers only that range');
  assert.ok(!coversCatalog("  'vite@6': '^6.0.0'"), 'a key for another major covers nothing the catalog resolves');
  assert.ok(!coversCatalog("  'unrelated-parent>vite': '^7.2.7'"), 'a parent-scoped key covers only that parent');
  assert.ok(!coversCatalog("  other: '1.0.0'"), 'an unrelated key covers nothing here');

  assert.equal(scalar("'npm:rolldown-vite@7.3.1'"), 'npm:rolldown-vite@7.3.1');
  assert.equal(scalar('npm:rolldown-vite@7.3.1 # tracked in @superdoc/orbit#1147'), 'npm:rolldown-vite@7.3.1');
  assert.equal(scalar("'a#b' # comment"), 'a#b');
  assert.equal(scalar('^7.2.7'), '^7.2.7');
});

test('the vite override resolves to a package that ships the vite binary', () => {
  for (const [label, root] of Object.entries(WORKSPACES)) {
    const path = resolve(root, 'pnpm-workspace.yaml');
    if (!existsSync(path)) continue;
    const workspace = readFileSync(path, 'utf8');
    assertBlockStyle(workspace, 'overrides');
    assertBlockStyle(workspace, 'catalog');
    const overrides = sectionEntries(workspace, 'overrides', 'vite');
    const governedWorkspaceWide = overrideKeys(workspace, 'vite').some((key) => key === 'vite');
    const specs = [
      ...overrides,
      ...(!governedWorkspaceWide && runsViteBinary(root) ? sectionEntries(workspace, 'catalog', 'vite') : []),
    ];
    for (const override of specs) {
      const resolved = override === 'catalog:' ? (sectionEntry(workspace, 'catalog', 'vite') ?? override) : override;
      const alias = /^npm:(?<package>.+?)@[^@]+$/u.exec(resolved)?.groups?.package;
      const shipsBinary =
        isRegistryRange(resolved) || (alias !== undefined && ['vite', 'rolldown-vite'].includes(alias));
      assert.ok(
        shipsBinary,
        `${label}pnpm-workspace.yaml overrides vite to ${resolved}` +
          (resolved === override ? '' : ' (via catalog:)') +
          ', which is not known to ship a `vite` binary. @voidzero-dev/vite-plus-core does ' +
          'not, and overriding to it stopped every `vite` script and Playwright webServer in the ' +
          'workspace from resolving. Packages that build through Vite+ take it from their own ' +
          '`vite-plus` dependency instead; if this spec really does ship the binary, add it here.',
      );
    }
  }

  const offenders: string[] = [];
  for (const { path, spec } of viteConsumers(IN_ORBIT ? SUPERDOC_ROOT : PUBLIC_ROOT)) {
    if (spec === undefined || spec === 'catalog:') continue;
    const alias = /^npm:(?<package>.+?)@[^@]+$/u.exec(spec)?.groups?.package;
    if (isRegistryRange(spec) || (alias !== undefined && ['vite', 'rolldown-vite'].includes(alias))) continue;
    offenders.push(`${toRepositoryPath(relative(IN_ORBIT ? SUPERDOC_ROOT : PUBLIC_ROOT, path))} declares ${spec}`);
  }
  assert.deepEqual(
    offenders,
    [],
    'these packages run the `vite` binary but declare a spec that is not known to ship one, so the ' +
      `executable is missing for them however the workspace resolves it: ${offenders.join(', ')}`,
  );
});

test('every package that runs vp declares vite-plus, in whichever workspace owns it', () => {
  const offenders: string[] = [];
  const unreadable: string[] = [];
  const scanRoot = IN_ORBIT ? SUPERDOC_ROOT : PUBLIC_ROOT;
  for (const path of listManifests(scanRoot)) {
    const manifest = readManifest(path);
    if (!manifest) {
      if (!path.endsWith('.json')) unreadable.push(toRepositoryPath(relative(scanRoot, path)));
      continue;
    }
    const scripts = manifestScripts(manifest);
    const invokesLocally = scripts.some(([, command]) =>
      commandSegments(command).some((segment) => segmentInvokes(segment, 'vp') && !delegates(segment)),
    );
    if (!invokesLocally) continue;
    const declared = dependencySpec(manifest, 'vite-plus');
    const relativePath = toRepositoryPath(relative(scanRoot, path));
    if (!declared) {
      offenders.push(relativePath);
      continue;
    }
    const shipsBinary = (value: string | null): boolean =>
      isRegistryRange(value ?? '') || /^npm:(?<package>.+?)@[^@]+$/u.exec(value ?? '')?.groups?.package === 'vite-plus';
    if (declared === 'catalog:') {
      for (const { workspace, entry } of catalogEntries(path, 'vite-plus')) {
        if (shipsBinary(entry)) continue;
        const where = toRepositoryPath(relative(scanRoot, workspace));
        offenders.push(`${relativePath} takes vite-plus from ${where}, which defines it as ${entry ?? 'nothing'}`);
      }
    } else if (!shipsBinary(declared)) {
      offenders.push(`${relativePath} declares vite-plus as ${declared}`);
    }
    for (const { workspace, override } of overridesFor(path, 'vite-plus')) {
      const resolved =
        override === 'catalog:'
          ? (sectionEntry(readFileSync(workspace, 'utf8'), 'catalog', 'vite-plus') ?? override)
          : override;
      if (shipsBinary(resolved)) continue;
      const where = toRepositoryPath(relative(scanRoot, workspace));
      const source = resolved === override ? '' : ' via catalog:';
      offenders.push(`${relativePath} has vite-plus overridden to ${resolved}${source} by ${where}`);
    }
  }
  assert.deepEqual(
    unreadable,
    [],
    'these manifests are in a format this guard cannot parse, so their scripts were never checked. ' +
      `Convert them to package.json or extend this test to read them: ${unreadable.join(', ')}`,
  );
  assert.deepEqual(
    offenders,
    [],
    `these packages run \`vp\` but do not declare vite-plus, so their scripts fail from a workspace root ` +
      `that does not hoist it: ${offenders.join(', ')}`,
  );
});

test('the protected engine resolves the same vite-plus version from both owning workspaces', () => {
  if (!IN_ORBIT) return;

  const manifestPath = resolve(SUPERDOC_ROOT, 'v2/package.json');
  const versions = Object.values(WORKSPACES)
    .map((root) => resolve(root, 'pnpm-workspace.yaml'))
    .filter((workspace) => installs(workspace, manifestPath))
    .map((workspace) => ({
      workspace: toRepositoryPath(relative(SUPERDOC_ROOT, workspace)),
      version: sectionEntry(readFileSync(workspace, 'utf8'), 'catalog', 'vite-plus'),
    }));
  assert.ok(versions.length > 1, 'superdoc/v2 is no longer owned by overlapping workspaces');
  assert.equal(
    new Set(versions.map(({ version }) => version)).size,
    1,
    'installing superdoc/v2 from different workspace roots must not change the build tool that ' +
      `produces protected artifacts: ${versions.map(({ workspace, version }) => `${workspace}=${version}`).join(', ')}`,
  );
});

test('the JavaScript test entrypoints stay on vp rather than drifting back to vitest', () => {
  const entrypoints = ['scripts/test.mts', 'scripts/test-cov.mts', 'scripts/oss-local-ci.mts'];
  const missing = entrypoints.filter((entrypoint) => !existsSync(resolve(PUBLIC_ROOT, entrypoint)));
  assert.deepEqual(missing, [], `missing test entrypoints: ${missing.join(', ')}`);

  const manifest = readManifest(resolve(PUBLIC_ROOT, 'package.json'));
  const dispatchers = manifestScripts(manifest)
    .filter(([, command]) => commandSegments(command).some((segment) => segmentInvokes(segment, 'vitest')))
    .map(([name, command]) => `${name}: ${command}`);
  assert.deepEqual(
    dispatchers,
    [],
    'these package.json scripts invoke vitest directly, so `pnpm test` bypasses the toolchain no matter ' +
      `what the scripts they dispatch to do: ${dispatchers.join('; ')}`,
  );

  for (const relativePath of entrypoints) {
    const raw = readFileSync(resolve(PUBLIC_ROOT, relativePath), 'utf8');
    const source = withoutComments(raw, ['//']);
    const invocation = new RegExp(binaryPattern('vitest').source, 'gu');
    const offenders = [...source.matchAll(invocation)]
      .filter((match) => {
        const lineStart = source.lastIndexOf('\n', match.index - 1) + 1;
        const line = source.slice(lineStart, match.index);
        if (/(?:from|import|require\()\s*['"]$|@$/u.test(line.slice(-20))) return false;
        const openQuote = /['"`][^'"`]*$/u.exec(line);
        const context = openQuote ? line.slice(0, openQuote.index) : line;
        const names = launcherNames(source).join('|');
        const launch = new RegExp(`(?<![\\w$])(?:[\\w$]+\\s*\\.\\s*)?(?:${names})\\s*\\(\\s*$`, 'u');
        const runnerWord = '(?:exec|run|dlx|x|npx|env|time|nice|command|--)';
        const argv = new RegExp(
          `\\[\\s*(?:['"\`][^'"\`]*['"\`]\\s*,\\s*)*['"\`]${runnerWord}['"\`]\\s*,\\s*(?:['"\`][^'"\`]*['"\`]\\s*,\\s*)*$`,
          'u',
        );
        const ternary = /\?\s*\S[^?]*:\s*$/u;
        const assigned = /(?:const|let|var)\s+(?<name>[\w$]+)\s*=/u.exec(line);
        const launchedLater = assigned !== null && launchedNames(source).has(namedGroup(assigned, 'name'));
        return launch.test(context) || argv.test(context) || ternary.test(context) || launchedLater;
      })
      .map((match) => {
        const line = source.slice(0, match.index).split('\n').length;
        return { line, text: source.split('\n')[line - 1].trim() };
      });
    assert.deepEqual(
      offenders,
      [],
      `${relativePath} invokes vitest directly again (${offenders
        .map(({ line, text }) => `line ${line}: ${text}`)
        .join('; ')}); route it through \`vp test run\` so the primary gate exercises the toolchain ` +
        'rather than bypassing it',
    );
  }
});

test('the pnpm ownership contract still guards the toolchain', () => {
  const path = resolve(PUBLIC_ROOT, 'scripts/__tests__/pnpm-config-ownership.test.mts');
  assert.ok(existsSync(path), 'the pnpm ownership contract is missing');
  const source = readFileSync(path, 'utf8');
  for (const name of [
    'the vite override stays a real Vite that still ships its binary',
    'the Vitest peer exception agrees across every workspace that pins one',
  ]) {
    assert.ok(source.includes(name), `the pnpm ownership contract no longer covers: ${name}`);
  }
});

test('the committed hook scripts parse and stay executable', () => {
  const hooksDir = join(PUBLIC_ROOT, '.vite-hooks');
  const hooks = readdirSync(hooksDir, { withFileTypes: true }).filter((entry) => entry.isFile());
  assert.ok(hooks.length > 0, 'no committed hook scripts found in .vite-hooks');
  for (const hook of hooks) {
    const hookPath = join(hooksDir, hook.name);
    execFileSync('sh', ['-n', hookPath]);
    const mode = statSync(hookPath).mode;
    assert.ok(mode & 0o111, `.vite-hooks/${hook.name} lost its executable bit`);
  }
});

const DISPATCHER =
  '#!/usr/bin/env sh\nn=$(basename "$0")\ns=$(dirname "$(dirname "$0")")/$n\n[ ! -f "$s" ] && exit 0\nsh -e "$s" "$@"\n';

function hookSandbox() {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'vite hooks ')));
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
  const install = (packageDir: string): string => {
    const hooks = join(packageDir, '.vite-hooks');
    mkdirSync(join(hooks, '_'), { recursive: true });
    for (const name of ['pre-commit', 'commit-msg', 'guard.sh']) {
      copyFileSync(join(PUBLIC_ROOT, '.vite-hooks', name), join(hooks, name));
    }
    for (const name of ['pre-commit', 'commit-msg']) {
      writeFileSync(join(hooks, '_', name), DISPATCHER, { mode: 0o755 });
    }
    const bin = join(packageDir, 'node_modules', '.bin');
    mkdirSync(bin, { recursive: true });
    for (const tool of ['vp', 'commitlint']) {
      writeFileSync(join(bin, tool), `#!/bin/sh\npwd > '${join(scratch, `${tool}-ran-in`)}'\n`, { mode: 0o755 });
    }
    return join(hooks, '_');
  };
  const repo = (path: string): string => {
    git(scratch, 'init', '-q', '-b', 'main', path);
    git(path, 'config', 'user.email', 'hooks@test.invalid');
    git(path, 'config', 'user.name', 'hooks test');
    git(path, 'commit', '-q', '--allow-empty', '-m', 'root');
    return path;
  };
  const commit = (cwd: string, hooksPath: string, file: string): string => {
    writeFileSync(join(cwd, file), 'x\n');
    git(cwd, 'add', file);
    return git(cwd, '-c', `core.hooksPath=${hooksPath}`, 'commit', '-q', '-m', `feat: add ${file}`);
  };
  const ranIn = (tool: string): string | null => {
    const marker = join(scratch, `${tool}-ran-in`);
    if (!existsSync(marker)) return null;
    const where = readFileSync(marker, 'utf8').trim();
    rmSync(marker);
    return where;
  };
  return {
    scratch,
    git,
    install,
    repo,
    commit,
    ranIn,
    dispose: () => rmSync(scratch, { recursive: true, force: true }),
  };
}

test("the hooks refuse to run another checkout's tools from a sibling worktree", () => {
  const box = hookSandbox();
  try {
    const owner = box.repo(join(box.scratch, 'owner'));
    const hooksPath = box.install(join(owner, 'pkg'));
    const sibling = join(box.scratch, 'sibling');
    box.git(owner, 'worktree', 'add', '-q', '--detach', sibling, 'HEAD');

    assert.throws(() => box.commit(sibling, hooksPath, 'a.txt'), /not this checkout/);
    assert.equal(box.ranIn('vp'), null, 'vp staged ran in the owning checkout');
    assert.equal(box.ranIn('commitlint'), null, 'commitlint ran in the owning checkout');

    box.commit(owner, hooksPath, 'b.txt');
    assert.equal(box.ranIn('vp'), join(owner, 'pkg'));
  } finally {
    box.dispose();
  }
});

test('a worktree runs its own hooks when the shared core.hooksPath names the main checkout by absolute path', () => {
  const box = hookSandbox();
  try {
    const orbit = box.repo(join(box.scratch, 'orbit'));
    const mainHooks = box.install(join(orbit, 'superdoc', 'public'));
    box.git(orbit, 'config', 'core.hooksPath', mainHooks);
    const sibling = join(box.scratch, 'sibling');
    box.git(orbit, 'worktree', 'add', '-q', '--detach', sibling, 'HEAD');
    box.install(join(sibling, 'superdoc', 'public'));

    box.commit(sibling, mainHooks, join('superdoc', 'public', 'a.txt'));
    assert.equal(box.ranIn('vp'), join(sibling, 'superdoc', 'public'));
    assert.equal(box.ranIn('commitlint'), join(sibling, 'superdoc', 'public'));

    box.commit(orbit, mainHooks, join('superdoc', 'public', 'b.txt'));
    assert.equal(box.ranIn('vp'), join(orbit, 'superdoc', 'public'));
    assert.equal(box.ranIn('commitlint'), join(orbit, 'superdoc', 'public'));
  } finally {
    box.dispose();
  }
});

test('a worktree whose hooks folder links to another checkout is refused instead of handing off in a loop', () => {
  const box = hookSandbox();
  try {
    const orbit = box.repo(join(box.scratch, 'orbit'));
    const mainHooks = box.install(join(orbit, 'superdoc', 'public'));
    const sibling = join(box.scratch, 'sibling');
    box.git(orbit, 'worktree', 'add', '-q', '--detach', sibling, 'HEAD');
    mkdirSync(join(sibling, 'superdoc', 'public'), { recursive: true });
    symlinkSync(join(orbit, 'superdoc', 'public', '.vite-hooks'), join(sibling, 'superdoc', 'public', '.vite-hooks'));
    writeFileSync(join(sibling, 'a.txt'), 'x\n');
    box.git(sibling, 'add', 'a.txt');

    const run = spawnSync('git', ['-c', `core.hooksPath=${mainHooks}`, 'commit', '-q', '-m', 'feat: add a.txt'], {
      cwd: sibling,
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.equal(run.error, undefined, 'the hooks handed off in a loop');
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /not this checkout/);
    assert.ok(
      run.stderr.includes(`resolves to ${orbit}, with this checkout's own hooks directory`),
      `the refusal does not name the linked hooks folder:\n${run.stderr}`,
    );
    assert.doesNotMatch(run.stderr, /Fix it with: /, 'the refusal prints a command that cannot fix the link');
    assert.equal(box.ranIn('vp'), null, 'vp staged ran in the linked checkout');
  } finally {
    box.dispose();
  }
});

test('the hooks do not hand off to an unrelated clone that has its own hooks', () => {
  const box = hookSandbox();
  try {
    const orbitHooks = box.install(join(box.repo(join(box.scratch, 'orbit')), 'superdoc', 'public'));
    const clone = box.repo(join(box.scratch, 'clone'));
    box.install(join(clone, 'superdoc', 'public'));

    assert.throws(
      () => box.commit(clone, orbitHooks, 'a.txt'),
      (error: unknown) => /not this checkout/.test(stderrOf(error)),
    );
    assert.equal(box.ranIn('vp'), null, "the unrelated clone's hooks ran");
  } finally {
    box.dispose();
  }
});

test('the hooks refuse a foreign checkout nested inside the committing one', () => {
  const box = hookSandbox();
  try {
    const outer = box.repo(join(box.scratch, 'outer'));
    const nested = box.repo(join(outer, 'nested'));
    const hooksPath = box.install(join(nested, 'pkg'));

    assert.throws(() => box.commit(outer, hooksPath, 'a.txt'), /not this checkout/);
    assert.equal(box.ranIn('vp'), null, 'vp staged ran in the nested checkout');
  } finally {
    box.dispose();
  }
});

test('the hooks run when they sit at the repository root, as in the exported repository', () => {
  const box = hookSandbox();
  try {
    const exported = box.repo(join(box.scratch, 'exported'));
    const hooksPath = box.install(exported);

    box.commit(exported, hooksPath, 'a.txt');
    assert.equal(box.ranIn('vp'), exported);
    assert.equal(box.ranIn('commitlint'), exported);
  } finally {
    box.dispose();
  }
});

type HookSandbox = ReturnType<typeof hookSandbox>;

function stderrOf(error: unknown): string {
  return String(isRecord(error) ? error.stderr : undefined);
}

function installGuardrailsProbe(box: HookSandbox, orbitRoot: string, exitCode: number): void {
  mkdirSync(join(orbitRoot, 'scripts', 'guardrails'), { recursive: true });
  const marker = JSON.stringify(join(box.scratch, 'guardrails-ran-in'));
  writeFileSync(
    join(orbitRoot, 'scripts', 'guardrails', 'check-guardrails.mjs'),
    `import { writeFileSync } from 'node:fs'; writeFileSync(${marker}, process.cwd()); console.error('guardrails refused staged.ts'); process.exit(${exitCode});\n`,
  );
  box.git(orbitRoot, 'add', 'scripts/guardrails/check-guardrails.mjs');
  box.git(orbitRoot, 'commit', '-q', '-m', 'chore: add guardrails probe');
}

test('in an Orbit checkout, pre-commit runs the guardrails check from the Orbit root after vp staged', () => {
  const box = hookSandbox();
  try {
    const orbit = box.repo(join(box.scratch, 'orbit'));
    const hooksPath = box.install(join(orbit, 'superdoc', 'public'));
    installGuardrailsProbe(box, orbit, 0);

    box.commit(orbit, hooksPath, 'a.txt');
    assert.equal(box.ranIn('vp'), join(orbit, 'superdoc', 'public'));
    assert.equal(box.ranIn('guardrails'), orbit);
  } finally {
    box.dispose();
  }
});

test('in an Orbit checkout, a failed guardrails check blocks the commit and shows its output', () => {
  const box = hookSandbox();
  try {
    const orbit = box.repo(join(box.scratch, 'orbit'));
    const hooksPath = box.install(join(orbit, 'superdoc', 'public'));
    installGuardrailsProbe(box, orbit, 1);
    const before = box.git(orbit, 'rev-parse', 'HEAD');

    assert.throws(
      () => box.commit(orbit, hooksPath, 'a.txt'),
      (error: unknown) => /guardrails refused staged\.ts/.test(stderrOf(error)),
    );
    assert.equal(box.git(orbit, 'rev-parse', 'HEAD'), before);
    assert.equal(box.ranIn('guardrails'), orbit);
  } finally {
    box.dispose();
  }
});

test('in an Orbit checkout, an empty commit skips the guardrails check, which refuses an empty index', () => {
  const box = hookSandbox();
  try {
    const orbit = box.repo(join(box.scratch, 'orbit'));
    const hooksPath = box.install(join(orbit, 'superdoc', 'public'));
    installGuardrailsProbe(box, orbit, 1);

    box.git(orbit, '-c', `core.hooksPath=${hooksPath}`, 'commit', '-q', '--allow-empty', '-m', 'chore: empty');
    assert.equal(box.ranIn('guardrails'), null);
  } finally {
    box.dispose();
  }
});

test('the exported repository has no guardrails script, so pre-commit runs only vp staged and still commits', () => {
  const box = hookSandbox();
  try {
    const exported = box.repo(join(box.scratch, 'exported'));
    const hooksPath = box.install(exported);
    const before = box.git(exported, 'rev-parse', 'HEAD');

    box.commit(exported, hooksPath, 'a.txt');
    assert.notEqual(box.git(exported, 'rev-parse', 'HEAD'), before);
    assert.equal(box.ranIn('vp'), exported);
    assert.equal(box.ranIn('guardrails'), null);
    assert.equal(existsSync(join(exported, 'scripts', 'guardrails', 'check-guardrails.mjs')), false);
  } finally {
    box.dispose();
  }
});

function installSubjectProbe(box: HookSandbox, orbitRoot: string): void {
  mkdirSync(join(orbitRoot, 'scripts', 'guardrails'), { recursive: true });
  const marker = JSON.stringify(join(box.scratch, 'subject-ran-in'));
  writeFileSync(
    join(orbitRoot, 'scripts', 'guardrails', 'commit-subject.mjs'),
    `import { readFileSync, writeFileSync } from 'node:fs'; const message = readFileSync(process.argv[2], 'utf8'); writeFileSync(${marker}, message); if (!message.startsWith('feat')) { console.error('subject refused'); process.exit(1); }\n`,
  );
  box.git(orbitRoot, 'add', 'scripts/guardrails/commit-subject.mjs');
  box.git(orbitRoot, 'commit', '-q', '-m', 'chore: add subject probe');
}

test('in an Orbit checkout, commit-msg checks the subject of every commit with the message Git wrote', () => {
  const box = hookSandbox();
  try {
    const orbit = box.repo(join(box.scratch, 'orbit'));
    const hooksPath = box.install(join(orbit, 'superdoc', 'public'));
    installSubjectProbe(box, orbit);

    box.git(
      orbit,
      '-c',
      `core.hooksPath=${hooksPath}`,
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'feat: outside superdoc/public',
    );
    assert.equal(box.ranIn('subject'), 'feat: outside superdoc/public');
    assert.equal(box.ranIn('commitlint'), null);
  } finally {
    box.dispose();
  }
});

test('in an Orbit checkout, a rejected subject blocks the commit before commitlint runs', () => {
  const box = hookSandbox();
  try {
    const orbit = box.repo(join(box.scratch, 'orbit'));
    const hooksPath = box.install(join(orbit, 'superdoc', 'public'));
    installSubjectProbe(box, orbit);
    const before = box.git(orbit, 'rev-parse', 'HEAD');
    writeFileSync(join(orbit, 'superdoc', 'public', 'a.txt'), 'x\n');
    box.git(orbit, 'add', 'superdoc/public/a.txt');

    assert.throws(
      () => box.git(orbit, '-c', `core.hooksPath=${hooksPath}`, 'commit', '-q', '-m', 'Update a.txt'),
      (error: unknown) => /subject refused/.test(stderrOf(error)),
    );
    assert.equal(box.git(orbit, 'rev-parse', 'HEAD'), before);
    assert.equal(box.ranIn('commitlint'), null);
  } finally {
    box.dispose();
  }
});

test('the exported repository has no subject script, so commit-msg runs only commitlint', () => {
  const box = hookSandbox();
  try {
    const exported = box.repo(join(box.scratch, 'exported'));
    const hooksPath = box.install(exported);

    box.commit(exported, hooksPath, 'a.txt');
    assert.equal(box.ranIn('commitlint'), exported);
    assert.equal(box.ranIn('subject'), null);
  } finally {
    box.dispose();
  }
});

test('a refused commit prints a command that fixes this checkout without touching shared config', () => {
  for (const scope of ['local', 'worktree', 'global']) {
    const box = hookSandbox();
    const home = join(box.scratch, 'home');
    mkdirSync(home);
    const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, '.config'), GIT_CONFIG_NOSYSTEM: '1' };
    const git = (cwd: string, ...args: string[]): string =>
      execFileSync('git', args, { cwd, env, stdio: 'pipe', encoding: 'utf8' });
    try {
      const owner = box.repo(join(box.scratch, 'owner'));
      const hooksPath = box.install(owner);
      const sibling = join(box.scratch, 'sibling');
      git(owner, 'worktree', 'add', '-q', '--detach', sibling, 'HEAD');
      if (scope === 'worktree') {
        git(owner, 'config', 'extensions.worktreeConfig', 'true');
        git(sibling, 'config', '--worktree', 'core.hooksPath', hooksPath);
      } else if (scope === 'global') {
        git(owner, 'config', '--global', 'core.hooksPath', hooksPath);
      } else {
        git(owner, 'config', 'core.hooksPath', hooksPath);
      }
      writeFileSync(join(sibling, 'a.txt'), 'x\n');
      git(sibling, 'add', 'a.txt');

      let printed = '';
      assert.throws(
        () => git(sibling, 'commit', '-q', '-m', 'feat: add a.txt'),
        (error: unknown) => {
          printed = /Fix it with: (git config .*)\n/.exec(stderrOf(error))?.[1] ?? '';
          return printed !== '';
        },
        `${scope}: no fix-it command printed`,
      );
      assert.doesNotMatch(printed, /--global|--system/, `${scope}: the fix rewrites shared config`);
      box.install(sibling);
      execFileSync('sh', ['-c', printed], { cwd: sibling, env, stdio: 'pipe' });
      git(sibling, 'commit', '-q', '-m', 'feat: add a.txt');
      assert.equal(box.ranIn('vp'), sibling, `${scope}: the printed command did not restore the hooks`);
      if (scope === 'global') {
        assert.equal(
          git(owner, 'config', '--global', '--get', 'core.hooksPath').trim(),
          hooksPath,
          'global hooks path changed',
        );
      }
    } finally {
      box.dispose();
    }
  }
});

test('a refused commit is told the hooks path for its own layout', () => {
  const box = hookSandbox();
  try {
    const exportedHooks = box.install(box.repo(join(box.scratch, 'exported')));
    const orbitHooks = box.install(join(box.repo(join(box.scratch, 'orbit')), 'superdoc', 'public'));
    const orbitWithoutHooks = box.repo(join(box.scratch, 'orbit without hooks'));
    mkdirSync(join(orbitWithoutHooks, 'superdoc', 'public', '.vite-hooks'), { recursive: true });
    const exportedWithoutHooks = box.repo(join(box.scratch, 'exported without hooks'));

    assert.throws(
      () => box.commit(orbitWithoutHooks, exportedHooks, 'a.txt'),
      (error: unknown) => / superdoc\/public\/\.vite-hooks\/_\n/.test(stderrOf(error)),
    );
    assert.throws(
      () => box.commit(exportedWithoutHooks, orbitHooks, 'b.txt'),
      (error: unknown) => / \.vite-hooks\/_\n/.test(stderrOf(error)),
    );
  } finally {
    box.dispose();
  }
});

function runPrepare(packageDir: string, overrides: NodeJS.ProcessEnv = {}): void {
  const manifest: unknown = JSON.parse(readFileSync(join(PUBLIC_ROOT, 'package.json'), 'utf8'));
  const scripts = isRecord(manifest) ? manifest.scripts : undefined;
  const prepare = isRecord(scripts) ? scripts.prepare : undefined;
  assert.equal(typeof prepare, 'string', 'package.json has no prepare script');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${join(PUBLIC_ROOT, 'node_modules', '.bin')}${delimiter}${process.env.PATH}`,
  };
  for (const name of ['CI', 'VP_GIT_HOOKS', 'VITE_GIT_HOOKS', 'HUSKY']) delete env[name];
  Object.assign(env, overrides);
  mkdirSync(join(packageDir, 'scripts'), { recursive: true });
  copyFileSync(
    join(PUBLIC_ROOT, 'scripts', 'install-git-hooks.sh'),
    join(packageDir, 'scripts', 'install-git-hooks.sh'),
  );
  execFileSync('sh', ['-c', String(prepare)], { cwd: packageDir, env, stdio: 'pipe' });
}

test('prepare replaces a hooks path that names one checkout, so every worktree runs its own hooks', () => {
  const box = hookSandbox();
  try {
    const main = box.repo(join(box.scratch, 'main'));
    const mainPackage = join(main, 'superdoc', 'public');
    box.install(mainPackage);
    mkdirSync(join(main, 'scripts'));
    writeFileSync(join(main, 'scripts', 'keep.txt'), 'x\n');
    box.git(
      main,
      'add',
      'scripts',
      'superdoc/public/.vite-hooks/pre-commit',
      'superdoc/public/.vite-hooks/commit-msg',
      'superdoc/public/.vite-hooks/guard.sh',
    );
    box.git(main, 'commit', '-q', '--no-verify', '-m', 'chore: add hooks');
    const worktrees = ['a', 'b'].map((name) => {
      const worktree = join(box.scratch, `worktree ${name}`);
      box.git(main, 'worktree', 'add', '-q', '--detach', worktree, 'HEAD');
      box.install(join(worktree, 'superdoc', 'public'));
      rmSync(join(worktree, 'superdoc', 'public', '.vite-hooks', '_'), { recursive: true });
      return worktree;
    });
    box.git(main, 'config', 'core.hooksPath', join(mainPackage, '.vite-hooks', '_'));
    box.git(main, 'sparse-checkout', 'set', '--cone', 'scripts');
    rmSync(join(main, 'superdoc'), { recursive: true });

    for (const worktree of worktrees) {
      runPrepare(join(worktree, 'superdoc', 'public'));
      assert.equal(box.git(main, 'config', '--local', 'core.hooksPath').trim(), 'superdoc/public/.vite-hooks/_');
    }
    for (const worktree of worktrees) {
      const packageDir = join(worktree, 'superdoc', 'public');
      writeFileSync(join(packageDir, 'change.txt'), 'x\n');
      box.git(worktree, 'add', 'superdoc/public/change.txt');
      box.git(worktree, 'commit', '-q', '-m', 'feat: add change.txt');
      assert.equal(box.ranIn('vp'), packageDir, `pre-commit did not run in ${worktree}`);
      assert.equal(box.ranIn('commitlint'), packageDir, `commit-msg did not run in ${worktree}`);
    }
    writeFileSync(join(main, 'scripts', 'main.txt'), 'x\n');
    box.git(main, 'add', 'scripts/main.txt');
    box.git(main, 'commit', '-q', '-m', 'feat: add main.txt');
    assert.equal(box.ranIn('vp'), null);
  } finally {
    box.dispose();
  }
});

function oldCheckoutSandbox(box: HookSandbox) {
  const main = box.repo(join(box.scratch, 'main'));
  const mainPackage = join(main, 'superdoc', 'public');
  const absolute = join(mainPackage, '.vite-hooks', '_');
  box.install(mainPackage);
  rmSync(absolute, { recursive: true });
  box.git(
    main,
    'add',
    'superdoc/public/.vite-hooks/pre-commit',
    'superdoc/public/.vite-hooks/commit-msg',
    'superdoc/public/.vite-hooks/guard.sh',
  );
  box.git(main, 'commit', '-q', '--no-verify', '-m', 'chore: add hooks');
  runPrepare(mainPackage);
  box.git(main, 'config', 'core.hooksPath', absolute);
  const [prepared, sibling] = ['prepared', 'sibling'].map((name) => {
    const worktree = join(box.scratch, `worktree ${name}`);
    box.git(main, 'worktree', 'add', '-q', '--detach', worktree, 'HEAD');
    box.install(join(worktree, 'superdoc', 'public'));
    rmSync(join(worktree, 'superdoc', 'public', '.vite-hooks', '_'), { recursive: true });
    return worktree;
  });
  const hooksPath = (): string => box.git(main, 'config', '--local', 'core.hooksPath').trim();
  const commitIn = (worktree: string, file: string): void => {
    writeFileSync(join(worktree, 'superdoc', 'public', file), 'x\n');
    box.git(worktree, 'add', `superdoc/public/${file}`);
    box.git(worktree, 'commit', '-q', '-m', `feat: add ${file}`);
    const packageDir = join(worktree, 'superdoc', 'public');
    assert.equal(box.ranIn('vp'), packageDir, `pre-commit did not run in ${worktree}`);
    assert.equal(box.ranIn('commitlint'), packageDir, `commit-msg did not run in ${worktree}`);
  };
  return { main, absolute, prepared, sibling, hooksPath, commitIn };
}

test("prepare keeps hooks running in a sibling that still relies on the old checkout's dispatchers", () => {
  const box = hookSandbox();
  try {
    const { main, prepared, sibling, hooksPath, commitIn } = oldCheckoutSandbox(box);
    commitIn(sibling, 'before.txt');
    runPrepare(join(prepared, 'superdoc', 'public'));
    assert.equal(hooksPath(), 'superdoc/public/.vite-hooks/_');
    commitIn(sibling, 'after.txt');
    commitIn(main, 'main.txt');
    commitIn(prepared, 'prepared.txt');
  } finally {
    box.dispose();
  }
});

test('prepare restores the absolute hooks path when a sibling install fails, so a rerun retries it', () => {
  const box = hookSandbox();
  try {
    const { absolute, prepared, sibling, hooksPath, commitIn } = oldCheckoutSandbox(box);
    const blocker = join(sibling, 'superdoc', 'public', '.vite-hooks', '_');
    writeFileSync(blocker, 'not a directory\n');
    assert.throws(() => runPrepare(join(prepared, 'superdoc', 'public')));
    assert.equal(hooksPath(), absolute);
    commitIn(sibling, 'after-failure.txt');

    rmSync(blocker);
    runPrepare(join(prepared, 'superdoc', 'public'));
    assert.equal(hooksPath(), 'superdoc/public/.vite-hooks/_');
    commitIn(sibling, 'after-retry.txt');
  } finally {
    box.dispose();
  }
});

test('prepare defers worktree migration when hook installation is disabled', () => {
  const box = hookSandbox();
  try {
    const { absolute, prepared, hooksPath } = oldCheckoutSandbox(box);
    const packageDir = join(prepared, 'superdoc', 'public');
    for (const flag of ['VP_GIT_HOOKS', 'VITE_GIT_HOOKS', 'HUSKY']) {
      runPrepare(packageDir, { [flag]: '0' });
      assert.equal(hooksPath(), absolute, flag);
    }
    box.git(prepared, 'config', '--local', 'vp.hooks.disabled', 'true');
    runPrepare(packageDir);
    assert.equal(hooksPath(), absolute);
  } finally {
    box.dispose();
  }
});

test('prepare leaves a hooks path that is not a vite-hooks directory alone', () => {
  const box = hookSandbox();
  try {
    const repo = box.repo(join(box.scratch, 'repo'));
    const custom = join(box.scratch, 'custom hooks');
    box.git(repo, 'config', 'core.hooksPath', custom);
    runPrepare(repo);
    assert.equal(box.git(repo, 'config', '--local', 'core.hooksPath').trim(), custom);
  } finally {
    box.dispose();
  }
});

test('the hooks run their tools in the checkout they validated, even through a symlinked hooks directory', () => {
  const box = hookSandbox();
  try {
    const owner = box.repo(join(box.scratch, 'owner'));
    box.install(join(owner, 'pkg'));
    const foreign = box.repo(join(box.scratch, 'foreign'));
    mkdirSync(join(foreign, 'pkg', 'node_modules', '.bin'), { recursive: true });
    for (const tool of ['vp', 'commitlint']) {
      writeFileSync(
        join(foreign, 'pkg', 'node_modules', '.bin', tool),
        `#!/bin/sh\npwd > '${join(box.scratch, `${tool}-ran-in`)}'\n`,
        { mode: 0o755 },
      );
    }
    symlinkSync(join(owner, 'pkg', '.vite-hooks'), join(foreign, 'pkg', '.vite-hooks'));

    box.commit(owner, join(foreign, 'pkg', '.vite-hooks', '_'), join('pkg', 'a.txt'));
    assert.equal(box.ranIn('vp'), join(owner, 'pkg'));
    assert.equal(box.ranIn('commitlint'), join(owner, 'pkg'));
  } finally {
    box.dispose();
  }
});

test('commit-msg refuses another checkout on its own, without relying on pre-commit', () => {
  const box = hookSandbox();
  try {
    const owner = box.repo(join(box.scratch, 'owner'));
    const hooksPath = box.install(join(owner, 'pkg'));
    const sibling = join(box.scratch, 'sibling');
    box.git(owner, 'worktree', 'add', '-q', '--detach', sibling, 'HEAD');
    writeFileSync(join(sibling, 'staged.txt'), 'x\n');
    box.git(sibling, 'add', 'staged.txt');
    writeFileSync(join(sibling, 'MSG'), 'feat: message\n');

    assert.throws(
      () => box.git(sibling, '-c', `core.hooksPath=${hooksPath}`, 'hook', 'run', 'commit-msg', '--', 'MSG'),
      (error: unknown) => /not this checkout/.test(stderrOf(error)),
    );
    assert.equal(box.ranIn('commitlint'), null, 'commitlint ran in the owning checkout');
  } finally {
    box.dispose();
  }
});

test('the hooks fail rather than run tools when their own folder is outside any repository', () => {
  const box = hookSandbox();
  try {
    const committing = box.repo(join(box.scratch, 'committing'));
    const stray = join(box.scratch, 'stray', 'pkg');
    box.install(stray);
    writeFileSync(join(committing, 'a.txt'), 'x\n');
    box.git(committing, 'add', 'a.txt');

    for (const hook of ['pre-commit', 'commit-msg']) {
      const run = spawnSync('sh', [join(stray, '.vite-hooks', hook), '.git/COMMIT_EDITMSG'], {
        cwd: committing,
        encoding: 'utf8',
      });
      assert.notEqual(run.status, 0, `${hook} passed with hooks outside any repository`);
    }
    assert.equal(box.ranIn('vp'), null, 'vp staged ran with hooks outside any repository');
    assert.equal(box.ranIn('commitlint'), null, 'commitlint ran with hooks outside any repository');
  } finally {
    box.dispose();
  }
});
