/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick } from 'vue';

vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: () => Promise.resolve(),
}));

vi.mock('../SuperDoc.vue', async () => {
  const { defineComponent, h, Teleport } = await import('vue');
  const { usePortalTarget } = await import('./theme/theme-scope.js');
  const { useUiFontFamily } = await import('../composables/useUiFontFamily.js');
  return {
    default: defineComponent({
      setup() {
        const portalTarget = usePortalTarget();
        const { uiFontFamily } = useUiFontFamily();
        return () =>
          h('div', { class: 'superdoc' }, [
            h(Teleport, { to: portalTarget.value }, [
              h('div', { class: 'probe-surface', 'data-font': uiFontFamily }, [h('input', { class: 'probe-input' })]),
            ]),
          ]);
      },
    }),
  };
});

const { SuperDoc } = await import('./SuperDoc.js');

const instances: InstanceType<typeof SuperDoc>[] = [];

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
  document.documentElement.className = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
const systemScheme = { dark: false, listeners: new Set<() => void>() };

function stubMatchMedia() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === '(prefers-color-scheme: dark)' && systemScheme.dark;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => {
      if (query === '(prefers-color-scheme: dark)') systemScheme.listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => systemScheme.listeners.delete(listener),
  }));
  window.matchMedia = globalThis.matchMedia;
}

function setSystemDark(dark: boolean) {
  systemScheme.dark = dark;
  for (const listener of systemScheme.listeners) listener();
}

afterEach(() => {
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  else Reflect.deleteProperty(window, 'matchMedia');
  systemScheme.dark = false;
  systemScheme.listeners.clear();
});

async function mount({ ui, ...config }: Record<string, unknown> & { ui?: Record<string, unknown> } = {}) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  stubMatchMedia();
  const selector = document.createElement('div');
  const toolbar = document.createElement('div');
  document.body.append(toolbar, selector);
  const instance = new SuperDoc({
    selector,
    document: new File([new Uint8Array([0])], 'document.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
    telemetry: { enabled: false },
    ...config,
    ui: { ...ui, toolbar: { container: toolbar } },
  });
  instances.push(instance);
  await vi.waitFor(() => expect(selector.querySelector('.superdoc')).not.toBeNull());
  await vi.waitFor(() => expect(toolbar.querySelector('[role="toolbar"]')).not.toBeNull());
  const surface = () => document.querySelector<HTMLElement>('.probe-surface');
  return { instance, selector, toolbar, surface, mountWrapper: () => selector.firstElementChild as HTMLElement };
}

