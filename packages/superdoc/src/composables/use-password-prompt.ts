import { shallowRef } from 'vue';
import { markRawComponent } from '../helpers/mark-raw-component.js';
import { createWarnOnce, vueComponentDeprecation } from '../helpers/deprecation.js';
import type { SurfaceManager } from '../core/surface-manager.js';
import type {
  Editor,
  PasswordPromptAttemptResult,
  PasswordPromptConfig,
  PasswordPromptContext,
  PasswordPromptHandle,
  ResolvedPasswordPromptTexts,
  SurfaceHandle,
} from '../core/types/index.js';
import { ENGLISH_I18N, type SuperDocTranslate } from '../core/i18n/create-i18n.js';

const RECOVERABLE_CODES = ['DOCX_PASSWORD_REQUIRED', 'DOCX_PASSWORD_INVALID'];

const SIGNAL_TIMEOUT_MS = 30_000;

export function localizedPasswordPromptTexts(t: SuperDocTranslate): ResolvedPasswordPromptTexts {
  return {
    title: t('passwordPrompt.title'),
    invalidTitle: t('passwordPrompt.invalidTitle'),
    description: t('passwordPrompt.description'),
    placeholder: t('passwordPrompt.placeholder'),
    inputAriaLabel: t('passwordPrompt.inputAriaLabel'),
    submitLabel: t('passwordPrompt.submitLabel'),
    cancelLabel: t('passwordPrompt.cancelLabel'),
    busyLabel: t('passwordPrompt.busyLabel'),
    invalidMessage: t('passwordPrompt.invalidMessage'),
    timeoutMessage: t('passwordPrompt.timeoutMessage'),
    genericErrorMessage: t('passwordPrompt.genericErrorMessage'),
  };
}

export interface PasswordPromptDocument {
  id: string;
  password?: string;
  editorMountNonce: number;
}

export interface PasswordPromptException {
  error?: Error;
  editor?: Editor | null;
}

type PasswordPromptRender = NonNullable<PasswordPromptConfig['render']>;

type PasswordPromptResolver = NonNullable<PasswordPromptConfig['resolver']>;

export interface UsePasswordPromptOptions {
  getSurfaceManager: () => Pick<SurfaceManager, 'open'> | null;
  getPasswordPromptConfig: () => boolean | PasswordPromptConfig | undefined;
  onUnhandled?: (doc: PasswordPromptDocument, errorCode: string, originalException?: PasswordPromptException) => void;
  translate?: SuperDocTranslate;
}

interface QueueEntry {
  doc: PasswordPromptDocument;
  errorCode: string;
  originalException?: PasswordPromptException;
}

