import type { WordThemeColorPalette } from '../ooxml/word-style-model/parse-theme.js';

export function normalizeHexColor(value: string | undefined | null): string | undefined {
  if (value == null) return undefined;
  const trimmed = String(value).trim();
  if (!trimmed) return undefined;
  if (/^auto$/i.test(trimmed)) return undefined;
  const stripped = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (!/^[0-9A-Fa-f]{6}$/.test(stripped)) {
    return trimmed;
  }
  return `#${stripped.toUpperCase()}`;
}

const THEME_COLOR_ALIASES: Readonly<Record<string, string>> = {
  bg1: 'lt1',
  tx1: 'dk1',
  bg2: 'lt2',
  tx2: 'dk2',
  background1: 'lt1',
  text1: 'dk1',
  background2: 'lt2',
  text2: 'dk2',
  light1: 'lt1',
  dark1: 'dk1',
  light2: 'lt2',
  dark2: 'dk2',
};

export function resolveThemeColor(
  themeColor: string | undefined,
  palette: WordThemeColorPalette | undefined,
): string | undefined {
  if (!themeColor || !palette) return undefined;
  const aliased = THEME_COLOR_ALIASES[themeColor] ?? themeColor;
  const value = palette[aliased] ?? palette[themeColor];
  if (!value) return undefined;
  return normalizeHexColor(value);
}

export function applyThemeTintShade(hexInput: string, themeTint?: string, themeShade?: string): string {
  const base = hexInput.startsWith('#') ? hexInput.slice(1) : hexInput;
  if (!/^[0-9A-Fa-f]{6}$/.test(base)) return hexInput;
  const tint = parseTintShadeByte(themeTint);
  const shade = parseTintShadeByte(themeShade);
  if (tint == null && shade == null) return `#${base.toUpperCase()}`;
  const r = parseInt(base.slice(0, 2), 16);
  const g = parseInt(base.slice(2, 4), 16);
  const b = parseInt(base.slice(4, 6), 16);
  let [rr, gg, bb] = [r, g, b];
  if (tint != null) {
    const ratio = tint / 255;
    rr = Math.round(rr + (255 - rr) * (1 - ratio));
    gg = Math.round(gg + (255 - gg) * (1 - ratio));
    bb = Math.round(bb + (255 - bb) * (1 - ratio));
  }
  if (shade != null) {
    const ratio = shade / 255;
    rr = Math.round(rr * ratio);
    gg = Math.round(gg * ratio);
    bb = Math.round(bb * ratio);
  }
  const toHex = (n: number): string => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(rr)}${toHex(gg)}${toHex(bb)}`;
}

function parseTintShadeByte(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!/^[0-9A-Fa-f]{2}$/.test(trimmed)) return undefined;
  return parseInt(trimmed, 16);
}
