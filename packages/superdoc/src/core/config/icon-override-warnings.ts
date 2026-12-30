import { isPlainObject } from '../../helpers/object-guards.ts';
import type { IconId } from '../types/index.js';
import { TOOLBAR_ICON_ALIASES, TOOLBAR_ICON_IDS } from './normalize-ui-config.ts';

const ICON_IDS: Readonly<Record<IconId, true>> = Object.freeze({
  ...TOOLBAR_ICON_IDS,
  'accept-change': true,
  'reject-change': true,
  add: true,
  delete: true,
  'cell-background': true,
  'table-properties': true,
  comment: true,
  footnote: true,
  update: true,
  close: true,
  'find-close': true,
  'find-next': true,
  'find-previous': true,
  'find-search': true,
  'find-toggle-replace': true,
  'move-table': true,
  selected: true,
  'chevron-down': true,
  submenu: true,
  'step-up': true,
  'step-down': true,
  'link-address': true,
  'open-link': true,
});

const hasOwn = (record: object, key: string): boolean => Object.prototype.hasOwnProperty.call(record, key);

const PUBLIC_ID_FOR_TOOLBAR_KEY: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(TOOLBAR_ICON_ALIASES).map(([id, key]) => [key, id])),
);

function iconKeyHint(id: string): string | null {
  if (hasOwn(ICON_IDS, id)) return null;
  const publicId = hasOwn(PUBLIC_ID_FOR_TOOLBAR_KEY, id) ? PUBLIC_ID_FOR_TOOLBAR_KEY[id] : undefined;
  return publicId ? `Use "${publicId}".` : 'Use a key of the IconId type.';
}

function toolbarOrAliasedIconKeyHint(id: string): string | null {
  if (hasOwn(TOOLBAR_ICON_IDS, id) || hasOwn(PUBLIC_ID_FOR_TOOLBAR_KEY, id)) return null;
  if (hasOwn(ICON_IDS, id)) return 'It is not a toolbar icon; set it in ui.icons to replace it in menus and dialogs.';
  return 'Use a key of the ToolbarIconId type.';
}

const warned = new Set<string>();

const nodeEnvFromGlobalProcessNotPolyfill = (): string | null => {
  const globalProcess: unknown = Reflect.get(globalThis, 'process');
  if (!isPlainObject(globalProcess) || !isPlainObject(globalProcess.env)) return null;
  return String(globalProcess.env.NODE_ENV);
};

const isDevelopmentProcess = (): boolean => {
  const nodeEnv = nodeEnvFromGlobalProcessNotPolyfill();
  return nodeEnv !== null && nodeEnv !== 'production';
};

const warnOnce = (key: string, message: string): void => {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[SuperDoc] ${message}`);
};

const SVG_ROOT = /^\s*<svg\b/i;
const PAINT = /(?<![\w-])(fill|stroke)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+))|:\s*([^;}"'<>]+))/gi;
const THEMEABLE_PAINT = new Set(['currentcolor', 'none', 'inherit']);

const describeValue = (value: unknown): string => {
  if (value === null) return 'null';
  if (typeof value === 'function') return 'a function or component';
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`;
};

function hardCodedPaint(svg: string): string | null {
  for (const [declaration, property, doubleQuoted, singleQuoted, bare, css] of svg.matchAll(PAINT)) {
    const value = (doubleQuoted ?? singleQuoted ?? bare ?? css ?? '').replace(/!important/i, '').trim();
    if (THEMEABLE_PAINT.has(value.toLowerCase())) continue;
    return css === undefined ? `${property}="${value}"` : declaration.trim();
  }
  return null;
}

function warnIconOverrides(path: string, icons: unknown, unknownKeyHint: (id: string) => string | null): void {
  if (!isPlainObject(icons)) return;
  for (const [id, svg] of Object.entries(icons)) {
    const at = `${path}.${id}`;
    const hint = unknownKeyHint(id);
    if (hint !== null) {
      warnOnce(`${at}:unknown`, `${path} has no icon "${id}", so it is ignored. ${hint}`);
      continue;
    }
    if (typeof svg !== 'string') {
      warnOnce(
        `${at}:type`,
        `${at} is ${describeValue(svg)}, so it is ignored. Pass a string of the icon's SVG markup, for example '<svg viewBox="0 0 24 24">…</svg>'.`,
      );
      continue;
    }
    if (!SVG_ROOT.test(svg)) {
      warnOnce(
        `${at}:markup`,
        `${at} does not start with an <svg> element, so SuperDoc cannot size it. Pass the SVG markup itself, without an <?xml?> prolog or leading comments; URLs and file paths are not loaded.`,
      );
      continue;
    }
    const paint = hardCodedPaint(svg);
    if (paint) {
      warnOnce(
        `${at}:color`,
        `${at} sets ${paint}, so it ignores the theme's icon color. Use currentColor (or none) for fill and stroke, or remove the color.`,
      );
    }
  }
}

/**
 * Warns once per icon and problem about `ui.icons` and `ui.toolbar.icons`
 * entries that SuperDoc ignores or cannot theme: unknown keys, values that are
 * not SVG markup, and hard-coded colors. Runs when `isDebug` is true or
 * `process.env.NODE_ENV` is set to anything but `production`.
 */
export function warnUiIconOverrides({ ui, isDebug }: { ui?: unknown; isDebug?: boolean }): void {
  if (!(isDebug === true || isDevelopmentProcess()) || !isPlainObject(ui)) return;
  warnIconOverrides('ui.icons', ui.icons, iconKeyHint);
  if (isPlainObject(ui.toolbar)) warnIconOverrides('ui.toolbar.icons', ui.toolbar.icons, toolbarOrAliasedIconKeyHint);
}
