const quotable = (name: string): string => String.raw`['"]?${name}['"]?`;

const DORNY_OPEN = new RegExp(String.raw`^(\s*)${quotable('filters')}:\s*[|>](?:[-+]?\d?|\d?[-+]?)\s*(?:#.*)?$`);
const KEY = quotable(String.raw`paths(-ignore)?`);
const PATHS_KEY = new RegExp(String.raw`^(\s*)${KEY}:\s*(?:#.*)?$`);
const PATHS_FLOW = new RegExp(String.raw`^(\s*)${KEY}:\s*\[(.*)$`);
const PATHS_INLINE = new RegExp(String.raw`(?:^|[{,]\s*)${quotable(String.raw`(paths(?:-ignore)?)`)}\s*:\s*\[`, 'g');
const PATHS_ANYWHERE = new RegExp(String.raw`(?:^|[\s{,])${quotable(String.raw`paths(?:-ignore)?`)}\s*:`);
const LIST_ENTRY = /^(\s*)-\s*(.+?)\s*$/;

export function globToRegExp(glob: string): RegExp {
  const atoms: string[] = [];
  for (let i = 0; i < glob.length; i += 1) {
    if (glob.startsWith('**/', i)) {
      atoms.push('(?:.*/)?');
      i += 2;
    } else if (glob.startsWith('**', i)) {
      atoms.push('.*');
      i += 1;
    } else if (glob[i] === '*') {
      atoms.push('[^/]*');
    } else if (glob[i] === '?' || glob[i] === '+') {
      const quantifier = glob[i] === '?' ? '?' : '+';
      const previous = atoms.pop();
      if (previous === undefined) atoms.push(`[^/]${quantifier}`);
      else atoms.push(`(?:${previous})${quantifier}`);
    } else if (glob[i] === '\\' && i + 1 < glob.length) {
      atoms.push(glob[i + 1].replace(/[.+*?^${}()|[\]\\]/g, '\\$&'));
      i += 1;
    } else if (glob[i] === '[') {
      const close = glob.indexOf(']', i + 1);
      if (close === -1) {
        atoms.push('\\[');
      } else {
        atoms.push(`[${glob.slice(i + 1, close).replace(/\\/g, '\\\\')}]`);
        i = close;
      }
    } else {
      atoms.push(glob[i].replace(/[.+^${}()|[\]\\]/g, '\\$&'));
    }
  }
  return new RegExp(`^${atoms.join('')}$`);
}

export function matchesSomething(
  glob: string,
  files: readonly string[],
  dirExists?: (dir: string) => boolean,
): boolean {
  const pattern = globToRegExp(glob);
  if (files.some((file) => pattern.test(file))) return true;

  if (!/[*?[]/.test(glob)) return false;

  const lastSlash = glob.lastIndexOf('/');
  const dir = lastSlash === -1 ? '' : glob.slice(0, lastSlash);
  const leaf = glob.slice(lastSlash + 1);
  if (!leaf.startsWith('*') || leaf.includes('**')) return false;
  if (dir === '' || dir === '**') return true;
  if (dir.includes('*')) return false;
  if (typeof dirExists === 'function') return dirExists(dir);
  return files.some((file) => file.startsWith(`${dir}/`));
}

function dornyEntryValues(raw: string): string[] {
  const mapping = raw.match(/^((?:added|modified|deleted)(?:\|(?:added|modified|deleted))*)\s*:\s*(.*)$/);
  const value = mapping ? mapping[2].trim() : raw;
  if (value.startsWith('[')) {
    const close = findFlowClose(value.slice(1));
    if (close !== -1) return splitFlowEntries(value.slice(1, close + 1));
  }
  return [value];
}

function stripComment(text: string): string {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '#') {
      return text.slice(0, i);
    }
  }
  return text;
}

function findFlowClose(text: string): number {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === ']') {
      return i;
    }
  }
  return -1;
}

