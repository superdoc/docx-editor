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

export type SuperDocTranslations = { readonly [Locale in BundledLocale]?: SuperDocStringOverrides } & {
  readonly [languageTag: string]: SuperDocStringOverrides | undefined;
};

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

function singularOverridesOf(table: StringTable): StringTable {
  const singulars = new Map<string, string>();
  for (const [deprecatedKey, currentKey] of Object.entries(DEPRECATED_SINGULAR_KEY_ALIASES)) {
    const value = table.get(deprecatedKey);
    if (value !== undefined) singulars.set(currentKey, value);
  }
  return singulars;
}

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

const ENGLISH_STRINGS = flattenMessages(ENGLISH_MESSAGES);

function argumentNames(message: UiMessage): string[] {
  return message.flatMap((part) => {
    if (part.kind === 'argument') return [part.name];
    if (part.kind === 'plural') return [part.name, ...[...part.branches.values()].flatMap(argumentNames)];
    return [];
  });
}

function unknownPlaceholders(key: string, message: UiMessage): string[] {
  const english = ENGLISH_STRINGS.get(key);
  const englishMessage = english === undefined ? undefined : parseUiMessage(english);
  if (englishMessage === undefined || englishMessage instanceof Error) return [];
  const known = new Set(argumentNames(englishMessage));
  return [...new Set(argumentNames(message))].filter((name) => !known.has(name));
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
    const unknown = unknownPlaceholders(key, message);
    if (unknown.length > 0) {
      const names = unknown.map((name) => `{${name}}`).join(', ');
      console.warn(
        `[SuperDoc] translations["${tag}"]["${key}"] uses ${names}, which SuperDoc does not fill for this label; it shows as written.`,
      );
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

interface EntryLanguage {
  readonly language: string;
  readonly isBaseTag: boolean;
}

function languageOfTag(tag: string): EntryLanguage | null {
  try {
    const [canonical] = Intl.getCanonicalLocales(tag);
    if (!canonical) return null;
    const language = new Intl.Locale(canonical).baseName;
    return { language, isBaseTag: canonical === language };
  } catch {
    return null;
  }
}

function readTranslations(translations: unknown): ReadonlyMap<string, StringTable> {
  const byLocale = new Map<string, StringTable>();
  const fromBaseTag = new Map<string, string>();
  if (!isPlainObject(translations)) return byLocale;
  for (const [tag, strings] of Object.entries(translations)) {
    if (strings === undefined) continue;
    const entry = languageOfTag(tag);
    if (entry === null) {
      console.warn(`[SuperDoc] Ignoring translations["${tag}"]: it is not a valid BCP 47 language tag.`);
      continue;
    }
    if (!isPlainObject(strings)) {
      console.warn(`[SuperDoc] Ignoring translations["${tag}"]: it is not an object of strings.`);
      continue;
    }
    const { language, isBaseTag } = entry;
    const baseTag = fromBaseTag.get(language);
    if (baseTag !== undefined && !isBaseTag) {
      console.warn(
        `[SuperDoc] Ignoring translations["${tag}"]: translations["${baseTag}"] already covers ${language}.`,
      );
      continue;
    }
    if (byLocale.has(language)) {
      console.warn(`[SuperDoc] translations has more than one entry for ${language}; using translations["${tag}"].`);
    }
    if (isBaseTag) fromBaseTag.set(language, tag);
    byLocale.set(language, readStrings(tag, language, strings));
  }
  return byLocale;
}

const NO_TRANSLATIONS: ReadonlyMap<string, StringTable> = new Map();

const LISTED_MISSING_KEYS = 5;

function createMissingStringReporter(tag: string, fallbackLocale: string): (key: string) => void {
  const reported = new Set<string>();
  let pending: string[] = [];
  const flush = () => {
    const listed = pending.slice(0, LISTED_MISSING_KEYS).map((key) => `"${key}"`);
    const more = pending.length - listed.length;
    console.warn(
      `[SuperDoc] translations["${tag}"] has no text for ${listed.join(', ')}${more > 0 ? ` and ${more} more` : ''}; showing the ${fallbackLocale} text.`,
    );
    pending = [];
  };
  return (key) => {
    if (reported.has(key)) return;
    reported.add(key);
    if (pending.length === 0) queueMicrotask(flush);
    pending.push(key);
  };
}

interface ChosenLanguage {
  readonly resolved: ResolvedLocale;
  readonly ownStrings: StringTable | undefined;
}

function createSuperDocI18n(
  requestedLocale: RequestedLocale,
  translations: ReadonlyMap<string, StringTable>,
  { resolved, ownStrings }: ChosenLanguage,
  packLocale: string,
  pack: MessagePack,
): SuperDocI18n {
  const locale = resolved.packLocale;
  const formatLocale = resolved.formatLocale;
  const packStrings = pack === ENGLISH_MESSAGES ? ENGLISH_STRINGS : flattenMessages(pack);
  const packOverrides = translations.get(packLocale) ?? new Map<string, string>();
  const packSingulars = singularOverridesOf(packOverrides);
  const own = ownStrings && {
    strings: ownStrings,
    singulars: singularOverridesOf(ownStrings),
    reportMissing: createMissingStringReporter(locale, packLocale),
  };

  const fromTranslations = (
    tag: string,
    table: StringTable,
    singulars: StringTable,
    key: string,
    params?: SuperDocMessageParams,
  ) => {
    const value = table.get(key) ?? (Number(params?.count) === 1 ? singulars.get(key) : undefined);
    return value === undefined ? undefined : formatUiMessage(value, params, tag, formatLocale);
  };

  const lookup: SuperDocStringLookup = (key, params) => {
    if (own) {
      const text = fromTranslations(locale, own.strings, own.singulars, key, params);
      if (text !== undefined) return text;
      own.reportMissing(key);
    }
    const overridden = fromTranslations(packLocale, packOverrides, packSingulars, key, params);
    if (overridden !== undefined) return overridden;
    const packed = packStrings.get(key);
    if (packed !== undefined) return formatUiMessage(packed, params, packLocale, formatLocale);
    const english = ENGLISH_STRINGS.get(key);
    return english === undefined ? undefined : formatUiMessage(english, params, DEFAULT_LOCALE, formatLocale);
  };

  const i18n: SuperDocI18n = {
    locale,
    formatLocale,
    lang: requestedLocale === undefined ? undefined : locale,
    t: (key, params) => lookup(key, params) ?? key,
    lookup,
    formatCommentDate: createCommentDateFormatter(locale, formatLocale),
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

const ENGLISH_CHOICE: ChosenLanguage = { resolved: ENGLISH_LOCALE, ownStrings: undefined };

function chooseLanguage(requested: RequestedLocale, translations: ReadonlyMap<string, StringTable>): ChosenLanguage {
  const resolved = resolveLocale(requested, [...LOCALE_PACK_LOADERS.keys(), ...translations.keys()]);
  const ownStrings = LOCALE_PACK_LOADERS.has(resolved.packLocale) ? undefined : translations.get(resolved.packLocale);
  return { resolved, ownStrings };
}

export async function loadSuperDocI18n(options: SuperDocI18nOptions = {}): Promise<SuperDocI18n> {
  const translations = readTranslations(options.translations);
  const chosen = chooseLanguage(options.locale, translations);
  const packLocale = chosen.ownStrings
    ? resolveLocale(chosen.resolved.packLocale, LOCALE_PACK_LOADERS.keys()).packLocale
    : chosen.resolved.packLocale;
  const loadPack = LOCALE_PACK_LOADERS.get(packLocale);
  try {
    if (loadPack) return createSuperDocI18n(options.locale, translations, chosen, packLocale, await loadPack());
  } catch (error) {
    console.warn(`[SuperDoc] Could not load the ${packLocale} interface strings; using English.`, error);
  }
  const englishChoice = chosen.ownStrings ? chosen : ENGLISH_CHOICE;
  return createSuperDocI18n(options.locale, translations, englishChoice, DEFAULT_LOCALE, ENGLISH_MESSAGES);
}

export const ENGLISH_I18N: SuperDocI18n = createSuperDocI18n(
  undefined,
  NO_TRANSLATIONS,
  ENGLISH_CHOICE,
  DEFAULT_LOCALE,
  ENGLISH_MESSAGES,
);

/** Resolve a built-in interface message without creating an editor instance. */
export async function getSuperDocMessage(
  key: PublicUiStringKey,
  options: SuperDocI18nOptions = {},
  params?: SuperDocMessageParams,
): Promise<string> {
  return (await loadSuperDocI18n(options)).t(key, params);
}
