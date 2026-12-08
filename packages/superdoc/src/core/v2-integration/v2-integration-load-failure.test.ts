import { describe, expect, it, vi } from 'vite-plus/test';

describe('loadDefaultV2IntegrationOrFallback', () => {
  it('allows entry registration after an unconfigured load fails', async () => {
    vi.resetModules();
    const integration = await import('./v2-integration.js');
    await expect(integration.loadDefaultV2Integration()).rejects.toThrow('loader has not been configured');
    integration.configureDefaultV2IntegrationLoader(async () => ({
      createSuperDocV2Integration: () => ({ version: 2, EditorComponent: {} }),
    }));
    await integration.loadDefaultV2Integration();
    expect(integration.hasRealV2Integration(integration.createDefaultV2Integration())).toBe(true);
  });

  it('shares one deferred engine load between concurrent callers', async () => {
    vi.resetModules();
    const integration = await import('./v2-integration.js');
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
    vi.resetModules();
    const integrationModule = await import('./v2-integration.js');
    const loadError = new Error('engine unavailable');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    integrationModule.configureDefaultV2IntegrationLoader(() => Promise.reject(loadError));

    await expect(integrationModule.loadDefaultV2IntegrationOrFallback()).resolves.toBeUndefined();
    expect(integrationModule.hasRealV2Integration(integrationModule.createDefaultV2Integration())).toBe(false);
    expect(consoleError).toHaveBeenCalledWith('[SuperDoc] DOCX Engine failed to load; using the stub.', loadError);

    consoleError.mockRestore();
  });

  it('retries the engine loader after a transient failure', async () => {
    vi.resetModules();
    const integrationModule = await import('./v2-integration.js');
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
});
