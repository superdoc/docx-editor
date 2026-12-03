import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { defineComponent, h, shallowRef, Teleport } from 'vue';
import { mount } from '@vue/test-utils';
import {
  PORTAL_TARGET_KEY,
  THEME_SCOPE_CLASS,
  createThemeScope,
  normalizeThemeScopeConfig,
  usePortalTarget,
  type PortalTarget,
} from './theme-scope.js';

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('normalizeThemeScopeConfig', () => {
  it('accepts a class name or a config object', () => {
    expect(normalizeThemeScopeConfig(' sd-theme-word ')).toEqual({ className: 'sd-theme-word' });
    const target = document.createElement('div');
    expect(normalizeThemeScopeConfig({ className: 'sd-theme-a', portalTarget: target })).toEqual({
      className: 'sd-theme-a',
      portalTarget: target,
    });
  });

  it('treats a missing theme as no scope', () => {
    expect(normalizeThemeScopeConfig(undefined)).toBeNull();
    expect(normalizeThemeScopeConfig(null)).toBeNull();
  });

  it.each([[''], ['two classes'], [{}], [{ className: 3 }], [42]])('warns and ignores %j', (theme) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(normalizeThemeScopeConfig(theme)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('createThemeScope', () => {
  it('creates a layout-neutral portal root under body carrying the scope and theme classes', () => {
    const scope = createThemeScope({ className: 'sd-theme-a' });
    expect(scope.portalRoot.parentElement).toBe(document.body);
    expect(scope.portalRoot.style.display).toBe('contents');
    expect([...scope.portalRoot.classList]).toEqual([THEME_SCOPE_CLASS, 'sd-theme-a']);
  });

  it('places the portal root in a host-supplied target, by element or selector', () => {
    const host = document.createElement('section');
    host.id = 'portal-host';
    document.body.append(host);
    expect(createThemeScope({ className: 'sd-theme-a', portalTarget: host }).portalRoot.parentElement).toBe(host);
    expect(createThemeScope({ className: 'sd-theme-b', portalTarget: '#portal-host' }).portalRoot.parentElement).toBe(
      host,
    );
  });

  it('falls back to body and warns when the selector matches nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createThemeScope({ className: 'sd-theme-a', portalTarget: '#missing' }).portalRoot.parentElement).toBe(
      document.body,
    );
    expect(warn).toHaveBeenCalledOnce();
  });

  it('adds its classes to attached elements and removes only the ones it added', () => {
    const toolbar = document.createElement('div');
    toolbar.className = 'host-toolbar sd-theme-a';
    const scope = createThemeScope({ className: 'sd-theme-a' });
    scope.attach(toolbar);
    expect([...toolbar.classList]).toEqual(['host-toolbar', 'sd-theme-a', THEME_SCOPE_CLASS]);
    scope.detach(toolbar);
    expect([...toolbar.classList]).toEqual(['host-toolbar', 'sd-theme-a']);
  });

  it('swaps only the theme class it owns when the class changes, on attached elements and the portal root', () => {
    const toolbar = document.createElement('div');
    toolbar.className = 'sd-theme-b';
    const editor = document.createElement('div');
    const scope = createThemeScope({ className: 'sd-theme-a', portalTarget: '#none' });
    scope.attach(toolbar);
    scope.attach(editor);
    scope.setClassName('sd-theme-b');
    expect(scope.className).toBe('sd-theme-b');
    expect([...editor.classList]).toEqual([THEME_SCOPE_CLASS, 'sd-theme-b']);
    expect([...scope.portalRoot.classList]).toEqual([THEME_SCOPE_CLASS, 'sd-theme-b']);
    scope.setClassName('sd-theme-c');
    expect([...toolbar.classList]).toEqual(['sd-theme-b', THEME_SCOPE_CLASS, 'sd-theme-c']);
    scope.destroy();
    expect([...toolbar.classList]).toEqual(['sd-theme-b']);
    expect(editor.className).toBe('');
  });

  it('reports whether its portal root still sits in the element the target resolves to', () => {
    const host = document.body.appendChild(document.createElement('section'));
    host.id = 'portal-host';
    const scope = createThemeScope({ className: 'sd-theme-a', portalTarget: '#portal-host' });
    expect(scope.isPlacedIn('#portal-host')).toBe(true);
    expect(scope.isPlacedIn(undefined)).toBe(false);
    host.remove();
    expect(scope.isPlacedIn('#portal-host')).toBe(false);
    expect(createThemeScope({ className: 'sd-theme-b' }).isPlacedIn(undefined)).toBe(true);
  });

  it('counts a selector that matches nothing as placed in its body fallback', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const scope = createThemeScope({ className: 'sd-theme-a', portalTarget: '#missing' });
    expect(scope.portalRoot.parentElement).toBe(document.body);
    expect(scope.isPlacedIn('#missing')).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('ignores missing elements', () => {
    const scope = createThemeScope({ className: 'sd-theme-a' });
    expect(() => {
      scope.attach(null);
      scope.detach(undefined);
    }).not.toThrow();
  });

  it('cleans up attached elements and the portal root on destroy', () => {
    const editor = document.createElement('div');
    const scope = createThemeScope({ className: 'sd-theme-a' });
    scope.attach(editor);
    scope.destroy();
    expect(editor.className).toBe('');
    expect(scope.portalRoot.isConnected).toBe(false);
  });
});

describe('usePortalTarget', () => {
  const Floating = defineComponent({
    setup() {
      const target = usePortalTarget();
      return () => h(Teleport, { to: target.value }, [h('div', { class: 'floating' })]);
    },
  });

  it('teleports to body by default', () => {
    const wrapper = mount(Floating, { attachTo: document.body });
    expect(document.querySelector('.floating')?.parentElement).toBe(document.body);
    wrapper.unmount();
  });

  it('follows the provided portal target, including later switches', async () => {
    const scope = createThemeScope({ className: 'sd-theme-a' });
    const target = shallowRef<PortalTarget>(scope.portalRoot);
    const wrapper = mount(Floating, { attachTo: document.body, global: { provide: { [PORTAL_TARGET_KEY]: target } } });
    expect(document.querySelector('.floating')?.parentElement).toBe(scope.portalRoot);
    const next = createThemeScope({ className: 'sd-theme-b' });
    target.value = next.portalRoot;
    await wrapper.vm.$nextTick();
    expect(document.querySelector('.floating')?.parentElement).toBe(next.portalRoot);
    wrapper.unmount();
  });
});
