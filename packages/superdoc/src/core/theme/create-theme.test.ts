import { describe, expect, it, beforeEach, vi } from 'vite-plus/test';
import { createTheme, buildTheme, type ThemeBuildOptions, type ThemeConfig } from './create-theme.ts';

describe('createTheme', () => {
  beforeEach(() => {
    document.querySelectorAll('[data-sd-theme]').forEach((el) => el.remove());
  });

  it('returns a class name with sd-theme- prefix', () => {
    const cls = createTheme({ colors: { action: '#ff0000' } });
    expect(cls).toMatch(/^sd-theme-/);
  });

  it('uses the provided name', () => {
    expect(createTheme({ name: 'dark', colors: { bg: '#000' } })).toBe('sd-theme-dark');
  });

  it('generates unique names when no name provided', () => {
    const a = createTheme({ colors: { action: '#111' } });
    const b = createTheme({ colors: { action: '#222' } });
    expect(a).not.toBe(b);
  });

  it('derives an unnamed class from its CSS, so separate bundles or server and client builds agree', () => {
    const config = { colors: { action: '#111' } };
    expect(createTheme(config)).toBe(buildTheme(config).className);
    expect(createTheme({ ...config })).toBe(createTheme(config));
  });

  it('gives palettes whose short hashes collided their own classes', () => {
    const a = buildTheme({ colors: { bg: '#f91b14', action: '#20201e' } }).className;
    const b = buildTheme({ colors: { bg: '#59b2e9', action: '#6e6e6c' } }).className;
    expect(a).not.toBe(b);
  });

  it('keeps two unnamed themes in separate style elements', () => {
    const a = createTheme({ colors: { action: '#111' } });
    const b = createTheme({ colors: { action: '#222' } });
    expect(document.querySelector(`[data-sd-theme="${a}"]`)?.textContent).toContain('#111');
    expect(document.querySelector(`[data-sd-theme="${b}"]`)?.textContent).toContain('#222');
  });

  describe('style injection', () => {
    it('injects a style element into the document', () => {
      const cls = createTheme({ name: 'inject', colors: { action: '#abc' } });
      const style = document.querySelector(`[data-sd-theme="${cls}"]`);
      expect(style).not.toBeNull();
      expect(style!.textContent).toContain('--sd-ui-action: #abc');
    });

    it('updates existing style element on re-call with same name', () => {
      createTheme({ name: 'reuse', colors: { action: '#111' } });
      createTheme({ name: 'reuse', colors: { action: '#222' } });
      const styles = document.querySelectorAll('[data-sd-theme="sd-theme-reuse"]');
      expect(styles.length).toBe(1);
      expect(styles[0].textContent).toContain('#222');
    });

    it('removes the earlier CSS when the same name is created again with no values', () => {
      createTheme({ name: 'cleared', colors: { action: '#111' } });
      expect(createTheme({ name: 'cleared' })).toBe('sd-theme-cleared');
      expect(document.querySelector('[data-sd-theme="sd-theme-cleared"]')).toBeNull();
    });

    it('returns class name even with empty config', () => {
      const cls = createTheme({ name: 'empty' });
      expect(cls).toBe('sd-theme-empty');
      expect(document.querySelector('[data-sd-theme="sd-theme-empty"]')).toBeNull();
    });
  });

  describe('buildTheme', () => {
    it('does not inject styles into the DOM', () => {
      buildTheme({ name: 'no-inject', colors: { action: '#abc' } });
      expect(document.querySelector('[data-sd-theme="sd-theme-no-inject"]')).toBeNull();
    });

    it('emits an unlayered rule and warns for an invalid layer name', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const config = { name: 'bad-layer', radius: '4px' };
      expect(buildTheme(config, { layer: 'a b' })).toEqual(buildTheme(config));
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
    });

    it('emits nothing for an empty theme, even with a layer', () => {
      expect(buildTheme({ name: 'empty-layer' }, { layer: 'superdoc' }).css).toBe('');
    });
  });

  describe('dark values', () => {
    const brand: ThemeConfig = { colors: { action: '#0a7d39', bg: '#fff8e1' }, radius: '6px' };

    it('emits the 2.x single rule, byte for byte, when dark is omitted', () => {
      const expected =
        '.sd-theme-brand {\n  --sd-ui-action: #0a7d39;\n  --sd-ui-bg: #fff8e1;\n  --sd-ui-radius: 6px;\n}';
      expect(buildTheme({ name: 'brand', ...brand }).css).toBe(expected);
      expect(buildTheme({ name: 'brand', ...brand, dark: undefined }).css).toBe(expected);
      expect(buildTheme(brand).className).toBe(buildTheme({ ...brand, dark: undefined }).className);
    });

    it('gives an unnamed theme with dark values its own class', () => {
      const light = buildTheme(brand).className;
      const emptyDark = buildTheme({ ...brand, dark: {} }).className;
      const dark = buildTheme({ ...brand, dark: { colors: { bg: '#14110a' } } }).className;
      expect(new Set([light, emptyDark, dark]).size).toBe(3);
    });

    it('takes only colors, shadow and vars from dark', () => {
      const dark = {
        colors: { bg: '#14110a' },
        font: 'serif',
        radius: '0',
        colorScheme: 'light',
      } as ThemeConfig['dark'];
      const { css } = buildTheme({ name: 'strict-dark', dark });
      expect(css).toBe(
        '.sd-theme-strict-dark:where(.sd-theme-dark, .sd-theme-dark :not(.sd-appearance-light)) {\n  --sd-ui-bg: #14110a;\n}',
      );
    });
  });
});

