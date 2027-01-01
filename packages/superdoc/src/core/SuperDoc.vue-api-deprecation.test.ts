/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createPinia, getActivePinia } from 'pinia';
import { h, reactive } from 'vue';
import type { Config } from './types/index.js';
import type { ToolbarItem } from '../internal/toolbar/built-in/use-toolbar-item.js';

vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: () => Promise.resolve(),
}));

const { SuperDoc } = await import('./SuperDoc.js');

type SuperDocInstance = InstanceType<typeof SuperDoc>;

const PINIA = '`superdoc.pinia` is deprecated';
const DEVTOOLS = 'The `disablePiniaDevtools` option is deprecated';
const OPTION_ICON = 'A custom toolbar dropdown option `icon` that is a Vue VNode or a function is deprecated';
const RENDER_ROW = "A custom toolbar dropdown row with `type: 'render'` is deprecated";
const GUIDE = 'See https://docs.superdoc.dev/editor/dialogs-and-surfaces#other-vue-and-pinia-apis';

const blankDocx = () =>
  new File(
    [readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../shared/common/data/blank.docx'))],
    'blank.docx',
    { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  );

const instances: SuperDocInstance[] = [];

function mount(config: Omit<Config, 'selector'> = {}): SuperDocInstance {
  const selector = document.createElement('div');
  document.body.append(selector);
  const instance = new SuperDoc({ selector, document: blankDocx(), telemetry: { enabled: false }, ...config });
  instances.push(instance);
  return instance;
}

const internalPinia = (superdoc: SuperDocInstance) => superdoc['vuePinia'];

async function ready(superdoc: SuperDocInstance): Promise<void> {
  await vi.waitFor(() => expect(internalPinia(superdoc)).toBeDefined());
}

function toolbarConfig(options: readonly Record<string, unknown>[]): Omit<Config, 'selector'> {
  const toolbar = document.createElement('div');
  toolbar.id = `toolbar-${instances.length}`;
  document.body.append(toolbar);
  return {
    toolbar,
    modules: {
      toolbar: {
        customButtons: [{ type: 'dropdown', name: 'stamp', label: 'Stamp', options }],
      },
    },
  } as Omit<Config, 'selector'>;
}

let warn: ReturnType<typeof vi.spyOn>;
let originalMatchMedia: PropertyDescriptor | undefined;

const warningsContaining = (text: string): string[] =>
  warn.mock.calls
    .map(([message]: unknown[]) => message)
    .filter((message: unknown): message is string => typeof message === 'string' && message.includes(text));

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const matchMedia = vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  vi.stubGlobal('matchMedia', matchMedia);
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: matchMedia });
});

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
  warn.mockRestore();
  vi.unstubAllGlobals();
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  else Reflect.deleteProperty(window, 'matchMedia');
});

describe('superdoc.pinia deprecation', () => {
  it('returns the SuperDoc Pinia and warns once per instance when an application reads it', async () => {
    const first = mount();
    await ready(first);

    expect(first.pinia).toBe(internalPinia(first));
    expect(first.pinia).toBe(getActivePinia());
    expect(warningsContaining(PINIA)).toEqual([
      `[SuperDoc] \`superdoc.pinia\` is deprecated and will be removed in v3. It has no replacement: read and observe state through \`superdoc.ui\` instead. ${GUIDE}`,
    ]);

    const second = mount();
    await ready(second);
    void second.pinia;
    expect(warningsContaining(PINIA)).toHaveLength(2);
  });

  it('still reads through a Vue reactive proxy, as the plain field did', async () => {
    const superdoc = mount();
    await ready(superdoc);

    expect(reactive(superdoc).pinia).toBe(internalPinia(superdoc));
    expect(warningsContaining(PINIA)).toHaveLength(1);
  });

  it('still accepts an assignment, with the same warning', async () => {
    const superdoc = mount();
    await ready(superdoc);
    const replacement = createPinia();

    superdoc.pinia = replacement;

    expect(internalPinia(superdoc)).toBe(replacement);
    expect(warningsContaining(PINIA)).toHaveLength(1);
  });

  it('reads and assigns on an object that borrows the SuperDoc prototype, without throwing', () => {
    const pinia = createPinia();
    const borrowed = Object.assign(Object.create(SuperDoc.prototype) as SuperDocInstance, { pinia });

    expect(borrowed.pinia).toBe(pinia);
    expect(internalPinia(borrowed)).toBe(pinia);
  });

  it('does not warn while SuperDoc starts, mounts the comments list, and is destroyed', async () => {
    const superdoc = mount({ modules: { comments: {} } });
    await ready(superdoc);
    const element = document.createElement('div');
    document.body.append(element);

    expect(superdoc.addCommentsList(element)).toBe(true);
    expect(superdoc['commentsList']?.app?.config.globalProperties.$pinia).toBe(internalPinia(superdoc));
    superdoc.removeCommentsList();
    superdoc.destroy();

    expect(internalPinia(superdoc)).toBeUndefined();
    expect(warningsContaining(PINIA)).toHaveLength(0);
  });
});

