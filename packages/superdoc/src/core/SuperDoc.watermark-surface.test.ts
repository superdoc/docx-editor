/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Config } from './types/index.js';

vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: () => new Promise(() => {}),
}));

const { SuperDoc } = await import('./SuperDoc.js');
const { bindInternalSurfaceOpener, internalWatermarkSurfaceOf } = await import('./internal-surface-opener.js');
const { createWatermarkSurfaceRuntime } = await import('../components/surfaces/watermark-surface-runtime.js');
const { default: WatermarkDialog } = await import('../components/dialogs/WatermarkDialog.vue');

const instances: InstanceType<typeof SuperDoc>[] = [];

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

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
});

describe('built-in Watermark dialog', () => {
  it('is supplied to superdoc.ui by the SuperDoc instance', () => {
    const superdoc = mount({ documentMode: 'editing' });
    expect(internalWatermarkSurfaceOf(superdoc)).toBe(createWatermarkSurfaceRuntime);

    const open = vi.fn(() => ({ id: 'watermark', result: new Promise(() => {}), close() {} }));
    bindInternalSurfaceOpener(superdoc, open as never);
    Object.assign(superdoc, { activeEditor: watermarkEditor() });

    expect(superdoc.ui.watermark.open()).toEqual({ ok: true });
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ mode: 'dialog', component: WatermarkDialog }));
  });

  it('reports not-ready when requested before SuperDoc has a document', () => {
    const superdoc = mount({ documentMode: 'editing' });

    expect(superdoc.ui.watermark.open()).toEqual({ ok: false, reason: 'not-ready' });
  });
});
