import type { ImageOutline } from '@superdoc/contracts';

export const applyImageOutline = (target: HTMLElement, outline?: ImageOutline): void => {
  if (!outline || !Number.isFinite(outline.width) || outline.width <= 0 || !outline.color) return;

  target.style.outline = `${outline.width}px solid ${outline.color}`;
  target.style.outlineOffset = `${-outline.width / 2}px`;
};
