import type { SurfaceHandle, SurfaceRequest } from './types/index.js';

type OpenSurface = (request: SurfaceRequest) => SurfaceHandle;

/** The built-in Watermark dialog component and the page helpers it needs. */
export interface WatermarkSurfaceRuntime {
  component: unknown;
  captureFocusReturn(): (isCurrent: () => boolean) => Promise<void>;
  mount(): void;
  announce(message: string, lang?: string): void;
  destroy(): void;
}

export type CreateWatermarkSurfaceRuntime = (getContainer?: () => HTMLElement | null) => WatermarkSurfaceRuntime;

const internalOpeners = new WeakMap<object, OpenSurface>();
const watermarkSurfaces = new WeakMap<object, CreateWatermarkSurfaceRuntime>();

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

/**
 * Registers the built-in Watermark dialog on this instance. The full SuperDoc
 * supplies it so `superdoc/ui`, which must stay free of Vue, never bundles the
 * dialog itself.
 */
export function bindInternalWatermarkSurface(superdoc: object, create: CreateWatermarkSurfaceRuntime): void {
  watermarkSurfaces.set(superdoc, create);
}

export function internalWatermarkSurfaceOf(superdoc: unknown): CreateWatermarkSurfaceRuntime | undefined {
  if (superdoc === null || typeof superdoc !== 'object') return undefined;
  return watermarkSurfaces.get(superdoc);
}
