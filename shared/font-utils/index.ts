export type WordFontFamily = 'swiss' | 'roman' | 'modern' | 'script' | 'decorative' | 'system' | 'auto' | (string & {});

export const FONT_FAMILY_FALLBACKS: Readonly<Record<string, string>> = Object.freeze({
  swiss: 'Arial, sans-serif',
  roman: 'Times New Roman, serif',
  modern: 'Courier New, monospace',
  script: 'cursive',
  decorative: 'fantasy',
  system: 'system-ui',
  auto: 'sans-serif',
});

export const DEFAULT_GENERIC_FALLBACK: string = 'sans-serif';

const INHERITED_FONT_FAMILY = 'inherit';

const SERIF_LIKE_FONTS = new Set([
  'cambria',
  'cambria math',
  'times',
  'times new roman',
  'georgia',
  'garamond',
  'palatino',
  'palatino linotype',
  'book antiqua',
  'baskerville',
  'cochin',
  'hoefler text',
  'minion pro',
  'didot',
  'bodoni mt',
  'constantia',
]);

const normalizeFontNameForLookup = (fontName: string): string => {
  if (!fontName || typeof fontName !== 'string') return '';
  return fontName
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();
};

const MONOSPACE_FONTS = new Set([
  'courier',
  'courier new',
  'consolas',
  'menlo',
  'monaco',
  'lucida console',
  'liberation mono',
  'dejavu sans mono',
  'source code pro',
]);

const inferGenericFallbackFromFontName = (fontName: string): string => {
  const name = normalizeFontNameForLookup(fontName);
  if (MONOSPACE_FONTS.has(name)) return 'monospace';
  return SERIF_LIKE_FONTS.has(name) ? 'serif' : DEFAULT_GENERIC_FALLBACK;
};

const normalizeParts = (value: string | undefined | null): string[] => splitOutsideQuotes(value || '', ',');

const splitOutsideQuotes = (str: string, delimiter: string): string[] => {
  if (!str.includes('"') && !str.includes("'")) {
    return str
      .split(delimiter)
      .map((p) => p.trim())
      .filter(Boolean);
  }

  const parts: string[] = [];
  let current = '';
  let inQuote = false;
  let quoteChar: string | null = null;
  let escaped = false;

  for (const char of str) {
    if (escaped) {
      current += char;
      escaped = false;
    } else if (char === '\\') {
      current += char;
      escaped = true;
    } else if (!inQuote && (char === '"' || char === "'")) {
      inQuote = true;
      quoteChar = char;
      current += char;
    } else if (inQuote && char === quoteChar) {
      inQuote = false;
      quoteChar = null;
      current += char;
    } else if (!inQuote && char === delimiter) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }

  if (current.trim()) parts.push(current.trim());

  return parts;
};

const CSS_IDENTIFIER = /^(?:--|-?(?:[a-zA-Z_]|[^\x00-\x7f]))(?:[a-zA-Z0-9_-]|[^\x00-\x7f])*$/;
const isClosedCssString = (value: string): boolean => {
  const quote = value[0];
  for (let i = 1; i < value.length - 1; i++) {
    const char = value[i];
    if (/[\x00-\x1f\x7f]/.test(char)) return false;
    if (char === quote) return false;
    if (char === '\\' && (++i >= value.length - 1 || /[\x00-\x1f\x7f]/.test(value[i]))) return false;
  }
  return true;
};
const serializeFamily = (family: string): string => {
  const first = family[0];
  if ((first === '"' || first === "'") && family.length > 1 && family.endsWith(first)) {
    if (isClosedCssString(family)) return family;
    family = family.slice(1, -1);
  }
  if (family.split(/\s+/).every((part) => CSS_IDENTIFIER.test(part))) return family;
  const escaped = family.replace(/["\\\x00-\x1f\x7f]/g, (char) =>
    char === '"' || char === '\\' ? `\\${char}` : `\\${char.charCodeAt(0).toString(16)} `,
  );
  return `"${escaped}"`;
};

export function mapWordFamilyFallback(wordFamily?: WordFontFamily | null): string {
  if (!wordFamily) return DEFAULT_GENERIC_FALLBACK;
  const mapped = FONT_FAMILY_FALLBACKS[wordFamily.toLowerCase()];
  return mapped || DEFAULT_GENERIC_FALLBACK;
}

export interface ToCssFontFamilyOptions {
  fallback?: string;
  wordFamily?: WordFontFamily | null;
  pitch?: string | null;
}

export function toCssFontFamily(
  fontName?: string | null,
  options: ToCssFontFamilyOptions = {},
): string | undefined | null {
  if (!fontName || typeof fontName !== 'string') return fontName;
  let trimmed = fontName.trim();
  if (!trimmed) return trimmed;
  const explicitParts = normalizeParts(trimmed);
  if (explicitParts.length > 1) {
    const serialized = explicitParts.map(serializeFamily);
    return serialized.every((part, i) => part === explicitParts[i]) ? trimmed : serialized.join(', ');
  }
  if (trimmed.toLowerCase() === INHERITED_FONT_FAMILY) return undefined;
  if (trimmed.includes(';')) {
    trimmed = splitOutsideQuotes(trimmed, ';').join(', ');
  }

  const { fallback, wordFamily, pitch } = options;
  const family = typeof wordFamily === 'string' ? wordFamily.trim().toLowerCase() : '';
  const fixedPitch = typeof pitch === 'string' && pitch.trim().toLowerCase() === 'fixed';
  const fallbackValue =
    fallback ??
    (fixedPitch ? 'monospace' : undefined) ??
    (family !== 'auto' && Object.prototype.hasOwnProperty.call(FONT_FAMILY_FALLBACKS, family)
      ? mapWordFamilyFallback(family)
      : undefined) ??
    inferGenericFallbackFromFontName(trimmed);

  const fallbackParts = normalizeParts(fallbackValue);
  const primaryParts = normalizeParts(trimmed);
  if (fallbackParts.length === 0) {
    return primaryParts.map(serializeFamily).join(', ');
  }

  const normalizedName = trimmed.toLowerCase();
  const includesName = fallbackParts.some((part) => part.toLowerCase() === normalizedName);
  if (includesName) {
    return fallbackParts.map(serializeFamily).join(', ');
  }

  return [...primaryParts, ...fallbackParts].map(serializeFamily).join(', ');
}

const CSS_GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
]);

export function getGenericFontFamily(fontFamily?: string | null): string | null {
  const stack = toCssFontFamily(fontFamily);
  if (typeof stack !== 'string') return null;
  for (const part of splitOutsideQuotes(stack, ',')) {
    const family = part.toLowerCase();
    if (CSS_GENERIC_FAMILIES.has(family)) return family;
  }
  return null;
}
