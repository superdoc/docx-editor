export const DEFAULT_LOCALE = 'en';

export interface ResolvedLocale {
  readonly packLocale: string;
  readonly formatLocale: string;
}

export type RequestedLocale = string | readonly string[] | undefined;

function parseLocale(tag: unknown): Intl.Locale | null {
  if (typeof tag !== 'string') return null;
  try {
    const [canonical] = Intl.getCanonicalLocales(tag);
    return canonical ? new Intl.Locale(canonical) : null;
  } catch {
    return null;
  }
}

function sameLanguageAndScript(requested: Intl.Locale, pack: Intl.Locale): boolean {
  return requested.language === pack.language && requested.maximize().script === pack.maximize().script;
}

function matchPack(requested: Intl.Locale, packLocales: readonly Intl.Locale[]): string | null {
  const candidates = [requested.baseName, requested.script ? `${requested.language}-${requested.script}` : null];
  for (const candidate of candidates) {
    const exact = packLocales.find((pack) => pack.baseName === candidate);
    if (exact) return exact.baseName;
  }
  return packLocales.find((pack) => sameLanguageAndScript(requested, pack))?.baseName ?? null;
}

export function resolveLocale(requested: RequestedLocale, availableLocales: Iterable<string>): ResolvedLocale {
  const packLocales = [...availableLocales].map(parseLocale).filter((locale) => locale !== null);
  const tags: readonly unknown[] = typeof requested === 'string' ? [requested] : (requested ?? []);
  for (const tag of tags) {
    const locale = parseLocale(tag);
    if (!locale) continue;
    const packLocale = matchPack(locale, packLocales);
    if (packLocale) return { packLocale, formatLocale: locale.baseName };
  }
  return { packLocale: DEFAULT_LOCALE, formatLocale: DEFAULT_LOCALE };
}
