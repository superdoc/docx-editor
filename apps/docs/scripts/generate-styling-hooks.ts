import { readdirSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEPRECATED_CLASS_ALIASES } from '../../../packages/superdoc/src/components/deprecated-class-aliases.js';
import themeTokenIndex from '../generated/theme-token-index.json';
import type { StylingHookArea, StylingHookComponent, StylingHooks } from '../lib/styling-hooks';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = resolve(appRoot, '../..');
const outputPath = resolve(appRoot, 'generated/styling-hooks.json');
const toolbarRoot = 'packages/superdoc/src/internal/toolbar';
const componentRoots = ['packages/superdoc/src/components', toolbarRoot, 'shared/common/components'];
const appShell = 'packages/superdoc/src/SuperDoc.vue';
const appShellRootHook = /^superdoc(?:--[\w-]+)?$/;
const deprecatedComponents = new Set(['AIWriter']);
const toolbarItems = { file: `${toolbarRoot}/built-in/default-items.ts`, component: 'ToolbarButton' };
const engineClass = /^sd-v2-/;
const wrapperTags = new Set(['template', 'Teleport', 'Transition', 'TransitionGroup', 'KeepAlive']);
const voidTags = new Set(['area', 'br', 'col', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);

const areaByFolder: Readonly<Record<string, StylingHookArea>> = {
  toolbar: 'toolbar',
  CommentsLayer: 'comments',
  comments: 'comments',
  dialogs: 'dialogs',
  popovers: 'popovers',
  pickers: 'pickers',
  menu: 'menus',
  overlays: 'on-page',
  editor: 'on-page',
  ui: 'parts',
  surfaces: 'containers',
  PdfViewer: 'pdf-viewer',
  Whiteboard: 'whiteboard',
};

const CLASS_TOKEN = /^-?[_a-zA-Z][\w-]*$/;
const VARIABLE_READ = /var\(\s*(--sd-[\w-]+)/g;
const CLASS_SUPPLYING_CALLS = new Set(['concat', 'push', 'unshift']);

function fail(file: string, message: string): never {
  throw new Error(`${file}: ${message}`);
}

function vueFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : vueFiles(path);
      return entry.name.endsWith('.vue') ? [path] : [];
    })
    .sort();
}

function areaOf(file: string): StylingHookArea {
  if (file === appShell) return 'app-shell';
  if (file.startsWith(`${toolbarRoot}/`)) return 'toolbar';
  const root = componentRoots.find((dir) => file.startsWith(`${dir}/`));
  const folder = root ? file.slice(root.length + 1).split('/')[0] : '';
  const area = areaByFolder[folder];
  if (!area) fail(file, `add the ${folder || 'top-level'} folder to areaByFolder in generate-styling-hooks.ts`);
  return area;
}

function blocks(text: string) {
  const template = text.match(/<template\b[^>]*>([\s\S]*)<\/template>/)?.[1]?.replace(/<!--[\s\S]*?-->/g, '') ?? '';
  const style = [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join('\n');
  const script = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1])
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  return { template, style, script };
}

const withoutConditionStrings = (binding: string) =>
  binding
    .replace(/(?:[=!]==?|(?<!=)[<>]=?)\s*'[^']*'/g, '')
    .replace(/'[^']*'\s*(?:[=!]==?|[<>]=?)/g, '')
    .replace(/([\w$]+)\s*\(\s*'[^']*'\s*\)/g, (call, name) => (CLASS_SUPPLYING_CALLS.has(name) ? call : ''));

const slot = '\u0000';

function patternOf(token: string): RegExp {
  const parts = token.split(slot).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${parts.join('[\\w-]+')}$`);
}

function literalTokens(literal: string): string[] {
  return literal
    .replace(/\$\{[^}]*\}/g, slot)
    .split(/\s+/)
    .filter(Boolean);
}

type Rendered = { names: Set<string>; patterns: RegExp[]; computed: boolean; passed: Set<string> };

function expressionAt(text: string, start: number): string {
  const open = text[start];
  if (open === "'" || open === '`') return text.slice(start, text.indexOf(open, start + 1) + 1);
  if (open !== '[' && open !== '{') return '';
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === '[' || text[index] === '{') depth += 1;
    else if ((text[index] === ']' || text[index] === '}') && --depth === 0) return text.slice(start, index + 1);
  }
  return text.slice(start);
}

