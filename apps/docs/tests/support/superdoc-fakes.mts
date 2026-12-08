import type {
  SuperDocConstructor,
  SuperDocInstance,
  SuperDocUIModule,
} from '../../components/embeds/superdoc-runtime.ts';
import type { Node as HappyNode } from 'happy-dom';
import type { ReactElement, ReactNode } from 'react';
import { buildTheme } from '../../../../packages/superdoc/src/core/theme/create-theme.ts';

type Leaf =
  | string
  | number
  | boolean
  | bigint
  | symbol
  | null
  | undefined
  | Date
  | RegExp
  | Blob
  | Node
  | ArrayBuffer
  | ArrayBufferView
  | ReadonlySet<unknown>
  | ReadonlyMap<unknown, unknown>
  | ReactNode;

export type Fake<T> = unknown extends T
  ? T
  : T extends ReactElement
    ? ReactNode
    : T extends Node
      ? T | HappyNode
      : T extends Leaf
        ? T
        : T extends Promise<infer U>
          ? Promise<Fake<U>>
          : T extends abstract new (...args: infer A) => infer I
            ? (new (...args: Received<A>) => Fake<I>) & { [K in Exclude<keyof T, 'prototype'>]?: T[K] }
            : T extends (...args: infer A) => infer R
              ? (...args: Received<A>) => Fake<R>
              : T extends ReadonlyArray<infer E>
                ? ReadonlyArray<Fake<E>>
                : { [K in keyof T]?: Fake<T[K]> };

export type Received<T> = unknown extends T
  ? T
  : T extends Leaf
    ? T
    : T extends (...args: infer A) => infer R
      ? (...args: { [I in keyof A]: Fake<A[I]> }) => R
      : T extends object
        ? { [K in keyof T]: Received<T[K]> }
        : T;

type FakeModule<M> = { [K in keyof M]?: Fake<M[K]> };

export type FakeModules = {
  superdoc?: FakeModule<typeof import('superdoc')>;
  'superdoc/ui/react'?: FakeModule<typeof import('superdoc/ui/react')>;
  '@superdoc/react'?: FakeModule<typeof import('@superdoc/react')>;
  './superdoc-runtime'?: Omit<FakeModule<RuntimeLoaderModule>, 'loadRuntime' | 'loadUIModule'> & {
    loadRuntime?: () => Promise<RuntimeStub>;
    loadUIModule?: () => Promise<UIModuleStub>;
  };
};

type RuntimeLoaderModule = typeof import('../../components/embeds/superdoc-runtime.ts');
export type UIModuleStub = Handle<SuperDocUIModule, 'createSuperDocUI'>;

export type SuperDocOptions = Received<ConstructorParameters<SuperDocConstructor>[0]>;
export type FakeSuperDoc = Fake<SuperDocInstance>;
export type FakeDocumentApi = NonNullable<NonNullable<FakeSuperDoc['activeEditor']>['doc']>;
export type ExtensionContext = Parameters<NonNullable<SuperDocOptions['extensions']>[number]['activate']>[0];

type Handle<T, K extends keyof T> = { [P in K]-?: Fake<Exclude<T[P], undefined>> };
type Ui = SuperDocInstance['ui'];
type RuntimeStatics = Omit<SuperDocConstructor, keyof (typeof import('superdoc'))['SuperDoc']>;

export type RuntimeStubUi = {
  zoom: Handle<Ui['zoom'], 'observe' | 'set' | 'setMode'>;
  selection: Handle<Ui['selection'], 'observe' | 'getSnapshot' | 'capture' | 'restore' | 'apply'>;
  viewport: Handle<Ui['viewport'], 'getRect' | 'observe' | 'getHost'>;
  metadata: Handle<Ui['metadata'], 'scrollIntoView'>;
};

export type ZoomListener = Parameters<RuntimeStubUi['zoom']['observe']>[0];

export type RuntimeStubInstance = Handle<
  SuperDocInstance,
  | 'activeEditor'
  | 'config'
  | 'destroy'
  | 'export'
  | 'getViewportMetrics'
  | 'getZoomState'
  | 'openSurface'
  | 'replaceFile'
  | 'setDocumentMode'
  | 'setMeasurementUnit'
  | 'setViewingOptions'
  | 'setZoom'
  | 'toggleRuler'
> & { ui: RuntimeStubUi };

type Arguments<K extends keyof RuntimeStubInstance> = RuntimeStubInstance[K] extends (...args: infer A) => unknown
  ? A
  : never;

export type RuntimeStub = RuntimeStatics & (new (options: SuperDocOptions) => RuntimeStubInstance);

export function runtimeStub() {
  return class RuntimeStub implements RuntimeStubInstance {
    static BlankDOCX = 'blank.docx';
    static buildTheme: RuntimeStatics['buildTheme'] = buildTheme;
    static createTheme: RuntimeStatics['createTheme'] = () => 'sd-theme-stub';
    static defineSuperDocExtension: RuntimeStatics['defineSuperDocExtension'] = (extension) => extension;
    activeEditor: RuntimeStubInstance['activeEditor'] = null;
    config: RuntimeStubInstance['config'];
    ui: RuntimeStubUi = {
      zoom: { observe: () => () => {}, set() {}, setMode() {} },
      selection: {
        observe: () => () => {},
        getSnapshot: () => ({ empty: true }),
        capture: () => null,
        restore: () => ({ success: true }),
        apply: () => ({ ok: true }),
      },
      viewport: {
        getRect: () => ({ found: false, rects: [], reason: 'unavailable' }),
        observe: () => () => {},
        getHost: () => null,
      },
      metadata: { scrollIntoView: async () => ({ success: true }) },
    };
    constructor(options: SuperDocOptions) {
      this.config = { documentMode: options.documentMode ?? 'editing' };
      queueMicrotask(() => options.onReady?.({ superdoc: this }));
    }
    destroy() {}
    async export(..._args: Arguments<'export'>) {
      return new Blob(['docx']);
    }
    getViewportMetrics() {
      return null;
    }
    getZoomState() {
      return { value: 100, min: 10, max: 400 };
    }
    openSurface(..._args: Arguments<'openSurface'>) {
      return {};
    }
    async replaceFile(..._args: Arguments<'replaceFile'>) {
      return {};
    }
    setDocumentMode(..._args: Arguments<'setDocumentMode'>) {}
    setMeasurementUnit(..._args: Arguments<'setMeasurementUnit'>) {}
    setViewingOptions(..._args: Arguments<'setViewingOptions'>) {}
    setZoom(..._args: Arguments<'setZoom'>) {}
    toggleRuler() {}
  } satisfies RuntimeStub;
}

export function uiModuleStub(): UIModuleStub {
  const observable = { observe: () => () => {} };
  return {
    createSuperDocUI: () => ({
      commands: { get: () => observable },
      selection: observable,
      trackChanges: observable,
      zoom: observable,
      destroy() {},
    }),
  };
}
