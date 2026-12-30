import type { ThemeColors, ThemeConfig } from 'superdoc';
import presetManifest from '../../../packages/superdoc/src/assets/styles/helpers/theme-presets.json';

export type ThemePreset = Readonly<{
  id: string;
  label: string;
  className: string | null;
  tokens: readonly string[];
}>;

export const THEME_PLAYGROUND_PRESETS: readonly ThemePreset[] = [
  { id: 'none', label: 'None', className: null, tokens: [] },
  ...presetManifest.map(({ name, className, tokens }) => ({
    id: name,
    label: `${name.charAt(0).toUpperCase()}${name.slice(1)}`,
    className,
    tokens,
  })),
];

export type ThemePresetId = ThemePreset['id'];
export type ThemeAppearance = 'light' | 'dark';
export type CoreColorKey = 'action' | 'bg' | 'text' | 'border';
export type CoreValueKey = CoreColorKey | 'radius' | 'font';
export type CoreValues = Readonly<Record<CoreValueKey, string>>;

export type ThemeDraft = Readonly<{
  preset: ThemePresetId;
  appearance: ThemeAppearance;
  values: Readonly<Partial<CoreValues>>;
  toolbarOverride: boolean;
}>;

export const CORE_COLOR_CONTROLS = [
  { key: 'action', label: 'Accent', variable: '--sd-ui-action' },
  { key: 'bg', label: 'Background', variable: '--sd-ui-bg' },
  { key: 'text', label: 'Text', variable: '--sd-ui-text' },
  { key: 'border', label: 'Border', variable: '--sd-ui-border' },
] as const satisfies readonly { key: CoreColorKey; label: string; variable: `--sd-${string}` }[];

export const CORE_VARIABLES = {
  action: '--sd-ui-action',
  bg: '--sd-ui-bg',
  text: '--sd-ui-text',
  border: '--sd-ui-border',
  radius: '--sd-ui-radius',
  font: '--sd-ui-font-family',
} as const satisfies Record<CoreValueKey, `--sd-${string}`>;

export const RADIUS_OPTIONS = ['0px', '4px', '6px', '8px', '12px'] as const;

export const FONT_OPTIONS = [
  { label: 'Inter', value: 'Inter, sans-serif' },
  { label: 'System UI', value: 'system-ui, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Courier New', value: "'Courier New', monospace" },
] as const;

export const LIGHT_DEFAULTS: CoreValues = {
  action: '#1355ff',
  bg: '#ffffff',
  text: '#47484a',
  border: '#dbdbdb',
  radius: '6px',
  font: 'Arial, Helvetica, sans-serif',
};

export const DARK_COLORS = {
  action: '#7aa2ff',
  actionHover: '#a3bfff',
  actionText: '#0b0c10',
  bg: '#1f2329',
  hoverBg: '#2c313a',
  activeBg: '#3a4250',
  disabledBg: '#262a31',
  text: '#e6e8ee',
  textMuted: '#a6adbb',
  textDisabled: '#7a8191',
  border: '#3d4450',
} as const satisfies Required<ThemeColors>;

export const DARK_VARS = {
  '--sd-ui-comments-card-bg': '#262a31',
  '--sd-ui-comments-card-active-bg': '#2c313a',
} as const satisfies Record<`--sd-${string}`, string>;

export const TOOLBAR_OVERRIDE_BACKGROUND = {
  light: '#eef2ff',
  dark: '#2c3550',
} as const satisfies Record<ThemeAppearance, string>;

export const PAGE_BACKGROUND = '#ffffff';
export const EXAMPLE_THEME_NAME = 'product';

const HEX_COLOR = /^#[\da-f]{6}$/iu;

export function isHexColor(value: string): boolean {
  return HEX_COLOR.test(value);
}

