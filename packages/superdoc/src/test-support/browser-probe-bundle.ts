import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';
import { build, type Alias, type Plugin, type Rollup } from 'vite-plus';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PROBE_ID = 'virtual:browser-probe';
const PROBE_GLOBAL = 'SuperDocBrowserProbe';

export type ProbeBuild = 'development' | 'library';

export interface BrowserProbeOptions {
  aliases?: Alias[];
  probeBuild: ProbeBuild;
}

export interface BrowserProbeRun {
  bundledPackages: string[];
  result: unknown;
  addedGlobals: string[];
}

interface BrowserProbe {
  runProbe: () => Promise<unknown>;
}

function probeEntryPlugin(source: string): Plugin {
  return {
    name: 'browser-probe-entry',
    resolveId(id) {
      return id === PROBE_ID ? `\0${PROBE_ID}` : null;
    },
    load(id) {
      return id === `\0${PROBE_ID}` ? source : null;
    },
  };
}

function isOutputChunk(output: Rollup.OutputChunk | Rollup.OutputAsset): output is Rollup.OutputChunk {
  return output.type === 'chunk';
}

function isBrowserProbe(value: unknown): value is BrowserProbe {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, 'runProbe') === 'function';
}

function packageName(moduleId: string): string | undefined {
  return [...moduleId.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)].at(-1)?.[1];
}

async function bundleBrowserProbe(source: string, { aliases = [], probeBuild }: BrowserProbeOptions) {
  const result = await build({
    configFile: false,
    root: PACKAGE_ROOT,
    logLevel: 'silent',
    plugins: [probeEntryPlugin(source)],
    resolve: { alias: aliases },
    define: {
      'process.env.NODE_ENV': probeBuild === 'development' ? JSON.stringify('development') : 'process.env.NODE_ENV',
    },
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input: PROBE_ID,
        preserveEntrySignatures: 'strict',
        output: { format: 'iife', name: PROBE_GLOBAL },
      },
    },
  });
  const outputs = Array.isArray(result)
    ? result.flatMap((entry) => entry.output)
    : 'output' in result
      ? result.output
      : [];
  const [chunk] = outputs.filter(isOutputChunk);
  if (!chunk) throw new Error('the browser probe build produced no chunk');
  const bundledPackages = [...new Set(chunk.moduleIds.map(packageName))]
    .filter((name): name is string => name !== undefined)
    .sort();
  return { bundledPackages, code: chunk.code };
}

export async function runBrowserProbe(source: string, options: BrowserProbeOptions): Promise<BrowserProbeRun> {
  const { bundledPackages, code } = await bundleBrowserProbe(source, options);
  const globalsBefore = new Set([...Object.keys(globalThis), PROBE_GLOBAL]);
  runInThisContext(code);
  const probe: unknown = Reflect.get(globalThis, PROBE_GLOBAL);
  Reflect.deleteProperty(globalThis, PROBE_GLOBAL);
  if (!isBrowserProbe(probe)) throw new Error('the browser probe bundle did not export runProbe');
  const readAddedGlobals = () => Object.keys(globalThis).filter((key) => !globalsBefore.has(key));
  try {
    const result = await probe.runProbe();
    return { bundledPackages, result, addedGlobals: readAddedGlobals().sort() };
  } finally {
    for (const key of readAddedGlobals()) Reflect.deleteProperty(globalThis, key);
  }
}
