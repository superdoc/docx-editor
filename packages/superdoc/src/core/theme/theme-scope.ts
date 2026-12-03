import { inject, shallowRef, type InjectionKey, type Ref } from 'vue';
import { isPlainObject } from '../../helpers/object-guards.js';

export const THEME_SCOPE_CLASS = 'sd-theme-scope';
export const DARK_THEME_CLASS = 'sd-theme-dark';
export const LIGHT_APPEARANCE_CLASS = 'sd-appearance-light';

/**
 * Light or dark interface for one SuperDoc instance. `system` follows the operating system's
 * `prefers-color-scheme` and switches live.
 */
export type ThemeAppearance = 'light' | 'dark' | 'system';

export type ResolvedAppearance = 'light' | 'dark';

const APPEARANCES: readonly ThemeAppearance[] = ['light', 'dark', 'system'];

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
  setAppearance(appearance: ResolvedAppearance | null): void;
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

const isAppearance = (value: unknown): value is ThemeAppearance =>
  APPEARANCES.some((appearance) => appearance === value);

export function normalizeAppearance(appearance: unknown): ThemeAppearance | null {
  if (appearance == null) return null;
  if (isAppearance(appearance)) return appearance;
  console.warn(`[SuperDoc] appearance must be 'light', 'dark' or 'system'; ignoring ${JSON.stringify(appearance)}.`);
  return null;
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
  let appearance: ResolvedAppearance | null = null;
  const ownedClasses = new Map<HTMLElement, Set<string>>();
  const portalRoot = document.createElement('div');
  portalRoot.style.display = 'contents';

  const themeClasses = () => {
    const appearanceClass = appearance === 'dark' ? DARK_THEME_CLASS : appearance ? LIGHT_APPEARANCE_CLASS : '';
    return [...new Set([className, appearanceClass])].filter(Boolean);
  };
  const updateClasses = (change: () => void) => {
    const before = themeClasses();
    change();
    const after = themeClasses();
    for (const [element, added] of ownedClasses) {
      for (const name of before) {
        if (!after.includes(name) && added.delete(name)) element.classList.remove(name);
      }
      for (const name of after) {
        if (element.classList.contains(name)) continue;
        element.classList.add(name);
        added.add(name);
      }
    }
  };

  const attach = (element: HTMLElement | null | undefined) => {
    if (!element || ownedClasses.has(element)) return;
    const added = [THEME_SCOPE_CLASS, ...themeClasses()].filter((name) => !element.classList.contains(name));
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
      updateClasses(() => {
        className = next;
      });
    },
    setAppearance(next: ResolvedAppearance | null) {
      updateClasses(() => {
        appearance = next;
      });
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
