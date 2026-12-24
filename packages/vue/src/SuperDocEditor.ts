import {
  defineComponent,
  getCurrentInstance,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  toRaw,
  watch,
} from 'vue';
import type {
  ComponentOptionsMixin,
  DefineComponent,
  EmitsToProps,
  PropType,
  PublicProps,
  SlotsType,
  VNode,
} from 'vue';

import type {
  DocumentMode,
  SuperDocConfig,
  SuperDocContentErrorEvent,
  SuperDocEditorConfig,
  SuperDocEditorExpose,
  SuperDocEditorUIBinding,
  SuperDocEditorCreateEvent,
  SuperDocEditorUpdateEvent,
  SuperDocExceptionEvent,
  SuperDocInstance,
  SuperDocModules,
  SuperDocReadyEvent,
  SuperDocTransactionEvent,
  SuperDocUIConfig,
  SuperDocUser,
  SuperDocViewportChangeEvent,
  SuperDocZoomChangeEvent,
  UserRole,
} from './types';
import { renderIconComponents } from './icons';

const DEFAULT_LOAD_ERROR = 'Failed to load editor. Check console for details.';

interface SuperDocEditorProps {
  document?: SuperDocConfig['document'] | null;
  documentMode?: DocumentMode;
  role?: UserRole;
  user?: SuperDocUser;
  users?: SuperDocConfig['users'];
  modules?: SuperDocModules;
  ui?: SuperDocUIConfig;
  locale?: SuperDocConfig['locale'];
  translations?: SuperDocConfig['translations'];
  uiBinding?: SuperDocEditorUIBinding;
  contained?: boolean;
  config?: SuperDocEditorConfig;
}

type SuperDocEditorEmits = {
  ready: (event: SuperDocReadyEvent) => boolean;
  'editor-create': (event: SuperDocEditorCreateEvent) => boolean;
  'editor-destroy': () => boolean;
  'editor-update': (event: SuperDocEditorUpdateEvent) => boolean;
  transaction: (event: SuperDocTransactionEvent) => boolean;
  'content-error': (event: SuperDocContentErrorEvent) => boolean;
  exception: (event: SuperDocExceptionEvent) => boolean;
  /** @deprecated replaceWith=`superdoc.ui.zoom.observe` removeIn=v3.0 */
  'zoom-change': (event: SuperDocZoomChangeEvent) => boolean;
  'viewport-change': (event: SuperDocViewportChangeEvent) => boolean;
  'update:documentMode': (mode: DocumentMode) => boolean;
};

type SuperDocEditorSlots = SlotsType<{
  loading: Record<string, never>;
  error: { error: unknown };
}>;

type SuperDocEditorComponent = DefineComponent<
  SuperDocEditorProps,
  SuperDocEditorExpose,
  {},
  {},
  {},
  ComponentOptionsMixin,
  ComponentOptionsMixin,
  SuperDocEditorEmits,
  keyof SuperDocEditorEmits,
  PublicProps,
  Readonly<SuperDocEditorProps> & EmitsToProps<SuperDocEditorEmits>,
  {},
  SuperDocEditorSlots,
  {},
  {},
  'getInstance'
>;

function raw<T>(value: T): T {
  return value === null || typeof value !== 'object' ? value : toRaw(value);
}

function valueKey(value: unknown): string | null {
  try {
    return JSON.stringify(value) ?? 'undefined';
  } catch {
    return null;
  }
}

