import {
  buildTheme,
  createTheme,
  type KnownThemeToken,
  type ThemeColors,
  type ThemeConfig,
  type ThemeResult,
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

void [knownVars, unknownToken, themeClass, compatibleTheme, generatedClass, generatedCss, invalidVariable];
