import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

export interface CssRule {
  scope: string[];
  declarations: [string, string][];
}

export interface VarCall {
  name: string;
  fallback: string | null;
}

export interface StyleSheetFile {
  file: string;
  css: string;
}

export interface ComponentLook {
  scopedDeclarations: Record<string, Record<string, string>>;
  fallbackOnlyTokens: Record<string, string[]>;
  fallbackMismatches: string[];
}

const NO_FALLBACK = '(no fallback)';
const PRESET_CLASS = /\.sd-theme-[\w-]+/g;
const ATTRIBUTE_SELECTOR = /\[(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\]"'])*\]/g;

export function normalizeValue(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s*,\s*/g, ', ')
    .trim();
}

function skipString(css: string, index: number): number {
  const quote = css[index];
  let end = index + 1;
  while (end < css.length && css[end] !== quote) end += css[end] === '\\' ? 2 : 1;
  return end;
}

function matchingBrace(css: string, open: number): number {
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    const char = css[index];
    if (char === '"' || char === "'") index = skipString(css, index);
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return index;
  }
  return css.length;
}

function declaration(segment: string): [string, string] | null {
  const colon = segment.indexOf(':');
  if (colon === -1) return null;
  const property = segment.slice(0, colon).trim();
  if (!/^-?-?[\w-]+$/.test(property)) return null;
  return [property, normalizeValue(segment.slice(colon + 1).replace(/!important\s*$/, ''))];
}

export function cssRules(source: string, scope: string[] = []): CssRule[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  const declarations: [string, string][] = [];
  let start = 0;
  let parens = 0;
  for (let index = 0; index < css.length; index += 1) {
    const char = css[index];
    if (char === '"' || char === "'") index = skipString(css, index);
    else if (char === '(') parens += 1;
    else if (char === ')') parens -= 1;
    else if (char === ';' && parens === 0) {
      const found = declaration(css.slice(start, index));
      if (found) declarations.push(found);
      start = index + 1;
    } else if (char === '{' && parens === 0) {
      const close = matchingBrace(css, index);
      const prelude = normalizeValue(css.slice(start, index));
      rules.push(...cssRules(css.slice(index + 1, close), [...scope, prelude]));
      index = close;
      start = close + 1;
    }
  }
  const last = declaration(css.slice(start));
  if (last) declarations.push(last);
  return declarations.length ? [{ scope, declarations }, ...rules] : rules;
}

function callEnd(css: string, open: number): number {
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '(') depth += 1;
    else if (css[index] === ')' && --depth === 0) return index;
  }
  return css.length;
}

function splitVarArguments(body: string): VarCall | null {
  let depth = 0;
  for (let index = 0; index < body.length; index += 1) {
    if (body[index] === '(') depth += 1;
    else if (body[index] === ')') depth -= 1;
    else if (body[index] === ',' && depth === 0) {
      return { name: body.slice(0, index).trim(), fallback: normalizeValue(body.slice(index + 1)) };
    }
  }
  const name = body.trim();
  return name ? { name, fallback: null } : null;
}

