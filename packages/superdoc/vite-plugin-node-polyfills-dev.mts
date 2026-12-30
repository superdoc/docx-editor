const VIRTUAL_ID = 'virtual:superdoc-node-globals';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`;
const GLOBAL_IMPORT = `import "${VIRTUAL_ID}";\n`;
const JS_REQUEST_RE = /\.[cm]?[jt]sx?(?:$|\?)/;
const VUE_SCRIPT_REQUEST_RE = /\.vue\?(?:.*&)?type=script(?:&|$)/;

const DEV_GLOBALS_MODULE = `
import __buffer_polyfill from 'vite-plugin-node-polyfills/shims/buffer';
import __global_polyfill from 'vite-plugin-node-polyfills/shims/global';
import __process_polyfill from 'vite-plugin-node-polyfills/shims/process';

globalThis.Buffer = globalThis.Buffer || __buffer_polyfill;
globalThis.global = globalThis.global || __global_polyfill;
globalThis.process = globalThis.process || __process_polyfill;
`;

const shouldInjectDevGlobals = (id: string): boolean => {
  if (!id || id.startsWith('\0')) return false;
  if (id === VIRTUAL_ID || id === RESOLVED_VIRTUAL_ID) return false;
  if (id.includes('/vite-plugin-node-polyfills/')) return false;
  return JS_REQUEST_RE.test(id) || VUE_SCRIPT_REQUEST_RE.test(id);
};

interface DevNodeGlobalsPlugin {
  name: string;
  apply: 'serve' | 'build';
  enforce: 'post';
  resolveId(id: string): string | null;
  load(id: string): string | null;
  transform(code: string, id: string): { code: string; map: null } | null;
}

export function devNodeGlobalsPlugin({ apply = 'serve' }: { apply?: 'serve' | 'build' } = {}): DevNodeGlobalsPlugin {
  return {
    name: 'superdoc-dev-node-globals',
    apply,
    enforce: 'post',
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID;
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_ID) return DEV_GLOBALS_MODULE;
      return null;
    },
    transform(code, id) {
      if (!shouldInjectDevGlobals(id)) return null;
      if (code.startsWith(GLOBAL_IMPORT)) return null;
      return {
        code: `${GLOBAL_IMPORT}${code}`,
        map: null,
      };
    },
  };
}
