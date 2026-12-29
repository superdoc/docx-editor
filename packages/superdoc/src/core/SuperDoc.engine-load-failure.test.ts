import { afterEach, assert, expect, it, vi } from 'vite-plus/test';
import { configureDefaultV2IntegrationLoader } from './v2-integration/v2-integration.js';
import { SuperDoc } from './SuperDoc.js';

const instances: SuperDoc[] = [];

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it('reports why the DOCX Engine failed to load, with the load error as the cause', async () => {
  const engineUrl = 'https://cdn.example.test/docx-engine/dist-cdn/docx-engine.es.js';
  const loadError = new TypeError(`Failed to fetch dynamically imported module: ${engineUrl}`);
  configureDefaultV2IntegrationLoader(() => Promise.reject(loadError));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const selector = document.createElement('div');
  document.body.append(selector);
  const failures: unknown[] = [];

  instances.push(
    new SuperDoc({
      selector,
      document: new File(['synthetic'], 'synthetic.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      telemetry: { enabled: false },
      onException: (failure) => {
        if ('code' in failure && failure.code === 'v2-integration-unavailable') failures.push(failure.error);
      },
    }),
  );

  await vi.waitFor(() => expect(failures).toHaveLength(1));
  const [failure] = failures;
  assert.instanceOf(failure, Error);
  expect(failure.message).toBe(
    `SuperDoc could not load the document editor because the DOCX Engine is not available. The browser could not load the DOCX Engine file ${engineUrl}. Check that the file exists at that URL and that your server sends it with the right Content-Type and CORS headers.`,
  );
  expect(failure.cause).toBe(loadError);
});