function addBinding(rendered: Rendered, raw: string, { keys }: { keys: boolean }) {
  const add = (text: string) =>
    text.split(/\s+/).forEach((token) => CLASS_TOKEN.test(token) && rendered.names.add(token));
  const binding = withoutConditionStrings(raw);
  for (const [, quoted] of binding.matchAll(/'([^']*)'/g)) add(quoted);
  for (const [, literal] of binding.matchAll(/`([^`]*)`/g)) {
    for (const token of literalTokens(literal)) {
      if (!token.includes(slot)) add(token);
      else {
        rendered.patterns.push(patternOf(token));
        const prefix = token.match(/^(sd-[\w-]*)\u0000$/)?.[1];
        if (prefix) rendered.names.add(`[class*="${prefix}"]`);
      }
    }
  }
  if (keys) for (const [, key] of binding.matchAll(/[{,]\s*([A-Za-z_][\w-]*)\s*:/g)) rendered.names.add(key);
}

function attributeClasses(attributes: string): Rendered {
  const rendered: Rendered = { names: new Set(), patterns: [], computed: false, passed: new Set() };
  const passed: Rendered = { names: rendered.passed, patterns: rendered.patterns, computed: false, passed: new Set() };
  for (const [, value] of attributes.matchAll(/\sclass="([^"]*)"/g))
    addBinding(rendered, `'${value}'`, { keys: false });
  for (const [, name, raw] of attributes.matchAll(/\s(?::|v-bind:)([\w-]+)="([^"]*)"/g)) {
    if (name === 'class') {
      addBinding(rendered, raw, { keys: true });
      if (/^\s*[A-Za-z_$][\w$.]*\s*$/.test(raw)) rendered.computed = true;
    } else if (name === 'classes') addBinding(passed, raw, { keys: false });
    else {
      for (const match of raw.matchAll(/\bclass:\s*/g)) {
        addBinding(passed, expressionAt(raw, (match.index ?? 0) + match[0].length), { keys: true });
      }
    }
  }
  for (const [, part] of attributes.matchAll(/\sdata-sd-part="([^"]+)"/g))
    rendered.names.add(`[data-sd-part="${part}"]`);
  return rendered;
}

function toolbarItemClasses(): string[] {
  const source = readFileSync(resolve(publicRoot, toolbarItems.file), 'utf8');
  return [...source.matchAll(/\bclassName:\s*(['`])(.*?)\1/g)].flatMap(([, , value]) =>
    literalTokens(value).filter((token) => token.startsWith('sd-') && !token.includes(slot)),
  );
}

