import { describe, expect, it } from 'vite-plus/test';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cssRules,
  importChain,
  resolveValue,
  rootDeclarations,
  themePresets,
} from '../../../test-support/custom-properties.js';
import { buildTheme } from '../../../core/theme/create-theme.js';

const here = dirname(fileURLToPath(import.meta.url));
const sheets = importChain(resolve(here, '../../../style.css'));
const sheet = (name: string) => sheets.find(({ file }) => file.endsWith(`${sep}helpers${sep}${name}`))!;
const themesCss = sheet('themes.css').css;
const cascadeSheet = sheet('theme-cascade.css');
const declared = rootDeclarations(sheets);

const OWN = '.sd-cascade';
const SHARED = '.sd-cascade, .sd-cascade :where(.sd-theme-scope)';
const SCOPE = '.sd-cascade :where(.sd-theme-scope)';
const OWN_DANGER =
  '.sd-cascade .sd-theme-scope.sd-theme-dark, .sd-cascade .sd-theme-scope.sd-appearance-light:where(.sd-theme-dark *)';
const OWN_DANGER_MARKER = '--_sd-own-danger';
const APPEARANCES = {
  dark: '.sd-theme-dark',
  'light under a dark page': '.sd-theme-dark :where(.sd-theme-scope.sd-appearance-light)',
} as const;
const rulesIn = (css: string, selector: string) =>
  new Map(cssRules(css).flatMap(({ scope, declarations }) => (scope.join(' ') === selector ? declarations : [])));
const own = rulesIn(cascadeSheet.css, OWN);
const shared = rulesIn(cascadeSheet.css, SHARED);
const scoped = rulesIn(cascadeSheet.css, SCOPE);
const ownDanger = rulesIn(cascadeSheet.css, OWN_DANGER);
const presets = themePresets(themesCss);

const CORE = [
  '--sd-ui-action',
  '--sd-ui-action-text',
  '--sd-ui-bg',
  '--sd-ui-hover-bg',
  '--sd-ui-text',
  '--sd-ui-text-muted',
  '--sd-ui-border',
  '--sd-ui-focus-ring',
  '--sd-ui-danger',
];
const SEMANTIC = ['--sd-ui-action-hover', '--sd-ui-active-bg', '--sd-ui-disabled-bg', '--sd-ui-text-disabled'];
const RADIUS = '--sd-ui-radius';
const HOST = 'host-token';
const sentinels = new Map([...CORE, RADIUS].map((name) => [name, `${HOST}(${name})`]));

const PALETTES: Record<string, Record<string, string>> = {
  'light host': {
    '--sd-ui-action': '#4f46e5',
    '--sd-ui-action-text': '#ffffff',
    '--sd-ui-bg': '#ffffff',
    '--sd-ui-hover-bg': '#f1f5f9',
    '--sd-ui-text': '#0f172a',
    '--sd-ui-text-muted': '#64748b',
    '--sd-ui-border': '#e2e8f0',
    '--sd-ui-danger': '#dc2626',
  },
  'dark host with a near-white action': {
    '--sd-ui-action': '#e2e8f0',
    '--sd-ui-action-text': '#0f172a',
    '--sd-ui-bg': '#0b1120',
    '--sd-ui-hover-bg': '#1e293b',
    '--sd-ui-text': '#f8fafc',
    '--sd-ui-text-muted': '#94a3b8',
    '--sd-ui-border': '#334155',
    '--sd-ui-danger': '#f87171',
  },
};

const EXEMPT: Record<string, string> = {
  '--sd-ui-password-prompt-cancel-bg': 'transparent, so it shows the surface behind it',
  '--sd-ui-color-picker-swatch-border':
    'a border shorthand that is off by default; a preset that turns it on keeps its own',
  ...Object.fromEntries(
    ['bg', 'text', 'border', 'active-bg', 'active-text'].map((part) => [
      `--sd-ui-toolbar-high-contrast-${part}`,
      'high-contrast mode is an accessibility mode that keeps black and white, not the host palette',
    ]),
  ),
};

