import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { TestContext } from 'node:test';
import ts from 'typescript';
import type { FakeModules } from './superdoc-fakes.mts';

export type ModuleExports = Record<string, unknown>;
export type Callable = (...args: unknown[]) => unknown;

const registry = new Map<string, ModuleExports>();
const fakesByInstance = new Map<string, Map<string, string>>();
let generation = 0;

type SnippetRuntime = {
  resolveSync(specifier: string, from: string): string;
  plugin(plugin: {
    name: string;
    setup(builder: {
      onLoad(
        options: { filter: RegExp; namespace: string },
        load: (args: { path: string }) => { contents: string; loader: 'js' },
      ): void;
    }): void;
  }): void;
};
declare const Bun: SnippetRuntime;
const bun = typeof Bun === 'undefined' ? undefined : Bun;
const cssStub = 'data:text/javascript,export default ""';
const snippetNamespace = 'docs-test-module';
const fakeNamespace = 'docs-test-fake';
const bunCssStub = `${fakeNamespace}:style.js`;
const snippetUrl = (url: URL) => `${snippetNamespace}:${encodeURIComponent(url.href)}.js`;

function instanceOf(url: string | undefined): string | null {
  if (!url?.startsWith('file:')) return null;
  return new URL(url).searchParams.get('instance');
}

function isRelative(specifier: string): boolean {
  return specifier.startsWith('./') || specifier.startsWith('../');
}

Object.defineProperty(globalThis, Symbol.for('docs-test-fakes'), { value: registry });

function loadBunSnippet(runtime: SnippetRuntime, url: URL): string {
  const path = fileURLToPath(url);
  const instance = url.searchParams.get('instance');
  assert.ok(instance, 'Expected an isolated snippet instance');
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
  });
  const source = ts.createSourceFile('snippet.js', outputText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const edits: { start: number; end: number; value: string }[] = [];
  function replace(node: ts.Node, value: string) {
    edits.push({ start: node.getStart(source), end: node.getEnd(), value: JSON.stringify(value) });
  }
  const resolve = (specifier: string): string => {
    if (specifier.endsWith('.css')) return bunCssStub;
    const fake = fakesByInstance.get(instance)?.get(specifier);
    if (fake) return fake;
    const resolved = runtime.resolveSync(specifier, dirname(path));
    if (!isAbsolute(resolved)) return resolved;
    const dependency = pathToFileURL(resolved);
    if (!isRelative(specifier) || !/\.[cm]?[jt]sx?$/.test(resolved)) return dependency.href;
    dependency.searchParams.set('instance', instance);
    return snippetUrl(dependency);
  };
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier;
      if (specifier && ts.isStringLiteral(specifier)) replace(specifier, resolve(specifier.text));
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const specifier = node.arguments[0];
      if (specifier && ts.isStringLiteral(specifier)) replace(specifier, resolve(specifier.text));
    } else if (ts.isPropertyAccessExpression(node) && ts.isMetaProperty(node.expression) && node.name.text === 'url') {
      replace(node, url.href);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return edits
    .reverse()
    .reduce((code, { start, end, value }) => code.slice(0, start) + value + code.slice(end), outputText);
}

if (bun) {
  bun.plugin({
    name: 'Isolate documentation snippet imports',
    setup(builder) {
      builder.onLoad({ filter: /\.js$/, namespace: snippetNamespace }, ({ path }) => ({
        contents: loadBunSnippet(bun, new URL(decodeURIComponent(path.slice(0, -3)))),
        loader: 'js',
      }));
      builder.onLoad({ filter: /\.js$/, namespace: fakeNamespace }, ({ path }) => ({
        contents: path === 'style.js' ? 'export default "";' : fakeModuleSource(decodeURIComponent(path.slice(0, -3))),
        loader: 'js',
      }));
    },
  });
} else {
  const { registerHooks } = await import('node:module');
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.endsWith('.css')) return { url: cssStub, shortCircuit: true };
      const instance = instanceOf(context.parentURL);
      if (instance === null) return nextResolve(specifier, context);
      const fake = fakesByInstance.get(instance)?.get(specifier);
      if (fake) return { url: fake, shortCircuit: true };
      const resolved = nextResolve(specifier, context);
      if (!isRelative(specifier) || !resolved.url.startsWith('file:')) return resolved;
      const url = new URL(resolved.url);
      url.searchParams.set('instance', instance);
      return { ...resolved, url: url.href };
    },
  });
}

function fakeModuleSource(id: string): string {
  const exports = registry.get(id);
  assert.ok(exports, `Missing documentation snippet fake ${id}`);
  const lines = [`const fake = globalThis[Symbol.for('docs-test-fakes')].get(${JSON.stringify(id)});`];
  for (const name of Object.keys(exports)) {
    lines.push(
      name === 'default' ? 'export default fake.default;' : `export const ${name} = fake[${JSON.stringify(name)}];`,
    );
  }
  return lines.join('\n');
}

export async function importWithFakes(url: URL, fakes: FakeModules = {}): Promise<ModuleExports> {
  generation += 1;
  const instance = String(generation);
  fakesByInstance.set(
    instance,
    new Map(
      Object.entries(fakes).flatMap(([specifier, exports]) => {
        if (exports === undefined) return [];
        const id = `${instance}/${specifier}`;
        registry.set(id, exports);
        const url = bun
          ? `${fakeNamespace}:${encodeURIComponent(id)}.js`
          : `data:text/javascript,${encodeURIComponent(fakeModuleSource(id))}`;
        return [[specifier, url]];
      }),
    ),
  );
  const fresh = new URL(url);
  fresh.searchParams.set('instance', instance);
  const loaded: ModuleExports = await import(bun ? snippetUrl(fresh) : fresh.href);
  return loaded;
}

function isCallable(value: unknown): value is Callable {
  return typeof value === 'function';
}

export function callable(exports: ModuleExports, name: string): Callable {
  const value = exports[name];
  assert.ok(isCallable(value), `${name} must be a function`);
  return value;
}

export function setGlobals(t: TestContext, values: Record<string, unknown>): void {
  const originals = new Map(
    Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
  );
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  t.after(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
}
