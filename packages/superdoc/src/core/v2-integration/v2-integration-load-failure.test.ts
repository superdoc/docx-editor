import { describe, expect, it, vi } from 'vite-plus/test';
import { mount } from '@vue/test-utils';

let integrationInstance = 0;
async function loadFreshIntegration(): Promise<typeof import('./v2-integration.js')> {
  if (process.versions.bun) return import(`./v2-integration.ts?case=${++integrationInstance}`);
  vi.resetModules();
  return import('./v2-integration.js');
}

describe('loadDefaultV2IntegrationOrFallback', () => {
  it('allows entry registration after an unconfigured load fails', async () => {
    const integration = await loadFreshIntegration();
    await expect(integration.loadDefaultV2Integration()).rejects.toThrow('loader has not been configured');
    integration.configureDefaultV2IntegrationLoader(async () => ({
      createSuperDocV2Integration: () => ({ version: 2, EditorComponent: {} }),
    }));
    await integration.loadDefaultV2Integration();
    expect(integration.hasRealV2Integration(integration.createDefaultV2Integration())).toBe(true);
  });

  it('shares one deferred engine load between concurrent callers', async () => {
    const integration = await loadFreshIntegration();
    const loader = vi.fn(async () => ({
      createSuperDocV2Integration: () => ({ version: 2, EditorComponent: {} }),
    }));
    integration.configureDefaultV2IntegrationLoader(loader);
    expect(loader).not.toHaveBeenCalled();

    const first = integration.loadDefaultV2Integration();
    const second = integration.loadDefaultV2Integration();
    await Promise.resolve();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(() => integration.configureDefaultV2IntegrationLoader(loader)).toThrow(
      'cannot change after loading has started',
    );
    await Promise.all([first, second]);
    await integration.loadDefaultV2Integration();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(integration.hasRealV2Integration(integration.createDefaultV2Integration())).toBe(true);
  });

  it('keeps the fail-closed stub available when the engine cannot load', async () => {
    const integrationModule = await loadFreshIntegration();
    const loadError = new Error('engine unavailable');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    integrationModule.configureDefaultV2IntegrationLoader(() => Promise.reject(loadError));

    await expect(integrationModule.loadDefaultV2IntegrationOrFallback()).resolves.toBeUndefined();
    expect(integrationModule.hasRealV2Integration(integrationModule.createDefaultV2Integration())).toBe(false);
    expect(consoleError).toHaveBeenCalledWith(
      '[SuperDoc] DOCX Engine failed to load. The DOCX Engine failed with an error SuperDoc does not recognize: "engine unavailable". Check the original error and the network panel of your browser developer tools.',
      loadError,
    );

    consoleError.mockRestore();
  });

  it('retries the engine loader after a transient failure', async () => {
    const integrationModule = await loadFreshIntegration();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const loader = vi
      .fn()
      .mockRejectedValueOnce(new Error('temporary outage'))
      .mockResolvedValueOnce({
        createSuperDocV2Integration: () => ({ version: 2, EditorComponent: { name: 'EngineEditor' } }),
      });

    integrationModule.configureDefaultV2IntegrationLoader(loader);

    await integrationModule.loadDefaultV2IntegrationOrFallback();
    expect(integrationModule.hasRealV2Integration(integrationModule.createDefaultV2Integration())).toBe(false);

    await integrationModule.loadDefaultV2Integration();
    expect(integrationModule.hasRealV2Integration(integrationModule.createDefaultV2Integration())).toBe(true);
    expect(loader).toHaveBeenCalledTimes(2);

    consoleError.mockRestore();
  });

  it('names the policy directive when a Content Security Policy blocks the engine', async () => {
    vi.resetModules();
    const integrationModule = await import('./v2-integration.js');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const engineUrl = 'https://cdn.example.test/docx-engine/dist-cdn/docx-engine.es.js';
    const loadError = new TypeError(`Failed to fetch dynamically imported module: ${engineUrl}`);
    integrationModule.configureDefaultV2IntegrationLoader(async () => {
      document.dispatchEvent(
        Object.assign(new Event('securitypolicyviolation'), {
          blockedURI: engineUrl,
          effectiveDirective: 'script-src-elem',
        }),
      );
      throw loadError;
    });

    await integrationModule.loadDefaultV2IntegrationOrFallback();

    expect(consoleError).toHaveBeenCalledWith(
      `[SuperDoc] DOCX Engine failed to load. Your page's Content Security Policy blocked the DOCX Engine file ${engineUrl}. Add https://cdn.example.test to script-src-elem in your policy, or to script-src if your policy does not set script-src-elem. See https://docs.superdoc.dev/editor/secure-integration`,
      loadError,
    );
    consoleError.mockRestore();
  });

  it('reports the load failure and its original error from the stub editor', async () => {
    vi.resetModules();
    const integrationModule = await import('./v2-integration.js');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const loadError = new TypeError('Failed to fetch dynamically imported module: http://localhost/docx-engine.js');
    integrationModule.configureDefaultV2IntegrationLoader(() => Promise.reject(loadError));
    await integrationModule.loadDefaultV2IntegrationOrFallback();

    const wrapper = mount(integrationModule.createDefaultV2Integration().EditorComponent);

    expect(wrapper.emitted('v2-editor-failed')).toEqual([
      [
        {
          reason: 'v2-integration-unavailable',
          detail:
            'The browser could not load the DOCX Engine file http://localhost/docx-engine.js. Check that the file exists at that URL and that your server sends it with the right Content-Type and CORS headers.',
          cause: loadError,
        },
      ],
    ]);
    wrapper.unmount();
    consoleError.mockRestore();
  });

  it('reports the construction error from the stub editor when the engine factory throws', async () => {
    vi.resetModules();
    const integrationModule = await import('./v2-integration.js');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const constructionError = new Error('engine factory failed');
    integrationModule.configureDefaultV2IntegrationLoader(async () => ({
      createSuperDocV2Integration: () => {
        throw constructionError;
      },
    }));
    await integrationModule.loadDefaultV2IntegrationOrFallback();

    const wrapper = mount(integrationModule.createDefaultV2Integration().EditorComponent);

    expect(wrapper.emitted('v2-editor-failed')).toEqual([
      [
        {
          reason: 'v2-integration-unavailable',
          detail: 'The DOCX Engine loaded but could not create an editor integration: "engine factory failed".',
          cause: constructionError,
        },
      ],
    ]);
    wrapper.unmount();
    consoleError.mockRestore();
  });
});
