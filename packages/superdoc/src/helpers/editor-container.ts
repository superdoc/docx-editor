export const measureElementWidth = (element: Element | null | undefined): number => {
  const clientWidth = Number(element?.clientWidth ?? 0);
  if (Number.isFinite(clientWidth) && clientWidth > 0) return clientWidth;
  const rectWidth = Number(element?.getBoundingClientRect?.().width ?? 0);
  return Number.isFinite(rectWidth) && rectWidth > 0 ? rectWidth : 0;
};

export const isMeasurableElement = (element: unknown): element is HTMLElement => {
  if (!(element instanceof HTMLElement)) return false;
  if (typeof window !== 'undefined' && window.getComputedStyle(element).display === 'contents') return false;
  return measureElementWidth(element) > 0;
};

export const findEditorContainer = (root: HTMLElement | null): HTMLElement | null => {
  let ancestor: Element | null = root?.parentElement ?? null;
  while (ancestor) {
    if (isMeasurableElement(ancestor)) return ancestor;
    ancestor = ancestor.parentElement;
  }
  return root;
};

const BOXLESS_DISPLAYS = new Set(['contents', 'inline']);

export const findEditorHost = (root: HTMLElement | null): HTMLElement | null => {
  let ancestor: HTMLElement | null = root?.parentElement ?? null;
  while (ancestor) {
    if (typeof window === 'undefined' || !BOXLESS_DISPLAYS.has(window.getComputedStyle(ancestor).display)) {
      return ancestor;
    }
    ancestor = ancestor.parentElement;
  }
  return null;
};

const readPixels = (value: string): number => {
  const pixels = Number.parseFloat(value);
  return Number.isFinite(pixels) ? pixels : 0;
};

export const measureContentWidth = (element: HTMLElement | null): number => {
  const clientWidth = Number(element?.clientWidth ?? 0);
  if (!element || !Number.isFinite(clientWidth) || clientWidth <= 0) return 0;
  if (typeof window === 'undefined') return clientWidth;
  const style = window.getComputedStyle(element);
  return Math.max(0, clientWidth - readPixels(style.paddingLeft) - readPixels(style.paddingRight));
};
