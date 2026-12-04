import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const globalCssUrl = new URL('../app/global.css', import.meta.url);
const explorerCssUrl = new URL('../components/mdx/migration-explorer.module.css', import.meta.url);

const css = await readFile(globalCssUrl, 'utf8');
const explorerCss = await readFile(explorerCssUrl, 'utf8');

type Theme = 'light' | 'dark';

function token(name: string, theme: Theme): string {
  const darkBlockStart = css.indexOf('.dark {');
  assert.ok(darkBlockStart > 0, 'global.css has no .dark block; this test assumes one exists');

  const scope = theme === 'dark' ? css.slice(darkBlockStart) : css.slice(0, darkBlockStart);
  const pattern = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,8}|var\\(--([\\w-]+)\\))`);

  const match = scope.match(pattern) ?? css.match(pattern);
  assert.ok(match, `token --${name} not found in global.css`);
  return match[2] ? token(match[2], theme) : match[1];
}

function rgb(hex: string): number[] {
  const value = hex.replace('#', '');
  assert.ok(
    value.length === 3 || value.length === 6,
    `${hex} is not an opaque colour; contrast is measured on #rgb or #rrggbb values only`,
  );
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value;
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16));
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const AA_SMALL_TEXT = 4.5;
const PAGE_SURFACES = ['site-background', 'site-surface'];

function colourOf(value: string, theme: Theme): string {
  const hex = value.match(/^#[0-9a-fA-F]{3,8}$/);
  if (hex) return hex[0];
  const reference = value.match(/^var\(--([\w-]+)\)$/);
  assert.ok(reference, `cannot resolve colour value "${value}"; use a hex colour or a single var() token`);
  return token(reference[1], theme);
}

type TextRule = { selector: string; color: string; background: string | undefined };

function declarations(body: string): Map<string, string> {
  return new Map(
    body
      .split(';')
      .map((declaration) => declaration.match(/^\s*([\w-]+)\s*:\s*(.+?)\s*$/s))
      .filter((match) => match !== null)
      .map((match) => [match[1], match[2]]),
  );
}

const textRules: TextRule[] = [...explorerCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) => {
  const properties = declarations(body);
  const color = properties.get('color');
  if (color === undefined || color === 'inherit') return [];
  const background = properties.get('background');
  return [{ selector: selector.trim(), color, background: background === 'transparent' ? undefined : background }];
});

test('every colour declaration in the explorer stylesheet is checked', () => {
  const colourDeclarations = [...explorerCss.matchAll(/(?:^|[;{])\s*color\s*:\s*([^;}]+)/g)]
    .map((match) => match[1].trim())
    .filter((value) => value !== 'inherit');
  assert.equal(textRules.length, colourDeclarations.length);
  assert.ok(textRules.some((rule) => rule.selector === '.v2 code'));
});

for (const theme of ['light', 'dark'] as const) {
  test(`explorer text meets WCAG AA in ${theme} mode`, () => {
    for (const rule of textRules) {
      const foreground = colourOf(rule.color, theme);
      const backgrounds =
        rule.background === undefined
          ? PAGE_SURFACES.map((surface) => token(surface, theme))
          : [colourOf(rule.background, theme)];
      for (const background of backgrounds) {
        const ratio = contrast(foreground, background);
        assert.ok(
          ratio >= AA_SMALL_TEXT,
          `${theme}: ${rule.selector} is ${rule.color} (${foreground}) on ${background} = ${ratio.toFixed(2)}:1, below the ${AA_SMALL_TEXT}:1 AA floor`,
        );
      }
    }
  });
}

test('the explorer stylesheet does not dim text with opacity', () => {
  const declarations = [...explorerCss.matchAll(/^\s*opacity:\s*([\d.]+)/gm)].map((match) => Number(match[1]));
  const dimmed = declarations.filter((value) => value < 1);

  assert.deepEqual(
    dimmed,
    [],
    `opacity < 1 dims text below its token contrast. Found: ${dimmed.join(', ')}. ` +
      'Use a lighter token instead so the ratio stays measurable.',
  );
});
