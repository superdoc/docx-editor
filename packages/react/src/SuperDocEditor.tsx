import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type ForwardedRef,
} from 'react';
import { renderIconComponents } from './icons';
import { useStableId, useMemoByContent, useMemoByValue } from './utils';
import type {
  CallbackProps,
  DocumentMode,
  SuperDocEditorProps,
  SuperDocConfig,
  SuperDocInstance,
  SuperDocRef,
  SuperDocReadyEvent,
  SuperDocEditorCreateEvent,
  SuperDocEditorUpdateEvent,
  SuperDocTransactionEvent,
  SuperDocContentErrorEvent,
  SuperDocExceptionEvent,
  SuperDocZoomChangeEvent,
  SuperDocViewportChangeEvent,
  SuperDocPageMarginsChangeEvent,
} from './types';

const DEFAULT_LOAD_ERROR = 'Failed to load editor. Check console for details.';

function SuperDocEditorInner(props: SuperDocEditorProps, ref: ForwardedRef<SuperDocRef>) {
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState(DEFAULT_LOAD_ERROR);

  const {
    id,
    renderLoading,
    hideToolbar = false,
    contained = false,
    className,
    style,
    onReady,
    onEditorCreate,
    onEditorDestroy,
    onEditorUpdate,
    onTransaction,
    onContentError,
    onException,
    onZoomChange,
    onViewportChange,
    onPageMarginsChange,
    document: documentProp,
    user: userProp,
    users: usersProp,
    modules,
    ui: uiProp,
    locale: localeProp,
    translations: translationsProp,
    ...restProps
  } = props;

  const ui = useMemoByContent(uiProp);
  const locale = useMemoByContent(localeProp);
  const translations = useMemoByContent(translationsProp);
  const mountedLanguageRef = useRef<{ locale: typeof locale; translations: typeof translations } | null>(null);

  const documentMode = props.documentMode ?? 'editing';
  const role = props.role ?? 'editor';

  const uiToolbar = ui === false ? false : ui?.toolbar;
  const consumerOwnsToolbarContainer =
    typeof uiToolbar === 'object' && uiToolbar !== null && uiToolbar.container !== undefined;
  const rendersToolbar = !hideToolbar && uiToolbar !== false && !consumerOwnsToolbarContainer;

  const resolvedUi: SuperDocEditorProps['ui'] = (() => {
    if (ui === false || ui === undefined) return ui;
    if (!hideToolbar) return ui;
    const { toolbar: _hidden, ...rest } = ui;
    return { ...rest, toolbar: false };
  })();

  const user = useMemoByValue(userProp);
  const users = useMemoByValue(usersProp);
  const userRef = useRef(user);
  userRef.current = user;

  const instanceRef = useRef<SuperDocInstance | null>(null);
  const toolbarContainerRef = useRef<HTMLDivElement | null>(null);

  const generatedId = useStableId();
  const baseId = id ?? `superdoc${generatedId}`;
  const containerId = baseId;
  const toolbarId = `${baseId}-toolbar`;

  const [isLoading, setIsLoading] = useState(true);

  const callbacksRef = useRef<CallbackProps>({
    onReady,
    onEditorCreate,
    onEditorDestroy,
    onEditorUpdate,
    onTransaction,
    onContentError,
    onException,
    onZoomChange,
    onViewportChange,
    onPageMarginsChange,
  });

  useEffect(() => {
    callbacksRef.current = {
      onReady,
      onEditorCreate,
      onEditorDestroy,
      onEditorUpdate,
      onTransaction,
      onContentError,
      onException,
      onZoomChange,
      onViewportChange,
      onPageMarginsChange,
    };
  }, [
    onReady,
    onEditorCreate,
    onEditorDestroy,
    onEditorUpdate,
    onTransaction,
    onContentError,
    onException,
    onZoomChange,
    onViewportChange,
    onPageMarginsChange,
  ]);

  const pendingModeRef = useRef<DocumentMode | null>(null);
  const isInitializingRef = useRef(false);

  const prevDocumentModeRef = useRef(documentMode);
  useEffect(() => {
    if (prevDocumentModeRef.current !== documentMode) {
      if (instanceRef.current) {
        instanceRef.current.setDocumentMode(documentMode);
      } else if (isInitializingRef.current) {
        pendingModeRef.current = documentMode;
      }
    }
    prevDocumentModeRef.current = documentMode;
  }, [documentMode]);

  const appliedUserRef = useRef(user);
  const applyUser = useCallback((instance: SuperDocInstance) => {
    const next = userRef.current;
    if (appliedUserRef.current === next || !next) return;
    appliedUserRef.current = next;
    instance.setUser(next).catch((error: unknown) => {
      callbacksRef.current.onException?.({ error: error as Error });
    });
  }, []);
  useEffect(() => {
    if (instanceRef.current && !isInitializingRef.current) applyUser(instanceRef.current);
  }, [user, applyUser]);

  useImperativeHandle(
    ref,
    () => ({
      getInstance: () => instanceRef.current,
    }),
    [],
  );

  useEffect(() => {
    setIsLoading(true);
    setHasError(false);
    setErrorMessage(DEFAULT_LOAD_ERROR);
    isInitializingRef.current = true;
    mountedLanguageRef.current = { locale, translations };

    let destroyed = false;
    let instance: SuperDocInstance | null = null;

    const initSuperDoc = async () => {
      let superdocModule: typeof import('superdoc') | undefined;
      try {
        superdocModule = await import('superdoc');
        const SuperDoc = superdocModule.SuperDoc as new (config: SuperDocConfig) => SuperDocInstance;
        const coreUi = await renderIconComponents(resolvedUi);

        if (destroyed) return;

        const superdocConfig = {
          ...restProps,
          selector: `#${CSS.escape(containerId)}`,
          ...(rendersToolbar && toolbarContainerRef.current ? { toolbar: `#${CSS.escape(toolbarId)}` } : {}),
          documentMode,
          role,
          contained,
          ...(documentProp != null ? { document: documentProp } : {}),
          ...(userRef.current ? { user: userRef.current } : {}),
          ...(users ? { users } : {}),
          ...(modules ? { modules } : {}),
          ...(coreUi !== undefined ? { ui: coreUi } : {}),
          ...(locale !== undefined ? { locale } : {}),
          ...(translations !== undefined ? { translations } : {}),
          onReady: (event: SuperDocReadyEvent) => {
            if (!destroyed) {
              setIsLoading(false);
              isInitializingRef.current = false;

              if (pendingModeRef.current && pendingModeRef.current !== documentMode) {
                event.superdoc.setDocumentMode(pendingModeRef.current);
                pendingModeRef.current = null;
              }
              applyUser(event.superdoc);

              callbacksRef.current.onReady?.(event);
            }
          },
          onEditorCreate: (event: SuperDocEditorCreateEvent) => {
            if (!destroyed) {
              callbacksRef.current.onEditorCreate?.(event);
            }
          },
          onEditorDestroy: () => {
            if (!destroyed) {
              callbacksRef.current.onEditorDestroy?.();
            }
          },
          onEditorUpdate: (event: SuperDocEditorUpdateEvent) => {
            if (!destroyed) {
              callbacksRef.current.onEditorUpdate?.(event);
            }
          },
          onTransaction: (event: SuperDocTransactionEvent) => {
            if (!destroyed) {
              callbacksRef.current.onTransaction?.(event);
            }
          },
          onContentError: (event: SuperDocContentErrorEvent) => {
            if (!destroyed) {
              callbacksRef.current.onContentError?.(event);
            }
          },
          onException: (event: SuperDocExceptionEvent) => {
            if (!destroyed) {
              callbacksRef.current.onException?.(event);
            }
          },
          onZoomChange: (event: SuperDocZoomChangeEvent) => {
            if (!destroyed) {
              callbacksRef.current.onZoomChange?.(event);
            }
          },
          onViewportChange: (event: SuperDocViewportChangeEvent) => {
            if (!destroyed) {
              callbacksRef.current.onViewportChange?.(event);
            }
          },
          onPageMarginsChange: (event: SuperDocPageMarginsChangeEvent) => {
            if (!destroyed) {
              callbacksRef.current.onPageMarginsChange?.(event);
            }
          },
        };

        appliedUserRef.current = userRef.current;
        instance = new SuperDoc(superdocConfig) as SuperDocInstance;
        instanceRef.current = instance;
      } catch (error) {
        if (!destroyed) {
          isInitializingRef.current = false;
          console.error('[SuperDocEditor] Failed to initialize SuperDoc:', error);
          setIsLoading(false);
          setHasError(true);
          callbacksRef.current.onException?.({ error: error as Error });
          let message = DEFAULT_LOAD_ERROR;
          try {
            if (superdocModule?.getSuperDocMessage) {
              message = await superdocModule.getSuperDocMessage('common.editorLoadFailed', { locale, translations });
            }
          } catch (localizationError) {
            console.warn('[SuperDocEditor] Failed to localize startup error:', localizationError);
          }
          if (destroyed) return;
          setErrorMessage(message);
        }
      }
    };

    void initSuperDoc();

    return () => {
      isInitializingRef.current = false;
      pendingModeRef.current = null;
      if (instance) {
        instance.destroy();
        instanceRef.current = null;
      }
      destroyed = true;
    };
  }, [documentProp, users, modules, ui, role, hideToolbar, contained, containerId, toolbarId]);

  useEffect(() => {
    const mounted = mountedLanguageRef.current;
    if (!mounted || (mounted.locale === locale && mounted.translations === translations)) return;
    console.warn(
      '[SuperDocEditor] `locale` and `translations` are read when the editor is created; this change applies on the next mount. ' +
        'The current editor keeps its language so unsaved edits are not lost.',
    );
  }, [locale, translations]);

  const wrapperClassName = ['superdoc-wrapper', className].filter(Boolean).join(' ');
  const builtInLoadingEnabled = ui !== false && ui?.loading !== false;
  const hideToolbarWhenLoading: CSSProperties | undefined = isLoading ? { display: 'none' } : undefined;
  const hideEditorWhenLoading: CSSProperties | undefined =
    isLoading && (renderLoading || !builtInLoadingEnabled) ? { display: 'none' } : undefined;

  const wrapperStyle: CSSProperties = {
    ...style,
    ...(contained && { display: 'flex', flexDirection: 'column' as const }),
  };

  return (
    <div className={wrapperClassName} style={wrapperStyle}>
      {rendersToolbar && (
        <div
          ref={toolbarContainerRef}
          id={toolbarId}
          className='superdoc-toolbar-container'
          style={hideToolbarWhenLoading}
        />
      )}
      <div
        id={containerId}
        className='superdoc-editor-container'
        style={{ ...hideEditorWhenLoading, ...(contained && { flex: 1, minHeight: 0 }) }}
      />
      {isLoading && !hasError && renderLoading && <div className='superdoc-loading-container'>{renderLoading()}</div>}
      {hasError && <div className='superdoc-error-container'>{errorMessage}</div>}
    </div>
  );
}

/**
 * SuperDocEditor component with forwardRef - Initializes SuperDoc instance and handles cleanup.
 */
export const SuperDocEditor = forwardRef<SuperDocRef, SuperDocEditorProps>(SuperDocEditorInner);

SuperDocEditor.displayName = 'SuperDocEditor';

export default SuperDocEditor;
