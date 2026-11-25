import { isPlainObject } from '../../helpers/object-guards.js';
import { createCommentDateFormatter, type CommentDateFormatter } from './format-comment-date.js';
import {
  ENGLISH_MESSAGES,
  LOCALE_PACK_LOADERS,
  type BundledLocale,
  type MessagePack,
  type PublicUiStringKey,
  type SuperDocStringKey,
} from './messages/index.js';
import { formatUiMessage, parseUiMessage, type UiMessage } from '@superdoc/common/helpers/format-ui-message';
import {
  DEPRECATED_KEY_ALIASES,
  DEPRECATED_SINGULAR_KEY_ALIASES,
  type DeprecatedKeyAliases,
  type DeprecatedStringKey,
} from './messages/deprecated-keys.js';
import { DEFAULT_LOCALE, resolveLocale, type RequestedLocale, type ResolvedLocale } from './resolve-locale.js';

export type SuperDocMessageParams = Readonly<Record<string, string | number>>;

export type SuperDocTranslate = (key: PublicUiStringKey, params?: SuperDocMessageParams) => string;

export type SuperDocStringLookup = (key: string, params?: SuperDocMessageParams) => string | undefined;

export type SuperDocNumberFormatter = (value: number, options?: Intl.NumberFormatOptions) => string;

export type SuperDocStringOverrides = Readonly<Partial<Record<SuperDocStringKey | DeprecatedStringKey, string>>>;

export type SuperDocTranslations = { readonly [Locale in BundledLocale]?: SuperDocStringOverrides };

export interface SuperDocI18n {
  readonly locale: string;
  readonly formatLocale: string;
  readonly lang: string | undefined;
  readonly t: SuperDocTranslate;
  readonly lookup: SuperDocStringLookup;
  readonly formatCommentDate: CommentDateFormatter;
  readonly formatNumber: SuperDocNumberFormatter;
}

export interface SuperDocI18nOptions {
  readonly locale?: RequestedLocale;
  readonly translations?: SuperDocTranslations;
}

type StringTable = ReadonlyMap<string, string>;

const DEPRECATED_SINGULAR_KEYS = new Set<string>(Object.keys(DEPRECATED_SINGULAR_KEY_ALIASES));

function flattenMessages(messages: MessagePack): ReadonlyMap<string, string> {
  const flat = new Map<string, string>();
  for (const [area, entries] of Object.entries(messages)) {
    for (const [name, value] of Object.entries(entries)) {
      if (typeof value === 'string') flat.set(`${area}.${name}`, value);
    }
  }
  return flat;
}

function pluralForms(message: UiMessage): string[] {
  return message.flatMap((part) =>
    part.kind === 'plural' ? [...part.branches.keys(), ...[...part.branches.values()].flatMap(pluralForms)] : [],
  );
}

export function resolveDeprecatedKeys(
  table: ReadonlyMap<string, string>,
  aliases: DeprecatedKeyAliases,
  tag: string,
): StringTable {
  const resolved = new Map(table);
  for (const [deprecatedKey, currentKey] of Object.entries(aliases)) {
    const value = table.get(deprecatedKey);
    if (value === undefined) continue;
    console.warn(
      `[SuperDoc] translations["${tag}"]["${deprecatedKey}"] is deprecated; use "${currentKey}". The old name stops working in the next major version.`,
    );
    if (!table.has(currentKey) && !DEPRECATED_SINGULAR_KEYS.has(deprecatedKey)) resolved.set(currentKey, value);
  }
  return resolved;
}

function readStrings(tag: string, locale: string, strings: unknown): StringTable {
  const categories = new Set<string>(new Intl.PluralRules(locale).resolvedOptions().pluralCategories);
  const table = new Map<string, string>();
  if (!isPlainObject(strings)) return table;
  for (const [key, value] of Object.entries(strings)) {
    if (typeof value !== 'string') continue;
    const message = parseUiMessage(value);
    if (message instanceof Error) {
      console.warn(`[SuperDoc] Ignoring translations["${tag}"]["${key}"]: ${message.message}.`);
      continue;
    }
    const unused = pluralForms(message).filter((form) => !form.startsWith('=') && !categories.has(form));
    if (unused.length > 0) {
      console.warn(
        `[SuperDoc] translations["${tag}"]["${key}"] has plural forms ${locale} never uses: ${unused.join(', ')}.`,
      );
    }
    table.set(key, value);
  }
  return resolveDeprecatedKeys(table, DEPRECATED_KEY_ALIASES, tag);
}

