#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { dirname, extname, join, normalize, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { chromium, type Browser, type Locator, type Page } from 'playwright';

type Mode = 'light' | 'dark';
type DemoComponent = { name: string; markers: string[] };
type ExpectedDemo = DemoComponent & { uses: number };
type DemoPage = { route: string; source: string; expected: ExpectedDemo[] };
type HeaderRule = { pattern: RegExp; headers: Record<string, string> };
type CheckResult = { page: DemoPage; mode: Mode; failures: string[]; screenshot: string };

const usage = `Usage: pnpm --filter @superdoc/docs verify:demos [route-filter ...]

Serves the built out/ folder and opens every docs page that renders a demo component
in Chromium, in light and dark mode. Each check waits for every demo to report
data-state="ready", then fails on console errors, page errors, demos that report
data-state="error", and axe color-contrast violations inside [data-docs-demo].

Run \`pnpm --filter @superdoc/docs build\` first. Demos load the SuperDoc runtime
from the CDN, so the run needs network access.

Route filters keep pages whose route contains any of them, such as \`editor/fonts\`.
Screenshots go to apps/docs/test-results/verify-demos/.`;

const appDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDirectory = join(appDirectory, 'out');
const screenshotDirectory = join(appDirectory, 'test-results', 'verify-demos');
const modes: Mode[] = ['light', 'dark'];
const workerCount = 4;
const pagesFunctionResponses: Record<string, string> = { '/api/github-stars': '{}' };
const navigationTimeout = 60_000;
const demoReadyTimeout = 90_000;
const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function componentFile(modulePath: string): string {
  const candidates = ['.tsx', '.ts', '/index.tsx', '/index.ts'].map((suffix) =>
    join(appDirectory, 'components', `${modulePath}${suffix}`),
  );
  const file = candidates.find((candidate) => existsSync(candidate));
  if (!file) throw new Error(`mdx-components.tsx imports @/components/${modulePath}, which does not resolve to a file`);
  return file;
}

async function demoMarkers(modulePath: string): Promise<string[]> {
  const source = await readFile(componentFile(modulePath), 'utf8');
  const own = [...source.matchAll(/data-docs-demo='([A-Za-z]+)'/gu)].map(([, marker]) => marker);
  if (modulePath.startsWith('embeds/')) {
    if (own.length === 0) {
      throw new Error(`components/${modulePath} is a demo but renders no root with data-docs-demo='<ComponentName>'`);
    }
    return own;
  }
  const embeds = [...source.matchAll(/from '@\/components\/(embeds\/[^']+)'/gu)].map(([, embed]) => embed);
  return (await Promise.all(embeds.map(demoMarkers))).flat();
}

async function demoComponents(): Promise<DemoComponent[]> {
  const registry = await readFile(join(appDirectory, 'mdx-components.tsx'), 'utf8');
  const components: DemoComponent[] = [];
  for (const [, imported, modulePath] of registry.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*'@\/components\/([^']+)'/gu,
  )) {
    const markers = await demoMarkers(modulePath);
    if (markers.length === 0) continue;
    for (const name of imported.split(',').map((entry) => entry.trim())) {
      if (name) components.push({ name, markers });
    }
  }
  return components;
}

async function demoPages(components: DemoComponent[]): Promise<DemoPage[]> {
  const contentDirectory = join(appDirectory, 'content', 'docs');
  const files = (await readdir(contentDirectory, { recursive: true })).filter((file) => file.endsWith('.mdx')).sort();
  const pages: DemoPage[] = [];
  for (const file of files) {
    const prose = (await readFile(join(contentDirectory, file), 'utf8'))
      .replace(/^(`{3,}|~{3,})[\s\S]*?^\1/gmu, '')
      .replace(/(`+)[\s\S]*?\1/gu, '');
    const expected = components
      .map(({ name, markers }) => ({
        name,
        markers,
        uses: prose.match(new RegExp(`<${name}[\\s/>]`, 'gu'))?.length ?? 0,
      }))
      .filter(({ uses }) => uses > 0);
    if (expected.length === 0) continue;
    const slug = file
      .slice(0, -'.mdx'.length)
      .split(sep)
      .join('/')
      .replace(/(^|\/)index$/u, '');
    pages.push({ route: slug ? `/${slug}/` : '/', source: `content/docs/${file.split(sep).join('/')}`, expected });
  }
  return pages;
}

async function missingDemos(page: Page, expected: ExpectedDemo[]): Promise<string[]> {
  const rendered = await page
    .locator('[data-docs-demo]')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-docs-demo') ?? ''));
  const usesByMarkers = new Map<string, { names: string[]; markers: string[]; uses: number }>();
  for (const { name, markers, uses } of expected) {
    const key = [...markers].sort().join(',');
    const group = usesByMarkers.get(key) ?? { names: [], markers, uses: 0 };
    usesByMarkers.set(key, { names: [...group.names, name], markers, uses: group.uses + uses });
  }
  const missing: string[] = [];
  for (const { names, markers, uses } of usesByMarkers.values()) {
    const found = rendered.filter((marker) => markers.includes(marker)).length;
    if (found < uses) {
      missing.push(
        `the MDX uses ${names.join(', ')} ${uses} time(s) but ${found} [data-docs-demo] root(s) for ${markers.join(', ')} rendered`,
      );
    }
  }
  return missing;
}

