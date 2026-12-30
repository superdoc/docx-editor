import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

type WarnUiIconOverrides = typeof import('./icon-override-warnings.js').warnUiIconOverrides;

const STROKE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16"/></svg>';

describe('warnUiIconOverrides', () => {
  let generation = 0;
  let warnUiIconOverrides: WarnUiIconOverrides;
  let warn: ReturnType<typeof vi.spyOn>;

  const warnFor = (ui: unknown, isDebug?: boolean): void => warnUiIconOverrides({ ui, isDebug });
  const messages = (): string[] => warn.mock.calls.map(([message]: unknown[]) => String(message));

  beforeEach(async () => {
    vi.resetModules();
    generation += 1;
    const modulePath = `./icon-override-warnings.ts?test=${generation}`;
    ({ warnUiIconOverrides } = await import(modulePath));
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('stays quiet for known ids with themeable SVG markup', () => {
    warnFor({
      icons: {
        bold: STROKE_ICON,
        close: '<svg viewBox="0 0 16 16"><path style="fill: currentColor" d="M0 0h16v16z"/></svg>',
        'accept-change': '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M0 0"/></svg>',
      },
      toolbar: { icons: { 'text-color': STROKE_ICON, color: STROKE_ICON, documentMode: STROKE_ICON } },
    });

    expect(warn).not.toHaveBeenCalled();
  });

  describe('unknown ids', () => {
    it('names the public id for a toolbar key in ui.icons', () => {
      warnFor({ icons: { alignLeft: STROKE_ICON } });

      expect(messages()).toEqual(['[SuperDoc] ui.icons has no icon "alignLeft", so it is ignored. Use "align-left".']);
    });

    it('points at the IconId type for other ui.icons keys', () => {
      warnFor({ icons: { bolt: STROKE_ICON } });

      expect(messages()).toEqual([
        '[SuperDoc] ui.icons has no icon "bolt", so it is ignored. Use a key of the IconId type.',
      ]);
    });

    it.each(['dropdownCaretDown', 'dropdownCaretUp', 'bulletListDisc', 'numberedListDecimal'])(
      'reports %s in ui.toolbar.icons, which the toolbar never reads from config',
      (key) => {
        warnFor({ toolbar: { icons: { [key]: STROKE_ICON } } });

        expect(messages()).toEqual([
          `[SuperDoc] ui.toolbar.icons has no icon "${key}", so it is ignored. Use a key of the ToolbarIconId type.`,
        ]);
      },
    );

    it('sends menu and dialog ids in ui.toolbar.icons to ui.icons', () => {
      warnFor({ toolbar: { icons: { close: STROKE_ICON, bolt: STROKE_ICON } } });

      expect(messages()).toEqual([
        '[SuperDoc] ui.toolbar.icons has no icon "close", so it is ignored. It is not a toolbar icon; set it in ui.icons to replace it in menus and dialogs.',
        '[SuperDoc] ui.toolbar.icons has no icon "bolt", so it is ignored. Use a key of the ToolbarIconId type.',
      ]);
    });
  });

  describe('hard-coded colors', () => {
    it.each([
      ['a fill attribute', '<svg viewBox="0 0 24 24"><path fill="#1f2937" d="M0 0"/></svg>', 'fill="#1f2937"'],
      ['a stroke attribute', "<svg viewBox='0 0 24 24' stroke='black'><path d='M0 0'/></svg>", 'stroke="black"'],
      ['an unquoted attribute', '<svg viewBox="0 0 24 24"><path fill=red d="M0 0"/></svg>', 'fill="red"'],
      [
        'a style declaration',
        '<svg viewBox="0 0 24 24"><path style="stroke: rgb(0 0 0)" d="M0 0"/></svg>',
        'stroke: rgb(0 0 0)',
      ],
      [
        'a stylesheet rule',
        '<svg viewBox="0 0 24 24"><style>.a{fill:#000}</style><path class="a"/></svg>',
        'fill:#000',
      ],
    ])('reports %s', (_label, svg, paint) => {
      warnFor({ icons: { bold: svg } });

      expect(messages()).toEqual([
        `[SuperDoc] ui.icons.bold sets ${paint}, so it ignores the theme's icon color. Use currentColor (or none) for fill and stroke, or remove the color.`,
      ]);
    });

    it('checks ui.toolbar.icons too', () => {
      warnFor({ toolbar: { icons: { italic: '<svg fill="#000"/>' } } });

      expect(messages()).toEqual([
        `[SuperDoc] ui.toolbar.icons.italic sets fill="#000", so it ignores the theme's icon color. Use currentColor (or none) for fill and stroke, or remove the color.`,
      ]);
    });
  });

  describe('malformed SVG', () => {
    it.each([
      ['a URL', 'https://example.com/bold.svg'],
      ['an XML prolog', '<?xml version="1.0"?><svg viewBox="0 0 24 24"/>'],
      ['an empty string', ''],
    ])('reports %s', (_label, svg) => {
      warnFor({ icons: { bold: svg } });

      expect(messages()).toEqual([
        '[SuperDoc] ui.icons.bold does not start with an <svg> element, so SuperDoc cannot size it. Pass the SVG markup itself, without an <?xml?> prolog or leading comments; URLs and file paths are not loaded.',
      ]);
    });

    it('reports a value that is not a string', () => {
      warnFor({ icons: { bold: () => null }, toolbar: { icons: { italic: { render: () => null } } } });

      expect(messages()).toEqual([
        `[SuperDoc] ui.icons.bold is a function or component, so it is ignored. Pass a string of the icon's SVG markup, for example '<svg viewBox="0 0 24 24">…</svg>'.`,
        `[SuperDoc] ui.toolbar.icons.italic is an object, so it is ignored. Pass a string of the icon's SVG markup, for example '<svg viewBox="0 0 24 24">…</svg>'.`,
      ]);
    });
  });

  it('warns once per id and problem', () => {
    const ui = { icons: { bolt: STROKE_ICON, bold: '<svg fill="red"/>', italic: '<svg fill="red"/>' } };

    warnFor(ui);
    warnFor(ui);

    expect(messages()).toHaveLength(3);
  });

  describe('when it warns', () => {
    const withoutProcess = (run: () => void): void => {
      vi.stubGlobal('process', undefined);
      try {
        run();
      } finally {
        vi.unstubAllGlobals();
      }
    };

    it('stays quiet in production builds', () => {
      vi.stubEnv('NODE_ENV', 'production');

      warnFor({ icons: { bolt: 'not svg' } });

      expect(warn).not.toHaveBeenCalled();
    });

    it('stays quiet without a process environment', () => {
      withoutProcess(() => warnFor({ icons: { bolt: 'not svg' } }));

      expect(warn).not.toHaveBeenCalled();
    });

    it('warns in production builds when isDebug is true', () => {
      vi.stubEnv('NODE_ENV', 'production');

      warnFor({ icons: { bolt: STROKE_ICON } }, true);

      expect(messages()).toEqual([
        '[SuperDoc] ui.icons has no icon "bolt", so it is ignored. Use a key of the IconId type.',
      ]);
    });

    it('warns without a process environment when isDebug is true', () => {
      withoutProcess(() => warnFor({ icons: { bolt: STROKE_ICON } }, true));

      expect(messages()).toEqual([
        '[SuperDoc] ui.icons has no icon "bolt", so it is ignored. Use a key of the IconId type.',
      ]);
    });

    it('warns in development when isDebug is false', () => {
      vi.stubEnv('NODE_ENV', 'development');

      warnFor({ icons: { bolt: STROKE_ICON } }, false);

      expect(messages()).toHaveLength(1);
    });
  });

  it('ignores a disabled or absent ui config', () => {
    warnFor(false);
    warnFor(undefined);
    warnFor({ toolbar: true });

    expect(warn).not.toHaveBeenCalled();
  });
});