function splitFlowEntries(text: string): string[] {
  const out: string[] = [];
  let quote: string | null = null;
  let current = '';
  for (const ch of text) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      if (current.trim()) out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

function unquote(raw: string): string {
  const value = raw.trim();
  const quoted = value.match(/^(['"])(.*?)\1\s*(?:#.*)?$/);
  return quoted ? quoted[2] : value.replace(/\s+#.*$/, '').trim();
}

export interface PathFilterEntry {
  glob: string;
  line: number;
}

export interface UnparsedPathFilter {
  line: number;
  text: string;
}

export function collectPathFilters(source: string): { entries: PathFilterEntry[]; unparsed: UnparsedPathFilter[] } {
  const lines = source.split('\n');
  const entries: PathFilterEntry[] = [];
  const unparsed: UnparsedPathFilter[] = [];

  let blockIndent: number | null = null;
  let ignoreIndent: number | null = null;
  let dornyIndent: number | null = null;
  let flowBuffer: string | null = null;
  let flowLine = 0;
  let flowIsIgnore = false;
  let inOnBlock = false;

  const push = (raw: string, index: number) => {
    const value = unquote(raw);
    if (value && !value.startsWith('!')) entries.push({ glob: value, line: index + 1 });
  };

  lines.forEach((line, index) => {
    const topLevel = line.match(/^['"]?([A-Za-z_][\w-]*)['"]?\s*:/);
    if (topLevel) inOnBlock = topLevel[1] === 'on';

    if (flowBuffer !== null) {
      const close = findFlowClose(line);
      flowBuffer += ` ${stripComment(close === -1 ? line : line.slice(0, close))}`;
      if (close === -1) return;
      if (!flowIsIgnore) for (const raw of splitFlowEntries(flowBuffer)) push(raw, flowLine);
      flowBuffer = null;
      return;
    }

    if (dornyIndent === null) {
      const open = line.match(DORNY_OPEN);
      if (open) {
        dornyIndent = open[1].length;
        blockIndent = null;
        return;
      }
    } else {
      const blank = line.trim() === '';
      if (!blank && line.search(/\S/) <= dornyIndent) {
        dornyIndent = null;
      } else {
        const entry = line.match(/^\s*-\s*(.+?)\s*$/);
        if (entry && !line.trimStart().startsWith('#')) {
          for (const value of dornyEntryValues(entry[1])) push(value, index);
        }
        return;
      }
    }

    if (ignoreIndent !== null) {
      const entry = line.match(LIST_ENTRY);
      if (entry && entry[1].length >= ignoreIndent) return;
      if (line.trim() === '' || line.trimStart().startsWith('#')) return;
      ignoreIndent = null;
    }

    if (blockIndent === null) {
      const flow = inOnBlock ? line.match(PATHS_FLOW) : null;
      if (flow) {
        const close = findFlowClose(flow[3]);
        if (close !== -1) {
          if (!flow[2]) for (const raw of splitFlowEntries(flow[3].slice(0, close))) push(raw, index);
          return;
        }
        flowIsIgnore = Boolean(flow[2]);
        flowLine = index;
        flowBuffer = stripComment(flow[3]);
        return;
      }
      const key = inOnBlock ? line.match(PATHS_KEY) : null;
      if (key) {
        blockIndent = key[2] ? null : key[1].length;
        ignoreIndent = key[2] ? key[1].length : null;
        return;
      }

      let inlineFound = false;
      if (inOnBlock) {
        for (const match of line.matchAll(PATHS_INLINE)) {
          const bodyStart = match.index + match[0].length;
          const close = findFlowClose(line.slice(bodyStart));
          if (close === -1) continue;
          inlineFound = true;
          if (match[1] === 'paths') {
            for (const raw of splitFlowEntries(line.slice(bodyStart, bodyStart + close))) {
              push(raw, index);
            }
          }
        }
      }
      if (inlineFound) return;

      if (inOnBlock && PATHS_ANYWHERE.test(line)) {
        unparsed.push({ line: index + 1, text: line.trim() });
      }
      return;
    }

    const entry = line.match(LIST_ENTRY);
    if (entry && entry[1].length >= blockIndent) {
      push(entry[2], index);
      return;
    }

    if (line.trim() === '' || line.trimStart().startsWith('#')) return;
    blockIndent = null;
  });

  if (flowBuffer !== null) {
    unparsed.push({ line: flowLine + 1, text: 'unterminated flow sequence' });
  }

  return { entries, unparsed };
}
