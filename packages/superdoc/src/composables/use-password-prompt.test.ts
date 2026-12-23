import { flushPromises } from '@vue/test-utils';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { reactive, ref } from 'vue';
import { usePasswordPrompt, type PasswordPromptDocument } from './use-password-prompt.js';
import type {
  DirectSurfaceRequest,
  ExternalSurfaceRenderContext,
  PasswordPromptConfig,
  PasswordPromptHandle,
  SurfaceHandle,
  SurfaceOutcome,
} from '../core/types/index.js';

type SurfaceRenderContext = Omit<ExternalSurfaceRenderContext, 'request'>;

type PasswordPromptDialogRequest = Omit<DirectSurfaceRequest, 'props' | 'render'> & {
  props?: Record<string, unknown> & { passwordPrompt: PasswordPromptHandle };
  render?: (ctx: SurfaceRenderContext) => { destroy?: () => void } | void;
};

async function settlePasswordDialog() {
  await import('../components/dialogs/PasswordPromptDialog.vue');
  await flushPromises();
}

const makeDoc = (id = 'doc-1'): PasswordPromptDocument =>
  reactive({
    id,
    password: undefined,
    editorMountNonce: ref(0),
  });

function createManagerStub() {
  let settleHandle: ((outcome: SurfaceOutcome) => void) | undefined;
  const handle: SurfaceHandle = {
    id: 'surface-1',
    mode: 'dialog',
    close: vi.fn(),
    result: new Promise<SurfaceOutcome>((resolve) => {
      settleHandle = resolve;
    }),
  };

  return {
    open: vi.fn<(request: PasswordPromptDialogRequest) => SurfaceHandle>(() => handle),
    handle,
    settle: (outcome: SurfaceOutcome) => settleHandle!(outcome),
  };
}

