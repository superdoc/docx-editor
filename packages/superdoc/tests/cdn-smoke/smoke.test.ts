import { test, expect } from '@playwright/test';

test('IIFE bundle (superdoc.min.js) exposes SuperDoc class on window', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/tests/cdn-smoke/index.html');

  const globalShape = await page.evaluate(() => {
    const g = (window as any).SuperDoc;
    return {
      isFunction: typeof g === 'function',
      hasCreateTheme: typeof g?.createTheme === 'function',
      hasDOCX: typeof g?.DOCX !== 'undefined',
    };
  });
  expect(globalShape.isFunction).toBe(true);
  expect(globalShape.hasCreateTheme).toBe(true);
  expect(globalShape.hasDOCX).toBe(true);

  await page.waitForFunction(() => (window as any).__SUPERDOC_READY__ === true, null, {
    timeout: 15_000,
  });

  expect(errors).toEqual([]);
});

test('the default CDN build opens a document when jsDelivr refuses the engine package', async ({ page }) => {
  const manifest = await page.request.get('/node_modules/@superdoc/docx-engine/package.json');
  expect(manifest.ok()).toBe(true);
  const { version } = await manifest.json();
  const engine = `https://unpkg.com/@superdoc/docx-engine@${version}/dist-cdn/`;
  const requested: string[] = [];
  await page.route('https://**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('https://cdn.jsdelivr.net/npm/@superdoc/docx-engine@')) {
      return route.fulfill({ status: 403, body: 'Package size exceeded the configured limit of 150 MB.' });
    }
    if (!url.startsWith(engine)) return route.abort();
    const asset = url.slice(engine.length);
    requested.push(asset);
    const response = await page.request.get(`/node_modules/@superdoc/docx-engine/dist-cdn/${asset}`);
    await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } });
  });
  await page.route('**/default-engine.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><div id="editor"></div><script src="/dist-cdn/superdoc.min.js"></script>
        <script>new SuperDoc({selector: '#editor', onReady: () => document.body.dataset.ready = 'true'})</script>`,
    }),
  );
  await page.goto('/default-engine.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 12_000 });
  expect(requested).toEqual(expect.arrayContaining(['docx-engine.es.js', 'style.css']));
});
