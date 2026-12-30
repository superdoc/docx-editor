import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { computed, createApp, defineAsyncComponent, defineComponent, h, inject, nextTick, reactive, useId } from 'vue';
import type { App, Component } from 'vue';
import { Bold, Check, X } from '@lucide/vue';

import { SuperDocEditor } from './SuperDocEditor';
import { renderIconComponents } from './icons';
import { SuperDoc as MockSuperDoc } from 'superdoc';

const filledCheck = '<svg viewBox="0 0 16 16"><path d="M2 8l4 4 8-8"/></svg>';
const apps: App[] = [];

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
  (MockSuperDoc as unknown as { instances: unknown[] }).instances.length = 0;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function mountUi(ui: Record<string, unknown>, setupApp: (app: App) => void = () => {}) {
  const props = reactive({ document: 'test.docx', ui });
  const app = createApp(defineComponent({ setup: () => () => h(SuperDocEditor, props) }));
  setupApp(app);
  const el = document.createElement('div');
  document.body.append(el);
  app.mount(el);
  apps.push(app);
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
  const all = (MockSuperDoc as unknown as { instances: { config: Record<string, unknown> }[] }).instances;
  expect(all.length).toBeGreaterThan(0);
  return all[all.length - 1].config.ui as Record<string, unknown>;
}

describe('icon components', () => {
  it('passes Lucide components in ui.icons to SuperDoc as SVG strings', async () => {
    const warn = vi.spyOn(console, 'warn');
    const ui = await mountUi({ icons: { bold: Bold, close: X, 'accept-change': filledCheck } });
    const icons = ui.icons as Record<string, string>;

    expect(icons.bold).toMatch(/^<svg[^>]*class="lucide lucide-bold/);
    expect(icons.bold).toContain('stroke="currentColor"');
    expect(icons.bold).toContain('<path');
    expect(icons.close).toMatch(/^<svg[^>]*lucide-x/);
    expect(icons['accept-change']).toBe(filledCheck);
    expect(warn).not.toHaveBeenCalled();
  });

  it('renders components in ui.toolbar.icons and keeps the other toolbar options', async () => {
    const ui = await mountUi({
      toolbar: { container: '#mine', icons: { bold: Bold, italic: filledCheck } },
      comments: false,
    });
    const toolbar = ui.toolbar as { container: string; icons: Record<string, string> };

    expect(toolbar.container).toBe('#mine');
    expect(toolbar.icons.bold).toMatch(/^<svg[^>]*lucide-bold/);
    expect(toolbar.icons.italic).toBe(filledCheck);
    expect(ui.comments).toBe(false);
  });

  it('renders icons with the host app context', async () => {
    const Tinted = defineComponent({
      setup() {
        const tint = inject('tint', 'none');
        return () => h('svg', { viewBox: '0 0 8 8', fill: tint }, [h('circle', { cx: 4, cy: 4, r: 4 })]);
      },
    });
    const ui = await mountUi({ icons: { add: Tinted } }, (app) => app.provide('tint', 'currentColor'));

    expect((ui.icons as Record<string, string>).add).toBe(
      '<svg viewBox="0 0 8 8" fill="currentColor"><circle cx="4" cy="4" r="4"></circle></svg>',
    );
  });

  it('renders function, options and wrapped components to their svg', () => {
    const Dot = () => h('svg', { viewBox: '0 0 8 8' }, [h('circle', { cx: 4, cy: 4, r: 4 })]);
    const Wrapped: Component = { render: () => h('span', { class: 'wrap' }, [h(Dot)]) };
    const result = renderIconComponents({ icons: { add: Dot, delete: Wrapped } }, null);

    expect(result && result.icons).toEqual({
      add: '<svg viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"></circle></svg>',
      delete: '<svg viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"></circle></svg>',
    });
  });

  it('keeps props set by a wrapping component', () => {
    const ThinBold = () => h(Bold, { strokeWidth: 1.5 });
    const result = renderIconComponents({ icons: { bold: ThinBold } }, null);

    expect(result && result.icons?.bold).toMatch(/^<svg[^>]*stroke-width="1.5"[^>]*lucide-bold/);
  });

  it('reads SVG strings held in computed refs inside reactive icons', async () => {
    const ui = await mountUi({
      toolbar: { icons: reactive({ bold: computed(() => filledCheck), italic: Bold }) },
      icons: { close: computed(() => filledCheck) },
    });
    const toolbar = ui.toolbar as { icons: Record<string, string> };

    expect(toolbar.icons.bold).toBe(filledCheck);
    expect(toolbar.icons.italic).toMatch(/^<svg[^>]*lucide-bold/);
    expect((ui.icons as Record<string, string>).close).toBe(filledCheck);
  });

  it('keeps the built-in icon and starts the editor when a component throws or renders no svg', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => {
      throw new Error('icon failed');
    };
    const Later = defineAsyncComponent(() => Promise.resolve(Check));
    const ui = await mountUi({
      icons: { italic: Broken, underline: Later, close: X },
      toolbar: { icons: { bold: Broken } },
    });

    expect(Object.keys(ui.icons as object)).toEqual(['close']);
    expect((ui.toolbar as { icons: object }).icons).toEqual({});
    const wrapperWarnings = warn.mock.calls
      .map(([message]) => String(message))
      .filter((m) => m.startsWith('[SuperDocEditor]'));
    expect(wrapperWarnings).toEqual([
      expect.stringContaining('"italic" icon component failed to render'),
      expect.stringContaining('"underline" icon component rendered no <svg>'),
      expect.stringContaining('"bold" icon component failed to render'),
    ]);
  });

  it('gives each icon in each editor its own useId prefix', async () => {
    const Gradient = defineComponent({
      setup() {
        const id = useId();
        return () =>
          h('svg', { viewBox: '0 0 8 8' }, [h('linearGradient', { id }), h('rect', { fill: `url(#${id})` })]);
      },
    });
    const first = (await mountUi({ icons: { add: Gradient, delete: Gradient } })).icons as Record<string, string>;
    const second = (await mountUi({ icons: { add: Gradient } })).icons as Record<string, string>;
    const ids = [first.add, first.delete, second.add].map((svg) => svg.match(/<lineargradient id="([^"]+)"/i)?.[1]);

    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(3);
  });

  it('leaves string-only, false and missing ui unchanged', () => {
    const ui = { icons: { 'accept-change': filledCheck }, toolbar: true, comments: false } as const;

    expect(renderIconComponents(ui, null)).toEqual(ui);
    expect(renderIconComponents({ comments: false }, null)).toEqual({ comments: false });
    expect(renderIconComponents(false, null)).toBe(false);
    expect(renderIconComponents(undefined, null)).toBeUndefined();
  });

  it('renders the same Lucide markup the icon renders in Vue', () => {
    const result = renderIconComponents({ icons: { 'accept-change': Check } }, null);
    const el = document.createElement('div');
    const app = createApp({ render: () => h(Check) });
    app.mount(el);
    apps.push(app);

    expect(result && result.icons?.['accept-change']).toBe(el.innerHTML);
  });
});
