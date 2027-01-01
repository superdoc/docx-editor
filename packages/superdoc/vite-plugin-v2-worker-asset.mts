import path from 'node:path';
import { createHash } from 'node:crypto';

const WORKER_DATA_URL_RE = /(["'])data:text\/javascript(?:;charset=utf-8)?;base64,([A-Za-z0-9+/=]+)\1/g;
const WORKER_ASSET_FILE_RE = /^assets\/(?:browser|collaboration|review-index|dom)-worker-entry-[A-Za-z0-9_-]+\.js$/;
const WORKER_URL_GLOBAL = '__SUPERDOC_V2_BROWSER_WORKER_URL__';
const WORKER_URL_PRELUDE_MARKER = '__SUPERDOC_V2_BROWSER_WORKER_URL_PRELUDE__';
const BROWSER_WORKER_ASSET_SPECIFIER_RE = /(["'])([^"']*browser-worker-entry-[A-Za-z0-9_-]+\.js)\1/g;
const IMPORT_META_URL_OR_SUBSTITUTED_RE = /import\.meta\.url|\{\}\.url/;
const OPTIONAL_STRING_COERCION = '(?:""\\s*\\+\\s*)?';
const VITE_NESTED_WORKER_ASSET_RE = new RegExp(
  'new Worker\\(\\s*new URL\\(\\s*(?:\\/\\* @vite-ignore \\*\\/\\s*)?' +
    OPTIONAL_STRING_COERCION +
    'new URL\\(\\s*(["\'])([^"\']*(?:browser|collaboration|review-index|dom)-worker-entry-[^"\']+\\.js)\\1\\s*,' +
    `\\s*${OPTIONAL_STRING_COERCION}(?:${IMPORT_META_URL_OR_SUBSTITUTED_RE.source})\\s*\\)\\.href\\s*,` +
    `\\s*${OPTIONAL_STRING_COERCION}(?:${IMPORT_META_URL_OR_SUBSTITUTED_RE.source})\\s*\\)\\s*,\\s*` +
    `(\\{\\s*type\\s*:\\s*(["'])module\\4(?:\\s*,\\s*name\\s*:\\s*(["'])[^"']+\\5)?\\s*\\})\\s*\\)`,
  'g',
);
const VITE_STATIC_WORKER_ASSET_RE =
  /new Worker\(\s*new URL\(\s*(?:\/\* @vite-ignore \*\/\s*)?(["'])([^"']*(?:browser|collaboration|review-index|dom)-worker-entry-[^"']+\.js)\1\s*,/g;
const VITE_STATIC_WORKER_IMPORT_META_BASE_RE = new RegExp(
  '(new Worker\\(\\s*new URL\\(\\s*(?:\\/\\* @vite-ignore \\*\\/\\s*)?' +
    '["\'][^"\']*(?:browser|collaboration|review-index|dom)-worker-entry-[^"\']+\\.js["\']\\s*,\\s*)' +
    `(?:${IMPORT_META_URL_OR_SUBSTITUTED_RE.source})`,
  'g',
);
const V2_WORKER_REALM_MARKER = 'v2-worker-realm';
const V2_WORKER_HELLO_MARKER = 'type:"hello"';
const V2_COLLABORATION_WORKER_MARKER = 'one-shot per worker realm';
const DOM_WORKER_MARKER = 'Worker DOM is already mounted';
const REVIEW_INDEX_WORKER_MARKER = 'superdoc-review-index-worker';

function decodeBase64Worker(match: string): string | null {
  try {
    return Buffer.from(match, 'base64').toString('utf8');
  } catch {
    return null;
  }
}

function buildWorkerFileName(source: string): string {
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 8);
  const kind = source.includes(REVIEW_INDEX_WORKER_MARKER)
    ? 'review-index'
    : source.includes(DOM_WORKER_MARKER)
      ? 'dom'
      : source.includes(V2_COLLABORATION_WORKER_MARKER)
        ? 'collaboration'
        : 'browser';
  return `assets/${kind}-worker-entry-${hash}.js`;
}

function relativeAssetSpecifier(chunkFileName: string, assetFileName: string): string {
  const relative = path.posix.relative(path.posix.dirname(chunkFileName), assetFileName);
  return relative.startsWith('.') ? relative : `./${relative}`;
}

function createIifeWorkerUrlPrelude(assetSpecifier: string): string {
  return [
    ';(() => {',
    'try {',
    'const g = globalThis;',
    `const m = ${JSON.stringify(WORKER_URL_PRELUDE_MARKER)};`,
    'if (g[m]) return;',
    'g[m] = true;',
    `const k = ${JSON.stringify(WORKER_URL_GLOBAL)};`,
    'if (!g[k]) {',
    'const d = typeof document !== "undefined" ? document : null;',
    'const s = d && d.currentScript && "src" in d.currentScript ? d.currentScript : null;',
    'const b = s && s.src ? s.src : (typeof location !== "undefined" ? location.href : undefined);',
    `if (b) g[k] = new URL(${JSON.stringify(assetSpecifier)}, b).href;`,
    '}',
    '} catch {}',
    '})();',
  ].join('');
}

function findWorkerAssetSpecifier(source: string): string | null {
  for (const match of source.matchAll(BROWSER_WORKER_ASSET_SPECIFIER_RE)) {
    const specifier = match[2];
    if (specifier) return specifier;
  }
  return null;
}

function normalizeWorkerAssetFileName(chunkFileName: string, assetSpecifier: string): string | null {
  if (/^[a-z]+:/i.test(assetSpecifier) || assetSpecifier.startsWith('//')) return null;
  const normalized = assetSpecifier.startsWith('/')
    ? assetSpecifier.slice(1)
    : path.posix.normalize(path.posix.join(path.posix.dirname(chunkFileName), assetSpecifier));
  const fileName = normalized.startsWith('./') ? normalized.slice(2) : normalized;
  return WORKER_ASSET_FILE_RE.test(fileName) ? fileName : null;
}

function workerAssetUrlBase(format: string): string {
  return format === 'es' ? 'import.meta.url' : format === 'iife' ? '__superdocV2AssetBase' : 'document.baseURI';
}

function collapseNestedWorkerAssetUrls(source: string, chunkFileName: string, format: string): string {
  const urlBase = workerAssetUrlBase(format);
  return source.replace(
    VITE_NESTED_WORKER_ASSET_RE,
    (_full: string, quote: string, assetSpecifier: string, workerOptions: string) => {
      const assetFileName = normalizeWorkerAssetFileName(chunkFileName, assetSpecifier);
      const replacement = assetFileName ? relativeAssetSpecifier(chunkFileName, assetFileName) : assetSpecifier;
      return `new Worker(new URL(${quote}${replacement}${quote}, ${urlBase}), ${workerOptions})`;
    },
  );
}

function normalizeStaticWorkerAssetUrls(source: string, chunkFileName: string, format: string): string {
  const urlBase = workerAssetUrlBase(format);
  const normalizedSource = source.replace(
    VITE_STATIC_WORKER_ASSET_RE,
    (full: string, quote: string, assetSpecifier: string) => {
      const assetFileName = normalizeWorkerAssetFileName(chunkFileName, assetSpecifier);
      if (!assetFileName) return full;
      const replacement = relativeAssetSpecifier(chunkFileName, assetFileName);
      return `new Worker(new URL(${quote}${replacement}${quote},`;
    },
  );
  return normalizedSource.replace(
    VITE_STATIC_WORKER_IMPORT_META_BASE_RE,
    (_full: string, prefix: string) => `${prefix}${urlBase}`,
  );
}

interface WorkerAssetOutputChunk {
  type: 'chunk';
  fileName: string;
  code: string;
}

interface WorkerAssetOutputAsset {
  type: 'asset';
}

interface WorkerAssetEmitContext {
  emitFile(file: { type: 'asset'; fileName: string; source: string }): string;
}

export interface PreserveV2WorkerAssetPlugin {
  name: string;
  enforce: 'post';
  renderStart(options: { format: string }): void;
  intro(): string;
  generateBundle(
    this: WorkerAssetEmitContext,
    outputOptions: { format: string },
    bundle: Record<string, WorkerAssetOutputChunk | WorkerAssetOutputAsset>,
  ): void;
}

export function preserveV2WorkerAssetPlugin(): PreserveV2WorkerAssetPlugin {
  const emitted = new Map<string, string>();
  let iife = false;

  return {
    name: 'superdoc-preserve-v2-worker-asset',
    enforce: 'post',
    renderStart(options) {
      iife = options.format === 'iife';
    },
    intro() {
      // global while retaining the executing script's base for delayed opens.
      return iife ? 'const __superdocV2AssetBase = document.currentScript?.src || document.baseURI;' : '';
    },
    generateBundle(outputOptions, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;

        let nextCode = output.code;
        let changed = false;
        let workerAssetForChunk: string | null = null;
        nextCode = nextCode.replace(WORKER_DATA_URL_RE, (full: string, quote: string, base64: string) => {
          const workerSource = decodeBase64Worker(base64);
          if (
            !workerSource ||
            (!workerSource.includes(REVIEW_INDEX_WORKER_MARKER) &&
              (!workerSource.includes(V2_WORKER_REALM_MARKER) || !workerSource.includes(V2_WORKER_HELLO_MARKER)))
          ) {
            return full;
          }

          const fileName = buildWorkerFileName(workerSource);
          if (!emitted.has(fileName)) {
            emitted.set(fileName, workerSource);
            this.emitFile({
              type: 'asset',
              fileName,
              source: workerSource,
            });
          }

          changed = true;
          if (fileName.includes('/browser-worker-entry-')) {
            workerAssetForChunk = fileName;
          }
          const replacement = relativeAssetSpecifier(output.fileName, fileName);
          return `${quote}${replacement}${quote}`;
        });

        const collapsedCode = collapseNestedWorkerAssetUrls(nextCode, output.fileName, outputOptions.format);
        if (collapsedCode !== nextCode) {
          nextCode = collapsedCode;
          changed = true;
        }

        const normalizedCode = normalizeStaticWorkerAssetUrls(nextCode, output.fileName, outputOptions.format);
        if (normalizedCode !== nextCode) {
          nextCode = normalizedCode;
          changed = true;
        }

        if (outputOptions.format === 'iife') {
          const relativeWorkerAsset = workerAssetForChunk
            ? relativeAssetSpecifier(output.fileName, workerAssetForChunk)
            : findWorkerAssetSpecifier(nextCode);
          if (relativeWorkerAsset && !nextCode.includes(WORKER_URL_PRELUDE_MARKER)) {
            nextCode = `${createIifeWorkerUrlPrelude(relativeWorkerAsset)}${nextCode}`;
            changed = true;
          }
        }

        if (changed) output.code = nextCode;
      }
    },
  };
}