interface PendingSignal {
  resolve: (result: PasswordPromptAttemptResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface ResolvedPromptConfig {
  enabled: boolean;
  texts: ResolvedPasswordPromptTexts;
  component?: unknown;
  props?: Record<string, unknown>;
  render?: PasswordPromptRender;
  resolver?: PasswordPromptResolver;
}

interface PromptRendering {
  suppressed?: boolean;
  component?: unknown;
  props?: Record<string, unknown>;
  render?: PasswordPromptRender;
  builtin?: boolean;
}

export function usePasswordPrompt({
  getSurfaceManager,
  getPasswordPromptConfig,
  onUnhandled,
  translate = ENGLISH_I18N.t,
}: UsePasswordPromptOptions) {
  const defaultTexts = localizedPasswordPromptTexts(translate);
  const queue: QueueEntry[] = [];

  const activePrompt = shallowRef<{ doc: PasswordPromptDocument; surfaceHandle: SurfaceHandle | null } | null>(null);

  const pendingSignals = new Map<string, PendingSignal>();

  const warnDeprecatedOnce = createWarnOnce();

  let destroyed = false;

  function handleEncryptionError(
    doc: PasswordPromptDocument | null | undefined,
    errorCode: string,
    originalException?: PasswordPromptException,
  ): boolean {
    if (!doc || !RECOVERABLE_CODES.includes(errorCode)) return false;
    if (getPasswordPromptConfig() === false) return false;
    if (!getSurfaceManager()) return false;

    const pending = pendingSignals.get(doc.id);
    if (pending) {
      clearTimeout(pending.timer);
      pending.resolve({ success: false, errorCode });
      pendingSignals.delete(doc.id);
      return true;
    }

    const existing = queue.find((e) => e.doc.id === doc.id);
    if (existing) {
      existing.errorCode = errorCode;
      existing.originalException = originalException;
      return true;
    }
    if (activePrompt.value?.doc.id === doc.id) return true;

    queue.push({ doc, errorCode, originalException });
    drainQueue();
    return true;
  }

  function handleEditorReady(doc: PasswordPromptDocument | null | undefined): void {
    if (!doc) return;
    const pending = pendingSignals.get(doc.id);
    if (pending) {
      clearTimeout(pending.timer);
      pending.resolve({ success: true });
      pendingSignals.delete(doc.id);
    }
  }

  function destroy(): void {
    destroyed = true;
    for (const [, signal] of pendingSignals) {
      clearTimeout(signal.timer);
      signal.resolve({ success: false, errorCode: 'destroyed' });
    }
    pendingSignals.clear();
    queue.length = 0;
    activePrompt.value = null;
  }

  function drainQueue(): void {
    if (destroyed) return;
    if (activePrompt.value) return;
    if (queue.length === 0) return;

    const entry = queue.shift();
    if (!entry) return;
    showPrompt(entry).catch((err) => {
      activePrompt.value = null;
      console.error('[SuperDoc] Password prompt error:', err);
      onUnhandled?.(entry.doc, entry.errorCode, entry.originalException);
      drainQueue();
    });
  }

  async function showPrompt({ doc, errorCode, originalException }: QueueEntry): Promise<void> {
    const manager = getSurfaceManager();
    if (!manager || destroyed) return;

    const config = resolveConfig();

    const attemptPassword = (password: string): Promise<PasswordPromptAttemptResult> => {
      doc.password = password;
      doc.editorMountNonce++;

      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingSignals.delete(doc.id);
          resolve({ success: false, errorCode: 'timeout' });
        }, SIGNAL_TIMEOUT_MS);

        pendingSignals.set(doc.id, { resolve, timer });
      });
    };

    const passwordPrompt: PasswordPromptHandle = {
      documentId: doc.id,
      errorCode,
      texts: config.texts,
      attemptPassword,
    };

    const resolverCtx: PasswordPromptContext = {
      documentId: doc.id,
      errorCode,
      texts: config.texts,
    };

    const resolution = resolveRendering(config, resolverCtx);

    if (resolution.suppressed) {
      onUnhandled?.(doc, errorCode, originalException);
      drainQueue();
      return;
    }

    activePrompt.value = { doc, surfaceHandle: null };

    let handle: SurfaceHandle;

    if (resolution.component) {
      handle = manager.open({
        mode: 'dialog',
        closeOnBackdrop: false,
        ariaLabel: config.texts.title,
        component: markRawComponent(resolution.component),
        props: { ...resolution.props, passwordPrompt },
      });
    } else if (resolution.render) {
      const userRender = resolution.render;
      handle = manager.open({
        mode: 'dialog',
        closeOnBackdrop: false,
        ariaLabel: config.texts.title,
        render: (ctx) =>
          userRender({
            container: ctx.container,
            passwordPrompt,
            resolve: ctx.resolve,
            close: ctx.close,
            surfaceId: ctx.surfaceId,
            mode: ctx.mode,
          }),
      });
    } else {
      const mod = await import('../components/dialogs/PasswordPromptDialog.vue');
      const surfaceId = `password-prompt-${doc.id}`;
      handle = manager.open({
        id: surfaceId,
        mode: 'dialog',
        closeOnBackdrop: false,
        ariaLabelledBy: `sd-password-prompt-heading-${surfaceId}`,
        component: markRawComponent(mod.default),
        props: { passwordPrompt },
      });
    }

    activePrompt.value = { doc, surfaceHandle: handle };

    await handle.result;

    activePrompt.value = null;
    drainQueue();
  }

  function resolveConfig(): ResolvedPromptConfig {
    const raw = getPasswordPromptConfig();

    if (raw === false) {
      return { enabled: false, texts: defaultTexts };
    }

    const cfg: PasswordPromptConfig = typeof raw === 'object' && raw !== null ? raw : {};

    if (cfg.component != null && typeof cfg.render === 'function') {
      throw new Error(
        'modules.surfaces.passwordPrompt cannot provide both "component" and "render". Use one or the other.',
      );
    }

    const texts: ResolvedPasswordPromptTexts = {
      title: cfg.title ?? defaultTexts.title,
      invalidTitle: cfg.invalidTitle ?? defaultTexts.invalidTitle,
      description: cfg.description ?? defaultTexts.description,
      placeholder: cfg.placeholder ?? defaultTexts.placeholder,
      inputAriaLabel: cfg.inputAriaLabel ?? defaultTexts.inputAriaLabel,
      submitLabel: cfg.submitLabel ?? defaultTexts.submitLabel,
      cancelLabel: cfg.cancelLabel ?? defaultTexts.cancelLabel,
      busyLabel: cfg.busyLabel ?? defaultTexts.busyLabel,
      invalidMessage: cfg.invalidMessage ?? defaultTexts.invalidMessage,
      timeoutMessage: cfg.timeoutMessage ?? defaultTexts.timeoutMessage,
      genericErrorMessage: cfg.genericErrorMessage ?? defaultTexts.genericErrorMessage,
    };

    return {
      enabled: true,
      texts,
      component: cfg.component,
      props: cfg.props,
      render: cfg.render,
      resolver: cfg.resolver,
    };
  }

  function resolveRendering(config: ResolvedPromptConfig, resolverCtx: PasswordPromptContext): PromptRendering {
    if (typeof config.resolver === 'function') {
      const resolution = config.resolver(resolverCtx);

      if (resolution != null && resolution.type !== 'default') {
        if (resolution.type === 'none') return { suppressed: true };
        if (resolution.type === 'custom') {
          warnDeprecatedOnce(
            'passwordPrompt.resolver.custom',
            vueComponentDeprecation(
              "A `modules.surfaces.passwordPrompt.resolver` result of `{ type: 'custom', component }`",
              "Return `{ type: 'external', render }` instead.",
            ),
          );
          return { component: resolution.component, props: resolution.props };
        }
        if (resolution.type === 'external') return { render: resolution.render };
      }
    }

    if (config.component != null) {
      warnDeprecatedOnce(
        'passwordPrompt.component',
        vueComponentDeprecation(
          '`modules.surfaces.passwordPrompt.component`',
          'Use `modules.surfaces.passwordPrompt.render` instead.',
        ),
      );
      return { component: config.component, props: config.props };
    }
    if (typeof config.render === 'function') return { render: config.render };

    return { builtin: true };
  }

  return {
    handleEncryptionError,
    handleEditorReady,
    destroy,
  };
}
