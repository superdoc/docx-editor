import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render, cleanup, waitFor } from '@testing-library/react';
import { createRef, StrictMode } from 'react';
import { SuperDocEditor } from './SuperDocEditor';
import type { SuperDocEditorProps, SuperDocRef } from './types';

const SUPERDOC_READY_WAIT_TIMEOUT = 10000;
const SUPERDOC_READY_TEST_TIMEOUT = 15000;

const captureConfig = async (element: React.ReactElement): Promise<Record<string, unknown>> => {
  const superdocModule = await import('superdoc');
  const seen: Record<string, unknown>[] = [];
  const spy = vi.spyOn(superdocModule, 'SuperDoc').mockImplementation(function SuperDocStub(
    this: Record<string, unknown>,
    config: Record<string, unknown>,
  ) {
    seen.push(config);
    this.destroy = vi.fn();
    this.on = vi.fn();
    this.off = vi.fn();
  } as never);

  render(element);
  await waitFor(() => expect(seen.length).toBeGreaterThan(0), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
  spy.mockRestore();
  return seen[0];
};

describe('SuperDocEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('mounting and unmounting', () => {
    it('should render container elements', () => {
      const { container } = render(<SuperDocEditor />);

      expect(container.querySelector('.superdoc-wrapper')).toBeTruthy();
      expect(container.querySelector('.superdoc-editor-container')).toBeTruthy();
      expect(container.querySelector('.superdoc-toolbar-container')).toBeTruthy();
    });

    it('should hide toolbar when hideToolbar={true}', () => {
      const { container } = render(<SuperDocEditor hideToolbar />);

      expect(container.querySelector('.superdoc-toolbar-container')).toBeFalsy();
    });

    it('should hide toolbar when ui={false}', () => {
      const { container } = render(<SuperDocEditor ui={false} />);

      expect(container.querySelector('.superdoc-toolbar-container')).toBeFalsy();
    });

    it('should hide toolbar when ui.toolbar={false}', () => {
      const { container } = render(<SuperDocEditor ui={{ toolbar: false }} />);

      expect(container.querySelector('.superdoc-toolbar-container')).toBeFalsy();
    });

    it('should suppress a consumer toolbar container when hideToolbar is set', async () => {
      const config = await captureConfig(
        <SuperDocEditor hideToolbar ui={{ toolbar: { container: '#external' }, comments: false }} />,
      );

      expect((config.ui as { toolbar?: unknown }).toolbar).toBe(false);
      expect((config.ui as { comments?: unknown }).comments).toBe(false);
    });

    it('should not render its own container when the consumer names one', () => {
      const { container } = render(<SuperDocEditor ui={{ toolbar: { container: '#mine' } }} />);

      expect(container.querySelector('.superdoc-toolbar-container')).toBeFalsy();
    });

    it('should keep the toolbar when ui disables a different surface', () => {
      const { container } = render(<SuperDocEditor ui={{ comments: false }} />);

      expect(container.querySelector('.superdoc-toolbar-container')).toBeTruthy();
    });

    it('should keep rendering the toolbar by default', () => {
      const { container } = render(<SuperDocEditor />);

      expect(container.querySelector('.superdoc-toolbar-container')).toBeTruthy();
    });

    it('should apply className and style props', () => {
      const { container } = render(<SuperDocEditor className='custom-class' style={{ backgroundColor: 'red' }} />);

      const wrapper = container.querySelector('.superdoc-wrapper');
      expect(wrapper?.classList.contains('custom-class')).toBe(true);
      expect((wrapper as HTMLElement)?.style.backgroundColor).toBe('red');
    });

    it('should handle unmount without throwing', () => {
      const { unmount } = render(<SuperDocEditor />);

      expect(() => unmount()).not.toThrow();
    });
  });

  describe('ref methods', () => {
    it('should expose getInstance method only', () => {
      const ref = createRef<SuperDocRef>();
      render(<SuperDocEditor ref={ref} />);

      expect(ref.current).not.toBeNull();
      expect(typeof ref.current?.getInstance).toBe('function');
    });

    it('should return null from getInstance before ready', () => {
      const ref = createRef<SuperDocRef>();
      render(<SuperDocEditor ref={ref} />);

      const instance = ref.current?.getInstance();
      expect(instance).toBeNull();
    });

    it('should safely handle calls through getInstance before ready', () => {
      const ref = createRef<SuperDocRef>();
      render(<SuperDocEditor ref={ref} />);

      expect(() => ref.current?.getInstance()?.focus()).not.toThrow();
      expect(() => ref.current?.getInstance()?.setDocumentMode('viewing')).not.toThrow();
      expect(() => ref.current?.getInstance()?.toggleRuler()).not.toThrow();
    });
  });

  describe('loading state', () => {
    it('keeps the editor mount visible for the built-in loading overlay', () => {
      const { container } = render(<SuperDocEditor />);

      const editor = container.querySelector<HTMLElement>('.superdoc-editor-container');
      expect(editor?.style.display).not.toBe('none');
      expect(container.querySelector<HTMLElement>('.superdoc-toolbar-container')?.style.display).toBe('none');
    });

    it('keeps the editor mount hidden when the built-in loading overlay is disabled', () => {
      const { container } = render(<SuperDocEditor ui={{ loading: false }} />);

      expect(container.querySelector<HTMLElement>('.superdoc-editor-container')?.style.display).toBe('none');
    });

    it('shows custom loading content and hides the editor mount initially', () => {
      const { container } = render(
        <SuperDocEditor renderLoading={() => <div data-testid='loading'>Loading...</div>} />,
      );

      expect(container.querySelector('[data-testid="loading"]')).toBeTruthy();
      expect(container.querySelector<HTMLElement>('.superdoc-editor-container')?.style.display).toBe('none');
      expect(container.querySelector<HTMLElement>('.superdoc-toolbar-container')?.style.display).toBe('none');
    });
  });

  describe('callbacks', () => {
    it(
      'should call onReady when SuperDoc is ready',
      async () => {
        const onReady = vi.fn();
        render(<SuperDocEditor onReady={onReady} />);

        await waitFor(
          () => {
            expect(onReady).toHaveBeenCalled();
          },
          { timeout: SUPERDOC_READY_WAIT_TIMEOUT },
        );
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'should call onEditorCreate when editor is created',
      async () => {
        const onEditorCreate = vi.fn();
        render(<SuperDocEditor onEditorCreate={onEditorCreate} />);

        await waitFor(
          () => {
            expect(onEditorCreate).toHaveBeenCalled();
          },
          { timeout: SUPERDOC_READY_WAIT_TIMEOUT },
        );
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'should route onTransaction through the latest callback after rerender',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const firstOnTransaction = vi.fn();
        const secondOnTransaction = vi.fn();

        const { rerender } = render(<SuperDocEditor ref={ref} onReady={onReady} onTransaction={firstOnTransaction} />);

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });

        const instance = ref.current?.getInstance();
        expect(instance).toBeTruthy();

        const transactionEvent = {
          editor: {},
          sourceEditor: {},
          transaction: { docChanged: true },
          surface: 'body',
        };

        const firstCallCountBeforeManualDispatch = firstOnTransaction.mock.calls.length;
        (instance as any).config.onTransaction(transactionEvent);

        expect(firstOnTransaction).toHaveBeenLastCalledWith(transactionEvent);
        expect(firstOnTransaction).toHaveBeenCalledTimes(firstCallCountBeforeManualDispatch + 1);
        expect(secondOnTransaction).not.toHaveBeenCalled();

        rerender(<SuperDocEditor ref={ref} onReady={onReady} onTransaction={secondOnTransaction} />);

        expect(ref.current?.getInstance()).toBe(instance);

        const firstCallCountBeforeRerenderDispatch = firstOnTransaction.mock.calls.length;
        const secondCallCountBeforeManualDispatch = secondOnTransaction.mock.calls.length;
        (instance as any).config.onTransaction(transactionEvent);

        expect(firstOnTransaction).toHaveBeenCalledTimes(firstCallCountBeforeRerenderDispatch);
        expect(secondOnTransaction).toHaveBeenLastCalledWith(transactionEvent);
        expect(secondOnTransaction).toHaveBeenCalledTimes(secondCallCountBeforeManualDispatch + 1);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'should call onZoomChange when zoom changes through the core wiring',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onZoomChange = vi.fn();

        render(<SuperDocEditor ref={ref} onReady={onReady} onZoomChange={onZoomChange} />);

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });

        const instance = ref.current?.getInstance();
        expect(instance).toBeTruthy();

        instance?.setZoom(150);

        expect(onZoomChange).toHaveBeenCalledWith({ zoom: 150, mode: 'manual' });
        expect(instance?.getZoom()).toBe(150);
        expect(instance?.getZoomState().mode).toBe('manual');
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'should route onZoomChange through the latest callback after rerender',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const firstOnZoomChange = vi.fn();
        const secondOnZoomChange = vi.fn();

        const { rerender } = render(<SuperDocEditor ref={ref} onReady={onReady} onZoomChange={firstOnZoomChange} />);

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });

        const instance = ref.current?.getInstance();
        expect(instance).toBeTruthy();

        rerender(<SuperDocEditor ref={ref} onReady={onReady} onZoomChange={secondOnZoomChange} />);

        expect(ref.current?.getInstance()).toBe(instance);
        instance?.setZoom(80);

        expect(firstOnZoomChange).not.toHaveBeenCalled();
        expect(secondOnZoomChange).toHaveBeenCalledWith({ zoom: 80, mode: 'manual' });
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'should route page margin changes through the latest callback after rerender',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const firstCallback = vi.fn();
        const secondCallback = vi.fn();
        const { rerender } = render(<SuperDocEditor ref={ref} onReady={onReady} onPageMarginsChange={firstCallback} />);

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });

        const instance = ref.current?.getInstance();
        expect(instance).toBeTruthy();

        rerender(<SuperDocEditor ref={ref} onReady={onReady} onPageMarginsChange={secondCallback} />);
        expect(ref.current?.getInstance()).toBe(instance);

        const payload = {
          documentId: 'document-1',
          editorVersion: 2 as const,
          sectionId: 'section-1',
          sectionIndex: 0,
          side: 'right' as const,
          value: 1.5,
          pageMargins: { top: 1, right: 1.5, bottom: 1, left: 1 },
        };
        (instance as any).config.onPageMarginsChange(payload);

        expect(firstCallback).not.toHaveBeenCalled();
        expect(secondCallback).toHaveBeenCalledWith(payload);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'should apply zoom.initial through config passthrough',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();

        render(<SuperDocEditor ref={ref} onReady={onReady} zoom={{ initial: 50 }} />);

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });

        expect(ref.current?.getInstance()?.getZoom()).toBe(50);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );
  });

  describe('onEditorDestroy', () => {
    it(
      'should call onEditorDestroy when component unmounts',
      async () => {
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();
        const { unmount } = render(<SuperDocEditor onReady={onReady} onEditorDestroy={onEditorDestroy} />);

        await waitFor(
          () => {
            expect(onReady).toHaveBeenCalled();
          },
          { timeout: SUPERDOC_READY_WAIT_TIMEOUT },
        );

        unmount();

        await waitFor(
          () => {
            expect(onEditorDestroy).toHaveBeenCalled();
          },
          { timeout: SUPERDOC_READY_WAIT_TIMEOUT },
        );
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );
  });

  describe('error states', () => {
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
      const onException = vi.fn();
      const ref = createRef<SuperDocRef>();
      const { container } = render(
        <SuperDocEditor
          ref={ref}
          document='not-a-valid-doc'
          locale={locale}
          translations={translations}
          onException={onException}
        />,
      );
      await waitFor(() => expect(container.querySelector('.superdoc-error-container')?.textContent).toBe(expected));
      expect(ref.current?.getInstance()).toBeNull();
      expect(onException).toHaveBeenCalledTimes(1);
      expect(onException.mock.calls[0][0].error.message).toBe('Invalid document');
    });

    it('shows the fallback and reports the failure while localization is pending', async () => {
      const runtime = await import('superdoc');
      let finish!: (message: string) => void;
      const lookup = vi.spyOn(runtime, 'getSuperDocMessage').mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const onException = vi.fn();
      const { container } = render(
        <SuperDocEditor
          document='not-a-valid-doc'
          locale='pt-BR'
          onException={onException}
          renderLoading={() => 'Loading'}
        />,
      );
      await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
      try {
        expect(container.querySelector('.superdoc-error-container')?.textContent).toBe(
          'Failed to load editor. Check console for details.',
        );
        expect(container.querySelector('.superdoc-loading-container')).toBeNull();
        expect(onException).toHaveBeenCalledTimes(1);
        expect(onException.mock.calls[0][0].error.message).toBe('Invalid document');
      } finally {
        finish('Localized failure');
      }
      await waitFor(() =>
        expect(container.querySelector('.superdoc-error-container')?.textContent).toBe('Localized failure'),
      );
      expect(onException).toHaveBeenCalledTimes(1);
    });

    it('reports the original failure even if unmounted before localization finishes', async () => {
      const runtime = await import('superdoc');
      let finish!: (message: string) => void;
      const lookup = vi.spyOn(runtime, 'getSuperDocMessage').mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const onException = vi.fn();
      const { unmount } = render(
        <SuperDocEditor document='not-a-valid-doc' locale='pt-BR' onException={onException} />,
      );
      await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
      unmount();
      finish('Stale failure');
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(onException).toHaveBeenCalledTimes(1);
      expect(onException.mock.calls[0][0].error.message).toBe('Invalid document');
    });

    it('keeps the original failure when message lookup rejects', async () => {
      const runtime = await import('superdoc');
      vi.spyOn(runtime, 'getSuperDocMessage').mockRejectedValue(new Error('Pack unavailable'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const onException = vi.fn();
      const { container } = render(
        <SuperDocEditor document='not-a-valid-doc' locale='pt-BR' onException={onException} />,
      );
      await waitFor(() =>
        expect(container.querySelector('.superdoc-error-container')?.textContent).toBe(
          'Failed to load editor. Check console for details.',
        ),
      );
      expect(onException).toHaveBeenCalledTimes(1);
      expect(onException.mock.calls[0][0].error.message).toBe('Invalid document');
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
      const ref = createRef<SuperDocRef>();
      const onReady = vi.fn();
      const onException = vi.fn();
      const { container, rerender } = render(
        <SuperDocEditor
          ref={ref}
          document='not-a-valid-doc'
          locale='pt-BR'
          onReady={onReady}
          onException={onException}
        />,
      );
      await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
      rerender(<SuperDocEditor ref={ref} document='test.docx' locale='es' onReady={onReady} />);
      await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1));
      finish('stale failure');
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(container.querySelector('.superdoc-error-container')).toBeNull();
      expect(ref.current?.getInstance()).not.toBeNull();
      expect(onException).toHaveBeenCalledTimes(1);
      expect(onException.mock.calls[0][0].error.message).toBe('Invalid document');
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
      const { container, rerender } = render(<SuperDocEditor document='not-a-valid-doc' locale='pt-BR' />);
      await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
      rerender(<SuperDocEditor document='not-a-valid-doc' locale='es' />);
      finish();
      await waitFor(() =>
        expect(container.querySelector('.superdoc-error-container')?.textContent).toBe(
          'Não foi possível carregar o editor. Consulte o console para obter detalhes.',
        ),
      );
      expect(lookup).toHaveBeenCalledTimes(1);
    });

    it(
      'should show error container when initialization fails',
      async () => {
        const onException = vi.fn();
        const { container } = render(
          <SuperDocEditor document={'not-a-valid-doc' as unknown as File} onException={onException} />,
        );

        await waitFor(
          () => {
            const errorContainer = container.querySelector('.superdoc-error-container');
            expect(errorContainer || onException.mock.calls.length > 0).toBeTruthy();
          },
          { timeout: SUPERDOC_READY_WAIT_TIMEOUT },
        );
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );
  });

  describe('Strict Mode compatibility', () => {
    it('should not throw in Strict Mode', () => {
      expect(() => {
        render(
          <StrictMode>
            <SuperDocEditor />
          </StrictMode>,
        );
      }).not.toThrow();
    });
  });

  describe('prop stability (SD-2635)', () => {
    it(
      'does not destroy/re-init when ui prop is a new object literal with identical content',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();
        const editor = (ui: SuperDocEditorProps['ui']) => (
          <SuperDocEditor ref={ref} ui={ui} onReady={onReady} onEditorDestroy={onEditorDestroy} />
        );

        const { rerender } = render(editor({ comments: false, ruler: { enabled: true } }));
        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();

        rerender(editor({ comments: false, ruler: { enabled: true } }));

        expect(ref.current?.getInstance()).toBe(instanceBefore);
        expect(onEditorDestroy).not.toHaveBeenCalled();
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      're-inits when a ui element or function changes, which a JSON compare cannot see',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();
        const editor = (container: HTMLElement, menuProvider: () => null) => (
          <SuperDocEditor
            ref={ref}
            ui={{ toolbar: { container }, contextMenu: { menuProvider } }}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />
        );
        const first = document.createElement('div');
        const provider = () => null;
        document.body.append(first);

        const { rerender } = render(editor(first, provider));
        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });

        const second = document.createElement('div');
        document.body.append(second);
        rerender(editor(second, provider));
        await waitFor(() => expect(onEditorDestroy).toHaveBeenCalledTimes(1), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });

        rerender(editor(second, () => null));
        await waitFor(() => expect(onEditorDestroy).toHaveBeenCalledTimes(2), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'does not destroy/re-init when user prop is a new object literal with identical content',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();

        const { rerender } = render(
          <SuperDocEditor
            ref={ref}
            user={{ name: 'Alex', email: 'alex@example.com' }}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();
        expect(instanceBefore).toBeTruthy();

        rerender(
          <SuperDocEditor
            ref={ref}
            user={{ name: 'Alex', email: 'alex@example.com' }}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );

        expect(ref.current?.getInstance()).toBe(instanceBefore);
        expect(onEditorDestroy).not.toHaveBeenCalled();
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'does not destroy/re-init when users prop is a new array literal with identical content',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();

        const { rerender } = render(
          <SuperDocEditor
            ref={ref}
            users={[{ name: 'Alex', email: 'alex@example.com' }]}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();

        rerender(
          <SuperDocEditor
            ref={ref}
            users={[{ name: 'Alex', email: 'alex@example.com' }]}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );

        expect(ref.current?.getInstance()).toBe(instanceBefore);
        expect(onEditorDestroy).not.toHaveBeenCalled();
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'applies a user change made before the editor is ready once it becomes ready',
      async () => {
        const { SuperDoc } = (await import('superdoc')) as unknown as { SuperDoc: { readyGate: Promise<void> | null } };
        let ready!: () => void;
        SuperDoc.readyGate = new Promise<void>((resolve) => {
          ready = resolve;
        });
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const props = { ref, onReady };
        try {
          const { rerender } = render(<SuperDocEditor {...props} user={{ name: 'Alex' }} />);
          await waitFor(() => expect(ref.current?.getInstance()).toBeTruthy());
          rerender(<SuperDocEditor {...props} user={{ name: 'Jamie' }} />);
          expect(ref.current?.getInstance()?.user?.name).toBe('Alex');
        } finally {
          SuperDoc.readyGate = null;
          ready();
        }

        await waitFor(() => expect(ref.current?.getInstance()?.user?.name).toBe('Jamie'), {
          timeout: SUPERDOC_READY_WAIT_TIMEOUT,
        });
        expect(onReady).toHaveBeenCalledTimes(1);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'reports a failed user switch through onException without rebuilding',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onException = vi.fn();
        const onEditorDestroy = vi.fn();
        const props = { ref, onReady, onException, onEditorDestroy };
        const { rerender } = render(<SuperDocEditor {...props} user={{ name: 'Alex' }} />);
        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instance = ref.current!.getInstance()!;
        vi.spyOn(instance, 'setUser').mockRejectedValueOnce(new Error('worker closed'));

        rerender(<SuperDocEditor {...props} user={{ name: 'Jamie' }} />);

        await waitFor(() =>
          expect(onException).toHaveBeenCalledWith({ error: expect.objectContaining({ message: 'worker closed' }) }),
        );
        expect(ref.current?.getInstance()).toBe(instance);
        expect(onEditorDestroy).not.toHaveBeenCalled();
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'switches the user on the live instance without rebuilding when the user prop value changes',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();

        const { rerender } = render(
          <SuperDocEditor
            ref={ref}
            user={{ name: 'Alex', email: 'alex@example.com' }}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();

        rerender(
          <SuperDocEditor
            ref={ref}
            user={{ name: 'Jamie', email: 'jamie@example.com' }}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );

        await waitFor(() => expect(ref.current?.getInstance()?.user?.name).toBe('Jamie'), {
          timeout: SUPERDOC_READY_WAIT_TIMEOUT,
        });
        expect(ref.current?.getInstance()?.user?.email).toBe('jamie@example.com');
        expect(ref.current?.getInstance()).toBe(instanceBefore);
        expect(onEditorDestroy).not.toHaveBeenCalled();
        expect(onReady).toHaveBeenCalledTimes(1);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'stays stable under StrictMode double-invocation on rerender',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();

        const { rerender } = render(
          <StrictMode>
            <SuperDocEditor
              ref={ref}
              user={{ name: 'Alex', email: 'alex@example.com' }}
              onReady={onReady}
              onEditorDestroy={onEditorDestroy}
            />
          </StrictMode>,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();
        const destroysBefore = onEditorDestroy.mock.calls.length;

        rerender(
          <StrictMode>
            <SuperDocEditor
              ref={ref}
              user={{ name: 'Alex', email: 'alex@example.com' }}
              onReady={onReady}
              onEditorDestroy={onEditorDestroy}
            />
          </StrictMode>,
        );

        expect(ref.current?.getInstance()).toBe(instanceBefore);
        expect(onEditorDestroy.mock.calls.length).toBe(destroysBefore);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'switches the user without rebuilding under StrictMode when the user prop value changes',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();

        const { rerender } = render(
          <StrictMode>
            <SuperDocEditor
              ref={ref}
              user={{ name: 'Alex', email: 'alex@example.com' }}
              onReady={onReady}
              onEditorDestroy={onEditorDestroy}
            />
          </StrictMode>,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();

        rerender(
          <StrictMode>
            <SuperDocEditor
              ref={ref}
              user={{ name: 'Jamie', email: 'jamie@example.com' }}
              onReady={onReady}
              onEditorDestroy={onEditorDestroy}
            />
          </StrictMode>,
        );

        await waitFor(() => expect(ref.current?.getInstance()?.user?.name).toBe('Jamie'), {
          timeout: SUPERDOC_READY_WAIT_TIMEOUT,
        });
        expect(ref.current?.getInstance()).toBe(instanceBefore);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'rebuilds when a new modules object is passed, even if content looks equal',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();

        const { rerender } = render(
          <SuperDocEditor
            ref={ref}
            modules={{ comments: { visible: true } }}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();

        rerender(
          <SuperDocEditor
            ref={ref}
            modules={{ comments: { visible: true } }}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );

        await waitFor(() => expect(onEditorDestroy).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        await waitFor(() => expect(onReady).toHaveBeenCalledTimes(2), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        expect(ref.current?.getInstance()).not.toBe(instanceBefore);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it.each([
      ['id', { id: 'contract-editor' }, { id: 'review-editor' }],
      ['contained', { contained: false }, { contained: true }],
    ] as const)(
      'rebuilds when the React-specific %s prop changes',
      async (_prop, initialProps, updatedProps) => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();

        const { rerender } = render(
          <SuperDocEditor ref={ref} {...initialProps} onReady={onReady} onEditorDestroy={onEditorDestroy} />,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();

        rerender(<SuperDocEditor ref={ref} {...updatedProps} onReady={onReady} onEditorDestroy={onEditorDestroy} />);

        await waitFor(() => expect(onEditorDestroy).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        await waitFor(() => expect(onReady).toHaveBeenCalledTimes(2), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        expect(ref.current?.getInstance()).not.toBe(instanceBefore);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'keeps the live editor when locale or translations change and warns that they apply on the next mount',
      async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();
        const translations = { 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } };
        const languageWarnings = () =>
          warn.mock.calls.filter(([message]) => String(message).includes('`locale` and `translations`'));

        const { rerender, unmount } = render(
          <SuperDocEditor
            ref={ref}
            locale={['pt-BR', 'en']}
            translations={translations}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();
        expect(instanceBefore?.config.locale).toEqual(['pt-BR', 'en']);
        expect(instanceBefore?.config.translations).toEqual(translations);

        rerender(
          <SuperDocEditor
            ref={ref}
            locale={['pt-BR', 'en']}
            translations={{ 'pt-BR': { 'toolbar.bold': 'Negrito (B)' } }}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );
        expect(languageWarnings()).toHaveLength(0);

        rerender(
          <SuperDocEditor
            ref={ref}
            locale='en'
            translations={translations}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );
        expect(languageWarnings()).toHaveLength(1);

        rerender(
          <SuperDocEditor
            ref={ref}
            locale='en'
            translations={{ en: { 'toolbar.bold': 'Strong' } }}
            onReady={onReady}
            onEditorDestroy={onEditorDestroy}
          />,
        );
        expect(languageWarnings()).toHaveLength(2);
        expect(onEditorDestroy).not.toHaveBeenCalled();
        expect(onReady).toHaveBeenCalledTimes(1);
        expect(ref.current?.getInstance()).toBe(instanceBefore);
        expect(ref.current?.getInstance()?.config.locale).toEqual(['pt-BR', 'en']);
        unmount();

        const remountedRef = createRef<SuperDocRef>();
        const onRemountReady = vi.fn();
        render(
          <SuperDocEditor
            ref={remountedRef}
            locale='en'
            translations={{ en: { 'toolbar.bold': 'Strong' } }}
            onReady={onRemountReady}
          />,
        );
        await waitFor(() => expect(onRemountReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        expect(remountedRef.current?.getInstance()?.config.locale).toBe('en');
        expect(remountedRef.current?.getInstance()?.config.translations).toEqual({ en: { 'toolbar.bold': 'Strong' } });
        expect(languageWarnings()).toHaveLength(2);
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'rebuilds with the latest locale when a rebuilding prop changes, without a language warning',
      async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();

        const { rerender } = render(<SuperDocEditor ref={ref} role='editor' locale='pt-BR' onReady={onReady} />);
        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });

        rerender(<SuperDocEditor ref={ref} role='viewer' locale='en' onReady={onReady} />);
        await waitFor(() => expect(onReady).toHaveBeenCalledTimes(2), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        expect(ref.current?.getInstance()?.config.locale).toBe('en');
        expect(warn.mock.calls.filter(([message]) => String(message).includes('`locale` and `translations`'))).toEqual(
          [],
        );
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'updates documentMode without rebuilding',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();

        const { rerender } = render(
          <SuperDocEditor ref={ref} documentMode='editing' onReady={onReady} onEditorDestroy={onEditorDestroy} />,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();
        expect(instanceBefore).toBeTruthy();
        const setDocumentMode = vi.spyOn(instanceBefore!, 'setDocumentMode');

        rerender(
          <SuperDocEditor ref={ref} documentMode='viewing' onReady={onReady} onEditorDestroy={onEditorDestroy} />,
        );

        await waitFor(() => expect(setDocumentMode).toHaveBeenCalledWith('viewing'), {
          timeout: SUPERDOC_READY_WAIT_TIMEOUT,
        });
        expect(ref.current?.getInstance()).toBe(instanceBefore);
        expect(onEditorDestroy).not.toHaveBeenCalled();
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'keeps initialization-only props from rebuilding the current instance',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();
        const onEditorDestroy = vi.fn();

        const { rerender } = render(
          <SuperDocEditor ref={ref} rulers onReady={onReady} onEditorDestroy={onEditorDestroy} />,
        );

        await waitFor(() => expect(onReady).toHaveBeenCalled(), { timeout: SUPERDOC_READY_WAIT_TIMEOUT });
        const instanceBefore = ref.current?.getInstance();

        rerender(<SuperDocEditor ref={ref} rulers={false} onReady={onReady} onEditorDestroy={onEditorDestroy} />);

        expect(ref.current?.getInstance()).toBe(instanceBefore);
        expect(onEditorDestroy).not.toHaveBeenCalled();
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );
  });

  describe('unique IDs', () => {
    it('should generate unique container IDs for multiple instances', () => {
      const { container: container1 } = render(<SuperDocEditor />);
      const { container: container2 } = render(<SuperDocEditor />);

      const id1 = container1.querySelector('.superdoc-editor-container')?.id;
      const id2 = container2.querySelector('.superdoc-editor-container')?.id;

      expect(id1).toBeTruthy();
      expect(id2).toBeTruthy();
      expect(id1).not.toBe(id2);
    });
  });

  describe('with real superdoc', () => {
    it(
      'should initialize superdoc instance',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();

        render(<SuperDocEditor ref={ref} onReady={onReady} />);

        await waitFor(
          () => {
            expect(onReady).toHaveBeenCalled();
            expect(ref.current?.getInstance()).not.toBeNull();
          },
          { timeout: SUPERDOC_READY_WAIT_TIMEOUT },
        );
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );

    it(
      'should provide access to superdoc methods after ready',
      async () => {
        const ref = createRef<SuperDocRef>();
        const onReady = vi.fn();

        render(<SuperDocEditor ref={ref} onReady={onReady} />);

        await waitFor(
          () => {
            expect(onReady).toHaveBeenCalled();
          },
          { timeout: SUPERDOC_READY_WAIT_TIMEOUT },
        );

        const instance = ref.current?.getInstance();
        expect(instance).toBeTruthy();
        expect(typeof instance?.destroy).toBe('function');
        expect(typeof instance?.setDocumentMode).toBe('function');
      },
      SUPERDOC_READY_TEST_TIMEOUT,
    );
  });
});