export function toHexColor(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (HEX_COLOR.test(trimmed)) return trimmed;
  const short = trimmed.match(/^#([\da-f])([\da-f])([\da-f])$/u);
  if (short)
    return `#${short
      .slice(1)
      .map((channel) => channel + channel)
      .join('')}`;
  const rgb = trimmed.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/u);
  if (!rgb) return null;
  return `#${rgb
    .slice(1, 4)
    .map((channel) => Math.min(255, Number(channel)).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function hoverColor(color: string, appearance: ThemeAppearance): string {
  const channels = color.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/iu)?.slice(1);
  if (!channels) return color;
  return `#${channels
    .map((channel) => {
      const value = Number.parseInt(channel, 16);
      const next = appearance === 'dark' ? value + (255 - value) * 0.3 : value * 0.82;
      return Math.round(next).toString(16).padStart(2, '0');
    })
    .join('')}`;
}

export function presetClassName(preset: ThemePresetId): string | null {
  return THEME_PLAYGROUND_PRESETS.find((entry) => entry.id === preset)?.className ?? null;
}

export function definedValues(values: Partial<CoreValues>): Partial<CoreValues> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value));
}

export function effectiveValues(draft: ThemeDraft, presetDefaults: CoreValues): CoreValues {
  const base: CoreValues =
    draft.appearance === 'dark'
      ? {
          ...presetDefaults,
          action: DARK_COLORS.action,
          bg: DARK_COLORS.bg,
          text: DARK_COLORS.text,
          border: DARK_COLORS.border,
        }
      : presetDefaults;
  return { ...base, ...definedValues(draft.values) };
}

export function toThemeConfig(draft: ThemeDraft, name: string): ThemeConfig {
  const dark = draft.appearance === 'dark';
  const colors: ThemeColors = dark ? { ...DARK_COLORS } : {};
  for (const { key } of CORE_COLOR_CONTROLS) {
    const value = draft.values[key];
    if (value) colors[key] = value;
  }
  if (draft.values.action) colors.actionHover = hoverColor(draft.values.action, draft.appearance);

  const vars: Record<`--sd-${string}`, string> = {
    ...(colors.bg ? { '--sd-layout-page-bg': PAGE_BACKGROUND } : {}),
    ...(dark ? DARK_VARS : {}),
    ...(draft.toolbarOverride ? { '--sd-ui-toolbar-bg': TOOLBAR_OVERRIDE_BACKGROUND[draft.appearance] } : {}),
  };

  return {
    name,
    ...(dark ? { colorScheme: 'dark' as const } : {}),
    ...(Object.keys(colors).length > 0 ? { colors } : {}),
    ...(draft.values.radius ? { radius: draft.values.radius } : {}),
    ...(draft.values.font ? { font: draft.values.font } : {}),
    ...(Object.keys(vars).length > 0 ? { vars } : {}),
  };
}

function formatKey(key: string): string {
  return /^[a-z_$][\w$]*$/iu.test(key) ? key : quote(key);
}

function quote(value: string): string {
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

function formatValue(value: unknown, indent: string): string {
  if (typeof value === 'string') return quote(value);
  if (typeof value !== 'object' || value === null) return String(value);
  const inner = `${indent}  `;
  const lines = Object.entries(value).map(([key, entry]) => `${inner}${formatKey(key)}: ${formatValue(entry, inner)},`);
  return `{\n${lines.join('\n')}\n${indent}}`;
}

export function renderThemeCode(draft: ThemeDraft): string {
  const config = toThemeConfig(draft, EXAMPLE_THEME_NAME);
  const preset = presetClassName(draft.preset);
  const classes = [...(preset ? [quote(preset)] : []), 'themeClass'].join(', ');
  return `import { createTheme } from 'superdoc';

const themeClass = createTheme(${formatValue(config, '')});

document.documentElement.classList.add(${classes});`;
}

export function themeClassList(draft: ThemeDraft): string {
  return [presetClassName(draft.preset), `sd-theme-${EXAMPLE_THEME_NAME}`].filter(Boolean).join(' ');
}
