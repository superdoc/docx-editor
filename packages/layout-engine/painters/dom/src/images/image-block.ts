import { parseInsetClipPathForScale, type ImageBlock, type ImageDrawing } from '@superdoc/contracts';
import { buildImageFilters, resolveImageOpacity } from '../runs/image-run.js';
import { applyImageClipPath, readImageClipPathValue } from './image-clip-path.js';
import { createRenderPlaceholder } from './render-placeholder.js';
import { applyImageOutline } from './image-outline.js';
import type { BuildImageHyperlinkAnchor } from './types.js';

type BlockImageSource = ImageBlock | ImageDrawing;

export type CreateBlockImageContentOptions = {
  doc: Document;
  block: BlockImageSource;
  className?: string;
  clipContainer?: HTMLElement;
  imageDisplay?: 'block' | 'inline-block';
  hyperlinkDisplay?: 'block' | 'inline-block';
  buildImageHyperlinkAnchor?: BuildImageHyperlinkAnchor;
};

const resolveClipPathFromAttrs = (attrs: unknown): string => {
  if (!attrs || typeof attrs !== 'object') return '';
  const record = attrs as Record<string, unknown>;
  return readImageClipPathValue(record.clipPath);
};

export const resolveBlockImageClipPath = (block: unknown): string => {
  if (!block || typeof block !== 'object') return '';
  const record = block as Record<string, unknown>;
  return readImageClipPathValue(record.clipPath) || resolveClipPathFromAttrs(record.attrs);
};

export const createBlockImageContent = ({
  doc,
  block,
  className,
  clipContainer,
  imageDisplay,
  hyperlinkDisplay = 'block',
  buildImageHyperlinkAnchor,
}: CreateBlockImageContentOptions): HTMLElement => {
  if (!block.src && block.placeholder) {
    const placeholder = createRenderPlaceholder({ doc, placeholder: block.placeholder });
    if (className) placeholder.classList.add(className);
    placeholder.style.display = imageDisplay ?? (block.display === 'inline' ? 'inline-flex' : 'flex');
    placeholder.style.width = '100%';
    placeholder.style.height = '100%';
    return buildImageHyperlinkAnchor?.(placeholder, block.hyperlink, hyperlinkDisplay) ?? placeholder;
  }

  const img = doc.createElement('img');
  if (className) {
    img.classList.add(className);
  }
  if (block.src) {
    img.src = block.src;
  }
  img.alt = block.alt ?? '';
  const clipPath = resolveBlockImageClipPath(block);
  const sourceCropStretchesToTarget = parseInsetClipPathForScale(clipPath) != null;
  img.style.width = '100%';
  img.style.height = '100%';
  img.style.objectFit = block.objectFit ?? (sourceCropStretchesToTarget ? 'fill' : 'contain');
  if (block.objectFit === 'cover') {
    img.style.objectPosition = 'left top';
  }
  applyImageClipPath(img, clipPath, clipContainer ? { clipContainer } : undefined);
  img.style.display = imageDisplay ?? (block.display === 'inline' ? 'inline-block' : 'block');

  const filters = buildImageFilters(block);
  if (filters.length > 0) {
    img.style.filter = filters.join(' ');
  }
  const opacity = resolveImageOpacity(block);
  if (opacity != null) {
    img.style.opacity = opacity;
  }
  applyImageOutline(img, block.outline);

  return buildImageHyperlinkAnchor?.(img, block.hyperlink, hyperlinkDisplay) ?? img;
};
