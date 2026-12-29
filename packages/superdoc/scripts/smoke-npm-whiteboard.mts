#!/usr/bin/env node

import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { isObjectRecord } from '../src/helpers/object-guards.ts';
import { npmDistRoot } from './build-output-paths.mts';

interface WhiteboardPage {
  mount(container: HTMLElement): void | Promise<void>;
}

interface Whiteboard {
  setPageSize(index: number, size: { width: number; height: number }): void;
  getPage(index: number): WhiteboardPage;
}

interface SuperDocInstance {
  whiteboard?: Whiteboard | null;
  destroy(): void;
}

type SuperDocConstructor = new (options: Record<string, unknown>) => SuperDocInstance;

function hasSuperDocExport(value: unknown): value is { SuperDoc: SuperDocConstructor } {
  return isObjectRecord(value) && typeof value.SuperDoc === 'function';
}

type JsdomConstructor = new (
  html: string,
  options: { pretendToBeVisual: boolean },
) => { window: Window & typeof globalThis };

function hasJsdomExport(value: unknown): value is { JSDOM: JsdomConstructor } {
  return isObjectRecord(value) && typeof value.JSDOM === 'function';
}

const require = createRequire(import.meta.url);
const jsdom: unknown = require('jsdom');
if (!hasJsdomExport(jsdom)) throw new Error('jsdom does not export JSDOM');
const { JSDOM } = jsdom;

const dom = new JSDOM('<!doctype html><div id="host"></div>', { pretendToBeVisual: true });
Object.defineProperty(dom.window.HTMLCanvasElement.prototype, 'getContext', {
  value: function getInertCanvas2dContext(this: HTMLCanvasElement, contextType: string) {
    return contextType === '2d' ? createInertCanvas2dContext(this) : null;
  },
  writable: true,
  enumerable: true,
  configurable: true,
});
for (const key of Object.getOwnPropertyNames(dom.window)) {
  if (!(key in globalThis)) {
    try {
      Reflect.set(globalThis, key, Reflect.get(dom.window, key));
    } catch {}
  }
}

const entries: Record<string, () => Promise<unknown>> = {
  es: () => import(pathToFileURL(path.join(npmDistRoot, 'superdoc.es.js')).href),
  cjs: async (): Promise<unknown> => require(path.join(npmDistRoot, 'superdoc.cjs')),
};

const failures: string[] = [];
for (const [format, load] of Object.entries(entries)) {
  try {
    const loaded = await load();
    if (!hasSuperDocExport(loaded)) throw new Error('SuperDoc is not a constructor');
    const { SuperDoc } = loaded;
    for (const config of [undefined, false, { enabled: false }, { enabled: true }]) {
      const superdoc = new SuperDoc({ selector: '#host', documents: [], modules: { whiteboard: config } });
      const container = document.createElement('div');
      document.body.appendChild(container);
      try {
        const whiteboard = await waitFor(() => superdoc.whiteboard);
        whiteboard.setPageSize(0, { width: 20, height: 20 });
        const ready = whiteboard.getPage(0).mount(container);
        const canvas = () => container.querySelector('.konvajs-content canvas');
        if (config && !canvas()) throw new Error('configured whiteboard did not mount synchronously');
        await ready;
        if (!canvas()) throw new Error('whiteboard mount completed without a canvas');
      } finally {
        superdoc.destroy();
        container.remove();
      }
    }
  } catch (error) {
    failures.push(`${format}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (failures.length > 0) {
  console.error('[smoke-npm-whiteboard] whiteboard page did not mount:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('[smoke-npm-whiteboard] ES and CommonJS builds mount a whiteboard page');
process.exit(0);

function createInertCanvas2dContext(canvas: HTMLCanvasElement): object {
  const ignoreDrawingCall = () => undefined;
  return new Proxy(
    { canvas },
    {
      get: (state, key) => (key in state || typeof key !== 'string' ? Reflect.get(state, key) : ignoreDrawingCall),
    },
  );
}

async function waitFor<Value>(read: () => Value | null | undefined): Promise<Value> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const value = read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Timed out waiting for the whiteboard or its canvas');
}
