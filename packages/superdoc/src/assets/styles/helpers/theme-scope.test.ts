import { describe, expect, it } from 'vite-plus/test';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cssRules, importChain, rootDeclarations, varCalls } from '../../../test-support/custom-properties.js';
import { THEME_SCOPE_CLASS } from '../../../core/theme/theme-scope.js';

const here = dirname(fileURLToPath(import.meta.url));
const sheets = importChain(resolve(here, '../../../style.css'));
const scopeSheet = sheets.find(({ file }) => file.endsWith(`${sep}helpers${sep}theme-scope.css`));
const declared = rootDeclarations(sheets.filter((sheet) => sheet !== scopeSheet));
const PRIMITIVE = /^--sd-(?:color|font-size|radius)-/;
const DOCUMENT_PAINT = new Set(['--sd-layout-page-bg', '--sd-surface-page']);

const derivesFromThemeableToken = (value: string) =>
  varCalls(value).some(({ name }) => declared.has(name) && !PRIMITIVE.test(name));

const scopeDeclarations = () => cssRules(scopeSheet?.css ?? '').flatMap(({ declarations }) => declarations);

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
    expect(cssRules(scopeSheet!.css).map(({ scope }) => scope)).toEqual([[`:where(.${THEME_SCOPE_CLASS})`]]);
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
});
