import { createRequire } from 'node:module';

const stdlibRequire = createRequire(createRequire(import.meta.url).resolve('node-stdlib-browser/package.json'));

export const nodeStdlibEntries = {
  punycode: stdlibRequire.resolve('punycode/punycode.js'),
  string_decoder: stdlibRequire.resolve('string_decoder/lib/string_decoder.js'),
};

type NodeStdlibEntryName = keyof typeof nodeStdlibEntries;

function isNodeStdlibEntryName(name: string): name is NodeStdlibEntryName {
  return Object.hasOwn(nodeStdlibEntries, name);
}

export function resolveNodeStdlibEntry(source: string): string | null {
  const name = source.endsWith('/') ? source.slice(0, -1) : source;
  return isNodeStdlibEntryName(name) ? nodeStdlibEntries[name] : null;
}

interface NodeStdlibEntriesPlugin {
  name: string;
  enforce: 'pre';
  resolveId(source: string): { id: string } | null;
}

export function nodeStdlibEntriesPlugin(): NodeStdlibEntriesPlugin {
  return {
    name: 'node-stdlib-entries',
    enforce: 'pre',
    resolveId(source) {
      const id = resolveNodeStdlibEntry(source);
      return id ? { id } : null;
    },
  };
}
