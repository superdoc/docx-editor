import { inject, shallowRef, type InjectionKey, type Ref } from 'vue';
import { isPlainObject } from '../../helpers/object-guards.js';

export const THEME_SCOPE_CLASS = 'sd-theme-scope';

/**
 * Theme owned by one SuperDoc instance. SuperDoc applies the class to the Editor, its external toolbar and
 * comments list, and to the root that receives its dialogs, menus, and tooltips, so `<html>` needs no theme class.
 */
export interface ThemeScopeConfig {
  /** Theme class, such as the value returned by `createTheme()` or a preset like `sd-theme-word`. */
  className: string;
  /**
   * Element or selector that receives this instance's dialogs, menus, and tooltips. Defaults to `document.body`.
   * Pick an element that is not clipped, scrolled, or transformed, so floating surfaces keep their position.
   */
  portalTarget?: string | HTMLElement;
}

export type PortalTarget = string | HTMLElement;

export const PORTAL_TARGET_KEY: InjectionKey<Ref<PortalTarget>> = Symbol('superdoc-portal-target');

export function usePortalTarget(): Ref<PortalTarget> {
  return inject(PORTAL_TARGET_KEY, () => shallowRef<PortalTarget>('body'), true);
}

export interface ThemeScope {
  readonly className: string;
  readonly portalTarget: PortalTarget | undefined;
  readonly portalRoot: HTMLElement;
  isPlacedIn(target: PortalTarget | undefined): boolean;
  setClassName(className: string): void;
  attach(element: HTMLElement | null | undefined): void;
  detach(element: HTMLElement | null | undefined): void;
  detachAll(): void;
  destroy(): void;
}

const CLASS_NAME = /^-?[_a-zA-Z][\w-]*$/;

export function normalizeThemeScopeConfig(theme: unknown): ThemeScopeConfig | null {
  if (theme == null) return null;
  const config = typeof theme === 'string' ? { className: theme } : isPlainObject(theme) ? theme : {};
  const className = typeof config.className === 'string' ? config.className.trim() : '';
  if (!CLASS_NAME.test(className)) {
    console.warn('[SuperDoc] theme needs a single CSS class name, such as the value returned by createTheme().');
    return null;
  }
  const { portalTarget } = config;
  return typeof portalTarget === 'string' || portalTarget instanceof HTMLElement
    ? { className, portalTarget }
    : { className };
}

function findPortalParent(target: PortalTarget | undefined): HTMLElement {
  if (target instanceof HTMLElement) return target;
  const found = target ? document.querySelector(target) : null;
  return found instanceof HTMLElement ? found : document.body;
}

function resolvePortalParent(target: PortalTarget | undefined): HTMLElement {
  const parent = findPortalParent(target);
  if (
    typeof target === 'string' &&
    parent === document.body &&
    !(document.querySelector(target) instanceof HTMLElement)
  ) {
    console.warn(`[SuperDoc] theme.portalTarget "${target}" did not match an element; using document.body.`);
  }
  return parent;
}

export function createThemeScope(config: ThemeScopeConfig): ThemeScope {
  let className = config.className;
  const ownedClasses = new Map<HTMLElement, Set<string>>();
  const portalRoot = document.createElement('div');
  portalRoot.style.display = 'contents';

  const attach = (element: HTMLElement | null | undefined) => {
    if (!element || ownedClasses.has(element)) return;
    const added = [THEME_SCOPE_CLASS, className].filter((name) => !element.classList.contains(name));
    element.classList.add(...added);
    ownedClasses.set(element, new Set(added));
  };
  const detach = (element: HTMLElement | null | undefined) => {
    const added = element && ownedClasses.get(element);
    if (!element || !added) return;
    element.classList.remove(...added);
    ownedClasses.delete(element);
  };
  const detachAll = () => {
    for (const element of [...ownedClasses.keys()]) detach(element);
  };

  attach(portalRoot);
  resolvePortalParent(config.portalTarget).appendChild(portalRoot);

  return {
    get className() {
      return className;
    },
    portalTarget: config.portalTarget,
    portalRoot,
    isPlacedIn(target: PortalTarget | undefined) {
      return (
        target === config.portalTarget &&
        portalRoot.isConnected &&
        portalRoot.parentElement === findPortalParent(target)
      );
    },
    setClassName(next: string) {
      if (next === className) return;
      for (const [element, added] of ownedClasses) {
        if (added.delete(className)) element.classList.remove(className);
        if (element.classList.contains(next)) continue;
        element.classList.add(next);
        added.add(next);
      }
      className = next;
    },
    attach,
    detach,
    detachAll,
    destroy() {
      detachAll();
      portalRoot.remove();
    },
  };
}