function canonicalTag(tag: string): string | null {
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? null;
  } catch {
    return null;
  }
}

function readTranslations(translations: unknown): ReadonlyMap<string, StringTable> {
  const byLocale = new Map<string, StringTable>();
  if (!isPlainObject(translations)) return byLocale;
  for (const [tag, strings] of Object.entries(translations)) {
    const locale = canonicalTag(tag);
    if (locale === null) {
      console.warn(`[SuperDoc] Ignoring translations["${tag}"]: it is not a valid BCP 47 language tag.`);
      continue;
    }
    if (!LOCALE_PACK_LOADERS.has(locale)) {
      const bundled = [...LOCALE_PACK_LOADERS.keys()].join(', ');
      console.warn(`[SuperDoc] Ignoring translations["${tag}"]: SuperDoc bundles only ${bundled}.`);
      continue;
    }
    if (byLocale.has(locale)) {
      console.warn(`[SuperDoc] translations has more than one entry for ${locale}; using translations["${tag}"].`);
    }
    byLocale.set(locale, readStrings(tag, locale, strings));
  }
  return byLocale;
}

const ENGLISH_STRINGS = flattenMessages(ENGLISH_MESSAGES);

const NO_TRANSLATIONS: ReadonlyMap<string, StringTable> = new Map();

function createSuperDocI18n(
  requestedLocale: RequestedLocale,
  translations: ReadonlyMap<string, StringTable>,
  { packLocale, formatLocale }: ResolvedLocale,
  pack: MessagePack,
): SuperDocI18n {
  const packStrings = pack === ENGLISH_MESSAGES ? ENGLISH_STRINGS : flattenMessages(pack);
  const overrides = translations.get(packLocale) ?? new Map<string, string>();
  const singularOverrides = new Map<string, string>();
  for (const [deprecatedKey, currentKey] of Object.entries(DEPRECATED_SINGULAR_KEY_ALIASES)) {
    const value = overrides.get(deprecatedKey);
    if (value !== undefined) singularOverrides.set(currentKey, value);
  }

  const lookup: SuperDocStringLookup = (key, params) => {
    const translated =
      overrides.get(key) ??
      (Number(params?.count) === 1 ? singularOverrides.get(key) : undefined) ??
      packStrings.get(key);
    if (translated !== undefined) return formatUiMessage(translated, params, packLocale, formatLocale);
    const english = ENGLISH_STRINGS.get(key);
    return english === undefined ? undefined : formatUiMessage(english, params, DEFAULT_LOCALE, formatLocale);
  };

  const i18n: SuperDocI18n = {
    locale: packLocale,
    formatLocale,
    lang: requestedLocale === undefined ? undefined : packLocale,
    t: (key, params) => lookup(key, params) ?? key,
    lookup,
    formatCommentDate: createCommentDateFormatter(packLocale, formatLocale),
    formatNumber: (value, options) => new Intl.NumberFormat(formatLocale, options).format(value),
  };
  return Object.freeze(i18n);
}

export interface EngineUiI18n {
  readonly locale: string;
  readonly formatLocale: string;
  readonly lang: string | undefined;
  readonly lookup: SuperDocStringLookup;
}

export function engineUiI18n(i18n: SuperDocI18n): EngineUiI18n {
  return { locale: i18n.locale, formatLocale: i18n.formatLocale, lang: i18n.lang, lookup: i18n.lookup };
}

const ENGLISH_LOCALE: ResolvedLocale = { packLocale: DEFAULT_LOCALE, formatLocale: DEFAULT_LOCALE };

export async function loadSuperDocI18n(options: SuperDocI18nOptions = {}): Promise<SuperDocI18n> {
  const translations = readTranslations(options.translations);
  const resolved = resolveLocale(options.locale, LOCALE_PACK_LOADERS.keys());
  const loadPack = LOCALE_PACK_LOADERS.get(resolved.packLocale);
  try {
    if (loadPack) return createSuperDocI18n(options.locale, translations, resolved, await loadPack());
  } catch (error) {
    console.warn(`[SuperDoc] Could not load the ${resolved.packLocale} interface strings; using English.`, error);
  }
  return createSuperDocI18n(options.locale, translations, ENGLISH_LOCALE, ENGLISH_MESSAGES);
}

export const ENGLISH_I18N: SuperDocI18n = createSuperDocI18n(
  undefined,
  NO_TRANSLATIONS,
  ENGLISH_LOCALE,
  ENGLISH_MESSAGES,
);
