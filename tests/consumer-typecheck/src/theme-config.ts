import {
  buildTheme,
  createTheme,
  type Config,
  type KnownThemeToken,
  type SuperDoc,
  type ThemeAppearance,
  type ThemeBuildOptions,
  type ThemeColors,
  type ThemeConfig,
  type ThemeResult,
  type ThemeScopeConfig,
  type ThemeVariableOverrides,
} from 'superdoc';

const colors = {
  action: '#2563eb',
  bg: '#f8fafc',
  text: '#0f172a',
  border: '#cbd5e1',
} satisfies ThemeColors;

const vars = {
  '--sd-ui-toolbar-bg': '#eef2ff',
} satisfies ThemeVariableOverrides;

const toolbarToken: KnownThemeToken = '--sd-ui-toolbar-bg';
const knownVars: ThemeVariableOverrides = { [toolbarToken]: '#eef2ff', '--sd-product-accent': '#4f46e5' };

const dynamicVars: Record<string, string> = { '--sd-ui-menu-bg': '#ffffff' };

const productTheme = {
  name: 'product',
  colors,
  radius: '8px',
  vars,
} satisfies ThemeConfig;

const themeClass: string = createTheme(productTheme);
const compatibleTheme: ThemeConfig = { vars: dynamicVars };
const themeResult: ThemeResult = buildTheme(productTheme);
const generatedClass: string = themeResult.className;
const generatedCss: string = themeResult.css;

const invalidVariable = {
  // @ts-expect-error Theme variable names must start with --sd-.
  '--application-toolbar-bg': '#ffffff',
} satisfies ThemeVariableOverrides;

// @ts-expect-error KnownThemeToken lists SuperDoc variable names only.
const unknownToken: KnownThemeToken = '--sd-product-accent';

const darkTheme = { name: 'dark', colors: { bg: '#111827' }, colorScheme: 'dark' } satisfies ThemeConfig;
// @ts-expect-error colorScheme accepts light, dark, or 'light dark'.
const invalidScheme: ThemeConfig = { colorScheme: 'dim' };
const dualTheme = {
  colors,
  dark: { colors: { bg: '#111827', text: '#f9fafb' }, shadow: 'none', vars: { [toolbarToken]: '#1f2937' } },
} satisfies ThemeConfig;
const dualClass: string = createTheme(dualTheme);
// @ts-expect-error dark takes colors, shadow and vars; font applies in both modes.
const darkFont: ThemeConfig = { dark: { font: 'serif' } };
// @ts-expect-error dark colors use the ThemeColors keys.
const darkUnknownColor: ThemeConfig = { dark: { colors: { background: '#111827' } } };
const layerOptions: ThemeBuildOptions = { layer: 'superdoc' };
const layeredCss: string = buildTheme(darkTheme, layerOptions).css;

const scoped: ThemeScopeConfig = { className: themeClass, portalTarget: '#app-portals' };
const byClass: Config['theme'] = themeClass;
const byScope: Config['theme'] = scoped;
// @ts-expect-error A scoped theme needs its class name.
const missingClass: Config['theme'] = { portalTarget: document.body };

declare const superdoc: SuperDoc;
const themeArguments: Parameters<SuperDoc['setTheme']> = [scoped];
const themeReturn: ReturnType<SuperDoc['setTheme']> = superdoc.setTheme(...themeArguments);
superdoc.setTheme(null);

const appearance: ThemeAppearance = 'system';
const byAppearance: Config['appearance'] = appearance;
// @ts-expect-error appearance accepts light, dark, or system.
const invalidAppearance: Config['appearance'] = 'auto';
const appearanceArguments: Parameters<SuperDoc['setAppearance']> = ['dark'];
const appearanceReturn: ReturnType<SuperDoc['setAppearance']> = superdoc.setAppearance(...appearanceArguments);
superdoc.setAppearance(null);

void [knownVars, unknownToken, themeClass, compatibleTheme, generatedClass, generatedCss, invalidVariable];
void [invalidScheme, layeredCss, byClass, byScope, missingClass, themeReturn];
void [byAppearance, invalidAppearance, appearanceReturn, dualClass, darkFont, darkUnknownColor];
