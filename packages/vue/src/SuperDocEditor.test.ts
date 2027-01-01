import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createApp, defineComponent, h, nextTick, reactive, shallowRef } from 'vue';
import type { App } from 'vue';

import { SuperDocEditor } from './SuperDocEditor';
import type { SuperDocEditorExpose, SuperDocEditorUIBinding } from './types';
import { SuperDoc as MockSuperDoc } from 'superdoc';

type MockInstance = InstanceType<typeof MockSuperDoc> & {
  config: Record<string, unknown>;
  destroyed: boolean;
  emit: (event: string, payload: unknown) => void;
};

const apps: App[] = [];

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
  (MockSuperDoc as unknown as { instances: unknown[] }).instances.length = 0;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function instances(): MockInstance[] {
  return (MockSuperDoc as unknown as { instances: MockInstance[] }).instances;
}

function lastInstance(): MockInstance {
  const all = instances();
  expect(all.length).toBeGreaterThan(0);
  return all[all.length - 1];
}

function createUiBindingMock() {
  const setSuperDoc = vi.fn();
  const clearSuperDoc = vi.fn(() => true);
  const binding = {
    ui: shallowRef(null),
    host: shallowRef(null),
    setSuperDoc,
    clearSuperDoc,
  } as unknown as SuperDocEditorUIBinding;
  return { binding, setSuperDoc, clearSuperDoc };
}

function mount(initialProps: Record<string, unknown> = {}, options: { slots?: Record<string, () => unknown> } = {}) {
  const props = reactive({ ...initialProps });
  let exposed: SuperDocEditorExpose | null = null;
  const app = createApp(
    defineComponent({
      setup() {
        return () =>
          h(
            SuperDocEditor,
            {
              ...props,
              ref: (component: unknown) => {
                exposed = component as SuperDocEditorExpose | null;
              },
            },
            options.slots,
          );
      },
    }),
  );
  const el = document.createElement('div');
  document.body.append(el);
  app.mount(el);
  apps.push(app);
  return {
    el,
    props,
    getExposed: () => exposed,
  };
}

async function settle(): Promise<void> {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
}

