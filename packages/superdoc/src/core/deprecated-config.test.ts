/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: () => new Promise(() => {}),
}));

const { SuperDoc } = await import('./SuperDoc.js');

const instances: InstanceType<typeof SuperDoc>[] = [];

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('deprecated configuration', () => {
  it('does not warn when AI Writer is not configured', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const selector = document.createElement('div');
    document.body.append(selector);

    instances.push(new SuperDoc({ selector, telemetry: { enabled: false } }));

    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('`modules.ai` is deprecated'));
  });

  it('points AI Writer users to an application-owned integration', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const selector = document.createElement('div');
    document.body.append(selector);

    instances.push(
      new SuperDoc({
        selector,
        modules: { ai: {} },
        telemetry: { enabled: false },
      }),
    );

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('`modules.ai` is deprecated'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('`ui.toolbar.customItems`'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('`doc.insert()` or `doc.replace()`'));
  });
});

describe('SuperDoc v1 options', () => {
  function mount(config: Omit<ConstructorParameters<typeof SuperDoc>[0], 'selector'>): void {
    const selector = document.createElement('div');
    document.body.append(selector);
    instances.push(new SuperDoc({ selector, telemetry: { enabled: false }, ...config }));
  }

  function v1Warnings(warn: { mock: { calls: unknown[][] } }): unknown[] {
    return warn.mock.calls
      .map((call) => call[0])
      .filter((message) => String(message).includes('is a SuperDoc v1 option'));
  }

  it('does not warn for a v2 configuration', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    mount({ extensions: [], documentMode: 'editing', onReady: () => {} });

    expect(v1Warnings(warn)).toEqual([]);
  });

  it('warns once across instances when editorExtensions is passed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    mount({ editorExtensions: [{}] });
    mount({ editorExtensions: [{}] });

    expect(v1Warnings(warn)).toHaveLength(1);
    expect(v1Warnings(warn)[0]).toContain('"editorExtensions" is a SuperDoc v1 option');
    expect(v1Warnings(warn)[0]).toContain('https://docs.superdoc.dev/');
  });

  it('warns for v1 collaboration configuration without changing construction', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() =>
      mount({ modules: { collaboration: { providerType: 'superdoc', url: 'wss://collaboration.test' } } }),
    ).not.toThrow();

    expect(v1Warnings(warn)).toEqual([expect.stringContaining('"modules.collaboration" is a SuperDoc v1 option')]);
  });
});

describe('host PDF.js advisory', () => {
  function mount(config: Omit<ConstructorParameters<typeof SuperDoc>[0], 'selector'>): void {
    const selector = document.createElement('div');
    document.body.append(selector);
    instances.push(new SuperDoc({ selector, telemetry: { enabled: false }, ...config }));
  }

  function advisoryWarnings(warn: { mock: { calls: unknown[][] } }): unknown[] {
    return warn.mock.calls.map((call) => call[0]).filter((message) => String(message).includes('GHSA-hq66-cqwq-w95j'));
  }

  const hostPdfLib = (version: string) => ({ version, getDocument: () => ({}), GlobalWorkerOptions: {} });

  it('warns once per instance when the host passes an affected PDF.js', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    mount({ modules: { pdf: { pdfLib: hostPdfLib('5.7.284') } } });
    mount({ modules: { pdf: { pdfLib: hostPdfLib('5.7.284') } } });

    expect(advisoryWarnings(warn)).toEqual([
      expect.stringContaining('PDF.js 5.7.284'),
      expect.stringContaining('PDF.js 5.7.284'),
    ]);
  });

  it('does not warn for a patched host PDF.js or without pdfLib', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    mount({ modules: { pdf: { pdfLib: hostPdfLib('6.5.438') } } });
    mount({});

    expect(advisoryWarnings(warn)).toEqual([]);
  });
});
