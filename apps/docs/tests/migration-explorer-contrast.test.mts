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
  const pattern = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,8})`);

  const match = scope.match(pattern) ?? css.match(pattern);
  assert.ok(match, `token --${name} not found in global.css`);
  return match[1];
}

function rgb(hex: string): number[] {
  const value = hex.replace('#', '');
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

function pairsFor(theme: Theme): Array<[string, string, string]> {
  const explorerCode = theme === 'dark' ? token('sd-blue-300', theme) : token('sd-blue-600', theme);

  return [
    ['chip label', token('sd-text-secondary', theme), token('sd-surface', theme)],
    ['facet count', token('sd-text-tertiary', theme), token('sd-surface', theme)],
    ['selected chip label', '#ffffff', token('sd-blue-500', theme)],
    ['result count status', token('sd-text-tertiary', theme), token('sd-surface', theme)],
    ['symptom and notes prose', token('sd-text-secondary', theme), token('sd-surface', theme)],
    ['v2 replacement code', explorerCode, token('sd-surface', theme)],
    ['read-more link', explorerCode, token('sd-surface', theme)],
    ['column header', token('sd-text-tertiary', theme), token('sd-canvas', theme)],
    ['redesign pill', token('sd-blue-600', theme), token('sd-blue-50', theme)],
    ['unsupported pill', token('sd-error', theme), token('sd-error-surface', theme)],
    ['mechanical pill', token('sd-success', theme), token('sd-success-surface', theme)],
  ];
}

for (const theme of ['light', 'dark'] as const) {
  test(`explorer text meets WCAG AA in ${theme} mode`, () => {
    for (const [label, foreground, background] of pairsFor(theme)) {
      const ratio = contrast(foreground, background);
      assert.ok(
        ratio >= AA_SMALL_TEXT,
        `${theme}: ${label} is ${foreground} on ${background} = ${ratio.toFixed(2)}:1, below the ${AA_SMALL_TEXT}:1 AA floor`,
      );
    }
  });
}

test('the explorer declares a dark value for its code colour', () => {
  assert.match(
    explorerCss,
    /:global\(\.dark\)[^{]*\{\s*--sd-explorer-code:/,
    'explorer.module.css must override --sd-explorer-code for dark mode',
  );
});

test('no text rule uses a palette blue over the themed surface', () => {
  const rules = [...explorerCss.matchAll(/(^|\n)\.([\w-]+)[^{]*\{([^}]*)\}/g)];
  const offenders = rules
    .filter(([, , , body]) => /^\s*color:\s*var\(--sd-blue-\d+\)/m.test(body))
    .filter(([, , , body]) => !/^\s*background:/m.test(body))
    .map(([, , selector]) => `.${selector}`);

  assert.deepEqual(
    offenders,
    [],
    'palette blues are fixed across themes and unreadable on the dark surface. ' +
      'Use --sd-explorer-code, which carries its own dark value.',
  );
});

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
