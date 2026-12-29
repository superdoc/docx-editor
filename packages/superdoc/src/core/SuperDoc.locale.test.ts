/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Config } from './types/index.js';

vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: () => Promise.resolve(),
}));

const { SuperDoc } = await import('./SuperDoc.js');

const instances: InstanceType<typeof SuperDoc>[] = [];
let originalMatchMedia: PropertyDescriptor | undefined;

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  else Reflect.deleteProperty(window, 'matchMedia');
  vi.unstubAllGlobals();
});

async function mount(config: Omit<Config, 'selector' | 'ui'> = {}) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const matchMedia = (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
  originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  vi.stubGlobal('matchMedia', matchMedia);
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: matchMedia });
  const selector = document.createElement('div');
  const container = document.createElement('div');
  document.body.append(container, selector);
  const document_ = new File([new Uint8Array([0])], 'document.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const instance = new SuperDoc({
    selector,
    document: document_,
    telemetry: { enabled: false },
    ...config,
    ui: { toolbar: { container } },
  });
  instances.push(instance);
  await vi.waitFor(() => expect(container.querySelector('[role="toolbar"]')).not.toBeNull());
  return { selector, toolbar: container.querySelector('[role="toolbar"]') };
}

function accessibleNames(toolbar: Element | null): Array<string | null> {
  return [...(toolbar?.querySelectorAll('[aria-label]') ?? [])].map((element) => element.getAttribute('aria-label'));
}

describe('SuperDoc locale', () => {
  it('leaves lang unset and the toolbar in English with no locale', async () => {
    const { selector, toolbar } = await mount();
    expect(selector.firstElementChild?.hasAttribute('lang')).toBe(false);
    expect(toolbar?.hasAttribute('lang')).toBe(false);
    expect(toolbar?.getAttribute('aria-label')).toBe('Toolbar');
    expect(accessibleNames(toolbar)).toEqual(['Undo', 'Ruler', 'Overflow items', 'Search', 'Document mode']);
  });

  it('sets the resolved locale as lang on the toolbar, not on the document, and translates the toolbar', async () => {
    const { selector, toolbar } = await mount({ locale: ['fr-CA', 'pt-PT'] });
    expect(selector.querySelector('[lang]')).toBeNull();
    expect(toolbar?.getAttribute('lang')).toBe('pt-BR');
    expect(toolbar?.getAttribute('aria-label')).toBe('Barra de ferramentas');
    expect(accessibleNames(toolbar)).toEqual(['Desfazer', 'Régua', 'Mais itens', 'Localizar', 'Modo do documento']);
  });

  it('applies the translations for the resolved language to the toolbar', async () => {
    const { toolbar } = await mount({
      locale: 'pt-BR',
      translations: { en: { 'toolbar.search': 'Find text' }, 'pt-BR': { 'toolbar.search': 'Buscar no documento' } },
    });
    expect(accessibleNames(toolbar)).toEqual([
      'Desfazer',
      'Régua',
      'Mais itens',
      'Buscar no documento',
      'Modo do documento',
    ]);
  });

  it('applies the en translations with no locale', async () => {
    const { toolbar } = await mount({
      translations: { en: { 'toolbar.search': 'Find text' }, 'pt-BR': { 'toolbar.search': 'Buscar no documento' } },
    });
    expect(toolbar?.hasAttribute('lang')).toBe(false);
    expect(accessibleNames(toolbar)).toEqual(['Undo', 'Ruler', 'Overflow items', 'Find text', 'Document mode']);
  });

  it('shows an app-supplied language, declares its tag, and does not call the entry ignored', async () => {
    const { toolbar } = await mount({ locale: 'fr', translations: { fr: { 'toolbar.search': 'Rechercher' } } });
    const warnings = vi.mocked(console.warn).mock.calls.map(([message]) => String(message));
    expect(toolbar?.getAttribute('lang')).toBe('fr');
    expect(accessibleNames(toolbar)).toEqual(['Undo', 'Ruler', 'Overflow items', 'Rechercher', 'Document mode']);
    expect(warnings.filter((message) => message.includes('Ignoring translations'))).toEqual([]);
    await vi.waitFor(() =>
      expect(vi.mocked(console.warn).mock.calls.map(([message]) => String(message))).toContainEqual(
        expect.stringContaining('translations["fr"] has no text for'),
      ),
    );
  });

  it('keeps English for a language with neither a pack nor an entry', async () => {
    const { toolbar } = await mount({ locale: 'fr' });
    expect(toolbar?.getAttribute('lang')).toBe('en');
    expect(toolbar?.getAttribute('aria-label')).toBe('Toolbar');
  });

  it('keeps the locale out of the user and the awareness identity', async () => {
    await mount({ locale: 'pt-BR', user: { name: 'Ada', email: 'ada@example.test' } });
    const [instance] = instances;
    expect(Object.keys(instance?.config.user ?? {})).not.toContain('locale');
  });
});
