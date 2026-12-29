/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Config } from './types/index.js';

vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: () => new Promise(() => {}),
}));

const { SuperDoc } = await import('./SuperDoc.js');
const { internalSurfaceOpenerOf } = await import('./internal-surface-opener.js');

const instances: InstanceType<typeof SuperDoc>[] = [];
const StubComponent = { render: () => null };
const OPEN_SURFACE_COMPONENT = '`openSurface({ component })` is deprecated';

function mount(config: Omit<Config, 'selector'> = {}) {
  const selector = document.createElement('div');
  document.body.append(selector);
  const instance = new SuperDoc({ selector, telemetry: { enabled: false }, ...config });
  instances.push(instance);
  return instance;
}

function watermarkEditor() {
  const section = {
    address: { kind: 'section', sectionId: 'section-0' },
    index: 0,
    range: { startParagraphIndex: 0, endParagraphIndex: 0 },
  };
  return {
    doc: {
      watermarks: {
        list: async () => ({ evaluatedRevision: '1', items: [], total: 0 }),
        apply: async () => ({ success: true, watermarks: [], affectedSlots: [], preservedSlots: [] }),
      },
      sections: { list: async () => ({ items: [section], total: 1 }) },
    },
    host: {
      watermarkPreview: async () => ({ url: 'data:image/svg+xml,preview', width: 612, height: 792 }),
    },
  };
}

let warn: ReturnType<typeof vi.spyOn>;

const deprecationWarnings = () =>
  warn.mock.calls.filter(
    ([message]: unknown[]) => typeof message === 'string' && message.includes(OPEN_SURFACE_COMPONENT),
  );

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
  warn.mockRestore();
});

describe('openSurface({ component }) deprecation', () => {
  it('warns once per instance when an application passes a Vue component', async () => {
    const first = mount();
    const firstHandle = first.openSurface({ mode: 'dialog', component: StubComponent });
    first.openSurface({ mode: 'floating', component: StubComponent });

    expect(deprecationWarnings()).toHaveLength(1);
    expect(deprecationWarnings()[0][0]).toContain('`openSurface({ render })`');

    first.closeSurface(firstHandle.id);
    expect(await firstHandle.result).toEqual({ status: 'closed', reason: undefined });

    mount().openSurface({ mode: 'dialog', component: StubComponent });
    expect(deprecationWarnings()).toHaveLength(2);
  });

  it('does not warn for a render function', () => {
    mount().openSurface({ mode: 'dialog', render: () => ({ destroy() {} }) });

    expect(deprecationWarnings()).toHaveLength(0);
  });

  it("does not warn when SuperDoc's own UI opens a Vue component surface", async () => {
    const superdoc = mount();
    const open = internalSurfaceOpenerOf(superdoc);
    if (!open) throw new Error('SuperDoc did not register its internal surface opener');

    const handle = open({ mode: 'dialog', component: StubComponent });
    superdoc.closeSurface(handle.id);

    expect(await handle.result).toEqual({ status: 'closed', reason: undefined });
    expect(deprecationWarnings()).toHaveLength(0);
  });

  it('opens the built-in Watermark dialog without a warning', () => {
    const superdoc = mount({ documentMode: 'editing' });
    Object.assign(superdoc, { activeEditor: watermarkEditor() });

    expect(superdoc.ui.watermark.open()).toEqual({ ok: true });
    expect(deprecationWarnings()).toHaveLength(0);
  });
});
