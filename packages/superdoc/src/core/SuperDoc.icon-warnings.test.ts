/** @vitest-environment jsdom */

import { afterEach, expect, it, vi } from 'vite-plus/test';
import type { Config } from './types/index.js';

vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: () => new Promise(() => {}),
}));

const { SuperDoc } = await import('./SuperDoc.js');

const instances: InstanceType<typeof SuperDoc>[] = [];

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function mount(config: Omit<Config, 'selector'>) {
  const selector = document.createElement('div');
  document.body.append(selector);
  instances.push(new SuperDoc({ selector, telemetry: { enabled: false }, ...config }));
}

it('warns about icon overrides it cannot use when it starts', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

  mount({ ui: { icons: { bold: '<svg fill="#000"/>' }, toolbar: { icons: { 'not-an-icon': '<svg/>' } } } });

  const messages = warn.mock.calls.map(([message]) => String(message));
  expect(messages).toContain(
    `[SuperDoc] ui.icons.bold sets fill="#000", so it ignores the theme's icon color. Use currentColor (or none) for fill and stroke, or remove the color.`,
  );
  expect(messages).toContain(
    '[SuperDoc] ui.toolbar.icons has no icon "not-an-icon", so it is ignored. Use a key of the ToolbarIconId type.',
  );
});

it('warns in a production build when isDebug is true', () => {
  vi.stubEnv('NODE_ENV', 'production');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

  const iconMessages = (): string[] =>
    warn.mock.calls.map(([message]) => String(message)).filter((message) => message.includes('ui.icons'));

  mount({ ui: { icons: { italic: 'italic.svg' } } });
  expect(iconMessages()).toEqual([]);

  mount({ isDebug: true, ui: { icons: { italic: 'italic.svg' } } });
  expect(iconMessages()).toEqual([
    '[SuperDoc] ui.icons.italic does not start with an <svg> element, so SuperDoc cannot size it. Pass the SVG markup itself, without an <?xml?> prolog or leading comments; URLs and file paths are not loaded.',
  ]);
});