describe('instance theme', () => {
  it('leaves every element and the portal target as in 2.x when no theme is set', async () => {
    const { selector, toolbar, surface, mountWrapper } = await mount();
    expect(mountWrapper().className).toBe('');
    expect(toolbar.className).toBe('');
    expect(surface()?.parentElement).toBe(document.body);
    expect(selector.querySelector('.sd-theme-scope')).toBeNull();
    expect(document.documentElement.className).toBe('');
  });

  it('applies the theme to the Editor, its external toolbar and a portal root that receives its surfaces', async () => {
    const { toolbar, surface, mountWrapper } = await mount({ theme: 'sd-theme-a' });
    for (const element of [mountWrapper(), toolbar, surface()?.parentElement]) {
      expect(element?.classList.contains('sd-theme-scope')).toBe(true);
      expect(element?.classList.contains('sd-theme-a')).toBe(true);
    }
    expect(surface()?.parentElement?.parentElement).toBe(document.body);
    expect(document.documentElement.className).toBe('');
  });

  it('keeps two instances on separate themes and portal roots', async () => {
    const a = await mount({ theme: 'sd-theme-a' });
    const b = await mount({ theme: 'sd-theme-b' });
    const [surfaceA, surfaceB] = document.querySelectorAll('.probe-surface');
    expect(surfaceA.parentElement?.classList.contains('sd-theme-a')).toBe(true);
    expect(surfaceB.parentElement?.classList.contains('sd-theme-b')).toBe(true);
    expect(a.toolbar.classList.contains('sd-theme-b')).toBe(false);
    expect(b.mountWrapper().classList.contains('sd-theme-a')).toBe(false);
  });

  it('mounts surfaces in a host-supplied portal target', async () => {
    const portal = document.createElement('section');
    portal.id = 'app-portals';
    document.body.append(portal);
    const { surface } = await mount({ theme: { className: 'sd-theme-a', portalTarget: '#app-portals' } });
    expect(surface()?.parentElement?.parentElement).toBe(portal);
  });

  it('switches the theme live and removes it with null', async () => {
    const { instance, toolbar, surface, mountWrapper } = await mount({ theme: 'sd-theme-a' });
    instance.setTheme('sd-theme-b');
    await nextTick();
    for (const element of [mountWrapper(), toolbar, surface()?.parentElement]) {
      expect(element?.classList.contains('sd-theme-b')).toBe(true);
      expect(element?.classList.contains('sd-theme-a')).toBe(false);
    }
    expect(document.querySelectorAll('.sd-theme-a')).toHaveLength(0);

    instance.setTheme(null);
    await nextTick();
    expect(mountWrapper().className).toBe('');
    expect(toolbar.className).toBe('');
    expect(surface()?.parentElement).toBe(document.body);
    expect(document.querySelectorAll('.sd-theme-scope')).toHaveLength(0);
  });

  it('applies a theme set right after construction, before the instance mounts', async () => {
    const selector = document.createElement('div');
    const toolbar = document.createElement('div');
    document.body.append(toolbar, selector);
    stubMatchMedia();
    const instance = new SuperDoc({
      selector,
      document: new File([new Uint8Array([0])], 'document.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      telemetry: { enabled: false },
      ui: { toolbar: { container: toolbar } },
    });
    instances.push(instance);
    instance.setTheme('sd-theme-b');
    expect(instance.config.theme).toBe('sd-theme-b');
    await vi.waitFor(() => expect(toolbar.querySelector('[role="toolbar"]')).not.toBeNull());
    expect(toolbar.classList.contains('sd-theme-b')).toBe(true);
    expect((selector.firstElementChild as HTMLElement).classList.contains('sd-theme-b')).toBe(true);
    expect(document.querySelector('.probe-surface')?.parentElement?.classList.contains('sd-theme-b')).toBe(true);
  });

  it('keeps config.theme in step with setTheme', async () => {
    const { instance } = await mount({ theme: 'sd-theme-a' });
    instance.setTheme('sd-theme-b');
    expect(instance.config.theme).toBe('sd-theme-b');
    instance.setTheme(null);
    expect(instance.config.theme).toBeUndefined();
  });

  it('creates no portal root when setTheme is called after destroy', async () => {
    const { instance } = await mount();
    instance.destroy();
    instance.setTheme('sd-theme-a');
    expect(document.querySelectorAll('.sd-theme-scope')).toHaveLength(0);
  });

  it('keeps focus in an open surface when only the theme class changes', async () => {
    const { instance, surface } = await mount({ theme: 'sd-theme-a' });
    const root = surface()?.parentElement;
    const input = document.querySelector<HTMLInputElement>('.probe-input');
    input?.focus();
    instance.setTheme('sd-theme-b');
    await nextTick();
    expect(surface()?.parentElement).toBe(root);
    expect(root?.classList.contains('sd-theme-b')).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it('moves surfaces and restores focus when the portal target changes', async () => {
    const portal = document.body.appendChild(document.createElement('section'));
    const { instance, surface } = await mount({ theme: 'sd-theme-a' });
    const input = document.querySelector<HTMLInputElement>('.probe-input');
    input?.focus();
    instance.setTheme({ className: 'sd-theme-a', portalTarget: portal });
    await nextTick();
    await nextTick();
    expect(surface()?.parentElement?.parentElement).toBe(portal);
    expect(document.activeElement).toBe(input);
    expect(document.querySelectorAll('.sd-theme-scope')).toHaveLength(3);
  });

  it('places surfaces in the new element when a selector portal host was replaced', async () => {
    const first = document.body.appendChild(document.createElement('section'));
    first.id = 'app-portals';
    const { instance, surface } = await mount({ theme: { className: 'sd-theme-a', portalTarget: '#app-portals' } });
    first.remove();
    const second = document.body.appendChild(document.createElement('section'));
    second.id = 'app-portals';
    instance.setTheme({ className: 'sd-theme-b', portalTarget: '#app-portals' });
    await nextTick();
    expect(surface()?.parentElement?.parentElement).toBe(second);
    expect(surface()?.parentElement?.classList.contains('sd-theme-b')).toBe(true);
  });

  it('reuses the body fallback root for class switches when the selector matches nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { instance, surface } = await mount({ theme: { className: 'sd-theme-a', portalTarget: '#missing-portals' } });
    const root = surface()?.parentElement;
    instance.setTheme({ className: 'sd-theme-b', portalTarget: '#missing-portals' });
    instance.setTheme({ className: 'sd-theme-c', portalTarget: '#missing-portals' });
    await nextTick();
    expect(surface()?.parentElement).toBe(root);
    expect(root?.classList.contains('sd-theme-c')).toBe(true);
    expect(warn.mock.calls.filter(([message]) => String(message).includes('did not match'))).toHaveLength(1);
  });

  it('leaves a focus change the host makes during a portal move alone', async () => {
    const portal = document.body.appendChild(document.createElement('section'));
    const hostControl = document.body.appendChild(document.createElement('button'));
    const { instance } = await mount({ theme: 'sd-theme-a' });
    document.querySelector<HTMLInputElement>('.probe-input')?.focus();
    instance.setTheme({ className: 'sd-theme-a', portalTarget: portal });
    hostControl.focus();
    await nextTick();
    await nextTick();
    expect(document.activeElement).toBe(hostControl);
  });

  it('removes its classes and portal root on destroy', async () => {
    const { instance, toolbar } = await mount({ theme: 'sd-theme-a' });
    instance.destroy();
    expect(toolbar.className).toBe('');
    expect(document.querySelectorAll('.sd-theme-scope')).toHaveLength(0);
  });
});

describe('instance appearance', () => {
  const themed = (env: Awaited<ReturnType<typeof mount>>) => [
    env.mountWrapper(),
    env.toolbar,
    env.surface()?.parentElement,
  ];

  it('applies the dark preset to the Editor, its toolbar and its surfaces without touching <html>', async () => {
    const env = await mount({ appearance: 'dark' });
    for (const element of themed(env)) {
      expect(element?.classList.contains('sd-theme-scope')).toBe(true);
      expect(element?.classList.contains('sd-theme-dark')).toBe(true);
    }
    expect(document.documentElement.className).toBe('');
  });

  it('marks a light appearance so it can pin the light color scheme', async () => {
    const env = await mount({ appearance: 'light' });
    for (const element of themed(env)) {
      expect(element?.classList.contains('sd-appearance-light')).toBe(true);
      expect(element?.classList.contains('sd-theme-dark')).toBe(false);
    }
  });

  it('combines with an instance theme, keeping both classes on the same elements', async () => {
    const env = await mount({ theme: 'sd-theme-a', appearance: 'dark' });
    for (const element of themed(env)) {
      expect([...(element?.classList ?? [])]).toEqual(['sd-theme-scope', 'sd-theme-a', 'sd-theme-dark']);
    }
    env.instance.setTheme(null);
    await nextTick();
    for (const element of themed(env)) {
      expect([...(element?.classList ?? [])]).toEqual(['sd-theme-scope', 'sd-theme-dark']);
    }
  });

  it('follows the operating system live with system, and stops listening when switched away', async () => {
    systemScheme.dark = true;
    const env = await mount({ appearance: 'system' });
    expect(env.mountWrapper().classList.contains('sd-theme-dark')).toBe(true);
    setSystemDark(false);
    for (const element of themed(env)) {
      expect(element?.classList.contains('sd-theme-dark')).toBe(false);
      expect(element?.classList.contains('sd-appearance-light')).toBe(true);
    }
    setSystemDark(true);
    expect(env.toolbar.classList.contains('sd-theme-dark')).toBe(true);

    env.instance.setAppearance('light');
    expect(systemScheme.listeners.size).toBe(0);
    setSystemDark(true);
    expect(env.toolbar.classList.contains('sd-theme-dark')).toBe(false);
  });

  it('switches live and restores the 2.x elements and portal target with null', async () => {
    const env = await mount();
    env.instance.setAppearance('dark');
    await nextTick();
    expect(env.instance.config.appearance).toBe('dark');
    for (const element of themed(env)) expect(element?.classList.contains('sd-theme-dark')).toBe(true);

    env.instance.setAppearance(null);
    await nextTick();
    expect(env.instance.config.appearance).toBeUndefined();
    expect(env.mountWrapper().className).toBe('');
    expect(env.toolbar.className).toBe('');
    expect(env.surface()?.parentElement).toBe(document.body);
    expect(document.querySelectorAll('.sd-theme-scope')).toHaveLength(0);
  });

  it('keeps focus in an open surface when the first appearance moves it from body into a portal root', async () => {
    const env = await mount();
    const input = document.querySelector<HTMLInputElement>('.probe-input');
    input?.focus();
    expect(env.surface()?.parentElement).toBe(document.body);
    env.instance.setAppearance('dark');
    await nextTick();
    await nextTick();
    expect(env.surface()?.parentElement?.classList.contains('sd-theme-dark')).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it('leaves a host control blurred when the first appearance moves surfaces', async () => {
    const env = await mount();
    const hostInput = document.body.appendChild(document.createElement('input'));
    hostInput.focus();
    env.instance.setAppearance('dark');
    hostInput.blur();
    await nextTick();
    await nextTick();
    expect(env.surface()?.parentElement?.classList.contains('sd-theme-dark')).toBe(true);
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps focus in an open surface when the appearance changes', async () => {
    const env = await mount({ theme: 'sd-theme-a', appearance: 'light' });
    const root = env.surface()?.parentElement;
    const input = document.querySelector<HTMLInputElement>('.probe-input');
    input?.focus();
    env.instance.setAppearance('dark');
    await nextTick();
    expect(env.surface()?.parentElement).toBe(root);
    expect(document.activeElement).toBe(input);
  });

  it('warns and keeps the default look for an unknown appearance', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const env = await mount({ appearance: 'auto' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('appearance must be'));
    expect(env.mountWrapper().className).toBe('');
    expect(document.querySelectorAll('.sd-theme-scope')).toHaveLength(0);
  });

  it('warns once per change for an unknown appearance next to an instance theme', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const env = await mount({ theme: 'sd-theme-a', appearance: 'auto' });
    const appearanceWarnings = () =>
      warn.mock.calls.filter(([message]) => String(message).includes('appearance must be'));
    expect(appearanceWarnings()).toHaveLength(1);
    env.instance.setTheme('sd-theme-b');
    expect(appearanceWarnings()).toHaveLength(2);
  });

  it('applies the appearance to an external ruler container, given by element or selector', async () => {
    const ruler = document.body.appendChild(document.createElement('div'));
    ruler.id = 'host-ruler';
    const env = await mount({ appearance: 'dark', ui: { ruler: { container: '#host-ruler' } } });
    expect([...ruler.classList]).toEqual(['sd-theme-scope', 'sd-theme-dark']);
    env.instance.setAppearance(null);
    await nextTick();
    expect(ruler.className).toBe('');
  });

  it('stops following the operating system on destroy', async () => {
    const env = await mount({ appearance: 'system' });
    env.instance.destroy();
    expect(systemScheme.listeners.size).toBe(0);
    expect(env.toolbar.className).toBe('');
  });
});

describe('UI font', () => {
  it('lets CSS choose the UI font when uiDisplayFallbackFont is not configured', async () => {
    const { toolbar, surface, mountWrapper } = await mount();
    expect(toolbar.style.getPropertyValue('--sd-ui-font-family')).toBe('');
    expect(mountWrapper().querySelector<HTMLElement>('.superdoc')?.style.getPropertyValue('--sd-ui-font-family')).toBe(
      '',
    );
    expect(surface()?.dataset.font).toBe('var(--sd-ui-font-family, Arial, Helvetica, sans-serif)');
  });

  it('keeps an explicit uiDisplayFallbackFont ahead of the theme', async () => {
    const { instance, toolbar, surface } = await mount({ uiDisplayFallbackFont: ' Inter, sans-serif ' });
    expect(toolbar.style.getPropertyValue('--sd-ui-font-family')).toBe('Inter, sans-serif');
    expect(surface()?.dataset.font).toBe('Inter, sans-serif');
    expect(instance.config.uiDisplayFallbackFont).toBe(' Inter, sans-serif ');
  });

  it('still reports the default font in config when none was configured', async () => {
    const { instance } = await mount();
    expect(instance.config.uiDisplayFallbackFont).toBe('Arial, Helvetica, sans-serif');
  });
});
