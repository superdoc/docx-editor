const MIGRATION_URL = 'https://docs.superdoc.dev/guides/migration/document-api';

export type WarnOnce = (key: string, message: string) => void;

/**
 * Returns a warner that logs each key once for as long as the warner lives.
 * Hold one per SuperDoc instance to warn once per instance.
 */
export function createWarnOnce(): WarnOnce {
  const warned = new Set<string>();
  return (key, message) => {
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(message);
  };
}

/** Warns once per key for the whole page. */
export const warnOnce: WarnOnce = createWarnOnce();

const VUE_COMPONENT_GUIDE_URL =
  'https://docs.superdoc.dev/editor/dialogs-and-surfaces#replace-vue-components-with-render';

/**
 * Warning text for an option that mounts an application's Vue component.
 * SuperDoc 3 keeps its Vue copy private, so such a component stops working.
 */
export function vueComponentDeprecation(option: string, replacement: string): string {
  return `[SuperDoc] ${option} is deprecated and will stop working in v3. ${replacement} See ${VUE_COMPONENT_GUIDE_URL}`;
}

const VUE_API_GUIDE_URL = 'https://docs.superdoc.dev/editor/dialogs-and-surfaces#other-vue-and-pinia-apis';

/**
 * Warning text for a public API typed with Vue or Pinia, which SuperDoc 3
 * removes along with its public Vue copy.
 */
export function vueApiDeprecation(api: string, replacement: string): string {
  return `[SuperDoc] ${api} is deprecated and will be removed in v3. ${replacement} See ${VUE_API_GUIDE_URL}`;
}

const DEPRECATED_PROPERTIES: Readonly<Record<string, string>> = {
  state: 'editor.state',
  view: 'editor.view',
  schema: 'editor.schema',
  commands: 'editor.commands',
  chain: 'editor.chain()',
  can: 'editor.can()',
  dispatch: 'editor.dispatch()',
};

const RAW_EDITOR = Symbol.for('superdoc:rawEditor');

const _boundFns = new WeakMap<object, Map<string | symbol, unknown>>();

type WrappedEditor<T extends object> = T & { readonly [RAW_EDITOR]?: T };

const rawEditorOf = <T extends object>(editor: WrappedEditor<T> | null | undefined): T | undefined =>
  editor?.[RAW_EDITOR];

const deprecatedName = (prop: string | symbol): string | undefined =>
  typeof prop === 'string' ? DEPRECATED_PROPERTIES[prop] : undefined;

export function createDeprecatedEditorProxy<T extends object | null | undefined>(editor: T): T {
  if (!editor || rawEditorOf(editor)) return editor;

  return new Proxy(editor, {
    get(target, prop) {
      if (prop === RAW_EDITOR) return target;

      const name = deprecatedName(prop);
      if (name) {
        warnOnce(
          `deprecated:${String(prop)}`,
          `[SuperDoc] ${name} is deprecated and will be removed in a future version. ` +
            `Use the Document API (editor.doc) instead. See ${MIGRATION_URL}`,
        );
      }

      const value: unknown = Reflect.get(target, prop, target);
      if (typeof value === 'function') {
        let cache = _boundFns.get(target);
        if (!cache) {
          cache = new Map();
          _boundFns.set(target, cache);
        }
        if (!cache.has(prop)) {
          cache.set(prop, value.bind(target));
        }
        return cache.get(prop);
      }
      return value;
    },
  });
}

export function unwrapEditor<T extends object>(editor: T | null | undefined): T | null | undefined {
  return rawEditorOf(editor) ?? editor;
}
