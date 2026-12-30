'use client';

import runtime from '@/config/editor-demo-runtime.json';
import { runtimeCdnBaseUrl as runtimeBaseUrl, runtimePackageUrl } from '@/lib/editor-runtime-url';

const localEngineUrl =
  process.env.NODE_ENV === 'development' ? process.env.NEXT_PUBLIC_DOCS_ENGINE_URL?.replace(/\/+$/, '') : undefined;
const uiModuleUrl = `${runtimePackageUrl}${runtime.uiModulePath}`;

export type SuperDocConstructor = typeof import('superdoc').SuperDoc &
  Pick<typeof import('superdoc'), 'BlankDOCX' | 'buildTheme' | 'createTheme' | 'defineSuperDocExtension'>;
export type SuperDocInstance = InstanceType<SuperDocConstructor>;
export type SuperDocUIModule = Pick<typeof import('superdoc/ui'), 'createSuperDocUI'>;

declare global {
  interface Window {
    SuperDoc?: SuperDocConstructor;
    SUPERDOC_ENGINE_CDN_BASE_URL?: string;
  }
}

let runtimePromise: Promise<SuperDocConstructor> | null = null;
let uiModulePromise: Promise<SuperDocUIModule> | null = null;

function loadRuntimeAsset(element: HTMLLinkElement | HTMLScriptElement) {
  return new Promise<void>((resolve, reject) => {
    element.addEventListener('load', () => resolve(), { once: true });
    element.addEventListener('error', () => reject(new Error(`Could not load ${element.tagName.toLowerCase()}.`)), {
      once: true,
    });
    document.head.append(element);
  });
}

export function loadRuntime() {
  if (runtimePromise) return runtimePromise;
  if (localEngineUrl) window.SUPERDOC_ENGINE_CDN_BASE_URL = localEngineUrl;
  if (window.SuperDoc) return Promise.resolve(window.SuperDoc);

  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = `${runtimeBaseUrl}/superdoc.min.css`;

  const script = document.createElement('script');
  script.src = `${runtimeBaseUrl}/superdoc.min.js`;
  script.async = true;

  runtimePromise = Promise.all([loadRuntimeAsset(stylesheet), loadRuntimeAsset(script)])
    .then(() => {
      if (!window.SuperDoc) throw new Error('The SuperDoc runtime did not initialize.');
      return window.SuperDoc;
    })
    .catch((error: unknown) => {
      runtimePromise = null;
      stylesheet.remove();
      script.remove();
      window.SuperDoc = undefined;
      throw error;
    });

  return runtimePromise;
}

export function loadUIModule() {
  if (uiModulePromise) return uiModulePromise;

  uiModulePromise = import(/* webpackIgnore: true */ uiModuleUrl)
    .then((module: unknown) => {
      if (!isSuperDocUIModule(module)) throw new Error('The SuperDoc UI module did not initialize.');
      return module;
    })
    .catch((error: unknown) => {
      uiModulePromise = null;
      throw error;
    });

  return uiModulePromise;
}

function isSuperDocUIModule(module: unknown): module is SuperDocUIModule {
  return (
    typeof module === 'object' &&
    module !== null &&
    'createSuperDocUI' in module &&
    typeof module.createSuperDocUI === 'function'
  );
}
