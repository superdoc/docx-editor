const SAFE_SCHEME = /^(https?|mailto|tel):/i;
const DANGEROUS_SCHEME = /^(javascript|data|vbscript):/i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const ASCII_TAB_OR_NEWLINE = /[\t\n\r]/;
const LEADING_C0_CONTROL_OR_SPACE = /^[\x00-\x20]+/;

export function sanitizeHref(value: unknown): { href: string } | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (ASCII_TAB_OR_NEWLINE.test(trimmed)) return null;

  if (trimmed.startsWith('#')) return { href: trimmed };

  const schemeAsParsed = trimmed.replace(LEADING_C0_CONTROL_OR_SPACE, '');
  if (DANGEROUS_SCHEME.test(schemeAsParsed)) return null;

  if (HAS_SCHEME.test(schemeAsParsed)) {
    return SAFE_SCHEME.test(schemeAsParsed) ? { href: trimmed } : null;
  }

  return { href: trimmed };
}