const SuperDocEditorImplementation = defineComponent({
  name: 'SuperDocEditor',
  props: {
    document: { type: [String, Object] as PropType<SuperDocConfig['document'] | null>, default: undefined },
    documentMode: { type: String as PropType<DocumentMode>, default: 'editing' },
    role: { type: String as PropType<UserRole>, default: 'editor' },
    user: { type: Object as PropType<SuperDocUser>, default: undefined },
    users: { type: Array as PropType<SuperDocConfig['users']>, default: undefined },
    modules: { type: Object as PropType<SuperDocModules>, default: undefined },
    ui: { type: [Object, Boolean] as PropType<SuperDocUIConfig>, default: undefined },
    locale: { type: [String, Array] as PropType<SuperDocConfig['locale']>, default: undefined },
    translations: { type: Object as PropType<SuperDocConfig['translations']>, default: undefined },
    uiBinding: { type: Object as PropType<SuperDocEditorUIBinding>, default: undefined },
    contained: { type: Boolean, default: false },
    config: { type: Object as PropType<SuperDocEditorConfig>, default: undefined },
  },
  emits: {
    ready: (_event: SuperDocReadyEvent) => true,
    'editor-create': (_event: SuperDocEditorCreateEvent) => true,
    'editor-destroy': () => true,
    'editor-update': (_event: SuperDocEditorUpdateEvent) => true,
    transaction: (_event: SuperDocTransactionEvent) => true,
    'content-error': (_event: SuperDocContentErrorEvent) => true,
    exception: (_event: SuperDocExceptionEvent) => true,
    'zoom-change': (_event: SuperDocZoomChangeEvent) => true,
    'viewport-change': (_event: SuperDocViewportChangeEvent) => true,
    'update:documentMode': (_mode: DocumentMode) => true,
  },
  slots: Object as SlotsType<{
    loading: Record<string, never>;
    error: { error: unknown };
  }>,
  setup(props, { emit, expose, slots }) {
    const editorEl = shallowRef<HTMLDivElement | null>(null);
    const toolbarEl = shallowRef<HTMLDivElement | null>(null);
    const isLoading = shallowRef(true);
    const hasError = shallowRef(false);
    const errorMessage = shallowRef(DEFAULT_LOAD_ERROR);
    const bootError = shallowRef<unknown>(null);
    const appContext = getCurrentInstance()?.appContext ?? null;

    let instance: SuperDocInstance | null = null;
    let generation = 0;
    let isInitializing = false;
    const languageKey = (): string | null => valueKey([props.locale, props.translations]);
    let mountedLanguage: { readonly key: string | null } | null = null;
    let pendingMode: DocumentMode | null = null;
    let appliedMode: DocumentMode | null = null;
    let coreEmittedDestroy = false;
    let boundUiBinding: SuperDocEditorUIBinding | null = null;

    const rendersToolbar = (): boolean => {
      const ui = props.ui;
      const uiToolbar = ui === false ? false : ui?.toolbar;
      const consumerOwnsContainer =
        typeof uiToolbar === 'object' && uiToolbar !== null && uiToolbar.container !== undefined;
      return uiToolbar !== false && !consumerOwnsContainer;
    };

    const replaceUiBinding = (current: SuperDocInstance, next: SuperDocEditorUIBinding | null): void => {
      if (boundUiBinding === next) return;
      boundUiBinding?.clearSuperDoc(current);
      boundUiBinding = next;
      boundUiBinding?.setSuperDoc(current);
    };

    const destroyInstance = (): void => {
      const current = instance;
      instance = null;
      coreEmittedDestroy = false;
      if (current) replaceUiBinding(current, null);
      try {
        current?.destroy();
      } catch (error) {
        console.error('[SuperDocEditor] Failed to destroy SuperDoc:', error);
      } finally {
        if (current && !coreEmittedDestroy) emit('editor-destroy');
        generation += 1;
        isInitializing = false;
        pendingMode = null;
        mountedLanguage = null;
      }
    };

    const init = async (): Promise<void> => {
      const gen = ++generation;
      isLoading.value = true;
      hasError.value = false;
      errorMessage.value = DEFAULT_LOAD_ERROR;
      bootError.value = null;
      isInitializing = true;

      let superdocModule: typeof import('superdoc') | undefined;
      let language = { locale: raw(props.locale), translations: raw(props.translations) };
      try {
        superdocModule = await import('superdoc');
        await nextTick();
        if (gen !== generation) return;

        const editorHost = editorEl.value;
        if (!editorHost) return;

        const mode = props.documentMode;
        mountedLanguage = { key: languageKey() };
        language = { locale: raw(props.locale), translations: raw(props.translations) };
        const config = {
          ...(props.config ? raw(props.config) : {}),
          selector: editorHost,
          ...(rendersToolbar() && toolbarEl.value ? { toolbar: toolbarEl.value } : {}),
          documentMode: mode,
          role: props.role,
          contained: props.contained,
          ...(props.document != null ? { document: raw(props.document) } : {}),
          ...(props.user ? { user: raw(props.user) } : {}),
          ...(props.users ? { users: raw(props.users) } : {}),
          ...(props.modules ? { modules: raw(props.modules) } : {}),
          ...(props.ui !== undefined ? { ui: renderIconComponents(props.ui, appContext) } : {}),
          ...(props.locale !== undefined ? { locale: raw(props.locale) } : {}),
          ...(props.translations !== undefined ? { translations: raw(props.translations) } : {}),
          onReady: (event: { superdoc: SuperDocInstance }) => {
            if (gen !== generation) return;
            isLoading.value = false;
            isInitializing = false;
            replaceUiBinding(event.superdoc, props.uiBinding ? raw(props.uiBinding) : null);
            if (pendingMode && pendingMode !== mode) {
              appliedMode = pendingMode;
              event.superdoc.setDocumentMode(appliedMode);
            }
            pendingMode = null;
            emit('ready', event);
          },
          onEditorCreate: (event) => {
            if (gen === generation) emit('editor-create', event);
          },
          onEditorDestroy: () => {
            if (gen !== generation) return;
            if (instance) replaceUiBinding(instance, null);
            coreEmittedDestroy = true;
            emit('editor-destroy');
          },
          onEditorUpdate: (event) => {
            if (gen === generation) emit('editor-update', event);
          },
          onTransaction: (event) => {
            if (gen === generation) emit('transaction', event);
          },
          onContentError: (event) => {
            if (gen === generation) emit('content-error', event);
          },
          onException: (event) => {
            if (gen === generation) emit('exception', event);
          },
          onZoomChange: (event) => {
            if (gen === generation) emit('zoom-change', event);
          },
          onViewportChange: (event) => {
            if (gen === generation) emit('viewport-change', event);
          },
        } as SuperDocConfig;

        const created = new superdocModule.SuperDoc(config) as SuperDocInstance;
        if (gen !== generation) {
          created.destroy();
          return;
        }
        instance = created;
        appliedMode = mode;

        created.on?.('document-mode-change', (event: { documentMode?: DocumentMode }) => {
          if (gen !== generation) return;
          const next = event?.documentMode;
          if (!next || next === appliedMode) return;
          appliedMode = next;
          emit('update:documentMode', next);
        });
      } catch (error) {
        if (gen !== generation) return;
        isInitializing = false;
        console.error('[SuperDocEditor] Failed to initialize SuperDoc:', error);
        isLoading.value = false;
        hasError.value = true;
        bootError.value = error;
        let message = DEFAULT_LOAD_ERROR;
        try {
          if (!slots.error && superdocModule?.getSuperDocMessage) {
            message = await superdocModule.getSuperDocMessage('common.editorLoadFailed', language);
          }
        } catch (localizationError) {
          console.warn('[SuperDocEditor] Failed to localize startup error:', localizationError);
        }
        if (gen !== generation) return;
        errorMessage.value = message;
      }
    };

    const rebuild = (): void => {
      destroyInstance();
      void init();
    };

    onMounted(() => void init());
    onBeforeUnmount(destroyInstance);

    watch(
      () =>
        [
          props.document,
          props.modules,
          props.ui,
          props.role,
          props.contained,
          props.user,
          props.users,
          valueKey(props.user),
          valueKey(props.users),
        ] as const,
      (next, previous) => {
        const [, , , , , nextUser, nextUsers, nextUserKey, nextUsersKey] = next;
        const [, , , , , previousUser, previousUsers, previousUserKey, previousUsersKey] = previous;
        const byReferenceChanged = next
          .slice(0, 5)
          .some((value, index) => !Object.is(value, (previous as readonly unknown[])[index]));
        const changedByValue = (
          nextKey: string | null,
          previousKey: string | null,
          nextValue: unknown,
          previousValue: unknown,
        ): boolean =>
          nextKey === null || previousKey === null ? !Object.is(nextValue, previousValue) : nextKey !== previousKey;
        if (
          byReferenceChanged ||
          changedByValue(nextUserKey, previousUserKey, nextUser, previousUser) ||
          changedByValue(nextUsersKey, previousUsersKey, nextUsers, previousUsers)
        ) {
          rebuild();
        }
      },
    );

    watch(languageKey, (key) => {
      if (!mountedLanguage || key === mountedLanguage.key) return;
      console.warn(
        '[SuperDocEditor] `locale` and `translations` are read when the editor is created; this change applies on the next mount. ' +
          'The current editor keeps its language so unsaved edits are not lost.',
      );
    });

    watch(
      () => props.documentMode,
      (mode) => {
        if (mode === appliedMode) {
          pendingMode = null;
          return;
        }
        if (instance && !isInitializing) {
          appliedMode = mode;
          instance.setDocumentMode(mode);
        } else if (isInitializing) {
          pendingMode = mode;
        }
      },
    );

    watch(
      () => props.uiBinding,
      (binding) => {
        if (!instance || isInitializing) return;
        replaceUiBinding(instance, binding ? raw(binding) : null);
      },
    );

    watch(
      () => [props.config, valueKey(props.config)] as const,
      () => {
        if (!instance && !isInitializing) return;
        console.warn(
          '[SuperDocEditor] `config` is applied when the instance is created; this change is ignored. ' +
            'Use getInstance() or a managed prop (document, documentMode, user, users, modules, ui, role, contained) for runtime changes.',
        );
      },
    );

    expose({
      getInstance: () => (isInitializing ? null : instance),
    });

    return (): VNode => {
      const hideWhenLoading = isLoading.value ? { display: 'none' } : undefined;
      return h(
        'div',
        {
          class: 'superdoc-wrapper',
          style: props.contained ? { display: 'flex', flexDirection: 'column', height: '100%' } : undefined,
        },
        [
          rendersToolbar()
            ? h('div', { ref: toolbarEl, class: 'superdoc-toolbar-container', style: hideWhenLoading })
            : null,
          h('div', {
            ref: editorEl,
            class: 'superdoc-editor-container',
            style: {
              ...hideWhenLoading,
              ...(props.contained ? { flex: '1 1 0%', minHeight: '0' } : {}),
            },
          }),
          isLoading.value && !hasError.value && slots.loading
            ? h('div', { class: 'superdoc-loading-container' }, slots.loading({}))
            : null,
          hasError.value
            ? h(
                'div',
                { class: 'superdoc-error-container' },
                slots.error ? slots.error({ error: bootError.value }) : errorMessage.value,
              )
            : null,
        ],
      );
    };
  },
});

export const SuperDocEditor = SuperDocEditorImplementation as unknown as SuperDocEditorComponent;

export default SuperDocEditor;
