import type { ImageBlock, DrawingBlock } from './index.js';

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const OOXML_Z_INDEX_BASE = 251658240;

export function coerceRelativeHeight(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

export function normalizeZIndex(originalAttributes: unknown): number | undefined {
  if (!isPlainObject(originalAttributes)) return undefined;
  const relativeHeight = coerceRelativeHeight(originalAttributes.relativeHeight);
  if (relativeHeight === undefined) return undefined;
  return Math.max(0, relativeHeight - OOXML_Z_INDEX_BASE);
}

export function resolveFloatingZIndex(behindDoc: boolean, raw: number | undefined, fallback = 1): number {
  if (behindDoc) return 0;
  if (raw === undefined) return Math.max(1, fallback);
  return Math.max(1, raw);
}

export function getFragmentZIndex(block: ImageBlock | DrawingBlock): number {
  const attrs = block.attrs as { originalAttributes?: unknown } | undefined;
  const raw = typeof block.zIndex === 'number' ? block.zIndex : normalizeZIndex(attrs?.originalAttributes);
  return resolveFloatingZIndex(block.anchor?.behindDoc === true, raw);
}
