import { parseInsetClipPathForScale } from '@superdoc/contracts';

const SUPPORTED_IMAGE_CLIP_PATH_PREFIXES = ['inset(', 'polygon(', 'circle(', 'ellipse(', 'path(', 'rect('];

export const readImageClipPathValue = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const normalized = value.trim();
  if (normalized.length === 0) return '';
  const lower = normalized.toLowerCase();
  if (!SUPPORTED_IMAGE_CLIP_PATH_PREFIXES.some((prefix) => lower.startsWith(prefix))) return '';
  return normalized;
};

export function resolveClipPath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function applyImageClipPath(
  el: HTMLElement,
  clipPath: unknown,
  options?: { clipContainer?: HTMLElement },
): void {
  const resolved = resolveClipPath(clipPath);
  if (resolved) {
    if (options?.clipContainer) {
      options.clipContainer.style.overflow = 'hidden';
    }
    el.style.clipPath = resolved;
    const scale = parseInsetClipPathForScale(resolved);
    if (scale) {
      el.style.transformOrigin = '0 0';
      el.style.transform = `translate(${scale.translateX}%, ${scale.translateY}%) scale(${scale.scaleX}, ${scale.scaleY})`;
    }
  }
}
