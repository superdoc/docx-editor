import { expect, test, type Page } from '@playwright/test';
import { Hocuspocus } from '@hocuspocus/server';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.join(__dirname, 'package.json'));
const devtoolsRoot = path.resolve(path.dirname(require.resolve('@vue/devtools-api/package.json')), 'lib/esm');
const vue = path.resolve(__dirname, '../../node_modules/vue/dist/vue.esm-browser.prod.js');
const fixture = path.resolve(__dirname, '../../../../apps/cli/src/__tests__/fixtures-docx/basic-paragraph.docx');
const hostPluginId = 'sd-6600-host-plugin';

interface Editor {
  doc: {
    insert(input: { value: string }): Promise<unknown>;
    getText(input: Record<string, never>): Promise<string>;
  };
}

interface Instance {
  activeEditor: Editor;
  export(options: { triggerDownload: false }): Promise<Blob>;
  destroy(): void;
}

interface BrowserState {
  SuperDoc: new (config: unknown) => Instance;
  superdoc?: Instance;
  ready: boolean;
  collabReady: boolean;
  exceptions: string[];
  hostEntry?: unknown;
  hostApp?: unknown;
  oldInstances: WeakRef<Instance>[];
  oldEditors: WeakRef<Editor>[];
  __VUE_DEVTOOLS_PLUGINS__?: unknown[];
}

async function open(page: Page, hostPlugin = true): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/sd6600-host-vue.js', (route) => route.fulfill({ path: vue, contentType: 'text/javascript' }));
  await page.route('**/sd6600-host-api/**', async (route) => {
    const relative = new URL(route.request().url()).pathname.split('/sd6600-host-api/')[1];
    const file = path.resolve(devtoolsRoot, relative);
    if (!file.startsWith(`${devtoolsRoot}${path.sep}`)) return route.abort();
    await route.fulfill({ body: await readFile(file), contentType: 'text/javascript' });
  });
  await page.route('**/sd6600.docx', (route) =>
    route.fulfill({
      path: fixture,
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
  );
  await page.route('**/sd6600.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!DOCTYPE html><html><head>
<link href="/dist-cdn/superdoc.min.css" rel="stylesheet"/>
<script>window.SUPERDOC_ENGINE_CDN_BASE_URL='/node_modules/@superdoc/docx-engine';</script>
<script src="/dist-cdn/superdoc.min.js"></script>
</head><body><div id="editor"></div></body></html>`,
    }),
  );
  await page.goto('/sd6600.html');
  await page.waitForFunction(() => (window as unknown as BrowserState).SuperDoc !== undefined);
  await page.evaluate(
    async ({ hostPlugin, hostPluginId }) => {
      const state = window as unknown as BrowserState;
      state.oldInstances = [];
      state.oldEditors = [];
      if (hostPlugin) {
        const { createApp } = await import('/sd6600-host-vue.js');
        const { setupDevtoolsPlugin } = await import('/sd6600-host-api/index.js');
        state.hostApp = createApp({ render: () => null });
        setupDevtoolsPlugin({ id: hostPluginId, label: 'Host application', app: state.hostApp }, () => {});
        state.hostEntry = state.__VUE_DEVTOOLS_PLUGINS__?.[0];
      }
    },
    { hostPlugin, hostPluginId },
  );
  await assertQueue(page, hostPlugin);
  return errors;
}

async function assertQueue(page: Page, hostPlugin: boolean): Promise<void> {
  expect(
    await page.evaluate(() => {
      const state = window as unknown as BrowserState;
      const queue = state.__VUE_DEVTOOLS_PLUGINS__ ?? [];
      const entry = queue[0] as { pluginDescriptor?: { id?: string; app?: unknown }; setupFn?: unknown } | undefined;
      return {
        length: queue.length,
        preserved: queue[0] === state.hostEntry,
        id: entry?.pluginDescriptor?.id,
        realApp: entry?.pluginDescriptor?.app === state.hostApp,
        setup: typeof entry?.setupFn,
      };
    }),
  ).toEqual(
    hostPlugin
      ? { length: 1, preserved: true, id: hostPluginId, realApp: true, setup: 'function' }
      : { length: 0, preserved: true, id: undefined, realApp: true, setup: 'undefined' },
  );
}

async function mount(
  page: Page,
  disablePiniaDevtools: boolean,
  room?: { id: string; url: string; mode: 'create' | 'join' },
  bytes?: number[],
): Promise<void> {
  await page.evaluate(
    async ({ disablePiniaDevtools, room, bytes }) => {
      const state = window as unknown as BrowserState;
      state.ready = false;
      state.collabReady = false;
      state.exceptions = [];
      const data = bytes ? new Uint8Array(bytes) : await (await fetch('/sd6600.docx')).arrayBuffer();
      const file = new File([data], 'sd6600.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      state.superdoc = new state.SuperDoc({
        selector: '#editor',
        document: room
          ? {
              id: 'sd6600-document',
              data: file,
              collaboration: {
                providerType: 'hocuspocus',
                documentId: room.id,
                serverUrl: room.url,
                roomMode: room.mode,
              },
            }
          : file,
        disablePiniaDevtools,
        onReady: () => {
          state.ready = true;
        },
        onCollaborationReady: () => {
          state.collabReady = true;
        },
        onException: ({ error }: { error: unknown }) => {
          state.exceptions.push(String(error));
        },
      });
    },
    { disablePiniaDevtools, room, bytes },
  );
  await page.waitForFunction(() => (window as unknown as BrowserState).ready, null, { timeout: 60_000 });
  if (room)
    await page.waitForFunction(() => (window as unknown as BrowserState).collabReady, null, { timeout: 60_000 });
  await expect(page.locator('.superdoc-page').first()).toBeVisible({ timeout: 60_000 });
  expect(await text(page)).not.toBe('');
  expect(await page.evaluate(() => (window as unknown as BrowserState).exceptions)).toEqual([]);
}

function text(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as BrowserState).superdoc!.activeEditor.doc.getText({}));
}

async function destroy(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as BrowserState;
    state.oldInstances.push(new WeakRef(state.superdoc!));
    state.oldEditors.push(new WeakRef(state.superdoc!.activeEditor));
    state.superdoc!.destroy();
    delete state.superdoc;
    document.querySelector('#editor')!.replaceChildren();
  });
}

for (const [hostPlugin, suppressed] of [
  [true, true],
  [true, false],
  [false, true],
] as const) {
  test(`SD-6600 opens and destroys repeatedly: host plugin=${hostPlugin}, suppression=${suppressed}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors = await open(page, hostPlugin);
    let originalText = '';
    for (let cycle = 0; cycle < 5; cycle += 1) {
      await mount(page, suppressed);
      if (cycle === 0) originalText = await text(page);
      expect(await text(page)).toBe(originalText);
      await assertQueue(page, hostPlugin);
      await destroy(page);
      await assertQueue(page, hostPlugin);
    }
    const cdp = await page.context().newCDPSession(page);
    try {
      await expect
        .poll(
          async () => {
            await cdp.send('HeapProfiler.collectGarbage');
            return page.evaluate(() => {
              const state = window as unknown as BrowserState;
              return [...state.oldInstances.slice(0, -1), ...state.oldEditors.slice(0, -1)].filter((ref) => ref.deref())
                .length;
            });
          },
          { timeout: 15_000 },
        )
        .toBe(0);
    } finally {
      await cdp.detach();
    }
    expect(errors).toEqual([]);
  });
}

