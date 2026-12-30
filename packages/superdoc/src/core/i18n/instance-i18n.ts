import type { SuperDocI18n } from './create-i18n.js';

const instanceI18n = new WeakMap<object, SuperDocI18n>();

export function bindSuperDocI18n(superdoc: object, i18n: SuperDocI18n): void {
  instanceI18n.set(superdoc, i18n);
}

export function superDocI18nOf(superdoc: unknown): SuperDocI18n | undefined {
  if (superdoc === null || typeof superdoc !== 'object') return undefined;
  return instanceI18n.get(superdoc);
}