const RADIUS_EXEMPT: Record<string, string> = {
  '--sd-ui-color-picker-swatch-radius': 'swatches are circles',
  '--sd-ui-selection-handle-radius': 'selection handles on the page are circles',
  '--sd-ui-loader-radius': 'the loading card keeps its own shape',
  '--sd-ui-loader-progress-radius': 'the progress bar is a pill',
  '--sd-ui-menu-radius': 'no part reads it; the context menu corner is --sd-ui-menu-panel-radius',
  '--sd-ui-button-pill-radius': 'the pill button variant is a pill',
  '--sd-ui-comments-reply-pill-radius': 'the reply prompt is a pill',
  '--sd-ui-comments-submit-radius': 'the comment submit button is a pill',
  '--sd-ui-comments-visibility-radius': 'the internal/external selector is a pill',
  '--sd-ui-comments-pdf-anchor-radius': 'a comment anchor is a highlight on the PDF page',
  '--sd-ui-pdf-highlight-radius': 'PDF.js search highlights on the page keep their own shape',
  '--sd-ui-toolbar-color-bar-radius': 'the color bar under a toolbar icon is a pill',
  '--sd-ui-page-number-flash-radius': 'the flash outlines a header or footer region on the page, not UI chrome',
  '--sd-ui-ruler-handle-radius': 'ruler margin handles keep their tab shape',
  '--sd-ui-table-handle-radius': 'the table move handle on the page keeps its own shape, like the selection handles',
  '--sd-ui-dialog-alignment-bar-radius': 'rounds the line ends of the alignment glyphs, not a corner',
};

const PAGE_PAINT = [
  '--sd-layout-page-bg',
  '--sd-ui-selection-color',
  '--sd-content-controls-block-hover-bg',
  '--sd-content-controls-inline-hover-bg',
];
const PAGE_LINES = [
  '--sd-ui-selection-color',
  '--sd-ui-selection-handle-border',
  '--sd-ui-image-selection-border',
  '--sd-ui-image-handle-border',
  '--sd-ui-table-selection-border',
  '--sd-ui-table-ghost-border',
  '--sd-ui-table-drop-indicator',
  '--sd-ui-table-resize-guide',
];
const PAGE_FILLS_UNDER_TEXT = [
  '--sd-content-controls-block-hover-bg',
  '--sd-content-controls-inline-hover-bg',
  '--sd-ui-search-match-bg',
  '--sd-ui-search-match-active-bg',
];
const PAGE_SIDE = new Set([
  ...PAGE_LINES,
  ...PAGE_FILLS_UNDER_TEXT,
  '--sd-ui-selection-handle-bg',
  '--sd-ui-image-handle-bg',
  '--sd-ui-table-ghost-bg',
  '--sd-ui-table-drop-indicator-outline',
  '--sd-ui-table-gridline',
  '--sd-ui-table-handle-bg',
  '--sd-ui-table-handle-border',
  '--sd-ui-table-handle-icon',
  '--sd-ui-header-footer-line',
  '--sd-ui-header-footer-bg',
  '--sd-ui-header-footer-hover-bg',
  '--sd-ui-header-footer-border',
  '--sd-ui-header-footer-text',
  '--sd-ui-pdf-page-bg',
  '--sd-ui-pdf-highlight-bg',
  '--sd-ui-pdf-highlight-selected-bg',
  '--sd-ui-header-footer-caret',
  '--sd-ui-header-footer-preview-text',
  '--sd-ui-header-footer-body-dim-blend',
  '--sd-ui-dialog-preview-frame-border',
  '--sd-ui-dialog-preview-page-bg',
  '--sd-ui-dialog-preview-cell-border',
]);

const ERROR_TEXT: [string, string][] = [
  ['--sd-ui-ai-writer-error-text', '--sd-ui-dropdown-bg'],
  ['--sd-ui-find-replace-error-color', '--sd-ui-surface-bg'],
  ['--sd-ui-password-prompt-error-color', '--sd-ui-surface-bg'],
];

