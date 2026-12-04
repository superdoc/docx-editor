import { describe, expect, it } from 'vite-plus/test';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cssRules,
  importChain,
  resolveValue,
  rootDeclarations,
  varCalls,
} from '../../../test-support/custom-properties.js';
import { buildTheme } from '../../../core/theme/create-theme.js';
import { DARK_THEME_CLASS, LIGHT_APPEARANCE_CLASS, THEME_SCOPE_CLASS } from '../../../core/theme/theme-scope.js';

const here = dirname(fileURLToPath(import.meta.url));
const sheets = importChain(resolve(here, '../../../style.css'));
const scopeSheet = sheets.find(({ file }) => file.endsWith(`${sep}helpers${sep}theme-scope.css`));
const presetSheet = sheets.find(({ file }) => file.endsWith(`${sep}helpers${sep}themes.css`));
const declared = rootDeclarations(sheets.filter((sheet) => sheet !== scopeSheet));
const PRIMITIVE = /^--sd-(?:color|font-size|radius)-/;
const DOCUMENT_PAINT = new Set(['--sd-layout-page-bg', '--sd-surface-page']);

const derivesFromThemeableToken = (value: string) =>
  varCalls(value).some(({ name }) => declared.has(name) && !PRIMITIVE.test(name));

const pageBackground = (tokens: ReadonlyMap<string, string>) => resolveValue('var(--sd-layout-page-bg)', tokens);

const scopeDeclarations = () =>
  cssRules(scopeSheet?.css ?? '')
    .flatMap(({ declarations }) => declarations)
    .filter(([name]) => name.startsWith('--'));

describe('theme scope stylesheet', () => {
  it('is part of the shipped style chain, ahead of the presets', () => {
    const files = sheets.map(({ file }) => file);
    const presets = files.findIndex((file) => file.endsWith(`${sep}helpers${sep}themes.css`));
    expect(scopeSheet).toBeDefined();
    expect(files.indexOf(scopeSheet!.file)).toBeLessThan(presets);
  });

  it('re-derives every root token built from another themeable token, in root order, and nothing else', () => {
    const expected = [...declared].filter(
      ([name, value]) => !DOCUMENT_PAINT.has(name) && derivesFromThemeableToken(value),
    );
    expect(scopeDeclarations(), 'copy each listed root declaration into theme-scope.css').toEqual(expected);
  });

  it('has zero specificity, so a theme class or host rule on the same element wins', () => {
    expect(cssRules(scopeSheet!.css).map(({ scope }) => scope)).toEqual([
      [`:where(.${THEME_SCOPE_CLASS})`],
      [`:where(.${THEME_SCOPE_CLASS}.${LIGHT_APPEARANCE_CLASS})`],
    ]);
  });

  it('pins a light color scheme only for an instance that asked for the light appearance', () => {
    const [, light] = cssRules(scopeSheet!.css);
    expect(light.declarations).toEqual([['color-scheme', 'light']]);
  });

  it('keeps semantic tokens out, so ancestor values such as a host token bridge still reach the scope', () => {
    const redeclared = new Set(scopeDeclarations().map(([name]) => name));
    for (const token of ['--sd-ui-bg', '--sd-ui-action', '--sd-ui-text', '--sd-ui-border', '--sd-ui-font-family']) {
      expect(redeclared.has(token), token).toBe(false);
    }
    expect(redeclared.has('--sd-ui-toolbar-bg')).toBe(true);
  });

  it('keeps the document page paint out, so a dark interface theme does not darken the page under black text', () => {
    const redeclared = new Set(scopeDeclarations().map(([name]) => name));
    for (const token of DOCUMENT_PAINT) expect(redeclared.has(token), token).toBe(false);
  });

  it('paints the document page the same whether a theme with a tinted bg is on <html> or on one Editor', () => {
    const { className, css } = buildTheme({ name: 'tinted-page-check', colors: { bg: '#1f2937', text: '#f9fafb' } });
    const theme = cssRules(css)
      .filter(({ scope }) => scope.join(' ') === `.${className}`)
      .flatMap(({ declarations }) => declarations);
    expect(theme).toContainEqual(['--sd-ui-bg', '#1f2937']);
    const themedRoot = new Map([...declared, ...theme]);
    const inherited = new Map([...declared.keys()].map((name) => [name, resolveValue(`var(${name})`, declared)]));
    const themedEditor = new Map([...inherited, ...scopeDeclarations(), ...theme]);
    expect(pageBackground(themedRoot)).toBe('#ffffff');
    expect(pageBackground(themedEditor)).toBe(pageBackground(themedRoot));
  });

  it('restores the root default of each dark preset token the scope does not recalculate, for a light instance', () => {
    const rules = cssRules(presetSheet?.css ?? '');
    const resetScope = `.${DARK_THEME_CLASS} :where(.${THEME_SCOPE_CLASS}.${LIGHT_APPEARANCE_CLASS})`;
    const declarationsOf = (selector: string) =>
      rules.find(({ scope }) => scope.join(' ') === selector)?.declarations ?? [];
    const recalculated = new Set(scopeDeclarations().map(([name]) => name));
    const expected = declarationsOf(`.${DARK_THEME_CLASS}`)
      .map(([name]) => name)
      .filter((name) => name.startsWith('--') && !recalculated.has(name) && !DOCUMENT_PAINT.has(name))
      .map((name) => [name, declared.get(name) ?? 'initial']);
    expect(expected.length).toBeGreaterThan(0);
    expect(declarationsOf(resetScope), 'regenerate the light reset rule from the dark preset').toEqual(expected);
    expect(
      rules[0].scope.join(' '),
      'the reset comes first, so a preset or createTheme() class on the instance wins',
    ).toBe(resetScope);
  });
});
