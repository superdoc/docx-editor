import type { SurfaceHandle, SurfaceRequest } from './types/index.js';

type OpenSurface = (request: SurfaceRequest) => SurfaceHandle;

const internalOpeners = new WeakMap<object, OpenSurface>();

/**
 * Registers how SuperDoc's own UI opens a surface on this instance. Unlike the
 * public `openSurface()`, it does not warn when the request carries a
 * first-party Vue component.
 */
export function bindInternalSurfaceOpener(superdoc: object, open: OpenSurface): void {
  internalOpeners.set(superdoc, open);
}

export function internalSurfaceOpenerOf(superdoc: unknown): OpenSurface | undefined {
  if (superdoc === null || typeof superdoc !== 'object') return undefined;
  return internalOpeners.get(superdoc);
}
