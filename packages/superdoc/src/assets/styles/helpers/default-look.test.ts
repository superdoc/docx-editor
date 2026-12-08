import { describe, expect, it } from 'vite-plus/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_UI_FONT_FAMILY, THEMED_UI_FONT_FAMILY } from '../../../core/theme/default-ui-font-family.js';
import {
  componentLook,
  cssRules,
  importChain,
  isPresetScope,
  resolveValue,
  rootDeclarations,
  styleFiles,
} from '../../../test-support/custom-properties.js';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, '../../../..');
const publicRoot = resolve(packageRoot, '../..');
const sheets = importChain(resolve(packageRoot, 'src/style.css'));
const declared = rootDeclarations(sheets);
const themes = sheets.find(({ file }) => file.endsWith(`${sep}helpers${sep}themes.css`));
const themeScope = sheets.find(({ file }) => file.endsWith(`${sep}helpers${sep}theme-scope.css`));
const themeCascade = sheets.find(({ file }) => file.endsWith(`${sep}helpers${sep}theme-cascade.css`));

const componentFiles = [
  ...sheets
    .map(({ file }) => file)
    .filter((file) => file !== themes?.file && file !== themeScope?.file && file !== themeCascade?.file),
  ...styleFiles(
    resolve(packageRoot, 'src'),
    (file) => file.startsWith(resolve(packageRoot, 'src/dev') + sep) || sheets.some((sheet) => sheet.file === file),
  ),
  ...styleFiles(resolve(publicRoot, 'shared/common/components')),
];

describe('default look', () => {
  it('locks root custom property declarations and component fallbacks, no customer overrides', async () => {
    const report = {
      source: 'src/style.css import chain',
      rootDeclarations: Object.fromEntries(declared),
      rootDeclarationsWithoutFallback: [...declared]
        .filter(([name, value]) => resolveValue(value, declared, [name]).includes('unset('))
        .map(([name]) => name),
      ...componentLook(componentFiles, declared, publicRoot, new Set(sheets.map(({ file }) => file))),
    };
    await expect(`${JSON.stringify(report, null, 2)}\n`).toMatchFileSnapshot('./__snapshots__/default-look.txt');
  });

  it('resolves the root UI font to the font the toolbar and Editor used to set inline', () => {
    expect(resolveValue(declared.get('--sd-ui-font-family') ?? '', declared)).toBe(DEFAULT_UI_FONT_FAMILY);
    expect(THEMED_UI_FONT_FAMILY).toBe(`var(--sd-ui-font-family, ${DEFAULT_UI_FONT_FAMILY})`);
  });

  it('leaves the theme scope rule out of the lock, since it only copies root declarations behind an opt-in class', () => {
    expect(themeScope, 'theme-scope.css is part of the shipped style chain').toBeDefined();
    expect(cssRules(themeScope?.css ?? '').map(({ scope }) => scope.join(' '))).toEqual([
      ':where(.sd-theme-scope)',
      ':where(.sd-theme-scope.sd-appearance-light)',
    ]);
  });

  it('leaves the opt-in cascade out of the lock, since every rule needs the sd-cascade class on an ancestor', () => {
    expect(themeCascade, 'theme-cascade.css is part of the shipped style chain').toBeDefined();
    for (const { scope } of cssRules(themeCascade?.css ?? '')) {
      for (const selector of scope.join(' ').split(',')) expect(selector.trim()).toMatch(/^\.sd-cascade(?:\s|$)/);
    }
  });

  it('scopes every preset rule to a preset class, so presets never change the default look', () => {
    const unscoped = cssRules(themes?.css ?? '')
      .filter(({ scope }) => !isPresetScope(scope))
      .map(({ scope }) => scope.join(' ') || '(top level)');
    expect(themes, 'themes.css is part of the shipped style chain').toBeDefined();
    expect(unscoped).toEqual([]);
  });

  it('treats a rule as preset-only when every selector needs a preset class outside functional pseudo-classes', () => {
    expect(isPresetScope(['.sd-theme-word .superdoc-toolbar'])).toBe(true);
    expect(isPresetScope(['@media (prefers-color-scheme: dark)', '.sd-theme-word, .sd-theme-docs .x'])).toBe(true);
    expect(isPresetScope(['.sd-theme-word .x, .superdoc-toolbar'])).toBe(false);
    expect(isPresetScope(['.superdoc:not(.sd-theme-word)'])).toBe(false);
    expect(isPresetScope([':root:not(.sd-theme-word)'])).toBe(false);
    expect(isPresetScope([':is(:root, .sd-theme-word) .superdoc-toolbar'])).toBe(false);
    expect(isPresetScope([':where(.sd-theme-word, .superdoc) .x'])).toBe(false);
    expect(isPresetScope(['.sd-theme-word :is(.a, .b)'])).toBe(true);
    expect(isPresetScope(['@media (prefers-color-scheme: dark)', ':root'])).toBe(false);
    expect(isPresetScope(['.sd-theme-word + .superdoc-toolbar'])).toBe(false);
    expect(isPresetScope(['.sd-theme-word ~ div .superdoc-toolbar'])).toBe(false);
    expect(isPresetScope(['.sd-theme-word.x~div'])).toBe(false);
    expect(isPresetScope(['.sd-theme-word > .toolbar-label + .toolbar-action'])).toBe(true);
    expect(isPresetScope(['.sd-theme-word .a ~ .b'])).toBe(true);
    expect(isPresetScope(['.a + .sd-theme-word > .superdoc-toolbar'])).toBe(true);
    expect(isPresetScope(['.sd-theme-word [data-mode~="x"]'])).toBe(true);
    expect(isPresetScope(['.sd-theme-word[data-label="[Beta] editor"] + .superdoc-toolbar'])).toBe(false);
    expect(isPresetScope(['[data-x=".sd-theme-word"] .superdoc-toolbar'])).toBe(false);
    expect(isPresetScope([".sd-theme-word[data-label='a(b'] .x"])).toBe(true);
  });

  it('records each fallback mismatch by selector and property, so dropping one of two identical sites changes the lock', () => {
    const dir = mkdtempSync(join(tmpdir(), 'default-look-'));
    const file = join(dir, 'Surface.css');
    writeFileSync(file, '.a { color: var(--sd-x, #000); }\n.b { border-color: var(--sd-x, #000); }\n');
    const look = componentLook([file], new Map([['--sd-x', '#fff']]), dir);
    expect(look.fallbackMismatches).toEqual([
      'Surface.css .a { color }: --sd-x falls back to #000, declared #fff',
      'Surface.css .b { border-color }: --sd-x falls back to #000, declared #fff',
    ]);
  });

  it('records repeated fallbacks of one token in a declaration by position, so fixing one of two identical fallbacks changes the lock', () => {
    const dir = mkdtempSync(join(tmpdir(), 'default-look-'));
    const file = join(dir, 'Surface.css');
    writeFileSync(file, '.a { background: linear-gradient(var(--sd-x, #fff), var(--sd-x, #000)); }\n');
    const look = componentLook([file], new Map([['--sd-x', '#fff']]), dir);
    expect(look.fallbackMismatches).toEqual([
      'Surface.css .a { background #2 }: --sd-x falls back to #000, declared #fff',
    ]);
  });
});