function recordInput(config: unknown): string {
  return JSON.stringify(config, (_key, value: unknown) => (value === undefined ? '<undefined>' : value), 2);
}

const unknownColorKey: Record<string, string> = { action: '#ff0000', notAColor: '#000' };
const nullishColors: Record<string, string | null | undefined> = { action: '#ff0000', bg: undefined, text: null };

const recordedThemes: Array<{ scenario: string; config: ThemeConfig; options?: ThemeBuildOptions }> = [
  {
    scenario: 'all-colors',
    config: {
      name: 'colors-test',
      colors: {
        action: '#6366f1',
        actionHover: '#4f46e5',
        actionText: '#fefefe',
        bg: '#ffffff',
        hoverBg: '#f1f5f9',
        activeBg: '#e2e8f0',
        disabledBg: '#f5f5f5',
        text: '#1e293b',
        textMuted: '#64748b',
        textDisabled: '#94a3b8',
        border: '#e2e8f0',
      },
    },
  },
  { scenario: 'nullish-colors', config: { name: 'null-test', colors: nullishColors } },
  { scenario: 'unknown-color-key', config: { name: 'unknown-test', colors: unknownColorKey } },
  {
    scenario: 'font-radius-shadow',
    config: { name: 'shape', font: 'Inter, sans-serif', radius: '8px', shadow: '0 2px 8px rgba(0,0,0,0.1)' },
  },
  {
    scenario: 'vars',
    config: {
      name: 'vars-test',
      vars: { '--sd-ui-toolbar-bg': '#f8fafc', '--sd-ui-comments-card-bg': '#f0f0ff', '--sd-ui-menu-bg': null },
    },
  },
  {
    scenario: 'docs-product-theme',
    config: {
      name: 'product',
      colors: { action: '#4f46e5', bg: '#f8fafc', text: '#1e293b', border: '#cbd5e1' },
      vars: { '--sd-layout-page-bg': '#ffffff', '--sd-ui-toolbar-bg': '#eef2ff' },
    },
  },
  {
    scenario: 'var-overrides-semantic-color',
    config: { name: 'override', colors: { bg: '#000000' }, vars: { '--sd-ui-bg': '#111111' } },
  },
  { scenario: 'unsafe-name', config: { name: 'acme corp/dark', colors: { action: '#f00' } } },
  { scenario: 'color-scheme', config: { name: 'night', colors: { bg: '#111827' }, colorScheme: 'dark' } },
  { scenario: 'unnamed', config: { colors: { action: '#4f46e5' } } },
  { scenario: 'layered', config: { name: 'layered', colors: { action: '#abc' } }, options: { layer: 'superdoc' } },
  { scenario: 'empty', config: { name: 'empty' } },
  {
    scenario: 'dark-values',
    config: {
      name: 'brand',
      font: 'Inter, sans-serif',
      radius: '6px',
      shadow: '0 2px 8px rgba(0, 0, 0, 0.1)',
      colorScheme: 'light',
      colors: { action: '#0a7d39', bg: '#fff8e1', text: '#3b2f00' },
      vars: { '--sd-ui-toolbar-bg': '#fff1c2', '--sd-layout-page-bg': '#ffffff' },
      dark: {
        colors: { bg: '#14110a', text: '#f5e9c8' },
        shadow: '0 2px 8px rgba(0, 0, 0, 0.6)',
        vars: { '--sd-ui-toolbar-bg': '#1d180d', '--sd-layout-page-bg': '#ffffff' },
      },
    },
  },
  {
    scenario: 'dark-values-layered',
    config: { name: 'brand', radius: '6px', colors: { bg: '#fff8e1' }, dark: { colors: { bg: '#14110a' } } },
    options: { layer: 'superdoc' },
  },
  { scenario: 'dark-values-only', config: { name: 'night-only', dark: { colors: { action: '#f5b301' } } } },
  { scenario: 'dark-values-empty', config: { name: 'light-only', colors: { bg: '#fff8e1' }, dark: {} } },
  { scenario: 'own-danger', config: { name: 'own-danger', vars: { '--sd-ui-danger': '#be123c' } } },
  {
    scenario: 'own-danger-dark-only',
    config: { name: 'own-danger-dark', colors: { bg: '#ffffff' }, dark: { vars: { '--sd-ui-danger': '#ff8a80' } } },
  },
];

describe('buildTheme recordings', () => {
  it.each(recordedThemes)('$scenario', async ({ scenario, config, options }) => {
    const { className, css } = buildTheme(config, options);
    const input = options ? { config, options } : config;
    const recording = `input:\n${recordInput(input)}\n\nclassName: ${className}\n\ncss:\n${css}\n`;
    await expect(recording).toMatchFileSnapshot(`./__snapshots__/create-theme/${scenario}.txt`);
  });
});