describe('usePasswordPrompt', () => {
  let manager: ReturnType<typeof createManagerStub>;
  let passwordPromptConfig: boolean | PasswordPromptConfig | undefined;
  let prompt: ReturnType<typeof usePasswordPrompt>;

  beforeEach(() => {
    manager = createManagerStub();
    passwordPromptConfig = undefined;
    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });
  });

  it('does nothing when passwordPrompt config is explicitly false', () => {
    passwordPromptConfig = false;
    const doc = makeDoc();
    expect(prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED')).toBe(false);
    expect(manager.open).not.toHaveBeenCalled();
  });

  it('ignores DOCX_ENCRYPTION_UNSUPPORTED', () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_ENCRYPTION_UNSUPPORTED');
    expect(manager.open).not.toHaveBeenCalled();
  });

  it('ignores DOCX_DECRYPTION_FAILED', () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_DECRYPTION_FAILED');
    expect(manager.open).not.toHaveBeenCalled();
  });

  it('opens a surface dialog on DOCX_PASSWORD_REQUIRED', async () => {
    const doc = makeDoc();
    expect(prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED')).toBe(true);

    await settlePasswordDialog();

    expect(manager.open).toHaveBeenCalledTimes(1);
    const request = manager.open.mock.calls[0][0];
    expect(request.mode).toBe('dialog');
    expect(request.closeOnBackdrop).toBe(false);
    expect(request.component).toBeDefined();
    expect(request.props!.passwordPrompt).toBeDefined();
  });

  it('opens a surface dialog on DOCX_PASSWORD_INVALID', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_INVALID');
    await settlePasswordDialog();

    expect(manager.open).toHaveBeenCalledTimes(1);
  });

  it('does not queue duplicate entries for the same doc', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    expect(manager.open).toHaveBeenCalledTimes(1);
  });

  it('resolves pending signal on handleEditorReady', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const attemptPassword = manager.open.mock.calls[0][0].props!.passwordPrompt.attemptPassword;
    const resultPromise = attemptPassword('secret');

    expect(doc.password).toBe('secret');
    expect(doc.editorMountNonce).toBe(1);

    prompt.handleEditorReady(doc);

    const result = await resultPromise;
    expect(result).toEqual({ success: true });
  });

  it('resolves pending signal with failure on re-entrant encryption error', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const attemptPassword = manager.open.mock.calls[0][0].props!.passwordPrompt.attemptPassword;
    const resultPromise = attemptPassword('wrong');

    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_INVALID');

    const result = await resultPromise;
    expect(result).toEqual({ success: false, errorCode: 'DOCX_PASSWORD_INVALID' });

    expect(manager.open).toHaveBeenCalledTimes(1);
  });

  it('processes queued docs in order after first dialog closes', async () => {
    const doc1 = makeDoc('doc-1');
    const doc2 = makeDoc('doc-2');

    prompt.handleEncryptionError(doc1, 'DOCX_PASSWORD_REQUIRED');
    prompt.handleEncryptionError(doc2, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    expect(manager.open).toHaveBeenCalledTimes(1);

    const secondHandle: SurfaceHandle = {
      id: 'surface-2',
      mode: 'dialog',
      close: vi.fn(),
      result: new Promise<SurfaceOutcome>(() => {}),
    };
    manager.open.mockReturnValueOnce(secondHandle);

    manager.settle({ status: 'closed', reason: 'user-cancelled' });

    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).toHaveBeenCalledTimes(2);
  });

  it('attemptPassword sets doc.password and increments nonce', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const attemptPassword = manager.open.mock.calls[0][0].props!.passwordPrompt.attemptPassword;
    const promise = attemptPassword('my-pass');

    expect(doc.password).toBe('my-pass');
    expect(doc.editorMountNonce).toBe(1);

    prompt.handleEditorReady(doc);
    await promise;
  });

  it('drains queue on cancel (closed outcome)', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    expect(manager.open).toHaveBeenCalledTimes(1);

    manager.settle({ status: 'closed', reason: 'user-cancelled' });
    await new Promise((r) => setTimeout(r, 0));

    prompt.handleEncryptionError(makeDoc('doc-2'), 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).toHaveBeenCalledTimes(2);
  });

  it('resolves all pending signals and clears queue on destroy', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const attemptPassword = manager.open.mock.calls[0][0].props!.passwordPrompt.attemptPassword;
    const resultPromise = attemptPassword('test');

    prompt.destroy();

    const result = await resultPromise;
    expect(result).toEqual({ success: false, errorCode: 'destroyed' });
  });

  it('continues draining queue after an error in showPrompt', async () => {
    const doc1 = makeDoc('doc-1');
    const doc2 = makeDoc('doc-2');

    const resolverError = new TypeError('boom');
    let callCount = 0;
    manager.open.mockImplementation(() => {
      callCount++;
      if (callCount === 1) throw resolverError;
      return manager.handle;
    });

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    prompt.handleEncryptionError(doc1, 'DOCX_PASSWORD_REQUIRED');
    prompt.handleEncryptionError(doc2, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(callCount).toBe(2);

    consoleSpy.mockRestore();
  });

  it('throws when both component and render are provided', async () => {
    passwordPromptConfig = {
      component: { template: '<div />' },
      render: () => {},
    };

    const doc = makeDoc();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(consoleSpy).toHaveBeenCalledWith(
      '[SuperDoc] Password prompt error:',
      expect.objectContaining({
        message: expect.stringContaining('cannot provide both "component" and "render"'),
      }),
    );

    consoleSpy.mockRestore();
  });

  it('uses custom titles from config object', async () => {
    passwordPromptConfig = {
      title: 'Unlock',
      invalidTitle: 'Wrong password',
      submitLabel: 'Go',
      cancelLabel: 'Nope',
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const request = manager.open.mock.calls[0][0];
    const pwHandle = request.props!.passwordPrompt;
    expect(pwHandle.texts.title).toBe('Unlock');
    expect(pwHandle.texts.invalidTitle).toBe('Wrong password');
    expect(pwHandle.texts.submitLabel).toBe('Go');
    expect(pwHandle.texts.cancelLabel).toBe('Nope');
  });

  it('resolves all 11 text fields with defaults', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const texts = manager.open.mock.calls[0][0].props!.passwordPrompt.texts;
    expect(texts.title).toBe('Password Required');
    expect(texts.invalidTitle).toBe('Incorrect Password');
    expect(texts.description).toBe('This document is password protected. Enter the password to open it.');
    expect(texts.placeholder).toBe('Enter password');
    expect(texts.inputAriaLabel).toBe('Document password');
    expect(texts.submitLabel).toBe('Open');
    expect(texts.cancelLabel).toBe('Cancel');
    expect(texts.busyLabel).toBe('Decrypting\u2026');
    expect(texts.invalidMessage).toBe('Incorrect password. Please try again.');
    expect(texts.timeoutMessage).toBe('Timed out while decrypting. Please try again.');
    expect(texts.genericErrorMessage).toBe('Unable to decrypt this document.');
  });

  it('custom text fields override defaults', async () => {
    passwordPromptConfig = {
      description: 'Custom desc',
      busyLabel: 'Working...',
      genericErrorMessage: 'Oops',
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const texts = manager.open.mock.calls[0][0].props!.passwordPrompt.texts;
    expect(texts.description).toBe('Custom desc');
    expect(texts.busyLabel).toBe('Working...');
    expect(texts.genericErrorMessage).toBe('Oops');
    expect(texts.title).toBe('Password Required');
  });

  it('passwordPrompt handle has correct shape', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const pwHandle = manager.open.mock.calls[0][0].props!.passwordPrompt;
    expect(pwHandle.documentId).toBe('doc-1');
    expect(pwHandle.errorCode).toBe('DOCX_PASSWORD_REQUIRED');
    expect(typeof pwHandle.attemptPassword).toBe('function');
    expect(typeof pwHandle.texts).toBe('object');
    expect(pwHandle.texts.title).toBe('Password Required');
  });

  it('built-in path uses ariaLabelledBy pointing to the component heading', async () => {
    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const request = manager.open.mock.calls[0][0];
    expect(request.ariaLabelledBy).toBe(`sd-password-prompt-heading-${request.id}`);
    expect(request.ariaLabel).toBeUndefined();
    expect(request.title).toBeUndefined();
  });

  it('custom component path uses ariaLabel (static accessible name)', async () => {
    const CustomComponent = { template: '<div>custom</div>' };
    passwordPromptConfig = { component: CustomComponent };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    const request = manager.open.mock.calls[0][0];
    expect(request.ariaLabel).toBe('Password Required');
    expect(request.ariaLabelledBy).toBeUndefined();
  });

  it('resolver returning { type: "none" } suppresses the dialog', async () => {
    passwordPromptConfig = {
      resolver: () => ({ type: 'none' }),
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).not.toHaveBeenCalled();
  });

  it('resolver returning null falls through to built-in', async () => {
    passwordPromptConfig = {
      resolver: () => null,
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    expect(manager.open).toHaveBeenCalledTimes(1);
    expect(manager.open.mock.calls[0][0].component).toBeDefined();
  });

  it('resolver returning { type: "default" } falls through to built-in', async () => {
    passwordPromptConfig = {
      resolver: () => ({ type: 'default' }),
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    expect(manager.open).toHaveBeenCalledTimes(1);
    expect(manager.open.mock.calls[0][0].component).toBeDefined();
  });

  it('resolver returning { type: "custom" } mounts that component', async () => {
    const CustomComponent = { template: '<div>custom</div>' };
    passwordPromptConfig = {
      resolver: () => ({ type: 'custom', component: CustomComponent, props: { extra: true } }),
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).toHaveBeenCalledTimes(1);
    const request = manager.open.mock.calls[0][0];
    expect(request.props!.extra).toBe(true);
    expect(request.props!.passwordPrompt).toBeDefined();
    expect(request.props!.passwordPrompt.documentId).toBe('doc-1');
  });

  it('resolver returning { type: "external" } uses that render function', async () => {
    const renderFn = vi.fn();
    passwordPromptConfig = {
      resolver: () => ({ type: 'external', render: renderFn }),
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).toHaveBeenCalledTimes(1);
    const request = manager.open.mock.calls[0][0];
    expect(typeof request.render).toBe('function');
    expect(request.component).toBeUndefined();

    const mockCtx: SurfaceRenderContext = {
      container: document.createElement('div'),
      resolve: vi.fn(),
      close: vi.fn(),
      surfaceId: 'surface-1',
      mode: 'dialog',
    };
    request.render!(mockCtx);
    expect(renderFn).toHaveBeenCalledWith(
      expect.objectContaining({
        container: mockCtx.container,
        passwordPrompt: expect.objectContaining({ documentId: 'doc-1' }),
        resolve: mockCtx.resolve,
        close: mockCtx.close,
        surfaceId: 'surface-1',
        mode: 'dialog',
      }),
    );
  });

  it('resolver null + config.component: falls through to config component', async () => {
    const ConfigComponent = { template: '<div>config</div>' };
    passwordPromptConfig = {
      component: ConfigComponent,
      props: { fromConfig: true },
      resolver: () => null,
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).toHaveBeenCalledTimes(1);
    const request = manager.open.mock.calls[0][0];
    expect(request.props!.fromConfig).toBe(true);
    expect(request.props!.passwordPrompt).toBeDefined();
  });

  it('resolver { type: "none" } suppresses even when config.component is set', async () => {
    passwordPromptConfig = {
      component: { template: '<div />' },
      resolver: () => ({ type: 'none' }),
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).not.toHaveBeenCalled();
  });

  it('resolver custom props do not merge with config props', async () => {
    const ResolverComponent = { template: '<div>resolver</div>' };
    passwordPromptConfig = {
      component: { template: '<div>config</div>' },
      props: { fromConfig: true, shared: 'config' },
      resolver: () => ({
        type: 'custom',
        component: ResolverComponent,
        props: { fromResolver: true, shared: 'resolver' },
      }),
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    const request = manager.open.mock.calls[0][0];
    expect(request.props!.fromResolver).toBe(true);
    expect(request.props!.shared).toBe('resolver');
    expect(request.props!.fromConfig).toBeUndefined();
    expect(request.props!.passwordPrompt).toBeDefined();
  });

  it('config.component mounts directly when no resolver', async () => {
    const DirectComponent = { template: '<div>direct</div>' };
    passwordPromptConfig = {
      component: DirectComponent,
      props: { myProp: 42 },
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).toHaveBeenCalledTimes(1);
    const request = manager.open.mock.calls[0][0];
    expect(request.component).toBeDefined();
    expect(request.props!.myProp).toBe(42);
    expect(request.props!.passwordPrompt).toBeDefined();
  });

  it('config.render uses render directly when no resolver', async () => {
    const renderFn = vi.fn();
    passwordPromptConfig = {
      render: renderFn,
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).toHaveBeenCalledTimes(1);
    const request = manager.open.mock.calls[0][0];
    expect(typeof request.render).toBe('function');
    expect(request.component).toBeUndefined();
    expect(request.props).toBeUndefined();
  });

  it('auto-injected passwordPrompt wins over user props', async () => {
    const CustomComponent = { template: '<div />' };
    passwordPromptConfig = {
      resolver: () => ({
        type: 'custom',
        component: CustomComponent,
        props: { passwordPrompt: 'should-be-overridden' },
      }),
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    const request = manager.open.mock.calls[0][0];
    expect(typeof request.props!.passwordPrompt).toBe('object');
    expect(request.props!.passwordPrompt.documentId).toBe('doc-1');
  });

  it('calls onUnhandled with original exception when resolver returns { type: "none" }', async () => {
    const onUnhandled = vi.fn();
    passwordPromptConfig = {
      resolver: () => ({ type: 'none' }),
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
      onUnhandled,
    });

    const doc = makeDoc();
    const originalError = new Error('password required');
    const originalEditor = { id: 'editor-1' };
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED', { error: originalError, editor: originalEditor });
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(manager.open).not.toHaveBeenCalled();
    expect(onUnhandled).toHaveBeenCalledWith(doc, 'DOCX_PASSWORD_REQUIRED', {
      error: originalError,
      editor: originalEditor,
    });
  });

  it('calls onUnhandled with original exception when config is invalid (component + render)', async () => {
    const onUnhandled = vi.fn();
    passwordPromptConfig = {
      component: { template: '<div />' },
      render: () => {},
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
      onUnhandled,
    });

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const doc = makeDoc();
    const originalError = new Error('password required');

    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED', { error: originalError, editor: null });
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(onUnhandled).toHaveBeenCalledWith(doc, 'DOCX_PASSWORD_REQUIRED', { error: originalError, editor: null });
    consoleSpy.mockRestore();
  });

  it('calls onUnhandled with original exception when resolver throws', async () => {
    const onUnhandled = vi.fn();
    passwordPromptConfig = {
      resolver: () => {
        throw new Error('resolver bug');
      },
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
      onUnhandled,
    });

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const doc = makeDoc();
    const originalError = new Error('password required');

    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED', { error: originalError, editor: null });
    await settlePasswordDialog();
    await new Promise((r) => setTimeout(r, 0));

    expect(onUnhandled).toHaveBeenCalledWith(doc, 'DOCX_PASSWORD_REQUIRED', { error: originalError, editor: null });
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('preserves empty strings in text fields instead of falling back to defaults', async () => {
    passwordPromptConfig = {
      description: '',
      placeholder: '',
      busyLabel: '',
    };

    prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => passwordPromptConfig,
    });

    const doc = makeDoc();
    prompt.handleEncryptionError(doc, 'DOCX_PASSWORD_REQUIRED');
    await settlePasswordDialog();

    const texts = manager.open.mock.calls[0][0].props!.passwordPrompt.texts;
    expect(texts.description).toBe('');
    expect(texts.placeholder).toBe('');
    expect(texts.busyLabel).toBe('');
    expect(texts.title).toBe('Password Required');
  });
});

