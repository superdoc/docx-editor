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
import { DEFAULT_LOCALE, resolveLocale, type RequestedLocale, type ResolvedLocale } from './resolve-locale.js';

export type SuperDocMessageParams = Readonly<Record<string, string | number>>;

export type SuperDocTranslate = (key: PublicUiStringKey, params?: SuperDocMessageParams) => string;

export type SuperDocStringLookup = (key: string, params?: SuperDocMessageParams) => string | undefined;

export type SuperDocStringOverrides = Readonly<Partial<Record<SuperDocStringKey, string>>>;

export type SuperDocTranslations = { readonly [Locale in BundledLocale]?: SuperDocStringOverrides };

export interface SuperDocI18n {
  readonly locale: string;
  readonly lang: string | undefined;
  readonly t: SuperDocTranslate;
  readonly lookup: SuperDocStringLookup;
  readonly formatCommentDate: CommentDateFormatter;
}

export interface SuperDocI18nOptions {
  readonly locale?: RequestedLocale;
  readonly translations?: SuperDocTranslations;
}

type StringTable = ReadonlyMap<string, string>;

const PLACEHOLDER = /\{(\w+)\}/g;

function flattenMessages(messages: MessagePack): ReadonlyMap<string, string> {
  const flat = new Map<string, string>();
  for (const [area, entries] of Object.entries(messages)) {
    for (const [name, value] of Object.entries(entries)) {
      if (typeof value === 'string') flat.set(`${area}.${name}`, value);
    }
  }
  return flat;
}

function readStrings(strings: unknown): StringTable {
  const table = new Map<string, string>();
  if (!isPlainObject(strings)) return table;
  for (const [key, value] of Object.entries(strings)) {
    if (typeof value === 'string') table.set(key, value);
  }
  return table;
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
    byLocale.set(locale, readStrings(strings));
  }
  return byLocale;
}

function interpolate(template: string, params: SuperDocMessageParams | undefined): string {
  if (!params) return template;
  return template.replace(PLACEHOLDER, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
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

  const lookup: SuperDocStringLookup = (key, params) => {
    const template = overrides.get(key) ?? packStrings.get(key) ?? ENGLISH_STRINGS.get(key);
    return template === undefined ? undefined : interpolate(template, params);
  };

  const i18n: SuperDocI18n = {
    locale: packLocale,
    lang: requestedLocale === undefined ? undefined : packLocale,
    t: (key, params) => lookup(key, params) ?? key,
    lookup,
    formatCommentDate: createCommentDateFormatter(packLocale, formatLocale),
  };
  return Object.freeze(i18n);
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
