import { DOM_CLASS_NAMES } from './class-names.js';
import { DATA_ATTRS } from './data-attrs.js';

export const SDT_BLOCK_WITH_ID_SELECTOR = `.${DOM_CLASS_NAMES.BLOCK_SDT}[${DATA_ATTRS.SDT_ID}]`;

export const DRAGGABLE_SELECTOR = `[${DATA_ATTRS.DRAGGABLE}="true"]`;

export function buildImagePmSelector(pmStart: string | number): string {
  const v = String(pmStart);
  const attr = DATA_ATTRS.PM_START;
  return [
    `.${DOM_CLASS_NAMES.IMAGE_FRAGMENT}[${attr}="${v}"]`,
    `.${DOM_CLASS_NAMES.INLINE_IMAGE_CLIP_WRAPPER}[${attr}="${v}"]`,
    `.${DOM_CLASS_NAMES.INLINE_IMAGE}[${attr}="${v}"]`,
  ].join(', ');
}

export function buildInlineImagePmSelector(pmStart: string | number): string {
  const v = String(pmStart);
  const attr = DATA_ATTRS.PM_START;
  return [
    `.${DOM_CLASS_NAMES.INLINE_IMAGE_CLIP_WRAPPER}[${attr}="${v}"]`,
    `.${DOM_CLASS_NAMES.INLINE_IMAGE}[${attr}="${v}"]`,
  ].join(', ');
}

export function buildSdtBlockSelector(escapedSdtId: string): string {
  return `.${DOM_CLASS_NAMES.BLOCK_SDT}[${DATA_ATTRS.SDT_ID}="${escapedSdtId}"]`;
}

export function buildSdtInlineSelector(escapedSdtId: string): string {
  return `.${DOM_CLASS_NAMES.INLINE_SDT_WRAPPER}[${DATA_ATTRS.SDT_ID}="${escapedSdtId}"]`;
}

export function buildAnnotationSelector(): string {
  return `.${DOM_CLASS_NAMES.ANNOTATION}[${DATA_ATTRS.PM_START}]`;
}

export function buildAnnotationTypeSelector(type: string): string {
  return `.${DOM_CLASS_NAMES.ANNOTATION}[${DATA_ATTRS.TYPE}="${type}"]`;
}

export function buildAnnotationPmSelector(pmStart: string | number): string {
  return `.${DOM_CLASS_NAMES.ANNOTATION}[${DATA_ATTRS.PM_START}="${String(pmStart)}"]`;
}
