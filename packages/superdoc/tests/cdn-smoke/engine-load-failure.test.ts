import { expect, test, type Page } from '@playwright/test';

test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } });

interface ReportedFailure {
  code: string | null;
  message: string | null;
  causeMessage: string | null;
}

declare global {
  interface Window {
    __ENGINE_FAILURES__?: ReportedFailure[];
  }
}

function pageWithEngineAt(engineBaseUrl: string): string {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8" />
<link href="/dist-cdn/superdoc.min.css" rel="stylesheet"/>
<script>window.SUPERDOC_ENGINE_CDN_BASE_URL='${engineBaseUrl}';</script>
<script src="/dist-cdn/superdoc.min.js"></script>
</head><body><div id="editor" style="height: 100vh"></div>
<script>
window.__ENGINE_FAILURES__ = [];
new SuperDoc({
  selector: '#editor',
  onException: function (payload) {
    var error = payload.error;
    var cause = error && error.cause;
    window.__ENGINE_FAILURES__.push({
      code: payload.code || null,
      message: error && error.message ? error.message : null,
      causeMessage: cause && cause.message ? cause.message : null,
    });
  },
});
</script></body></html>`;
}

async function openWithEngineAt(
  page: Page,
  engineBaseUrl: string,
  headers: Record<string, string> = {},
): Promise<{ consoleErrors: string[]; failure: ReportedFailure }> {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await page.route('**/engine-load-failure.html', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', headers, body: pageWithEngineAt(engineBaseUrl) }),
  );
  await page.goto('/engine-load-failure.html');
  const handle = await page.waitForFunction(() => {
    const failures = window.__ENGINE_FAILURES__ ?? [];
    return failures.find((failure) => failure.code === 'v2-integration-unavailable') ?? null;
  });
  const failure: ReportedFailure = await handle.jsonValue();
  return { consoleErrors, failure };
}

test('explains a missing DOCX Engine file with its URL', async ({ page }) => {
  const { consoleErrors, failure } = await openWithEngineAt(page, '/missing-engine');

  const explanation =
    /The browser could not load the DOCX Engine file http:\/\/localhost:3333\/missing-engine\/dist-cdn\/(?:docx-engine\.es\.js|style\.css)\. Check that the file exists at that URL/u;
  expect(consoleErrors.find((text) => text.startsWith('[SuperDoc] DOCX Engine failed to load.'))).toMatch(explanation);
  expect(failure.message).toMatch(explanation);
  expect(failure.message).not.toContain('unavailable in this environment');
  expect(failure.causeMessage).toMatch(/missing-engine\/dist-cdn\//u);
});

test('explains a DOCX Engine blocked by Content Security Policy', async ({ page }) => {
  const { failure } = await openWithEngineAt(page, 'http://localhost:3334/node_modules/@superdoc/docx-engine', {
    'content-security-policy': "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'",
  });

  expect(failure.message).toMatch(
    /Your page's Content Security Policy blocked the DOCX Engine file http:\/\/localhost:3334\/node_modules\/@superdoc\/docx-engine\/dist-cdn\/\S+\. Add http:\/\/localhost:3334 to (?:script|style)-src-elem in your policy/u,
  );
  expect(failure.message).toContain('https://docs.superdoc.dev/editor/secure-integration');
});
