import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import type { TestContext } from 'node:test';
import type { FakeModules } from './superdoc-fakes.mts';

export type ModuleExports = Record<string, unknown>;
export type Callable = (...args: unknown[]) => unknown;

const FAKE_SCHEME = 'docs-test-fake:';
const registry = new Map<string, ModuleExports>();
const fakesByInstance = new Map<string, Map<string, string>>();
let generation = 0;

function instanceOf(url: string | undefined): string | null {
  if (!url?.startsWith('file:')) return null;
  return new URL(url).searchParams.get('instance');
}

function isRelative(specifier: string): boolean {
  return specifier.startsWith('./') || specifier.startsWith('../');
}

Object.defineProperty(globalThis, Symbol.for('docs-test-fakes'), { value: registry });

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export default ""', shortCircuit: true };
    const instance = instanceOf(context.parentURL);
    if (instance === null) return nextResolve(specifier, context);
    const fake = fakesByInstance.get(instance)?.get(specifier);
    if (fake) return { url: `${FAKE_SCHEME}${fake}`, shortCircuit: true };
    const resolved = nextResolve(specifier, context);
    if (!isRelative(specifier) || !resolved.url.startsWith('file:')) return resolved;
    const url = new URL(resolved.url);
    url.searchParams.set('instance', instance);
    return { ...resolved, url: url.href };
  },
  load(url, context, nextLoad) {
    if (!url.startsWith(FAKE_SCHEME)) return nextLoad(url, context);
    const id = url.slice(FAKE_SCHEME.length);
    const exports = registry.get(id);
    assert.ok(exports, `No fake module registered for ${id}`);
    const lines = [`const fake = globalThis[Symbol.for('docs-test-fakes')].get(${JSON.stringify(id)});`];
    for (const name of Object.keys(exports)) {
      lines.push(
        name === 'default' ? 'export default fake.default;' : `export const ${name} = fake[${JSON.stringify(name)}];`,
      );
    }
    return { format: 'module', source: lines.join('\n'), shortCircuit: true };
  },
});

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
        return [[specifier, id]];
      }),
    ),
  );
  const fresh = new URL(url);
  fresh.searchParams.set('instance', instance);
  const loaded: ModuleExports = await import(fresh.href);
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