async function expandPreviews(page: Page): Promise<void> {
  const collapsed = page
    .locator('[data-docs-demo] .sd-editor-preview-toggle[aria-expanded="false"]:not([disabled])')
    .filter({ visible: true });
  for (let remaining = await collapsed.count(); remaining > 0; remaining -= 1) {
    const toggle = collapsed.first();
    if ((await toggle.count()) === 0) break;
    await toggle.scrollIntoViewIfNeeded();
    await toggle.click();
  }
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)
        .map((animation) => animation.finished.catch(() => undefined)),
    ).then(() => undefined),
  );
}

async function resolveFile(urlPath: string): Promise<string | null> {
  const decoded = decodeURIComponent(urlPath);
  const candidate = normalize(join(outDirectory, decoded));
  if (candidate !== outDirectory && !candidate.startsWith(`${outDirectory}${sep}`)) return null;
  for (const file of [candidate, join(candidate, 'index.html'), `${candidate}.html`]) {
    const info = await stat(file).catch(() => null);
    if (info?.isFile()) return file;
  }
  return null;
}

async function readHeaderRules(): Promise<HeaderRule[]> {
  const rules: HeaderRule[] = [];
  for (const line of (await readFile(join(outDirectory, '_headers'), 'utf8')).split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (!/^\s/u.test(line)) {
      const pattern = line
        .trim()
        .replace(/[.+?^${}()|[\]\\]/gu, '\\$&')
        .replaceAll('*', '.*');
      rules.push({ pattern: new RegExp(`^${pattern}$`, 'u'), headers: {} });
      continue;
    }
    const separator = line.indexOf(':');
    const rule = rules.at(-1);
    if (rule && separator > 0) rule.headers[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return rules;
}

async function startServer(): Promise<{ server: Server; origin: string }> {
  const headerRules = await readHeaderRules();
  const server = createServer((request, response) => {
    const urlPath = new URL(request.url ?? '/', 'http://localhost').pathname;
    const headers = Object.assign(
      {},
      ...headerRules.filter((rule) => rule.pattern.test(urlPath)).map((rule) => rule.headers),
    );
    const functionResponse = pagesFunctionResponses[urlPath];
    if (functionResponse !== undefined) {
      response.writeHead(200, { ...headers, 'Content-Type': contentTypes['.json'] });
      response.end(functionResponse);
      return;
    }
    void resolveFile(urlPath).then(async (file) => {
      const status = file ? 200 : 404;
      const body = file ?? join(outDirectory, '404.html');
      response.writeHead(status, {
        ...headers,
        'Content-Type': contentTypes[extname(body)] ?? 'application/octet-stream',
      });
      response.end(await readFile(body).catch(() => ''));
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The static server has no port');
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

function oneLine(text: string, limit = 240): string {
  const collapsed = text.replace(/\s+/gu, ' ').trim();
  return collapsed.length > limit ? `${collapsed.slice(0, limit)}…` : collapsed;
}

async function waitForDemo(page: Page, demo: Locator, label: string, failures: string[]): Promise<void> {
  await demo.scrollIntoViewIfNeeded();
  const settled = demo.and(page.locator(':not([data-state="idle"]):not([data-state="loading"])'));
  try {
    await settled.waitFor({ state: 'attached', timeout: demoReadyTimeout });
  } catch {
    failures.push(`${label} stayed "${await demo.getAttribute('data-state')}" for ${demoReadyTimeout / 1000}s`);
  }
}

async function checkPage(browser: Browser, origin: string, page: DemoPage, mode: Mode): Promise<CheckResult> {
  const failures: string[] = [];
  const screenshot = join(
    screenshotDirectory,
    `${page.route.replace(/^\/|\/$/gu, '').replaceAll('/', '__') || 'home'}-${mode}.png`,
  );
  const context = await browser.newContext({ colorScheme: mode, viewport: { width: 1280, height: 900 } });
  await context.addInitScript((theme) => window.localStorage.setItem('theme', theme), mode);
  const tab = await context.newPage();
  tab.on('console', (message) => {
    if (message.type() !== 'error') return;
    const source = message.location().url;
    failures.push(`console error: ${oneLine(message.text())}${source ? ` (${source.replace(origin, '')})` : ''}`);
  });
  tab.on('pageerror', (error) => failures.push(`page error: ${oneLine(error.stack ?? error.message, 400)}`));
  try {
    const response = await tab.goto(`${origin}${page.route}`, { waitUntil: 'load', timeout: navigationTimeout });
    if (response?.status() !== 200) failures.push(`expected HTTP 200, got ${response?.status() ?? 'no response'}`);
    const dark = await tab.evaluate(() => document.documentElement.classList.contains('dark'));
    if (dark !== (mode === 'dark')) failures.push(`the page did not switch to ${mode} mode`);
    const demos = tab.locator('[data-docs-demo]');
    const count = await demos.count();
    failures.push(...(await missingDemos(tab, page.expected)));
    for (let index = 0; index < count; index += 1) {
      const demo = demos.nth(index);
      await waitForDemo(tab, demo, `${await demo.getAttribute('data-docs-demo')} #${index + 1}`, failures);
    }
    for (let index = 0; index < count; index += 1) {
      const demo = demos.nth(index);
      if ((await demo.getAttribute('data-state')) !== 'error') continue;
      failures.push(
        `${await demo.getAttribute('data-docs-demo')} #${index + 1} reported an error: ${oneLine(await demo.innerText())}`,
      );
    }
    await expandPreviews(tab);
    await tab.evaluate(() => document.fonts.ready.then(() => undefined));
    if (count > 0) {
      const axe = await new AxeBuilder({ page: tab })
        .include('[data-docs-demo]')
        .withRules(['color-contrast'])
        .analyze();
      const targetsByMessage = new Map<string, string[]>();
      for (const violation of axe.violations) {
        for (const node of violation.nodes) {
          const message = `${violation.id}: ${oneLine(node.any.map((check) => check.message).join('; '), 400)}`;
          targetsByMessage.set(message, [...(targetsByMessage.get(message) ?? []), node.target.join(' ')]);
        }
      }
      for (const [message, targets] of targetsByMessage) {
        const more = targets.length > 1 ? ` and ${targets.length - 1} more` : '';
        failures.push(`${message} at ${targets[0]}${more}`);
      }
    }
    await tab.screenshot({ path: screenshot, fullPage: true });
  } catch (error) {
    failures.push(`check failed: ${oneLine(error instanceof Error ? error.message : String(error), 400)}`);
  } finally {
    await context.close();
  }
  return { page, mode, failures, screenshot };
}

async function runChecks(browser: Browser, origin: string, pages: DemoPage[]): Promise<CheckResult[]> {
  const jobs = pages.flatMap((page) => modes.map((mode) => ({ page, mode })));
  const results: CheckResult[] = [];
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next];
      next += 1;
      const result = await checkPage(browser, origin, job.page, job.mode);
      process.stdout.write(
        `${result.failures.length === 0 ? 'pass' : 'FAIL'}  ${job.mode.padEnd(5)}  ${job.page.route}\n`,
      );
      results.push(result);
    }
  };
  await Promise.all(Array.from({ length: Math.min(workerCount, jobs.length) }, worker));
  return results;
}

function report(pages: DemoPage[], results: CheckResult[], seconds: number): number {
  const width = Math.max(...pages.map((page) => page.route.length), 'page'.length);
  const status = (page: DemoPage, mode: Mode) =>
    results.find((result) => result.page === page && result.mode === mode)?.failures.length === 0 ? 'pass' : 'FAIL';
  const lines = ['', `${'page'.padEnd(width)}  light  dark`];
  for (const page of pages)
    lines.push(`${page.route.padEnd(width)}  ${status(page, 'light').padEnd(5)}  ${status(page, 'dark')}`);
  const failed = results.filter((result) => result.failures.length > 0);
  for (const result of failed) {
    lines.push('', `${result.page.route} (${result.mode}, ${result.page.source})`);
    lines.push(...[...new Set(result.failures)].map((failure) => `  ${failure}`));
  }
  lines.push(
    '',
    `${results.length - failed.length}/${results.length} checks passed across ${pages.length} pages in ${seconds.toFixed(1)}s`,
    `Screenshots: ${relative(process.cwd(), screenshotDirectory) || '.'}`,
  );
  process.stdout.write(`${lines.join('\n')}\n`);
  return failed.length;
}

const filters = process.argv.slice(2);
if (filters.includes('--help') || filters.includes('-h')) {
  process.stdout.write(`${usage}\n`);
  process.exit(0);
}
if (!existsSync(join(outDirectory, 'index.html'))) {
  process.stderr.write(`No built site at ${outDirectory}. Run \`pnpm --filter @superdoc/docs build\` first.\n`);
  process.exit(1);
}

const started = performance.now();
const allPages = await demoPages(await demoComponents());
const pages =
  filters.length === 0 ? allPages : allPages.filter((page) => filters.some((filter) => page.route.includes(filter)));
if (pages.length === 0) {
  process.stderr.write(
    `No demo page matches ${filters.join(', ')}. Demo pages:\n${allPages.map((page) => `  ${page.route}`).join('\n')}\n`,
  );
  process.exit(1);
}
await rm(screenshotDirectory, { recursive: true, force: true });
await mkdir(screenshotDirectory, { recursive: true });

const { server, origin } = await startServer();
const browser = await chromium.launch();
process.stdout.write(`Checking ${pages.length} demo pages at ${origin} in light and dark mode\n`);
let failedChecks = 0;
try {
  const results = await runChecks(browser, origin, pages);
  failedChecks = report(pages, results, (performance.now() - started) / 1000);
} finally {
  await browser.close();
  server.close();
}
if (failedChecks > 0) process.exit(1);