test('SD-6600 preserves host plugins while peers edit, rejoin and export a reopened document', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const server = new Hocuspocus({ address: '127.0.0.1', port: 0, quiet: true, stopOnSignals: false });
  await server.listen();
  const peerContext = await browser.newContext();
  try {
    const room = { id: `sd6600-${randomUUID()}`, url: server.webSocketURL };
    const errors = await open(page);
    const origin = new URL(page.url()).origin;
    await page.context().grantPermissions(['local-network-access'], { origin });
    await peerContext.grantPermissions(['local-network-access'], { origin });
    await mount(page, true, { ...room, mode: 'create' });
    let peer = await peerContext.newPage();
    const firstPeerErrors = await open(peer);
    await mount(peer, true, { ...room, mode: 'join' });
    const edit = ' SD-6600 shared host plugin edit';
    await page.evaluate(
      (value) => (window as unknown as BrowserState).superdoc!.activeEditor.doc.insert({ value }),
      edit,
    );
    await expect.poll(() => text(peer), { timeout: 30_000 }).toContain(edit);
    await assertQueue(page, true);
    await assertQueue(peer, true);
    await destroy(peer);
    await assertQueue(peer, true);
    await peer.close();
    peer = await peerContext.newPage();
    const peerErrors = await open(peer);
    await mount(peer, true, { ...room, mode: 'join' });
    await expect.poll(() => text(peer), { timeout: 30_000 }).toContain(edit);
    const saved = await peer.evaluate(async () => {
      const blob = await (window as unknown as BrowserState).superdoc!.export({ triggerDownload: false });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    expect(saved.slice(0, 4)).toEqual([0x50, 0x4b, 0x03, 0x04]);
    await destroy(peer);
    await assertQueue(peer, true);
    await mount(peer, true, undefined, saved);
    expect(await text(peer)).toContain(edit);
    await assertQueue(peer, true);
    expect(errors).toEqual([]);
    expect(firstPeerErrors).toEqual([]);
    expect(peerErrors).toEqual([]);
  } finally {
    await peerContext.close();
    await server.destroy();
  }
});