describe('disablePiniaDevtools deprecation', () => {
  it('warns once per instance when an application passes the option, whatever its value', () => {
    mount({ disablePiniaDevtools: true });
    mount({ disablePiniaDevtools: false });

    expect(warningsContaining(DEVTOOLS)).toEqual([
      `[SuperDoc] The \`disablePiniaDevtools\` option is deprecated and will be removed in v3. It does nothing now that SuperDoc no longer ships Pinia or Vue devtools, so remove it. ${GUIDE}`,
      `[SuperDoc] The \`disablePiniaDevtools\` option is deprecated and will be removed in v3. It does nothing now that SuperDoc no longer ships Pinia or Vue devtools, so remove it. ${GUIDE}`,
    ]);
  });

  it('does not warn when the option is absent', () => {
    mount();

    expect(warningsContaining(DEVTOOLS)).toHaveLength(0);
  });
});

describe('custom toolbar dropdown Vue rows', () => {
  it('warns once per instance for VNode and function option icons, and still renders the dropdown', async () => {
    const superdoc = mount(
      toolbarConfig([
        { label: 'Approved', key: 'approved', icon: h('svg', { 'data-test': 'vnode-icon' }) },
        { label: 'Draft', key: 'draft', icon: () => h('svg') },
      ]),
    );
    await ready(superdoc);

    expect(warningsContaining(OPTION_ICON)).toEqual([
      `[SuperDoc] A custom toolbar dropdown option \`icon\` that is a Vue VNode or a function is deprecated and will be removed in v3. Use \`ui.toolbar.customItems\` and pass SVG markup as each option \`icon\` instead. ${GUIDE}`,
    ]);
    const stamp = superdoc.toolbar?.getToolbarItemByName?.('stamp') as ToolbarItem | undefined;
    expect(stamp?.nestedOptions.value.map((option) => option.key)).toEqual(['approved', 'draft']);
  });

  it('warns once for a render row', async () => {
    const superdoc = mount(
      toolbarConfig([
        { type: 'render', render: () => h('div') },
        { type: 'render', render: () => h('div') },
      ]),
    );
    await ready(superdoc);

    expect(warningsContaining(RENDER_ROW)).toHaveLength(1);
    expect(warningsContaining(RENDER_ROW)[0]).toContain('`superdoc.ui`');
  });

  it('does not warn for SVG markup icons or the built-in toolbar', async () => {
    const withMarkup = mount(toolbarConfig([{ label: 'Approved', key: 'approved', icon: '<svg></svg>' }]));
    const builtIn = mount(toolbarConfig([]));
    await ready(withMarkup);
    await ready(builtIn);

    expect(withMarkup.toolbar).toBeTruthy();
    expect(builtIn.toolbar).toBeTruthy();
    expect(warningsContaining(OPTION_ICON)).toHaveLength(0);
    expect(warningsContaining(RENDER_ROW)).toHaveLength(0);
  });
});
