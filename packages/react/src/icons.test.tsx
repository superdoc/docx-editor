import { describe, it, expect, vi, afterEach } from 'vite-plus/test';
import { render, cleanup, waitFor } from '@testing-library/react';
import { memo, useId } from 'react';
import { Bold, Check, X } from 'lucide-react';
import { SuperDocEditor } from './SuperDocEditor';
import { renderIconComponents } from './icons';
import type { SuperDocEditorProps } from './types';

type UiOptions = Exclude<SuperDocEditorProps['ui'], false | undefined>;

const filledCheck = '<svg viewBox="0 0 16 16"><path d="M2 8l4 4 8-8"/></svg>';

const captureUi = async (element: React.ReactElement): Promise<Record<string, unknown>> => {
  const superdocModule = await import('superdoc');
  const seen: Record<string, unknown>[] = [];
  vi.spyOn(superdocModule, 'SuperDoc').mockImplementation(function SuperDocStub(
    this: Record<string, unknown>,
    config: Record<string, unknown>,
  ) {
    seen.push(config);
    this.destroy = vi.fn();
  } as never);
  render(element);
  await waitFor(() => expect(seen.length).toBeGreaterThan(0));
  return seen[0].ui as Record<string, unknown>;
};

describe('icon components', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('passes Lucide components in ui.icons to SuperDoc as SVG strings', async () => {
    const ui = await captureUi(
      <SuperDocEditor ui={{ icons: { bold: Bold, close: X, 'accept-change': filledCheck } }} />,
    );
    const icons = ui.icons as Record<string, string>;

    expect(icons.bold).toMatch(/^<svg[^>]*class="lucide lucide-bold"/);
    expect(icons.bold).toContain('stroke="currentColor"');
    expect(icons.bold).toContain('<path');
    expect(icons.close).toMatch(/^<svg[^>]*lucide-x/);
    expect(icons['accept-change']).toBe(filledCheck);
  });

  it('renders components in ui.toolbar.icons and keeps the other toolbar options', async () => {
    const ui = await captureUi(
      <SuperDocEditor
        ui={{ toolbar: { container: '#mine', icons: { bold: Bold, italic: filledCheck } }, comments: false }}
      />,
    );
    const toolbar = ui.toolbar as { container: string; icons: Record<string, string> };

    expect(toolbar.container).toBe('#mine');
    expect(toolbar.icons.bold).toMatch(/^<svg[^>]*lucide-bold/);
    expect(toolbar.icons.italic).toBe(filledCheck);
    expect(ui.comments).toBe(false);
  });

  it('keeps icon components when hideToolbar replaces the toolbar', async () => {
    const ui = await captureUi(
      <SuperDocEditor hideToolbar ui={{ toolbar: { icons: { bold: Bold } }, icons: { close: X } }} />,
    );

    expect(ui.toolbar).toBe(false);
    expect((ui.icons as Record<string, string>).close).toMatch(/^<svg[^>]*lucide-x/);
  });

  it('renders function and memo components that return an svg', async () => {
    const Dot = () => (
      <svg viewBox='0 0 8 8'>
        <circle cx='4' cy='4' r='4' />
      </svg>
    );
    const result = await renderIconComponents({ icons: { add: Dot, delete: memo(Dot) } });
    const icons = (result as UiOptions).icons;

    expect(icons).toEqual({
      add: '<svg viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"></circle></svg>',
      delete: '<svg viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"></circle></svg>',
    });
  });

  it('keeps props set by a wrapping component', async () => {
    const ThinBold = () => <Bold strokeWidth={1.5} />;
    const result = await renderIconComponents({ icons: { bold: ThinBold } });

    expect((result as UiOptions).icons?.bold).toMatch(/^<svg[^>]*stroke-width="1.5"[^>]*lucide-bold/);
  });

  it('keeps the built-in icon and starts the editor when an icon is an element, throws or renders no svg', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const Broken = () => {
      throw new Error('icon failed');
    };
    const Empty = () => null;
    const onException = vi.fn();
    const ui = await captureUi(
      <SuperDocEditor
        onException={onException}
        ui={{
          icons: { bold: (<Bold />) as never, italic: Broken, underline: Empty, close: X },
          toolbar: { icons: { strikethrough: (<X />) as never, 'text-color': Broken } },
        }}
      />,
    );

    expect(Object.keys(ui.icons as object)).toEqual(['close']);
    expect((ui.toolbar as { icons: object }).icons).toEqual({});
    expect(onException).not.toHaveBeenCalled();
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('"bold" icon is a React element'),
      expect.stringContaining('"italic" icon component failed to render'),
      expect.stringContaining('"underline" icon component rendered no <svg>'),
      expect.stringContaining('"strikethrough" icon is a React element'),
      expect.stringContaining('"text-color" icon component failed to render'),
    ]);
  });

  it('gives each icon in each editor its own useId prefix', async () => {
    const Gradient = () => {
      const id = useId();
      return (
        <svg viewBox='0 0 8 8'>
          <linearGradient id={id} />
          <rect fill={`url(#${id})`} width='8' height='8' />
        </svg>
      );
    };
    const first =
      ((await renderIconComponents({ icons: { add: Gradient, delete: Gradient } })) as UiOptions).icons ?? {};
    const second = ((await renderIconComponents({ icons: { add: Gradient } })) as UiOptions).icons ?? {};
    const ids = [first.add, first.delete, second.add].map(
      (svg) => String(svg).match(/<linearGradient id="([^"]+)"/)?.[1],
    );

    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(3);
  });

  it('leaves string-only, false and missing ui unchanged', async () => {
    const ui: UiOptions = { icons: { 'accept-change': filledCheck }, toolbar: true, comments: false };

    expect(await renderIconComponents(ui)).toEqual(ui);
    expect(await renderIconComponents({ comments: false })).toEqual({ comments: false });
    expect(await renderIconComponents(false)).toBe(false);
    expect(await renderIconComponents(undefined)).toBeUndefined();
  });

  it('renders the same Lucide markup the icon renders in React', async () => {
    const result = await renderIconComponents({ icons: { 'accept-change': Check } });
    const { container } = render(<Check />);

    expect((result as UiOptions).icons?.['accept-change']).toBe(container.innerHTML);
  });
});
