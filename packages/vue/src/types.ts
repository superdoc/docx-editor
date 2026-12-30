import type { Component } from 'vue';
import type { SuperDoc } from 'superdoc';

type SuperDocConstructorConfig = ConstructorParameters<typeof SuperDoc>[0];

export type SuperDocInstance = InstanceType<typeof SuperDoc>;
export type DocumentMode = NonNullable<SuperDocConstructorConfig['documentMode']>;
export type UserRole = NonNullable<SuperDocConstructorConfig['role']>;
export type SuperDocUser = NonNullable<SuperDocConstructorConfig['user']>;
export type SuperDocModules = NonNullable<SuperDocConstructorConfig['modules']>;
export type SuperDocConfig = SuperDocConstructorConfig;

/**
 * An icon for `ui.icons` or `ui.toolbar.icons`: a trusted SVG string, or a
 * component that renders one `<svg>` synchronously, such as an icon from
 * `@lucide/vue` or `@heroicons/vue`. The component renders once, without
 * props, when the editor starts, and SuperDoc receives its markup.
 */
export type SuperDocIcon = string | Component;

type CoreUIOptions = Exclude<SuperDocConstructorConfig['ui'], false | undefined>;
type CoreToolbarConfig = Extract<NonNullable<CoreUIOptions['toolbar']>, object>;
type CoreIcons<Options> = Options extends { icons?: infer Icons } ? NonNullable<Icons> : never;
type IconOverrides<Icons> = {
  readonly [Id in keyof Icons]?: Icons[Id] extends string | undefined ? SuperDocIcon : Icons[Id];
};

interface SuperDocToolbarConfig extends Omit<CoreToolbarConfig, 'icons'> {
  /** Icon overrides keyed by public icon id: SVG strings or icon components. */
  icons?: IconOverrides<CoreIcons<CoreToolbarConfig>>;
}

/** The `ui` option of SuperDoc, with icon components accepted wherever an SVG string is. */
interface SuperDocUIOptions extends Omit<CoreUIOptions, 'toolbar' | 'icons'> {
  /** Built-in toolbar. Same as the core option; `icons` also takes icon components. */
  toolbar?: boolean | SuperDocToolbarConfig;
  /** Icon overrides keyed by public icon id: SVG strings or icon components. */
  icons?: IconOverrides<CoreIcons<CoreUIOptions>>;
}

/** The component's `ui` prop. */
export type SuperDocUIConfig = false | SuperDocUIOptions | undefined;

export type SuperDocReadyEvent = Parameters<NonNullable<SuperDocConfig['onReady']>>[0];
export type SuperDocEditorCreateEvent = Parameters<NonNullable<SuperDocConfig['onEditorCreate']>>[0];
export type SuperDocEditorUpdateEvent = Parameters<NonNullable<SuperDocConfig['onEditorUpdate']>>[0];
export type SuperDocTransactionEvent = Parameters<NonNullable<SuperDocConfig['onTransaction']>>[0];
export type SuperDocContentErrorEvent = Parameters<NonNullable<SuperDocConfig['onContentError']>>[0];

/** Narrow the core exception union with `'stage' in event` or `'code' in event`. */
export type SuperDocExceptionEvent = import('superdoc').SuperDocExceptionPayload;
export type SuperDocZoomChangeEvent = Parameters<NonNullable<SuperDocConfig['onZoomChange']>>[0];
export type SuperDocViewportChangeEvent = Parameters<NonNullable<SuperDocConfig['onViewportChange']>>[0];

/**
 * Keys handled by reactive props, component-owned mount elements, or Vue
 * events. All other core options go through the startup-only `config` prop.
 */
type ManagedConfigKeys =
  | 'selector'
  | 'toolbar'
  | 'document'
  | 'documentMode'
  | 'role'
  | 'user'
  | 'users'
  | 'modules'
  | 'ui'
  | 'locale'
  | 'translations'
  | 'contained'
  | 'onReady'
  | 'onEditorCreate'
  | 'onEditorDestroy'
  | 'onEditorUpdate'
  | 'onTransaction'
  | 'onContentError'
  | 'onException'
  | 'onZoomChange'
  | 'onViewportChange';

/**
 * Core options accepted by the `config` prop. They apply only when the editor
 * starts; use managed props or `getInstance()` for later changes.
 */
export type SuperDocEditorConfig = Omit<SuperDocConfig, ManagedConfigKeys>;

/** Methods exposed through a template ref. */
export interface SuperDocEditorExpose {
  /** Returns the core instance after the editor is ready. */
  getInstance(): SuperDocInstance | null;
}

/** Minimal lifecycle binding accepted by the component's `uiBinding` prop. */
export interface SuperDocEditorUIBinding {
  /** Publish a ready SuperDoc instance to custom UI consumers. */
  setSuperDoc(superdoc: SuperDocInstance): void;
  /** Clear the same instance during replacement or teardown. */
  clearSuperDoc(expectedHost: SuperDocInstance): boolean;
}