const TEXT_ON_SURFACE: [string, string][] = [
  ...ERROR_TEXT,
  ...[
    '--sd-ui-comments-delete-text',
    '--sd-ui-comments-insert-text',
    '--sd-ui-comments-move-to-text',
    '--sd-ui-comments-move-from-text',
    '--sd-ui-comments-resolved-text',
  ].flatMap((text): [string, string][] => [
    [text, '--sd-ui-comments-card-bg'],
    [text, '--sd-ui-comments-card-active-bg'],
  ]),
  ['--sd-ui-comments-body-text', '--sd-ui-comments-internal-bg'],
  ['--sd-ui-comments-body-text', '--sd-ui-comments-external-bg'],
  ['--sd-ui-comments-alert-text', '--sd-ui-comments-alert-bg'],
  ['--sd-ui-tooltip-text', '--sd-ui-tooltip-bg'],
  ['--sd-ui-menu-text', '--sd-ui-menu-bg'],
  ['--sd-ui-menu-item-hover-text', '--sd-ui-menu-item-hover-bg'],
  ['--sd-ui-dialog-heading-text', '--sd-ui-dialog-bg'],
  ['--sd-ui-dialog-selected-text', '--sd-ui-dialog-selected-bg'],
  ['--sd-ui-comments-mention-text', '--sd-ui-comments-mention-bg'],
  ['--sd-ui-comments-field-text', '--sd-ui-comments-field-bg'],
  ['--sd-ui-ai-writer-submit-text', '--sd-ui-action'],
];

const NOT_A_COLOR =
  /-(?:size|width|height|padding|gap|radius|z-index|font|family|weight|opacity|transition|offset|margin|spacing|inset|display|style|shadow|backdrop)(?:-|$)/;
const COLOR = /#[\da-f]{3,8}\b|rgba?\(|color-mix\(|\b(?:transparent|white|black|currentColor)\b/i;

type World = Map<string, string>;

function world(preset: string | undefined, cascade: boolean, host?: ReadonlyMap<string, string>): World {
  const tokens: World = new Map(declared);
  if (preset) for (const [name, value] of rulesIn(themesCss, `.${preset}`)) tokens.set(name, value);
  if (cascade) for (const rule of [own, shared]) for (const [name, value] of rule) tokens.set(name, value);
  if (host) for (const [name, value] of host) tokens.set(name, value);
  return tokens;
}

const valueIn = (tokens: World, name: string) => resolveValue(`var(${name})`, tokens);
const followsHost = (tokens: World, name: string) => valueIn(tokens, name).includes(HOST);

const presetNames = [undefined, ...presets.map(({ className }) => className)];
const label = (preset?: string) => preset ?? 'no preset';
const knownNames = new Set([...declared.keys(), ...presets.flatMap(({ tokens }) => tokens)]);

const chromeColors = (() => {
  const plain = world(undefined, false);
  return [...new Set([...knownNames, ...shared.keys()])]
    .filter((name) => name.startsWith('--sd-ui-') && !CORE.includes(name) && !NOT_A_COLOR.test(name.slice(7)))
    .filter((name) => COLOR.test(valueIn(plain, name)) || presets.some(({ tokens }) => tokens.includes(name)))
    .sort();
})();

function splitTop(args: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '(') depth += 1;
    else if (args[index] === ')') depth -= 1;
    else if (args[index] === ',' && depth === 0) {
      parts.push(args.slice(start, index).trim());
      start = index + 1;
    }
  }
  return [...parts, args.slice(start).trim()];
}

type Rgba = [number, number, number, number];

function color(value: string): Rgba {
  const text = value.trim();
  if (text === 'transparent') return [0, 0, 0, 0];
  const hex = text.match(/^#([\da-f]{3,8})$/i)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join('') : hex;
    const [r, g, b, a = 255] = full.match(/../g)!.map((pair) => parseInt(pair, 16));
    return [r, g, b, a / 255];
  }
  const rgb = text.match(/^rgba?\((.+)\)$/i)?.[1];
  if (rgb) {
    const [r, g, b, a = 1] = rgb
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    return [r, g, b, a];
  }
  const mix = text.match(/^color-mix\(in srgb,(.+)\)$/i)?.[1];
  if (mix) {
    const [first, second] = splitTop(mix).map((part) => {
      const weight = part.match(/\s(\d+(?:\.\d+)?)%$/);
      return {
        color: color(weight ? part.slice(0, weight.index) : part),
        weight: weight ? Number(weight[1]) / 100 : null,
      };
    });
    const p = first.weight ?? (second.weight == null ? 0.5 : 1 - second.weight);
    const [a1, a2] = [first.color[3] * p, second.color[3] * (1 - p)];
    const alpha = a1 + a2;
    const channel = (index: number) => (alpha ? (first.color[index] * a1 + second.color[index] * a2) / alpha : 0);
    return [channel(0), channel(1), channel(2), alpha];
  }
  throw new Error(`Cannot read color ${value}`);
}