function rootTags(template: string): string[] {
  const roots: string[] = [];
  let depth = 0;
  for (const match of template.matchAll(/<(\/?)([A-Za-z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    const [, closing, tag, attributes, selfClosing] = match;
    if (wrapperTags.has(tag)) continue;
    if (closing) depth -= 1;
    else {
      if (depth === 0) roots.push(attributes);
      if (!selfClosing && !voidTags.has(tag)) depth += 1;
    }
  }
  return roots;
}

function scriptClasses(script: string): Rendered {
  const rendered: Rendered = { names: new Set(), patterns: [], computed: false, passed: new Set() };
  for (const [, quoted] of script.matchAll(/'(sd-[\w-]+)'/g)) rendered.names.add(quoted);
  for (const [, literal] of script.matchAll(/`(sd-[^`]*)`/g)) {
    for (const token of literalTokens(literal)) {
      if (token.includes(slot)) rendered.patterns.push(patternOf(token));
      else if (CLASS_TOKEN.test(token)) rendered.names.add(token);
    }
  }
  return rendered;
}

function styleClasses(style: string): Set<string> {
  const css = style.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...css.matchAll(/([^{}]+)\{/g)]
    .map(([, prelude]) => prelude.trim())
    .filter((prelude) => prelude && !prelude.startsWith('@'))
    .map((prelude) => prelude.replace(/\[[^\]]*\]/g, '').replace(/url\([^)]*\)/g, ''));
  return new Set(
    selectors.flatMap((selector) => [...selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(([, name]) => name)),
  );
}

function isAliasOf(file: string) {
  const aliases = DEPRECATED_CLASS_ALIASES[file] ?? [];
  return (name: string) =>
    aliases.some(([old]) => old === name || (old.endsWith('--*') && name.startsWith(old.slice(0, -1))));
}

const hookFilter = (file: string) => {
  const isAlias = isAliasOf(file);
  return (name: string) =>
    name.startsWith('[data-sd-part=') ||
    name.startsWith('[class*="sd-') ||
    (name.startsWith('sd-') && !engineClass.test(name) && !isAlias(name));
};

const currentVariables = new Set(
  themeTokenIndex.filter(({ deprecated }) => deprecated === null).map(({ name }) => name),
);

function componentVariables({ template, style, script }: ReturnType<typeof blocks>): string[] {
  const code = [template, style.replace(/\/\*[\s\S]*?\*\//g, ''), script].join('\n');
  const read = new Set([...code.matchAll(VARIABLE_READ)].map(([, name]) => name));
  return [...read].filter((name) => currentVariables.has(name)).sort();
}

const selector = (name: string) => (name.startsWith('[') ? name : `.${name}`);
const sortHooks = (names: Iterable<string>, isHook: (name: string) => boolean) =>
  [...new Set([...names].filter(isHook))]
    .sort((a, b) => Number(a.startsWith('[')) - Number(b.startsWith('[')) || a.localeCompare(b))
    .map(selector);

function componentHooks(path: string): StylingHookComponent | null {
  const file = relative(publicRoot, path).split(sep).join('/');
  const component = basename(path, '.vue');
  const area = areaOf(file);
  if (deprecatedComponents.has(component)) return null;
  const source = blocks(readFileSync(path, 'utf8'));
  const { template, style, script } = source;
  const roots = rootTags(template);
  const root = attributeClasses(roots.join(' '));
  const rest = attributeClasses(roots.reduce((text, attributes) => text.replace(attributes, ''), template));
  const scripted = scriptClasses(script);
  const styled = styleClasses(style);
  const rootPatterns = [...root.patterns, ...(root.computed ? scripted.patterns : [])];
  const partPatterns = [...rest.patterns, ...(root.computed ? [] : scripted.patterns)];
  const rootNames = new Set([
    ...root.names,
    ...(root.computed ? scripted.names : []),
    ...(component === toolbarItems.component ? toolbarItemClasses() : []),
  ]);
  for (const name of styled) if (rootPatterns.some((pattern) => pattern.test(name))) rootNames.add(name);
  const scriptedParts = root.computed ? [] : [...scripted.names].filter((name) => styled.has(name));
  const partNames = new Set(
    [...rest.names, ...rest.passed, ...root.passed, ...scriptedParts].filter((name) => !rootNames.has(name)),
  );
  for (const name of styled) {
    if (!rootNames.has(name) && partPatterns.some((pattern) => pattern.test(name))) partNames.add(name);
  }
  const isHook = hookFilter(file);
  const isRootHook = (name: string) => isHook(name) || (file === appShell && appShellRootHook.test(name));
  return {
    component,
    area,
    root: sortHooks(rootNames, isRootHook),
    parts: sortHooks(partNames, isHook),
    variables: componentVariables(source),
  };
}

const components = [
  ...componentRoots.flatMap((dir) => vueFiles(resolve(publicRoot, dir))),
  resolve(publicRoot, appShell),
]
  .map(componentHooks)
  .filter((entry): entry is StylingHookComponent => entry !== null)
  .sort((a, b) => a.component.localeCompare(b.component));

const names = components.map(({ component }) => component);
const duplicate = names.find((name, index) => names.indexOf(name) !== index);
if (duplicate) fail(duplicate, 'two built-in UI components share this name');

const deprecatedClasses = Object.entries(DEPRECATED_CLASS_ALIASES)
  .flatMap(([owner, pairs]) =>
    pairs.map(([name, replacement]) => ({ name: `.${name}`, replacement, area: areaOf(owner) })),
  )
  .sort((a, b) => a.name.localeCompare(b.name) || a.replacement.localeCompare(b.replacement));

const hooks: StylingHooks = { components, deprecatedClasses };
await writeFile(outputPath, `${JSON.stringify(hooks, null, 2)}\n`, 'utf8');
console.log(
  `Generated styling hooks: ${components.length} components, ${deprecatedClasses.length} deprecated class names.`,
);
