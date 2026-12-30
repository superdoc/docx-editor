import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { compileFunction } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createApp, defineComponent, EffectScope, h, nextTick, render, version as appVueVersion } from 'vue';
import type { App } from 'vue';

import type { DocumentSlice, SuperDocLike } from './types.js';

type Bindings = typeof import('./vue.js');
const isVueModule = (file: string): boolean => /[\\/]node_modules[\\/](?:vue|@vue)[\\/]/.test(file);

const apps: App[] = [];

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  if (!process.versions.bun) {
    vi.doUnmock('vue');
    vi.resetModules();
  }
});

function evaluateNestedVueCopySharingTheCurrentInstance(): typeof import('vue') {
  const require = createRequire(import.meta.url);
  const cached = Object.entries(require.cache).filter(([file]) => isVueModule(file));
  for (const [file] of cached) delete require.cache[file];
  try {
    return require('vue') as typeof import('vue');
  } finally {
    for (const file of Object.keys(require.cache)) if (isVueModule(file)) delete require.cache[file];
    for (const [file, module] of cached) require.cache[file] = module;
  }
}

function loadVueWithPrivateCache(): typeof import('vue') {
  const cache = new Map<string, { exports: unknown }>();
  const load = (file: string): unknown => {
    const cached = cache.get(file);
    if (cached) return cached.exports;
    const module = { exports: {} as unknown };
    cache.set(file, module);
    const localRequire = createRequire(file);
    const requireDependency = (id: string) => {
      const dependency = localRequire.resolve(id);
      return isVueModule(dependency) ? load(dependency) : localRequire(id);
    };
    const evaluate = compileFunction(
      readFileSync(file, 'utf8'),
      ['exports', 'require', 'module', '__filename', '__dirname'],
      { filename: file },
    );
    evaluate(module.exports, requireDependency, module, file, dirname(file));
    return module.exports;
  };
  return load(createRequire(import.meta.url).resolve('vue')) as typeof import('vue');
}

function loadBunBindingsWithSeparateVue(): Bindings {
  const separateVue = loadVueWithPrivateCache();
  expect(separateVue.EffectScope).not.toBe(EffectScope);
  const bunRuntime = (
    globalThis as typeof globalThis & {
      Bun: { resolveSync(specifier: string, from: string): string };
    }
  ).Bun;
  const path = bunRuntime.resolveSync('./vue.ts', dirname(fileURLToPath(import.meta.url)));
  const require = createRequire(path);
  const ts = require('typescript') as typeof import('typescript');
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext },
  });

  const module = { exports: {} };
  const requireDependency = (specifier: string) =>
    specifier === 'vue' ? separateVue : require(bunRuntime.resolveSync(specifier, dirname(path)));
  const evaluate = compileFunction(outputText, ['exports', 'require', 'module'], { filename: path });
  evaluate(module.exports, requireDependency, module);
  return module.exports as Bindings;
}

async function importBindingsWithSeparateVue(): Promise<Bindings> {
  if (process.versions.bun) return loadBunBindingsWithSeparateVue();
  const separateVue = evaluateNestedVueCopySharingTheCurrentInstance();
  vi.resetModules();
  vi.doMock('vue', () => separateVue);
  return import('./vue.js');
}

function documentSource(initial: DocumentSlice) {
  let current = initial;
  const listeners = new Set<(value: DocumentSlice) => void>();
  return {
    source: {
      getSnapshot: () => current,
      observe(listener: (value: DocumentSlice) => void) {
        listeners.add(listener);
        listener(current);
        return () => listeners.delete(listener);
      },
    },
    set(next: DocumentSlice) {
      current = next;
      for (const listener of listeners) listener(next);
    },
  };
}

function mountDocumentStatus(bindings: Bindings): { element: HTMLElement; setSuperDoc: (host: SuperDocLike) => void } {
  let setSuperDoc!: (host: SuperDocLike) => void;
  const Status = defineComponent({
    setup() {
      const document = bindings.useSuperDocDocument();
      return () => h('p', `ready=${document.value.ready} mode=${document.value.mode}`);
    },
  });
  const app = createApp(
    defineComponent({
      setup() {
        setSuperDoc = bindings.provideSuperDocUI().setSuperDoc;
        return () => h(Status);
      },
    }),
  );
  const element = document.createElement('div');
  document.body.append(element);
  app.mount(element);
  apps.push(app);
  return { element, setSuperDoc };
}

function hostWithDocument(source: ReturnType<typeof documentSource>['source']): SuperDocLike {
  return { ui: { document: source } } as unknown as SuperDocLike;
}

describe('superdoc/ui/vue with the Vue copy of the app', () => {
  it('renders document updates and reports nothing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bindings = await import('./vue.js');
    const document = documentSource({ ready: false, mode: null, dirty: false });
    const { element, setSuperDoc } = mountDocumentStatus(bindings);

    setSuperDoc(hostWithDocument(document.source));
    await nextTick();
    document.set({ ready: true, mode: 'editing', dirty: false });
    await nextTick();

    expect(element.textContent).toBe('ready=true mode=editing');
    expect(error).not.toHaveBeenCalled();
  });
});

describe('superdoc/ui/vue with a separate Vue copy (SD-8693)', () => {
  it('leaves the rendered document state stale, proving the harness is a real duplicate', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bindings = await importBindingsWithSeparateVue();
    const document = documentSource({ ready: false, mode: null, dirty: false });
    const { element, setSuperDoc } = mountDocumentStatus(bindings);

    setSuperDoc(hostWithDocument(document.source));
    await nextTick();
    document.set({ ready: true, mode: 'editing', dirty: false });
    await nextTick();

    expect(element.textContent).toBe('ready=false mode=null');
  });

  it('reports the duplicate once, naming both Vue versions', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bindings = await importBindingsWithSeparateVue();

    mountDocumentStatus(bindings);
    mountDocumentStatus(bindings);

    expect(error).toHaveBeenCalledTimes(1);
    const [message] = error.mock.calls[0] as [string];
    expect(message).toContain('[superdoc/ui/vue]');
    expect(message).toContain(`Vue ${appVueVersion}`);
    expect(message).toMatch(/separate copy of Vue \d+\.\d+\.\d+/);
    expect(message).toContain('npm ls vue');
  });

  it('still mounts a root rendered with render(), which has no app', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bindings = await importBindingsWithSeparateVue();
    const Root = defineComponent({
      setup() {
        bindings.provideSuperDocUI();
        return () => h('p', 'mounted');
      },
    });
    const element = document.createElement('div');
    document.body.append(element);

    render(h(Root), element);

    expect(element.textContent).toBe('mounted');
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toContain('renders with another copy of Vue');
    render(null, element);
  });
});