describe('SuperDocEditor', () => {
  it('renders the wrapper with toolbar and editor containers and mounts by element', async () => {
    const { el } = mount({ document: 'test.docx' });
    await settle();

    expect(el.querySelector('.superdoc-wrapper')).not.toBeNull();
    expect(el.querySelector('.superdoc-toolbar-container')).not.toBeNull();
    expect(el.querySelector('.superdoc-editor-container')).not.toBeNull();

    const instance = lastInstance();
    expect(instance.config.selector).toBe(el.querySelector('.superdoc-editor-container'));
    expect(instance.config.toolbar).toBe(el.querySelector('.superdoc-toolbar-container'));
  });

  it('omits the toolbar container when ui.toolbar is false', async () => {
    const { el } = mount({ document: 'test.docx', ui: { toolbar: false } });
    await settle();

    expect(el.querySelector('.superdoc-toolbar-container')).toBeNull();
    expect(lastInstance().config.toolbar).toBeUndefined();
  });

  it('shows the loading slot until ready, then reveals the containers', async () => {
    const { el } = mount({ document: 'test.docx' }, { slots: { loading: () => 'Opening document' } });

    expect(el.querySelector('.superdoc-loading-container')?.textContent).toBe('Opening document');

    await settle();
    expect(el.querySelector('.superdoc-loading-container')).toBeNull();
    const editor = el.querySelector('.superdoc-editor-container') as HTMLElement;
    expect(editor.style.display).not.toBe('none');
  });

  it.each([
    ['pt-BR', undefined, 'Não foi possível carregar o editor. Consulte o console para obter detalhes.'],
    ['es', undefined, 'No se pudo cargar el editor. Consulte la consola para obtener más detalles.'],
    [undefined, undefined, 'Failed to load editor. Check console for details.'],
    ['zz', undefined, 'Failed to load editor. Check console for details.'],
    [
      'pt-BR',
      { 'pt-BR': { 'common.editorLoadFailed': 'Não foi possível abrir este editor.' } },
      'Não foi possível abrir este editor.',
    ],
    [undefined, { en: { 'common.editorLoadFailed': '⟦Editor unavailable⟧' } }, '⟦Editor unavailable⟧'],
  ])('localizes pre-instance startup errors for %s with overrides %j', async (locale, translations, expected) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { el, getExposed } = mount({ document: 'not-a-valid-doc', locale, translations });
    await vi.waitFor(() => expect(el.querySelector('.superdoc-error-container')?.textContent).toBe(expected));
    expect(getExposed()?.getInstance()).toBeNull();
  });

  it('shows the fallback while localization is pending, then replaces it', async () => {
    const runtime = await import('superdoc');
    let finish!: (message: string) => void;
    const lookup = vi.spyOn(runtime, 'getSuperDocMessage').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { el } = mount({ document: 'not-a-valid-doc', locale: 'pt-BR' }, { slots: { loading: () => 'Loading' } });
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
    try {
      expect(el.querySelector('.superdoc-error-container')?.textContent).toBe(
        'Failed to load editor. Check console for details.',
      );
      expect(el.querySelector('.superdoc-loading-container')).toBeNull();
    } finally {
      finish('Localized failure');
    }
    await vi.waitFor(() =>
      expect(el.querySelector('.superdoc-error-container')?.textContent).toBe('Localized failure'),
    );
  });

  it('falls back safely when message lookup rejects', async () => {
    const runtime = await import('superdoc');
    vi.spyOn(runtime, 'getSuperDocMessage').mockRejectedValue(new Error('Pack unavailable'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { el } = mount({ document: 'not-a-valid-doc', locale: 'pt-BR' });
    await vi.waitFor(() =>
      expect(el.querySelector('.superdoc-error-container')?.textContent).toBe(
        'Failed to load editor. Check console for details.',
      ),
    );
  });

  it('ignores a stale localized failure after rebuilding a healthy editor', async () => {
    const runtime = await import('superdoc');
    let finish!: (message: string) => void;
    const lookup = vi.spyOn(runtime, 'getSuperDocMessage').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { el, props, getExposed } = mount({ document: 'not-a-valid-doc', locale: 'pt-BR' });
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
    props.document = 'test.docx';
    await settle();
    const current = getExposed()?.getInstance();
    expect(current).not.toBeNull();
    finish('stale failure');
    await settle();
    expect(el.querySelector('.superdoc-error-container')).toBeNull();
    expect(getExposed()?.getInstance()).toBe(current);
  });

  it('keeps the failed mount language while a lookup is pending', async () => {
    const runtime = await import('superdoc');
    const original = runtime.getSuperDocMessage;
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const lookup = vi.spyOn(runtime, 'getSuperDocMessage').mockImplementationOnce(async (key, options) => {
      await gate;
      return original(key, options);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { el, props } = mount({ document: 'not-a-valid-doc', locale: 'pt-BR' });
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
    props.locale = 'es';
    await nextTick();
    finish();
    await vi.waitFor(() =>
      expect(el.querySelector('.superdoc-error-container')?.textContent).toBe(
        'Não foi possível carregar o editor. Consulte o console para obter detalhes.',
      ),
    );
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('renders the error slot with the failure when bootstrap throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { el } = mount(
      { document: 'not-a-valid-doc' },
      { slots: { error: (scope?: unknown) => `failed: ${(scope as { error: Error }).error.message}` } },
    );
    await settle();

    expect(el.querySelector('.superdoc-error-container')?.textContent).toBe('failed: Invalid document');
  });

  it('emits ready and editor-create, and exposes the instance', async () => {
    const ready = vi.fn();
    const editorCreate = vi.fn();
    const { getExposed } = mount({ document: 'test.docx', onReady: ready, 'onEditor-create': editorCreate });

    expect(getExposed()?.getInstance()).toBeNull();

    await settle();
    expect(ready).toHaveBeenCalledTimes(1);
    expect(editorCreate).toHaveBeenCalledTimes(1);
    expect(getExposed()?.getInstance()).toBe(lastInstance() as never);
  });

  it('applies documentMode in place and echoes external changes to v-model', async () => {
    const updateMode = vi.fn();
    const { props } = mount({ document: 'test.docx', 'onUpdate:documentMode': updateMode });
    await settle();

    const instance = lastInstance();
    const setMode = vi.spyOn(instance, 'setDocumentMode');

    props.documentMode = 'viewing';
    await settle();
    expect(setMode).toHaveBeenCalledWith('viewing');
    expect(updateMode).not.toHaveBeenCalled();
    expect(instances()).toHaveLength(1);

    instance.emit('document-mode-change', { documentMode: 'suggesting' });
    expect(updateMode).toHaveBeenCalledWith('suggesting');
  });

  it('queues a documentMode change that lands during initialization', async () => {
    const { props } = mount({ document: 'test.docx' });
    props.documentMode = 'viewing';
    await settle();

    expect(lastInstance().config.documentMode).toBe('viewing');
    expect(instances()).toHaveLength(1);
  });

  it('queues a mode change that lands after construction but before ready', async () => {
    const { props } = mount({ document: 'test.docx', config: { manualReady: true } });
    await settle();
    const instance = lastInstance();
    expect(instance.ready).toBe(false);

    props.documentMode = 'viewing';
    await settle();

    instance.fireReady();
    expect(instance.config.documentMode).toBe('viewing');
    expect(instances()).toHaveLength(1);
  });

  it('drops a queued mode change that the prop reverts before ready', async () => {
    const { props } = mount({ document: 'test.docx', documentMode: 'editing', config: { manualReady: true } });
    await settle();
    const instance = lastInstance();

    props.documentMode = 'viewing';
    await settle();
    props.documentMode = 'editing';
    await settle();

    instance.fireReady();
    await settle();

    expect(instance.config.documentMode).toBe('editing');
  });

  it('emits editor-destroy for wrapper-owned teardowns', async () => {
    const destroyed = vi.fn();
    const { props } = mount({ document: 'first.docx', 'onEditor-destroy': destroyed });
    await settle();

    props.document = 'second.docx';
    await settle();
    expect(destroyed).toHaveBeenCalledTimes(1);

    apps.pop()?.unmount();
    expect(destroyed).toHaveBeenCalledTimes(2);
  });

  it('rebuilds when document changes and destroys the previous instance', async () => {
    const { props } = mount({ document: 'first.docx' });
    await settle();
    const first = lastInstance();

    props.document = 'second.docx';
    await settle();

    expect(first.destroyed).toBe(true);
    expect(instances()).toHaveLength(2);
    expect(lastInstance().config.document).toBe('second.docx');
  });

  it('does not rebuild for a structurally equal inline user object', async () => {
    const { props } = mount({ document: 'test.docx', user: { name: 'Ada', email: 'ada@example.com' } });
    await settle();

    props.user = { name: 'Ada', email: 'ada@example.com' };
    await settle();

    expect(instances()).toHaveLength(1);
  });

  it('still rebuilds when teardown throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const destroyed = vi.fn();
    const { props } = mount({ document: 'first.docx', 'onEditor-destroy': destroyed });
    await settle();
    const first = lastInstance();
    first.destroy = () => {
      throw new Error('provider disconnect failed');
    };

    props.document = 'second.docx';
    await settle();

    expect(instances()).toHaveLength(2);
    expect(lastInstance().config.document).toBe('second.docx');
    expect(destroyed).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('warns when a reactive config is mutated in place', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const config = reactive({ rulers: true });
    mount({ document: 'test.docx', config });
    await settle();
    expect(warn).not.toHaveBeenCalled();

    config.rulers = false;
    await settle();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/applied when the instance is created/);
    warn.mockRestore();
  });

  it('rebuilds when ui identity changes, which is why docs must hoist it', async () => {
    const { props } = mount({ document: 'test.docx', ui: { toolbar: false } });
    await settle();
    expect(instances()).toHaveLength(1);

    props.ui = { toolbar: false };
    await settle();

    expect(instances()).toHaveLength(2);
  });

  it('keeps the live editor when locale or translations change and warns that they apply on the next mount', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const languageWarnings = () =>
      warn.mock.calls.filter(([message]) => String(message).includes('`locale` and `translations`'));
    const { props } = mount({
      document: 'test.docx',
      locale: ['pt-BR', 'en'],
      translations: { 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } },
    });
    await settle();
    expect(lastInstance().config.locale).toEqual(['pt-BR', 'en']);
    expect(lastInstance().config.translations).toEqual({ 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } });

    props.locale = ['pt-BR', 'en'];
    props.translations = { 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } };
    await settle();
    expect(languageWarnings()).toHaveLength(0);

    props.locale = 'en';
    await settle();
    expect(languageWarnings()).toHaveLength(1);

    props.translations = { en: { 'toolbar.bold': 'Strong' } };
    await settle();
    expect(languageWarnings()).toHaveLength(2);
    expect(instances()).toHaveLength(1);
    expect(lastInstance().destroyed).toBe(false);
    expect(lastInstance().config.locale).toEqual(['pt-BR', 'en']);
  });

  it('compares later changes with the language read when the editor was created', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const languageWarnings = () =>
      warn.mock.calls.filter(([message]) => String(message).includes('`locale` and `translations`'));
    const { props } = mount({ document: 'test.docx', locale: 'en' });
    props.locale = 'pt-BR';
    await settle();
    expect(instances()).toHaveLength(1);
    expect(lastInstance().config.locale).toBe('pt-BR');
    expect(languageWarnings()).toHaveLength(0);

    props.locale = 'en';
    await settle();
    expect(languageWarnings()).toHaveLength(1);
    expect(instances()).toHaveLength(1);
    expect(lastInstance().config.locale).toBe('pt-BR');
  });

  it('uses the latest locale and translations on a remount or rebuild, without a language warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { props } = mount({ document: 'test.docx', locale: 'pt-BR' });
    await settle();

    props.locale = 'en';
    props.translations = { en: { 'toolbar.bold': 'Strong' } };
    props.document = 'other.docx';
    await settle();
    expect(instances()).toHaveLength(2);
    expect(lastInstance().config.locale).toBe('en');
    expect(lastInstance().config.translations).toEqual({ en: { 'toolbar.bold': 'Strong' } });

    mount({ document: 'test.docx', locale: 'en', translations: { en: { 'toolbar.bold': 'Strong' } } });
    await settle();
    expect(lastInstance().config.locale).toBe('en');
    expect(warn.mock.calls.filter(([message]) => String(message).includes('`locale` and `translations`'))).toEqual([]);
  });

  it('treats a null document as omitted, the documented initial state', async () => {
    mount({ document: null });
    await settle();

    expect(instances()).toHaveLength(1);
    expect('document' in lastInstance().config).toBe(false);
  });

  it('resolves the parent height on the wrapper in contained mode', async () => {
    const { el } = mount({ document: 'test.docx', contained: true });
    await settle();

    const wrapper = el.querySelector('.superdoc-wrapper') as HTMLElement;
    expect(wrapper.style.display).toBe('flex');
    expect(wrapper.style.height).toBe('100%');
  });

  it('leaves the wrapper height alone when not contained', async () => {
    const { el } = mount({ document: 'test.docx' });
    await settle();

    const wrapper = el.querySelector('.superdoc-wrapper') as HTMLElement;
    expect(wrapper.style.height).toBe('');
  });

  it('rebuilds when a reactive user is mutated in place', async () => {
    const user = reactive({ name: 'Ada', email: 'ada@example.com' });
    mount({ document: 'test.docx', user });
    await settle();
    expect(instances()).toHaveLength(1);

    user.name = 'Grace';
    await settle();

    expect(instances()).toHaveLength(2);
    expect((lastInstance().config.user as { name: string }).name).toBe('Grace');
  });

  it('exposes getInstance only once the editor is ready', async () => {
    const { getExposed } = mount({ document: 'test.docx', config: { manualReady: true } });
    await settle();

    expect(lastInstance().ready).toBe(false);
    expect(getExposed()?.getInstance()).toBeNull();

    lastInstance().fireReady();
    await settle();

    expect(getExposed()?.getInstance()).toBe(lastInstance());
  });

  it('owns custom-UI binding across replacement, rebuild, and unmount', async () => {
    const firstBinding = createUiBindingMock();
    const secondBinding = createUiBindingMock();
    const { props } = mount({ document: 'first.docx', uiBinding: firstBinding.binding });
    await settle();
    const firstInstance = lastInstance();

    expect(firstBinding.setSuperDoc).toHaveBeenCalledWith(firstInstance);

    props.uiBinding = secondBinding.binding;
    await settle();

    expect(instances()).toHaveLength(1);
    expect(firstBinding.clearSuperDoc).toHaveBeenCalledWith(firstInstance);
    expect(secondBinding.setSuperDoc).toHaveBeenCalledWith(firstInstance);

    props.document = 'second.docx';
    await settle();
    const secondInstance = lastInstance();

    expect(secondBinding.clearSuperDoc).toHaveBeenCalledWith(firstInstance);
    expect(secondBinding.setSuperDoc).toHaveBeenCalledWith(secondInstance);

    apps.pop()?.unmount();
    expect(secondBinding.clearSuperDoc).toHaveBeenCalledWith(secondInstance);
  });

  it('rebuilds when user content actually changes and when modules identity changes', async () => {
    const modules = { comments: {} };
    const { props } = mount({ document: 'test.docx', user: { name: 'Ada' }, modules });
    await settle();
    expect(instances()).toHaveLength(1);

    props.user = { name: 'Grace' };
    await settle();
    expect(instances()).toHaveLength(2);

    props.modules = { comments: {} };
    await settle();
    expect(instances()).toHaveLength(3);
  });

  it('ignores config changes after initialization, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { props } = mount({ document: 'test.docx', config: { rulers: true } });
    await settle();

    props.config = { rulers: false };
    await settle();

    expect(instances()).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('destroys the instance on unmount', async () => {
    mount({ document: 'test.docx' });
    await settle();
    const instance = lastInstance();

    apps.pop()?.unmount();

    expect(instance.destroyed).toBe(true);
  });
});
