import type { EditorRuntimeId } from './types.js';

export const RUNTIME_ROOT_ATTRIBUTE = 'data-superdoc-runtime-id';

export function markRuntimeRoot(root: HTMLElement, id: EditorRuntimeId): void {
  root.setAttribute(RUNTIME_ROOT_ATTRIBUTE, id);
}

export function unmarkRuntimeRoot(root: HTMLElement): void {
  root.removeAttribute(RUNTIME_ROOT_ATTRIBUTE);
}

export function readRuntimeRootId(root: Element | null): EditorRuntimeId | null {
  if (!root) return null;
  return root.getAttribute(RUNTIME_ROOT_ATTRIBUTE);
}
