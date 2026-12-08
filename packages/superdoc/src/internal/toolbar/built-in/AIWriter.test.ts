import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import AIWriter from './AIWriter.vue';
import { loadSuperDocI18n, type SuperDocI18n } from '../../../core/i18n/create-i18n.js';
import { SUPERDOC_I18N_KEY } from '../../../composables/use-superdoc-i18n.js';

type AIWriterDoc = InstanceType<typeof AIWriter>['$props']['doc'];

let wrapper: VueWrapper | null;

const respondWith = (payload: unknown) =>
  vi.fn(async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  }));

const submit = async (doc: AIWriterDoc, handleClose = vi.fn(), i18n?: SuperDocI18n) => {
  wrapper = mount(AIWriter, {
    props: { doc, handleClose },
    attachTo: document.body,
    global: { provide: i18n ? { [SUPERDOC_I18N_KEY]: i18n } : {} },
  });
  await wrapper.find('textarea').setValue('write a greeting');
  await wrapper.find('form').trigger('submit');
  await flushPromises();
  return handleClose;
};

beforeEach(() => {
  vi.stubGlobal('fetch', respondWith({ custom_prompt: [{ value: 'Hello there' }] }));
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

describe('AIWriter', () => {
  it('names the prompt field with the localized instruction for generating or updating text', async () => {
    const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
    const mountWith = (selectedText: string) =>
      mount(AIWriter, {
        props: { selectedText, doc: null, handleClose: vi.fn() },
        global: { provide: { [SUPERDOC_I18N_KEY]: portuguese } },
      });

    wrapper = mountWith('');
    expect(wrapper.get('textarea').attributes('aria-label')).toBe('Digite um comando para gerar texto');
    wrapper.unmount();

    wrapper = mountWith('Hello');
    expect(wrapper.get('textarea').attributes('aria-label')).toBe('Digite um comando para atualizar o texto');
  });

  it('inserts the first custom_prompt value and closes on a successful receipt', async () => {
    const doc = { insert: vi.fn(() => ({ success: true })) };

    const handleClose = await submit(doc);

    expect(doc.insert).toHaveBeenCalledWith({ value: 'Hello there', type: 'text' });
    expect(handleClose).toHaveBeenCalledOnce();
  });

  it('closes when the receipt is empty', async () => {
    const handleClose = await submit({ insert: vi.fn(() => undefined) });

    expect(handleClose).toHaveBeenCalledOnce();
  });

  it.each([{ success: false }, { ok: false }])(
    'shows an error and stays open when the receipt is %o',
    async (receipt) => {
      const handleClose = await submit({ insert: vi.fn(() => receipt) });

      expect(handleClose).not.toHaveBeenCalled();
      expect(wrapper!.find('[role="alert"]').text()).toBe('Unable to insert generated text.');
    },
  );

  it('shows its own failures in the interface language', async () => {
    const portuguese = await loadSuperDocI18n({ locale: 'pt-BR' });
    await submit({ insert: vi.fn(() => ({ success: false })) }, vi.fn(), portuguese);
    expect(wrapper!.find('[role="alert"]').text()).toBe('Não foi possível inserir o texto gerado.');

    wrapper!.unmount();
    vi.stubGlobal('fetch', respondWith({}));
    await submit({ insert: vi.fn() }, vi.fn(), portuguese);
    expect(wrapper!.find('[role="alert"]').text()).toBe('A IA não retornou nenhum texto.');
  });

  describe('when the provider fails', () => {
    const providerBody = 'upstream quota exceeded for key sk-123';
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      warn.mockRestore();
    });

    const alertText = () => wrapper?.find('[role="alert"]').text();

    it('shows the status in the interface language and keeps the response body out of the page and the console', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: false, status: 429, text: async () => providerBody })),
      );
      await submit({ insert: vi.fn() }, vi.fn(), await loadSuperDocI18n({ locale: 'pt-BR' }));

      expect(alertText()).toBe('A solicitação de IA falhou com 429');
      expect(document.body.textContent).not.toContain(providerBody);
      expect(warn.mock.calls).toEqual([['[SuperDoc] AI Writer request failed with status 429.']]);
    });

    it('shows the English status message without a locale', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: false, status: 500, text: async () => providerBody })),
      );
      await submit({ insert: vi.fn() });

      expect(alertText()).toBe('AI request failed with 500');
    });

    it('reports a thrown insertion as an insertion failure, not a failed request', async () => {
      const insertError = new Error('stale target');
      await submit(
        {
          insert: vi.fn(() => {
            throw insertError;
          }),
        },
        vi.fn(),
        await loadSuperDocI18n({ locale: 'pt-BR' }),
      );

      expect(alertText()).toBe('Não foi possível inserir o texto gerado.');
      expect(warn).toHaveBeenCalledWith('[SuperDoc] AI Writer could not insert the generated text.', insertError);
    });

    it('shows a translated message when the request throws and keeps the error in the console', async () => {
      const networkError = new TypeError('Failed to fetch');
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw networkError;
        }),
      );
      await submit({ insert: vi.fn() }, vi.fn(), await loadSuperDocI18n({ locale: 'pt-BR' }));

      expect(alertText()).toBe('A solicitação de IA falhou. Tente novamente.');
      expect(document.body.textContent).not.toContain('Failed to fetch');
      expect(warn).toHaveBeenCalledWith('[SuperDoc] AI Writer failed.', networkError);
    });
  });
});