export function varCalls(css: string): VarCall[] {
  const calls: VarCall[] = [];
  for (const { index: start } of css.matchAll(/var\(\s*--sd-/g)) {
    const call = splitVarArguments(css.slice(start + 4, callEnd(css, start + 3)));
    if (call && /^--sd-[\w-]+$/.test(call.name)) calls.push(call);
  }
  return calls;
}

export function resolveValue(value: string, declared: ReadonlyMap<string, string>, seen: string[] = []): string {
  let out = '';
  let index = 0;
  for (let start = value.indexOf('var(', index); start !== -1; start = value.indexOf('var(', index)) {
    const end = callEnd(value, start + 3);
    const call = splitVarArguments(value.slice(start + 4, end));
    out += value.slice(index, start);
    const own = call ? declared.get(call.name) : undefined;
    if (call && own !== undefined && own.trim() !== 'initial' && !seen.includes(call.name))
      out += resolveValue(own, declared, [...seen, call.name]);
    else if (call?.fallback != null) out += resolveValue(call.fallback, declared, seen);
    else out += `unset(${call?.name ?? ''})`;
    index = end + 1;
  }
  return normalizeValue(out + value.slice(index));
}

export function sameLook(a: string, b: string): boolean {
  const canonical = (value: string) => value.toLowerCase().replace(/#([\da-f])([\da-f])([\da-f])\b/g, '#$1$1$2$2$3$3');
  return canonical(a) === canonical(b);
}

export function styleSource(file: string, text: string): string {
  if (!file.endsWith('.vue')) return text;
  return [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join('\n');
}

export function importChain(entry: string): StyleSheetFile[] {
  const css = readFileSync(entry, 'utf-8');
  const imported = [...css.matchAll(/@import\s+['"]([^'"]+)['"]\s*;/g)].flatMap(([, target]) =>
    importChain(resolve(dirname(entry), target)),
  );
  return [...imported, { file: entry, css }];
}

export const isRootScope = (scope: string[]): boolean => scope.length === 1 && [':root', 'html'].includes(scope[0]);
function selectorList(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < selector.length; index += 1) {
    if (selector[index] === '(') depth += 1;
    else if (selector[index] === ')') depth -= 1;
    else if (selector[index] === ',' && depth === 0) {
      parts.push(selector.slice(start, index));
      start = index + 1;
    }
  }
  return [...parts, selector.slice(start)].map((part) => part.trim());
}

function withoutFunctionalPseudoClasses(selector: string): string {
  let out = '';
  for (let index = 0; index < selector.length; index += 1) {
    const pseudo = selector.slice(index).match(/^:[\w-]+\(/);
    if (pseudo) index = callEnd(selector, index + pseudo[0].length - 1);
    else out += selector[index];
  }
  return out;
}

function needsPreset(selector: string): boolean {
  const plain = withoutFunctionalPseudoClasses(selector.replace(ATTRIBUTE_SELECTOR, '[]'));
  const last = [...plain.matchAll(PRESET_CLASS)].at(-1);
  return last !== undefined && !/^[^\s>+~]*\s*[+~]/.test(plain.slice(last.index));
}

/**
 * True when every selector in the list needs a preset class on the element or an ancestor. A preset class inside a
 * functional pseudo-class (`:not()`, `:is()`, `:where()`, `:has()`) or on a sibling (`+` or `~` right after the
 * preset compound) does not count.
 */
export const isPresetSelector = (selector: string): boolean =>
  !selector.startsWith('@') && selectorList(selector).every(needsPreset);
export const isPresetScope = (scope: string[]): boolean => scope.some(isPresetSelector);

export interface ThemePreset {
  name: string;
  className: string;
  tokens: string[];
}

function presetClasses(scope: string[]): string[] {
  const selectors = scope.filter(isPresetSelector).flatMap(selectorList);
  const classes = selectors.flatMap((selector) => withoutFunctionalPseudoClasses(selector).match(PRESET_CLASS) ?? []);
  return [...new Set(classes)].map((className) => className.slice(1));
}

export function themePresets(css: string): ThemePreset[] {
  const tokensByClass = new Map<string, Set<string>>();
  for (const { scope, declarations } of cssRules(css)) {
    for (const className of presetClasses(scope)) {
      const tokens = tokensByClass.get(className) ?? new Set<string>();
      for (const [property] of declarations) if (property.startsWith('--sd-')) tokens.add(property);
      tokensByClass.set(className, tokens);
    }
  }
  return [...tokensByClass].map(([className, tokens]) => ({
    name: className.replace(/^sd-theme-/, ''),
    className,
    tokens: [...tokens],
  }));
}

export function rootDeclarations(sheets: StyleSheetFile[]): Map<string, string> {
  const declared = new Map<string, string>();
  for (const { css } of sheets) {
    for (const rule of cssRules(css).filter(({ scope }) => isRootScope(scope))) {
      for (const [property, value] of rule.declarations) {
        if (property.startsWith('--sd-')) declared.set(property, value);
      }
    }
  }
  return declared;
}

export function styleFiles(dir: string, skip: (file: string) => boolean = () => false): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(vue|css)$/.test(file))
    .map((file) => join(dir, file))
    .filter((file) => !skip(file))
    .sort();
}

const sortedRecord = <T>(entries: Iterable<[string, T]>): Record<string, T> =>
  Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b)));

/**
 * Records every non-preset `--sd-*` declaration and `var(--sd-*)` fallback in `files`, keyed by the file, selector and
 * property that uses it. Bare `:root`/`html` rules in `rootCaptured` files are skipped: `rootDeclarations` records them.
 */
export function componentLook(
  files: string[],
  declared: ReadonlyMap<string, string>,
  relativeTo: string,
  rootCaptured: ReadonlySet<string> = new Set(),
): ComponentLook {
  const scoped = new Map<string, Record<string, string>>();
  const fallbackOnly = new Map<string, Set<string>>();
  const mismatches = new Set<string>();
  for (const file of files) {
    const name = relative(relativeTo, file).split(sep).join('/');
    const css = styleSource(file, readFileSync(file, 'utf-8'));
    for (const rule of cssRules(css)) {
      if (isPresetScope(rule.scope) || (rootCaptured.has(file) && isRootScope(rule.scope))) continue;
      const site = `${name} ${rule.scope.join(' ')}`;
      const tokens = rule.declarations.filter(([property]) => property.startsWith('--sd-'));
      if (tokens.length) scoped.set(site, { ...scoped.get(site), ...Object.fromEntries(tokens) });
      for (const [property, value] of rule.declarations) {
        const calls = varCalls(value);
        const seen = new Map<string, number>();
        for (const { name: token, fallback } of calls) {
          seen.set(token, (seen.get(token) ?? 0) + 1);
          const repeated = calls.filter((call) => call.name === token).length > 1;
          const use = repeated ? `${property} #${seen.get(token)}` : property;
          const own = declared.get(token);
          if (own === undefined) {
            const values = fallbackOnly.get(token) ?? new Set<string>();
            values.add(`${site} { ${use} }: ${fallback === null ? NO_FALLBACK : resolveValue(fallback, declared)}`);
            fallbackOnly.set(token, values);
            continue;
          }
          if (fallback === null) continue;
          const effective = resolveValue(own, declared, [token]);
          const written = resolveValue(fallback, declared);
          if (!sameLook(effective, written))
            mismatches.add(`${site} { ${use} }: ${token} falls back to ${written}, declared ${effective}`);
        }
      }
    }
  }
  return {
    scopedDeclarations: sortedRecord(scoped),
    fallbackOnlyTokens: sortedRecord([...fallbackOnly].map(([token, values]) => [token, [...values].sort()])),
    fallbackMismatches: [...mismatches].sort(),
  };
}