describe('usePasswordPrompt Vue component deprecation', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  async function promptForTwoDocuments(config: PasswordPromptConfig | undefined) {
    const manager = createManagerStub();
    const prompt = usePasswordPrompt({
      getSurfaceManager: () => manager,
      getPasswordPromptConfig: () => config,
    });
    for (const id of ['doc-1', 'doc-2']) {
      prompt.handleEncryptionError(makeDoc(id), 'DOCX_PASSWORD_REQUIRED');
      await settlePasswordDialog();
      await new Promise((r) => setTimeout(r, 0));
      manager.settle({ status: 'closed' });
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(manager.open).toHaveBeenCalledTimes(2);
    return manager.open.mock.calls.map(([request]) => request);
  }

  const CustomComponent = { template: '<div />' };

  it('warns once per prompt instance when config.component renders the prompt', async () => {
    const config = { component: CustomComponent, props: { extra: true } };
    const requests = await promptForTwoDocuments(config);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('`modules.surfaces.passwordPrompt.render`'));
    for (const request of requests) {
      expect(request.component).toBeDefined();
      expect(request.props!.extra).toBe(true);
    }

    await promptForTwoDocuments(config);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('warns once per prompt instance when the resolver returns a Vue component', async () => {
    await promptForTwoDocuments({ resolver: () => ({ type: 'custom', component: CustomComponent }) });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("`{ type: 'external', render }`"));
  });

  it('does not warn for the built-in dialog or a render function', async () => {
    const builtIn = await promptForTwoDocuments(undefined);
    await promptForTwoDocuments({ render: vi.fn() });
    await promptForTwoDocuments({ resolver: () => ({ type: 'external', render: vi.fn() }) });

    expect(builtIn[0].component).toBeDefined();
    expect(warn).not.toHaveBeenCalled();
  });
});
