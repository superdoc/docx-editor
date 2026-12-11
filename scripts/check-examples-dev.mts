#!/usr/bin/env node

import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { isRecord } from './lib/object-guards.mts';

const publicRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const examplesRoot = path.join(publicRoot, 'examples');
const portOffset = Number(process.env.VITE_SUPERDOC_EXAMPLE_PORT_OFFSET ?? '0');
const firstPort = 5300 + portOffset;
interface DevServer {
  child: ChildProcessByStdio<null, Readable, Readable>;
  output: string;
}

interface ExampleResponse {
  status(): number;
  url(): string;
}

interface ExampleConsoleMessage {
  type(): string;
  text(): string;
}

interface ExamplePage {
  on(event: 'response', listener: (response: ExampleResponse) => void): void;
  on(event: 'console', listener: (message: ExampleConsoleMessage) => void): void;
  goto(url: string): Promise<unknown>;
  locator(selector: string): { first(): { waitFor(options: { state: 'visible'; timeout: number }): Promise<void> } };
}

interface ExampleBrowser {
  newPage(): Promise<ExamplePage>;
  close(): Promise<void>;
}

interface ChromiumLauncher {
  launch(): Promise<ExampleBrowser>;
}

const routes: Record<string, string | undefined> = { collaboration: '/?mode=create&user=Alex' };
const sidecars: Record<string, string[] | undefined> = {
  collaboration: ['tsx', 'server.ts'],
  'collaborative-version-history': ['tsx', 'server.ts'],
};

export function findDevExamples(root: string = examplesRoot): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => {
      const manifestPath = path.join(root, name, 'package.json');
      if (!existsSync(manifestPath)) return false;
      const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
      return isRecord(manifest) && isRecord(manifest.scripts) && typeof manifest.scripts.dev === 'string';
    })
    .sort();
}

function start(cwd: string, args: string[]): DevServer {
  const child = spawn('pnpm', ['exec', ...args], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const server: DevServer = { child, output: '' };
  child.stdout.on('data', (chunk: Buffer) => (server.output += chunk));
  child.stderr.on('data', (chunk: Buffer) => (server.output += chunk));
  return server;
}

async function waitForServer(url: string, servers: DevServer[], timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const exited = servers.find((server) => server.child.exitCode !== null);
    if (exited) throw new Error(`a dev process exited with code ${exited.child.exitCode}\n${exited.output.trim()}`);
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`the dev server did not answer at ${url}`);
}

function stop({ child }: DevServer): Promise<void> {
  if (child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    child.once('exit', () => resolve());
    process.kill(-(child.pid ?? Number.NaN), 'SIGTERM');
  });
}

async function checkExample(chromium: ChromiumLauncher, name: string, port: number): Promise<void> {
  const exampleRoot = path.join(examplesRoot, name);
  const origin = `http://127.0.0.1:${port}`;
  const viteConfigDir = process.env.SUPERDOC_EXAMPLE_VITE_CONFIG_DIR;
  const config = viteConfigDir ? ['--config', path.join(viteConfigDir, name, 'vite.mts')] : [];
  const vite = start(exampleRoot, [
    'vite',
    ...config,
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--strictPort',
    '--force',
  ]);
  const sidecar = sidecars[name];
  const servers = [vite, ...(sidecar ? [start(exampleRoot, sidecar)] : [])];

  let browser: ExampleBrowser | undefined;
  try {
    browser = await chromium.launch();
    await waitForServer(origin, servers, 60_000);
    const page = await browser.newPage();
    const failures: string[] = [];
    page.on('response', (response) => {
      if (response.status() >= 400) failures.push(`${response.status()} ${new URL(response.url()).pathname}`);
    });
    page.on('console', (message) => {
      if (message.type() === 'error') failures.push(message.text());
    });
    await page.goto(`${origin}${routes[name] ?? '/'}`);
    try {
      await page.locator('.superdoc-text-run').first().waitFor({ state: 'visible', timeout: 90_000 });
    } catch {
      throw new Error(`the document never rendered\n${failures.join('\n') || vite.output.trim()}`);
    }
  } finally {
    await browser?.close();
    await Promise.all(servers.map(stop));
  }
}

function isChromiumLauncher(value: unknown): value is ChromiumLauncher {
  return isRecord(value) && typeof value.launch === 'function';
}

async function main(): Promise<void> {
  const require = createRequire(path.join(examplesRoot, 'vanilla', 'package.json'));
  const playwright: unknown = require('@playwright/test');
  const chromium =
    typeof playwright === 'function' || isRecord(playwright) ? Reflect.get(playwright, 'chromium') : undefined;
  if (!isChromiumLauncher(chromium)) throw new Error('@playwright/test does not export a chromium launcher');
  const only = process.argv.slice(2);
  const discovered = findDevExamples();
  const unknown = only.filter((name) => !discovered.includes(name));
  const examples = discovered.filter((name) => only.length === 0 || only.includes(name));
  if (unknown.length > 0 || examples.length === 0) {
    console.error(
      unknown.length > 0
        ? `- no example with a dev script named ${unknown.join(', ')}`
        : '- no examples with a dev script found',
    );
    process.exitCode = 1;
    return;
  }
  const problems: string[] = [];
  for (const [index, name] of examples.entries()) {
    try {
      await checkExample(chromium, name, firstPort + index);
      console.log(`ok ${name}`);
    } catch (error) {
      console.log(`not ok ${name}`);
      problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (problems.length > 0) {
    console.error(problems.map((problem) => `- ${problem}`).join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`Example dev servers: ${examples.length} checked.`);
  }
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) await main();