function over(top: Rgba, below: Rgba): Rgba {
  const [r, g, b, a] = top;
  return [r * a + below[0] * (1 - a), g * a + below[1] * (1 - a), b * a + below[2] * (1 - a), 1];
}

function contrast(a: Rgba, b: Rgba): number {
  const luminance = ([r, g, bl]: Rgba) => {
    const [lr, lg, lb] = [r, g, bl].map((channel) => {
      const unit = channel / 255;
      return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const WHITE: Rgba = [255, 255, 255, 1];

function expectPageSafe(tokens: World, name: string) {
  const page = over(color(valueIn(tokens, '--sd-layout-page-bg')), WHITE);
  for (const line of PAGE_LINES) {
    expect(contrast(over(color(valueIn(tokens, line)), page), page), `${name}: ${line}`).toBeGreaterThanOrEqual(3);
  }
  for (const fill of PAGE_FILLS_UNDER_TEXT) {
    const surface = over(color(valueIn(tokens, fill)), page);
    expect(contrast([0, 0, 0, 1], surface), `${name}: black text on ${fill}`).toBeGreaterThanOrEqual(4.5);
  }
}

const themeScopeRule = rulesIn(sheet('theme-scope.css').css, ':where(.sd-theme-scope)');

type ScopeOptions = { appearance?: keyof typeof APPEARANCES; instance?: Record<string, string> };

function scopeWorld(page: World, options: ScopeOptions = {}): World {
  const tokens: World = new Map([...page.keys()].map((name) => [name, valueIn(page, name)]));
  const none = new Map<string, string>();
  const layers = [
    themeScopeRule,
    options.appearance ? rulesIn(themesCss, APPEARANCES[options.appearance]) : none,
    shared,
    scoped,
    options.appearance ? ownDanger : none,
    new Map(cssRules(buildTheme({ vars: options.instance ?? {} }).css).flatMap(({ declarations }) => declarations)),
  ];
  for (const layer of layers) for (const [name, value] of layer) tokens.set(name, value);
  return tokens;
}

const without = (values: Record<string, string>, ...names: string[]) =>
  Object.fromEntries(Object.entries(values).filter(([name]) => !names.includes(name)));

const STATE_PAIRS: [string, string][] = [
  ['--sd-ui-text', '--sd-ui-hover-bg'],
  ['--sd-ui-text', '--sd-ui-active-bg'],
  ['--sd-ui-toolbar-button-text', '--sd-ui-toolbar-button-hover-bg'],
  ['--sd-ui-toolbar-button-text', '--sd-ui-toolbar-button-active-bg'],
  ['--sd-ui-dropdown-hover-text', '--sd-ui-dropdown-hover-bg'],
  ['--sd-ui-dropdown-selected-text', '--sd-ui-dropdown-active-bg'],
  ['--sd-ui-menu-item-hover-text', '--sd-ui-menu-item-hover-bg'],
  ['--sd-ui-menu-text', '--sd-ui-menu-item-active-bg'],
  ['--sd-ui-comments-option-hover-text', '--sd-ui-comments-option-hover-bg'],
  ['--sd-ui-dialog-selected-text', '--sd-ui-dialog-selected-bg'],
];

function expectReadable(tokens: World, pairs: [string, string][], name: string) {
  for (const [text, surface] of pairs) {
    const background = over(color(valueIn(tokens, surface)), over(color(valueIn(tokens, '--sd-ui-bg')), WHITE));
    const ratio = contrast(over(color(valueIn(tokens, text)), background), background);
    expect(ratio, `${name}: ${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
  }
}

const ratio = (text: string, background: string) => contrast(color(text), color(background));
const GREYS = Array.from({ length: 256 }, (_, level) => `#${level.toString(16).padStart(2, '0').repeat(3)}`);
const SWEEP_BACKGROUNDS = ['#ffffff', '#f5f0e6', '#d4d4d4', '#808080', '#292929', '#1f1f1f', '#0b1120', '#003366'];
const SWEEP_DANGERS = ['#b42318', '#dc2626', '#ef4444', '#f87171', '#ff5252', '#ff8a80', '#fca5a5', '#7f1d1d'];

const barelyReadableText = (bg: string) =>
  [GREYS.filter((grey) => grey < bg), GREYS.filter((grey) => grey > bg)].flatMap((side) => {
    const readable = side.filter((grey) => ratio(grey, bg) >= 4.5);
    return readable.length ? [readable.reduce((best, grey) => (ratio(grey, bg) < ratio(best, bg) ? grey : best))] : [];
  });

const SWEEP_CORES = SWEEP_BACKGROUNDS.flatMap((bg) =>
  barelyReadableText(bg).map((text) => ({ '--sd-ui-bg': bg, '--sd-ui-text': text })),
);
const readableDangers = (bg: string) => SWEEP_DANGERS.filter((danger) => ratio(danger, bg) >= 4.5);

describe('opt-in theme cascade', () => {
  it('ships in its own file after the presets, outside the generated sd-theme-* namespace', () => {
    const files = sheets.map(({ file }) => file);
    expect(files.indexOf(cascadeSheet.file)).toBeGreaterThan(files.indexOf(sheet('themes.css').file));
    expect(cssRules(cascadeSheet.css).map(({ scope }) => scope.join(' '))).toEqual([OWN, SHARED, SCOPE, OWN_DANGER]);
    expect(presets.map(({ className }) => className)).not.toContain('sd-cascade');
  });

  it('only sets declared or preset variables, plus private captures of page colors', () => {
    const unknown = [...own.keys(), ...shared.keys(), ...scoped.keys(), ...ownDanger.keys()].filter(
      (name) => !knownNames.has(name) && !name.startsWith('--_sd-cascade-') && name !== OWN_DANGER_MARKER,
    );
    expect(unknown).toEqual([]);
  });

  it('re-derives state colors in editor scopes but never their inputs or the page paint', () => {
    const inScope = [...shared.keys(), ...scoped.keys()];
    const inputs = [...CORE.filter((name) => name !== '--sd-ui-hover-bg'), RADIUS, '--sd-layout-page-bg'];
    expect(inScope.filter((name) => inputs.includes(name))).toEqual([]);
    for (const name of [...SEMANTIC, '--sd-ui-hover-bg']) expect(shared.has(name), name).toBe(true);
    const ownDangerText = [OWN_DANGER_MARKER, ...ERROR_TEXT.map(([text]) => text)];
    for (const [name, value] of scoped) {
      if (ownDangerText.includes(name)) continue;
      const capture = value.match(/^var\((--_sd-cascade-[\w-]+)\)$/)?.[1];
      expect(capture, name).toBeDefined();
      expect(own.get(capture!), `${capture} captures ${name} on the cascade element`).toBe(`var(${name})`);
    }
    expect([...scoped.keys()].sort()).toEqual(
      [...PAGE_PAINT.filter((name) => name !== '--sd-layout-page-bg'), ...ownDangerText].sort(),
    );
    expect([...ownDanger]).toEqual([[OWN_DANGER_MARKER, 'var(--sd-ui-danger)']]);
  });

  it('makes every UI chrome color follow the core, or names why it does not', () => {
    for (const preset of presetNames) {
      const tokens = world(preset, true, sentinels);
      const uncovered = chromeColors.filter(
        (name) => !followsHost(tokens, name) && !PAGE_SIDE.has(name) && !(name in EXEMPT),
      );
      expect(uncovered, `${label(preset)}: follow the core in the cascade, or add to EXEMPT or PAGE_SIDE`).toEqual([]);
    }
  });

  it('makes every UI corner follow --sd-ui-radius, or names why it does not', () => {
    const radii = [...new Set([...knownNames, ...shared.keys()])]
      .filter((name) => name.startsWith('--sd-ui-') && name.endsWith('-radius') && name !== RADIUS)
      .sort();
    expect(Object.keys(RADIUS_EXEMPT).filter((name) => !radii.includes(name))).toEqual([]);
    for (const preset of presetNames) {
      const tokens = world(preset, true, sentinels);
      const uncovered = radii.filter(
        (name) => !valueIn(tokens, name).includes(`${HOST}(${RADIUS})`) && !(name in RADIUS_EXEMPT),
      );
      expect(uncovered, `${label(preset)}: derive from --sd-ui-radius, or add to RADIUS_EXEMPT`).toEqual([]);
    }
  });

  it('keeps every exemption and page-side entry current', () => {
    expect([...Object.keys(EXEMPT), ...PAGE_SIDE].filter((name) => !knownNames.has(name))).toEqual([]);
    for (const preset of presetNames) {
      const tokens = world(preset, true, sentinels);
      expect(
        Object.keys(EXEMPT).filter((name) => followsHost(tokens, name)),
        label(preset),
      ).toEqual([]);
    }
  });

  it('keeps the page and every color drawn on it independent of host values', () => {
    for (const preset of presetNames) {
      const tokens = world(preset, true, sentinels);
      expect(
        ['--sd-layout-page-bg', ...PAGE_SIDE].filter((name) => followsHost(tokens, name)),
        label(preset),
      ).toEqual([]);
    }
  });

  it('keeps page guides at 3:1 and document text over page fills at 4.5:1, with and without the cascade', () => {
    for (const preset of presetNames) {
      expectPageSafe(world(preset, false), `${label(preset)} alone`);
      expectPageSafe(world(preset, true), `${label(preset)} with the cascade`);
      for (const [palette, values] of Object.entries(PALETTES)) {
        expectPageSafe(world(preset, true, new Map(Object.entries(values))), `${label(preset)}, ${palette}`);
      }
    }
  });

  it('keeps text it derives or fixes readable on the surfaces it derives, at 4.5:1', () => {
    const cases: [string, World][] = [
      ['default core', world(undefined, true)],
      ['sd-theme-dark core', world('sd-theme-dark', true)],
      ...Object.entries(PALETTES).map(([palette, values]): [string, World] => [
        palette,
        world(undefined, true, new Map(Object.entries(values))),
      ]),
    ];
    for (const [name, tokens] of cases) expectReadable(tokens, [...TEXT_ON_SURFACE, ...STATE_PAIRS], name);
  });

  it('keeps hover, active and selected states readable in editor scopes whose theme or appearance differs from the page', () => {
    const [light, dark] = [PALETTES['light host'], PALETTES['dark host with a near-white action']];
    const partial = (values: Record<string, string>) => without(values, '--sd-ui-hover-bg', '--sd-ui-danger');
    const cases: [string, World][] = [
      ['default page, editor with an appearance', scopeWorld(world(undefined, true))],
      ['default page, editor with appearance dark', scopeWorld(world(undefined, true), { appearance: 'dark' })],
      [
        'light host, dark editor theme',
        scopeWorld(world(undefined, true, new Map(Object.entries(light))), { instance: dark }),
      ],
      [
        'light host, dark editor theme without hoverBg',
        scopeWorld(world(undefined, true, new Map(Object.entries(light))), { instance: partial(dark) }),
      ],
      [
        'dark host, light editor theme',
        scopeWorld(world(undefined, true, new Map(Object.entries(dark))), { instance: light }),
      ],
      [
        'dark host, light editor theme without hoverBg',
        scopeWorld(world(undefined, true, new Map(Object.entries(dark))), { instance: partial(light) }),
      ],
    ];
    for (const [name, tokens] of cases) expectReadable(tokens, [...STATE_PAIRS, ...TEXT_ON_SURFACE], name);
  });

  it('checks the readability of every error text it derives from danger', () => {
    const tokens = world(undefined, true, sentinels);
    const fromDanger = chromeColors.filter(
      (name) => /-(?:text|color)$/.test(name) && valueIn(tokens, name).includes(`${HOST}(--sd-ui-danger)`),
    );
    const checked = TEXT_ON_SURFACE.map(([text]) => text);
    expect(fromDanger.filter((name) => !checked.includes(name))).toEqual([]);
    expect(ERROR_TEXT.map(([text]) => text).filter((name) => !fromDanger.includes(name))).toEqual([]);
  });

  it('keeps error text at 4.5:1 for any readable text and danger, on the page and in editor scopes', () => {
    const cases: [string, World][] = [];
    for (const core of SWEEP_CORES) {
      const bg = core['--sd-ui-bg'];
      for (const danger of readableDangers(bg)) {
        const page = world(undefined, true, new Map(Object.entries({ ...core, '--sd-ui-danger': danger })));
        cases.push([`page ${bg}/${core['--sd-ui-text']}/${danger}`, page]);
        for (const instance of SWEEP_CORES) {
          const editor = `${instance['--sd-ui-bg']}/${instance['--sd-ui-text']}`;
          cases.push([`page danger ${danger}, editor ${editor}`, scopeWorld(page, { instance })]);
          for (const own of readableDangers(instance['--sd-ui-bg'])) {
            const withDanger = { ...instance, '--sd-ui-danger': own };
            cases.push([`page danger ${danger}, editor ${editor}/${own}`, scopeWorld(page, { instance: withDanger })]);
          }
        }
      }
    }
    expect(cases.length).toBeGreaterThan(SWEEP_CORES.length ** 2);
    for (const [name, tokens] of cases) expectReadable(tokens, ERROR_TEXT, name);
  });

  it('keeps error text at 4.5:1 when danger and text each pass but their sRGB blend would not', () => {
    const core = { '--sd-ui-bg': '#292929', '--sd-ui-text': '#929292' };
    const page = world(undefined, true, new Map(Object.entries({ ...core, '--sd-ui-danger': '#ff5252' })));
    const light = world(undefined, true, new Map(Object.entries(PALETTES['light host'])));
    const cases: [string, World][] = [
      ['page with that core', page],
      ['editor with that core under a light page', scopeWorld(light, { instance: core })],
      ['editor with that core and danger', scopeWorld(light, { instance: { ...core, '--sd-ui-danger': '#ff5252' } })],
    ];
    for (const [name, tokens] of cases) expectReadable(tokens, ERROR_TEXT, name);
  });

  it('keeps the selection color and page background set on <html> in editor scopes', () => {
    const page = world(
      undefined,
      true,
      new Map([
        ['--sd-ui-selection-color', '#dc2626'],
        ['--sd-layout-page-bg', '#fff4df'],
      ]),
    );
    const scope = scopeWorld(page, { instance: PALETTES['dark host with a near-white action'] });
    expect(valueIn(scope, '--sd-ui-selection-color')).toBe('#dc2626');
    expect(valueIn(scope, '--sd-ui-table-resize-guide')).toBe('#dc2626');
    expect(valueIn(scope, '--sd-layout-page-bg')).toBe('#fff4df');
  });

  it('keeps the danger an editor theme or built-in appearance sets for its error text, at 4.5:1', () => {
    const light = world(undefined, true, new Map(Object.entries(PALETTES['light host'])));
    const editorTheme = PALETTES['dark host with a near-white action'];
    const cases: [string, World, ScopeOptions][] = [
      ['default page, editor with appearance dark', world(undefined, true), { appearance: 'dark' }],
      ['light host, editor with appearance dark', light, { appearance: 'dark' }],
      [
        'dark page, editor with appearance light',
        world('sd-theme-dark', true),
        { appearance: 'light under a dark page' },
      ],
      ['light host, dark editor theme with its own danger', light, { instance: editorTheme }],
    ];
    for (const [name, page, options] of cases) {
      const tokens = scopeWorld(page, options);
      const [text, danger] = ['--sd-ui-text', '--sd-ui-danger'].map((token) => valueIn(tokens, token));
      expect(danger, `${name}: the editor sets its own danger`).not.toBe(valueIn(page, '--sd-ui-danger'));
      expect(valueIn(tokens, '--sd-ui-ai-writer-error-text'), name).toBe(danger);
      for (const [error] of ERROR_TEXT) {
        const [red, green, blue] = color(valueIn(tokens, error));
        expect(valueIn(tokens, error), `${name}: ${error}`).not.toBe(text);
        expect(red - Math.max(green, blue), `${name}: ${error} is red`).toBeGreaterThan(64);
      }
      expectReadable(tokens, ERROR_TEXT, name);
    }
    const themed = scopeWorld(light, { instance: editorTheme });
    for (const [error] of ERROR_TEXT) expect(valueIn(themed, error)).toBe(editorTheme['--sd-ui-danger']);
  });
});
